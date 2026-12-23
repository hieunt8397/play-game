import { EventEmitter } from 'node:events';
import type { Scene } from 'phaser';
import { Bone, BoxGeometry, Color, CustomToneMapping, DirectionalLight, Float32BufferAttribute, Group, HemisphereLight, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, ShadowMaterial, Skeleton, SkinnedMesh, Texture, Uint16BufferAttribute, Vector3, WebGLRenderTarget } from 'three';
import type { Scene as ThreeScene } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import cameraJson from '../content/generated/lion-dance.camera.json';
import { createToyStage, type ToyCamera, type ToyStage, type Vec3 } from './toy-stage.ts';

interface Parsed { scene: Group; scenes?: Group[] }
const fakes = vi.hoisted(() => ({
  fail: false,
  parse: vi.fn<(buffer: ArrayBuffer) => Promise<Parsed>>(),
  renderers: [] as Renderer[],
  environment: vi.fn<(room: ThreeScene, sigma: number) => WebGLRenderTarget>(),
  disposePMREM: vi.fn(),
}));

class Renderer {
  readonly domElement: HTMLCanvasElement;
  readonly shadowMap = { enabled: false, type: 0 };
  readonly render = vi.fn((scene: ThreeScene) => scene.updateMatrixWorld(true));
  readonly dispose = vi.fn();
  readonly forceContextLoss = vi.fn();
  private ratio = 1;
  constructor({ canvas }: { canvas: HTMLCanvasElement }) {
    if (fakes.fail) throw new Error('WebGL unavailable');
    this.domElement = canvas;
    fakes.renderers.push(this);
  }
  setPixelRatio(ratio: number): void { this.ratio = ratio; }
  setSize(width: number, height: number): void {
    this.domElement.width = width * this.ratio;
    this.domElement.height = height * this.ratio;
  }
  setClearColor(): void {}
}

vi.mock('three', async (importOriginal) => ({
  ...await importOriginal<typeof import('three')>(),
  WebGLRenderer: function (options: { canvas: HTMLCanvasElement }) { return new Renderer(options); },
  PMREMGenerator: class {
    fromScene = fakes.environment;
    dispose = fakes.disposePMREM;
  },
}));
vi.mock('three/addons/libs/meshopt_decoder.module.js', () => ({ MeshoptDecoder: { ready: Promise.resolve() } }));

const CAMERA: ToyCamera = { ...cameraJson, stage: [cameraJson.stage[0]!, cameraJson.stage[1]!] };
const BYTES = new ArrayBuffer(8);

function stubScene() {
  const events = new EventEmitter();
  const pooled = { pooled: true };
  const texture = { source: [{ image: pooled }], refresh: vi.fn() };
  const keys = new Set<string>();
  const remove = vi.fn((key: string) => keys.delete(key));
  const image = { setOrigin: vi.fn(() => image), setDisplaySize: vi.fn(() => image), destroy: vi.fn() };
  const scene = {
    events,
    textures: {
      createCanvas: vi.fn((key: string) => { keys.add(key); return texture; }),
      exists: (key: string) => keys.has(key),
      remove,
    },
    add: { image: vi.fn(() => image) },
  };
  return { scene: scene as unknown as Scene, events, image, pooled, remove, texture, createCanvas: scene.textures.createCanvas };
}

function prefab() {
  const scene = new Group();
  const joint = new Group();
  const tip = new Mesh(new BoxGeometry(0.2, 0.2, 0.2), new MeshStandardMaterial());
  joint.name = 'boom';
  tip.name = 'bucket';
  tip.position.set(1, 0, 0);
  joint.add(tip);
  scene.add(joint);
  return { scene, joint, tip };
}

function renderer(): Renderer { return fakes.renderers.at(-1)!; }
function world(): ThreeScene { return renderer().render.mock.lastCall![0]; }

