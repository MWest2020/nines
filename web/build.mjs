// Builds worldofnines.com into dist-site/: the website around the game, with the game itself
// under /play/. Plain Node, no dependencies: pages are template strings (web/copy.mjs holds the
// words), images are drawn from the game's own art (tools/art, tools/store) or are screenshots of
// the game (web/img/, made by tools/site/shots.py), and the pixel font is the game's font as a
// WOFF file (tools/site/pixel-font.mjs). Nothing on the site loads from another origin.
//
//   npm run build         the game, into dist/ (this script copies it to dist-site/play/)
//   npm run build:site    this script; fails on a broken internal link or a remote resource
//
// Options: --out <dir> (default dist-site), --no-game (skip copying dist/, for tests).

import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CHARACTERS, iconImage, PALETTE as P } from '../tools/art/draw-art.mjs';
import { encodePng } from '../tools/art/png.mjs';
import { blit, image, rect, renderMap, standing, TAGLINE, terminal, text, textWidth } from '../tools/store/draw-store.mjs';
import { FAMILY, woff } from '../tools/site/pixel-font.mjs';
import { CONTACT, COPY, LOCALES, PLAY, PLAY_STORE, REPO, ROUTES } from './copy.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web');
export const ORIGIN = 'https://worldofnines.com';
const T = 16;

/** The brand line is English in both languages; on a Dutch page it says so for screen readers. */
const brand = (locale, text) => (locale === 'en' ? esc(text) : `<span lang="en">${esc(text)}</span>`);

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- images drawn from the game's art

/** The strip of Junior Village under the hero: the street, the buildings and a few people. */
export function villageStrip() {
  const map = renderMap('junior-village');
  const crop = { x: 0, y: 88, w: 640, h: 192 };
  const img = image(crop.w, crop.h);
  blit(img, map, 0, 0, 1, crop.x, crop.y, crop.w, crop.h);
  const at = (tx, ty) => [tx * T - crop.x, ty * T - crop.y];
  for (const [spec, facing, tx, ty] of [
    [CHARACTERS.ravi, 'right', 17, 13],
    [CHARACTERS.player, 'down', 19, 13],
    [CHARACTERS.femke, 'left', 21, 13],
    [CHARACTERS.ravi, 'down', 7, 14],
    [CHARACTERS.femke, 'down', 30, 14],
  ].filter(([spec]) => spec)) {
    const [x, y] = at(tx, ty);
    blit(img, standing(spec, facing), x, y, 1);
  }
  return img;
}

/** The Open Graph / Twitter card picture, 1200 x 630, in the feature graphic's style. */
export function cardImage(locale) {
  const W = 1200;
  const H = 630;
  const img = image(W, H);
  rect(img, 0, 0, W, H, P.ink);
  const village = renderMap('junior-village');
  const scale = 3;
  const cx = 64;
  const cy = 60;
  blit(img, village, 0, 0, scale, cx, cy, Math.ceil(W / scale), Math.ceil(H / scale));
  const at = (tx, ty) => [(tx * T - cx) * scale, (ty * T - cy) * scale];
  for (const [spec, facing, tx, ty] of [
    [CHARACTERS.ravi, 'right', 17, 13],
    [CHARACTERS.player, 'down', 19, 13],
    [CHARACTERS.femke, 'left', 21, 13],
  ]) {
    const [x, y] = at(tx, ty);
    blit(img, standing(spec, facing), x, y, scale);
  }
  const band = 600;
  const px = 10;
  for (let y = 0; y < H; y += px) {
    const step = [0, 1, 2, 1][(y / px) % 4] * px;
    rect(img, 0, y, band + step, px, P.night);
    rect(img, band + step, y, px, px, P.ink);
  }
  const s = 14;
  text(img, 56, 44, 'Nines', P.gold, s, P.ink);
  const [l1, l2] = TAGLINE[locale];
  const ts = 5;
  const ty = 44 + 7 * s + 34;
  text(img, 56, ty, l1, P.paper, ts, P.ink);
  text(img, 56, ty + 10 * ts + 4, l2, P.gold, ts, P.ink);
  terminal(img, 56, 340, 4);
  return img;
}

// ---- assets with content hashes

