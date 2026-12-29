// The one live game: the current GameState, the save slot and the translator, with the pure
// rules of src/core/game.ts behind every change. No Phaser here, so it is tested in Node; the
// scenes subscribe to it and redraw. Saves follow ARCHITECTURE.md (Saves, When): after a quest
// completes, after a purchase, on a locale change and when entering a map, plus after a
// terminal event that changed money (so a reload never undoes a penalty) and on request.

import { pagerFires } from '../battle/triggers';
import type { ContentBundle, LocaleId } from '../content/types';
import * as rules from '../core/game';
import { createTranslator, type Translate } from '../core/i18n';
import type { SaveSlot } from '../core/persist';
import { progressEnv } from '../core/progress';
import { type GameState, withShell } from '../core/save';
import * as karma from '../core/karma';
import * as tokens from '../core/tokens';
import { applyChoice, type ChoiceResult } from '../core/choice';
import { type Conversation, conversation, type TalkChoice } from '../core/talk';
import * as arcade from '../core/arcade';
import * as par from '../core/par';
import * as challenge from '../core/challenge';
import * as badges from '../core/badges';
import * as certs from '../core/certs';
import * as jobs from '../core/jobs';
import * as drip from '../core/drip';
import * as taxi from '../core/taxi';
import * as unlock from '../core/unlock';
import * as intro from '../core/intro';
import type { FiredEvent } from '../sim/session';
import { facingOf, readMap } from '../world/grid';

export type Change =
  | { kind: 'reward'; reward: rules.Reward }
  | { kind: 'money'; delta: number }
  | { kind: 'purchase'; item: string; price: number }
  | { kind: 'hint'; quest: string; charged: number }
  | { kind: 'caught'; quest: string; fine: number; arrested: boolean }
  | { kind: 'contractor'; on: boolean }
  | { kind: 'path'; path: string; fee: number }
  | { kind: 'quest'; id: string }
  | { kind: 'locale'; locale: LocaleId }
  | { kind: 'outfit'; choice: drip.WardrobeChoice; value: string | null }
  | { kind: 'taxi'; to: string; fare: number }
  | { kind: 'unlock'; on: boolean }
  | { kind: 'study'; badge: string }
  | { kind: 'arcade'; game: string; score: number; best: boolean }
  | { kind: 'intro'; stage: intro.IntroStage }
  | { kind: 'other' };

export type Listener = (game: GameState, change: Change) => void;

export class GameStore {
  private state: GameState;
  private translate: Translate;
  private listeners = new Set<Listener>();

  constructor(
    readonly content: ContentBundle,
    game: GameState,
    readonly slot: SaveSlot,
  ) {
    // a path the roadmap does not have (a hand-edited save, a renamed path) is no choice at all
    this.state = game.path !== null && !content.roadmap.paths.some((p) => p.id === game.path) ? { ...game, path: null } : game;
    // on probation, community service must be open: a repaired or hand-edited save could hold
    // probation with the service already done, which would shut clearance work for good
    if (this.state.probation) this.state = karma.reopenService(this.state, content);
    // an outfit the content cannot dress (a piece that is gone, not owned, a hand-edited save) is
    // mended piece by piece with free basics (core/drip.ts fitOutfit)
    const outfit = drip.fitOutfit(this.state, content.wardrobe);
    if (JSON.stringify(outfit) !== JSON.stringify(this.state.outfit)) this.state = { ...this.state, outfit };
    // a won exam always shows its badge (core/badges.ts fitBadges)
    this.state = badges.fitBadges(this.state, content);
    // a passed hands-on exam always shows its certificate (core/certs.ts fitCerts)
    this.state = certs.fitCerts(this.state, content);
    // a won company interview always shows its job (core/jobs.ts fitJobs)
    this.state = jobs.fitJobs(this.state, content);
    this.translate = createTranslator(content.locales, game.locale);
  }

  get game(): GameState {
    return this.state;
  }

  /** Translate a locale key in the player's language. {player} is the player's name (core/intro.ts:
   *  "Nines" unless the new-game intro was answered with another); a caller's own params win. */
  readonly t: Translate = (key, params) => this.translate(key, { player: intro.playerName(this.state), ...params });

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private commit(next: GameState, change: Change, persist: boolean): void {
    if (next === this.state) return;
    this.state = next;
    if (persist) this.save();
    for (const fn of [...this.listeners]) fn(next, change);
  }

  /** Write the save now. False when nothing was written (a newer save exists, or storage failed). */
  save(): boolean {
    return this.slot.save(this.state);
  }

  // ---- quests and battles

