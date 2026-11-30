// Múa lân đón Tết (2026-11-30, spec-mua-lan): synthesises the lion-dance game's own sounds with ffmpeg (our own
// recipes, no recordings), like make-band.ts / make-rocket.ts. `npm run audio:placeholders` writes them with every other
// synthesised file (make-placeholders › buildArgs asks `lionArgs` too); `node tools/audio/make-lion-dance.ts` writes only
// these. Output: mono AAC 44.1 kHz 64 kb/s `.m4a` at public/<AUDIO_CATALOG[id].path> (`sfx.lion-dance.<name>`).
//
// Each ≤ 0.8 s, a 50 ms fade-in (cubic, or quadratic for the hits so they keep some punch — the first 10 ms stay
// ≥ 20 dB under the peak either way), a fade-out, two 150 Hz highpasses, peak ≈ −19 dBFS (below the −16 LUFS voice);
// every id is catalog `creature: true`, so `npm run audio:check` measures each one. Calm: no deep boom, no bang,
// nothing harsh — every bright layer is lowpassed (7.5–9 kHz):
//   - drum: trống lân "tùng" — a round pitched membrane (220 Hz, gliding down from 290 Hz in 30 ms) with two soft body
//     modes and a breath of skin noise, 0.6 s;
//   - drum-rim: "cắc" — a wooden rim click, two hollow wood partials and a tiny noise tick, 0.25 s;
//   - gong: chiêng — a small soft gong, a pitched boss (330 Hz) beating with a close partner (shimmer) and three
//     inharmonic overtones, ringing out, 0.8 s;
//   - cymbals: chũm chọe — a bright "chẹp": band-passed noise around 4.2 kHz and four shimmering metal partials,
//     lowpassed at 7.5 kHz, 0.5 s;
//   - firework: a soft "bụp" (a low band of noise and a dropping hum) then a sparkle tail of six twinkly pings, 0.8 s —
//     never a bang or a string of crackers;
//   - sparkle: four glittery notes up the C-major pentatonic (G6 C7 E7 G7), each a detuned pair, 0.7 s;
//   - chomp: the lion's wooden jaw "cạch-cạch" — two hollow clacks (the second softer) with a little pitched pop, 0.35 s;
//   - yawn-whoosh: an airy whoosh — a low band of noise handing over to a higher one under a slow swell, 0.8 s.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUDIO_CATALOG, type AudioId } from '../../src/content/audio-catalog.ts';
import { FFMPEG, resolveBinary } from '../shared/binaries.ts';

