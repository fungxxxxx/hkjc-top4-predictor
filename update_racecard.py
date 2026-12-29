#!/usr/bin/env python3
"""
HKJC 一鍵自動更新賽日排位表與模型腳本（零外部套件依賴，純 Python 3 標準庫）
==========================================================================
功能：
  1. 自動從香港賽馬會 (racing.hkjc.com) 抓取最新賽日（跑馬地 / 沙田 / 全天候）全部場次排位表
  2. 自動抓取最新 2026/27 馬季騎師榜與練馬師榜戰績
  3. 執行 model.py 無賠率 8 因子 + Plackett-Luce 模型重算全部場次頭 4 名機率與信心指數
  4. 自動同步更新全部 4 個離線網頁 + 資料檔（毋須安裝 Node.js）：
       - index.html                (無賠率頭4名預測分析器)
       - hkjc_arcade_betslip.html  (8-bit 像素模擬落注終端)
       - hkjc_triple_trio_ev.html  (三T 多寶值博率計算器)
       - hkjc_3d_racing_game.html  (Three.js 3D 跑馬遊戲)
       - data/hkjc_YYYY_MM_DD.json & data/latest.json

使用方式：
  python3 update_racecard.py                               # 自動抓取馬會下一個賽日（星期三/星期日）
  python3 update_racecard.py --date 2026/12/27 --venue ST  # 指定日期與馬場 (ST=沙田, HV=跑馬地)
  python3 update_racecard.py --from-json data/latest.json  # 離線由現有 JSON 重新計算並同步網頁
"""

from __future__ import annotations

import argparse
import html as html_lib
import json
import re
import sys
import time
import urllib.error
import urllib.request
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from model import score_race

BASE_DIR = Path(__file__).resolve().parent
DATA_DIR = BASE_DIR / "data"

HKJC_RACECARD_URL = "https://racing.hkjc.com/zh-hk/local/information/racecard"
HKJC_JOCKEY_URL = "https://racing.hkjc.com/zh-hk/local/information/jockeyranking"
HKJC_TRAINER_URL = "https://racing.hkjc.com/zh-hk/local/information/trainerranking"

HEADERS = {
    "User-Agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
    ),
    "Accept-Language": "zh-HK,zh;q=0.9,en;q=0.8",
}

DEFAULT_TRACKS: Dict[str, Any] = {
    "HV": {
        "name": "跑馬地 (Happy Valley)",
        "home_straight_bearing_deg": 15,
        "home_straight_m": {"A": 312, "A+2": 310, "B": 310, "B+2": 310, "C": 310, "C+3": 310},
        "width_m": {"A": 30.5, "A+2": 28.5, "B": 26.5, "B+2": 24.5, "C": 22.5, "C+3": 19.5},
        "standard_times_sec": {"1000": 57.1, "1200": 69.9, "1650": 100.1, "1800": 109.6, "2200": 136.5},
    },
    "ST": {
        "name": "沙田草地 (Sha Tin Turf)",
        "home_straight_bearing_deg": 35,
        "home_straight_m": {"A": 430, "A+2": 430, "A+3": 430, "B": 430, "B+2": 430, "C": 430, "C+3": 430},
        "width_m": {"A": 30.5, "A+2": 28.5, "A+3": 27.5, "B": 26.0, "B+2": 24.0, "C": 21.3, "C+3": 18.3},
        "standard_times_sec": {
            "1000": 56.5, "1200": 69.2, "1400": 82.0, "1600": 94.8,
            "1800": 107.8, "2000": 121.8, "2200": 135.0, "2400": 147.8,
        },
    },
    "AWT": {
        "name": "沙田全天候跑道 (Sha Tin AWT)",
        "home_straight_bearing_deg": 35,
        "home_straight_m": {"AWT": 365},
        "width_m": {"AWT": 22.8},
        "standard_times_sec": {"1200": 68.9, "1650": 99.1, "1800": 108.9, "2000": 122.4, "2400": 149.2},
    },
}

