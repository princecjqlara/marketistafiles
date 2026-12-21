import { artwork } from './covers.js'
import { icon } from './icons.js'
import { attachStream } from './stream.js'
import { openCommunity } from './community.js'
const $ = selector => document.querySelector(selector)
const action = name => $(`[data-action="${name}"]`)
const video = $('video')
const player = $('#player')
const dialog = $('dialog')
const seek = $('#seek')
const pad = n => String(n).padStart(2, '0')
const time = seconds => Math.floor(seconds / 60) + ':' + pad(Math.floor(seconds % 60))
const esc = text => text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
const symbols = [
  ['coin','chat','chart'], ['chat','goal','done'], ['coin','list','chart'], ['clock','learn','chat'],
  ['goal','volume','chart'], ['coin','chat','done'], ['calendar','coin','chat'], ['goal','list','learn'],
  ['learn','clock','chart'], ['chat','user','done'], ['chart','coin','goal'], ['chat','calendar','chart']
]
let user, lessons, records, id, toastTimer, hideTimer, lastPosition = 0
let lastLesson, dispose, pendingPlay = false, started = false, playedAt = 0
const drafts = new Map()
const record = (i = id) => records[i] || {}
const available = () => user && !user.needsChange
const lessonUrl = i => location.pathname + '?lesson=' + (i + 1)
const tutorialId = 12
let chapters = [], chapterIndex = 0
let tutorialReported = '', tutorialReportTime = 0, tutorialWrite = Promise.resolve()
const chapterUrl = i => location.pathname + '?tutorial=' + (i + 1)

function restoreLessonPlayer() {
  if (player.parentElement === $('#tutorial-player')) $('.player-group').prepend(player)
  $('#tutorial-view').hidden = true
}

function route() {
  const part = new URLSearchParams(location.search).get('tutorial')
  if (part && /^[1-9]\d*$/.test(part)) return showTutorial(Number(part) - 1, false)
  const next = fromUrl()
  if (next == null) showHome(false)
  else showLesson(next, false)
}
function fromUrl() {
  const n = Number(new URLSearchParams(location.search).get('lesson')) - 1
  return lessons[n] ? n : null
}

function cover(i) {
  const {hook,duration} = lessons[i]
  const {seconds,complete} = record(i)
  const progress = complete ? 100 : Math.min(100,100*(seconds || 0)/duration)
  return `<span class="cover" aria-hidden="true">
    ${artwork(i,hook)}
    <span class="length">${time(duration)}</span>
    ${progress ? `<span class="watched" style="width:${progress}%"></span>` : ''}
  </span>`
}

function resumeLesson() {
  if (lastLesson != null && (!record(lastLesson).complete || record(lastLesson).seconds)) return lastLesson
  const unfinished = lessons.findIndex((_, i) => i > (lastLesson ?? -1) && !record(i).complete)
  return unfinished >= 0 ? unfinished : Math.max(0,lessons.findIndex((_, i) => !record(i).complete))
}

function renderHome() {
  const count = lessons.filter((_, i) => record(i).complete).length
  const index = resumeLesson()
  const label = record(index).seconds >= 1 ? `Resume ${pad(index+1)} · ${time(record(index).seconds)}`
    : count === lessons.length ? 'Watch again' : lastLesson != null || count ? 'Continue · ' + pad(index+1) : 'Start course'
  action('start').innerHTML = icon('play',18) + label
  $('#home-progress').textContent = available() ? `${count} / ${lessons.length} complete` : ''
  $('#catalogue').innerHTML = lessons.map(({title,duration},i) => {
    const {saved, seconds, complete} = record(i)
    return `<button class="card" data-lesson="${i}">
      ${cover(i)}
      <span class="legend">
        <span class="lesson-tag">Lesson ${pad(i+1)}
          ${!available() ? icon('lock',13) : complete ? icon('done',15) : ''}
          ${saved ? icon('saved',14) : ''}<span class="sr-only">${time(duration)}</span>
          ${seconds >= 1 ? '<span>· ' + time(seconds) + '</span>' : ''}
        </span>
        <span class="card-title" lang="fil">${title}</span>
      </span>
    </button>`
  }).join('')
}

