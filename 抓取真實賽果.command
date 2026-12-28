#!/bin/bash
cd "$(dirname "$0")"
echo "正在從香港賽馬會抓取已跑完場次的官方真實賽果與派彩..."
echo ""
python3 fetch_results.py "$@"
echo ""
read -p "按 Enter 鍵關閉視窗..."
