# STICKIFY 21 storefront audit

The changes are on the local storefront-audit branch. The build preserves the existing vanilla JavaScript, Tailwind and checkout services. Publish only generated files from site-build on a static host. Use the existing Worker and its production build for real checkout and tracking.

| Item | Files and result |
| --- | --- |
| 1 | index.html, src/core/storeFoundation.js, production/store-worker.mjs, production/wrangler.jsonc and translations remove public administration links. The public build excludes the local admin document and admin authentication module. |
| 2 | The redacted scan summary is below. tests/stage6-boundaries.spec.js checks the public link boundary. |
| 3 | index.html adds the robots meta tag on github.io only. tests/stage6-boundaries.spec.js tests both hostnames with intercepted responses. |
| 4 | scripts/build-site.mjs, src/core/legacy-routes.js, src/storefront/routing.js, app.js and production/store-worker.mjs add path pages, a 404 document, legacy hash migration, SKU links, and smooth collection scrolling. Static hosts can add a trailing slash. |
| 5 | scripts/build-site.mjs generates localized titles, descriptions, canonical URLs, Open Graph metadata and Twitter cards. |
| 6 | scripts/build-site.mjs and src/i18n/index.js generate Arabic-first pages, English siblings and ar-EG, en and x-default alternates. The raw developer shell retains its legacy English default. |
| 7 | scripts/build-site.mjs emits the bilingual sitemap and robots file. index.html removes meta keywords. |
| 8 | scripts/build-site.mjs and src/storefront/publicContent.js emit Organization, WebSite, BreadcrumbList, Product with catalog-based offers and FAQPage JSON-LD. |
| 9 | index.html and src/i18n/{ar,en}.js retain the existing hero heading and add a visible product and location subheading. |
| 10 | scripts/build-site.mjs renders home collections, featured products, a complete catalog, product copy and published gallery photos into HTML. On static hosts the bookmarks query is applied by JavaScript because a query does not select a different HTML file. The same complete catalog is readable without JavaScript. |
| 11 | scripts/build-images.py builds 1200 × 630 sharing cards from approved assets. Products that lack a raster file use the default image. |
| 12 | src/config/site-config.js and scripts/build-site.mjs share the SITE_URL used for canonical, OG and sitemap URLs. |
| 13 | src/i18n/{ar,en}.js, index.html, app.js and src/storefront/publicContent.js centralize the audited public copy. Admin, some commerce/studio labels and legacy template fallback strings still need a complete extraction pass. |
| 14 | index.html, src/i18n/index.js, the dictionaries and build-time translation fix the named mixed-language surfaces. Data can still contain seller-supplied content in a single language. |
| 15 | index.html, publicContent.js and the dictionaries use Track order / تتبع طلبك on public navigation. |
| 16 | src/i18n/index.js and src/core/legacy-routes.js guard language persistence and prioritize the URL prefix. |
| 17 | storefront.css, the existing logical styles in foundation.css, and locally served IBM Plex Sans Arabic support RTL. The entire interface was not individually checked for mirrored icons. |
| 18 | src/config/site-config.js, src/storefront/homeContent.js and index.html add the trust links with optional owner fields omitted when empty. |
| 19 | homeContent.js, cards.js and the existing pricing engine provide collection starting prices and a worked bundle example. |
| 20 | src/config/site-config.js, homeContent.js, publicContent.js and app.js hide empty home gallery/reviews and require approved records with consent. |
| 21 | index.html and the dictionaries add the business and university custom-print copy with the specified 10-piece minimum. |
| 22 | publicContent.js, homeContent.js and site-config.js add public telephone, WhatsApp with a message, and optional contact channels. |
| 23 | storefront.css and homeContent.js position the mobile WhatsApp link above the bottom bar. It is suppressed where a checkout or dialog needs the space. |
| 24 | cards.js and publicContent.js add localized product and gallery alternative text. Decorative hero cutouts and repeated logos have blank alternative text by design. A full image-by-image audit of all studio state is pending. |
| 25 | app.js and index.html add labeled, visible counts, tooltips and a shared polite announcement region. |
| 26 | storefront.css, the existing responsive CSS and routing.js expose only the relevant primary navigation and mark the current route. |
| 27 | The existing Recently viewed feature is an inline section and dedicated page, so it retains normal page focus and hides empty content. No new dialog was added for it. The existing product dialog keeps its Escape and focus handling. |
| 28 | storefront.css applies visible focus and the audited pages use existing contrasting text tokens. Lighthouse results are recorded separately below. This is not a full manual WCAG conformance audit. |
| 29 | The skip link is tested as the first focusable element on mobile. Core routes and the product dialog were keyboard-tested. Full keyboard coverage of every studio interaction is pending. |
| 30 | storefront.css disables smooth scrolling for reduced-motion preferences and retains the existing global reduced-motion rules. |
| 31 | scripts/build-images.py, cards.js and the build add responsive WebP derivatives and dimensions for hero and catalog art. Dynamic studio images and owner-supplied assets are not all transformed. |
| 32 | app.js dynamically imports the bundle and preview modules. scripts/build-site.mjs combines CSS and inlines a small critical block. Terser minifies emitted JavaScript without changing source modules. Full unused CSS removal is pending. |
| 33 | scripts/build-site.mjs serves local fonts with swap and preloads the primary Arabic face. Font licenses ship with assets. |
| 34 | The build fingerprints the storefront stylesheet and emits Cloudflare Pages / Netlify cache headers. The Worker supplies equivalent rules for those assets. GitHub Pages ignores the _headers file. |
| 35 | See the actual mobile Lighthouse scores below. |
| 36 | app.js preserves a friendly fallback when browser data fails and reports studio build failures. tests/storefront-audit.browser.js sweeps the listed public paths for uncaught page errors. |
| 37 | src/core/browserStorage.js, app.js, localAdapter.js, commerceFlow.js and guarded i18n provide a temporary browser session when Web Storage is denied. The private admin and browser file permission edge cases were not audited end to end. |
| 38 | site-config.js, index.html, homeContent.js and the build render a business location only when the owner supplies it. |

## Redacted repository scan

The tracked source scan looked for common API key, access token, private-key and quoted credential assignment patterns. It returned no matches for those credential formats or email addresses. The private administration host remains in the standalone legacy admin entry. The copied public site excludes that entry. Other phone-number-shaped values were test fixtures and three formatting placeholder keys per locale. The storefront continues using the existing public WhatsApp value. Pattern matching does not verify account permissions or scan images, browser data or hosted secrets.

## Reproduce the build

1. Run npm ci and install Pillow in the active Python environment.
2. Run npm run build:site. For GitHub project hosting, run node scripts/build-site.mjs --base=/stickify21-test/ after building CSS and publish the generated directory.
3. Run node node_modules/@playwright/test/cli.js test --config playwright.site.config.js.
4. Run python scripts/serve-built.py site-build 42831 to inspect the static pages. Use the Worker build for real commerce. A static deployment uses the local demo adapter.

## Verification

See AUDIT-RESULTS.md for the recorded Lighthouse and test results.
