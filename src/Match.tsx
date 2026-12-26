import { useState } from 'react'
import { BarChart3, ChevronDown, ListFilter, MapPin, Pause, Play, Radio, Sparkles, Table2, Zap } from 'lucide-react'
import { batting, bowling, overs, rate, type Ball, type Card } from '../shared/cricket'
import type { Snapshot } from './live'

function Chip({ball}:{ball:Ball}) {
  return <b className={'chip run-'+ball.outcome} title={ball.commentary}>{ball.outcome}</b>
}
export function Hero({data,status,behind,toggle}:{data:Snapshot;status:string;behind:number|null;toggle:()=>void}) {
  const paused=behind!==null
  const label=paused?'Paused':status
  const {ball:b,card:c,recent}=data
  const battingTeam=batting(b.innings)
  const opponent=bowling(b.innings)
  const current=recent.filter(x=>x.over===b.over)
  const remaining=120-b.legalBalls
  const needed=c.target-b.score
  const result = needed<=0 ? battingTeam.name+' win by '+(10-b.wickets)+' wickets' : needed===1 ? 'Match tied' : opponent.name+' win by '+(needed-1)+' runs'
  return <section className="hero" aria-label={paused?'Paused scoreboard':status+' scoreboard'}>
    <div className="stadium">
      <div className="meta">
        <div className="row"><b className={'status '+label}><i/>{label}</b>
          {paused ? <span>{behind} new {behind===1?'ball':'balls'}</span> :
            <span><span className="format">T20 <em>•</em> </span>Demo <em>•</em> {c.target?'2nd':'1st'} innings</span>}
        </div>
        <div className="row">
          <span className="venue"><MapPin size={15}/> Wankhede Stadium, Mumbai</span>
          <button className="pace" onClick={toggle} disabled={!paused&&status!=='Live'}
            aria-label={paused?(status==='Live'?'Go live':'Resume'):'Pause score and commentary'}>
            {paused?<><Play size={14}/>{status==='Live'?'Go live':'Resume'}</>:<><Pause size={14}/>Pause</>}
          </button>
        </div>
      </div>
      <div className="teams">
        <div className="team first">
          <img src={'/'+battingTeam.code.toLowerCase()+'.svg'} alt=""/>
          <div><h2>{battingTeam.name} <span className="srOnly">batting</span></h2>
          <div className="score" aria-live="polite" aria-atomic="true">
            <span aria-hidden="true">{b.score}/{b.wickets} <small>({overs(b.legalBalls)})</small></span>
            <span className="srOnly">{b.outcome==='W'?'Wicket. '+b.batter+' out. ':''}
              {battingTeam.name}, {b.score} runs for {b.wickets} wickets after {b.legalBalls} legal balls.</span>
          </div></div>
        </div>
        <div className="vs">VS</div>
        <div className="team second">
          <img src={'/'+opponent.code.toLowerCase()+'.svg'} alt=""/>
          <div><h2>{opponent.name}</h2>
          {c.target ? <div className="score">{c.target-1}<small> runs</small></div> : <div className="yet">Yet to bat</div>}</div>
        </div>
      </div>
      <div className="context">
        {b.end ? (c.target?result:'Innings break · Target '+(b.score+1)) : <>
          <span>CRR <b>{rate(b.score,b.legalBalls)}</b></span>
          {c.target ? <><span>RRR <b>{rate(needed,remaining)}</b></span><span><b>{needed}</b> off <b>{remaining}</b></span></> :
          <span>Projected <b>{b.legalBalls?Math.round(b.score*120/b.legalBalls):'–'}</b></span>}
        </>}
      </div>
    </div>
    <div className="strip">
      <div className="thisOver"><span>This over</span><div className="chips">{current.map(x=><Chip key={x.seq} ball={x}/>)}{Array.from({length:6-current.filter(x=>x.legal).length},(_,i)=><i key={i}/>)}</div><strong>{b.overRuns} {b.overRuns===1?'run':'runs'}</strong></div>
      <div className="partnership"><span>Partnership</span> <strong>{c.partnership} ({c.partnershipBalls})</strong></div>
    </div>
  </section>
}

