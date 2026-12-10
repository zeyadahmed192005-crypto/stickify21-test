# STICKIFY 21

An Egyptian sticker and bookmark store prototype. English is the default for the storefront and admin. Both support Arabic right-to-left layout and light and dark themes.

## Run locally

Install Node.js, Python 3.10 or later, and Microsoft Edge. From the project directory:

```sh
npm install
npm run serve
```

Open the [storefront](http://127.0.0.1:3000/) or [local admin](http://127.0.0.1:3000/admin.html). The demo sign-in screen displays its PIN. Run the preview through the local HTTP server so the browser can load the JavaScript modules.

## Store and admin

- Browse vinyl stickers in 6, 8 and 10 cm sizes, choose matte or glossy, and explore 15 × 5 cm bookmarks.
- Build five- or ten-sticker bundles explicitly. Preview a sticker on one of five surfaces. The size guide uses proportional illustrations.
- Custom printing accepts one supported raster image. Only owner-configured sizes, quantities, materials and prices produce a checkout quote.
- Guest checkout makes a local order. Cash on delivery stays uncollected until recorded. Electronic transfers require enabled accounts and manual receipt review. Tracking displays the order and payment states after matching the order number and mobile number.
- Admin manages products, variants, categories, prices, coupons, fulfillment, payment review, customer gallery consent and bilingual policy publication.

## Tests

```sh
node --test
npm test
npm audit
```

The Playwright suite starts an isolated local server. Packing-slip PDF tests also require PyMuPDF (`python -m pip install pymupdf`).

## Records and production boundary

Orders, settings and file references live in the current browser profile. JSON backups carry records and references. Binary receipt and custom-print files are retained in that browser's IndexedDB. Before restoring, keep the original profile and validate the backup in a separate profile.

The preview binds to loopback and serves the app and its image assets. Use synthetic data. Live operations require a backend for authentication and authorization, customer data, pricing, inventory, payment verification, uploads, tracking and audit logs.

[Design system](docs/DESIGN_SYSTEM.md) · [Production requirements](docs/PRODUCTION-READINESS.md)
