// Chrome integration tests. No physical microphone, user account or external push provider.
import {chromium} from 'playwright-core'
import {once} from 'node:events'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempDisposableSync} from 'node:fs'
import {randomUUID,randomBytes} from 'node:crypto'
import {generateVAPIDKeys} from 'web-push'
import type {AddressInfo} from 'node:net'
import assert from 'node:assert/strict'
delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.PUBLIC_ORIGIN
const {createApp}=await import('../server/app.ts')
const tmp=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-bonus-'))
const app=await createApp(tmp.path,0)
app.server.listen(0,'127.0.0.1')
await once(app.server,'listening')
const base='http://127.0.0.1:'+(app.server.address() as AddressInfo).port
const ctx=await chromium.launchPersistentContext('',{
  channel:process.env.BROWSER_CHANNEL||'chrome',viewport:{width:320,height:760},isMobile:true,hasTouch:true
}).catch(e=>{app.close();throw e})
try{
  const errors:string[]=[]
  ctx.on('page',p=>p.on('pageerror',e=>errors.push(e.message)))
  ctx.setDefaultTimeout(9500)
  await ctx.addInitScript(()=>{
    class Recognition{
      lang=''
      onresult!:(e:unknown)=>void
      onerror!:(e:unknown)=>void
      onend!:()=>void
      start(){
        if(localStorage.getItem('speech')==='deny')return this.onerror({error:'not-allowed'})
        if(localStorage.getItem('speech')==='wait')return
        this.onresult({results:[[{transcript:'Who is the top scorer?'}]]})
        this.onend()
      }
      abort(){this.onend()}
    }
    Object.defineProperty(window,'SpeechRecognition',{value:Recognition})
    Object.defineProperty(window.speechSynthesis,'speak',{value:(u:SpeechSynthesisUtterance)=>{
      sessionStorage.setItem('read',u.text)
    }})
  })
  let page=await ctx.newPage()
  for(const other of ctx.pages())if(other!==page)await other.close()
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const shot=(name:string)=>page.screenshot({path:'output/playwright/bonus-'+name+'.png'})
  const width=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0)
  await page.goto(base)
  await page.locator('.Live').waitFor()
  await page.waitForFunction(()=>navigator.serviceWorker.controller!==null)
  const devtools=await ctx.newCDPSession(page)
  const installability=await devtools.send('Page.getInstallabilityErrors')
  assert.deepEqual(installability.installabilityErrors,[])
  await devtools.detach()
  console.log('PASS Chrome installability checks')
  const paths=await page.evaluate(async()=>{
    const cache=await caches.open((await caches.keys()).find(n=>n.startsWith('krikbuzz-shell-'))!)
    return (await cache.keys()).map(r=>new URL(r.url).pathname)
  })
  assert.ok(paths.includes('/')&&paths.includes('/icon-512.png')&&paths.some(p=>p.endsWith('.js')))
  assert.ok(!paths.some(p=>p.startsWith('/api/')))
  await width()
  await button('Wicket alerts').click()
  await page.getByText(/Ready on this device/).waitFor()
  await page.getByRole('checkbox').check()
  await shot('alerts')
  await button('Close dialog').click()
  const w=app.deliver('W')
  await page.getByText('Wicket! '+w.batter+' out',{exact:true}).waitFor()
  await shot('wicket')
  await width()
  await button('Dismiss wicket').click()
  const score=await page.locator('.first .score').innerText()
  await page.close()
  await ctx.setOffline(true)
  page=await ctx.newPage()
  await page.goto(base+'/?from=homescreen')
  await page.locator('.Offline').waitFor()
  await button('Scorecard').click()
  await page.locator('.cardTable').waitFor()
  assert.equal(await page.locator('.first .score').innerText(),score)
  assert.ok(await button('Ask question').isDisabled())
  await shot('offline')
  await width()
  app.deliver('W')
  const last=app.deliver(1)
  await ctx.setOffline(false)
  await page.locator('.Live').waitFor()
  await page.waitForFunction(seq=>JSON.parse(localStorage.getItem('score-v1')!).ball.seq===seq,last.seq)
  assert.equal(await page.locator('.wicketBanner').count(),0)
  await page.getByText('Back online. Recovered 2 missed deliveries.').waitFor()
  await shot('recovery')
  console.log('PASS cold offline scorecard, cached shell, reconnect, live wicket banner and no replay alerts')
  await button('Voice input').click()
  const input=page.getByLabel('Match question')
  assert.equal(await input.inputValue(),'Who is the top scorer?')
  await button('Ask question').click()
  const dialog=page.getByRole('dialog')
  await dialog.getByText('New here? Create account').click()
  await dialog.getByLabel('Display name').fill('Test fan')
  await dialog.getByLabel('Email').fill('bonus@example.test')
  await dialog.getByLabel('Password').fill(randomUUID())
  await dialog.getByRole('button',{name:'Create account'}).click()
  await button('Account for Test fan').waitFor()
  await button('Ask question').click()
  await button('Read aloud').click()
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('read')),await page.locator('.answer p').innerText())
  await button('Stop audio').click()
  await shot('voice')
  await width()
  await page.evaluate(()=>localStorage.setItem('speech','wait'))
  await button('Voice input').click()
  await button('Cancel voice input').click()
  await page.evaluate(()=>localStorage.setItem('speech','deny'))
  await button('Voice input').click()
  await page.getByText(/Microphone access blocked/).waitFor()
  await input.fill('Run rate')
  await button('Ask question').click()
  await page.locator('.answer p').filter({hasText:/run rate/i}).waitFor()
  console.log('PASS simulated speech, read-back, cancel, permission refusal and typed fallback')
  // Browser push manager stub tests registration without contacting a real provider.
  await page.evaluate(({auth,p256dh})=>{
    const value={endpoint:'https://fcm.googleapis.com/fcm/send/bonus-example',keys:{auth,p256dh}}
    let subscribed=false
    const sub={options:{},toJSON:()=>value,unsubscribe:async()=>{subscribed=false;return true}}
    Object.defineProperty(Notification,'permission',{get:()=>'granted'})
    Object.defineProperty(Notification,'requestPermission',{value:async()=>sessionStorage.getItem('allow')?'granted':'denied'})
    Object.defineProperty(PushManager.prototype,'getSubscription',{value:async()=>subscribed?sub:null})
    Object.defineProperty(PushManager.prototype,'subscribe',{value:async(options:PushSubscriptionOptionsInit)=>{
      if(!options.userVisibleOnly||!options.applicationServerKey)throw Error('Missing subscription options')
      subscribed=true
      return sub
    }})
  },{auth:randomBytes(16).toString('base64url'),p256dh:generateVAPIDKeys().publicKey})
  await button('Wicket alerts').click()
  await button('Enable notifications').click()
  await page.getByText(/Notifications are off/).waitFor()
  await page.evaluate(()=>sessionStorage.setItem('allow','yes'))
  await button('Enable notifications').click()
  await button('Turn off notifications').waitFor()
  const count=()=>app.store.db.prepare('SELECT count(*) n FROM push_devices').get()?.n
  assert.equal(count(),1)
  await button('Turn off notifications').click()
  await button('Enable notifications').waitFor()
  assert.equal(count(),0)
  await button('Close dialog').click()
  await button('Pause score and commentary').click()
  await button('Go live').waitFor()
  await ctx.serviceWorkers()[0].evaluate(async()=>{
    const e=new Event('notificationclick')
    let pending:Promise<void>|undefined
    Object.defineProperty(e,'notification',{value:{close(){}}})
    Object.defineProperty(e,'waitUntil',{value:(p:Promise<void>)=>{pending=p}})
    dispatchEvent(e)
    // Synthetic events cannot grant user activation for window.focus().
    await pending?.catch(()=>{})
  })
  await button('Pause score and commentary').waitFor()
  await page.close()
  const worker=ctx.serviceWorkers()[0]
  const shown=await worker.evaluate(async()=>{
    const sw=globalThis as unknown as {registration:ServiceWorkerRegistration;PushEvent:new(type:string,event:{data:string})=>Event}
    const event=new sw.PushEvent('push',{data:JSON.stringify({type:'wicket',title:'Wicket! Test',body:'Demo',seq:123})})
    let pending:Promise<void>|undefined
    let captured:{title:string;options:NotificationOptions}|undefined
    Object.defineProperty(event,'waitUntil',{value:(p:Promise<void>)=>{pending=p}})
    Object.defineProperty(sw.registration,'showNotification',{value:async(title:string,options:NotificationOptions)=>{captured={title,options}}})
    dispatchEvent(event)
    await pending
    return captured
  })
  assert.equal(shown?.title,'Wicket! Test')
  assert.equal(shown.options.tag,'demo-wicket-123')
  assert.deepEqual(errors,[])
  console.log('PASS simulated push enrollment, removal and service worker push handler with page closed')
}finally{
  await ctx.close()
  app.close()
  await once(app.server,'close')
  tmp.remove()
}
