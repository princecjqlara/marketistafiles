const video = 'https://drive.google.com/file/d/1V2jN0bUEsJFbpIrqqP_lsckfsXnVJiqL/view?usp=sharing'

export const tutorial = [
  [0, 'Mga app at website para sa ads'],
  [114, 'Ayusin ang budget at bayad'],
  [441, 'I-pause o i-on ang ads'],
  [514, 'Gumawa ng business portfolio at ad account'],
  [825, 'Magbigay ng access sa Page'],
  [891, 'Mag-invite at pumili ng permissions'],
  [967, 'I-track ang orders at leads'],
  [1063, 'Gumawa ng sales campaign gamit ang CBO'],
].map(([seconds, title]) => ({seconds, title, url: video + '&t=' + seconds + 's'}))
