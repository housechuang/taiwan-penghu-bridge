# 臺灣・澎湖海空動態（獨立靜態網站）

這個資料夾是獨立的 Leaflet 單頁網站，與原本的臺澎連結指數 / 橋梁展演後端分開部署。

## 部署
Render Static Site 設定：
- Repository: https://github.com/housechuang/taiwan-penghu-bridge
- Branch: main
- Root Directory: air-sea-map
- Build Command: 留空
- Publish Directory: .

展場電腦只需瀏覽器，不需安裝 Python 或執行本機服務。

## 資料來源與限制
- 航機：ADSB.lol 公開資料 API，北、中、南三區各 250 NM，約每 10 分鐘輪詢一次。API 免金鑰但有使用限制；三區輪詢約 432 次/日/瀏覽器 IP。請勿高頻刷新或大量同時開啟。
- 船舶：Open Waters AIS WebSocket 志願接收資料。實際涵蓋率取決於沿岸接收站及服務端訂閱政策，並非所有海域都有訊號。
- 航機與船舶位置超過 5 分鐘即移除。資料來源拒絕連線或無回報時，畫面顯示錯誤/等待狀態，不以模擬資料冒充。
- 地圖底圖使用 OpenStreetMap；Leaflet 程式庫由 unpkg CDN 載入。
- 公開展出前請再次確認資料來源的服務條款、署名及再利用授權。此版本是瀏覽器直接連線上游 API，並非集中式資料代理；多人同時使用會增加上游請求。
