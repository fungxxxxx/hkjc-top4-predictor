#!/usr/bin/env python3
"""
HKJC 預測 vs 實際賽果戰績紀錄產生器（零外部套件、嚴格零未來洩漏）
===================================================================
讀取 data/history_cache.json（並自動排除重複日期），以 Walk-Forward（只用該賽日之前數據）
計算每個賽日每一場的：
  - v2.1/2.2 純無賠率模型 預測頭 4 名、信心指數、★ 主力場標記
  - v2 + 市場賠率混合 (55/45) 預測頭 4 名
  - 實際官方頭 4 名、派彩（獨贏 / 連贏 / 位置Q / 四連環）
  - 每場命中匹數、首選獨贏／三甲是否命中、平注盈虧

輸出：
  - data/prediction_log.json
  - 同步寫入 prediction_log.html 的 `const PREDICTION_LOG = ...;`（支援離線 file:// 直接開！）
"""

from __future__ import annotations

import json
import re
import statistics
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List

from backtest import (
    CACHE_PATH,
    build_walkforward_samples,
    score_v1_legacy,
    score_v2_hybrid,
    score_v2_zero_odds,
)
from update_racecard import BASE_DIR, DATA_DIR, replace_js_const

LOG_JSON_PATH = DATA_DIR / "prediction_log.json"
LOG_HTML_PATH = BASE_DIR / "prediction_log.html"


def calc_conf_v2(rc: Dict[str, Any], ranked: List[tuple]) -> float:
    if len(ranked) < 4:
        return 50.0
    top1_sc = ranked[0][1]
    top4_sc = ranked[3][1]
    t4_avg = statistics.mean(x[1] for x in ranked[:4])
    rest_avg = statistics.mean(x[1] for x in ranked[4:8]) if len(ranked) > 4 else (t4_avg - 4.0)
    sep = max(0.0, t4_avg - rest_avg)
    top1_gap = max(0.0, top1_sc - top4_sc)
    cn = int(rc.get("class_num", 3))
    cls_pen = 10.0 if cn >= 5 else (3.0 if cn == 4 else 0.0)
    awt_pen = 5.0 if str(rc.get("venue") or "").upper() == "AWT" else 0.0
    dist_pen = 3.0 if 1400 <= int(rc.get("distance", 1200)) <= 1650 else 0.0
    n_debut = sum(1 for f in rc.get("features", []) if f.get("n_past", 0) == 0)
    debut_pen = min(8.0, n_debut * 1.5)
    return round(max(25.0, min(98.0, 34.0 + sep * 1.65 + top1_gap * 0.90 - cls_pen - awt_pen - dist_pen - debut_pen)), 1)


def eval_mode(top4: List[int], order: List[int], divs: Dict[str, float]) -> Dict[str, Any]:
    b = top4[0]
    legs = top4[1:4]
    has_p = lambda a, c: (b == a and c in legs) or (b == c and a in legs)
    hits = sum(1 for x in top4 if x in order)
    win_hit = b == order[0]
    pla_hit = b in order[:3]
    win_pay = float(divs.get("win", 0.0)) if win_hit else 0.0
    pla_pay = (
        float(divs.get("p1", 0.0))
        if b == order[0]
        else (float(divs.get("p2", 0.0)) if b == order[1] else (float(divs.get("p3", 0.0)) if b == order[2] else 0.0))
    )
    qin_pay = float(divs.get("qin", 0.0)) if has_p(order[0], order[1]) else 0.0
    qp_pay = (
        (float(divs.get("qp12", 0.0)) if has_p(order[0], order[1]) else 0.0)
        + (float(divs.get("qp13", 0.0)) if has_p(order[0], order[2]) else 0.0)
        + (float(divs.get("qp23", 0.0)) if has_p(order[1], order[2]) else 0.0)
    )
    f4_hit = all(x in top4 for x in order)
    f4_pay = float(divs.get("f4", 0.0)) if f4_hit else 0.0

    return {
        "pred": top4,
        "hits": hits,
        "win_hit": win_hit,
        "pla_hit": pla_hit,
        "qin_hit": qin_pay > 0,
        "qp_hit": qp_pay > 0,
        "f4_hit": f4_hit,
        "win_pnl": round(win_pay - 10.0, 1),
        "pla_pnl": round(pla_pay - 10.0, 1),
        "qin_pnl": round(qin_pay - 30.0, 1),
        "qp_pnl": round(qp_pay - 30.0, 1),
        "f4_pnl": round(f4_pay - 10.0, 1),
    }


