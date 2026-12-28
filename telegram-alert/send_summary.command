#!/bin/bash
cd "$(dirname "$0")"
python3 race_alert.py --refresh --send-summary "$@"
echo ""
read -p "Press Enter to close..."
