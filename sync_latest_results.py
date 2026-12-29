#!/usr/bin/env python3
"""
HKJC 賽後自動閉環腳本：自動抓最新賽果 -> 寫入 history_cache.json -> 更新戰績 -> 推播賽後日報至 Telegram
====================================================================================================
純 Python 3 標準庫（零 pip 依賴），可單獨執行或放入 GitHub Actions daily_update.yml 自動運行。

用法：
  python3 sync_latest_results.py                      # 檢查並抓取任何比 history_cache.json 更新的已完場本地賽日
  python3 sync_latest_results.py --send-telegram      # 有新賽日時，自動發送「賽後戰績日報」到 Telegram
  python3 sync_latest_results.py --dry-run --preview-latest  # 預覽最新已存賽日的 Telegram 戰績日報內容
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import sys
import urllib.error
import urllib.request
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from backtest import CACHE_PATH, HKJC_RESULTS_URL, parse_full_result_race
from build_prediction_log import LOG_HTML_PATH, LOG_JSON_PATH, build_log
from update_racecard import BASE_DIR, DATA_DIR, fetch_html, replace_js_const

ENV_PATH = BASE_DIR / "telegram-alert" / ".env"


def _load_env_fallback() -> None:
    if not ENV_PATH.exists():
        return
    for raw in ENV_PATH.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def send_telegram_message(token: str, chat_id: str, text: str) -> None:
    url = f"https://api.telegram.org/bot{token}/{ 'sendMessage' }"
    payload = {
        "chat_id": chat_id,
        "text": text,
        "disable_web_page_preview": True,
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json; charset=utf-8",
            "User-Agent": "hkjc-post-race-report/1.0",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            if not body.get("ok"):
                raise RuntimeError(f"Telegram API error: {body}")
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"Telegram HTTP {e.code}: {e.read().decode('utf-8', errors='replace')[:200]}") from e


def fetch_meeting_by_date(date_iso: str) -> Optional[List[Dict[str, Any]]]:
    """Fetch all local races for a specific YYYY-MM-DD date, strictly verifying page date & local venue."""
    yyyy, mm, dd = date_iso.split("-")
    date_slash = f"{yyyy}/{mm}/{dd}"
    dd_mm_yyyy = f"{dd}/{mm}/{yyyy}"

    html1 = fetch_html(f"{HKJC_RESULTS_URL}?racedate={date_slash}&RaceNo=1")
    if "派彩" not in html1:
        return None
    m_dt = re.search(r"賽事日期:\s*(\d{2}/\d{2}/\d{4})", html1)
    if not m_dt or m_dt.group(1) != dd_mm_yyyy:
        return None
    if not ("Racecourse=ST" in html1 or "Racecourse=HV" in html1 or re.search(r"賽事日期:\s*\d{2}/\d{2}/\d{4}\s*(跑馬地|沙田)", html1)):
        return None

    r1 = parse_full_result_race(html1, date_iso, 1)
    if not r1:
        return None

    rnos = sorted({1, *(int(x) for x in re.findall(rf"racedate={re.escape(date_slash)}[^\"']*RaceNo=(\d+)", html1, re.I))})
    rnos = [n for n in rnos if 1 <= n <= 12]
    races = [r1]

    def _fetch_one(rno: int) -> Optional[Dict[str, Any]]:
        h = fetch_html(f"{HKJC_RESULTS_URL}?racedate={date_slash}&RaceNo={rno}")
        m_d2 = re.search(r"賽事日期:\s*(\d{2}/\d{2}/\d{4})", h)
        if not m_d2 or m_d2.group(1) != dd_mm_yyyy:
            return None
        return parse_full_result_race(h, date_iso, rno)

    with concurrent.futures.ThreadPoolExecutor(max_workers=5) as ex:
        for rc in ex.map(_fetch_one, [n for n in rnos if n > 1]):
            if rc:
                races.append(rc)

    races.sort(key=lambda x: x["race_no"])
    return races if len(races) >= 7 else None


def discover_new_completed_dates(latest_cached_date: str) -> List[str]:
    """Check HKJC localresults root & dropdown for any completed local meeting newer than latest_cached_date."""
    root_html = fetch_html(HKJC_RESULTS_URL)
    candidates: List[str] = []

    m_root = re.search(r"賽事日期:\s*(\d{2})/(\d{2})/(\d{4})", root_html)
    if m_root:
        iso = f"{m_root.group(3)}-{m_root.group(2)}-{m_root.group(1)}"
        if iso > latest_cached_date and iso not in candidates:
            candidates.append(iso)

    m_sel = re.search(r'<select[^>]*id="selectId"[^>]*>([\s\S]*?)</select>', root_html, re.I)
    if m_sel:
        for dd, mm, yyyy in re.findall(r"(\d{2})/(\d{2})/(\d{4})", m_sel.group(1)):
            iso = f"{yyyy}-{mm}-{dd}"
            if iso > latest_cached_date and iso not in candidates:
                candidates.append(iso)

    # Deduplicate and sort oldest-first so cache builds chronologically
    return sorted(set(candidates))[:6]


def sync_cache() -> Tuple[List[str], int]:
    """Fetch any new completed meetings and append to history_cache.json. Returns (added_dates, total_races)."""
    if CACHE_PATH.exists():
        cache_obj = json.loads(CACHE_PATH.read_text(encoding="utf-8"))
        races = cache_obj.get("races", [])
    else:
        races = []

    existing_keys = {(r["date"], int(r["race_no"])) for r in races}
    latest_date = max((r["date"] for r in races), default="2026-10-01")
    candidates = discover_new_completed_dates(latest_date)
    added_dates: List[str] = []

    if not candidates:
        print(f"[賽果同步] 無新完場本地賽事（目前歷史庫最新：{latest_date}，共 {len(races)} 場）")
        return added_dates, len(races)

    print(f"[賽果同步] 偵測到候選新日期：{candidates}（目前歷史庫最新：{latest_date}）")
    for dt in candidates:
        new_races = fetch_meeting_by_date(dt)
        if not new_races:
            print(f"  · {dt}: 非本地已完場賽日，略過")
            continue
        added_this = 0
        for rc in new_races:
            k = (rc["date"], int(rc["race_no"]))
            if k not in existing_keys:
                races.append(rc)
                existing_keys.add(k)
                added_this += 1
        if added_this > 0:
            added_dates.append(dt)
            print(f"  ✓ {dt} ({new_races[0]['venue']} {new_races[0]['course']}): 新增 {added_this} 場真實賽果！")

    if added_dates:
        races.sort(key=lambda r: (r["date"], int(r["race_no"])))
        DATA_DIR.mkdir(exist_ok=True)
        CACHE_PATH.write_text(
            json.dumps({"fetched_at": datetime.now().isoformat(), "races": races}, ensure_ascii=False),
            encoding="utf-8",
        )
        print(f"✓ 已更新 {CACHE_PATH.name}（共 {len({r['date'] for r in races})} 個賽日 / {len(races)} 場）")

    return added_dates, len(races)


def rebuild_prediction_log_files() -> Dict[str, Any]:
    payload = build_log(warmup_meetings=10)
    DATA_DIR.mkdir(exist_ok=True)
    LOG_JSON_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    if LOG_HTML_PATH.exists():
        html = LOG_HTML_PATH.read_text(encoding="utf-8")
        if "const PREDICTION_LOG =" in html:
            html = replace_js_const(html, "PREDICTION_LOG", json.dumps(payload, ensure_ascii=False))
            LOG_HTML_PATH.write_text(html, encoding="utf-8")
    print(f"✓ 已更新 prediction_log.json 與 prediction_log.html（{payload['eval_meetings']} 個賽日 / {payload['eval_races']} 場）")
    return payload


def format_post_race_report(payload: Dict[str, Any], target_date: Optional[str] = None) -> str:
    meetings = payload.get("meetings") or []
    if not meetings:
        return "暫未有可檢討的賽日戰績。"
    mt = next((m for m in meetings if m["date"] == target_date), meetings[0]) if target_date else meetings[0]
    races = mt["races"]
    n = len(races)

    v2_hits = sum(r["v2"]["hits"] for r in races)
    v2_w = sum(1 for r in races if r["v2"]["win_hit"])
    v2_p = sum(1 for r in races if r["v2"]["pla_hit"])
    v2_q = sum(r["v2"]["qin_pnl"] for r in races)

    hy_hits = sum(r["hybrid"]["hits"] for r in races)
    hy_w = sum(1 for r in races if r["hybrid"]["win_hit"])
    hy_p = sum(1 for r in races if r["hybrid"]["pla_hit"])
    hy_q = sum(r["hybrid"]["qin_pnl"] for r in races)

    stars = [r for r in races if r["is_star"]]
    s_hits = sum(r["v2"]["hits"] for r in stars)
    upsets = sum(1 for r in races if float(r.get("win_odds", 0)) >= 10.0)

    lines = [
        f"📊【賽後戰績日報 · v2.1/2.2】{mt['date']} {mt['venue_zh']}（{mt['course']}）",
        f"共 {n} 場｜10倍+頭馬：{upsets} 場（{'偏爆冷' if upsets >= 4 else '正常'}）",
        "",
        "🎯 當日總成績（嚴格零未來洩漏）：",
        f"• 無賠率 v2.1/2.2：頭4中 {v2_hits}/{n*4} ({v2_hits/(n*4)*100:.1f}%, {v2_hits/n:.2f}/場)｜首選W {v2_w}/{n}｜三甲 {v2_p}/{n}｜連贏1拖3 {v2_q:+.1f}",
        f"• +賠率混合(55/45)：頭4中 {hy_hits}/{n*4} ({hy_hits/(n*4)*100:.1f}%, {hy_hits/n:.2f}/場)｜首選W {hy_w}/{n}｜三甲 {hy_p}/{n}｜連贏1拖3 {hy_q:+.1f}",
        "",
        f"🔥 ★ 主力場表現（{s_hits}/{len(stars)*4} 中）：",
    ]
    for r in stars:
        p = "-".join(str(x) for x in r["v2"]["pred"])
        a = "-".join(str(x) for x in r["order"])
        m = r["v2"]
        tag = "中W" if m["win_hit"] else ("中P" if m["pla_hit"] else "")
        qtag = f" 中Q${r['divs']['qin']:.0f}" if m["qin_hit"] else ""
        lines.append(f"• R{r['race_no']} {r['distance']}m：預測[{p}] vs 實際[{a}] → {m['hits']}/4 {tag}{qtag}".rstrip())

    # Cumulative totals across all out-of-sample meetings
    all_rs = [r for m in meetings for r in m["races"]]
    cn = len(all_rs)
    cv2_h = sum(r["v2"]["hits"] for r in all_rs)
    cv2_q = sum(r["v2"]["qin_pnl"] for r in all_rs)
    chy_h = sum(r["hybrid"]["hits"] for r in all_rs)
    chy_p = sum(1 for r in all_rs if r["hybrid"]["pla_hit"])

    lines.extend([
        "",
        f"📈 累積總戰績（{payload['eval_meetings']} 個賽日 / {cn} 場）：",
        f"• 無賠率 v2：頭4 {cv2_h/(cn*4)*100:.1f}%｜連贏1拖3 {cv2_q:+.1f}",
        f"• 混合 55/45：頭4 {chy_h/(cn*4)*100:.1f}%｜首選三甲 {chy_p/cn*100:.1f}%",
        "",
        "📒 完整逐場明細：https://fungxxxxx.github.io/hkjc-top4-predictor/#history",
    ])
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser(description="HKJC 賽後自動同步賽果、更新戰績及發送 Telegram 日報")
    parser.add_argument("--send-telegram", action="store_true", help="有新完場賽日時，自動發送「賽後戰績日報」至 Telegram")
    parser.add_argument("--preview-latest", action="store_true", help="印出歷史庫最新賽日的賽後戰績日報預覽")
    parser.add_argument("--dry-run", action="store_true", help="只預覽，不實際發送 Telegram")
    args = parser.parse_args()

    _load_env_fallback()
    added_dates, _ = sync_cache()
    payload = rebuild_prediction_log_files()

    report_dates = added_dates
    if args.preview_latest and not report_dates and payload.get("meetings"):
        report_dates = [payload["meetings"][0]["date"]]

    if not report_dates:
        return

    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()

    for dt in report_dates:
        msg = format_post_race_report(payload, target_date=dt)
        print("\n" + msg)
        if args.send_telegram and not args.dry_run:
            if token and chat_id:
                send_telegram_message(token, chat_id, msg)
                print(f"\n✓ 已成功發送 {dt} 賽後戰績日報至 Telegram！")
            else:
                print("\n[略過] 未設定 TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"\n[錯誤] 賽後同步失敗：{exc}", file=sys.stderr)
        sys.exit(1)
