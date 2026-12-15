// The Badges screen (DESIGN.md, Badges, certificates and the library), from the menu: every badge
// (assets/sprites/badges.png, drawn by tools/art/draw-art.mjs), a row per town, and the title below
// in words (a title is never a badge: nothing is handed out for beating a town's boss, AGENTS.md
// rule 1). An earned badge is in colour; an unearned one is a silhouette, and the line under the rows
// says where to get it. Focus moves over the badges with the arrows or the D-pad; the line shows the
// focused one. Our own screen: badges earned at a study desk, words on buttons. Two more tabs: the
// certificates, and the stars won in challenge mode (core/challenge.ts).

import type Phaser from 'phaser';
import type { CaseView } from '../../core/badges';
import { SEAL, SEALS_KEY } from '../world/sprites';
import { ellipsize, measure, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen } from './Screen';
import { C, hex, panel } from './theme';
import { button, buttonWidth } from './widgets';


const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const ROW_Y = P.y + 18;
const ROW_H = 25;
const SEALS_X = P.x + 82;
const STEP = 30;
/** The title line under the rows of badges (two lines), the job line (DESIGN.md, Senior
 *  Metropolis), then the focused seal's details. */
const TITLE_Y = ROW_Y + 2 * ROW_H + 3;
const JOB_Y = TITLE_Y + 21;
/** The detail block starts under the job lines (one per job, at most two). */
const detailY = (jobLines: number): number => JOB_Y + 1 + 10 * Math.max(1, jobLines);

interface Slot {
  title: string;
  earned: boolean;
  studied: boolean;
  description: string;
  where: string;
}

/** The small "modelled on" line of a certificate, wrapped to a width: shown whole, never cut. */
export function modelledOnLines(t: (key: string, params?: Record<string, string | number>) => string, c: { modelledOn: { exam: string; owner: string } }, width: number): string[] {
  return wrap(t('ui.certs.modelled_on', { exam: c.modelledOn.exam, owner: t(c.modelledOn.owner) }), width);
}

export class BadgesScene extends Screen {
  private slots: Slot[] = [];
  /** the screen's tabs (Mark, 30 Nov 2026): the badges, the certificates (hands-on exams), and the
   *  challenge stars (DESIGN.md, Challenge mode); each tab's button leads to the next */
  private tab: 'badges' | 'certs' | 'stars' = 'badges';

