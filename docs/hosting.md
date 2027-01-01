# Private hosting

The hosted ChainVault app runs on a Cloudflare Worker with D1 storage. Its database is independent of your Windows installation and any wallet registry. The owner opens the private link while signed in to the authorized ChatGPT account. Only users who can access the site can open a hosted QR lookup. Issuance, revocation and audit access additionally require the hosted College issuer key. The original document stays in the browser.

## Use the hosted site

1. Open the private URL while signed in to the owner account. Choose **Sign in** and use the separate hosted issuer credentials. Keep the key in a password manager.
2. Select **Issue** to create a record. Each unique digest can only be registered once. Select **Signature verified** to inspect the Ethereum transaction and download its proof.
3. Use **Verify** to compare the file, or open **Audit log** to inspect or revoke an issued record. A revocation is permanent.
4. To work on Sepolia instead, open `/#sepolia` on the same site with a compatible wallet. Check the wallet network, test balance and proposed transaction. A deployed wallet contract is public even when this website is private. Keep personal data off public networks.

## Build and storage

Use Node.js 24, run `npm ci`, then `npm run build:worker`. This emits `dist/server/index.js` with the UI, assets and EthereumJS runtime. The build copies the D1 migration directory to `dist/drizzle`. For Sites deployment use the project-specific hosting manifest and D1 binding `DB`. Apply the ordered schema in `drizzle/` before serving requests. The public demo link points to an owner-only sign-in. The deployment manifest, issuer key and environment secrets are excluded from the public source.

The registry needs three private environment values. The [optional DigiLocker connection](digilocker.md) requires separate Requester credentials and a registered callback.

| Name | Value |
| --- | --- |
| CV_KEY_DIGEST | Lowercase SHA-256 hex of the issuer sign-in key, a random 32-byte value encoded as 43 base64url characters |
| CV_CHAIN_SEED | Dedicated random 32-byte operator key in hex for the private development chain |
| CV_GENESIS_TIME | Fixed positive Unix timestamp in seconds for the first contract deployment block |

Preserve the chain seed and deployment time with private backups of D1. Replacing either prevents replay of existing blocks. Never use the operator key for funds. Rotating the issuer key digest invalidates old issuer sessions. The session cookie is secure, HTTP-only and expires after eight hours. The per-instance sign-in throttle is intended for a small private deployment.

The Worker executes the same Solidity proof contract as the local registry. Successful updates append a single D1 row containing the signed transaction, block details and record. A unique height prevents two instances from committing competing updates to the same block. If a concurrent update wins, reload before retrying. Cold starts replay the chain from D1 and validate signatures, hashes and state. Warm instances reuse idle EVM state and read newer blocks. Replay costs grow with history. This is a private demonstration with one operator and no independent validators. See [blockchain trust and proof verification](blockchain.md).

The inbox migration adds private inquiries and daily aggregate counts, leaving existing signed blocks and issuer sessions in place. The dashboard and inbox require a valid issuer session in addition to site access.
