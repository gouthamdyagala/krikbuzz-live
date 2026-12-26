import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempDisposableSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type {AddressInfo} from 'node:net'
import { WebSocket } from 'ws'
import { createStore } from '../server/store.ts'
import type { Ball } from '../shared/cricket.ts'

delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.PUBLIC_ORIGIN
test('compressed history replays across blocks, restart and the live handoff',{timeout:20000},async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-archive-'))
  const store=createStore(dir.path)
  store.updateLine(store.ball,'Example persisted commentary')
  const expected=store.balls(0)
  const plays=[0,1,4,'Wd',2,1,'W','Nb',6] as const
  while (store.ball.seq<1050) expected.push(store.tick(plays[store.ball.seq%plays.length]).ball)
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM archive').get()?.n,2)
  assert.deepEqual(store.balls(254,258),expected.slice(254,258))
  assert.deepEqual(store.balls(500,1000,40),expected.slice(500,540))
  store.db.close()
  const {createApp}=await import('../server/app.ts')
  const app=await createApp(dir.path,0)
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  t.after(async()=>{app.close();await once(app.server,'close');dir.remove()})
  const address='127.0.0.1:'+(app.server.address() as AddressInfo).port
  const response=await fetch('http://'+address+'/api/matches/demo/balls?since=0')
  assert.deepEqual((await response.json()).balls,expected)
  const socket=new WebSocket('ws://'+address+'/ws?matchId=demo&since=50')
  const seen:Ball[]=[]
  await new Promise<void>((resolve,reject)=>{
    socket.on('error',reject)
    socket.on('message',raw=>{
      const msg=JSON.parse(String(raw))
      if (msg.type==='ready') expected.push(app.deliver(1))
      if (msg.type==='ball') seen.push(msg)
      if (seen.at(-1)?.seq===1051) resolve()
    })
  })
  socket.close()
  assert.deepEqual(seen,expected.slice(50))
})
