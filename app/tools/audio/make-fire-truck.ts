// Lính cứu hỏa (2026-12-23, spec-linh-cuu-hoa): synthesises the fire-truck game's own sounds with ffmpeg (our own
// recipes, no recordings), like make-lion-dance.ts. `npm run audio:placeholders` writes them with every other
// synthesised file; `node tools/audio/make-fire-truck.ts` writes only these. Output: mono AAC 44.1 kHz 64 kb/s
// `.m4a` at public/<AUDIO_CATALOG[id].path> (`sfx.fire-truck.<name>`).
//
// Each ≤ 0.8 s, a 50 ms fade-in, a fade-out, two 150 Hz highpasses, peak ≈ −19 dBFS (the siren ≈ −10.5); every id is
// catalog `creature: true`, so `npm run audio:check` measures each one. Calm and round: a soft pop, a small bell,
// a clear two-tone toy siren (louder than the rest: the parent, 2026-12-23, could not make it out), a squirt, a ladder rattle, a cartoon sneeze, a cat purr and a sparkling spray.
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
const SIREN_PHASE = '2*PI*if(lt(t,0.32),780*t,if(lt(t,0.48),249.6+780*(t-0.32)-609.375*pow(t-0.32,2),358.8+585*(t-0.48)))';
const SNEEZE_PHASE = '2*PI*(450*t+1000*t*t)';

export const FIRE_TRUCK_SOUNDS = ['tap', 'bell', 'siren', 'water', 'rattle', 'sneeze', 'purr', 'fountain'] as const;
export type FireTruckSoundName = (typeof FIRE_TRUCK_SOUNDS)[number];
export const SOUNDS: Readonly<Record<FireTruckSoundName, LionSound>> = {
  tap: {
    seconds: 0.25, fadeOut: 0.1, fadeCurve: 'qua', gainDb: 2.9,
    layers: [{ expr: '0.13*exp(-10*t)*sin(2*PI*(550*t+6*(1-exp(-t/0.035))))' }],
  },
  bell: {
    seconds: 0.7, fadeOut: 0.2, fadeCurve: 'qua', gainDb: -1.5,
    layers: [{ expr: `${ping(880, 0.03, 4, 0.11)}+${ping(1320, 0.03, 6, 0.025)}+${ping(1760, 0.03, 9, 0.014)}` }],
  },
  siren: {
    seconds: 0.8, fadeOut: 0.12, gainDb: 4.5,
    layers: [{ expr: `0.1*(sin(${SIREN_PHASE})+0.45*sin(2*(${SIREN_PHASE}))+0.25*sin(3*(${SIREN_PHASE})))` }],
  },
  water: {
    seconds: 0.5, fadeOut: 0.18, gainDb: -2.1,
    layers: [
      { expr: `0.3*pow(sin(PI*t/0.5),2)*${NOISE}`, pre: 'bandpass=f=1300:width_type=o:w=1.2,lowpass=f=3500' },
      { expr: ping(650, 0.1, 14, 0.03) },
    ],
  },
  rattle: {
    seconds: 0.55, fadeOut: 0.15, fadeCurve: 'qua', gainDb: 0.2,
    layers: [
      { expr: [ping(850, 0.02, 25, 0.09), ping(1120, 0.13, 28, 0.08), ping(740, 0.24, 24, 0.075), ping(970, 0.35, 26, 0.06)].join('+') },
      { expr: `0.16*pow(sin(PI*t/0.55),2)*${NOISE}`, pre: 'bandpass=f=1800:width_type=o:w=1,lowpass=f=3500' },
    ],
  },
  sneeze: {
    seconds: 0.52, fadeOut: 0.08, gainDb: -4.4,
    layers: [
      { expr: `0.11*lt(t,0.15)*sin(PI*t/0.15)*(sin(${SNEEZE_PHASE})+0.35*sin(2*(${SNEEZE_PHASE}))+0.15*sin(3*(${SNEEZE_PHASE})))` },
      { expr: `0.35*gte(t,0.21)*min(1,max(0,(t-0.21)/0.01))*exp(-12*(t-0.21))*${NOISE}`, pre: 'bandpass=f=3000:width_type=o:w=1,lowpass=f=4500' },
      { expr: '0.035*gte(t,0.21)*min(1,max(0,(t-0.21)/0.01))*exp(-18*(t-0.21))*sin(2*PI*(1200*(t-0.21)-1500*pow(t-0.21,2)))' },
    ],
  },
  purr: {
    seconds: 0.75, fadeOut: 0.2, gainDb: -2.3,
    layers: [
      { expr: '0.1*(0.55+0.45*sin(2*PI*11*t)*sin(2*PI*11*t))*(sin(2*PI*300*t)+0.25*sin(2*PI*600*t))' },
      { expr: `0.12*(0.55+0.45*sin(2*PI*11*t)*sin(2*PI*11*t))*${NOISE}`, pre: 'bandpass=f=650:width_type=o:w=1,lowpass=f=1800' },
    ],
  },
  fountain: {
    seconds: 0.75, fadeOut: 0.2, gainDb: -1.3,
    layers: [
      { expr: `0.22*pow(sin(PI*t/0.75),2)*${NOISE}`, pre: 'bandpass=f=1600:width_type=o:w=1.2,lowpass=f=4000' },
      { expr: [ping(1150, 0.08, 12, 0.05), ping(1450, 0.2, 14, 0.045), ping(1250, 0.33, 12, 0.05), ping(1650, 0.47, 14, 0.035)].join('+') },
    ],
  },
};

export const fireTruckIds = (): string[] => FIRE_TRUCK_SOUNDS.map((name) => `sfx.fire-truck.${name}`);

export function fireTruckArgs(id: string, outFile: string): string[] | undefined {
  const name = FIRE_TRUCK_SOUNDS.find((item) => `sfx.fire-truck.${item}` === id);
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
  catch (error) { console.error(`make-fire-truck: ${(error as Error).message}`); process.exit(1); }
  for (const id of fireTruckIds()) {
    const entry = AUDIO_CATALOG[id as AudioId];
    if (!entry) { console.error(`make-fire-truck: "${id}" is not in the audio catalog`); process.exit(1); }
    const out = resolve(appRoot, 'public', entry.path);
    mkdirSync(dirname(out), { recursive: true });
    const result = spawnSync(ffmpeg, fireTruckArgs(id, out)!, { encoding: 'utf8' });
    if (result.status !== 0 || !existsSync(out)) { console.error(`make-fire-truck: ffmpeg failed for ${id}\n${result.stderr}`); process.exit(1); }
    console.log(`make-fire-truck: wrote public/${entry.path}`);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
