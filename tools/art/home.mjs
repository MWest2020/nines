// The home's tileset (assets/tiles/home.png): the player's bedroom upstairs and the living room and
// kitchen downstairs, where a new game wakes up (release flag newGameIntro, src/core/flags.ts), and the
// few things of the street outside and the neighbours' houses that the shared sheets lack. Own pixel art
// in the palette of DESIGN.md, released CC0, drawn by tools/art/draw-art.mjs (drawHome) and placed by
// tools/maps/build-maps.mjs. Its own sheet, used only by the maps of the home and its street, so a build
// with the flag off leaves the maps out and this image with them; the shared sheets stay as they are.
//
// Layout, 8 tiles per row (HOME below names each tile):
//   row 0   wallpaper (bedroom upper, lower; downstairs upper, lower), the kitchen floor, the CRT on
//           its desk, the desk with a keyboard and a mug, the beige PC tower
//   row 1   two game consoles of our own (a low dark box with a corded pad, a white box with a
//           wireless pad), two cable tangles (drawn over the floor), the bed (head, foot), two posters
//   row 2-  the rug (a 3 x 3 border set), the stairs down, the stairs up (wall part, floor part), the
//           fridge (top, bottom), the coffee machine and the router on its shelf (both drawn over),
//           the door mat, the TV, the family photo, a beanbag, a shelf of game boxes, a pizza box, and
//           the homelab: a small open rack, two tiles high (a switch, a mini PC, a NAS, a UPS)
//   row 5   Loopback Lane, the street the home stands on, and the neighbours' houses: two garden beds
//           (lettuce, carrots), a watering can, a cracked handheld console, a dial-up modem on a desk, a
//           gaming desk with two monitors and a light strip, energy drink cans, a garden gnome with a laptop

import { image, pattern, PALETTE as P, rect, set } from './figure.mjs';

export const HOME_FILE = 'assets/tiles/home.png';
export const HOME_COLUMNS = 8;

const NAMES = [
  'wall-bed-upper', 'wall-bed-lower', 'wall-home-upper', 'wall-home-lower', 'kitchen-floor', 'crt-desk', 'keyboard-desk', 'pc-tower',
  'console-a', 'console-b', 'cables-a', 'cables-b', 'bed-head', 'bed-foot', 'poster-prompt', 'poster-uptime',
  'rug-tl', 'rug-t', 'rug-tr', 'rug-l', 'rug-c', 'rug-r', 'rug-bl', 'rug-b',
  'rug-br', 'stairs-down', 'stairs-up-upper', 'stairs-up-lower', 'fridge-top', 'fridge-bottom', 'coffee-machine', 'router-shelf',
  'door-mat', 'tv', 'family-photo', 'beanbag', 'game-shelf', 'pizza-box', 'homelab-top', 'homelab-bottom',
  'veg-lettuce', 'veg-carrots', 'watering-can', 'broken-console', 'modem-desk', 'gaming-desk', 'energy-cans', 'gnome',
];

/** Tile ids by name: HOME['crt-desk'] is the local id of the CRT on its desk. */
export const HOME = Object.fromEntries(NAMES.map((n, i) => [n, i]));
/** The tiles a sign object must cover (src/world/signs.ts SIGN_TILES lists the same ids for this sheet). */
export const HOME_SIGN_TILES = ['crt-desk', 'keyboard-desk', 'pc-tower', 'console-a', 'console-b', 'bed-head', 'bed-foot', 'poster-prompt', 'poster-uptime', 'fridge-top', 'fridge-bottom', 'coffee-machine', 'router-shelf', 'tv', 'family-photo', 'game-shelf', 'pizza-box', 'homelab-top', 'homelab-bottom', 'broken-console', 'modem-desk', 'gaming-desk', 'energy-cans', 'gnome'];
/** The rug as a 3 x 3 border set (tl, t, tr, l, c, r, bl, b, br), for the map builder's blob(). */
export const HOME_RUG = ['rug-tl', 'rug-t', 'rug-tr', 'rug-l', 'rug-c', 'rug-r', 'rug-bl', 'rug-b', 'rug-br'].map((n) => HOME[n]);

export function homeLayout() {
  const tilecount = NAMES.length;
  return { columns: HOME_COLUMNS, rows: tilecount / HOME_COLUMNS, tilecount };
}

// ---- drawing

