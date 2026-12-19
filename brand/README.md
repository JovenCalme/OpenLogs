# OpenLogs brand

| File | Use |
|---|---|
| `openlogs-app-icon.png` | The artwork supplied as `黑科研2.tga`, used as the application icon, favicon, installer and uninstaller icon. Run `npm run icons` to regenerate the platform icon files in `src-tauri/icons/`. |
| `openlogs-mark.svg` | The log mark used in OpenLogs brand artwork. |
| `openlogs-wordmark-on-dark.svg`, `openlogs-wordmark-on-light.svg` | The "openlogs" wordmark for dark and light backgrounds, with the beaver and the log mark as its two "o"; the letters are Fraunces 700 converted to outlines, so no font is needed. |
| `openlogs-beaver-on-dark.svg`, `openlogs-beaver-on-light.svg` | The beaver "o" on its own. |
| `openlogs-social-preview.png` | The repository's social preview (1280×640), rendered from `social-preview.html` (needs `npm --prefix ui install` for its font) with a browser at that window size, for example from this folder: `msedge --headless --window-size=1280,640 --screenshot=openlogs-social-preview.png social-preview.html`. GitHub has no API for it; upload it under the repository's Settings → General → Social preview. |

Colours: wood `#e8913a`; bark `#4a2511` (`#8b5a35` on dark); growth ring, pith and crack `#4a2511`; letters `#f4eadb` on dark and `#4a2511` on light. The beaver's teeth are in the letter colour.

`npm run icons` rewrites `icon.icns` with different bytes on every run even when nothing changed (the Tauri CLI orders its entries at random); discard such an icns-only change.

The app header draws the wordmark itself (`ui/src/components/AppLogo.tsx`, geometry in `logoGeometry.ts`) so it follows the theme. `AppLogo.test.tsx` keeps its shapes identical to the wordmark artwork.
