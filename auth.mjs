import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createLocalOperations } from './staff-local.mjs'
import { courseOperations } from './course-operations.mjs'
const sessionSeconds = 30 * 86400
const manila = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
})

export function nextChange(now) {
  const [year, month, day] = manila.format(now).split('-').map(Number)
  const due = day < 15 ? Date.UTC(year, month - 1, 15) : Date.UTC(year, month, 1)
  return new Date(due).toISOString().slice(0, 10)
}

class RequestError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

export function check(condition, message, status = 400) {
  if (!condition) throw new RequestError(status, message)
}

function text(value) {
  check(typeof value === 'string' && !/[\x00-\x1f\x7f]/.test(value), 'Invalid contact details.')
  return value.trim()
}

export function passwordHash(password, salt) {
  check(typeof password === 'string' && password.length >= 12 && password.length <= 128 && password.trim(),
    'Use a password of 12 to 128 characters.')
  return new Promise((resolve,reject) => {
    scrypt(password, salt, 32, { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 },
      (error, hash) => error ? reject(error) : resolve(hash))
  })
}

export async function verifyPassword(account, password) {
  const hash = await passwordHash(password, account?.salt ?? randomBytes(16))
  check(account && timingSafeEqual(account.hash, hash), 'Email or password is incorrect.', 401)
}

export function digest(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function sessionId(req) {
  const token = /(?:^|;\s*)course_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie)?.[1]
  return token ? digest(token) : ''
}

export function writeCookie(res, token, secure) {
  res.setHeader('Set-Cookie', `course_session=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${token ? sessionSeconds : 0}${secure ? '; Secure' : ''}`)
}

export function userProfile(row, now) {
  if (!row?.email) return null
  const { name, email, phone, nextChange } = row
  return { name, email, phone, role:row.role ?? 'student', nextChange, needsChange: manila.format(now) >= nextChange }
}

export function emailAddress(value) {
  const email = text(value).toLowerCase()
  check(email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email), 'Enter a valid email address.')
  return email
}

export function contacts(data) {
  const name = text(data.name)
  const phone = text(data.phone ?? '')
  check(name.length && name.length <= 100, 'Enter your name (up to 100 characters).')
  check(!phone || (phone.length <= 32 && /^\+?[0-9 ()-]+$/.test(phone) &&
    /^\d{7,15}$/.test(phone.replace(/\D/g, ''))), 'Enter a phone number with 7 to 15 digits.')
  return { name, phone }
}

export function lessonPatch(data) {
  const { id, saved, complete, seconds, note, playedAt } = data
  check(Number.isInteger(id) && id >= 0 && id < 12, 'Invalid lesson.')
  check([saved, complete, seconds, note].some(value => value !== undefined), 'No lesson changes.')
  check([saved, complete].every(value => value === undefined || typeof value === 'boolean'), 'Invalid lesson status.')
  check(seconds === undefined || (Number.isFinite(seconds) && seconds >= 0 && seconds <= 86400), 'Invalid playback position.')
  check(playedAt === undefined || (Number.isSafeInteger(playedAt) && playedAt >= 0), 'Invalid playback timestamp.')
  check(note === undefined || (typeof note === 'string' && note.length <= 4000 && !note.includes('\0')),
    'Notes can contain up to 4,000 characters.')
  return { id, saved, complete, seconds, note, playedAt }
}

export async function readPost(req, origin) {
  check(req.method === 'POST', 'Unknown endpoint.', 404)
  check((!req.headers.origin || req.headers.origin === origin) &&
    (!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin'), 'Request origin rejected.', 403)
  check(/^application\/json(?:;|$)/i.test(req.headers['content-type']), 'Send JSON data.', 415)
  const chunks = []
  let size = 0
  // A hosting adapter may have parsed the JSON before invoking the handler.
  const body = req.body === undefined ? req : [
    Buffer.isBuffer(req.body) ? req.body : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body))
  ]
  for await (const chunk of body) {
    size += chunk.length
    check(size <= 32768, 'Request too large.', 413)
    chunks.push(chunk)
  }
  let data
  try {
    data = JSON.parse(Buffer.concat(chunks).toString())
  } catch {
    throw new RequestError(400, 'Invalid JSON.')
  }
  check(data && typeof data === 'object' && !Array.isArray(data), 'Expected a JSON object.')
  return data
}

