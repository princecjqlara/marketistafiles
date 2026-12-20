import { createServer } from 'node:http'
import { createReadStream, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, extname, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createAuth } from './auth.mjs'
import { mediaHandler, prepareMedia } from './media.mjs'
import { tutorial } from './tutorial.mjs'

const root = dirname(fileURLToPath(import.meta.url))
const course = join(root, 'Masterclass-v11')
const lessons = JSON.parse(readFileSync(join(root, 'lessons.json'), 'utf8'))

const assets = new Map(readdirSync(join(root, 'public')).map(file => ['/' + file, join(root, 'public', file)]))
assets.set('/', assets.get('/index.html'))
const resources = new Map(['Ad-Tracker.xlsx', 'Presenter-calculator.xlsx'].map(file => ['/resources/' + file, join(course, 'Course', file)]))
const types = {
  '.html':'text/html; charset=utf-8', '.css':'text/css', '.js':'text/javascript',
  '.png':'image/png', '.svg':'image/svg+xml', '.woff2':'font/woff2', '.txt':'text/plain',
  '.jpg':'image/jpeg', '.webp':'image/webp', '.avif':'image/avif',
  '.xlsx':'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
}

function sendFile(req, res, file) {
  const type = types[extname(file)]
  if (!type) return res.writeHead(404).end()
  res.setHeader('Content-Type',type)
  res.setHeader('Content-Length',statSync(file).size)
  if (req.method === 'HEAD') return res.end()
  const stream = createReadStream(file)
  stream.on('error', () => res.destroy())
  res.on('close', () => stream.destroy())
  stream.pipe(res)
}

export function classroom(dbPath, now, media = prepareMedia(), sheets = resources) {
  if (lessons.length + 1 !== media.length) throw Error('Expected the lesson streams followed by the tutorial.')
  const catalogue = JSON.stringify(lessons.map((lesson,i) => ({
    ...lesson, duration:Math.floor(media[i].durations.reduce((sum,d) => sum+d,0))
  })))
  const auth = createAuth(dbPath, now)
  const stream = mediaHandler(media, now)
  const server = createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin')
    res.setHeader('Content-Security-Policy', "default-src 'self'; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'")
    const path = req.url.split('?')[0]
    if (path.startsWith('/api/')) return auth.handle(req, res)
    if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end()
    try {
      if (path === '/lessons.json') {
        res.setHeader('Content-Type', 'application/json')
        return res.end(catalogue)
      }
      if (assets.has(path)) return sendFile(req, res, assets.get(path))
      if (!path.startsWith('/watch/') && !sheets.has(path) && path !== '/resources/tutorial') return res.writeHead(404).end()
      res.setHeader('Cache-Control', 'private, no-store')
      const user = auth.lookup(req)
      if (!user || user.needsChange) return res.writeHead(user ? 403 : 401).end()
      if (path === '/resources/tutorial') {
        res.setHeader('Content-Type','application/json; charset=utf-8')
        return res.end(JSON.stringify(tutorial))
      }
      if (path.startsWith('/watch/')) return stream(req,res,path,user)
      res.setHeader('Content-Disposition', 'attachment')
      return sendFile(req, res, sheets.get(path))
    } catch (error) {
      console.error('File request failed', error.code)
      res.writeHead(500).end()
    }
  })
  server.on('close', auth.close)
  return server
}

if (import.meta.main) {
  const dir = process.env.DATA_DIR || join(root, 'data')
  mkdirSync(dir, {recursive:true, mode:0o700})
  const host = process.env.HOST || '127.0.0.1'
  const port = Number(process.env.PORT || 3000)
  classroom(join(dir, 'classroom.sqlite')).listen(port, host, () => console.log(`Marketista Files is ready at http://${host}:${port}`))
}
