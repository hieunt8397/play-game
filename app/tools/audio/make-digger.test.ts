// Máy xúc (2026-12-23, spec-may-xuc): the digger sound recipes (pure: no ffmpeg here; the files are measured
// by `npm run audio:check`).
import { describe, expect, it } from 'vitest';
import { AUDIO_CATALOG, type AudioId } from '../../src/content/audio-catalog.ts';
import { DIGGER_SOUNDS, SOUNDS, diggerArgs, diggerIds } from './make-digger.ts';
import { FADE_IN_S, SFX_MAX_S, soundFilter } from './make-lion-dance.ts';
import { buildArgs } from './make-placeholders.ts';

describe('make-digger', () => {
  it('registers each specified sound as a measured creature', () => {
    expect(diggerIds()).toEqual(['engine', 'honk', 'tap', 'splash', 'rumble', 'clack'].map((name) => `sfx.digger.${name}`));
    for (const id of diggerIds()) expect(AUDIO_CATALOG[id as AudioId], id).toMatchObject({ path: `assets/audio/sfx/${id}.m4a`, kind: 'sfx', creature: true });
  });

  it('limits duration and applies the shared fade and highpasses through both entry points', () => {
    for (const name of DIGGER_SOUNDS) {
      const sound = SOUNDS[name];
      const id = `sfx.digger.${name}` as AudioId;
      const filter = soundFilter(sound);
      const args = diggerArgs(id, 'o.m4a')!;
      expect(sound.seconds, name).toBeLessThanOrEqual(SFX_MAX_S);
      expect(filter).toContain(`afade=t=in:st=0:d=${FADE_IN_S}`);
      expect(filter.match(/highpass=f=150/g)).toHaveLength(2);
      expect(args[args.indexOf('-filter_complex') + 1]!.endsWith(filter)).toBe(true);
      expect(buildArgs(id, 'o.m4a')).toEqual(args);
    }
    expect(diggerArgs('sfx.shell.pop', 'o.m4a')).toBeUndefined();
  });

  it('keeps hit attacks and adds the engine pulses, horn partials and tumbling clumps', () => {
    for (const name of ['tap', 'clack'] as const) expect(SOUNDS[name].fadeCurve).toBe('qua');
    expect(SOUNDS.clack.layers[0]!.expr).toContain('gte(t,0.03)');
    expect(SOUNDS.engine.layers[0]!.expr).toContain('cos(2*PI*20*t)');
    for (const frequency of [1040, 1560, 2080]) expect(SOUNDS.honk.layers[0]!.expr).toContain(`sin(2*PI*${frequency}*`);
    expect(SOUNDS.rumble.layers[1]!.expr.match(/gte\(t,/g)).toHaveLength(10);
  });
});
