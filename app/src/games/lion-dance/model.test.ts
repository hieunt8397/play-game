// Múa lân show model (2026-11-30, spec-mua-lan): wake, tempo, moves, energy and lanterns, the finale (never cut short),
// the reset, the idle hint and the snapshot.
import { describe, expect, it } from 'vitest';
import { CLIPS, LANTERNS, WORLD, type InstrumentId } from '../../content/games/lion-dance.ts';
import { createShowController, defaultShowTimings, drumMove, litFor, pickFidget, resumeShow, tapMove, type ShowController, type ShowResume } from './model.ts';

const T = defaultShowTimings();

function setup(o: { reduced?: boolean; resume?: ShowResume | null; busy?: boolean } = {}) {
  const log: string[] = [];
  const said: string[] = [];
  const hits: string[] = [];
  const sfx: string[] = [];
  const fireworks: (unknown)[] = [];
  const audio = {
    voiceBusy: o.busy ?? false,
    hit: (id: string) => void hits.push(id),
    sfx: (id: string) => void sfx.push(id),
    say: (id: string) => {
      said.push(id);
      return said.length;
    },
    setPrompt: (id: string) => void log.push(`prompt:${id}`),
  };
  const ctl = createShowController({
    audio,
    reduced: o.reduced ?? false,
    resume: o.resume ?? null,
    rng: () => 0.5,
    lines: {
      prompt: 'prompt',
      wake: 'wake',
      fast: 'fast',
      slow: 'slow',
      catchLine: 'catch',
      newYear: 'new-year',
      name: (s) => `name.${s}`,
    },
    sounds: { instrument: (i) => `sfx.${i}`, drumRim: 'sfx.rim', firework: 'sfx.firework', sparkle: 'sfx.sparkle', chomp: 'sfx.chomp', yawn: 'sfx.yawn' },
    view: {
      sleep: () => void log.push('sleep'),
      wake: () => void log.push('wake'),
      stand: () => void log.push('stand'),
      move: (m, b) => void log.push(`move:${m}${b ? '+blink' : ''}`),
      fidget: (f) => void log.push(`fidget:${f}`),
      blink: () => void log.push('blink'),
      strike: (i) => void log.push(`strike:${i}`),
      lantern: (n) => void log.push(`lantern:${n}`),
      lanterns: (n) => void log.push(`lit:${n}`),
      hint: () => void log.push('hint'),
      finale: (s) => void log.push(`finale:${s}`),
      firework: (p) => void fireworks.push(p),
      reset: (s) => void log.push(`reset:${s}`),
    },
  });
  return { ctl, log, said, hits, sfx, fireworks, audio };
}

/** Ticks `ms` in frame-sized steps (a tick covers at most maxDtMs). */
function run(ctl: ShowController, ms: number): void {
  for (let t = 0; t < ms; t += 100) ctl.tick(Math.min(100, ms - t));
}

/** Wakes the lion with a gong tap and lets the wake finish. */
function awake(ctl: ShowController): void {
  ctl.start();
  ctl.tapInstrument('gong');
  run(ctl, T.wakeMs);
  ctl.tick(1);
}

