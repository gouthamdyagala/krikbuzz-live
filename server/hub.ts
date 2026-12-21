import type { Server } from 'node:http'
import { WebSocketServer, WebSocket } from 'ws'
import type { Store } from './store.ts'

export function cursor(value: unknown) {
  return typeof value === 'string' && /^\d+$/.test(value) && Number.isSafeInteger(Number(value)) ? Number(value) : -1
}

export function hub(server: Server, store: Store) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 })
  const live = new Set<WebSocket>()
  const pending = new WeakSet<WebSocket>()
  wss.on('connection', (socket, req) => {
    const params = new URL(req.url!, 'http://localhost').searchParams
    let seq = cursor(params.get('since') ?? '0')
    const origin = process.env.PUBLIC_ORIGIN
    if (params.get('matchId') !== 'demo' || seq < 0 || seq > store.ball.seq ||
      (origin && req.headers.origin && req.headers.origin !== origin)) {
      socket.close(1008,'Invalid match, cursor or origin')
      return
    }
    socket.on('error', () => socket.terminate())
    socket.on('close', () => live.delete(socket))
    socket.on('pong', () => pending.delete(socket))
    function replay() {
      if (socket.readyState !== WebSocket.OPEN) return
      if (socket.bufferedAmount > 256 * 1024) return void setTimeout(replay, 25)
      for (const b of store.balls(seq, store.ball.seq, 128)) {
        socket.send(JSON.stringify(b))
        seq = b.seq
      }
      if (seq < store.ball.seq) return void setImmediate(replay)
      // No await between checking the committed head and joining live broadcasts.
      live.add(socket)
      socket.send(JSON.stringify({type:'ready', seq}))
    }
    replay()
  })
  const ping = setInterval(() => {
    for (const socket of wss.clients) {
      if (pending.has(socket)) socket.terminate()
      else {
        pending.add(socket)
        socket.ping()
      }
    }
  }, 20000)
  function broadcast(event: object) {
    const frame = JSON.stringify(event)
    for (const socket of live) {
      if (socket.bufferedAmount > 512 * 1024) socket.terminate()
      else if (socket.readyState === WebSocket.OPEN) socket.send(frame)
    }
  }
  function close() {
    clearInterval(ping)
    for (const socket of wss.clients) socket.terminate()
    wss.close()
  }
  return {broadcast, close}
}
