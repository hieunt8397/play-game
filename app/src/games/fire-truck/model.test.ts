// Lính cứu hỏa (spec-linh-cuu-hoa): the show clock, ports and Home round trips run without a renderer.
import { describe, expect, it } from 'vitest';
import { FALLBACK_ART, FIRE_TRUCK_LINES } from '../../content/games/fire-truck.ts';
import type { JsonValue } from '../../content/types.ts';
import { mulberry32 } from '../../core/rng.ts';
import {
  createFireTruckController, FIRE_TRUCK_SFX as SFX, FIRE_TRUCK_TIMING as TIME, FIRE_TRUCK_VOICE, FLAME_SLOTS,
  type FireTruckCue, type FireTruckOptions, type FireTruckSnapshot, type FireTruckSoundId,
  type FireTruckStep, type FireTruckTarget, type FireTruckVoiceId,
} from './model.ts';

const SAFETY = 'vo.fire-truck.safety';
const CAT_GROUND = 3 * TIME.ladderSectionMs + TIME.catBoardMs + TIME.catDownMs;
const LADDER_END = CAT_GROUND + TIME.catPurrMs;

function stage(options: Partial<Pick<FireTruckOptions, 'resume' | 'reduced' | 'rng'>> & { busy?: boolean } = {}) {
  const cues: FireTruckCue[] = [];
  const sounds: FireTruckSoundId[] = [];
  const voices: FireTruckVoiceId[] = [];
  let busy = options.busy ?? false;
  let frame: FireTruckSnapshot | undefined;
  const ctl = createFireTruckController({
    rng: options.rng ?? (() => 0), reduced: options.reduced ?? false, resume: options.resume,
    audio: {
      get voiceBusy() { return busy; },
      say(id) {
        expect(busy).toBe(false);
        voices.push(id);
      },
      sfx(id) { sounds.push(id); },
    },
    view: {
      render(state) { frame = state; },
      cue(event) { cues.push(event); },
    },
  });
  ctl.start();
  return {
    ctl, cues, sounds, voices,
    tap: (kind: Exclude<FireTruckTarget['kind'], 'flame'>, at = { x: 23, y: 61 }) => ctl.tap({ target: { kind }, at }),
    flame: (index: number, at = { x: 45 + index, y: 190 }) =>
      ctl.tap({ target: { kind: 'flame', slot: frame!.flames[index]!.slot }, at }),
    get frame() { return frame!; },
    get left() { return frame!.flames.filter((flame) => flame.hits < 2); },
    setBusy(value: boolean) { busy = value; },
  };
}

type Stage = ReturnType<typeof stage>;
const events = <Type extends FireTruckCue['type']>(s: Stage, type: Type) =>
  s.cues.filter((cue): cue is Extract<FireTruckCue, { type: Type }> => cue.type === type);

function spray(s: Stage): Stage {
  s.tap('bell');
  s.ctl.update(TIME.driveMs);
  expect(s.ctl.phase).toBe('spray');
  return s;
}

function twice(s: Stage, index: number): void {
  s.flame(index);
  s.flame(index);
  s.ctl.update(TIME.shotGapMs + TIME.shotFlightMs);
}

function ladder(s: Stage): Stage {
  spray(s);
  for (let index = 0; index < 5; index++) twice(s, index);
  expect(s.ctl.phase).toBe('ladder');
  return s;
}

function extend(s: Stage): void {
  s.tap('ladder');
  s.tap('ladder');
  s.tap('ladder');
}

