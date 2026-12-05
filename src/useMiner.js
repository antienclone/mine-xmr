import { useCallback, useEffect, useRef, useState } from 'react'

const PROXY_URL = import.meta.env.VITE_PROXY_URL || 'ws://localhost:8080'
const RECONNECT_DELAYS = [2, 5, 10, 20, 30] // giây, tăng dần

export function useMiner() {
  const [running, setRunning] = useState(false)
  const [status, setStatus] = useState('Đang dừng')
  const [hashrate, setHashrate] = useState(0)
  const [totalHashes, setTotalHashes] = useState(0)
  const [accepted, setAccepted] = useState(0)
  const [rejected, setRejected] = useState(0)
  const [found, setFound] = useState(0)
  const [wakeLock, setWakeLock] = useState(false)

  const ref = useRef({ workers: [], ws: null, seed: null, readySeed: null, rates: [], job: null })

  // Giữ màn hình sáng khi đang đào (trình duyệt điện thoại dừng trang khi tắt màn hình)
  const acquireWakeLock = useCallback(async () => {
    const s = ref.current
    if (!navigator.wakeLock || s.lock || !s.workers.length) return
    try {
      s.lock = await navigator.wakeLock.request('screen')
      setWakeLock(true)
      s.lock.addEventListener('release', () => { s.lock = null; setWakeLock(false) })
    } catch {
      setWakeLock(false)
    }
  }, [])

  const stop = useCallback(() => {
    const s = ref.current
    clearTimeout(s.reconnectTimer)
    s.workers.forEach((w) => w.terminate())
    const ws = s.ws
    Object.assign(s, { workers: [], ws: null, seed: null, readySeed: null, rates: [], job: null, retries: 0 })
    ws?.close()
    s.lock?.release()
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
    s.retries = 0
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
          if (i === 0) { s.readySeed = m.seed; setStatus('Đang đào') }
        } else if (m.type === 'error') {
          console.error('[miner worker ' + i + ']', m.message)
          setStatus('Lỗi worker: ' + m.message.split('\n')[0])
        } else if (m.type === 'share') {
          setFound((n) => n + 1)
          if (s.ws?.readyState === WebSocket.OPEN) {
            s.ws.send(JSON.stringify({ type: 'submit', job_id: m.job_id, nonce: m.nonce, result: m.result }))
          }
        }
      }
      return w
    })

    const connect = () => {
      const ws = new WebSocket(PROXY_URL)
      s.ws = ws
      setStatus(s.retries ? 'Đang kết nối lại proxy...' : 'Đang kết nối proxy...')
      ws.onopen = () => ws.send(JSON.stringify({ type: 'login', worker: 'web' }))
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data)
        if (m.type === 'job') {
          s.retries = 0
          s.job = m.job
          if (m.job.seed_hash !== s.seed) {
            s.seed = m.job.seed_hash
            setStatus('Đang khởi tạo RandomX cache (vài giây)...')
            if (shared) s.workers[0].postMessage({ type: 'init-cache', seed: s.seed, shared: true })
            else s.workers.forEach((w) => w.postMessage({ type: 'init-cache', seed: s.seed, shared: false }))
          } else if (s.readySeed === s.seed) {
            setStatus('Đang đào')
          }
          s.workers.forEach(sendJob)
        } else if (m.type === 'accepted') setAccepted((n) => n + 1)
        else if (m.type === 'rejected') setRejected((n) => n + 1)
        else if (m.type === 'status') setStatus(m.message)
        else if (m.type === 'error') setStatus('Lỗi: ' + m.message)
      }
      ws.onclose = () => {
        // Mất kết nối (mạng chập chờn, proxy/pool ngắt, tab bị treo nền): giữ worker, kết nối lại
        if (s.ws !== ws || !s.workers.length) return
        const delay = RECONNECT_DELAYS[Math.min(s.retries, RECONNECT_DELAYS.length - 1)]
        s.retries++
        setStatus(`Mất kết nối proxy, thử lại sau ${delay}s (lần ${s.retries})...`)
        s.reconnectTimer = setTimeout(() => { if (s.workers.length) connect() }, delay * 1000)
      }
    }
    s.connect = connect
    setRunning(true)
    acquireWakeLock()
  }, [acquireWakeLock])

  const setThrottle = useCallback((value) => {
    ref.current.throttle = value
    ref.current.workers.forEach((w) => w.postMessage({ type: 'throttle', value }))
  }, [])

  useEffect(() => {
    // Wake lock tự mất khi người dùng rời tab -> xin lại khi quay về.
    // Kết nối có thể đã chết trong lúc tab bị treo -> kết nối lại ngay.
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return
      const s = ref.current
      if (!s.workers.length) return
      acquireWakeLock()
      if (s.ws && s.ws.readyState > WebSocket.OPEN) {
        clearTimeout(s.reconnectTimer)
        s.connect()
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      stop() // dừng khi rời trang
    }
  }, [acquireWakeLock, stop])

  return { running, status, hashrate, totalHashes, accepted, rejected, found, wakeLock, start, stop, setThrottle }
}