export function jsonHandler(route) {
  return async function handle(req, res) {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-store')
    try {
      res.end(JSON.stringify(await route(req, res)))
    } catch (error) {
      const known = error instanceof RequestError
      if (!known) console.error('Account request failed', error.code ?? error.name)
      res.statusCode = known ? error.status : 500
      res.end(JSON.stringify({ error: known ? error.message : 'Unable to complete your request.' }))
    }
  }
}

export function createAuth(dbPath, now = () => new Date()) {
  const publicOrigin = process.env.PUBLIC_ORIGIN && new URL(process.env.PUBLIC_ORIGIN).origin
  const db = new DatabaseSync(dbPath)
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL, phone TEXT NOT NULL,
      salt BLOB NOT NULL, hash BLOB NOT NULL, nextChange TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      digest TEXT PRIMARY KEY, userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS lessons (
      userId INTEGER NOT NULL REFERENCES users ON DELETE CASCADE, id INTEGER NOT NULL,
      saved INTEGER NOT NULL, complete INTEGER NOT NULL, seconds REAL NOT NULL, note TEXT NOT NULL,
      PRIMARY KEY(userId, id)
    );
    CREATE TABLE IF NOT EXISTS playback (
      userId INTEGER PRIMARY KEY REFERENCES users ON DELETE CASCADE,
      lessonId INTEGER NOT NULL, sessionDigest TEXT NOT NULL, playedAt INTEGER NOT NULL
    );
  `)
  const localOperation = createLocalOperations(db)
  const bySession = db.prepare(`SELECT users.*, sessions.digest FROM users JOIN sessions ON users.id = sessions.userId
    WHERE sessions.digest = ? AND sessions.expires > ?`)
  const byEmail = db.prepare('SELECT * FROM users WHERE email = ?')
  const allLessons = db.prepare('SELECT id, saved, complete, seconds, note FROM lessons WHERE userId = ? ORDER BY rowid')
  const playback = db.prepare('SELECT lessonId FROM playback WHERE userId = ?')
  // Compare client timestamps only within one session. Other devices may run on different clocks.
  const writePlayback = db.prepare(`
    INSERT INTO playback (userId, lessonId, sessionDigest, playedAt) VALUES (?, ?, ?, ?)
    ON CONFLICT(userId) DO UPDATE SET
      lessonId=excluded.lessonId, sessionDigest=excluded.sessionDigest, playedAt=excluded.playedAt
    WHERE playback.sessionDigest != excluded.sessionDigest OR playback.playedAt <= excluded.playedAt`)
  const writeLesson = db.prepare(`
    INSERT INTO lessons (userId, id, saved, complete, seconds, note,completedAt)
    VALUES (?, ?, coalesce($saved,0), coalesce($complete,0), coalesce($seconds,0), coalesce($note,''),CASE WHEN $complete=1 THEN $now END)
    ON CONFLICT(userId, id) DO UPDATE SET
      saved=coalesce($saved,saved), complete=coalesce($complete,complete),
      seconds=coalesce($seconds,seconds), note=coalesce($note,note),
      completedAt=CASE WHEN $complete=0 THEN NULL WHEN $complete=1 AND lessons.complete=0 THEN $now ELSE lessons.completedAt END`)

  function account(req) {
    return bySession.get(sessionId(req), now().getTime())
  }

  function profile(row) {
    return userProfile(row, now())
  }

  function state(row) {
    const user = profile(row)
    const lessons = {}
    let lastLesson = null
    if (user && !user.needsChange) {
      for (const { id, saved, complete, seconds, note } of allLessons.all(row.id)) {
        lessons[id] = { saved: Boolean(saved), complete: Boolean(complete), seconds, note }
        // Older databases only retain positions. Prefer their newest unfinished row as a fallback.
        if (!complete && Number(seconds) > 0) lastLesson = id
      }
      lastLesson = playback.get(row.id)?.lessonId ?? lastLesson
    }
    return { user, lessons, lastLesson }
  }

  function setSession(req, res, row) {
    const token = row ? randomBytes(32).toString('hex') : ''
    const time = now().getTime()
    db.prepare('DELETE FROM sessions WHERE digest = ? OR expires <= ?').run(sessionId(req), time)
    if (row) {
      db.prepare('INSERT INTO sessions VALUES (?, ?, ?)').run(digest(token), row.id, time + sessionSeconds * 1000)
      db.prepare('UPDATE users SET lastActiveAt=? WHERE id=?').run(new Date(time).toISOString(),row.id)
    }
    const secure = req.socket.encrypted || publicOrigin?.startsWith('https://')
    writeCookie(res, token, secure)
    return state(row)
  }

  function saveLesson(row, data) {
    check(!profile(row).needsChange, 'Change your password to continue.', 403)
    const { id, saved, complete, seconds, note, playedAt } = lessonPatch(data)
    const values = {
      saved: saved === undefined ? null : Number(saved),
      complete: complete === undefined ? null : Number(complete),
      seconds: seconds ?? null, note: note ?? null, now:now().toISOString()
    }
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = seconds === undefined ? {changes:1} : writePlayback.run(row.id, id, row.digest, playedAt ?? now().getTime())
      if (!result.changes) {
        values.seconds = null
        values.complete = null
      }
      if (result.changes || saved !== undefined || note !== undefined) writeLesson.run(values, row.id, id)
      db.prepare('UPDATE users SET lastActiveAt=? WHERE id=?').run(values.now,row.id)
      db.exec('COMMIT')
      return result.changes ? { ok: true } : { ok: true, stale: true }
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  // Limit credential requests before running expensive password hashes.
  const attempts = new Map()
  function throttle(key, limit) {
    const time = now().getTime()
    for (const [id, bucket] of attempts) {
      if (bucket.end > time) break
      attempts.delete(id)
    }
    const bucket = attempts.get(key) ?? { count: 0, end: time + 10 * 60000 }
    check(++bucket.count <= limit, 'Too many attempts. Try again in 10 minutes.', 429)
    attempts.set(key, bucket)
  }

  async function route(req, res) {
    const path = req.url.split('?')[0]
    if (req.method === 'GET' && path === '/api/me') return state(account(req))
    const origin = publicOrigin || `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`
    if (path.startsWith('/api/staff/') || path.startsWith('/api/community/')) {
      return courseOperations(req, origin, profile(account(req)), (op,args) => localOperation(op,args,() => account(req),now()))
    }
    const data = await readPost(req, origin)
    if (path === '/api/logout') return setSession(req, res, null)
    if (path === '/api/lesson' || path === '/api/password') {
      const row = account(req)
      check(row, 'Sign in to continue.', 401)
      if (path === '/api/lesson') return saveLesson(row, data)
      throttle('password:' + row.id, 10)
      await verifyPassword(row, data.currentPassword)
      check(data.password !== data.currentPassword, 'Choose a different password.')
      const salt = randomBytes(16)
      const hash = await passwordHash(data.password, salt)
      check(account(req)?.id === row.id, 'Sign in again.', 401)
      db.exec('BEGIN IMMEDIATE')
      try {
        db.prepare('UPDATE users SET salt=?, hash=?, nextChange=? WHERE id=?').run(salt, hash, nextChange(now()), row.id)
        db.prepare('DELETE FROM sessions WHERE userId=?').run(row.id)
        db.exec('COMMIT')
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      }
      return setSession(req, res, byEmail.get(row.email))
    }

    check(path === '/api/signup' || path === '/api/login', 'Unknown endpoint.', 404)
    throttle('ip:' + req.socket.remoteAddress, 60)
    const email = emailAddress(data.email)
    throttle('email:' + email, 10)
    if (path === '/api/signup') {
      const { name, phone } = contacts(data)
      const salt = randomBytes(16)
      const hash = await passwordHash(data.password, salt)
      const result = db.prepare(`INSERT INTO users (name,email,phone,salt,hash,nextChange,createdAt)
        VALUES (?,?,?,?,?,?,?) ON CONFLICT(email) DO NOTHING`).run(name, email, phone, salt, hash, nextChange(now()),now().toISOString())
      check(result.changes, 'This email is already registered. Please log in.', 409)
    } else {
      const row = byEmail.get(email)
      await verifyPassword(row, data.password)
      // A concurrent password change invalidates the credential we just verified.
      const latest = byEmail.get(email)
      check(row.hash instanceof Uint8Array && latest?.hash instanceof Uint8Array &&
        timingSafeEqual(row.hash, latest.hash), 'Sign in again.', 401)
    }
    attempts.delete('email:' + email)
    return setSession(req, res, byEmail.get(email))
  }

  return { handle: jsonHandler(route), lookup: req => profile(account(req)), close: () => db.close() }
}