describe('I/O matrix', () => {
  it('Ring: dings and enters the drive departure pose immediately', () => {
    const s = stage();
    expect(s.frame.step).toEqual({ phase: 'station' });
    s.tap('truck');
    expect(s.frame.step.phase).toBe('station');
    s.tap('bell');
    expect(s.sounds.at(-1)).toBe(SFX.bell);
    expect(events(s, 'tap').at(-1)).toMatchObject({ reaction: 'ring', target: { kind: 'bell' } });
    expect(s.frame.step).toEqual({ phase: 'drive', boosts: 0, elapsedMs: 0 });
    s.ctl.update(TIME.departureMs);
    expect(s.frame.step).toMatchObject({ elapsedMs: TIME.departureMs });
  });

  it('Two flames at once: sweeps between the exact fingers and hits both only on landing', () => {
    const s = spray(stage());
    const first = { x: 111.25, y: 222.5 };
    const second = { x: 355, y: 311.25 };
    s.flame(0, first);
    s.flame(1, second);
    expect(events(s, 'fire')).toMatchObject([{ at: first, flightMs: 350 }]);
    expect(s.frame.step).toMatchObject({ aim: first });
    s.ctl.update(139);
    expect(events(s, 'fire')).toHaveLength(1);
    s.ctl.update(1);
    expect(events(s, 'fire')).toMatchObject([{ at: first }, { at: second }]);
    expect(s.frame.step).toMatchObject({ aim: second });
    s.ctl.update(209);
    expect(s.frame.flames.map((flame) => flame.hits)).toEqual([0, 0, 0, 0, 0]);
    s.ctl.update(1);
    expect(s.frame.flames.map((flame) => flame.hits)).toEqual([1, 0, 0, 0, 0]);
    s.ctl.update(140);
    expect(events(s, 'land')).toMatchObject([{ at: first, effect: 'flame-hit' }, { at: second, effect: 'flame-hit' }]);
    expect(s.frame.flames.map((flame) => flame.hits)).toEqual([1, 1, 0, 0, 0]);
  });

  it('Water elsewhere: Shiba, cat and neighbour shake off water; scenery splashes; flames stay put', () => {
    const s = spray(stage());
    const targets = ['shiba', 'cat', 'neighbour', 'house', 'sky', 'ground'] as const;
    targets.forEach((target, index) => s.tap(target, { x: index * 6, y: 543 - index }));
    s.ctl.update(1200);
    expect(events(s, 'land')).toMatchObject(targets.map((kind, index) => ({
      target: { kind }, at: { x: index * 6, y: 543 - index }, effect: index < 3 ? 'shake-off' : 'splash',
    })));
    expect(s.frame.flames.every((flame) => flame.hits === 0)).toBe(true);
  });

  it('Ladder early: wiggles and rattles without changing the spray step', () => {
    const s = spray(stage());
    s.tap('ladder');
    expect(s.sounds.at(-1)).toBe(SFX.rattle);
    expect(events(s, 'tap').at(-1)).toMatchObject({ reaction: 'wiggle' });
    s.ctl.update(1000);
    expect(s.ctl.phase).toBe('spray');
    expect(s.frame.flames.every((flame) => flame.hits === 0)).toBe(true);
  });

  it('Nobody taps: gentle bell, spray and ladder hints wait eight seconds; nothing progresses without play', () => {
    const empty = stage();
    empty.ctl.update(60_000);
    expect(empty.ctl.phase).toBe('station');
    expect(empty.cues).toEqual(Array.from({ length: TIME.hintMax }, () => ({ type: 'hint', target: { kind: 'bell' } })));
    expect(empty.voices).toEqual(Array.from({ length: TIME.hintMax }, () => 'vo.fire-truck.prompt.bell'));
    expect(empty.sounds).toEqual([]);

    const s = spray(stage());
    s.ctl.update(7999);
    expect(events(s, 'hint')).toHaveLength(0);
    s.ctl.update(1);
    expect(events(s, 'hint')).toEqual([{ type: 'hint', target: { kind: 'flame', slot: s.left[0]!.slot } }]);
    expect(s.voices.at(-1)).toBe('vo.fire-truck.prompt.spray');
    expect(FIRE_TRUCK_VOICE['vo.fire-truck.prompt.spray']).toBe('Xoài ơi, phun nước nào!');
    expect(s.left).toHaveLength(5);

    const rescue = ladder(stage());
    rescue.tap('ladder');
    rescue.ctl.update(TIME.ladderSectionMs + 8000);
    expect(events(rescue, 'hint')).toEqual([{ type: 'hint', target: { kind: 'ladder' } }]);
    expect(rescue.frame.step).toEqual({ phase: 'ladder', sections: 1, elapsedMs: TIME.ladderSectionMs });
  });

  it('Leave mid-show with two flames: Home restores those same flames and face IDs', () => {
    const s = spray(stage());
    twice(s, 1);
    twice(s, 2);
    twice(s, 3);
    expect(s.left).toHaveLength(2);
    const snapshot = s.ctl.progress();
    s.ctl.stop();
    s.flame(0);
    s.ctl.update(2000);
    expect(s.ctl.progress()).toEqual(snapshot);
    const resumed = stage({ resume: snapshot });
    expect(resumed.frame.step.phase).toBe('spray');
    expect(resumed.left).toEqual(s.left);
    expect(resumed.voices).toEqual([SAFETY]);
    twice(resumed, 0);
    twice(resumed, 4);
    expect(resumed.ctl.phase).toBe('ladder');
  });

  it('3D unavailable: a sprite-only view can follow the full show using just frame state and cues', () => {
    const sprites = ladder(stage());
    expect(sprites.frame.flames.filter((flame) => flame.hits < 2)).toEqual([]);
    extend(sprites);
    sprites.ctl.update(LADDER_END + 1);
    expect(sprites.frame.step).toEqual({ phase: 'rainbow', elapsedMs: 1 });
    expect(events(sprites, 'purr')).toHaveLength(1);
    sprites.ctl.update(TIME.rainbowMs + TIME.resetMs - 1);
    expect(sprites.frame.step).toEqual({ phase: 'station' });
  });
});

