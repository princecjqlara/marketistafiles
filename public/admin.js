const $ = id => document.getElementById(id)
const roles = {admin:'Admin', subadmin:'Sub-admin', student:'Student'}
const chapterTitles = ['Mga app at website','Budget at bayad','I-pause o i-on ang ads','Business portfolio at ad account','Access sa Page','Invite at permissions','Orders at leads','Sales campaign']
const date = new Intl.DateTimeFormat('en-PH', {dateStyle:'medium',timeStyle:'short',timeZone:'Asia/Manila'})
const pageSize = 50
let viewer, titles = [], offset = 0, search = '', sequence = 0, selected = null

function el(tag, text) {
  const node = document.createElement(tag)
  node.textContent = text
  return node
}

function endAccess(message) {
  viewer = null
  sequence++
  for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close()
  $('accounts').replaceChildren()
  $('facts').replaceChildren()
  $('lessons').replaceChildren()
  $('secret').value = ''
  selected = null
  $('workspace').hidden = true
  $('access').textContent = message
}

async function request(path, data) {
  const response = await fetch(path,{method:data ? 'POST' : 'GET', cache:'no-store',
    headers:data ? {'Content-Type':'application/json'} : {}, body:data ? JSON.stringify(data) : undefined})
  const result = await response.json()
  if (!response.ok) {
    if (response.status === 401) endAccess('Your session has ended. Return to the course and sign in.')
    throw Error(result.error || 'Request failed. Please try again.')
  }
  return result
}

function when(value) {
  if (!value) return 'Not recorded'
  const d = new Date(value)
  return Number.isFinite(d.getTime()) ? date.format(d) : 'Not recorded'
}

function position(seconds) {
  const t = Math.floor(Number(seconds) || 0)
  return Math.floor(t/60) + ':' + String(t%60).padStart(2,'0')
}

function complete(u) {
  return Object.values(u.lessons || {}).filter(lesson => lesson.complete).length
}

function detail(u) {
  selected = u
  $('detail-name').textContent = u.name
  const count = complete(u)
  const started = u.lastLesson != null || Object.values(u.lessons || {}).some(l => l.seconds || l.complete)
  const facts = [
    ['Email',u.email],['Phone',u.phone || 'Not provided'],['Role',roles[u.role]],
    ['Password',u.needsChange ? 'Change required at sign-in' : 'Current'],
    ['Joined (Manila)',when(u.createdAt)],['Last active (Manila)',when(u.lastActiveAt)],
    ['Course status',count === titles.length ? 'Completed' : started ? 'In progress' : 'No recorded playback'],
    ['Lessons finished',count + ' of ' + titles.length],
    ['Participation',`Comments (${u.comments}) · Reactions (${u.reactions}) · Reviews (${u.reviews})`],
    ['Last lesson',u.lastLesson != null ? titles[u.lastLesson]?.title || 'Not recorded' : 'Not recorded']
  ]
  const tut = u.tutorial
  facts.push(['Tutorial',tut ? (tut.finishedAt ? 'Completed' : 'In progress') : 'No recorded playback'])
  if (tut) {
    facts.push(['Tutorial position',(chapterTitles[tut.chapter] || 'Part '+(tut.chapter+1)) + ' · ' + position(tut.seconds)],
      ['Tutorial activity (Manila)',when(tut.updatedAt)])
    if (tut.finishedAt) facts.push(['Tutorial finished (Manila)',when(tut.finishedAt)])
  }
  $('facts').replaceChildren(...facts.flatMap(([key,value])=>[el('dt',key),el('dd',value)]))
  $('lessons').replaceChildren(...titles.map(({title},i)=>{
    const progress = u.lessons?.[i] || {}
    const item = el('li',title)
    const state = progress.complete ? 'Finished' : progress.seconds ? 'In progress' : 'No recorded playback'
    const parts = [state]
    if (progress.completedAt && progress.complete) parts.push(when(progress.completedAt) + ' (Manila)')
    if (progress.seconds) parts.push('Position ' + position(progress.seconds))
    if (progress.saved) parts.push('Bookmarked')
    item.append(el('small',parts.join(' · ')))
    return item
  }))
  $('reset').hidden = u.role === 'admin'
  $('reset-error').textContent = ''
  $('confirm-reset').hidden = true
  $('detail').showModal()
}

