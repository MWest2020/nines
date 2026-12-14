// Types for build-maps.mjs, for the tests that build a map (tests/world/lane.test.ts).
export function juniorVillage(options?: { withLane?: boolean; withRoad?: boolean }): unknown;
export function toTiled(m: unknown): unknown;
export function serialize(map: unknown): string;
export const MAPS: Record<string, () => unknown>;
