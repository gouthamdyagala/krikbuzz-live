import { useState, useEffect, useRef, type FormEvent } from 'react'
import { Check, CircleHelp, LockKeyhole, MessageCircle, Send, Target, Trophy } from 'lucide-react'
import { batting, buckets, nextPick, overFinished, type Ball, type Bucket, type Chat, type FanPicks, type Rank } from '../shared/cricket'
import { api, ApiError, match, message, type Session } from './live'
import { Modal } from './Account'

type Fan = {session:Session|null; login:()=>void; live:boolean}
type PredictionProps = Fan & {ball:Ball}
const display = (bucket:Bucket) => bucket.replace('-','–')

export function Predict(props:PredictionProps) {
  const [rules,help]=useState(false)
  const [missed,setMissed]=useState<number|null>(null)
  useEffect(()=>{
    if (missed===null) return
    const timer=setTimeout(()=>setMissed(null),8000)
    return ()=>clearTimeout(timer)
  },[missed])
  const target=nextPick(props.ball)
  return <section className="panel predict" id="predict" aria-label="Predict next over" tabIndex={-1}>
    <div className="spread">
      <h2><Target/>Predict next over</h2>
      <button className="help" aria-label="Prediction rules" onClick={()=>help(true)}><CircleHelp size={18}/></button>
    </div>
    {/* Discard an unsubmitted selection when its over starts. Keep the rules dialog open. */}
    {missed!==null&&<p role="status" className="notice">Over {missed} closed before your pick arrived. No pick was recorded.</p>}
    <PickForm key={target.innings+'-'+target.over} {...props} onLate={setMissed}/>
    {rules&&<Modal title="How predictions work" close={()=>help(false)}>
      <p>Pick a range once before the first delivery, including a wide or no-ball. Submitting locks your choice.</p>
      <p>Earn 10 points for the right range, 3 for an adjacent range and 0 otherwise. Extras count. An over that never starts is void.</p>
      <p>Scores update after each over and carry across demo matches.</p>
    </Modal>}
  </section>
}

function PickForm({ball,session,login,live,onLate}:PredictionProps & {onLate:(over:number)=>void}) {
  const {innings,over}=nextPick(ball)
  const settled=overFinished(ball)
  const token=session?.token
  const [choice,choose]=useState<Bucket|null>(null)
  const [picks,setPicks]=useState<FanPicks|null>(null)
  const [busy,setBusy]=useState(false)
  const [retry,refresh]=useState(0)
  const [error,setError]=useState('')
  const [readError,setReadError]=useState('')
  const locked=picks?.bucket
  const loading=token && !picks && !readError

  useEffect(()=>{
    if (!token) {
      choose(null)
      setError('')
      setReadError('')
    }
  },[token])

  useEffect(()=>{
    if (!token || !live) {
      setPicks(null)
      return
    }
    let cancelled=false
    setReadError('')
    api(match+'/predictions',undefined,token).then((next:FanPicks)=>{
      if (!cancelled && next.innings===innings && next.over===over) {
        // A lock can succeed during a refresh at the end of the prior over.
        setPicks(old=>({...next,bucket:next.bucket ?? old?.bucket ?? null}))
      }
    }).catch(e=>{
      if (!cancelled && !(e instanceof ApiError && e.status===401)) setReadError(message(e))
    })
    return ()=>{cancelled=true}
  },[token,live,innings,over,settled,retry])

  async function lock() {
    if (!token) return login()
    if (!choice) return setError('Choose a range first.')
    setBusy(true)
    setError('')
    try {
      await api(match+'/predictions',{innings,over,bucket:choice},token)
      setPicks(old=>old && {...old,bucket:choice})
    } catch(e) {
      // Reconcile a duplicate from a second session or a lost HTTP acknowledgement.
      if (e instanceof ApiError && e.code==='OVER_LOCKED') onLate(over)
      else if (!(e instanceof ApiError && e.status===409)) setError(message(e))
      refresh(n=>n+1)
    } finally {
      setBusy(false)
    }
  }

  const disabled=!!locked || busy || !live || !!loading || !!readError
  const {playing,latest}=picks ?? {}
  return <>
    <p>How many runs will {batting(innings).name} score in <b>over {over}</b>?</p>
    <div className="choices" role="group" aria-label="Predicted runs">
      {buckets.map(b=><button key={b} aria-pressed={(locked||choice)===b} disabled={disabled}
        onClick={()=>{choose(b);setError('')}}>{display(b)}</button>)}
    </div>
    {readError ? <button className="primary" onClick={()=>refresh(n=>n+1)}>Retry loading your pick</button> :
      <button className={'primary lock '+(locked?'confirmed':'')} onClick={lock} disabled={disabled}>
        {!live?'Waiting for live score':loading?'Checking your pick…':locked?<><Check size={17}/>Prediction locked</>:
          <><LockKeyhole size={16}/>{busy?'Locking…':token?'Lock prediction':'Sign in to predict'}</>}
      </button>}
    <div className="pickStatus" role="status">
      {playing && <p>In play · Over {playing.over} · You picked {display(playing.bucket)}</p>}
      {latest && <p>Last pick · {batting(latest.innings).code} over {latest.over} · {display(latest.bucket)} <b>+{latest.points} pts</b></p>}
    </div>
    {(readError || (error && !locked)) && <p role="alert">{readError || error}</p>}
  </>
}

