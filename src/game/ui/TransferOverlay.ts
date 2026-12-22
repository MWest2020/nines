// "Transfer progress": the save to another device and back, with no server (ARCHITECTURE.md,
// Saves, Moving progress). Send: a .nines file, QR codes on this screen, or the code as text.
// Receive: a file, the camera, a picture of the QR codes, or pasted text.
// The codes are made and checked in src/core/transfer.ts; this file only shows them.
//
// The camera runs only while the scan view is open, only to look for our QR codes, and stops
// when the view closes or the page is hidden; no frame is kept or sent. It is asked for only when
// the player opens the scan view: the browser asks in its own way, and in the Android app (Mark,
// 30 Nov 2026, #43) Capacitor turns the WebView's request into Android's runtime dialog for
// android.permission.CAMERA (PLAY_STORE.md, Data safety). A "no", no camera or a busy one is said
// in words, with the routes that need no camera right under it (src/core/camera.ts).
//
// An import replaces this device's save after the player confirms it; the old save is kept as
// nines.save.before-import.<n> (src/core/persist.ts), then the page reloads.

import type { LocaleId } from '../../content/types';
import type { Translate } from '../../core/i18n';
import type { ReplaceResult } from '../../core/persist';
import type { GameState } from '../../core/save';
import {
  createCollector,
  decodeBody,
  encodeCode,
  encodeParts,
  hasProgress,
  type Imported,
  MAX_CODE,
  MAX_PARTS,
  readText,
  summarize,
  type TransferError,
  TransferRefused,
} from '../../core/transfer';
import { cameraTrouble, canAskCamera, type CameraTrouble, NO_CAMERA_ROUTES, type NoCameraRoute, troubleKey } from '../../core/camera';
import { pushBack } from '../back';
import { inIosApp } from '../native';
import type { GameStore } from '../store';
import { drawQr, makeReader, type QrReader } from './qr';
import './transfer.css';

/** Every reason a code is refused, as its locale key (literal, so the guards see every key). */
const ERR: Record<TransferError, string> = {
  format: 'ui.transfer.err.format',
  checksum: 'ui.transfer.err.checksum',
  too_big: 'ui.transfer.err.too_big',
  version: 'ui.transfer.err.version',
  newer: 'ui.transfer.err.newer',
  content: 'ui.transfer.err.content',
};

const CYCLE_MS = 1600;
const SCAN_MS = 200;
/** A picture larger than this is not a screenshot or a phone photo of a QR code. */
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
/** Pixels: a small file can still be a huge image (a 20000 x 20000 PNG), too big to decode. */
const MAX_IMAGE_PIXELS = 40_000_000;
/** The longest side a picture is decoded at; QR codes stay readable well below it. */
const IMAGE_SIDE = 2048;

/** A picture as a bitmap no larger than IMAGE_SIDE, or null when it is not one or too large. Its
 *  size is read from the file's header (an <img> from a blob: URL) before anything is decoded. */
async function pictureBitmap(file: File): Promise<ImageBitmap | null> {
  if (file.size > MAX_IMAGE_BYTES) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    const loaded = new Promise<boolean>((ok) => {
      img.onload = () => ok(true);
      img.onerror = () => ok(false);
    });
    img.src = url;
    if (!(await loaded)) return null;
    const w = img.naturalWidth;
    const h = img.naturalHeight;
    if (!w || !h || w * h > MAX_IMAGE_PIXELS) return null;
    const k = Math.min(1, IMAGE_SIDE / Math.max(w, h));
    return await createImageBitmap(img, { resizeWidth: Math.max(1, Math.round(w * k)), resizeHeight: Math.max(1, Math.round(h * k)), resizeQuality: 'high' });
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}
const FILE_MIME = 'application/x-nines';

/** The app (Capacitor): on Android files are saved through MainActivity and a camera "no" is undone
 *  in Android's settings; on iOS in the iPhone's Settings (game/native.ts). */
const inApp = (): boolean => 'Capacitor' in window;

type View = 'home' | 'qr' | 'scan' | 'paste' | 'code' | 'confirm' | 'done';

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};

