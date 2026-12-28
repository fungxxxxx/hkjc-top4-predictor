#!/usr/bin/env python3
"""
HKJC 臨場賠率定時重算監控腳本 (預設每 30 秒，可自訂秒數)
======================================================
使用方式：
  python3 watch_odds.py --race 1 --interval 30 --budget 100 --odds-file live_odds.json
  python3 watch_odds.py --race 1 --interval 10 --budget 100 --simulate-drift --cycles 3

live_odds.json 範例格式（馬號 -> 臨場獨贏賠率）：
  {"1": 5.5, "9": 3.8, "12": 6.4, "7": 11.0}
"""

from __future__ import annotations

import argparse
import json
import random
import time
from datetime import datetime
from pathlib import Path
from typing import Dict

from model import score_race


def quarter_kelly_stakes(rankings, odds_map: Dict[str, float], budget: int) -> list:
    rows = []
    for h in rankings:
        no_str = str(h["no"])
        odd = odds_map.get(no_str)
        p_win = max(0.005, h["win_prob_pct"] / 100.0)
        fair = 1.0 / p_win
        ev = None
        k_frac = 0.0
        if odd and odd > 1.0:
            ev = p_win * odd - 1.0
            if ev > 0:
                k_frac = min(0.35, 0.25 * (ev / (odd - 1.0)))
        rows.append((h, odd, fair, ev, k_frac))

    tot_k = sum(x[4] for x in rows)
    scale = (1.0 / tot_k) if tot_k > 1.0 else 1.0
    stakes = [max(10, int(round((x[4] * scale * budget) / 10.0) * 10)) if x[4] > 0 else 0 for x in rows]
    while sum(stakes) > budget:
        idx = stakes.index(max(stakes))
        stakes[idx] = 0 if stakes[idx] <= 10 else stakes[idx] - 10
    return [(rows[i], stakes[i]) for i in range(len(rows))]


def main() -> None:
    parser = argparse.ArgumentParser(description="HKJC 臨場定時重算監控器")
    parser.add_argument("--race", type=int, default=1, help="場次編號 (1-9)")
    parser.add_argument("--interval", type=int, default=30, help="自動重算間隔秒數 (預設 30 秒)")
    parser.add_argument("--budget", type=int, default=100, help="投入本金 HK$ (預設 100)")
    parser.add_argument("--wind-dir", type=str, default="NE", help="風向 (N/NE/E/SE/S/SW/W/NW)")
    parser.add_argument("--wind-speed", type=float, default=18.0, help="風速 km/h")
    parser.add_argument("--odds-file", type=str, default="", help="本地 JSON 賠率檔案路徑")
    parser.add_argument("--simulate-drift", action="store_true", help="演練模式：每次重算模擬臨場賠率跳動")
    parser.add_argument("--cycles", type=int, default=0, help="執行次數上限 (0 代表無限循環直到 Ctrl+C)")
    args = parser.parse_args()

    latest_path = Path(__file__).parent / "data" / "latest.json"
    data_path = latest_path if latest_path.exists() else (Path(__file__).parent / "data" / "hkjc_2026_12_23.json")
    dataset = json.loads(data_path.read_text(encoding="utf-8"))
    race = next((r for r in dataset["races"] if r["race_no"] == args.race), dataset["races"][0])

    prev_odds: Dict[str, float] = {}
    sim_odds: Dict[str, float] = {}
    cycle = 0

    try:
        while True:
            cycle += 1
            res = score_race(race, dataset, wind_dir=args.wind_dir, wind_speed_kmh=args.wind_speed)
            rankings = res["rankings"]

            odds_map: Dict[str, float] = {}
            if args.odds_file and Path(args.odds_file).exists():
                raw = json.loads(Path(args.odds_file).read_text(encoding="utf-8"))
                odds_map = {str(k): float(v) for k, v in raw.items() if float(v) > 1.0}
            elif args.simulate_drift:
                if not sim_odds:
                    mults = [0.78, 1.28, 1.35, 1.15, 0.92, 0.88, 0.85, 0.82, 0.80, 0.78, 0.75, 0.75]
                    for idx, h in enumerate(rankings):
                        fair = 100.0 / max(0.8, h["win_prob_pct"])
                        sim_odds[str(h["no"])] = max(1.4, round(fair * mults[idx % len(mults)], 1))
                else:
                    for h in rankings:
                        k = str(h["no"])
                        cur = sim_odds[k]
                        swing = (random.random() - 0.48) * (0.14 if cur <= 5 else 0.24)
                        sim_odds[k] = max(1.3, round(cur * (1.0 + swing), 1))
                odds_map = dict(sim_odds)

            now_str = datetime.now().strftime("%H:%M:%S")
            print(f"\n[{now_str}] 第 {cycle} 次定時重算（間隔 {args.interval}s）| {race['name']} ({race['distance']}m) | 本金 HK${args.budget}")
            evaluated = quarter_kelly_stakes(rankings, odds_map, args.budget)
            picks = []
            for (h, odd, fair, ev, _), stake in evaluated[:6]:
                k = str(h["no"])
                drift = ""
                if odd and k in prev_odds:
                    d = round(odd - prev_odds[k], 1)
                    if d <= -0.1:
                        drift = f"▼{d:+.1f} 落飛"
                    elif d >= 0.1:
                        drift = f"▲{d:+.1f} 回飛"
                    else:
                        drift = "持平"
                ev_str = f"{ev*100:+5.1f}%" if ev is not None else "   —  "
                odd_str = f"{odd:5.1f}" if odd else "  —  "
                stake_str = f"HK${stake}" if stake > 0 else "—"
                print(
                    f"  #{h['predicted_rank']} [{h['no']:>2}號] {h['name']:<5} | 勝率:{h['win_prob_pct']:4.1f}% "
                    f"| 公平:{fair:5.1f} | 臨場:{odd_str} {drift:<9} | EV:{ev_str} | 凱利:{stake_str}"
                )
                if stake > 0:
                    picks.append(f"{h['no']}號{h['name']} HK${stake}")
            print("  => 建議注碼:", "、".join(picks) if picks else f"暫無正 EV 值博馬，建議保留 HK${args.budget} 觀望")

            prev_odds = dict(odds_map)
            if args.cycles > 0 and cycle >= args.cycles:
                break
            time.sleep(max(1, args.interval))
    except KeyboardInterrupt:
        print("\n已停止定時監控。")


if __name__ == "__main__":
    main()
