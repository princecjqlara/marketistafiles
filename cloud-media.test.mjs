import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createDecipheriv } from 'node:crypto'
import { createStream } from './cloud-media.mjs'
import { lifetime } from './playlist.mjs'

test('protected playback works across instances without exposing a reusable download',async()=>{
  let time = Date.now()
  const profile = { needsChange:false }
  const charges = []
  const auth = {lookup:async(req,cost)=>{charges.push(cost);return profile}}
  const data = Buffer.from('private course clip')
  const read = async key => {
    assert.equal(key,'0/1.m4s')
    return data
  }
  const instance = () => createStream([[4,3.5]],auth,'sample for test only',read,()=>time)
  const cookie = 'course_session='+'a'.repeat(64)
  async function call(url, headers={cookie}) {
    const res = {
      code:200, data:null, setHeader(){}, writeHead(code){this.code=code;return this},
      end(body){this.data=body}
    }
    await instance()({headers},res,url)
    return res
  }
  const start = '/watch/0/stream.m3u8'
  assert.equal((await call(start,{cookie:''})).code,401)
  assert.equal((await call(start,{cookie,'sec-fetch-mode':'navigate'})).code,403)
  const manifest = await call(start)
  const keyPath = manifest.data.match(/URI="([^"]+\/key)"/)[1]
  const partPath = manifest.data.split('\n').find(x=>x.endsWith('/1.m4s'))
  const key = (await call(keyPath)).data
  const part = (await call(partPath)).data
  assert.deepEqual(charges,[0,0,3.5])
  assert.notDeepEqual(part,data)
  const iv = Buffer.alloc(16)
  iv.writeUInt32BE(1,12)
  const decrypt = createDecipheriv('aes-128-cbc',key,iv)
  assert.deepEqual(Buffer.concat([decrypt.update(part),decrypt.final()]),data)
  assert.equal((await call(partPath,{cookie:'course_session='+'b'.repeat(64)})).code,403)
  assert.equal((await call(keyPath.replace('/watch/00','/watch/01'))).code,403)
  profile.needsChange = true
  assert.equal((await call(partPath)).code,403)
  profile.needsChange = false
  time += lifetime
  assert.equal((await call(partPath)).code,403)
  assert.equal((await call(keyPath)).code,403)
})
