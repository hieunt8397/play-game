// Múa lân (2026-11-30, spec-mua-lan): the scene with Phaser stubbed, a fake AudioDirector and a fake 3D stage. It opens
// in free play with the lion asleep and the prompt; the 3D lion takes over once the GLB is up, and a drum tap wakes it;
// gong taps cross-fade into the bow with a blink; a failing GLB keeps the fallback lion and nothing crashes; Home while
// dancing hands { energy, phase } on round:leave and the next visit resumes awake; shutdown frees the WebGL stage (also
// one that resolves after the scene closed).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('phaser', () => {
  const obj = (): unknown => {
    const o: Record<string | symbol, unknown> = {};
    return new Proxy(o, { get: (_t, k) => (k === 'alpha' || k === 'scaleX' || k === 'scaleY' || k === 'scale' ? 1 : k === 'then' ? undefined : k === 'active' ? true : () => obj()) });
  };
  /**
   * An atlas image that remembers its visibility, position, origin and frame (setFrame calls are logged in fake.frames).
   * Like Phaser, `setFrame(f)` resets the origin to the frame's pivot (0.5, 0.5) unless its third argument is false.
   */
  const img = (_x = 0, _y = 0, _key = '', frame = ''): unknown => {
    const rec: Record<string, unknown> = { visible: true, active: true, x: _x, y: _y, originX: 0.5, originY: 0.5, frame, alpha: 1, scale: 1, scaleX: 1, scaleY: 1, texture: { key: 'atlas.lion-dance' } };
    const p: unknown = new Proxy(rec, {
      get: (_t, k) => {
        if (k === 'then') return undefined;
        if (k === 'setVisible') return (v: boolean) => ((rec.visible = v), p);
        if (k === 'setFrame')
          return (fr: string, _size?: boolean, origin?: boolean) => {
            fake.frames.push(fr);
            if (origin !== false) Object.assign(rec, { originX: 0.5, originY: 0.5 });
            return p;
          };
        if (k === 'setOrigin') return (x: number, y: number) => (Object.assign(rec, { originX: x, originY: y }), p);
        if (k === 'setPosition') return (x: number, y: number) => (Object.assign(rec, { x, y }), p);
        if (k === 'setX') return (x: number) => ((rec.x = x), p);
        if (k === 'setY') return (y: number) => ((rec.y = y), p);
        if (typeof k === 'string' && k in rec) return rec[k];
        return () => p;
      },
    });
    return p;
  };
  class Scene {
    readonly sys: { settings: { key: string }; isActive: () => boolean };
    readonly input = { enabled: true, on: vi.fn(), off: vi.fn(), manager: { pointersTotal: 3 }, addPointer: vi.fn() };
    private timers: { at: number; fn: () => void }[] = [];
    readonly time = {
      now: 0,
      timeScale: 1,
      removeAllEvents: () => {
        this.timers = [];
      },
      delayedCall: vi.fn((ms: number, fn: () => void) => {
        this.timers.push({ at: this.time.now + ms, fn });
        return obj();
      }),
      addEvent: vi.fn(() => obj()),
    };
    readonly tweens = { timeScale: 1, add: vi.fn(() => obj()), chain: vi.fn(() => obj()), killTweensOf: vi.fn(), getTweensOf: vi.fn(() => []) };
    readonly textures = {
      exists: () => true,
      remove: vi.fn(),
      get: () => ({ has: () => true, get: () => ({ customData: { spriteSourceSize: { x: 100, y: 100, w: 200, h: 200 } } }) }),
    };
    readonly cache = { binary: { get: vi.fn((): unknown => fake.glb) } };
    readonly add = { image: vi.fn((x?: number, y?: number, key?: string, frame?: string) => img(x, y, key, frame)), circle: vi.fn(() => obj()), star: vi.fn(() => obj()), graphics: vi.fn(() => obj()) };
    readonly scale = { on: vi.fn(), off: vi.fn() };
    readonly cameras = { main: { setBackgroundColor: vi.fn(), fadeIn: vi.fn(), fadeOut: vi.fn(), once: vi.fn(), shake: vi.fn() } };
    private readonly fns = new Map<string, Array<() => void>>();
    readonly events = {
      once: (ev: string, fn: () => void) => this.fns.set(ev, [...(this.fns.get(ev) ?? []), fn]),
      on: (ev: string, fn: () => void) => this.fns.set(ev, [...(this.fns.get(ev) ?? []), fn]),
      off: (ev: string, fn?: () => void) => {
        if (fn === undefined) this.fns.delete(ev);
        else this.fns.set(ev, (this.fns.get(ev) ?? []).filter((g) => g !== fn));
      },
    };
    constructor(key: string) {
      this.sys = { settings: { key }, isActive: () => true };
    }
    emit(ev: string): void {
      const fns = this.fns.get(ev) ?? [];
      this.fns.delete(ev);
      for (const fn of fns) fn();
    }
    advance(ms: number): void {
      this.time.now += ms;
      const due = this.timers.filter((t) => t.at <= this.time.now);
      this.timers = this.timers.filter((t) => t.at > this.time.now);
      for (const t of due) t.fn();
    }
  }
  return { Scene };
});

