# RANDEX PH — Mobile Test Setup

## Option A: Instant Phone Install (PWA — No APK needed)
1. Copy `manifest.webmanifest` and `sw.js` into your GitHub repository root (or `public/`).
2. Paste the tags from `index-pwa-snippet.html` into your `index.html` `<head>`.
3. Enable GitHub Pages in your repository Settings → Pages, then open the link on your phone and tap "Add to Home Screen".

## Option B: Free Android .APK Built on GitHub
1. Copy `capacitor.config.json` and `.github/workflows/build-android-apk.yml` into your GitHub repo.
2. Push to `main` (or open the Actions tab on GitHub and click "Run workflow").
3. Download `app-debug.apk` from the completed workflow Artifacts and install it on your Android phone to test.
