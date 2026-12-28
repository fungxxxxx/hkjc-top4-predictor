#!/usr/bin/env python3
"""
HKJC 賽前 10 分鐘自動重算 & Telegram 推播計時器 v2.1（獨立工具）
===================================================================
完全獨立於 hkjc-top4-predictor 之外，純 Python 3 標準庫（零 pip 依賴）。

v2.1 升級功能：
  1. 全面採用經 22 個賽日（118 場樣本外）驗證的 v2.1 無賠率模型（輸馬位＋同程前4率＋修正負磅／走位）
  2. 自動結合 217 場歷史賽果庫（history_cache.json，嚴格零未來洩漏）補齊馬匹真實輸馬位與走位風格
  3. 開跑前即時抓取香港天文台（HKO）10 分鐘實時風向／風速（沙田站／跑馬地鄰近站，失敗時自動後備 .env）
  4. 全日場次信心排序＋五班／高波動風險提示（自動標示 🔥 全日主力場 / 📌 參考場 / ⚠️ 高波動觀望）
  5. 附上「公平獨贏倍數（Fair Odds）」方便臨場對照馬會 App 賠率即睇 EV 值博率
  6. 新增 --summary / --send-summary（全日主力總覽一鍵推播）及 --only-stars（只推播主力場）

快速開始：
  1. 在 Telegram 搵你的 Bot (@hkjcaitoolsbot) 按 Start 或傳送任何一句訊息
  2. 執行：python3 race_alert.py --find-chat-id       （自動偵測並寫入 TELEGRAM_CHAT_ID 到 .env）
  3. 執行：python3 race_alert.py --summary            （預覽全日 v2.1 信心排名與主力場）
  4. 執行：python3 race_alert.py --send-summary       （立即發送全日主力總覽至 Telegram）
  5. 執行：python3 race_alert.py --race 3 --dry-run   （預覽第 3 場 v2.1 推播內容）
  6. 執行：python3 race_alert.py --refresh            （啟動自動計時守護程式，每場前 10 分鐘自動推播）
"""

from __future__ import annotations

import argparse
import csv
import io
import json
import os
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

HKT = timezone(timedelta(hours=8))
TOOL_DIR = Path(__file__).resolve().parent
DEFAULT_ENV_PATH = TOOL_DIR / ".env"
DEFAULT_STATE_PATH = TOOL_DIR / "sent_alerts.json"
DEFAULT_PREDICTOR_DIR = (
    TOOL_DIR.parent
    if (TOOL_DIR.parent / "model.py").exists()
    else (TOOL_DIR.parent / "hkjc-top4-predictor")
)

HKO_WIND_CSV_URL = "https://data.weather.gov.hk/weatherAPI/hko_data/regional-weather/latest_10min_wind_uc.csv"

WIND_LABELS = {
    "N": "北風", "NE": "東北風", "E": "東風", "SE": "東南風",
    "S": "南風", "SW": "西南風", "W": "西風", "NW": "西北風",
}

HKO_DIR_MAP = {
    "北": "N", "北偏東": "N", "東北偏北": "NE", "東北": "NE", "東北偏東": "NE",
    "東偏北": "E", "東": "E", "東偏南": "E", "東南偏東": "SE", "東南": "SE",
    "東南偏南": "SE", "南偏東": "S", "南": "S", "南偏西": "S", "西南偏南": "SW",
    "西南": "SW", "西南偏西": "SW", "西偏南": "W", "西": "W", "西偏北": "W",
    "西北偏西": "NW", "西北": "NW", "西北偏北": "NW", "北偏西": "N",
}


# ---------------------------------------------------------------------------
# .env helpers (zero dependency)
# ---------------------------------------------------------------------------
def load_env_file(path: Path) -> Dict[str, str]:
    values: Dict[str, str] = {}
    if not path.exists():
        return values
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        v = v.strip().strip('"').strip("'")
        values[k] = v
        os.environ.setdefault(k, v)
    return values


