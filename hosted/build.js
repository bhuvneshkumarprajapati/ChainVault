import { build } from 'esbuild'
import { cpSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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
  .replace('GitHub ↗', 'GitHub')
  .replace(
    'href="privacy.html"',
    'href="https://github.com/bhuvneshkumarprajapati/ChainVault#privacy"',
  )
const assets = {
  '/index.html': ['text/html; charset=utf-8', html],
  '/app.min.js': ['text/javascript; charset=utf-8', read('app.min.js')],
  '/app.css': [
    'text/css',
    read('app.css') +
      '\n#submit svg,.chainAction svg,#viewProof svg:last-child,.record i{display:none}select{appearance:none;background-image:linear-gradient(45deg,transparent 50%,#635979 50%),linear-gradient(135deg,#635979 50%,transparent 50%);background-position:calc(100% - 19px) 50%,calc(100% - 14px) 50%;background-size:5px 5px;background-repeat:no-repeat;padding-right:30px}',
  ],
  '/assets/sample.pdf': ['application/pdf', readFileSync('assets/sample.pdf').toString('base64')],
}
for (const name of ['mark', 'seal'])
  assets['/assets/' + name + '.svg'] = ['image/svg+xml', read('assets/' + name + '.svg')]
mkdirSync('dist/server', { recursive: true })
const input = read('hosted/worker.js').replace(
  "import assets from './assets.generated.json'",
  'const assets=' + JSON.stringify(assets),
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
