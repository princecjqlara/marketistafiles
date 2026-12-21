import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAuth } from './auth.mjs'

const signup = { name: ' Mia ', email: 'Mia@Example.org', phone: '+63 912 345 6789', password: 'unusual test phrase' }

async function fixture(t, path = ':memory:') {
  let time = '2026-12-14T15:59:59Z'
  const auth = createAuth(path, () => new Date(time))
  const server = createServer(auth.handle)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
    auth.close()
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const base = 'http://127.0.0.1:' + address.port
  async function call(path, body, cookie = '', status = 200, headers = {}) {
    const response = await fetch(base + '/api/' + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { origin: process.env.PUBLIC_ORIGIN || base, 'content-type': 'application/json', cookie, ...headers },
      body: JSON.stringify(body)
    })
    const json = await response.json()
    assert.equal(response.status, status, JSON.stringify(json))
    assert.equal(response.headers.get('cache-control'), 'no-store')
    if (status >= 400) assert.equal(typeof json.error, 'string')
    const setCookie = response.headers.get('set-cookie')
    if (setCookie) assert.match(setCookie, /HttpOnly; SameSite=Lax/)
    return { ...json, cookie: setCookie?.split(';')[0] }
  }
  return { call, at(date) { time = date }, lookup: cookie => auth.lookup({ headers: { cookie } }) }
}

test('signup, case-insensitive login, session revocation and private partial lesson updates', async t => {
  const { call, lookup } = await fixture(t)
  assert.equal((await call('me')).user, null)
  await call('lesson', { id: 0, saved: true }, '', 401)
  const { cookie, user } = await call('signup', signup)
  assert.deepEqual(user, { name: 'Mia', email: 'mia@example.org', phone: signup.phone, role:'student', needsChange: false, nextChange: '2026-12-15' })
  assert.deepEqual(lookup(cookie), user)
  await call('signup', { ...signup, email: user.email }, '', 409)
  await call('lesson', { id: 0, note: '₱100\nStart', seconds: 30.1, saved: true }, cookie)
  await call('lesson', { id: 0, complete: true, saved: false }, cookie)
  await call('lesson', { id: 11, saved: true }, cookie)
  const other = await call('signup', { name: 'Leo', email: 'leo@example.org', password: signup.password })
  assert.deepEqual(other.lessons, {})
  assert.equal(other.lastLesson, null)
  assert.equal(other.user.phone, '')
  assert.equal((await call('logout', {}, cookie)).lastLesson, null)
  assert.equal(lookup(cookie), null)
  await call('login', { email: user.email, password: 'this is wrong' }, '', 401)
  const result = await call('login', { email: user.email, password: signup.password })
  assert.equal(result.lastLesson, 0)
  assert.deepEqual(result.lessons, {
    0: { note: '₱100\nStart', seconds: 30.1, complete: true, saved: false },
    11: { note: '', seconds: 0, complete: false, saved: true }
  })
})

test('playback time selects the resume lesson, including rewinds, lesson zero and completion', async t => {
  const { call } = await fixture(t)
  const { cookie, lastLesson } = await call('signup', signup)
  assert.equal(lastLesson, null)
  const save = body => call('lesson', body, cookie)
  const me = () => call('me', undefined, cookie)
  await save({ id: 2, saved: true })
  assert.equal((await me()).lastLesson, null)
  await save({ id: 6, seconds: 97.7, playedAt: 10 })
  await save({ id: 6, seconds: 4, playedAt: 20 })
  const stale = await save({ id: 6, seconds: 102, note: 'Keep this note', playedAt: 15 })
  assert.equal(stale.stale, true)
  await save({ id: 10, note: 'Next', complete: true })
  const rewound = await me()
  assert.equal(rewound.lastLesson, 6)
  assert.equal(rewound.lessons[6].seconds, 4)
  assert.equal(rewound.lessons[6].note, 'Keep this note')
  await save({ id: 0, seconds: 0, complete: true, playedAt: 30 })
  await save({ id: 0, seconds: 236, playedAt: 29 })
  await save({ id: 6, seconds: 50, playedAt: 21 })
  const ended = await me()
  assert.equal(ended.lastLesson, 0)
  assert.equal(ended.lessons[0].seconds, 0)
  assert.equal(ended.lessons[0].complete, true)
  const otherDevice = await call('login', signup)
  await call('lesson', { id: 3, seconds: 12, playedAt: 5 }, otherDevice.cookie)
  assert.equal((await me()).lastLesson, 3)
})

