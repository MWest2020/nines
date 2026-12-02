// Boundary (DESIGN.md, Senior Metropolis, The arcade: Boundary): a tiny neural network of our own,
// pure and deterministic. Points in a square, two colours; the player picks which input features
// the network sees, how many hidden neurons it has (within the level's budget), the activation and
// the learning rate, and trains. The decision boundary is drawn as pixels; a level is cleared when
// the test loss is under its target. The lesson: the right feature beats a bigger network.
//
// Everything is seeded: the same level gives the same points, the same settings the same weights
// and the same loss on the same engine (Math.tanh and Math.exp may differ in the last bits
// between browsers). No clock and no unseeded randomness.

import { hash32, prng } from '../battle/seed';

export const FEATURES = ['x', 'y', 'x2', 'y2', 'xy', 'r'] as const;
export type Feature = (typeof FEATURES)[number];
export const ACTIVATIONS = ['tanh', 'relu', 'sigmoid'] as const;
export type Activation = (typeof ACTIVATIONS)[number];
export const RATES = [0.01, 0.03, 0.1, 0.3, 1] as const;
export const DATASETS = ['camps', 'ring', 'corners', 'bands', 'spiral'] as const;
export type Dataset = (typeof DATASETS)[number];
/** The most hidden neurons any level allows. */
export const MAX_NEURONS = 8;
/** Gradient steps per press of Train. */
export const STEPS = 300;

export interface Point {
  x: number;
  y: number;
  /** 0 or 1 */
  label: number;
}

export interface Settings {
  features: Feature[];
  neurons: number;
  activation: Activation;
  rate: number;
}

/** A feature's value at a point (x and y run from -1 to 1). */
export function feature(f: Feature, x: number, y: number): number {
  switch (f) {
    case 'x':
      return x;
    case 'y':
      return y;
    case 'x2':
      return x * x;
    case 'y2':
      return y * y;
    case 'xy':
      return x * y;
    case 'r':
      return Math.sqrt(x * x + y * y);
  }
}

/** A level's points: `n` of them, seeded by the dataset and a part name ("train" or "test"). */
export function points(data: Dataset, part: string, n: number): Point[] {
  const next = prng(hash32(`boundary/${data}/${part}`));
  const u = () => next() * 2 - 1;
  // a little noise, the same for everyone
  const jitter = (s: number) => (next() + next() + next() - 1.5) * s;
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const label = i % 2;
    let x = 0;
    let y = 0;
    if (data === 'camps') {
      // two clouds, south-west and north-east
      const c = label ? 0.45 : -0.45;
      x = c + jitter(0.35);
      y = c + jitter(0.35);
    } else if (data === 'ring') {
      // a disc inside a ring
      const a = next() * Math.PI * 2;
      const r = label ? 0.1 + next() * 0.3 : 0.62 + next() * 0.3;
      x = r * Math.cos(a);
      y = r * Math.sin(a);
    } else if (data === 'corners') {
      // opposite corners share a colour
      x = u();
      y = u();
      if (Math.abs(x) < 0.08) x += x < 0 ? -0.08 : 0.08;
      if (Math.abs(y) < 0.08) y += y < 0 ? -0.08 : 0.08;
      const want = label ? 1 : -1;
      if (Math.sign(x * y) !== want) y = -y;
    } else if (data === 'bands') {
      // a band across the middle between two outer bands, by height
      x = u();
      y = label ? jitter(0.25) : (next() < 0.5 ? -1 : 1) * (0.6 + next() * 0.38);
    } else {
      // two arms winding out from the centre
      const t = next();
      const a = t * Math.PI * 2.6 + (label ? Math.PI : 0);
      const r = 0.12 + t * 0.82;
      x = r * Math.cos(a) + jitter(0.05);
      y = r * Math.sin(a) + jitter(0.05);
    }
    out.push({ x: Math.max(-1, Math.min(1, x)), y: Math.max(-1, Math.min(1, y)), label });
  }
  return out;
}

export interface Net {
  settings: Settings;
  /** hidden weights [neuron][input], hidden biases, output weights, output bias; with no hidden
   *  neurons the output reads the features directly */
  w1: number[][];
  b1: number[];
  w2: number[];
  b2: number;
  /** gradient steps taken */
  steps: number;
}

/** A new network for these settings, its weights seeded by the settings themselves. */
export function newNet(settings: Settings, seed = 'boundary'): Net {
  const s = { ...settings, features: FEATURES.filter((f) => settings.features.includes(f)), neurons: Math.max(0, Math.min(MAX_NEURONS, Math.trunc(settings.neurons))) };
  const next = prng(hash32(`${seed}/${s.features.join(',')}/${s.neurons}/${s.activation}/${s.rate}`));
  const w = () => (next() * 2 - 1) * 0.5;
  const n = s.features.length;
  const w1 = Array.from({ length: s.neurons }, () => Array.from({ length: n }, w));
  const b1 = Array.from({ length: s.neurons }, () => 0);
  const w2 = Array.from({ length: s.neurons > 0 ? s.neurons : n }, w);
  return { settings: s, w1, b1, w2, b2: 0, steps: 0 };
}

const act = (a: Activation, z: number): number => (a === 'tanh' ? Math.tanh(z) : a === 'relu' ? Math.max(0, z) : 1 / (1 + Math.exp(-z)));
const dact = (a: Activation, z: number, h: number): number => (a === 'tanh' ? 1 - h * h : a === 'relu' ? (z > 0 ? 1 : 0) : h * (1 - h));
const sigmoid = (z: number): number => 1 / (1 + Math.exp(-Math.max(-40, Math.min(40, z))));

