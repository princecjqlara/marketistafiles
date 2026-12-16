const icons = {
  home:'<path d="m3 10 9-7 9 7v9q0 2-2 2h-4v-7H9v7H5q-2 0-2-2z"/>',
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  rows:'<path d="M8 5h13M8 12h13M8 19h13M3 5h.5M3 12h.5M3 19h.5"/>',
  play: '<path fill="currentColor" stroke="none" d="M5 4.4a1.7 1.7 0 0 1 2.6-1.5l13 7.6a1.7 1.7 0 0 1 0 3l-13 7.6A1.7 1.7 0 0 1 5 19.6z"/>',
  pause:'<path stroke-width="5" d="M7 5v14M17 5v14"/>',
  learn:'<rect x="2" y="4" width="20" height="16" rx="4"/><path fill="currentColor" stroke="none" d="M10 8v8l6-4z"/>',
  saved:'<path d="M6 21V5q0-2 2-2h8q2 0 2 2v16l-6-4z"/>',
  folder:'<path d="M2 7V5a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7Zm0 3h20"/>',
  list:'<path d="M3 5h18M3 12h10M3 19h10"/><path fill="currentColor" d="m17 12 5 3.5-5 3.5z"/>',
  up:'<path d="m6 15 6-6 6 6"/>',
  down:'<path d="m6 9 6 6 6-6"/>',
  right:'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  close:'<path d="m6 6 12 12M6 18 18 6"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  done:'<circle cx="12" cy="12" r="9.5"/><path d="m8 12 2.5 2.5 5.5-5.5"/>',
  clock:'<circle cx="12" cy="12" r="9.5"/><path d="M12 7v5l3 2"/>',
  share:'<path d="M5 12V19Q5 21 7 21H17Q19 21 19 19V12M12 15V3M7 8L12 3L17 8"/>',
  book:'<path d="M12 6Q7 3 2 5V19Q7 17 12 20Q17 17 22 19V5Q17 3 12 6V20"/>',
  note:'<path d="M11 4H5Q3 4 3 6v13q0 2 2 2h13q2 0 2-2v-6M17 4l3 3m-9.5 9-4 1 1-4L18 2.5a2.1 2.1 0 0 1 3 3z"/>',
  volume:'<path d="M3 9h4l5-5v16l-5-5H3zM16 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"/>',
  muted:'<path d="M3 9h4l5-5v16l-5-5H3zM16 9l6 6m-6 0 6-6"/>',
  expand:'<path d="M4 9V4h5m6 0h5v5m0 6v5h-5M9 20H4v-5"/>',
  shrink:'<path d="M9 4v5H4m16 0h-5V4m0 16v-5h5M4 15h5v5"/>',
  bars:'<path stroke-width="2.6" d="M4 10v4M9 5v14m5-11v8m5-10v12"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M3 16v4h18v-4"/>',
  coin:'<ellipse cx="10" cy="6" rx="7.5" ry="3"/><path d="M2.5 6v4c0 1.7 3 3 7.5 3m7.5-7v3m-15 1v4c0 1.6 3 3 6 3"/><circle cx="16.5" cy="16" r="5.5"/><path d="M16.5 14v4"/>',
  chat:'<path d="M19 11a8 8 0 0 1-8.5 7.5L4 21l1-5A8 8 0 1 1 19 11Z"/><path d="M8 9h7M8 13h4"/>',
  chart:'<path stroke-width="2.8" d="M5 19v-4m7 4v-8m7 8V6"/><path d="m3 10 7-7m-5 0h5v5"/>',
  goal:'<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v4m10-4v4M3 10h18M8 15h3"/>',
  bulb:'<path d="M9 17c0-3-4-4-4-8a7 7 0 1 1 14 0c0 4-4 5-4 8zM10 21h4"/>',
  user:'<circle cx="12" cy="8" r="4"/><path d="M4 21a8 7 0 0 1 16 0"/>',
  lock:'<rect x="4" y="10" width="16" height="11" rx="3"/><path d="M7 10V7a5 5 0 0 1 10 0v3m-5 4v3"/>'
}

export function icon(name, size = 20) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" stroke="currentColor" fill="none" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`
}
