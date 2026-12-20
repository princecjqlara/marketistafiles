import { readdirSync } from 'node:fs'
import { join } from 'node:path'

export function videoSources() {
  const dir = join(import.meta.dirname, 'Masterclass-v11', 'Motion-Cut')
  const names = readdirSync(dir).filter(name => /^\d\d-.*\.mp4$/.test(name)).sort()
  if (names.length !== 12 || names.some((name,i) => parseInt(name,10) !== i)) {
    throw Error('Check the numbered videos in Masterclass-v11/Motion-Cut.')
  }
  return [...names.map(name => join(dir,name)),
    join(import.meta.dirname,'screenstutorial','PH-Guide','Facebook-Ads-Taglish.mp4')]
}