  startQuest(id: string): ReturnType<typeof rules.startQuest> {
    const r = rules.startQuest(this.state, this.content, id);
    this.commit(r.game, { kind: 'quest', id }, true);
    return r;
  }

  completeQuest(id: string): rules.CompleteResult {
    const r = rules.completeQuest(this.state, this.content, id);
    if (r.ok) this.commit(r.game, { kind: 'reward', reward: r.reward }, true);
    return r;
  }

  recordBattle(id: string, outcome: 'won' | 'lost'): ReturnType<typeof rules.recordBattle> {
    const r = rules.recordBattle(this.state, this.content, id, outcome);
    this.commit(r.game, r.ok ? { kind: 'reward', reward: r.reward } : { kind: 'quest', id }, true);
    return r;
  }

  /** Apply what a terminal step fired (RunResult.events): the total money and karma change, and
   *  the agency's fine when a karma drop brought it. */
  applyEvents(questId: string, events: readonly FiredEvent[]): { money: number; karma: number; agency: { fine: number } | null } {
    let game = this.state;
    let total = 0;
    let karmaTotal = 0;
    let agency: { fine: number } | null = null;
    for (const ev of events) {
      const r = rules.applyEvent(game, this.content, questId, { id: ev.id, money: ev.money, karma: ev.karma, ...(ev.setFlag ? { setFlag: ev.setFlag } : {}) });
      game = r.game;
      total += r.money;
      karmaTotal += r.karma;
      agency ??= r.agency;
    }
    this.commit(game, total !== 0 ? { kind: 'money', delta: total } : { kind: 'other' }, true);
    return { money: total, karma: karmaTotal, agency };
  }

  // ---- hustles and the contractor (core/karma.ts)

  /** Finish a hustle: roll its risk, then pay or fine (saved at once either way). */
  finishHustle(id: string, risk: number, cover: rules.HustleCover = {}): rules.HustleResult {
    const r = rules.finishHustle(this.state, this.content, id, risk, cover);
    if (r.ok) {
      const change: Change = r.outcome === 'clean' ? { kind: 'reward', reward: r.reward } : { kind: 'caught', quest: id, fine: r.fine, arrested: r.arrested !== null };
      this.commit(r.game, change, true);
    }
    return r;
  }

  /** A dialogue choice was made: its karma and flag (core/choice.ts), saved at once. */
  choose(choice: Pick<TalkChoice, 'text' | 'karma' | 'setFlag'>): ChoiceResult {
    const r = applyChoice(this.state, this.content, choice);
    this.commit(r.game, { kind: 'other' }, true);
    return r;
  }

  /** Work as an independent contractor, or as an employee again. */
  setContractor(on: boolean): void {
    this.commit(karma.setContractor(this.state, on), { kind: 'contractor', on }, true);
  }

  /** hintBoost for createSession and startBattle: what the owned homelab gear adds. */
  hintBoost(): number {
    return rules.hintBoost(this.state, this.content);
  }

  // ---- AI tokens (core/tokens.ts)

  /** What asking the AI for this hint would cost now. */
  hintOffer(questId: string, key: string): tokens.HintOffer {
    return tokens.hintOffer(this.state, this.content, questId, key);
  }

  /** Pay for a hint (saved at once: a reload never refunds it). False when refused. */
  takeHint(questId: string, key: string): boolean {
    const r = tokens.takeHint(this.state, this.content, questId, key);
    if (r.ok && r.charged > 0) this.commit(r.game, { kind: 'hint', quest: questId, charged: r.charged }, true);
    return r.ok;
  }

  currentQuest(): string | null {
    return rules.currentQuest(this.state, this.content);
  }

  questState(id: string): ReturnType<typeof rules.stateOf> {
    return rules.stateOf(this.state, this.content, id);
  }

  conversation(npcId: string): Conversation | null {
    return conversation(this.state, this.content, npcId);
  }

  // ---- career paths (DESIGN.md, Career paths)

  /** Choose the career path at the coach (saved). False when refused. */
  choosePath(id: string): boolean {
    const r = rules.choosePath(this.state, this.content, id);
    if (r.ok) this.commit(r.game, { kind: 'path', path: id, fee: 0 }, true);
    return r.ok;
  }

  /** Change the career path at the coach, for its fee (saved). False when refused. */
  changePath(id: string): boolean {
    const r = rules.changePath(this.state, this.content, id);
    if (r.ok) this.commit(r.game, { kind: 'path', path: id, fee: r.fee }, true);
    return r.ok;
  }

  // ---- shop

