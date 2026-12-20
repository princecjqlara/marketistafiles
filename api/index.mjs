import { readFileSync } from 'node:fs'
import { createCloudAuth } from '../cloud-auth.mjs'
import { createStream } from '../cloud-media.mjs'
import { readPrivate } from '../storage.mjs'
import { tutorial } from '../tutorial.mjs'

const media = JSON.parse(readFileSync(new URL('../streams.json', import.meta.url), 'utf8'))
const lessons = JSON.parse(readFileSync(new URL('../lessons.json', import.meta.url), 'utf8'))
const catalog = JSON.stringify(lessons.map((lesson,i) => ({
  ...lesson, duration: Math.floor(media[i].reduce((sum,d) => sum+d,0))
})))
let auth, stream

export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store')
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Cross-Origin-Resource-Policy','same-origin')
  const path = req.url.split('?')[0]
  try {
    if (path === '/lessons.json') {
      res.setHeader('Content-Type','application/json; charset=utf-8')
      return res.end(catalog)
    }
    if (!process.env.SUPABASE_SECRET_KEY) {
      const guest = path === '/api/me'
      res.setHeader('Content-Type','application/json')
      res.statusCode = guest ? 200 : 503
      return res.end(JSON.stringify(guest ? {user:null,lessons:{},lastLesson:null} : {error:'Sign in on the production site.'}))
    }
    auth ??= createCloudAuth()
    if (path.startsWith('/api/')) return await auth.handle(req,res)
    if (!['GET','HEAD'].includes(req.method)) return res.writeHead(405).end()
    if (path.startsWith('/watch/')) {
      stream ??= createStream(media,auth,process.env.SUPABASE_SECRET_KEY)
      return await stream(req,res,path)
    }
    const match = /^\/resources\/(Ad-Tracker|Presenter-calculator)\.xlsx$/.exec(path)
    if (!match && path !== '/resources/tutorial') return res.writeHead(404).end()
    const user = await auth.lookup(req)
    if (!user || user.needsChange) return res.writeHead(user ? 403 : 401).end()
    if (path === '/resources/tutorial') {
      res.setHeader('Content-Type','application/json; charset=utf-8')
      return res.end(JSON.stringify(tutorial))
    }
    const file = match[1]+'.xlsx'
    const data = await readPrivate(file)
    res.setHeader('Content-Disposition','attachment; filename="'+file+'"')
    res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    return res.end(data)
  } catch (error) {
    if (error.status === 429) return res.writeHead(429,{'Retry-After':'2'}).end()
    console.error('Course request failed',error.name,error.status || error.code)
    if (res.headersSent) return res.destroy()
    res.writeHead(503,{'Content-Type':'application/json'}).end('{"error":"Service unavailable. Please retry."}')
  }
}
