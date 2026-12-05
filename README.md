# Monero web miner (React + randomx.js)

## Cấu trúc
- `src/miner.worker.js` — Web Worker chạy RandomX (rx/0) bằng `randomx.js`, dò nonce, gửi share.
- `src/useMiner.js` — hook quản lý worker, kết nối proxy, đếm hashrate/share.
- `src/App.jsx` — giao diện: chọn số luồng, mức CPU, ô đồng ý, nút Bắt đầu/Dừng.
- `server/proxy.js` — proxy WebSocket ↔ Stratum TCP (trình duyệt không mở được TCP tới pool).
- `server/config.json` — ví XMR, pool, cổng proxy.

## Chạy
1. Sửa `server/config.json`: đặt `"wallet"` là địa chỉ ví Monero của bạn (bắt đầu bằng `4` hoặc `8`).
2. Terminal 1: `npm run proxy`
3. Terminal 2: `npm run dev`, mở http://localhost:5173
4. Tick ô đồng ý → **Bắt đầu đào**. Xem số dư tại https://supportxmr.com (dán địa chỉ ví).

## Deploy
Proxy phải chạy trên server (VPS). Build web với `VITE_PROXY_URL=wss://ten-mien-cua-ban/ws npm run build`.
Web server phải gửi header `Cross-Origin-Opener-Policy: same-origin` và
`Cross-Origin-Embedder-Policy: require-corp` để các worker dùng chung cache (tiết kiệm RAM).
