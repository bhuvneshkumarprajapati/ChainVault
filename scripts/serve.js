import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'

const types = {
  html: 'text/html',
  js: 'text/javascript',
  css: 'text/css',
  svg: 'image/svg+xml',
  woff2: 'font/woff2',
  webp: 'image/webp',
  pdf: 'application/pdf',
}
const port = Number(process.env.PORT || 8099)
createServer(async (req, res) => {
  try {
    const path = req.url.split('?')[0]
    const name = path === '/' ? 'index.html' : path.slice(1)
    if (!/^(?:assets\/)?[a-zA-Z0-9_.-]+$/.test(name) || name.startsWith('.')) throw Error()
    const type = types[name.split('.').pop()]
    if (!type) throw Error()
    const bytes = await readFile(name)
    res.writeHead(200, {
      'Content-Type': type,
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    })
    res.end(bytes)
  } catch {
    res.writeHead(404).end('Not found')
  }
}).listen(port, '127.0.0.1', () => console.log('ChainVault running at http://127.0.0.1:' + port))