class Out {
  constructor(dir) {
    this.dir = dir;
    this.files = new Map(); // site path -> Buffer
  }
  write(path, data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    this.files.set(path, buf);
    const file = join(this.dir, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, buf);
    return path;
  }
  /** Write under /assets/ with a content hash in the name; returns the URL. */
  asset(name, data) {
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const hash = createHash('sha256').update(buf).digest('hex').slice(0, 10);
    const dot = name.lastIndexOf('.');
    return this.write(`/assets/${name.slice(0, dot)}.${hash}${name.slice(dot)}`, buf);
  }
}

const pngSize = (buf) => ({ width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) });

function webpSize(buf) {
  // RIFF....WEBP then VP8 / VP8L / VP8X
  const kind = buf.subarray(12, 16).toString('latin1');
  if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) };
  }
  if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
  throw new Error('not a WebP file');
}

/** A .ico holding PNG images (every browser reads PNG inside ICO). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach((png, i) => {
    const { width, height } = pngSize(png);
    const at = 6 + i * 16;
    head.writeUInt8(width >= 256 ? 0 : width, at);
    head.writeUInt8(height >= 256 ? 0 : height, at + 1);
    head.writeUInt16LE(1, at + 4);
    head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(png.length, at + 8);
    head.writeUInt32LE(offset, at + 12);
    offset += png.length;
  });
  return Buffer.concat([head, ...pngs]);
}

// ---- page parts

function head({ locale, page, title, description, path, assets, extraHead = '' }) {
  const c = COPY[locale];
  const alt = ROUTES[page];
  const hreflang = alt
    ? LOCALES.map((l) => `<link rel="alternate" hreflang="${l}" href="${ORIGIN}${alt[l]}">`).join('\n    ') + `\n    <link rel="alternate" hreflang="x-default" href="${ORIGIN}${alt.en}">`
    : '';
  const card = assets.cards[locale];
  return `<!doctype html>
<html lang="${locale}">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'">
    <meta name="referrer" content="strict-origin-when-cross-origin">
    <title>${esc(title)}</title>
    <meta name="description" content="${esc(description)}">
    ${path ? `<link rel="canonical" href="${ORIGIN}${path}">` : '<meta name="robots" content="noindex">'}
    ${hreflang}
    <meta property="og:type" content="website">
    <meta property="og:site_name" content="Nines">
    <meta property="og:title" content="${esc(title)}">
    <meta property="og:description" content="${esc(description)}">
    ${path ? `<meta property="og:url" content="${ORIGIN}${path}">` : ''}
    <meta property="og:image" content="${ORIGIN}${card}">
    <meta property="og:image:width" content="1200">
    <meta property="og:image:height" content="630">
    <meta property="og:image:alt" content="${esc(`Nines: ${c.home.tagline}`)}">
    <meta property="og:locale" content="${locale === 'nl' ? 'nl_NL' : 'en_US'}">
    <meta name="twitter:card" content="summary_large_image">
    <meta name="twitter:title" content="${esc(title)}">
    <meta name="twitter:description" content="${esc(description)}">
    <meta name="twitter:image" content="${ORIGIN}${card}">
    <meta name="theme-color" content="#101820">
    <link rel="icon" href="/favicon.ico" sizes="32x32">
    <link rel="icon" href="${assets.icon32}" type="image/png" sizes="32x32">
    <link rel="apple-touch-icon" href="/apple-touch-icon.png">
    <link rel="preload" href="${assets.font}" as="font" type="font/woff" crossorigin>
    <link rel="stylesheet" href="${assets.css}">
    <script src="${assets.js}"></script>${extraHead}
  </head>`;
}

// The supporter gate's notice a week before it goes on (src/core/paywall.json, `announce`; Mark,
// 29 Nov 2026): a line under the header on every page, while the gate itself is still off.
const PAYWALL_FLAGS = JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'paywall.json'), 'utf8'));
let notice = null;

/** The notice's words for a page, or '' when there is none. */
function noticeLine(locale) {
  if (!notice) return '';
  const text = COPY[locale].paygateNotice.replaceAll('{date}', esc(notice.announceDate[locale])).replaceAll('{price}', esc(notice.price));
  return `
    <p class="notice" role="status"><span class="notice-inner">${text}</span></p>`;
}

