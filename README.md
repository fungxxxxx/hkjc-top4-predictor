# HKJC 無賠率 Top-4 預測及模擬投注套件

直接用瀏覽器打開 HTML 檔即可使用（毋須安裝 Node.js）。

## 一鍵更新最新賽日（星期三跑馬地／星期日沙田）

每次馬會公布新排位表後，雙擊以下其中一個檔案即可自動抓取最新所有場次、騎練戰績並更新全部 4 個網頁（只需電腦已裝 Python 3，零額外套件）：

- **Windows**：雙擊 `更新最新賽日.bat`
- **macOS**：雙擊 `更新最新賽日.command`
- **指令行（可指定日期／馬場）**：
  ```bash
  python3 update_racecard.py                               # 自動抓下一個賽日
  python3 update_racecard.py --date 2026/12/27 --venue ST  # 指定沙田日期
  python3 update_racecard.py --wind-dir E --wind-speed 22  # 自訂預設風向風速
  ```

## 賽後一鍵抓取真實賽果與官方派彩（免手動輸入）

每場跑完並公布派彩後（或全晚完場後），雙擊即可自動抓齊馬會官方頭 4 名及所有彩池派彩，並寫入網頁：

- **Windows**：雙擊 `抓取真實賽果.bat`
- **macOS**：雙擊 `抓取真實賽果.command`
- **指令行**：`python3 fetch_results.py`（或 `--race 1` 只抓第 1 場）

抓完後重新整理 `hkjc_arcade_betslip.html` 或 `index.html`，按 **「⚡ 一鍵自動結算全部官方賽果」** 即可自動派彩計回報！

## 檔案列表

| 檔案 | 用途 |
|---|---|
| `index.html` | 無賠率 Top-4 預測分析器（全日總結、$100 投注分配、30 秒自動重算、模擬帳簿） |
| `hkjc_arcade_betslip.html` | 8-bit 像素街機模擬落注終端（自訂金額、一鍵官方賽果自動派彩） |
| `hkjc_triple_trio_ev.html` | 三T 多寶值博率計算器（模型中獎機率 + 打和派彩） |
| `hkjc_3d_racing_game.html` | Three.js 3D 跑馬投注遊戲 |
| `update_racecard.py` | 一鍵自動抓馬會最新賽日排位表＋騎練戰績並同步更新全部網頁 |
| `fetch_results.py` | 一鍵自動抓馬會官方真實賽果＋全彩池派彩並寫入網頁自動結算 |
| `model.py` | Python 無賠率 8 因子 + Plackett-Luce 預測引擎 |
| `watch_odds.py` | CLI 賠率監察（`python3 watch_odds.py --interval 30`） |
| `data/latest.json` | 最新賽日騎練／檔位統計及全場排位資料 |
| `apply_theme.js` | 本機深色／淺色主題注入工具（四個網頁右下角均附切換掣） |

⚠️ 純虛擬資金模擬，僅供研究參考。
