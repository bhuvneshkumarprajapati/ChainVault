// Verify the signed snapshot offline. An old export cannot prove current status.
import { createHash } from 'node:crypto'
import { readFileSync, createReadStream, statSync } from 'node:fs'
import engine from '../server/evm.cjs'

const [jsonPath, documentPath, contract] = process.argv.slice(2)
if (!jsonPath || !documentPath || !/^0x[0-9a-f]{40}$/i.test(contract)) {
  console.error('Usage: node scripts/verify.js proof.json document.pdf <trusted-contract-address>')
  process.exitCode = 2
} else {
  try {
    if (statSync(jsonPath).size > 65536) throw Error('Oversized proof')
    const record = JSON.parse(readFileSync(jsonPath, 'utf8'))
    const hash = createHash('sha256')
    for await (const chunk of createReadStream(documentPath)) hash.update(chunk)
    if ('0x' + hash.digest('hex') !== record.digest) throw Error('Different document')
    await engine.verifyProof(record, {
      contract: contract.toLowerCase(),
      operator: record.proof.operator,
      chainId: engine.chainId,
    })
    console.log('File and operator signature verified for issuer', JSON.stringify(record.issuer))
    if (record.proof.revoke) console.log('This proof contains a signed revocation.')
    console.log(
      'Check the registry for current status. This snapshot cannot establish freshness or block inclusion.',
    )
  } catch {
    console.error(
      'Verification failed. Check the document, proof file and trusted contract address.',
    )
    process.exitCode = 1
  }
}
