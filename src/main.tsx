import {createRoot} from 'react-dom/client'
import {Radio, UserRound, Crosshair, RefreshCw} from 'lucide-react'
import '@fontsource-variable/inter'
import './style.css'
import {Hero,MatchPanel} from './Match'
import {useMatch} from './live'
import {overs} from '../shared/cricket'

function App(){
  const {data,status}=useMatch()
  if(!data)return <main role="status">{status==='Offline'?'Match unavailable. Retrying…':'Connecting to the match…'} <button onClick={()=>location.reload()}>Retry</button></main>
  const {card,ball}=data
  const bowler=card.bowl.find(p=>p.name===ball.bowler)!
  return <>
    <header><div><img src="/ball.svg" alt=""/>Krikbuzz<span>Live</span>
      <small><Radio size={18}/> Match centre</small>
      <button onClick={()=>location.reload()} aria-label="Refresh match"><RefreshCw size={17}/></button>
    </div></header>
    <main>
      {status==='Offline'&&<p role="alert">Offline · Showing the last saved score. Reconnecting…</p>}
      <Hero data={data} status={status}/>
      <div className="layout">
        <MatchPanel data={data}/>
        <aside className="panel">
          <h3><UserRound/>At the crease</h3>
          {ball.end?'Innings complete':[card.strike,card.partner].map(i=>{
            const p=card.bat[i]
            return <article key={i}><strong>{p.name}{i===card.strike?' *':''}</strong><b>{p.runs} ({p.balls})</b>
              <small>{p.fours} {p.fours===1?'four':'fours'} · {p.sixes} {p.sixes===1?'six':'sixes'}</small></article>
          })}
          <h3><Crosshair/>Last bowler</h3>
          <article><strong>{bowler.name}</strong><b>{bowler.wickets}/{bowler.runs}</b><small>{overs(bowler.balls)} overs</small></article>
        </aside>
      </div>
    </main>
  </>
}
createRoot(document.getElementById('root')!).render(<App/>)