function header(locale, page) {
  const c = COPY[locale];
  const r = (p) => ROUTES[p][locale];
  const other = locale === 'en' ? 'nl' : 'en';
  const otherPath = (ROUTES[page] ?? ROUTES.home)[other];
  const current = (p) => (p === page ? ' aria-current="page"' : '');
  return `
  <body class="page-${page}">
    <a class="skip" href="#main">${c.skip}</a>
    <header class="top">
      <div class="top-inner">
        <a class="brand" href="${r('home')}"${current('home')}><span class="brand-mark" aria-hidden="true"></span>Nines</a>
        <button class="menu-btn" type="button" aria-expanded="false" aria-controls="site-nav">${c.nav.menu}</button>
        <nav id="site-nav" class="site-nav" aria-label="${locale === 'nl' ? 'Hoofdmenu' : 'Main'}">
          <ul>
            <li><a href="${PLAY}" class="nav-play">${c.nav.play}</a></li>
            <li><a href="${r('contribute')}"${current('contribute')}>${c.nav.contribute}</a></li>
            <li><a href="${r('organisations')}"${current('organisations')}>${c.nav.organisations}</a></li>
            <li><a class="lang" href="${otherPath}" hreflang="${other}" lang="${other}" aria-label="${COPY[other].langShort}, ${c.nav.switchLabel}"><span class="lang-short">${COPY[other].langShort}</span><span class="lang-long">${c.nav.switchLabel}</span></a></li>
          </ul>
        </nav>
      </div>
    </header>${noticeLine(locale)}`;
}

function footer(locale) {
  const c = COPY[locale];
  return `
    <footer class="foot">
      <div class="foot-inner">
        <p class="foot-brand"><span class="pixel">Nines</span> <span class="foot-tag">${brand(locale, c.home.tagline)}</span></p>
        <p>${c.footer.line}</p>
        <ul class="foot-links">
          <li><a href="${REPO}">${c.footer.source}</a></li>
          <li><a href="${ROUTES.privacy[locale]}">${c.footer.privacy}</a></li>
          <li><a href="${ROUTES.support[locale]}">${c.footer.support}</a></li>
          <li><a href="mailto:${CONTACT}">${c.footer.contact}</a></li>
        </ul>
        <p class="foot-copy">${c.footer.copyright}</p>
      </div>
    </footer>
  </body>
</html>
`;
}

function playButtons(locale) {
  const c = COPY[locale];
  return `<div class="cta">
          <div class="cta-play">
            <a class="btn btn-play" href="${PLAY}"><span class="btn-caret" aria-hidden="true">&gt;</span> ${c.playCta}</a>
            <p class="cta-note">${c.playNote}</p>
          </div>
          <a class="gplay" href="${PLAY_STORE}" rel="noopener"><span class="gplay-label">${c.googlePlay}</span></a>
        </div>`;
}

function picture(shot, alt) {
  return `<img src="${shot.src}" width="${shot.width}" height="${shot.height}" alt="${esc(alt)}" loading="lazy" decoding="async">`;
}

// ---- pages

