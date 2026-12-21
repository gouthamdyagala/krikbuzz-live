import test from 'node:test'
import assert from 'node:assert/strict'
import { advance, initial, nextPick, points, overs, type Outcome, type Ball } from '../shared/cricket.ts'
function play(...results: Outcome[]) {
  let card = initial(), ball: Ball | undefined
  for (const result of results) ({ ball, card } = advance(ball, card, result))
  return { ball: ball!, card }
}
test('extras advance sequence but not the over, including at a boundary', () => {
  const {ball, card} = play('Wd', 1, 1, 0, 0, 'Nb', 4, 6)
  assert.deepEqual([ball.seq, ball.score, overs(ball.legalBalls), ball.runRate, card.extras], [8, 14, '1.0', 14, 2])
  assert.equal(card.strike, 1)
  assert.equal(advance(ball, card, 'Wd').ball.overRuns, 1)
  assert.equal(nextPick(ball).over, 2)
})
test('chase ends at target, match loops without resetting sequence', () => {
  const {ball, card} = play(...Array(120).fill(0), 'Wd')
  assert.equal(card.target, 1)
  assert.ok(ball.end)
  const next = advance(ball, card, 2)
  assert.deepEqual([next.ball.seq, next.ball.innings, next.ball.score, next.card.target], [122, 3, 2, 0])
})
test('ten wickets end innings', () => {
  const {ball} = play(...Array(10).fill('W'))
  assert.ok(ball.end)
  assert.deepEqual(nextPick(ball), {innings: 2, over: 1})
})
test('bucket boundaries and adjacent credit', () => {
  assert.deepEqual([5,6,10,11].map(n => points('6-10', n)), [3,10,10,3])
  assert.equal(points('0-5',11),0)
  assert.equal(points('11+',5),0)
})
