import { useEffect, useState } from 'react'
import { mergeRefresh, restoreScore } from './snapshot'
import { advance, type Ball, type Card, type Rank, type Chat, type Summary, type User } from '../shared/cricket.ts'

export type Snapshot = { ball: Ball; card: Card; recent: Ball[]; leaderboard: Rank[]; chat: Chat[]; summary?: Summary; groq: boolean }
export type Session = { token:string; user:User }
export const match = '/api/matches/demo'
export function saved<T>(key:string): T | null {
  try {return JSON.parse(localStorage.getItem(key) || 'null')} catch { return null }
}
export function save(key:string,value:unknown) {
  try {localStorage.setItem(key,JSON.stringify(value))} catch { /* Storage may be disabled. */ }
}
export class ApiError extends Error {
  status: number
  constructor(status:number, detail:string, readonly code?:string) {
    super(detail)
    this.status = status
  }
}
export async function api(path:string, body?:object, token?:string) {
  const headers:Record<string,string> = {'Content-Type':'application/json'}
  if (token) headers.Authorization = 'Bearer '+token
  const response = await fetch(path, {headers, method:body?'POST':'GET',body:JSON.stringify(body),signal:AbortSignal.timeout(10000)})
  if (response.status === 204) return
  const data = await response.json()
  if (!response.ok) {
    if (response.status===401 && token) window.dispatchEvent(new CustomEvent('expired',{detail:token}))
    const retry = response.headers.get('Retry-After')
    throw new ApiError(response.status, retry ? 'Too many requests. Try again in '+retry+'s.' : data.error || 'Please try again.',data.code)
  }
  return data
}
export const message = (e:unknown)=> e instanceof Error && e.name==='Error' ? e.message : 'Connection interrupted. Try again.'

export function useMatch() {
  const [data,setData] = useState(()=>restoreScore(saved<Snapshot>('score-v1')))
  const [status,setStatus] = useState<'Live'|'Offline'|'Connecting'>('Connecting')
  const [recovery,setRecovery]=useState('')
  useEffect(()=>{
    let state = data, closed = false, socket:WebSocket | undefined, timer:number, attempts=0
    let live = false, opening=false, watchdog:number
    // Keep the count across interrupted replay attempts. Only acknowledge a
    // contiguous run when the hub confirms the same head with "ready".
    let replayed=0, clearNotice:number, recovering=false
    function update(next:Snapshot) {
      state = next
      setData(next)
      save('score-v1',{...next,chat:[],leaderboard:[]})
    }
    function retry() {
      if (closed) return
      clearTimeout(watchdog)
      const previous=socket
      socket=undefined
      previous?.close()
      live = false
      recovering=true
      clearTimeout(clearNotice)
      setRecovery('')
      setStatus('Offline')
      clearTimeout(timer)
      timer = window.setTimeout(connect,Math.min(10000,500*2**attempts++))
    }
    // A broken network can leave a browser socket open with no close event.
    // Allow four normal ball intervals, including handshake and replay time.
    function watch() {
      clearTimeout(watchdog)
      watchdog=window.setTimeout(retry,12000)
    }
    async function connect() {
      if (closed || opening || socket) return
      clearTimeout(timer)
      opening=true
      try {
        if (!state) {
          const initial=await api(match)
          if (closed) return
          update(initial)
        }
        if (closed) return
        const url = new URL('/ws',location.href)
        url.protocol = location.protocol==='https:'?'wss:':'ws:'
        url.search = 'matchId=demo&since='+state!.ball.seq
        const ws = socket = new WebSocket(url)
        ws.onopen=()=>{
          if(socket===ws && recovering)setStatus('Connecting')
        }
        watch()
        let boardUpdated = false
        ws.onclose = event => {
          if (socket!==ws) return
          if (event.code===1008) {state=null;replayed=0}
          retry()
        }
        ws.onmessage = event => {
          if (closed || !state || socket!==ws) return
          const msg = JSON.parse(event.data)
          if (msg.type==='ball') {
            const ball:Ball = msg
            if (ball.seq <= state.ball.seq) return
            if (ball.seq !== state.ball.seq+1) return retry()
            watch()
            const {card} = advance(state.ball, state.card, ball.outcome)
            const recent = ball.innings===state.ball.innings ? [...state.recent,ball].slice(-300) : [ball]
            const next = {...state,ball,card,recent}
            if (!live) {state=next;replayed++;return}
            update(next)
            if (ball.outcome==='W') window.dispatchEvent(new CustomEvent('live-wicket',{detail:ball}))
          } else if (msg.type==='ready') {
            if (live || msg.seq!==state.ball.seq) return retry()
            watch()
            if (recovering || (data && replayed)) {
              const detail=replayed===0?'No missed deliveries.':
                'Recovered '+replayed+' missed '+(replayed===1?'delivery.':'deliveries.')
              setRecovery('Back online. '+detail)
              clearNotice=window.setTimeout(()=>setRecovery(''),6000)
            }
            recovering=false
            replayed=0
            live=true
            attempts=0
            setStatus('Live')
            update(state)
            // Refresh non-ball events missed while disconnected. Never rewind the score.
            void api(match).then((fresh:Snapshot)=>{
              if (closed || socket!==ws || !state) return
              update(mergeRefresh(state,fresh,boardUpdated))
            }).catch(()=>{})
          } else if (msg.type==='leaderboard') {
            boardUpdated = true
            update({...state,leaderboard:msg.leaderboard})
          } else if (msg.type==='chat' && msg.message.id > (state.chat.at(-1)?.id ?? 0)) {
            update({...state,chat:[...state.chat,msg.message].slice(-60)})
          }
          else if (msg.type==='summary') update({...state,summary:msg.summary})
          else if (msg.type==='commentary') {
            const amend=(b:Ball)=>b.seq===msg.seq?{...b,commentary:msg.commentary,ai:true}:b
            update({...state,ball:amend(state.ball),recent:state.recent.map(amend)})
          }
        }
      } catch {retry()} finally {opening=false}
    }
    function offline() {retry()}
    window.addEventListener('online',connect)
    window.addEventListener('offline',offline)
    void connect()
    return ()=>{closed=true; clearTimeout(timer); clearTimeout(watchdog); clearTimeout(clearNotice); socket?.close(); window.removeEventListener('online',connect);window.removeEventListener('offline',offline)}
  },[])
  return {data,status,recovery}
}
