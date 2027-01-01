# ChainVault backend

## Starting and administering the server

Use Node.js 24 LTS from the project root. The runtime uses the built-in HTTP, crypto and SQLite modules. The compiled client and local EthereumJS engine are included. The local server works without a separate RPC service.

| Command | Effect |
| --- | --- |
| `npm run issuer -- College` | Create the issuer College and display its new private key once |
| `npm start` | Serve the UI and API at http://127.0.0.1:3100 |
| `npm run rotate -- College` | Replace a key and invalidate all sessions for College |
| `npm run backup` | Write an online SQLite snapshot under backups, excluding session rows |

Only the server operator can provision issuer accounts. Names contain 3–32 letters, digits, underscores or hyphens and begin with a letter or digit. The server generates independent random 256-bit keys, stores their SHA-256 digests and accepts the original keys only at sign-in. It uses random session tokens in HTTP-only, SameSite Strict cookies with an eight-hour lifetime. HTTPS enables the Secure attribute and host-only cookie prefix. Sign out when using a shared computer.

## API

All times are Unix seconds. Each response includes the server time. Use JSON bodies up to 4096 bytes with `Content-Type: application/json` and `X-ChainVault: 1` for POST requests. The UI supplies those headers. Protected endpoints also require the session cookie and `X-Issuer` equal to the signed-in name. Browser requests must originate on the same site origin. No cross-origin API access is configured.

| Endpoint | Access | Input and result |
| --- | --- | --- |
| GET /api/health | Public | Database and local chain head check, block height and server time |
| GET /api/chain | Public | Chain ID, operator and contract addresses, genesis hash, height and latest block hash |
| GET /api/session | Public | Current issuer name or null and chain information |
| POST /api/login | Public | Send name and key. Returns the issuer and sets a session cookie |
| POST /api/logout | Session if present | Send an empty object. Invalidates the cookie and session |
| POST /api/verify | Public | Send digest. Returns the matching record or null and its status |
| POST /api/records | Issuer | Send digest and docType with optional expiresAt and cid. Returns the created record with HTTP 201 |
| POST /api/revoke | Original issuer | Send digest and reason. Only active records can be revoked |
| GET /api/audit | Issuer | Own documents, newest first. Optional offset, limit and exact digest |
| POST /api/contact | Public | Send name, email and message. HTTP 201 confirms storage in the operator inbox |
| GET /api/messages | Issuer | Up to ten messages addressed to the signed-in issuer, optional offset |
| POST /api/resolve | Recipient | Send a positive integer id and boolean resolved |
| GET /api/overview | Issuer | Own issued, revoked and expired totals, pending messages and seven-day lookup count |
| GET /api/events | Issuer | Own issue and revoke events with block details, oldest first. Optional after (exclusive event ID) and limit |

Public endpoints on a private deployment remain behind the site’s access controls. In the Node installation, the first provisioned issuer receives contact requests. In the hosted version, the recipient is College. Only this recipient can list or update the messages in the app. Contact requests are rate limited separately from sign-in attempts. No mail is sent automatically.

For a user-initiated check, send `X-Lookup: 1` with a verification request. A registered result adds one to the issuer’s daily counter. The overview covers the current UTC day and the preceding six days. The counters are aggregate usage metrics and are independent of the signed chain.

Each returned record includes `proof.issue` and, after revocation, `proof.revoke`. See [blockchain proofs](blockchain.md) for the checks and trust model. An integrity mismatch during lookup returns HTTP 503.

A digest is 64 hexadecimal SHA-256 characters with an optional 0x prefix. Document types are Certificate, Contract, Transcript, Identity document and Other. Expiry is zero for no expiry or a future Unix timestamp. CID is an optional public metadata reference. A reason is a single line up to 160 UTF-8 bytes. Pages default to 25 items and allow up to 100.

### Verify a fingerprint using Windows PowerShell

```powershell
$hash = (Get-FileHash -Path .\assets\sample.pdf -Algorithm SHA256).Hash
$body = @{ digest = $hash } | ConvertTo-Json
Invoke-RestMethod -Uri 'http://127.0.0.1:3100/api/verify' -Method Post -ContentType 'application/json' -Headers @{ 'X-ChainVault' = '1' } -Body $body
```

Valid statuses are Active, Revoked, Expired and Unregistered. All errors return an error message. Common codes include 400 for invalid fields, 401 for a missing or stale session, 403 for a different issuer or origin, 404 for missing records on revocation, 409 for duplicate issuance or an inactive record, 413 for excessive body size and 429 for repeated failed login attempts.

## Storage and recovery

By default the database is **data/registry.sqlite**. Each digest is unique across issuers on this server. SQLite triggers insert audit events in the same transaction as the change. The API has no edit or delete operation. Each write also executes a signed transaction on the local Solidity contract. Startup replays the stored blocks and checks them against the records. A trusted operator is required because the local chain, signing key and database share one security boundary.

Keep the database, WAL files and backups private. They can contain the local blockchain signing key. Never use this key outside the development chain. Use the backup command while the service is running. To restore, stop the service, keep the old database and its WAL files together in a separate safe directory, copy a verified backup into an empty database directory as registry.sqlite and restart. Restoring a backup restores the issuer key hashes and local blockchain as of the snapshot. Later revocations may be missing. Reconcile recent receipts before serving verifications again. Rotate keys after a restore. Protect backups with filesystem access controls and encryption appropriate to your deployment.

## Deployment

| Environment variable | Default | Use |
| --- | --- | --- |
| PORT | 3100 | Local listening port |
| HOST | 127.0.0.1 | Bind address. Keep loopback for a reverse proxy on the same host |
| PUBLIC_ORIGIN | http://127.0.0.1 plus the port | Exact public HTTPS origin without a trailing slash or path |
| CHAINVAULT_DB | data/registry.sqlite | Path to a database on persistent local storage |

Use the same database path for the server and all management commands. The Windows launcher is for local use and resets these settings to local defaults. For production configuration run the commands from a terminal or process manager.

Run one service instance on a durable volume behind an HTTPS reverse proxy. Terminate TLS at the proxy, preserve the public Host header, forward the entire site including /api, disable caching and restrict direct access to the Node port. Keep the public hostname stable for receipts. Run rate limiting at the proxy as well. The built-in limiter uses the direct peer address and treats proxied clients as a single peer. Do not log request bodies, cookies or sensitive query values.

A static host such as GitHub Pages cannot run this backend. Before handling real documents, review the issuer trust model, access controls, TLS, backups, privacy, retention and monitoring. The registration service cannot establish the identity of an institution on its own.
