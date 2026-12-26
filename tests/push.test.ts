import test from 'node:test'
import assert from 'node:assert/strict'
import {randomBytes,randomUUID} from 'node:crypto'
import {generateRequestDetails,generateVAPIDKeys} from 'web-push'
import {mkdtempDisposableSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {once} from 'node:events'
import type {AddressInfo} from 'node:net'
import {createPush} from '../server/push.ts'
import {createStore} from '../server/store.ts'

delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.PUBLIC_ORIGIN
const sample=()=>({
  endpoint:'https://fcm.googleapis.com/fcm/send/'+randomUUID(),
  keys:{p256dh:generateVAPIDKeys().publicKey,auth:randomBytes(16).toString('base64url')}
})
test('push registration is authenticated, scoped to trusted services and reversible',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-alerts-'))
  const {createApp}=await import('../server/app.ts')
  const app=await createApp(dir.path,0)
  app.server.listen(0,'127.0.0.1')
  await once(app.server,'listening')
  t.after(async()=>{app.close();await once(app.server,'close');dir.remove()})
  const url='http://127.0.0.1:'+(app.server.address() as AddressInfo).port+'/api/'
  const push='matches/demo/push/'
  const key=await (await fetch(url+push+'key')).json()
  assert.deepEqual(Object.keys(key),['publicKey'])
  const post=(p:string,body:object,token='')=>fetch(url+p,{method:'POST',
    headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(body)})
  const s=sample()
  assert.equal((await post(push+'subscribe',s)).status,401)
  const {token}=await (await post('auth/signup',{email:'push@example.test',name:'Demo',password:randomUUID()})).json()
  assert.equal((await post(push+'subscribe',{...s,endpoint:'https://example.test/demo'},token)).status,400)
  for(let i=0;i<2;i++)assert.equal((await post(push+'subscribe',s,token)).status,200)
  const count=()=>app.store.db.prepare('SELECT COUNT(*) n FROM push_devices').get()?.n
  assert.equal(count(),1)
  assert.equal((await post(push+'unsubscribe',{...s,keys:sample().keys})).status,200)
  assert.equal(count(),1)
  assert.equal((await post(push+'unsubscribe',s)).status,200)
  assert.equal(count(),0)
})

test('wickets alone create encrypted push requests, survive restart and prune expired endpoints',async t=>{
  const dir=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-push-'))
  const first=createStore(dir.path)
  first.db.exec("INSERT INTO users VALUES(1,'demo@example.test','Demo','test','fan')")
  const push=createPush(first.db)
  assert.equal(push.subscribe(1,sample()),200)
  first.db.close()
  const store=createStore(dir.path)
  t.after(()=>{store.db.close();dir.remove()})
  let sent=0
  const packets:string[]=[]
  const sender=createPush(store.db,async (sub,body,options)=>{
    const request=generateRequestDetails(sub,String(body),options)
    packets.push(String(body))
    assert.ok(request.body.length>0)
    assert.equal(request.body.includes('Wicket!'),false)
    assert.equal(options?.TTL,45)
    if(++sent===2)throw {statusCode:410}
    return {statusCode:201,body:'',headers:{}}
  })
  assert.equal(sender.publicKey,push.publicKey)
  await sender.notify(store.tick(4).ball)
  assert.equal(sent,0)
  const wicket=store.tick('W').ball
  await sender.notify(wicket)
  assert.equal(sent,1)
  assert.equal(JSON.parse(packets[0]).seq,wicket.seq)
  assert.ok(JSON.parse(packets[0]).title.includes(wicket.batter))
  await sender.notify(store.tick('W').ball)
  await sender.notify(store.tick('W').ball)
  assert.equal(sent,2)
  assert.equal(store.db.prepare('SELECT COUNT(*) n FROM push_devices').get()?.n,0)
})
