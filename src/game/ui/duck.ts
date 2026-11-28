// The rubber duck's line on the hint card (DESIGN.md, Drip): whatever accessory the player wears
// may carry a line of flavour (wardrobe.yaml hint_flavour). Flavour only; it changes no price.

import { hintFlavour } from '../../core/drip';
import type { GameApi } from '../api';

export function duckLine(api: Pick<GameApi, 'store' | 't'>): string | null {
  const key = hintFlavour(api.store.game, api.store.content.wardrobe);
  return key ? api.t(key) : null;
}
