// Web Worker: chạy RandomX (rx/0) bằng randomx.js và dò nonce.
import './buffer-shim.js' // phải nạp trước randomx.js
import { randomx_init_cache, randomx_create_vm } from 'randomx.js'

let vm = null
let vmSeed = null
let job = null          // { job_id, blob: Uint8Array, target: bigint }
let jobVersion = 0
let nonce = 0
let step = 1
let running = false
let throttle = 0        // 0..0.9: tỉ lệ thời gian nghỉ
let hashes = 0

const hexToBytes = (hex) => {
  const out = new Uint8Array(hex.length / 2)
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.substr(i * 2, 2), 16)
  return out
}
const toHex = (bytes) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')

// Pool gửi target dạng hex little-endian, 4 byte (cũ) hoặc 8 byte.
function parseTarget(hex) {
  const b = hexToBytes(hex)
  let v = 0n
  for (let i = b.length - 1; i >= 0; i--) v = (v << 8n) | BigInt(b[i])
  if (b.length === 4) return 0xFFFFFFFFFFFFFFFFn / (0xFFFFFFFFn / v)
  return v
}

// 8 byte cuối của hash (little-endian) phải nhỏ hơn target
function hashValue(hash) {
  let v = 0n
  for (let i = 31; i >= 24; i--) v = (v << 8n) | BigInt(hash[i])
  return v
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const reportError = (e) => postMessage({ type: 'error', message: String(e?.stack || e?.message || e) })
self.addEventListener?.('error', (e) => reportError(e.error || e.message))
self.addEventListener?.('unhandledrejection', (e) => reportError(e.reason))

async function loop() {
  try { await mine() } catch (e) { running = false; reportError(e) }
}

async function mine() {
  while (running) {
    if (!vm || !job || vmSeed !== job.seed) { await sleep(100); continue }
    const version = jobVersion
    const t0 = performance.now()
    const blob = job.blob
    for (let i = 0; i < 2 && version === jobVersion; i++) {
      // nonce nằm ở byte 39..42 của blob
      blob[39] = nonce & 0xff
      blob[40] = (nonce >>> 8) & 0xff
      blob[41] = (nonce >>> 16) & 0xff
      blob[42] = (nonce >>> 24) & 0xff
      const hash = vm.calculate_hash(blob)
      hashes++
      if (hashValue(hash) < job.target) {
        postMessage({ type: 'share', job_id: job.job_id, nonce: toHex(blob.subarray(39, 43)), result: toHex(hash) })
      }
      nonce = (nonce + step) >>> 0
    }
    // nhường event loop để nhận job mới; nghỉ thêm nếu có throttle
    const busy = performance.now() - t0
    await sleep(throttle > 0 ? (busy * throttle) / (1 - throttle) : 0)
  }
}

setInterval(() => { postMessage({ type: 'hashes', count: hashes }); hashes = 0 }, 1000)

onmessage = (e) => {
  try { handle(e.data) } catch (err) { reportError(err) }
}

function handle(msg) {
  switch (msg.type) {
    case 'init-cache': {
      // Khởi tạo cache cho seed mới (mất vài giây, tốn ~256MB RAM)
      const cache = randomx_init_cache(hexToBytes(msg.seed), { shared: msg.shared })
      vm = randomx_create_vm(cache)
      vmSeed = msg.seed
      postMessage({ type: 'cache-ready', seed: msg.seed, handle: msg.shared ? cache.handle : null })
      break
    }
    case 'use-cache':
      vm = randomx_create_vm(msg.handle)
      vmSeed = msg.seed
      postMessage({ type: 'cache-ready', seed: msg.seed, handle: null })
      break
    case 'job':
      job = { job_id: msg.job.job_id, seed: msg.job.seed_hash, blob: hexToBytes(msg.job.blob), target: parseTarget(msg.job.target) }
      jobVersion++
      nonce = (Math.floor(Math.random() * 0x10000) * msg.step + msg.index) >>> 0
      step = msg.step
      break
    case 'throttle':
      throttle = msg.value
      break
    case 'start':
      if (!running) { running = true; loop() }
      break
    case 'stop':
      running = false
      break
  }
}

// Báo cho trang biết worker đã nạp xong (tin nhắn gửi trước lúc này có thể bị mất)
postMessage({ type: 'ready' })