const btn = (cls: string, text: string, onClick: () => void): HTMLButtonElement => {
  const b = el('button', `nx-btn ${cls}`, text);
  b.type = 'button';
  b.addEventListener('click', onClick);
  return b;
};

/** A file name with today's date: nines-2026-11-28.nines. */
function fileName(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `nines-${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}.nines`;
}

/** What is sent and what an import replaces: the game being played (the store and its slot), or, from the
 *  saved games' screen (release flag saveSlots), another slot's game, named in the title. */
export interface TransferTarget {
  readonly game: GameState;
  /** write the newest state first, so the backup an import makes is complete */
  save(): boolean;
  replace(game: GameState): ReplaceResult;
  /** shown after the title: which slot */
  readonly title?: string;
}

const storeTarget = (store: GameStore): TransferTarget => ({
  get game() {
    return store.game;
  },
  save: () => store.save(),
  replace: (game) => store.slot.replace(game),
});

/** Show the transfer screen; resolves when the player closes it (button, Escape or Android back). */
export function openTransfer(store: GameStore, t: Translate, target: TransferTarget = storeTarget(store)): Promise<void> {
  return new Promise((resolve) => {
    const before = document.activeElement;
    const locale: LocaleId = store.game.locale;
    const app = inApp();

    const root = el('div', 'nx-transfer');
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'nx-title');
    const win = el('div', 'nx-window');
    const head = el('header', 'nx-head');
    const title = el('h2', 'nx-title', target.title ? `${t('ui.transfer.title')} · ${target.title}` : t('ui.transfer.title'));
    title.id = 'nx-title';
    const close = btn('nx-close', t('ui.close'), () => done());
    head.append(title, close);
    const body = el('div', 'nx-body');
    win.append(head, body);
    root.append(win);

    // the hidden file pickers: a .nines file, and pictures of QR codes
    const filePick = el('input', 'nx-file');
    filePick.type = 'file';
    // the Android picker greys out files whose type it cannot map from an extension
    if (!app) filePick.accept = '.nines,text/plain';
    const imagePick = el('input', 'nx-image');
    imagePick.type = 'file';
    imagePick.accept = 'image/*';
    imagePick.multiple = true;
    filePick.hidden = true;
    imagePick.hidden = true;
    root.append(filePick, imagePick);

    // ---- views

    const views = new Map<View, HTMLElement>();
    const view = (name: View): HTMLElement => {
      const v = el('section', `nx-view nx-view-${name}`);
      v.dataset.view = name;
      v.hidden = true;
      views.set(name, v);
      body.append(v);
      return v;
    };
    let current: View = 'home';

    // home
    const home = view('home');
    const msg = el('p', 'nx-msg');
    msg.setAttribute('aria-live', 'polite');
    home.append(
      el('p', 'nx-intro', t('ui.transfer.intro')),
      el('h3', 'nx-sub', t('ui.transfer.send')),
      el('div', 'nx-row'),
      el('h3', 'nx-sub', t('ui.transfer.receive')),
      el('div', 'nx-row'),
      msg,
    );
    const [sendRow, receiveRow] = home.querySelectorAll<HTMLElement>('.nx-row');
    sendRow!.append(
      btn('nx-export', t('ui.transfer.export'), () => void exportFile()),
      btn('nx-show', t('ui.transfer.show'), () => void showQr()),
      btn('nx-copy', t('ui.transfer.copy'), () => void showCode()),
    );
    receiveRow!.append(
      btn('nx-import', t('ui.transfer.import'), () => filePick.click()),
      btn('nx-scan', t('ui.transfer.scan'), () => startScan()),
      btn('nx-picture', t('ui.transfer.picture'), () => imagePick.click()),
      btn('nx-paste', t('ui.transfer.paste'), () => go('paste')),
    );

    // qr: the codes on this screen, cycling, with a way to step through them by hand
    const qrView = view('qr');
    const canvas = el('canvas', 'nx-qr');
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', t('ui.transfer.qr_label'));
    const partLine = el('p', 'nx-part');
    const qrNav = el('div', 'nx-row nx-steps');
    qrView.append(el('p', 'nx-hint', t('ui.transfer.qr_hint')), canvas, partLine, qrNav, btn('nx-back', t('ui.transfer.back'), () => go('home')));

    // scan: the camera
    const scanView = view('scan');
    const video = el('video', 'nx-video');
    video.muted = true;
    video.playsInline = true;
    video.setAttribute('aria-hidden', 'true');
    const scanStatus = el('p', 'nx-status');
    scanStatus.setAttribute('aria-live', 'polite');
    // without the camera (a "no", none, or busy): the other routes, right here
    const noCamera = el('div', 'nx-nocam');
    noCamera.hidden = true;
    const ROUTE: Record<NoCameraRoute, HTMLButtonElement> = {
      picture: btn('nx-alt-picture', t('ui.transfer.picture'), () => {
        go('home');
        imagePick.click();
      }),
      import: btn('nx-alt-import', t('ui.transfer.import'), () => {
        go('home');
        filePick.click();
      }),
      paste: btn('nx-alt-paste', t('ui.transfer.paste'), () => go('paste')),
    };
    const routeRow = el('div', 'nx-row');
    routeRow.append(...NO_CAMERA_ROUTES.map((r) => ROUTE[r]));
    // after allowing the camera in the settings, or closing the app that held it
    const retry = btn('nx-retry', t('ui.transfer.cam_retry'), () => startScan());
    noCamera.append(retry, el('p', 'nx-hint', t('ui.transfer.without_camera')), routeRow);
    scanView.append(video, scanStatus, noCamera, btn('nx-back', t('ui.transfer.back'), () => go('home')));

    // paste
    const pasteView = view('paste');
    const input = el('textarea', 'nx-input');
    input.setAttribute('aria-label', t('ui.transfer.paste_label'));
    input.spellcheck = false;
    input.autocomplete = 'off';
    input.maxLength = MAX_CODE + 64 * MAX_PARTS;
    const pasteMsg = el('p', 'nx-msg');
    pasteMsg.setAttribute('aria-live', 'polite');
    pasteView.append(
      el('p', 'nx-hint', t('ui.transfer.paste_hint')),
      input,
      pasteMsg,
      el('div', 'nx-row'),
    );
    pasteView.querySelector('.nx-row')!.append(btn('nx-use', t('ui.transfer.use'), () => void useText(input.value, pasteMsg)), btn('nx-back', t('ui.transfer.back'), () => go('home')));

    // code: the code as text, to copy
    const codeView = view('code');
    const codeBox = el('textarea', 'nx-input nx-code');
    codeBox.readOnly = true;
    codeBox.spellcheck = false;
    codeBox.setAttribute('aria-label', t('ui.transfer.code_label'));
    const codeMsg = el('p', 'nx-msg');
    codeMsg.setAttribute('aria-live', 'polite');
    codeView.append(el('p', 'nx-hint', t('ui.transfer.code_hint')), codeBox, codeMsg, btn('nx-back', t('ui.transfer.back'), () => go('home')));

    // confirm and done
    const confirmView = view('confirm');
    const doneView = view('done');

    // ---- state

    let unback = (): void => {};
    let cycle = 0;
    let parts: string[] = [];
    let partAt = 0;
    let paused = false;
    let stream: MediaStream | null = null;
    let camGen = 0;
    /** a camera request is waiting for its answer (in the app: Android's permission question) */
    let asking = false;
    /** the camera ran when the page was hidden: start it again when it shows */
    let resumeCamera = false;
    let scanTimer = 0;
    let busy = false;
    const collector = createCollector();

    const say = (target: HTMLElement, text: string, bad = false): void => {
      target.textContent = text;
      target.classList.toggle('bad', bad);
    };

    const refusal = (e: unknown): string => t(e instanceof TransferRefused ? ERR[e.reason] : ERR.format);

    function go(next: View): void {
      if (current === 'scan' && next !== 'scan') stopCamera();
      if (current === 'qr' && next !== 'qr') stopCycle();
      if (current === 'done') return; // the page reloads
      current = next;
      for (const [name, v] of views) v.hidden = name !== next;
      const first = views.get(next)!.querySelector<HTMLElement>('textarea:not([readonly]), button');
      first?.focus();
    }

    // ---- send

    async function exportFile(): Promise<void> {
      say(msg, '');
      try {
        const code = `${await encodeCode(target.game)}\n`;
        const name = fileName();
        const a = document.createElement('a');
        a.download = name;
        // MainActivity's DownloadListener saves a data: URL through Android's "save as" screen; a
        // browser downloads a blob: URL
        let url: string;
        if (app) url = `data:${FILE_MIME};base64,${btoa(code)}`;
        else url = URL.createObjectURL(new Blob([code], { type: FILE_MIME }));
        a.href = url;
        a.hidden = true;
        document.body.append(a);
        a.click();
        a.remove();
        if (!app) setTimeout(() => URL.revokeObjectURL(url), 60_000);
        // in the app, Android's own save-as screen opens next (or nothing, if the WebView refused)
        say(msg, t(app ? 'ui.transfer.exported_app' : 'ui.transfer.exported', { name }));
      } catch (e) {
        say(msg, refusal(e), true);
      }
    }

    function stopCycle(): void {
      clearInterval(cycle);
      cycle = 0;
    }

    function drawPart(): void {
      if (!parts.length) return;
      const max = Math.max(160, Math.min(400, window.innerWidth - 48, window.innerHeight - 260));
      drawQr(canvas, parts[partAt]!, max);
      canvas.dataset.part = String(partAt + 1);
      partLine.textContent = parts.length > 1 ? t('ui.transfer.part', { i: partAt + 1, n: parts.length }) : '';
    }

    function startCycle(): void {
      stopCycle();
      if (parts.length > 1 && !paused) {
        cycle = window.setInterval(() => {
          if (document.hidden) return;
          partAt = (partAt + 1) % parts.length;
          drawPart();
        }, CYCLE_MS);
      }
    }

    function step(d: number): void {
      paused = true;
      stopCycle();
      partAt = (partAt + d + parts.length) % parts.length;
      drawPart();
      pauseBtn.textContent = t('ui.transfer.play');
    }
    const pauseBtn = btn('nx-pause', t('ui.transfer.pause'), () => {
      paused = !paused;
      pauseBtn.textContent = t(paused ? 'ui.transfer.play' : 'ui.transfer.pause');
      startCycle();
    });
    qrNav.append(btn('nx-prev', t('ui.transfer.prev'), () => step(-1)), pauseBtn, btn('nx-next', t('ui.transfer.next'), () => step(1)));

    async function showQr(): Promise<void> {
      say(msg, '');
      try {
        parts = await encodeParts(target.game);
      } catch (e) {
        say(msg, refusal(e), true);
        return;
      }
      partAt = 0;
      paused = false;
      pauseBtn.textContent = t('ui.transfer.pause');
      qrNav.hidden = parts.length < 2;
      canvas.dataset.parts = String(parts.length);
      go('qr');
      drawPart();
      startCycle();
    }

    async function showCode(): Promise<void> {
      say(msg, '');
      let code: string;
      try {
        code = await encodeCode(target.game);
      } catch (e) {
        say(msg, refusal(e), true);
        return;
      }
      codeBox.value = code;
      go('code');
      codeBox.focus();
      codeBox.select();
      let copied = false;
      try {
        await navigator.clipboard.writeText(code);
        copied = true;
      } catch {
        copied = false;
      }
      say(codeMsg, t(copied ? 'ui.transfer.copied' : 'ui.transfer.copy_hand'));
    }

    // ---- receive

    /** A complete code came in: decode and check it, then ask. */
    async function received(base45: string, where: HTMLElement): Promise<void> {
      let imported: Imported;
      try {
        imported = await decodeBody(base45, locale);
      } catch (e) {
        say(where, refusal(e), true);
        return;
      }
      ask(imported);
    }

    /** Pasted text or a file's content: a whole code, or QR parts. */
    async function useText(text: string, where: HTMLElement): Promise<void> {
      if (busy) return;
      busy = true;
      try {
        const r = readText(text);
        if ('body' in r) return await received(r.body, where);
        const joined = r.collector.text();
        if (joined === null) {
          say(where, t('ui.transfer.missing', { list: r.collector.missing().join(', ') }), true);
          return;
        }
        await received(joined, where);
      } catch (e) {
        say(where, refusal(e), true);
      } finally {
        busy = false;
      }
    }

    filePick.addEventListener('change', async () => {
      const file = filePick.files?.[0];
      filePick.value = '';
      if (!file) return;
      if (file.size > MAX_CODE + 4096) {
        say(msg, t(ERR.too_big), true);
        return;
      }
      let text: string;
      try {
        text = await file.text();
      } catch {
        say(msg, t(ERR.format), true);
        return;
      }
      await useText(text, msg);
    });

    /** One or more pictures of QR codes (screenshots, photos): every part found counts. */
    imagePick.addEventListener('change', async () => {
      const files = [...(imagePick.files ?? [])].slice(0, MAX_PARTS);
      imagePick.value = '';
      if (!files.length || busy) return;
      busy = true;
      say(msg, t('ui.transfer.reading'));
      try {
        const read = await makeReader();
        let found = 0;
        for (const file of files) {
          const bitmap = await pictureBitmap(file);
          if (!bitmap) continue;
          try {
            for (const text of await read(bitmap)) if (take(text) !== 'not-ours') found++;
          } finally {
            bitmap.close();
          }
        }
        busy = false;
        if (!found && !collector.total) say(msg, t('ui.transfer.no_code'), true);
        else await afterTake(msg);
      } catch (e) {
        say(msg, refusal(e), true);
      } finally {
        busy = false;
      }
    });

    function take(text: string): ReturnType<typeof collector.add> {
      const r = collector.add(text);
      // a part of another set: the sender started over (or it is another device); start over too
      if (r === 'other-set') {
        collector.reset();
        return collector.add(text);
      }
      return r;
    }

    function progress(): string {
      return collector.total ? t('ui.transfer.progress', { have: collector.have, n: collector.total }) : t('ui.transfer.scan_hint');
    }

    /** After parts came in: done when complete, else say how far. */
    async function afterTake(where: HTMLElement): Promise<void> {
      const joined = collector.text();
      if (joined === null) {
        say(where, collector.total ? `${progress()} ${t('ui.transfer.missing', { list: collector.missing().join(', ') })}` : progress());
        return;
      }
      collector.reset();
      await received(joined, where);
    }

    // ---- the camera

    function stopCamera(): void {
      camGen++;
      clearTimeout(scanTimer);
      if (stream) for (const track of stream.getTracks()) track.stop();
      stream = null;
      video.srcObject = null;
    }

    function startScan(): void {
      resumeCamera = false;
      collector.reset();
      say(scanStatus, t('ui.transfer.scan_hint'));
      noCamera.hidden = true;
      video.hidden = false;
      delete scanView.dataset.trouble;
      go('scan');
      void startCamera();
    }

    /** The camera cannot be used: say why, and offer the routes that need none. */
    function cameraFailed(gen: number, trouble: CameraTrouble): void {
      if (gen !== camGen) return;
      say(scanStatus, t(troubleKey(trouble, app, inIosApp())), true);
      scanView.dataset.trouble = trouble;
      video.hidden = true;
      retry.hidden = trouble === 'unsupported';
      noCamera.hidden = false;
    }

    async function startCamera(): Promise<void> {
      stopCamera();
      const gen = ++camGen;
      if (!canAskCamera(navigator)) {
        cameraFailed(gen, 'unsupported');
        return;
      }
      let got: MediaStream;
      asking = true;
      try {
        // video only: the app's manifest has CAMERA and no RECORD_AUDIO
        got = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      } catch (e) {
        cameraFailed(gen, cameraTrouble(e));
        return;
      } finally {
        asking = false;
      }
      // started too late: the player left the view, closed the screen or tapped again
      if (gen !== camGen || current !== 'scan' || !root.isConnected) {
        for (const track of got.getTracks()) track.stop();
        return;
      }
      // the page went to the background while the question was open: start again when it shows
      if (document.hidden) {
        for (const track of got.getTracks()) track.stop();
        resumeCamera = true;
        return;
      }
      stream = got;
      video.srcObject = stream;
      try {
        await video.play();
      } catch {
        /* a muted inline video plays without it in some browsers */
      }
      let read: QrReader;
      try {
        read = await makeReader();
      } catch {
        stopCamera();
        cameraFailed(camGen, 'unsupported');
        return;
      }
      if (gen !== camGen) return;
      say(scanStatus, progress());
      const loop = async (): Promise<void> => {
        if (gen !== camGen) return;
        if (!document.hidden && video.readyState >= 2 && !busy) {
          let changed = false;
          for (const text of await read(video)) {
            const r = take(text);
            if (r === 'added' || r === 'complete') changed = true;
          }
          if (gen !== camGen) return;
          if (changed) {
            if (collector.text() !== null) {
              stopCamera();
              busy = true;
              await afterTake(scanStatus);
              busy = false;
              return;
            }
            say(scanStatus, progress());
          }
        }
        if (gen === camGen) scanTimer = window.setTimeout(() => void loop(), SCAN_MS);
      };
      void loop();
    }

    const onVisibility = (): void => {
      if (current !== 'scan') return;
      if (document.hidden) {
        // the permission question itself may hide the page: its answer decides, not this
        if (asking) return;
        if (stream) {
          resumeCamera = true;
          stopCamera();
        }
      } else if (resumeCamera && !stream && !busy) {
        // back with the scan view open and the camera stopped by us; never after a "no"
        resumeCamera = false;
        void startCamera();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    // ---- confirm and import

    const describe = (game: GameState): string => {
      const s = summarize(game);
      return t('ui.transfer.summary', { quests: s.questsDone, money: s.money, xp: s.xp });
    };

    function ask(imported: Imported): void {
      confirmView.replaceChildren(
        el('p', 'nx-hint', t('ui.transfer.got')),
        el('p', 'nx-summary nx-incoming', describe(imported.game)),
      );
      if (hasProgress(target.game)) {
        confirmView.append(
          el('p', 'nx-hint', t('ui.transfer.here')),
          el('p', 'nx-summary nx-current', describe(target.game)),
          el('p', 'nx-warn', t('ui.transfer.replace_warn')),
        );
      }
      const row = el('div', 'nx-row');
      row.append(btn('nx-confirm', t('ui.transfer.confirm'), () => apply(imported)), btn('nx-cancel', t('ui.transfer.cancel'), () => go('home')));
      const result = el('p', 'nx-msg');
      result.setAttribute('aria-live', 'polite');
      confirmView.append(row, result);
      go('confirm');
    }

    function apply(imported: Imported): void {
      const result = confirmView.querySelector<HTMLElement>('.nx-msg')!;
      // what is stored is the newest state of this game first, so the backup is complete
      target.save();
      const r = target.replace(imported.game);
      if (!r.ok) {
        say(result, t(r.reason === 'newer' ? 'ui.transfer.err.newer_here' : 'ui.transfer.err.storage'), true);
        return;
      }
      doneView.replaceChildren(el('p', 'nx-hint', t('ui.transfer.done')));
      const ok = btn('nx-reload', t('ui.transfer.restart'), () => location.reload());
      doneView.append(ok);
      go('done');
      ok.focus();
    }

    // ---- closing

    const onKey = (e: KeyboardEvent): void => {
      // keys typed here are ours: the world and the HUD never see them (typing still works)
      e.stopPropagation();
      if (e.key === 'Escape') {
        e.preventDefault();
        back();
      }
    };

    function back(): void {
      if (current === 'done') location.reload();
      else if (current === 'home') done();
      else go('home');
    }

    function done(): void {
      if (current === 'done') {
        location.reload();
        return;
      }
      stopCamera();
      stopCycle();
      unback();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('keydown', onKey, true);
      root.remove();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
      resolve();
    }

    window.addEventListener('keydown', onKey, true);
    unback = pushBack(back);
    document.body.append(root);
    go('home');
  });
}