describe('lion-dance model', () => {
  it('opens asleep with the prompt as the Speaker prompt; any tap wakes it ("Lân thức dậy rồi!")', () => {
    const { ctl, log, said, sfx } = setup();
    ctl.start();
    expect(ctl.phase).toBe('asleep');
    expect(log).toContain('sleep');
    expect(log).toContain('prompt:prompt');
    expect(said).toEqual(['prompt']);
    ctl.tapAnywhere({ x: 10, y: 10 });
    expect(ctl.phase).toBe('waking');
    expect(log).toContain('wake');
    expect(said).toContain('wake');
    expect(sfx).toContain('sfx.yawn');
    run(ctl, T.wakeMs);
    expect(ctl.phase).toBe('dance');
  });

  it('an instrument tap while asleep sounds, strikes and wakes (and counts)', () => {
    const { ctl, log, hits } = setup();
    ctl.start();
    ctl.tapInstrument('drum');
    expect(hits).toEqual(['sfx.drum']);
    expect(log).toContain('strike:drum');
    expect(ctl.phase).toBe('waking');
    expect(ctl.energy).toBe(1);
    // While waking, taps sound and count but the lion waits.
    ctl.tapInstrument('gong');
    expect(log.filter((l) => l.startsWith('move:'))).toEqual([]);
    expect(ctl.energy).toBe(2);
  });

  it('drum tempo: an even beat hops, ≥ 3 fast taps dance wild ("Nhanh quá!" ≤ once / 8 s), slow taps sway', () => {
    const { ctl, log, said } = setup();
    awake(ctl);
    run(ctl, T.restGapMs + 1);
    ctl.tapInstrument('drum');
    expect(ctl.lastMove).toBe(CLIPS.hop);
    ctl.tick(200);
    ctl.tapInstrument('drum');
    expect(ctl.lastMove).toBe(CLIPS.hop);
    ctl.tick(200);
    ctl.tapInstrument('drum');
    expect(ctl.lastMove).toBe(CLIPS.hopWild);
    expect(said.filter((s) => s === 'fast')).toHaveLength(1);
    ctl.tick(200);
    ctl.tapInstrument('drum');
    expect(said.filter((s) => s === 'fast')).toHaveLength(1);
    // slow: three taps 1.2 s apart
    run(ctl, T.restGapMs + 1);
    for (let i = 0; i < 3; i++) {
      ctl.tapInstrument('drum');
      run(ctl, 1200);
    }
    expect(log.filter((l) => l === `move:${CLIPS.sway}`)).toHaveLength(1);
    expect(said).toContain('slow');
  });

  it('fast drumming alternates "tùng" and the rim "cắc"', () => {
    const { ctl, hits } = setup();
    awake(ctl);
    hits.length = 0;
    for (let i = 0; i < 5; i++) {
      ctl.tapInstrument('drum');
      ctl.tick(150);
    }
    expect(hits).toContain('sfx.rim');
    expect(hits).toContain('sfx.drum');
  });

  it('gong bows with a blink, cymbals shake, the lion nuzzles with a blink; reduced motion never shakes or dances wild', () => {
    const { ctl, log } = setup();
    awake(ctl);
    ctl.tapInstrument('gong');
    expect(log).toContain(`move:${CLIPS.bow}+blink`);
    ctl.tapInstrument('cymbals');
    expect(log).toContain(`move:${CLIPS.shake}`);
    ctl.tapLion();
    expect(log).toContain(`move:${CLIPS.nuzzle}+blink`);
    expect(tapMove('cymbals', true).move).toBe(CLIPS.happy);
    expect(drumMove([0, 100, 200], T, true).move).toBe(CLIPS.hop);
    expect(drumMove([0, 100, 200], T, false).move).toBe(CLIPS.hopWild);
  });

  it('two taps in one frame: both sound, the later tap’s move wins', () => {
    const { ctl, hits } = setup();
    awake(ctl);
    hits.length = 0;
    ctl.tapInstrument('drum');
    ctl.tapInstrument('gong');
    expect(hits).toEqual(['sfx.drum', 'sfx.gong']);
    expect(ctl.lastMove).toBe(CLIPS.bow);
  });

  it('a lantern swings and adds half; the lanterns light one by one; names play only when the voice is quiet', () => {
    const { ctl, log, said } = setup();
    awake(ctl);
    const before = ctl.energy;
    ctl.tapLantern(3);
    expect(log).toContain('lantern:3');
    expect(ctl.energy).toBe(before + WORLD.lanternEnergy);
    expect(said).toContain('name.lantern');
    expect(litFor(0)).toBe(0);
    expect(litFor(WORLD.energyFull / LANTERNS)).toBe(1);
    expect(litFor(WORLD.energyFull)).toBe(LANTERNS);
    const quiet = setup({ busy: true });
    awake(quiet.ctl);
    quiet.ctl.tapLantern(0);
    expect(quiet.said.filter((s) => s.startsWith('name.'))).toEqual([]);
  });

  it('about 30 taps fill the energy: the finale runs in order, is never cut short, every tap is a firework; then the reset and a new show', () => {
    const { ctl, log, said, fireworks, sfx } = setup();
    awake(ctl);
    let taps = 1;
    const kinds: InstrumentId[] = ['drum', 'gong', 'cymbals'];
    while (ctl.phase === 'dance' && taps < 60) {
      run(ctl, 400);
      ctl.tapInstrument(kinds[taps % 3]!);
      taps++;
    }
    expect(taps).toBeGreaterThanOrEqual(25);
    expect(taps).toBeLessThanOrEqual(40);
    expect(ctl.phase).toBe('finale');
    expect(ctl.lit).toBe(LANTERNS);
    expect(ctl.takesEveryTap).toBe(true);
    // A tap on an instrument or the lion moves nothing in the finale; a background tap is a firework at its point.
    const moves = log.filter((l) => l.startsWith('move:')).length;
    ctl.tapLion();
    ctl.tapAnywhere({ x: 300, y: 200 });
    expect(log.filter((l) => l.startsWith('move:')).length).toBe(moves);
    expect(fireworks).toContainEqual({ x: 300, y: 200 });
    run(ctl, T.finaleMs - 100);
    expect(ctl.phase).toBe('finale');
    const order = log.filter((l) => l.startsWith('finale:'));
    expect(order).toEqual(['finale:rear', 'finale:catch', 'finale:chew', 'finale:happy', 'finale:sunset']);
    expect(said).toContain('catch');
    expect(said).toContain('new-year');
    expect(sfx).toContain('sfx.chomp');
    expect(fireworks.filter((f) => f === undefined)).toHaveLength(WORLD.autoFireworks);
    ctl.tick(100);
    expect(ctl.phase).toBe('reset');
    expect(log).toContain('reset:bow');
    for (let t = 0; t < T.resetMs; t += 100) ctl.tick(100);
    expect(log).toContain('reset:lie');
    expect(ctl.phase).toBe('asleep');
    expect(ctl.energy).toBe(0);
    expect(ctl.lit).toBe(0);
    expect(log.at(-1)).toBe('sleep');
  });

  it('idle: blinks and fidgets while dancing, never during a move', () => {
    const { ctl, log } = setup();
    awake(ctl);
    for (let t = 0; t < T.fidgetMaxMs + 2000; t += 100) ctl.tick(100);
    expect(log).toContain('blink');
    expect(log.some((l) => l.startsWith('fidget:'))).toBe(true);
    expect(pickFidget(0)).toBe(CLIPS.look);
    expect(pickFidget(0.99)).toBe(CLIPS.creep);
  });

  it('the idle hint bounces the drum and says the prompt, at most hintMax times per quiet stretch; a tap restarts it', () => {
    const { ctl, log, said } = setup();
    ctl.start();
    for (let t = 0; t < T.idleHintMs * (T.hintMax + 2); t += 100) ctl.tick(100);
    expect(log.filter((l) => l === 'hint')).toHaveLength(T.hintMax);
    expect(said.filter((s) => s === 'prompt')).toHaveLength(1 + T.hintMax);
    ctl.tapAnywhere({ x: 0, y: 0 });
    run(ctl, T.wakeMs);
    for (let t = 0; t < T.idleHintMs + 100; t += 100) ctl.tick(100);
    expect(log.filter((l) => l === 'hint')).toHaveLength(T.hintMax + 1);
  });

  it('snapshot: kept while dancing with energy; a resume starts awake with its lanterns lit; bad partials start fresh', () => {
    const { ctl } = setup();
    awake(ctl);
    ctl.tapInstrument('drum');
    expect(ctl.hasProgress).toBe(true);
    const p = ctl.progress();
    expect(p).toEqual({ questionIndex: 0, partial: { energy: ctl.energy, phase: 'dance' } });
    const r = resumeShow(p);
    expect(r).toEqual({ energy: ctl.energy, phase: 'dance' });
    const again = setup({ resume: { energy: 12, phase: 'dance' } });
    again.ctl.start();
    expect(again.ctl.phase).toBe('dance');
    expect(again.ctl.lit).toBe(litFor(12));
    expect(again.log).toContain('stand');
    expect(again.log).toContain(`lit:${litFor(12)}`);
    expect(resumeShow(null)).toBeNull();
    expect(resumeShow({ questionIndex: 1, partial: { energy: 3, phase: 'dance' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: { energy: 3, phase: 'finale' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: { energy: 0, phase: 'dance' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: { energy: WORLD.energyFull, phase: 'dance' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: { energy: Number.NaN, phase: 'dance' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: { phase: 'dance' } })).toBeNull();
    expect(resumeShow({ questionIndex: 0, partial: [] })).toBeNull();
    const asleep = setup();
    asleep.ctl.start();
    expect(asleep.ctl.hasProgress).toBe(false);
  });

  it('stop: nothing happens afterwards', () => {
    const { ctl, log, hits } = setup();
    ctl.start();
    ctl.stop();
    const n = log.length;
    ctl.tapInstrument('drum');
    run(ctl, T.idleHintMs * 2);
    expect(log.length).toBe(n);
    expect(hits).toEqual([]);
  });
});
