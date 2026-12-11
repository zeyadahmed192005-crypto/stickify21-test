# STICKIFY 21 owner checklist

## Business information to confirm

- Confirm the advertised sticker prices for 6, 8 and 10 cm, in matte and glossy, and the price of the 15 × 5 cm bookmark. The build reads current catalog prices through the existing pricing configuration. Confirm any per-product overrides and keep custom printing quote-based unless you approve a separate price list.
- Specify the public delivery estimate in working days in both languages. Confirm the delivery area, fees and free-shipping exclusions in the live admin. Confirm the intended Cairo-only rollout separately before advertising it.
- Confirm which payment methods to advertise in the trust strip and keep account instructions in the live admin. Do not place transfer credentials or private numbers in the public site config.
- Approve the final shipping, returns, cancellation, payments, custom-printing, privacy and terms copy before publishing those policies. Provide the approved Arabic and English versions in the admin.
- Provide a public telephone if it differs from the existing WhatsApp business number, and approved Instagram, Facebook and support email addresses if you want them shown.
- Supply the public business location line in both languages if you want it in the footer.
- Provide real photos and reviews with explicit publication consent, localized captions or quotes where available, and the approved display name for each reviewer. The corresponding home sections stay hidden until a record qualifies.
- Provide raster artwork for designs with only an SVG or no approved artwork if every product needs its own social sharing card.

Optional public facts go in src/config/site-config.js. Catalog prices and operational settings stay in the existing catalog and admin.

## Steps to complete outside the code

1. Confirm the private administration host is protected by Cloudflare Access or equivalent identity enforcement. Verify access with the owner account and denial from an account without access. Removing links cannot enforce authentication.
2. Point stickify21.com to the live Worker, complete HTTPS and confirm the Worker’s APP_ORIGIN matches the public hostname when you switch it. The requested domain did not resolve from the audit environment. Check that checkout, tracking and the private admin service are available on the intended production deployment.
3. For a GitHub Pages project preview, publish the generated output with the project base path. Verify that the GitHub host returns the noindex meta tag after JavaScript runs. A static-only preview does not provide the production order API.
4. After publishing and verifying the domain, submit the generated sitemap in Google Search Console and check the Arabic and English canonicals. Check previews in Facebook Sharing Debugger and a WhatsApp test conversation.
5. Repeat the mobile Lighthouse runs from the actual production hostname. Verify a real-device checkout and an authorized test order separately before launch.

## Image performance follow-up

- No catalog SKU was missing an Arabic or English name. Raster originals were unavailable for S21-01, DEV-01, DEV-02, ARB-01, ARB-02, FAC-01, FAC-02, ANM-DEMO, GAM-01, GYM-01, BM-01, BM-02 and BM-03. The storefront uses existing safe SVG artwork where available. Supply original raster art for these SKUs if they need individual responsive derivatives or social cards.
- GitHub Pages ignores custom cache headers. For a standalone static deployment, Cloudflare Pages can honor _headers on its free tier. Keep real checkout and tracking on the existing Cloudflare Worker, which applies cache rules to fingerprinted images.
- Repeat the image checks on the public hostname after approving a release. CDN behavior and network conditions can affect Lighthouse results.