def build_log(warmup_meetings: int = 10) -> Dict[str, Any]:
    raw_races = json.loads(CACHE_PATH.read_text(encoding="utf-8"))["races"]
    eval_races = build_walkforward_samples(raw_races, warmup_meetings=warmup_meetings)

    by_date: Dict[str, List[Dict[str, Any]]] = {}
    for rc in eval_races:
        by_date.setdefault(rc["date"], []).append(rc)

    meetings: List[Dict[str, Any]] = []
    for dt in sorted(by_date.keys(), reverse=True):
        day_rcs = sorted(by_date[dt], key=lambda x: x["race_no"])
        scored_items = []
        for rc in day_rcs:
            r_v1 = score_v1_legacy(rc)
            r_v2 = score_v2_zero_odds(rc)
            r_hy = score_v2_hybrid(rc, 0.45)
            conf = calc_conf_v2(rc, r_v2)
            is_c5 = int(rc.get("class_num", 3)) >= 5
            scored_items.append((rc, r_v1, r_v2, r_hy, conf, is_c5))

        # Top-3 non-Class-5 races earn ★ 主力場 (matches Telegram & index.html rule)
        stars = set()
        for item in sorted(scored_items, key=lambda x: (-x[4], x[0]["race_no"])):
            if not item[5] and len(stars) < 3:
                stars.add(item[0]["race_no"])

        venues = [x[0]["venue"] for x in scored_items]
        primary_venue = "HV" if venues.count("HV") >= venues.count("ST") else "ST"
        venue_zh = "跑馬地" if primary_venue == "HV" else "沙田"

        race_rows: List[Dict[str, Any]] = []
        for rc, r_v1, r_v2, r_hy, conf, is_c5 in scored_items:
            ord4 = rc["order"][:4]
            dv = rc["divs"]
            name_by_no = {f["no"]: f["name"] for f in rc["features"]}
            odds_by_no = {f["no"]: f["odds"] for f in rc["features"]}
            is_star = rc["race_no"] in stars

            race_rows.append(
                {
                    "date": dt,
                    "race_no": rc["race_no"],
                    "name": rc["name"],
                    "venue": rc["venue"],
                    "course": rc["course"],
                    "distance": rc["distance"],
                    "class": rc["class"],
                    "class_num": rc["class_num"],
                    "going": rc["going"],
                    "conf": conf,
                    "is_star": is_star,
                    "is_c5": is_c5,
                    "is_awt": rc["venue"] == "AWT",
                    "order": ord4,
                    "order_names": [name_by_no.get(n, "") for n in ord4],
                    "win_odds": odds_by_no.get(ord4[0], 0.0),
                    "divs": {
                        "win": round(float(dv.get("win", 0.0)), 1),
                        "qin": round(float(dv.get("qin", 0.0)), 1),
                        "f4": round(float(dv.get("f4", 0.0)), 0),
                    },
                    "v2": eval_mode([x[0] for x in r_v2[:4]], ord4, dv),
                    "hybrid": eval_mode([x[0] for x in r_hy[:4]], ord4, dv),
                    "v1": eval_mode([x[0] for x in r_v1[:4]], ord4, dv),
                    "horse_names": {str(no): name_by_no.get(no, "") for no in set(ord4 + [x[0] for x in r_v2[:4]] + [x[0] for x in r_hy[:4]] + [x[0] for x in r_v1[:4]])},
                }
            )

        meetings.append(
            {
                "date": dt,
                "venue": primary_venue,
                "venue_zh": venue_zh,
                "course": day_rcs[0]["course"],
                "race_count": len(race_rows),
                "races": race_rows,
            }
        )

    payload = {
        "updated_at": datetime.now().strftime("%Y-%m-%d %H:%M"),
        "total_cached_races": len(raw_races),
        "eval_meetings": len(meetings),
        "eval_races": len(eval_races),
        "note": "所有紀錄均為嚴格零未來洩漏（Walk-Forward：只用該賽日之前的歷史數據）實測預測對比官方賽果。",
        "meetings": meetings,
    }
    return payload


def main() -> None:
    payload = build_log(warmup_meetings=10)
    DATA_DIR.mkdir(exist_ok=True)
    LOG_JSON_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"✓ 已輸出 {LOG_JSON_PATH}（{payload['eval_meetings']} 個賽日 / {payload['eval_races']} 場）")

    if LOG_HTML_PATH.exists():
        html = LOG_HTML_PATH.read_text(encoding="utf-8")
        if "const PREDICTION_LOG =" in html:
            html = replace_js_const(html, "PREDICTION_LOG", json.dumps(payload, ensure_ascii=False))
            LOG_HTML_PATH.write_text(html, encoding="utf-8")
            print(f"✓ 已同步更新 {LOG_HTML_PATH.name}")


if __name__ == "__main__":
    main()