function showHome(push = true) {
  if (push) {
    savePosition()
    if (location.search) history.pushState(null,'',location.pathname)
  }
  resetPlayer()
  restoreLessonPlayer()
  id = null
  dialog.close()
  $('#classroom').hidden = true
  $('#home').hidden = false
  document.title = 'Ang daming likes, walang benta? · Marketista Files'
  $('nav [data-action=home]').classList.add('selected')
  action('course').classList.remove('selected')
  renderHome()
  if (push) window.scrollTo(0,0)
}

function setLayout(mode) {
  $('#catalogue').classList.toggle('list',mode === 'list')
  for (const name of ['grid','list']) action(name).setAttribute('aria-pressed',String(mode===name))
}

async function request(url, data) {
  const response = await fetch(url, data ? {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(data), keepalive:true
  } : {})
  const result = await response.json()
  if (!response.ok) throw Object.assign(new Error(result.error), {status:response.status})
  return result
}

function toast(message) {
  clearTimeout(toastTimer)
  $('#toast').textContent = message
  $('#toast').hidden = false
  toastTimer = setTimeout(() => $('#toast').hidden = true, 3100)
}

function openModal(title, body) {
  video.pause()
  $('#modal').innerHTML = `<div class="dialog-heading"><h2 id="dialog-title">${title}</h2>
    <button data-action="close" aria-label="Close">${icon('close')}</button></div>${body}`
  if (!dialog.open) dialog.showModal()
  dialog.scrollTop = 0
}

function accountForm(mode, message = '') {
  const signup = mode === 'signup', login = mode === 'login', change = mode === 'password'
  const title = signup ? 'Create your account' : login ? 'Log in to Marketista Files' : 'Change password'
  const password = (label, name, type) => `<label>${label}<input name="${name}" type="password" autocomplete="${type}-password" required minlength="12" maxlength="128" placeholder="At least 12 characters"></label>`
  openModal(title, `${message ? '<p>' + message + '</p>' : ''}
    <form id="auth" data-mode="${mode}">
      ${signup ? '<label>Full name<input autocomplete="name" name="name" maxlength="100" required></label>' : ''}
      ${change ? password('Current password','currentPassword','current') : '<label>Email address<input name="email" type="email" autocomplete="email" required maxlength="254"></label>'}
      ${signup ? '<label>Mobile number <small>(optional)</small><input name="phone" type="tel" maxlength="32" autocomplete="tel" placeholder="+63 912 345 6789"></label>' : ''}
      ${password(change ? 'New password' : 'Password','password',login ? 'current' : 'new')}
      ${change ? password('Confirm new password','confirm','new') : ''}
      ${signup ? '<small>Course admins can see your contact details, activity and learning progress. Your notes stay private. Comments and reviews show your name to other members.</small>' : ''}
      ${login ? '' : '<small>Choose a new password on the 1st and 15th of each month, Manila time.</small>'}
      <div role="alert"></div>
      <button class="primary" type="submit">${signup ? 'Sign up' : login ? 'Log in' : 'Update password'}</button>
    </form>
    <div class="switch">${change ? '<button data-action="logout">Log out</button>' : signup ? 'Already a member? <button data-action="login">Log in</button>' : 'New to Marketista Files? <button data-action="signup">Sign up</button>'}</div>`)
}

function requireAccount() {
  if (!user) accountForm('signup', 'Join for free to watch all 12 lessons, save your favorites and keep notes.')
  else if (user.needsChange) accountForm('password','Your password update is due. Set a new password to continue.')
  return available()
}

function applySession(state) {
  if (user?.email !== state.user?.email) drafts.clear()
  user = state.user
  records = state.lessons
  lastLesson = state.lastLesson
  playedAt = 0
  $('#account').innerHTML = user
    ? `<button data-action="profile" aria-label="Account"><b>${esc(user.name[0].toUpperCase())}</b><span>${esc(user.name.split(' ')[0])}</span>${icon('down',16)}</button>`
    : '<button data-action="login">Log in</button><button class="primary" data-action="signup">Sign up</button>'
  chapters = []
  route()
  if (user?.needsChange) requireAccount()
}

