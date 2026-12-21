import { scrypt, timingSafeEqual, randomBytes, createHash } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { RequestHandler } from 'express'
import type { User } from '../shared/cricket.ts'

const digest = (s: string) => createHash('sha256').update(s).digest('hex')
function derive(password: string, salt: string) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 ** 2 },
      (error, key) => error ? reject(error) : resolve(key))
  })
}
async function hash(password: string) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await derive(password,salt)).toString('hex')
}
export function limiter(limit: number, ms: number, byUser = true): RequestHandler {
  const hits = new Map<string, number[]>()
  let sweep = 0
  return (req,res,next) => {
    const now = Date.now()
    if (now >= sweep) {
      for (const [key,times] of hits) if (times.at(-1)! <= now - ms) hits.delete(key)
      sweep = now + ms
    }
    const key = byUser ? String(res.locals.user.id) : String(req.ip)
    const times = (hits.get(key) ?? []).filter(t=>t > now - ms)
    if (times.length >= limit) {
      res.set('Retry-After',String(Math.ceil((times[0]+ms-now)/1000))).status(429).json({error:'Too many requests. Please wait a moment.'})
      return
    }
    hits.set(key, [...times,now])
    next()
  }
}
export async function auth(db: DatabaseSync) {
  const admin = process.env.ADMIN_EMAIL?.toLowerCase().trim()
  const secret = process.env.ADMIN_PASSWORD
  if (admin && secret) {
    if (secret.length < 12) throw Error('Use 12+ characters for ADMIN_PASSWORD')
    const existing = db.prepare('SELECT role FROM users WHERE email=?').get(admin)
    if (existing && existing.role !== 'admin') throw Error('Admin email already in use by a fan')
    if (!existing) db.prepare("INSERT INTO users(email,name,password,role) VALUES (?,'Admin',?,'admin')").run(admin, await hash(secret))
  }
  const authenticate: RequestHandler = (req,res,next) => {
    const token = req.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/i)?.[1]
    const user = token && db.prepare(`SELECT u.id,u.name,u.role FROM users u JOIN sessions s ON u.id=s.user
      WHERE s.digest=? AND s.expires>?`).get(digest(token),Date.now())
    if (!user) return void res.status(401).json({error:'Sign in to continue.'})
    res.locals.user = user
    next()
  }
  const enter = (signup: boolean): RequestHandler => async (req,res) => {
    const body = req.body || {}
    const email = typeof body.email === 'string' && body.email.toLowerCase().trim()
    const name = typeof body.name === 'string' && body.name.trim()
    const password = body.password
    if (!email || email.length>254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password!=='string' || password.length<8 || password.length>256 ||
        (signup && (!name || name.length>40))) {
      return void res.status(400).json({error:'Use a valid email, a password of 8–256 characters and a name of up to 40 characters when joining.'})
    }
    if (signup) {
      const result = db.prepare('INSERT OR IGNORE INTO users(email,name,password) VALUES (?,?,?)').run(email,name,await hash(password))
      if (!result.changes) return void res.status(409).json({error:'Email already in use. Try signing in.'})
    }
    const row = db.prepare('SELECT id,name,role,password FROM users WHERE email=?').get(email)
    if (!signup) {
      const [salt, stored] = String(row?.password ?? 'missing:').split(':')
      const key = await derive(password,salt)
      if (!row || !timingSafeEqual(Buffer.from(stored,'hex'),key)) return void res.status(401).json({error:'Incorrect email or password.'})
    }
    const token = randomBytes(32).toString('hex')
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now())
    db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(digest(token),row!.id,Date.now()+7*86400000)
    const {id,role,name: display} = row!
    res.json({token,user:{id,role,name:display} as User})
  }
  const logout: RequestHandler = (req,res) => {
    db.prepare('DELETE FROM sessions WHERE digest=?').run(digest(req.get('Authorization')!.slice(7)))
    res.sendStatus(204)
  }
  return {authenticate, enter, logout}
}
