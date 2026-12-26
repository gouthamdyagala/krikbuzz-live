// npm run build && npm run test:fans. Requires Chrome, or set BROWSER_CHANNEL.
import { chromium, type Page } from 'playwright-core'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import type { AddressInfo } from 'node:net'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { nextPick, overFinished } from '../shared/cricket.ts'

assert.ok(existsSync('dist/index.html'),'Run npm run build first.')
delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.ADMIN_PASSWORD
delete process.env.PUBLIC_ORIGIN
const {createApp}=await import('../server/app.ts')
const dir=mkdtempSync(join(tmpdir(),'krikbuzz-browser-'))
// Drive balls in process so the timing of a click can never change a test outcome.
const app=await createApp(dir,0)
app.server.listen(0,'127.0.0.1')
await once(app.server,'listening')
const url='http://127.0.0.1:'+(app.server.address() as AddressInfo).port
const password=randomUUID()
const errors:string[]=[]
const button=(p:Page,name:string)=>p.getByRole('button',{name,exact:true})
const shot=(p:Page,name:string)=>p.screenshot({path:'output/playwright/release-'+name+'.png'})

async function open(p:Page) {
  p.setDefaultTimeout(6500)
  p.on('pageerror',e=>errors.push(e.message))
  await p.goto(url)
  await p.locator('.Live').waitFor()
}
async function enter(p:Page,name:string,signup:boolean) {
  await button(p,'Sign in').click()
  const dialog=p.getByRole('dialog')
  if (signup) {
    await dialog.getByText('New here? Create account').click()
    await dialog.getByLabel('Display name').fill(name)
  }
  await dialog.getByLabel('Email').fill(name+'@example.test')
  await dialog.getByLabel('Password').fill(password)
  await dialog.getByRole('button',{name:signup?'Create account':'Sign in',exact:true}).click()
  await button(p,'Account for '+name).waitFor()
}
async function post(p:Page,text:string,status=200) {
  const sent=p.waitForResponse(r=>r.url().endsWith('/chat'))
  await p.getByLabel('Chat message',{exact:true}).fill(text)
  await button(p,'Send message').click()
  assert.equal((await sent).status(),status)
}
async function choose(p:Page,label:string,status=200) {
  await button(p,label).click()
  const posted=p.waitForResponse(r=>r.url().endsWith('/predictions') && r.request().method()==='POST')
  await button(p,'Lock prediction').click()
  assert.equal((await posted).status(),status)
  await button(p,'Prediction locked').waitFor()
}
async function checkWidth(p:Page) {
  const dimensions=await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth])
  assert.equal(dimensions[0],dimensions[1])
}
const target=nextPick(app.store.ball)
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL || 'chrome'}).catch(e=>{
  app.close()
  throw e
})
try {
  const desktopContext=await browser.newContext({viewport:{width:1280,height:1060}})
  const desktop=await desktopContext.newPage()
  const phone=await browser.newPage({viewport:{width:375,height:820},isMobile:true,hasTouch:true})
  const otherTab=await desktop.context().newPage()
  await phone.addInitScript(()=>localStorage.setItem('score-v1',JSON.stringify({ball:{seq:7}})))
  await Promise.all([desktop,phone,otherTab].map(open))
  console.log('PASS incomplete cache discarded on startup')
  await button(desktop,'Leaderboard').click()
  await desktop.getByText('No scores yet').waitFor()
  await desktop.keyboard.press('Escape')
  await button(desktop,'Prediction rules').click()
  await desktop.getByRole('dialog').waitFor()
  await desktop.keyboard.press('Escape')
  await button(phone,'Sign in').click()
  await phone.getByLabel('Email').fill('missing@example.test')
  await phone.getByLabel('Password').fill(password)
  await phone.getByRole('dialog').getByRole('button',{name:'Sign in'}).click()
  await phone.getByText('Incorrect email or password.').waitFor()
  await button(phone,'Close dialog').click()
  await enter(desktop,'Asha',true)
  await enter(phone,'Vijay',true)
  await enter(otherTab,'Asha',false)
  await desktop.getByLabel('Match question').fill('Who is the top scorer?')
  await button(desktop,'Ask question').click()
  await desktop.locator('.answer p').filter({hasText:/lead/}).waitFor()
  await desktop.locator('.citation').filter({hasText:'Ball #'+app.store.ball.seq}).waitFor()
  await desktop.getByText('Answered directly from match records.').waitFor()
  await shot(desktop,'ask')
  await desktop.getByLabel('Match question').fill('Who wins tomorrow?')
  await button(desktop,'Ask question').click()
  await desktop.locator('.answer p').filter({hasText:/can’t answer/}).waitFor()
  assert.equal(await desktop.locator('.citation').count(),0)
  await desktop.getByText('Outside the current innings data.').waitFor()
  await button(desktop,'Hide answer').click()
  console.log('PASS scorecard question and refusal')
  await checkWidth(phone)
  await button(phone,'Predict over '+target.over).click()
  await choose(desktop,'6–10')
  await choose(phone,'11+')
  await choose(otherTab,'0–5',409)
  assert.equal(await button(otherTab,'6–10').getAttribute('aria-pressed'),'true')
  await otherTab.close()
  await desktop.reload()
  await button(desktop,'Prediction locked').waitFor()
  console.log('PASS sign-up, login, locked pick after reload, duplicate from a second tab')

  await button(phone,'Fan chat').click()
  await post(desktop,'What a finish to the over!')
  await phone.getByRole('log').getByText('What a finish to the over!').waitFor()
  await post(phone,'Backing India to reach 180')
  await desktop.getByRole('log').getByText('Backing India to reach 180').waitFor()
  await post(desktop,'you idiot',422)
  await desktop.getByText(/Keep chat respectful/).waitFor()
  assert.equal(await phone.getByText('you idiot').count(),0)
  await post(desktop,'A big over coming up')
  await checkWidth(desktop)
  await shot(desktop,'desktop')
  await shot(phone,'chat')
  await post(desktop,'Hoping for a boundary')
  await post(desktop,'Good contest')
  await post(desktop,'One more',429)
  await desktop.getByText(/Too many requests/).waitFor()
  await post(phone,'Nice bowling')
  console.log('PASS two-way fan chat, local moderation, per-fan throttling')

  while (!overFinished(app.store.ball)) app.deliver(0)
  app.deliver('Wd')
  await desktop.getByText(/In play/).waitFor()
  await button(desktop,'Lock prediction').waitFor()
  await button(phone,'Predict over '+(target.over+1)).click()
  await phone.getByText(/In play/).waitFor()
  await shot(phone,'prediction')
  await button(phone,'Leaderboard').click()
  await phone.getByText('No scores yet').waitFor()
  for (let i=0;i<6;i++) app.deliver(1)
  await desktop.getByText('+10 pts').waitFor()
  await phone.getByText('+3 pts').waitFor()
  const rows=phone.locator('.ranks tbody tr')
  await rows.nth(1).waitFor()
  assert.deepEqual(await rows.first().getByRole('cell').allTextContents(),['1. Asha','1','1','10'])
  assert.deepEqual(await rows.last().getByRole('cell').allTextContents(),['2. Vijay (you)','0','1','3'])
  await shot(phone,'leaderboard')
  await button(phone,'Close dialog').click()
  console.log('PASS first-ball wide rollover, live scoring, self and other rankings')

  await desktop.context().setOffline(true)
  await desktop.evaluate(()=>window.dispatchEvent(new Event('offline')))
  await desktop.locator('.Offline').waitFor()
  assert.ok(await button(desktop,'Send message').isDisabled())
  await button(phone,'Fan chat').click()
  await post(phone,'While disconnected')
  app.deliver(4)
  await desktop.context().setOffline(false)
  await desktop.evaluate(()=>window.dispatchEvent(new Event('online')))
  await desktop.locator('.Live').waitFor()
  await desktop.getByRole('log').getByText('While disconnected').waitFor()
  await desktop.getByText('Back online. Recovered 1 missed delivery.').waitFor()
  await desktop.getByLabel('Match question').fill('Who has the highest score?')
  await button(desktop,'Ask question').click()
  await desktop.locator('.answer p').filter({hasText:/lead/}).waitFor()
  await button(desktop,'Account for Asha').click()
  await button(desktop,'Sign out').click()
  await button(desktop,'Sign in').waitFor()
  assert.equal(await desktop.getByLabel('Match question').inputValue(),'')
  assert.equal(await desktop.locator('.answer').count(),0)
  console.log('PASS logout clears questions and answers')
  await enter(desktop,'Asha',false)
  await desktop.getByText('+10 pts').waitFor()
  await phone.setViewportSize({width:320,height:700})
  await checkWidth(phone)
  // An expired token should clear the per-tab session and allow signing back in.
  app.store.db.prepare('UPDATE sessions SET expires=0 WHERE user=(SELECT id FROM users WHERE name=?)').run('Vijay')
  await post(phone,'Expired session',401)
  await phone.getByText(/Your session expired/).waitFor()
  await button(phone,'Sign in to chat').waitFor()
  await enter(phone,'Vijay',false)
  await phone.getByLabel('Chat message',{exact:true}).waitFor()
  const score=phone.locator('.first .score')
  const held=await score.innerText()
  await button(phone,'Pause score and commentary').click()
  app.deliver(1)
  app.deliver(2)
  await phone.getByText('2 new balls').waitFor()
  assert.equal(await score.innerText(),held)
  await checkWidth(phone)
  await button(phone,'Go live').press('Enter')
  await phone.locator('.Live').waitFor()
  assert.equal(await score.innerText(),await desktop.locator('.first .score').innerText())
  assert.notEqual(await score.innerText(),held)
  console.log('PASS pause holds the score, keeps receiving balls and rejoins live')
  // Make the next over begin while a POST is travelling to the server.
  const late=nextPick(app.store.ball)
  await desktop.route('**/demo/predictions',async route=>{
    if (route.request().method()==='POST') {
      while (!overFinished(app.store.ball)) app.deliver(0)
      app.deliver('Wd')
    }
    await route.continue()
  })
  await button(desktop,'0–5').click()
  await button(desktop,'Lock prediction').click()
  await desktop.getByText('Over '+late.over+' closed before your pick arrived.',{exact:false}).waitFor()
  const row=app.store.board().find(r=>r.name==='Asha')
  assert.ok(row && typeof row.id==='number')
  assert.equal(row.played,1)
  assert.equal(app.store.fanPicks(row.id).playing,null)
  console.log('PASS late prediction rejected visibly even after the next form mounts')
  // Hold the simulator still but keep the TCP connection open.
  const fresh=await desktop.waitForEvent('websocket',{timeout:17000})
  assert.ok(fresh.url().endsWith('since='+app.store.ball.seq))
  await desktop.locator('.Live').waitFor()
  const next=app.deliver(2)
  await desktop.waitForFunction(seq=>JSON.parse(localStorage.getItem('score-v1')!).ball.seq===seq,next.seq)
  console.log('PASS silent connection reconnects at the correct cursor')
  // Break a second client's replay twice. The UI must keep its old score until
  // the ready frame and count every missed sequence exactly once, even across innings.
  const recovery=await browser.newPage()
  const start=app.store.ball.seq
  const cursors:number[]=[]
  await recovery.routeWebSocket('**/ws?*',async ws=>{
    const since=Number(new URL(ws.url()).searchParams.get('since'))
    cursors.push(since)
    const frame=(data:unknown)=>ws.send(JSON.stringify(data))
    if(cursors.length===1){
      frame({type:'ready',seq:start})
      while(!app.store.ball.end)app.deliver('W')
      app.deliver('Wd')
      frame(app.deliver(2)) // gap: the client must not apply this frame
    }else if(cursors.length===2){
      const [first]=app.store.balls(since)
      frame(first)
      frame(first)
      await ws.close()
    }else if(cursors.length===3){
      frame({type:'ready',seq:since+1}) // premature ready
    }else{
      for(const ball of app.store.balls(since))frame(ball)
      frame({type:'ready',seq:app.store.ball.seq})
    }
  })
  recovery.on('pageerror',e=>errors.push(e.message))
  await recovery.goto(url)
  await recovery.locator('.recovered').waitFor({timeout:12000})
  assert.deepEqual(cursors,[start,start,start+1,start+1])
  assert.equal(await recovery.locator('.recovered').innerText(),'Back online. Recovered '+(app.store.ball.seq-start)+' missed deliveries.')
  const saved=await recovery.evaluate(()=>JSON.parse(localStorage.getItem('score-v1')!))
  assert.deepEqual(saved.card,app.store.card)
  assert.deepEqual(saved.recent.map((b:{seq:number})=>b.seq),[app.store.ball.seq-1,app.store.ball.seq])
  console.log('PASS interrupted replay, duplicate frame, wrong ready cursor, innings rollover and opening wide')
  assert.deepEqual(errors,[])
  console.log('PASS missed chat recovered, logout, session expiry, login, mobile widths, no page exceptions')
} finally {
  await browser.close()
  app.close()
  await once(app.server,'close')
  rmSync(dir,{recursive:true,force:true})
}
