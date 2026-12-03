#!/usr/bin/env node
/**
 * Makes the iOS launch screen a full-bleed picture instead of a centred logo:
 * writes the BootSplashBackground image set from one tall PNG and rewrites
 * BootSplash.storyboard to show it filling the screen (aspect fill) over the
 * background colour. The phone draws this before the app starts, so it has no
 * motion; src/v3/launch/LaunchCurtain.tsx takes over from the same frame.
 *
 *   node scripts/fix-ios-launch-screen.js --input ./assets/launch-background.png --background #04060B
 *
 * The input should be 1290×2796 (the largest iPhone at 3×), the subject kept
 * clear of the edges, since other sizes crop it slightly.
 */
const fs = require('fs');
const path = require('path');
const sharp = require('sharp');

const ROOT = path.resolve(__dirname, '..');
const arg = (name, fallback) => {
    const index = process.argv.indexOf(name);
    return index === -1 ? fallback : process.argv[index + 1] || fallback;
};
const input = path.resolve(process.cwd(), arg('--input', './assets/launch-background.png'));
const background = arg('--background', '#04060B');
const app = path.join(ROOT, 'ios/NavigatorApp');
const set = path.join(app, 'Images.xcassets/BootSplashBackground.imageset');

const channel = (hex, at) => (parseInt(hex.slice(at, at + 2), 16) / 255).toFixed(16);

(async () => {
    fs.mkdirSync(set, { recursive: true });
    const base = { width: 430, height: 932 };
    const files = [];
    for (const scale of [1, 2, 3]) {
        const filename = `launch-background@${scale}x.png`;
        await sharp(input).resize(base.width * scale, base.height * scale, { fit: 'cover' }).png().toFile(path.join(set, filename));
        files.push({ idiom: 'universal', filename, scale: `${scale}x` });
    }
    fs.writeFileSync(path.join(set, 'Contents.json'), JSON.stringify({ images: files, info: { author: 'xcode', version: 1 } }, null, 2) + '\n');

    const [r, g, b] = [channel(background, 1), channel(background, 3), channel(background, 5)];
    fs.writeFileSync(
        path.join(app, 'BootSplash.storyboard'),
        `<?xml version="1.0" encoding="UTF-8"?>
<document type="com.apple.InterfaceBuilder3.CocoaTouch.Storyboard.XIB" version="3.0" toolsVersion="21701" targetRuntime="iOS.CocoaTouch" propertyAccessControl="none" useAutolayout="YES" launchScreen="YES" useTraitCollections="YES" useSafeAreas="YES" colorMatched="YES" initialViewController="01J-lp-oVM">
    <device id="retina6_12" orientation="portrait" appearance="dark"/>
    <dependencies>
        <deployment identifier="iOS"/>
        <plugIn identifier="com.apple.InterfaceBuilder.IBCocoaTouchPlugin" version="21678"/>
        <capability name="Safe area layout guides" minToolsVersion="9.0"/>
        <capability name="documents saved in the Xcode 8 format" minToolsVersion="8.0"/>
    </dependencies>
    <scenes>
        <!--View Controller-->
        <scene sceneID="EHf-IW-A2E">
            <objects>
                <viewController modalTransitionStyle="crossDissolve" id="01J-lp-oVM" sceneMemberID="viewController">
                    <view key="view" autoresizesSubviews="NO" contentMode="scaleToFill" id="Ze5-6b-2t3">
                        <rect key="frame" x="0.0" y="0.0" width="393" height="852"/>
                        <autoresizingMask key="autoresizingMask" widthSizable="YES" heightSizable="YES"/>
                        <subviews>
                            <imageView autoresizesSubviews="NO" clipsSubviews="YES" userInteractionEnabled="NO" contentMode="scaleAspectFill" image="BootSplashBackground" translatesAutoresizingMaskIntoConstraints="NO" id="3lX-Ut-9ad">
                                <rect key="frame" x="0.0" y="0.0" width="393" height="852"/>
                                <accessibility key="accessibilityConfiguration">
                                    <accessibilityTraits key="traits" image="YES" notEnabled="YES"/>
                                </accessibility>
                            </imageView>
                        </subviews>
                        <viewLayoutGuide key="safeArea" id="Bcu-3y-fUS"/>
                        <color key="backgroundColor" red="${r}" green="${g}" blue="${b}" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>
                        <constraints>
                            <constraint firstItem="3lX-Ut-9ad" firstAttribute="top" secondItem="Ze5-6b-2t3" secondAttribute="top" id="Lc1-tP-0a1"/>
                            <constraint firstItem="3lX-Ut-9ad" firstAttribute="bottom" secondItem="Ze5-6b-2t3" secondAttribute="bottom" id="Lc1-bT-0a2"/>
                            <constraint firstItem="3lX-Ut-9ad" firstAttribute="leading" secondItem="Ze5-6b-2t3" secondAttribute="leading" id="Lc1-lD-0a3"/>
                            <constraint firstItem="3lX-Ut-9ad" firstAttribute="trailing" secondItem="Ze5-6b-2t3" secondAttribute="trailing" id="Lc1-tR-0a4"/>
                        </constraints>
                    </view>
                </viewController>
                <placeholder placeholderIdentifier="IBFirstResponder" id="iYj-Kq-Ea1" userLabel="First Responder" sceneMemberID="firstResponder"/>
            </objects>
            <point key="canvasLocation" x="0.0" y="0.0"/>
        </scene>
    </scenes>
    <resources>
        <image name="BootSplashBackground" width="430" height="932"/>
    </resources>
</document>
`
    );
    console.log(`Updated the iOS launch screen from ${path.relative(process.cwd(), input)}`);
})().catch((error) => {
    console.error(error.message || error);
    process.exit(1);
});
