import { describe, expect, it } from 'vitest';
import { FIREWORK_COLOURS, fireworkSparks } from './firework';

describe('fireworkSparks (2026-11-30, spec-mua-lan)', () => {
  it('evenly around the point, 75–100 % of the radius out, sagging by `sag`, colours cycling', () => {
    const at = { x: 300, y: 200 };
    const s = fireworkSparks(at, 100, 20, 4, () => 0);
    expect(s).toHaveLength(4);
    expect(s[0]!.end.x).toBeCloseTo(300);
    expect(s[0]!.end.y).toBeCloseTo(200 - 75 + 20);
    expect(s[1]!.end.x).toBeCloseTo(375);
    expect(s[1]!.end.y).toBeCloseTo(220);
    expect(s.map((x) => x.colour)).toEqual(FIREWORK_COLOURS.slice(0, 4));
    const far = fireworkSparks(at, 100, 0, 8, () => 0.999);
    for (const p of far) expect(Math.hypot(p.end.x - at.x, p.end.y - at.y)).toBeLessThanOrEqual(100);
  });
});
