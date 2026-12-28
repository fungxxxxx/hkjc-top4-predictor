#!/usr/bin/env python3
"""
HKJC 真實賽果與官方派彩自動抓取工具（零外部套件，純 Python 3 標準庫）
==================================================================
功能：
  1. 自動從香港賽馬會 (racing.hkjc.com) 抓取指定賽日（預設讀 data/latest.json）已跑完場次的官方頭 4 名及全部彩池派彩
  2. 精準對應 獨贏、位置 (冠/亞/季)、連贏、位置Q (1-2 / 1-3 / 2-3)、四連環、四重彩 官方每 $10 派彩
  3. 儲存 data/results_latest.json（及 data/results_YYYY_MM_DD.json）
  4. 自動把最新官方賽果寫入 hkjc_arcade_betslip.html 與 index.html，打開網頁按一鍵即可自動派彩結算（免手動輸入！）

使用方式：
  python3 fetch_results.py                               # 自動抓取目前 data/latest.json 賽日已跑完場次
  python3 fetch_results.py --date 2026/12/20 --venue ST  # 指定日期與馬場抓取賽果
  python3 fetch_results.py --race 1                      # 只抓指定場次（賽後即刻結算單場）
"""

from __future__ import annotations

import argparse
import json
import re
import sys
import time
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from update_racecard import BASE_DIR, DATA_DIR, TableParser, fetch_html, replace_js_const

HKJC_RESULTS_URL = "https://racing.hkjc.com/zh-hk/local/information/localresults"


def parse_money(raw: str) -> float:
    s = (raw or "").replace(",", "").replace("$", "").strip()
    m = re.search(r"\d+(?:\.\d+)?", s)
    return float(m.group(0)) if m else 0.0


def parse_combo_nums(raw: str) -> List[int]:
    return [int(x) for x in re.findall(r"\d+", raw or "")]


def parse_result_page(html: str, race_no: int, expected_date_iso: Optional[str] = None) -> Optional[Dict[str, Any]]:
    """Parse one finished HKJC localresults page into {order, divs, top4Names}, verifying date & race number."""
    if "派彩" not in html or "獨贏" not in html:
        return None

    # Guard against HKJC silently falling back to the previous completed meeting/Race 1
    if expected_date_iso:
        m_dt = re.search(r"賽事日期:\s*(\d{2})/(\d{2})/(\d{4})", html)
        if not m_dt:
            return None
        dd, mm, yyyy = m_dt.group(1), m_dt.group(2), m_dt.group(3)
        page_date_iso = f"{yyyy}-{mm}-{dd}"
        if page_date_iso != expected_date_iso:
            return None

    m_rn = re.search(r"第\s*(\d+)\s*場\s*\(", html)
    if m_rn and int(m_rn.group(1)) != int(race_no):
        return None

    tp = TableParser()
    tp.feed(html)

    # 1. Parse finishing order table (名次 | 馬號 | 馬名 | ...)
    order: List[int] = []
    top4_names: List[str] = []
    for tbl in tp.tables:
        if not tbl["rows"]:
            continue
        hdr = tbl["rows"][0]
        if "名次" in hdr and "馬號" in hdr and "馬名" in hdr:
            i_pos = hdr.index("名次")
            i_no = hdr.index("馬號")
            i_name = hdr.index("馬名")
            for row in tbl["rows"][1:]:
                if len(row) <= max(i_pos, i_no, i_name):
                    continue
                pos_s = re.sub(r"[^\d]", "", row[i_pos])
                no_s = re.sub(r"[^\d]", "", row[i_no])
                if pos_s.isdigit() and no_s.isdigit():
                    pos = int(pos_s)
                    if 1 <= pos <= 4 and len(order) < 4:
                        hno = int(no_s)
                        if hno not in order:
                            order.append(hno)
                            clean_nm = re.sub(r"\s*\([^)]*\)\s*", "", row[i_name]).strip()
                            top4_names.append(clean_nm)
            if len(order) >= 4:
                break

    if len(order) < 4:
        return None

    r1, r2, r3, r4 = order[:4]
    divs: Dict[str, float] = {
        "win": 0.0,
        "p1": 0.0,
        "p2": 0.0,
        "p3": 0.0,
        "qin": 0.0,
        "qp12": 0.0,
        "qp13": 0.0,
        "qp23": 0.0,
        "f4": 0.0,
        "qtt": 0.0,
    }

    # 2. Parse dividend table (彩池 | 勝出組合 | 派彩 (HK$))
    div_table = None
    for tbl in tp.tables:
        if any("彩池" in " ".join(r) and "勝出組合" in " ".join(r) for r in tbl["rows"][:3]):
            div_table = tbl
            break

    if div_table:
        cur_pool = ""
        known_pools = ("獨贏", "位置", "連贏", "位置Q", "二重彩", "三重彩", "單T", "四連環", "四重彩")
        for row in div_table["rows"]:
            if not row or "彩池" in row[0] or "派彩" in row[0]:
                continue
            # Rows after a rowspan cell only have 2 columns: [combo, dividend]
            if len(row) >= 3 and any(row[0].strip() == p for p in known_pools):
                cur_pool = row[0].strip()
                combo_str, pay_str = row[1], row[2]
            elif len(row) == 2 and cur_pool:
                combo_str, pay_str = row[0], row[1]
            elif len(row) >= 3:
                cur_pool = row[0].strip()
                combo_str, pay_str = row[1], row[2]
            else:
                continue

            nums = parse_combo_nums(combo_str)
            pay = parse_money(pay_str)
            if pay <= 0:
                continue

            if cur_pool == "獨贏":
                if not divs["win"] or (nums and nums[0] == r1):
                    divs["win"] = pay
            elif cur_pool == "位置" and len(nums) == 1:
                if nums[0] == r1:
                    divs["p1"] = pay
                elif nums[0] == r2:
                    divs["p2"] = pay
                elif nums[0] == r3:
                    divs["p3"] = pay
            elif cur_pool == "連贏":
                if not divs["qin"] or set(nums) == {r1, r2}:
                    divs["qin"] = pay
            elif cur_pool == "位置Q" and len(nums) == 2:
                pair = set(nums)
                if pair == {r1, r2}:
                    divs["qp12"] = pay
                elif pair == {r1, r3}:
                    divs["qp13"] = pay
                elif pair == {r2, r3}:
                    divs["qp23"] = pay
            elif cur_pool == "四連環":
                if not divs["f4"]:
                    divs["f4"] = pay
            elif cur_pool == "四重彩":
                if not divs["qtt"]:
                    divs["qtt"] = pay

    return {
        "race_no": race_no,
        "order": order[:4],
        "top4_names": top4_names[:4],
        "divs": divs,
        "fetched_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
    }


