// The world: a Tiled map, the player on a 16 px grid, NPCs, doors and the things you can use.
// Rules live in src/world/grid.ts (pure, tested); this scene renders and reads the keyboard, the
// on-screen D-pad and use button (src/game/touch), and taps: a tap on open ground walks there
// along the shortest path, a tap on an NPC or a thing you can use walks up to it and uses it. A
// sign (a name plate, a board, a rack) is read the same way (DESIGN.md, Signs and doors); name
// plates show their Dutch art when the game speaks Dutch.
//
// Ambient traffic (src/world/traffic.ts, DESIGN.md, A livelier world): a few cars drive along each
// map's lanes and stop for the player; they never block anyone. With reduced motion there are none.

import Phaser from 'phaser';
import content from 'virtual:nines-content';
import type { MapEntry, QuestEntry } from '../content/types';
import { progressEnv } from '../core/progress';
import { compile, test } from '../rules/expr';
import { own } from '../rules/own';
import { PROGRESS_FACTS } from '../rules/registries';
import { townOpen } from '../core/game';
import {
  ahead,
  approach,
  approachArea,
  canEnter,
  closedGates,
  doorTiles,
  findPath,
  facingOf,
  isFacing,
  isSolid,
  objectNamed,
  objectsAt,
  openMaps,
  OPPOSITE,
  rackOf,
  readMap,
  TILE,
  type Facing,
  usableAt,
  acrossCounter,
  approachNpc,
  type WorldMap,
  type WorldObject,
} from '../world/grid';
import { dutchTiles } from '../world/signs';
import { type Car, carView, lanesOf, type Lane, startCars, stepTraffic } from '../world/traffic';
import { type GameApi, getGameApi } from './api';
import { PAD_EVENTS, padState } from './touch/pad';
import { BAND, VIEW } from './ui/theme';
import { freshKeys } from './ui/widgets';
import { askPassword, barrierShut, PREVIEW_GATE } from './previewgate';
import { isUsable, TESTER_TRAVEL, WORLD_EVENTS, type EnterEvent, type PaygateEvent, type TalkEvent, type UseEvent, type WorldStart } from './world/events';
import { PlaceholderDialogue } from './world/PlaceholderDialogue';
import { testerOn } from '../core/tester';
import { persistentStorage } from './storage';
import { allNpcs, CARS_KEY, type NpcEntry, PLAYER_KEY, standFrame, tilesetKey, walkAnim } from './world/sprites';

/** The test route is on (src/core/tester.ts); off where the browser keeps no settings. */
const testerIsOn = (): boolean => {
  const s = persistentStorage();
  return s !== null && testerOn(s);
};

const STEP_MS = 250; // one tile per 250 ms (DESIGN.md)
const TURN_MS = 90; // a tap turns, holding walks
const DEFAULT_MAP = 'junior-village';

interface Actor {
  sprite: Phaser.GameObjects.Sprite;
  key: string;
  x: number;
  y: number;
  facing: Facing;
}

interface Npc extends Actor {
  entry: NpcEntry;
}

export class WorldScene extends Phaser.Scene {
  private start: WorldStart = {};
  private entry!: MapEntry;
  private world!: WorldMap;
  private player!: Actor;
  private npcs: Npc[] = [];
  /** the map as drawn, for clearing a gate's barrier once its road opens */
  private tilemap: Phaser.Tilemaps.Tilemap | null = null;
  /** gate doors still shut ("x,y"): walls until the road to their town is open */
  private gates = new Set<string>();
  /** the shut gate last walked into ("x,y"): the gate screen opens once per bump, not every frame */
  private bumped: string | null = null;
  private moving = false;
  private busy = false;
  /** fading out to another map (the taxi): nothing moves until the scene restarts there */
  private leaving = false;
  private turnedAt = 0;
  /** a walk from a tap: the steps still to take, then what to face and use at the end */
  private route: Facing[] = [];
  private routeEnd: { facing: Facing; use: boolean } | null = null;
  /** the pointer went down while the world was free (so a tap that closed a dialogue is not a walk) */
  private tapStarted = false;
  private dialogue: PlaceholderDialogue | null = null;
  /** ambient traffic: the map's lanes, the cars on them and their sprites (same order as cars) */
  private lanes: Lane[] = [];
  private cars: Car[] = [];
  private carSprites: Phaser.GameObjects.Image[] = [];
  /** strings, progress and the busy flag come from the one live game (src/game/api.ts) */
  private api!: GameApi;
  private keys!: {
    up: Phaser.Input.Keyboard.Key[];
    down: Phaser.Input.Keyboard.Key[];
    left: Phaser.Input.Keyboard.Key[];
    right: Phaser.Input.Keyboard.Key[];
  };

