// Boundary (core/boundary.ts; DESIGN.md, The arcade): a tiny network, pure and seeded; the levels in
// content/arcade.yaml can be cleared within their budgets, and the lesson holds: on the shaped
// levels, plain x and y with the whole budget do not reach the target the right feature reaches.

import { describe, expect, it } from 'vitest';
import { type BoundaryGameSpec } from '../../src/content/types';
import { allowed, attempt, feature, field, levelPoints, loss, newNet, points, predict, train, trainSet } from '../../src/core/boundary';
import { content } from '../helpers';

const game = () => content().arcade.games.find((g) => g.id === 'boundary') as BoundaryGameSpec;
const level = (id: string) => game().levels.find((l) => l.id === id)!;

describe('the network', () => {
  it('is seeded: the same points and the same settings give the same weights and loss', () => {
    expect(points('ring', 'train', 10)).toEqual(points('ring', 'train', 10));
    expect(points('ring', 'train', 10)).not.toEqual(points('ring', 'test', 10));
    const s = { features: ['x', 'y'] as const, neurons: 2, activation: 'tanh' as const, rate: 0.3 };
    const a = train(newNet({ ...s, features: [...s.features] }), trainSet('camps'), 50);
    const b = train(newNet({ ...s, features: [...s.features] }), trainSet('camps'), 50);
    expect(a).toEqual(b);
    expect(a.steps).toBe(50);
  });
  it('learns: training lowers the loss, and the field gives chances between 0 and 1', () => {
    const net = newNet({ features: ['x', 'y'], neurons: 0, activation: 'tanh', rate: 1 });
    const before = loss(net, trainSet('camps'));
    const after = loss(train(net, trainSet('camps')), trainSet('camps'));
    expect(after).toBeLessThan(before);
    const f = field(train(net, trainSet('camps')), 8);
    expect(f).toHaveLength(8);
    expect(f.flat().every((p) => p > 0 && p < 1)).toBe(true);
    // camps: south-west is colour 0, north-east colour 1
    const trained = train(net, trainSet('camps'));
    expect(predict(trained, -0.8, -0.8)).toBeLessThan(0.5);
    expect(predict(trained, 0.8, 0.8)).toBeGreaterThan(0.5);
  });
  it('reads its features and keeps neurons within the budget', () => {
    expect(feature('xy', 0.5, -0.5)).toBe(-0.25);
    expect(feature('r', 0.6, 0.8)).toBeCloseTo(1);
    expect(allowed(level('ring'), { features: [], neurons: 0, activation: 'tanh', rate: 1 })).toBe(false);
    expect(allowed(level('ring'), { features: ['r'], neurons: 3, activation: 'tanh', rate: 1 })).toBe(false);
    expect(levelPoints(level('ring'), 0)).toBe(140);
    expect(levelPoints(level('ring'), 2)).toBe(100);
  });
});

describe('the levels in content/arcade.yaml', () => {
  it('five levels, each cleared by its reference within the budget', () => {
    expect(game().levels.map((l) => l.data)).toEqual(['camps', 'ring', 'corners', 'bands', 'spiral']);
    for (const lv of game().levels) expect(attempt(lv, lv.reference, lv.reference.presses).cleared, lv.id).toBe(true);
  });
  it('the right feature beats a bigger network: plain x and y with the whole budget miss the target', () => {
    for (const id of ['ring', 'corners', 'bands']) {
      const lv = level(id);
      for (const activation of ['tanh', 'relu', 'sigmoid'] as const) {
        for (const rate of [0.1, 0.3, 1]) {
          const r = attempt(lv, { features: ['x', 'y'], neurons: lv.budget, activation, rate }, 2);
          expect(r.cleared, `${id} ${activation} ${rate}: ${r.test}`).toBe(false);
        }
      }
    }
    // on the spiral, a feature or two saves presses: x and y alone need many more than the reference's three
    expect(attempt(level('spiral'), { features: ['x', 'y'], neurons: 8, activation: 'tanh', rate: 1 }, 3).cleared).toBe(false);
  });
});
