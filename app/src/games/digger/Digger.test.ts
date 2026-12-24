import { afterEach, describe, expect, it, vi } from 'vitest';
import { DIGGER_CUES, DIGGER_MACHINES, DIGGER_MOVE_MS, DIGGER_SFX, DIGGER_VIS as V } from '../../content/games/digger';
import { Tokens } from '../../core/tokens';
import type { ToyParticleEmission } from '../../core/toy-stage';
import { Digger } from './Digger';
import { diggerArt } from './art';
import { createMotion } from './motion';
import { projector } from './render';
import type { DiggerMove, DiggerSite } from './model';
import type { Choreography } from './motion';

const fake = vi.hoisted(() => {
  const silent = vi.fn();
  const pos = { excavator: 150, pile: 250, truck: 350, roller: 470, shiba: 650, crane: 800 };
  const drum = [-4, 0, 1];
  const render = () => ({
    apply: vi.fn(), setVisible: vi.fn(),
    hit: (id: keyof typeof pos) => ({ x: pos[id] - 25, y: 275, w: 50, h: 50 }),
    point: vi.fn((marker: string, out: number[]) => {
      const joint = marker === 'bucket' ? [2, 3, 4] : marker === 'bed' ? [2, 3, 1] : marker === 'drum' ? drum : [4, 4, 3];
      for (let i = 0; i < 3; i++) out[i] = joint[i]!;
      return true;
    }),
  });
  const emissions: ToyParticleEmission[] = [];
  const stage = { image: { setDepth: silent }, update: vi.fn(), dispose: vi.fn(), setPaused: vi.fn(),
    particles: () => ({ emit: (emission: ToyParticleEmission) => emissions.push(structuredClone(emission)) }) };
  return { render: render(), sprites: render(), stage, emissions, drum, press: undefined as ((point: { x: number; y: number }) => void) | undefined,
    speechEnded: undefined as (() => void) | undefined, voiceBusy: false, invite: vi.fn(),
    complete: vi.fn(), note: vi.fn(), say: vi.fn(), prompt: vi.fn(), clearPrompt: vi.fn(), reduced: false,
    crop: vi.fn(), alpha: vi.fn(), disc: vi.fn(), canvasOnly: false, available: true, stagePromise: Promise.resolve(stage) as Promise<typeof stage | null> };
});

vi.mock('../mini-game-base', () => ({ MiniGameBase: class {
  readonly seed = 2;
  resumeAt: unknown;
  reduced = false;
  readonly callbacks = new Map<string, () => void>();
  readonly cameras = { main: { setBackgroundColor: vi.fn() } };
  readonly game = { renderer: fake.canvasOnly ? {} : { gl: {} } };
  readonly cache = { binary: { get: () => fake.available ? new ArrayBuffer(8) : undefined } };
  readonly textures = { exists: () => true };
  readonly add = {
    image: () => {
      const image = { frame: { width: 1024, height: 768 }, setOrigin: () => image, setDepth: () => image,
        setDisplaySize: () => image, setVisible: () => image, setCrop: fake.crop,
        setAlpha: (value: number) => { fake.alpha(value); return image; } };
      return image;
    },
    graphics: () => {
      const graphics = { setDepth: () => graphics, clear: () => graphics, fillStyle: () => graphics, fillCircle: () => graphics,
        lineStyle: () => graphics, strokeEllipse: () => graphics, lineBetween: () => graphics,
        fillEllipse: (...args: number[]) => { fake.disc(...args); return graphics; } };
      return graphics;
    },
  };
  readonly events = {
    on: (event: string, fn: () => void, ctx: object) => { this.callbacks.set(event, fn.bind(ctx)); return this.events; },
    once: (event: string, fn: () => void, ctx: object) => this.events.on(event, fn, ctx),
    off: (event: string) => { this.callbacks.delete(event); return this.events; },
  };
  startFreePlay = fake.complete;
  acceptResume = vi.fn();
  inviteParent = fake.invite;
  snapshot = () => ({ v: 1, ...(this as unknown as { progress(): object }).progress() });
} }));
vi.mock('../../core/audio-director', () => ({ audio: { note: fake.note, say: fake.say, setPrompt: fake.prompt, clearPrompt: fake.clearPrompt,
  fadeOutMusic: vi.fn(), stopNotes: vi.fn(), get voiceBusy() { return fake.voiceBusy; } } }));
