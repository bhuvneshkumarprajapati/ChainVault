import { build } from 'esbuild'
import { cpSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
const read = (path) => readFileSync(path, 'utf8')
const html = read('index.html')
  .replace('<html lang="en">', '<html lang="en" data-registry="server">')
  .replace(
    /<details><summary>Setting up your own registry\?<\/summary>.*?<\/details>/,
    '<p class="small">Use your hosted issuer key. Keys for local registries work only on the server that created them.</p>',
  )
  .replaceAll('Local Ethereum', 'Private Ethereum')
  .replace('a local Ethereum chain', 'a private Ethereum chain')
  .replace('its local chain', 'its private chain')
const assets = {
  '/index.html': ['text/html; charset=utf-8', html],
  '/app.min.js': ['text/javascript; charset=utf-8', read('app.min.js')],
  '/app.css': ['text/css', read('app.css')],
  '/assets/manrope.woff2': ['font/woff2', readFileSync('assets/manrope.woff2').toString('base64')],
  '/assets/sample.pdf': ['application/pdf', readFileSync('assets/sample.pdf').toString('base64')],
}
for (const name of ['mark', 'seal', 'vault'])
  assets['/assets/' + name + '.svg'] = ['image/svg+xml', read('assets/' + name + '.svg')]
mkdirSync('dist/server', { recursive: true })
const input = read('hosted/worker.js').replace(
  "import assets from './assets.generated.json'",
  () => 'const assets=' + JSON.stringify(assets),
)
await build({
  stdin: { contents: input, resolveDir: 'hosted' },
  bundle: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  minify: true,
  outfile: 'dist/server/index.js',
  legalComments: 'eof',
})
cpSync('drizzle', 'dist/drizzle', { recursive: true })
if (existsSync('.openai/hosting.json')) {
  mkdirSync('dist/.openai', { recursive: true })
  cpSync('.openai/hosting.json', 'dist/.openai/hosting.json')
}
console.log('Built the Worker, client assets and D1 migrations.')