export function Board({ranks,userId,close}:{ranks:Rank[];userId?:number;close:()=>void}) {
  return <Modal title="Leaderboard" close={close}>
    <p>Top 100 fans across demo matches. An exact pick earns 10 points and a close call earns 3.</p>
    {!ranks.length?<div className="empty"><Trophy/><strong>No scores yet</strong><span>Predict an over to get on the board.</span></div>:
    <table className="ranks" aria-label="Live rankings">
      <thead><tr><th>Fan</th><th>Hits</th><th>Played</th><th>Points</th></tr></thead>
      <tbody>{ranks.map((r,i)=><tr key={r.id} className={userId===r.id?'mine':''}>
        <td><span>{i+1}.</span> {r.name}{r.id===userId?' (you)':''}</td>
        <td>{r.correct}</td><td>{r.played}</td><td><strong>{r.points}</strong></td>
      </tr>)}</tbody>
    </table>}
  </Modal>
}

export function ChatBox({chat,session,login,live}:Fan & {chat:Chat[]}) {
  const [text,setText]=useState('')
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const log=useRef<HTMLDivElement>(null)
  const follow=useRef(true)
  const input=useRef<HTMLInputElement>(null)
  useEffect(()=>{
    // A collapsed phone panel has no scroll height. Follow messages when it reopens.
    const el=log.current!
    const observer=new ResizeObserver(()=>{
      if (follow.current && el.clientHeight) el.scrollTop=el.scrollHeight
    })
    observer.observe(el)
    return ()=>observer.disconnect()
  },[])
  useEffect(()=>{
    if (log.current && follow.current) log.current.scrollTop=log.current.scrollHeight
  },[chat])

  async function send(e:FormEvent) {
    e.preventDefault()
    if (!session) return login()
    if (!text.trim() || busy || !live) return
    setError('')
    setBusy(true)
    follow.current=true
    input.current?.focus()
    try {
      await api(match+'/chat',{text},session.token)
      setText('')
    } catch(e) {
      setError(message(e))
    } finally {
      setBusy(false)
    }
  }
  return <section className="panel chat" id="chat" aria-label="Fan chat" tabIndex={-1}>
    <h2><MessageCircle/>Fan chat</h2>
    <div className="log" role="log" aria-label="Chat messages" ref={log} tabIndex={0}
      onScroll={e=>{
        const el=e.currentTarget
        follow.current=el.scrollHeight-el.scrollTop-el.clientHeight<40
      }}>
      {!chat.length&&<div className="empty"><MessageCircle size={26}/><strong>Start the conversation</strong><span>Be the first to cheer for your team.</span></div>}
      {chat.map(m=><div key={m.id} className="chatline">
        <span className="avatar" aria-hidden="true">{Array.from(m.name)[0]?.toUpperCase()}</span>
        <div><strong>{m.name}</strong> <time>{new Date(m.timestamp).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})}</time>
          <p>{m.text}</p></div>
      </div>)}
    </div>
    <form className="composer" onSubmit={send}>
      {session?<><input ref={input} aria-label="Chat message" placeholder={live?'Send a message…':'Reconnecting…'} maxLength={300}
        value={text} readOnly={busy} onChange={e=>{setText(e.target.value);setError('')}}/>
        <button className="primary" aria-label="Send message" disabled={busy || !live || !text.trim()}><Send size={17}/></button></>:
        <button className="join" disabled={!live}>Sign in to chat</button>}
    </form>
    {error&&<p role="alert">{error}</p>}
  </section>
}
