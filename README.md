# ChainVault

Check one document on your device. No registration, second copy or registry lookup is needed for the automatic check.

**[Live Demo](https://chainvault-bhuvnesh.bhuvnesh-kum-5541.chatgpt.site/)**

The live demo requires the owner’s account. To run your own registry, [download the project](https://github.com/bhuvneshkumarprajapati/ChainVault/archive/refs/heads/main.zip) or clone this repository.

![ChainVault homepage](docs/workspace.png)

## Check a document without registration

Open **ChainVault-Check.html** from the [project ZIP](https://github.com/bhuvneshkumarprajapati/ChainVault/archive/refs/heads/main.zip) in a modern browser. This self-contained checker works offline without an account, Node.js or a wallet. If you have access to the private site, [open device-only checks](https://chainvault-bhuvnesh.bhuvnesh-kum-5541.chatgpt.site/#check).

Choose a PDF, JPG, PNG or DOCX up to 25 MB under **Single file**. Selecting or dropping the file starts the check. **Try signed PDF** and **Try changed PDF** use one example at a time. The second sample changes one digit after signing. Both run through the same checks as your file.

**DigiLocker or board PDF** — Choose the issued download. ChainVault checks the digital signature using two [India CCA roots](https://cca.gov.in/root_certificate.html) and 40 intermediate certificates. It also scans PDF pages for QR codes and compares readable identifiers with text on the same page. The automatic check runs locally without an account or second upload.

**Compare with DigiLocker** is available on an HTTPS server with [approved Requester credentials](docs/digilocker.md). After DigiLocker sign-in and consent, ChainVault compares the entire local PDF with one issued PDF. When several are available, choose one. No ChainVault account or second upload is required. The private demo needs partner credentials before this option can go live.

To check a secure code, select **Show QR for mobile scan** and use the [DigiLocker app’s QR scanner](https://www.digilocker.gov.in/web/about/faq). Match the details it returns with the certificate. [What the QR check covers](docs/file-checks.md#qr-checks)

| Document result | Meaning |
| --- | --- |
| Matches DigiLocker issued PDF | The entire file matches the selected issued copy. Check current validity with the issuer. |
| PDF differs from DigiLocker copy | A different version, export, scan or edit can change the file. Check that you selected the right record. |
| QR details differ | At least one comparable identifier differs. Check the certificate number, roll number or document URI with the issuer. |
| QR details match | Readable identifiers agree on that page. Both can be copied, so a match cannot prove authenticity. |
| QR needs issuer verification | A code was read without enough local evidence to authenticate it. Use the issuing service to verify it. |
| Digital signature verified | The signed content is intact and the signer’s current certificate path leads to a bundled CCA India root. Check the displayed signer against the expected board. Revocation is unknown. |
| Printed signature only | The page mentions a signature, but the file has no supported embedded signature. Download the PDF directly from the issuer. |
| Text replacement detected | The PDF draws different text over a covered field. This can be a legitimate correction. |
| Possible text replacement | A bright rectangular patch encloses printed text. Printed labels may look the same. Verify the field with the issuer. |
| No clear signs of editing | The checks found no clear evidence of changes. A re-export or fabrication may leave no detectable traces. |
| Not enough detail | Usable text and scan detail are limited. Use the issuer’s PDF if available. |
| Unchanged since signing | The embedded PDF signature matches the covered bytes. Confirm the signer independently. |
| Signed content mismatch | The covered bytes differ from the signed digest. Ask the issuer about a possible edit or damaged file. |
| Later data detected | A PDF signature leaves later bytes uncovered. Another save may be legitimate. |
| Changes detected or Tracked edits found | A linked PDF save renders differently, or Word retains tracked changes. Legitimate updates are possible. |
| Check incomplete | One or more checks could not finish. Check the reported page coverage and file type. |

The scanner attempts every PDF page and shows coverage. Texture and OCR alone never establish editing. The file check cannot establish the truth of a certificate. [How the checks work](docs/ai-screening.md)

On a connected site, **Check issuer record** sends the file fingerprint to that ChainVault registry only when you select it. The file stays on your device. An active signed match verifies the exact file against that record. A missing record leaves origin unconfirmed. For other certificates, match the number, name and date using the issuer’s official website or app.

## Optional issuer verification

Choose **Issuer verification** to verify against an independent trusted source. This is separate from the automatic edit check.

1. Select any nonempty file up to 25 MB. In **Issuer verification**, leave the shared registry enabled for a check against an existing issuer record. Only the file fingerprint goes to that registry.
2. If there is no record, use **Compare original** or enter a SHA-256 fingerprint from the issuer. You can also supply a trusted signer certificate under **Digital signature options**. Confirm the source only if you obtained it independently from the issuer. Selecting the same untrusted file twice does not establish its origin.
3. Choose **Verify document**. **Save file checks** exports an unsigned JSON report. Keep it private.

| Result | Meaning |
| --- | --- |
| Original document verified | The exact file matches an active signed shared-registry record, a reference you confirmed came from the issuer, or a valid signature with the confirmed signer certificate. Read the source shown below the verdict. |
| Not verified | No trusted proof, conflicting bytes, a signature or format warning, an inactive record or an unavailable requested registry. Check the reason. A genuine document can also lack proof. |
| Editable format or editable PDF form | A separate notice describes a format or fillable field. It cannot tell whether the document has been changed. |

Open **Visual details · AI screening** to inspect visual clues. The experimental model looks for unusual paper texture on JPG, PNG and all PDF pages. A separate PDF check looks for overlapping text. Scanning or compression can cause these findings on genuine documents. AI never grants or cancels verification. See [how the model was tested](docs/ai-screening.md).

File checks and registry status are independent. An unregistered file can match a trusted original. No visual or structural check can prove that a document is genuine. See [supported evidence and limitations](docs/file-checks.md).

## Run the full project

Use [Node.js 24 LTS](https://nodejs.org/). The **shared registry** runs the web UI, Node.js API, SQLite database and a local Ethereum virtual machine in one process. Each successful issue or revocation produces a signed transaction on a Solidity contract. The browser checks the signature and document metadata. The repository includes both compiled bundles, so you can run this mode without installing npm packages, a wallet or an RPC service.

The local chain is controlled by one server operator. Its history has no independent public consensus. For separate wallet-based testing, see [Test network](#test-network).

### Windows

1. Extract the entire ZIP to a writable folder and open **Start-ChainVault.cmd**. If you already have a registry, see [upgrading](docs/blockchain.md#upgrading) first.
2. On the first run, save the issuer name **College** and the issuer sign-in key shown once in the terminal. Press a key to continue. Keep this terminal open.
3. Open **http://127.0.0.1:3100** and select **Sign in**. Use the saved name and key. You can verify without signing in.

### Terminal

Alternatively, run these commands from the project folder. In Windows PowerShell, use `npm.cmd` if script execution is restricted.

```sh
npm run issuer -- College
npm start
```

Run the first command once per new issuer. On subsequent starts use only `npm start`. Use the exact URL printed by the server. To replace a lost key run `npm run rotate -- College` on the server. Rotation signs out that issuer's existing sessions. Never paste your key into an issue or chat.

[Backend and backups](docs/backend.md) · [Blockchain proofs and offline verification](docs/blockchain.md) · [Project status](STATUS.md)

## Try a complete workflow

1. Choose **Issuer verification**, sign in, download **Sample PDF**, select **Issue** and choose the PDF. Leave expiry blank for this example. Click **Issue record**.
2. Select **Signature verified** to inspect the signed transaction and download the proof JSON. **View chain** shows the latest block, contract and operator.
3. Save a QR receipt or copy the lookup link. Open that link in a private window. Check the issuer name, then choose the same PDF and select **Verify document** to compare it with the receipt.
4. In the issuer window, open **Audit log** and select the entry. Revoke it with a reason. Reload the verifier window to see **Revoked**. Choose **Download event history** in the issuer's audit log for a JSON export.
5. Each fingerprint can be issued only once per registry. For another test use a different PDF, DOCX or PNG up to 25 MB. Metadata hints are informational.

A receipt alone does not check the file. A matching hash establishes byte equality with the expected digest. An unregistered file is not necessarily a forgery. Verify the issuer independently.

## Issuer dashboard and contact

**Audit log** shows totals for issued, active, expired and revoked documents in the shared registry. The seven-day lookup count includes registered records checked through the verification form or shared receipts. It excludes automatic lookups during issuance. The count tracks requests and can include repeat checks by the same visitor.

**Contact us** saves a private message for the registry operator. Open **Audit log** and select **Inbox** to read requests, launch your email application to reply, or mark a request resolved. In offline mode, start the shared server to use contact and inbox features.

## Choose a registry

| Mode | Storage | Who can write | How to verify |
| --- | --- | --- | --- |
| Shared registry | SQLite and a private EVM chain on the server | Signed-in issuers can create records and revoke their own | Open the lookup link on a device that can reach the same server |
| Browser demo | IndexedDB on this site and browser profile | Anyone using that profile | Look up a record on the originating profile |
| Wallet registry | One DocumentRegistry contract per issuing wallet deployment | Only its deploying wallet | Open a hash lookup scoped to the network and contract |

These registries are independent. Records do not sync across modes. The selector lets you switch between them. Opening **index.html** directly or using `npm run demo` at http://127.0.0.1:8099 starts the browser demo without the shared API. Use `npm start` for the backend.

A QR exported from a local file contains only the fingerprint to avoid disclosing your filesystem path. A hosted QR points to the same site. A loopback URL works only on the machine running the server. For use from other devices, host the Node server over HTTPS and generate receipts at that public address. Use the receipt image to look up the current record. The exported JSON contains the signed transaction data.

### Test network

To open the guided Sepolia setup, append `/#sepolia` to your registry origin, for example [local Sepolia setup](http://127.0.0.1:3100/#sepolia). Choose **Deploy on Sepolia** to request the network switch and review deployment in your own wallet. Opening the page sends no transaction. Use test ETH only. A wallet deployment has a separate history from the shared registry.

1. Use an injected EVM wallet on **Sepolia** (11155111), **Polygon Amoy** (80002) or **local Anvil** (31337). Use test assets only.
2. Open the registry selector in the top bar. Enter a trusted contract address and click **Open registry**. For a new test registry, expand **Deploy a new registry**, choose **Deploy with wallet** and review the transaction in your wallet.
3. Save the chain ID, contract address and issuer address. Reloading starts in the default mode for the site. Reconnect with the saved address or reopen a receipt. No private key belongs in this project.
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

The build compiles both Solidity contracts with solc-js and bundles the client and local chain with esbuild. It writes `app.min.js`, `server/evm.cjs`, `ChainVault-Check.html` and a browser-only `.artifacts/ChainVault.html` with embedded assets. Rebuild after source changes. The UI tests start their own local servers and use an ephemeral Anvil chain. Set `CHROMIUM_PATH` to use an existing Chromium executable.

- [server/http.js](server/http.js) serves the same-origin web app and JSON API.
- [server/store.js](server/store.js) manages SQLite, sessions, records and events.
- [server/ledger.js](server/ledger.js) commits and replays the signed chain alongside SQLite records.
- [server/engine.js](server/engine.js) runs [RegistryProofs.sol](contracts/RegistryProofs.sol) with EthereumJS.
- [src/proof.js](src/proof.js) checks the signed transaction data in the browser and the offline verifier.
- [src/shared.js](src/shared.js) connects the UI to the shared registry.
- [src/single.js](src/single.js) checks one file for edit signals without relying on any reference input.
- [src/verdict.js](src/verdict.js) determines what the available evidence establishes.
- [src/inspect.js](src/inspect.js) and [src/signature.js](src/signature.js) compare originals and check signed content locally.
- [src/model.js](src/model.js) handles file hashing, PDF hints, field validation and status rules.
- [src/registry.js](src/registry.js) provides transactional browser storage and an ethers wallet adapter.
- [src/app.js](src/app.js) handles the three views, file selection and registry actions.
- [src/receipt.js](src/receipt.js) generates PNG receipts and lookup links.
- [contracts/DocumentRegistry.sol](contracts/DocumentRegistry.sol) stores issuance, expiry and revocation records. Read methods include verifyDocument, count and page. Events include DocumentIssued and DocumentRevoked.
- [server/digilocker.js](server/digilocker.js) handles the optional consent flow, issued document retrieval and HMAC checks on both servers.
- [server/portal.js](server/portal.js) implements the inbox and aggregate lookup reporting for both backends.
- [hosted/worker.js](hosted/worker.js) provides the [Cloudflare Worker and D1 deployment](docs/hosting.md).

## Privacy

The optional [DigiLocker comparison](docs/digilocker.md) lets the backend retrieve authorized issued-document metadata and one official PDF. The local file and its fingerprint remain in your browser during comparison. The backend uses a short-lived encrypted session cookie and attempts token revocation after use.

In the shared registry, anyone with a fingerprint can retrieve its issuer, dates, document type, optional CID and revocation details. Private audit listings require an issuer session. Keep sensitive data out of metadata, receipts and reasons. Operators control the database, local chain and backups. The database contains the local signing key. Keep it private.

Browser demo records remain in the current profile until site data is cleared. Browser storage can be edited or lost. Wallet lookups disclose fingerprints to the RPC provider. Issuing or revoking on a network publishes hashes, addresses, dates, document types, optional metadata CIDs and revocation reasons. Revocation does not erase the record. A fingerprint can identify a known file. Avoid sensitive data. ChainVault does not upload or pin IPFS content.

The shared registry stores contact names, email addresses and messages in its private database. The lookup counter stores only the issuer, UTC day and count. Operators should protect the database and backups accordingly.

The UI uses [Manrope](assets/Manrope-LICENSE.txt) under the SIL Open Font License.