def detect_meeting_from_latest() -> Tuple[str, str, Dict[int, str]]:
    """Read active meeting date, venue, and race_no -> short_id map from data/latest.json."""
    latest = DATA_DIR / "latest.json"
    if not latest.exists():
        latest = DATA_DIR / "hkjc_2026_12_23.json"
    if latest.exists():
        d = json.loads(latest.read_text(encoding="utf-8"))
        meta = d.get("metadata", {})
        date_iso = meta.get("meeting_date", datetime.now().strftime("%Y-%m-%d"))
        venue = meta.get("venue", "HV")
        if venue == "AWT":
            venue = "ST"
        id_map: Dict[int, str] = {}
        for rc in d.get("races", []):
            rno = int(rc["race_no"])
            sid = rc.get("short_id") or f"{rc['venue']}_R{rno}"
            id_map[rno] = sid
        return date_iso, venue, id_map
    return datetime.now().strftime("%Y-%m-%d"), "HV", {}


def fetch_meeting_results(date_str: str, venue: str, id_map: Dict[int, str], only_race: Optional[int] = None) -> Dict[str, Any]:
    date_slash = date_str.replace("-", "/")
    date_iso = date_str.replace("/", "-")
    venue_up = "ST" if venue.upper() == "AWT" else venue.upper()

    if only_race:
        race_nos = [only_race]
    elif id_map:
        race_nos = sorted(id_map.keys())
    else:
        # Discover race count from Race 1 page
        html1 = fetch_html(f"{HKJC_RESULTS_URL}?racedate={date_slash}&Racecourse={venue_up}&RaceNo=1")
        nums = sorted({1, *(int(x) for x in re.findall(r"RaceNo=(\d+)", html1, re.I))})
        race_nos = nums

    print(f"[1/3] 正在抓取 {date_iso} ({venue_up}) 官方賽果與派彩（檢查第 {race_nos[0]}–{race_nos[-1]} 場）...")
    results_by_id: Dict[str, Any] = {}
    for idx, rno in enumerate(race_nos):
        url = f"{HKJC_RESULTS_URL}?racedate={date_slash}&Racecourse={venue_up}&RaceNo={rno}"
        html = fetch_html(url)
        if idx > 0:
            time.sleep(0.15)
        parsed = parse_result_page(html, rno, expected_date_iso=date_iso)
        rid = id_map.get(rno) or f"{venue_up}_R{rno}"
        if parsed:
            parsed["race_id"] = rid
            parsed["date"] = date_iso
            results_by_id[rid] = parsed
            o = "-".join(map(str, parsed["order"]))
            dv = parsed["divs"]
            print(
                f"      ✓ R{rno:<2} ({rid}): 頭4 [{o}] | 獨贏 ${dv['win']:.1f} | 連贏 ${dv['qin']:.1f} | "
                f"位置Q ${dv['qp12']:.1f}/${dv['qp13']:.1f}/${dv['qp23']:.1f} | 四連環 ${dv['f4']:.0f}"
            )
        else:
            print(f"      · R{rno:<2} ({rid}): 尚未有官方賽果／未開跑")

    return {
        "meeting_date": date_iso,
        "venue": venue_up,
        "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "results": results_by_id,
    }


