// Café Localhost's jukebox (DESIGN.md, The meme café): our own track names and our own little tunes
// (content/cafe.yaml), played as bleeps made in code (chiptune.ts). Nothing plays until the player
// picks a track; Stop or closing the jukebox stops it.

import Phaser from 'phaser';
import { ellipsize, measure, wrap } from './font';
import { nowPlaying, playTune, stopTune } from './chiptune';
import { pixelText } from './pixelfont';
import { Screen } from './Screen';
import { C, panel } from './theme';
import { button, buttonWidth } from './widgets';

const P = { x: 8, y: 6, w: 224, h: 148 } as const;
const ROW = 15;

export class JukeboxScene extends Screen {
  constructor() {
    super('jukebox');
  }

  override create(): void {
    super.create();
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => stopTune());
  }

  protected draw(): Phaser.GameObjects.GameObject[] {
    const { store, t } = this.api;
    const tracks = store.content.cafe.tracks;
    const out: Phaser.GameObjects.GameObject[] = [panel(this, P.x, P.y, P.w, P.h, 13)];
    out.push(pixelText(this, P.x + 6, P.y + 2, t('ui.jukebox.title'), C.paper));
    const playing = tracks.find((tr) => tr.id === nowPlaying());
    if (playing) {
      const now = ellipsize(t('ui.jukebox.now', { title: t(playing.title) }), P.w - 80);
      out.push(pixelText(this, P.x + P.w - 6 - measure(now), P.y + 2, now, C.gold));
    }
    tracks.forEach((tr, i) => {
      const y = P.y + 16 + i * ROW;
      const title = ellipsize(t(tr.title), 110);
      out.push(...this.addButton(button(this, P.x + 6, y, title, () => {
        playTune(tr.id, tr.notes, tr.tempo, () => this.scene.isActive() && this.redraw());
        this.redraw();
      }, { w: 118, color: tr.id === nowPlaying() ? C.gold : C.paper })));
      out.push(pixelText(this, P.x + 128, y + 2, ellipsize(t('ui.jukebox.by', { artist: t(tr.artist) }), P.w - 134), C.grey));
    });
    const noteY = P.y + 16 + tracks.length * ROW + 2;
    out.push(pixelText(this, P.x + 6, noteY, wrap(t('ui.jukebox.note'), P.w - 12).slice(0, 2).join('\n'), C.mist));

    const footY = P.y + P.h - 17;
    const stop = t('ui.jukebox.stop');
    out.push(...this.addButton(button(this, P.x + 6, footY, stop, () => {
      stopTune();
      this.redraw();
    })));
    const close = t('ui.close');
    out.push(...this.addButton(button(this, P.x + P.w - 8 - buttonWidth(close), footY, close, () => this.close())));
    return out;
  }
}
