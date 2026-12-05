import { useEffect, useRef, useState } from 'react'
import { useMiner } from './useMiner'
import './App.css'

const maxThreads = navigator.hardwareConcurrency || 4
const isMobile = navigator.userAgentData?.mobile || /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
// Điện thoại: mặc định 2 luồng (ít RAM, dễ nóng, dễ bị trình duyệt đóng tab)
const defaultThreads = isMobile ? Math.min(2, maxThreads) : Math.max(1, Math.floor(maxThreads / 2))

// Lưu cài đặt + ý muốn đào qua các lần tải lại trang
const SETTINGS_KEY = 'miner-settings'
const loadSettings = () => {
  try { return JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {} } catch { return {} }
}
const saved = loadSettings()

export default function App() {
  const miner = useMiner()
  const [threads, setThreads] = useState(saved.threads ?? defaultThreads)
  const [cpu, setCpu] = useState(saved.cpu ?? 50) // % thời gian mỗi luồng được chạy

  const throttle = (pct) => 1 - pct / 100

  const persist = (patch) => {
    const next = { threads, cpu, mining: miner.running, ...patch }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(next))
  }

  const begin = () => { miner.start(threads, throttle(cpu)); persist({ mining: true }) }
  const halt = () => { miner.stop(); persist({ mining: false }) }

  // Tự đào lại khi tải lại trang, nếu lần trước đang đào và chưa bấm Dừng
  const autostarted = useRef(false)
  useEffect(() => {
    if (autostarted.current) return
    autostarted.current = true
    if (saved.mining) miner.start(threads, throttle(cpu))
    // chỉ chạy 1 lần khi mở trang
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
          Nếu trang bị tải lại, nó sẽ tự đào tiếp cho đến khi bạn bấm Dừng.
        </p>
      )}

      <label className="row">
        <span>Số luồng: <b>{threads}</b> / {maxThreads}</span>
        <input type="range" min="1" max={maxThreads} value={threads}
          disabled={miner.running} onChange={(e) => { setThreads(+e.target.value); persist({ threads: +e.target.value }) }} />
      </label>

      <label className="row">
        <span>Mức CPU mỗi luồng: <b>{cpu}%</b></span>
        <input type="range" min="10" max="100" step="10" value={cpu}
          onChange={(e) => { setCpu(+e.target.value); miner.setThrottle(throttle(+e.target.value)); persist({ cpu: +e.target.value }) }} />
      </label>

      {miner.running
        ? <button className="stop" onClick={halt}>Dừng</button>
        : <button onClick={begin}>Bắt đầu đào</button>}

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