  buy(itemId: string): rules.BuyResult {
    const r = rules.buy(this.state, this.content, itemId);
    if (r.ok) this.commit(r.game, { kind: 'purchase', item: itemId, price: r.price }, true);
    return r;
  }

  /** Use a carried item in a fight (the turn layer's backpack): saved at once, so a reload never gives it back. */
  useBagItem(item: string): void {
    const next = rules.useBagItem(this.state, item);
    if (next !== this.state) this.commit(next, { kind: 'other' }, true);
  }

  canBuy(itemId: string): ReturnType<typeof rules.canBuy> {
    return rules.canBuy(this.state, this.content, itemId);
  }

  // ---- drip (core/drip.ts)

  /** Wear a free look or an owned piece (saved at once). False when refused. */
  wear(choice: drip.WardrobeChoice, value: string | null): boolean {
    const r = drip.wear(this.state, this.content.wardrobe, choice, value);
    if (r.ok) this.commit(r.game, { kind: 'outfit', choice, value }, true);
    return r.ok;
  }

  // ---- the new-game intro (core/intro.ts, release flag newGameIntro)

  /** The mentor's questions answered (a new game, or a replay from the menu): kept and saved; the
   *  morning talk downstairs comes next. */
  answerIntro(answers: intro.IntroAnswers, replay = false): void {
    this.commit(intro.withProfile(this.state, answers, replay), { kind: 'intro', stage: 'home' }, true);
  }

  /** The morning talk downstairs was had: the intro is done (saved). */
  finishIntro(): void {
    this.commit(intro.finishIntro(this.state), { kind: 'intro', stage: 'done' }, true);
  }

  // ---- the player's shell (DESIGN.md, Your own shell)

  /** A terminal changed the player's dotfiles or login shell: keep them (saved), so they follow the
   *  player into every terminal. */
  keepShell(change: { dotfiles: Record<string, string | null>; shell?: 'bash' | 'zsh' }): void {
    const next = withShell(this.state, change);
    if (next !== this.state) this.commit(next, { kind: 'other' }, true);
  }

  // ---- badges and the library (core/badges.ts)

  /** A badge's study was read to its last page: its exam is offered from now on (saved). */
  study(badgeId: string): boolean {
    const r = badges.study(this.state, this.content, badgeId);
    if (r.ok && r.first) this.commit(r.game, { kind: 'study', badge: badgeId }, true);
    return r.ok;
  }

  badgeCase(): badges.CaseView {
    return badges.badgeCase(this.state, this.content);
  }

  /** The Certificates tab: each certificate, earned, open (its exam can be taken) or locked. */
  certCards(): ReturnType<typeof certs.certCards> {
    return certs.certCards(this.state, this.content, (q) => this.questState(q));
  }

  // ---- jobs and the arcade (core/jobs.ts, core/arcade.ts; DESIGN.md, Senior Metropolis)

  /** The jobs the player holds: the company's name and the job title, as locale keys. */
  jobsHeld(): ReturnType<typeof jobs.jobsHeld> {
    return jobs.jobsHeld(this.state, this.content);
  }

  /** A won terminal run's command count (core/par.ts): kept (and saved) when it beats the best.
   *  Returns the best before this run, null when there was none. */
  recordPar(questId: string, commands: number): number | null {
    const r = par.recordRun(this.state, questId, commands);
    if (r.game !== this.state) this.commit(r.game, { kind: 'other' }, true);
    return r.prev;
  }

  /** A won challenge (core/challenge.ts): the star is kept (and saved) once. True the first time. */
  recordStar(questId: string): boolean {
    const r = challenge.recordStar(this.state, questId);
    if (r.first) this.commit(r.game, { kind: 'other' }, true);
    return r.first;
  }

  /** The Stars tab: every quest with a challenge and how this save stands on it. */
  starRows(): ReturnType<typeof challenge.starRows> {
    return challenge.starRows(this.state, this.content);
  }

  /** A finished arcade run: its score is kept (and saved) when it beats the best. */
  recordArcade(gameId: string, score: number): boolean {
    const r = arcade.recordScore(this.state, gameId, score);
    if (r.best) this.commit(r.game, { kind: 'arcade', game: gameId, score, best: true }, true);
    return r.best;
  }

  // ---- the taxi (core/taxi.ts)

  taxiStands(line: string = taxi.TAXI_LINE): taxi.TaxiStand[] {
    return taxi.taxiStands(this.content.maps.map((m) => readMap(m.id, m.map)), line);
  }

