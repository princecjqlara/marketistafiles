import { mkdirSync, existsSync, writeFileSync, readFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { videoSources } from './video-sources.mjs'
import { execFileSync } from 'node:child_process'

const durations = []
for (const [index,input] of videoSources().entries()) {
  const dir = resolve('.stream-cache/cloud', String(index))
  mkdirSync(dir,{recursive:true})
  const marker = join(dir,'ready')
  if (!existsSync(marker)) {
    console.log('Encoding',index)
    const codec = process.env.USE_NVENC === '1'
      ? ['-c:v','h264_nvenc','-preset','p5','-forced-idr','1']
      : ['-c:v','libx264','-preset','fast','-sc_threshold','0']
    execFileSync(process.env.FFMPEG || 'ffmpeg',[
      '-nostdin','-y','-hide_banner','-loglevel','error','-i',input,
      '-map','0:v:0','-map','0:a:0','-vf','fps=30,scale=720:1280:flags=lanczos',
      ...codec,'-profile:v','high','-level:v','4.2','-b:v','1420k','-maxrate','1850k','-bufsize','2800k',
      '-g','120','-force_key_frames','expr:gte(t,n_forced*4)','-c:a','aac','-b:a','96k',
      '-f','hls','-hls_segment_type','fmp4','-hls_time','4','-hls_playlist_type','vod',
      '-hls_segment_filename','%d.m4s','stream.m3u8'
    ],{cwd:dir,windowsHide:true})
    writeFileSync(marker,basename(input))
  }
  const playlist = readFileSync(join(dir,'stream.m3u8'),'utf8')
  const parts = Array.from(playlist.matchAll(/^#EXTINF:([\d.]+),/gm),m => Number(m[1]))
  if (!parts.length || !playlist.includes('#EXT-X-ENDLIST')) throw Error('Incomplete lesson '+index)
  durations.push(parts)
}
writeFileSync('streams.json',JSON.stringify(durations,null,0)+'\n')
console.log('Packaged',durations.length,'videos')