vi.mock('../../core/bus', () => ({ bus: { scoped: () => ({ on: (event: string, listener: () => void) => {
  if (event === 'speech:ended') fake.speechEnded = listener;
} }) } }));
vi.mock('../../core/reduced-motion', () => ({ prefersReducedMotion: () => fake.reduced }));
vi.mock('../../core/input/tap-router', () => ({ createTapRouter: () => ({
  add: ({ onPress }: { onPress: NonNullable<typeof fake.press> }) => { fake.press = onPress; },
}) }));
vi.mock('../../core/toy-stage', () => ({ createToyStage: () => fake.stagePromise }));
vi.mock('./render', async (original) => ({
  ...(await original<typeof import('./render')>()), makeSpriteRender: () => fake.sprites, makeStageRender: () => fake.render,
}));

class TestScene extends Digger {
  boot(): void { this.build(); }
  saved() { return this.leaveSnapshot(); }
}

function open(resume?: object): TestScene {
  vi.stubGlobal('window', {});
  const scene = new TestScene();
  if (resume) Object.assign(scene, { resumeAt: resume });
  scene.boot();
  return scene;
}
const flush = async (): Promise<void> => { await Promise.resolve(); await Promise.resolve(); };
const tap = (x: number, y = 300) => fake.press?.({ x, y });
const play = (scene: TestScene, ms: number): void => {
  for (let time = 0; time < ms; time += 20) scene.update(time, Math.min(20, ms - time));
};
const emit = (scene: TestScene, event: string): void => (scene as unknown as { callbacks: Map<string, () => void> }).callbacks.get(event)?.();
const frame = (): Choreography => fake.render.apply.mock.lastCall?.[0] as Choreography;
const move = (name: DiggerMove['name'], progress: number, number = 1): DiggerMove => ({ name, progress, number, speed: 1, durationMs: DIGGER_MOVE_MS[name] });
const site = (patch: Partial<DiggerSite> = {}): DiggerSite => ({ step: 'dig', scoops: 0, dumped: false, passes: 0, spans: 0,
  revealedSurprise: null, nextTarget: 'excavator', queued: 0, reduced: false, ...patch });
const savedAt = (built: number) => ({ questionIndex: 0, partial: { v: 1, built, surprise: 'duck', surpriseScoop: 2, queued: 0, move: null } });
const project = projector(diggerArt.camera);
const projected = (x: number, y: number, z: number) => {
  const point = { x: 0, y: 0 };
  project(x, y, z, point);
  return point;
};
const flightMs = ({ at, floorZ, velocity, gravity }: ToyParticleEmission) => {
  const vertical = velocity[2];
  return (vertical + Math.sqrt(vertical ** 2 + 2 * gravity! * (at[2] - floorZ!))) / gravity! * V.math.msPerSecond;
};

afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  fake.stagePromise = Promise.resolve(fake.stage);
  fake.emissions.length = 0;
  fake.drum[0] = -4;
  fake.voiceBusy = false;
  fake.speechEnded = undefined;
  fake.reduced = false;
  fake.canvasOnly = false;
});