/** Wallpaper: a base colour with thin stripes and a small repeating dot; the lower half ends in a skirting board. */
function wallpaper(img, ox, oy, { base, stripe, dot }, lower) {
  rect(img, ox, oy, 16, 16, base);
  for (let y = 0; y < 16; y++) for (const x of [3, 11]) set(img, ox + x, oy + y, stripe);
  for (const [x, y] of [[7, 3], [15, 7], [7, 11], [15, 15]]) set(img, ox + x, oy + y, dot);
  if (!lower) {
    rect(img, ox, oy, 16, 1, P.ink);
    rect(img, ox, oy + 1, 16, 1, stripe);
  } else {
    rect(img, ox, oy + 11, 16, 1, P.ink);
    rect(img, ox, oy + 12, 16, 2, P.wood);
    rect(img, ox, oy + 12, 16, 1, P.sand);
    rect(img, ox, oy + 14, 16, 1, P.bark);
    rect(img, ox, oy + 15, 16, 1, P.ink);
  }
}

const BEDROOM_WALL = { base: P.night, stripe: P.shadow, dot: P.ice };
const HOME_WALL = { base: P.paper, stripe: P.sand, dot: P.orange };

const TILES = {
  // the CRT on the desk: a beige set with a phosphor screen and an orange power light
  'crt-desk': [
    [
      '................',
      '...OOOOOOOOOO...',
      '..OPPPPPPPPPPO..',
      '..OPOOOOOOOOMO..',
      '..OPOKKKKKKOMO..',
      '..OPOKGGGKKOMO..',
      '..OPOKKKKKKOMO..',
      '..OPOKGGKGGOMO..',
      '..OPOKKKKKKOMO..',
      'OOOPOOOOOOOOMOOO',
      'OSOMMMMMMMMLMOSO',
      'OSSOOOOOOOOOOSSO',
      'OSSSSSSSSSSSSSSO',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OOOOOOOOOOOOOOOO',
    ],
    { O: P.ink, P: P.paper, M: P.mist, K: P.screen, G: P.phosphor, L: P.orange, S: P.sand, W: P.wood },
  ],
  // the desk with a keyboard and a mug of coffee
  'keyboard-desk': [
    [
      '................',
      '................',
      '................',
      '................',
      '................',
      '..........OOO...',
      '.........OPPPO..',
      '.........OBBBOO.',
      '.........OPPPO.O',
      '.........OPPPOO.',
      'OOOOOOOOOOOOOOOO',
      'OSOOOOOOOOOSSSSO',
      'OSOkMkMkMkOSSSSO',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OOOOOOOOOOOOOOOO',
    ],
    { O: P.ink, P: P.paper, B: P.bark, S: P.sand, W: P.wood, k: P.grey, M: P.mist },
  ],
  // a beige PC tower on the floor: a drive bay, a green power light, vents
  'pc-tower': [
    [
      '................',
      '....OOOOOOOO....',
      '....OPPPPPPMO...',
      '....OPOOOOPMO...',
      '....OPOkkOPMO...',
      '....OPOOOOPMO...',
      '....OPPPPPPMO...',
      '....OPPGPPPMO...',
      '....OPPPPPPMO...',
      '....OPkkkkPMO...',
      '....OPPPPPPMO...',
      '....OPkkkkPMO...',
      '....OPPPPPPMO...',
      '....OMMMMMMMO...',
      '....OOOOOOOOO...',
      '.....ss...ss....',
    ],
    { O: P.ink, P: P.paper, M: P.mist, k: P.grey, G: P.phosphor, s: P.shadow },
  ],
  // console A: a low dark box with a disc slot and a blue light, a corded pad in front
  'console-a': [
    [
      '................',
      '................',
      '..OOOOOOOOOOOO..',
      '..OTTTTTTTTTTO..',
      '..OTTTTTTTTTTO..',
      '..OOOOOOOOOOOO..',
      '..OFFFFFFFFFFO..',
      '..OFOOOOOOFFLO..',
      '..OFFFFFFFFFFO..',
      '..OOOOOOOOOOOO..',
      '.....O..........',
      '....O...........',
      '..OOOOOO........',
      '.OMMMMMMO.......',
      '.OMxMMyMO.......',
      '..OO..OO........',
    ],
    { O: P.ink, T: P.slate, F: P.shadow, L: P.sky, M: P.grey, x: P.clay, y: P.gold },
  ],
  // console B: a white box standing up, a lilac stripe, a round button, and a wireless pad
  'console-b': [
    [
      '................',
      '....OOOOOOO.....',
      '....OPPPPPPO....',
      '....OPPPPPPO....',
      '....OUUUUUUO....',
      '....OPPPPPPO....',
      '....OPPPLPPO....',
      '....OPPPPPPO....',
      '....OMMMMMMO....',
      '....OOOOOOOO....',
      '................',
      '.........OOOOO..',
      '........OIIIIIO.',
      '........OIgIrIO.',
      '.........OO.OO..',
      '................',
    ],
    { O: P.ink, P: P.paper, M: P.mist, U: P.lilac, L: P.sky, I: P.sky, g: P.leaf, r: P.clay },
  ],
  // cables on the floor: one plug and a long loop
  'cables-a': [
    [
      '................',
      '..OO............',
      '..OYO...........',
      '...OO...........',
      '....O...........',
      '....O.......OO..',
      '.....O.....O..O.',
      '......OO..O...O.',
      '........OO....O.',
      '..............O.',
      '.............O..',
      '..AAA.......O...',
      '.A...AA...OO....',
      '.A.....AAA......',
      '..A.............',
      '...A............',
    ],
    { O: P.ink, Y: P.gold, A: P.slate },
  ],
  // a coil of cable and a power strip
  'cables-b': [
    [
      '................',
      '.....OOOO.......',
      '....O....O......',
      '...O.OOO..O.....',
      '...O.O..O.O.....',
      '...O..OO..O.....',
      '....O....O......',
      '.....OOOO.O.....',
      '...........O....',
      '............O...',
      '...OOOOOOOOOOO..',
      '...OMWMWMWMWMO..',
      '...OMMMMMMMMRO..',
      '...OOOOOOOOOOO..',
      '................',
      '................',
    ],
    { O: P.ink, M: P.mist, W: P.ink, R: P.clay },
  ],
  // the bed, seen from above, head at the top: headboard, pillow, blanket
  'bed-head': [
    [
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OWBBBBBBBBBBBBWO',
      'OOOOOOOOOOOOOOOO',
      'OmmmmmmmmmmmmmmO',
      'OmOOOOOOOOOOOOmO',
      'OmOPPPPPPPPPPOmO',
      'OmOPPPPPPPPPMOmO',
      'OmOPPPPPPPPMMOmO',
      'OmOOOOOOOOOOOOmO',
      'OOOOOOOOOOOOOOOO',
      'OSSSSSSSSSSSSSSO',
      'OSsSSSsSSSsSSSsO',
      'OSSSSSSSSSSSSSSO',
      'OSSsSSSsSSSsSSSO',
      'OSSSSSSSSSSSSSSO',
    ],
    { O: P.ink, W: P.wood, B: P.bark, m: P.mist, P: P.paper, M: P.mist, S: P.sky, s: P.ice },
  ],
  'bed-foot': [
    [
      'OSsSSSsSSSsSSSsO',
      'OSSSSSSSSSSSSSSO',
      'OSSsSSSsSSSsSSSO',
      'OSSSSSSSSSSSSSSO',
      'OSsSSSsSSSsSSSsO',
      'OSSSSSSSSSSSSSSO',
      'OSSsSSSsSSSsSSSO',
      'OSSSSSSSSSSSSSSO',
      'OwwwwwwwwwwwwwwO',
      'OSSSSSSSSSSSSSSO',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OWBBBBBBBBBBBBWO',
      'OOOOOOOOOOOOOOOO',
      '.O............O.',
      '.O............O.',
    ],
    { O: P.ink, W: P.wood, B: P.bark, S: P.sky, s: P.ice, w: P.water },
  ],
  // a poster: a terminal prompt with a blinking cursor
  'poster-prompt': [
    [
      '................',
      '..OOOOOOOOOOOO..',
      '..OKKKKKKKKKKO..',
      '..OKGKKKKKKKKO..',
      '..OKKGKKKKKKKO..',
      '..OKGKKGGGKKKO..',
      '..OKKKKKKKKKKO..',
      '..OKIIIIKKKKKO..',
      '..OKKKKKKKKKKO..',
      '..OKIIKIIIKKKO..',
      '..OKKKKKKKKKKO..',
      '..OKGKGGKKKKKO..',
      '..OKKKKKKKKKKO..',
      '..OOOOOOOOOOOO..',
      '................',
      '................',
    ],
    { O: P.ink, K: P.screen, G: P.phosphor, I: P.ice },
  ],
  // a poster: an uptime chart, almost flat at the top, with a gold star
  'poster-uptime': [
    [
      '................',
      '..OOOOOOOOOOOO..',
      '..OPPPPPPPPPPO..',
      '..OPYPPPPPPPPO..',
      '..OPPPPPPPPPPO..',
      '..OPSSSSSSSSSO..',
      '..OPPPPPPPPPPO..',
      '..OPPPPPPPSPPO..',
      '..OPPPPPPPPPPO..',
      '..OkPPPPPPPPPO..',
      '..OkPPPPPPPPPO..',
      '..OkkkkkkkkkPO..',
      '..OPPPPPPPPPPO..',
      '..OOOOOOOOOOOO..',
      '................',
      '................',
    ],
    { O: P.ink, P: P.paper, S: P.sky, Y: P.gold, k: P.grey },
  ],
  // the router on a little wall shelf, its lights on
  'router-shelf': [
    [
      '................',
      '................',
      '..O.......O.....',
      '..O.......O.....',
      '...O.....O......',
      '...OOOOOOOO.....',
      '...OMMMMMMO.....',
      '...OGkGkYkO.....',
      '...OOOOOOOO.....',
      '..OWWWWWWWWO....',
      '..OOOOOOOOOO....',
      '....B....B......',
      '................',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, M: P.mist, G: P.phosphor, Y: P.gold, k: P.slate, W: P.wood, B: P.bark },
  ],
  // the coffee machine, drawn over a counter
  'coffee-machine': [
    [
      '................',
      '....OOOOOOO.....',
      '....OkkkkkkO....',
      '....OkRkkGkO....',
      '....OkkkkkkO....',
      '....OkOOOOkO....',
      '....OkO..OkO....',
      '....OkOPPOkO....',
      '....OkOBBOkO....',
      '....OkkkkkkO....',
      '....OOOOOOOO....',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, k: P.slate, R: P.clay, G: P.phosphor, P: P.paper, B: P.bark },
  ],
  // a TV on a low stand: a small dark set with a glare on its screen
  tv: [
    [
      '................',
      '................',
      '..OOOOOOOOOOOO..',
      '..OkkkkkkkkkkO..',
      '..OkNNNNNNNNkO..',
      '..OkNINNNNNNkO..',
      '..OkNNINNNNNkO..',
      '..OkNNNNNNNNkO..',
      '..OkNNNNNNNNkO..',
      '..OkkkkkkkLkkO..',
      '..OOOOOOOOOOOO..',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OWBBBBWWWBBBBBWO',
      'OOOOOOOOOOOOOOOO',
      '.O............O.',
    ],
    { O: P.ink, k: P.shadow, N: P.night, I: P.ice, L: P.clay, W: P.wood, B: P.bark },
  ],
  // a family photo in a wooden frame: three heads in a row
  'family-photo': [
    [
      '................',
      '................',
      '...OOOOOOOOOO...',
      '...OWWWWWWWWO...',
      '...OWIIIIIIWO...',
      '...OWIHIIHIWO...',
      '...OWHFIHFIWO...',
      '...OWFFHFFHWO...',
      '...OWCCFCCFWO...',
      '...OWCCCCCCWO...',
      '...OWWWWWWWWO...',
      '...OOOOOOOOOO...',
      '................',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, W: P.wood, I: P.ice, H: P.bark, F: P.orange, C: P.clay },
  ],
  // a beanbag in front of the consoles
  beanbag: [
    [
      '................',
      '................',
      '................',
      '.....OOOOO......',
      '....OLLUUUO.....',
      '...OLUUUUUUO....',
      '..OLUUUUUUUUO...',
      '..OUUUUUUUUUO...',
      '.OUUUUUUUUUUUO..',
      '.OUUUUUUUUUUdO..',
      '.OUUUUUUUUUddO..',
      '.OdUUUUUUUdddO..',
      '..OddddddddddO..',
      '...OOOOOOOOOO...',
      '................',
      '................',
    ],
    { O: P.ink, U: P.plum, L: P.lilac, d: P.ink },
  ],
  // a shelf of game boxes on the wall
  'game-shelf': [
    [
      '................',
      '................',
      '................',
      '.OSCFYUSCFYUSCO.',
      '.OSCFYUSCFYUSCO.',
      '.OSCFYUSCFYUSCO.',
      '.OSCFYUSCFYUSCO.',
      '.OOOOOOOOOOOOOO.',
      'OWWWWWWWWWWWWWWO',
      'OOOOOOOOOOOOOOOO',
      '..B..........B..',
      '................',
      '................',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, S: P.sky, C: P.clay, F: P.forest, Y: P.gold, U: P.plum, W: P.wood, B: P.bark },
  ],
  // last night's pizza box on the floor
  'pizza-box': [
    [
      '................',
      '................',
      '................',
      '................',
      '...OOOOOOOOOO...',
      '..OSSSSSSSSSSO..',
      '..OSSSSRRSSSSO..',
      '..OSSSRSSRSSSO..',
      '..OSSSRSSRSSSO..',
      '..OSSSSRRSSSSO..',
      '..OSSSSSSSSSSO..',
      '..OWWWWWWWWWWO..',
      '...OOOOOOOOOO...',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, S: P.sand, R: P.clay, W: P.wood },
  ],
  // the homelab, top: an open rack frame, a switch with its port lights, a mini PC
  'homelab-top': [
    [
      '................',
      '.OOOOOOOOOOOOOO.',
      '.OkkkkkkkkkkkkO.',
      '.OkOOOOOOOOOOkO.',
      '.OkOMMMMMMMMOkO.',
      '.OkOGsGsYsGsOkO.',
      '.OkOOOOOOOOOOkO.',
      '.Ok..........kO.',
      '.OkOOOOOOO...kO.',
      '.OkOPPPPPPO..kO.',
      '.OkOPPPPGPO..kO.',
      '.OkOOOOOOOO..kO.',
      '.Ok..........kO.',
      '.OkOOOOOOOOOOkO.',
      '.OkOnnnnnnnnOkO.',
      '.OkOnBnBnnLnOkO.',
    ],
    { O: P.ink, k: P.slate, M: P.mist, G: P.phosphor, Y: P.gold, s: P.shadow, P: P.paper, n: P.shadow, B: P.grey, L: P.sky },
  ],
  // the homelab, bottom: the NAS with its two drives, a UPS with its green light, the feet
  'homelab-bottom': [
    [
      '.OkOnBnBnnnnOkO.',
      '.OkOOOOOOOOOOkO.',
      '.Ok..........kO.',
      '.OkOOOOOOOOOOkO.',
      '.OkOwwwwwwwwOkO.',
      '.OkOwwwwwwGwOkO.',
      '.OkOwwwwwwwwOkO.',
      '.OkOwwwwwwwwOkO.',
      '.OkOOOOOOOOOOkO.',
      '.OkkkkkkkkkkkkO.',
      '.OOOOOOOOOOOOOO.',
      '.OO..........OO.',
      '................',
      '................',
      '................',
      '................',
    ],
    { O: P.ink, k: P.slate, n: P.shadow, B: P.grey, w: P.shadow, G: P.phosphor },
  ],
  // ---- Loopback Lane, the street the home stands on (row 5): two raised garden beds (lettuce, carrots)
  // and a watering can for Hennie's front garden, Kai's broken handheld console, Harm's dial-up modem on
  // its desk, Rik's gaming desk and his energy drink cans, and Hennie's garden gnome with a laptop
  'veg-lettuce': [
    [
      'WWWWWWWWWWWWWWWW',
      'BBBBBBBBBBBBBBBB',
      'SSSSSSSSSSSSSSSS',
      'SSLLSSSSSSLLSSSS',
      'SLFLLSSSSLFLLSSS',
      'SLLFLSSSSLLFLSSS',
      'SSLLSSdSSSLLSSdS',
      'SSSSSSSSSSSSSSSS',
      'SSSSSLLSSSSSLLSS',
      'SdSSLFLLSdSLFLLS',
      'SSSSLLFLSSSLLFLS',
      'SSSSSLLSSSSSLLSS',
      'SSSSSSSSSSSSSSSS',
      'SSdSSSSSSSdSSSSS',
      'BBBBBBBBBBBBBBBB',
      'WWWWWWWWWWWWWWWW',
    ],
    { W: P.sand, B: P.wood, S: P.bark, d: P.shadow, L: P.leaf, F: P.forest },
  ],
  'veg-carrots': [
    [
      'WWWWWWWWWWWWWWWW',
      'BBBBBBBBBBBBBBBB',
      'SSSSSSSSSSSSSSSS',
      'SSgSSSSgSSSSgSSS',
      'SgLgSSgLgSSgLgSS',
      'SScSSSScSSSScSSS',
      'SSSSSSSSSSSSSSSS',
      'SSSSdSSSSSSdSSSS',
      'SSSSgSSSSgSSSSgS',
      'SSSgLgSSgLgSSgLg',
      'SSSScSSSScSSSScS',
      'SSSSSSSSSSSSSSSS',
      'SdSSSSSSdSSSSSSS',
      'SSSSSSSSSSSSSSSS',
      'BBBBBBBBBBBBBBBB',
      'WWWWWWWWWWWWWWWW',
    ],
    { W: P.sand, B: P.wood, S: P.bark, d: P.shadow, g: P.grass, L: P.leaf, c: P.orange },
  ],
  'watering-can': [
    [
      '................',
      '................',
      '................',
      '.....OOOOO......',
      '....O.....O.....',
      '....O.....O.....',
      '...OOOOOOOOO....',
      '..OSSSSSSSSSO..O',
      '..OSSSSSSSSSO.OO',
      '..OSSkSSSSSSOOSO',
      '..OSSSSSSSSSSSO.',
      '..OSSSSSSSSSOO..',
      '..OkkkkkkkkkO...',
      '...OOOOOOOOO....',
      '................',
      '................',
    ],
    { O: P.ink, S: P.sky, k: P.water },
  ],
  // a lilac handheld with a cracked screen, face up on the pavement
  'broken-console': [
    [
      '................',
      '................',
      '................',
      '..OOOOOOOOOOOO..',
      '.OGGGGGGGGGGGGO.',
      '.OGOOOOOOOOOOGO.',
      '.OGOKKKKKKPKOGO.',
      '.OGOKKKKKPKKOGO.',
      '.OGOKKKPKKKKOGO.',
      '.OGOKKPKPKKKOGO.',
      '.OGOOOOOOOOOOGO.',
      '.OGxGGGGGGGyyGO.',
      '.OxxxGGGGGGGGGO.',
      '.OGxGGGGGGGyGGO.',
      '..OOOOOOOOOOOO..',
      '................',
    ],
    { O: P.ink, G: P.lilac, K: P.screen, P: P.paper, x: P.shadow, y: P.clay },
  ],
  // a beige external modem with its lights on a desk, the phone cable down the back
  'modem-desk': [
    [
      '................',
      '................',
      '................',
      '................',
      '..OOOOOOOOOOO...',
      '.OPPPPPPPPPPPO..',
      '.OPrPgPgPgPPPO..',
      '.OMMMMMMMMMMMO..',
      '..OOOOOOOOOOO.O.',
      '..............O.',
      'OOOOOOOOOOOOOOOO',
      'OSSSSSSSSSSSSSSO',
      'OSSSSSSSSSSSSSSO',
      'OOOOOOOOOOOOOOOO',
      'OWWWWWWWWWWWWWWO',
      'OOOOOOOOOOOOOOOO',
    ],
    { O: P.ink, P: P.paper, M: P.mist, r: P.clay, g: P.phosphor, S: P.sand, W: P.wood },
  ],
  // two monitors on a dark desk, a keyboard, a light strip in every colour along the edge
  'gaming-desk': [
    [
      '................',
      '.OOOOOO..OOOOOO.',
      '.OKKKKO..OKKKKO.',
      '.OKcKKO..OKKgKO.',
      '.OKKcKO..OKgKKO.',
      '.OKKKKO..OKKKKO.',
      '.OOOOOO..OOOOOO.',
      '...OO......OO...',
      '..OOOO....OOOO..',
      'OOOOOOOOOOOOOOOO',
      'OTTTTTTTTTTTTTTO',
      'OTOkMkMkMkOTlTTO',
      'OOOOOOOOOOOOOOOO',
      'OrrrlllbbbgggyyO',
      'OOOOOOOOOOOOOOOO',
      '.OO..........OO.',
    ],
    { O: P.ink, K: P.screen, c: P.sky, g: P.phosphor, T: P.shadow, k: P.grey, M: P.mist, l: P.lilac, r: P.clay, b: P.sky, y: P.gold },
  ],
  // empty energy drink cans: three standing, one more behind
  'energy-cans': [
    [
      '................',
      '................',
      '................',
      '................',
      '................',
      '................',
      '..OOO..OOO......',
      '.OmmmOOmmmO.....',
      '.OgggOOgggO.OOO.',
      '.OgKgOOgKgOOmmmO',
      '.OgKgOOggKOOgggO',
      '.OggKOOgKgOOgKgO',
      '.OgggOOgggOOggKO',
      '.OmmmOOmmmOOgggO',
      '..OOO..OOO.OmmmO',
      '............OOO.',
    ],
    { O: P.ink, m: P.mist, g: P.phosphor, K: P.ink },
  ],
  // a garden gnome of our own: a red cap, a white beard, a blue coat and a laptop on his knees
  gnome: [
    [
      '................',
      '.......O........',
      '......ORO.......',
      '.....ORRRO......',
      '.....ORRRO......',
      '....ORRRRRO.....',
      '....OOOOOOO.....',
      '....OsKsKsO.....',
      '....OsssssO.....',
      '....OPPPPPO.....',
      '...OBOPPPOBO....',
      '...OBBOPOBBO....',
      '..OOOOOOOOOOO...',
      '..OMMMMMMMMMO...',
      '...OBBBBBBBO....',
      '....OO...OO.....',
    ],
    { O: P.ink, R: P.brick, s: P.porcelain, K: P.ink, P: P.paper, B: P.water, M: P.grey },
  ],
};