/** The network's answer at a point: the chance it is colour 1, with the hidden values. */
function forward(net: Net, x: number, y: number): { p: number; inp: number[]; z: number[]; h: number[] } {
  const inp = net.settings.features.map((f) => feature(f, x, y));
  const z = net.w1.map((row, j) => row.reduce((acc, wi, i) => acc + wi * inp[i]!, net.b1[j]!));
  const h = z.map((v) => act(net.settings.activation, v));
  const last = net.settings.neurons > 0 ? h : inp;
  const p = sigmoid(last.reduce((acc, v, j) => acc + v * net.w2[j]!, net.b2));
  return { p, inp, z, h };
}

export const predict = (net: Net, x: number, y: number): number => forward(net, x, y).p;

/** Cross-entropy loss over points (0 is perfect; 0.69 is a coin toss). */
export function loss(net: Net, pts: readonly Point[]): number {
  if (pts.length === 0) return 0;
  let sum = 0;
  for (const pt of pts) {
    const p = Math.min(1 - 1e-7, Math.max(1e-7, predict(net, pt.x, pt.y)));
    sum += pt.label ? -Math.log(p) : -Math.log(1 - p);
  }
  return sum / pts.length;
}

/** `steps` full-batch gradient steps; returns a new network. The features of every point are
 *  computed once, and the per-point values reuse a few buffers: a press of Train stays well under
 *  a frame's budget times a few on a phone. */
export function train(net0: Net, pts: readonly Point[], steps = STEPS): Net {
  const net: Net = { ...net0, w1: net0.w1.map((r) => [...r]), b1: [...net0.b1], w2: [...net0.w2] };
  const { activation, rate, neurons, features } = net.settings;
  const nIn = features.length;
  const nOut = net.w2.length;
  const m = pts.length || 1;
  const inputs = pts.map((pt) => features.map((f) => feature(f, pt.x, pt.y)));
  const z = new Float64Array(neurons);
  const h = new Float64Array(neurons);
  const gw1 = Array.from({ length: neurons }, () => new Float64Array(nIn));
  const gb1 = new Float64Array(neurons);
  const gw2 = new Float64Array(nOut);
  for (let s = 0; s < steps; s++) {
    for (const g of gw1) g.fill(0);
    gb1.fill(0);
    gw2.fill(0);
    let gb2 = 0;
    for (let k = 0; k < pts.length; k++) {
      const inp = inputs[k]!;
      let out = net.b2;
      if (neurons > 0) {
        for (let j = 0; j < neurons; j++) {
          const row = net.w1[j]!;
          let v = net.b1[j]!;
          for (let i = 0; i < nIn; i++) v += row[i]! * inp[i]!;
          z[j] = v;
          h[j] = act(activation, v);
          out += h[j]! * net.w2[j]!;
        }
      } else for (let i = 0; i < nIn; i++) out += inp[i]! * net.w2[i]!;
      const d = sigmoid(out) - pts[k]!.label; // dLoss/dz at the output
      gb2 += d;
      if (neurons > 0) {
        for (let j = 0; j < neurons; j++) {
          gw2[j]! += d * h[j]!;
          const dz = d * net.w2[j]! * dact(activation, z[j]!, h[j]!);
          gb1[j]! += dz;
          const g = gw1[j]!;
          for (let i = 0; i < nIn; i++) g[i]! += dz * inp[i]!;
        }
      } else for (let i = 0; i < nIn; i++) gw2[i]! += d * inp[i]!;
    }
    for (let j = 0; j < nOut; j++) net.w2[j]! -= (rate * gw2[j]!) / m;
    net.b2 -= (rate * gb2) / m;
    for (let j = 0; j < neurons; j++) {
      net.b1[j]! -= (rate * gb1[j]!) / m;
      const row = net.w1[j]!;
      const g = gw1[j]!;
      for (let i = 0; i < nIn; i++) row[i]! -= (rate * g[i]!) / m;
    }
  }
  net.steps += steps;
  return net;
}

/** The boundary as a grid of chances, `size` x `size` cells over the square, row 0 at the top. */
export function field(net: Net, size: number): number[][] {
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, col) => {
      const x = -1 + (2 * (col + 0.5)) / size;
      const y = 1 - (2 * (row + 0.5)) / size;
      return predict(net, x, y);
    }),
  );
}

export interface LevelSpec {
  id: string;
  data: Dataset;
  /** the most hidden neurons allowed */
  budget: number;
  /** the test loss to get under */
  target: number;
}

/** Points per level: what the network learns from, and what it is judged on. */
export const TRAIN_POINTS = 120;
export const TEST_POINTS = 80;
export const trainSet = (data: Dataset): Point[] => points(data, 'train', TRAIN_POINTS);
export const testSet = (data: Dataset): Point[] => points(data, 'test', TEST_POINTS);

/** The settings are within the level's rules: at least one feature, neurons within the budget. */
export const allowed = (lv: LevelSpec, s: Settings): boolean => s.features.length > 0 && s.neurons >= 0 && s.neurons <= lv.budget;

/** Points for clearing a level: 100, plus 20 for every neuron left in the budget. */
export const levelPoints = (lv: LevelSpec, neurons: number): number => 100 + 20 * Math.max(0, lv.budget - neurons);

/** Train from scratch for `rounds` presses of Train and report the losses. */
export function attempt(lv: LevelSpec, s: Settings, rounds = 1): { net: Net; train: number; test: number; cleared: boolean } {
  let net = newNet(s);
  const tr = trainSet(lv.data);
  for (let i = 0; i < rounds; i++) net = train(net, tr);
  const test = loss(net, testSet(lv.data));
  return { net, train: loss(net, tr), test, cleared: allowed(lv, s) && test < lv.target };
}
