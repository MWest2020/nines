// Answers the world's events (src/game/world/events.ts) through the game API, so the world's
// placeholder dialogue is no longer used: talking runs the real conversation, the shop counter
// opens the shop, and entering a map saves the position and counts a pager tick.
//
// Battles (src/game/battle/open.ts): a talk whose conversation names a battle opens it (an npc
// or gate trigger); a battle object replays its quest's battle once that quest is under way or
// done; a pager that goes off on entering a map starts its quest and opens at once. A gate
// giver whose town has no map yet says that the town opens later.
//
// Using a terminal opens the quest's terminal overlay (src/game/terminal), with the rack it
// stands in. Reading a sign shows what it says in the dialogue box: its title on the name tab and
// its text, or for a server rack the rack id and the hosts in it (DESIGN.md, Signs and doors).
//
// The career coach (an npc with role: coach) opens the career screen after her lines, and speaks
// again when the player chose or changed a path there (her lines name the mentor). A keeper (role:
// keeper, the observatory's Stella) opens her info screen after her lines, every time.

import Phaser from 'phaser';
import { questKey } from '../content/types';
import { BATTLE_LINKS, NEW_GAME_INTRO, WORLD_MAP } from '../core/flags';
import type { DialogueLine, GameApi } from './api';
import { battleOpen, gateLater, openBattle, type Retreat } from './battle/open';
import { inLinkVisit } from './linkvisit';
import { openQuestTerminal } from './terminal/wire';
import { destinations, fareFor, lineOf, LINES, TAXI_LINE } from '../core/taxi';
import { type EnterEvent, type PaygateEvent, type TalkEvent, type UseEvent, WORLD_EVENTS } from './world/events';

/** What a sign says, as a dialogue line: a rack's id and hosts, or the sign's own text. */
export function signLine(sign: NonNullable<UseEvent['sign']>): DialogueLine {
  if (sign.rack !== undefined) return { speaker: 'ui.sign.rack', text: 'ui.sign.rack_hosts', params: { rack: sign.rack, hosts: sign.hosts ?? '' } };
  return { ...(sign.title ? { speaker: sign.title } : {}), text: sign.text ?? '' };
}

