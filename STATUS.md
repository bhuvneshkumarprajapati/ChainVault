# ChainVault project status

**Ready for a local demonstration and testnet evaluation.** The browser registry works without a wallet. The Solidity backend has been exercised on a local Ethereum chain. No public production deployment or security audit has been completed.

| Component | State | Evidence and limits |
| --- | --- | --- |
| Verify | Working | Local SHA-256, optional expected hash, PDF metadata hints, registry status and expiry |
| Issue | Working | File fingerprint, type, optional expiry and CID, duplicate protection, downloadable QR receipt |
| Audit and revoke | Working | Newest-first records, exact hash search, timestamps, permanent status and reason |
| Browser storage | Working | IndexedDB transactions with duplicate checks across tabs. No cross-device sync |
| Solidity registry | Tested locally | Anvil deployment, issuer-only writes, guest reads, time-based expiry, revocation events and bounded paging |
| Wallet interface | Tested with a local RPC bridge | Deployment, connecting by address, contract code validation and transaction confirmation. Live wallet extensions and remote testnets remain unverified |
| Offline build | Tested | Self-contained HTML and embedded sample PDF. Local storage permissions depend on the browser |
| Odoo | Separate live design | The original service still hosts the contact form, login and search. Check the recipient domain on the Odoo form before relying on email delivery |
| Hosting | Pending | GitHub stores the code. The Odoo live demo link shows the earlier design. The new registry has no production URL |

## Verification

- Node tests include file handling, status logic and a real contract deployed to ephemeral Anvil. The runner reports 10 passing tests including the parent suite.
- Seven Playwright scenarios cover the browser workflow at 390 px and 1366 px, validation and expiry, the wallet flow, the self-contained build, mobile navigation and concurrent issuance. Tests decode the downloaded QR and reopen the record after revocation.
- Dependency checks use npm audit. A clean result does not certify the application or contract.

## Before use with real documents

1. Establish the issuing institution, who controls its wallet, how to recover from key loss, and how verifiers learn the trusted registry address.
2. Review metadata privacy, contract security and operational procedures. No personally identifying document data should be put on-chain.
3. Test with an actual wallet on the chosen testnet. Publish the approved application over HTTPS and independently distribute the chain ID, registry address and issuer identity.
4. Verify the Odoo contact destination and delivery separately. The static client does not administer Odoo.

The original design also mentions image forensics, automatic IPFS pinning, decentralized identities, third-party indexing and enterprise APIs. These are outside the implemented registry. PDF hints are informational, and the audit list reads the contract directly.
