import { WebSocket } from 'ws'
import assert from 'node:assert/strict'
import {setTimeout as wait} from 'node:timers/promises'

const base = new URL(process.argv[2] || 'http://localhost:3000')
const sockets: WebSocket[] = []
const sent = new Map<number,number>()
const arrivals = new Map<number,number[]>()
const timeout = setTimeout(()=>{throw Error('Timeout waiting for replay or live balls')},45000)

// The last request that saw N-1 necessarily began before N was committed.
// Time from that request to receipt of N is a conservative upper bound.
// Both timestamps use the same monotonic clock, even for remote servers.
async function head() {
  const at = performance.now()
  const res = await fetch(new URL('/api/matches',base),{cache:'no-store',signal:AbortSignal.timeout(5000)})
  assert.ok(res.ok)
  const seq:number = (await res.json()).matches.find((m:{id:string})=>m.id==='demo').seq
  sent.set(seq,at)
  return seq
}

function connect(since:number, replay=false) {
  const url = new URL('/ws?matchId=demo&since='+since, base)
  url.protocol = base.protocol==='https:'?'wss:':'ws:'
  const ws = new WebSocket(url,{origin:base.origin})
  sockets.push(ws)
  let last=since, ready=false
  return new Promise<number>((resolve,reject)=>{
    ws.on('error',reject)
    ws.on('close',()=>reject(Error('Connection closed early')))
    ws.on('message',raw=>{
      const at=performance.now()
      const event=JSON.parse(String(raw))
      if (event.type==='ready') {
        assert.equal(event.seq,last,'Replay must finish before ready')
        ready=true
        if (!replay) resolve(last)
      }
      if (event.type!=='ball') return
      assert.equal(event.seq,++last,'Missing or duplicate ball')
      if (!ready) return
      if (replay) return resolve(last-since-1)
      const times=arrivals.get(last)??[]
      times.push(at)
      arrivals.set(last,times)
    })
  })
}

try {
  const since=await head()
  await Promise.all(Array.from({length:50},()=>connect(since)))
  // Give each socket a complete delivery interval before measurement.
  const warm=(await head())+1
  const end=warm+5
  while (await head()<end || arrivals.get(end)?.length!==50) await wait(120)
  const times:number[]=[]
  for (let seq=warm+1;seq<=end;seq++) {
    const seen=arrivals.get(seq)??[]
    assert.equal(seen.length,50,'Every client must receive ball '+seq)
    const before=sent.get(seq-1)
    assert.ok(before!==undefined,'Missing latency probe for '+seq)
    times.push(...seen.map(at=>at-before))
  }
  sockets.forEach(ws=>ws.close())
  await wait(6200)
  const replayed=await connect(end,true)
  assert.ok(replayed>=2,'Expected multiple missed balls followed by a live ball')
  times.sort((a,b)=>a-b)
  console.log({clients:50, deliveries:times.length, p95UpperMs:Math.ceil(times[Math.ceil(.95*times.length)-1]),
    maxUpperMs:Math.ceil(times.at(-1)!), replayed})
  assert.ok(times[0]>=0 && times.at(-1)!<1000,'Could not verify a sub-second bound including polling overhead')
} finally {
  clearTimeout(timeout)
  sockets.forEach(ws=>ws.terminate())
}
