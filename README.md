# 酷澎降價雷達 Coupang Radar

專為台灣酷澎（Coupang TW）打造的 **標錯價與大量降價追蹤雷達網站**。內建每 30 分鐘自動排程掃描、SQLite 歷史價格曲線資料庫、疑似標錯價紅標警報區、酷澎官方商品實圖顯示、Discord／Telegram 即時推播，以及 GitHub 雲端／NAS Docker 一鍵部署支援。

> **安全提醒**：本專案**完全不需要、也不會索取你的酷澎個人帳號與密碼**。所有公開商品價格與官方 CDN 商品圖（`thumbnail.coupangcdn.com`）皆以公開訪客方式載入，或透過自訂商品 Feed 匯入。

---

## 核心功能

- **疑似標錯價專屬警報區**：當售價較 30 日均價驟降 ≥ 50%（可於設定頁自訂）或半小時內大幅暴跌時，自動標示紅標置頂。
- **酷澎官方實圖與人性化好逛介面**：
  - 直接顯示酷澎官方 CDN 商品圖（`referrerPolicy="no-referrer"` 搭配本機備援防破圖）與迷你價格走勢圖（Sparkline）。
  - 預設依「降價幅度最高」排序，亦支援「疑似標錯價優先」、「低於均價最多」、「現省金額最高」、「價格由低到高」。
  - 類別快速切換（3C電玩、居家家電、日用母嬰、食品飲料、保健美妝、廚房餐廚、火箭跨境）、最低折扣滑桿、價格區間篩選、一鍵收藏與隱藏已看過商品。
- **互動式歷史價格走勢圖**：點擊任一商品卡片即可查看 7 天／完整歷史價格曲線、30 日均價參考線與「歷史新低」標記。
- **每 30 分鐘排程與雙軌擷取引擎**：
  - `hybrid`（混合雙軌）：同時巡檢你在追蹤清單加入的公開商品連結，並以即時模擬資料維持介面動態。
  - `public_web`（公開網頁掃描）：適合部署於自家電腦或 NAS 住宅網路，定時檢查追蹤清單內的 `tw.coupang.com` 公開商品頁；若遇到流量保護（HTTP 403/429），系統會遵守規範立即停止該輪抓取並完整保留既有資料。
  - 支援 `POST /api/import` 與網頁內建 JSON 匯入器，方便串接 Coupang Partners 聯盟行銷或外部商品 Feed。
- **Discord / Telegram 即時推播**：可在網站設定頁填入 Webhook URL 或 Bot Token，並一鍵發送測試訊息。

---

## 部署方式

### 方式一：從 GitHub 一鍵部署到雲端（Render 免費入門／Zeabur 中文介面推薦）

本專案已內建 `Dockerfile`、`render.yaml` 與每 30 分鐘外部喚醒排程（`.github/workflows/scheduled-scan.yml`）：

- **Render（有免費方案，一鍵匯入最簡單）**：
  - 直接點擊一鍵部署連結：https://render.com/deploy?repo=https://github.com/xbbfox-99/coupang-radar
  - 免費方案 15 分鐘無流量會休眠；部署完成後，只要到本 GitHub Repo 的 **Settings → Secrets and variables → Actions → Variables** 新增 `RADAR_APP_URL`（填入你的 Render 網址），GitHub Actions 就會每 30 分鐘自動幫你喚醒並執行掃描！
- **Zeabur（台灣開發者最愛、全中文介面、不易休眠）**：
  - 登入 [Zeabur](https://zeabur.com) → 建立專案 → 新增服務 → Git → 選擇 `xbbfox-99/coupang-radar` → 自動偵測 `Dockerfile` 上線。
  - 在服務的「硬碟 / Volumes」掛載 `/app/data`，即可永久保存 SQLite 歷史價格曲線。
- **Railway**：New Project → Deploy from GitHub repo → 選擇 `xbbfox-99/coupang-radar` 並設定 Volume 掛載 `/app/data`。

> 註：GitHub Pages 僅支援純靜態網頁，無法執行後端 Node.js 每 30 分鐘排程與 SQLite 資料庫；因此建議將程式碼放在 GitHub，再透過 Zeabur / Render / Railway 或自家 NAS Docker 拉取部署。

### 方式二：自家電腦 / NAS 使用 Docker Compose 部署（最推薦用於公開網頁掃描）

```bash
git clone https://github.com/xbbfox-99/coupang-radar.git
cd coupang-radar
cp .env.example .env
docker compose up -d --build
```

啟動後於瀏覽器開啟：`http://<你的主機IP>:3001`  
歷史價格資料庫會持久化保存於 `./data/radar.db`，重啟容器不會遺失資料。

### 方式三：本機 Node.js 直接啟動（需要 Node.js 22+）

```bash
npm install
npm run build
npm start
```

---

## 外部商品 Feed 匯入 API

若你有自己的外部資料來源或 Coupang Partners 商品清單，可直接送 POST 請求至 `/api/import`：

```bash
curl -X POST http://localhost:3001/api/import \
  -H "Content-Type: application/json" \
  -d '{
    "items": [
      {
        "title": "商品完整名稱",
        "brand": "品牌名稱",
        "category": "3C電玩",
        "delivery_type": "火箭速配",
        "original_price": 3990,
        "current_price": 1290,
        "image_url": "https://thumbnail.coupangcdn.com/...",
        "product_url": "https://www.tw.coupang.com/products/..."
      }
    ]
  }'
```
