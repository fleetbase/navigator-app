#!/usr/bin/env node
/**
 * Writes every iOS app icon size listed in AppIcon.appiconset/Contents.json from
 * one 1024×1024 PNG (no transparency: iOS fills transparent pixels with black).
 *
 *   node scripts/write-ios-app-icons.js --input ./assets/app-icon.png
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
    const index = process.argv.indexOf(name);
    return index === -1 ? fallback : process.argv[index + 1] || fallback;
};
const input = path.resolve(process.cwd(), arg('--input', './assets/app-icon.png'));
const set = path.join(ROOT, arg('--set', 'ios/NavigatorApp/Images.xcassets/AppIcon.appiconset'));

(async () => {
    const { images } = JSON.parse(fs.readFileSync(path.join(set, 'Contents.json'), 'utf8'));
    await Promise.all(
        images
            .filter((image) => image.filename && image.size)
            .map((image) => {
                const points = parseFloat(image.size.split('x')[0]);
                const scale = parseFloat(image.scale ?? '1x');
                const px = Math.round(points * scale);
                return sharp(input).resize(px, px, { fit: 'cover' }).flatten({ background: '#000000' }).png().toFile(path.join(set, image.filename));
            })
    );
    console.log(`Updated ${images.length} iOS app icons from ${path.relative(process.cwd(), input)}`);
})().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
});