def sync_results_into_htmls(payload: Dict[str, Any]) -> None:
    """Embed OFFICIAL_RESULTS into hkjc_arcade_betslip.html and index.html so offline browsers have instant 1-click settlement."""
    res_map = payload.get("results", {})
    js_json = json.dumps(res_map, ensure_ascii=False)

    for fname in ("hkjc_arcade_betslip.html", "index.html"):
        fpath = BASE_DIR / fname
        if not fpath.exists():
            continue
        html = fpath.read_text(encoding="utf-8")
        if "const OFFICIAL_RESULTS =" in html:
            html = replace_js_const(html, "OFFICIAL_RESULTS", js_json)
            fpath.write_text(html, encoding="utf-8")
            print(f"      ✓ 已將 {len(res_map)} 場官方賽果同步寫入 {fname}")


def main() -> None:
    parser = argparse.ArgumentParser(description="自動從香港賽馬會抓取真實賽果與官方派彩，同步至離線網頁一鍵結算")
    parser.add_argument("--date", help="指定賽日 (例如 2026/12/23；省略則自動讀取 data/latest.json 的賽日)")
    parser.add_argument("--venue", choices=["ST", "HV", "st", "hv"], help="指定馬場 ST=沙田 / HV=跑馬地")
    parser.add_argument("--race", type=int, help="只抓指定單一場次 (例如 --race 1)")
    args = parser.parse_args()

    print("=" * 68)
    print("  HKJC 真實賽果與官方派彩 · 自動抓取結算工具")
    print("=" * 68)

    default_date, default_venue, id_map = detect_meeting_from_latest()
    target_date = args.date or default_date
    target_venue = (args.venue or default_venue).upper()
    if args.date and args.date.replace("/", "-") != default_date:
        id_map = {}

    payload = fetch_meeting_results(target_date, target_venue, id_map, only_race=args.race)

    DATA_DIR.mkdir(exist_ok=True)
    # Merge with existing results_latest.json if same meeting_date (useful when fetching --race 1, then --race 2)
    latest_res_path = DATA_DIR / "results_latest.json"
    if latest_res_path.exists():
        try:
            prev = json.loads(latest_res_path.read_text(encoding="utf-8"))
            if prev.get("meeting_date") == payload["meeting_date"]:
                merged = dict(prev.get("results", {}))
                merged.update(payload["results"])
                payload["results"] = merged
        except Exception:
            pass

    date_tag = payload["meeting_date"].replace("-", "_")
    dated_path = DATA_DIR / f"results_{date_tag}.json"
    dated_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    latest_res_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[2/3] 已儲存 {dated_path.name} 與 results_latest.json（共 {len(payload['results'])} 場已完場賽果）")

    print("[3/3] 正在同步官方賽果至離線網頁...")
    sync_results_into_htmls(payload)

    if payload["results"]:
        print("\n完成！請重新整理 hkjc_arcade_betslip.html 或 index.html，按「一鍵自動結算官方賽果」即可自動計回報！")
    else:
        print("\n提示：今日賽事尚未有已公布的官方賽果，請於頭場跑完並公布派彩後再雙擊執行即可！")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[錯誤] 抓取賽果失敗：{e}", file=sys.stderr)
        sys.exit(1)