const square = (x: number, y: number, r: number) => [
  { x: x - r, y: y - r },
  { x: x + r, y: y - r },
  { x: x + r, y: y + r },
  { x: x - r, y: y + r },
];

const fake = vi.hoisted(() => ({
  glb: new ArrayBuffer(8) as ArrayBuffer | undefined,
  audio: {
    musicId: 'music.island' as string | undefined,
    voiceBusy: false,
    sfx: vi.fn(),
    note: vi.fn(),
    stopNotes: vi.fn(),
    say: vi.fn(() => 1),
    sayChain: vi.fn(() => 1),
    setPrompt: vi.fn(),
    clearPrompt: vi.fn(),
    replayPrompt: vi.fn(),
    stop: vi.fn(),
    fadeOut: vi.fn(),
    holdSfx: vi.fn(),
    music: vi.fn(),
    stopMusic: vi.fn(),
    fadeOutMusic: vi.fn(),
  },
  actor: {
    play: vi.fn((_c: string, _o?: unknown) => Promise.resolve()),
    layer: vi.fn(),
    current: vi.fn(() => 'idle'),
    setNodeVisible: vi.fn(),
    impulse: vi.fn(),
    screenPoint: vi.fn(() => ({ x: 500, y: 400 })),
  },
  stage: { image: { setDepth: vi.fn() }, update: vi.fn(), setPaused: vi.fn(), dispose: vi.fn() },
  create: vi.fn(),
  frames: [] as string[],
  firework: vi.fn(),
}));

vi.mock('../../core/audio-director', async (orig) => ({ ...(await orig<object>()), audio: fake.audio }));
vi.mock('../../core/three-stage', () => ({ createThreeStage: fake.create }));
vi.mock('../../core/ui/firework', () => ({ firework: fake.firework }));
// screen_px: where Blender measured the standing lion's head top and jaw (the fallback lion's lì xì goes to the jaw).
const CAM_JAW = vi.hoisted(() => ({ x: 570, y: 415 }));
vi.mock('../../content/generated/lion-dance.camera.json', () => ({
  default: { stage: [1024, 768], camera: { location: [0, -5, 1], rotation_euler_xyz: [1.4, 0, 0], lens_mm: 26, sensor_width_mm: 36 }, screen_px: { lion_head_top_standing: [600, 227], lion_jaw_standing: [CAM_JAW.x, CAM_JAW.y] } },
}));
// The atlas ref as build_lion_dance.py's assets entry gives it (kept if the real one is there).
vi.mock('../../content/assets', async (orig) => {
  const real = await orig<{ ATLASES: Record<string, unknown> }>();
  return { ...real, ATLASES: { 'lion-dance': { key: 'atlas.lion-dance', png: 'assets/atlases/lion-dance.png', json: 'assets/atlases/lion-dance.json' }, ...real.ATLASES } };
});
vi.mock('../../content/layouts', async (orig) => {
  const real = (await orig<{ LAYOUTS: Record<string, unknown> }>()).LAYOUTS;
  const hits: Record<string, unknown> = {
    drum: square(250, 650, 70),
    gong: square(512, 650, 70),
    cymbals: square(780, 650, 70),
    lion: square(560, 480, 90),
  };
  const anchors: Record<string, unknown> = { lion: { x: 560, y: 600 }, lixi: { x: 700, y: 120 } };
  for (let n = 1; n <= 8; n++) {
    hits[`lantern-${n}`] = square(100 * n, 80, 30);
    anchors[`lantern-${n}`] = { x: 100 * n, y: 80 };
  }
  return { LAYOUTS: { ...real, 'lion-dance': { v: 1, screenId: 'lion-dance', design: { width: 1024, height: 768 }, renderScale: 2, anchors, hits, slots: {}, paths: {} } } };
});

