import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import type { AddressInfo } from 'node:net'
import { nextPick, overFinished } from '../shared/cricket.ts'

delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.ADMIN_PASSWORD
const {createApp}=await import('../server/app.ts')

async function fixture(t:test.TestContext) {
  const dir=mkdtempSync(join(tmpdir(),'krikbuzz-fans-'))
  const app=await createApp(dir,0)
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  t.after(async()=>{
    app.close()
    await once(app.server,'close')
    rmSync(dir,{recursive:true,force:true})
  })
  const base='http://127.0.0.1:'+(app.server.address() as AddressInfo).port+'/api'
  async function call(route:string,token:string,body?:object,expected=200) {
    const path=route.startsWith('/auth') ? route : '/matches/demo'+route
    const res=await fetch(base+path,{
      method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
      body:JSON.stringify(body)
    })
    assert.equal(res.status,expected,route)
    if (expected===429) assert.ok(Number(res.headers.get('retry-after'))>0)
    return expected===204?null:res.json()
  }
  async function joinMatch(name:string) {
    const credentials={name,email:name+'@example.test',password:randomUUID()}
    const {token}=await call('/auth/signup','',credentials)
    return {token,credentials}
  }
  return {...app,call,joinMatch,base}
}

test('different simultaneous picks from two sessions settle exactly once for the winning request',async t=>{
  const {base,store,deliver,joinMatch,call}=await fixture(t)
  const {token,credentials}=await joinMatch('Multi')
  const second=(await call('/auth/login','',credentials)).token
  const target=nextPick(store.ball)
  const replies=await Promise.all([token,second].map((session,i)=>fetch(base+'/matches/demo/predictions',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+session},
    body:JSON.stringify({...target,bucket:i?'11+':'0-5'})
  })))
  assert.deepEqual(replies.map(r=>r.status).sort(),[200,409])
  const accepted=await replies.find(r=>r.ok)!.json()
  while(!overFinished(store.ball))deliver(0)
  for(let i=0;i<6;i++)deliver(0)
  const board=store.board()
  assert.equal(board.length,1)
  assert.equal(board[0].played,1)
  assert.equal(board[0].points,accepted.bucket==='0-5'?10:0)
  assert.equal((await call('/predictions',second)).latest.bucket,accepted.bucket)
})

test('opening extra locks a pick, per-fan results settle once and rankings update',async t=>{
  const {call,joinMatch,store,deliver}=await fixture(t)
  const {token:a}=await joinMatch('A')
  const {token:b}=await joinMatch('B')
  const target=nextPick(store.ball)
  const pick={...target,bucket:'6-10'}
  await call('/predictions',a,pick)
  assert.equal((await call('/predictions',b)).bucket,null)
  await call('/predictions',b,{...target,bucket:'11+'})
  while (!overFinished(store.ball)) deliver(0)
  assert.equal((await call('/predictions',a)).bucket,'6-10')
  const before=store.ball.legalBalls
  deliver('Wd')
  assert.equal(store.ball.legalBalls,before)
  await call('/predictions',a,pick,409)
  const playing=await call('/predictions',a)
  assert.deepEqual(playing.playing,pick)
  assert.equal(playing.bucket,null)
  assert.equal(playing.latest,null)
  // An extra on ball 6 does not close the over. Nine runs plus two extras scores 11.
  for (const outcome of [4,4,1,0,0,'Nb'] as const) deliver(outcome)
  assert.deepEqual(store.board(),[])
  deliver(0)
  const result=await call('/predictions',a)
  assert.equal(result.playing,null)
  assert.deepEqual(result.latest,{...pick,points:3})
  assert.equal((await call('/predictions',b)).latest.points,10)
  for(let i=0;i<6;i++) deliver(0)
  assert.deepEqual(store.board().map(x=>[x.name,x.points,x.played]),[['B',10,1],['A',3,1]])
})

test('an early innings end voids unplayed picks and accepts the next innings',async t=>{
  const {call,joinMatch,store,deliver}=await fixture(t)
  const {token}=await joinMatch('A')
  while (store.ball.wickets<9) deliver('W')
  const future={...nextPick(store.ball),bucket:'0-5'}
  await call('/predictions',token,future)
  deliver('W')
  assert.equal(store.ball.end,true)
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM picks').get()?.n,0)
  assert.equal((await call('/predictions',token)).latest,null)
  const next={innings:2,over:1,bucket:'0-5'}
  await call('/predictions',token,next)
  deliver('Nb')
  assert.deepEqual((await call('/predictions',token)).playing,next)
  await call('/predictions',token,next,409)
})

test('chat limit is per fan across sessions, logout revokes only its own token',async t=>{
  const {call,joinMatch}=await fixture(t)
  const {token,credentials}=await joinMatch('A')
  const second=(await call('/auth/login','',credentials)).token
  const other=(await joinMatch('B')).token
  for(let i=0;i<5;i++) await call('/chat',token,{text:'Great game'})
  await call('/chat',second,{text:'Sixth message'},429)
  await call('/chat',other,{text:'Nice shot'})
  await call('/auth/logout',token,{},204)
  await call('/predictions',token,undefined,401)
  await call('/predictions',second)
  await call('/predictions',other)
})