function homePage(locale, assets, hero) {
  const c = COPY[locale];
  const h = c.home;
  const scenes = hero.scenes.map((s) => ({
    host: s.host,
    brief: s.brief[locale],
    steps: s.steps.map((st) => ({ cmd: st.cmd, out: st.out, note: st.note?.[locale] })),
    done: s.done[locale],
  }));
  // the first scene, typed out in full: what a reader without JavaScript (or with reduced
  // motion) sees, and what the animation types again
  const prompt = (host) => `<span class="t-prompt">dev@${host}:~$</span> `;
  const sceneHtml = (s) =>
    [`<span class="t-brief"># ${esc(s.brief)}</span>`]
      .concat(
        s.steps.flatMap((st) => [
          `${prompt(s.host)}<span class="t-cmd">${esc(st.cmd)}</span>`,
          ...(st.note ? [`<span class="t-note">${esc(st.note)}</span>`] : []),
          ...st.out.map((l) => `<span class="t-out">${esc(l)}</span>`),
        ]),
      )
      .concat([`<span class="t-done">${esc(s.done)}</span>`])
      .map((l) => (l.startsWith('<span class="t-prompt">') ? `<span>${l}</span>` : l))
      .join('');
  const transcript = scenes
    .map((s) => `${s.brief}\n${s.steps.map((st) => [`$ ${st.cmd}`, ...(st.note ? [st.note] : []), ...st.out].join('\n')).join('\n')}\n${s.done}`)
    .join('\n\n');
  const features = h.features
    .filter((f) => assets.shots[`${f.id}-${locale}`])
    .map((f, i) => {
      const shot = assets.shots[`${f.id}-${locale}`];
      return `
        <article class="feature${i % 2 ? ' feature-flip' : ''}" id="f-${f.id}">
          <div class="feature-shot"><div class="frame">${picture(shot, f.alt)}</div></div>
          <div class="feature-text">
            <p class="feature-num" aria-hidden="true">0${i + 1}</p>
            <h3>${f.title}</h3>
            <p>${f.text}</p>
          </div>
        </article>`;
    })
    .join('');
  const data = JSON.stringify({ scenes, labels: { pause: h.termPause, play: h.termPlay } }).replace(/</g, '\\u003c');
  return `${head({ locale, page: 'home', title: h.title, description: h.description, path: ROUTES.home[locale], assets })}${header(locale, 'home')}
    <main id="main">
      <section class="hero" aria-labelledby="hero-title">
        <div class="stars" aria-hidden="true"></div>
        <div class="hero-inner">
          <div class="hero-copy">
            <h1 id="hero-title" class="logo"><span class="logo-word">Nines</span><span class="sr-only">: </span><span class="logo-tag">${brand(locale, h.tagline)}</span></h1>
            <div class="chooser" data-chooser>
              <p class="chooser-name">${h.chooserName}</p>
              <p class="chooser-q">${h.chooserQ}</p>
              <ul class="chooser-list">
                ${h.choices.map((ch, i) => `<li${i === 0 ? ' class="is-on"' : ''}>${esc(ch)}</li>`).join('\n                ')}
              </ul>
            </div>
            <p class="angle">${h.angle}</p>
            ${playButtons(locale)}
          </div>
          <figure class="term" aria-labelledby="term-cap">
            <div class="term-bar">
              <span class="term-dots" aria-hidden="true"><i></i><i></i><i></i></span>
              <span class="term-host" data-host>${scenes[0].host}</span>
              <button class="term-btn" type="button" data-pause hidden>${h.termPause}</button>
            </div>
            <pre class="term-screen" aria-hidden="true" data-screen>${sceneHtml(scenes[0])}</pre>
            <figcaption id="term-cap" class="term-cap">${h.termLabel}</figcaption>
            <div class="sr-only">${esc(transcript).replace(/\n/g, '<br>')}</div>
          </figure>
        </div>
        <div class="ground" role="img" aria-label="${locale === 'nl' ? 'Juniordorp: de straat, het kantoor en een paar collega\u2019s, in pixel-art' : 'Junior Village: the street, the office and a few colleagues, in pixel art'}"></div>
      </section>

      <section class="who" aria-labelledby="who-title">
        <div class="wrap">
          <h2 id="who-title" class="h-pixel">${h.forWhoTitle}</h2>
          <ul class="chips">${h.forWho.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
          <p class="who-text">${h.forWhoText}</p>
        </div>
      </section>

      <section class="features" aria-labelledby="features-title">
        <div class="wrap">
          <h2 id="features-title" class="h-pixel">${h.featuresTitle}</h2>${features}
        </div>
      </section>

      <section class="band" aria-labelledby="band-title">
        <div class="wrap band-inner">
          <h2 id="band-title" class="h-pixel">${h.bandTitle}</h2>
          <p>${h.bandText}</p>
          ${playButtons(locale)}
        </div>
      </section>

      <section class="faq" aria-labelledby="faq-title">
        <div class="wrap wrap-narrow">
          <h2 id="faq-title" class="h-pixel">${h.faqTitle}</h2>
          ${h.faq.map(([q, a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join('\n          ')}
        </div>
      </section>

      <section class="orgs" aria-labelledby="orgs-title">
        <div class="wrap wrap-narrow">
          <h2 id="orgs-title" class="h-pixel">${h.orgsTitle}</h2>
          <p>${h.orgsText} <a href="${ROUTES.organisations[locale]}">${h.orgsLink}</a></p>
        </div>
      </section>
      <script type="application/json" id="hero-data">${data}</script>
    </main>${footer(locale)}`;
}

