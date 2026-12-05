// WebSocket <-> Stratum proxy.
// Trình duyệt không mở được TCP socket, nên mỗi tab kết nối WebSocket tới đây,
// proxy mở 1 kết nối TCP tới pool và chuyển tiếp job / share.
import net from 'node:net'
import http from 'node:http'
import { readFileSync } from 'node:fs'
import { WebSocketServer } from 'ws'

const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'))
const WALLET = process.env.WALLET || config.wallet
const POOL_HOST = process.env.POOL_HOST || config.pool.host
const POOL_PORT = Number(process.env.POOL_PORT || config.pool.port)
const PORT = Number(process.env.PORT || config.listenPort)

if (!WALLET || WALLET.startsWith('DIA_CHI')) {
  console.error('Chưa cấu hình ví: sửa "wallet" trong server/config.json hoặc đặt biến môi trường WALLET.')
  process.exit(1)
}

// HTTP server trả 200 cho health check (Render, v.v.), WebSocket dùng chung cổng
const server = http.createServer((req, res) => { res.writeHead(200); res.end('xmr proxy ok') })
const wss = new WebSocketServer({ server })
server.listen(PORT, () => console.log(`Proxy đang nghe ws://localhost:${PORT} -> ${POOL_HOST}:${POOL_PORT}`))

wss.on('connection', (ws) => {
  const send = (msg) => ws.readyState === ws.OPEN && ws.send(JSON.stringify(msg))
  let pool = null
  let sessionId = null
  let nextId = 1
  const pending = new Map() // id rpc -> loại request
  let buffer = ''

  const rpc = (method, params) => {
    const id = nextId++
    pending.set(id, method)
    pool.write(JSON.stringify({ id, jsonrpc: '2.0', method, params }) + '\n')
  }

  const handlePoolMessage = (msg) => {
    if (msg.method === 'job') return send({ type: 'job', job: msg.params })

    const method = pending.get(msg.id)
    pending.delete(msg.id)
    if (method === 'login') {
      if (msg.error) return send({ type: 'error', message: msg.error.message })
      sessionId = msg.result.id
      send({ type: 'status', message: 'Đã đăng nhập pool' })
      if (msg.result.job) send({ type: 'job', job: msg.result.job })
    } else if (method === 'submit') {
      if (msg.error) send({ type: 'rejected', message: msg.error.message })
      else send({ type: 'accepted' })
    }
  }

  const connectPool = (worker) => {
    pool = net.connect(POOL_PORT, POOL_HOST, () => {
      rpc('login', { login: WALLET, pass: worker || 'web', agent: 'react-web-miner/1.0', algo: ['rx/0'] })
    })
    pool.setEncoding('utf8')
    pool.on('data', (chunk) => {
      buffer += chunk
      let idx
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx).trim()
        buffer = buffer.slice(idx + 1)
        if (!line) continue
        try { handlePoolMessage(JSON.parse(line)) } catch (e) { console.error('Lỗi parse từ pool:', e.message) }
      }
    })
    pool.on('error', (e) => send({ type: 'error', message: 'Pool: ' + e.message }))
    pool.on('close', () => { send({ type: 'error', message: 'Mất kết nối pool' }); ws.close() })
  }

  // Giữ kết nối sống
  const keepalive = setInterval(() => sessionId && rpc('keepalived', { id: sessionId }), 60_000)

  ws.on('message', (data) => {
    let msg
    try { msg = JSON.parse(data) } catch { return }
    if (msg.type === 'login' && !pool) connectPool(msg.worker)
    else if (msg.type === 'submit' && sessionId) {
      rpc('submit', { id: sessionId, job_id: msg.job_id, nonce: msg.nonce, result: msg.result })
    }
  })

  ws.on('close', () => {
    clearInterval(keepalive)
    pool?.destroy()
  })
})
