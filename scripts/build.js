import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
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
const notices = [
  'ethers/LICENSE.md', '@adraffy/ens-normalize/LICENSE', '@noble/curves/LICENSE',
  '@noble/hashes/LICENSE', 'aes-js/LICENSE.txt', 'tslib/LICENSE.txt', 'qrcode/license',
  'dijkstrajs/LICENSE.md',
].map(path => path + '\n' + readFileSync('node_modules/' + path, 'utf8').trim())
  .join('\n\n').replaceAll('*/', '* /').replace(/[ \t]+$/gm, '').replaceAll('\r', '')

await build({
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
    '<link rel="stylesheet" href="app.css">',
    () => '<style>' + readFileSync('app.css', 'utf8') + '</style>',
  )
  .replace('<script defer src="app.min.js"></script>', '')
  .replaceAll('assets/mark.svg', uri('assets/mark.svg', 'image/svg+xml'))
  .replace('assets/seal.svg', uri('assets/seal.svg', 'image/svg+xml'))
  .replace('assets/sample.pdf', uri('assets/sample.pdf', 'application/pdf'))
  .replace('href="odoo.html"', 'href="https://chainvault.odoo.com/"')
  .replace(
    'href="privacy.html"',
    'href="https://github.com/bhuvneshkumarprajapati/ChainVault#privacy"',
  )
  .replace('href="contactus.html"', 'href="https://chainvault.odoo.com/contactus"')
  .replace(
    '</body>',
    () =>
      '<script>' +
      readFileSync('app.min.js', 'utf8').replace(/<\/script/gi, '<\\/script') +
      '\n</script></body>',
  )
writeFileSync('.artifacts/ChainVault.html', html)