DEFAULT_DRAW_TOP4_PCT: Dict[str, Dict[str, int]] = {
    "HV_C+3_1200": {"1": 45, "2": 49, "3": 35, "4": 37, "5": 49, "6": 34, "7": 30, "8": 28, "9": 29, "10": 23, "11": 24, "12": 24},
    "HV_C+3_1650": {"1": 44, "2": 43, "3": 33, "4": 30, "5": 39, "6": 43, "7": 35, "8": 27, "9": 38, "10": 26, "11": 22, "12": 35},
    "HV_C+3_2200": {"1": 57, "2": 43, "3": 29, "4": 71, "5": 29, "6": 29, "7": 43, "8": 17, "9": 50, "10": 20, "11": 33, "12": 33},
    "HV_TURF_1000": {"1": 42, "2": 44, "3": 40, "4": 38, "5": 36, "6": 35, "7": 33, "8": 31, "9": 29, "10": 27, "11": 25, "12": 23},
    "HV_TURF_1200": {"1": 44, "2": 46, "3": 38, "4": 37, "5": 42, "6": 34, "7": 31, "8": 29, "9": 28, "10": 25, "11": 24, "12": 23},
    "HV_TURF_1650": {"1": 43, "2": 42, "3": 36, "4": 34, "5": 38, "6": 39, "7": 34, "8": 29, "9": 33, "10": 27, "11": 24, "12": 28},
    "HV_TURF_1800": {"1": 42, "2": 40, "3": 37, "4": 36, "5": 35, "6": 34, "7": 33, "8": 31, "9": 30, "10": 28, "11": 26, "12": 25},
    "ST_TURF_1000": {"1": 22, "2": 24, "3": 25, "4": 26, "5": 28, "6": 30, "7": 31, "8": 33, "9": 35, "10": 37, "11": 39, "12": 41, "13": 42, "14": 44},
    "ST_TURF_1200": {"1": 38, "2": 39, "3": 37, "4": 36, "5": 35, "6": 34, "7": 33, "8": 32, "9": 31, "10": 30, "11": 28, "12": 26, "13": 25, "14": 24},
    "ST_TURF_1400": {"1": 36, "2": 37, "3": 36, "4": 35, "5": 35, "6": 34, "7": 34, "8": 32, "9": 31, "10": 30, "11": 29, "12": 28, "13": 27, "14": 26},
    "ST_TURF_1600": {"1": 37, "2": 36, "3": 35, "4": 35, "5": 34, "6": 34, "7": 33, "8": 32, "9": 31, "10": 30, "11": 29, "12": 28, "13": 26, "14": 25},
    "ST_TURF_1800": {"1": 36, "2": 36, "3": 35, "4": 34, "5": 34, "6": 33, "7": 32, "8": 32, "9": 31, "10": 30, "11": 29, "12": 28, "13": 27, "14": 26},
    "ST_TURF_2000": {"1": 38, "2": 37, "3": 35, "4": 34, "5": 34, "6": 33, "7": 32, "8": 31, "9": 30, "10": 29, "11": 28, "12": 27, "13": 26, "14": 25},
    "AWT_AWT_1200": {"1": 37, "2": 38, "3": 37, "4": 36, "5": 35, "6": 34, "7": 33, "8": 31, "9": 30, "10": 29, "11": 27, "12": 25},
    "AWT_AWT_1650": {"1": 39, "2": 38, "3": 36, "4": 35, "5": 34, "6": 33, "7": 32, "8": 31, "9": 29, "10": 28, "11": 26, "12": 25},
}