  constructor() {
    super('world');
  }

  init(data: WorldStart): void {
    this.start = data ?? {};
    this.npcs = [];
    this.moving = false;
    this.busy = false;
    this.leaving = false;
    this.dialogue = null;
    this.route = [];
    this.routeEnd = null;
    this.tapStarted = false;
    this.bumped = null;
    this.lanes = [];
    this.cars = [];
    this.carSprites = [];
  }

  create(): void {
    this.api = getGameApi(this);
    // a map behind a gate that is still shut (a hand-edited save) puts the player back at the start
    const { store } = this.api;
    const reachable = openMaps(content.maps.map((m) => readMap(m.id, m.map)), (town) => townOpen(store.game, store.content, town));
    // the test route may jump behind a gate that is still shut (src/core/tester.ts); off again, the
    // rule holds as before
    if (this.start.map !== undefined && !reachable.has(this.start.map) && !testerIsOn()) this.start = {};
    this.entry = content.maps.find((m) => m.id === this.start.map) ?? content.maps.find((m) => m.id === DEFAULT_MAP) ?? content.maps[0]!;
    this.world = readMap(this.entry.id, this.entry.map);

    this.drawMap();
    this.updateGates();
    this.updatePlates();
    // a gate battle won while standing here opens the road at once; a new language swaps the plates
    const offStore = this.api.store.subscribe((_, change) => {
      this.updateGates();
      if (change.kind === 'locale') this.updatePlates();
    });
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, offStore);
    const onTesterTravel = (to: WorldStart) => {
      if (!this.leaving && !this.moving && !this.busy && testerIsOn()) this.travel(to);
    };
    this.game.events.on(TESTER_TRAVEL, onTesterTravel);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => this.game.events.off(TESTER_TRAVEL, onTesterTravel));
    this.placeNpcs();
    this.placeTraffic();
    this.placePlayer();
    this.bindKeys();
    this.bindTouch();

    const cam = this.cameras.main;
    // the view sits under the HUD band, so the bar never hides a row of the map
    cam.setViewport(0, BAND, VIEW.width, VIEW.height);
    cam.setBounds(0, 0, this.world.width * TILE, this.world.height * TILE);
    cam.startFollow(this.player.sprite, true);
    cam.setRoundPixels(true);
    cam.fadeIn(150, 16, 24, 32);

    const enter: EnterEvent = { map: this.world.id, x: this.player.x, y: this.player.y, facing: this.player.facing };
    this.game.events.emit(WORLD_EVENTS.enter, enter);
  }

  // ---- building the scene

  private drawMap(): void {
    const map = this.make.tilemap({ key: `map:${this.entry.id}` });
    this.tilemap = map;
    const tilesets = this.entry.map.tilesets.flatMap((ts) => {
      const url = own(this.entry.images ?? {}, ts.name);
      const set = url ? map.addTilesetImage(ts.name, tilesetKey(url), TILE, TILE, 0, ts.spacing ?? 0) : null;
      return set ? [set] : [];
    });
    const depth: Record<string, number> = { ground: 0, detail: 1, props: 2, above: 5000 };
    for (const name of ['ground', 'detail', 'props', 'above']) {
      if (!this.entry.map.layers.some((l) => l.name === name)) continue;
      map.createLayer(name, tilesets)?.setDepth(depth[name] ?? 0);
    }
    // the racks' LEDs blink: swap the two LED states of our own rack tiles
    const own_ = this.entry.map.tilesets.find((ts) => ts.name === 'nines-tiles');
    const detail = map.getLayer('detail')?.tilemapLayer;
    if (own_ && detail) {
      const g = own_.firstgid;
      this.time.addEvent({
        delay: 700,
        loop: true,
        callback: () => {
          detail.swapByIndex(g + 1, g + 2);
          detail.swapByIndex(g + 3, g + 4);
        },
      });
    }
  }

  /**
   * Name plates in the player's language: the map draws the English plates, and each English tile
   * names its Dutch twin (tools/art/signs.mjs), so a swap per tile is all it takes.
   */
  private updatePlates(): void {
    const swap = dutchTiles(this.entry.map);
    if (swap.size === 0 || !this.tilemap) return;
    const nl = this.api.store.game.locale === 'nl';
    const pairs = [...swap].map(([en, du]) => (nl ? [en, du] : [du, en]) as [number, number]);
    for (const name of ['ground', 'detail', 'props', 'above']) {
      const layer = this.tilemap.getLayer(name)?.tilemapLayer;
      if (!layer) continue;
      for (const [from, to] of pairs) layer.replaceByIndex(from, to);
    }
  }

  /**
   * Which gate doors are shut (src/world/grid.ts closedGates): a shut gate blocks walking and tap
   * paths; an open one loses its barrier, the gate tile on the props layer.
   */
  private updateGates(): void {
    const { store } = this.api;
    this.gates = closedGates(this.world, (town) => townOpen(store.game, store.content, town), barrierShut());
    for (const o of this.world.objects) {
      if (o.type !== 'door' || (own(o.props, 'town') === undefined && own(o.props, 'release') === undefined) || this.gates.has(`${o.x},${o.y}`)) continue;
      // a way with no barrier (barrier: none, Loopback Lane's) has nothing to lift: what is drawn there stays
      if (own(o.props, 'barrier') === 'none') continue;
      this.tilemap?.removeTileAt(o.x, o.y, true, true, 'props');
    }
  }

  private actor(key: string, x: number, y: number, facing: Facing): Actor {
    const sprite = this.add.sprite(x * TILE + TILE / 2, y * TILE + TILE, key, standFrame(facing)).setOrigin(0.5, 1);
    sprite.setDepth(10 + y);
    return { sprite, key, x, y, facing };
  }

  private placeNpcs(): void {
    // an NPC with `appears` stands here only while its condition holds (the household downstairs)
    const env = progressEnv(this.api.store.game, content.quests.map((q) => q.quest));
    for (const entry of allNpcs(content)) {
      if (entry.npc.spawn.map !== this.world.id) continue;
      if (entry.npc.appears !== undefined && !test(compile(entry.npc.appears, PROGRESS_FACTS), env)) continue;
      const slot = objectNamed(this.world, entry.npc.spawn.slot);
      if (!slot) continue;
      const a = this.actor(entry.textureKey, slot.x, slot.y, entry.npc.spawn.facing ?? 'down');
      this.npcs.push({ ...a, entry });
    }
  }

  /** Who stands on this map now (their NPC ids), for the browser checks (src/main.ts ninesNpcs, debug only). */
  npcIds(): string[] {
    return this.npcs.map((n) => n.entry.npc.id);
  }

  /** Cars on the map's lanes; none with reduced motion, or where the car sheet did not load. */
  private placeTraffic(): void {
    const still = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (still || !this.textures.exists(CARS_KEY)) return;
    this.lanes = lanesOf(this.world);
    this.cars = startCars(this.lanes);
    this.carSprites = this.cars.map((car) => {
      const lane = this.lanes[car.lane]!;
      // drawn on its lane's row like a person standing there; the player, placed after, stays in front
      return this.add.image(0, 0, CARS_KEY, car.look).setOrigin(0, 0).setDepth(10 + lane.y);
    });
    this.drawTraffic();
  }

  private drawTraffic(): void {
    this.cars.forEach((car, i) => {
      const v = carView(this.lanes[car.lane]!, car);
      this.carSprites[i]?.setPosition(v.x, v.y).setFlipX(v.flip).setAlpha(v.alpha);
    });
  }

  private placePlayer(): void {
    const s = this.start;
    let x: number | undefined;
    let y: number | undefined;
    let facing: Facing = s.facing ?? 'down';
    const point = objectNamed(this.world, s.point ?? '') ?? (s.x === undefined ? objectNamed(this.world, 'player-start') : undefined);
    if (point) {
      x = point.x;
      y = point.y;
      facing = s.facing ?? facingOf(point.props);
    } else if (s.x !== undefined && s.y !== undefined && !isSolid(this.world, s.x, s.y)) {
      x = s.x;
      y = s.y;
    }
    if (x === undefined || y === undefined) {
      // a saved spot that no longer fits the map: fall back to the first spawn point
      const any = objectNamed(this.world, 'player-start') ?? this.world.objects.find((o) => o.type === 'spawn')!;
      x = any.x;
      y = any.y;
    }
    this.player = this.actor(PLAYER_KEY, x, y, facing);
  }

  private bindKeys(): void {
    const kb = this.input.keyboard!;
    const K = Phaser.Input.Keyboard.KeyCodes;
    const keys = (...codes: number[]) => codes.map((c) => kb.addKey(c));
    this.keys = {
      up: keys(K.UP, K.W),
      down: keys(K.DOWN, K.S),
      left: keys(K.LEFT, K.A),
      right: keys(K.RIGHT, K.D),
    };
    // freshKeys: Phaser can deliver one key event twice within a frame; act on each press once
    kb.on(
      'keydown',
      freshKeys((e: KeyboardEvent) => {
        if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') this.onUse();
        else if (e.code === 'Escape') this.dialogue?.close();
      }),
    );
  }

  /** The on-screen use and back buttons, and taps on the map. */
  private bindTouch(): void {
    const events = this.game.events;
    const onUse = () => {
      if (!this.dialogue) this.onUse();
    };
    const onBack = () => this.dialogue?.close();
    events.on(PAD_EVENTS.use, onUse);
    events.on(PAD_EVENTS.back, onBack);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      events.off(PAD_EVENTS.use, onUse);
      events.off(PAD_EVENTS.back, onBack);
    });
    this.input.on('pointerdown', () => {
      this.tapStarted = !this.waiting();
    });
    this.input.on('pointerup', (p: Phaser.Input.Pointer) => {
      const started = this.tapStarted;
      this.tapStarted = false;
      // a tap (the main button), not a drag, that began and ends while the world is free
      if (!started || this.waiting() || p.button !== 0 || p.getDistance() > 12) return;
      const cam = this.cameras.main;
      if (p.y < cam.y || p.y >= cam.y + cam.height) return; // the HUD band is not the map
      const at = cam.getWorldPoint(p.x, p.y);
      this.tapTile(Math.floor(at.x / TILE), Math.floor(at.y / TILE));
    });
  }

  /** Walk to a tapped tile; walk up to an NPC or a usable thing and use it. */
  private tapTile(x: number, y: number): void {
    const p = this.player;
    const occupied = this.occupied();
    const doors = doorTiles(this.world);
    const npc = this.npcs.some((n) => n.x === x && n.y === y);
    const thing = npc ? undefined : usableAt(this.world, x, y);
    this.route = [];
    this.routeEnd = null;
    if (x === p.x && y === p.y) return;
    if (PREVIEW_GATE && this.gates.has(`${x},${y}`) && objectsAt(this.world, x, y).some((o) => o.type === 'door' && own(o.props, 'release') !== undefined)) {
      // a preview's shut barrier tapped (src/game/previewgate.ts): walk up to it and ask for the
      // word, as the A button does in front of it. Every other build has no such branch.
      const a = approach(this.world, p, { x, y }, occupied, doors);
      if (!a) return;
      this.route = a.path;
      this.routeEnd = { facing: a.facing, use: true };
      return;
    }
    if (thing?.type === 'sign' || thing?.type === 'cab') {
      // a sign or a parked taxi: stand where one of its solid tiles can be used, face it and use it
      const a = approachArea(this.world, p, thing, occupied, doors);
      if (!a) return;
      this.route = a.path;
      this.routeEnd = { facing: a.facing, use: true };
      return;
    }
    if (npc || thing) {
      // a person or a thing: stand next to it (or across the counter from a person), face it and use it
      const a = (npc ? approachNpc : approach)(this.world, p, { x, y }, occupied, doors);
      if (!a) return;
      this.route = a.path;
      this.routeEnd = { facing: a.facing, use: true };
      return;
    }
    // open ground: walk there; a wall or a tree: nothing
    this.route = findPath(this.world, p, { x, y }, occupied, doors) ?? [];
  }

  /** Take the next step of a tap walk, or finish it. Returns false when there is none. */
  private followRoute(): boolean {
    const next = this.route.shift();
    if (next) {
      this.player.facing = next;
      if (!this.step(next)) {
        // someone stepped in the way: stop here
        this.route = [];
        this.routeEnd = null;
      }
      return true;
    }
    const end = this.routeEnd;
    if (!end) return false;
    this.routeEnd = null;
    this.face(this.player, end.facing);
    if (end.use) this.onUse();
    return true;
  }

  /** The world waits while it hands control to someone, or while a dialogue or screen is open. */
  private waiting(): boolean {
    return this.busy || this.leaving || (this.dialogue === null && this.api.isBusy());
  }

  // ---- moving

  /** Tiles nobody may step on now: where NPCs stand, and gates that are still shut. */
  private occupied(): Set<string> {
    return new Set([...this.npcs.map((n) => `${n.x},${n.y}`), ...this.gates]);
  }

  private heldDirection(): Facing | null {
    for (const f of ['up', 'down', 'left', 'right'] as const) if (this.keys[f].some((k) => k.isDown)) return f;
    return padState.held;
  }

  private face(a: Actor, facing: Facing): void {
    a.facing = facing;
    a.sprite.stop();
    a.sprite.setFrame(standFrame(facing));
  }

  override update(time: number, delta: number): void {
    if (this.cars.length > 0) {
      // the cars drive on whatever the player does, and stop for the player's tile
      this.cars = stepTraffic(this.lanes, this.cars, delta, this.player ? { x: this.player.x, y: this.player.y } : null);
      this.drawTraffic();
    }
    if (this.moving || this.waiting()) return;
    const dir = this.heldDirection();
    if (dir) {
      // a key or the D-pad takes over from a tap walk
      this.route = [];
      this.routeEnd = null;
    } else if (this.followRoute()) {
      return;
    }
    if (!dir) {
      if (this.player.sprite.anims.isPlaying) this.face(this.player, this.player.facing);
      this.bumped = null;
      return;
    }
    if (dir !== this.player.facing) {
      this.face(this.player, dir);
      this.turnedAt = time;
      this.bumped = null;
      return;
    }
    if (time - this.turnedAt < TURN_MS) return;
    this.step(dir);
  }

  /** One tile in a direction; false (and only a turn) when the tile is blocked. */
  private step(dir: Facing): boolean {
    const p = this.player;
    const to = ahead(p.x, p.y, dir);
    if (!canEnter(this.world, to.x, to.y, this.occupied())) {
      this.face(p, dir);
      const at = `${to.x},${to.y}`;
      if (this.bumped !== at) {
        this.bumped = at;
        this.gateAt(to.x, to.y);
      }
      return false;
    }
    this.bumped = null;
    this.moving = true;
    p.x = to.x;
    p.y = to.y;
    p.sprite.setDepth(10 + p.y);
    if (p.sprite.anims.currentAnim?.key !== walkAnim(p.key, dir) || !p.sprite.anims.isPlaying) p.sprite.play(walkAnim(p.key, dir));
    this.tweens.add({
      targets: p.sprite,
      x: to.x * TILE + TILE / 2,
      y: to.y * TILE + TILE,
      duration: STEP_MS,
      onComplete: () => {
        this.moving = false;
        this.arrive();
      },
    });
    return true;
  }

  /** After a step: a door takes the player to its map. */
  private arrive(): void {
    const door = objectsAt(this.world, this.player.x, this.player.y).find((o) => o.type === 'door');
    // a shut gate is never entered (occupied() blocks it); this is the second lock on that door
    if (!door || this.gates.has(`${door.x},${door.y}`)) return;
    this.busy = true;
    this.player.sprite.stop();
    const facing = door.props.facing;
    const next: WorldStart = { map: door.props.to_map ?? DEFAULT_MAP, point: door.props.to_point ?? 'player-start', ...(isFacing(facing) ? { facing } : {}) };
    this.cameras.main.fadeOut(150, 16, 24, 32);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.restart(next));
  }

  // ---- talking and using

  private onUse(): void {
    if (this.dialogue) {
      this.dialogue.advance();
      return;
    }
    if (this.waiting() || this.moving) return;
    const p = this.player;
    const at = ahead(p.x, p.y, p.facing);
    const npc = this.npcs.find((n) => n.x === at.x && n.y === at.y);
    if (npc) {
      this.talk(npc);
      return;
    }
    const obj = usableAt(this.world, at.x, at.y);
    if (obj) {
      this.use(obj);
      return;
    }
    // someone behind the counter, desk or bar in front of the player: talk across it (#58)
    const behind = acrossCounter(this.world, p.x, p.y, p.facing);
    const across = behind && this.npcs.find((n) => n.x === behind.x && n.y === behind.y);
    if (across) {
      this.talk(across);
      return;
    }
    this.gateAt(at.x, at.y);
  }

  /** A shut gate walked into or used: a preview's password barrier, else the supporter gate. */
  private gateAt(x: number, y: number): void {
    if (!this.previewGateAt(x, y)) this.paygateAt(x, y);
  }

  /**
   * The barrier on the trail in a preview with a password (src/game/previewgate.ts): its screen asks
   * for the word; the right one lifts the barrier at once. False in every other build.
   */
  private previewGateAt(x: number, y: number): boolean {
    if (!PREVIEW_GATE || !this.gates.has(`${x},${y}`) || this.waiting()) return false;
    const door = objectsAt(this.world, x, y).find((o) => o.type === 'door');
    if (!door || own(door.props, 'release') === undefined) return false;
    this.busy = true;
    this.player.sprite.stop();
    void askPassword(this.api.store.game.locale)
      .catch(() => undefined)
      .finally(() => {
        this.updateGates();
        this.release();
      });
    return true;
  }

  /**
   * A shut gate whose road is open but which the supporter gate keeps shut (core/paywall.ts): the
   * gate screen, instead of a silent barrier. Nothing happens while the gate is off (paywalled is
   * then always false).
   */
  private paygateAt(x: number, y: number): void {
    if (!this.gates.has(`${x},${y}`) || this.waiting()) return;
    const door = objectsAt(this.world, x, y).find((o) => o.type === 'door');
    const town = door ? own(door.props, 'town') : undefined;
    if (town === undefined || !this.api.store.paywalled(town)) return;
    if (this.game.events.listenerCount(WORLD_EVENTS.paygate) === 0) return;
    this.busy = true;
    this.player.sprite.stop();
    const ev: PaygateEvent = { town, done: this.release };
    this.game.events.emit(WORLD_EVENTS.paygate, ev);
  }

  private release = (): void => {
    this.busy = false;
    this.dialogue = null;
  };

  private talk(npc: Npc): void {
    this.face(npc, OPPOSITE[this.player.facing]);
    this.busy = true;
    const ev: TalkEvent = {
      map: this.world.id,
      npc: npc.entry.npc,
      keyPrefix: npc.entry.keyPrefix,
      quests: content.quests.filter((q) => q.quest.giver === npc.entry.npc.id),
      travel: (to) => this.travel(to),
      done: this.release,
    };
    if (this.game.events.listenerCount(WORLD_EVENTS.talk) > 0) {
      this.game.events.emit(WORLD_EVENTS.talk, ev);
      return;
    }
    // placeholder: the NPC's first dialogue entry whose condition holds
    const t = this.api.t;
    const env = progressEnv(this.api.store.game, content.quests.map((q) => q.quest));
    const pick = npc.entry.npc.dialogue.find((d) => d.when === undefined || test(compile(d.when, PROGRESS_FACTS), env));
    const lines = (pick?.lines ?? []).map((k) => t(npc.entry.keyPrefix + k));
    this.dialogue = new PlaceholderDialogue(this, t(npc.entry.keyPrefix + npc.entry.npc.name), lines, this.release);
  }

  private questAt(object: string): QuestEntry | undefined {
    return content.quests.find((q) => q.quest.start.map === this.world.id && q.quest.start.object === object);
  }

  /** Leave for another map without a door (the taxi): fade out, then start there. */
  private travel(to: WorldStart): void {
    this.leaving = true;
    this.player.sprite.stop();
    this.cameras.main.fadeOut(250, 16, 24, 32);
    this.cameras.main.once(Phaser.Cameras.Scene2D.Events.FADE_OUT_COMPLETE, () => this.scene.restart(to));
  }

  private use(obj: WorldObject): void {
    this.busy = true;
    const object = obj.name;
    const kind = obj.type as UseEvent['kind'];
    const quest = this.questAt(object);
    const rack = kind === 'terminal' ? rackOf(this.world, obj)?.props.rack : undefined;
    const sign = kind === 'sign' ? { ...obj.props } : undefined;
    const ev: UseEvent = { map: this.world.id, object, kind, props: { ...obj.props }, ...(quest ? { quest } : {}), travel: (to) => this.travel(to), ...(rack ? { rack } : {}), ...(sign ? { sign } : {}), done: this.release };
    if (this.game.events.listenerCount(WORLD_EVENTS.use) > 0) {
      this.game.events.emit(WORLD_EVENTS.use, ev);
      return;
    }
    // placeholder: say what would open here
    const t = this.api.t;
    if (sign) {
      const title = sign.rack ? t('ui.sign.rack', { rack: sign.rack }) : sign.title ? t(sign.title) : '';
      const text = sign.rack ? t('ui.sign.rack_hosts', { hosts: sign.hosts ?? '' }) : t(sign.text ?? '');
      this.dialogue = new PlaceholderDialogue(this, title, [text], this.release);
      return;
    }
    if (kind === 'shop') {
      const items = content.shop.items.map((i) => `${t(i.title)}  ${t('ui.money', { amount: i.price })}`);
      this.dialogue = new PlaceholderDialogue(this, t('ui.shop.title'), [items.join('\n')], this.release);
      return;
    }
    const title = quest ? t(`quest.${quest.id}.${quest.quest.title}`) : object;
    const summary = quest ? t(`quest.${quest.id}.${quest.quest.summary}`) : '';
    this.dialogue = new PlaceholderDialogue(this, title, [summary], this.release);
  }
}