function contributePage(locale, assets) {
  const c = COPY[locale].contribute;
  return `${head({ locale, page: 'contribute', title: `${c.title} · Nines`, description: c.description, path: ROUTES.contribute[locale], assets })}${header(locale, 'contribute')}
    <main id="main" class="doc">
      <div class="doc-head"><div class="wrap wrap-narrow"><h1 class="h-pixel">${c.title}</h1><p class="lead">${c.lead}</p></div></div>
      <div class="wrap wrap-narrow doc-body">
        <h2 class="h-pixel">${c.cameoTitle}</h2>
        ${c.cameoText}
        <h2 class="h-pixel">${c.treeTitle}</h2>
        <div class="tree" role="group" aria-label="content/quests/your-quest/">
          <p class="tree-root">content/quests/<span class="t-path">your-quest</span>/</p>
          <dl>${c.tree.map(([f, d]) => `<div><dt>${esc(f)}</dt><dd>${d}</dd></div>`).join('')}</dl>
        </div>
        <h2 class="h-pixel">${c.stepsTitle}</h2>
        <ol class="steps">${c.steps.map((s) => `<li>${s}</li>`).join('')}</ol>
        <h2 class="h-pixel">${c.rulesTitle}</h2>
        <ul class="rules">${c.rules.map((s) => `<li>${s}</li>`).join('')}</ul>
        <h2 class="h-pixel">${c.licenceTitle}</h2>
        ${c.licence}
        <h2 class="h-pixel">${c.ctaTitle}</h2>
        <p class="link-row">
          <a class="btn" href="${REPO}">${c.ctaRepo}</a>
          <a class="btn btn-ghost" href="${REPO}/blob/main/CONTRIBUTING.md">${c.ctaGuide}</a>
          <a class="btn btn-ghost" href="${REPO}/issues">${c.ctaIssues}</a>
        </p>
      </div>
    </main>${footer(locale)}`;
}

function organisationsPage(locale, assets) {
  const c = COPY[locale].organisations;
  return `${head({ locale, page: 'organisations', title: `${c.title} · Nines`, description: c.description, path: ROUTES.organisations[locale], assets })}${header(locale, 'organisations')}
    <main id="main" class="doc">
      <div class="doc-head"><div class="wrap wrap-narrow"><h1 class="h-pixel">${c.title}</h1><p class="lead">${c.lead}</p></div></div>
      <div class="wrap wrap-narrow doc-body">
        <h2 class="h-pixel">${c.usesTitle}</h2>
        <dl class="uses">${c.uses.map(([t, d]) => `<div><dt>${t}</dt><dd>${d}</dd></div>`).join('')}</dl>
        <h2 class="h-pixel">${c.coversTitle}</h2>
        <ul class="ticks">${c.covers.map((s) => `<li>${s}</li>`).join('')}</ul>
        <h2 class="h-pixel">${c.howTitle}</h2>
        <ul class="ticks">${c.how.map((s) => `<li>${s}</li>`).join('')}</ul>
        <h2 class="h-pixel">${c.customTitle}</h2>
        <p>${c.customText}</p>
        <h2 class="h-pixel">${c.licenceTitle}</h2>
        <p>${c.licenceText}</p>
        <div class="contact">
          <h2 class="h-pixel">${c.contactTitle}</h2>
          <p>${c.contactText} <a href="mailto:${CONTACT}">${CONTACT}</a></p>
        </div>
        ${playButtons(locale)}
      </div>
    </main>${footer(locale)}`;
}

