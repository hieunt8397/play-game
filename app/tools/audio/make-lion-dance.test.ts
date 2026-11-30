// Múa lân đón Tết (2026-11-30, spec-mua-lan): the lion-dance sound recipes (pure: no ffmpeg here; the files are checked
// by `npm run check` and measured by `npm run audio:check`).
import { describe, expect, it } from 'vitest';
import { AUDIO_CATALOG } from '../../src/content/audio-catalog.ts';
import { SFX } from '../../src/content/games/lion-dance.ts';
import { FADE_IN_S, LION_SOUNDS, SFX_MAX_S, SOUNDS, lionArgs, lionIds, soundFilter } from './make-lion-dance.ts';
import { buildArgs } from './make-placeholders.ts';

const valueAfter = (args: string[], flag: string): string => args[args.indexOf(flag) + 1]!;
const entry = (id: string) => AUDIO_CATALOG[id as keyof typeof AUDIO_CATALOG];

describe('make-lion-dance', () => {
  it('every game sound is one of ours, in the catalog, a creature (so audio:check measures it)', () => {
    expect(new Set(lionIds())).toEqual(new Set(Object.values(SFX)));
    for (const id of lionIds()) expect(entry(id), id).toMatchObject({ kind: 'sfx', creature: true });
  });

  it('each ≤ 0.8 s, a 50 ms fade-in and two 150 Hz highpasses; make-placeholders uses the same recipe', () => {
    for (const name of LION_SOUNDS) {
      const s = SOUNDS[name];
      const id = `sfx.lion-dance.${name}`;
      expect(s.seconds, name).toBeLessThanOrEqual(SFX_MAX_S);
      const af = soundFilter(s);
      expect(af).toContain(`afade=t=in:st=0:d=${FADE_IN_S}`);
      expect(af.match(/highpass=f=150/g)).toHaveLength(2);
      const args = lionArgs(id, 'o.m4a')!;
      expect(valueAfter(args, '-filter_complex').endsWith(af)).toBe(true);
      expect(buildArgs(id as never, 'o.m4a')).toEqual(args);
    }
    expect(lionArgs('sfx.shell.pop', 'o.m4a')).toBeUndefined();
  });
});
