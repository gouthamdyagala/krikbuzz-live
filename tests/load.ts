import { WebSocket } from 'ws'
import { once } from 'node:events'
import assert from 'node:assert/strict'
import type { Ball } from '../shared/cricket.ts'

const base = (process.argv[2] || 'http://localhost:3000').replace(/\/$/,'')
const path = base + '/api/matches/demo'
const start = (await (await fetch(path)).json()).ball.seq
const latencies:number[]=[]
const timeout = setTimeout(()=>{throw Error('Timed out waiting for replay or live balls')},30000)
function connect(since:number, count:number) {
  return new Promise<number>((resolve,reject)=>{
    const ws = new WebSocket(base.replace(/^http/,'ws') + '/ws?matchId=demo&since='+since)
    let last = since
    ws.on('error',reject)
    ws.on('message',raw=>{
      const b:Ball = JSON.parse(String(raw))
      if (b.type!=='ball') return
      assert.equal(b.seq,last+1)
      last = b.seq
      if (since === start) latencies.push(Date.now()-b.timestamp)
      if (last-since===count) { ws.close(); resolve(last) }
    })
    once(ws,'close').then(()=>{ if (last-since<count) reject(Error('early close')) })
  })
}
const results = await Promise.all(Array.from({length:50},()=>connect(start,5)))
assert.ok(results.every(n=>n===start+5))
await new Promise(resolve=>setTimeout(resolve,5500))
const head = (await (await fetch(path)).json()).ball.seq
assert.ok(head>=results[0]+1)
await connect(results[0],head-results[0]+1)
clearTimeout(timeout)
latencies.sort((a,b)=>a-b)
console.log({clients:50, deliveries:latencies.length, p95ms:latencies[Math.floor(.95*latencies.length)], maxMs:latencies.at(-1), replayed:head-results[0]})
assert.ok(latencies[0]>=0 && latencies.at(-1)!<1000,'Check host clocks or latency')
