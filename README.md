# Sykes Scanner — 永續合約訊號掃描器

**🔴 線上 Demo：[sykes-scanner.vercel.app](https://sykes-scanner.vercel.app/)**（即時 Binance 資料，免安裝、免 API Key，點開就能用）

> **English summary:** A React dashboard that scans Binance USDT pairs every 15 seconds and scores them with a 4-factor model (momentum, volume, position in day range, funding-rate sentiment) inspired by Timothy Sykes' trading approach. It classifies LONG / SHORT / WAIT setups, suggests ATR-style SL/TP levels, and shows per-coin detail (72h mini chart, open-interest analysis, ROC, relative strength vs BTC). All data comes from Binance public APIs directly in the browser — no backend, no API keys. **Not investment advice.**

每 15 秒掃描 Binance 全部 USDT 交易對，用四因子模型評分，篩出做多、做空與等回調的候選幣種，並提供點位參考與個幣深度分析。純前端、無後端、不需要 API Key，資料直接來自 Binance 公開 API。

<!-- TODO: 將實際運行截圖存為 docs/screenshot.png 後，取消下一行註解 -->
<!-- ![Sykes Scanner 截圖](docs/screenshot.png) -->

> 📸 截圖待補：本機 `npm start` 後截圖存至 `docs/screenshot.png`，再取消上方圖片註解。

## 功能

- **全市場掃描**：Binance 現貨 24h 行情 + 永續合約資金費率，15 秒自動刷新，附倒數與手動刷新
- **篩選與排序**：A 級最佳 / 做多 / 做空 / 等回調 / 極端資金費率 / 觀察 / 全部；可依漲跌幅、評分、成交量、資金費率排序，支援幣種搜尋（最多顯示 60 筆）
- **市場情緒條**：以掃描幣種的平均資金費率判斷多空擁擠程度
- **BTC 即時價格**標頭、每個幣種的日內區間 RangeBar（開盤→現價位置）
- **個幣詳情面板**（點任一列開啟）：
  - 近 72 小時 1h K 線迷你圖 + OI（未平倉量）柱狀圖
  - OI 分析：1h / 24h 變化，及「價格 × OI」四象限訊號（強多建倉 / 軋空反彈 / 強空建倉 / 多殺出場）
  - 資金費率情緒解讀與年化費率
  - SL / TP1 / TP2 點位與 R:R 風險報酬比
  - ROC 漲跌幅（1W / 3M / 6M / 9M / 12M）、近 5 日相對 BTC 的相對強度（RS）
  - 槓桿計算機（投入資金、槓桿倍數、止損虧損、TP 獲利、爆倉距離）
  - 一鍵跳轉 Binance 合約頁與 TradingView 圖表
- 無永續合約的現貨幣種會標示「現貨」徽章，資金費率欄顯示無合約，不會崩潰

## 訊號邏輯（四因子評分）

設計原則是**抗過度擬合**：四個因子各自加分、不串聯複雜條件，門檻用整數與市場慣例值，方向只用兩條簡單規則，品質等級直接由總分推導。

掃描範圍先過濾：USDT 交易對、排除槓桿代幣（UP/DOWN/BEAR/BULL）、24h 成交額 ≥ 50 萬 USDT、成交筆數 ≥ 100。

### 方向判定

| 方向 | 條件 |
| --- | --- |
| **LONG** | 24h 漲幅 3%–20%、現價位於日高 72%–94%（回調區）、成交額 ≥ 300 萬 USDT |
| **SHORT** | 24h 漲幅 ≥ 15%、現價 ≥ 日高 93%（貼頂）、成交額 ≥ 1,000 萬 USDT |
| **NEUTRAL** | 其餘 |

漲幅超過 20% 不給 LONG（追高區或做空候選）；SHORT 優先於 LONG。

### 四因子評分（滿分約 12 分）

1. **動能 Momentum**（24h 漲幅）：≥25% +4、≥15% +3、≥8% +2、≥3% +1、<−5% −1
2. **成交量 Volume**（24h 成交額）：≥5,000 萬 +3、≥1,500 萬 +2、≥300 萬 +1
3. **位置 Position**（現價 / 日高）：≥94%（頂部）+2、82%–94%（回調區）+2、≥72% +1
4. **情緒 Sentiment**（8h 資金費率）：<−0.05%（空方過擠，軋空潛力）+2、<−0.01% +1、>0.10%（多方擁擠）−1

### 品質等級

- **WAIT（等）**：漲幅 ≥15% 且現價 ≥ 日高 96%——貼頂追高警告，等回調至日高 80–90%
- **A**：有方向且總分 ≥7
- **B**：有方向且總分 ≥5
- **C**：無明確訊號或信號弱

### 點位（SL / TP）

以日內振幅（高−低）作為波動單位：SL 距進場 0.08 倍振幅（且不穿越日低/日高）、TP1 為 0.16 倍、TP2 為 0.32 倍，方向感知（LONG 向上、SHORT 向下）。

## 架構

```
src/
├── App.js                  # 主畫面：掃描、篩選、排序、列表
├── lib/
│   ├── api.js              # Binance 現貨 / 合約 API 端點
│   ├── analyze.js          # 四因子評分與訊號邏輯（純函式）
│   └── format.js           # 數字格式化、資金費率顏色/標籤、方向與品質樣式常數
└── components/
    ├── RangeBar.js         # 日內區間迷你圖（SVG）
    ├── SentimentBar.js     # 市場情緒條
    ├── MiniChart.js        # 72h 價格線 + OI 柱狀圖（SVG）
    ├── LeverageCalc.js     # 槓桿計算機
    └── DetailPanel.js      # 個幣詳情面板（圖表 / OI / ROC / RS / 點位）
```

資料流：`App` 每 15 秒平行抓取現貨 24h 行情與全部永續合約資金費率（`premiumIndex` 一次取得），逐幣跑 `analyze()` 評分後渲染；詳情面板開啟時再抓該幣的 1h K 線、OI 歷史、日 K 線與 BTC 日 K 線。圖表全部手寫 SVG，無圖表函式庫。

## 如何運行

```bash
npm install
npm start        # 開發模式，http://localhost:3000
npm run build    # 生產建置
npm test         # 測試
```

不需要任何 API Key 或環境變數，Binance 公開 API 支援瀏覽器跨域呼叫。

## 免責聲明

本專案為個人學習與研究用途，訊號與點位僅供參考，**非投資建議**。加密貨幣合約交易風險極高，可能損失全部本金；任何交易決策請自行判斷並承擔風險。
