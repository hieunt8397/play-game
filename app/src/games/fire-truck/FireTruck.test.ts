import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { assets, FIRE_TRUCK_LINES, FIRE_TRUCK_PARENT, FIRE_TRUCK_SFX, VISUAL } from '../../content/games/fire-truck.ts';
import { LAYOUTS } from '../../content/layouts.ts';
import { Tokens } from '../../core/tokens.ts';
import { bus } from '../../core/bus.ts';
import { inputGuard } from '../../core/input/guard.ts';
import { POINTER_DOWN, POINTER_UP, type PointerLike } from '../../core/input/tap-router.ts';
import { FIRE_TRUCK_TIMING as T } from './model.ts';

const test = vi.hoisted(() => ({
  stage: vi.fn(), renderer: 2, missing: '', busy: false, invite: vi.fn(), stopNotes: vi.fn(),
  notes: vi.fn(), sfx: vi.fn(), say: vi.fn(), prompt: vi.fn(), clearPrompt: vi.fn(),
  reduced: false, frames: [] as string[], fillCircle: vi.fn(), createCanvas: vi.fn(), crop: vi.fn(),
  visible: vi.fn(), tile: vi.fn(), position: vi.fn(),
}));

vi.mock('../mini-game-base.ts', () => ({
  MiniGameBase: class {
    readonly game = { renderer: { type: test.renderer } };
    readonly sys = { isActive: () => true };
    readonly cache = { binary: { get: (key: string) => key === test.missing ? undefined : new ArrayBuffer(8) } };
    readonly textures = { exists: () => true, get: () => ({ has: () => true, getSourceImage: () => undefined }), createCanvas: test.createCanvas };
    readonly cameras = { main: { setBackgroundColor: vi.fn() } };
    readonly add = { image: (_x: number, _y: number, name: string, frame?: string) => this.object(frame ?? name),
      graphics: () => this.object(), tileSprite: (_x: number, _y: number, _w: number, _h: number, name: string) => this.object(name) };
    readonly pointers = new Map<string, (pointer: PointerLike) => void>();
    readonly input = { manager: { pointersTotal: 1 }, addPointer: (count: number) => { this.input.manager.pointersTotal += count; },
      on: (key: string, fn: (pointer: PointerLike) => void) => this.pointers.set(key, fn), off: (key: string) => this.pointers.delete(key) };
    readonly subscriptions = new Map<string, { fn: () => void; once: boolean }[]>();
    readonly events = {
      on: (key: string, fn: () => void) => { this.listen(key, fn, false); return this.events; },
      once: (key: string, fn: () => void) => { this.listen(key, fn, true); return this.events; },
      off: (key: string, fn: () => void) => { this.subscriptions.set(key, (this.subscriptions.get(key) ?? []).filter((item) => item.fn !== fn)); return this.events; },
    };
    readonly seed = 113;
    readonly resumeAt = null;
    private object(name?: string): object {
      const object: object = new Proxy({}, { get: (_target, key) => key === 'frame' ? { customData: {} }
        : key === 'fillCircle' ? (...args: number[]) => { test.fillCircle(...args); return object; }
        : key === 'setCrop' ? (...args: number[]) => { test.crop(name, ...args); return object; }
        : key === 'setTilePosition' ? (...args: number[]) => { test.tile(name, ...args); return object; }
        : key === 'setVisible' ? (visible: boolean) => { test.visible(name, visible); return object; }
        : key === 'setPosition' ? (...args: number[]) => { test.position(name, ...args); return object; }
        : key === 'setFrame' ? (frame: string) => { test.frames.push(frame); return object; } : () => object });
      return object;
    }
    private listen(key: string, fn: () => void, once: boolean): void {
      this.subscriptions.set(key, [...(this.subscriptions.get(key) ?? []), { fn, once }]);
    }
    emit(key: string): void {
      const items = this.subscriptions.get(key) ?? [];
      this.subscriptions.set(key, items.filter((item) => !item.once));
      for (const item of items) item.fn.call(this);
    }
    startFreePlay(): void {}
    attachReactions(): void {}
    inviteParent(): void { test.invite(); }
    snapshot(): unknown { return { partial: (this as unknown as { progress: () => { partial: unknown } }).progress().partial }; }
  },
}));
vi.mock('phaser', () => ({ CANVAS: 1 }));
vi.mock('../../core/toy-stage.ts', () => ({ createToyStage: test.stage }));
vi.mock('../../core/audio-director.ts', () => ({ audio: {
  get voiceBusy() { return test.busy; }, say: test.say, sfx: test.sfx, note: test.notes, setPrompt: test.prompt, clearPrompt: test.clearPrompt,
  fadeOutMusic: vi.fn(), stopNotes: test.stopNotes, music: vi.fn(), musicId: 'music.island',
} }));
vi.mock('../../core/reduced-motion.ts', () => ({ prefersReducedMotion: () => test.reduced }));

