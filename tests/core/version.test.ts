// The version the menu shows (src/core/version.ts; Mark, 2 Dec 2026: to see he is on the latest build).

import { describe, expect, it } from 'vitest';
import { BUILD, versionLabel } from '../../src/core/version';

describe('versionLabel', () => {
  it('names the Play version code for an app build', () => {
    expect(versionLabel({ version: '0.1.0', code: '7', sha: 'f03b605a1b2c' })).toBe('Nines 0.1.0 (7)');
  });

  it('names the commit for a web build', () => {
    expect(versionLabel({ version: '0.1.0', code: '', sha: 'f03b605a1b2c' })).toBe('Nines 0.1.0 (f03b605)');
  });

  it('shows the version alone without a code or a commit', () => {
    expect(versionLabel({ version: '0.1.0', code: '', sha: '' })).toBe('Nines 0.1.0');
  });

  it('ignores a code or a commit that is not one', () => {
    expect(versionLabel({ version: '0.1.0', code: '0', sha: 'not-a-sha' })).toBe('Nines 0.1.0');
    expect(versionLabel({ version: '0.1.0', code: '7a', sha: '' })).toBe('Nines 0.1.0');
  });

  it('falls back to a dev build outside Vite', () => {
    expect(BUILD.version).toBeTypeOf('string');
  });
});
