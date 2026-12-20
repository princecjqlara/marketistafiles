import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { setTimeout as wait } from 'node:timers/promises'
import { storageRequest, uploadPrivate } from './storage.mjs'
import { videoSources } from './video-sources.mjs'

const bucket = await storageRequest('/storage/v1/bucket/marketista-files')
if (!bucket.ok || (await bucket.json()).public !== false) throw Error('Create the private marketista-files bucket first')
const root = '.stream-cache/cloud'
const cache = root + '/uploaded.json'
const saved = existsSync(cache) ? JSON.parse(readFileSync(cache,'utf8')) : {}
let count = 0

async function send(name, file) {
  const body = readFileSync(file)
  const hash = createHash('sha256').update(process.env.SUPABASE_URL).update(body).digest('hex')
  if (saved[name] === hash) return
  for (let attempt = 0; ; attempt++) {
    try {
      await uploadPrivate(name, body)
      saved[name] = hash
      if (++count % 20 === 0) console.log('Uploaded',count)
      if (count % 5 === 0) writeFileSync(cache, JSON.stringify(saved))
      return
    } catch (error) {
      if (attempt >= 5) throw error
      await wait(1000 * (2 ** attempt))
    }
  }
}

for (const sheet of ['Ad-Tracker.xlsx','Presenter-calculator.xlsx']) {
  await send(sheet,'Masterclass-v11/Course/'+sheet)
}
for (const i of videoSources().keys()) {
  const dir = root+'/'+i
  const deadline = Date.now()+15*60*1000
  while (!existsSync(dir+'/ready')) {
    if (Date.now()>deadline) throw Error('Missing encoded lesson '+i)
    await wait(2000)
  }
  const files = readdirSync(dir).filter(name=>/^(init\.mp4|\d+\.m4s)$/.test(name))
  const workers = Array.from({length:6},async()=>{
    while (files.length) {
      const file = files.pop()
      await send(i+'/'+file,dir+'/'+file)
    }
  })
  await Promise.all(workers)
  writeFileSync(cache,JSON.stringify(saved))
  console.log('Complete lesson',i+1)
}
console.log('All lessons uploaded')