import { FireTruck } from './FireTruck.ts';
import type { FireTruckSnapshot } from './model.ts';
import { place, truckPlace, type PicturePoints } from './world.ts';
import { choreograph, createPose, HEIGHT, WIDTH } from './choreography.ts';
import { FireEffects } from './effects.ts';
import type { GameObjects } from 'phaser';

type Installed = { state: FireTruckSnapshot; points: PicturePoints; pose: { door: number; station: number; rescue: number; sections: number; rainbow: number; sleeping: boolean };
  input: { manager: { pointersTotal: number } }; pointers: Map<string, (pointer: PointerLike) => void>;
  resumeAt: { questionIndex: number; partial: FireTruckSnapshot } | null;
  fx: { pop(key: string): number; shake(key: string): number; kick(key: string): number };
  build(): void; emit(event: string): void; leaveSnapshot(): { partial: FireTruckSnapshot }; update(time: number, delta: number): void };
const live: Installed[] = [];
const atlasHit = (key: string) => LAYOUTS['fire-truck'].anchors[key]!;
const tick = (scene: Installed, duration: number): void => scene.update(0, duration);
let pressTime = 0;
const finger = (at: { x: number; y: number }, id = 1): PointerLike => ({ ...at, id, downTime: ++pressTime, isDown: true });
const send = (scene: Installed, event: string, pointer: PointerLike): void => scene.pointers.get(event)!(pointer);
const press = (at: { x: number; y: number }, scene = live.at(-1)!): void => {
  const pointer = finger(at);
  send(scene, POINTER_DOWN, pointer);
  send(scene, POINTER_UP, { ...pointer, isDown: false });
};
const begin = (resume?: FireTruckSnapshot): Installed => {
  const scene = new FireTruck() as unknown as Installed;
  if (resume) scene.resumeAt = { questionIndex: 0, partial: resume };
  live.push(scene);
  scene.build();
  return scene;
};
const drive = (scene: Installed): void => { press(atlasHit('bell'), scene); tick(scene, T.driveMs + T.departureMs); };

const fakeStage = (broken = false) => {
  const node = () => ({ move: vi.fn(), scale: vi.fn(), show: vi.fn(), rotate: vi.fn(), world: vi.fn(() => [0.5, 1.2, 4]) });
  const actors = new Map<string, ReturnType<typeof actor>>();
  const actor = () => {
    const nodes = new Map<string, ReturnType<typeof node>>();
    return { place: vi.fn((at: { x: number; y: number; z: number }) => ({ ...at })), setVisible: vi.fn(), screenRect: () => ({ x: 661, y: 405, w: 110, h: 110 }),
      node: (name: string) => { if (broken) throw Error('Missing joint'); if (!nodes.has(name)) nodes.set(name, node()); return nodes.get(name)!; } };
  };
  return { actors, image: { setDepth: vi.fn() }, update: vi.fn(), dispose: vi.fn(), setPaused: vi.fn(),
    spawn: (name: string) => { const item = actor(); actors.set(name, item); return item; } };
};

