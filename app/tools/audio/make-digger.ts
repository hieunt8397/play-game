// Máy xúc (2026-12-23, spec-may-xuc): synthesises the digger game's own sounds with ffmpeg (our own
// recipes, no recordings), like make-lion-dance.ts. `npm run audio:placeholders` writes them with every other
// synthesised file; `node tools/audio/make-digger.ts` writes only these. Output: mono AAC 44.1 kHz 64 kb/s
// `.m4a` at public/<AUDIO_CATALOG[id].path> (`sfx.digger.<name>`).
//
// Each ≤ 0.8 s, a 50 ms fade-in, a fade-out, two 150 Hz highpasses, peak ≈ −19 dBFS; every id is
// catalog `creature: true`, so `npm run audio:check` measures each one. Calm and round: a soft toy engine,
// a two-note honk, a dirt puff, a river plop, tumbling clumps and a stone clack.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUDIO_CATALOG, type AudioId } from '../../src/content/audio-catalog.ts';
import { FFMPEG, resolveBinary } from '../shared/binaries.ts';
import { soundFilter, type LionSound } from './make-lion-dance.ts';

const ENCODE = ['-ac', '1', '-ar', '44100', '-c:a', 'aac', '-b:a', '64k'];
const NOISE = '(if(eq(n,0),st(0,123456)*0,0)+2*random(0)-1)';
const ping = (hz: number, start: number, decay: number, amp: number): string =>
  `${amp}*gte(t,${start})*pow(min(1,(t-${start})/0.01),2)*exp(-${decay}*(t-${start}))*sin(2*PI*${hz}*(t-${start}))`;
const ENGINE_PHASE = '2*PI*(190*t+25*(0.45*(1-exp(-t/0.45))-0.0679245*(1-exp(-t/0.0679245))))';
const ENGINE_PULSE = '(0.18+0.82*pow((1+cos(2*PI*20*t))/2,2))';
const horn = (hz: number, start: number, end: number): string =>
  `gte(t,${start})*lt(t,${end})*min(1,max(0,(t-${start})/0.025))*min(1,max(0,(${end}-t)/0.035))*(sin(2*PI*${hz}*(t-${start}))+0.32*sin(2*PI*${hz * 2}*(t-${start}))+0.15*sin(2*PI*${hz * 3}*(t-${start}))+0.08*sin(2*PI*${hz * 4}*(t-${start})))`;

