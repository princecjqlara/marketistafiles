import { test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { classroom } from './server.mjs'
import { exportContacts } from './contacts.mjs'

test('course catalogue, streaming, password enforcement, private downloads and contact export', async t => {
  const dir = mkdtempSync(join(tmpdir(),'marketista-files-test-'))
  let now = new Date('2026-12-14T15:30:00Z')
  // Keep the tests runnable on a clean checkout without private course assets.
  const worksheet = '/resources/Ad-Tracker.xlsx'
  writeFileSync(join(dir,'sample.xlsx'), 'private worksheet')
  writeFileSync(join(dir,'0.m4s'), 'private video fragment')
  const media = Array.from({length:13},()=>({dir,durations:[4]}))
  const sheets = new Map([[worksheet,join(dir,'sample.xlsx')]])
  const server = classroom(join(dir,'classroom.sqlite'), () => now, media, sheets)
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(async () => {
    server.close()
    await once(server,'close')
    rmSync(dir,{recursive:true})
  })
  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const url = 'http://127.0.0.1:' + address.port
  const get = (path, headers={}) => fetch(url + path,{headers})
  const lessons = await (await get('/lessons.json')).json()
  assert.equal(lessons.length,12)
  for (const lesson of lessons) {
    assert.equal(lesson.steps.length,3)
    assert.ok(lesson.chart?.rows.length >= 2 || lesson.flow?.length === 3)
    assert.ok(lesson.summary && lesson.action && lesson.duration > 0)
    assert.equal(lesson.hook.length,2)
  }
  for (const path of ['/auth.mjs','/data/classroom.sqlite','/.stream-cache/0/0.m4s','/Masterclass-v11/Motion-Cut/00-Facebook-Ads-Masterclass.mp4','/video/12'])
    assert.equal((await get(path)).status,404)
  assert.equal((await get(worksheet)).status,401)
  assert.equal((await get('/resources/tutorial')).status,401)
  const account = await fetch(url + '/api/signup', {
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({name:'=1+2',email:'demo@example.org',phone:'+63 900 000 0000',password:'a private test string'})
  })
  const cookie = account.headers.get('set-cookie').split(';')[0]
  assert.equal((await get('/screenstutorial/PH-Guide/Facebook-Ads-Taglish.mp4',{cookie})).status,404)
  assert.equal((await get('/watch/12/stream.m3u8',{cookie,'sec-fetch-site':'cross-site'})).status,403)
  const chapters = await (await get('/resources/tutorial',{cookie})).json()
  assert.deepEqual(chapters.map(chapter => chapter.seconds), [0,114,441,514,825,891,967,1063])
  for (const chapter of chapters) {
    assert.ok(chapter.title)
    assert.deepEqual(Object.keys(chapter).sort(), ['seconds','title'])
  }
  const second = await fetch(url + '/api/login', {
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({email:'demo@example.org',password:'a private test string'})
  })
  const otherCookie = second.headers.get('set-cookie').split(';')[0]
  let keyPath, partPath
  for (let i=0;i<media.length;i++) {
    assert.equal((await get('/video/'+i,{cookie})).status,404)
    const manifest = '/watch/'+i+'/stream.m3u8'
    assert.equal((await get(manifest)).status,401)
    const result = await get(manifest,{cookie})
    assert.equal(result.status,200)
    assert.match(result.headers.get('cache-control'),/no-store/)
    const playlist = await result.text()
    assert.match(playlist,/#EXT-X-KEY:METHOD=AES-128/)
    keyPath = playlist.match(/URI="([^"]+\/key)"/)[1]
    partPath = playlist.split('\n').find(line=>line.endsWith('.m4s'))
    for (const path of [keyPath,partPath]) {
      assert.equal((await get(path)).status,401)
      assert.equal((await get(path,{cookie:otherCookie})).status,403)
    }
    assert.equal((await (await get(keyPath,{cookie})).arrayBuffer()).byteLength,16)
  }
  const part = await get(partPath,{cookie})
  assert.equal(part.status,200)
  const encrypted = Buffer.from(await part.arrayBuffer())
  assert.ok(encrypted.length > 16 && encrypted.length % 16 === 0)
  assert.notEqual(encrypted.toString('ascii',4,8),'styp')
  now = new Date('2026-12-14T15:59:59.500Z')
  assert.equal((await get(keyPath,{cookie})).status,403)
  assert.equal((await get(partPath,{cookie})).status,403)
  const renewed = await (await get('/watch/1/stream.m3u8',{cookie})).text()
  keyPath = renewed.match(/URI="([^"]+\/key)"/)[1]
  partPath = renewed.split('\n').find(line=>line.endsWith('.m4s'))
  assert.equal((await get(keyPath,{cookie})).status,200)
  const signout = await fetch(url+'/api/logout',{method:'POST',headers:{'content-type':'application/json',cookie:otherCookie},body:'{}'})
  assert.equal(signout.status,200)
  assert.equal((await get('/watch/0/stream.m3u8',{cookie:otherCookie})).status,401)
  assert.equal((await get(worksheet,{cookie})).status,200)
  const csv = readFileSync(exportContacts(dir),'utf8')
  assert.equal(csv.trim(),`Name,Email,Phone\r\n"'=1+2","demo@example.org","'+63 900 000 0000"`)
  now = new Date('2026-12-14T16:00:00Z')
  assert.equal((await get('/watch/1/stream.m3u8',{cookie})).status,403)
  assert.equal((await get(keyPath,{cookie})).status,403)
  assert.equal((await get(partPath,{cookie})).status,403)
  assert.equal((await get(worksheet,{cookie})).status,403)
  assert.equal((await get('/resources/tutorial',{cookie})).status,403)
})
