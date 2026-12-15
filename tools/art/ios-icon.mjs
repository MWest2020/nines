// The iOS app icon (docs/how-to/ios.md): the launcher icon's player on night blue, drawn by
// tools/art/draw-art.mjs (iconImage), at the one size Xcode asks for, 1024 x 1024. Written without an
// alpha channel: App Store Connect refuses an app icon that has one. tests/ios.test.ts checks it.
//
//   node tools/art/ios-icon.mjs           writes the icon
//   node tools/art/ios-icon.mjs --check   fails when the committed icon differs

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { iconImage } from './draw-art.mjs';
import { encodePng } from './png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
export const IOS_ICON = 'ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png';

/** The icon as PNG bytes: a full square (iOS rounds the corners), the player 768 px tall. */
export function iosIcon() {
  return encodePng(iconImage(1024, 48, 'square'), { alpha: false });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const path = join(ROOT, IOS_ICON);
  if (process.argv.includes('--check')) {
    if (!readFileSync(path).equals(iosIcon())) {
      console.error(`${IOS_ICON} differs from tools/art/ios-icon.mjs; run: node tools/art/ios-icon.mjs`);
      process.exit(1);
    }
  } else {
    writeFileSync(path, iosIcon());
    console.log(`wrote ${IOS_ICON}`);
  }
}
