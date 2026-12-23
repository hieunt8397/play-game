// Runtime 3D for digger and fire-truck. A transparent three.js canvas fits between the pre-rendered
// Phaser plates. The public coordinates use Blender's Z-up axes; GLB assets stay in glTF's Y-up frame.
import type { GameObjects, Scene } from 'phaser';
import type * as THREE_NS from 'three';
import { attachCanvas, blenderToThree, cameraPose, makeCamera, makeRenderer, ndcToDesign, vec3, type BlenderCamera, type CanvasImage } from './three-canvas.ts';

type Three = typeof THREE_NS;
type Merge = typeof import('three/addons/utils/BufferGeometryUtils.js').mergeGeometries;

export type Vec3 = readonly [number, number, number];
export interface ToyCamera extends BlenderCamera {
  readonly stage: [number, number];
  readonly sun: NonNullable<BlenderCamera['sun']>;
}
export interface ToyStageOptions {
  camera: ToyCamera;
  pixelRatio?: number;
  exposure?: number;
  /** Intensity of the soft reflections (default 0.35). */
  environment?: number;
  shadow?: {
    center: Vec3;
    radius: number;
    /** PCF filter radius in shadow texels. */
    softness?: number;
    /** Maximum opacity of the coloured shadow catcher over the background plate. */
    opacity?: number;
  };
  skyFill?: string;
  /** Hemisphere bounce tint from the terrain (sRGB). */
  groundFill?: string;
}
export interface Placement {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}
export interface ToyStage {
  readonly image: GameObjects.Image;
  spawn(model: string, at?: Placement): ToyActor;
  particles(o: ToyParticleOptions): ToyParticles;
  project(world: Vec3): { x: number; y: number };
  ground(x: number, y: number, z?: number): Vec3 | null;
  update(dtMs: number): void;
  setPaused(p: boolean): void;
  dispose(): void;
}
export interface ToyActor {
  place(at: Partial<Placement>): void;
  node(name: string): ToyNode;
  screenRect(pad?: number): { x: number; y: number; w: number; h: number };
  setVisible(v: boolean): void;
  remove(): void;
}
export interface ToyNode {
  /** Set one rest-relative local angle (radians), preserving the other commanded angles. */
  rotate(axis: 'x' | 'y' | 'z', rad: number): void;
  /** Offset from the rest translation in the parent's coordinate frame. */
  move(offset: Vec3): void;
  /** Multiply the rest scale in the joint's local coordinate frame. */
  scale(v: number | Vec3): void;
  show(v: boolean): void;
  world(): Vec3;
}
export interface ToyParticleOptions {
  max: number;
  model?: string;
  shape?: 'clump' | 'drop' | 'puff';
  colours: readonly string[];
}
export interface ToyParticleEmission {
  at: Vec3;
  velocity: Vec3;
  size: number;
  lifeMs: number;
  /** Downward acceleration in metres per second squared (default 0). */
  gravity?: number;
  floorZ?: number;
  /** Fraction of vertical speed retained after a floor impact (default 0). */
  bounce?: number;
  /** Index into the batch's palette (default 0). */
  colour?: number;
}
export interface ToyParticles {
  emit(p: ToyParticleEmission): void;
  count(): number;
  clear(): void;
}

const SHADOW_MAP = 2048;
const ENV_INTENSITY = 0.35;
const TOY_EXPOSURE = 0.9;
const SUN_DIR: Vec3 = [-0.4096, -0.7094, 0.5736];
const SHADOW_RADIUS = 6;
const FLOOR_STOP_SPEED = 0.02;
let stageSeq = 0;

type Disposable = { dispose(): void };

