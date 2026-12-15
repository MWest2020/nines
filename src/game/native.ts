// The native shell around the game (Capacitor; ARCHITECTURE.md, Android; docs/how-to/ios.md), read
// from the bridge it puts on the page. Never imported from @capacitor/core: the shell injects
// `window.Capacitor` (and a proxy per native plugin under `Capacitor.Plugins`), the website has none.

export type NativePlatform = 'android' | 'ios';

interface KeyboardPluginLike {
  setAccessoryBarVisible?(options: { isVisible: boolean }): Promise<void> | void;
}

interface CapacitorLike {
  getPlatform?(): string;
  Plugins?: { Keyboard?: KeyboardPluginLike };
}

const bridge = (g: object): CapacitorLike | undefined => (g as { Capacitor?: CapacitorLike }).Capacitor;

/** The app the game runs in: 'ios', 'android', or null on the website. A bridge that does not say
 *  (the Android shell has always been the only one) is Android. */
export function nativePlatform(g: object = globalThis): NativePlatform | null {
  const cap = bridge(g);
  if (!cap) return null;
  return cap.getPlatform?.() === 'ios' ? 'ios' : 'android';
}

/** The iOS app. */
export const inIosApp = (g: object = globalThis): boolean => nativePlatform(g) === 'ios';

/**
 * Once at start, in the iOS app only: the bar iOS puts above the soft keyboard for a web form (the
 * arrows to the previous and next field, Done) goes away. The terminal has its own key strip there,
 * and on a phone held sideways every row counts. The WebView's resizing above the keyboard is
 * @capacitor/keyboard's own (capacitor.config.ts); nothing else of the plugin is used.
 */
export function setUpIosShell(g: object = globalThis): void {
  if (!inIosApp(g)) return;
  try {
    void Promise.resolve(bridge(g)?.Plugins?.Keyboard?.setAccessoryBarVisible?.({ isVisible: false })).catch(() => undefined);
  } catch {
    /* an older shell without the plugin: the bar stays, typing still works */
  }
}
