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