const ENCODE = ['-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '64k'];
const RATE = 44100;
export const FADE_IN_S = 0.05;
export const SFX_MAX_S = 0.8;
/** Nothing below 150 Hz: two 2-pole highpasses (the lowest partial is the drum's 220 Hz). */
export const HIGHPASS = 'highpass=f=150,highpass=f=150';

const r = (x: number): string => Number(x.toFixed(4)).toString();

export interface Layer {
  /** The aevalsrc expression (t in seconds; `random(0)` is white noise). */
  readonly expr: string;
  /** Filters on this layer before the mix (a band for the noise layers). */
  readonly pre?: string;
}

export interface LionSound {
  readonly seconds: number;
  readonly fadeOut: number;
  /** afade curve of the 50 ms fade-in: `cub` (default) or `qua` for the hits. */
  readonly fadeCurve?: 'cub' | 'qua';
  /** Gain after synthesis (dB), tuned so every sound peaks ≈ −19 dBFS. */
  readonly gainDb: number;
  readonly layers: readonly Layer[];
}

const NOISE = '(2*random(0)-1)';
/** A decaying sine `hz` from `a` with a 4 ms quadratic attack (no click) and decay rate `k`. */
const ping = (hz: number, a: number, k: number, amp: number): string =>
  `${r(amp)}*gte(t,${r(a)})*pow(min(1,(t-${r(a)})/0.004),2)*exp(-${r(k)}*(t-${r(a)}))*sin(2*PI*${r(hz)}*(t-${r(a)}))`;

/** The sound names (catalog id = `sfx.lion-dance.<name>`). */
export const LION_SOUNDS = ['drum', 'drum-rim', 'gong', 'cymbals', 'firework', 'sparkle', 'chomp', 'yawn-whoosh'] as const;
export type LionSoundName = (typeof LION_SOUNDS)[number];

export const SOUNDS: Readonly<Record<LionSoundName, LionSound>> = {
  // Membrane at 220 Hz (phase of f·(1 + 0.32·e^(−t/0.03)): "tùng" settles from ~290 Hz), body modes 1.5× and 2×
  // dying faster, a 1.5 kHz breath of skin noise for the stick.
  drum: {
    seconds: 0.6,
    fadeOut: 0.18,
    fadeCurve: 'qua',
    gainDb: 5.9,
    layers: [
      {
        expr: (() => {
          const ph = `2*PI*220*(t+0.0096*(1-exp(-t/0.03)))`;
          return `0.1*exp(-6.5*t)*(0.8*sin(${ph})+0.14*exp(-6*t)*sin(1.5*(${ph}))+0.1*exp(-9*t)*sin(2*(${ph})))`;
        })(),
      },
      { expr: `0.05*exp(-35*t)*${NOISE}`, pre: 'bandpass=f=1500:width_type=o:w=1.5' },
    ],
  },
  // A wood click: hollow partials at 1.25 and 1.93 kHz dying fast, a short 3 kHz noise tick.
  'drum-rim': {
    seconds: 0.25,
    fadeOut: 0.08,
    fadeCurve: 'qua',
    gainDb: 13.2,
    layers: [
      { expr: `0.1*exp(-26*t)*(0.75*sin(2*PI*1250*t)+0.3*exp(-12*t)*sin(2*PI*1930*t))` },
      { expr: `0.05*exp(-45*t)*${NOISE}`, pre: 'bandpass=f=3000:width_type=o:w=1,lowpass=f=8000' },
    ],
  },
  // A small chiêng: the boss at 330 Hz beating against 333.5 Hz (3.5 Hz shimmer), overtones ×2.03, ×2.76, ×3.95
  // and a faint ×5.9 / ×8.1 shimmer (slowly wobbling) dying faster; a soft mallet (cubic fade-in).
  gong: {
    seconds: 0.8,
    fadeOut: 0.25,
    gainDb: 5.3,
    layers: [
      {
        expr: `0.1*exp(-2.8*t)*(0.42*sin(2*PI*330*t)+0.3*sin(2*PI*333.5*t)+0.14*exp(-3*t)*sin(2*PI*670*t)+0.08*exp(-5*t)*sin(2*PI*911*t)+0.05*exp(-7*t)*sin(2*PI*1304*t)*(0.7+0.3*sin(2*PI*5*t))+0.025*exp(-6*t)*(sin(2*PI*1947*t)+0.6*sin(2*PI*2673*t))*(0.6+0.4*sin(2*PI*4.2*t)))`,
      },
    ],
  },
  // A bright "chẹp": noise around 4.2 kHz (a quick chick then a short wash) and four metal partials, lowpassed at
  // 7.5 kHz so it shines without hiss.
  cymbals: {
    seconds: 0.5,
    fadeOut: 0.18,
    fadeCurve: 'qua',
    gainDb: 4.3,
    layers: [
      { expr: `0.12*(0.6*exp(-30*t)+0.4*exp(-7*t))*${NOISE}`, pre: 'bandpass=f=4200:width_type=o:w=1.2,lowpass=f=7500,lowpass=f=7500' },
      {
        expr: `0.03*exp(-8*t)*(sin(2*PI*3120*t)+0.8*sin(2*PI*4370*t+2*sin(2*PI*6*t))+0.6*sin(2*PI*5230*t)+0.4*sin(2*PI*6410*t))`,
        pre: 'lowpass=f=7500',
      },
    ],
  },
  // "Bụp": a 600 Hz band of noise and a hum dropping 360 → 240 Hz, both gone in ~0.15 s; then six twinkly pings
  // (pentatonic-ish, 2.1–4.2 kHz) scattered over 0.12–0.6 s, each dying in ~0.1 s.
  firework: {
    seconds: 0.8,
    fadeOut: 0.2,
    gainDb: 9.2,
    layers: [
      { expr: `0.22*exp(-22*t)*${NOISE}`, pre: 'bandpass=f=600:width_type=o:w=1.2' },
      { expr: `0.07*exp(-18*t)*sin(2*PI*(240*t+3.6*(1-exp(-t/0.03))))` },
      {
        expr: [
          ping(2637, 0.12, 22, 0.03),
          ping(3136, 0.2, 24, 0.026),
          ping(2093, 0.27, 20, 0.026),
          ping(3520, 0.36, 26, 0.022),
          ping(2794, 0.45, 24, 0.02),
          ping(4186, 0.55, 30, 0.016),
        ].join('+'),
        pre: 'lowpass=f=9000',
      },
    ],
  },
  // Four glittery notes going up (G6 C7 E7 G7), 0.1 s apart, each a pair 4 Hz apart (a gentle shimmer).
  sparkle: {
    seconds: 0.7,
    fadeOut: 0.18,
    gainDb: 6.0,
    layers: [
      {
        expr: [1568, 2093, 2637, 3136]
          .map((hz, i) => `${ping(hz, i * 0.1, 9, 0.025)}+${ping(hz + 4, i * 0.1, 9, 0.02)}`)
          .join('+'),
      },
    ],
  },
  // The lion's wooden jaw: two hollow clacks (880 + 1420 Hz) at 0 and 0.13 s, the second softer, each with a
  // little pop dropping 620 → 420 Hz (the cute part).
  chomp: {
    seconds: 0.35,
    fadeOut: 0.08,
    fadeCurve: 'qua',
    gainDb: 3.6,
    layers: [
      {
        expr: [
          ping(880, 0, 28, 0.07),
          ping(1420, 0, 40, 0.035),
          `0.04*exp(-25*t)*sin(2*PI*(420*t+6*(1-exp(-t/0.03))))`,
          ping(880, 0.13, 30, 0.05),
          ping(1420, 0.13, 42, 0.025),
          `0.03*gte(t,0.13)*pow(min(1,(t-0.13)/0.004),2)*exp(-25*(t-0.13))*sin(2*PI*(420*(t-0.13)+6*(1-exp(-(t-0.13)/0.03))))`,
        ].join('+'),
      },
    ],
  },
  // An airy whoosh: a 500 Hz band of noise fading out as a 1.3 kHz band fades in, under a slow sin² swell
  // (peak at 0.4 s), so the air "lifts" like a stretch.
  'yawn-whoosh': {
    seconds: 0.8,
    fadeOut: 0.22,
    gainDb: 2.0,
    layers: [
      { expr: `0.3*pow(sin(PI*t/0.8),2)*(1-t/0.8)*${NOISE}`, pre: 'bandpass=f=500:width_type=o:w=1.4,lowpass=f=3000' },
      { expr: `0.22*pow(sin(PI*t/0.8),2)*(t/0.8)*${NOISE}`, pre: 'bandpass=f=1300:width_type=o:w=1.4,lowpass=f=4000' },
    ],
  },
};

/** The `-af` tail shared by every sound (after the layers are mixed). */
export function soundFilter(s: LionSound): string {
  return [
    `afade=t=in:st=0:d=${FADE_IN_S}:curve=${s.fadeCurve ?? 'cub'}`,
    `afade=t=out:st=${r(s.seconds - s.fadeOut)}:d=${r(s.fadeOut)}`,
    HIGHPASS,
    `volume=${s.gainDb}dB`,
  ].join(',');
}

/** The catalog id of a sound. */
export const lionSfxId = (name: LionSoundName): string => `sfx.lion-dance.${name}`;

/** Every lion-dance id, in LION_SOUNDS order. */
export function lionIds(): string[] {
  return LION_SOUNDS.map(lionSfxId);
}

/** ffmpeg arguments that write `id` (a `sfx.lion-dance.<name>` catalog id) to `outFile`; undefined for any other id. */
export function lionArgs(id: string, outFile: string): string[] | undefined {
  const name = LION_SOUNDS.find((n) => lionSfxId(n) === id);
  if (!name) return undefined;
  const s = SOUNDS[name];
  const inputs = s.layers.flatMap((l) => ['-f', 'lavfi', '-i', `aevalsrc='${l.expr}':s=${RATE}:d=${s.seconds}`]);
  const pres = s.layers.map((l, i) => `[${i}]${l.pre ?? 'anull'}[l${i}]`).join(';');
  const mix = s.layers.length > 1 ? `${s.layers.map((_, i) => `[l${i}]`).join('')}amix=inputs=${s.layers.length}:normalize=0,` : `[l0]`;
  const graph = `${pres};${mix}${soundFilter(s)}`;
  return ['-hide_banner', '-y', ...inputs, '-filter_complex', graph, ...ENCODE, outFile];
}

function main(): void {
  const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let ffmpeg: string;
  try {
    ffmpeg = resolveBinary(FFMPEG, process.env);
  } catch (e) {
    console.error(`make-lion-dance: ${(e as Error).message}`);
    process.exit(1);
  }
  for (const id of lionIds()) {
    const entry = AUDIO_CATALOG[id as AudioId];
    if (!entry) {
      console.error(`make-lion-dance: "${id}" is not in the audio catalog`);
      process.exit(1);
    }
    const out = resolve(appRoot, 'public', entry.path);
    mkdirSync(dirname(out), { recursive: true });
    const res = spawnSync(ffmpeg, lionArgs(id, out)!, { encoding: 'utf8' });
    if (res.status !== 0 || !existsSync(out)) {
      console.error(`make-lion-dance: ffmpeg failed for ${id}
${res.stderr}`);
      process.exit(1);
    }
    console.log(`make-lion-dance: wrote public/${entry.path}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
