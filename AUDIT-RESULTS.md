# STICKIFY 21 audit results

## Mobile Lighthouse

Lighthouse 13.8.0 used its mobile preset in headless Microsoft Edge on the generated site served locally with gzip compression. These are the recorded scores for that build. They do not represent production network measurements.

| Page | Performance | Accessibility | Best Practices | SEO |
| --- | ---: | ---: | ---: | ---: |
| / | 96 | 100 | 100 | 100 |
| /ar/catalog | 90 | 100 | 100 | 100 |
| /ar/product/ANM-15 | 93 | 100 | 100 | 100 |
| /ar/custom-print | 100 | 100 | 100 | 100 |

## Checks run

- 34 of 34 Node tests passed.
- 19 of 19 targeted Playwright tests passed on the legacy developer shell. Coverage included collection scrolling, mobile checkout, the public admin link boundary and hostname-specific robots behavior.
- 5 of 5 Playwright tests passed on the minified, generated storefront. The checks covered initial HTML with JavaScript disabled, Arabic and English routes, legacy links, browser storage denied, keyboard navigation, mobile WhatsApp placement and adding a product to the cart through to checkout. No order submission was made.
- The HTML5 parser checked 775 HTML files with no parse errors, duplicate IDs or missing image alt attributes. The sitemap contains 508 distinct localized URLs. All declared Open Graph images exist and are 1200 × 630.
- The Cloudflare Worker bundle passed a Wrangler dry run. Cloudflare did not receive a production deployment.
- The Arabic home page at 390px and English catalogue at 1440px were inspected in Edge.
- The redacted credential-format scan found no matches in tracked text or its reachable Git history for the patterns checked.

## Limits and follow-up

- The full legacy Playwright suite was not rerun. The counts above cover the named tests.
- A complete translation extraction and manual keyboard, RTL and contrast review across all studio and admin states remain open. Recently viewed remains a page and inline section.
- The GitHub Pages static catalog filter needs JavaScript for a category query. Product images without raster artwork use the general sharing image.
- The requested production domain did not resolve from the audit environment. Verify DNS, the live Worker and private admin protection before release. See TODO-FOR-OWNER.md for content approvals and publishing tasks.
