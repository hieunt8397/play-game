// spec-mua-lan: validateLionDance on the real layout and atlas, and its failures.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ScreenLayout } from '../../src/content/layout-types.ts';
import { INSTRUMENT_IDS, LANTERN_IDS, LION_DANCE_SCREEN, LION_HIT, PEACH_HIT, instrumentFrame } from '../../src/content/games/lion-dance.ts';
import { atlasFrames, lionDanceLimits, validateLionDance, type AtlasJsonLike } from './rules.ts';

const APP = join(import.meta.dirname, '..', '..');
const real = (): ScreenLayout => JSON.parse(readFileSync(join(APP, 'src', 'content', 'generated', 'lion-dance.layout.json'), 'utf8')) as ScreenLayout;
const realAtlas = (): AtlasJsonLike => atlasFrames(JSON.parse(readFileSync(join(APP, 'public', 'assets', 'atlases', 'lion-dance.json'), 'utf8')));
const limits = () => lionDanceLimits(LION_DANCE_SCREEN, INSTRUMENT_IDS, LANTERN_IDS, LION_HIT, PEACH_HIT);
const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];

describe('validateLionDance (spec-mua-lan)', () => {
  it('the real layout and atlas pass', () => {
    expect(validateLionDance(real(), limits(), realAtlas())).toEqual([]);
  });

  it('a missing id, a thin instrument, two instruments too close, a hull off the rect or in a Hud zone fail naming the id', () => {
    const l = real();
    const { peach: _peach, ...noPeach } = l.hits;
    expect(validateLionDance({ ...l, hits: noPeach }, limits()).some((m) => m.startsWith(`hit "${PEACH_HIT}": missing`))).toBe(true);
    const { drum: _drum, ...noDrum } = l.hits;
    expect(validateLionDance({ ...l, hits: noDrum }, limits()).some((m) => m.includes('"drum"'))).toBe(true);
    expect(validateLionDance({ ...l, hits: { ...l.hits, drum: box(60, 450, 100, 200) } }, limits())).toContain('hit "drum": 100 px wide (min 120)');
    expect(validateLionDance({ ...l, hits: { ...l.hits, drum: box(300, 600, 130, 80), cymbals: box(460, 600, 130, 80) } }, limits()).some((m) => m.startsWith('hits "drum" and "cymbals"'))).toBe(true);
    expect(validateLionDance({ ...l, hits: { ...l.hits, gong: box(880, 500, 140, 150) } }, limits()).some((m) => m.startsWith('hit "gong"') && m.includes('leaves the interactive rect'))).toBe(true);
    expect(validateLionDance({ ...l, hits: { ...l.hits, [LANTERN_IDS[7]!]: box(900, 120, 90, 90) } }, limits()).some((m) => m.startsWith(`hit "${LANTERN_IDS[7]}": reaches into the Home/Speaker`))).toBe(true);
  });

  it('an instrument or the peach tree touching the standing lion fails', () => {
    const l = real();
    const lion = l.hits[LION_HIT]!;
    const c = lion.reduce((m, p) => ({ x: m.x + p.x / lion.length, y: m.y + p.y / lion.length }), { x: 0, y: 0 });
    expect(validateLionDance({ ...l, hits: { ...l.hits, cymbals: box(c.x - 75, c.y + 20, 150, 120) } }, limits()).some((m) => m.startsWith(`hits "cymbals" and "${LION_HIT}"`))).toBe(true);
    expect(validateLionDance({ ...l, hits: { ...l.hits, [PEACH_HIT]: box(c.x - 75, c.y - 60, 150, 120) } }, limits()).some((m) => m.startsWith(`hits "${PEACH_HIT}" and "${LION_HIT}"`))).toBe(true);
  });

  it('a lantern near the standing lion or on an instrument fails (spec-mua-lan-dep)', () => {
    const l = real();
    const lion = l.hits[LION_HIT]!;
    const top = lion.reduce((m, p) => (p.y < m.y ? p : m));
    const near = LANTERN_IDS[4]!;
    expect(validateLionDance({ ...l, hits: { ...l.hits, [near]: box(top.x - 50, top.y - 110, 100, 100) } }, limits()).some((m) => m.startsWith(`hits "${near}" and "${LION_HIT}"`))).toBe(true);
    const drum = l.hits.drum!;
    expect(validateLionDance({ ...l, hits: { ...l.hits, [near]: drum } }, limits()).some((m) => m.startsWith(`hits "${near}" and "drum"`))).toBe(true);
  });

  it('a missing frame or a small instrument fails naming the frame', () => {
    const l = real();
    const atlas = realAtlas() as Required<AtlasJsonLike>;
    const f = instrumentFrame('gong', 'idle');
    const without = { frames: Object.fromEntries(Object.entries(atlas.frames).filter(([k]) => k !== f)) } as AtlasJsonLike;
    expect(validateLionDance(l, limits(), without)).toContain(`atlas "lion-dance": frame "${f}" is missing`);
    const small = { frames: { ...atlas.frames, [f]: { ...atlas.frames[f]!, spriteSourceSize: { x: 1600, y: 1000, w: 200, h: 200 } } } } as AtlasJsonLike;
    expect(validateLionDance(l, limits(), small).some((m) => m.startsWith(`frame "${f}": longest side 100`))).toBe(true);
  });
});
