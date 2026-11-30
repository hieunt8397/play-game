import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { PerspectiveCamera, Skeleton, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LION_SPRINGS,
  blenderToThree,
  cameraPose,
  createThreeStage,
  kickSpring,
  loopsByDefault,
  ndcToDesign,
  stepBlend,
  stepSpring,
  type CameraJson,
  type SpringState,
} from './three-stage';

// The courtyard camera.json from the approved prototype (scratchpad lion/court/out/camera.json), with the
// design-px points Blender itself projected (`screen_px`).
const CAM: CameraJson = {
  stage: [1024, 768],
  camera: {
    location: [-3.7173, -2.7872, 2.1753],
    rotation_euler_xyz: [1.41422, 0.0, -0.859887],
    lens_mm: 26.0,
    sensor_width_mm: 36.0,
    sensor_fit: 'HORIZONTAL',
    clip: [0.1, 400],
  },
  sun: { direction_to_sun: [-0.4096, -0.7094, 0.5736], color_srgb: '#FFDDB2', energy: 3.6 },
};

const BLENDER_PROJECTED: ReadonlyArray<{ world: [number, number, number]; px: [number, number] }> = [
  { world: [0, 0, 0], px: [559.2, 598.4] },
  { world: [0, -0.45, 0], px: [616.6, 619.2] },
  { world: [0, 1.9, 0], px: [376.4, 532.4] },
  { world: [0, -0.1, 1.55], px: [574.4, 368.8] },
  { world: [0, -0.75, 2.2], px: [671.4, 262.7] },
];

function threeCamera(cam: CameraJson): PerspectiveCamera {
  const pose = cameraPose(cam);
  const c = new PerspectiveCamera(pose.vfovDeg, pose.aspect, pose.near, pose.far);
  c.position.set(...pose.position);
  c.up.set(...pose.up);
  c.lookAt(pose.position[0] + pose.forward[0], pose.position[1] + pose.forward[1], pose.position[2] + pose.forward[2]);
  c.updateMatrixWorld();
  return c;
}

describe('cameraPose (Blender camera.json → three.js)', () => {
  it('blenderToThree swaps Z-up to Y-up', () => {
    expect(blenderToThree([1, 2, 3])).toEqual([1, 3, -2]);
  });

  it('a 26 mm lens on a 36 mm sensor, horizontal fit, 4:3 → the Blender vertical FOV', () => {
    expect(cameraPose(CAM).vfovDeg).toBeCloseTo(54.879, 2);
    expect(cameraPose({ ...CAM, camera: { ...CAM.camera, sensor_fit: 'VERTICAL' } }).vfovDeg).toBeCloseTo(69.39, 1);
  });

  it('forward and up are unit and orthogonal', () => {
    const { forward, up } = cameraPose(CAM);
    const f = new Vector3(...forward);
    const u = new Vector3(...up);
    expect(f.length()).toBeCloseTo(1, 6);
    expect(u.length()).toBeCloseTo(1, 6);
    expect(f.dot(u)).toBeCloseTo(0, 6);
  });

  it('three.js projects the courtyard points where Blender rendered them (≤ 1 px)', () => {
    const cam = threeCamera(CAM);
    for (const { world, px } of BLENDER_PROJECTED) {
      const p = new Vector3(...blenderToThree(world)).project(cam);
      const d = ndcToDesign(p.x, p.y, 1024, 768);
      expect(Math.abs(d.x - px[0]), `x of ${world.join(',')}`).toBeLessThan(1);
      expect(Math.abs(d.y - px[1]), `y of ${world.join(',')}`).toBeLessThan(1);
    }
  });
});

describe('springs', () => {
  const ear = LION_SPRINGS.find((s) => s.bone === 'ear_L')!;

  it('covers the ears, horn pompom, tail and spine', () => {
    expect(LION_SPRINGS.map((s) => s.bone).sort()).toEqual(['ear_L', 'ear_R', 'horn_pom', 'spine5', 'tail']);
  });

  it('an impulse swings and then settles back to rest', () => {
    const s: SpringState = { th: 0, w: 0 };
    kickSpring(s, ear, 1);
    let peak = 0;
    for (let i = 0; i < 30; i++) {
      stepSpring(s, ear, 0, 1 / 60);
      peak = Math.max(peak, Math.abs(s.th));
    }
    expect(peak).toBeGreaterThan(0.05);
    for (let i = 0; i < 600; i++) stepSpring(s, ear, 0, 1 / 60);
    expect(Math.abs(s.th)).toBeLessThan(1e-3);
  });

  it('stays clamped and stable at the longest frame step', () => {
    const s: SpringState = { th: 0, w: 0 };
    for (let i = 0; i < 200; i++) {
      kickSpring(s, ear, 5);
      stepSpring(s, ear, 3, 0.05);
      expect(Math.abs(s.th)).toBeLessThanOrEqual(0.6);
      expect(Number.isFinite(s.w)).toBe(true);
    }
  });

  it('left and right ears flap opposite ways', () => {
    const r = LION_SPRINGS.find((s) => s.bone === 'ear_R')!;
    const a: SpringState = { th: 0, w: 0 };
    const b: SpringState = { th: 0, w: 0 };
    stepSpring(a, ear, 1, 1 / 60);
    stepSpring(b, r, 1, 1 / 60);
    expect(Math.sign(a.th)).toBe(-Math.sign(b.th));
  });
});