describe('show choreography', () => {
  it('drives for 9.5 seconds at cruise, or 6.5 seconds at full boost with no position jump', () => {
    const normal = stage();
    normal.tap('bell');
    normal.ctl.update(9499);
    expect(normal.ctl.phase).toBe('drive');
    normal.ctl.update(1);
    expect(normal.ctl.phase).toBe('spray');

    const fast = stage();
    fast.tap('bell');
    for (let i = 0; i < 9; i++) fast.tap('truck');
    expect(fast.frame.step).toMatchObject({ boosts: TIME.maxBoosts, elapsedMs: 0 });
    expect(fast.sounds.filter((id) => id === SFX.siren)).toHaveLength(9);
    expect(events(fast, 'tap').at(-1)).toMatchObject({ reaction: 'pull-aside' });
    fast.ctl.update(6499);
    expect(fast.ctl.phase).toBe('drive');
    fast.ctl.update(1);
    expect(fast.ctl.phase).toBe('spray');

    const midDrive = stage();
    midDrive.tap('bell');
    midDrive.ctl.update(1700);
    midDrive.tap('truck');
    expect(midDrive.frame.step).toEqual({ phase: 'drive', elapsedMs: 1700, boosts: 1 });
  });

  it('keeps the siren calling on the way out, one at a time, and stops it on arrival', () => {
    const s = stage();
    const sirens = () => s.sounds.filter((id) => id === SFX.siren).length;
    s.tap('bell');
    s.ctl.update(TIME.sirenFromMs - 1);
    expect(sirens()).toBe(0);
    s.ctl.update(1);
    expect(sirens()).toBe(1);
    s.ctl.update(TIME.sirenGapMs - 1);
    expect(sirens()).toBe(1);
    s.ctl.update(1);
    expect(sirens()).toBe(2);

    s.ctl.update(TIME.sirenGapMs / 2);
    s.tap('truck');
    expect(sirens()).toBe(3);
    s.ctl.update(TIME.sirenGapMs - 1);
    expect(sirens()).toBe(3);
    s.ctl.update(1);
    expect(sirens()).toBe(4);
    expect(TIME.sirenGapMs).toBeGreaterThan(TIME.sirenMaxMs);

    s.ctl.update(TIME.driveMs);
    expect(s.ctl.phase).toBe('spray');
    const arrived = sirens();
    s.ctl.update(TIME.sirenGapMs * 3);
    expect(sirens()).toBe(arrived);
  });

  it('serves six queued shots FIFO alongside a shot in flight; overflow still reacts immediately', () => {
    const s = spray(stage());
    const points = Array.from({ length: 8 }, (_, index) => ({ x: 20 * index, y: 20 + index }));
    points.forEach((at) => s.tap('house', at));
    expect(events(s, 'tap').slice(-8).map((cue) => cue.at)).toEqual(points);
    expect(events(s, 'tap').at(-1)?.reaction).toBe('sprinkle');
    expect(s.sounds.slice(-8)).toEqual(Array(8).fill(SFX.water));
    s.ctl.update(6 * 140 + 350);
    expect(events(s, 'fire').map((cue) => [cue.launchAtMs, cue.at])).toEqual(points.slice(0, 7).map((at, index) => [140 * index, at]));
    expect(events(s, 'land').map((cue) => cue.at)).toEqual(points.slice(0, 7));
  });

  it('sneezes once on the second hit; surplus shots land without affecting a spent slot', () => {
    const s = spray(stage());
    s.flame(0);
    s.flame(0);
    s.flame(0);
    s.ctl.update(1000);
    expect(events(s, 'land').map((cue) => cue.effect)).toEqual(['flame-hit', 'steam', 'splash']);
    expect(s.sounds.filter((id) => id === SFX.sneeze)).toEqual([SFX.sneeze]);
    expect(s.left).toHaveLength(4);
  });

  it('drains all previously admitted shots once the last flame goes out', () => {
    const s = spray(stage());
    for (let index = 0; index < 4; index++) twice(s, index);
    s.flame(4);
    s.flame(4);
    s.tap('cat');
    s.ctl.update(490);
    expect(s.left).toHaveLength(0);
    expect(s.ctl.phase).toBe('spray');
    s.tap('ground');
    s.ctl.update(140);
    expect(events(s, 'land').at(-1)).toMatchObject({ target: { kind: 'cat' }, effect: 'shake-off' });
    expect(s.ctl.phase).toBe('ladder');
  });

  it('completes a show through three ordered sections, cat rescue, rainbow fountains, and the next bell', () => {
    const s = ladder(stage());
    const oldFlames = s.frame.flames;
    expect(events(s, 'land').filter((cue) => cue.effect === 'steam')).toHaveLength(5);
    s.tap('ladder');
    s.ctl.update(1000);
    expect(s.frame.step).toEqual({ phase: 'ladder', elapsedMs: TIME.ladderSectionMs, sections: 1 });
    s.tap('cat');
    s.tap('ground');
    s.ctl.update(CAT_GROUND - TIME.ladderSectionMs - 1);
    expect(events(s, 'purr')).toHaveLength(0);
    s.ctl.update(1);
    expect(events(s, 'purr')).toHaveLength(1);
    expect(s.sounds.at(-1)).toBe(SFX.purr);
    s.ctl.update(TIME.catPurrMs);
    expect(s.ctl.phase).toBe('rainbow');
    expect(events(s, 'fountain')).toMatchObject([{ at: undefined }]);
    s.tap('house', { x: 211, y: 423 });
    expect(events(s, 'fountain').at(-1)?.at).toEqual({ x: 211, y: 423 });
    s.ctl.update(TIME.rainbowMs);
    expect(s.ctl.phase).toBe('reset');
    expect(events(s, 'fountain')).toHaveLength(4);
    s.ctl.update(TIME.resetMs);
    expect(s.ctl.phase).toBe('station');
    expect(s.frame.flames.map((flame) => flame.slot).sort()).not.toEqual(oldFlames.map((flame) => flame.slot).sort());
    for (const flame of s.frame.flames) {
      expect(flame.hits).toBe(0);
      expect(flame.face).not.toBe(oldFlames.find((old) => old.slot === flame.slot)?.face);
    }
    s.tap('bell');
    s.ctl.update(TIME.driveMs);
    expect(s.ctl.phase).toBe('spray');
    expect(s.voices.filter((id) => id === SAFETY)).toEqual([SAFETY]);
  });

  it('defers safety until voice is quiet, names without chattering, and keeps all lines child-sized', () => {
    const s = stage();
    s.tap('bell');
    s.setBusy(true);
    for (let index = 0; index < 8; index++) s.tap('truck');
    expect(s.voices).toEqual(['vo.fire-truck.name.bell']);
    s.setBusy(false);
    s.ctl.update(TIME.nameSpacingMs);
    expect(s.voices.at(-1)).toBe('vo.fire-truck.name.truck');
    s.setBusy(true);
    s.ctl.update(TIME.fastestDriveMs - TIME.nameSpacingMs);
    expect(s.ctl.phase).toBe('spray');
    expect(s.voices).not.toContain(SAFETY);
    s.setBusy(false);
    s.ctl.update(1);
    expect(s.voices.at(-1)).toBe(SAFETY);
    s.ctl.update(TIME.nameSpacingMs);
    expect(s.voices.at(-1)).toBe('vo.fire-truck.count.5');
    for (let index = 0; index < 20; index++) s.tap('house');
    expect(s.voices.filter((id) => id === 'vo.fire-truck.name.hose')).toHaveLength(0);
    s.ctl.update(TIME.nameSpacingMs);
    expect(s.voices.at(-1)).toBe('vo.fire-truck.name.hose');
    for (const text of Object.values(FIRE_TRUCK_VOICE)) {
      expect(text.split(/\s+/u).length).toBeLessThanOrEqual(8);
      expect(text).not.toMatch(/\bsai\b/iu);
    }
  });

  it('still says that the last flame is gone when the voice was busy as the rescue began', () => {
    const s = spray(stage());
    for (let index = 0; index < 4; index++) twice(s, index);
    s.setBusy(true);
    twice(s, 4);
    expect(s.ctl.phase).toBe('ladder');
    expect(s.voices).not.toContain('vo.fire-truck.count.0');
    s.tap('ladder');
    s.setBusy(false);
    const before = s.voices.length;
    s.ctl.update(TIME.nameSpacingMs);
    expect(s.voices[before]).toBe(FIRE_TRUCK_LINES.counts[0]);
  });

  it.each(['ladder', 'rainbow', 'reset'] as const)('speaks safety once on a quiet visit resumed at %s', (phase) => {
    const flames = stage().frame.flames.map((flame) => ({ ...flame, hits: 2 as const }));
    const resumed = stage({ busy: true, resume: { questionIndex: 0, partial: { version: 1, flames,
      step: { phase, sections: 0, elapsedMs: 0 },
    } } });
    expect(resumed.ctl.phase).toBe(phase);
    expect(resumed.voices).not.toContain(SAFETY);
    resumed.setBusy(false); resumed.ctl.update(1); resumed.ctl.update(TIME.resetMs + TIME.rainbowMs);
    expect(resumed.voices.filter((line) => line === SAFETY)).toEqual([SAFETY]);
  });

  it('says 4, 3, 2, 1 in order, only after a quiet pause', () => {
    const show = spray(stage()); show.ctl.update(TIME.nameSpacingMs);
    const counts = FIRE_TRUCK_LINES.counts.slice(1, 5);
    for (let index = 0; index < counts.length; index++) {
      const heard = show.voices.length;
      show.setBusy(true); twice(show, index);
      const wait = TIME.nameSpacingMs - TIME.shotGapMs - TIME.shotFlightMs;
      show.setBusy(false); show.ctl.update(wait - 1);
      expect(show.voices).toHaveLength(heard);
      show.ctl.update(1);
      expect(show.voices.slice(heard)).toEqual([counts[3 - index]]);
    }
  });

  it('rejects queued shots for absent slots and coordinates beyond the design canvas', () => {
    const show = spray(stage()); show.flame(0);
    const { flames, step } = show.ctl.progress().partial;
    if (step.phase !== 'spray') throw Error('Expected spray');
    const shot = step.shots[0]!;
    const absent = FLAME_SLOTS.find((slot) => !flames.some((flame) => flame.slot === slot))!;
    const [width, height] = FALLBACK_ART.stage;
    const outsideX = { ...shot.at, x: width + 1 }, outsideY = { ...shot.at, y: height + 1 };
    const invalid: FireTruckStep[] = [
      { ...step, shots: [{ ...shot, target: { kind: 'flame', slot: absent } }] },
      { ...step, aim: outsideX, shots: [{ ...shot, at: outsideX }] },
      { ...step, aim: outsideY, shots: [{ ...shot, at: outsideY }] },
      { ...step, shots: [shot, { ...shot, at: { ...shot.at, x: -1 }, launchAtMs: TIME.shotGapMs }], nextShotAtMs: 2 * TIME.shotGapMs },
      { ...step, shots: [shot, { ...shot, at: { ...shot.at, y: height + 1 }, launchAtMs: TIME.shotGapMs }], nextShotAtMs: 2 * TIME.shotGapMs },
    ];
    expect(stage({ resume: { questionIndex: 0, partial: { version: 1, flames, step } } }).ctl.phase).toBe('spray');
    for (const invalidStep of invalid) expect(stage({ resume: { questionIndex: 0, partial: { version: 1, flames, step: invalidStep } } }).ctl.phase).toBe('station');
  });

  it('honours reduced motion, using fewer drops and no shake-off', () => {
    const normal = spray(stage());
    const reduced = spray(stage({ reduced: true }));
    normal.tap('shiba');
    reduced.tap('shiba');
    expect(events(reduced, 'fire')[0]!.drops).toBeLessThan(events(normal, 'fire')[0]!.drops);
    reduced.ctl.update(350);
    expect(events(reduced, 'land')[0]!.effect).toBe('drip-off');
    reduced.tap('ladder');
    expect(events(reduced, 'tap').at(-1)?.reaction).not.toBe('wiggle');
  });

  it('reacts to sixty seconds of wild taps without blocking the show or losing bounds', () => {
    const random = mulberry32(118);
    const s = stage({ rng: random });
    const kinds = ['bell', 'truck', 'ladder', 'shiba', 'neighbour', 'house', 'cat', 'sky', 'ground'] as const;
    const phases = new Set<FireTruckStep['phase']>();
    let taps = 0;
    for (let tick = 0; tick < 2400; tick++) {
      phases.add(s.ctl.phase);
      for (let touch = 0; touch < 4; touch++) {
        const selection = Math.floor(random() * (kinds.length + FLAME_SLOTS.length));
        const target: FireTruckTarget = selection < kinds.length ? { kind: kinds[selection]! } : { kind: 'flame', slot: FLAME_SLOTS[selection - kinds.length]! };
        const beforeCues = s.cues.length;
        const beforeSounds = s.sounds.length;
        s.ctl.tap({ target, at: { x: random() * 1024, y: random() * 768 } });
        expect(s.cues[beforeCues]).toMatchObject({ type: 'tap', target });
        expect(s.sounds).toHaveLength(beforeSounds + 1);
        taps++;
      }
      s.ctl.update(25);
      const step = s.frame.step;
      if (step.phase === 'spray') expect(step.shots.length).toBeLessThanOrEqual(9);
      expect(s.frame.flames.every((flame) => flame.hits <= 2)).toBe(true);
    }
    expect(taps).toBe(9600);
    expect([...phases]).toEqual(['station', 'drive', 'spray', 'ladder', 'rainbow', 'reset']);
    expect(events(s, 'tap').filter((cue) => cue.reaction === 'ring').length).toBeGreaterThan(1);
  });
});