function Scorecard({card:c}:{card:Card}) {
  return <div className="cardTable">
    <h3>{batting(c.innings).name} batting</h3>
    <table aria-label={batting(c.innings).name+' batting'}><thead><tr><th>Batter</th><th aria-label="Runs">R</th><th aria-label="Balls faced">B</th><th aria-label="Fours">4s</th><th aria-label="Sixes">6s</th><th aria-label="Strike rate">SR</th></tr></thead>
    <tbody>{c.bat.map((p,i)=>(p.out||i===c.strike||i===c.partner)&&<tr key={p.name}>
      <td>{p.name}{p.out?<small> out</small>:i===c.strike?' *':''}</td><td>{p.runs}</td><td>{p.balls}</td><td>{p.fours}</td><td>{p.sixes}</td><td>{p.balls?(p.runs*100/p.balls).toFixed(1):'–'}</td></tr>)}</tbody></table>
    <p>Extras <b>{c.extras}</b> · * On strike</p>
    <h3>{bowling(c.innings).name} bowling</h3>
    <table aria-label={bowling(c.innings).name+' bowling'}><thead><tr><th>Bowler</th><th aria-label="Overs">O</th><th aria-label="Runs conceded">R</th><th aria-label="Wickets">W</th><th aria-label="Economy rate">Econ</th></tr></thead>
    <tbody>{c.bowl.filter(p=>p.balls||p.runs).map(p=><tr key={p.name}><td>{p.name}</td><td>{overs(p.balls)}</td><td>{p.runs}</td><td>{p.wickets}</td><td>{rate(p.runs,p.balls)}</td></tr>)}</tbody></table>
  </div>
}
function Stats({data}:{data:Snapshot}) {
  const {recent,card,summary}=data
  const ends = recent.filter((b,i)=>b.over!==recent[i+1]?.over)
  const max = Math.max(...ends.map(b=>b.overRuns),10)
  return <div className="stats"><h3>Runs per over</h3>
    <div className="chart">{ends.map(b=><div key={b.seq}><strong>{b.overRuns}</strong>
      <span ref={el=>{if(el) el.style.height=(b.overRuns/max)*125+2+"px"}}/><small>{b.over}</small></div>)}</div>
    <p>Over number · {batting(card.innings).name}</p>
    <h3>Innings highlights</h3>
    {summary ? <><p>{batting(summary.innings).name} · {summary.ai?'AI selection':'Match stats'}</p>{summary.highlights.map(line=><p key={line}>{line}</p>)}</> : <p>Three highlights will appear when the innings ends.</p>}
  </div>
}
const tabs = ['Live feed','Scorecard','Stats']
const icons = [Radio,Table2,BarChart3]
export function MatchPanel({data}:{data:Snapshot}) {
  const [tab,select]=useState(0)
  const [filter,setFilter]=useState('All balls')
  const balls = data.recent.filter(b=>filter==='All balls'||(filter==='Wickets'?b.outcome==='W':b.runs>=4)).reverse()
  return <section className="panel matchPanel" aria-label="Match details">
    <div className="tabs">
      {tabs.map((name,i)=>{const Icon=icons[i];return <button key={name} className={tab===i?'selected':''} aria-pressed={tab===i} onClick={()=>select(i)}><Icon size={18}/>{name}</button>})}
      {!tab && <label className="filter"><ListFilter size={16}/><span>{filter}</span><ChevronDown size={14}/>
        <select aria-label="Filter feed" value={filter} onChange={e=>setFilter(e.target.value)}>{['All balls','Boundaries','Wickets'].map(f=><option key={f}>{f}</option>)}</select>
      </label>}
    </div>
    {tab===1 ? <Scorecard card={data.card}/> : tab===2 ? <Stats data={data}/> :
      <div className="feed" tabIndex={0} role="region" aria-label="Ball by ball">
        {!balls.length&&<p className="empty">No {filter.toLowerCase()} this innings yet.</p>}
        {balls.map((b,i)=>{
          const line=b.commentary.split(', ').slice(1).join(', ')
          const end=b.legal&&b.ball===6
          return <div key={b.seq}>
            {end&&filter==='All balls'&&<div className="overEnd"><span>End of over {b.over}</span><span>{b.overRuns} runs · {batting(b.innings).code} {b.score}/{b.wickets}</span></div>}
            <div className={'delivery '+(b.outcome==='W'?'out':'')}>
              <span className="number">{b.over-1}.{b.ball}</span>
              <Chip ball={b}/>
              <div className="description"><strong>{b.bowler} <span>to</span> {b.batter}</strong>
              <p>{b.ai&&<Sparkles size={13} aria-label="AI-assisted commentary"/>}{line.charAt(0).toUpperCase()+line.slice(1)}</p></div>
              {i===0&&b.seq===data.ball.seq&&<span className="latest"><Zap size={12}/>Latest</span>}
            </div>
          </div>
        })}
      </div>}
  </section>
}
