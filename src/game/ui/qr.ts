// QR codes for "Transfer progress" (TransferOverlay.ts): draw one on a canvas, and read them from
// a camera frame or a picture. The codes themselves are made and checked in src/core/transfer.ts.
// The reader is loaded only when the player opens a way to scan (jsQR is about 130 kB); where
// the browser has BarcodeDetector (Chrome on Android, macOS) that is used instead.

import qrcode from 'qrcode-generator';

/** Draw one QR code (alphanumeric text) on a canvas no larger than `max` pixels, with a white
 *  quiet zone of four modules. Returns the module count. */
export function drawQr(canvas: HTMLCanvasElement, text: string, max: number): number {
  const qr = qrcode(0, 'L'); // L: the screen-to-camera path is clean, and smaller codes scan better
  qr.addData(text, 'Alphanumeric');
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const scale = Math.max(2, Math.floor(max / (n + quiet * 2)));
  const size = (n + quiet * 2) * scale;
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return n;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect((c + quiet) * scale, (r + quiet) * scale, scale, scale);
  return n;
}

type Source = HTMLVideoElement | ImageBitmap;
export type QrReader = (source: Source) => Promise<string[]>;

interface Detector {
  detect(source: Source): Promise<{ rawValue: string }[]>;
}
type DetectorClass = { new (opts: { formats: string[] }): Detector; getSupportedFormats(): Promise<string[]> };

/** The longest side a frame is scaled to before jsQR reads it. */
const READ_SIDE = 1024;

/** A function that finds the QR texts in a video frame or a picture. */
export async function makeReader(): Promise<QrReader> {
  const Barcode = (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;
  if (Barcode) {
    try {
      if ((await Barcode.getSupportedFormats()).includes('qr_code')) {
        const detector = new Barcode({ formats: ['qr_code'] });
        return async (source) => {
          try {
            return (await detector.detect(source)).map((f) => f.rawValue);
          } catch {
            return [];
          }
        };
      }
    } catch {
      /* fall through to jsQR */
    }
  }
  const jsQR = (await import('jsqr')).default;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  return async (source) => {
    const w0 = 'videoWidth' in source ? source.videoWidth : source.width;
    const h0 = 'videoHeight' in source ? source.videoHeight : source.height;
    if (!ctx || !w0 || !h0) return [];
    const k = Math.min(1, READ_SIDE / Math.max(w0, h0));
    canvas.width = Math.max(1, Math.round(w0 * k));
    canvas.height = Math.max(1, Math.round(h0 * k));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
    // a camera frame is read many times a second; a picture once, so it may also try inverted
    const hit = jsQR(img.data, img.width, img.height, { inversionAttempts: 'videoWidth' in source ? 'dontInvert' : 'attemptBoth' });
    return hit ? [hit.data] : [];
  };
}
