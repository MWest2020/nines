// The library's three reading screens (DESIGN.md, Certificates and the library), one card per page
// like the meme board: a bookcase (content/library.yaml: a shelf's books, then its nuggets from the
// documentation), the magazine table, and a certificate's study at a study desk. Reading a study to
// its last page opens its exam (core/certs.ts study, through the store, saved at once).
//
// Book titles, authors and sources are proper names, shown as published in both languages; the
// "why", the notes and the headlines are ours, in the player's language. A where is plain text,
// never a link: the game opens nothing outside itself.

import type Phaser from 'phaser';
import type { BookSpec, NuggetSpec } from '../../content/types';
import type { LibraryView } from '../api';
import { ellipsize, measure, wrap } from './font';
import { pixelText } from './pixelfont';
import { Screen, type ScreenData } from './Screen';
import { C, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const TEXT_W = P.w - 16;
const LINE = 10;


type Card = { kind: 'book'; book: BookSpec } | { kind: 'nugget'; nugget: NuggetSpec } | { kind: 'magazine'; headline: string; text: string } | { kind: 'study'; text: string };

export class LibraryScene extends Screen {
  private page = 0;
  private view: LibraryView = { magazines: true };

  constructor() {
    super('library');
  }

  override init(data: ScreenData): void {
    super.init(data);
    this.view = data.library ?? { magazines: true };
  }

  override create(): void {
    this.page = 0;
    super.create();
  }

  private cards(): Card[] {
    const { library, certificates } = this.api.store.content;
    if ('shelf' in this.view) {
      const shelf = library.shelves.find((s) => s.id === (this.view as { shelf: string }).shelf);
      return shelf ? [...shelf.books.map((book): Card => ({ kind: 'book', book })), ...(shelf.nuggets ?? []).map((nugget): Card => ({ kind: 'nugget', nugget }))] : [];
    }
    if ('study' in this.view) {
      const cert = certificates.certificates.find((c) => c.id === (this.view as { study: string }).study);
      return (cert?.study ?? []).map((text): Card => ({ kind: 'study', text }));
    }
    return library.magazines.map((m): Card => ({ kind: 'magazine', headline: m.headline, text: m.text }));
  }

  private heading(): string {
    const { store, t } = this.api;
    if ('shelf' in this.view) {
      const id = this.view.shelf;
      const shelf = store.content.library.shelves.find((s) => s.id === id);
      return t('ui.library.shelf', { shelf: shelf ? t(shelf.title) : id });
    }
    if ('study' in this.view) {
      const id = this.view.study;
      const cert = store.content.certificates.certificates.find((c) => c.id === id);
      return t('ui.study.title', { title: cert ? t(cert.title) : id });
    }
    return t('ui.library.magazines');
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const cards = this.cards();
    this.page = Math.max(0, Math.min(this.page, cards.length - 1));
    const card = cards[this.page];
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    const page = t('ui.library.page', { n: this.page + 1, of: Math.max(1, cards.length) });
    out.push(pixelText(this, P.x + 6, P.y + 2, ellipsize(this.heading(), P.w - 18 - measure(page)), C.paper));
    out.push(pixelText(this, P.x + P.w - 6 - measure(page), P.y + 2, page, C.grey));

    // the card: blocks of wrapped text, each in its colour, cut off above the buttons
    let y = P.y + 18;
    const bottom = P.y + P.h - 20;
    const block = (text: string, color: string, max = 8) => {
      for (const line of wrap(text, TEXT_W).slice(0, max)) {
        if (y + LINE > bottom + 2) return;
        out.push(pixelText(this, P.x + 8, y, line, color));
        y += LINE;
      }
    };
    const gap = () => (y += 3);
    if (card?.kind === 'book') {
      const b = card.book;
      block(b.title, C.gold, 2);
      block(b.editors ? t('ui.library.editors', { names: b.author }) : b.author, C.paper, 2);
      block(b.source, C.mist, 2);
      gap();
      block(b.access === 'paid' ? t('ui.library.access.paid') : t(`ui.library.access.${b.access}`, { licence: b.licence ?? '', where: b.where ?? '' }), b.access === 'paid' ? C.grey : C.leaf, 2);
      gap();
      block(t(b.why), C.paper);
    } else if (card?.kind === 'nugget') {
      const n = card.nugget;
      block(t('ui.library.nugget'), C.gold, 1);
      gap();
      block(`"${n.quote}"`, C.paper, 4);
      block(t('ui.library.nugget_source', { source: n.source, licence: n.licence, where: n.where }), C.mist, 3);
      gap();
      block(t(n.note), C.leaf);
    } else if (card?.kind === 'magazine') {
      block(t(card.headline), C.gold, 3);
      gap();
      block(t(card.text), C.paper);
    } else if (card?.kind === 'study') {
      block(t(card.text), C.paper);
      // the last page of a study: it was read (turn() marked it), and its exam is open
      if ('study' in this.view && this.page === cards.length - 1) {
        const id = this.view.study;
        gap();
        block(t(store.game.certs.includes(id) ? 'ui.study.earned' : 'ui.study.done'), C.leaf, 2);
      }
    }

    const footY = P.y + P.h - 17;
    const turn = (d: number) => () => {
      if (cards.length === 0) return;
      this.page = (this.page + d + cards.length) % cards.length;
      // reaching a study's last page reads it: its exam opens (core/certs.ts study, saved at once)
      if ('study' in this.view && this.page === cards.length - 1) this.api.store.study(this.view.study);
      this.redraw();
    };
    if (cards.length > 1) {
      out.push(...this.addButton(button(this, P.x + 28, footY, '›', turn(1))));
      out.push(...this.addButton(button(this, P.x + 8, footY, '‹', turn(-1))));
    }
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close())));
    return out;
  }
}