document.addEventListener('submit', async event => {
  const form = event.target
  if (!(form instanceof HTMLFormElement) || form.id !== 'auth') return
  event.preventDefault()
  const fields = Object.fromEntries(new FormData(form))
  const error = form.querySelector('[role=alert]')
  if (fields.confirm && fields.confirm !== fields.password) {
    error.textContent = 'The new passwords do not match.'
    return
  }
  const submit = form.querySelector('button')
  submit.disabled = true
  error.textContent = ''
  try {
    const state = await request('/api/' + form.dataset.mode, fields)
    dialog.close()
    applySession(state)
    if (available()) {
      if (!pendingPlay) toast(form.dataset.mode === 'password' ? 'Password updated' : 'You’re logged in')
      if (pendingPlay) {
        pendingPlay = false
        if (id == null) showLesson(resumeLesson())
        play()
      }
    }
  } catch (e) {
    error.textContent = e.message
  } finally {
    submit.disabled = false
  }
})

async function update(patch, index = id) {
  const session = records
  const playback = 'seconds' in patch
  const stamp = playback ? Math.max(Date.now(), playedAt+1) : undefined
  if (playback) {
    playedAt = stamp
    lastLesson = index
    records[index] = {...record(index), ...patch}
  }
  try {
    const result = await request('/api/lesson', {id:index, ...patch, playedAt:stamp})
    if (session !== records || result.stale) return false
    if (!playback) records[index] = {...record(index), ...patch}
    if ('saved' in patch || 'complete' in patch) {
      if (id == null) renderHome()
      else if (id !== tutorialId) renderStatus()
    }
    return true
  } catch (err) {
    if (err.status === 401 || err.status === 403) {
      applySession(await request('/api/me'))
      if (!user) accountForm('login','Sign in again to save your progress.')
    } else toast('Unable to save. Please try again.')
    return false
  }
}

function rows(indices) {
  return indices.map(i => `<button class="row" data-lesson="${i}" ${i === id ? 'aria-current="true"' : ''}>
    <span class="index">${i === id ? icon('bars',18) : record(i).complete ? icon('done',17) : pad(i+1)}</span>
    ${cover(i)}
    <span class="caption">${lessons[i].title}<small>${record(i).seconds ? time(record(i).seconds)+' / ' : ''}${time(lessons[i].duration)}</small></span>
  </button>`).join('')
}

function renderStatus() {
  const count = lessons.filter((_,i) => record(i).complete).length
  $('#count').textContent = count + ' of 12 completed'
  $('#percentage').textContent = Math.round(count / 12 * 100) + '%'
  $('progress').value = count
  $('#playlist').innerHTML = rows(lessons.map((_,i) => i))
  const selected = $('#playlist [aria-current]')
  if (selected.offsetTop < $('#playlist').scrollTop || selected.offsetTop + selected.offsetHeight > $('#playlist').scrollTop + $('#playlist').clientHeight)
    $('#playlist').scrollTop = selected.offsetTop - 10
  action('save').setAttribute('aria-pressed', String(!!record().saved))
  action('save').title = record().saved ? 'Remove from saved' : 'Save lesson'
  action('save').setAttribute('aria-label', action('save').title)
  action('complete').innerHTML = icon('done',18) + (record().complete ? 'Completed' : 'Mark complete')
  action('complete').setAttribute('aria-pressed', String(!!record().complete))
}

function steps() {
  return `<ol>${lessons[id].steps.map(({label,detail},i) =>
    `<li><span class="symbol">${icon(symbols[id][i],23)}</span><div><h3>${label}</h3><p>${detail}</p></div></li>`
  ).join('')}</ol>`
}

