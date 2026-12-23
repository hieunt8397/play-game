// (Kept under tools/: vitest collects only src/core, src/content, src/games and tools, and the layer rule bars core/ from importing scenes/.)
// The flying lion on the map (2026-11-30, spec-mua-lan): scenes/map-rides-view with Phaser stubbed (a fake scene whose
// images record where they are drawn, a fake tap router that keeps the targets) on the real map layout. Its tap area
// moves with it (and lags it by TAP_LAG_MS), its invitation ring and its zoom focus are moved by the same offset, and
// it holds still while Map is busy.
import { describe, expect, it, vi } from 'vitest';
import type { Scene } from 'phaser';

import { beachFrameName, BEACH_RIDE_IDS, MAP_RIDES, type BeachRideId } from '../../src/content/assets';
import { LAYOUTS } from '../../src/content/layouts';
import type { Point } from '../../src/content/layout-types';
import { pointInPolygon } from '../../src/core/input/polygon';
import type { RouterTarget, TapRouter } from '../../src/core/input/tap-router';
import { LION_FLIGHT } from '../../src/core/map-rides';
import { Tokens } from '../../src/core/tokens';
import { createMapRides, type MapRidesView, type RidesContext } from '../../src/scenes/map-rides-view';

vi.mock('phaser', () => ({}));

const TAP_LAG_MS = Tokens.Timing.fishHistoryKeepMs;
const STEP = 20;
const IDLE: RidesContext = { kartDriving: false, kartOnCrossing: false, busy: false };
const BUSY: RidesContext = { ...IDLE, busy: true };

/** A chainable stand-in for a Phaser image (every setter returns it; x / y / frame.name are kept). */
function fakeImage(x: number, y: number, frame: string): Record<string, unknown> {
  const img: Record<string, unknown> = { x, y, frame: { name: frame } };
  const chain = (fn?: (...a: unknown[]) => void) => (...a: unknown[]) => {
    fn?.(...a);
    return img;
  };
  Object.assign(img, {
    setOrigin: chain(),
    setScale: chain(),
    setDepth: chain(),
    setRotation: chain(),
    setVisible: chain(),
    setFrame: chain((f) => {
      (img.frame as { name: string }).name = String(f);
    }),
    setPosition: chain((px, py) => {
      img.x = px;
      img.y = py;
    }),
    destroy: () => undefined,
  });
  return img;
}

function setup(reduced = false) {
  const targets: RouterTarget[] = [];
  const router = {
    add: (t: RouterTarget) => {
      targets.push(t);
      return () => targets.splice(targets.indexOf(t), 1);
    },
  } as unknown as TapRouter;
  const images = new Map<string, ReturnType<typeof fakeImage>>();
  const scene = { add: { image: (x: number, y: number, _key: string, name: string) => {
    const image = fakeImage(x, y, name);
    images.set(name, image);
    return image;
  } }, tweens: { add: vi.fn() } } as unknown as Scene;
  const onTap = vi.fn();
  const view: MapRidesView | undefined = createMapRides(scene, { layout: LAYOUTS.map, atlasKey: 'map', hasFrame: () => true, router, reduced, onTap });
  if (!view) throw new Error('the map layout has no rail');
  // the router's rule: the enabled target with the highest z wins, the last registered at equal z
  const tap = (p: Point): void => {
    let best: RouterTarget | undefined;
    for (const t of targets) if (t.isEnabled() && t.contains(p) && (!best || (t.z ?? 0) >= (best.z ?? 0))) best = t;
    best?.onPress(p);
  };
  const tick = (ms: number, ctx: RidesContext = IDLE): void => {
    for (let t = 0; t < ms; t += STEP) view.tick(STEP, ctx);
  };
  const beachFrame = (id: BeachRideId) => (images.get(beachFrameName(id, 0))?.frame as { name: string } | undefined)?.name;
  return { view, onTap, tap, tick, beachFrame };
}

const ID = 'lion-dance' as const;
const anchor = LAYOUTS.map.anchors[MAP_RIDES.lion.sprite]!;
const hit = LAYOUTS.map.hits[MAP_RIDES.lion.sprite]!;

