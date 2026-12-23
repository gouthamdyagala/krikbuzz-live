import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { advance, initial, nextPick, overFinished, points, randomOutcome, type Ball, type Bucket, type Card, type Outcome, type Summary } from '../shared/cricket.ts'

export function createStore(dir: string) {
  mkdirSync(dir, { recursive: true })
  const db = new DatabaseSync(join(dir, 'live.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS users(
      id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, name TEXT NOT NULL, password TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'fan' CHECK(role IN ('fan','admin')));
    CREATE TABLE IF NOT EXISTS sessions(
      digest TEXT PRIMARY KEY, user INTEGER REFERENCES users, expires INTEGER);
    CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, payload TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS snapshot(id INTEGER PRIMARY KEY, card TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS summaries(innings INTEGER PRIMARY KEY, payload TEXT);
    CREATE TABLE IF NOT EXISTS picks(
      user INTEGER REFERENCES users, innings INTEGER, over INTEGER, bucket TEXT, points INTEGER,
      PRIMARY KEY(innings,over,user));
    CREATE INDEX IF NOT EXISTS fan_results ON picks(user, innings DESC, over DESC) WHERE points IS NOT NULL;
    CREATE TABLE IF NOT EXISTS chat(
      id INTEGER PRIMARY KEY, user INTEGER REFERENCES users, text TEXT, timestamp INTEGER);
    CREATE INDEX IF NOT EXISTS recent_chat ON chat(user,timestamp);
  `)
  const latest = db.prepare('SELECT payload FROM balls ORDER BY seq DESC LIMIT 1').get()
  let ball: Ball = latest && JSON.parse(String(latest.payload))
  let card: Card = latest ? JSON.parse(String(db.prepare('SELECT card FROM snapshot WHERE id=1').get()!.card)) : initial()
  const history = db.prepare('SELECT payload FROM balls WHERE seq>? AND seq<=? ORDER BY seq LIMIT ?')
  function balls(since: number, until = ball.seq, limit = -1): Ball[] {
    return history.all(since, until, limit).map(row => JSON.parse(String(row.payload)))
  }
  function board() {
    return db.prepare(`SELECT u.id,u.name,SUM(p.points) points,SUM(p.points=10) correct,COUNT(*) played
      FROM picks p JOIN users u ON p.user=u.id WHERE p.points IS NOT NULL
      GROUP BY u.id ORDER BY points DESC, correct DESC, u.id LIMIT 100`).all()
  }
  function fanPicks(user: number) {
    const target = nextPick(ball)
    const lookup = db.prepare('SELECT innings,over,bucket FROM picks WHERE user=? AND innings=? AND over=?')
    const open = lookup.get(user,target.innings,target.over)
    const playing = overFinished(ball) ? null : lookup.get(user,ball.innings,ball.over)
    const latest = db.prepare(`SELECT innings,over,bucket,points FROM picks
      WHERE user=? AND points IS NOT NULL ORDER BY innings DESC, over DESC LIMIT 1`).get(user)
    return {...target, bucket:open?.bucket ?? null, playing:playing ?? null, latest:latest ?? null}
  }
  function tick(outcome: Outcome = randomOutcome(), timestamp?: number) {
    const next = advance(ball, card, outcome, timestamp)
    const b = next.ball
    const settle = overFinished(b)
    db.exec('BEGIN IMMEDIATE')
    try {
      db.prepare('INSERT INTO balls VALUES (?,?)').run(b.seq, JSON.stringify(b))
      db.prepare('INSERT OR REPLACE INTO snapshot VALUES (1,?)').run(JSON.stringify(next.card))
      if (settle) {
        const picks = db.prepare('SELECT user,bucket FROM picks WHERE innings=? AND over=?').all(b.innings,b.over)
        const update = db.prepare('UPDATE picks SET points=? WHERE innings=? AND over=? AND user=?')
        for (const pick of picks) update.run(points(pick.bucket as Bucket, b.overRuns),b.innings,b.over,pick.user)
        // In a short chase the following over may never be played. Void those entries.
        if (b.end) db.prepare('DELETE FROM picks WHERE innings=? AND over>?').run(b.innings,b.over)
      }
      db.exec('COMMIT')
    } catch (e) {
      db.exec('ROLLBACK')
      throw e
    }
    ball = b
    card = next.card
    return {ball, card, settle}
  }
  if (!latest) {
    // Bootstrap a new demo partway through the first innings, using the real scoring path.
    const seed: Outcome[] = [1,0,4,1,2,0,1,1,0,4,0,1,6,2,'Wd',1,0,1,4,0,1,0,2,'W',1,4,0,1,2,1,0,1,6,0,1,0,1,1,'W',0,4,1,1,2,4,1,0,2,1,1,4,0,6]
    seed.forEach((out,i) => tick(out, Date.now() - (seed.length-i)*2500))
  }
  function updateLine(b: Ball, line: string) {
    b.commentary = line
    b.ai = true
    db.prepare('UPDATE balls SET payload=? WHERE seq=?').run(JSON.stringify(b), b.seq)
  }
  function saveSummary(summary: Summary) {
    db.prepare('INSERT OR REPLACE INTO summaries VALUES (?,?)').run(summary.innings, JSON.stringify(summary))
  }
  function snapshot() {
    const recent = balls(Math.max(0,ball.seq-300)).filter(b => b.innings===ball.innings)
    const chat = db.prepare('SELECT c.id,u.name,c.text,c.timestamp FROM chat c JOIN users u ON c.user=u.id ORDER BY c.id DESC LIMIT 60').all().reverse()
    const summary = db.prepare('SELECT payload FROM summaries ORDER BY innings DESC LIMIT 1').get()
    return { id: 'demo', name: 'India vs Australia', ball, card, recent, chat, next: nextPick(ball), leaderboard: board(), summary: summary && JSON.parse(String(summary.payload)) }
  }
  return {db, balls, tick, snapshot, board, fanPicks, get ball(){return ball}, get card(){return card}, updateLine, saveSummary}
}
export type Store = ReturnType<typeof createStore>