/** Standard-style linear exposure below the highlight shoulder, without hard clipping above it. */
function toyToneMapping(material: THREE_NS.Material): void {
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <tonemapping_fragment>', `
      #ifdef TONE_MAPPING
        vec3 exposed = gl_FragColor.rgb * toneMappingExposure;
        vec3 excess = max(exposed - 0.86, 0.0);
        gl_FragColor.rgb = min(exposed, 0.86) + excess / (1.0 + excess / 0.132);
      #endif
    `);
  };
}

/** Shared GLB resources belong to the stage, not to the actors that reference them. */
function resources() {
  const owned = new Set<Disposable>();
  const images = new Set<{ close(): void }>();
  const collect = (root: THREE_NS.Object3D): void => {
    root.traverse((object) => {
      const mesh = object as THREE_NS.Mesh;
      if (!mesh.geometry || !mesh.material) return;
      owned.add(mesh.geometry);
      const { skeleton } = mesh as THREE_NS.SkinnedMesh;
      if (skeleton) owned.add(skeleton);
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (owned.has(material)) continue;
        owned.add(material);
        if (material.toneMapped) toyToneMapping(material);
        for (const value of Object.values(material) as unknown[]) {
          const texture = value as THREE_NS.Texture | undefined;
          if (!texture?.isTexture) continue;
          owned.add(texture);
          const image = texture.image as { close?: () => void } | undefined;
          if (image && typeof image.close === 'function') images.add(image as { close(): void });
        }
      }
    });
  };
  return {
    own: (resource: Disposable) => { owned.add(resource); },
    drop: (resource: Disposable) => { if (owned.delete(resource)) resource.dispose(); },
    collect,
    dispose: () => {
      for (const resource of owned) resource.dispose();
      for (const image of images) image.close();
      owned.clear();
      images.clear();
    },
  };
}

/** Loads local GLBs and returns null with a warning if the scene needs its sprite fallback. */
export async function createToyStage(scene: Scene, models: Readonly<Record<string, ArrayBuffer>>, opts: ToyStageOptions): Promise<ToyStage | null> {
  const pool = resources();
  const templates = new Map<string, THREE_NS.Object3D>();
  let gone = false;
  let paused = false;
  let asleep = false;
  let disposed = false;
  let renderer: THREE_NS.WebGLRenderer | undefined;
  let world: THREE_NS.Scene | undefined;
  let canvasImage: CanvasImage | undefined;
  const batches: ParticleBatch[] = [];
  const sleep = (): void => { asleep = true; };
  const wake = (): void => { asleep = false; };
  const releaseRenderer = (): void => {
    const gl = renderer;
    renderer = undefined;
    if (!gl) return;
    gl.dispose();
    gl.forceContextLoss();
    gl.domElement.width = 1;
    gl.domElement.height = 1;
  };
  const onGone = (): void => {
    gone = true;
    if (canvasImage) dispose();
    else releaseRenderer();
  };
  const dispose = (): void => {
    if (disposed) return;
    disposed = true;
    scene.events.off('shutdown', onGone).off('destroy', onGone);
    scene.events.off('sleep', sleep).off('pause', sleep).off('wake', wake).off('resume', wake);
    for (const batch of batches) batch.clear();
    batches.length = 0;
    if (world) {
      world.environment = null;
      world.clear();
    }
    templates.clear();
    pool.dispose();
    canvasImage?.dispose();
    releaseRenderer();
  };
  scene.events.once('shutdown', onGone).once('destroy', onGone);
  scene.events.on('sleep', sleep).on('pause', sleep).on('wake', wake).on('resume', wake);
  try {
    const [THREE, { GLTFLoader }, { MeshoptDecoder }, { clone }, { mergeGeometries }, { RoomEnvironment }] = await Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
      import('three/addons/utils/SkeletonUtils.js'),
      import('three/addons/utils/BufferGeometryUtils.js'),
      import('three/addons/environments/RoomEnvironment.js'),
    ]);
    const checkLive = (): void => { if (gone) throw new Error('the scene closed while loading the stage'); };
    checkLive();
    const pose = cameraPose(opts.camera);
    const { width, height } = pose;
    const gl = renderer = makeRenderer(THREE, width, height, opts.pixelRatio ?? 1, opts.exposure ?? TOY_EXPOSURE, THREE.CustomToneMapping);
    if (typeof MeshoptDecoder.ready?.then === 'function') await MeshoptDecoder.ready;
    checkLive();
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    for (const [name, bytes] of Object.entries(models)) {
      try {
        const gltf = await loader.parseAsync(bytes, '');
        for (const root of gltf.scenes ?? []) pool.collect(root);
        pool.collect(gltf.scene);
        templates.set(name, gltf.scene);
      } catch (err) {
        throw new Error(`could not parse model "${name}"`, { cause: err });
      }
      checkLive();
    }

    const stageWorld = world = new THREE.Scene();
    const camera = makeCamera(THREE, pose);
    addEnvironment(THREE, gl, stageWorld, new RoomEnvironment(), opts.environment ?? ENV_INTENSITY, pool);
    addLighting(THREE, stageWorld, opts, pool);
    const layer = canvasImage = attachCanvas(scene, `toy-stage.${++stageSeq}`, gl.domElement, width, height);
    checkLive();
    const scratch = new THREE.Vector3();
    const template = (model: string): THREE_NS.Object3D => {
      if (disposed) throw new Error('toy-stage: the stage is disposed');
      const root = templates.get(model);
      if (!root) throw new Error(`toy-stage: no model "${model}"`);
      return root;
    };
    gl.render(stageWorld, camera);
    layer.refresh();
    return {
      image: layer.image,
      spawn: (model, at) => makeActor(THREE, stageWorld, camera, width, height, model, clone(template(model)), pool, at),
      particles: (o) => {
        if (disposed) throw new Error('toy-stage: the stage is disposed');
        const geometry = o.model === undefined ? particleShape(THREE, o.shape) : modelShape(THREE, template(o.model), mergeGeometries);
        pool.own(geometry);
        const batch = makeParticles(THREE, geometry, o, pool, () => disposed);
        stageWorld.add(batch.mesh);
        batches.push(batch);
        return batch;
      },
      project: ([x, y, z]) => {
        scratch.set(x, z, -y).project(camera);
        return ndcToDesign(scratch.x, scratch.y, width, height);
      },
      ground: (x, y, z = 0) => {
        scratch.set(2 * x / width - 1, 1 - 2 * y / height, 0).unproject(camera).sub(camera.position).normalize();
        if (Math.abs(scratch.y) < 1e-9) return null;
        const distance = (z - camera.position.y) / scratch.y;
        if (distance < 0) return null;
        scratch.multiplyScalar(distance).add(camera.position);
        return [scratch.x, -scratch.z, z];
      },
      update: (dtMs) => {
        if (disposed || paused || asleep || document.visibilityState === 'hidden') return;
        const step = Number.isFinite(dtMs) ? Math.max(0, dtMs) : 0;
        for (let index = 0; index < batches.length; index++) batches[index]!.step(step);
        gl.render(stageWorld, camera);
        layer.refresh();
      },
      setPaused: (value) => { paused = value; },
      dispose,
    };
  } catch (err) {
    dispose();
    console.warn('toy-stage: 3D unavailable — the game plays its fallback sprites', err);
    return null;
  }
}

function addEnvironment(
  THREE: Three, renderer: THREE_NS.WebGLRenderer, world: THREE_NS.Scene,
  room: THREE_NS.Scene & Disposable, intensity: number, pool: ReturnType<typeof resources>,
): void {
  let pmrem: THREE_NS.PMREMGenerator | undefined;
  try {
    pmrem = new THREE.PMREMGenerator(renderer);
    const target = pmrem.fromScene(room, 0.04);
    pool.own(target);
    world.environment = target.texture;
    world.environmentIntensity = intensity;
  } finally {
    pmrem?.dispose();
    room.dispose();
  }
}

function addLighting(THREE: Three, world: THREE_NS.Scene, opts: ToyStageOptions, pool: ReturnType<typeof resources>): void {
  const { sun: config } = opts.camera;
  const radius = opts.shadow?.radius ?? SHADOW_RADIUS;
  const center = opts.shadow?.center ?? [0, 0, 0];
  const direction = new THREE.Vector3(...blenderToThree(vec3(config.direction_to_sun, SUN_DIR))).normalize();
  const sunColor = config.color_srgb ? new THREE.Color(config.color_srgb)
    : config.color ? new THREE.Color().setRGB(...vec3(config.color, [1, 1, 1])) : new THREE.Color('#FFF0DB');
  const sun = new THREE.DirectionalLight(sunColor, config.energy ?? 2.2);
  sun.target.position.set(...blenderToThree(center));
  sun.position.copy(sun.target.position).addScaledVector(direction, radius * 2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -radius, right: radius, top: radius, bottom: -radius, near: 0.1, far: radius * 4 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.radius = opts.shadow?.softness ?? 10;
  sun.shadow.intensity = 0.65;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  pool.own(sun.shadow);
  const fill = new THREE.DirectionalLight(0xfff8f0, 0.52);
  fill.position.set(-3.5, 2.2, 3);
  world.add(sun, sun.target, fill, new THREE.HemisphereLight(opts.skyFill ?? 0xeff4ff, opts.groundFill ?? 0xd7c5b6, 0.95));

  const extent = radius * 4;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(extent, extent), new THREE.ShadowMaterial({ color: 0x4d5265, opacity: opts.shadow?.opacity ?? 0.22, toneMapped: false }));
  floor.position.set(center[0], 0, -center[1]);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  pool.collect(floor);
  world.add(floor);
}

function makeActor(
  THREE: Three, world: THREE_NS.Scene, camera: THREE_NS.Camera, width: number, height: number,
  model: string, clone: THREE_NS.Object3D, pool: ReturnType<typeof resources>, at: Placement | undefined,
): ToyActor {
  const frame = new THREE.Group();
  const originalNames = new Map<string, THREE_NS.Object3D>();
  const names = new Map<string, THREE_NS.Object3D>();
  const joints = new Map<THREE_NS.Object3D, ToyNode>();
  const skeletons = new Set<THREE_NS.Skeleton>();
  clone.traverse((object) => {
    const original: unknown = object.userData.name;
    if (typeof original === 'string' && original && !originalNames.has(original)) originalNames.set(original, object);
    if (object.name && !names.has(object.name)) names.set(object.name, object);
    const mesh = object as THREE_NS.Mesh;
    if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    const { skeleton } = mesh as THREE_NS.SkinnedMesh;
    if (skeleton) {
      skeletons.add(skeleton);
      pool.own(skeleton);
    }
  });
  frame.add(clone);
  world.add(frame);
  const place = (p: Partial<Placement>): void => {
    if (p.x !== undefined) frame.position.x = p.x;
    if (p.y !== undefined) frame.position.z = -p.y;
    if (p.z !== undefined) frame.position.y = p.z;
    if (p.yaw !== undefined) frame.rotation.y = p.yaw;
    if (p.scale !== undefined) frame.scale.setScalar(p.scale);
  };
  if (at) place(at);

  const scratch = new THREE.Vector3();
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const bounds = (object: THREE_NS.Object3D): void => {
    const mesh = object as THREE_NS.Mesh;
    if (!mesh.isMesh) return;
    const skin = mesh as THREE_NS.SkinnedMesh;
    if (skin.isSkinnedMesh) skin.computeBoundingBox();
    else if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    const box = skin.isSkinnedMesh ? skin.boundingBox : mesh.geometry.boundingBox;
    if (!box || box.isEmpty()) return;
    for (let corner = 0; corner < 8; corner++) {
      scratch.set(corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z);
      scratch.applyMatrix4(mesh.matrixWorld).applyMatrix4(camera.matrixWorldInverse);
      if (scratch.z >= 0) continue;
      scratch.applyMatrix4(camera.projectionMatrix);
      minX = Math.min(minX, scratch.x);
      minY = Math.min(minY, scratch.y);
      maxX = Math.max(maxX, scratch.x);
      maxY = Math.max(maxY, scratch.y);
    }
  };
  return {
    place,
    node: (name) => {
      const object = originalNames.get(name) ?? names.get(name);
      if (!object) {
        const available = [...new Set([...originalNames.keys(), ...names.keys()])].slice(0, 10);
        throw new Error(`toy-stage: actor "${model}" has no node "${name}". Available: ${available.join(', ') || '(none)'}`);
      }
      let joint = joints.get(object);
      if (!joint) {
        joint = makeNode(THREE, object);
        joints.set(object, joint);
      }
      return joint;
    },
    screenRect: (pad = 0) => {
      if (!frame.parent || !frame.visible) return { x: 0, y: 0, w: 0, h: 0 };
      frame.updateMatrixWorld(true);
      minX = minY = Infinity;
      maxX = maxY = -Infinity;
      frame.traverseVisible(bounds);
      if (minX === Infinity) return { x: 0, y: 0, w: 0, h: 0 };
      return { x: (minX + 1) * width / 2 - pad, y: (1 - maxY) * height / 2 - pad, w: (maxX - minX) * width / 2 + 2 * pad, h: (maxY - minY) * height / 2 + 2 * pad };
    },
    setVisible: (value) => { frame.visible = value; },
    remove: () => {
      frame.removeFromParent();
      for (const skeleton of skeletons) pool.drop(skeleton);
      skeletons.clear();
    },
  };
}

function makeNode(THREE: Three, object: THREE_NS.Object3D): ToyNode {
  const restPosition = object.position.clone();
  const restRotation = object.quaternion.clone();
  const restScale = object.scale.clone();
  const scratch = new THREE.Vector3();
  const delta = new THREE.Euler(0, 0, 0, 'YZX');
  return {
    rotate: (axis, rad) => {
      if (axis === 'x') delta.x = rad;
      if (axis === 'y') delta.z = -rad;
      if (axis === 'z') delta.y = rad;
      object.quaternion.setFromEuler(delta).premultiply(restRotation);
    },
    move: ([x, y, z]) => { object.position.set(restPosition.x + x, restPosition.y + z, restPosition.z - y); },
    scale: (value) => {
      if (typeof value === 'number') object.scale.copy(restScale).multiplyScalar(value);
      else object.scale.set(restScale.x * value[0], restScale.y * value[2], restScale.z * value[1]);
    },
    show: (value) => { object.visible = value; },
    world: () => {
      object.getWorldPosition(scratch);
      return [scratch.x, -scratch.z, scratch.y];
    },
  };
}

function particleShape(THREE: Three, shape: ToyParticleOptions['shape']): THREE_NS.BufferGeometry {
  if (shape === 'drop') return new THREE.SphereGeometry(0.5, 8, 6).scale(0.72, 1.24, 0.72);
  if (shape === 'puff') return new THREE.IcosahedronGeometry(0.5, 1);
  return new THREE.DodecahedronGeometry(0.5);
}

/** Bake the visible static parts into a single tintable, instanced shape. */
function modelShape(THREE: Three, root: THREE_NS.Object3D, merge: Merge): THREE_NS.BufferGeometry {
  const parts: THREE_NS.BufferGeometry[] = [];
  root.updateMatrixWorld(true);
  try {
    root.traverseVisible((object) => {
      const mesh = object as THREE_NS.Mesh;
      if (!mesh.isMesh || !mesh.geometry.getAttribute('position')) return;
      const source = mesh.geometry;
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', source.getAttribute('position').clone());
      const normal = source.getAttribute('normal');
      if (normal) part.setAttribute('normal', normal.clone());
      if (source.index) part.setIndex(source.index);
      const expanded = part.index ? part.toNonIndexed() : part;
      if (part !== expanded) part.dispose();
      parts.push(expanded);
      if (!normal) expanded.computeVertexNormals();
      expanded.applyMatrix4(mesh.matrixWorld);
    });
    const geometry = parts.length > 0 ? merge(parts) : null;
    if (!geometry) throw new Error('toy-stage: particle model must have compatible mesh geometry');
    return geometry;
  } finally {
    for (const part of parts) part.dispose();
  }
}

interface ParticleState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  size: number;
  remainingMs: number;
  gravity: number;
  floor: number;
  bounce: number;
  colour: number;
}
interface ParticleBatch extends ToyParticles {
  mesh: THREE_NS.InstancedMesh;
  step(dtMs: number): void;
}

function makeParticles(
  THREE: Three, geometry: THREE_NS.BufferGeometry, opts: ToyParticleOptions,
  pool: ReturnType<typeof resources>, disposed: () => boolean,
): ParticleBatch {
  if (!Number.isSafeInteger(opts.max) || opts.max < 0) throw new Error('toy-stage: particle max must be a non-negative integer');
  const material = new THREE.MeshStandardMaterial({ roughness: 0.72 });
  toyToneMapping(material);
  pool.own(material);
  const mesh = new THREE.InstancedMesh(geometry, material, opts.max);
  pool.own(mesh);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  mesh.visible = false;
  const palette = (opts.colours.length > 0 ? opts.colours : ['#ffffff']).map((value) => new THREE.Color(value));
  if (opts.max > 0) {
    mesh.setColorAt(0, palette[0]!);
    mesh.instanceColor!.setUsage(THREE.DynamicDrawUsage);
  }
  const matrix = new THREE.Matrix4();
  const states: ParticleState[] = Array.from({ length: opts.max }, () => ({
    x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, remainingMs: 0, gravity: 0, floor: -Infinity, bounce: 0, colour: 0,
  }));
  let count = 0;
  const write = (index: number, state: ParticleState, recolour: boolean): void => {
    matrix.makeScale(state.size, state.size, state.size).setPosition(state.x, state.z, -state.y);
    mesh.setMatrixAt(index, matrix);
    if (recolour) mesh.setColorAt(index, palette[state.colour] ?? palette[0]!);
  };
  return {
    mesh,
    emit: (p) => {
      if (disposed() || count === states.length || !(p.lifeMs > 0) || !Number.isFinite(p.lifeMs)
        || !Number.isFinite(p.gravity ?? 0) || !Number.isFinite(p.floorZ ?? 0) || !Number.isFinite(p.bounce ?? 0)
        || !Number.isFinite(p.at[2]) || !Number.isFinite(p.velocity[2])) return;
      const state = states[count]!;
      state.x = p.at[0];
      state.y = p.at[1];
      state.floor = p.floorZ ?? -Infinity;
      state.z = Math.max(p.at[2], state.floor);
      state.vx = p.velocity[0];
      state.vy = p.velocity[1];
      state.vz = p.velocity[2];
      state.size = p.size;
      state.remainingMs = p.lifeMs;
      state.gravity = Math.abs(p.gravity ?? 0);
      state.bounce = Math.max(0, Math.min(1, p.bounce ?? 0));
      state.colour = p.colour ?? 0;
      write(count, state, true);
      mesh.count = ++count;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true;
    },
    count: () => count,
    clear: () => {
      mesh.count = count = 0;
      mesh.visible = false;
    },
    step: (dtMs) => {
      if (count === 0 || dtMs === 0) return;
      const dt = dtMs / 1000;
      for (let index = 0; index < count;) {
        const state = states[index]!;
        state.remainingMs -= dtMs;
        if (state.remainingMs <= 1e-7) {
          states[index] = states[--count]!;
          states[count] = state;
          if (index < count) {
            mesh.setColorAt(index, palette[states[index]!.colour] ?? palette[0]!);
            mesh.instanceColor!.needsUpdate = true;
          }
        } else {
          state.x += state.vx * dt;
          state.y += state.vy * dt;
          advanceVertical(state, dt);
          write(index++, state, false);
        }
      }
      mesh.count = count;
      mesh.visible = count !== 0;
      if (count > 0) mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

/** Integrate ballistic segments to the exact time of impact, independent of frame boundaries. */
function advanceVertical(state: ParticleState, dt: number): void {
  const { floor, gravity, bounce } = state;
  while (dt > 0) {
    const height = state.z - floor;
    const speed = state.vz;
    if (height === 0 && speed === 0) return;
    const impactSpeed = !Number.isFinite(floor) ? 0 : gravity > 0 ? Math.sqrt(speed * speed + 2 * gravity * height) : -speed;
    const impactTime = !Number.isFinite(floor) ? Infinity
      : gravity > 0 ? (speed < 0 ? 2 * height / (impactSpeed - speed) : (speed + impactSpeed) / gravity)
      : speed < 0 ? height / -speed : Infinity;
    if (impactTime > dt) {
      state.z = Math.max(floor, state.z + (speed - gravity * dt / 2) * dt);
      state.vz = speed - gravity * dt;
      return;
    }
    state.z = floor;
    state.vz = impactSpeed * bounce;
    if (state.vz < FLOOR_STOP_SPEED) {
      state.vz = 0;
      return;
    }
    dt -= impactTime;
    if (bounce === 1 && gravity > 0) dt %= 2 * state.vz / gravity;
  }
}
