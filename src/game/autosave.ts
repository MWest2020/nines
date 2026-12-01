// Saving at once at the moments a player may stop playing (Mark, 1 Dec 2026: "we should save on
// exiting terminal"). Everything that changes the save already writes it on the spot
// (GameStore.commit), so these are the moments in between: a terminal or a battle closing, and the
// game leaving the screen. On those, every open machine is kept first (src/sim/keep.ts, through
// the savers registered here), then the save is written.
//
// The game leaving the screen comes in four ways, and any of them may be the last thing the page
// gets to run: the page hidden (visibilitychange: the tab switched away, the app backgrounded),
// the page unloaded while it was still showing (pagehide; a tab already hidden saved then, and
// saving again on close could write its old state over another tab's newer play), and in the
// Android app the activity pausing or stopping: Capacitor sends `pause` on the document on every
// onPause, and MainActivity.java (android/) sends `appStateChange` with `isActive: false` on the
// window when the app stops, the way Capacitor's App plugin names it.

type Saver = () => void;

const savers = new Set<Saver>();

/** Keep something extra on every save-now (an open terminal's machine); call the result to stop. */
export function onSaveNow(saver: Saver): () => void {
  savers.add(saver);
  return () => {
    savers.delete(saver);
  };
}

/** Keep every open machine, then write the save. False when the save was not written (a newer
 *  save exists, or storage refused it); a saver that throws never stops the save. */
export function saveNow(store: { save(): boolean }): boolean {
  for (const s of [...savers]) {
    try {
      s();
    } catch {
      // a machine that cannot be kept is just not kept; the save still goes
    }
  }
  return store.save();
}

/** Where the triggers come from: the page's document and window (stand-ins in the tests). */
export interface SaveTriggerTargets {
  doc: EventTarget & { readonly visibilityState: string };
  win: EventTarget;
}

const pageTargets = (): SaveTriggerTargets => {
  const g = globalThis as unknown as { document: SaveTriggerTargets['doc']; window: EventTarget };
  return { doc: g.document, win: g.window };
};

/** Save at once whenever the game leaves the screen. Returns a function that stops listening. */
export function installSaveTriggers(save: () => void, targets: SaveTriggerTargets = pageTargets()): () => void {
  const { doc, win } = targets;
  const onSave = () => save();
  // a page already hidden was saved when it hid: leave the storage to the tabs still playing
  const onPageHide = () => {
    if (doc.visibilityState !== 'hidden') save();
  };
  const onVisibility = () => {
    if (doc.visibilityState === 'hidden') save();
  };
  // Capacitor puts the event's data on the event itself (native-bridge.js createEvent)
  const onAppState = (e: Event) => {
    if ((e as Event & { isActive?: unknown }).isActive === false) save();
  };
  doc.addEventListener('visibilitychange', onVisibility);
  doc.addEventListener('pause', onSave);
  win.addEventListener('pagehide', onPageHide);
  win.addEventListener('appStateChange', onAppState);
  return () => {
    doc.removeEventListener('visibilitychange', onVisibility);
    doc.removeEventListener('pause', onSave);
    win.removeEventListener('pagehide', onPageHide);
    win.removeEventListener('appStateChange', onAppState);
  };
}
