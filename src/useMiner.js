import { useCallback, useEffect, useRef, useState } from 'react'

const PROXY_URL = import.meta.env.VITE_PROXY_URL || 'ws://localhost:8080'

export function useMiner() {
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Đang dừng')
  const [hashrate, setHashrate] = useState(0)
  const [totalHashes, setTotalHashes] = useState(0)
  const [accepted, setAccepted] = useState(0)
  const [rejected, setRejected] = useState(0)
  const [found, setFound] = useState(0)

  const ref = useRef({ workers: [], ws: null, seed: null, rates: [], job: null })

  const stop = useCallback(() => {
    const s = ref.current
    s.workers.forEach((w) => w.terminate())
    s.ws?.close()
    Object.assign(s, { workers: [], ws: null, seed: null, rates: [], job: null })
    setRunning(false)
    setHashrate(0)
    setStatus('Đang dừng')
  }, [])

  const start = useCallback((threads, throttle) => {
    const s = ref.current
    if (s.workers.length) return
    const shared = self.crossOriginIsolated === true

    const sendJob = (w, i) => s.job && w.postMessage({ type: 'job', job: s.job, index: i, step: s.workers.length })

    s.rates = new Array(threads).fill(0)
    s.throttle = throttle
    let readyCount = 0
    setStatus('Đang nạp worker...')
    s.workers = Array.from({ length: threads }, (_, i) => {
      const w = new Worker(new URL('./miner.worker.js', import.meta.url), { type: 'module' })
      w.onmessage = (e) => {
        const m = e.data
        if (m.type === 'ready') {
          // Worker nạp xong mới gửi lệnh; đủ hết thì mới kết nối proxy
          w.postMessage({ type: 'throttle', value: s.throttle })
          w.postMessage({ type: 'start' })
          if (++readyCount === threads && s.workers.length) connect()
        } else if (m.type === 'hashes') {
          s.rates[i] = m.count
          if (i === 0) setHashrate(s.rates.reduce((a, b) => a + b, 0))
          setTotalHashes((t) => t + m.count)
        } else if (m.type === 'cache-ready') {
          // Worker 0 tạo cache dùng chung -> chia sẻ cho các worker còn lại
          if (m.handle) s.workers.slice(1).forEach((o) => o.postMessage({ type: 'use-cache', seed: m.seed, handle: m.handle }))
          if (i === 0) setStatus('Đang đào')
        } else if (m.type === 'error') {
          console.error('[miner worker ' + i + ']', m.message)
          setStatus('Lỗi worker: ' + m.message.split('\n')[0])
        } else if (m.type === 'share') {
          setFound((n) => n + 1)
          s.ws?.send(JSON.stringify({ type: 'submit', job_id: m.job_id, nonce: m.nonce, result: m.result }))
        }
      }
      return w
    })

    const connect = () => {
      const ws = new WebSocket(PROXY_URL)
      s.ws = ws
      setStatus('Đang kết nối proxy...')
      ws.onopen = () => ws.send(JSON.stringify({ type: 'login', worker: 'web' }))
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data)
        if (m.type === 'job') {
          s.job = m.job
          if (m.job.seed_hash !== s.seed) {
            s.seed = m.job.seed_hash
            setStatus('Đang khởi tạo RandomX cache (vài giây)...')
            if (shared) s.workers[0].postMessage({ type: 'init-cache', seed: s.seed, shared: true })
            else s.workers.forEach((w) => w.postMessage({ type: 'init-cache', seed: s.seed, shared: false }))
          }
          s.workers.forEach(sendJob)
        } else if (m.type === 'accepted') setAccepted((n) => n + 1)
        else if (m.type === 'rejected') setRejected((n) => n + 1)
        else if (m.type === 'status') setStatus(m.message)
        else if (m.type === 'error') setStatus('Lỗi: ' + m.message)
    }
    ws.onerror = () => setStatus('Không kết nối được proxy ' + PROXY_URL + ' (đã chạy "npm run proxy" chưa?)')
    ws.onclose = () => { if (ref.current.ws === ws) stop() }
    }
    setRunning(true)
  }, [stop])

  const setThrottle = useCallback((value) => {
    ref.current.throttle = value
    ref.current.workers.forEach((w) => w.postMessage({ type: 'throttle', value }))
  }, [])

  // Dừng khi rời trang
  useEffect(() => stop, [stop])

  return { running, status, hashrate, totalHashes, accepted, rejected, found, start, stop, setThrottle }
}