/** The privacy page: the same text as site/privacy.html (the game ships that file), per language. */
function privacyPage(locale, assets) {
  const c = COPY[locale].privacy;
  // a section about a feature behind a release flag (<!-- release:<flag> -->, tools/vite-plugin-site.ts) is
  // in the game's own copy only in a build with that flag; the website's game is the production build, so this
  // page keeps exactly the sections whose flag src/core/flags.json has on (the new-game intro's since 12 Dec
  // 2026; the mentor hint's stays out of worldofnines.com until Mark says production)
  const flags = JSON.parse(readFileSync(join(ROOT, 'src', 'core', 'flags.json'), 'utf8'));
  const src = readFileSync(join(ROOT, 'site', 'privacy.html'), 'utf8').replace(/<!-- release:([A-Za-z]+) -->([\s\S]*?)<!-- \/release:\1 -->\n?/g, (_, flag, body) => {
    if (!Object.hasOwn(flags, flag)) throw new Error(`site/privacy.html: a section for an unknown release flag ${flag}`);
    return flags[flag] === true ? body : '';
  });
  const updated = /<p class="updated">([^<]*)<\/p>/.exec(src)?.[1] ?? '';
  const m = new RegExp(`<section id="${locale}" lang="${locale}">([\\s\\S]*?)</section>`).exec(src);
  if (!m) throw new Error(`site/privacy.html has no <section id="${locale}">`);
  const body = m[1].replace(/<h2>[^<]*<\/h2>/, '').replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>');
  const other = locale === 'en' ? 'nl' : 'en';
  return `${head({ locale, page: 'privacy', title: `${c.title} · Nines`, description: c.description, path: ROUTES.privacy[locale], assets })}${header(locale, 'privacy')}
    <main id="main" class="doc">
      <div class="doc-head"><div class="wrap wrap-narrow"><h1 class="h-pixel">${c.title}</h1><p class="lead updated">${esc(updated)}</p></div></div>
      <div class="wrap wrap-narrow doc-body prose">
        ${body.trim()}
        <p class="other-lang"><a href="${ROUTES.privacy[other]}" hreflang="${other}" lang="${other}">${c.other}</a></p>
      </div>
    </main>${footer(locale)}`;
}

/** Help: how to reach us, the unlock and Restore purchase, moving progress (the App Store's support URL). */
function supportPage(locale, assets) {
  const c = COPY[locale].support;
  const other = locale === 'en' ? 'nl' : 'en';
  return `${head({ locale, page: 'support', title: `${c.title} · Nines`, description: c.description, path: ROUTES.support[locale], assets })}${header(locale, 'support')}
    <main id="main" class="doc">
      <div class="doc-head"><div class="wrap wrap-narrow"><h1 class="h-pixel">${c.title}</h1><p class="lead">${c.lead}</p></div></div>
      <div class="wrap wrap-narrow doc-body">
        <div class="contact">
          <h2 class="h-pixel">${c.contactTitle}</h2>
          <p>E-mail: <a href="mailto:${CONTACT}">${CONTACT}</a></p>
          <p>${c.issuesText} <a href="${REPO}/issues">github.com/MWest2020/nines/issues</a></p>
        </div>
        <h2 class="h-pixel">${c.bugTitle}</h2>
        <p>${c.bugText}</p>
        <h2 class="h-pixel">${c.unlockTitle}</h2>
        ${c.unlockText.map((s) => `<p>${s}</p>`).join('\n        ')}
        <h2 class="h-pixel">${c.transferTitle}</h2>
        <p>${c.transferText}</p>
        <p class="other-lang"><a href="${ROUTES.support[other]}" hreflang="${other}" lang="${other}">${c.other}</a></p>
      </div>
    </main>${footer(locale)}`;
}

function notFoundPage(assets) {
  const en = COPY.en.notFound;
  const nl = COPY.nl.notFound;
  return `${head({ locale: 'en', page: 'notfound', title: `${en.title} · Nines`, description: en.plain, path: null, assets })}${header('en', 'notfound')}
    <main id="main" class="doc">
      <div class="wrap wrap-narrow doc-body notfound">
        <h1 class="h-pixel">404</h1>
        <pre class="term-mini"><span class="t-prompt">dev@nines:~$</span> cd /this-page
<span class="t-err">${esc(en.text)}</span></pre>
        <p>${esc(en.plain)}</p>
        <p><a class="btn" href="/">${en.home}</a></p>
        <p lang="nl">${esc(nl.plain)} <a href="/nl/">${nl.home}</a></p>
      </div>
    </main>${footer('en')}`;
}

// ---- checks on what was built

