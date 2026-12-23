// Lính cứu hỏa (2026-12-23, spec-linh-cuu-hoa): the fire-truck sound recipes (pure: no ffmpeg here; the files are
// measured by `npm run audio:check`).
import { describe, expect, it } from 'vitest';
import { AUDIO_CATALOG, type AudioId } from '../../src/content/audio-catalog.ts';
import { FIRE_TRUCK_SOUNDS, SOUNDS, fireTruckArgs, fireTruckIds } from './make-fire-truck.ts';
import { FADE_IN_S, SFX_MAX_S, soundFilter } from './make-lion-dance.ts';
import { buildArgs } from './make-placeholders.ts';

describe('make-fire-truck', () => {
  it('registers each specified sound as a measured creature', () => {
    expect(fireTruckIds()).toEqual(['tap', 'bell', 'siren', 'water', 'rattle', 'sneeze', 'purr', 'fountain'].map((name) => `sfx.fire-truck.${name}`));
    for (const id of fireTruckIds()) expect(AUDIO_CATALOG[id as AudioId], id).toMatchObject({ path: `assets/audio/sfx/${id}.m4a`, kind: 'sfx', creature: true });
  });

  it('limits duration and applies the shared fade and highpasses through both entry points', () => {
    for (const name of FIRE_TRUCK_SOUNDS) {
      const sound = SOUNDS[name];
      const id = `sfx.fire-truck.${name}` as AudioId;
      const filter = soundFilter(sound);
      const args = fireTruckArgs(id, 'o.m4a')!;
      expect(sound.seconds, name).toBeLessThanOrEqual(SFX_MAX_S);
      expect(filter).toContain(`afade=t=in:st=0:d=${FADE_IN_S}`);
      expect(filter.match(/highpass=f=150/g)).toHaveLength(2);
      expect(args[args.indexOf('-filter_complex') + 1]!.endsWith(filter)).toBe(true);
      expect(buildArgs(id, 'o.m4a')).toEqual(args);
    }
    expect(fireTruckArgs('sfx.shell.pop', 'o.m4a')).toBeUndefined();
  });

  it('keeps hit attacks, a continuous siren glide and separated sneeze phases', () => {
    for (const name of ['tap', 'bell', 'rattle'] as const) expect(SOUNDS[name].fadeCurve).toBe('qua');
    expect(SOUNDS.bell.layers[0]!.expr).toContain('gte(t,0.03)');
    expect(SOUNDS.siren.layers[0]!.expr).toContain('lt(t,0.48)');
    expect(SOUNDS.siren.layers[0]!.expr).toContain('0.25*sin(2*(');
    expect(SOUNDS.sneeze.layers[0]!.expr).toContain('lt(t,0.15)');
    expect(SOUNDS.sneeze.layers[1]!.expr).toContain('gte(t,0.21)');
    expect(SOUNDS.sneeze.layers[1]!.pre).toContain('bandpass=f=3000');
  });
});