(globalThis as { window?: object }).window ??= {};

const { bus } = await import('../../core/bus');
const { inputGuard } = await import('../../core/input/guard');
const { CLIPS, LIXI_FRAME, LIXI_NODE, MOTION, PROMPT_LINE, WAKE_LINE, instrumentFrame, lanternFrame } = await import('../../content/games/lion-dance');
const { LionDance } = await import('./LionDance');
const { defaultShowTimings } = await import('./model');

type Ctl = { readonly phase: string; readonly energy: number; readonly lit: number };
type Stub = InstanceType<typeof LionDance> & { emit(ev: string): void; advance(ms: number): void; input: { on: ReturnType<typeof vi.fn> } };
const ctl = (scene: Stub): Ctl => (scene as unknown as { ctl: Ctl }).ctl;
const T = defaultShowTimings();

async function open(resume?: object): Promise<{ scene: Stub; events: string[]; payloads: unknown[]; off: () => void }> {
  const events: string[] = [];
  const payloads: unknown[] = [];
  const offs = [
    bus.on('round:complete', () => events.push('complete')),
    bus.on('round:next', () => events.push('next')),
    bus.on('round:leave', (p) => {
      events.push('leave');
      payloads.push(p);
    }),
    bus.on('round:abandon', () => events.push('abandon')),
  ];
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  const scene = new LionDance() as Stub;
  scene.init({ level: 0, seed: 7, ...(resume ? { resume } : {}) } as never);
  scene.create();
  await Promise.resolve();
  await Promise.resolve();
  return { scene, events, payloads, off: () => offs.forEach((o) => o()) };
}

const run = (scene: Stub, ms: number): void => {
  for (let t = 0; t < ms; t += 50) {
    scene.update(0, 50);
    scene.advance(50);
  }
};
const tapAt = (scene: Stub, p: { x: number; y: number }, id = 1): void => {
  const on = scene.input.on.mock.calls as [string, (p: unknown) => void][];
  const handler = (ev: string) => on.find(([e]) => e === ev)?.[1];
  const ptr = { id, downTime: scene.time.now + id, isDown: true, x: p.x, y: p.y, worldX: p.x, worldY: p.y };
  handler('pointerdown')?.(ptr);
  handler('pointerup')?.({ ...ptr, isDown: false });
};
const DRUM = { x: 250, y: 650 };
/** Where the fake actor puts every bone on screen. */
const JAW = { x: 500, y: 400 };
/** Where the held lì xì sprite sits: its pivot (the string top) raised above the jaw so the envelope is in the mouth. */
// The test frames are 200 render px = 100 design px tall.
const HELD = (): { x: number; y: number } => ({ x: JAW.x, y: JAW.y - 100 * MOTION.lixiHeldScale * MOTION.lixiHeldRaiseShare });
type Img = { x: number; y: number; originX: number; originY: number; visible: boolean };
/** The image the scene added with `frame` (the latest one). */
const imageOf = (scene: Stub, frame: string): Img => {
  const add = (scene as unknown as { add: { image: ReturnType<typeof vi.fn> } }).add.image;
  const i = add.mock.calls.map((c) => c[3]).lastIndexOf(frame);
  return add.mock.results[i]!.value as Img;
};
const GONG = { x: 512, y: 650 };

afterEach(() => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  inputGuard.reset();
  fake.glb = new ArrayBuffer(8);
  fake.audio.musicId = 'music.island';
});

