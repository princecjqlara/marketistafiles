import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createAuth } from './auth.mjs'

test('existing learners and completed lessons retain their history through schema upgrades', () => {
  const dir = mkdtempSync(join(tmpdir(),'course-history-'))
  const file = join(dir,'old.sqlite')
  try {
    const old = new DatabaseSync(file)
    old.exec(`CREATE TABLE users(id INTEGER PRIMARY KEY,name TEXT,email TEXT UNIQUE,phone TEXT,salt BLOB,hash BLOB,nextChange TEXT);
      CREATE TABLE lessons(userId INTEGER,id INTEGER,saved INTEGER,complete INTEGER,seconds REAL,note TEXT,PRIMARY KEY(userId,id));
      INSERT INTO users VALUES(1,'Mia','mia@example.org','',x'01',x'02','2099-01-01');
      INSERT INTO lessons VALUES(1,2,1,1,0,'existing private note');`)
    old.close()
    for (let start = 0; start < 2; start++) createAuth(file).close()
    const upgraded = new DatabaseSync(file)
    try {
      assert.deepEqual({...upgraded.prepare('SELECT role,createdAt,lastActiveAt FROM users').get()},
        {role:'student',createdAt:null,lastActiveAt:null})
      assert.deepEqual({...upgraded.prepare('SELECT complete,saved,note,completedAt FROM lessons').get()},
        {complete:1,saved:1,note:'existing private note',completedAt:null})
    } finally { upgraded.close() }
  } finally { rmSync(dir,{recursive:true}) }
})

test('staff roles, first-use rotation, session revocation, learner reporting and real feedback', async t => {
  const dir = mkdtempSync(join(tmpdir(),'course-staff-'))
  const file = join(dir,'classroom.sqlite')
  const now = new Date('2026-12-18T03:00:00Z')
  const auth = createAuth(file,() => now)
  const server = createServer(auth.handle)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  const base = 'http://127.0.0.1:'+server.address().port
  t.after(async () => {
    await new Promise(resolve => server.close(resolve))
    auth.close()
    rmSync(dir,{recursive:true})
  })
  async function call(path,data,cookie='',status=200) {
    const response = await fetch(base+'/api/'+path,{method:'POST',
      headers:{origin:base,'content-type':'application/json',cookie},body:JSON.stringify(data)})
    const body = await response.json()
    assert.equal(response.status,status,JSON.stringify(body))
    return {...body,cookie:response.headers.get('set-cookie')?.split(';')[0]}
  }

  const password = 'local test password'
  const owner = await call('signup',{name:'Owner',email:'owner@example.org',role:'admin',password})
  assert.equal(owner.user.role,'student')
  await call('staff/users',{},owner.cookie,403)
  const db = new DatabaseSync(file)
  db.prepare("UPDATE users SET role='admin' WHERE email=?").run('owner@example.org')
  db.close()
  const provision = await call('staff/create',{name:'Assistant',email:'assistant@example.org',role:'subadmin'},owner.cookie)
  const assistant = await call('login',{email:'assistant@example.org',password:provision.temporaryPassword})
  assert.equal(assistant.user.needsChange,true)
  await call('staff/create',{name:'Too early',email:'early@example.org'},assistant.cookie,403)
  const staff = await call('password',{currentPassword:provision.temporaryPassword,password},assistant.cookie)
  await call('staff/create',{name:'Invalid',email:'invalid@example.org',role:'subadmin'},staff.cookie,403)
  await call('staff/users',{},staff.cookie,403)
  const created = await call('staff/create',{name:'Learner',email:'learner@example.org'},staff.cookie)
  const first = await call('login',{email:'learner@example.org',password:created.temporaryPassword})
  const learner = await call('password',{currentPassword:created.temporaryPassword,password},first.cookie)
  await call('lesson',{id:1,seconds:29,note:'private lesson note'},learner.cookie)
  await call('lesson',{id:1,complete:true},learner.cookie)
  await call('community/comment',{lesson:12,text:'Helpful chapter.'},learner.cookie)
  for (const reaction of ['like','love']) await call('community/react',{lesson:12,reaction},learner.cookie)
  for (const stars of [3,5]) await call('community/review',{lesson:12,stars,text:'Good example.'},learner.cookie)
  await call('community/activity',{lesson:12,chapter:7,position:1196,ended:true},learner.cookie)
  const feed = await call('community/feed',{lesson:12},learner.cookie)
  assert.equal(feed.comments[0].name,'Learner')
  assert.deepEqual(feed.reactions,{like:0,love:1,wow:0})
  assert.equal(feed.myReaction,'love')
  assert.equal(feed.reviews.length,1)
  assert.equal(feed.myReview.stars,5)
  await call('community/react',{lesson:12,reaction:null},learner.cookie)
  assert.equal((await call('community/feed',{lesson:12},learner.cookie)).reactions.love,0)
  const listing = await call('staff/users',{search:'learner'},owner.cookie)
  assert.equal(listing.total,1)
  assert.deepEqual([listing.users[0].comments,listing.users[0].reactions,listing.users[0].reviews],[1,0,1])
  assert.equal(listing.users[0].lastLesson,1)
  assert.equal(listing.users[0].lessons[1].completedAt,now.toISOString())
  assert.equal(listing.users[0].tutorial.finishedAt,now.toISOString())
  assert.doesNotMatch(JSON.stringify(listing),/private lesson note|temporaryPassword|"hash"|"salt"/)
  await call('staff/reset',{email:'owner@example.org'},owner.cookie,403)
  await call('staff/reset',{email:'learner@example.org'},staff.cookie,403)
  const reset = await call('staff/reset',{email:'learner@example.org'},owner.cookie)
  await call('community/feed',{lesson:1},learner.cookie,401)
  assert.equal((await call('login',{email:'learner@example.org',password:reset.temporaryPassword})).user.needsChange,true)
})
