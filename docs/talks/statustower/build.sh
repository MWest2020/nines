#!/usr/bin/env bash
# Renders the talk (slides.md) to PDF, HTML and a notes file in test-results/talk-statustower/ (git-ignored).
# The site's pixel font (tools/site/pixel-font.mjs) and its village strip (web/build.mjs) are
# generated there first; nothing binary is committed. Marp CLI is pinned; it drives the Playwright
# Chromium under the memory cap (AGENTS.md).
#
#   docs/talks/statustower/build.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "$here/../../.." && pwd)"
out="$root/test-results/talk-statustower"
mkdir -p "$out"
node "$root/tools/site/pixel-font.mjs" "$out/nines-pixel.woff"
# the village strip under the site's hero, drawn from the game's map as web/build.mjs does
(cd "$root" && node --input-type=module -e "
  import { writeFileSync } from 'node:fs';
  import { villageStrip } from './web/build.mjs';
  import { encodePng } from './tools/art/png.mjs';
  writeFileSync(process.argv[1], encodePng(villageStrip()));
" "$out/village.png")
chrome="${CHROME_PATH:-$(ls -d "$HOME"/.cache/ms-playwright/chromium-*/chrome-linux*/chrome 2>/dev/null | sort | tail -1)}"
if pgrep -f 'chrome-headless-shell|chromium' >/dev/null; then
  echo "another browser is running: wait for it (AGENTS.md, Machine load)" >&2
  exit 1
fi
marp() {
  CHROME_PATH="$chrome" timeout -s KILL 600 systemd-run --user --scope -q -p MemoryMax=1500M -p MemorySwapMax=0 \
    npx --yes @marp-team/marp-cli@4.5.1 --allow-local-files "$@" </dev/null  # no stdin: Marp would wait to read one
}
cd "$here"
marp slides.md --pdf -o "$out/slides.pdf"
marp slides.md --pdf --pdf-notes -o "$out/slides-with-notes.pdf"
marp slides.md --notes -o "$out/speaker-notes.txt"
echo "wrote $out/slides.pdf, slides-with-notes.pdf and speaker-notes.txt"