test('an existing classroom database retains prior positions and notes on upgrade and restart', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'marketista-files-resume-'))
  const path = join(dir, 'test.sqlite')
  try {
    const first = await fixture(t, path)
    const { cookie } = await first.call('signup', signup)
    await first.call('lesson', { id: 4, note: 'Keep me', seconds: 14 }, cookie)
    const db = new DatabaseSync(path)
    db.exec('DROP TABLE IF EXISTS playback')
    db.close()
    const upgraded = await fixture(t, path)
    const state = await upgraded.call('me', undefined, cookie)
    assert.equal(state.lastLesson, 4)
    assert.equal(state.lessons[4].note, 'Keep me')
    assert.equal(state.lessons[4].seconds, 14)
    await upgraded.call('lesson', { id: 9, seconds: 31 }, cookie)
    const reopened = await fixture(t, path)
    assert.equal((await reopened.call('login', signup)).lastLesson, 9)
  } finally {
    t.after(() => rmSync(dir, { recursive: true }))
  }
})

test('Manila 15th and 1st rollover locks active and new sessions, password change revokes all old sessions', async t => {
  const { call, at, lookup } = await fixture(t)
  const { cookie } = await call('signup', signup)
  await call('lesson', { id: 7, saved: true, seconds: 25 }, cookie)
  at('2026-12-14T16:00:00Z')
  assert.equal(lookup(cookie).needsChange, true)
  assert.deepEqual((await call('me', undefined, cookie)).lessons, {})
  await call('lesson', { id: 7, saved: false }, cookie, 403)
  const another = await call('login', signup)
  assert.equal(another.user.needsChange, true)
  assert.equal(another.lastLesson, null)
  const password = 'updated sample phrase'
  await call('password', { currentPassword: 'bad test password', password }, cookie, 401)
  await call('password', { currentPassword: signup.password, password: signup.password }, cookie, 400)
  const changed = await call('password', { currentPassword: signup.password, password }, cookie)
  assert.equal(lookup(cookie), null)
  assert.equal(lookup(another.cookie), null)
  assert.equal(changed.user.needsChange, false)
  assert.equal(changed.user.nextChange, '2027-01-01')
  assert.equal(changed.lessons[7].saved, true)
  assert.equal(changed.lastLesson, 7)
  await call('login', signup, '', 401)
  at('2026-12-31T15:59:59Z')
  assert.equal(lookup(changed.cookie).needsChange, false)
  at('2026-12-31T16:00:00Z')
  assert.equal(lookup(changed.cookie).needsChange, true)
  const fresh = await call('signup', { ...signup, email: 'new@example.org' })
  assert.equal(fresh.user.nextChange, '2027-01-15')
  at('2027-02-01T00:00:00Z')
  assert.equal(lookup(fresh.cookie), null)
})

test('rejects cross-site writes, invalid contacts, malformed lesson values and excessive attempts', async t => {
  const { call, at } = await fixture(t)
  await call('signup', signup, '', 403, { origin: 'https://example.org' })
  await call('signup', signup, '', 415, { 'content-type': 'text/plain' })
  await call('signup', { ...signup, phone: 'hello' }, '', 400)
  await call('signup', { ...signup, email: 'invalid' }, '', 400)
  await call('signup', { ...signup, password: 'too short' }, '', 400)
  const { cookie } = await call('signup', signup)
  for (const invalid of [{ id: 12 }, { saved: 1 }, { seconds: -10 }, { seconds: 1, playedAt: -5 }, { note: 'n'.repeat(4001) }, { complete: null }]) {
    await call('lesson', { id: 0, saved: true, ...invalid }, cookie, 400)
  }
  await call('lesson', { id: 0, note: 'n'.repeat(33000) }, cookie, 413)
  assert.deepEqual((await call('me', undefined, cookie)).lessons, {})
  for (let i = 0; i < 10; i++) await call('login', { ...signup, password: '' }, '', 400)
  await call('login', signup, '', 429)
  at('2026-12-14T16:10:00Z')
  await call('login', signup)
})