/** Draw the home sheet. */
export function drawHome(layout = homeLayout()) {
  const img = image(layout.columns * 16, layout.rows * 16);
  const at = (name) => {
    const i = HOME[name];
    return [(i % layout.columns) * 16, Math.floor(i / layout.columns) * 16];
  };
  let ox;
  let oy;

  [ox, oy] = at('wall-bed-upper');
  wallpaper(img, ox, oy, BEDROOM_WALL, false);
  [ox, oy] = at('wall-bed-lower');
  wallpaper(img, ox, oy, BEDROOM_WALL, true);
  [ox, oy] = at('wall-home-upper');
  wallpaper(img, ox, oy, HOME_WALL, false);
  [ox, oy] = at('wall-home-lower');
  wallpaper(img, ox, oy, HOME_WALL, true);

  // the kitchen floor: 8 px tiles, paper and mist, a grey grout line
  [ox, oy] = at('kitchen-floor');
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) set(img, ox + x, oy + y, ((x >> 3) + (y >> 3)) % 2 === 0 ? P.paper : P.mist);
  for (let k = 0; k < 16; k++) {
    set(img, ox + k, oy + 15, P.grey);
    set(img, ox + 15, oy + k, P.grey);
  }

  for (const [name, [rows, colours]] of Object.entries(TILES)) {
    [ox, oy] = at(name);
    pattern(img, ox, oy, rows, colours);
  }

  // the rug: plum with a lilac border, an ink edge and gold dots in the border
  HOME_RUG.forEach((id, k) => {
    const cx = (id % layout.columns) * 16;
    const cy = Math.floor(id / layout.columns) * 16;
    const col = k % 3;
    const row = Math.floor(k / 3);
    rect(img, cx, cy, 16, 16, P.plum);
    // a small diamond pattern in the middle
    for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) if ((x + y) % 8 === 0 || (x - y + 16) % 8 === 0) set(img, cx + x, cy + y, P.ink);
    const edge = (x, y, w, h) => {
      rect(img, cx + x, cy + y, w, h, P.lilac);
    };
    if (row === 0) {
      rect(img, cx, cy, 16, 4, P.lilac);
      rect(img, cx, cy, 16, 1, P.ink);
      for (let x = 1; x < 16; x += 4) set(img, cx + x, cy + 2, P.gold);
    }
    if (row === 2) {
      rect(img, cx, cy + 12, 16, 4, P.lilac);
      rect(img, cx, cy + 15, 16, 1, P.ink);
      for (let x = 1; x < 16; x += 4) set(img, cx + x, cy + 13, P.gold);
    }
    if (col === 0) {
      edge(0, 0, 4, 16);
      rect(img, cx, cy, 1, 16, P.ink);
      for (let y = 1; y < 16; y += 4) set(img, cx + 2, cy + y, P.gold);
    }
    if (col === 2) {
      edge(12, 0, 4, 16);
      rect(img, cx + 15, cy, 1, 16, P.ink);
      for (let y = 1; y < 16; y += 4) set(img, cx + 13, cy + y, P.gold);
    }
    // the corners' ink edges on both sides
    if (row === 0) rect(img, cx, cy, 16, 1, P.ink);
    if (row === 2) rect(img, cx, cy + 15, 16, 1, P.ink);
  });

  // the stairs down: a stairwell in the floor, the steps darker as they go down, a rail on each side
  [ox, oy] = at('stairs-down');
  {
    const steps = [P.sand, P.wood, P.wood, P.bark, P.shadow];
    for (let s = 0; s < 5; s++) {
      rect(img, ox + 2, oy + 1 + s * 3, 12, 3, steps[s]);
      rect(img, ox + 2, oy + 1 + s * 3, 12, 1, s < 2 ? P.paper : s < 4 ? P.sand : P.slate);
    }
    rect(img, ox, oy, 2, 16, P.bark);
    rect(img, ox + 14, oy, 2, 16, P.bark);
    rect(img, ox + 1, oy, 1, 16, P.ink);
    rect(img, ox + 14, oy, 1, 16, P.ink);
    rect(img, ox, oy, 16, 1, P.ink);
  }
  // the stairs up, against the back wall: the steps lighter as they come down to the floor
  for (const [name, part] of [['stairs-up-upper', 0], ['stairs-up-lower', 1]]) {
    [ox, oy] = at(name);
    const steps = part === 0 ? [P.shadow, P.bark, P.bark, P.wood, P.wood] : [P.wood, P.sand, P.sand, P.sand, P.sand];
    for (let s = 0; s < 5; s++) {
      rect(img, ox + 2, oy + 1 + s * 3, 12, 3, steps[s]);
      rect(img, ox + 2, oy + 1 + s * 3 + 2, 12, 1, part === 0 && s < 2 ? P.ink : P.bark);
    }
    if (part === 1) rect(img, ox + 2, oy + 15, 12, 1, P.bark);
    rect(img, ox, oy, 2, 16, P.wood);
    rect(img, ox + 14, oy, 2, 16, P.wood);
    rect(img, ox + 1, oy, 1, 16, P.ink);
    rect(img, ox + 14, oy, 1, 16, P.ink);
    if (part === 0) rect(img, ox, oy, 16, 1, P.ink);
    // the rail's posts
    for (const y of [3, 9, 15]) {
      set(img, ox, oy + y, P.bark);
      set(img, ox + 15, oy + y, P.bark);
    }
  }

  // the fridge, two tiles high: the freezer door on top, the big door below, magnets and a note
  [ox, oy] = at('fridge-top');
  rect(img, ox + 1, oy + 2, 14, 14, P.ink);
  rect(img, ox + 2, oy + 3, 12, 13, P.paper);
  rect(img, ox + 2, oy + 3, 12, 1, P.mist);
  rect(img, ox + 2, oy + 12, 12, 1, P.mist);
  rect(img, ox + 2, oy + 13, 12, 1, P.ink);
  rect(img, ox + 12, oy + 6, 1, 4, P.grey);
  set(img, ox + 1, oy + 2, P.ink, 0);
  set(img, ox + 14, oy + 2, P.ink, 0);
  [ox, oy] = at('fridge-bottom');
  rect(img, ox + 1, oy, 14, 15, P.ink);
  rect(img, ox + 2, oy, 12, 14, P.paper);
  rect(img, ox + 12, oy + 2, 1, 6, P.grey);
  rect(img, ox + 3, oy + 3, 5, 6, P.mist); // a note held by a magnet
  rect(img, ox + 4, oy + 4, 3, 1, P.slate);
  rect(img, ox + 4, oy + 6, 2, 1, P.slate);
  set(img, ox + 5, oy + 2, P.clay);
  set(img, ox + 9, oy + 4, P.gold);
  set(img, ox + 9, oy + 9, P.sky);
  rect(img, ox + 2, oy + 13, 12, 1, P.mist);
  rect(img, ox + 2, oy + 15, 3, 1, P.ink);
  rect(img, ox + 11, oy + 15, 3, 1, P.ink);

  // the door mat on the threshold: a tilde, for home
  [ox, oy] = at('door-mat');
  rect(img, ox, oy, 16, 16, P.ink);
  rect(img, ox + 2, oy + 2, 12, 12, P.bark);
  rect(img, ox + 3, oy + 3, 10, 10, P.wood);
  for (const [x, y] of [[4, 8], [5, 7], [6, 7], [7, 8], [8, 9], [9, 9], [10, 8], [11, 7]]) set(img, ox + x, oy + y, P.gold);

  return img;
}
