# ChainVault project status

**The full-stack app is implemented and tested locally.** The default server integrates the web UI, SQLite and a single-operator Ethereum development chain. The public Odoo URL still shows the original interface. No public backend or public blockchain deployment has been made.

| Component | Status | What was verified |
| --- | --- | --- |
| Shared backend | Working | Node HTTP API, persistent SQLite, restart and backup recovery |
| Sign-in | Working | Operator-created issuer keys, eight-hour sessions, logout, rotation and failed-login limits |
| Document workflow | Working | SHA-256 in the browser, public lookup, duplicate protection, expiry and issuer-only revocation |
| Receipts | Working | PNG and QR generation, lookup in another browser profile, recheck after revocation |
| Audit log | Working | Issuer-specific records, fingerprint search and JSON event export |
| Browser demo | Working | Offline build and browser-local transactions |
| Integrated blockchain | Working locally | Signed issuance and revocation, Solidity reads, database rollback, restart replay and migration |
| Proof export | Working | File and transaction signature verification offline, mismatched issuer and contract rejection |
| Optional wallet mode | Tested on Anvil | Contract deployment, wallet adapter, reads and issuer permissions |
| Live hosting | Pending | Same-origin HTTPS service and a persistent database volume are required for access from other devices |

## Checks

Node tests cover file handling, Ethereum contract rules, the REST API, issuer isolation, credential management, expiration and SQLite recovery. Playwright scenarios cover mobile and desktop workflows, QR decoding, a separate verifier profile, server outages, the offline build, navigation and concurrent issuance. See [setup and test commands](README.md) and [backend operations](docs/backend.md).

The shared registry checks its database against a [local Ethereum contract](docs/blockchain.md). The backend operator controls both. Offline browser storage and the optional wallet registry have separate histories. A fingerprint match alone does not establish authorship. No independent security audit, real-wallet remote testnet run or public deployment has been completed.

The original Odoo service still handles its own contact form, sign-in and search. Validate the contact recipient before relying on email delivery. The archived design also describes image forensics, automatic IPFS pinning and decentralized identities. These are outside this implementation. PDF hints are informational.
