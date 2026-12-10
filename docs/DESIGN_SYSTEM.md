# STICKIFY 21 Design System

Review the component page at `/design-preview.html` over the local static server. The showcase uses the supplied logo and catalog artwork from ANM-15, MEM-29 and TEC-03. Its form and file picker use local sample state. They do not create orders, upload files, or change the catalog.

## Tokens and typography

`foundation.css` owns the shared palette and semantic CSS properties. Use `--canvas` for the page, `--panel` for content surfaces, `--raised` for selected or elevated surfaces, `--copy` and `--subtle` for text, and `--control-line` and `--focus` for interactive boundaries. Brand orange uses ink text. Product artwork retains its color across themes.

English and LTR are the default. Use Space Grotesk for English and IBM Plex Sans Arabic for optional Arabic RTL, with system fallbacks. The responsive scale is 38–64 px for hero, 30–44 px for page headings, 24–32 px for section headings, 17–20 px for product headings, 15–16 px for body, 12–13 px for captions, and 20–22 px for prices. Use the 4 px spacing scale and the 10 px component radius. Layouts use a 1360 px content limit and logical CSS properties.

## Controls and navigation

Use native controls where available. Keep primary controls at least 44 px in both dimensions. The showcase demonstrates native radio and checkbox controls, selects, inputs and error messaging, a quantity field, progress, details disclosure, file selection, and a modal dialog that restores focus and closes with Escape. Keep status messages in live regions and use labels to identify selection and errors. Buttons and theme controls share tokens with the storefront.

The storefront uses existing section anchors and product/track hash URLs. The sticky header exposes search and navigation on mobile. The five bottom destinations use existing storefront flows. The bottom bar yields while a dialog is open. `src/i18n/` continues to control language and direction. `src/core/theme.js` stores the shared storefront/preview theme preference in `stickify21_store_theme`. The admin keeps its current independent theme control.

## Data and later stages

`src/data/storage.js` remains the storefront's data access entry point. `prepareLegacySnapshot(snapshot)` in `src/data/migrationPreview.js` validates the shape and version of an explicit dry-run input and returns a deep copy with counts. It flags duplicate IDs/SKUs and future versions. It does not run on storefront startup. Later stages must add identity reconciliation, the approved field mappings, and atomic activation and rollback before migration of actual browser data. The current adapter continues to own existing persisted records.

Stage 2 adopts these tokens across the new editorial home, gallery and catalog, and replaces the current section navigation with the approved route model as pages land. Legacy checkout/admin styling and full storefront component contrast remain for their respective implementation stages.
