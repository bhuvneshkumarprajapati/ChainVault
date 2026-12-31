# ChainVault

Issue a document fingerprint, check a file against a registry, and find out whether an issuer has revoked a record. ChainVault calculates SHA-256 in the browser. The document itself stays on your device.

**[Download the current project](https://github.com/bhuvneshkumarprajapati/ChainVault/archive/refs/heads/main.zip)** · [Original Odoo live demo](https://chainvault.odoo.com/) · [Contract](contracts/DocumentRegistry.sol) · [Project status](STATUS.md)

The Odoo link shows the original design. The working registry runs from this repository. There is no default public blockchain deployment.

![ChainVault verification workspace](docs/workspace.png)

## Try it in a browser

Extract the ZIP and open **index.html** in a recent desktop browser. If local file storage is restricted, use the local server below. For a stable browser origin, stick to the same hostname and port.

1. Download **Sample PDF**, then select **Issue**. Choose the PDF and click **Issue record**. Leave expiry blank for this example.
2. Save a QR receipt. Select **Verify** and choose the same PDF. You should see **Active** in the browser demo. Paste a different 64-digit fingerprint to try a mismatch.
3. Open **Audit log**. Select the record and revoke it with a reason. Verify the file again to see **Revoked**. The same fingerprint cannot be issued again in that registry.
4. Use your own PDF, DOCX or PNG up to 25 MB. Inspect any PDF metadata hints separately. Metadata can be edited and is never used to determine validity.

A hash lookup alone does not check a file. A matching hash establishes byte equality with the expected digest. An unregistered file is not necessarily a forgery. Verify the issuer independently.

## Run locally

Use Node.js 22 or newer. Run commands in this project directory. A compiled browser bundle is included, so serving it requires no dependency installation.

```sh
npm start
```

Open **http://127.0.0.1:8099**. For a different port in PowerShell, set `$env:PORT = "8100"` before starting. The development server binds to loopback. The workspace can also be served from a static HTTPS host, including a subdirectory.

## Choose a registry

| Mode | Storage | Who can write | What a receipt does |
| --- | --- | --- | --- |
| Browser demo | IndexedDB on this site and browser profile | Anyone using that profile | Looks up a local record on the originating profile |
| Wallet registry | One DocumentRegistry contract per issuing wallet deployment | Only its deploying wallet | Opens a hash lookup scoped to the network and contract |

A QR exported from a local file contains only the fingerprint to avoid disclosing your filesystem path. For a hosted page the QR links to that site. A loopback URL works only on the machine running the server. A receipt image is a lookup aid, not a signed credential. Check current status each time.

### Test network

1. Use an injected EVM wallet on **Sepolia** (11155111), **Polygon Amoy** (80002) or **local Anvil** (31337). Use test assets only.
2. Select **Browser demo** in the top bar. Enter a trusted contract address and click **Open registry**. For a new test registry, expand **Deploy a new registry**, choose **Deploy with wallet** and review the transaction in your wallet.
3. Save the chain ID, contract address and issuer address. Reloading normally starts in browser mode. Reconnect with the saved address or reopen a receipt. No private key belongs in this project.
4. Issue and revoke using the deploying wallet. Each write requires a transaction. Lookups and the paginated audit log use the wallet RPC provider without signing. Expiry uses the latest block timestamp, with the expiry date beginning at midnight UTC.

ChainVault checks the deployed runtime against the exact compiled contract. A matching runtime does not certify the identity of the owner. Confirm the chain, contract address and issuer wallet using an independent trusted channel. An issuer that loses the deploying key cannot revoke records. Mainnet networks are disabled.

### Local contract development

```sh
npm ci
npm run build
npx anvil --host 127.0.0.1 --port 8545
```

In another terminal run `npm run deploy:local` to deploy from the first development account, or deploy directly through the wallet UI using a funded development wallet. For wallet reads select local chain 31337 at http://127.0.0.1:8545. The default Anvil state disappears when the node stops. Never use Anvil development keys for real funds.

## Build and test

```sh
npm ci
npm test
npx playwright install chromium
npm run test:ui
npm audit
```

The build compiles Solidity with solc-js and bundles the client with esbuild. It writes `app.min.js` and a self-contained `.artifacts/ChainVault.html` with embedded assets. Rebuild after source changes. The UI tests start their own local servers and use an ephemeral Anvil chain. Set `CHROMIUM_PATH` to use an existing Chromium executable.

- [src/model.js](src/model.js) handles file hashing, PDF hints, field validation and status rules.
- [src/registry.js](src/registry.js) provides transactional browser storage and an ethers wallet adapter.
- [src/app.js](src/app.js) handles the three views, file selection and registry actions.
- [src/receipt.js](src/receipt.js) generates PNG receipts and lookup links.
- [contracts/DocumentRegistry.sol](contracts/DocumentRegistry.sol) stores issuance, expiry and revocation records. Read methods include verifyDocument, count and page. Events include DocumentIssued and DocumentRevoked.
- [odoo.html](odoo.html) preserves the original design as a labeled archive. Its sample contract and marketing descriptions are historical.

## Privacy

Browser demo records remain in the current profile until site data is cleared. Browser storage can be edited or lost. Wallet lookups disclose fingerprints to the RPC provider. Issuing or revoking on a network publishes hashes, addresses, dates, document types, optional metadata CIDs and revocation reasons. Revocation does not erase the record. A fingerprint can identify a known file. Avoid sensitive data. ChainVault does not upload or pin IPFS content.

The Odoo contact form, account sign-in and search remain external. The archived pages can load third-party styles and fonts. See [privacy details](privacy.html).
