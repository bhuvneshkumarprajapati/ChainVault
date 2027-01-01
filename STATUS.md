# ChainVault project status

**The full-stack app is available locally and on an owner-only hosted site.** The default server integrates the web UI, SQLite and a single-operator Ethereum development chain. The hosted app uses a Cloudflare Worker, D1 storage and its own private Ethereum development chain. Public access is disabled.

| Component | Status | What was verified |
| --- | --- | --- |
| Shared backend | Working | Node HTTP API, persistent SQLite, restart and backup recovery |
| Sign-in | Working | Operator-created issuer keys, eight-hour sessions, logout, rotation and failed-login limits |
| Single-file document check | Experimental | Automatic guest workflow, optional signed record lookup, retained PDF revisions, signature integrity and tracked Word edits |
| Signed Indian PDFs | Supported formats | Two CCA India roots, 40 intermediate certificates, signature mismatch and printed signature checks. No online revocation check. |
| File verification verdict | Working | Reference trust, signed registry match, mismatch, revocation, missing evidence, editable form notice and separate AI details |
| [On-device AI screening](docs/ai-screening.md) | Experimental | JPEG, PNG, all PDF pages, PDF text overlaps and highlighted region. Synthetic evaluation only. |
| Unregistered file checks | Working | Offline comparisons, signed PDF coverage, signer certificate comparison, detached CMS, altered files and inconclusive results |
| Document workflow | Working | SHA-256 in the browser, public lookup, duplicate protection, expiry and issuer-only revocation |
| Document QR checks | Local only | On-device reading, small-code retry, matching and conflicting identifiers, mobile preview and private export. |
| [DigiLocker Requester](docs/digilocker.md) | Pending live credentials | Node and Worker integration, OAuth consent, issued PDF selection, HMAC and whole-file comparison tested with a simulated provider. The private demo still needs an approved client ID and secret. |
| Receipts | Working | PNG and QR generation, lookup in another browser profile, recheck after revocation |
| Audit log | Working | Issuer-specific records, fingerprint search and JSON event export |
| Contact and inbox | Working | Private storage, validation, recipient isolation, resolution and reopening |
| Dashboard | Working | Issued, active, revoked, expired and seven-day lookup totals |
| Browser demo | Working | Offline build and browser-local transactions |
| Integrated blockchain | Working locally | Signed issuance and revocation, Solidity reads, database rollback, restart replay and migration |
| Proof export | Working | File and transaction signature verification offline, mismatched issuer and contract rejection |
| Optional wallet mode | Tested on Anvil | Contract deployment, wallet adapter, reads and issuer permissions |
| Private hosting | Live | HTTPS access control, issuer login and logout, sample lookup, chain status and audit access |
| Sepolia setup | Ready for wallet approval | Network guard tested with a simulated wallet. A testnet deployment needs a user-approved transaction and test ETH |

## Checks

55 Node checks and 27 browser scenarios passed. Node tests cover hosted Worker replay and issuer permissions, file handling, Ethereum contract rules, the REST API, issuer isolation, credential management, expiration and SQLite recovery. Playwright scenarios cover mobile and desktop workflows, QR decoding, a separate verifier profile, server outages, the offline build, navigation and concurrent issuance. See [setup and test commands](README.md) and [backend operations](docs/backend.md) and [private hosting](docs/hosting.md).

The shared registry checks its database against a [local Ethereum contract](docs/blockchain.md). The backend operator controls both. Offline browser storage and the optional wallet registry have separate histories. A fingerprint match alone does not establish authorship. No independent security audit, real-wallet remote testnet run or public deployment has been completed.

The contact form saves messages in the operator’s inbox. The reply link opens the operator’s email app. The app does not automatically send email. PDF metadata hints are informational.