def set_env_value(path: Path, key: str, value: str) -> None:
    lines: List[str] = []
    if path.exists():
        lines = path.read_text(encoding="utf-8").splitlines()
    found = False
    new_lines: List[str] = []
    for ln in lines:
        if ln.strip().startswith(f"{key}="):
            new_lines.append(f"{key}={value}")
            found = True
        else:
            new_lines.append(ln)
    if not found:
        new_lines.append(f"{key}={value}")
    path.write_text("\n".join(new_lines) + "\n", encoding="utf-8")
    os.environ[key] = value


def get_setting(key: str, default: str = "") -> str:
    return os.environ.get(key, default).strip()


# ---------------------------------------------------------------------------
# Live HKO 10-minute wind fetcher (official Hong Kong Observatory open data)
# ---------------------------------------------------------------------------
def fetch_live_hko_wind(venue: str) -> Optional[Tuple[str, float, str]]:
    """
    Fetch real-time 10-minute average wind direction & speed (km/h) from HKO.
    Returns (wind_dir_code, wind_speed_kmh, station_label) or None on failure.
    """
    preferred_stations = (
        ["沙田", "大埔滘", "啟德", "京士柏"]
        if venue in ("ST", "AWT")
        else ["中環碼頭", "京士柏", "啟德", "黃竹坑"]
    )
    try:
        req = urllib.request.Request(HKO_WIND_CSV_URL, headers={"User-Agent": "hkjc-telegram-alert/2.1"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            text = resp.read().decode("utf-8-sig", errors="replace")
        rows_by_station: Dict[str, Tuple[str, str]] = {}
        reader = csv.reader(io.StringIO(text))
        for row in reader:
            if len(row) < 4 or row[0].startswith("日期"):
                continue
            station = row[1].strip()
            wdir_zh = row[2].strip()
            wspd_s = row[3].strip()
            rows_by_station[station] = (wdir_zh, wspd_s)

        for st in preferred_stations:
            if st not in rows_by_station:
                continue
            wdir_zh, wspd_s = rows_by_station[st]
            if wdir_zh in ("無風", "風向不定"):
                return "NE", 0.0, f"{st}站（{wdir_zh}）"
            code = HKO_DIR_MAP.get(wdir_zh)
            if code and wspd_s.replace(".", "", 1).isdigit():
                return code, float(wspd_s), f"{st}站"
    except Exception:
        return None
    return None


# ---------------------------------------------------------------------------
# Telegram Bot API helpers
# ---------------------------------------------------------------------------
def tg_request(token: str, method: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    url = f"https://api.telegram.org/bot{token}/{method}"
    data = None
    headers = {"User-Agent": "hkjc-telegram-alert/2.1"}
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json; charset=utf-8"
    req = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=20) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        body = e.read().decode("utf-8", errors="replace")
        raise RuntimeError(f"Telegram API HTTP {e.code}: {body[:300]}") from e
    except Exception as e:
        raise RuntimeError(f"Telegram 連線失敗: {e}") from e


def find_chat_id(token: str, env_path: Path) -> Optional[str]:
    res = tg_request(token, "getUpdates", {"limit": 20, "timeout": 1})
    if not res.get("ok"):
        raise RuntimeError(f"getUpdates 失敗: {res}")
    updates = res.get("result", [])
    for u in reversed(updates):
        msg = u.get("message") or u.get("edited_message") or u.get("channel_post") or u.get("my_chat_member") or {}
        chat = msg.get("chat") or {}
        cid = chat.get("id")
        if cid is not None:
            cid_str = str(cid)
            cname = chat.get("first_name") or chat.get("title") or chat.get("username") or ""
            print(f"✓ 偵測到 Telegram chat_id: {cid_str}（{cname}）")
            set_env_value(env_path, "TELEGRAM_CHAT_ID", cid_str)
            print(f"✓ 已自動寫入 {env_path}")
            return cid_str
    return None


def send_telegram_message(token: str, chat_id: str, text: str) -> Dict[str, Any]:
    return tg_request(
        token,
        "sendMessage",
        {
            "chat_id": chat_id,
            "text": text,
            "disable_web_page_preview": True,
        },
    )


# ---------------------------------------------------------------------------
# Predictor bridge (imports v2.1 model.py / update_racecard.py from sibling folder)
# ---------------------------------------------------------------------------
def load_predictor_modules(predictor_dir: Path):
    if not predictor_dir.exists():
        raise FileNotFoundError(f"找不到預測器資料夾: {predictor_dir}")
    p_str = str(predictor_dir)
    if p_str not in sys.path:
        sys.path.insert(0, p_str)
    import model  # type: ignore

    updater = None
    try:
        import update_racecard as updater_mod  # type: ignore
        updater = updater_mod
    except Exception:
        updater = None
    return model, updater


def _enrich_if_supported(dataset: Dict[str, Any], updater: Any) -> Dict[str, Any]:
    if updater is not None and hasattr(updater, "enrich_dataset_from_history"):
        try:
            updater.enrich_dataset_from_history(dataset)
        except Exception:
            pass
    return dataset


def load_dataset(predictor_dir: Path, custom_data_path: Optional[Path], refresh: bool, updater: Any) -> Dict[str, Any]:
    if custom_data_path and custom_data_path.exists() and not refresh:
        return _enrich_if_supported(json.loads(custom_data_path.read_text(encoding="utf-8")), updater)

    if refresh and updater is not None:
        try:
            print("[更新] 正在從香港賽馬會重新抓取最新排位表與騎練戰績...")
            ds = updater.fetch_full_meeting(None, None)
            _enrich_if_supported(ds, updater)
            data_dir = predictor_dir / "data"
            if data_dir.exists():
                (data_dir / "latest.json").write_text(json.dumps(ds, ensure_ascii=False, indent=2), encoding="utf-8")
            return ds
        except Exception as e:
            print(f"[警告] 即時抓取失敗，改用本地資料檔: {e}", file=sys.stderr)

    latest = predictor_dir / "data" / "latest.json"
    if latest.exists():
        return _enrich_if_supported(json.loads(latest.read_text(encoding="utf-8")), updater)
    fallback = predictor_dir / "data" / "hkjc_2026_12_23.json"
    if fallback.exists():
        return _enrich_if_supported(json.loads(fallback.read_text(encoding="utf-8")), updater)
    raise FileNotFoundError(f"找不到任何賽日資料 JSON（已檢查 {latest} 與 {fallback}）")


# ---------------------------------------------------------------------------
# Analysis, full-card ranking & Telegram message formatting (v2.1)
# ---------------------------------------------------------------------------
def parse_post_time_hkt(race: Dict[str, Any]) -> Optional[datetime]:
    date_s = str(race.get("date", "")).strip()
    time_s = str(race.get("time", "")).strip()
    if not date_s or not time_s or ":" not in time_s:
        return None
    try:
        y, mo, d = [int(x) for x in date_s.split("-")[:3]]
        hh, mm = [int(x) for x in time_s.split(":")[:2]]
        return datetime(y, mo, d, hh, mm, tzinfo=HKT)
    except Exception:
        return None


def resolve_wind(venue: str, fallback_dir: str, fallback_speed: float, use_live_wind: bool) -> Tuple[str, float, str]:
    if use_live_wind:
        live = fetch_live_hko_wind(venue)
        if live is not None:
            return live[0], live[1], f"天文台實時·{live[2]}"
    return fallback_dir, fallback_speed, "預設風向"


def evaluate_full_card(
    dataset: Dict[str, Any],
    model_mod: Any,
    wind_dir: str,
    wind_speed: float,
    mc_trials: int = 4000,
) -> Dict[int, Dict[str, Any]]:
    """Score every race on the card with v2.1 to get exact card-wide confidence rank & star tier."""
    date_seed = int(datetime.now(HKT).strftime("%Y%m%d"))
    results: Dict[int, Dict[str, Any]] = {}
    for rc in dataset.get("races", []):
        rno = int(rc["race_no"])
        res = model_mod.score_race(
            rc,
            dataset,
            wind_dir=wind_dir,
            wind_speed_kmh=wind_speed,
            going_override=rc.get("going"),
            mc_trials=mc_trials,
            seed=date_seed + rno,
        )
        conf = float(res.get("confidence", 50.0))
        cls_text = str(rc.get("class") or "")
        is_c5 = ("五班" in cls_text) or ("新馬" in cls_text)
        results[rno] = {
            "race": rc,
            "res": res,
            "conf": conf,
            "is_c5": is_c5,
            "card_rank": 0,
            "is_star": False,
        }

    ordered = sorted(results.values(), key=lambda x: (-x["conf"], x["race"]["race_no"]))
    n_total = len(ordered)
    star_count = 0
    for idx, item in enumerate(ordered, start=1):
        item["card_rank"] = idx
        item["card_total"] = n_total
        # Top-3 non-Class-5 races earn ★ 主力場
        if not item["is_c5"] and star_count < 3:
            item["is_star"] = True
            star_count += 1
    return results


def _horse_signal_line(h: Dict[str, Any]) -> str:
    bits: List[str] = []
    cd_rate = h.get("cd_top4_rate")
    if cd_rate is not None:
        bits.append(f"同程前4率 {int(round(float(cd_rate) * 100))}%")
    margins = h.get("recent_margins") or []
    if margins:
        m0 = float(margins[0])
        if m0 <= 0.1:
            bits.append("上仗勝出")
        elif m0 <= 2.0:
            bits.append(f"上仗僅負{m0:g}馬位")
        else:
            bits.append(f"上仗負{m0:g}馬位")
    rec = h.get("recent6") or []
    if rec:
        bits.append("近績 " + "/".join(str(x) for x in rec[:4]))
    else:
        bits.append("初出馬")
    return "｜".join(bits)


def analyze_and_format(
    race: Dict[str, Any],
    dataset: Dict[str, Any],
    model_mod: Any,
    wind_dir: str,
    wind_speed: float,
    lead_minutes: int,
    use_live_wind: bool = True,
    mc_trials: int = 5000,
    is_test: bool = False,
) -> Tuple[str, Dict[str, Any]]:
    meta = dataset.get("metadata", {})
    eff_dir, eff_speed, wind_src = resolve_wind(race.get("venue", "HV"), wind_dir, wind_speed, use_live_wind)

    card_map = evaluate_full_card(dataset, model_mod, eff_dir, eff_speed, mc_trials=mc_trials)
    rno = int(race["race_no"])
    info = card_map[rno]
    res = info["res"]
    ranks = res["rankings"]
    conf = info["conf"]
    card_rank = info["card_rank"]
    card_total = info["card_total"]
    is_star = info["is_star"]
    is_c5 = info["is_c5"]

    if is_star:
        tier_lbl = f"🔥 全日主力場（信心第 {card_rank}/{card_total}）"
    elif is_c5:
        tier_lbl = f"⚠️ 五班高波動場（信心第 {card_rank}/{card_total}｜建議觀望或極小注）"
    else:
        tier_lbl = f"📌 次選參考場（信心第 {card_rank}/{card_total}）"

    venue_zh = meta.get("venue_zh") or ("沙田" if race.get("venue") in ("ST", "AWT") else "跑馬地")
    wind_lbl = "無風" if eff_speed <= 0.5 else f"{WIND_LABELS.get(eff_dir.upper(), eff_dir)} {eff_speed:.0f} km/h"
    now_str = datetime.now(HKT).strftime("%H:%M")

    header_tag = "🧪【測試推播 · 模型 v2.1】" if is_test else f"⏰【開跑前 {lead_minutes} 分鐘重算 · v2.1】"
    lines = [
        f"{header_tag}",
        f"{race['name']}｜{race.get('time', '--:--')} 開跑",
        f"📍 {venue_zh} {race.get('course', '')} 賽道｜{race.get('distance', '')}m｜{race.get('class', '')}",
        f"🌤 場地：{res['going']}｜{wind_lbl}（{wind_src}｜直路逆風 {res['headwind_kmh']:+.1f} km/h）",
        f"🎯 信心 {conf:.1f}｜{tier_lbl}",
        f"🕒 運算時間：{now_str} HKT",
        "",
        "🏆 v2.1 無賠率頭 4 名預測（對照臨場賠率＞公平倍數即具值博率）：",
    ]

    medals = ["1️⃣", "2️⃣", "3️⃣", "4️⃣"]
    for i, h in enumerate(ranks[:4]):
        fair_win = round(100.0 / max(1.0, float(h["win_prob_pct"])), 1)
        sig = _horse_signal_line(h)
        lines.append(
            f"{medals[i]} {h['no']}號 {h['name']}（{h['jockey']}｜{h['draw']}檔｜{h['weight']}磅｜{h['style']}）\n"
            f"    頭4率 {h['top4_prob_pct']:.1f}%｜三甲 {h.get('place_prob_pct', 0):.1f}%｜獨贏 {h['win_prob_pct']:.1f}%（公平 {fair_win:.1f}倍）\n"
            f"    ↳ {sig}"
        )

    b = ranks[0]["no"]
    b_name = ranks[0]["name"]
    legs = ",".join(str(x["no"]) for x in ranks[1:4])
    box4 = ",".join(str(x["no"]) for x in ranks[:4])

    lines.append("")
    if is_star:
        lines.extend([
            "💰 主力場參考配置（HK$100 低抽水組合）：",
            f"• 連贏：{b}膽拖{legs}（3注 $30）",
            f"• 位置Q：{b}膽拖{legs}（3注 $30）",
            f"• 獨贏：{b}號 {b_name}（$20，若臨場賠率高於公平倍數）",
            f"• 位置：{b}號 {b_name}（$20）",
            f"• 進取四連環複式：{box4}（1注 $10）",
        ])
    elif is_c5:
        lines.extend([
            "🛡️ 五班高波動建議：",
            "• 回測顯示五班賽爆冷率最高，建議保留注碼留力 ★ 主力場。",
            f"• 若純娛樂小注：位置Q {b}膽拖{legs}（3注 $30）即可。",
        ])
    else:
        lines.extend([
            "💰 參考場輕注配置（HK$50）：",
            f"• 位置Q：{b}膽拖{legs}（3注 $30）",
            f"• 位置：{b}號 {b_name}（$20，留意臨場賠率值博率）",
        ])

    lines.append("")
    lines.append("※ v2.1 經 118 場樣本外回測校準｜請配合臨場賠率（EV>0）理性投注。")
    return "\n".join(lines), {"conf": conf, "is_star": is_star, "card_rank": card_rank, "top4": [h["no"] for h in ranks[:4]]}


def format_day_summary(
    dataset: Dict[str, Any],
    model_mod: Any,
    wind_dir: str,
    wind_speed: float,
    use_live_wind: bool = True,
) -> str:
    meta = dataset.get("metadata", {})
    venue = meta.get("venue", "HV")
    eff_dir, eff_speed, wind_src = resolve_wind(venue, wind_dir, wind_speed, use_live_wind)
    card_map = evaluate_full_card(dataset, model_mod, eff_dir, eff_speed, mc_trials=4000)

    venue_zh = meta.get("venue_zh") or ("沙田" if venue in ("ST", "AWT") else "跑馬地")
    wind_lbl = "無風" if eff_speed <= 0.5 else f"{WIND_LABELS.get(eff_dir.upper(), eff_dir)} {eff_speed:.0f} km/h"
    lines = [
        f"📋【全日主力總覽 · v2.1】{meta.get('meeting_date', '')} {venue_zh} {meta.get('course', '')} {meta.get('session', '')}",
        f"🌤 {wind_lbl}（{wind_src}）｜共 {len(card_map)} 場",
        "",
        "🔥 建議集中重心（Top-3 ★ 主力場）：",
    ]

    ordered = sorted(card_map.values(), key=lambda x: (-x["conf"], x["race"]["race_no"]))
    stars = [x for x in ordered if x["is_star"]]
    for item in stars:
        rc = item["race"]
        top4 = item["res"]["rankings"][:4]
        picks = " > ".join(f"{h['no']}號{h['name']}({h['top4_prob_pct']:.0f}%)" for h in top4)
        lines.append(f"★ R{rc['race_no']} {rc.get('time', '')}｜{rc['distance']}m｜信心 {item['conf']:.1f}\n   {picks}")

    lines.append("")
    lines.append("📊 全日各場順序一覽：")
    for rno in sorted(card_map.keys()):
        item = card_map[rno]
        rc = item["race"]
        tag = "★" if item["is_star"] else ("⚠️" if item["is_c5"] else "·")
        t4_nums = "-".join(str(h["no"]) for h in item["res"]["rankings"][:4])
        b1 = item["res"]["rankings"][0]
        lines.append(f"{tag} R{rno:<2} {rc.get('time','--:--')} {rc['distance']}m [信心{item['conf']:>4.1f}] 首選 {b1['no']}號{b1['name']}｜前4:[{t4_nums}]")

    lines.append("")
    lines.append("⏰ 開跑前 10 分鐘將自動以最新天氣重算並逐場推播！")
    return "\n".join(lines)


# ---------------------------------------------------------------------------
# Sent-state persistence
# ---------------------------------------------------------------------------
def load_sent_state(path: Path) -> Dict[str, str]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_sent_state(path: Path, state: Dict[str, str]) -> None:
    path.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")


# ---------------------------------------------------------------------------
# CLI commands
# ---------------------------------------------------------------------------
def print_schedule(dataset: Dict[str, Any], lead_minutes: int) -> None:
    meta = dataset.get("metadata", {})
    now = datetime.now(HKT)
    print(f"\n賽日：{meta.get('meeting_date')} {meta.get('venue_zh', '')} {meta.get('course', '')}（現時香港時間 {now.strftime('%Y-%m-%d %H:%M:%S')} HKT）")
    print(f"推播規則：每場開跑前 {lead_minutes} 分鐘自動以 v2.1 ＋ 天文台實時風向重算並發送 Telegram\n")
    for rc in dataset.get("races", []):
        post_dt = parse_post_time_hkt(rc)
        if not post_dt:
            print(f"  R{rc['race_no']:<2} {rc['name']} — 未有開跑時間")
            continue
        alert_dt = post_dt - timedelta(minutes=lead_minutes)
        status = "已過" if alert_dt <= now else f"距離 {int((alert_dt - now).total_seconds() // 60)} 分鐘"
        print(f"  R{rc['race_no']:<2} 開跑 {post_dt.strftime('%H:%M')} ｜ 推播 {alert_dt.strftime('%H:%M')} HKT ｜ {rc['name']} ({rc['distance']}m) [{status}]")
    print()


def main() -> None:
    parser = argparse.ArgumentParser(description="HKJC 每場賽前 10 分鐘自動重算 v2.1 + Telegram 推播計時器")
    parser.add_argument("--env", type=Path, default=DEFAULT_ENV_PATH, help=".env 設定檔路徑")
    parser.add_argument("--predictor-dir", type=Path, default=DEFAULT_PREDICTOR_DIR, help="hkjc-top4-predictor 資料夾路徑")
    parser.add_argument("--data", type=Path, help="指定賽日 JSON 路徑")
    parser.add_argument("--lead-minutes", type=int, default=10, help="開跑前幾分鐘推播（預設 10）")
    parser.add_argument("--wind-dir", default="", help="手動指定風向 N/NE/E/SE/S/SW/W/NW（指定時停用天文台實時風向）")
    parser.add_argument("--wind-speed", type=float, default=-1.0, help="手動指定風速 km/h")
    parser.add_argument("--no-live-wind", action="store_true", help="停用天文台實時風向，改用 .env 預設風向")
    parser.add_argument("--refresh", action="store_true", help="每次推播前先向馬會重新抓取最新排位與騎練數據")
    parser.add_argument("--only-stars", action="store_true", help="守護模式只推播 Top-3 ★ 主力場，跳過五班及低信心場次")
    parser.add_argument("--find-chat-id", action="store_true", help="自動偵測並儲存 TELEGRAM_CHAT_ID 到 .env")
    parser.add_argument("--schedule", action="store_true", help="顯示今日所有場次的推播時間表")
    parser.add_argument("--summary", action="store_true", help="在終端機顯示全日 v2.1 主力場總覽")
    parser.add_argument("--send-summary", action="store_true", help="立即發送全日 v2.1 主力場總覽到 Telegram")
    parser.add_argument("--send-test", action="store_true", help="立即發送第 1 場測試推播到 Telegram")
    parser.add_argument("--race", type=int, help="立即分析指定場次（預設印出；配合 --send 發送 Telegram）")
    parser.add_argument("--send", action="store_true", help="搭配 --race 使用，立即發送至 Telegram")
    parser.add_argument("--dry-run", action="store_true", help="只印出訊息不發送 Telegram")
    parser.add_argument("--once", action="store_true", help="只檢查並發送目前到期的推播後結束（適合系統 cron 使用）")
    args = parser.parse_args()

    load_env_file(args.env)
    token = get_setting("TELEGRAM_BOT_TOKEN")
    chat_id = get_setting("TELEGRAM_CHAT_ID")
    manual_wind = bool(args.wind_dir) or (args.wind_speed >= 0)
    use_live_wind = (not args.no_live_wind) and (not manual_wind)
    wind_dir = (args.wind_dir or get_setting("WIND_DIR", "NE")).upper()
    wind_speed = args.wind_speed if args.wind_speed >= 0 else float(get_setting("WIND_SPEED_KMH", "18"))
    lead_minutes = int(get_setting("LEAD_MINUTES", str(args.lead_minutes))) if args.lead_minutes == 10 else args.lead_minutes

    if args.find_chat_id:
        if not token:
            raise RuntimeError(f"未設定 TELEGRAM_BOT_TOKEN，請先在 {args.env} 填寫。")
        cid = find_chat_id(token, args.env)
        if not cid:
            print("尚未收到你的訊息。請先喺 Telegram 打開你的 Bot，按「Start」或傳送任何一句文字，然後再執行一次 --find-chat-id。")
            sys.exit(2)
        return

    model_mod, updater_mod = load_predictor_modules(args.predictor_dir)
    dataset = load_dataset(args.predictor_dir, args.data, refresh=args.refresh, updater=updater_mod)

    if args.schedule:
        print_schedule(dataset, lead_minutes)
        return

    if args.summary or args.send_summary:
        msg = format_day_summary(dataset, model_mod, wind_dir, wind_speed, use_live_wind=use_live_wind)
        print(msg)
        if args.send_summary and not args.dry_run:
            if not token or not chat_id:
                raise RuntimeError("尚未設定 TELEGRAM_BOT_TOKEN 或 TELEGRAM_CHAT_ID（請先執行 --find-chat-id）。")
            send_telegram_message(token, chat_id, msg)
            print("\n✓ 已成功發送全日主力總覽至 Telegram！")
        return

    if args.race is not None or args.send_test:
        target_no = args.race if args.race is not None else int(dataset["races"][0]["race_no"])
        race = next((r for r in dataset["races"] if int(r["race_no"]) == target_no), None)
        if not race:
            raise RuntimeError(f"找不到第 {target_no} 場賽事")
        msg, _ = analyze_and_format(
            race, dataset, model_mod, wind_dir, wind_speed, lead_minutes,
            use_live_wind=use_live_wind, is_test=args.send_test,
        )
        print(msg)
        if (args.send_test or args.send) and not args.dry_run:
            if not token or not chat_id:
                raise RuntimeError("尚未設定 TELEGRAM_BOT_TOKEN 或 TELEGRAM_CHAT_ID（請先執行 --find-chat-id）。")
            send_telegram_message(token, chat_id, msg)
            print("\n✓ 已成功發送至 Telegram！")
        return

    # Daemon / --once timer mode
    if not args.dry_run:
        if not token:
            raise RuntimeError(f"未設定 TELEGRAM_BOT_TOKEN，請先在 {args.env} 填寫。")
        if not chat_id:
            print("[提示] 尚未設定 TELEGRAM_CHAT_ID，嘗試自動偵測...")
            chat_id = find_chat_id(token, args.env) or ""
            if not chat_id:
                raise RuntimeError("請先在 Telegram 向你的 Bot 發送 /start 或任何訊息，再執行 python3 race_alert.py --find-chat-id")

    print("=" * 68)
    print("  HKJC 賽前 10 分鐘自動重算 & Telegram 推播計時器 (v2.1 + 天文台實時風向)")
    print("=" * 68)
    if args.only_stars:
        print("  [過濾模式] 已啟用 --only-stars：只推播全日 Top-3 ★ 主力場")
    print_schedule(dataset, lead_minutes)

    sent_state = load_sent_state(DEFAULT_STATE_PATH)
    last_check_date = dataset.get("metadata", {}).get("meeting_date", "")

    while True:
        now = datetime.now(HKT)
        today_str = now.strftime("%Y-%m-%d")

        if args.refresh and today_str != last_check_date:
            dataset = load_dataset(args.predictor_dir, args.data, refresh=True, updater=updater_mod)
            last_check_date = dataset.get("metadata", {}).get("meeting_date", today_str)

        next_alert_dt: Optional[datetime] = None
        for rc in dataset.get("races", []):
            key = f"{rc.get('date')}_R{rc.get('race_no')}"
            if key in sent_state:
                continue
            post_dt = parse_post_time_hkt(rc)
            if not post_dt:
                continue
            alert_dt = post_dt - timedelta(minutes=lead_minutes)

            # Fire if within [alert_dt, post_dt + 2min)
            if alert_dt <= now < post_dt + timedelta(minutes=2):
                print(f"\n[{now.strftime('%H:%M:%S HKT')}] 觸發 {rc['name']} 賽前重算推播 (v2.1)...")
                run_ds = (
                    load_dataset(args.predictor_dir, args.data, refresh=True, updater=updater_mod)
                    if args.refresh
                    else dataset
                )
                live_rc = next((r for r in run_ds["races"] if int(r["race_no"]) == int(rc["race_no"])), rc)
                msg, info = analyze_and_format(
                    live_rc, run_ds, model_mod, wind_dir, wind_speed, lead_minutes,
                    use_live_wind=use_live_wind,
                )
                if args.only_stars and not info["is_star"]:
                    print(f"  ↳ 略過非主力場（信心 {info['conf']:.1f}，第 {info['card_rank']} 位）")
                elif args.dry_run:
                    print(msg)
                else:
                    send_telegram_message(token, chat_id, msg)
                    print(f"✓ 已發送 {rc['name']} v2.1 預測至 Telegram！")
                sent_state[key] = now.isoformat()
                save_sent_state(DEFAULT_STATE_PATH, sent_state)
            elif alert_dt > now:
                if next_alert_dt is None or alert_dt < next_alert_dt:
                    next_alert_dt = alert_dt

        if args.once:
            break

        if next_alert_dt is None:
            print(f"[{now.strftime('%H:%M:%S HKT')}] 今日所有場次推播已完成（或已過時），60 分鐘後再檢查新賽日...")
            time.sleep(3600)
        else:
            wait_sec = max(5.0, min(60.0, (next_alert_dt - datetime.now(HKT)).total_seconds()))
            time.sleep(wait_sec)


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        print("\n已手動停止計時器。")
    except Exception as exc:
        print(f"\n[錯誤] {exc}", file=sys.stderr)
        sys.exit(1)
