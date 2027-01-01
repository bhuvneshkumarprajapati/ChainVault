# Local AI edit screening

Open **Quick Verify** or the offline **ChainVault-Check.html**. Choose or drop one file under **Single file**. No comparison file, fingerprint, account or server request is needed to analyze it. The private hosted site still requires its owner’s access. **Try signed PDF** and **Try changed PDF** each call the same scanner with the selected sample only.

## Reading the single-file result

A file can be fabricated from scratch without leaving edit traces. The automatic result summarizes the evidence in the file. On a connected site, **Check issuer record** lets you request an exact signed match from that registry. This sends only the SHA-256 fingerprint for the document. Missing or unreachable records cannot establish authenticity. **Issuer verification** offers additional [independent evidence](file-checks.md).

- **Digital signature verified** means a supported signature covers the PDF and a path to a bundled CCA India trust anchor validated at the device time. See [what this covers](file-checks.md#india-cca-certificate-paths).
- **Printed signature only** means the PDF text mentions signing but the check found no supported signature. A rescan or re-export can remove the signature.
- **Text replacement detected** means PDF drawing commands placed a light rectangle over visible text and later drew different text there. **Possible text replacement** means the scan shows a bright rectangular patch around printed strokes. Labels, template fields and legitimate corrections can produce these clues. Check the field with the issuer.
- **No clear signs of editing** means there is no supported change signal. Stamps, OCR overlap and texture alone cannot establish an edit. **Not enough detail** applies to pages with little usable print or text layout. A fresh export can erase traces of earlier changes.
- **Check incomplete** means a page or earlier save could not be inspected, the input was unsupported, or a required check failed. The coverage count excludes failed renders. A confirmed difference can still be reported with partial coverage.
- **Changes detected** means a page count or visible rendering differs from a linked previous save inside this PDF. The browser follows the final PDF trailer’s previous cross-reference pointer when supported and renders corresponding pages one at a time. It does not display or export the earlier revision. A routine form entry or annotation can cause this finding. Rewritten files may have no linked history.
- **Unchanged since signing** describes a matching embedded PDF signature. A mismatched digest is reported separately from data appended after the signed range. Neither identifies the signer or guarantees that the contents are true.
- **Tracked edits found** means the Word body retains tracked insertions, deletions or moves. The scanner reads at most 2 MiB of decompressed body XML, without exposing its text. Accepted or untracked edits can leave no evidence. An unreadable Word body gives **Check incomplete**.

## Interpreting the screening details

| Result | Action |
| --- | --- |
| Covered PDF text | Review the field. The app keeps the covered text out of previews and reports. |
| Rectangular print area | Check the marked area against the issuer’s records. A printed label can also have four sharp edges. |
| Texture variation | Inspect the marked area and compare it with the issuer’s records. Paper texture around the print differs from nearby areas. |
| Overlapping text | Review the PDF text layer. OCR, redaction or corrections may cause overlaps. |
| No edit pattern detected | The model did not find this kind of edit in the regions it could assess. A fabricated or consistently altered document can still pass. |
| Insufficient detail | Too few suitable regions. Try a clear scan of the printed page or request a digitally signed original. |
| Unavailable | Check the file type, dimensions and browser. Protected PDFs may need to be opened by an authorized person first. |

Do not make a decision about a person or reject a document on this result alone. Confirm its number, issuer and relevant fields through an independently located official service. A scan cannot establish who issued a document or whether its contents are true. The visual result is separate from exact matches, digital signatures and registry state.

## Scope and privacy

- A browser worker runs a bundled gradient-boosted decision tree model locally. PDF.js attempts every PDF page in sequence. Pages use a maximum dimension of 1,550 pixels. The worker has 20 seconds to start and another 20 seconds for each page before a timeout. A file can be up to 25 MB. Individual images are limited to 24 megapixels and 32,767 pixels per side.
- The model looks for inconsistent background texture around printed fields. It examines 32-pixel windows with a 16-pixel stride and compares each to its neighbors. Features include paper brightness, high-frequency residuals, flat regions and edge density. Two adjacent candidate windows must agree before a page is flagged. The collapsed panel shows up to ten page notes with at most two outlined previews. The export lists all processed pages. The patch check requires a smoother local model finding, top and bottom transitions, four bright edges against lighter paper, no dark border and separated ink strokes. A QR region can suppress a patch warning in the same location. The PDF check uses recorded bounds and drawing order to distinguish a filled rectangle and text replacement from simple text overlap. Its scope is limited to supported operations. A neutral finding can miss a rewritten PDF or flattened image. No signature, stamp, face or identity is recognized by the model.
- Only the supported regions are screened. White digital backgrounds, handwriting, photos, compression, rescans, rotated text and nonstandard PDF fonts or encodings can reduce coverage. Text-layer analysis can miss some edits, and legitimate OCR can cause false alarms. For Office files, export the relevant page as a PDF or screenshot. Keep the unmodified file for signature verification.
- The [QR check](file-checks.md#qr-checks) sends only comparison results and bounded local previews to the interface. It never follows embedded links. A copied code cannot verify the surrounding document.
- Code and model are embedded in both builds. The scanner sends no images to a remote service. The preview stays in memory and is excluded from the downloaded JSON. The report includes a file fingerprint, approximate locations and other file-check results. Keep it private. The separate optional registry lookup can send the file hash. Open `/#check` to start with it off.

## Model and evaluation

CV-Scan-1 uses 54 depth-three boosted trees. The 640 synthetic training pages were generated as 320 clean and edited pairs. They vary simulated noise, lighting, blur, type, compression and the background used to replace one numeric field. The 200 development pages and 200 test pages use distinct random seeds with the **same basic synthetic layout**. No customer documents were used.

The bundled JavaScript model flagged 93 of 100 edited test pages. The highlighted center fell inside the replaced field on 88 of those pages. The model missed 7 edits and flagged 1 of 100 unmodified pages. These figures measure a narrow simulated task. Real-world performance, multilingual layouts and other forms of fraud have not been validated. No model score represents a probability that a document is fake.

## Reproduce

The checked-in model runs without Python. For the optional model tools, use Node.js, Python, DejaVu fonts in `/usr/share/fonts/truetype/dejavu`, NumPy 2.3.5, Pillow 13.0.0 and scikit-learn 1.8.0. Run from the project root.

- `python -B ml/evaluate.py` evaluates the shipped JavaScript classifier on the 200 test pages without changing it.
- `python ml/train.py` retrains and replaces `src/scan-model.json`. Use `npm run build:worker` to embed the result.
- `python ml/example.py` recreates the paired scan regression fixtures.
- `npm test` and `npm run test:ui` cover the model, PDF rendering and layout, original comparisons, device-only checks, mobile workflow, downloads and the offline build.
