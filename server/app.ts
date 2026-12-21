import express, { type ErrorRequestHandler } from 'express'
import { createServer } from 'node:http'
import { buckets, nextPick, type Outcome } from '../shared/cricket.ts'
import { createStore } from './store.ts'
import { auth, limiter } from './auth.ts'
import { cursor, hub } from './hub.ts'
import * as ai from './ai.ts'

export async function createApp(dir = process.env.DATA_DIR || './data', interval = 2500) {
  const store = createStore(dir)
  const {db} = store
  const {enter, authenticate, logout} = await auth(db)
  const app = express()
  const server = createServer(app)
  const sockets = hub(server, store)
  const {broadcast} = sockets
  let stopped = false
  function deliver(outcome?: Outcome) {
    const {ball,card,settle} = store.tick(outcome)
    broadcast(ball)
    if (settle) broadcast({type:'leaderboard', leaderboard: store.board()})
    if (ai.enabled) void ai.commentary(ball).then(line => {
      if (line && !stopped) {
        store.updateLine(ball, line)
        broadcast({type:'commentary', seq:ball.seq, commentary:line})
      }
    }).catch(console.error)
    if (ball.end) void ai.highlights(ball,card).then(summary => {
      if (!stopped) {
        store.saveSummary(summary)
        broadcast({type:'summary', summary})
      }
    }).catch(console.error)
    return ball
  }
  const timer = interval ? setInterval(deliver, interval) : undefined
  app.disable('x-powered-by')
  if (process.env.TRUST_PROXY_HOPS) app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS))
  app.use((_req,res,next)=>{
    res.set({
      'Content-Security-Policy': "default-src 'self'; connect-src 'self' ws: wss:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'",
      'X-Content-Type-Options': 'nosniff', 'Referrer-Policy':'no-referrer'
    })
    next()
  })
  app.use('/api',(_req,res,next)=>{res.set('Cache-Control','no-store'); next()},express.json({limit:'8kb'}))
  app.get('/api/health', (_req,res)=>{res.json({status:'ok'})})
  const authLimit = limiter(30,60000,false)
  app.post('/api/auth/signup', authLimit, enter(true))
  app.post('/api/auth/login', authLimit, enter(false))
  app.post('/api/auth/logout',authenticate,logout)
  app.get('/api/matches', (_req,res)=>{
    res.json({matches:[{id:'demo',name:'India vs Australia', live:true, ...store.ball}]})
  })
  const api = express.Router()
  app.use('/api/matches/demo', api)
  api.get('/',(_req,res)=>{res.json({...store.snapshot(),groq:ai.enabled})})
  api.get('/balls',(req,res)=>{
    const since = cursor(req.query.since ?? '0')
    if (since < 0) return void res.status(400).json({error:'Invalid sequence.'})
    const until = store.ball.seq
    // Stream uncapped history without constructing a match-sized JSON string.
    res.type('json').write('{"balls":[')
    let at = since
    function page() {
      if (res.destroyed) return
      const rows = store.balls(at,until,256)
      if (!rows.length) return void res.end(']}')
      const ok = res.write((at===since?'':',') + JSON.stringify(rows).slice(1,-1))
      at = rows.at(-1)!.seq
      if (ok) setImmediate(page)
      else res.once('drain',page)
    }
    page()
  })
  api.get('/leaderboard',(_req,res)=>{res.json({leaderboard:store.board()})})
  api.get('/predictions',authenticate,(_req,res)=>{
    const {innings,over} = nextPick(store.ball)
    const pick = db.prepare('SELECT bucket FROM picks WHERE user=? AND innings=? AND over=?').get(res.locals.user.id,innings,over)
    res.json({innings,over,bucket:pick?.bucket ?? null})
  })
  api.post('/predictions',authenticate,(req,res)=>{
    const {innings,over,bucket} = req.body ?? {}
    if (!Number.isSafeInteger(innings) || !Number.isSafeInteger(over) || !buckets.includes(bucket))
      return void res.status(400).json({error:'Enter an innings, over and valid runs bucket.'})
    const target = nextPick(store.ball)
    if (target.innings !== innings || target.over !== over) return void res.status(409).json({error:'This over is locked. Try the next one.'})
    const result = db.prepare('INSERT OR IGNORE INTO picks(user,innings,over,bucket) VALUES(?,?,?,?)').run(res.locals.user.id,innings,over,bucket)
    if (!result.changes) return void res.status(409).json({error:'You already predicted this over.'})
    res.json({innings,over,bucket})
  })
  api.post('/chat',authenticate,limiter(5,10000), async (req,res)=>{
    const text = typeof req.body?.text === 'string' && req.body.text.trim()
    if (!text || text.length>300) return void res.status(400).json({error:'Enter 1–300 characters.'})
    if (await ai.abusive(text)) return void res.status(422).json({error:'Keep chat respectful. Please rephrase.'})
    const {id,name} = res.locals.user
    const timestamp = Date.now()
    const result = db.prepare('INSERT INTO chat(user,text,timestamp) VALUES (?,?,?)').run(id,text,timestamp)
    const message = {id:result.lastInsertRowid,name,text,timestamp}
    broadcast({type:'chat',message})
    res.json(message)
  })
  api.post('/ask',authenticate,limiter(10,60000),async(req,res)=>{
    const q = typeof req.body?.question === 'string' && req.body.question.trim()
    if (!q || q.length>300) return void res.status(400).json({error:'Enter a question up to 300 characters.'})
    const ball = store.ball
    res.json({...await ai.ask(q,ball,store.card),seq:ball.seq,innings:ball.innings})
  })
  api.post('/simulate',authenticate,limiter(15,10000),(_req,res)=>{
    if (res.locals.user.role!=='admin') return void res.status(403).json({error:'Admin only.'})
    res.json(deliver())
  })
  app.use('/api', (_req,res)=>{res.status(404).json({error:'Match or route not found.'})})
  app.use(express.static('dist'))
  app.use(((error,_req,res,_next)=>{
    const code = [400,413].includes(error.status) ? error.status : 500
    if (code===500) console.error(error)
    res.status(code).json({error:code===500?'Something went wrong.':'Invalid JSON or request size.'})
  }) as ErrorRequestHandler)
  function close() {
    stopped = true
    clearInterval(timer)
    sockets.close()
    server.close(()=>db.close())
  }
  return {server,close,deliver,store}
}
