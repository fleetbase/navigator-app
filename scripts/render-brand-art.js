#!/usr/bin/env node
/**
 * Renders Navigator's own artwork from its SVG sources in assets/brand/ to the
 * PNGs that scripts/generate-app-assets.js reads:
 *
 *   assets/brand/navigator-icon.svg          → assets/app-icon.png (1024, opaque), assets/play-store-app-icon.png (512)
 *   assets/brand/navigator-launch.svg        → assets/launch-background.png (the iOS launch screen, full bleed)
 *   assets/brand/navigator-splash-logo.svg   → assets/splash-screen.png (the Android 12+ splash logo)
 *   assets/brand/navigator-notification.svg  → assets/notification-icon.png (white silhouette)
 *
 *   node scripts/render-brand-art.js && yarn generate:app-icon && yarn generate:launch-screen
 *
 * A white-label build doesn't need this: it puts its own PNGs in brand/.
 */
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const at = (file) => path.join(ROOT, file);

async function render(svg, out, width, height, { opaque = false } = {}) {
    let image = sharp(at(svg), { density: 72 * Math.max(width / 120, height / 844, 1) }).resize(width, height, { fit: 'cover', position: 'center' });
    if (opaque) image = image.flatten({ background: '#04060B' });
    await image.png().toFile(at(out));
    console.log(`${svg} → ${out} (${width}×${height})`);
}

(async () => {
    await render('assets/brand/navigator-icon.svg', 'assets/app-icon.png', 1024, 1024, { opaque: true });
    await render('assets/brand/navigator-icon.svg', 'assets/brand/navigator-icon-1024.png', 1024, 1024, { opaque: true });
    await render('assets/brand/navigator-icon.svg', 'assets/play-store-app-icon.png', 512, 512, { opaque: true });
    // 1290×2796 is the largest iPhone at 3×; the launch screen fills (aspect fill) every other size from it.
    await render('assets/brand/navigator-launch.svg', 'assets/launch-background.png', 1290, 2796, { opaque: true });
    await render('assets/brand/navigator-splash-logo.svg', 'assets/splash-screen.png', 1024, 1024);
    await render('assets/brand/navigator-notification.svg', 'assets/notification-icon.png', 512, 512);
})().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
});