function renderTab(tab) {
  for (const name of ['recap','notes']) {
    action(name).classList.toggle('selected', name === tab)
    action(name).setAttribute('aria-pressed', String(name === tab))
  }
  if (tab === 'recap') {
    $('#content').innerHTML = steps() + `<details><summary>${icon('bulb',18)}Try it yourself ${icon('down',16)}</summary><p>${lessons[id].action}</p></details>`
    return
  }
  $('#content').innerHTML = `<textarea aria-label="Lesson notes" maxlength="4000" placeholder="What do you want to remember?"></textarea>
    <button class="secondary" data-action="write">Save note</button>`
  const note = $('textarea')
  note.value = drafts.get(id) ?? record().note ?? ''
  note.oninput = () => drafts.set(id, note.value)
}

function diagram({chart, flow}) {
  if (chart) {
    const max = Math.max(...chart.rows.map(([,value]) => value))
    return `<figure><figcaption>${chart.heading}</figcaption>${chart.rows.map(([label,value]) =>
      `<div class="bar">${label}<span><i style="width:${100 * value / max}%"></i></span><b>₱${value}</b></div>`
    ).join('')}</figure>`
  }
  const connector = id === 5 ? '+' : icon('right',14)
  return `<figure class="flow">${flow.map(([value,label]) =>
    `<div><b>${value}</b><small>${label}</small></div>`
  ).join(connector)}</figure>`
}

function endRecap() {
  const last = id === lessons.length - 1
  openModal(last ? 'Final lesson recap' : 'Lesson ' + pad(id+1) + ' recap',
    `<p>${lessons[id].summary}</p>${diagram(lessons[id])}<h3>Try it yourself</h3><p>${lessons[id].action}</p>
    <button class="primary" data-action="next">${last ? 'Course home' : 'Next lesson'} ${icon('right')}</button>
    <button class="replay" data-action="replay">Watch again</button>`)
}

function resetPlayer() {
  tutorialReported = ''
  tutorialReportTime = 0
  if (player.classList.contains('expanded')) setExpanded(false)
  started = false
  dispose?.()
  dispose = null
  video.pause()
  video.removeAttribute('src')
  video.load()
  clearTimeout(hideTimer)
}

function showLesson(next, push = true) {
  dialog.close()
  if (push) savePosition()
  const direction = id == null || next >= id ? 1 : -1
  resetPlayer()
  restoreLessonPlayer()
  if (push && id !== next) history.pushState(null, '', lessonUrl(next))
  id = next
  $('#home').hidden = true
  $('#classroom').hidden = false
  $('nav [data-action=home]').classList.remove('selected')
  action('course').classList.add('selected')
  const lesson = lessons[id]
  document.title = lesson.title + ' · Marketista Files'
  $('#number').textContent = 'Lesson ' + pad(id+1)
  $('#title').textContent = lesson.title
  $('#description').textContent = lesson.summary
  $('#runtime').textContent = $('#duration').textContent = time(lesson.duration)
  $('#poster').innerHTML = `<span class="poster-id">MARKETISTA FILES &nbsp; / &nbsp; LESSON ${pad(id+1)}</span>
    ${artwork(id,lesson.hook)}
    ${available() ? '<span class="unlock">Play lesson</span>' : '<span class="unlock">'+icon('lock',18)+'Log in to watch</span>'}`
  player.classList.toggle('locked', !available())
  $('#poster').hidden = false
  $('#buffer').hidden = true
  $('#watermark').textContent = available() ? 'Marketista Files · '+user.email.slice(0,2)+'•••'+user.email.slice(-6) : ''
  action('prev').disabled = !id
  $('.arrows [data-action=next]').disabled = id === lessons.length - 1
  $('#continue').innerHTML = (id === lessons.length - 1 ? 'Course home' : 'Next lesson') + icon('right')
  renderStatus()
  renderTab('recap')
  lastPosition = record().seconds || 0
  setPlayerState()
  timeline(lastPosition)
  if (available()) dispose = attachStream(video,id,streamError)
  $('article').scrollTop = 0
  if (push) {
    window.scrollTo(0,0)
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
      player.animate([{transform:`translateY(${direction*22}px)`,opacity:.48},{transform:'none',opacity:1}],{duration:280,easing:'ease-out'})
    }
  }
}