describe('Digger scene', () => {
  it('waits for the ride name, then speaks the instruction before inviting the parent', () => {
    fake.voiceBusy = true;
    open();
    tap(800);
    fake.speechEnded?.();
    expect(fake.say).not.toHaveBeenCalled();
    expect(fake.invite).not.toHaveBeenCalled();
    fake.voiceBusy = false;
    fake.speechEnded?.();
    expect(fake.say).toHaveBeenCalledExactlyOnceWith('vo.digger.prompt.dig');
    expect(fake.invite).not.toHaveBeenCalled();
    fake.speechEnded?.();
    fake.speechEnded?.();
    expect(fake.invite).toHaveBeenCalledOnce();
  });

  it.each([true, false])('drops pending opening speech once the child starts digging (ride name busy: %s)', (busy) => {
    fake.voiceBusy = busy;
    const scene = open();
    fake.say.mockClear();
    fake.voiceBusy = true;
    tap(250);
    expect(scene.saved()?.partial.move?.name).toBe('scoop');
    fake.voiceBusy = false;
    fake.speechEnded?.();
    expect(fake.say).not.toHaveBeenCalledWith('vo.digger.prompt.dig');
    expect(fake.invite).not.toHaveBeenCalled();
  });

  it('moves the dig hint from the pile to the truck as soon as the third scoop starts', async () => {
    const scene = open(savedAt(2));
    await flush();
    play(scene, 20);
    const pile = frame().at.pile;
    expect(fake.disc.mock.lastCall?.slice(0, 2)).toEqual(Object.values(projected(pile.x, pile.y, 0)));
    tap(250);
    play(scene, 20);
    expect(scene.saved()?.partial).toMatchObject({ built: 2, move: { name: 'scoop' } });
    const truck = frame().at.truck;
    expect(fake.disc.mock.lastCall?.slice(0, 2)).toEqual(Object.values(projected(truck.x, truck.y, 0)));
  });

  it('crops the road to two projected drum positions, then shows the entire plate after the third pass', async () => {
    const scene = open(savedAt(4));
    await flush();
    tap(470);
    play(scene, 850);
    const width = (x: number) => projected(x, fake.drum[1]!, frame().at.roller.z).x;
    expect(fake.crop).toHaveBeenLastCalledWith(0, 0, width(-4), 768);
    fake.drum[0] = -2;
    play(scene, 150);
    expect(fake.crop).toHaveBeenLastCalledWith(0, 0, width(-2), 768);
    play(scene, DIGGER_MOVE_MS.roll - 1000);
    for (let pass = 0; pass < 2; pass++) { tap(470); play(scene, DIGGER_MOVE_MS.roll); }
    expect(frame().road).toBe(1);
    expect(fake.crop).toHaveBeenLastCalledWith(0, 0, 1024, 768);
  });

  it('reacts on wrong targets, glows, handles a padded pile tap, and stages every build cue and the finale', async () => {
    const scene = open();
    expect(fake.complete).toHaveBeenCalledOnce();
    await flush();
    expect(fake.sprites.setVisible).toHaveBeenCalledWith(false);
    tap(800);
    expect(fake.note).toHaveBeenLastCalledWith(DIGGER_SFX.honk, expect.any(Number));
    expect(scene.saved()?.partial.built).toBe(0);
    play(scene, Tokens.Timing.diggerHintMs);
    expect(fake.say).toHaveBeenLastCalledWith('vo.digger.prompt.dig');
    const pile = diggerArt.places.pile!;
    expect(fake.disc.mock.lastCall?.slice(0, 2)).toEqual(Object.values(projected(pile.x, pile.y, 0)));
    tap(250, 346);
    expect(scene.saved()?.partial.move?.name).toBe('scoop');
    play(scene, 700);
    expect(frame().arm.from).toBe('excavator.reach_in');
    play(scene, 1280);
    expect(frame().bedLoad).toBeGreaterThan(0);
    expect(fake.emissions).toHaveLength(21);
    const clump = fake.emissions[3]!;
    expect(clump).toMatchObject({ at: [2, 3, 4], floorZ: 1 });
    for (const scoop of fake.emissions.slice(3)) expect(scoop.lifeMs).toBeCloseTo(flightMs(scoop), 5);
    play(scene, 420);
    for (let i = 0; i < 2; i++) { tap(250); play(scene, DIGGER_MOVE_MS.scoop); }
    expect(frame().bedLoad).toBe(3);
    expect(frame().visible.pile).toBe(false);
    fake.emissions.length = 0;
    tap(350); play(scene, DIGGER_MOVE_MS.dump * V.dump.slide - 100);
    expect(frame().bedLoad).toBe(3);
    expect(fake.emissions).toHaveLength(0);
    play(scene, 850);
    expect(frame().bed).toBe(1);
    expect(frame().hole).toBeGreaterThan(0);
    expect(frame().bedLoad).toBeGreaterThan(0);
    expect(frame().bedSlide).toBeGreaterThan(0);
    expect(fake.emissions.length).toBeGreaterThan(20);
    play(scene, 650);
    expect(fake.emissions).toHaveLength(52);
    for (const dump of fake.emissions) expect(dump.lifeMs - flightMs(dump)).toBeGreaterThanOrEqual(Tokens.Timing.diggerDumpRollMs - .001);
    expect(frame().spring).toBeGreaterThan(0);
    expect(frame().bedLoad).toBe(0);
    expect(frame().hole).toBe(1);
    play(scene, DIGGER_MOVE_MS.dump / 2);
    for (let i = 0; i < 3; i++) {
      tap(470); play(scene, 850);
      expect(frame().roadAtDrum).toBe(true);
      expect(frame().at.excavator.x).toBeLessThan(diggerArt.places.excavator!.x);
      expect(fake.render.point).toHaveBeenCalledWith('drum', expect.any(Array));
      play(scene, DIGGER_MOVE_MS.roll - 850);
    }
    expect(frame().road).toBe(1);
    for (let i = 0; i < 3; i++) {
      tap(800); play(scene, 1600);
      expect(frame().carried).toBe(`span_${i + 1}`);
      play(scene, 1000);
    }
    expect(fake.note.mock.calls.filter(([id]) => id === DIGGER_SFX.clack)).toHaveLength(3);
    play(scene, 4800);
    const { excavator, truck, roller, crane } = frame().at;
    expect(roller.x).toBeGreaterThan(truck.x);
    expect(truck.x).toBeGreaterThan(excavator.x);
    expect(excavator.x).toBeGreaterThan(crane.x);
    play(scene, DIGGER_MOVE_MS.convoy - 4800);
    expect(fake.note.mock.calls.filter(([id]) => id === DIGGER_SFX.honk)).toHaveLength(5);
    play(scene, 440);
    expect(frame().at.pile.x).toBe(diggerArt.places.pile!.x);
    expect(frame().at.pile.scale).toBeGreaterThan(0);
    expect(fake.alpha.mock.lastCall?.[0]).toBeLessThan(1);
    expect(fake.alpha.mock.lastCall?.[0]).toBeGreaterThan(0);
    expect(fake.crop.mock.lastCall).toEqual([]);
    play(scene, DIGGER_MOVE_MS.reset - 440);
    expect(scene.saved()?.partial).toMatchObject({ built: 0, move: null });
  });

  it('starts at the committed ground and spans and poses a resumed lowering immediately; resolves no stage after shutdown', async () => {
    let resolve: (stage: typeof fake.stage) => void = () => {};
    fake.stagePromise = new Promise((accept) => { resolve = accept; });
    const scene = open({ questionIndex: 0, partial: { v: 1, built: 9, surprise: 'shell', surpriseScoop: 2, queued: 0,
      move: { name: 'span', elapsedMs: DIGGER_MOVE_MS.span * .8 } } });
    const fallback = fake.sprites.apply.mock.lastCall?.[0] as Choreography;
    expect(fallback.road).toBe(1);
    expect(fallback.at.span_2).toEqual(diggerArt.places.span_laid_2);
    expect(fallback.carried).toBe('span_3');
    expect(fake.say).not.toHaveBeenCalled();
    emit(scene, 'shutdown');
    resolve(fake.stage);
    await flush();
    expect(fake.stage.dispose).toHaveBeenCalledOnce();
    expect(fake.render.apply).not.toHaveBeenCalled();
  });

  it('freezes both runners on pause, plays on Canvas without a 3D error, and clears the speaker on shutdown', async () => {
    fake.canvasOnly = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    fake.reduced = true;
    const scene = open();
    await flush();
    tap(150);
    play(scene, 300);
    emit(scene, 'pause');
    const stopped = scene.saved();
    play(scene, 2000);
    expect(scene.saved()).toEqual(stopped);
    emit(scene, 'resume');
    play(scene, 2100);
    expect(scene.saved()?.partial.built).toBe(1);
    expect(fake.sprites.apply).toHaveBeenCalled();
    expect(fake.emissions).toHaveLength(0);
    expect(fake.sprites.setVisible).not.toHaveBeenCalledWith(false);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('WebGL unavailable'));
    warn.mockRestore();
    emit(scene, 'shutdown');
    expect(fake.clearPrompt).toHaveBeenCalledWith('vo.digger.prompt.dig');
  });
});

