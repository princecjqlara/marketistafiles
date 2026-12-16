// The Motion Cut is H.264 High 4.2 + AAC-LC. Keep only a small window in memory.
const codecs = 'video/mp4; codecs="avc1.64002a,mp4a.40.2"'

export function attachStream(video,id,onError) {
  const path = '/watch/' + id + '/stream.m3u8'
  const controller = new AbortController()
  const {signal} = controller
  function fail(error) {
    if (signal.aborted) return
    controller.abort()
    video.pause()
    onError(error)
  }

  video.addEventListener('error',() => fail(new Error('Playback failed.')), {signal})
  if (!window.MediaSource?.isTypeSupported(codecs) || !window.crypto?.subtle) {
    // Native HLS handles decryption, buffering and seeking on iPhone.
    video.src = path
    return () => controller.abort()
  }

  const source = new MediaSource()
  const url = URL.createObjectURL(source)
  let buffer, segments, base, key, busy = false
  const loaded = new Set()

  async function request(uri) {
    let response = await fetch(uri,{signal,cache:'no-store'})
    if (response.status === 429) {
      await new Promise(resolve => setTimeout(resolve,2000))
      response = await fetch(uri,{signal,cache:'no-store'})
    }
    if (!response.ok) throw Object.assign(new Error('Stream unavailable'),{status:response.status})
    return response
  }

  async function authorize() {
    const text = await (await request(path)).text()
    base = text.match(/#EXT-X-KEY:METHOD=AES-128,URI="([^"]+)key"/)[1]
    const bytes = await (await request(base+'key')).arrayBuffer()
    key = await crypto.subtle.importKey('raw',bytes,'AES-CBC',false,['decrypt'])
    let total = 0
    segments = Array.from(text.matchAll(/^#EXTINF:([\d.]+),/gm),m => total += Number(m[1]))
    return total
  }

  async function fetchPart(index) {
    let response
    try {
      response = await request(base+index+'.m4s')
    } catch (err) {
      if (err.status !== 403) throw err
      await authorize() // A long pause may outlive the playback grant.
      response = await request(base+index+'.m4s')
    }
    const iv = new Uint8Array(16)
    new DataView(iv.buffer).setUint32(12,index)
    return crypto.subtle.decrypt({name:'AES-CBC',iv},key,await response.arrayBuffer())
  }

  async function pump() {
    if (busy || signal.aborted || !buffer || buffer.updating || source.readyState === 'closed') return
    busy = true
    try {
      const time = video.currentTime
      // The prior fragment can contain the first audio sample for this keyframe.
      let index = segments.findIndex(end => end > time - 0.05)
      if (index < 0) return
      if (loaded.size >= 6) {
        const stale = [...loaded].find(i => i < index - 1 || i > index + 3)
        if (stale !== undefined) {
          loaded.delete(stale)
          buffer.remove(stale ? segments[stale-1] : 0, segments[stale])
          return
        }
      }
      while (loaded.has(index)) index++
      if (index === segments.length) {
        if (source.readyState === 'open') source.endOfStream()
        return
      }
      if (index && segments[index-1] > time + (video.paused ? 0.1 : 7)) return
      const bytes = await fetchPart(index)
      if (signal.aborted) return
      buffer.appendBuffer(bytes)
      loaded.add(index)
    } catch (error) {
      fail(error)
    } finally {
      busy = false
    }
  }

  source.addEventListener('sourceopen', async () => {
    try {
      const duration = await authorize()
      const init = await (await request(base+'init.mp4')).arrayBuffer()
      if (signal.aborted) return
      source.duration = duration
      buffer = source.addSourceBuffer(codecs)
      buffer.addEventListener('updateend',pump,{signal})
      video.addEventListener('seeking',pump,{signal})
      video.addEventListener('play',pump,{signal})
      video.addEventListener('timeupdate',pump,{signal})
      buffer.appendBuffer(init)
    } catch (error) { fail(error) }
  }, {once:true,signal})
  video.src = url
  return () => {
    controller.abort()
    URL.revokeObjectURL(url)
  }
}
