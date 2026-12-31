const paths = {
  cube: 'M12 2 3 7v10l9 5 9-5V7ZM3 7l9 5 9-5M12 12v10M7.5 4.5l9 5',
  check: 'M20 6l-11 11-5-5 M21 12a9 9 0 1 1-6-8.5',
  plus: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2M12 8v8M8 12h8',
  book: 'M5 3h14v18H6a3 3 0 0 1 0-6h13M3 18V5a2 2 0 0 1 2-2M8 7h6M8 11h5',
  down: 'M6 9l6 6 6-6',
  external: 'M6 18 18 6M6 6h12v12',
  upload: 'M12 16V3m-5 5 5-5 5 5M4 14v5q0 2 2 2h12q2 0 2-2v-5',
  download: 'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  lock: 'M5 10h14v11H5ZM8 10V7a4 4 0 0 1 8 0v3M12 14v3',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 11v6M12 7v.5',
  arrow: 'M4 12h16m-6-6 6 6-6 6',
}
export function icon(name) {
  return (
    '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="' +
    paths[name] +
    '"/></svg>'
  )
}
for (const el of document.querySelectorAll('[data-icon]')) el.innerHTML = icon(el.dataset.icon)
