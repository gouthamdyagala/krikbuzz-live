export const teams = [
  { code: 'IND', name: 'India', squad: ['Rohit Sharma', 'Shubman Gill', 'Virat Kohli', 'Suryakumar Yadav', 'Rishabh Pant', 'Hardik Pandya', 'Ravindra Jadeja', 'Axar Patel', 'Kuldeep Yadav', 'Jasprit Bumrah', 'Arshdeep Singh'] },
  { code: 'AUS', name: 'Australia', squad: ['Travis Head', 'David Warner', 'Mitchell Marsh', 'Glenn Maxwell', 'Josh Inglis', 'Tim David', 'Marcus Stoinis', 'Pat Cummins', 'Mitchell Starc', 'Adam Zampa', 'Josh Hazlewood'] }
]
export const buckets = ['0-5', '6-10', '11+'] as const
export type Bucket = typeof buckets[number]
export const overs = (balls: number) => Math.floor(balls / 6) + '.' + balls % 6
export const rate = (runs: number, balls: number) => (balls ? runs * 6 / balls : 0).toFixed(2)
export const points = (guess: Bucket, runs: number) =>
  [10, 3, 0][Math.abs(buckets.indexOf(guess) - (runs <= 5 ? 0 : runs <= 10 ? 1 : 2))]
export type Outcome = 0 | 1 | 2 | 3 | 4 | 6 | 'W' | 'Wd' | 'Nb'
export interface Ball {
  type: 'ball'
  matchId: 'demo'
  seq: number
  timestamp: number
  innings: number
  over: number
  ball: number
  outcome: Outcome
  batter: string
  bowler: string
  runs: number
  legal: boolean
  legalBalls: number
  score: number
  wickets: number
  overRuns: number
  runRate: number
  end: boolean
  commentary: string
  ai?: boolean
}
export type Chat = { id: number; name: string; text: string; timestamp: number }
export type Rank = { id: number; name: string; points: number; correct: number; played: number }
export type Summary = { innings: number; highlights: string[]; ai: boolean }
export type User = { id: number; name: string; role: 'fan' | 'admin' }
export type PickOver = { innings: number; over: number }
export type FanPicks = PickOver & {
  bucket: Bucket | null
  playing: (PickOver & { bucket: Bucket }) | null
  latest: (PickOver & { bucket: Bucket; points: number }) | null
}
export const overFinished = (b: Ball) => b.end || (b.legal && b.ball === 6)
export const batting = (innings: number) => teams[(innings - 1) % 2]
export const bowling = (innings: number) => teams[innings % 2]
export const overLimit = 20
export function nextPick(b: Ball): PickOver {
  if (b.end || (b.over === overLimit && b.legalBalls < 120)) return { innings: b.innings + 1, over: 1 }
  return { innings: b.innings, over: b.over + 1 }
}
export function initial(innings = 1, target = 0) {
  return {
    innings, target, strike: 0, partner: 1, extras: 0, partnership: 0, partnershipBalls: 0,
    bat: batting(innings).squad.map(name => ({ name, runs: 0, balls: 0, fours: 0, sixes: 0, out: false })),
    bowl: bowling(innings).squad.slice(-5).map(name => ({ name, runs: 0, balls: 0, wickets: 0 }))
  }
}
export type Card = ReturnType<typeof initial>
export function advance(prev: Ball | undefined, old: Card, outcome: Outcome, timestamp = Date.now()) {
  const card = prev?.end ? initial(prev.innings + 1, prev.innings % 2 ? prev.score + 1 : 0) : structuredClone(old)
  const last = prev?.end ? undefined : prev
  const before = last?.legalBalls ?? 0
  const over = Math.floor(before / 6) + 1
  const bowler = card.bowl[(over + 2) % 5]
  const bat = card.bat[card.strike]
  const legal = outcome !== 'Wd' && outcome !== 'Nb'
  const wicket = outcome === 'W'
  const runs = typeof outcome === 'number' ? outcome : Number(!legal)
  const score = (last?.score ?? 0) + runs
  const legalBalls = before + Number(legal)
  const wickets = (last?.wickets ?? 0) + Number(wicket)
  const overRuns = (last?.over === over ? last.overRuns : 0) + runs
  bowler.balls += Number(legal)
  bowler.runs += runs
  bowler.wickets += Number(wicket)
  card.extras += Number(!legal)
  bat.balls += Number(outcome !== 'Wd')
  if (legal) bat.runs += runs
  bat.fours += Number(outcome === 4)
  bat.sixes += Number(outcome === 6)
  card.partnership += runs
  card.partnershipBalls += Number(legal)
  if (wicket) {
    bat.out = true
    card.strike = Math.min(10, wickets + 1)
    card.partnership = card.partnershipBalls = 0
  }
  const swap = () => { [card.strike, card.partner] = [card.partner, card.strike] }
  if (legal && runs % 2) swap()
  if (legal && legalBalls % 6 === 0) swap()
  const end = wickets === 10 || legalBalls === overLimit * 6 || (card.target > 0 && score >= card.target)
  const ball: Ball = {
    type: 'ball', matchId: 'demo', seq: (prev?.seq ?? 0) + 1, timestamp,
    innings: card.innings, over, ball: before % 6 + 1, outcome, batter: bat.name, bowler: bowler.name,
    runs, legal, legalBalls, score, wickets, overRuns, runRate: Number(rate(score, legalBalls)), end,
    commentary: line(outcome, bowler.name, bat.name)
  }
  return { ball, card }
}
function line(result: Outcome, bowler: string, bat: string) {
  const phrase = { 0: 'no run', 1: 'a single', 2: 'two runs', 3: 'three runs', 4: 'FOUR! A boundary for ' + bat,
    6: 'SIX! Over the rope', W: 'OUT! ' + bowler + ' takes the wicket', Wd: 'wide, one extra', Nb: 'no ball, one extra' }
  return bowler + ' to ' + bat + ', ' + phrase[result] + '.'
}
export function randomOutcome(): Outcome {
  const results: Outcome[] = [0,0,0,0,0,0,0,1,1,1,1,1,1,1,1,1,2,2,2,3,4,4,4,6,6,'W','Wd','Nb']
  return results[Math.floor(Math.random() * results.length)]
}
