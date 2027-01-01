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
- **Signer comparison** accepts one public end-entity certificate in PEM or DER form up to 64 KiB. The app compares the signer certificate's SHA-256 fingerprint and checks its validity dates against the device clock. Obtain this certificate separately from the issuer. Never select a private key. Trust chains, signing authority, trusted time, revocation and legal status remain outside this check.
- **Format checks** look for common PDF, JPEG and PNG markers and expected Office package entries for DOCX, XLSX and PPTX. These are advisory. An encrypted file, an unusual exporter or an incomplete download can trigger a warning. Edited content can still have a valid structure. Other formats support exact comparisons and detached signatures.

The file checker never contacts an issuer or certificate service. If an unsigned scan lacks a trusted reference, verify its document number and details directly with the issuing institution. An image of a signature or stamp cannot be validated as a digital signature.

## Reproducing the checks

Run `npm ci`, then `npm test` and `npm run test:ui` with Chromium installed. The small test-only PDF and the detached signature for the included sample use a self-signed test certificate. The fixtures include only the public certificate. The signing key was discarded. These files have no real-world authority.