export const DIGGER_SOUNDS = ['engine', 'honk', 'tap', 'splash', 'rumble', 'clack'] as const;
export type DiggerSoundName = (typeof DIGGER_SOUNDS)[number];
export const SOUNDS: Readonly<Record<DiggerSoundName, LionSound>> = {
  engine: {
    seconds: 0.7, fadeOut: 0.2, gainDb: -3,
    layers: [
      { expr: `0.1*${ENGINE_PULSE}*(exp(-0.5*t)*sin(${ENGINE_PHASE})+0.48*exp(-1.2*t)*sin(2*(${ENGINE_PHASE}))+0.3*exp(-1.8*t)*sin(3*(${ENGINE_PHASE}))+0.2*exp(-2.4*t)*sin(4*(${ENGINE_PHASE}))+0.12*exp(-3*t)*sin(5*(${ENGINE_PHASE}))+0.07*exp(-3.6*t)*sin(6*(${ENGINE_PHASE})))` },
      { expr: `0.06*${ENGINE_PULSE}*exp(-1*t)*${NOISE}`, pre: 'highpass=f=250,lowpass=f=1200' },
    ],
  },
  honk: {
    seconds: 0.55, fadeOut: 0.1, gainDb: -2.8,
    layers: [{ expr: `0.1*(${horn(520, 0, 0.23)}+${horn(660, 0.28, 0.55)})` }],
  },
  tap: {
    seconds: 0.3, fadeOut: 0.12, fadeCurve: 'qua', gainDb: 4.1,
    layers: [
      { expr: `0.32*exp(-11*t)*${NOISE}`, pre: 'bandpass=f=700:width_type=o:w=1.4,lowpass=f=3000' },
      { expr: '0.05*exp(-11*t)*sin(2*PI*(380*t+3*(1-exp(-t/0.04))))' },
    ],
  },
  splash: {
    seconds: 0.42, fadeOut: 0.15, gainDb: 0.2,
    layers: [
      { expr: '0.12*exp(-8*t)*sin(2*PI*(440*t+6*(1-exp(-t/0.035))))' },
      { expr: `0.15*exp(-8*t)*${NOISE}`, pre: 'bandpass=f=1700:width_type=o:w=1.2,lowpass=f=4000' },
      { expr: ping(780, 0.13, 18, 0.025) },
    ],
  },
  rumble: {
    seconds: 0.72, fadeOut: 0.2, gainDb: 1.8,
    layers: [
      { expr: `0.32*pow(sin(PI*t/0.72),2)*(0.6+0.4*sin(2*PI*8*t)*sin(2*PI*8*t))*${NOISE}`, pre: 'bandpass=f=550:width_type=o:w=1.4,lowpass=f=2200' },
      { expr: [ping(420, 0.06, 24, 0.04), ping(510, 0.1, 27, 0.037), ping(330, 0.14, 23, 0.04), ping(570, 0.18, 26, 0.035), ping(380, 0.225, 22, 0.034), ping(470, 0.265, 27, 0.032), ping(285, 0.31, 23, 0.03), ping(540, 0.37, 25, 0.027), ping(360, 0.44, 22, 0.023), ping(490, 0.53, 25, 0.02)].join('+') },
    ],
  },
  clack: {
    seconds: 0.32, fadeOut: 0.12, fadeCurve: 'qua', gainDb: -0.4,
    layers: [
      { expr: `${ping(650, 0.03, 16, 0.12)}+${ping(1050, 0.03, 24, 0.04)}` },
      { expr: `0.1*exp(-13*t)*${NOISE}`, pre: 'bandpass=f=1400:width_type=o:w=1,lowpass=f=3000' },
    ],
  },
};

export const diggerIds = (): string[] => DIGGER_SOUNDS.map((name) => `sfx.digger.${name}`);

export function diggerArgs(id: string, outFile: string): string[] | undefined {
  const name = DIGGER_SOUNDS.find((item) => `sfx.digger.${item}` === id);
  if (!name) return undefined;
  const sound = SOUNDS[name];
  const inputs = sound.layers.flatMap((layer) => ['-f', 'lavfi', '-i', `aevalsrc='${layer.expr}':s=44100:d=${sound.seconds}`]);
  const pres = sound.layers.map((layer, index) => `[${index}]${layer.pre ?? 'anull'}[l${index}]`).join(';');
  const mix = sound.layers.length > 1 ? `${sound.layers.map((_, index) => `[l${index}]`).join('')}amix=inputs=${sound.layers.length}:normalize=0,` : '[l0]';
  return ['-hide_banner', '-y', ...inputs, '-filter_complex', `${pres};${mix}${soundFilter(sound)}`, ...ENCODE, outFile];
}

function main(): void {
  const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
  let ffmpeg: string;
  try { ffmpeg = resolveBinary(FFMPEG, process.env); }
  catch (error) { console.error(`make-digger: ${(error as Error).message}`); process.exit(1); }
  for (const id of diggerIds()) {
    const entry = AUDIO_CATALOG[id as AudioId];
    if (!entry) { console.error(`make-digger: "${id}" is not in the audio catalog`); process.exit(1); }
    const out = resolve(appRoot, 'public', entry.path);
    mkdirSync(dirname(out), { recursive: true });
    const result = spawnSync(ffmpeg, diggerArgs(id, out)!, { encoding: 'utf8' });
    if (result.status !== 0 || !existsSync(out)) { console.error(`make-digger: ffmpeg failed for ${id}\n${result.stderr}`); process.exit(1); }
    console.log(`make-digger: wrote public/${entry.path}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