describe('authored motion', () => {
  it('never drives one machine into another, and keeps the road to the roller alone', () => {
    // Half width, reach behind and reach ahead of each chassis on the ground, in metres at scale 1.
    const size = { excavator: [1.15, 1.14, 1.14], truck: [1.09, 1.91, 1.95], roller: [1.08, 1.38, 1.55], crane: [1.13, 1.9, 1.98] } as const;
    const motion = createMotion(diggerArt.places, diggerArt.deck);
    const outline = (id: keyof typeof size, { x, y, yaw, scale }: { x: number; y: number; yaw: number; scale: number }) => {
      const [half, back, front] = size[id];
      return [[-half, -back], [half, -back], [half, front], [-half, front]].map(([side, ahead]) => [
        x + scale * (side! * Math.cos(yaw) + ahead! * Math.sin(yaw)), y + scale * (side! * Math.sin(yaw) - ahead! * Math.cos(yaw))] as const);
    };
    type Outline = ReturnType<typeof outline>;
    /** Separating axis test: how far two outlines reach into each other; negative is a gap. */
    const overlap = (one: Outline, two: Outline): number => Math.min(...[one, two].flatMap((box) => [0, 1].map((edge) => {
      const ax = box[edge + 1]![0] - box[edge]![0], ay = box[edge + 1]![1] - box[edge]![1];
      const along = (points: Outline) => points.map(([x, y]) => (x * ax + y * ay) / Math.hypot(ax, ay));
      const a = along(one), b = along(two);
      return Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b));
    })));
    const dumped = { scoops: 3, dumped: true } as const;
    const show: [DiggerMove['name'], number, DiggerSite][] = [
      ['dump', 1, site({ step: 'dump', scoops: 3 })],
      ...[1, 2, 3].map((number): [DiggerMove['name'], number, DiggerSite] => ['roll', number, site({ step: 'roll', ...dumped, passes: number - 1 })]),
      ['span', 1, site({ step: 'bridge', ...dumped, passes: 3 })],
      ['convoy', 1, site({ step: 'convoy', ...dumped, passes: 3, spans: 3 })],
      ['reset', 1, site({ step: 'reset', ...dumped, passes: 3, spans: 3 })],
    ];
    for (const [name, number, state] of show) {
      for (let share = 0; share <= 1; share += .01) {
        const { at, visible } = motion.sample(state, move(name, share, number));
        const seen = DIGGER_MACHINES.filter((id) => visible[id]).map((id) => [id, outline(id, at[id])] as const);
        for (const [index, [id, one]] of seen.entries()) for (const [other, two] of seen.slice(index + 1)) {
          expect(overlap(one, two), `${id} and ${other} during ${name} ${number} at ${share.toFixed(2)}`).toBeLessThan(.02);
        }
      }
    }
  });

  it('leaves the pit without a jump: the dump ends where the rolling starts', () => {
    const motion = createMotion(diggerArt.places, diggerArt.deck);
    const { at, arm } = structuredClone(motion.sample(site({ step: 'dump', scoops: 3 }), move('dump', 1)));
    const next = motion.sample(site({ step: 'roll', scoops: 3, dumped: true }), undefined);
    for (const id of ['excavator', 'truck', 'roller'] as const) {
      for (const key of ['x', 'y', 'yaw', 'scale'] as const) expect(next.at[id][key], `${id} ${key}`).toBeCloseTo(at[id][key], 6);
    }
    expect(arm.to).toBe('excavator.convoy');
    expect(next.arm.from).toBe('excavator.convoy');
  });

  it('starts reset at the final convoy position for Shiba and eases him home', () => {
    const motion = createMotion(diggerArt.places);
    const finale = site({ step: 'convoy', scoops: 3, dumped: true, passes: 3, spans: 3 });
    const last = { ...motion.sample(finale, move('convoy', 1)).at.shiba };
    const reset = { ...finale, step: 'reset' } as const;
    expect(motion.sample(reset, move('reset', 0)).at.shiba).toEqual(last);
    const middle = motion.sample(reset, move('reset', .5)).at.shiba.x;
    expect(middle).toBeCloseTo((last.x + diggerArt.places.shiba!.x) / 2);
    expect(motion.sample(reset, move('reset', 1)).at.shiba).toEqual(diggerArt.places.shiba);
  });

  it('returns the crane across the deck before the four-wheel parade and rolls the wheels throughout', () => {
    const motion = createMotion(diggerArt.places, diggerArt.deck);
    const finale = site({ step: 'convoy', scoops: 3, dumped: true, passes: 3, spans: 3 });
    const step = .004;
    let craneOnBridge = false;
    const previous = DIGGER_MACHINES.map((id) => ({ ...motion.sample(finale, move('convoy', 0)).at[id] }));
    for (let share = step; share < V.convoy.gather; share += step) {
      const { at, wheel } = motion.sample(finale, move('convoy', share));
      craneOnBridge ||= at.crane.z > .18 && at.crane.yaw < 0;
      for (const [index, id] of DIGGER_MACHINES.entries()) {
        const from = previous[index]!;
        const { x, y, yaw } = at[id];
        const distance = Math.hypot(x - from.x, y - from.y);
        if (distance > .2) {
          expect(wheel[id]).toBeGreaterThan(0);
          expect((x - from.x) * Math.sin(yaw) - (y - from.y) * Math.cos(yaw)).toBeGreaterThan(0);
        }
        Object.assign(from, at[id]);
      }
    }
    expect(craneOnBridge).toBe(true);
  });

  it('uses the contracted dig targets and projects the surprise only from the revealing scoop', () => {
    const motion = createMotion(diggerArt.places, diggerArt.deck);
    const discover = site({ revealedSurprise: 'duck' });
    expect(motion.sample(discover, move('scoop', V.scoop.dip), 1).arm.from).toBe('excavator.reach_in');
    const pop = motion.sample(discover, move('scoop', DIGGER_CUES.reveal), 1);
    expect(pop.at.duck.x).toBe(diggerArt.places.pile!.x);
    const over = motion.sample(discover, move('scoop', DIGGER_CUES.drop), 1);
    expect(over.arm).toEqual({ from: 'excavator.swung_over_truck', to: 'excavator.bucket_opened', t: 1 });
    const next = motion.sample(site({ scoops: 1, revealedSurprise: 'duck' }), move('scoop', DIGGER_CUES.reveal, 2), 1);
    expect(next.at.duck).toEqual(diggerArt.places.duck);
  });

  it('lands each deck exactly, with no inherited sway on a reduced-motion resume', () => {
    const motion = createMotion(diggerArt.places);
    for (let number = 1; number <= 3; number++) {
      const bridge = site({ step: 'bridge', scoops: 3, dumped: true, passes: 3, spans: number - 1, reduced: true });
      const approach = motion.sample(bridge, move('span', .7, number));
      expect(approach.slingSwing).toBe(0);
      expect(approach.carried).toBe(`span_${number}`);
      const landed = motion.sample(bridge, move('span', DIGGER_CUES.clack, number));
      expect(landed.carried).toBeNull();
      expect(landed.at[`span_${number}` as 'span_1']).toEqual(diggerArt.places[`span_laid_${number}`]);
    }
  });
});