async function directory() {
  const seq = ++sequence
  $('directory-status').textContent = 'Loading accounts…'
  $('accounts').replaceChildren()
  $('prev').disabled = $('next').disabled = true
  try {
    const {users,total} = await request('/api/staff/users',{search,offset})
    if (seq !== sequence) return
    if (offset && !users.length) { offset = 0; return directory() }
    $('directory-status').textContent = total ? (offset+1)+'–'+(offset+users.length)+' of '+total+' accounts' : 'No matching accounts.'
    for (const u of users) {
      const row = document.createElement('tr')
      const person = document.createElement('td')
      const button = el('button',u.name)
      button.className = 'person'
      button.onclick = () => detail(u)
      person.append(button,el('small',u.email))
      row.append(person)
      for (const [label,value] of [['Role',roles[u.role]],['Lessons finished',complete(u)+' / '+titles.length],['Last active',when(u.lastActiveAt)]]) {
        const cell = el('td',value)
        cell.dataset.label = label
        row.append(cell)
      }
      $('accounts').append(row)
    }
    $('prev').disabled = !offset
    $('next').disabled = offset+users.length >= total
  } catch (error) { if (seq === sequence) $('directory-status').textContent = error.message+' Select Search to retry.' }
}

function showCreate(open) {
  $('directory').hidden = open
  $('enroll').hidden = !open
  if (open) $('enroll-form').elements.name.focus()
  else { $('search').focus(); directory() }
}

function credentials(email, password) {
  if ($('detail').open) $('detail').close()
  $('recipient').textContent = 'Account: ' + email
  $('secret').value = password
  $('copy-result').textContent = ''
  $('credentials').showModal()
}

$('credentials').onclose = () => { $('secret').value = ''; $('recipient').textContent = '' }
$('copy').onclick = async () => {
  try { await navigator.clipboard.writeText($('secret').value); $('copy-result').textContent = 'Password copied.' }
  catch { $('secret').select(); $('copy-result').textContent = 'Use your device’s Copy command.' }
}
for (const button of document.querySelectorAll('[data-close]')) button.onclick = () => button.closest('dialog').close()
$('open-create').onclick = () => showCreate(true)
$('back').onclick = () => showCreate(false)
$('search-form').onsubmit = event => { event.preventDefault(); search = $('search').value.trim(); offset = 0; directory() }
$('prev').onclick = () => { offset = Math.max(0,offset-pageSize); directory() }
$('next').onclick = () => { offset += pageSize; directory() }
$('reset').onclick = () => { $('confirm-reset').hidden = false; $('cancel-reset').focus() }
$('cancel-reset').onclick = () => { $('confirm-reset').hidden = true; $('reset').focus() }
$('do-reset').onclick = async () => {
  const email = selected.email
  $('do-reset').disabled = true
  try {
    const result = await request('/api/staff/reset',{email})
    credentials(email,result.temporaryPassword)
    directory()
  } catch (error) { $('reset-error').textContent = error.message }
  finally { $('do-reset').disabled = false }
}
$('enroll-form').onsubmit = async event => {
  event.preventDefault()
  const form = event.currentTarget
  const data = Object.fromEntries(new FormData(form))
  if (viewer?.role === 'subadmin') data.role = 'student'
  const button = form.querySelector('button')
  button.disabled = true
  $('enroll-error').textContent = ''
  try {
    const result = await request('/api/staff/create', data)
    form.reset()
    credentials(data.email,result.temporaryPassword)
  } catch (error) { $('enroll-error').textContent = error.message }
  finally { button.disabled = false }
}

try {
  viewer = (await request('/api/me')).user
  if (!viewer || !['admin','subadmin'].includes(viewer.role) || viewer.needsChange) {
    endAccess(!viewer ? 'Return to the course and sign in with your staff account.' : viewer.needsChange ? 'Return to the course to update your password.' : 'This page requires a staff account.')
  } else {
    $('access').textContent = viewer.name+' · '+roles[viewer.role]
    const admin = viewer.role === 'admin'
    if (admin) titles = await request('/lessons.json')
    $('workspace').hidden = false
    $('role-label').hidden = $('back').hidden = !admin
    showCreate(!admin)
  }
} catch (error) { endAccess('Could not open administration. Reload this page to retry. '+error.message) }
window.addEventListener('pageshow', event => { if (event.persisted) location.reload() })
