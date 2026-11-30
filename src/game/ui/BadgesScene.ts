// The Badges screen (DESIGN.md, Badges, certificates and the library), from the menu: every badge
// (assets/sprites/badges.png, drawn by tools/art/draw-art.mjs), a row per town, and the title below
// in words (a title is never a badge: nothing is handed out for beating a town's boss, AGENTS.md
// rule 1). An earned badge is in colour; an unearned one is a silhouette, and the line under the rows
// says where to get it. Focus moves over the badges with the arrows or the D-pad; the line shows the
// focused one. Our own screen: badges earned at a study desk, words on buttons.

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

export class BadgesScene extends Screen {
  private slots: Slot[] = [];

  constructor() {
    super('badges');
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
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
      row.items.forEach((item, i) => {
        const x = SEALS_X + i * STEP;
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
    this.detail = this.add.container(0, 0);
    out.push(this.detail);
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
