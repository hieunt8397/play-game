// validateMapRides' flying-lion rule (2026-11-30, spec-mua-lan) on the real map layout: it passes as built, and moving
// the lion's hit so that its flight leaves the screen, reaches a Home/Speaker keep-out zone, or overlaps a station at
// its rest spot each fails with its own message.
import { describe, expect, it } from 'vitest';
import type { Point, ScreenLayout } from '../../src/content/layout-types.ts';
import { STATIONS } from '../../src/content/stations.ts';
import { mapRidesLimits, validateMapRides } from './rules.ts';
import map from '../../src/content/generated/map.layout.json' with { type: 'json' };

const LAYOUT = map as unknown as ScreenLayout;
const LIMITS = mapRidesLimits(STATIONS.map((s) => s.id));
const ID = 'lion-dance';

/** The map layout with the lion's hit moved by (dx, dy) (its anchor stays). */
function withLionHit(dx: number, dy: number): ScreenLayout {
  const hit = LAYOUT.hits[ID]!;
  return { ...LAYOUT, hits: { ...LAYOUT.hits, [ID]: hit.map((p: Point) => ({ x: p.x + dx, y: p.y + dy })) } };
}

describe('validateMapRides › the flying lion (spec-mua-lan)', () => {
  it('the built map passes', () => {
    expect(validateMapRides(LAYOUT, LIMITS)).toEqual([]);
  });

  it('a flight that leaves the screen at the widest aspect fails', () => {
    const problems = validateMapRides(withLionHit(0, -40), LIMITS);
    expect(problems.some((p) => /^hit "lion-dance": its flight leaves the screen at the widest aspect with its middle at x \d+/.test(p))).toBe(true);
  });

  it('a flight that reaches a Home/Speaker keep-out zone fails', () => {
    const problems = validateMapRides(withLionHit(70, 0), LIMITS);
    expect(problems.some((p) => /^hit "lion-dance": its flight reaches into a Home\/Speaker keep-out zone with its middle at x \d+/.test(p))).toBe(true);
  });

  it('a lion that overlaps a station at its rest spot fails', () => {
    const problems = validateMapRides(withLionHit(0, 40), LIMITS);
    expect(problems).toContain('hit "lion-dance": overlaps hit "touch-talk" at its rest spot');
  });
});

describe('validateMapRides › the beach rides', () => {
  it('rejects a narrow digger hull and a truck hull that intrudes on Ga tàu', () => {
    const digger = LAYOUT.anchors.digger!;
    const hits = {
      ...LAYOUT.hits,
      digger: LAYOUT.hits.digger!.map((point) => ({ ...point, x: (point.x + digger.x) / 2 })),
      'fire-truck': LAYOUT.hits['fire-truck']!.map((point) => ({ ...point, x: point.x - 40 })),
    };
    const problems = validateMapRides({ ...LAYOUT, hits }, LIMITS);
    expect(problems).toContain(`hit "digger": minimum width 74.0 px is under ${LIMITS.targetMin}`);
    expect(problems).toContain('hit "fire-truck": overlaps hit "ga-tau"');
  });
});