  constructor() {
    super('badges');
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    if (this.tab === 'certs') return this.drawCerts();
    if (this.tab === 'stars') return this.drawStars();
    const { store, t } = this.api;
    const view: CaseView = store.badgeCase();
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, t('ui.badges.title'), C.paper));
    const count = t('ui.badges.count', { n: view.earned, of: view.total });
    out.push(pixelText(this, P.x + P.w - 6 - measure(count), P.y + 2, count, C.gold));

    this.slots = [];
    const rows: { label: string; items: (Slot & { seal: number })[] }[] = view.stages.map((s) => ({
      label: t(`ui.badges.stage.${s.stage}`),
      items: s.badges.map((c) => ({ ...c, title: t(c.title), description: t(c.description), where: t(c.where) })),
    }));
    rows.forEach((row, r) => {
      const y = ROW_Y + r * ROW_H;
      out.push(pixelText(this, P.x + 8, y + 8, ellipsize(row.label, SEALS_X - P.x - 12), C.mist));
      // a town's Tech Leader's badge joins its row (release flag worldMap): five seals close up to fit
      const step = row.items.length > 4 ? Math.min(STEP, Math.floor((P.x + P.w - 4 - SEALS_X - SEAL) / (row.items.length - 1))) : STEP;
      row.items.forEach((item, i) => {
        const x = SEALS_X + i * step;
        const index = this.slots.length;
        this.slots.push(item);
        const img = this.add.image(x, y, SEALS_KEY, item.seal).setOrigin(0);
        // an unearned badge is a silhouette: its shape, none of its colours
        if (!item.earned) img.setTintFill(hex(item.studied ? C.slate : C.shadow));
        const ring = this.add.graphics();
        const focus = {
          x: x - 2,
          y: y - 1,
          w: SEAL + 4,
          h: SEAL + 2,
          setFocus: (on: boolean) => {
            ring.clear();
            if (on) ring.lineStyle(1, hex(C.gold), 1).strokeRect(x - 1.5, y - 0.5, SEAL + 3, SEAL + 1);
            if (on) this.showDetail(index);
          },
          activate: () => this.showDetail(index),
        };
        const zone = this.add.zone(x, y, SEAL, SEAL).setOrigin(0).setInteractive({ useHandCursor: true });
        zone.on('pointerdown', () => this.setFocus(index));
        this.focusable(focus);
        out.push(img, ring, zone);
      });
    });

    // the title, in words: the earned one in gold, else how to earn it
    const earned = view.titles.filter((x) => x.earned);
    const label = t('ui.badges.titles');
    out.push(pixelText(this, P.x + 8, TITLE_Y, label, C.mist));
    const tx = P.x + 8 + measure(label) + 6;
    if (earned.length > 0) out.push(pixelText(this, tx, TITLE_Y, ellipsize(earned.map((x) => t(x.title)).join(t('ui.list_sep')), P.x + P.w - 8 - tx), C.gold));
    else if (view.titles[0]) out.push(pixelText(this, tx, TITLE_Y, wrap(t(view.titles[0].where), P.x + P.w - 8 - tx).slice(0, 2).join('\n'), C.grey));

    // the jobs, in words: the title and the company, else where to get hired
    const jobs = store.jobsHeld();
    const jobLabel = t('ui.badges.jobs');
    out.push(pixelText(this, P.x + 8, JOB_Y, jobLabel, C.mist));
    const jx = P.x + 8 + measure(jobLabel) + 6;
    // the jobs in words, up to two lines (you may work for two companies)
    const jw = P.x + P.w - 8 - jx;
    const said = jobs.slice(0, 2).map((j) => t('ui.badges.job', { title: t(j.title), company: t(j.name) }));
    // one job may wrap onto a second line; two jobs take a line each
    const jobLines = said.length === 0 ? [ellipsize(t('ui.badges.jobs_none'), jw)] : said.length === 1 ? wrap(said[0]!, jw).slice(0, 2) : said.map((x) => ellipsize(x, jw));
    out.push(pixelText(this, jx, JOB_Y, jobLines.join('\n'), jobs.length > 0 ? C.gold : C.grey));
    this.detailTop = detailY(jobLines.length);

    const close = t('ui.close');
    // Close sits at the end of the Medior row (three badges), so the lines under the rows have the full width
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), ROW_Y + ROW_H + 6, close, () => this.close())));
    // the other tab: the certificates
    const other = t('ui.certs.tab_certs');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close) - 4 - buttonWidth(other), ROW_Y + ROW_H + 6, other, () => this.switchTab('certs'))));
    this.detail = this.add.container(0, 0);
    out.push(this.detail);
    return out;
  }

  private switchTab(tab: 'badges' | 'certs' | 'stars'): void {
    this.tab = tab;
    this.focus = 0;
    this.redraw();
  }

  /** The Certificates tab: a row per certificate (its short name and whether it is earned), and under
   *  the rows the focused one's full name, the small "modelled on" line, and what it covers or where
   *  the exam is. Words only: no seal, no logo (AGENTS.md rule 1; Mark, 1 Dec 2026). */
  private drawCerts(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const view = store.certCards();
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, `${t('ui.certs.tab_certs')} ${t('ui.certs.count', { n: view.earned, of: view.total })}`, C.paper));
    const status = (st: string) => t(st === 'earned' ? 'ui.certs.earned' : st === 'open' ? 'ui.certs.open' : 'ui.certs.locked');
    const colour = (st: string) => (st === 'earned' ? C.gold : st === 'open' ? C.paper : C.grey);
    const ROWS = P.y + 17;
    const ROW = 10;
    const detail = this.add.container(0, 0);
    const show = (i: number) => {
      const c = view.cards[i];
      detail.removeAll(true);
      if (!c) return;
      const y0 = ROWS + view.cards.length * ROW + 3;
      detail.add(pixelText(this, P.x + 8, y0, ellipsize(c.fullName, P.w - 16), colour(c.state)));
      // the modelled-on line is shown whole: it says what this is not (Mark, 1 Dec 2026)
      const small = modelledOnLines(t, c, P.w - 16);
      detail.add(pixelText(this, P.x + 8, y0 + 10, small.join('\n'), C.slate));
      const top = y0 + 12 + small.length * 10;
      const room = Math.max(1, Math.floor((P.y + P.h - 3 - top) / 10));
      const more = wrap(t(c.state === 'earned' ? c.description : c.where), P.w - 16);
      const shown = more.length > room ? [...more.slice(0, room - 1), ellipsize(more.slice(room - 1).join(' '), P.w - 16)] : more;
      detail.add(pixelText(this, P.x + 8, top, shown.join('\n'), C.mist));
    };
    view.cards.forEach((c, i) => {
      const y = ROWS + i * ROW;
      const ring = this.add.graphics();
      out.push(ring, pixelText(this, P.x + 10, y, c.name, colour(c.state)));
      const st = status(c.state);
      out.push(pixelText(this, P.x + P.w - 10 - measure(st), y, st, colour(c.state)));
      const zone = this.add.zone(P.x + 6, y - 1, P.w - 12, ROW).setOrigin(0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => this.setFocus(i));
      out.push(zone);
      this.focusable({
        x: P.x + 6,
        y: y - 1,
        w: P.w - 12,
        h: ROW,
        setFocus: (on: boolean) => {
          ring.clear();
          if (on) {
            ring.lineStyle(1, hex(C.gold), 1).strokeRect(P.x + 6.5, y - 1.5, P.w - 13, ROW);
            show(i);
          }
        },
        activate: () => show(i),
      });
    });
    if (view.cards.length === 0) out.push(pixelText(this, P.x + 8, ROWS + 2, t('ui.certs.none'), C.grey));
    out.push(detail);
    // the tabs and Close sit in the title band, so the details below have the panel's full height
    const close = t('ui.close');
    const other = t('ui.stars.tab');
    out.push(...this.addButton(button(this, P.x + P.w - 4 - buttonWidth(close) - 3 - buttonWidth(other), P.y + 1, other, () => this.switchTab('stars'))));
    out.push(...this.addButton(button(this, P.x + P.w - 4 - buttonWidth(close), P.y + 1, close, () => this.close())));
    return out;
  }

  /** The Stars tab (DESIGN.md, Challenge mode): a row per quest with a challenge, a star when it
   *  was won, and under the rows the focused one's goal, or what opens it. Cosmetic only. */
  private drawStars(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const view = store.starRows();
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, `${t('ui.stars.tab')} ${t('ui.certs.count', { n: view.earned, of: view.total })}`, C.paper));
    const status = (st: string) => t(st === 'star' ? 'ui.stars.won' : st === 'open' ? 'ui.stars.open' : 'ui.stars.locked');
    const colour = (st: string) => (st === 'star' ? C.gold : st === 'open' ? C.paper : C.grey);
    const ROWS = P.y + 17;
    const ROW = 10;
    const detail = this.add.container(0, 0);
    const show = (i: number) => {
      const r = view.rows[i];
      detail.removeAll(true);
      if (!r) return;
      const y0 = ROWS + view.rows.length * ROW + 3;
      const room = Math.max(1, Math.floor((P.y + P.h - 3 - y0) / 10));
      const text = r.state === 'locked' ? t('ui.stars.where') : t('ui.stars.goal', { goal: t(r.goal) });
      const lines = wrap(text, P.w - 16);
      const shown = lines.length > room ? [...lines.slice(0, room - 1), ellipsize(lines.slice(room - 1).join(' '), P.w - 16)] : lines;
      detail.add(pixelText(this, P.x + 8, y0, shown.join('\n'), C.mist));
    };
    view.rows.forEach((r, i) => {
      const y = ROWS + i * ROW;
      const ring = this.add.graphics();
      const st = status(r.state);
      out.push(ring, pixelText(this, P.x + 10, y, ellipsize(t(r.title), P.w - 24 - measure(st)), colour(r.state)));
      out.push(pixelText(this, P.x + P.w - 10 - measure(st), y, st, colour(r.state)));
      const zone = this.add.zone(P.x + 6, y - 1, P.w - 12, ROW).setOrigin(0).setInteractive({ useHandCursor: true });
      zone.on('pointerdown', () => this.setFocus(i));
      out.push(zone);
      this.focusable({
        x: P.x + 6,
        y: y - 1,
        w: P.w - 12,
        h: ROW,
        setFocus: (on: boolean) => {
          ring.clear();
          if (on) {
            ring.lineStyle(1, hex(C.gold), 1).strokeRect(P.x + 6.5, y - 1.5, P.w - 13, ROW);
            show(i);
          }
        },
        activate: () => show(i),
      });
    });
    out.push(detail);
    const close = t('ui.close');
    const other = t('ui.certs.tab_badges');
    out.push(...this.addButton(button(this, P.x + P.w - 4 - buttonWidth(close) - 3 - buttonWidth(other), P.y + 1, other, () => this.switchTab('badges'))));
    out.push(...this.addButton(button(this, P.x + P.w - 4 - buttonWidth(close), P.y + 1, close, () => this.close())));
    return out;
  }

  private detail: Phaser.GameObjects.Container | null = null;
  private detailTop = detailY(1);

  /** The line under the rows: the focused badge's name, whether it is earned, and what it is or where to get it. */
  private showDetail(i: number): void {
    const slot = this.slots[i];
    if (!slot || !this.detail) return;
    const { t } = this.api;
    this.detail.removeAll(true);
    // the name, and after it whether it is earned; then what it covers, or where to get it
    const status = slot.earned ? t('ui.badges.earned') : slot.studied ? t('ui.badges.studied') : t('ui.badges.locked');
    const name = ellipsize(slot.title, P.w - 16 - measure(status) - 8);
    this.detail.add(pixelText(this, P.x + 8, this.detailTop + 2, name, slot.earned ? C.gold : C.paper));
    this.detail.add(pixelText(this, P.x + 8 + measure(name) + 8, this.detailTop + 2, status, slot.earned ? C.leaf : slot.studied ? C.gold : C.grey));
    // as many lines as fit above the panel's bottom edge (three with one job, two with two)
    const room = Math.max(1, Math.floor((P.y + P.h - 2 - (this.detailTop + 13)) / 10));
    const lines = wrap(slot.earned ? slot.description : slot.where, P.w - 16).slice(0, room);
    this.detail.add(pixelText(this, P.x + 8, this.detailTop + 13, lines.join('\n'), C.mist));
  }
}