async function streamError(error) {
  const failed = id
  savePosition()
  if (id === tutorialId && video.readyState) lastPosition = video.currentTime
  resetPlayer()
  $('#buffer').hidden = true
  $('#poster').hidden = id === tutorialId
  setPlayerState()
  try {
    const state = await request('/api/me')
    if (id !== failed) return
    if (!state.user || state.user.needsChange) {
      applySession(state)
      if (!user) accountForm('login','Log in again to continue watching.')
      return
    }
  } catch { /* Try playback again when the connection returns. */ }
  toast(error.status === 429 ? 'Too many requests. Wait a few seconds and retry.' : 'Playback interrupted. Tap play to retry.')
}

function timeline(t) {
  const length = video.duration || lessons[id]?.duration || 0
  $('#current').textContent = time(t)
  seek.max = length
  seek.value = t
  seek.style.setProperty('--percent', (length ? t / length * 100 : 0) + '%')
  seek.setAttribute('aria-valuetext',time(t) + ' of ' + time(length))
}

function setPlayerState() {
  player.classList.toggle('paused',video.paused)
  $('#play').innerHTML = icon(video.paused ? 'play' : 'pause')
  const label = !available() ? 'Log in to watch' : video.paused ? 'Play video' : 'Pause video'
  for (const button of document.querySelectorAll('[data-action="play"]')) button.setAttribute('aria-label',label)
  reveal()
}

function reveal() {
  clearTimeout(hideTimer)
  player.classList.remove('hide-controls')
  if (!video.paused) hideTimer = setTimeout(() => player.classList.add('hide-controls'),2000)
}

async function play() {
  if (!available()) {
    pendingPlay = true
    if (id != null && !user) return accountForm('login', 'Log in to watch this lesson and save your progress.')
    return requireAccount()
  }
  if (!video.paused) return video.pause()
  if (!dispose) dispose = attachStream(video,id,streamError)
  try { await video.play() } catch (e) {
    if (e.name === 'NotAllowedError') toast('Tap play to continue.')
    else if (e.name !== 'AbortError' && dispose) streamError(e)
  }
}

function recordTutorialActivity(ended = false) {
  if (id !== tutorialId || !available() || !video.readyState || (!started && !ended)) return
  const position = Math.floor(video.currentTime)
  const chapter = Math.max(0,chapters.findLastIndex(part => part.seconds <= position))
  const key = [chapter,position,ended].join('/')
  if (key === tutorialReported) return tutorialWrite
  tutorialReported = key
  tutorialReportTime = Date.now()
  const member = user
  tutorialWrite = tutorialWrite.then(async () => {
    if (user !== member) return
    try {
      await request('/api/community/activity',{lesson:tutorialId,chapter,position,ended})
    } catch {
      if (tutorialReported === key) tutorialReported = ''
    }
  })
  return tutorialWrite
}

function savePosition() {
  if (id === tutorialId) return recordTutorialActivity()
  if (!started || !available() || !video.readyState || video.ended || id == null) return
  lastPosition = video.currentTime
  return update({seconds:lastPosition})
}

