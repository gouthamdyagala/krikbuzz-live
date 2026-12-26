import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ChevronDown, Crosshair, MessageCircle, Radio, RefreshCw, Target, Trophy, UserRound, Wifi, WifiOff } from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import './fans.css'
import { Hero, MatchPanel } from './Match'
import { Account, useSession } from './Account'
import { Ask } from './Ask'
import { Alerts } from './Alerts'
import { Board, ChatBox, Predict } from './Fans'
import { useMatch, type Snapshot } from './live'
import { nextPick, overs } from '../shared/cricket'

function Players({card,ball}:Snapshot) {
  const bowler=card.bowl.find(p=>p.name===ball.bowler)!
  return <aside className="panel players">
    <div>
      <h3><UserRound size={18}/>At the crease</h3>
      {ball.end?'Innings complete':[card.strike,card.partner].map(i=>{
        const p=card.bat[i]
        return <article key={i}><strong>{p.name}{i===card.strike?' *':''}</strong><b>{p.runs} ({p.balls})</b>
          <small>{p.fours} {p.fours===1?'four':'fours'} · {p.sixes} {p.sixes===1?'six':'sixes'}</small></article>
      })}
    </div>
    <div>
      <h3><Crosshair size={18}/>Last bowler</h3>
      <article><strong>{bowler.name}</strong><b>{bowler.wickets}/{bowler.runs}</b><small>{overs(bowler.balls)} overs</small></article>
    </div>
  </aside>
}

function App(){
  const {data,status,recovery}=useMatch()
  // Hold an immutable score snapshot locally. The socket and time-sensitive
  // fan actions continue to use the latest committed delivery.
  const [paused,hold]=useState<Snapshot|null>(null)
  const {session,replace,expired,signOutCount}=useSession()
  const [dialog,show]=useState<'account'|'board'|null>(null)
  const [mobile,expand]=useState<'predict'|'chat'|null>(null)
  useEffect(()=>{
    if (mobile) document.getElementById(mobile)?.focus({preventScroll:true})
  },[mobile])
  const close=()=>show(null)
  const fan={session,login:()=>show('account'),live:status==='Live'}
  if(!data) return <main role="status">
    {status==='Offline'?'Match unavailable. Retrying…':'Connecting to the match…'}
    <button onClick={()=>location.reload()}>Retry</button>
  </main>
  const view=paused ?? data
  return <>
    <a className="skip" href="#match">Skip to match</a>
    <header><div>
      <h1><img src="/ball.svg" alt=""/>Krikbuzz<span>Live</span></h1>
      <small><Radio size={18}/> Match centre</small>
      <button className="boardButton" onClick={()=>show('board')} aria-label="Leaderboard" title="Leaderboard">
        <Trophy size={18}/><span>Leaderboard</span>
      </button>
      <button className="refresh" onClick={()=>location.reload()} aria-label="Refresh match"><RefreshCw size={17}/></button>
      <Alerts {...fan} resume={()=>hold(null)}/>
      <button className={session?'accountButton':'primary signIn'} onClick={fan.login} aria-label={session?'Account for '+session.user.name:'Sign in'}>
        <UserRound size={17}/><span>{session?.user.name ?? 'Sign in'}</span>
      </button>
    </div></header>
    <main id="match" tabIndex={-1}>
      <div role="status" aria-atomic="true" className="connection">
        {status==='Offline'?<p className="notice"><WifiOff size={18}/>Offline · Last ball {new Date(data.ball.timestamp).toLocaleString()}. Reconnecting…</p>:
          status==='Connecting'?<p className="notice"><RefreshCw size={18}/>Checking for missed deliveries…</p>:
          recovery&&<p className="notice recovered"><Wifi size={18}/>{recovery}</p>}
      </div>
      {expired&&<p className="notice" role="alert">Your session expired. Sign in again to predict or chat.</p>}
      <Hero data={view} status={status} behind={paused ? Math.max(0,data.ball.seq-paused.ball.seq) : null}
        toggle={()=>hold(paused ? null : data)}/>
      {paused&&<p className="pauseNote" role="status">Score and commentary paused. {status==='Live'?'Predictions, chat and questions still use the live match.':'Waiting for a connection.'}</p>}
      <div className="quick">
        <button aria-expanded={mobile==='predict'} aria-controls="predict" onClick={()=>expand(mobile==='predict'?null:'predict')}>
          <Target size={17}/>Predict over {nextPick(data.ball).over}<ChevronDown size={15}/>
        </button>
        <button aria-expanded={mobile==='chat'} aria-controls="chat" onClick={()=>expand(mobile==='chat'?null:'chat')}>
          <MessageCircle size={17}/>Fan chat<ChevronDown size={15}/>
        </button>
      </div>
      <div className="layout">
        <div className="matchColumn">
          <Ask key={signOutCount} {...fan}/>
          <MatchPanel data={view}/>
          <Players {...view}/>
        </div>
        <div className="fanColumn" data-open={mobile} onKeyDown={e=>{
          if(e.key==='Escape' && mobile && !e.defaultPrevented && !e.currentTarget.querySelector('dialog[open]')){
            const trigger=document.querySelector<HTMLButtonElement>('.quick [aria-expanded=true]')
            if(trigger?.offsetWidth){expand(null);trigger.focus()}
          }
        }}>
          <Predict key={'predict-'+(session?.user.id ?? 'guest')} ball={data.ball} {...fan}/>
          <ChatBox key={session?.user.id ?? 'guest'} chat={data.chat} {...fan}/>
        </div>
      </div>
    </main>
    {dialog==='board'&&<Board ranks={data.leaderboard} userId={session?.user.id} close={close}/>}
    {dialog==='account'&&<Account session={session} done={s=>{replace(s);close()}} close={close}/>}
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)
