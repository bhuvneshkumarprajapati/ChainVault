import { readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs'
import solc from 'solc'
import { build } from 'esbuild'

const file = 'DocumentRegistry.sol'
const input = {
  language: 'Solidity',
  sources: { [file]: { content: readFileSync('contracts/' + file, 'utf8') } },
  settings: {
    optimizer: { enabled: true, runs: 200 },
    evmVersion: 'paris',
    outputSelection: {
      '*': { '*': ['abi', 'evm.bytecode.object', 'evm.deployedBytecode.object'] },
    },
  },
}
const output = JSON.parse(solc.compile(JSON.stringify(input)))
for (const error of output.errors || []) {
  if (error.severity === 'error') throw Error(error.formattedMessage)
  console.warn(error.formattedMessage)
}
const { abi, evm } = output.contracts[file].DocumentRegistry
mkdirSync('.artifacts', { recursive: true })
writeFileSync(
  '.artifacts/registry.json',
  JSON.stringify({
    abi,
    bytecode: '0x' + evm.bytecode.object,
    runtime: '0x' + evm.deployedBytecode.object,
  }),
)
// Compile the local operator contract separately to keep the original wallet
// registry metadata and runtime stable for previously deployed versions.
const proofFile = 'RegistryProofs.sol'
const proofOutput = JSON.parse(
  solc.compile(
    JSON.stringify({
      ...input,
      sources: { [proofFile]: { content: readFileSync('contracts/' + proofFile, 'utf8') } },
    }),
  ),
)
for (const message of proofOutput.errors || []) {
  if (message.severity === 'error') throw Error(message.formattedMessage)
}
const proof = proofOutput.contracts[proofFile].RegistryProofs
writeFileSync(
  '.artifacts/proofs.json',
  JSON.stringify({
    abi: proof.abi,
    bytecode: '0x' + proof.evm.bytecode.object,
    runtime: '0x' + proof.evm.deployedBytecode.object,
  }),
)
const engineBuild = await build({
  metafile: true,
  entryPoints: ['server/engine.js'],
  outfile: 'server/evm.cjs',
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  bundle: true,
  minify: true,
  legalComments: 'eof',
  logLevel: 'info',
})

// Include licenses of all bundled runtime packages, including nested versions.
const dirs = new Set(
  Object.keys(Object.values(engineBuild.metafile.outputs)[0].inputs)
    .map((path) => path.match(/^.*node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
)
const noticesByText = new Map()
for (const dir of [...dirs].sort()) {
  const filename = readdirSync(dir).find((name) => /^(license|licence|copying)(\.|$)/i.test(name))
  if (!filename) throw Error('Missing license in ' + dir)
  const license = readFileSync(dir + '/' + filename, 'utf8')
    .replaceAll('\r', '')
    .replace(/[ \t]+$/gm, '')
    .trim()
  const name = dir.split('node_modules/').at(-1)
  if (!noticesByText.has(license)) noticesByText.set(license, new Set())
  noticesByText.get(license).add(name)
}
const engineNotices = [...noticesByText]
  .map(([license, names]) => [...names].join(', ') + '\n' + license)
  .join('\n\n')
writeFileSync(
  'server/evm.cjs',
  '/* Third-party notices\n' + engineNotices.replaceAll('*/', '* /') + '\n*/\n',
  { flag: 'a' },
)

const notices = [
  'pdfjs-dist/LICENSE',
  'pkijs/LICENSE',
  'asn1js/LICENSE',
  '@peculiar/utils/LICENSE',
  'bytestreamjs/LICENSE',
  'pkijs/node_modules/@noble/hashes/LICENSE',
  'ethers/LICENSE.md',
  '@adraffy/ens-normalize/LICENSE',
  '@noble/curves/LICENSE',
  '@noble/hashes/LICENSE',
  'aes-js/LICENSE.txt',
  'tslib/LICENSE.txt',
  'qrcode/license',
  'jsqr/LICENSE',
  'dijkstrajs/LICENSE.md',
]
  .map((path) => path + '\n' + readFileSync('node_modules/' + path, 'utf8').trim())
  .join('\n\n')
  .replaceAll('*/', '* /')
  .replace(/[ \t]+$/gm, '')
  .replaceAll('\r', '')

// Use a real test signature and a one-byte edit in the two examples.
const changed = readFileSync('test/fixtures/signed.pdf')
const sample = changed.indexOf('Sample 123')
if (sample < 0) throw Error('Signed example text not found')
changed[sample + 7] = '9'.charCodeAt(0)
writeFileSync('.artifacts/changed.pdf', changed)

const scanner = await build({
  entryPoints: ['src/scan-worker.js'],
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'esm',
  target: 'es2022',
  write: false,
  legalComments: 'eof',
})
await build({
  loader: { '.pdf': 'binary' },
  define: { __CV_SCAN_WORKER__: JSON.stringify(scanner.outputFiles[0].text) },
  footer: { js: '/* Third-party notices\n' + notices + '\n*/' },
  entryPoints: ['src/app.js'],
  outfile: 'app.min.js',
  bundle: true,
  minify: true,
  platform: 'browser',
  target: 'es2022',
  legalComments: 'eof',
  logLevel: 'info',
})

// A portable copy of the workspace, including the sample and QR encoder.
// No local path or API credentials are embedded.
const uri = (name, type) => 'data:' + type + ';base64,' + readFileSync(name).toString('base64')
let html = readFileSync('index.html', 'utf8')
  .replace(
    '<head>',
    () =>
      '<head>\n<!--\n' +
      readFileSync('assets/Manrope-LICENSE.txt', 'utf8').replaceAll('--', '- -') +
      '\n-->',
  )
  .replace(
    '<link rel="stylesheet" href="app.css">',
    () =>
      '<style>' +
      readFileSync('app.css', 'utf8').replace(
        'assets/manrope.woff2',
        uri('assets/manrope.woff2', 'font/woff2'),
      ) +
      '</style>',
  )
  .replace('<script defer src="app.min.js"></script>', '')
  .replaceAll('assets/mark.svg', uri('assets/mark.svg', 'image/svg+xml'))
  .replace('assets/seal.svg', uri('assets/seal.svg', 'image/svg+xml'))
  .replace('assets/sample.pdf', uri('assets/sample.pdf', 'application/pdf'))
  .replace('assets/vault.svg', uri('assets/vault.svg', 'image/svg+xml'))
  .replace(
    '</body>',
    () =>
      '<script>' +
      readFileSync('app.min.js', 'utf8').replace(/<\/script/gi, '<\\/script') +
      '\n</script></body>',
  )
writeFileSync('.artifacts/ChainVault.html', html)

const checker = html.replace('<html lang="en">', '<html lang="en" data-start="check">')
writeFileSync('.artifacts/ChainVault-Check.html', checker)
writeFileSync('ChainVault-Check.html', checker)