video.onloadedmetadata = () => {
  if (lastPosition > 0 && lastPosition < video.duration) video.currentTime = lastPosition
  $('#duration').textContent = time(video.duration)
}
video.onplaying = () => {
  if (id == null) return
  if (!started) {
    started = true
    savePosition()
  }
  $('#poster').hidden = $('#buffer').hidden = true
  setPlayerState()
}
video.onwaiting = () => { $('#buffer').hidden = video.paused }
video.onpause = () => {
  $('#buffer').hidden = true
  setPlayerState()
  savePosition()
}
video.ontimeupdate = () => {
  if (id != null && video.readyState) timeline(video.currentTime)
  if (id === tutorialId) {
    if (video.readyState >= 2 && !video.seeking && !video.paused) {
      syncChapter()
      if (Date.now() - tutorialReportTime >= 15000) recordTutorialActivity()
    }
    return
  }
  if (Math.abs(video.currentTime - lastPosition) > 5) savePosition()
}
video.onended = async () => {
  started = false
  lastPosition = 0
  if (id === tutorialId) { recordTutorialActivity(true); setPlayerState(); return }
  if (available()) update({complete:true, seconds:0})
  if (document.fullscreenElement) await document.exitFullscreen()
  if (player.classList.contains('expanded')) setExpanded(false)
  endRecap()
}
seek.oninput = () => {
  if (!available()) { timeline(0); return requireAccount() }
  if (!video.readyState) { timeline(lastPosition); return }
  started = true
  $('#poster').hidden = true
  video.currentTime = Number(seek.value)
  timeline(video.currentTime)
  reveal()
}
player.onpointermove = reveal
player.oncontextmenu = event => event.preventDefault()
document.addEventListener('visibilitychange',() => {
  if (document.hidden) savePosition()
})
video.onseeked = () => {
  if (id === tutorialId) syncChapter()
  else if (video.paused) savePosition()
}
window.addEventListener('pagehide',savePosition)
window.onpopstate = () => {
  savePosition()
  route()
}
function syncFullscreen() {
  const expanded = !!document.fullscreenElement || player.classList.contains('expanded')
  const button = action('fullscreen')
  button.innerHTML = icon(expanded ? 'shrink' : 'expand')
  button.setAttribute('aria-label', expanded ? 'Exit fullscreen' : 'Fullscreen')
  button.setAttribute('aria-pressed', String(expanded))
  reveal()
}

function setExpanded(expanded) {
  player.classList.toggle('expanded',expanded)
  syncFullscreen()
}

async function fullscreen() {
  if (document.fullscreenElement) return document.exitFullscreen()
  if (player.classList.contains('expanded')) return setExpanded(false)
  if (document.fullscreenEnabled && player.requestFullscreen) {
    try { await player.requestFullscreen(); return } catch { /* Use the viewport on browsers that decline fullscreen. */ }
  }
  setExpanded(true)
}

function skip(seconds) {
  if (!available() || !Number.isFinite(video.duration)) return
  video.currentTime = Math.max(0,Math.min(video.duration,video.currentTime + seconds))
  reveal()
}

$('#speed').onchange = event => {
  video.defaultPlaybackRate = video.playbackRate = Number(event.target.value)
  reveal()
}
document.onfullscreenchange = syncFullscreen

function move(delta, stayPlaying = false) {
  if (id === tutorialId) {
    const next = chapterIndex + delta
    if (chapters[next]) showTutorial(next, true, stayPlaying && !video.paused)
    return
  }
  const next = id + delta
  if (!lessons[next]) return
  const resume = stayPlaying && !video.paused
  showLesson(next)
  if (resume && available()) play()
}

function profile() {
  openModal('My account', `<h3>${esc(user.name)}</h3><p>${esc(user.email)}<br>${esc(user.phone)}</p>
    <p>Password update due ${user.nextChange} (Manila)</p>
    ${available() && ['admin','subadmin'].includes(user.role) ? '<a class="resource" href="/admin.html">Open staff dashboard</a>' : ''}
    <button class="primary" data-action="password">Change password</button>
    <button class="replay" data-action="logout">Log out</button>`)
}

function resources() {
  openModal('Course resources', `<button class="resource" data-action="tutorial" lang="fil">${icon('play',24)}Tutorial sa Facebook Ads</button>
    <p>Use these Excel worksheets as you follow Mia’s campaign.</p>${[
    ['Ad-Tracker','Ad tracker','Track inquiries, orders and ad spend.'],
    ['Presenter-calculator','Budget calculator','Work out how much you can spend per order.']
  ].map(([file,title,detail])=>`<a class="resource" ${available() ? `download href="/resources/${file}.xlsx"` : 'href="#" data-action="join"'}>
      ${icon('folder',24)}<span>${title}<small>${detail}</small></span>${icon(available() ? 'download' : 'lock')}</a>`).join('')}`)
}

function selectChapter(index) {
  chapterIndex = index
  document.title = chapters[index].title + ' · Tutorial sa Facebook Ads'
  for (const link of $('#tutorial-chapters').querySelectorAll('a')) {
    if (Number(link.dataset.chapter) === index) link.setAttribute('aria-current','true')
    else link.removeAttribute('aria-current')
  }
}

