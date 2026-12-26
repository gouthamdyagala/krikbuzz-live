import type { Snapshot } from './live.ts'
import type { Ball } from '../shared/cricket.ts'

// Only a complete score snapshot can act as the starting point for replay.
// Chat and rankings are fetched again, never restored from browser storage.
export function restoreScore(value:Snapshot|null):Snapshot|null {
  if (!value || typeof value!=='object') return null
  const {ball,card,recent,summary}=value
  if (!ball || !card || !Array.isArray(recent) || !recent.length || recent.length>300) return null
  if (!Number.isSafeInteger(ball.seq) || ball.seq<1 || ball.matchId!=='demo' ||
      ball.innings!==card.innings || recent.at(-1)?.seq!==ball.seq ||
      !recent.every((b,i)=>b?.seq===ball.seq-recent.length+i+1 && b.innings===ball.innings &&
        typeof b.commentary==='string' && typeof b.batter==='string' && typeof b.bowler==='string')) return null
  const head=recent.at(-1)!
  if (!Number.isSafeInteger(ball.innings) || ball.innings<1 || ball.score<0 || ball.wickets<0 ||
      ball.wickets>10 || ball.legalBalls<0 || ball.legalBalls>120 ||
      head.score!==ball.score || head.legalBalls!==ball.legalBalls || head.wickets!==ball.wickets ||
      head.outcome!==ball.outcome || head.bowler!==ball.bowler || head.batter!==ball.batter ||
      !Number.isSafeInteger(card.strike) || !Number.isSafeInteger(card.partner)) return null
  if (!Array.isArray(card.bat) || card.bat.length!==11 || !card.bat[card.strike] || !card.bat[card.partner] ||
      !Array.isArray(card.bowl) || card.bowl.length!==5 || !card.bowl.some(p=>p?.name===ball.bowler) ||
      ![...card.bat,...card.bowl].every(p=>typeof p?.name==='string' && Number.isInteger(p.runs) && Number.isInteger(p.balls)) ||
      ![ball.score,ball.wickets,ball.legalBalls,ball.over,ball.overRuns,card.target,card.extras,
        card.partnership,card.partnershipBalls].every(Number.isSafeInteger)) return null
  if (card.bat.reduce((n,p)=>n+p.runs,card.extras)!==ball.score ||
      card.bowl.reduce((n,p)=>n+p.balls,0)!==ball.legalBalls ||
      card.bat.filter(p=>p.out).length!==ball.wickets) return null
  if (summary && (!Number.isSafeInteger(summary.innings) || summary.innings<1 || summary.innings>ball.innings ||
      !Array.isArray(summary.highlights) || !summary.highlights.every(s=>typeof s==='string'))) return null
  return {...value,chat:[],leaderboard:[]}
}

// A reconnect refresh can finish after live packets. Only the sequenced socket
// advances the score. An older HTTP response can still fill missed commentary.
export function mergeRefresh(current:Snapshot, fresh:Snapshot, boardUpdated:boolean):Snapshot {
  const sameHead=current.ball.seq===fresh.ball.seq
  const base=sameHead ? fresh : current
  const extras=sameHead ? current : fresh
  const lines=new Map(extras.recent.filter(b=>b.ai).map(b=>[b.seq,b.commentary]))
  function amend(b:Ball) {
    const line=lines.get(b.seq)
    return !b.ai && line ? {...b,ai:true,commentary:line} : b
  }
  const chat=[...fresh.chat,...current.chat.filter(m=>m.id>(fresh.chat.at(-1)?.id??0))].slice(-60)
  const summary=(fresh.summary?.innings??0)>(current.summary?.innings??0) ? fresh.summary : current.summary
  return {...base,ball:amend(base.ball),recent:base.recent.map(amend),chat,summary,
    leaderboard:boardUpdated ? current.leaderboard : fresh.leaderboard}
}
