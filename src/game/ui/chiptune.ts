// The jukebox's bleeps (DESIGN.md, The meme café): a tune from content/cafe.yaml, scheduled by
// core/chiptune.ts, played as a quiet square wave with the Web Audio API. Generated on the device,
// no sound file, nothing fetched. It plays only when the player picks a track, and stops with Stop,
// when the jukebox closes, or at its end. One tune at a time.

import { parseNotes, schedule } from '../../core/chiptune';

let ctx: AudioContext | null = null;
let voices: OscillatorNode[] = [];
let master: GainNode | null = null;
let current: string | null = null;
let endTimer: ReturnType<typeof setTimeout> | null = null;

/** The track playing now, or null. */
export const nowPlaying = (): string | null => current;

export function stopTune(): void {
  for (const v of voices) {
    try {
      v.stop();
      v.disconnect();
    } catch {
      // already stopped
    }
  }
  voices = [];
  master?.disconnect();
  master = null;
  current = null;
  if (endTimer) clearTimeout(endTimer);
  endTimer = null;
}

// the app going to the background (or the tab hidden) stops the tune
if (typeof document !== 'undefined') document.addEventListener('visibilitychange', () => document.hidden && stopTune());

/** Play a tune once; `onEnd` is called when it has finished by itself. False when there is no audio. */
export function playTune(id: string, notes: string, tempo: number, onEnd?: () => void): boolean {
  stopTune();
  const Ctor = typeof window === 'undefined' ? undefined : window.AudioContext;
  if (!Ctor) return false;
  try {
    ctx ??= new Ctor();
    void ctx.resume();
  } catch {
    return false;
  }
  const { notes: tune, duration } = schedule(parseNotes(notes), tempo);
  const start = ctx.currentTime + 0.05;
  const gain = ctx.createGain();
  gain.gain.value = 0.035; // quiet: a café, not a club
  gain.connect(ctx.destination);
  master = gain;
  for (const n of tune) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = n.hz;
    env.gain.setValueAtTime(0, start + n.at);
    env.gain.linearRampToValueAtTime(1, start + n.at + 0.01);
    env.gain.setValueAtTime(1, start + n.at + n.length - 0.02);
    env.gain.linearRampToValueAtTime(0, start + n.at + n.length);
    osc.connect(env).connect(gain);
    osc.start(start + n.at);
    osc.stop(start + n.at + n.length + 0.01);
    voices.push(osc);
  }
  current = id;
  endTimer = setTimeout(() => {
    endTimer = null;
    stopTune();
    onEnd?.();
  }, (duration + 0.2) * 1000);
  return true;
}