function syncChapter() {
  const current = chapters.findLastIndex(part => part.seconds <= video.currentTime)
  if (current >= 0 && current !== chapterIndex) {
    selectChapter(current)
    history.replaceState(null,'',chapterUrl(current))
  }
}

async function showTutorial(index = 0, push = true, autoplay = false) {
  if (push && location.search !== '?tutorial=' + (index + 1)) history.pushState(null,'',chapterUrl(index))
  if (!available()) {
    showHome(false)
    requireAccount()
    return
  }
  const session = records
  const requested = location.search
  if (!chapters.length) {
    try {
      const response = await fetch('/resources/tutorial')
      if (!response.ok) throw new Error()
      const result = await response.json()
      if (session !== records || location.search !== requested) return
      chapters = result
    } catch {
      if (location.search === requested) {
        showHome(false)
        toast('Hindi mabuksan ang tutorial. Subukan ulit.')
      }
      return
    }
  }
  if (!chapters[index]) {
    index = 0
    history.replaceState(null,'',chapterUrl(index))
  }
  if (id !== tutorialId || !dispose) {
    savePosition()
    resetPlayer()
    id = tutorialId
    $('#tutorial-player').append(player)
    $('#classroom').hidden = $('#home').hidden = true
    $('#tutorial-view').hidden = false
    dialog.close()
    $('nav [data-action=home]').classList.remove('selected')
    action('course').classList.add('selected')
    player.classList.remove('locked')
    $('#watermark').textContent = 'Marketista Files · '+user.email.slice(0,2)+'•••'+user.email.slice(-6)
    $('#poster').hidden = $('#buffer').hidden = true
    $('#duration').textContent = '–:––'
    $('#tutorial-chapters').innerHTML = chapters.map(({seconds,title},i) =>
      `<li><a class="resource" href="${chapterUrl(i)}" data-chapter="${i}"><strong>${time(seconds)}</strong>
        <span><small>Part ${pad(i)}</small>${esc(title)}</span></a></li>`
    ).join('')
    dispose = attachStream(video,id,streamError)
    setPlayerState()
    window.scrollTo(0,0)
  }
  dialog.close()
  selectChapter(index)
  lastPosition = chapters[index].seconds
  if (video.readyState) video.currentTime = lastPosition
  timeline(lastPosition)
  if (autoplay && video.paused) play()
}

async function share() {
  const url = new URL(id === tutorialId ? chapterUrl(chapterIndex) : lessonUrl(id),location.href).href
  try {
    if (navigator.share) await navigator.share({title:document.title,url})
    else { await navigator.clipboard.writeText(url); toast('Video link copied') }
  } catch (e) {
    if (e.name !== 'AbortError') openModal('Share video',`<input readonly aria-label="Video page URL" value="${esc(url)}">`)
  }
}

