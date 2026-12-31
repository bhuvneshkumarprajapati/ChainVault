# ChainVault blockchain proofs

Start the [shared registry](../README.md#run-the-full-project). Select **View chain** to see the operator, contract address and current block. Issue a document and click **Signature verified**. The proof panel shows issuance and, when applicable, revocation. Use **Download proof JSON** to save the signed data.

![A local issuance and its transaction details](proof.png)

## What the proof means

The server operator signs transactions on behalf of authenticated issuers. The browser checks that the signed data matches the record and the expected operator and contract. The signature identifies the operator. It cannot establish the real identity of an issuer such as a college. Confirm the website, issuer and contract through an independent channel.

The integrated chain is a private, single-operator Ethereum development chain. It has no independent validators, external RPC service or public block explorer. The operator controls the signing key, server, database and history. An administrator could restore an older snapshot or replace history. The app can detect inconsistent records and transactions but cannot prevent a dishonest operator from serving stale results. For independent test network experiments, use the separate [wallet registry](../README.md#test-network).

## Check a downloaded proof offline

Install Node.js 24 LTS and run the following from the extracted project. Replace the example file names and enter the actual local contract address you obtained separately from the trusted issuer. The address is public. No secret or wallet is needed.

```powershell
$contract = Read-Host "Trusted contract address"
node .\scripts\verify.js ".\proof.json" ".\assets\sample.pdf" $contract
```

The command hashes the supplied file, checks the operator signature and contract for each included action, and returns a nonzero exit code for a mismatch. A successful check confirms the signed contents of the snapshot. A snapshot might predate a revocation. It cannot independently establish current status, block inclusion or the block timestamp. Reopen the QR link on the trusted server and compare the original file for a current check.

## How a write works

1. The browser computes the document SHA-256 locally. The API receives its digest and public metadata. The server checks the session, issuer, expiry and allowed action.
2. SQLite stores the record and audit event inside a transaction. The operator signs an Ethereum transaction for [RegistryProofs](../contracts/RegistryProofs.sol). Its input contains the document digest and a SHA-256 commitment to the record fields.
3. [EthereumJS](../server/engine.js) executes the transaction on chain ID 883301 using the Paris rules. Block 1 deploys the contract. Each subsequent block holds one issue or revoke transaction. Only the deploying operator can update the contract. Each digest allows one issuance and one revocation.
4. The [ledger](../server/ledger.js) checks the contract state before committing the database transaction. If the write fails after EVM execution, the server rebuilds the VM from committed blocks. Requests are serialized. At startup the server replays the signed transactions and verifies the resulting hashes, state roots and records.
5. At lookup the API compares the database entry with the contract. The [browser](../src/proof.js) checks the signature, transaction hash, destination, chain, nonce, value and encoded arguments. The backend clock determines expiry. Block timestamps must increase and can run ahead of wall time during rapid writes.

The issuance commitment is the SHA-256 digest of the UTF-8 bytes of `JSON.stringify(['ChainVault/v1', 'issue', digest, issuer, docType, issuedAt, expiresAt, cid])`. Revocation replaces the action with `'revoke'` and appends `revokedAt` and `reason` to the array. Times are integer Unix seconds. The original issuance stays verifiable after revocation.

## Upgrading

Back up your existing registry using `npm run backup` in the old project. Stop the old server. Extract the new project into a separate folder, create its `data` folder and copy the backup there as `registry.sqlite` before the first launch. Use your existing issuer name and sign-in key. Keep the original database and backup private.

The first startup with a pre-blockchain database signs its existing events in order. These blocks document the migration. The original record dates remain visible, but the chain cannot prove those dates retroactively. The server stores the operator key in the same SQLite file as the signed blocks. A fresh database creates a different key and contract. Preserve the database to preserve the chain. Never use this development key for funds or public networks.

Run one server process per database. Startup time and memory grow with the event history. This design is intended for local projects and demonstrations. Review the [backup and deployment guidance](backend.md) before sharing a server.
