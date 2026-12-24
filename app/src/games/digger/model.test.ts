// Construction show rules run without a scene, renderer, device or wall clock (spec-may-xuc).
import { describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../core/rng.ts';
import {
  createDiggerController, DIGGER_CUES, DIGGER_LINES, DIGGER_MOVE_MS, resumeDigger,
  type DiggerAudio, type DiggerController, type DiggerMove, type DiggerOptions,
  type DiggerTarget, type DiggerView,
} from './model.ts';

const TARGETS = ['pile', 'excavator', 'truck', 'roller', 'crane', 'shiba', 'river', 'ground'] as const;
const MOVES = [
  'scoop', 'scoop', 'scoop', 'dump', 'roll', 'roll', 'roll', 'span', 'span', 'span',
] as const;
const COUNTS = ['vo.digger.count.one', 'vo.digger.count.two', 'vo.digger.count.three'];

function setup(options: Partial<Pick<DiggerOptions, 'rng' | 'reduced' | 'resume'>> = {}) {
  let busy = false;
  const audio = {
    sfx: vi.fn<DiggerAudio['sfx']>(), say: vi.fn<DiggerAudio['say']>(), setPrompt: vi.fn<DiggerAudio['setPrompt']>(),
    get voiceBusy() { return busy; },
  };
  const view = {
    site: vi.fn<DiggerView['site']>(), move: vi.fn<DiggerView['move']>(), react: vi.fn<DiggerView['react']>(),
    hint: vi.fn<DiggerView['hint']>(), dirt: vi.fn<DiggerView['dirt']>(),
  };
  const controller = createDiggerController({ audio, view, rng: () => 0, reduced: false, ...options });
  controller.start();
  return { controller, view, audio, setBusy(value: boolean) { busy = value; } };
}

function build(controller: DiggerController, through: number = MOVES.length): void {
  for (const name of MOVES.slice(0, through)) {
    const target = controller.state.nextTarget;
    expect(target).not.toBeNull();
    controller.tap(target!);
    controller.update(DIGGER_MOVE_MS[name]);
  }
}

function jsonRoundTrip(value: unknown): unknown {
  return JSON.parse(JSON.stringify(value)) as unknown;
}

describe('digger show', () => {
  it('Scoop: tapping the pile starts scoop/swing/drop, pours from the posed bucket and voices the count', () => {
    const { controller, view, audio } = setup();
    expect(controller.tap('pile')).toBe('puff');
    expect(view.react).toHaveBeenCalledExactlyOnceWith('pile', 'puff');
    expect(audio.sfx).toHaveBeenCalledExactlyOnceWith('sfx.digger.engine', 'pile');
    expect(view.move).toHaveBeenLastCalledWith({ name: 'scoop', number: 1, durationMs: 2400, progress: 0, speed: 1 });
    const dropMs = DIGGER_MOVE_MS.scoop * DIGGER_CUES.drop;
    controller.update(dropMs - 1);
    expect(view.dirt).not.toHaveBeenCalled();
    expect(controller.state.revealedSurprise).toBe('bone');
    controller.update(1);
    expect(view.move).toHaveBeenLastCalledWith(expect.objectContaining({ progress: DIGGER_CUES.drop }));
    expect(view.move.mock.invocationCallOrder.at(-1)).toBeLessThan(view.dirt.mock.invocationCallOrder[0]!);
    expect(view.dirt).toHaveBeenCalledExactlyOnceWith('excavator', 18);
    expect(controller.state.scoops).toBe(0);
    controller.update(2400 - dropMs);
    expect(controller.state.scoops).toBe(1);
    expect(audio.say.mock.calls.flat()).toEqual(['vo.digger.name.excavator', 'vo.digger.count.one']);
  });

  it('Impatient taps: five fast pile taps buffer two, boost without a pose jump, and all puff and sound', () => {
    const { controller, view, audio } = setup();
    controller.tap('pile');
    controller.update(400);
    const before = view.move.mock.lastCall![0].progress;
    for (let tap = 0; tap < 4; tap++) expect(controller.tap('pile')).toBe('puff');
    expect(controller.state.queued).toBe(2);
    expect(view.react.mock.calls).toEqual(Array.from({ length: 5 }, () => ['pile', 'puff']));
    expect(audio.sfx.mock.calls.slice(-2)).toEqual([['sfx.digger.tap', 'pile'], ['sfx.digger.tap', 'pile']]);
    expect(audio.sfx).toHaveBeenCalledTimes(5);
    expect(view.move.mock.lastCall![0]).toMatchObject({ progress: before, speed: 2 });
    controller.update(300);
    expect(view.move.mock.lastCall![0].progress).toBeCloseTo(1000 / 2400);
    controller.update(700);
    expect(controller.state).toMatchObject({ scoops: 1, queued: 1 });
    controller.update(1200 + 2400);
    expect(controller.state).toMatchObject({ step: 'dump', scoops: 3, queued: 0, nextTarget: 'truck' });
    expect(view.dirt).toHaveBeenCalledTimes(3);
    expect(audio.say.mock.calls.flat().filter((line) => line.includes('.count.'))).toEqual(COUNTS);
  });

  it('Out of turn: tapping the crane in dig honks and wiggles without changing the step or occupying the queue', () => {
    const { controller, view, audio } = setup();
    const before = controller.progress();
    expect(controller.tap('crane')).toBe('wiggle');
    expect(view.react).toHaveBeenCalledExactlyOnceWith('crane', 'wiggle');
    expect(audio.sfx).toHaveBeenCalledExactlyOnceWith('sfx.digger.honk', 'crane');
    expect(controller.progress()).toEqual(before);
    expect(view.move).not.toHaveBeenCalled();
    controller.tap('pile');
    controller.tap('crane');
    expect(controller.state).toMatchObject({ step: 'dig', queued: 0 });
  });

  it('Nobody taps: the excavator glows within 1.5 s and bounces at 8 s with the exact invitation', () => {
    const { controller, audio, view } = setup();
    controller.update(1500);
    expect(view.hint).toHaveBeenCalledExactlyOnceWith('excavator', 'glow');
    controller.update(6499);
    expect(audio.say).not.toHaveBeenCalled();
    controller.update(1);
    const line = 'vo.digger.prompt.dig';
    expect(view.hint).toHaveBeenLastCalledWith('excavator', 'bounce');
    expect(audio.say).toHaveBeenCalledExactlyOnceWith(line);
    expect(DIGGER_LINES[line]).toBe('Xoài ơi, chạm máy xúc nào!');
  });

  it('Sixty seconds without taps produce only gentle hints, never autoplay or sound effects', () => {
    const { controller, view, audio } = setup();
    const before = controller.progress();
    let lastVisualAt = 0;
    for (let now = 20; now <= 60_000; now += 20) {
      const hintCount = view.hint.mock.calls.length;
      controller.update(20);
      if (view.hint.mock.calls.length > hintCount) lastVisualAt = now;
      expect(now - lastVisualAt).toBeLessThanOrEqual(1500);
    }
    expect(controller.progress()).toEqual(before);
    expect(audio.say.mock.calls).toEqual([['vo.digger.prompt.dig'], ['vo.digger.prompt.dig']]);
    expect(view.move).not.toHaveBeenCalled();
    expect(view.react).not.toHaveBeenCalled();
    expect(audio.sfx).not.toHaveBeenCalled();
  });

  it('Leave mid-show: Home with two spans resumes on the flat road and exactly two spans', () => {
    const original = setup();
    build(original.controller, 9);
    expect(original.controller.hasProgress).toBe(true);
    const { controller, view, audio } = setup({ resume: jsonRoundTrip(original.controller.progress()), rng: () => 0.99 });
    expect(view.site).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      step: 'bridge', scoops: 3, dumped: true, passes: 3, spans: 2, nextTarget: 'crane',
    }));
    expect(audio.setPrompt).toHaveBeenLastCalledWith('vo.digger.prompt.bridge');
    expect(view.move).not.toHaveBeenCalled();
    expect(view.dirt).not.toHaveBeenCalled();
    controller.tap('crane');
    controller.update(DIGGER_MOVE_MS.span);
    expect(controller.state).toMatchObject({ step: 'convoy', spans: 3 });
  });

  it('Ten taps on the glowing machines build the site, then the convoy honks, resets and starts the next show', () => {
    const { controller, view, audio } = setup();
    const first = controller.progress().partial.surprise;
    build(controller);
    expect(controller.state).toMatchObject({ step: 'convoy', scoops: 3, dumped: true, passes: 3, spans: 3, nextTarget: null });
    expect(view.move.mock.calls.filter(([move]) => move.progress === 0).map(([move]) => move.name)).toEqual([...MOVES, 'convoy']);
    expect(view.dirt.mock.calls.filter(([from]) => from === 'truck')).toEqual([['truck', 52]]);
    expect(audio.sfx.mock.calls.filter(([id]) => id === 'sfx.digger.clack')).toHaveLength(3);
    expect(audio.say.mock.calls.flat().filter((line) => line.includes('.count.'))).toEqual([...COUNTS, ...COUNTS]);
    expect(controller.tap('truck')).toBe('honk');
    controller.update(DIGGER_MOVE_MS.convoy - 1);
    expect(controller.state.step).toBe('convoy');
    const names = audio.say.mock.calls.flat().filter((line) => line.includes('.name.'));
    expect(names).toEqual(['vo.digger.name.excavator', 'vo.digger.name.truck', 'vo.digger.name.roller', 'vo.digger.name.crane', 'vo.digger.name.bridge']);
    expect(audio.sfx.mock.calls.filter(([id]) => id === 'sfx.digger.honk').map(([, target]) => target))
      .toEqual(['truck', 'excavator', 'truck', 'roller', 'crane']);
    controller.update(1);
    expect(controller.state.step).toBe('reset');
    expect(view.move).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'reset', progress: 0 }));
    controller.update(DIGGER_MOVE_MS.reset);
    expect(controller.state).toMatchObject({ step: 'dig', scoops: 0, dumped: false, passes: 0, spans: 0, revealedSurprise: null });
    expect(controller.progress().partial.surprise).not.toBe(first);
    controller.tap('excavator');
    expect(view.move).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'scoop', number: 1, progress: 0 }));
  });

  it.each([['bone', 0.1, 1], ['shell', 0.5, 2], ['duck', 0.99, 3]] as const)(
    'reveals %s on exactly the designated scoop, without showing later surprises early', (surprise, random, scoop) => {
      const { controller, view } = setup({ rng: () => random });
      for (let number = 1; number <= 3; number++) {
        controller.tap('pile');
        const reveal = DIGGER_CUES.reveal * DIGGER_MOVE_MS.scoop;
        controller.update(reveal - 1);
        expect(controller.state.revealedSurprise).toBe(number > scoop ? surprise : null);
        controller.update(1);
        expect(controller.state.revealedSurprise).toBe(number >= scoop ? surprise : null);
        expect(view.move.mock.lastCall![0].progress).toBeCloseTo(DIGGER_CUES.reveal);
        controller.update(DIGGER_MOVE_MS.scoop - reveal);
      }
      const sites = view.site.mock.calls.map(([site]) => site.revealedSurprise);
      expect(sites.filter((value, index) => value && !sites[index - 1])).toEqual([surprise]);
    },
  );

  it('A buffered next machine can speed up the dump without letting a later step jump the queue', () => {
    const { controller, view } = setup();
    build(controller, 3);
    controller.tap('truck');
    expect(controller.state.nextTarget).toBe('roller');
    expect(controller.tap('crane')).toBe('wiggle');
    controller.tap('roller');
    expect(view.move.mock.lastCall![0]).toMatchObject({ name: 'dump', progress: 0, speed: 2 });
    controller.update(DIGGER_MOVE_MS.dump / 2 + DIGGER_MOVE_MS.roll * 0.2);
    expect(controller.state).toMatchObject({ step: 'roll', dumped: true, queued: 0, passes: 0 });
    expect(view.move.mock.lastCall![0]).toMatchObject({ name: 'roll', progress: 0.2, speed: 1 });
  });

  it('Reduced motion replaces a wiggle with a nod and uses fewer dirt clumps', () => {
    const { controller, view, audio } = setup({ reduced: true });
    expect(controller.state.reduced).toBe(true);
    expect(controller.tap('crane')).toBe('nod');
    expect(audio.sfx).toHaveBeenLastCalledWith('sfx.digger.honk', 'crane');
    build(controller, 4);
    expect(view.dirt.mock.calls).toEqual([['excavator', 5], ['excavator', 5], ['excavator', 5], ['truck', 8]]);
  });

  it('Repeat taps never interrupt a busy voice, counts wait for quiet, and naming respects the cooldown', () => {
    const { controller, audio, setBusy } = setup();
    controller.tap('pile');
    setBusy(true);
    controller.tap('pile');
    controller.tap('pile');
    controller.update(2400);
    expect(audio.say.mock.calls.flat()).toEqual(['vo.digger.name.excavator']);
    setBusy(false);
    controller.update(1);
    expect(audio.say).toHaveBeenLastCalledWith('vo.digger.count.one');
    controller.update(1);
    expect(audio.say).toHaveBeenLastCalledWith('vo.digger.count.two');
    controller.tap('truck');
    controller.update(698);
    expect(audio.say.mock.calls.flat()).not.toContain('vo.digger.name.truck');
    controller.update(700);
    expect(audio.say).toHaveBeenLastCalledWith('vo.digger.name.truck');
    for (const line of Object.values(DIGGER_LINES)) {
      expect(line.split(/\s+/u).length).toBeLessThanOrEqual(8);
      expect(line).not.toMatch(/\bsai\b/iu);
    }
  });

  it('Sixty seconds of wild taps across all eight targets always react synchronously and never jam the show', () => {
    const { controller, view, audio } = setup({ rng: mulberry32(1984) });
    const random = mulberry32(2026);
    const seen = new Set<DiggerTarget>();
    for (let time = 0; time < 60_000; time += 40) {
      const target = TARGETS[Math.floor(random() * TARGETS.length)]!;
      seen.add(target);
      const effects = audio.sfx.mock.calls.length;
      const reactions = view.react.mock.calls.length;
      const reaction = controller.tap(target);
      expect(view.react.mock.calls).toHaveLength(reactions + 1);
      expect(view.react).toHaveBeenLastCalledWith(target, reaction);
      expect(audio.sfx.mock.calls).toHaveLength(effects + 1);
      controller.update(40);
      const snapshot = controller.progress();
      expect(resumeDigger(snapshot)).toEqual(snapshot.partial);
    }
    expect(seen.size).toBe(TARGETS.length);
    expect(view.move.mock.calls.filter(([move]) => move.name === 'reset' && move.progress === 1).length).toBeGreaterThanOrEqual(2);
    expect(view.move.mock.calls.every(([{ progress }]) => progress >= 0 && progress <= 1)).toBe(true);
  });

  it('3D unavailable: a sprite-only view port can drive every move with no WebGL or 3D assets', () => {
    const spritePoses = new Map<string, number>();
    const view: DiggerView = {
      site() {}, react() {}, hint() {}, dirt() {},
      move({ name, progress }) { spritePoses.set(name, Math.round(11 * progress)); },
    };
    const audio: DiggerAudio = { sfx() {}, say() {}, setPrompt() {}, voiceBusy: false };
    const controller = createDiggerController({ view, audio, rng: () => 0, reduced: false });
    controller.start();
    build(controller);
    controller.update(DIGGER_MOVE_MS.convoy + DIGGER_MOVE_MS.reset);
    expect([...spritePoses]).toEqual(['scoop', 'dump', 'roll', 'span', 'convoy', 'reset'].map((name) => [name, 11]));
    expect(controller.state.step).toBe('dig');
  });
});

