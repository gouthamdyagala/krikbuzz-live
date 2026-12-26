import test from 'node:test'
import assert from 'node:assert/strict'
import { advance,initial } from '../shared/cricket.ts'
import { mergeRefresh,restoreScore } from '../src/snapshot.ts'
import type { Snapshot } from '../src/live.ts'

const first=advance(undefined,initial(),4)
const second=advance(first.ball,first.card,1)
const message={id:1,name:'Fan',text:'Good shot',timestamp:1}
const one:Snapshot={...first,recent:[first.ball],groq:true,chat:[message],leaderboard:[]}
const two:Snapshot={...one,...second,recent:[first.ball,second.ball]}
const amended={...first.ball,commentary:'Updated line',ai:true}
const updated={...one,ball:amended,recent:[amended]}

test('discard a snapshot when runs disagree with batting and extras',()=>{
  assert.equal(restoreScore({...one,card:{...one.card,extras:2}}),null)
})
test('discard a saved head that disagrees with the newest delivery at the same sequence',()=>{
  assert.equal(restoreScore({...two,ball:{...two.ball,outcome:'W'}}),null)
})
test('reject invalid innings references before rendering a saved summary',()=>{
  for(const innings of [0,-1,2,1.5]){
    assert.equal(restoreScore({...one,summary:{innings,ai:false,highlights:[]}}),null)
  }
})
test('cached extras and wickets restore with a matching bowling card',()=>{
  const wide=advance(second.ball,second.card,'Wd')
  const wicket=advance(wide.ball,wide.card,'W')
  const state={...two,...wicket,recent:[...two.recent,wide.ball,wicket.ball]}
  assert.deepEqual(restoreScore(state)?.card,wicket.card)
  const bad=structuredClone(state)
  bad.card.bowl[0].balls++
  assert.equal(restoreScore(bad),null)
})
test('a delayed refresh cannot replace the latest innings summary',()=>{
  const summary={innings:2,highlights:['Latest'],ai:true}
  const previous={innings:1,highlights:['Previous'],ai:true}
  assert.equal(mergeRefresh({...two,summary},{...one,summary:previous},false).summary,summary)
})

test('only complete cached scores can be replayed, without old chat',()=>{
  for (const bad of [null,{},true,{ball:{seq:7}},{...one,card:{}},{...two,recent:[null]},
    {...one,recent:[second.ball]},{...two,card:{...two.card,bat:[]}}]) {
    assert.equal(restoreScore(bad as Snapshot),null)
  }
  assert.deepEqual(restoreScore(two),{...two,chat:[]})
})

test('a slow snapshot cannot undo commentary, overtake the socket or erase fan events',()=>{
  const current={...updated,chat:[{...message,id:2}],leaderboard:[{id:1,name:'Fan',points:3,correct:0,played:1}],
    summary:{innings:1,highlights:['One','Two','Three'],ai:true}}
  const merged=mergeRefresh(current,one,true)
  assert.deepEqual(merged,{...current,chat:[message,...current.chat]})
  assert.deepEqual(mergeRefresh(updated,two,false).ball,amended)
  const later=mergeRefresh(two,updated,false)
  assert.deepEqual(later.ball,second.ball)
  assert.deepEqual(later.recent,[amended,second.ball])
})