describe('LionDance scene (Múa lân)', () => {
  it('opens in free play with the lion asleep and the prompt; the 3D lion takes over', async () => {
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, events, off } = await open();
    expect(events).toEqual(['complete']);
    expect(ctl(scene).phase).toBe('asleep');
    expect(fake.audio.setPrompt).toHaveBeenCalledWith(PROMPT_LINE);
    expect(fake.audio.fadeOutMusic).toHaveBeenCalled();
    expect(fake.create).toHaveBeenCalledTimes(1);
    expect(fake.stage.image.setDepth).toHaveBeenCalled();
    expect(console.warn).not.toHaveBeenCalledWith(expect.stringContaining('3D lion failed'), expect.anything());
    scene.emit('shutdown');
    off();
  });

  it('with the 3D actor: wake, then a gong tap cross-fades into the bow (≤ 120 ms) with a blink; the drum sounds as a pooled note', async () => {
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, off } = await open();
    expect(fake.actor.play).toHaveBeenCalledWith(CLIPS.sleep, expect.objectContaining({ loop: true }));
    expect(fake.actor.setNodeVisible).toHaveBeenCalledWith(LIXI_NODE, false);
    tapAt(scene, DRUM);
    expect(fake.audio.note).toHaveBeenCalledWith('sfx.lion-dance.drum', expect.any(Number));
    expect(ctl(scene).phase).toBe('waking');
    expect(fake.audio.say).toHaveBeenCalledWith(WAKE_LINE);
    expect(fake.actor.play).toHaveBeenCalledWith(CLIPS.wake, expect.anything());
    run(scene, T.wakeMs + 100);
    expect(ctl(scene).phase).toBe('dance');
    fake.actor.play.mockClear();
    tapAt(scene, GONG, 2);
    const call = fake.actor.play.mock.calls.find(([c]) => c === CLIPS.bow);
    expect(call).toBeDefined();
    expect((call![1] as { fadeMs: number }).fadeMs).toBeLessThanOrEqual(120);
    expect(fake.actor.layer).toHaveBeenCalledWith(CLIPS.blink);
    expect(fake.stage.update).toHaveBeenCalled();
    scene.emit('shutdown');
    expect(fake.stage.dispose).toHaveBeenCalled();
    off();
  });

  it('a WebGL or GLB failure keeps the fallback lion: the show still plays and nothing crashes', async () => {
    fake.create.mockResolvedValue(null);
    const { scene, off } = await open();
    tapAt(scene, DRUM);
    run(scene, T.wakeMs + 100);
    expect(ctl(scene).phase).toBe('dance');
    tapAt(scene, GONG, 2);
    expect(ctl(scene).energy).toBe(2);
    scene.emit('shutdown');
    off();
    fake.glb = undefined;
    const again = await open();
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('fallback lion'));
    expect(fake.create).toHaveBeenCalledTimes(1);
    again.scene.emit('shutdown');
    again.off();
  });

  it('a 3D stage that resolves after the scene closed is disposed at once', async () => {
    let resolve: (s: unknown) => void = () => undefined;
    fake.create.mockReturnValue(new Promise((r) => (resolve = r)));
    const { scene, off } = await open();
    scene.emit('shutdown');
    resolve({ ...fake.stage, actor: fake.actor });
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.stage.dispose).toHaveBeenCalled();
    off();
  });

  it('Home while dancing keeps { energy, phase }; the next visit resumes awake with the lanterns lit; Home asleep keeps nothing', async () => {
    fake.create.mockResolvedValue(null);
    const { scene, events, payloads, off } = await open();
    bus.emit('hud:home');
    expect(events).toEqual(['complete', 'leave']);
    expect(payloads[0]).toEqual({ gameId: 'lion-dance' });
    scene.emit('shutdown');
    off();

    const second = await open();
    tapAt(second.scene, DRUM);
    run(second.scene, T.wakeMs + 100);
    for (let i = 0; i < 9; i++) {
      tapAt(second.scene, GONG, 2 + i);
      run(second.scene, 300);
    }
    const energy = ctl(second.scene).energy;
    bus.emit('hud:home');
    const snapshot = (second.payloads[0] as { snapshot: { partial: { energy: number; phase: string } } }).snapshot;
    expect(snapshot.partial).toEqual({ energy, phase: 'dance' });
    expect(fake.audio.stopNotes).toHaveBeenCalled();
    second.scene.emit('shutdown');
    expect(fake.audio.music).toHaveBeenCalledWith('music.island', expect.any(Number));
    second.off();

    const third = await open(snapshot);
    expect(ctl(third.scene).phase).toBe('dance');
    expect(ctl(third.scene).lit).toBeGreaterThan(0);
    third.scene.emit('shutdown');
    third.off();
  });

  it('a move that interrupts the wake ends in the idle loop, never back in the sleep', async () => {
    let endMove: () => void = () => undefined;
    fake.actor.play.mockImplementation((c: string) => (c === CLIPS.bow ? new Promise<void>((r) => (endMove = r)) : new Promise<void>(() => undefined)));
    fake.actor.current.mockImplementation(() => CLIPS.bow);
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, off } = await open();
    tapAt(scene, DRUM);
    run(scene, T.wakeMs + 100); // the wake never resolves: the gong's bow interrupts it
    tapAt(scene, GONG, 2);
    fake.actor.play.mockClear();
    endMove();
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.actor.play).toHaveBeenCalledWith(CLIPS.idle, expect.objectContaining({ loop: true }));
    expect(fake.actor.play).not.toHaveBeenCalledWith(CLIPS.sleep, expect.anything());
    scene.emit('shutdown');
    off();
    fake.actor.play.mockImplementation(() => Promise.resolve());
    fake.actor.current.mockImplementation(() => 'idle');
  });

  /** Wakes the lion and taps the drum and the gong (alternately, 400 ms apart) until the finale starts. */
  const toFinale = (scene: Stub): number => {
    tapAt(scene, DRUM);
    run(scene, T.wakeMs + 100);
    let taps = 1;
    while (ctl(scene).phase !== 'finale' && taps < 60) {
      run(scene, 400);
      tapAt(scene, taps % 2 ? GONG : DRUM, 1 + taps);
      taps++;
    }
    expect(ctl(scene).phase).toBe('finale');
    return taps;
  };

  it('about 30 taps reach the finale; then a drum tap and an empty tap each burst a firework at the tap point, with no strike and no move', async () => {
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, off } = await open();
    const taps = toFinale(scene);
    expect(taps).toBeGreaterThanOrEqual(25);
    expect(taps).toBeLessThanOrEqual(40);
    fake.frames.length = 0;
    fake.firework.mockClear();
    fake.actor.play.mockClear();
    tapAt(scene, DRUM, 100);
    tapAt(scene, { x: 900, y: 300 }, 101);
    const at = fake.firework.mock.calls.map((c) => c[1] as { x: number; y: number });
    expect(at).toContainEqual(DRUM);
    expect(at).toContainEqual({ x: 900, y: 300 });
    expect(fake.frames.filter((fr) => fr.includes('/struck/'))).toEqual([]);
    expect(fake.actor.play).not.toHaveBeenCalled();
    scene.emit('shutdown');
    off();
  });

  it('a 3D lion that arrives late takes over: idle during the dance; in the finale the envelope shows only after the catch', async () => {
    let resolve: (s: unknown) => void = () => undefined;
    fake.create.mockReturnValue(new Promise((r) => (resolve = r)));
    const dance = await open();
    tapAt(dance.scene, DRUM);
    run(dance.scene, T.wakeMs + 100);
    resolve({ ...fake.stage, actor: fake.actor });
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.actor.play).toHaveBeenCalledWith(CLIPS.idle, expect.objectContaining({ loop: true }));
    dance.scene.emit('shutdown');
    dance.off();
    inputGuard.reset(); // the stub never destroys a scene's router

    for (const afterCatch of [false, true]) {
      fake.create.mockReturnValue(new Promise((r) => (resolve = r)));
      const { scene, off } = await open();
      toFinale(scene);
      if (afterCatch) run(scene, T.catchAtMs + 100);
      fake.actor.setNodeVisible.mockClear();
      resolve({ ...fake.stage, actor: fake.actor });
      await Promise.resolve();
      await Promise.resolve();
      // The GLB's own card stays hidden; the scene's sprite is the envelope (in the mouth after the catch).
      expect(fake.actor.setNodeVisible).not.toHaveBeenCalledWith(LIXI_NODE, true);
      run(scene, 50);
      const lixi = imageOf(scene, LIXI_FRAME);
      if (afterCatch) expect({ x: lixi.x, y: lixi.y }).toEqual(HELD());
      scene.emit('shutdown');
      off();
      inputGuard.reset();
    }
  });

  it('frame swaps keep the placed origin and position: an instrument after a strike, a lantern after the energy lights it', async () => {
    fake.create.mockResolvedValue(null);
    const { scene, off } = await open();
    const drum = imageOf(scene, instrumentFrame('drum', 'idle'));
    const lantern = imageOf(scene, lanternFrame(false));
    const before = [drum, lantern].map((i) => ({ x: i.x, y: i.y, ox: i.originX, oy: i.originY }));
    tapAt(scene, DRUM);
    run(scene, T.wakeMs + 100);
    for (let i = 0; i < 8; i++) {
      tapAt(scene, GONG, 2 + i);
      run(scene, 300);
    }
    expect(ctl(scene).lit).toBeGreaterThan(0);
    expect(fake.frames).toContain(instrumentFrame('drum', 'struck'));
    expect([drum, lantern].map((i) => ({ x: i.x, y: i.y, ox: i.originX, oy: i.originY }))).toEqual(before);
    scene.emit('shutdown');
    off();
  });

  it('a hop that interrupts a hop: the first one ending does not start the idle loop over the second', async () => {
    const ends: (() => void)[] = [];
    fake.actor.play.mockImplementation(() => new Promise<void>((r) => ends.push(r)));
    fake.actor.current.mockImplementation(() => CLIPS.hop);
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, off } = await open();
    tapAt(scene, DRUM);
    run(scene, T.wakeMs + 100);
    run(scene, T.restGapMs + 100);
    const first = fake.actor.play.mock.calls.length;
    tapAt(scene, DRUM, 2);
    run(scene, 500);
    tapAt(scene, DRUM, 3);
    const hops = fake.actor.play.mock.calls.slice(first).filter(([c]) => c === CLIPS.hop);
    expect(hops).toHaveLength(2);
    fake.actor.play.mockClear();
    ends[first]!(); // the first hop's promise
    await Promise.resolve();
    await Promise.resolve();
    expect(fake.actor.play).not.toHaveBeenCalledWith(CLIPS.idle, expect.anything());
    scene.emit('shutdown');
    off();
    fake.actor.play.mockImplementation(() => Promise.resolve());
    fake.actor.current.mockImplementation(() => 'idle');
  });

  it('the fallback lion (no 3D): after the catch the lì xì rides at the measured jaw, moved with the sprite, raised by its share', async () => {
    fake.create.mockResolvedValue(null);
    const { scene, off } = await open();
    const lixi = imageOf(scene, LIXI_FRAME);
    toFinale(scene);
    run(scene, T.catchAtMs + 100);
    // The fallback sprite (rendered with its floor pivot at 100,150: the test frame's bottom-centre) moved by a tween.
    const lion = imageOf(scene, 'lion/sleep/00') as Img & { setPosition(x: number, y: number): unknown };
    lion.setPosition(100 + 12, 150 - 30);
    run(scene, 50);
    expect({ x: lixi.x, y: lixi.y }).toEqual({ x: CAM_JAW.x + 12, y: CAM_JAW.y - 30 - 100 * MOTION.lixiHeldScale * MOTION.lixiHeldRaiseShare });
    scene.emit('shutdown');
    off();
  });

  it('the lì xì hangs where it was rendered (clear of the head), flies to the jaw on the rear-up, rides there (smaller) until the lion lies down, then hangs again', async () => {
    fake.create.mockResolvedValue({ ...fake.stage, actor: fake.actor });
    const { scene, off } = await open();
    const lixi = imageOf(scene, LIXI_FRAME);
    const home = { x: lixi.x, y: lixi.y };
    expect(home.y).toBe(120 - 50 - MOTION.lixiLiftPx); // anchor.lixi y 120, half the frame (200 render px = 100 design px) up, then the lift
    toFinale(scene);
    run(scene, T.catchAtMs + 100);
    expect({ x: lixi.x, y: lixi.y }).toEqual(HELD());
    expect(fake.actor.setNodeVisible).not.toHaveBeenCalledWith(LIXI_NODE, true);
    run(scene, T.finaleMs + T.lieAtMs);
    expect({ x: lixi.x, y: lixi.y }).toEqual(home);
    scene.emit('shutdown');
    off();
  });
});
