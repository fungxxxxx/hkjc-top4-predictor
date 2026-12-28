# HKJC 賽前 10 分鐘 Telegram 自動重算推播工具 v2.1（獨立版）

完全獨立於 `hkjc-top4-predictor`（放在同一層資料夾即可共用最新 v2.1 模型與 217 場歷史庫），純 Python 3 標準庫（毋須 `pip install`）。

## v2.1 升級亮點
- **同步升級 v2.1 無賠率模型**：自動結合 `hkjc-top4-predictor/data/history_cache.json` 補齊每匹馬的**真實輸馬位、同程前 4 率與沿途走位風格**（嚴格零未來洩漏）。
- **香港天文台（HKO）10 分鐘實時風向／風速**：開跑前自動讀取沙田站／中環京士柏站實時風速與風向（離線或手動指定時自動改用 `.env` 預設值）。
- **全日場次信心排序 ＋ 五班高波動避險**：自動標示 `🔥 全日主力場`、`📌 次選參考場` 及 `⚠️ 五班高波動場`，並按級別提供不同注碼參考。
- **附上「公平獨贏倍數（Fair Odds）」**：臨場對照馬會 App 獨贏賠率，高於公平倍數即具 +EV 值博率。
- **新增全日總覽與主力過濾**：支援 `--summary` / `--send-summary`（全日重心一覽）及 `--only-stars`（只推播 Top-3 ★ 主力場）。

## 設定步驟（只需做一次）

1. 解壓 `hkjc-top4-predictor.zip` 與 `hkjc-telegram-alert.zip` 至**同一層目錄**（例如桌面）。
2. 在 Telegram 搜尋你的 Bot **`@hkjcaitoolsbot`**，按 **Start** 或傳送任何一句訊息（例如 `hi`）。
3. 確認 `.env` 已填入 `TELEGRAM_BOT_TOKEN`（可複製 `.env.example` 為 `.env`），執行：
   ```bash
   python3 race_alert.py --find-chat-id
   ```
4. 試發一封「全日主力總覽」或「單場測試」到 Telegram 確認收到：
   ```bash
   python3 race_alert.py --send-summary
   python3 race_alert.py --send-test
   ```

## 日常啟動

- **Windows**：雙擊 `start_alert.bat`
- **macOS**：雙擊 `start_alert.command`
- **指令行**：
  ```bash
  python3 race_alert.py --summary                   # 預覽全日 v2.1 主力場與信心排序
  python3 race_alert.py --send-summary              # 立即推播全日主力總覽至 Telegram
  python3 race_alert.py --schedule                  # 查看今日每場推播時間表 (HKT)
  python3 race_alert.py --refresh                   # 啟動計時器（每場前 10 分鐘自動重抓＋實時風向＋推播）
  python3 race_alert.py --refresh --only-stars      # 只推播全日 Top-3 ★ 主力場（自動過濾五班混戰）
  python3 race_alert.py --race 3 --dry-run          # 只在畫面預覽第 3 場 v2.1 推播內容
  python3 race_alert.py --race 3 --send             # 立即重算並發送第 3 場預測
  ```

## 自訂風向／參數
預設自動抓取香港天文台（HKO）10 分鐘實時風向／風速；如想改用手動固定風向，可加 `--no-live-wind` 或編輯 `.env` 內的 `WIND_DIR` / `WIND_SPEED_KMH` / `LEAD_MINUTES`。
`sent_alerts.json` 會自動記錄已推播場次，重開程式不會重複發送。

> ⚠️ 安全提醒：`.env` 內含你的 Bot Token，切勿公開分享或上傳到公開 GitHub；如曾經在聊天室貼過 Token，建議日後可在 `@BotFather` 用 `/revoke` 重設新 Token。