/** Every href/src that points into the site must exist; nothing may load from elsewhere. */
export function checkSite(dir, { game = true } = {}) {
  const problems = [];
  const walk = (d) => readdirSync(d).flatMap((n) => (statSync(join(d, n)).isDirectory() ? walk(join(d, n)) : [join(d, n)]));
  const all = new Set(walk(dir).map((f) => '/' + relative(dir, f).split('\\').join('/')));
  const exists = (p) => {
    const clean = decodeURIComponent(p.split('#')[0].split('?')[0]);
    if (clean.endsWith('/')) return all.has(clean + 'index.html');
    return all.has(clean) || all.has(clean + '/index.html') || all.has(clean + '.html');
  };
  for (const f of [...all].filter((p) => p.endsWith('.html') && !p.startsWith('/play/'))) {
    const html = readFileSync(join(dir, f), 'utf8');
    if (!/<html lang="(en|nl)">/.test(html)) problems.push(`${f}: no lang`);
    if (!/<title>[^<]+<\/title>/.test(html)) problems.push(`${f}: no title`);
    for (const m of html.matchAll(/<img\b[^>]*>/g)) if (!/\balt="[^"]+"/.test(m[0])) problems.push(`${f}: an image without alt text`);
    // resources the page loads: same origin only
    for (const m of html.matchAll(/<(?:script|img|source|link)\b[^>]*?\b(?:src|href|srcset)="([^"]+)"/g)) {
      const tag = m[0];
      const url = m[1];
      if (/^<link/.test(tag) && /rel="(canonical|alternate)"/.test(tag)) continue;
      if (/^(https?:)?\/\//.test(url) || url.startsWith('data:')) problems.push(`${f}: loads ${url} from elsewhere`);
      else if (!exists(url)) problems.push(`${f}: ${url} does not exist`);
    }
    for (const m of html.matchAll(/<a\b[^>]*\bhref="([^"]+)"/g)) {
      const url = m[1];
      if (/^(https?:|mailto:)/.test(url) || url.startsWith('#')) continue;
      if (!game && url.startsWith('/play/')) continue;
      if (!exists(url)) problems.push(`${f}: link to ${url} is broken`);
    }
    if (/<iframe|<form|\son[a-z]+\s*=/i.test(html)) problems.push(`${f}: an iframe, form or inline handler`);
  }
  for (const f of [...all].filter((p) => p.endsWith('.css') || p.endsWith('.js'))) {
    if (f.startsWith('/play/')) continue;
    const text = readFileSync(join(dir, f), 'utf8');
    if (/https?:\/\//.test(text)) problems.push(`${f}: a remote URL`);
    if (/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource|localStorage|document\.cookie)\b/.test(text)) problems.push(`${f}: a network or storage API`);
  }
  return problems;
}

// ---- the build

