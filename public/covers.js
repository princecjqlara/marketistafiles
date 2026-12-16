// All artwork uses a 640 × 360 print area. Leave the lower right clear for runtime.
const ink = '#141420', paper = '#fff2ce', blue = '#224cdb', red = '#f3412d', gold = '#ffcf30'
const block = (x,y,w,h,fill,r=0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`
const circle = (x,y,r,fill) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
const draw = (d,fill,stroke='none',width=0) => `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${width}" stroke-linejoin="round" stroke-linecap="round"/>`
const line = (d,color=ink,w=6) => draw(d,'none',color,w)
const repeat = (n,fn) => Array.from({length:n},(_,i)=>fn(i)).join('')
const group = (transform,parts) => `<g transform="${transform}">${parts}</g>`
const rotate = (deg,x,y,parts) => group(`rotate(${deg} ${x} ${y})`,parts)
const bg = color => block(0,0,640,360,color)
function type(str,x,y,size,color,width,font='Anton') {
  return `<text x="${x}" y="${y}" textLength="${width}" lengthAdjust="spacingAndGlyphs" font-family="${font},sans-serif" font-size="${size}" font-weight="${font==='Anton' ? 400 : 850}" fill="${color}">${str}</text>`
}
const label = (str,x,y,size,color,width) => type(str,x,y,size,color,width,'DM')
const star = (x,y,r,fill) => group(`translate(${x},${y}) scale(${r/50})`,draw('M0 -50Q4 -4 46 0Q4 4 0 50Q-4 4 -46 0Q-4 -4 0 -50',fill))
const ring = (x,y,rx,ry,color) => rotate(-9,x,y,
  `<ellipse cx="${x}" cy="${y}" rx="${rx}" ry="${ry}" fill="none" stroke="${color}" stroke-width="8"/>` +
  line(`M${x-rx+5} ${y+16} q-28 -${ry+32} ${rx+42} -${ry+13}`,color,4))
const barcode = (x,y,height,count) => repeat(count,i=>block(x+i*6,y,[2,5,3,1,4,2,2,4,1][i%9],height,ink))

function receipt() {
  return rotate(10,483,159,block(371,-20,234,333,ink)+
    draw('M360 -20H594V300'+repeat(13,()=> 'l-9 -9 -9 9')+'Z',paper)+
    label('MIA’S BURGERS',379,43,22,ink,196)+
    line('M378 58h193M378 196h193',ink,3)+
    label('AD A',381,100,23,ink,63)+label('1 sale',488,100,21,ink,81)+
    label('AD B',381,157,23,ink,63)+label('6 sales',475,157,24,ink,95)+
    ring(521,149,64,30,red)+barcode(383,221,38,31))
}

function alarm() {
  return rotate(-16,150,178,
    line('M74 280l-30 48m188-48 29 48M53 75l-8-9m201 8 12-14M150 41V15m-22 0h44',ink,17)+
    draw('M-6 80Q-8 -11 88 2ZM212 2Q310 -11 306 80Z',ink)+
    circle(150,179,144,ink)+circle(150,179,133,red)+circle(150,179,114,ink)+circle(150,179,106,paper)+
    repeat(12,i=>rotate(i*30,150,179,line('M150 84v12',ink,i%3?4:9)))+
    line('M117 223l33-44 62 71',ink,12)+line('M144 194l35-99',red,5)+circle(150,179,11,red))
}

function calculator() {
  return rotate(-11,418,163,block(174,43,496,410,ink,35)+block(182,34,479,399,paper,30)+
    block(199,53,446,144,ink,13)+block(210,64,425,122,'#ccfa81',9)+
    label('₱900',276,163,101,ink,299)+
    repeat(8,i=>{const x=207+i%4*103,y=215+Math.floor(i/4)*93
      return block(x+3,y+6,90,76,ink,12)+block(x,y,90,76,i%4===3?red:'#ffcf30',12)+label('789÷456×'[i],x+27,y+55,49,ink,36)
    }))
}

const layouts = [
  // 1 — Two results on one till slip.
  () => bg(blue)+star(26,38,15,paper)+star(318,198,26,gold)+
    type('6X',48,231,243,ink,258)+type('6X',39,223,243,paper,258)+receipt()+
    rotate(-6,188,277,block(6,242,385,86,gold)+type('ANG BUMILI?!',22,310,68,ink,349)),
  // 2 — Alarm clock and response deadline.
  ([a,b]) => bg('#ffae26')+repeat(8,i=>block(0,i*50,640,2,'#f89018'))+
    alarm()+rotate(5,455,175,type(a,311,150,113,ink,289)+type(b,310,295,156,red,179)+
    line('M532 197l45-23m-50 55 66 1m-75 39 42 16',ink,9)),
  // 3 — A torn strip from the accounts ledger.
  ([a,b]) => bg('#ff5f49')+repeat(7,i=>block(0,18+i*55,640,2,'#e84735'))+
    type(b,34,274,205,ink,569)+
    rotate(-5,304,61,draw('M-12 10l94 5 32-4 186 8 40-5 152 4 75-5 92 4v72l-45-4-89 7-121-6-96 5-100-4-54 5-74-6-92 7Z',paper)+label(a,121,75,65,ink,392))+
    line('M59 313q158-44 412-20M125 328q90-21 246-20',gold,9),
  // 4 — Spliced film, backwards.
  ([a,b]) => bg('#c5a6ff')+
    rotate(-12,320,172,block(-40,55,730,243,ink)+
      repeat(19,i=>block(-23+i*39,64,23,18,paper,3)+block(-23+i*39,270,23,18,paper,3))+
      block(149,92,353,167,'#3b2386')+
      type(a,162,170,80,paper,326)+type(b,164,243,70,'#c7ff60',323)+
      draw('M76 174l51-37v75zm-56 0 51-37v75zM554 174l51-37v75z',paper))+
    line('M40 69Q103 1 229 37l-32-21m32 21-36 15',ink,8),
  // 5 — Opposing counts printed on two halves of a split poster.
  () => bg('#1961dc')+draw('M345 0H640V360H272Z',paper)+
    type('200',21,205,166,paper,238)+label('LIKES',54,273,46,paper,180)+
    type('0',402,209,203,red,123)+label('ORDERS',360,270,43,ink,216)+
    circle(316,176,42,ink)+label('vs',289,187,38,paper,54),
  // 6 — Underdog fight bill.
  () => bg('#ff7041')+draw('M0 0H640L0 360Z',ink)+
    rotate(-11,307,178,label('₱300',40,142,104,paper,246)+label('₱900',359,274,102,ink,231))+
    circle(316,173,53,gold)+type('VS',282,202,67,ink,68)+
    rotate(-7,143,277,block(14,254,257,51,paper)+label('SINO ANG PANALO?',24,289,24,ink,236)),
  // 7 — Shop calculator.
  () => bg('#006956')+calculator()+
    rotate(-9,147,108,block(-20,39,250,86,ink)+type('KASYA BA',14,106,63,paper,201)+
      block(35,148,136,76,red)+type('ANG',50,207,58,paper,105))+
    star(75,293,46,gold),
  // 8 — Misrouted airmail.
  ([a,b]) => bg(paper)+repeat(14,i=>rotate(28,i*50,180,block(i*50-100,-56,25,459,i%2?blue:red)))+
    block(19,20,602,320,paper)+line('M20 23l300 197L619 23M20 337l219-171m380 171L404 166','#cfbb94',5)+
    circle(551,81,39,blue)+type('!',543,106,61,paper,17)+
    rotate(-9,300,171,block(74,63,437,222,red,8)+block(81,70,423,208,paper,6)+block(87,76,411,196,red,4)+
      type(a,116,168,92,paper,350)+type(b,119,254,86,paper,345)),
  // 9 — Three marked-up test cards.
  ([a,b]) => bg('#ffdb46')+label(a+' '+b,37,78,62,ink,568)+
    ['A','B','C'].map((letter,i)=>rotate([-8,4,12][i],133+i*178,216,
      block(63+i*178,115,155,201,ink,8)+block(56+i*178,108,155,201,i===1?'#bdff64':paper,8)+
      type(letter,91+i*178,285,175,ink,84))).join('')+
    ring(306,209,96,118,red)+line('M350 223l23 28 60-104',red,12),
  // 10 — A familiar unanswered inquiry.
  () => bg('#a994ec')+circle(68,80,37,ink)+circle(68,70,13,paper)+draw('M46 100q22-35 44 0q-21 23-44 0',paper)+
    draw('M117 79Q117 42 159 42H459Q497 42 497 79V127Q497 161 456 161H161L100 177L117 142Z',ink)+
    label('HM po?',148,132,96,paper,312)+
    draw('M196 220Q196 180 237 180H556Q598 180 598 219V245L615 285L567 277H234Q196 277 196 244Z',paper)+
    label('Seen.',233,254,79,ink,211)+line('M475 236l19 15 38-46m-23 33 14 13 40-46',blue,9),
  // 11 — Sales up, take-home down.
  ([a,b]) => bg('#102e2b')+repeat(11,i=>line('M'+(i*64)+' 0v360','#29504b',2))+
    repeat(6,i=>line('M0 '+(i*64)+'h640','#29504b',2))+
    type(a,136,104,89,'#d4ff77',454)+type(b,33,316,92,paper,425)+
    line('M-13 52L93 138 168 116 284 211 353 151 579 261M570 195l9 66-71 10','#ff6546',18),
  // 12 — A flip calendar with a seven-day challenge.
  () => bg('#ff9074')+rotate(7,157,181,
    block(38,48,261,293,ink,17)+block(27,38,261,293,paper,17)+block(27,38,261,68,red,15)+
    repeat(4,i=>block(58+60*i,16,18,56,ink,9))+type('7',84,307,209,ink,142))+
    type('DAYS,',324,124,106,ink,262)+type('ANO NA?',322,229,94,ink,292)+
    line('M331 261q84-16 207-8',paper,10)+star(383,310,32,paper)
]

export function artwork(index,hook) {
  return `<svg class="picture" viewBox="0 0 640 360" aria-hidden="true" focusable="false">${layouts[index](hook)}</svg>`
}
