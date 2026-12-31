import { Transaction, id, getCreateAddress } from 'ethers'

// Independently check the operator signature and bytes represented by the
// server's receipt. Trust in the operator still requires a trusted address.
export async function verifyProof(record, chain) {
  const { proof } = record
  const check = (ok) => {
    if (!ok) throw Error('Blockchain proof mismatch. Do not rely on this record.')
  }
  check(
    proof &&
      chain &&
      proof.contract === chain.contract &&
      proof.operator === chain.operator &&
      proof.chainId === chain.chainId &&
      !!record.revokedAt === !!proof.revoke,
  )
  check(/^0x[0-9a-f]{64}$/.test(record.digest) && (record.revokedAt || record.reason === ''))
  check(getCreateAddress({ from: proof.operator, nonce: 0 }).toLowerCase() === proof.contract)
  for (const action of record.revokedAt ? ['issue', 'revoke'] : ['issue']) {
    const entry = proof[action]
    const fields = [
      'ChainVault/v1',
      action,
      record.digest,
      record.issuer,
      record.docType,
      record.issuedAt,
      record.expiresAt,
      record.cid,
    ]
    if (action === 'revoke') fields.push(record.revokedAt, record.reason)
    const bytes = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify(fields)),
    )
    const commitment =
      '0x' + Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('')
    check(entry && commitment === entry.commitment)
    const tx = Transaction.from(entry.signedTransaction)
    const selector = id(action + '(bytes32,bytes32)').slice(0, 10)
    check(
      tx.hash === entry.transaction &&
        tx.from?.toLowerCase() === proof.operator &&
        tx.to?.toLowerCase() === proof.contract &&
        tx.chainId === BigInt(proof.chainId) &&
        tx.nonce + 1 === entry.height &&
        tx.value === 0n &&
        tx.data === selector + record.digest.slice(2) + commitment.slice(2),
    )
  }
}