export function build({ out = join(ROOT, 'dist-site'), game = true, paywall = PAYWALL_FLAGS } = {}) {
  notice = paywall.announce === true && paywall.enabled !== true ? paywall : null;
  if (notice && LOCALES.some((l) => !notice.announceDate?.[l])) throw new Error('src/core/paywall.json: announce needs announceDate in every language');
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  const o = new Out(out);
  const hero = JSON.parse(readFileSync(join(WEB, 'hero.json'), 'utf8'));

  // the font, the village strip and the icons, drawn from the game's own data
  const font = o.asset('nines-pixel.woff', woff());
  const strip = o.asset('village.png', encodePng(villageStrip()));
  const icon32 = encodePng(iconImage(32, 2, 'square'));
  const icon16 = encodePng(iconImage(16, 1, 'square'));
  o.write('/favicon.ico', ico([icon16, icon32]));
  o.write('/apple-touch-icon.png', encodePng(iconImage(180, 10, 'square'), { alpha: false }));
  const cards = Object.fromEntries(LOCALES.map((l) => [l, o.write(`/card-${l}.png`, encodePng(cardImage(l), { alpha: false }))]));

  // screenshots of the game (web/img/<feature>-<locale>.webp|png)
  const shots = {};
  const imgDir = join(WEB, 'img');
  for (const f of existsSync(imgDir) ? readdirSync(imgDir).sort() : []) {
    const m = /^([a-z]+-(?:en|nl))\.(webp|png)$/.exec(f);
    if (!m) continue;
    const buf = readFileSync(join(imgDir, f));
    shots[m[1]] = { src: o.asset(f, buf), ...(m[2] === 'png' ? pngSize(buf) : webpSize(buf)) };
  }

  let css = readFileSync(join(WEB, 'assets', 'site.css'), 'utf8');
  css = css.replaceAll('__FONT_FAMILY__', FAMILY).replaceAll('__FONT_URL__', font).replaceAll('__VILLAGE_URL__', strip);
  const assets = {
    font,
    icon32: o.asset('icon-32.png', icon32),
    css: o.asset('site.css', css),
    js: o.asset('site.js', readFileSync(join(WEB, 'assets', 'site.js'), 'utf8')),
    cards,
    shots,
  };

  for (const l of LOCALES) {
    const page = (p) => ROUTES[p][l] + 'index.html';
    o.write(page('home'), homePage(l, assets, hero));
    o.write(page('contribute'), contributePage(l, assets));
    o.write(page('organisations'), organisationsPage(l, assets));
    o.write(page('privacy'), privacyPage(l, assets));
    o.write(page('support'), supportPage(l, assets));
  }
  o.write('/404.html', notFoundPage(assets));

  // crawlers, Cloudflare Pages' headers and redirects
  const urls = Object.values(ROUTES).flatMap((r) => LOCALES.map((l) => ({ r, l })));
  o.write(
    '/sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n` +
      urls
        .map(({ r, l }) => `  <url>\n    <loc>${ORIGIN}${r[l]}</loc>\n${LOCALES.map((x) => `    <xhtml:link rel="alternate" hreflang="${x}" href="${ORIGIN}${r[x]}"/>`).join('\n')}\n  </url>`)
        .join('\n') +
      `\n  <url>\n    <loc>${ORIGIN}${PLAY}</loc>\n  </url>\n</urlset>\n`,
  );
  o.write('/robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`);
  o.write(
    '/_headers',
    [
      '/*',
      '  X-Content-Type-Options: nosniff',
      '  Referrer-Policy: strict-origin-when-cross-origin',
      '  X-Frame-Options: DENY',
      '/assets/*',
      '  Cache-Control: public, max-age=31536000, immutable',
      // the website pages need no device features; the game under /play/ sets its own rules
      ...['/', '/nl/*', '/contribute/*', '/for-organisations/*', '/privacy/*', '/support/*', '/404.html'].flatMap((p) => [p, '  Permissions-Policy: camera=(), microphone=(), geolocation=()']),
      '/play/sw.js',
      '  Cache-Control: no-cache',
      '',
    ].join('\n'),
  );
  // the Play listing's privacy URL, the old GitHub Pages file names and the old schools pages
  // (Mark, 30 Nov 2026, #58: the page is for organisations now, schools and companies)
  o.write(
    '/_redirects',
    ['/privacy.html /privacy/ 301', '/nl/privacy.html /nl/privacy/ 301', ...['/for-schools', '/for-schools/', '/for-schools/*'].map((p) => `${p} /for-organisations/ 301`),
      ...['/nl/voor-scholen', '/nl/voor-scholen/', '/nl/voor-scholen/*'].map((p) => `${p} /nl/voor-organisaties/ 301`),
      ''].join('\n'),
  );

  // the game, under /play/ (dist/ uses relative URLs only, so it runs from any folder)
  if (game) {
    const dist = join(ROOT, 'dist');
    if (!existsSync(join(dist, 'index.html'))) throw new Error('dist/ is missing: run npm run build first');
    cpSync(dist, join(out, 'play'), { recursive: true });
  }

  const problems = checkSite(out, { game });
  if (problems.length > 0) throw new Error(`site check failed:\n  ${problems.join('\n  ')}`);
  return { out, files: o.files, assets };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const i = process.argv.indexOf('--out');
  const out = i > 0 ? process.argv[i + 1] : undefined;
  const r = build({ out, game: !process.argv.includes('--no-game') });
  const shots = Object.keys(r.assets.shots).length;
  console.log(`site built in ${relative(process.cwd(), r.out) || '.'}: ${r.files.size} files, ${shots} screenshots${process.argv.includes('--no-game') ? ', without the game' : ', the game under /play/'}`);
}