export function bridgeWorld(game: Phaser.Game, api: GameApi): void {
  // Hand control back a step late, like the API's busy flag, so the key that closed a
  // dialogue is not read by the world as a new press.
  const giveBack = (done: () => void) => game.events.once(Phaser.Core.Events.POST_STEP, done);

  /**
   * A lost Tech Leader fight (docs/explanation/world-map.md, Losing): say so, go to the last town's café, and
   * there its host says it happens to the best of us (Mark, 15 Dec 2026, #160). No money is taken.
   */
  async function retreat(back: Retreat, travel: (to: { map: string; point: string }) => void): Promise<void> {
    await api.showDialogue([{ text: back.host ? 'ui.battle.leader.cafe' : 'ui.battle.leader.back', params: { town: api.t(back.town) } }]);
    if (back.host) {
      const host = back.host;
      const line = `ui.battle.leader.best.${1 + (api.store.game.ticks % 3)}`;
      // the next map entered is the café (the trip below); any other means the trip did not happen
      const onEnter = (ev: EnterEvent) => {
        game.events.off(WORLD_EVENTS.enter, onEnter);
        if (ev.map !== back.map) return;
        // once the world has faded in: the host's words over the café (not over a pager that went off on entering)
        game.events.once(Phaser.Core.Events.POST_STEP, () => {
          if (battleOpen()) return;
          void api.showDialogue([{ speaker: host, text: line }]).catch(() => undefined);
        });
      };
      game.events.on(WORLD_EVENTS.enter, onEnter);
    }
    travel({ map: back.map, point: back.point });
  }

  game.events.on(WORLD_EVENTS.talk, (e: TalkEvent) => {
    const run = async (): Promise<void> => {
      const c = await api.talk(e.npc.id);
      if (c?.battle) {
        // a lost Tech Leader fight: say so, then back to the last town (docs/explanation/world-map.md)
        const back = await openBattle(game, api, c.battle);
        if (back && e.travel) await retreat(back, e.travel);
        return;
      }
      // a keeper: her info screen after her lines (an offer is accepted first, as with anyone)
      if (e.npc.role === 'keeper' && e.npc.info) return api.openInfo(e.npc.id);
      // the career coach: her screen after her lines; a new choice gets her word on the mentor
      if (e.npc.role === 'coach' && !c?.offer) {
        const before = api.store.game.path;
        await api.openCareer();
        const after = api.store.conversation(e.npc.id);
        if (api.store.game.path !== before && after) {
          // the world map (release flag worldMap; Mark, 15 Dec 2026, #160): the path suggests a branch town, it locks none
          const path = api.store.game.path;
          const suggest = WORLD_MAP && path ? [{ text: `worldmap.suggest.${path}` }] : [];
          await api.showDialogue([...after.lines.map((text) => ({ speaker: after.speaker, text })), ...suggest]);
        }
        return;
      }
      // a won gate into a town that is not built yet
      const gate = e.quests.find((q) => q.battle?.trigger.kind === 'gate' && api.store.questState(q.id) === 'done');
      const later = gate ? gateLater(api, gate) : null;
      if (later) await api.showDialogue([{ text: 'ui.battle.gate_later', params: later }]);
    };
    void run()
      .catch(() => undefined)
      .finally(() => giveBack(e.done));
  });

  game.events.on(WORLD_EVENTS.use, (e: UseEvent) => {
    const run = async (): Promise<void> => {
      if (e.kind === 'shop') return api.openShop(e.props['shop']);
      if (e.kind === 'sign' && e.sign) return api.showDialogue([signLine(e.sign)]);
      if (e.kind === 'wardrobe') return api.openWardrobe();
      if (e.kind === 'board') return api.openBoard();
      if (e.kind === 'jukebox') return api.openJukebox();
      // the library (DESIGN.md, Badges, certificates and the library): a study desk, a bookcase, the magazines
      if (e.kind === 'study' && e.props['badge']) return api.openLibrary({ study: e.props['badge'] });
      if (e.kind === 'bookcase' && e.props['shelf']) return api.openLibrary({ shelf: e.props['shelf'] });
      if (e.kind === 'magazines') return api.openLibrary({ magazines: true });
      // the arcade's cabinet (DESIGN.md, Senior Metropolis)
      if (e.kind === 'arcade' && e.props['game']) return api.openArcade(e.props['game']);
      if (e.kind === 'taxi') return rideTaxi(api, e);
      // a parked taxi (core/taxi.ts parkedCabs): Ctrl+Cab's stand on this map, another driver
      if (e.kind === 'cab') return rideTaxi(api, e, true);
      // the CTF board (DESIGN.md, Kraakwijk): pick a square, its machine opens
      if (e.kind === 'ctf') {
        // back to the board after each square, until the player closes it
        for (;;) {
          const pick = await api.openCtf();
          const quest = pick ? api.store.content.quests.find((q) => q.id === pick) : undefined;
          if (!quest) return;
          await openQuestTerminal(api, quest);
        }
      }
      if (e.kind === 'terminal' && e.quest?.scenario) return openQuestTerminal(api, e.quest, e.rack);
      if (e.quest) {
        const q = e.quest;
        const state = api.store.questState(q.id);
        if (q.battle && (state === 'active' || state === 'done')) {
          // a battle object replays its quest's battle; a lost leader fight goes back to town from here too
          const back = await openBattle(game, api, q.id);
          if (back) await retreat(back, e.travel);
          return;
        }
        return api.showDialogue([{ speaker: questKey(q.id, q.quest.title), text: questKey(q.id, q.quest.summary) }]);
      }
    };
    void run()
      .catch(() => undefined)
      .finally(() => giveBack(e.done));
  });

  /**
   * A taxi stand (core/taxi.ts, DESIGN.md, Taxi): the driver's line, then where to; a town whose
   * road is shut is refused with the gate's reason. The fare is paid (or waived when the player is
   * short), then the world fades to the other town's stand. A parked taxi rides the same way as
   * Ctrl+Cab's stand on its map, with its own driver's name and greeting.
   */
  async function rideTaxi(api: GameApi, e: UseEvent, parked = false): Promise<void> {
    const { store, t } = api;
    // the stand's line (core/taxi.ts): Ctrl+Cab, or the night bus to Kraakwijk; a parked taxi is Ctrl+Cab's
    const line = parked ? TAXI_LINE : lineOf(e.props);
    const spec = LINES[line] ?? LINES[TAXI_LINE]!;
    const say = `ui.${spec.say}`;
    const driver = parked ? `${say}.cab.driver` : `${say}.driver`;
    const town = (id: string) => t(store.content.roadmap.towns.find((x) => x.id === id)?.title ?? id);
    await api.showDialogue([{ speaker: driver, text: `${say}${parked ? '.cab' : ''}.hello.${1 + (store.game.ticks % 4)}` }]);
    const all = destinations(store.game, store.content, store.taxiStands(line), e.map);
    const open = all.filter((d) => d.open);
    const shut = all.find((d) => !d.open);
    // a town behind the supporter gate (core/paywall.ts; never while the gate is off): the driver
    // says so, then the gate screen
    const gated = all.find((d) => d.paywalled);
    if (open.length === 0) {
      if (gated) {
        await api.showDialogue([{ speaker: driver, text: `${say}.paywall`, params: { town: town(gated.town) } }]);
        await api.openPaygate();
      } else if (shut) await api.showDialogue([{ speaker: driver, text: `${say}.closed`, params: { town: town(shut.town) } }]);
      return;
    }
    const fare = fareFor(store.game, line);
    const pick = await api.choose([...open.map((d) => t(fare > 0 ? `${say}.to` : `${say}.to_free`, { town: town(d.town), fare })), t(`${say}.stay`)]);
    const to = open[pick];
    if (!to) return;
    const r = store.rideTaxi(e.map, to.map, line);
    // refused after all (a town reached on the test route whose own road is still shut): say so
    if (!r.ok) return api.showDialogue([{ speaker: driver, text: `${say}.closed`, params: { town: town(store.taxiStands(line).find((s) => s.map === e.map)?.town ?? to.town) } }]);
    await api.showDialogue([{ speaker: driver, text: r.fare > 0 ? `${say}.ride` : `${say}.ride_free`, params: { town: town(to.town), fare: r.fare } }]);
    e.travel({ map: to.map, point: spec.arrival });
  }

  // a gate whose road is open but which the supporter gate keeps shut: its screen
  game.events.on(WORLD_EVENTS.paygate, (e: PaygateEvent) => {
    void api
      .openPaygate()
      .catch(() => undefined)
      .finally(() => giveBack(e.done));
  });

  game.events.on(WORLD_EVENTS.enter, (e: EnterEvent) => {
    const pager = api.enterMap({ map: e.map, x: e.x, y: e.y, facing: e.facing });
    // not over another overlay or a dialogue (the save notice at boot, say): the page is missed
    // nor in the new-game intro, before the morning talk at home (core/intro.ts)
    // nor in a fight from the address (a preview build only): its test save would let the 3 AM page go off on the
    // first map, one visit in five, and the page would take the fight's place (the link's fight never opened)
    if (!pager || battleOpen() || api.isBusy() || (NEW_GAME_INTRO && api.store.game.intro === 'home') || (BATTLE_LINKS && inLinkVisit())) return;
    // The 3 AM page: the quest starts now, and the battle opens over the world.
    api.startQuest(pager);
    void openBattle(game, api, pager).catch(() => undefined);
  });
}