describe('Home partial validation', () => {
  const rounds: ReadonlyArray<[string, FireTruckStep['phase'], (s: Stage) => void]> = [
    ['asleep', 'station', () => {}],
    ['departure', 'drive', (s) => { s.tap('bell'); s.ctl.update(265); }],
    ['mid-drive after boost', 'drive', (s) => { s.tap('bell'); s.tap('truck'); s.ctl.update(1831.75); }],
    ['in-flight and queued shots', 'spray', (s) => {
      spray(s); twice(s, 0); s.ctl.update(0.875); s.flame(1); s.tap('cat'); s.ctl.update(60.5);
    }],
    ['spray cooldown after first impact', 'spray', (s) => {
      spray(s); s.tap('cat'); s.tap('shiba'); s.tap('neighbour'); s.ctl.update(351);
    }],
    ['waiting by the tree', 'ladder', (s) => { ladder(s); }],
    ['mid-section', 'ladder', (s) => { ladder(s); s.tap('ladder'); s.ctl.update(78); }],
    ['boarding', 'ladder', (s) => { ladder(s); extend(s); s.ctl.update(3 * TIME.ladderSectionMs + 24); }],
    ['descending', 'ladder', (s) => { ladder(s); extend(s); s.ctl.update(CAT_GROUND - 400); }],
    ['purring', 'ladder', (s) => { ladder(s); extend(s); s.ctl.update(CAT_GROUND + 70); }],
    ['rainbow', 'rainbow', (s) => { ladder(s); extend(s); s.ctl.update(LADDER_END + 750); }],
    ['driving home', 'reset', (s) => { ladder(s); extend(s); s.ctl.update(LADDER_END + TIME.rainbowMs + 475); }],
    ['falling asleep', 'reset', (s) => { ladder(s); extend(s); s.ctl.update(LADDER_END + TIME.rainbowMs + TIME.sleepAfterMs); }],
  ];

  it.each(rounds)('round-trips %s, without restarting animation cues', (_label, phase, setUp) => {
    const s = stage();
    setUp(s);
    expect(s.ctl.phase).toBe(phase);
    const json: unknown = JSON.parse(JSON.stringify(s.ctl.progress().partial satisfies JsonValue));
    const resumed = stage({ resume: { questionIndex: 0, partial: json } });
    expect(resumed.frame).toEqual(s.frame);
    expect(resumed.cues).toEqual([]);
    s.cues.length = 0;
    s.ctl.update(3001.3);
    for (const part of [49, 239.3, 2713]) resumed.ctl.update(part);
    expect(resumed.frame.flames).toEqual(s.frame.flames);
    expect(resumed.ctl.phase).toBe(s.ctl.phase);
    if ('elapsedMs' in resumed.frame.step && 'elapsedMs' in s.frame.step) {
      expect(resumed.frame.step.elapsedMs).toBeCloseTo(s.frame.step.elapsedMs, 8);
    }
    expect(resumed.cues).toEqual(s.cues);
  });

  it('a malformed Home snapshot starts a fresh show rather than keeping bad progress', () => {
    const s = spray(stage());
    twice(s, 0);
    s.flame(1);
    const good = s.ctl.progress().partial;
    const flame = good.flames[0]!;
    const opts = { phase: 'spray', elapsedMs: 2, nextShotAtMs: 0, shots: [], aim: null };
    const broken = [
      null, [], 0, {}, { ...good, version: 2 }, { ...good, step: { phase: 'wrong' } },
      { ...good, flames: [...good.flames.slice(1), good.flames[1]] },
      { ...good, flames: [{ ...flame, face: 15 }, ...good.flames.slice(1)] },
      { ...good, flames: [{ ...flame, hits: 3 }, ...good.flames.slice(1)] },
      { ...good, step: { phase: 'ladder', sections: 3, elapsedMs: 10 } },
      { ...good, step: { ...opts, elapsedMs: -1 } }, { ...good, step: { ...opts, elapsedMs: Infinity } },
      { ...good, step: { ...opts, aim: { x: NaN, y: 0 } } }, { ...good, step: { ...opts, shots: Array(7) } },
      { ...good, step: { ...opts, nextShotAtMs: 140, shots: [{ launchAtMs: 0, at: { x: 2, y: 3 }, target: { kind: 'flame', slot: 20 } }] } },
      { ...good, step: { ...opts, nextShotAtMs: 140, elapsedMs: 350, shots: [{ launchAtMs: 0, at: { x: 2, y: 3 }, target: { kind: 'house' } }] } },
      { ...good, extra: () => 0 }, { ...good, extra: new Date(0) },
    ];
    const cyclic = { ...good, loop: {} };
    cyclic.loop = cyclic;
    for (const partial of [...broken, cyclic]) {
      const resumed = stage({ resume: { questionIndex: 0, partial } });
      expect(resumed.ctl.phase).toBe('station');
      expect(resumed.frame.flames.every((item) => item.hits === 0)).toBe(true);
    }
    expect(stage({ resume: { questionIndex: 1, partial: good } }).ctl.phase).toBe('station');
  });

  it('detaches progress and resume objects from the live state', () => {
    const s = spray(stage());
    const progress = s.ctl.progress();
    const resumed = stage({ resume: progress });
    progress.partial.flames.length = 0;
    expect(s.left).toHaveLength(5);
    expect(resumed.left).toHaveLength(5);
  });
});
