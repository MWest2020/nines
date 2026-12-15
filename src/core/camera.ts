// Live QR scanning in "Transfer progress" (src/game/ui/TransferOverlay.ts): what the scan view does
// when the camera cannot be used. Pure: no DOM, so the rules are tested (tests/core/camera.test.ts).
//
// Mark, 30 Nov 2026, on issue #43 ("JA"): the Android app may ask for the camera to scan progress QR
// codes live. It asks only when the player opens "Scan QR codes": the WebView's getUserMedia, whose
// permission request Capacitor's BridgeWebChromeClient turns into Android's own runtime dialog for
// android.permission.CAMERA. No plugin. The browser asks in its own way. Either way the player may
// say no, have no camera, or have it in use elsewhere; the scan view then says why in words and
// offers the routes that need no camera right there: a picture of the codes, a .nines file, or a
// pasted code. Nothing is retried behind the player's back.

/** Why the camera did not start. */
export type CameraTrouble = 'denied' | 'missing' | 'busy' | 'unsupported';

/** The routes that need no camera, in the order the scan view offers them. */
export const NO_CAMERA_ROUTES = ['picture', 'import', 'paste'] as const;
export type NoCameraRoute = (typeof NO_CAMERA_ROUTES)[number];

/** Can this page ask for the camera at all? (getUserMedia exists only in a secure context:
 *  https, localhost, and the app's own local origin.) */
export function canAskCamera(nav: { mediaDevices?: { getUserMedia?: unknown } } | undefined): boolean {
  return typeof nav?.mediaDevices?.getUserMedia === 'function';
}

/**
 * What a failed getUserMedia means, from the DOMException's name. A "no" from the player (or a
 * "don't ask again" earlier, or a policy) is `denied`; no camera on the device is `missing`; a
 * camera another app holds is `busy`; anything else, including a browser without getUserMedia, is
 * `unsupported`.
 */
export function cameraTrouble(e: unknown): CameraTrouble {
  const name = typeof e === 'object' && e !== null && 'name' in e ? String((e as { name: unknown }).name) : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
    case 'SecurityError':
      return 'denied';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
    case 'OverconstrainedError':
      return 'missing';
    case 'NotReadableError':
    case 'TrackStartError':
    case 'AbortError':
      return 'busy';
    default:
      return 'unsupported';
  }
}

/**
 * The line the scan view shows for a trouble. In the app a "no" can only be undone in Android's
 * settings (after a second "no" Android stops asking), so the app's line says where; the browser's
 * line points at the site's camera setting.
 */
export function troubleKey(trouble: CameraTrouble, app: boolean, ios = false): string {
  switch (trouble) {
    case 'denied':
      // the iOS app: a "no" is undone in the iPhone's Settings, never in Android's (#98)
      return app && ios ? 'ui.transfer.cam_denied_ios' : app ? 'ui.transfer.cam_denied_app' : 'ui.transfer.cam_denied';
    case 'missing':
      return 'ui.transfer.cam_missing';
    case 'busy':
      return 'ui.transfer.cam_busy';
    case 'unsupported':
      return 'ui.transfer.no_camera';
  }
}
