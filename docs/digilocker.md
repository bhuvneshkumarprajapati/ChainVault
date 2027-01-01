# Compare one PDF with DigiLocker

The [DigiLocker Requester API](https://cf-media.api-setu.in/resources/Requester-APISpecification-V1_12.pdf) lets an approved application retrieve issued documents with the holder’s permission. It does not offer an anonymous real-or-fake verdict for arbitrary PDF uploads. Independent academic verification through [NAD](https://nad.digilocker.gov.in/Verifier) has its own onboarding and consent process.

## For the certificate holder

1. Open **Single file** on a configured site. Choose one PDF. ChainVault checks it on your device and shows the local result immediately.
2. Select **Compare with DigiLocker**. Sign in on DigiLocker’s page and approve the requested access for the certificate. No ChainVault account or prior registration of the PDF is required. Private site access is separate.
3. Return to ChainVault. When one supported issued PDF is available, the comparison runs automatically. With several PDFs, select the right document and choose **Compare PDF**. If the new tab did not close, return and select **Continue**.
4. Review the result. **Matches DigiLocker issued PDF** means the two complete files have the same SHA-256 fingerprint. **PDF differs from DigiLocker copy** can mean a different record, a new export, a scan or an edit. Download the issued version again or confirm with the issuer before treating a discrepancy as fraud.

An exact match does not establish current validity, identity of the person presenting the PDF, accuracy of the certificate or revocation status. A conflicting QR, signed digest or inactive ChainVault record calls for review. The [secure QR scanner](https://www.digilocker.gov.in/web/about/faq) in the DigiLocker mobile app is a separate check. The offline HTML file supports local checks only.

## Enable a deployment

The site operator needs an approved **Requester** application from the [DigiLocker partner portal](https://apisetu.gov.in/digilocker). Request the minimum access required for **Get List of Issued Documents** and **Get File from URI** for the supported certificate types. Follow the partner’s consent, security and production approval requirements. Check that the approved integration returns the documented file HMAC.

Register the following exact HTTPS redirect for the private demo.

```text
https://chainvault-bhuvnesh.bhuvnesh-kum-5541.chatgpt.site/api/digilocker/callback
```

For other deployments use the canonical HTTPS origin followed by `/api/digilocker/callback`. Use server-side configuration in Sites or the Node host’s secret manager. Keep credentials out of chat, Git, browser code, screenshots and support logs.

| Server variable | Value |
| --- | --- |
| `DIGILOCKER_CLIENT_ID` | Approved Requester client ID |
| `DIGILOCKER_CLIENT_SECRET` | Corresponding confidential client secret, stored as a secret |
| `DIGILOCKER_REDIRECT_URI` | Full registered callback, with no query, fragment or trailing slash |

On Node set `PUBLIC_ORIGIN` to that same HTTPS origin and terminate TLS at a trusted proxy that preserves the host. Redact callback query strings, cookies, request bodies, authorization headers and provider responses from logs. On Sites keep the existing chain settings and access policy. Deploy the environment changes or restart Node. Plain HTTP and incomplete settings disable the integration. The session API exposes a configuration flag only. It cannot confirm that DigiLocker has approved the credentials.

Use an authorized test certificate to check the complete flow after onboarding. Test consent denial, an exact issued copy and a different PDF. The included automated tests use an intercepted provider with synthetic data. They do not demonstrate a production connection.

## Data handling

The backend uses the documented production OAuth endpoints at `https://api.digitallocker.gov.in/public/oauth2/`. It implements the authorization code flow with PKCE S256, random state, same-origin POST checks and a separate per-tab ID. The callback redirects to a clean URL. A secure, HTTP-only encrypted cookie expires within five minutes. The server discards profile fields and never refreshes the token.

Only issued PDF entries are eligible. ChainVault shows a choice of name, issuer and date when necessary. It rechecks the selection against the authorized list before requesting one file. It never follows a QR URL, accepts a document URI from the browser or requests the user's uploads. The server checks content type, PDF header, size and DigiLocker’s HMAC-SHA256 before returning the issued file fingerprint. The browser compares it with the locally selected PDF. The local PDF and fingerprint stay on the device during this flow. A separate **Check issuer record** action sends the local digest to the ChainVault registry.

The app does not save issued documents or profile data in the registry, database, blockchain or report. It attempts to revoke tokens after use or cancellation. Closing a tab or a network failure may interrupt revocation. The local session expiry does not cancel provider-side consent. Review or withdraw access in DigiLocker when needed.
