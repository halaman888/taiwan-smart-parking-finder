# 好停台灣｜台灣智慧停車位探測與優惠導航 App

專為台灣駕駛與信用卡停車優惠重度使用者設計的智慧停車搜尋、免費時數防超時倒數與一鍵導航 Web App，支援 **GitHub + Cloudflare Pages / Cloudflare Workers** 雙架構無縫部署。

## 核心功能

- **目的地搜尋與互動地圖**：串接 Google Places API (New) 自動完成與附近停車場探測，支援 GPS 一鍵定位與台灣熱門商圈快捷入口。
- **三大連鎖信用卡優惠優先篩選**：頂層快篩 **嘟嘟房（Dodohome）**、**台灣聯通（Taiwan Parking）**、**24TPS（永固便利停車）**，地圖氣泡與卡片給予專屬品牌顏色與信用卡徽章。
- **車輛友善規格與費率試算**：支援「只看平面車位」、限高標示（含車高超限紅字警示）、EV 充電樁、線上繳費篩選，以及平假日＋當日上限＋信用卡免費時數折抵後的實付金額排序。
- **停車中助手（Find My Car + 15 分鐘到期提醒）**：免費時數即時倒數計時器（到期前 15 分鐘自動跳出提醒）、樓層／車格／柱子拍照壓縮暫存、Google Maps / Apple Maps 一鍵導航。
- **車牌管理與動態線上繳費**：多車牌管理、LINE Pay / 街口支付 / Apple Pay / Google Pay / 信用卡優惠綁定；支援線上繳費場站可自動複製車牌開啟繳費頁，不支援場站明確顯示「此場站無支援線上繳費，請至現場繳費機操作」。
- **即時車位與來源同步**：內建 TDX Open Data OAuth2 串接與三大連鎖場站同步模組（未設定 TDX 金鑰時誠實標示「無即時車位資訊」）。

---

## Cloudflare 部署指南（雙模式皆相容）

### 方式 A：Cloudflare Pages（推薦，連接 GitHub 自動部署）
1. 前往 **Cloudflare Dashboard → Workers & Pages → Create → Pages → Connect to Git**。
2. 選擇此 Repository：`halaman888/taiwan-smart-parking-finder`。
3. 建置設定：
   - **Build command**：`npm run build`
   - **Build output directory**：`dist`
   - **Node version**：`22`（環境變數 `NODE_VERSION=22`）
4. 設定 **Environment Variables & Secrets**（Production 與 Preview 建議皆設定）：
   - `VITE_GOOGLE_MAPS_API_KEY`：前端地圖 Client Key（Build 時注入）
   - `VITE_GOOGLE_MAPS_MAP_ID`：`DEMO_MAP_ID`（或自訂 Cloud Map ID）
   - `GOOGLE_MAPS_API_KEY`：後端 Places API Server Key（Pages Functions 讀取）
   - `TDX_CLIENT_ID` / `TDX_CLIENT_SECRET`（選填，開啟台灣各縣市即時剩餘車位）
5. `functions/api/*` 會自動成為 Cloudflare Pages Functions API，`public/_headers` 已設定 `Cross-Origin-Opener-Policy: same-origin-allow-popups` 支援 Google 登入彈窗。

### 方式 B：Cloudflare Workers（Static Assets + API + Cron Triggers）
專案已內建 [wrangler.toml](./wrangler.toml) 與 [worker.js](./worker.js)，可透過 Cloudflare Workers Git Integration 或 GitHub Actions（`.github/workflows/ci.yml`）自動部署：
1. 在 GitHub Repo **Settings → Secrets and variables → Actions** 新增：
   - `CLOUDFLARE_API_TOKEN`
   - `CLOUDFLARE_ACCOUNT_ID`
   - `VITE_GOOGLE_MAPS_API_KEY`
2. 在 Cloudflare Worker 設定 Runtime Secret：
   ```bash
   npx wrangler secret put GOOGLE_MAPS_API_KEY
   # 選填：TDX 即時空位金鑰
   npx wrangler secret put TDX_CLIENT_ID
   npx wrangler secret put TDX_CLIENT_SECRET
   ```
3. 推送到 `main` 分支即可自動測試與部署，並每日定時觸發 `scheduled()` Cron 同步檢查。

---

## 本機開發

```bash
cp .env.example .env
# 填入 VITE_GOOGLE_MAPS_API_KEY 與 GOOGLE_MAPS_API_KEY
npm install
npm run server   # 啟動本機 API 代理 (port 3001)
npm run dev      # 啟動 Vite 前端開發伺服器
```

## 授權與條款
- 本專案整合 Google Maps Platform，使用受 [Google Maps Platform Terms of Service](https://cloud.google.com/maps-platform/terms) 規範。
