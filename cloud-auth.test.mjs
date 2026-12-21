import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createCloudAuth } from './cloud-auth.mjs'
import { digest } from './auth.mjs'

const signup = {name:'Mia',email:'mia@example.org',phone:'',password:'example test passphrase'}
const env = { VERCEL:'1', SUPABASE_URL:'https://db.example.org', SUPABASE_SECRET_KEY:'test-only' }
const profile = { name:signup.name, email:signup.email, phone:'', role:'student', nextChange:'2027-01-01' }
const session = 'a'.repeat(64)
const cookie = 'course_session='+session

// The fake RPC transport deliberately has no access to the local .env files.
function fixture(reply, time = '2026-12-18T00:00Z') {
  const calls = []
  const auth = createCloudAuth({env, now:()=>new Date(time), transport:async(url, init) => {
    assert.equal(String(url), env.SUPABASE_URL+'/rest/v1/rpc/marketista_account')
    assert.equal(init.headers.apikey, env.SUPABASE_SECRET_KEY)
    assert.equal(init.method, 'POST')
    const payload = JSON.parse(String(init.body))
    calls.push(payload)
    return Response.json(reply(payload.op, payload.args))
  }})
  async function call(route, body = undefined, headers = {}) {
    const req = {
      method:body === undefined ? 'GET':'POST', url:'/api/'+route, body,
      headers:{host:'course.example.org',origin:'https://course.example.org','content-type':'application/json',...headers}
    }
    const response = {statusCode:200,headers:{},json:null,
      setHeader(k,v) { this.headers[k]=v },
      end(text) { this.json=JSON.parse(text) }
    }
    await auth.handle(req,response)
    assert.equal(response.headers['Cache-Control'],'no-store')
    return response
  }
  return {auth,call,calls}
}

test('cloud API rejects foreign origins and invalid progress without calling Supabase',async()=>{
  const {call,calls,auth} = fixture(()=>({}))
  assert.equal((await call('signup',signup,{origin:'http://course.example.org'})).statusCode,403)
  assert.equal((await call('lesson',{id:0,seconds:3},{origin:'https://other.example.org',cookie})).statusCode,403)
  assert.equal((await call('lesson',{id:0,seconds:3})).statusCode,401)
  assert.equal((await call('lesson',{id:0,seconds:-5},{cookie})).statusCode,400)
  assert.equal((await call('lesson',{id:0,note:'x'.repeat(34000)},{cookie})).statusCode,413)
  assert.deepEqual((await call('me')).json,{user:null,lessons:{},lastLesson:null})
  assert.equal(await auth.lookup({headers:{}}),null)
  assert.equal(calls.length,0)
})

test('cloud signup and login keep plaintext passwords, raw sessions and service keys out of RPC bodies',async()=>{
  let credentials = {}
  const {call,calls} = fixture((op, args)=>{
    if (op==='credentials') return credentials
    if (op==='signup') credentials={hash:args.hash,salt:args.salt}
    return {...profile,lessons:{},lastLesson:null}
  })
  const created = await call('signup',signup)
  assert.equal(created.statusCode,200)
  const setCookie = created.headers['Set-Cookie']
  assert.match(setCookie,/HttpOnly; SameSite=Lax; Max-Age=2592000; Secure/)
  const rawToken=setCookie.split(';')[0].split('=')[1]
  assert.equal(calls[1].args.newSession,digest(rawToken))
  assert.match(calls[1].args.hash,/^[0-9a-f]{64}$/)
  assert.equal(created.json.user.nextChange,'2027-01-01')
  const signedIn = await call('login',signup,{cookie:setCookie.split(';')[0]})
  assert.deepEqual(signedIn.json.user,{...profile,needsChange:false})
  assert.equal(calls[3].args.verified,calls[1].args.hash)
  assert.equal(calls[3].args.session,digest(rawToken))
  for (const secret of [rawToken,signup.password,env.SUPABASE_SECRET_KEY]) assert.ok(!JSON.stringify(calls).includes(secret))
  assert.ok(!JSON.stringify(created.json).includes(calls[1].args.hash))
})

test('cloud progress filters client keys and respects rotation and expiry',async()=>{
  const {auth,call,calls} = fixture(op=>op==='lesson' ? {ok:true} : {...profile,lastLesson:0,lessons:{0:{note:'private'}}})
  assert.equal((await auth.lookup({headers:{cookie}})).email,profile.email)
  assert.deepEqual((await call('lesson',{id:0,seconds:43,playedAt:2,session:'override',hash:'bad'},{cookie})).json,{ok:true})
  assert.deepEqual(calls[1],{op:'lesson',args:{id:0,seconds:43,playedAt:2,session:digest(session)}})
  assert.equal((await call('me',undefined,{cookie})).json.lastLesson,0)
  const due = fixture(op=>op==='lesson' ? {status:403} : {...profile,lastLesson:0,lessons:{0:{note:'private'}}},'2026-12-31T16:00Z')
  assert.deepEqual((await due.call('me',undefined,{cookie})).json,{user:{...profile,needsChange:true},lessons:{},lastLesson:null})
  assert.equal((await due.call('lesson',{id:1,saved:true},{cookie})).statusCode,403)
  assert.equal((await fixture(()=>({status:429})).call('login',signup)).statusCode,429)
  assert.equal((await fixture(()=>({status:401})).call('lesson',{id:0,complete:true},{cookie})).statusCode,401)
})

test('cloud staff permissions come from the signed-in account and credentials stay on the server',async()=>{
  const admin = fixture(op => op === 'lookup' ? {...profile,role:'admin'} : {ok:true})
  const created = await admin.call('staff/create',{...signup,role:'subadmin',session:'ignore'}, {cookie})
  assert.equal(created.statusCode,200)
  assert.ok(created.json.temporaryPassword)
  const operation=admin.calls.at(-1)
  assert.equal(operation.op,'create')
  assert.equal(operation.args.role,'subadmin')
  assert.equal(operation.args.session,digest(session))
  assert.match(operation.args.hash,/^[a-f0-9]{64}$/)
  assert.ok(!JSON.stringify(operation).includes(created.json.temporaryPassword))
  const limited = fixture(()=>({...profile,role:'subadmin'}))
  for (const [route,body] of [['staff/users',{}],['staff/create',{...signup,role:'subadmin'}],['staff/reset',{email:signup.email}]]) {
    assert.equal((await limited.call(route,body,{cookie})).statusCode,403)
  }
  assert.ok(limited.calls.every(call=>call.op==='lookup'))
  const expired = fixture(()=>({...profile,role:'admin',nextChange:'2026-12-01'}))
  assert.equal((await expired.call('staff/users',{}, {cookie})).statusCode,403)
})

test('community activity uses the session account and excludes client identity fields',async()=>{
  const student=fixture(op=>op==='lookup' ? profile : {ok:true})
  const event={lesson:12,chapter:4,position:825,ended:false}
  assert.equal((await student.call('community/activity',{...event,email:'other@example.org',role:'admin'}, {cookie})).statusCode,200)
  assert.deepEqual(student.calls.at(-1),{op:'activity',args:{...event,session:digest(session)}})
  assert.equal((await student.call('staff/users',{role:'admin'},{cookie})).statusCode,403)
})
