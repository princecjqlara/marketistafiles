export const lifetime = 20 * 60 * 1000

export function playlist({durations},token) {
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