describe('stepBlend (cross-fades)', () => {
  it('weights always sum to 1 and the target reaches 1 after the fade', () => {
    const raw = new Map<string, number>([['idle', 1]]);
    let w = stepBlend(raw, 'hop', 0, 0.16);
    expect(w.get('hop')).toBe(0);
    expect(w.get('idle')).toBe(1);
    for (let t = 0; t < 10; t++) {
      w = stepBlend(raw, 'hop', 1 / 60, 0.16);
      expect([...w.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
    }
    expect(w.get('hop')).toBe(1);
    expect(w.get('idle')).toBe(0);
  });

  it('a new fade mid-fade starts from the mix on screen (no jump)', () => {
    const raw = new Map<string, number>([['idle', 1]]);
    for (let t = 0; t < 5; t++) stepBlend(raw, 'hop', 1 / 60, 0.16);
    const before = stepBlend(raw, 'hop', 0, 0.16);
    const after = stepBlend(raw, 'bow', 0, 0.16);
    expect(after.get('hop')).toBeCloseTo(before.get('hop')!, 9);
    expect(after.get('idle')).toBeCloseTo(before.get('idle')!, 9);
    expect(after.get('bow')).toBe(0);
  });

  it('a zero fade cuts at once; the first clip gets full weight', () => {
    expect(stepBlend(new Map([['idle', 1]]), 'hop', 0, 0).get('hop')).toBe(1);
    expect(stepBlend(new Map<string, number>(), 'idle', 0, 0.16).get('idle')).toBe(1);
  });
});

it('idle and sleep loop by default; one-shots do not; an explicit loop wins', () => {
  expect(loopsByDefault('idle')).toBe(true);
  expect(loopsByDefault('sleep')).toBe(true);
  expect(loopsByDefault('hop')).toBe(false);
  expect(loopsByDefault('sway', { loop: true })).toBe(true);
  expect(loopsByDefault('idle', { loop: false })).toBe(false);
});

// --- createThreeStage runtime. Node has no WebGL, so the renderer and PMREM are fakes. The scene graph, the clips
// and the AnimationMixer are real three.js, so cross-fades and `finished` events run for real. ---------------------

interface FakeRenderer {
  readonly render: ReturnType<typeof vi.fn>;
  readonly forceContextLoss: ReturnType<typeof vi.fn>;
}

const fakes = vi.hoisted(() => ({ fail: false, renderers: [] as unknown[] }));

vi.mock('three', async (importOriginal) => {
  const actual = await importOriginal<typeof import('three')>();
  class WebGLRenderer {
    readonly domElement: { width: number; height: number };
    readonly shadowMap = { enabled: false, type: 0 };
    readonly renderLists = { dispose: vi.fn() };
    readonly render = vi.fn();
    readonly dispose = vi.fn();
    readonly forceContextLoss = vi.fn();
    private ratio = 1;
    constructor(o: { canvas: { width: number; height: number } }) {
      if (fakes.fail) throw new Error('WebGL unavailable');
      this.domElement = o.canvas;
      fakes.renderers.push(this);
    }
    setPixelRatio(r: number): void {
      this.ratio = r;
    }
    setSize(w: number, h: number): void {
      this.domElement.width = w * this.ratio;
      this.domElement.height = h * this.ratio;
    }
    setClearColor(): void {}
  }
  class PMREMGenerator {
    fromScene(): { texture: InstanceType<typeof actual.Texture>; dispose: () => void } {
      return { texture: new actual.Texture(), dispose: vi.fn() };
    }
    dispose(): void {}
  }
  return { ...actual, WebGLRenderer, PMREMGenerator };
});

// The lion stand-in: a skinned mesh with a `root` bone and an `ear_L` bone (so a spring runs). Each clip moves
// `root.position.y`: idle holds 0, hop rises to 1, bow sinks to -1.
vi.mock('three/addons/loaders/GLTFLoader.js', async () => {
  const T = await vi.importActual<typeof import('three')>('three');
  const track = (values: number[], times: number[]): InstanceType<typeof T.VectorKeyframeTrack> => new T.VectorKeyframeTrack('root.position', times, values);
  class GLTFLoader {
    setMeshoptDecoder(): this {
      return this;
    }
    async parseAsync(): Promise<{ scene: InstanceType<typeof T.Group>; animations: InstanceType<typeof T.AnimationClip>[] }> {
      const scene = new T.Group();
      const root = new T.Bone();
      root.name = 'root';
      const ear = new T.Bone();
      ear.name = 'ear_L';
      root.add(ear);
      const skin = new T.SkinnedMesh(new T.BufferGeometry(), new T.MeshStandardMaterial());
      skin.name = 'body';
      skin.add(root);
      skin.bind(new T.Skeleton([root, ear]));
      scene.add(skin);
      return {
        scene,
        animations: [
          new T.AnimationClip('idle', 1, [track([0, 0, 0, 0, 0, 0], [0, 1])]),
          new T.AnimationClip('hop', 0.5, [track([0, 0, 0, 0, 1, 0], [0, 0.5])]),
          new T.AnimationClip('bow', 0.5, [track([0, 0, 0, 0, -1, 0], [0, 0.5])]),
        ],
      };
    }
  }
  return { GLTFLoader };
});
vi.mock('three/addons/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: { ready: Promise.resolve() } }));
vi.mock('three/addons/environments/RoomEnvironment.js', async () => {
  const T = await vi.importActual<typeof import('three')>('three');
  return { RoomEnvironment: T.Scene };
});

function stubScene(): { scene: Scene; events: EventEmitter; textures: Map<string, unknown>; remove: ReturnType<typeof vi.fn> } {
  const events = new EventEmitter();
  const textures = new Map<string, unknown>();
  const remove = vi.fn((key: string) => textures.delete(key));
  const image = { setOrigin: () => image, setDisplaySize: () => image, destroy: vi.fn() };
  const scene = {
    events,
    textures: {
      createCanvas: (key: string) => {
        const tex = { source: [{ image: { pooled: true } }], refresh: vi.fn() };
        textures.set(key, tex);
        return tex;
      },
      exists: (key: string) => textures.has(key),
      remove,
    },
    add: { image: () => image },
  };
  return { scene: scene as unknown as Scene, events, textures, remove };
}

describe('createThreeStage (runtime, faked WebGL)', () => {
  beforeEach(() => {
    fakes.fail = false;
    fakes.renderers.length = 0;
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }), visibilityState: 'visible' });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  const lastRenderer = (): FakeRenderer => fakes.renderers.at(-1) as FakeRenderer;
  const make = async (scene: Scene) => (await createThreeStage(scene, new ArrayBuffer(8), { camera: CAM }))!;

  it('(a) a renderer that throws resolves to null with a console.warn', async () => {
    fakes.fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await expect(createThreeStage(stubScene().scene, new ArrayBuffer(8), { camera: CAM })).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('(b) dispose loses the context once, removes the canvas texture and frees the skeleton; a second call does nothing', async () => {
    const { scene, textures, remove } = stubScene();
    const stage = await make(scene);
    expect(stage).not.toBeNull();
    const [key] = [...textures.keys()];
    const skeletonDispose = vi.spyOn(Skeleton.prototype, 'dispose');
    stage.dispose();
    const r = lastRenderer();
    expect(r.forceContextLoss).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledWith(key);
    expect(textures.size).toBe(0);
    expect(skeletonDispose).toHaveBeenCalled();
    stage.dispose();
    expect(r.forceContextLoss).toHaveBeenCalledOnce();
    expect(remove).toHaveBeenCalledOnce();
  });

  it('(c) update does nothing after sleep / pause and renders again after wake / resume', async () => {
    const { scene, events } = stubScene();
    const stage = await make(scene);
    const r = lastRenderer();
    const renders = (): number => r.render.mock.calls.length;
    const first = renders(); // the first frame is drawn at creation
    stage.update(16);
    expect(renders()).toBe(first + 1);
    for (const [off, on] of [
      ['sleep', 'wake'],
      ['pause', 'resume'],
    ] as const) {
      events.emit(off);
      const n = renders();
      stage.update(16);
      stage.update(16);
      expect(renders(), off).toBe(n);
      events.emit(on);
      stage.update(16);
      expect(renders(), on).toBe(n + 1);
    }
    stage.dispose();
  });

  it('(d) play(a) then play(b) resolves a; an ended one-shot fades (not cuts) back to the base loop', async () => {
    const stage = await make(stubScene().scene);
    const { actor } = stage;
    expect(actor.current()).toBe('idle');

    let aDone = false;
    void actor.play('hop').then(() => (aDone = true));
    void actor.play('bow');
    await Promise.resolve();
    expect(aDone).toBe(true);
    expect(actor.current()).toBe('bow');

    // A hop that runs to its end: root.y rises to 1 and is held, then the actor fades back to idle (root.y 0).
    let hopDone = false;
    void actor.play('hop', { fadeMs: 0 }).then(() => (hopDone = true));
    for (let i = 0; i < 12 && !hopDone; i++) {
      stage.update(50);
      await Promise.resolve();
    }
    expect(hopDone).toBe(true);
    expect(actor.current()).toBe('hop');
    // Screen y grows downward, so a raised root has a smaller y.
    const rootY = (): number => actor.screenPoint('root').y;
    const atHopEnd = rootY();
    stage.update(50); // the ended one-shot starts the fade back to the base loop
    expect(actor.current()).toBe('idle');
    const midFade = rootY();
    for (let i = 0; i < 10; i++) stage.update(50);
    const rested = rootY();
    expect(midFade).toBeGreaterThan(atHopEnd);
    expect(rested).toBeGreaterThan(midFade);
    stage.dispose();
  });
});
