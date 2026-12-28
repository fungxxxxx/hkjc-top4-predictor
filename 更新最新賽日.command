#!/bin/bash
cd "$(dirname "$0")"
echo "正在從香港賽馬會抓取最新賽日排位表並更新所有網頁..."
echo ""
python3 update_racecard.py "$@"
echo ""
read -p "按 Enter 鍵關閉視窗..."
