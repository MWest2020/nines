// The player's shell in the save (DESIGN.md, Your own shell; src/core/save.ts withShell,
// repairDotfiles): dotfiles and the login shell kept from a terminal, round-tripped, repaired.

import { describe, expect, it } from 'vitest';
import { DOTFILE_MAX, DOTFILES, deserialize, newGame, repairDotfiles, serialize, withShell } from '../../src/core/save';
import { memoryStorage, openSave } from '../../src/core/persist';
import { GameStore } from '../../src/game/store';
import { PLAYER_DOTFILES } from '../../src/sim/shell/rc';
import { content } from '../helpers';

describe('dotfiles and the login shell in the save', () => {
  it('the save and the simulator keep the same dotfiles', () => {
    expect([...DOTFILES]).toEqual([...PLAYER_DOTFILES]);
  });
  it('withShell keeps changed files, drops deleted ones, ignores unknown or huge ones, and returns the same game when nothing changed', () => {
    const g = newGame('en', 1);
    const a = withShell(g, { dotfiles: { '.bashrc': "alias ll='ls -l'\n", '.ssh/config': 'x', '.zshrc': 'x'.repeat(DOTFILE_MAX + 1) } });
    expect(a.dotfiles).toEqual({ '.bashrc': "alias ll='ls -l'\n" });
    expect(withShell(a, { dotfiles: { '.bashrc': "alias ll='ls -l'\n" } })).toBe(a);
    const b = withShell(a, { dotfiles: { '.bashrc': null }, shell: 'zsh' });
    expect([b.dotfiles, b.shell]).toEqual([{}, 'zsh']);
  });
  it('round-trips, and repairs a broken value to what is valid', () => {
    const g = { ...newGame('en', 1), dotfiles: { '.bashrc': 'export EDITOR=vim\n', '.vimrc': 'set number\n' }, shell: 'zsh' as const };
    expect(deserialize(serialize(g), 'en')).toEqual({ kind: 'ok', game: g });
    expect(repairDotfiles({ '.bashrc': 3, '.zshrc': 'ok', __proto__: 'x', '.profile': 'y'.repeat(DOTFILE_MAX + 1) })).toEqual({ '.zshrc': 'ok' });
    const broken = JSON.stringify({ format: 'nines-save', version: 10, game: { ...g, dotfiles: 'nope', shell: 'fish' } });
    const r = deserialize(broken, 'en');
    expect(r.kind === 'ok' && [r.game.dotfiles, r.game.shell]).toEqual([{}, 'bash']);
  });
  it('the store keeps what a terminal changed and saves it at once', () => {
    const storage = memoryStorage();
    const { slot, game } = openSave(storage, 'en', 1);
    const store = new GameStore(content(), game, slot);
    store.keepShell({ dotfiles: { '.bashrc': "alias k='kubectl'\n" }, shell: 'zsh' });
    const saved = JSON.parse(storage.data.get('nines.save')!).game;
    expect([saved.dotfiles, saved.shell]).toEqual([{ '.bashrc': "alias k='kubectl'\n" }, 'zsh']);
  });
});
