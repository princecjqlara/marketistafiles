import { createCipheriv, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { sessionId } from './auth.mjs'
import { readPrivate } from './storage.mjs'
import { lifetime, playlist } from './playlist.mjs'

// A signed grant works across function instances without a shared key cache.
// Bind both signature and encryption key to one session and one lesson.
export function createStream(media, auth, secret, read = readPrivate, now = Date.now) {
  function sign(context, session, text) {
    return createHmac('sha256', secret).update(context+'|'+session+'|'+text).digest().subarray(0,16)
  }

  return async function stream(req, res, path) {
    const session = sessionId(req)
    if (!session) return res.writeHead(401).end()
    if (req.headers['sec-fetch-mode'] === 'navigate' ||
        (req.headers['sec-fetch-site'] && req.headers['sec-fetch-site'] !== 'same-origin')) {
      return res.writeHead(403).end()
    }
    const start = /^\/watch\/(\d{1,2})\/stream\.m3u8$/.exec(path)
    const part = /^\/watch\/([a-f0-9]{60})\/(key|init\.mp4|(\d{1,4})\.m4s)$/.exec(path)
    if (!start && !part) return res.writeHead(404).end()

    let id
    if (part) {
      const token = Buffer.from(part[1], 'hex')
      const tag = sign('grant',session,part[1].slice(0,28))
      if (!timingSafeEqual(token.subarray(14),tag) || token.readUIntBE(1,6) <= now()) {
        return res.writeHead(403).end()
      }
      id = token[0]
    } else id = Number(start[1])
    const durations = media[id]
    if (!durations) return res.writeHead(404).end()
    const index = Number(part?.[3])
    if (part?.[3] && !durations[index]) return res.writeHead(404).end()
    const user = await auth.lookup(req, durations[index] || 0)
    if (!user || user.needsChange) return res.writeHead(user ? 403 : 401).end()

    if (start) {
      const body = randomBytes(14)
      body[0] = id
      body.writeUIntBE(now()+lifetime,1,6)
      const prefix = body.toString('hex')
      const token = prefix + sign('grant',session,prefix).toString('hex')
      res.setHeader('Content-Type','application/vnd.apple.mpegurl')
      return res.end(playlist({durations},token))
    }
    const key = sign('media',session,part[1])
    if (part[2] === 'key') {
      res.setHeader('Content-Type','application/octet-stream')
      return res.end(key)
    }
    const bytes = await read(id+'/'+part[2])
    if (part[2] === 'init.mp4') {
      res.setHeader('Content-Type','video/mp4')
      return res.end(bytes)
    }
    const iv = Buffer.alloc(16)
    iv.writeUInt32BE(index,12)
    const cipher = createCipheriv('aes-128-cbc',key,iv)
    res.setHeader('Content-Type','video/iso.segment')
    res.end(Buffer.concat([cipher.update(bytes),cipher.final()]))
  }
}
