import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createCipheriv, createHash, randomBytes } from 'node:crypto'
import { pipeline } from 'node:stream'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const root = import.meta.dirname
const source = join(root, 'Masterclass-v11', 'Motion-Cut')
const cache = join(root, '.stream-cache')
const ffmpeg = process.env.FFMPEG || 'ffmpeg'

// Prepare once at server startup. No original or cache path is served as a static file.
export function prepareMedia() {
  const files = readdirSync(source).filter(name => /^\d\d-.*\.mp4$/.test(name)).sort()
  if (files.length !== 12 || files.some((name,i) => parseInt(name,10) !== i)) {
    throw Error('Check the numbered videos in Masterclass-v11/Motion-Cut.')
  }
  return files.map((name,id) => {
    const input = join(source,name)
    const dir = join(cache,String(id))
    const marker = join(dir,'source.json')
    const playlist = join(dir,'stream.m3u8')
    const { size, mtimeMs } = statSync(input)
    const stamp = JSON.stringify({name,size,mtimeMs})
    if (!existsSync(marker) || readFileSync(marker,'utf8') !== stamp || !existsSync(playlist)) {
      mkdirSync(dir,{recursive:true,mode:0o700})
      console.log('Preparing stream',name)
      execFileSync(ffmpeg,[
        '-nostdin','-loglevel','error','-y','-i',input,'-map','0:v:0','-map','0:a:0',
        '-c','copy','-f','hls','-hls_time','4','-hls_playlist_type','vod','-hls_segment_type','fmp4',
        '-hls_segment_filename','%d.m4s','stream.m3u8'
      ],{cwd:dir, windowsHide:true})
      writeFileSync(marker,stamp)
    }
    const text = readFileSync(playlist,'utf8')
    const durations = Array.from(text.matchAll(/^#EXTINF:([\d.]+),/gm),match => Number(match[1]))
    if (!durations.length || !text.includes('#EXT-X-ENDLIST')) throw Error('Incomplete playlist: ' + name)
    return {dir,durations}
  })
}

if (import.meta.main) prepareMedia()

const lifetime = 20 * 60 * 1000

function playlist({durations},token) {
  const base = '/watch/' + token + '/'
  return [
    '#EXTM3U','#EXT-X-VERSION:7','#EXT-X-PLAYLIST-TYPE:VOD','#EXT-X-MEDIA-SEQUENCE:0',
    '#EXT-X-TARGETDURATION:' + Math.ceil(Math.max(...durations)),
    '#EXT-X-MAP:URI="' + base + 'init.mp4"',
    '#EXT-X-KEY:METHOD=AES-128,URI="' + base + 'key"',
    ...durations.map((duration,index) => '#EXTINF:' + duration + ',\n' + base + index + '.m4s'),
    '#EXT-X-ENDLIST',''
  ].join('\n')
}

export function mediaHandler(media, now = () => new Date()) {
  const grants = new Map()
  const viewers = new Map()
  return function stream(req,res,path,user) {
    const time = now().getTime()
    const session = /(?:^|;\s*)course_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie)?.[1]
    if (!session || req.headers['sec-fetch-mode'] === 'navigate' ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      return res.writeHead(403).end()
    }
    const binding = createHash('sha256').update(session).digest('hex')
    const manifest = /^\/watch\/(\d{1,2})\/stream\.m3u8$/.exec(path)
    if (manifest) {
      const lesson = media[Number(manifest[1])]
      if (!lesson) return res.writeHead(404).end()
      for (const [key,g] of grants) {
        if (g.until > time) break
        grants.delete(key)
      }
      for (const [email,viewer] of viewers) {
        if (viewer.last + lifetime <= time) viewers.delete(email)
      }
      const viewer = viewers.get(user.email) ?? {last:time, balance:180, tokens:[]}
      const token = randomBytes(24).toString('hex')
      viewer.tokens.push(token)
      if (viewer.tokens.length > 4) grants.delete(viewer.tokens.shift())
      viewers.set(user.email,viewer)
      grants.set(token,{lesson,viewer,binding,key:randomBytes(16),until:time+lifetime})
      res.setHeader('Content-Type','application/vnd.apple.mpegurl')
      return res.end(playlist(lesson,token))
    }
    const part = /^\/watch\/([a-f0-9]{48})\/(key|init\.mp4|(\d{1,4})\.m4s)$/.exec(path)
    if (!part) return res.writeHead(404).end()
    const grant = grants.get(part[1])
    if (!grant || grant.binding !== binding || grant.until <= time) return res.writeHead(403).end()
    const {lesson,viewer,key} = grant
    if (part[2] === 'key') {
      res.setHeader('Content-Type','application/octet-stream')
      return res.end(key)
    }
    if (part[2] === 'init.mp4') {
      res.setHeader('Content-Type','video/mp4')
      return res.end(readFileSync(join(lesson.dir,'init.mp4')))
    }
    const index = Number(part[3])
    if (!lesson.durations[index]) return res.writeHead(404).end()
    // Share the burst allowance across an account's tabs and sessions, even on a new grant.
    viewer.balance = Math.min(180,viewer.balance + (time - viewer.last) * 2.5 / 1000)
    viewer.last = time
    if (viewer.balance < lesson.durations[index]) return res.writeHead(429,{'Retry-After':'2'}).end()
    viewer.balance -= lesson.durations[index]
    const file = join(lesson.dir,index+'.m4s')
    const iv = Buffer.alloc(16)
    iv.writeUInt32BE(index,12) // HLS uses the sequence number as the implicit AES-CBC IV.
    res.setHeader('Content-Type','video/iso.segment')
    res.setHeader('Content-Length',16 * (Math.floor(statSync(file).size / 16) + 1))
    pipeline(createReadStream(file),createCipheriv('aes-128-cbc',key,iv),res,error => {
      if (error && !res.destroyed) res.destroy()
    })
  }
}