describe('the flying lion on the map (spec-mua-lan)', () => {
  it('its tap area moves with it, lags it by TAP_LAG_MS, and its invitation and focus move by the same offset', () => {
    const { view, onTap, tap, tick } = setup();
    tick(6000);
    const at = view.focus(ID)!;
    const dx = at.x - anchor.x;
    const dy = at.y - anchor.y;
    // it has drifted further than its own width: a tap area left at the rest spot could not contain this point
    expect(Math.abs(dx)).toBeGreaterThan(Math.max(...hit.map((p) => p.x)) - Math.min(...hit.map((p) => p.x)));
    tap({ x: anchor.x + dx, y: anchor.y + dy });
    expect(onTap).toHaveBeenLastCalledWith(ID);

    // the invitation ring's area and the zoom focus are the layout hit and the anchor moved by one offset
    const ring = view.inviteHit(ID)!;
    expect(ring).toHaveLength(hit.length);
    ring.forEach((p, i) => {
      expect(p.x).toBeCloseTo(hit[i]!.x + dx, 6);
      expect(p.y).toBeCloseTo(hit[i]!.y + dy, 6);
    });

    // where it was a moment ago still hits; once TAP_LAG_MS has passed, the place it left does not
    onTap.mockClear();
    tick(STEP * 3);
    tap(at);
    expect(onTap).toHaveBeenCalledWith(ID);
    onTap.mockClear();
    // fly on until its tap area has left `at`, then let TAP_LAG_MS pass (it keeps flying away)
    let flown = 0;
    while (pointInPolygon(at, view.inviteHit(ID)!) && flown < 20000) {
      tick(STEP);
      flown += STEP;
    }
    tick(TAP_LAG_MS + STEP);
    expect(pointInPolygon(at, view.inviteHit(ID)!)).toBe(false);
    tap(at);
    expect(onTap).not.toHaveBeenCalled();
    // the rest spot it left long ago does not hit either
    tap(anchor);
    expect(onTap).not.toHaveBeenCalled();
  });

  it('holds still while Map is busy (the bob goes on), and drifts on afterwards', () => {
    const { view, tick } = setup();
    tick(3000);
    tick(LION_FLIGHT.easeMs + 100, BUSY);
    const held = view.focus(ID)!;
    tick(4000, BUSY);
    const later = view.focus(ID)!;
    expect(later.x).toBeCloseTo(held.x, 6);
    expect(Math.abs(later.y - held.y)).toBeLessThanOrEqual(2 * LION_FLIGHT.bobPx);
    tick(3000);
    expect(Math.abs(view.focus(ID)!.x - held.x)).toBeGreaterThan(20);
  });
});

describe('beach rides on the map', () => {
  it.each(BEACH_RIDE_IDS)('routes a tap in the authored %s hull to that ride', (id) => {
    const { onTap, tap } = setup();
    const hull = LAYOUTS.map.hits[id]!;
    const point = {
      x: hull.reduce((sum, vertex) => sum + vertex.x, 0) / hull.length,
      y: hull.reduce((sum, vertex) => sum + vertex.y, 0) / hull.length,
    };
    expect(pointInPolygon(point, hull)).toBe(true);
    tap(point);
    expect(onTap).toHaveBeenCalledExactlyOnceWith(id);
  });

  it('animates both rides, leaves reduced-motion sprites still, and parks both at frame zero', () => {
    const moving = setup();
    const reduced = setup(true);
    const start = BEACH_RIDE_IDS.map((id) => beachFrameName(id, 0));
    expect(BEACH_RIDE_IDS.map(moving.beachFrame)).toEqual(start);
    moving.tick(1100);
    reduced.tick(1100);
    expect(BEACH_RIDE_IDS.map(moving.beachFrame)).toEqual(BEACH_RIDE_IDS.map((id) => beachFrameName(id, 1)));
    expect(BEACH_RIDE_IDS.map(reduced.beachFrame)).toEqual(start);
    moving.view.parkAll();
    expect(BEACH_RIDE_IDS.map(moving.beachFrame)).toEqual(start);
  });
});