describe('digger snapshots', () => {
  it('round-trips at rest and mid-move through every step, including the finale and reset', () => {
    const { controller, view } = setup();
    function check(): void {
      const snapshot = jsonRoundTrip(controller.progress());
      const resumed = setup({ resume: snapshot, rng: () => 0.99 });
      expect(resumed.controller.progress()).toEqual(snapshot);
      expect(resumed.controller.state).toEqual(controller.state);
      expect(resumed.view.site).toHaveBeenCalledExactlyOnceWith(controller.state);
      if (controller.progress().partial.move) {
        const pose: DiggerMove = view.move.mock.lastCall![0];
        expect(resumed.view.move).toHaveBeenCalledExactlyOnceWith(pose);
      } else expect(resumed.view.move).not.toHaveBeenCalled();
      expect(resumed.audio.say).not.toHaveBeenCalled();
      expect(resumed.audio.sfx).not.toHaveBeenCalled();
    }
    for (const name of MOVES) {
      check();
      controller.tap(controller.state.nextTarget!);
      controller.update(DIGGER_MOVE_MS[name] * 0.75);
      check();
      controller.update(DIGGER_MOVE_MS[name] * 0.25);
    }
    for (const name of ['convoy', 'reset'] as const) {
      controller.update(DIGGER_MOVE_MS[name] / 2);
      check();
      controller.update(DIGGER_MOVE_MS[name] / 2);
    }
    check();
  });

  it('preserves queued work and visible surprises, without replaying dirt already dropped', () => {
    const original = setup();
    original.controller.tap('pile');
    original.controller.tap('pile');
    original.controller.tap('pile');
    original.controller.update(1000);
    const snapshot = original.controller.progress();
    const { controller, view } = setup({ resume: jsonRoundTrip(snapshot) });
    expect(controller.state).toMatchObject({ revealedSurprise: 'bone', queued: 2 });
    expect(view.move.mock.lastCall![0].progress).toBeCloseTo(2000 / 2400);
    controller.update(200 + 1200 + 2400);
    expect(view.dirt).toHaveBeenCalledTimes(2);
    expect(controller.state).toMatchObject({ step: 'dump', scoops: 3 });
    snapshot.partial.move!.elapsedMs = 0;
    expect(original.controller.progress().partial.move!.elapsedMs).toBe(2000);
  });

  it('rejects malformed or impossible snapshots and starts a fresh show', () => {
    const base = setup().controller.progress().partial;
    const envelope = (fields: Record<string, unknown>) => ({ questionIndex: 0, partial: { ...base, ...fields } });
    const bad = [
      null, 'dig', [], { questionIndex: 1, partial: base }, { questionIndex: 0, partial: null },
      envelope({ v: 2 }), envelope({ built: -1 }), envelope({ built: 1.5 }), envelope({ built: 11 }),
      envelope({ surprise: 'stick' }), envelope({ surpriseScoop: 4 }), envelope({ surpriseScoop: Number.NaN }),
      envelope({ queued: 1 }), envelope({ built: 10 }), envelope({ move: [] }),
      envelope({ move: { name: 'dump', elapsedMs: 0 } }), envelope({ move: { name: 'scoop', elapsedMs: -1 } }),
      envelope({ move: { name: 'scoop', elapsedMs: 2400 } }), envelope({ move: { name: 'scoop', elapsedMs: Infinity } }),
      envelope({ queued: 3, move: { name: 'scoop', elapsedMs: 0 } }),
      envelope({ built: 9, queued: 1, move: { name: 'span', elapsedMs: 100 } }),
      envelope({ built: 10, queued: 1, move: { name: 'convoy', elapsedMs: 100 } }),
    ];
    for (const resume of bad) {
      expect(resumeDigger(resume)).toBeNull();
      const { controller } = setup({ resume, rng: () => 0.99 });
      expect(controller.progress().partial).toEqual({ ...base, surprise: 'duck', surpriseScoop: 3 });
    }
  });

  it('zero, negative and non-finite frame deltas do not advance a move', () => {
    const { controller, view } = setup();
    controller.tap('pile');
    const before = controller.progress();
    for (const delta of [0, -1, Infinity, -Infinity, NaN]) controller.update(delta);
    expect(controller.progress()).toEqual(before);
    expect(view.move).toHaveBeenCalledTimes(1);
  });
});
