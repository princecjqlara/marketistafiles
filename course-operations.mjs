import {randomBytes} from 'node:crypto'
import {check, contacts, emailAddress, passwordHash, readPost} from './auth.mjs'

const endpoints = new Map([
  ['/api/staff/users','users'], ['/api/staff/create','create'], ['/api/staff/reset','reset'],
  ['/api/community/feed','feed'], ['/api/community/comment','comment'], ['/api/community/react','react'],
  ['/api/community/review','review'], ['/api/community/activity','activity'],
])

function message(value, required) {
  check(typeof value === 'string' && value.length <= 1000 && !value.includes('\0'), 'Use up to 1,000 characters.')
  const trimmed = value.trim()
  check(!required || trimmed, 'Write a comment first.')
  return trimmed
}

export async function courseOperations(req, origin, user, run) {
  const op = endpoints.get(req.url.split('?')[0])
  check(op, 'Unknown endpoint.', 404)
  check(user, 'Sign in to continue.', 401)
  check(!user.needsChange, 'Change your password to continue.', 403)
  if (op === 'users' || op === 'reset') check(user.role === 'admin', 'Admin access required.', 403)
  if (op === 'create') check(['admin','subadmin'].includes(user.role), 'Staff access required.', 403)
  const data = await readPost(req, origin)
  if (op === 'users') {
    const {search = '', offset = 0} = data
    check(typeof search === 'string' && search.length <= 254, 'Search is too long.')
    check(Number.isSafeInteger(offset) && offset >= 0 && offset <= 2147483647, 'Invalid page.')
    return run(op,{search:search.trim(),offset})
  }
  if (op === 'create' || op === 'reset') {
    const args = {email:emailAddress(data.email)}
    if (op === 'create') {
      const role = data.role ?? 'student'
      check(role === 'student' || (role === 'subadmin' && user.role === 'admin'), 'You cannot create this role.', 403)
      Object.assign(args, contacts(data), {role})
    }
    const temporaryPassword = randomBytes(18).toString('base64url')
    const salt = randomBytes(16)
    const hash = await passwordHash(temporaryPassword,salt)
    await run(op,{...args,salt:salt.toString('hex'),hash:hash.toString('hex')})
    return {ok:true,temporaryPassword}
  }
  const {lesson} = data
  check(Number.isInteger(lesson) && lesson >= 0 && lesson <= 12, 'Invalid video.')
  if (op === 'activity') {
    const {chapter,position,ended = false} = data
    check(lesson === 12 && Number.isInteger(chapter) && chapter >= 0 && chapter < 8, 'Invalid tutorial part.')
    check(Number.isFinite(position) && position >= 0 && position <= 86400 && typeof ended === 'boolean', 'Invalid progress.')
    return run(op,{lesson,chapter,position,ended})
  }
  if (op === 'comment') return run(op,{lesson,text:message(data.text,true)})
  if (op === 'react') {
    check([null,'like','love','wow'].includes(data.reaction), 'Choose a reaction.')
    return run(op,{lesson,reaction:data.reaction})
  }
  if (op === 'review') {
    check(Number.isInteger(data.stars) && data.stars >= 1 && data.stars <= 5, 'Choose 1 to 5 stars.')
    return run(op,{lesson,stars:data.stars,text:message(data.text ?? '',false)})
  }
  return run(op,{lesson})
}