beforeEach(() => {
  vi.clearAllMocks(); vi.stubGlobal('window', { innerWidth: WIDTH, innerHeight: HEIGHT });
  vi.stubGlobal('document', { getElementById: () => null });
  test.frames.length = 0; test.reduced = false; test.busy = false; test.renderer = 2; test.missing = '';
  test.say.mockReset(); test.stage.mockResolvedValue(null);
});
afterEach(() => { for (const scene of live.splice(0)) scene.emit('shutdown'); inputGuard.reset(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('FireTruck scene', () => {
  it('waits for the ride name, speaks the opening prompt once, then invites; no immediate idle repeat', () => {
    expect(assets.audio).toContain(FIRE_TRUCK_PARENT);
    test.busy = true;
    const scene = begin(); tick(scene, T.idleHintMs + 1);
    expect(test.say).not.toHaveBeenCalled(); expect(test.invite).not.toHaveBeenCalled();
    test.say.mockImplementation(() => { test.busy = true; });
    test.busy = false; bus.emit('speech:ended', { token: 1, completed: true });
    expect(test.say.mock.calls).toEqual([[FIRE_TRUCK_LINES.bellHint]]);
    expect(test.invite).not.toHaveBeenCalled();
    test.busy = false; bus.emit('speech:ended', { token: 2, completed: true });
    tick(scene, T.idleHintMs - 1);
    expect(test.say.mock.calls).toEqual([[FIRE_TRUCK_LINES.bellHint]]);
    expect(test.invite).toHaveBeenCalledOnce();
    tick(scene, 1);
    expect(test.say).toHaveBeenCalledTimes(2);
  });

  it('cancels an unsaid opening prompt when the child rings the bell', () => {
    test.busy = true; const scene = begin();
    press(atlasHit('bell')); test.busy = false;
    tick(scene, 1);
    expect(test.say).not.toHaveBeenCalledWith(FIRE_TRUCK_LINES.bellHint);
    expect(test.invite).not.toHaveBeenCalled();
  });

  it('rings, animates the shutter, drives with a siren and never creates an effects canvas texture', () => {
    const scene = begin();
    expect(scene.input.manager.pointersTotal).toBe(4);
    expect(test.prompt).toHaveBeenLastCalledWith(FIRE_TRUCK_LINES.bellHint);
    tick(scene, T.idleHintMs);
    tick(scene, Tokens.Timing.fireTruckHintBounceMs / 2);
    expect(scene.fx.kick('bell')).toBeGreaterThan(0);
    press(atlasHit('bell')); tick(scene, T.departureMs / 2);
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.bell);
    expect(scene.pose.door).toBeGreaterThan(0);
    expect(scene.pose.door).toBeLessThan(1);
    press(scene.points.hits.truck!);
    expect(test.notes).toHaveBeenCalledWith(FIRE_TRUCK_SFX.siren, 1);
    tick(scene, T.driveMs);
    expect(scene.state.step.phase).toBe('spray');
    expect(scene.pose.station).toBe(0);
    expect(test.say).toHaveBeenCalledWith(FIRE_TRUCK_LINES.safety);
    expect(test.createCanvas).not.toHaveBeenCalled();
  });

  it('selects separate flames, lands a glossy jet exactly at a finger and splashes a character without burning progress', () => {
    const scene = begin(); drive(scene);
    const [one, two] = scene.state.flames;
    const first = finger(atlasHit(`flame-${one!.slot}`));
    const second = finger(atlasHit(`flame-${two!.slot}`), 2);
    send(scene, POINTER_DOWN, first); send(scene, POINTER_DOWN, second);
    tick(scene, T.shotFlightMs);
    expect(scene.state.flames.slice(0, 2).map((item) => item.hits)).toEqual([1, 0]);
    const at = atlasHit(`flame-${one!.slot}`);
    expect(test.fillCircle.mock.calls.some((entry) => Math.hypot(entry[0] - at.x, entry[1] - at.y) <= 2)).toBe(true);
    tick(scene, T.shotGapMs);
    expect(scene.state.flames.slice(0, 2).map((item) => item.hits)).toEqual([1, 1]);
    send(scene, POINTER_UP, { ...second, isDown: false }); send(scene, POINTER_UP, { ...first, isDown: false });
    press(scene.points.hits.shiba!); tick(scene, T.shotFlightMs); tick(scene, Tokens.Timing.fireTruckShakeMs / 8);
    expect(scene.fx.shake('shiba')).not.toBe(0);
    expect(scene.state.flames.slice(0, 2).map((item) => item.hits)).toEqual([1, 1]);
    press(at); tick(scene, T.shotFlightMs);
    expect(scene.fx.pop(`flame-${one!.slot}`)).toBe(0);
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.sneeze);
  });

  it('keeps the filled stream attached to the moving nozzle until its cap reaches the finger', () => {
    const scene = begin(); drive(scene);
    const at = { x: 289, y: 455 };
    const fx = new FireEffects(false, scene.points.hits);
    const phase = scene.state.step;
    if (phase.phase !== 'spray') throw Error('Expected spray');
    fx.sync({ ...phase, elapsedMs: 0, shots: [{ at, target: { kind: 'ground' }, launchAtMs: 0 }] });
    const bodies: number[][] = [];
    const cap = vi.fn();
    let mainBody = false;
    const graphics = new Proxy({}, { get: (_target, key) => (...args: number[]) => {
      if (key === 'fillStyle') mainBody = args[0] === VISUAL.ink.water;
      if (mainBody && (key === 'moveTo' || key === 'lineTo')) bodies.push(args);
      if (mainBody && key === 'fillCircle') cap(...args);
      return graphics;
    } }) as unknown as GameObjects.Graphics;
    for (const age of [0.03, 0.16, 0.35, 0.58, 0.89, 0.99, 1]) {
      const nozzle = { x: 678 + age * 12, y: 575 - age * 13 };
      fx.clock = age * T.shotFlightMs;
      bodies.length = 0; cap.mockClear();
      fx.draw(graphics, nozzle);
      const first = bodies[0]!, last = bodies.at(-1)!;
      expect((first[0]! + last[0]!) / 2).toBeCloseTo(nozzle.x, 3);
      expect((first[1]! + last[1]!) / 2).toBeCloseTo(nozzle.y, 3);
      const stripEnd = bodies[VISUAL.effect.jetSegments]!;
      const otherEnd = bodies[VISUAL.effect.jetSegments + 1]!;
      const centre = cap.mock.calls[0]!;
      expect((stripEnd[0]! + otherEnd[0]!) / 2).toBeCloseTo(centre[0], 3);
      expect((stripEnd[1]! + otherEnd[1]!) / 2).toBeCloseTo(centre[1], 3);
      expect(centre[0]).toBeCloseTo(nozzle.x + (at.x - nozzle.x) * age, 3);
      if (age === 1) expect(centre.slice(0, 2)).toEqual([at.x, at.y]);
    }
  });

  it('admits four streams at their launch times and splits a fountain into six ribbons', () => {
    const scene = begin(); drive(scene);
    const phase = scene.state.step;
    if (phase.phase !== 'spray') throw Error('Expected spray');
    const draw = vi.fn();
    let ink = 0;
    const graphics = new Proxy({}, { get: (_target, key) => (...args: number[]) => {
      if (key === 'fillStyle') ink = args[0]!;
      if (key === 'fillPath' && ink === VISUAL.ink.water) draw();
      return graphics;
    } }) as unknown as GameObjects.Graphics;
    const nozzle = { x: 658, y: 570 };
    const fx = new FireEffects(false, scene.points.hits);
    const shots = scene.state.flames.slice(0, 4).map((flame, index) => ({
      launchAtMs: index * T.shotGapMs, at: atlasHit(`flame-${flame.slot}`), target: { kind: 'flame', slot: flame.slot },
    } as const));
    for (const [elapsed, count] of [[T.shotGapMs - 1, 1], [T.shotGapMs + 1, 2], [3 * T.shotGapMs + 1, 4]] as const) {
      fx.clock = elapsed;
      fx.sync({ ...phase, elapsedMs: elapsed, shots: shots.filter((shot) => shot.launchAtMs + T.shotFlightMs > elapsed) });
      draw.mockClear(); fx.draw(graphics, nozzle);
      expect(draw).toHaveBeenCalledTimes(count);
    }
    const fountain = new FireEffects(false, scene.points.hits);
    fountain.cue({ type: 'fountain', at: { x: 654, y: 270 }, drops: 12 }, { phase: 'rainbow', elapsedMs: 0 });
    fountain.clock = 310;
    draw.mockClear();
    fountain.draw(graphics, nozzle);
    expect(draw).toHaveBeenCalledTimes(7);
  });

  it('clears the shutter and arch before turning, and ties opaque panel travel to the road', () => {
    const scene = begin(); press(atlasHit('bell'));
    const step = scene.state.step;
    if (step.phase !== 'drive') throw Error('Expected drive');
    const pose = createPose(), door = place('door');
    const truck = { ...door }, first = { ...door }, second = { ...door };
    const wake = VISUAL.wake;
    for (let elapsedMs = 0; elapsedMs <= T.driveMs; elapsedMs += 15) {
      choreograph(pose, { ...scene.state, step: { ...step, elapsedMs } }, elapsedMs, false);
      truckPlace(truck, first, second, pose);
      const yaw = truck.yaw - door.yaw;
      const dx = truck.x - door.x, dy = truck.y - door.y;
      const normal = -dx * Math.sin(door.yaw) + dy * Math.cos(door.yaw);
      const reach = Math.abs(Math.cos(yaw)) * wake.truckHalfLength + Math.abs(Math.sin(yaw)) * wake.truckHalfWidth;
      if (pose.door < 1) expect(normal - reach).toBeGreaterThan(0.1);
      if (Math.abs(normal) <= reach) {
        const tangent = dx * Math.cos(door.yaw) + dy * Math.sin(door.yaw);
        const span = Math.abs(Math.sin(yaw)) * wake.truckHalfLength + Math.abs(Math.cos(yaw)) * wake.truckHalfWidth;
        expect(Math.abs(tangent) + span).toBeLessThan(wake.archHalfSpan);
      }
      if (pose.stationX < 0 && pose.stationX > -WIDTH) expect(pose.scroll).toBeCloseTo(-pose.stationX);
      if (pose.rescueX > 0 && pose.rescueX < WIDTH) expect(pose.scroll + pose.rescueX).toBeCloseTo(VISUAL.drive.travelPx);
    }
  });

  it('resumes using surviving slots and finishes ladder, purr, rainbow taps and a fresh station in sprites', () => {
    const first = begin(); drive(first);
    const removed = first.state.flames[0]!;
    const at = atlasHit(`flame-${removed.slot}`);
    for (let index = 0; index < 2; index++) { press(at); tick(first, T.shotFlightMs); }
    const resumed = begin(first.leaveSnapshot().partial);
    expect(resumed.points.hits[`flame-${removed.slot}`]!.visible).toBe(false);
    for (const flame of resumed.state.flames.slice(1)) {
      for (let index = 0; index < 2; index++) { press(atlasHit(`flame-${flame.slot}`)); tick(resumed, T.shotFlightMs); }
    }
    expect(resumed.state.step.phase).toBe('ladder');
    expect(test.prompt).toHaveBeenLastCalledWith(FIRE_TRUCK_LINES.ladderHint);
    expect(test.visible.mock.calls.filter(([key]) => key === 'bg.fire-truck.rainbow').at(-1)?.[1]).toBe(false);
    for (let index = 0; index < T.ladderSections; index++) { press(resumed.points.hits.ladder!); tick(resumed, T.ladderSectionMs); }
    expect(resumed.pose.sections).toBe(T.ladderSections);
    expect(test.frames).toContain('truck/ladder-3/00');
    tick(resumed, T.catBoardMs + T.catDownMs);
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.purr);
    tick(resumed, T.catPurrMs + T.fountainGapMs);
    expect(resumed.pose.rainbow).toBeGreaterThan(0);
    expect(test.visible.mock.calls.filter(([key]) => key === 'bg.fire-truck.rainbow').at(-1)?.[1]).toBe(true);
    const crops = test.crop.mock.calls.filter(([name]) => name === 'bg.fire-truck.rainbow');
    expect(crops.at(-1)?.[3]).toBeGreaterThan(0);
    expect(crops.at(-1)?.[3]).toBeLessThan(WIDTH);
    test.sfx.mockClear(); press({ x: 400, y: 220 });
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.fountain);
    tick(resumed, T.rainbowMs + T.resetMs);
    expect(resumed.pose.sleeping).toBe(true);
    expect(resumed.state.flames.every((flame) => flame.hits === 0)).toBe(true);
  });

  it.each(['Canvas', 'missing binary', 'broken joint'])('keeps interactive sprites with %s', async (reason) => {
    const stage = fakeStage(true); test.stage.mockResolvedValue(stage);
    if (reason === 'Canvas') test.renderer = 1;
    if (reason === 'missing binary') test.missing = 'glb.fire-truck.cat';
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const scene = begin(); await Promise.resolve();
    const visible = (key: string) => test.visible.mock.calls.filter(([name]) => name === key).at(-1)?.[1];
    expect(visible('bell/idle/00')).toBe(true);
    drive(scene);
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.bell);
    expect(visible('shiba/idle/00')).toBe(true);
    press(atlasHit(`flame-${scene.state.flames[0]!.slot}`)); tick(scene, T.shotFlightMs);
    expect(scene.state.flames[0]!.hits).toBe(1);
    scene.emit('shutdown');
    expect(test.stage).toHaveBeenCalledTimes(reason === 'broken joint' ? 1 : 0);
    expect(stage.dispose).toHaveBeenCalledTimes(reason === 'broken joint' ? 1 : 0);
  });

  it('extends and lowers the fallback frames, bounces on hint and tap, and keeps the cat at the drawn basket', () => {
    const { flames } = begin().state;
    const scene = begin({ version: 1, flames: flames.map((item) => ({ ...item, hits: 2 })), step: { phase: 'ladder', sections: 0, elapsedMs: 0 } });
    const lastY = (frame: string) => test.position.mock.calls.filter(([name]) => name === frame).at(-1)?.[2] as number;
    tick(scene, T.idleHintMs);
    const restY = lastY('truck/asleep/00');
    tick(scene, Tokens.Timing.fireTruckHintBounceMs / 2);
    expect(lastY('truck/asleep/00')).toBeLessThan(restY);
    press(scene.points.hits.ladder!); tick(scene, Tokens.Timing.fireTruckTapRippleMs / 2);
    expect(lastY('truck/asleep/00')).toBeLessThan(restY);
    press(scene.points.hits.ladder!); press(scene.points.hits.ladder!);
    const end = T.ladderSections * T.ladderSectionMs + T.catBoardMs;
    if (scene.state.step.phase !== 'ladder') throw Error('Expected ladder');
    tick(scene, end - scene.state.step.elapsedMs);
    expect(test.frames.at(-1)).toBe('truck/ladder-3/00');
    const highY = lastY('cat/idle/00');
    tick(scene, T.catDownMs * 0.33);
    expect(test.frames.at(-1)).toBe('truck/ladder-2/00');
    tick(scene, T.catDownMs * 0.32);
    expect(test.frames.at(-1)).toBe('truck/ladder-1/00');
    expect(lastY('cat/idle/00')).toBeGreaterThan(highY);
    expect(lastY('cat/idle/00')).toBeLessThan(lastY('truck/asleep/00'));
  });

  it('loads the complete real spawn list and places the cat at the moving basket', async () => {
    const stage = fakeStage(); test.stage.mockResolvedValue(stage);
    const { flames } = begin().state;
    const ladderTime = T.ladderSections * T.ladderSectionMs + T.catBoardMs;
    const scene = begin({ version: 1, flames: flames.map((item) => ({ ...item, hits: 2 })),
      step: { phase: 'ladder', sections: T.ladderSections, elapsedMs: ladderTime } });
    await Promise.resolve();
    const loaded = test.stage.mock.calls.at(-1)?.[1] as Record<string, ArrayBuffer>;
    expect([...stage.actors.keys()].sort()).toEqual(Object.keys(loaded).sort());
    for (const binary of assets.binaries!) expect(existsSync(new URL(`../../../public/${binary.path}`, import.meta.url)), binary.path).toBe(true);
    const basket = stage.actors.get('truck')!.node('fire_truck.basket');
    const cat = stage.actors.get('cat')!;
    for (const height of [4, 3, 2]) {
      basket.world.mockReturnValue([0.5, 1.2, height]); tick(scene, T.catDownMs / 8);
      expect(cat.place.mock.results.at(-1)?.value).toMatchObject({ x: 0.5, y: 1.2, z: height + VISUAL.ladder.basketFloor });
    }
  });

  it('moves a car sideways on the siren and stops its note on pause and Home', async () => {
    const stage = fakeStage(); test.stage.mockResolvedValue(stage);
    const scene = begin(); await Promise.resolve();
    press(atlasHit('bell')); tick(scene, T.driveMs / 2);
    const drive = scene.leaveSnapshot().partial;
    const duration = Tokens.Timing.fireTruckBellSwingMs / 2;
    const car = stage.actors.get('car')!;
    tick(scene, duration);
    const lane = car.place.mock.results.at(-1)?.value.y;
    const tappedStage = fakeStage(); test.stage.mockResolvedValue(tappedStage);
    const tapped = begin(drive); await Promise.resolve();
    const rate = 1 + (T.driveMs / T.fastestDriveMs - 1) / T.maxBoosts;
    press(tapped.points.hits.truck!); tick(tapped, duration / rate);
    expect(tappedStage.actors.get('car')!.place.mock.results.at(-1)?.value.y).not.toBeCloseTo(lane);
    expect(test.notes).toHaveBeenCalledWith(FIRE_TRUCK_SFX.siren, 1);
    test.stopNotes.mockClear(); tapped.emit('pause'); expect(test.stopNotes).toHaveBeenCalledOnce();
    tapped.emit('resume'); press(tapped.points.hits.truck!);
    test.stopNotes.mockClear(); tapped.emit('shutdown'); expect(test.stopNotes).toHaveBeenCalledOnce();
  });

  it('scrolls both strips on both trips and switches the Speaker prompt by phase', () => {
    const scene = begin();
    press(atlasHit('bell')); tick(scene, T.driveMs / 3);
    expect(test.clearPrompt).toHaveBeenLastCalledWith(FIRE_TRUCK_LINES.bellHint);
    expect(test.prompt.mock.calls).toEqual([[FIRE_TRUCK_LINES.bellHint]]);
    const checkScroll = (step: Installed) => {
      test.tile.mockClear(); tick(step, T.driveMs / 30); tick(step, T.driveMs / 30);
      for (const name of ['road', 'town']) {
        const frames = test.tile.mock.calls.filter(([key]) => key === `bg.fire-truck.drive-${name}`);
        expect(frames).toHaveLength(2); expect(frames[0]![1]).not.toBe(frames[1]![1]);
      }
    };
    checkScroll(scene);
    tick(scene, T.driveMs);
    expect(test.prompt).toHaveBeenLastCalledWith(FIRE_TRUCK_LINES.sprayHint);
    const returned = begin({ version: 1, flames: scene.state.flames.map((item) => ({ ...item, hits: 2 })),
      step: { phase: 'reset', elapsedMs: T.sleepAfterMs / 2 } });
    checkScroll(returned);
  });

  it('draws fewer moving drops for the same shot in reduced motion', () => {
    const scene = begin(); drive(scene);
    const step = scene.state.step;
    if (step.phase !== 'spray') throw Error('Expected spray');
    const countDrops = (reduced: boolean) => {
      const fx = new FireEffects(reduced, scene.points.hits);
      fx.clock = T.shotFlightMs / 2;
      fx.sync({ ...step, elapsedMs: fx.clock, shots: [{ at: { x: 330, y: 425 }, launchAtMs: 0, target: { kind: 'house' } }] });
      let ink = 0, drops = 0;
      const graphics = new Proxy({}, { get: (_target, key) => (...args: number[]) => {
        if (key === 'fillStyle') ink = args[0]!;
        if (key === 'fillCircle' && ink === VISUAL.ink.core && args[2]! <= VISUAL.effect.dropSize) drops++;
        return graphics;
      } }) as unknown as GameObjects.Graphics;
      fx.draw(graphics, scene.points.nozzle);
      return drops;
    };
    const reduced = countDrops(true);
    expect(reduced).toBeGreaterThan(0);
    expect(reduced).toBeLessThan(countDrops(false));
  });

  it('binds the projected nozzle and three ladder sections, pauses and releases the stage on shutdown', async () => {
    const stage = fakeStage(); test.stage.mockResolvedValue(stage);
    const scene = begin(); await Promise.resolve();
    const truck = stage.actors.get('truck')!;
    expect(truck.node('fire_truck.lids').show).toHaveBeenLastCalledWith(true);
    drive(scene);
    expect(truck.node('fire_truck.nozzle_tip').world).toHaveBeenCalled();
    const target = scene.points.hits.ladder!;
    press(target); tick(scene, T.shotFlightMs);
    expect(scene.state.step.phase).toBe('spray');
    expect(test.sfx).toHaveBeenCalledWith(FIRE_TRUCK_SFX.rattle);
    expect(truck.node('fire_truck.ladder_base').rotate).toHaveBeenCalled();
    expect(scene.points.nozzle.x).not.toBe(VISUAL.p.nozzle[0]);
    scene.emit('pause'); stage.update.mockClear(); tick(scene, T.driveMs);
    expect(stage.setPaused).toHaveBeenLastCalledWith(true);
    expect(stage.update).not.toHaveBeenCalled();
    scene.emit('resume'); expect(stage.setPaused).toHaveBeenLastCalledWith(false);
    scene.emit('shutdown'); expect(stage.dispose).toHaveBeenCalledOnce();
  });

  it('disposes a stage that resolves after Home, and reduced motion never shakes a soaked pet', async () => {
    test.reduced = true;
    const stage = fakeStage(); let resolve!: (stage: ReturnType<typeof fakeStage>) => void;
    test.stage.mockReturnValue(new Promise((done) => { resolve = done; }));
    const scene = begin(); drive(scene);
    press(scene.points.hits.shiba!); tick(scene, T.shotFlightMs + Tokens.Timing.fireTruckShakeMs / 8);
    expect(scene.fx.shake('shiba')).toBe(0);
    scene.emit('shutdown'); resolve(stage); await Promise.resolve();
    expect(stage.dispose).toHaveBeenCalledOnce();
    expect(stage.actors.size).toBe(0);
  });
});
