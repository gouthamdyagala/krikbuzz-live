import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempDisposableSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import type {AddressInfo} from 'node:net'
import {advance,initial} from '../shared/cricket.ts'

process.env.GROQ_API_KEY='test-only-placeholder'
delete process.env.ADMIN_EMAIL
const {createApp}=await import('../server/app.ts')
const {ask}=await import('../server/ai.ts')

test('provider timeout still gives a supported local fact',async t=>{
  const {ball,card}=advance(undefined,initial(),6)
  t.mock.method(globalThis,'fetch',async()=>{throw new DOMException('Timed out','TimeoutError')})
  assert.deepEqual(await ask('How many sixes?',ball,card),{
    answer:'India have hit 1 six.',supported:true,ai:false
  })
})

test('the answer and source both stay at the requested ball while the score advances', {timeout:10000},async t=>{
  const tmp=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-source-'))
  const app=await createApp(tmp.path,0)
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  t.after(async()=>{app.close();await once(app.server,'close');tmp.remove()})
  const base='http://127.0.0.1:'+(app.server.address() as AddressInfo).port+'/api/'
  const http=globalThis.fetch
  const post=async(path:string,body:object,token='')=>{
    const response=await http(base+path,{method:'POST',headers:{Authorization:'Bearer '+token,
      'Content-Type':'application/json'},body:JSON.stringify(body)})
    assert.equal(response.status,200)
    return response.json()
  }
  const fan=await post('auth/signup',{name:'Ana',email:'ana@example.test',password:randomUUID()})
  const before=app.store.ball
  let started!:()=>void,release!:(res:Response)=>void
  const entered=new Promise<void>(resolve=>{started=resolve})
  const provider=new Promise<Response>(resolve=>{release=resolve})
  t.mock.method(globalThis,'fetch',()=>{started();return provider})
  const pending=post('matches/demo/ask',{question:'Score?'},fan.token)
  await entered
  app.store.tick(6)
  release(Response.json({choices:[{message:{content:JSON.stringify({choice:'brief'})}}]}))
  const reply=await pending
  assert.equal(reply.ai,true)
  assert.equal(reply.seq,before.seq)
  assert.equal(reply.source.score,before.score)
  assert.ok(reply.answer.includes(before.score+'/'+before.wickets))
  assert.equal(app.store.ball.seq,reply.seq+1)
})