const actions = {
  community: () => {
    if (!requireAccount() || id == null) return
    const lesson = id, email = user.email
    openCommunity({lesson, title: lesson === tutorialId ? 'Tutorial sa Facebook Ads' : lessons[lesson].title,
      name: user.name, openModal, request, isCurrent: () => dialog.open && id === lesson && available() && user.email === email})
  },
  home: () => showHome(),
  contents: () => $('#contents').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}),
  start: () => {
    if (available()) showLesson(resumeLesson())
    return play()
  },
  grid: () => setLayout('grid'), list: () => setLayout('list'),
  login: () => accountForm('login'), signup: () => accountForm('signup'),
  password: () => accountForm('password'), join:requireAccount, profile, resources, tutorial:showTutorial, share, play,
  logout: async () => {
    await savePosition()
    const session = await request('/api/logout',{})
    dialog.close()
    applySession(session)
    toast('You’re logged out')
  },
  course: () => id == null ? actions.contents() : openModal('Course playlist', rows(lessons.map((_,i) => i))),
  saved: () => {
    if (!requireAccount()) return
    const saved = lessons.map((_,i)=>i).filter(i => record(i).saved)
    openModal('Saved lessons',saved.length ? rows(saved) : '<p>Use the bookmark beside a lesson title to save it here.</p>')
  },
  save: async () => {
    if (!requireAccount()) return
    const saved = !record().saved
    if (await update({saved})) toast(saved ? 'Lesson saved' : 'Removed from saved')
  },
  complete: () => {
    if (!requireAccount()) return
    if (record().complete) return update({complete:false})
    video.pause()
    started = false
    return update({complete:true, seconds:0})
  },
  recap: () => renderTab('recap'),
  read: () => {
    renderTab('recap')
    $('article').scrollIntoView({behavior:matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'})
  },
  notes: () => { if (requireAccount()) renderTab('notes') },
  write: async () => {
    const index = id, note = $('textarea').value
    if (await update({note})) {
      if (drafts.get(index) === note) drafts.delete(index)
      toast('Note saved')
    }
  },
  close: () => dialog.close(),
  replay: () => { dialog.close(); video.currentTime = 0; play() },
  prev: () => move(-1,true),
  next: () => id === lessons.length - 1 ? showHome() : move(1,true),
  sound: () => {
    video.muted = !video.muted
    action('sound').innerHTML = icon(video.muted ? 'muted' : 'volume')
    action('sound').setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute')
  },
  back10: () => skip(-10),
  forward10: () => skip(10),
  fullscreen
}

dialog.oncancel = () => { pendingPlay = false }
document.onclick = async event => {
  if (!(event.target instanceof Element)) return
  if (event.target === dialog) { pendingPlay = false; dialog.close() }
  const target = event.target.closest('[data-lesson],[data-action],[data-chapter]')
  if (!(target instanceof HTMLElement) || !lessons) return
  if (target.hasAttribute('data-chapter') && (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey)) return
  event.preventDefault()
  try {
    if (target.dataset.action === 'close') pendingPlay = false
    if (target.dataset.chapter !== undefined) {
      await showTutorial(Number(target.dataset.chapter),true,true)
    } else if (target.dataset.lesson) {
      showLesson(Number(target.dataset.lesson))
      if (available()) play()
    }
    else await actions[target.dataset.action]()
  } catch (e) { toast(e.message) }
}
document.onkeydown = event => {
  if (!(event.target instanceof Element)) return
  if (event.key === 'Escape' && player.classList.contains('expanded')) return setExpanded(false)
  if (dialog.open || !lessons || id == null || event.target.matches('input,textarea,select') || event.altKey || event.ctrlKey || event.metaKey) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    move(event.key === 'ArrowDown' ? 1 : -1,true)
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault()
    skip(event.key === 'ArrowLeft' ? -10 : 10)
  } else if (event.code === 'Space' && !event.target.closest('button,a,summary')) {
    event.preventDefault()
    play()
  }
}
let touch, wheelTime = 0
player.ontouchstart = event => {
  touch = event.target.closest('.controls') ? null : event.touches[0]
}
player.ontouchend = event => {
  if (!touch) return
  const end = event.changedTouches[0], dy = end.clientY - touch.clientY
  if (Math.abs(dy) > 55 && Math.abs(dy) > Math.abs(end.clientX - touch.clientX)) {
    if (event.cancelable) event.preventDefault()
    move(dy < 0 ? 1 : -1,true)
  }
  touch = null
}
player.onwheel = event => {
  if (event.ctrlKey || Math.abs(event.deltaY) < 30) return
  event.preventDefault()
  if (Date.now() - wheelTime > 650) {
    wheelTime = Date.now()
    move(Math.sign(event.deltaY),true)
  }
}

for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.getAttribute('data-icon'))
try {
  const [catalog,session] = await Promise.all([request('/lessons.json'),request('/api/me')])
  lessons = catalog
  applySession(session)
  setInterval(async () => {
    if (!available()) return
    if (Date.now() >= Date.parse(user.nextChange + 'T00:00:00+08:00')) {
      video.pause()
      const state = await request('/api/me')
      if (!state.user || state.user.needsChange) applySession(state)
    }
  },15000)
} catch {
  openModal('Unable to load the course','<p>Check your connection and reload the page.</p><a class="primary" href="/">Reload</a>')
}
