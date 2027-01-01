# Device-only file verification

The [single-file scanner](ai-screening.md) opens by default and starts automatically when a file is chosen. On a connected site, **Check issuer record** looks up the current file’s fingerprint on request. For other trusted-source checks choose **Issuer verification** at `/#evidence`, or `/#compare` to start with registry lookup off. The hosted site requires owner access. The standalone HTML works without an account. Verification does not register documents.

## What the verification result means

- **Original document verified** requires a file and an exact, active issuer match in the shared registry with a checked operator signature, or a trusted reference supplied by the verifier. A manual reference must come independently from the issuer. A matching uploaded file, SHA-256 or certificate alone does not establish this. For certificate-based checks the signature must also verify and cover the selected bytes. Trusting the wrong reference can verify the wrong file.
- **Not verified** means evidence is missing, conflicting or incomplete. An untrusted matching file, unconfirmed signer, browser demo or wallet record alone is insufficient. Mismatches, signature warnings, format warnings, expired or revoked results and failed requested registry lookups prevent verification. A mismatch is a byte difference. Rescanning can change a genuine document.
- **Editable** is independent. This notice covers recognized DOCX, XLSX, PPTX and common text formats and supported fillable PDF fields. An unlocked field can be part of a genuine form. Local permission restrictions and tools capable of rewriting a file vary. The absence of a notice does not establish that a file is locked.
- **Visual details · AI screening** are optional hints. Neither unusual texture nor a lack of visible anomalies determines the result. The separate single-file examples analyze one sample at a time without a reference.
- **Scope** is file integrity relative to the stated source. Confirm the authority of the issuer and the accuracy of the contents separately. A device-only check cannot see subsequent registry revocation. A hash-only search gives a registry status without verifying a file.

## Evidence and trust

- **[AI edit screening](ai-screening.md)** runs on your device for JPG, PNG and all PDF pages. It highlights differences in appearance for review. Only trusted evidence can confirm file identity.

- **Original comparison** works for any nonempty digital file up to 25,000,000 bytes. The client computes SHA-256 over the complete bytes. Select a copy obtained independently from the issuer. Choosing the same untrusted file twice proves nothing about its origin.
- **PDF signatures** are checked using the last recognized four-number ByteRange with one excluded hexadecimal Contents value. The signed range must start at byte zero and finish at the end of the file. Later revisions require review. Supported subfilters are adbe.pkcs7.detached and ETSI.CAdES.detached. The check covers signed bytes. It does not interpret page rendering, evaluate permitted edits, or validate a document timestamp.
- **Detached signatures** accept a DER CMS SignedData file up to 512 KiB with one signer, embedded signer certificate, detached data and a supported SHA-256, SHA-384 or SHA-512 algorithm. A selected signature takes precedence over PDF signature detection. The client uses PKI.js and Web Crypto.
- **Signer comparison** accepts one public end-entity certificate in PEM or DER form up to 64 KiB. The app compares the signer certificate's SHA-256 fingerprint and checks its validity dates against the device clock. Obtain this certificate separately from the issuer. Never select a private key. This manual comparison is separate from the India CCA trust path check. Trusted time, revocation and legal status remain outside the offline check.
- **Format checks** look for common PDF, JPEG and PNG markers and expected Office package entries for DOCX, XLSX and PPTX. These are advisory. An encrypted file, an unusual exporter or an incomplete download can trigger a warning. Edited content can still have a valid structure. Other formats support exact comparisons and detached signatures.

## India CCA certificate paths

Use the original PDF downloaded from DigiLocker or your board. The automatic offline check first verifies the supported CMS signature over the complete covered byte ranges. It then checks current certificate dates, the signer’s key usage and a PKI.js certificate path to a bundled root. The public CA material in [india-ca.json](../src/india-ca.json) is encoded as DER in Base64. The two trust anchors come from the [official CCA root list](https://cca.gov.in/root_certificate.html). Additional CA certificates come from [RCAI 2022](https://cca.gov.in/display_cert2022.php) and [RCAI 2022 SPL](https://cca.gov.in/display_cert2022_SPL.php). The file names refer to the government repository under `https://cca.gov.in/cca/sites/default/files/files/`.

Only the two pinned roots establish trust. Extra CA certificates from the bundle and PDF can complete a path. A document cannot add a trust anchor. Tests pin each root fingerprint and check all 40 intermediate signatures. When updating this snapshot, verify the official root fingerprints independently, check intermediate validity and revocation with the authority, update tests and rebuild both clients.

The signer’s name and organization are displayed locally when available and excluded from the downloaded summary. Confirm that the signer is authorized by the named institution. A certificate issued to a different person may also have a valid trust chain. The check does not verify revocation, trusted timestamps, Indian legal status or board enrollment. Unsupported signature formats, missing certificates and expired paths can prevent a result for a genuine file. The app checks the last supported signature and does not reconstruct missing history. A missing or invalid signature alone cannot prove fraud.

## QR checks

In **Single file**, the app attempts to read QR codes on each rendered PDF page. The scanner checks up to four codes per page and retries up to four small square image regions at higher resolution. A scan can still miss a blurred, dense or damaged code. The app compares explicit, unambiguous certificate numbers, roll numbers and document URIs on the same page, using PDF text and supported text, JSON, XML or URL fields. Images alone supply no PDF text. Text extraction can be incomplete or contain hidden OCR. The scanner cannot decode every proprietary or encrypted payload.

The [DigiLocker partner resource center](https://apisetu.gov.in/digilocker) documents the issuer URI structure and XML certificate fields. These formats inform local comparisons. They do not establish a universal DigiLocker QR format. An official-looking link, matching identifiers or the mere presence of a code cannot prove that a document is genuine. The application never follows a scanned URL. An intact signature with a supported signer path covers the QR as part of the signed PDF. It does not independently authenticate the QR payload or validate the board’s claim.

The [optional DigiLocker comparison](digilocker.md) checks the complete issued PDF with the holder’s consent. It requires an approved Requester integration. The [NAD verifier workflow](https://nad.digilocker.gov.in/Verifier) requires verifier onboarding and consent. For a secure DigiLocker QR, select **Show QR for mobile scan** and use the [official DigiLocker app](https://www.digilocker.gov.in/web/about/faq). Check that the returned name, number, marks and issuing institution agree. A valid QR can be copied to another document.

The QR reader keeps a local image crop of at most two codes on each of the first two pages with readable codes. A crop can contain sensitive information. It is displayed only on request. The JSON summary omits raw values, decoded links and crops, and explicitly records `officialCheck: false`.

The file checker never contacts an issuer or certificate service automatically. If an unsigned scan lacks a trusted reference, verify its document number and details directly with the issuing institution. An image of a signature or stamp cannot be validated as a digital signature.

## Reproducing the checks

Run `npm ci`, then `npm test` and `npm run test:ui` with Chromium installed. The small test-only PDF and the detached signature for the included sample use a self-signed test certificate. The fixtures include only the public certificate. The signing key was discarded. These files have no real-world authority.
