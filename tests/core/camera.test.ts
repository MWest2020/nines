// Live QR scanning in Transfer progress (src/core/camera.ts; Mark, 30 Nov 2026, #43): when the
// camera cannot be used, the scan view says why and falls back to the routes that need none.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cameraTrouble, canAskCamera, NO_CAMERA_ROUTES, troubleKey } from '../../src/core/camera';
import { content, ROOT } from '../helpers';

const dom = (name: string) => Object.assign(new Error(name), { name });

describe('camera trouble', () => {
  it('a "no" (now, earlier for good, or by policy) is denied', () => {
    for (const n of ['NotAllowedError', 'PermissionDeniedError', 'SecurityError']) expect(cameraTrouble(dom(n)), n).toBe('denied');
  });
  it('no camera, a busy camera, and anything else', () => {
    for (const n of ['NotFoundError', 'DevicesNotFoundError', 'OverconstrainedError']) expect(cameraTrouble(dom(n)), n).toBe('missing');
    for (const n of ['NotReadableError', 'TrackStartError', 'AbortError']) expect(cameraTrouble(dom(n)), n).toBe('busy');
    for (const e of [dom('TypeError'), 'no', null, undefined, 42, {}]) expect(cameraTrouble(e)).toBe('unsupported');
  });
  it('asks only where getUserMedia exists', () => {
    expect(canAskCamera({ mediaDevices: { getUserMedia: () => undefined } })).toBe(true);
    expect(canAskCamera({ mediaDevices: {} })).toBe(false);
    expect(canAskCamera({})).toBe(false);
    expect(canAskCamera(undefined)).toBe(false);
  });
  it('says where to undo a "no": Android\'s settings in the app, the site settings in a browser', () => {
    expect(troubleKey('denied', true)).toBe('ui.transfer.cam_denied_app');
    expect(troubleKey('denied', false)).toBe('ui.transfer.cam_denied');
    expect(troubleKey('missing', true)).toBe('ui.transfer.cam_missing');
    expect(troubleKey('busy', false)).toBe('ui.transfer.cam_busy');
    expect(troubleKey('unsupported', true)).toBe('ui.transfer.no_camera');
  });
  it('every line exists in both languages', () => {
    const { en, nl } = content().locales;
    for (const tr of ['denied', 'missing', 'busy', 'unsupported'] as const) {
      for (const app of [true, false]) {
        expect(en[troubleKey(tr, app)]).toBeTruthy();
        expect(nl[troubleKey(tr, app)]).toBeTruthy();
      }
    }
    expect(en['ui.transfer.without_camera']).toBeTruthy();
    expect(nl['ui.transfer.cam_retry']).toBeTruthy();
  });
  it('falls back to a picture of the codes, a .nines file and a pasted code, all without the camera', () => {
    expect([...NO_CAMERA_ROUTES]).toEqual(['picture', 'import', 'paste']);
  });
});

describe('the scan view (src/game/ui/TransferOverlay.ts)', () => {
  const overlay = readFileSync(join(ROOT, 'src', 'game', 'ui', 'TransferOverlay.ts'), 'utf8');
  it('offers Scan in the app too, and asks for the camera only from the scan view', () => {
    expect(overlay).toContain("btn('nx-scan', t('ui.transfer.scan'), () => startScan())");
    expect(overlay).not.toContain("if (!app) receiveRow!.append(btn('nx-scan'");
    // getUserMedia is called in one place, startCamera, which only startScan (the Scan button, Try
    // again) and a return to the open scan view after we stopped a running camera call
    expect(overlay.match(/getUserMedia\(/g)).toHaveLength(1);
    expect(overlay.match(/void startCamera\(\)/g)).toHaveLength(2);
    expect(overlay.match(/startScan\(\)/g)).toHaveLength(3); // the Scan button, Try again, its definition
    // never asked again by itself after a "no": only a camera we stopped is restarted
    expect(overlay).toMatch(/else if \(resumeCamera && !stream && !busy\) \{/);
    expect(overlay).toContain('if (asking) return;');
  });
  it('asks for video only (the manifest has CAMERA, no RECORD_AUDIO)', () => {
    expect(overlay).toMatch(/getUserMedia\(\{ video: .*audio: false \}\)/);
  });
  it('shows the fallback routes when the camera fails', () => {
    expect(overlay).toContain('cameraFailed(gen, cameraTrouble(e))');
    expect(overlay).toContain('noCamera.hidden = false');
  });
});
