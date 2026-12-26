import test from 'node:test'
import assert from 'node:assert/strict'
import { advance,initial } from '../shared/cricket.ts'

// Question matching and numeric facts must work even without the provider.
delete process.env.GROQ_API_KEY
const {ask,refusal}=await import('../server/ai.ts')
const first=advance(undefined,initial(),4)

test('ordinary phrasing uses the batting team and distinguishes an unused batter from a duck',async()=>{
  const answer=async(q:string)=>(await ask(q,first.ball,first.card)).answer
  assert.match(await answer('What is Bumrah’s score?'),/has not batted yet/)
  assert.match(await answer('Gill score'),/has not faced a ball/)
  assert.equal(await answer('Australia score'),refusal)
  assert.equal(await answer('Who has the highest score ever?'),refusal)
  assert.match(await answer('What is the score of India?'),/India 4\/0/)
  assert.match(await answer('Who has the highest score?'),/Rohit Sharma leads with 4 runs/)
  assert.match(await answer('How many runs has Rohit Sharma made?'),/4 runs off 1 ball/)
  assert.equal(await answer('Who has hit the most fours?'),'Rohit Sharma leads with 1 four.')
  assert.equal(await answer('Who hit the most sixes?'),'No sixes have been hit this innings.')
})