  /** Ride from one stand's map to another's on a line (Ctrl+Cab, the night bus): the fare and the
   *  arrival at the other stop are saved together, so an app closed during the fade never pays
   *  without arriving. Refused to a shut town. */
  rideTaxi(from: string, to: string, line: string = taxi.TAXI_LINE): ReturnType<typeof taxi.rideTaxi> {
    const r = taxi.rideTaxi(this.state, this.content, this.taxiStands(line), from, to, undefined, line);
    if (!r.ok) return r;
    const entry = this.content.maps.find((m) => m.id === to);
    const arrival = taxi.LINES[line]?.arrival ?? taxi.TAXI_ARRIVAL;
    const stand = entry ? readMap(entry.id, entry.map).objects.find((o) => o.name === arrival) : undefined;
    const game = stand ? rules.setPlayer(r.game, { map: to, x: stand.x, y: stand.y, facing: facingOf(stand.props) }) : r.game;
    this.commit(game, { kind: 'taxi', to, fare: r.fare }, true);
    return { ...r, game };
  }

  // ---- the supporter unlock (core/paywall.ts, core/unlock.ts)

  /** The road to this town is open, but the supporter gate keeps this player out. */
  paywalled(town: string): boolean {
    return rules.paywalled(this.state, this.content, town);
  }

  private setUnlock(next: GameState): boolean {
    if (next.unlock === this.state.unlock) return false;
    // only `unlock` ever changes here: an unlock is never turned into an early player
    this.commit({ ...this.state, unlock: next.unlock }, { kind: 'unlock', on: next.unlock !== null }, true);
    return true;
  }

  /**
   * A web unlock code the player entered or opened from the mail's link, checked offline. A save
   * that already has an unlock keeps it (a second code changes nothing). Saved at once.
   */
  async redeemCode(input: string, options: unlock.VerifyOptions): Promise<unlock.Verified> {
    const r = await unlock.verifyCode(input, options);
    // a dormant BZB1 code (a build without the release flag baziboCode) opens nothing, so a good code takes its place
    if (r.ok && unlock.activeUnlock(this.state.unlock, options.bazibo) === null) this.setUnlock({ ...this.state, unlock: r.code });
    return r;
  }

  /** The issuer said this code is on too many devices, or revoked (release flag codeActivation,
   *  game/activation.ts): it leaves the save, only if the save still holds exactly this code. */
  dropCode(code: string): void {
    if (this.state.unlock === code) this.setUnlock({ ...this.state, unlock: null });
  }

  /** At start: a forged, garbled or revoked code in the save is taken out (core/unlock.ts). */
  async checkUnlock(options: unlock.VerifyOptions): Promise<void> {
    const before = this.state.unlock;
    const checked = await unlock.checkStoredCode({ unlock: before }, options);
    // the save may have changed meanwhile: only the code that was checked is taken out
    if (checked.unlock !== before && this.state.unlock === before) this.setUnlock({ ...this.state, unlock: checked.unlock });
  }

  /** A store's definitive answer about the supporter product: Google Play's ('play', the default) or
   *  the App Store's ('appstore') (core/unlock.ts applyStoreAnswer). */
  storeAnswer(owned: boolean, store: unlock.StoreUnlock = unlock.PLAY_UNLOCK): void {
    this.setUnlock(unlock.applyStoreAnswer(this.state, owned, store));
  }

  // ---- world

  setLocale(locale: LocaleId): void {
    if (locale === this.state.locale) return;
    this.translate = createTranslator(this.content.locales, locale);
    this.commit(rules.setLocale(this.state, locale), { kind: 'locale', locale }, true);
  }

  setFlag(name: string, value = true): void {
    this.commit(rules.setFlag(this.state, name, value), { kind: 'other' }, false);
  }

  /**
   * The player entered a map: store where they are, count a pager tick, save, and return the
   * pager battle that goes off now, if any (the battle overlay opens it).
   */
  enterMap(player: GameState['player']): string | null {
    const next = rules.tick(rules.arrive(rules.setPlayer(this.state, player), this.content, player.map));
    this.commit(next, { kind: 'other' }, true);
    const env = progressEnv(next, this.content.quests.map((q) => q.quest));
    for (const q of this.content.quests) {
      const trigger = q.battle?.trigger;
      if (trigger && pagerFires(q.id, trigger, next.ticks, env, this.questState(q.id), next.seed)) return q.id;
    }
    return null;
  }

  /** Remember where the player stands without saving (saved with the next save). */
  setPlayer(player: GameState['player']): void {
    this.state = rules.setPlayer(this.state, player);
  }

  trail(): rules.TrailView {
    return rules.trail(this.state, this.content);
  }
}
