# STICKIFY 21 image performance

The live storefront already selected some WebP variants in browsers that support srcset. The page measurements compare actual live requests to the new local build. The individual table compares the preserved raster originals with the generated 400px variants, or 128px for the logo. Sizes are decimal KB.

| Asset | Original KB | Original dimensions | Optimized dimensions | WebP KB | AVIF KB |
| --- | ---: | --- | --- | ---: | ---: |
| ANM-15 | 364.7 | 736 × 1051 | 400 × 571 | 23.0 | 16.3 |
| BOK-01 | 347.9 | 1264 × 848 | 400 × 268 | 12.5 | 10.3 |
| MEM-29 | 346.5 | 655 × 673 | 400 × 411 | 25.6 | 14.7 |
| MOV-07 | 344.1 | 736 × 736 | 400 × 400 | 27.0 | 18.8 |
| MOV-06 | 307.7 | 736 × 736 | 400 × 400 | 17.9 | 12.1 |
| MOV-03 | 201.0 | 736 × 736 | 400 × 400 | 10.7 | 8.8 |
| MOV-05 | 182.3 | 600 × 600 | 400 × 400 | 11.6 | 9.8 |
| MOV-02 | 166.8 | 420 × 460 | 400 × 438 | 22.4 | 17.8 |
| MOV-01 | 162.7 | 600 × 600 | 400 × 400 | 14.3 | 11.3 |
| MOV-04 | 160.1 | 686 × 602 | 400 × 351 | 13.9 | 10.9 |
| TEC-03 | 121.1 | 605 × 564 | 400 × 373 | 14.4 | 10.8 |
| MEM-02 | 63.3 | 600 × 600 | 400 × 400 | 11.0 | 8.6 |
| Logo | 78.0 | 1024 × 1024 | 128 × 128 | 2.8 | 2.1 |

## Files changed

- scripts/optimize-images.mjs, package.json, package-lock.json and .gitignore add the Sharp generator, incremental commands and generated asset exclusion from Git.
- assets/_originals/catalog/ holds 221 unmodified source images moved from catalog/. Git records each rename.
- images-manifest.json and src/data/images-generated.js record formats, actual dimensions, byte sizes and fingerprinted paths.
- src/data/seed.js, src/storefront/images.js, src/storefront/cards.js, src/i18n/ar.js and src/i18n/en.js resolve artwork and supply localized alternative text.
- app.js, src/storefront/homeContent.js, src/storefront/publicContent.js, src/storefront/commerceUi.js, src/storefront/commerceFlow.js, src/storefront/previewStudio.js and src/storefront/printStudio.js integrate optimized or uploaded images. PNG mockup export is still a local download.
- storefront.css and public-content.css preserve picture layout and reserve pre-rendered artwork space.
- scripts/build-site.mjs, production/build.py and production/store-worker.mjs build and serve the optimized assets, set cache rules, redirect legacy PNG and logo URLs on Cloudflare, and exclude source art. scripts/build-images.py was retired.
- scripts/check-images.mjs and .github/workflows/image-checks.yml check deploy image budgets and markup on each GitHub push.
- scripts/build_seed.py and four existing upload test fixtures follow the retained source paths and stable image keys.
- CHANGELOG-IMAGES.md and TODO-FOR-OWNER.md document verification and remaining inputs.

## Reproduce the checks

Run npm ci, then npm run build:site and npm run check:images. The generator records actual widths when a source is smaller than a target or a variant needs to be reduced to meet its byte budget.

After publishing the approved build, open the live page, scroll through the section to measure, then paste the following into DevTools. The script checks same-origin HTTP images and falls back to resource timing if HEAD omits the size.

    console.table(await Promise.all([...document.images].map(async image => {
      const url = new URL(image.currentSrc || image.src, document.baseURI);
      const display = image.getBoundingClientRect();
      const timing = performance.getEntriesByName(url.href, 'resource').at(-1);
      let bytes = timing?.encodedBodySize || 0;
      if (url.origin === location.origin && /^https?:$/.test(url.protocol)) {
        const head = await fetch(url, {method: 'HEAD'}).catch(() => null);
        bytes = Number(head?.headers.get('content-length')) || bytes;
      }
      return {
        file: url.protocol === 'data:' || url.protocol === 'blob:' ? url.protocol : url.pathname,
        KB: bytes ? (bytes / 1000).toFixed(1) : 'unknown',
        natural: image.naturalWidth + ' × ' + image.naturalHeight,
        displayed: Math.round(display.width) + ' × ' + Math.round(display.height),
        lazy: image.loading === 'lazy',
        alt: image.alt
      };
    })));

## Browser measurements

Measured with Edge at a 390px viewport and device scale factor 2. Totals include unique image response bytes after scrolling to the footer on the homepage and through the first 20 product positions on the catalog. The browser still decides when to request lazy images.

| Page | Live baseline KB | Optimized local build KB | Mobile Lighthouse Performance | Total CLS |
| --- | ---: | ---: | ---: | ---: |
| Home | 297.1 | 131.3 | 99 | 0.002 |
| Catalog | 415.4 | 143.7 | 92 | 0.087 |
| ANM-15 product page | 127.7 | 33.1 | 99 | 0.034 |
| Custom print | — | — | 100 | 0.028 |

In the first 20 catalog cards, the browser fetched eight unique raster URLs (other artwork was inline). Those image responses fell from 247.8 KB to 92.1 KB, with the largest optimized card response at 17.8 KB.

Lighthouse reported zero estimated image delivery savings on the four tested pages. Total CLS is still nonzero, including a small shift in the pre-rendered product image area. Images have intrinsic dimensions and the product artwork box has a fixed aspect ratio. A zero-CLS claim is not supported by these runs.

The six built-storefront Playwright checks, twelve mobile checkout and collection regressions, and 34 Node tests passed. The production Worker also passed a Wrangler dry run. The existing PNG-export placement test passed on the developer shell. A separate test of the built Preview Studio loaded the optimized mockup and exported a valid PNG without a PNG image request. The 390px homepage and 1440px catalog were visually inspected. The hosted storefront was used only as the measurement baseline.

## Product artwork follow-up

The Arabic mobile product fallback places its artwork ahead of the copy, matching the interactive product dialog. The desktop layout keeps the previous order. Both reserve a square box before the image loads. With fonts and the image deliberately delayed, the artwork box stayed at 356 × 356 CSS pixels at 390px and 679 × 679 at 1440px, with identical positions before and after loading. The preview build's local mobile Lighthouse product score was 100, with total CLS 0.028. The recorded shifts affected text and the header rather than the product image. The browser regression in tests/storefront-audit.browser.js checks the delayed mobile case.
