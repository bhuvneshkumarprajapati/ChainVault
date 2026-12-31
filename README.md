# ChainVault

**[Live Demo ↗](https://chainvault.odoo.com/)** · [Contact](https://chainvault.odoo.com/contactus) · [Privacy](https://chainvault.odoo.com/privacy)

The live demo opens the original Odoo site. This repository contains the three public pages and adds a local SHA-256 comparison tool to the homepage.

## Try the static UI

Open `index.html` or run `python -m http.server 8000` and visit http://localhost:8000. Select Quick Verify and drop a PDF, DOCX or PNG up to 25 MB. Paste a trusted SHA-256 digest to compare it with the file fingerprint.

Files stay in the browser. A matching digest confirms matching contents only. The ledger panel shows sample data. This project includes no blockchain connection, Odoo backend or database.

Search, sign-in and contact submission use the live website. External fonts and maps need an internet connection.
