import { randomBytes } from 'node:crypto'
import { courseOperations } from './course-operations.mjs'
import {
  check, contacts, digest, emailAddress, jsonHandler, lessonPatch, nextChange,
  passwordHash, readPost, sessionId, userProfile, verifyPassword, writeCookie
} from './auth.mjs'

async function credentials(password, now) {
  const salt = randomBytes(16)
  const hash = await passwordHash(password, salt)
  return { salt: salt.toString('hex'), hash: hash.toString('hex'), nextChange: nextChange(now) }
}

async function verify(row, password) {
  await verifyPassword(row.hash && {
    hash: Buffer.from(row.hash, 'hex'), salt: Buffer.from(row.salt, 'hex')
  }, password)
  return row.hash
}

export function createCloudAuth({ env = process.env, transport = fetch, now = () => new Date() } = {}) {
  const endpoint = new URL('/rest/v1/rpc/marketista_account', env.SUPABASE_URL)
  if (endpoint.protocol !== 'https:' || !env.SUPABASE_SECRET_KEY) throw Error('Missing private Supabase configuration')
  const publicOrigin = env.PUBLIC_ORIGIN && new URL(env.PUBLIC_ORIGIN).origin
  const hosted = env.VERCEL === '1'

  async function rpc(op, args) {
    const response = await transport(endpoint, {
      method:'POST', redirect:'error', cache:'no-store', signal:AbortSignal.timeout(15000),
      headers: { apikey:env.SUPABASE_SECRET_KEY, 'content-type':'application/json' },
      body:JSON.stringify({op,args})
    })
    check(response.ok, 'Account service unavailable. Please retry.', 503)
    const row = await response.json()
    check(row.status !== 429, 'Too many attempts. Try again in 10 minutes.', 429)
    check(row.status !== 409, 'This email is already registered. Please log in.', 409)
    check(row.status !== 403, 'This action is unavailable for this account.', 403)
    check(row.status !== 404, 'Account not found.', 404)
    check(row.status !== 400, 'Invalid request.', 400)
    check(row.status !== 401, 'Sign in again.', 401)
    return row
  }

  function state(row) {
    const user = userProfile(row, now())
    const active = user && !user.needsChange
    return { user, lessons: active ? row.lessons : {}, lastLesson: active ? row.lastLesson : null }
  }

  async function lookup(req, cost = 0) {
    const session = sessionId(req)
    return session ? userProfile(await rpc('lookup', {session,cost}), now()) : null
  }

  async function route(req, res) {
    const path = req.url.split('?')[0]
    const session = sessionId(req)
    if (req.method === 'GET' && path === '/api/me') {
      return state(session ? await rpc('me', {session}) : {})
    }
    const secure = hosted || req.socket?.encrypted || publicOrigin?.startsWith('https://')
    const origin = publicOrigin || `${secure ? 'https' : 'http'}://${req.headers.host}`
    if (path.startsWith('/api/staff/') || path.startsWith('/api/community/')) {
      return courseOperations(req, origin, await lookup(req), (op,args) => rpc(op,{...args,session}))
    }
    const data = await readPost(req, origin)
    if (path === '/api/logout') {
      if (session) await rpc('logout', {session})
      writeCookie(res, '', secure)
      return state({})
    }
    if (path === '/api/lesson') {
      check(session, 'Sign in to continue.', 401)
      const patch = lessonPatch(data)
      return rpc('lesson', {session,...patch,playedAt:patch.playedAt ?? now().getTime()})
    }

    const token = randomBytes(32).toString('hex')
    const rotation = {session, newSession:digest(token)}
    let row
    if (path === '/api/password') {
      check(session, 'Sign in to continue.', 401)
      const current = await rpc('password_credentials', {session, buckets:['password:'+session]})
      check(current.hash, 'Sign in to continue.', 401)
      const verified = await verify(current, data.currentPassword)
      check(data.password !== data.currentPassword, 'Choose a different password.')
      row = await rpc('password', {...rotation,verified,...await credentials(data.password, now())})
    } else {
      check(path === '/api/signup' || path === '/api/login', 'Unknown endpoint.', 404)
      const email = emailAddress(data.email)
      const ip = (hosted && req.headers['x-vercel-forwarded-for']) || req.socket?.remoteAddress || 'unknown'
      const reset = 'email:'+digest(email)
      const current = await rpc('credentials', {email,buckets:['ip:'+digest(ip),reset]})
      if (path === '/api/signup') {
        row = await rpc('signup', {...rotation,email,reset,...contacts(data),...await credentials(data.password, now())})
      } else {
        const verified = await verify(current, data.password)
        row = await rpc('login', {...rotation,email,reset,verified})
      }
    }
    check(row.email, 'Sign in again.', 401)
    writeCookie(res, token, secure)
    return state(row)
  }
  return { handle:jsonHandler(route), lookup, close() {} }
}
