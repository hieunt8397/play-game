// A soft firework burst (2026-11-30, spec-mua-lan; after core/ui/sparkle): `count` round sparks in warm festive
// colours fly out from a point, sag a little as they fall and fade. Never a flash: nothing lights the screen, a spark
// fades in from 0.4 alpha, and one burst is one motion (≤ 1 per tap). Under reduced motion the sparks appear at their
// final spots and only fade. Scene-clock tweens; every spark destroys itself. `fireworkSparks` is the pure part (tested).
import type { Scene } from 'phaser';
import type { Point } from '../../content/layout-types';

/** The burst's colours (gold, peach-pink, warm red, cream, mint): Tết warm, never a harsh white flash. */
export const FIREWORK_COLOURS: readonly number[] = [0xffd23f, 0xff9ec4, 0xff7a6b, 0xfff1b8, 0x9ff0c8];

export interface FireworkOptions {
  /** How far (design px) the sparks fly. */
  readonly radius: number;
  /** How far (design px) the sparks sag by their end (gravity). */
  readonly sag: number;
  readonly durationMs: number;
  readonly depth: number;
  readonly reduced: boolean;
  /** Number of sparks (default 14). */
  readonly count?: number;
  /** Each spark's radius (design px, default 6). */
  readonly size?: number;
  /** Picks the colour set offset and the small per-spark jitter (default Math.random). */
  readonly rng?: () => number;
}

export interface Spark {
  readonly end: Point;
  readonly colour: number;
}

/**
 * `count` sparks evenly around `at` (the first straight up, then clockwise; screen y down), each `radius` × (0.75 … 1)
 * from it and `sag` lower; colours cycle FIREWORK_COLOURS from `shift`.
 */
export function fireworkSparks(at: Point, radius: number, sag: number, count: number, rng: () => number): Spark[] {
  const shift = Math.floor(rng() * FIREWORK_COLOURS.length);
  return Array.from({ length: count }, (_, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / count;
    const r = radius * (0.75 + 0.25 * rng());
    return {
      end: { x: at.x + Math.cos(a) * r, y: at.y + Math.sin(a) * r + sag },
      colour: FIREWORK_COLOURS[(i + shift) % FIREWORK_COLOURS.length]!,
    };
  });
}

/** Plays one burst at `at` (design px). */
export function firework(scene: Scene, at: Point, opts: FireworkOptions): void {
  const count = opts.count ?? 14;
  const size = opts.size ?? 6;
  const rng = opts.rng ?? Math.random;
  for (const s of fireworkSparks(at, opts.radius, opts.reduced ? 0 : opts.sag, count, rng)) {
    const start = opts.reduced ? s.end : { x: at.x + (s.end.x - at.x) * 0.1, y: at.y + (s.end.y - at.y) * 0.1 };
    const spark = scene.add.circle(start.x, start.y, size, s.colour).setDepth(opts.depth).setAlpha(0.4).setScale(opts.reduced ? 1 : 0.5);
    // Up to full in the first third, then a slow fade: no pop of light.
    scene.tweens.add({ targets: spark, alpha: 1, duration: opts.durationMs / 3, ease: 'Sine.easeOut' });
    scene.tweens.add({
      targets: spark,
      x: s.end.x,
      y: s.end.y,
      scale: 1,
      duration: opts.durationMs,
      ease: 'Quad.easeOut',
    });
    scene.tweens.add({
      targets: spark,
      alpha: 0,
      delay: opts.durationMs / 3,
      duration: (opts.durationMs * 2) / 3,
      ease: 'Quad.easeIn',
      onComplete: () => spark.destroy(),
    });
  }
}