function dottedJointGlb(): ArrayBuffer {
  const triangle = new Float32Array([0, 0, 0, 0.25, 0, 0, 0, 0.25, 0]);
  const json = new TextEncoder().encode(JSON.stringify({
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [
      { name: 'excavator.base', children: [1, 5, 6, 7, 8, 9, 10, 11] },
      { name: 'excavator.boom', mesh: 0, translation: [0, 1, 0], children: [2] },
      { name: 'fire_truck.ladder_1', translation: [2, 0, 0], children: [3, 4] },
      { name: 'fire_truck.ladder_1.shell', mesh: 0, translation: [0, 0, 1] },
      { name: 'ladder.tip', translation: [1, 0, 0] },
      ...Array.from({ length: 7 }, (_, index) => ({ name: `extra.${index}` })),
    ],
    meshes: [{ name: 'shell', primitives: [{ attributes: { POSITION: 0 } }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 3, type: 'VEC3', min: [0, 0, 0], max: [0.25, 0.25, 0] }],
    bufferViews: [{ buffer: 0, byteLength: triangle.byteLength }],
    buffers: [{ byteLength: triangle.byteLength }],
  }));
  const jsonLength = Math.ceil(json.length / 4) * 4;
  const binaryHeader = 20 + jsonLength;
  const glb = new ArrayBuffer(binaryHeader + 8 + triangle.byteLength);
  const header = new DataView(glb);
  header.setUint32(0, 0x46546c67, true);
  header.setUint32(4, 2, true);
  header.setUint32(8, glb.byteLength, true);
  header.setUint32(12, jsonLength, true);
  header.setUint32(16, 0x4e4f534a, true);
  header.setUint32(binaryHeader, triangle.byteLength, true);
  header.setUint32(binaryHeader + 4, 0x004e4942, true);
  const bytes = new Uint8Array(glb);
  bytes.fill(0x20, 20, binaryHeader);
  bytes.set(json, 20);
  bytes.set(new Uint8Array(triangle.buffer), binaryHeader + 8);
  return glb;
}

function instance(): InstancedMesh {
  const meshes = world().children.filter((object): object is InstancedMesh => (object as InstancedMesh).isInstancedMesh);
  expect(meshes).toHaveLength(1);
  return meshes[0]!;
}

async function make(scene = stubScene().scene, models: Record<string, ArrayBuffer> = { digger: BYTES }): Promise<ToyStage> {
  const stage = await createToyStage(scene, models, { camera: CAMERA });
  if (!stage) throw new Error('test stage did not initialize');
  return stage;
}

function expectVec(actual: Vec3 | null, expected: Vec3): void {
  expect(actual).not.toBeNull();
  expected.forEach((value, index) => expect(actual![index]).toBeCloseTo(value, 5));
}

function xyz(mesh: InstancedMesh, index = 0): Vec3 {
  const matrix = new Matrix4();
  mesh.getMatrixAt(index, matrix);
  const { x, y, z } = new Vector3().setFromMatrixPosition(matrix);
  return [x, -z, y];
}

describe('createToyStage (real three.js objects, faked WebGL and Phaser)', () => {
  beforeEach(() => {
    fakes.fail = false;
    fakes.parse.mockReset().mockImplementation(async () => prefab());
    vi.spyOn(GLTFLoader.prototype, 'parseAsync').mockImplementation((data) => fakes.parse(data as ArrayBuffer) as Promise<GLTF>);
    fakes.renderers.length = 0;
    fakes.environment.mockReset().mockImplementation(() => new WebGLRenderTarget(4, 4));
    fakes.disposePMREM.mockClear();
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }), visibilityState: 'visible' });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it.each([
    { color_srgb: undefined, expected: new Color().setRGB(1, 0.95, 0.87) },
    { color_srgb: '#FFE9CA', expected: new Color('#FFE9CA') },
  ])('uses the exported sun colour ($color_srgb) and toy-only lighting options', async ({ color_srgb, expected }) => {
    const options = {
      camera: { ...CAMERA, sun: {
        direction_to_sun: CAMERA.sun.direction_to_sun, color: [1, 0.95, 0.87], energy: 2,
        ...(color_srgb ? { color_srgb } : {}),
      } },
      exposure: 0.98, environment: 0.31, groundFill: '#A8D6AC',
      shadow: { center: [0, 0, 0] as const, radius: 11, softness: 12, opacity: 0.2 },
    };
    const stage = await createToyStage(stubScene().scene, { digger: BYTES }, options);
    expect(stage).not.toBeNull();
    expect(renderer()).toMatchObject({ toneMapping: CustomToneMapping, toneMappingExposure: 0.98 });
    expect(world().environmentIntensity).toBe(0.31);
    const sun = world().children.find((object) => object instanceof DirectionalLight && object.castShadow) as DirectionalLight;
    expect(sun.color).toEqual(expected);
    expect(sun.intensity).toBe(2);
    expect(sun.shadow.radius).toBe(12);
    const hemisphere = world().children.find((object) => object instanceof HemisphereLight) as HemisphereLight;
    expect(hemisphere.groundColor.getHexString()).toBe('a8d6ac');
    const floor = world().children.find((object) => object instanceof Mesh && object.material instanceof ShadowMaterial) as Mesh;
    expect(floor.material).toMatchObject({ opacity: 0.2, toneMapped: false });
    stage!.dispose();
  });

  it('finds authored dotted joint names through the real GLTFLoader', async () => {
    vi.mocked(GLTFLoader.prototype.parseAsync).mockRestore();
    const stage = await make(stubScene().scene, { digger: dottedJointGlb() });
    const actor = stage.spawn('digger');
    const boom = actor.node('excavator.boom');
    const ladder = actor.node('fire_truck.ladder_1');
    const shell = actor.node('fire_truck.ladder_1.shell');
    const tip = actor.node('ladder.tip');
    expectVec(boom.world(), [0, 0, 1]);
    expectVec(ladder.world(), [2, 0, 1]);
    expectVec(shell.world(), [2, -1, 1]);
    boom.rotate('z', Math.PI / 2);
    expect(actor.node('excavatorboom')).toBe(boom);
    expectVec(ladder.world(), [0, 2, 1]);
    expectVec(shell.world(), [1, 2, 1]);
    ladder.rotate('y', Math.PI / 2);
    expectVec(tip.world(), [0, 2, 0]);
    expect(() => actor.node('missing')).toThrow(
      'actor "digger" has no node "missing". Available: excavator.base, excavator.boom, fire_truck.ladder_1, fire_truck.ladder_1.shell, ladder.tip, extra.0, extra.1, extra.2, extra.3, extra.4',
    );
    expect(() => actor.node('missing')).not.toThrow(/extra\.5/);
    stage.dispose();
  });

  it.each([
    { axis: 'x', child: [0, 0, -1], expected: [0, 0, 1] },
    { axis: 'y', child: [1, 0, 0], expected: [0, 0, -1] },
    { axis: 'z', child: [1, 0, 0], expected: [0, 1, 0] },
  ] as const)('maps Blender axis $axis and the sign of its rotation', async ({ axis, child, expected }) => {
    const model = prefab();
    model.tip.position.set(child[0], child[1], child[2]);
    fakes.parse.mockResolvedValueOnce(model);
    const stage = await make();
    const actor = stage.spawn('digger');
    actor.node('boom').rotate(axis, Math.PI / 2);
    expectVec(actor.node('bucket').world(), expected);
    stage.dispose();
  });

  it('preserves authored transforms and composes rest-relative edits through the parent chain', async () => {
    const model = prefab();
    model.scene.position.x = 0.5;
    model.joint.position.set(1, 2, -3);
    model.joint.rotation.y = Math.PI / 2;
    model.joint.scale.set(2, 3, 4);
    fakes.parse.mockResolvedValueOnce(model);
    const stage = await make();
    const actor = stage.spawn('digger', { x: 10, y: 20, z: 1, yaw: Math.PI / 2, scale: 2 });
    const boom = actor.node('boom');
    const bucket = actor.node('bucket');
    expectVec(bucket.world(), [0, 23, 5]);
    actor.place({ x: 0, y: 0, yaw: 0, scale: 1 });
    expectVec(bucket.world(), [1.5, 5, 3]);
    boom.rotate('y', Math.PI / 2);
    boom.rotate('y', Math.PI / 2);
    expectVec(bucket.world(), [1.5, 3, 1]);
    boom.rotate('z', Math.PI / 2);
    expectVec(bucket.world(), [1.5, 3, 1]);
    boom.rotate('y', 0);
    expectVec(bucket.world(), [-0.5, 3, 3]);
    boom.rotate('z', 0);
    boom.move([2, -4, 6]);
    boom.move([2, -4, 6]);
    boom.scale([0.5, 2, 3]);
    bucket.move([0, 1, 1]);
    expectVec(boom.world(), [3.5, -1, 9]);
    expectVec(bucket.world(), [-4.5, 0, 18]);
    boom.scale(2);
    boom.scale(2);
    expectVec(bucket.world(), [-4.5, 3, 15]);
    stage.dispose();
  });

  it('shares clone geometry and materials but not node transforms, visibility or removal', async () => {
    const stage = await make();
    const first = stage.spawn('digger');
    const second = stage.spawn('digger');
    const meshes: Mesh[] = [];
    world().traverse((object) => { if (object.name === 'bucket') meshes.push(object as Mesh); });
    expect(meshes).toHaveLength(2);
    expect(meshes[0]!.geometry).toBe(meshes[1]!.geometry);
    expect(meshes[0]!.material).toBe(meshes[1]!.material);
    expect(() => first.node('hook')).toThrow(/actor "digger" has no node "hook"/);
    const original = second.screenRect();
    const padded = second.screenRect(10);
    expect(original.w).toBeGreaterThan(0);
    expect(original.h).toBeGreaterThan(0);
    expect(padded).toEqual({ x: original.x - 10, y: original.y - 10, w: original.w + 20, h: original.h + 20 });
    first.place({ x: -0.4 });
    first.node('boom').rotate('z', Math.PI / 2);
    expectVec(first.node('bucket').world(), [-0.4, 1, 0]);
    expect(first.screenRect()).not.toEqual(original);
    first.node('boom').show(false);
    expect(first.screenRect().w).toBe(0);
    first.remove();
    first.remove();
    expect(second.screenRect()).toEqual(original);
    expectVec(second.node('bucket').world(), [1, 0, 0]);
    second.setVisible(false);
    expect(second.screenRect().w).toBe(0);
    second.setVisible(true);
    expect(second.screenRect()).toEqual(original);
    stage.dispose();
  });

  it('matches Blender design pixels and unprojects onto an arbitrary horizontal plane', async () => {
    const stub = stubScene();
    const stage = await createToyStage(stub.scene, {}, { camera: CAMERA, pixelRatio: 1.5 });
    expect(stage?.image).toBe(stub.image);
    expect(stub.createCanvas).toHaveBeenCalledWith(expect.any(String), 1536, 1152);
    expect(stub.image.setDisplaySize).toHaveBeenCalledWith(1024, 768);
    const { x, y } = stage!.project([0, 0, 0]);
    expect(x).toBeCloseTo(cameraJson.screen_px.lion_origin[0]!, 0);
    expect(y).toBeCloseTo(cameraJson.screen_px.lion_origin[1]!, 0);
    expectVec(stage!.ground(x, y), [0, 0, 0]);
    const point = [0.25, -0.4, 0.8] as const;
    const px = stage!.project(point);
    expectVec(stage!.ground(px.x, px.y, point[2]), point);
    expect(stage!.ground(x, y, 50)).toBeNull();
    stage!.dispose();
  });

  it('uses the soft room environment for reflections without changing the transparent background', async () => {
    const releaseRoom = vi.spyOn(RoomEnvironment.prototype, 'dispose');
    const stage = await createToyStage(stubScene().scene, {}, { camera: CAMERA, environment: 0.6 });
    const scene = world();
    const target = fakes.environment.mock.results[0]!.value as WebGLRenderTarget;
    expect(fakes.environment).toHaveBeenCalledExactlyOnceWith(expect.any(RoomEnvironment), 0.04);
    expect(releaseRoom).toHaveBeenCalledOnce();
    expect(fakes.disposePMREM).toHaveBeenCalledOnce();
    expect(scene.environment).toBe(target.texture);
    expect(scene.environmentIntensity).toBe(0.6);
    expect(scene.background).toBeNull();
    stage!.dispose();
  });

  it('uses a capped batch, compacts colours on expiry and hides the mesh when empty', async () => {
    const stage = await make();
    const drops = stage.particles({ max: 2, shape: 'drop', colours: ['#ffffff', '#f00000'] });
    const mesh = instance();
    expect(mesh.visible).toBe(false);
    drops.emit({ at: [1, 2, 3], velocity: [4, 2, 1], size: 0.2, lifeMs: 250, gravity: 10 });
    drops.emit({ at: [0, 0, 2], velocity: [0, 0, 0], size: 0.4, lifeMs: 500, colour: 1 });
    drops.emit({ at: [8, 8, 8], velocity: [0, 0, 0], size: 1, lifeMs: 1000 });
    expect(mesh.visible).toBe(true);
    expect(mesh.count).toBe(2);
    expect(drops.count()).toBe(2);
    stage.update(200);
    expectVec(xyz(mesh), [1.8, 2.4, 3]);
    stage.update(50);
    expect(drops.count()).toBe(1);
    const colour = new Color();
    mesh.getColorAt(0, colour);
    expect(colour.getHexString()).toBe('f00000');
    expectVec(xyz(mesh), [0, 0, 2]);
    stage.update(250);
    expect(drops.count()).toBe(0);
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBe(false);
    drops.emit({ at: [0, 0, 0], velocity: [0, 0, 0], size: 1, lifeMs: 500 });
    drops.clear();
    expect(mesh.visible).toBe(false);
    expect(drops.count()).toBe(0);
    stage.dispose();
  });

  it('integrates gravity and a floor bounce identically at 30 and 60 fps', async () => {
    const simulate = async (fps: number) => {
      const stage = await make();
      stage.particles({ max: 1, colours: [] }).emit({ at: [0, 0, 1], velocity: [2, 3, 0], size: 1, lifeMs: 1100, gravity: 8, floorZ: 0, bounce: 0.5 });
      for (let frame = 0; frame < fps * 0.6; frame++) stage.update(1000 / fps);
      const afterBounce = xyz(instance());
      for (let frame = 0; frame < fps * 0.4; frame++) stage.update(1000 / fps);
      const afterSecondBounce = xyz(instance());
      stage.dispose();
      return { afterBounce, afterSecondBounce };
    };
    const slow = await simulate(30);
    const fast = await simulate(60);
    expectVec(slow.afterBounce, [1.2, 1.8, 0.16]);
    expectVec(fast.afterBounce, slow.afterBounce);
    expectVec(slow.afterSecondBounce, [2, 3, 0]);
    expectVec(fast.afterSecondBounce, slow.afterSecondBounce);
  });

  it('bakes a multipart particle model into just one draw batch', async () => {
    const model = prefab();
    const other = new Mesh(new BoxGeometry(1, 1, 1), model.tip.material);
    other.position.x = -2;
    model.scene.add(other);
    fakes.parse.mockResolvedValueOnce(model);
    const stage = await make();
    stage.particles({ max: 4, model: 'digger', colours: ['#ffffff'] });
    const mesh = instance();
    mesh.geometry.computeBoundingBox();
    expect(mesh.geometry.boundingBox?.min.x).toBeCloseTo(-2.5);
    expect(mesh.geometry.boundingBox?.max.x).toBeCloseTo(1.1);
    stage.dispose();
  });

  it('does not render, upload or advance particles while paused, asleep or document-hidden', async () => {
    const stub = stubScene();
    const stage = await make(stub.scene);
    const particles = stage.particles({ max: 1, colours: [] });
    particles.emit({ at: [0, 0, 0], velocity: [1, 0, 0], size: 1, lifeMs: 150 });
    stage.setPaused(true);
    stage.update(1000);
    stage.setPaused(false);
    stub.events.emit('sleep');
    stage.update(1000);
    stub.events.emit('wake');
    vi.stubGlobal('document', { visibilityState: 'hidden' });
    stage.update(1000);
    expect(renderer().render).toHaveBeenCalledOnce();
    expect(stub.texture.refresh).toHaveBeenCalledOnce();
    expect(particles.count()).toBe(1);
    vi.stubGlobal('document', { visibilityState: 'visible' });
    stage.update(100);
    expectVec(xyz(instance()), [0.1, 0, 0]);
    expect(renderer().render).toHaveBeenCalledTimes(2);
    expect(stub.texture.refresh).toHaveBeenCalledTimes(2);
    stage.dispose();
  });

  it('warns and falls back on WebGL failure before attempting any parsing', async () => {
    fakes.fail = true;
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stub = stubScene();
    await expect(createToyStage(stub.scene, { digger: BYTES }, { camera: CAMERA })).resolves.toBeNull();
    expect(warn).toHaveBeenCalledOnce();
    expect(fakes.parse).not.toHaveBeenCalled();
    expect(stub.events.eventNames()).toEqual([]);
  });

  it('falls back on a later parse failure and releases previously parsed resources and the context', async () => {
    const model = prefab();
    const release = vi.spyOn(model.tip.geometry, 'dispose');
    fakes.parse.mockResolvedValueOnce(model).mockRejectedValueOnce(new Error('invalid GLB'));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const stub = stubScene();
    await expect(createToyStage(stub.scene, { digger: BYTES, truck: BYTES }, { camera: CAMERA })).resolves.toBeNull();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('fallback'), expect.objectContaining({ message: expect.stringContaining('truck') }));
    expect(release).toHaveBeenCalledOnce();
    expect(renderer().dispose).toHaveBeenCalledOnce();
    expect(renderer().forceContextLoss).toHaveBeenCalledOnce();
    expect(stub.createCanvas).not.toHaveBeenCalled();
    expect(stub.events.eventNames()).toEqual([]);
  });

  it('releases WebGL immediately on shutdown during parsing and frees the late model', async () => {
    const stub = stubScene();
    const model = prefab();
    const release = vi.spyOn(model.tip.geometry, 'dispose');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    let start!: () => void;
    const started = new Promise<void>((resolve) => { start = resolve; });
    let finish!: (gltf: Parsed) => void;
    const parsed = new Promise<Parsed>((resolve) => { finish = resolve; });
    fakes.parse.mockImplementationOnce(() => { start(); return parsed; });
    const loading = createToyStage(stub.scene, { digger: BYTES }, { camera: CAMERA });
    await started;
    stub.events.emit('shutdown');
    expect(renderer().forceContextLoss).toHaveBeenCalledOnce();
    finish(model);
    await expect(loading).resolves.toBeNull();
    expect(release).toHaveBeenCalledOnce();
    expect(renderer().forceContextLoss).toHaveBeenCalledOnce();
    expect(stub.createCanvas).not.toHaveBeenCalled();
  });

  it('releases GLBs, shared textures, per-clone skeletons, particles, shadows and WebGL exactly once', async () => {
    const primary = prefab();
    const spare = prefab();
    const close = vi.fn();
    const texture = new Texture({ close } as unknown as TexImageSource);
    primary.tip.material.map = primary.tip.material.emissiveMap = spare.tip.material.map = texture;
    const skin = new SkinnedMesh(primary.tip.geometry, primary.tip.material);
    skin.name = 'skin';
    const vertices = skin.geometry.getAttribute('position').count;
    skin.geometry.setAttribute('skinIndex', new Uint16BufferAttribute(new Uint16Array(vertices * 4), 4));
    const weights = new Float32Array(vertices * 4);
    for (let index = 0; index < weights.length; index += 4) weights[index] = 1;
    skin.geometry.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
    const bone = new Bone();
    skin.add(bone);
    skin.bind(new Skeleton([bone]));
    primary.scene.add(skin);
    fakes.parse.mockResolvedValueOnce({ scene: primary.scene, scenes: [primary.scene, spare.scene] });
    const stub = stubScene();
    const stage = await make(stub.scene);
    const target = fakes.environment.mock.results[0]!.value as WebGLRenderTarget;
    const releaseEnvironment = vi.spyOn(target, 'dispose');
    expect(world().environmentIntensity).toBe(0.35);
    const removedActor = stage.spawn('digger');
    stage.spawn('digger');
    stage.particles({ max: 1, shape: 'puff', colours: [] });
    const mesh = instance();
    const floor = world().children.find((object) => (object as Mesh).isMesh && !('isInstancedMesh' in object)) as Mesh;
    const sun = world().children.find((object) => (object as DirectionalLight).isDirectionalLight) as DirectionalLight;
    sun.shadow.map = new WebGLRenderTarget(8, 8);
    const shadows = vi.spyOn(sun.shadow.map, 'dispose');
    const skins: SkinnedMesh[] = [];
    world().traverse((object) => { if ((object as SkinnedMesh).isSkinnedMesh) skins.push(object as SkinnedMesh); });
    const skeletons = [skin.skeleton, ...skins.map((object) => object.skeleton)];
    expect(new Set(skeletons).size).toBe(3);
    expect(skins[0]!.skeleton.bones[0]).not.toBe(bone);
    const skeletonReleases = skeletons.map((skeleton) => vi.spyOn(skeleton, 'dispose'));
    const boneTextures = skeletons.map((skeleton) => {
      skeleton.computeBoneTexture();
      return vi.spyOn(skeleton.boneTexture!, 'dispose');
    });
    const disposables = [primary.tip.geometry, primary.tip.material, spare.tip.geometry, spare.tip.material, texture, mesh, mesh.geometry, mesh.material as MeshStandardMaterial, floor.geometry, floor.material as MeshStandardMaterial];
    const releases = disposables.map((disposable) => vi.spyOn(disposable, 'dispose'));
    removedActor.remove();
    removedActor.remove();
    expect(skeletonReleases[1]).toHaveBeenCalledOnce();
    for (const release of releases) expect(release).not.toHaveBeenCalled();
    stub.events.emit('shutdown');
    stub.events.emit('destroy');
    stage.dispose();
    removedActor.remove();
    for (const release of [...releases, ...skeletonReleases, ...boneTextures, shadows, releaseEnvironment, close]) expect(release).toHaveBeenCalledOnce();
    expect(world().environment).toBeNull();
    expect(stub.image.destroy).toHaveBeenCalledOnce();
    expect(stub.remove).toHaveBeenCalledOnce();
    expect(stub.texture.source[0]!.image).toBe(stub.pooled);
    expect(renderer().dispose).toHaveBeenCalledOnce();
    expect(renderer().forceContextLoss).toHaveBeenCalledOnce();
    expect(stub.events.eventNames()).toEqual([]);
  });
});