class TableParser(HTMLParser):
    """Minimal stdlib HTML table extractor supporting nested tables cleanly."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tables: List[Dict[str, Any]] = []
        self._stack: List[Dict[str, Any]] = []

    def handle_starttag(self, tag: str, attrs: List[Tuple[str, Optional[str]]]) -> None:
        t = tag.lower()
        ad = {k.lower(): (v or "") for k, v in attrs}
        if t == "table":
            tbl = {"id": ad.get("id", ""), "class": ad.get("class", ""), "rows": [], "_row": None, "_cell": None}
            self._stack.append(tbl)
        elif self._stack:
            cur = self._stack[-1]
            if t == "tr":
                cur["_row"] = []
            elif t in ("td", "th") and cur["_row"] is not None:
                cur["_cell"] = []

    def handle_endtag(self, tag: str) -> None:
        t = tag.lower()
        if not self._stack:
            return
        cur = self._stack[-1]
        if t in ("td", "th") and cur["_cell"] is not None:
            txt = re.sub(r"\s+", " ", "".join(cur["_cell"])).strip()
            cur["_row"].append(txt)
            cur["_cell"] = None
        elif t == "tr" and cur["_row"] is not None:
            if cur["_row"]:
                cur["rows"].append(cur["_row"])
            cur["_row"] = None
        elif t == "table":
            done = self._stack.pop()
            self.tables.append({"id": done["id"], "class": done["class"], "rows": done["rows"]})

    def handle_data(self, data: str) -> None:
        if self._stack and self._stack[-1]["_cell"] is not None:
            self._stack[-1]["_cell"].append(data)


def fetch_html(url: str, retries: int = 3) -> str:
    last_err: Optional[Exception] = None
    for attempt in range(retries):
        try:
            req = urllib.request.Request(url, headers=HEADERS)
            with urllib.request.urlopen(req, timeout=20) as resp:
                return resp.read().decode("utf-8", errors="replace")
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_err = exc
            time.sleep(0.8 * (attempt + 1))
    raise RuntimeError(f"無法連線至 {url}：{last_err}")


def safe_int(val: str, default: int = 0) -> int:
    m = re.search(r"-?\d+", (val or "").replace(",", ""))
    return int(m.group(0)) if m else default


def clean_jockey_name(raw: str) -> str:
    # Strip apprentice allowance like "鍾易禮(-2)" -> "鍾易禮"
    return re.sub(r"\s*\([^)]*\)\s*", "", (raw or "")).strip()


def parse_recent6(raw: str) -> List[int]:
    out: List[int] = []
    for part in re.split(r"[/\-\s]+", (raw or "").strip()):
        if part.isdigit():
            v = int(part)
            if 1 <= v <= 16:
                out.append(v)
    return out[:6]


def infer_style(gear: str, draw: int, distance: int, recent6: List[int], known_style: Optional[str]) -> str:
    if known_style in ("領放", "前置", "居中", "後上"):
        return known_style
    g = (gear or "").upper()
    score = 0
    if any(k in g for k in ("B", "CP", "V", "P")) and not g.startswith("B-"):
        score += 1
    if draw <= 3:
        score += 1
    elif draw >= 10:
        score -= 1
    if distance <= 1200:
        score += 1
    elif distance >= 1800:
        score -= 1
    if recent6 and recent6[0] <= 3:
        score += 1
    if score >= 3:
        return "領放"
    if score >= 1:
        return "前置"
    if score == 0:
        return "居中"
    return "後上"


def load_known_styles() -> Dict[str, str]:
    styles: Dict[str, str] = {}
    if not DATA_DIR.exists():
        return styles
    for p in sorted(DATA_DIR.glob("*.json")):
        if p.name in ("history_cache.json", "results_latest.json") or p.name.startswith("results_"):
            continue
        try:
            d = json.loads(p.read_text(encoding="utf-8"))
            for rc in d.get("races", []):
                for h in rc.get("horses", []):
                    if h.get("name") and h.get("style"):
                        styles[h["name"]] = h["style"]
        except Exception:
            continue
    return styles


def enrich_dataset_from_history(dataset: Dict[str, Any]) -> int:
    """
    Enrich horses with real beaten margins, same-distance Top-4 rate, and true early running style
    from data/history_cache.json (STRICTLY filtering dates < race_date so zero lookahead!).
    """
    cache_path = DATA_DIR / "history_cache.json"
    if not cache_path.exists():
        return 0
    try:
        hist_races = json.loads(cache_path.read_text(encoding="utf-8")).get("races", [])
    except Exception:
        return 0

    enriched_count = 0
    for rc in dataset.get("races", []):
        race_date = rc.get("date") or dataset.get("metadata", {}).get("meeting_date", "9999-99-99")
        race_dist = int(rc.get("distance", 1200))
        # Build strictly-prior history index for this race date
        by_key: Dict[str, List[Dict[str, Any]]] = {}
        for hr in hist_races:
            if hr.get("date", "") >= race_date:
                continue
            fn = max(2, len(hr.get("runners", [])))
            for r in hr.get("runners", []):
                rec = {
                    "date": hr["date"],
                    "distance": int(hr.get("distance", 1200)),
                    "pos": int(r.get("pos", 12)),
                    "margin": float(r.get("margin", 6.0)),
                    "run_pos": r.get("run_pos") or [],
                    "field_n": fn,
                }
                if r.get("brand"):
                    by_key.setdefault(r["brand"], []).append(rec)
                if r.get("name"):
                    by_key.setdefault(r["name"], []).append(rec)

        for h in rc.get("horses", []):
            recs = by_key.get(h.get("brand") or "") or by_key.get(h.get("name") or "") or []
            if not recs:
                continue
            recs_sorted = sorted(recs, key=lambda x: x["date"], reverse=True)
            h["recent_margins"] = [round(x["margin"], 2) for x in recs_sorted[:6]]
            cd_runs = [x for x in recs_sorted if abs(x["distance"] - race_dist) <= 200]
            if cd_runs:
                h["cd_top4_rate"] = round(sum(1 for x in cd_runs if x["pos"] <= 4) / len(cd_runs), 3)
            early_fracs = [
                (x["run_pos"][0] - 1) / max(1, x["field_n"] - 1)
                for x in recs_sorted[:6]
                if x["run_pos"]
            ]
            if early_fracs:
                ep = round(sum(early_fracs) / len(early_fracs), 3)
                h["true_early_pct"] = ep
                if ep <= 0.22:
                    h["style"] = "領放"
                elif ep <= 0.45:
                    h["style"] = "前置"
                elif ep <= 0.72:
                    h["style"] = "居中"
                else:
                    h["style"] = "後上"
            enriched_count += 1
    return enriched_count


def parse_ranking_table(html: str, is_jockey: bool) -> Tuple[List[Dict[str, Any]], Optional[str]]:
    as_of = None
    m_date = re.search(r"截至賽事日[)）]?[:：]\s*(\d{1,2})/(\d{1,2})/(\d{4})", html)
    if m_date:
        d, mo, y = int(m_date.group(1)), int(m_date.group(2)), int(m_date.group(3))
        as_of = f"{y:04d}-{mo:02d}-{d:02d}"

    tp = TableParser()
    tp.feed(html)
    records: List[Dict[str, Any]] = []
    for tbl in tp.tables:
        header_idx = -1
        for i, row in enumerate(tbl["rows"][:5]):
            joined = " ".join(row)
            if "冠" in joined and "亞" in joined and ("總出賽次數" in joined or "出馬總數" in joined):
                header_idx = i
                break
        if header_idx < 0:
            continue
        for row in tbl["rows"][header_idx + 1 :]:
            if len(row) < 7:
                continue
            name = row[0].strip()
            if not name or name in ("在港現役騎師", "在港現役練馬師", "其他", "騎師", "練馬師"):
                continue
            runs = safe_int(row[6], 0)
            if runs <= 0:
                continue
            records.append(
                {
                    "name": name,
                    "win": safe_int(row[1]),
                    "second": safe_int(row[2]),
                    "third": safe_int(row[3]),
                    "fourth": safe_int(row[4]),
                    "fifth": safe_int(row[5]),
                    "runs": runs,
                    "prize_hkd": safe_int(row[7]) if len(row) > 7 else 0,
                }
            )
        if records:
            break
    return records, as_of


def parse_race_page(html: str, fallback_race_no: int, known_styles: Dict[str, str]) -> Optional[Dict[str, Any]]:
    # 1. Extract race header info inside <div class="f_fs13">
    m_hdr = re.search(r'<div[^>]*class="[^"]*f_fs13[^"]*"[^>]*>([\s\S]*?)</div>', html, re.I)
    hdr_raw = m_hdr.group(1) if m_hdr else html[:4000]
    hdr_lines = [
        re.sub(r"\s+", " ", html_lib.unescape(re.sub(r"<[^>]+>", " ", line))).strip()
        for line in re.split(r"<br\s*/?>", hdr_raw, flags=re.I)
    ]
    hdr_lines = [ln for ln in hdr_lines if ln]
    hdr_all = " | ".join(hdr_lines)

    m_title = re.search(r"第\s*(\d+)\s*場\s*[-－–]\s*([^\s|]+(?:\s+[^\s|]+)*)", hdr_lines[0] if hdr_lines else hdr_all)
    race_no = int(m_title.group(1)) if m_title else fallback_race_no
    race_title_name = m_title.group(2).strip() if m_title else f"第{race_no}場"
    race_name = f"第{race_no}場 {race_title_name}"

    m_dt = re.search(r"(\d{4})年(\d{1,2})月(\d{1,2})日", hdr_all)
    date_iso = (
        f"{int(m_dt.group(1)):04d}-{int(m_dt.group(2)):02d}-{int(m_dt.group(3)):02d}"
        if m_dt
        else datetime.now().strftime("%Y-%m-%d")
    )
    m_time = re.search(r"\b(\d{1,2}:\d{2})\b", hdr_all)
    race_time = m_time.group(1) if m_time else ""

    is_awt = "全天候" in hdr_all or "泥地" in hdr_all
    if is_awt:
        venue = "AWT"
    elif "沙田" in hdr_all:
        venue = "ST"
    else:
        venue = "HV"

    m_course = re.search(r'["“]([A-C](?:\+\d)?)["”]\s*賽道', hdr_all)
    if is_awt:
        course = "AWT"
    elif m_course:
        course = m_course.group(1).upper()
    else:
        course = "A"

    m_dist = re.search(r"(\d{4})\s*米", hdr_all)
    distance = int(m_dist.group(1)) if m_dist else 1200

    going = "好地"
    for g in ("好至快地", "好至黏地", "黏至軟地", "大爛地", "快地", "黏地", "軟地", "濕慢地", "好地"):
        if g in hdr_all:
            going = g
            break

    m_cls = re.search(r"(第[一二三四五]班|[一二三]級賽|四歲馬經典賽事系列|新馬賽|條件限制賽|國際[一二三]級賽)", hdr_all)
    m_rtg = re.search(r"評分[:：]\s*([0-9+\-]+)", hdr_all)
    cls_str = m_cls.group(1) if m_cls else "讓賽"
    if m_rtg:
        cls_str = f"{cls_str} ({m_rtg.group(1)})"

    # 2. Extract horse rows from the inner table containing 馬匹編號 / 馬名 / 騎師 / 檔位
    tp = TableParser()
    tp.feed(html)
    rc_table = None
    col_idx: Dict[str, int] = {}
    start_row = 0
    for t in tp.tables:
        for i, row in enumerate(t["rows"][:4]):
            if "馬匹編號" in row and "馬名" in row and "騎師" in row and "檔位" in row:
                rc_table = t
                col_idx = {col.strip(): c_i for c_i, col in enumerate(row)}
                start_row = i + 1
                break
        if rc_table is not None:
            break
    if rc_table is None or not col_idx:
        return None

    def cell(row: List[str], key: str) -> str:
        idx = col_idx.get(key)
        if idx is None or idx >= len(row):
            return ""
        return row[idx].strip()

    horses: List[Dict[str, Any]] = []
    for row in rc_table["rows"][start_row:]:
        no_raw = cell(row, "馬匹編號")
        if not no_raw.isdigit():
            continue
        name = cell(row, "馬名")
        if not name or "退出" in " ".join(row):
            continue
        draw_raw = cell(row, "檔位")
        wt_raw = cell(row, "負磅")
        if not draw_raw.isdigit() or not wt_raw.isdigit():
            # Skip scratched / withdrawn runners
            continue

        no = int(no_raw)
        draw = int(draw_raw)
        weight = int(wt_raw)
        jockey = clean_jockey_name(cell(row, "騎師"))
        trainer = cell(row, "練馬師")
        brand = cell(row, "烙號")
        rating = safe_int(cell(row, "評分"), 52)
        rating_delta = safe_int(cell(row, "評分+/-"), 0)
        bw = safe_int(cell(row, "排位體重"), 1100)
        bw_delta = safe_int(cell(row, "排位體重+/-"), 0)
        age = safe_int(cell(row, "馬齡"), 4)
        days = safe_int(cell(row, "上賽距今日數"), 28)
        best_time = cell(row, "最佳時間")
        if best_time in ("-", "--"):
            best_time = ""
        gear = cell(row, "配備")
        if gear in ("-", "--"):
            gear = ""
        prio = cell(row, "優先參賽次序")
        trump = "+" in prio
        recent6 = parse_recent6(cell(row, "6次近績"))
        style = infer_style(gear, draw, distance, recent6, known_styles.get(name))

        horses.append(
            {
                "no": no,
                "name": name,
                "brand": brand,
                "jockey": jockey,
                "trainer": trainer,
                "draw": draw,
                "weight": weight,
                "rating": rating,
                "rating_delta": rating_delta,
                "body_weight": bw,
                "body_weight_delta": bw_delta,
                "age": age,
                "recent6": recent6,
                "best_time": best_time,
                "days_since": days,
                "gear": gear,
                "trump": trump,
                "style": style,
            }
        )

    if not horses:
        return None

    date_compact = date_iso.replace("-", "")
    return {
        "id": f"{venue}_{date_compact}_R{race_no}",
        "short_id": f"{venue}_R{race_no}",
        "date": date_iso,
        "race_no": race_no,
        "name": race_name,
        "venue": venue,
        "course": course,
        "distance": distance,
        "class": cls_str,
        "going": going,
        "time": race_time,
        "horses": horses,
    }


def fetch_full_meeting(date_arg: Optional[str], venue_arg: Optional[str]) -> Dict[str, Any]:
    known_styles = load_known_styles()

    if date_arg and venue_arg:
        date_slash = date_arg.replace("-", "/")
        base_q = f"?racedate={date_slash}&Racecourse={venue_arg.upper()}&RaceNo=1"
        first_url = HKJC_RACECARD_URL + base_q
    else:
        first_url = HKJC_RACECARD_URL

    print(f"[1/4] 正在連線馬會排位表：{first_url}")
    html1 = fetch_html(first_url)

    # Discover all race URLs on the meeting (including explicit RaceNo=1 in case bare URL points to a later live race!)
    found_links = re.findall(r'href="(\?racedate=[^"]*RaceNo=(\d+)[^"]*)"', html1, re.I)
    race_urls: Dict[int, str] = {}
    for rel, rno_s in found_links:
        rno = int(rno_s)
        if rno >= 1 and rno not in race_urls:
            race_urls[rno] = HKJC_RACECARD_URL + html_lib.unescape(rel)

    # Fallback if RaceNo=1 link wasn't present explicitly (e.g. only Race 1 exists or HKJC omitted self-link)
    if 1 not in race_urls:
        race_urls[1] = first_url

    race_nos = sorted(race_urls.keys())
    print(f"      偵測到共 {len(race_nos)} 場賽事：{race_nos}")

    races_by_no: Dict[int, Dict[str, Any]] = {}
    for rno in race_nos:
        page_html = html1 if (race_urls[rno] == first_url) else fetch_html(race_urls[rno])
        if race_urls[rno] != first_url:
            time.sleep(0.18)
        rc = parse_race_page(page_html, rno, known_styles)
        if rc:
            races_by_no[int(rc["race_no"])] = rc
            print(f"      ✓ {rc['name']} ({rc['venue']} {rc['course']} {rc['distance']}m · {len(rc['horses'])} 匹馬)")
        else:
            print(f"      ! 第 {rno} 場未找到有效馬匹排位，略過")

    races: List[Dict[str, Any]] = [races_by_no[k] for k in sorted(races_by_no.keys())]
    if not races:
        raise RuntimeError("未能從馬會排位表抓到任何賽事，可能當日未公布排位或網頁結構有變。")

    print("[2/4] 正在抓取最新騎師榜與練馬師榜...")
    j_html = fetch_html(HKJC_JOCKEY_URL)
    t_html = fetch_html(HKJC_TRAINER_URL)
    jockeys, j_as_of = parse_ranking_table(j_html, is_jockey=True)
    trainers, t_as_of = parse_ranking_table(t_html, is_jockey=False)
    stats_as_of = j_as_of or t_as_of or datetime.now().strftime("%Y-%m-%d")
    print(f"      ✓ 騎師 {len(jockeys)} 位 / 練馬師 {len(trainers)} 位（截至 {stats_as_of}）")

    # Determine primary venue (Turf ST/HV over occasional AWT races on ST day)
    venues = [r["venue"] for r in races]
    primary_venue = "ST" if ("ST" in venues or "AWT" in venues) else "HV"
    primary_course = next((r["course"] for r in races if r["venue"] == primary_venue), races[0]["course"])
    meeting_date = races[0]["date"]
    first_hour = int(races[0]["time"].split(":")[0]) if ":" in races[0]["time"] else 13
    session_label = "夜賽" if first_hour >= 17 else "日賽"
    venue_zh = "沙田" if primary_venue in ("ST", "AWT") else "跑馬地"
    venue_full = "沙田 (Sha Tin)" if primary_venue in ("ST", "AWT") else "跑馬地 (Happy Valley)"

    return {
        "metadata": {
            "source": "Hong Kong Jockey Club (racing.hkjc.com)",
            "season": "2026/2027",
            "stats_as_of": stats_as_of,
            "meeting_date": meeting_date,
            "venue": primary_venue,
            "venue_zh": venue_zh,
            "venue_name": venue_full,
            "course": primary_course,
            "session": session_label,
            "going": races[0]["going"],
            "notes": "所有模型運算嚴格排除賠率資料，僅採用騎師/練馬師往績、檔位統計、賽程途程、近績走勢、負磅、體重及風向物理模型。",
        },
        "tracks": DEFAULT_TRACKS,
        "jockeys": jockeys,
        "trainers": trainers,
        "draw_top4_pct": DEFAULT_DRAW_TOP4_PCT,
        "races": races,
    }


def compute_arcade_races(dataset: Dict[str, Any], wind_dir: str, wind_speed: float) -> List[Dict[str, Any]]:
    """Run model.score_race (v2.1) on every race and produce the pre-scored array for Arcade & 3T apps."""
    scored_races: List[Dict[str, Any]] = []
    for rc in dataset["races"]:
        res = score_race(rc, dataset, wind_dir=wind_dir, wind_speed_kmh=wind_speed, mc_trials=4000, seed=20261223 + rc["race_no"])
        ranks = res["rankings"]
        conf = float(res["confidence"])

        short_cls = re.sub(r"\s*\([^)]*\)", "", rc.get("class", "")).replace("第", "")
        short_id = rc.get("short_id") or f"{rc['venue']}_R{rc['race_no']}"
        horses_compact = [
            {
                "no": h["no"],
                "name": h["name"],
                "jockey": h["jockey"],
                "draw": h["draw"],
                "wt": h["weight"],
                "style": h["style"],
                "top4": h["top4_prob_pct"],
                "win": h["win_prob_pct"],
                "pla": h["place_prob_pct"],
            }
            for h in ranks
        ]
        scored_races.append(
            {
                "id": short_id,
                "no": rc["race_no"],
                "label": f"R{rc['race_no']} {rc['distance']}m",
                "title": f"{rc['name']} ({rc['distance']}m {short_cls})",
                "conf": conf,
                "star": False,
                "horses": horses_compact,
            }
        )

    # Mark Top-3 confidence races with star=True
    top3_ids = {r["id"] for r in sorted(scored_races, key=lambda x: -x["conf"])[:3]}
    for r in scored_races:
        r["star"] = r["id"] in top3_ids
    return scored_races


def build_index_hkjc_data(dataset: Dict[str, Any]) -> Dict[str, Any]:
    """Convert canonical dataset JSON into the exact HKJC_DATA shape used by index.html."""
    meta = dataset["metadata"]
    tracks_out: Dict[str, Any] = {}
    for code, t in dataset["tracks"].items():
        tracks_out[code] = {
            "name": t["name"],
            "bearing": t["home_straight_bearing_deg"],
            "straightM": t["home_straight_m"],
            "stdTimes": {int(k): v for k, v in t["standard_times_sec"].items()},
        }

    draw_out: Dict[str, Dict[int, int]] = {}
    for k, v in dataset["draw_top4_pct"].items():
        draw_out[k] = {int(dk): dv for dk, dv in v.items()}

    races_out: List[Dict[str, Any]] = []
    for rc in dataset["races"]:
        short_cls = re.sub(r"\s*\([^)]*\)", "", rc.get("class", "")).replace("第", "")
        short_id = rc.get("short_id") or f"{rc['venue']}_R{rc['race_no']}"
        races_out.append(
            {
                "id": short_id,
                "label": f"第{rc['race_no']}場 {rc['distance']}m ({short_cls})",
                "name": rc["name"],
                "date": f"{rc['date']} {rc.get('time', '')}".strip(),
                "venue": rc["venue"],
                "course": rc["course"],
                "distance": rc["distance"],
                "className": rc.get("class", ""),
                "going": rc.get("going", "好地"),
                "horses": [
                    {
                        "no": h["no"],
                        "name": h["name"],
                        "brand": h.get("brand", ""),
                        "jockey": h["jockey"],
                        "trainer": h["trainer"],
                        "draw": h["draw"],
                        "weight": h["weight"],
                        "rating": h["rating"],
                        "ratingDelta": h.get("rating_delta", 0),
                        "bw": h.get("body_weight", 1100),
                        "bwDelta": h.get("body_weight_delta", 0),
                        "age": h.get("age", 4),
                        "recent6": h.get("recent6", []),
                        "recentMargins": h.get("recent_margins", []),
                        "cdTop4Rate": h.get("cd_top4_rate"),
                        "trueEarlyPct": h.get("true_early_pct"),
                        "bestTime": h.get("best_time", ""),
                        "days": h.get("days_since", 28),
                        "gear": h.get("gear", ""),
                        "trump": bool(h.get("trump", False)),
                        "style": h.get("style", "居中"),
                    }
                    for h in rc["horses"]
                ],
            }
        )

    as_of_iso = meta.get("stats_as_of", "")
    as_of_dmy = "/".join(reversed(as_of_iso.split("-"))) if "-" in as_of_iso else as_of_iso
    venue_zh = meta.get("venue_zh") or ("沙田" if meta.get("venue") in ("ST", "AWT") else "跑馬地")
    return {
        "meeting": {
            "date": meta.get("meeting_date", ""),
            "dateSlash": meta.get("meeting_date", "").replace("-", "/"),
            "venue": meta.get("venue", "HV"),
            "venueZh": venue_zh,
            "course": meta.get("course", "A"),
            "session": meta.get("session", ""),
            "statsAsOf": as_of_dmy,
        },
        "tracks": tracks_out,
        "jockeys": [
            {k: j[k] for k in ("name", "win", "second", "third", "fourth", "runs")}
            for j in dataset["jockeys"]
        ],
        "trainers": [
            {k: t[k] for k in ("name", "win", "second", "third", "fourth", "runs")}
            for t in dataset["trainers"]
        ],
        "drawTop4": draw_out,
        "races": races_out,
    }


def replace_js_const(html: str, const_name: str, new_json_str: str) -> str:
    """Replace `const <const_name> = { ... };` or `[ ... ];` using balanced bracket scan."""
    m = re.search(rf"\bconst\s+{re.escape(const_name)}\s*=\s*([{{\[])", html)
    if not m:
        raise ValueError(f"找不到 const {const_name} = ...")
    open_ch = m.group(1)
    close_ch = "}" if open_ch == "{" else "]"
    start_val = m.start(1)
    depth = 0
    in_str: Optional[str] = None
    esc = False
    end_val = -1
    for i in range(start_val, len(html)):
        ch = html[i]
        if in_str:
            if esc:
                esc = False
            elif ch == "\\":
                esc = True
            elif ch == in_str:
                in_str = None
        else:
            if ch in ('"', "'", "`"):
                in_str = ch
            elif ch == open_ch:
                depth += 1
            elif ch == close_ch:
                depth -= 1
                if depth == 0:
                    end_val = i + 1
                    break
    if end_val == -1:
        raise ValueError(f"const {const_name} 括號未閉合")
    return html[:start_val] + new_json_str + html[end_val:]


def sync_all_htmls(dataset: Dict[str, Any], arcade_races: List[Dict[str, Any]]) -> None:
    meta = dataset["metadata"]
    date_iso = meta["meeting_date"]
    date_slash = date_iso.replace("-", "/")
    venue_zh = meta.get("venue_zh") or ("沙田" if meta.get("venue") in ("ST", "AWT") else "跑馬地")
    course = meta.get("course", "")
    session = meta.get("session", "")
    as_of_dmy = "/".join(reversed(meta.get("stats_as_of", "").split("-"))) if "-" in meta.get("stats_as_of", "") else meta.get("stats_as_of", "")

    # 1. Sync index.html
    idx_path = BASE_DIR / "index.html"
    if idx_path.exists():
        html = idx_path.read_text(encoding="utf-8")
        idx_data = build_index_hkjc_data(dataset)
        html = replace_js_const(html, "HKJC_DATA", json.dumps(idx_data, ensure_ascii=False))
        # Keep static date/venue labels updated too
        html = re.sub(r"截至 \d{2}/\d{2}/\d{4}", f"截至 {as_of_dmy}", html)
        html = re.sub(r"選擇賽事 \(\d{4}/\d{2}/\d{2} [^)]+\)", f"選擇賽事 ({date_slash} {venue_zh})", html)
        html = re.sub(
            r"`\d{4}-\d{2}-\d{2} [^「]+「\$\{state\.course\}」",
            f"`{date_iso} {venue_zh}「${{state.course}}」",
            html,
        )
        first_rc = idx_data["races"][0]
        html = re.sub(r'activeRaceId:\s*"[^"]+"', f'activeRaceId: "{first_rc["id"]}"', html)
        html = re.sub(r'state\.activeRaceId\s*=\s*"[^"]+"', f'state.activeRaceId = "{first_rc["id"]}"', html)
        html = re.sub(r'(const state = \{[\s\S]{0,180})venue:\s*"[^"]+"', rf'\1venue: "{first_rc["venue"]}"', html)
        html = re.sub(r'(const state = \{[\s\S]{0,220})course:\s*"[^"]+"', rf'\1course: "{first_rc["course"]}"', html)
        html = re.sub(r'(const state = \{[\s\S]{0,260})distance:\s*\d+', rf'\1distance: {first_rc["distance"]}', html)
        if "const OFFICIAL_RESULTS =" in html:
            html = replace_js_const(html, "OFFICIAL_RESULTS", "{}")
        idx_path.write_text(html, encoding="utf-8")
        print("      ✓ 已更新 index.html")

    # 2. Sync hkjc_arcade_betslip.html
    arc_path = BASE_DIR / "hkjc_arcade_betslip.html"
    if arc_path.exists():
        html = arc_path.read_text(encoding="utf-8")
        html = replace_js_const(html, "RACES", json.dumps(arcade_races, ensure_ascii=False))
        if "const OFFICIAL_RESULTS =" in html:
            html = replace_js_const(html, "OFFICIAL_RESULTS", "{}")
        html = re.sub(r'raceId:\s*"[^"]+"', f'raceId: "{arcade_races[0]["id"]}"', html, count=1)
        html = re.sub(
            r"\[STAGE SELECT\] \d{4}/\d{2}/\d{2} [^·]+·",
            f"[STAGE SELECT] {date_slash} {venue_zh} {course} {session} ·",
            html,
        )
        # Update Top-2 confidence preset dynamically
        top2 = sorted(arcade_races, key=lambda x: -x["conf"])[:2]
        if len(top2) >= 2:
            r1, r2 = top2[0], top2[1]
            h1 = [h["no"] for h in r1["horses"][:4]]
            h2 = [h["no"] for h in r2["horses"][:4]]
            preset_js = (
                f'        commitBet("{r1["id"]}", "QIN", {{ valid:true, mode:"banker", bankers:[{h1[0]}], legs:{h1[1:4]}, combos:3, display:"{h1[0]}膽拖{",".join(map(str, h1[1:4]))}" }}, 30, null, true);\n'
                f'        commitBet("{r1["id"]}", "QP",  {{ valid:true, mode:"banker", bankers:[{h1[0]}], legs:{h1[1:4]}, combos:3, display:"{h1[0]}膽拖{",".join(map(str, h1[1:4]))}" }}, 30, null, true);\n'
                f'        commitBet("{r2["id"]}", "WIN", {{ valid:true, mode:"box", nums:[{h2[0]}], combos:1, display:"{h2[0]}" }}, 10, null, true);\n'
                f'        commitBet("{r2["id"]}", "QP",  {{ valid:true, mode:"banker", bankers:[{h2[0]}], legs:{h2[1:4]}, combos:3, display:"{h2[0]}膽拖{",".join(map(str, h2[1:4]))}" }}, 30, e.currentTarget, false);\n'
                f'        document.getElementById("betFeedback").innerHTML = `<span style="color:var(--success);">已一鍵鎖定全日主力雙場套票 HK$100（R{r1["no"]} $60 + R{r2["no"]} $40）！</span>`;'
            )
            html = re.sub(
                r'        commitBet\("[^"]+", "QIN"[\s\S]*?已一鍵鎖定全日主力雙場套票[\s\S]*?`;',
                lambda _: preset_js,
                html,
            )
            html = re.sub(
                r"R\d+ \$60 \+ R\d+ \$40 低抽水",
                f"R{r1['no']} $60 + R{r2['no']} $40 低抽水",
                html,
            )
        arc_path.write_text(html, encoding="utf-8")
        print("      ✓ 已更新 hkjc_arcade_betslip.html")

    # 3. Sync hkjc_triple_trio_ev.html
    tt_path = BASE_DIR / "hkjc_triple_trio_ev.html"
    if tt_path.exists():
        html = tt_path.read_text(encoding="utf-8")
        html = replace_js_const(html, "RACES", json.dumps(arcade_races, ensure_ascii=False))
        html = re.sub(r"· [^<]+ \d{4}-\d{2}-\d{2}</title>", f"· {venue_zh} {date_iso}</title>", html)
        html = re.sub(r"｜ [^<]+ \d{4}-\d{2}-\d{2}</p>", f"｜ {venue_zh} {date_iso}</p>", html)
        # Update default 3T legs (R4, R5, R6 or middle 3 races)
        n = len(arcade_races)
        leg_ids = [
            arcade_races[min(3, n - 1)]["id"],
            arcade_races[min(4, n - 1)]["id"],
            arcade_races[min(5, n - 1)]["id"],
        ]
        leg_idx = 0

        def _rep_leg(_m: re.Match) -> str:
            nonlocal leg_idx
            rid = leg_ids[min(leg_idx, 2)]
            leg_idx += 1
            return f'raceId: "{rid}"'

        html = re.sub(r'raceId:\s*"[^"]+"', _rep_leg, html, count=3)
        tt_path.write_text(html, encoding="utf-8")
        print("      ✓ 已更新 hkjc_triple_trio_ev.html")

    # 4. Sync hkjc_3d_racing_game.html (via window.__HKJC_DATA__ slot, zero Node.js required!)
    g3_path = BASE_DIR / "hkjc_3d_racing_game.html"
    if g3_path.exists():
        html = g3_path.read_text(encoding="utf-8")
        payload = f"<!--HKJC_DATA_START--><script>window.__HKJC_DATA__ = {json.dumps(dataset, ensure_ascii=False)};</script><!--HKJC_DATA_END-->"
        if "<!--HKJC_DATA_START-->" in html:
            html = re.sub(r"<!--HKJC_DATA_START-->[\s\S]*?<!--HKJC_DATA_END-->", lambda _: payload, html)
            g3_path.write_text(html, encoding="utf-8")
            print("      ✓ 已更新 hkjc_3d_racing_game.html")

    # Also update threejs-game/src/hkjc_data.json for source consistency
    g3_json = BASE_DIR / "threejs-game" / "src" / "hkjc_data.json"
    if g3_json.parent.exists():
        g3_json.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="HKJC 一鍵自動更新最新賽日排位與所有離線網頁")
    parser.add_argument("--date", help="指定賽日 (例如 2026/12/27 或 2026-12-27；省略則自動抓最新賽日)")
    parser.add_argument("--venue", choices=["ST", "HV", "st", "hv"], help="指定馬場 ST=沙田 / HV=跑馬地")
    parser.add_argument("--from-json", help="離線模式：由指定 JSON 檔重算並同步全部網頁")
    parser.add_argument("--wind-dir", default="NE", help="預設風向 (N/NE/E/SE/S/SW/W/NW，預設 NE)")
    parser.add_argument("--wind-speed", type=float, default=18.0, help="預設風速 km/h (預設 18)")
    args = parser.parse_args()

    print("=" * 68)
    print("  HKJC 無賠率頭4名預測器 · 一鍵賽日資料更新工具")
    print("=" * 68)

    if args.from_json:
        src = Path(args.from_json)
        print(f"[1/4] 離線讀取資料檔：{src}")
        dataset = json.loads(src.read_text(encoding="utf-8"))
        # Backfill short_id / venue_zh if missing
        meta = dataset.setdefault("metadata", {})
        if not meta.get("venue_zh"):
            meta["venue_zh"] = "沙田" if meta.get("venue") in ("ST", "AWT") else "跑馬地"
        if not meta.get("session"):
            t0 = dataset["races"][0].get("time", "13:00")
            meta["session"] = "夜賽" if (":" in t0 and int(t0.split(":")[0]) >= 17) else "日賽"
    else:
        dataset = fetch_full_meeting(args.date, args.venue)

    n_enriched = enrich_dataset_from_history(dataset)
    if n_enriched > 0:
        print(f"      ✓ 已由歷史賽果庫自動補齊 {n_enriched} 匹馬的真實輸馬位、同程前4率與沿途走位風格（零未來洩漏）")

    # Always deduplicate & sort races ascending by race_no so UI tabs never scramble
    by_no = {int(r["race_no"]): r for r in dataset.get("races", [])}
    dataset["races"] = [by_no[k] for k in sorted(by_no.keys())]

    print(f"[3/4] 正在執行無賠率模型 v2.1 計算（{len(dataset['races'])} 場 · 風向 {args.wind_dir} {args.wind_speed:.0f} km/h）...")
    arcade_races = compute_arcade_races(dataset, args.wind_dir, args.wind_speed)

    DATA_DIR.mkdir(exist_ok=True)
    date_tag = dataset["metadata"]["meeting_date"].replace("-", "_")
    dated_json = DATA_DIR / f"hkjc_{date_tag}.json"
    latest_json = DATA_DIR / "latest.json"
    dated_json.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")
    latest_json.write_text(json.dumps(dataset, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"      ✓ 已儲存 {dated_json.name} 與 latest.json")

    print("[4/4] 正在同步更新全部離線網頁...")
    sync_all_htmls(dataset, arcade_races)

    # Print crisp race-day summary
    meta = dataset["metadata"]
    print("\n" + "=" * 68)
    print(f"  更新完成！{meta['meeting_date']} {meta.get('venue_zh','')} {meta.get('course','')} {meta.get('session','')}（共 {len(arcade_races)} 場）")
    print("=" * 68)
    for r in arcade_races:
        star = "★" if r["star"] else " "
        top4_str = " > ".join(f"{h['no']}號{h['name']}({h['top4']}%)" for h in r["horses"][:4])
        print(f" {star} R{r['no']:<2} [信心 {r['conf']:>4.1f}] {top4_str}")
    print("\n直接用瀏覽器打開 index.html 或 hkjc_arcade_betslip.html 即可使用最新賽事！")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        print(f"\n[錯誤] 更新失敗：{e}", file=sys.stderr)
        sys.exit(1)
