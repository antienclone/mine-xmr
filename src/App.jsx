import { useState } from 'react'
import { useMiner } from './useMiner'
import './App.css'

const maxThreads = navigator.hardwareConcurrency || 4
const isMobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
// Điện thoại: mặc định 2 luồng (ít RAM, dễ nóng, dễ bị trình duyệt đóng tab)
const defaultThreads = isMobile ? Math.min(2, maxThreads) : Math.max(1, Math.floor(maxThreads / 2))

export default function App() {
  const miner = useMiner()
  const [threads, setThreads] = useState(defaultThreads)
  const [cpu, setCpu] = useState(50) // % thời gian mỗi luồng được chạy

  const throttle = (pct) => 1 - pct / 100

  return (
    <main className="miner">
      <h1>Monero web miner</h1>
      <p className="note">
        Trang này dùng CPU của máy bạn để đào Monero (XMR) cho đến khi bạn bấm Dừng hoặc đóng tab.
        Máy sẽ nóng hơn và tốn điện hơn.
      </p>
      {isMobile && (
        <p className="note">
          Trên điện thoại: giữ trang này mở và màn hình sáng. Tắt màn hình hoặc chuyển app khác thì trình duyệt sẽ tạm dừng đào.
        </p>
      )}

      <label className="row">
        <span>Số luồng: <b>{threads}</b> / {maxThreads}</span>
        <input type="range" min="1" max={maxThreads} value={threads}
          disabled={miner.running} onChange={(e) => setThreads(+e.target.value)} />
      </label>

      <label className="row">
        <span>Mức CPU mỗi luồng: <b>{cpu}%</b></span>
        <input type="range" min="10" max="100" step="10" value={cpu}
          onChange={(e) => { setCpu(+e.target.value); miner.setThrottle(throttle(+e.target.value)) }} />
      </label>

      {miner.running
        ? <button className="stop" onClick={miner.stop}>Dừng</button>
        : <button onClick={() => miner.start(threads, throttle(cpu))}>Bắt đầu đào</button>}

      <section className="stats">
        <div><span>Trạng thái</span><b>{miner.status}</b></div>
        {miner.running && (
          <div><span>Giữ màn hình sáng</span><b>{miner.wakeLock ? 'Đang bật' : 'Không hỗ trợ / đã tắt'}</b></div>
        )}
        <div><span>Tốc độ</span><b>{miner.hashrate} H/s</b></div>
        <div><span>Tổng số hash</span><b>{miner.totalHashes.toLocaleString()}</b></div>
        <div><span>Share tìm được</span><b>{miner.found}</b></div>
        <div><span>Pool chấp nhận / từ chối</span><b>{miner.accepted} / {miner.rejected}</b></div>
      </section>
    </main>
  )
}
