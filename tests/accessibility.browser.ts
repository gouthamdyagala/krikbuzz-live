import {chromium} from 'playwright-core'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempDisposableSync} from 'node:fs'
import type {AddressInfo} from 'node:net'
import type {AxeResults} from 'axe-core'

delete process.env.GROQ_API_KEY
delete process.env.ADMIN_EMAIL
delete process.env.PUBLIC_ORIGIN
const {createApp}=await import('../server/app.ts')
const dir=mkdtempDisposableSync(join(tmpdir(),'krikbuzz-a11y-'))
const app=await createApp(dir.path,0)
app.server.listen(0,'127.0.0.1')
await once(app.server,'listening')
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'}).catch(e=>{app.close();throw e})
try {
  const page=await browser.newPage({viewport:{width:1280,height:900},reducedMotion:'reduce'})
  page.setDefaultTimeout(7500)
  await page.addInitScript({path:'node_modules/axe-core/axe.min.js'})
  await page.goto('http://127.0.0.1:'+(app.server.address() as AddressInfo).port)
  await page.locator('.Live').waitFor()
  const button=(name:string)=>page.getByRole('button',{name,exact:true})
  const failures=new Set<string>()
  async function check(view:string) {
    const results=await page.evaluate(async()=>{
      const axe=(window as unknown as {axe:typeof import('axe-core')}).axe
      const result:AxeResults=await axe.run(document,{runOnly:{type:'tag',
        values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}})
      return result.violations.map(rule=>[rule.id,rule.nodes[0].html,rule.nodes[0].failureSummary].join(' '))
    })
    results.forEach(r=>failures.add(r))
    console.log(view,results.length,'automated violations')
  }
  await page.keyboard.press('Tab')
  assert.equal(await page.locator(':focus').innerText(),'Skip to match')
  await page.keyboard.press('Enter')
  await page.locator('main:focus').waitFor()
  await check('Live feed')
  await button('Scorecard').click()
  await page.getByRole('columnheader',{name:'Runs conceded'}).waitFor()
  await check('Scorecard')
  await button('Stats').click()
  await check('Stats')
  await page.setViewportSize({width:320,height:760})
  await button('Sign in').press('Enter')
  await page.getByRole('dialog').waitFor()
  await check('Mobile sign-in')
  await page.keyboard.press('Escape')
  await button('Wicket alerts').press('Enter')
  await page.getByRole('dialog').waitFor()
  await check('Mobile alerts')
  await page.keyboard.press('Escape')
  await button('Fan chat').click()
  await check('Mobile chat')
  await page.keyboard.press('Escape')
  assert.equal(await button('Fan chat').getAttribute('aria-expanded'),'false')
  assert.ok(await button('Fan chat').evaluate(el=>el===document.activeElement))
  app.deliver('W')
  await page.locator('.score .srOnly').filter({hasText:'Wicket.'}).waitFor()
  assert.deepEqual([...failures],[])
}finally{
  await browser.close()
  app.close()
  await once(app.server,'close')
  dir.remove()
}
