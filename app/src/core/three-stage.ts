// Runtime 3D stage (spec-mua-lan, AD-7 amendment 2026-11-30): the ONLY place the app draws 3D, and only for
// `lion-dance`. three.js renders the skinned lion GLB into an offscreen WebGL canvas; every frame that canvas is
// uploaded into a Phaser canvas texture shown as a full-stage Image, so depth order (backdrop, instruments,
// fireworks) stays in Phaser and taps stay in core/input. `three` is loaded by dynamic import, so only this game
// pays for it.
//
// The camera, sun and floor come from the Blender `camera.json` of the screen (tools/render/blender/
// build_lion_dance.py; `lion` places the GLB lion on the court), so the lion stands exactly on the pre-rendered courtyard. Blender is Z-up; the GLB
// (glTF, Y-up) and three.js map (x, y, z)_blender → (x, z, −y)_three.
//
// Pure helpers (camera pose, springs, clip rules) are exported for the tests; `createThreeStage` is the
// runtime wrapper. It resolves `null` (with a console.warn) when WebGL or the GLB parse fails, and the game
// then plays its pre-rendered fallback sprite.
import type { GameObjects, Scene } from 'phaser';
import type * as THREE_NS from 'three';

type Three = typeof THREE_NS;
type Vec3 = readonly [number, number, number];

// --- the Blender camera.json ------------------------------------------------------------------------------

/** The Blender `camera.json` written next to a screen's layout (only the fields the stage reads are typed). */
export interface CameraJson {
  /** Design-space size of the stage, `[1024, 768]`. */
  readonly stage: readonly number[];
  readonly camera: {
    /** Blender world position (Z-up). */
    readonly location: readonly number[];
    /** Blender XYZ Euler of the camera object (the camera looks along its local −Z, local +Y is up). */
    readonly rotation_euler_xyz: readonly number[];
    readonly lens_mm: number;
    readonly sensor_width_mm: number;
    /** `HORIZONTAL` (default) or `VERTICAL`. */
    readonly sensor_fit?: string;
    /** `[near, far]` in metres. */
    readonly clip?: readonly number[];
  };
  readonly sun?: {
    /** Unit vector from the scene toward the sun, Blender world. */
    readonly direction_to_sun: readonly number[];
    /** `#RRGGBB` (sRGB). */
    readonly color_srgb?: string;
    /** Blender sun strength (W/m²). */
    readonly energy?: number;
  };
  /**
   * spec-mua-lan-dep: where the lion stands on the court. The GLB keeps the lion in its own frame (floor origin,
   * facing −Y in Blender); Blender places it by translate(location) · rotateZ(yaw_deg) · scale for the plates and
   * the fallback sprite, and the stage applies the same numbers. Absent: identity.
   */
  readonly lion?: {
    /** Blender world (Z-up). */
    readonly location?: readonly number[];
    /** Turn about Blender Z (= three.js Y), degrees. */
    readonly yaw_deg?: number;
    readonly scale?: number;
  };
}

export interface StageOptions {
  readonly camera: CameraJson;
  /** Render scale of the offscreen canvas relative to design px (default 1: the Phaser canvas is 1024×768). */
  readonly pixelRatio?: number;
  /** Tone-mapping exposure (default 0.9, matched to the approved stills). */
  readonly exposure?: number;
}

export interface PlayOptions {
  /** Cross-fade from the current clip (default `DEFAULT_FADE_MS`). */
  readonly fadeMs?: number;
  /** Loop the clip (default: true for `LOOP_CLIPS`, false otherwise). A looped clip becomes the base pose. */
  readonly loop?: boolean;
  readonly timeScale?: number;
}

export interface LionActor {
  /**
   * Cross-fades to `clip`. Resolves when a one-shot ends (or is replaced by another `play`); a looped clip
   * resolves at once. When a one-shot ends and nothing else was played, the actor fades back to the base loop
   * (the last looped clip played; `idle` at the start). An unknown clip warns and resolves at once.
   */
  play(clip: string, o?: PlayOptions): Promise<void>;
  /** Plays `clip` once on top of whatever runs (additive), e.g. `blink`, `snap`. */
  layer(clip: string, weight?: number): void;
  /** The clip currently driving the pose. */
  current(): string;
  setNodeVisible(name: string, v: boolean): void;
  /** Kicks the springs (ears, pompom, tail, spine); 1 ≈ a hop. */
  impulse(strength: number): void;
  /** A bone's (or node's) world position in design px; unknown names give the lion's origin. */
  screenPoint(bone: string): { x: number; y: number };
}

export interface ThreeStage {
  /** Full-stage canvas texture at (0, 0), design size; the caller sets its depth. */
  readonly image: GameObjects.Image;
  readonly actor: LionActor;
  /** Advances the animation and renders (call from the scene's update). No-op while paused or disposed. */
  update(dtMs: number): void;
  setPaused(p: boolean): void;
  /** Frees every GPU resource and the WebGL context; idempotent. Also runs on the scene's shutdown. */
  dispose(): void;
}

// --- tunables ---------------------------------------------------------------------------------------------

export const DEFAULT_FADE_MS = 160;
export const DEFAULT_EXPOSURE = 0.9;
/** Clips that loop unless `play` says otherwise. */
export const LOOP_CLIPS: ReadonlySet<string> = new Set(['idle', 'sleep']);
/** Short clips the runtime turns additive at load (W1 exports them as ordinary clips). */
export const ADDITIVE_CLIPS: ReadonlySet<string> = new Set(['blink', 'snap']);
export const BASE_CLIP = 'idle';
/** The longest frame step fed to the mixer and the springs (a hitch never jumps the pose). */
export const MAX_STEP_MS = 50;
/** Blender sun strength → three.js DirectionalLight intensity (matched by eye to the Cycles stills). */
export const SUN_ENERGY_TO_INTENSITY = 0.72;
const DEFAULT_SUN: Vec3 = [-0.4096, -0.7094, 0.5736];
const DEFAULT_SUN_ENERGY = 3.6;
const DEFAULT_SUN_COLOR = '#FFDDB2';
const ENV_INTENSITY = 0.35;
const HEMI_SKY = 0xbfd8f2;
const HEMI_GROUND = 0x9a4535;
const HEMI_INTENSITY = 0.7;
const FILL_COLOR = 0xd8e6ff;
const FILL_INTENSITY = 0.45;
const FILL_POS: Vec3 = [-3.5, 2.2, 3];
const SHADOW_OPACITY = 0.3;
const SHADOW_MAP = 2048;
const SHADOW_HALF = 2.6;
const SHADOW_DIST = 8;
/** The point (the lion's own frame, three.js axes) the sun and its shadow camera aim at: over the lion's middle (the body runs back to z ≈ −2.5). */
export const SHADOW_TARGET: Vec3 = [0, 0.8, -1];
const FLOOR_SIZE = 14;
const FUR_ALPHA_TEST = 0.35;
const FUR_GLOW = 0.32;
const SPRING_LIMIT = 0.6;
/** Spring kick per unit of `impulse` (rad/s, times the spring's gain). */
const IMPULSE_SCALE = 3;
/** Share of the source bone's vertical velocity change fed into a spring per frame. */
const ACCEL_GAIN = 0.6;

// --- pure helpers -----------------------------------------------------------------------------------------

const vec3 = (a: readonly number[] | undefined, fallback: Vec3 = [0, 0, 0]): Vec3 => [a?.[0] ?? fallback[0], a?.[1] ?? fallback[1], a?.[2] ?? fallback[2]];

/** Blender world (Z-up) → three.js / glTF world (Y-up). */
export const blenderToThree = ([x, y, z]: Vec3): Vec3 => [x, z, -y];

/** Blender XYZ Euler → rotation matrix rows (R = Rz·Ry·Rx). */
function eulerXyzMatrix([rx, ry, rz]: Vec3): [Vec3, Vec3, Vec3] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return [
    [cz * cy, cz * sy * sx - sz * cx, cz * sy * cx + sz * sx],
    [sz * cy, sz * sy * sx + cz * cx, sz * sy * cx - cz * sx],
    [-sy, cy * sx, cy * cx],
  ];
}

const mul = (m: [Vec3, Vec3, Vec3], v: Vec3): Vec3 => [
  m[0][0] * v[0] + m[0][1] * v[1] + m[0][2] * v[2],
  m[1][0] * v[0] + m[1][1] * v[1] + m[1][2] * v[2],
  m[2][0] * v[0] + m[2][1] * v[1] + m[2][2] * v[2],
];

export interface CameraPose {
  /** three.js world. */
  readonly position: Vec3;
  /** Unit view direction, three.js world. */
  readonly forward: Vec3;
  /** Unit camera up, three.js world. */
  readonly up: Vec3;
  /** Vertical field of view (degrees), as PerspectiveCamera wants it. */
  readonly vfovDeg: number;
  readonly aspect: number;
  readonly near: number;
  readonly far: number;
  /** Design-space stage size. */
  readonly width: number;
  readonly height: number;
}

/** The three.js camera matching the Blender camera of `cam` (sensor fit, lens and the Z-up → Y-up swap). */
export function cameraPose(cam: CameraJson): CameraPose {
  const width = cam.stage[0] ?? 1024;
  const height = cam.stage[1] ?? 768;
  const aspect = width / height;
  const c = cam.camera;
  const rot = eulerXyzMatrix(vec3(c.rotation_euler_xyz));
  const halfSensor = Math.atan(c.sensor_width_mm / 2 / c.lens_mm);
  // HORIZONTAL fit: the sensor width spans the image width; VERTICAL: it spans the height.
  const vHalf = c.sensor_fit === 'VERTICAL' ? halfSensor : Math.atan(Math.tan(halfSensor) / aspect);
  return {
    position: blenderToThree(vec3(c.location)),
    forward: blenderToThree(mul(rot, [0, 0, -1])),
    up: blenderToThree(mul(rot, [0, 1, 0])),
    vfovDeg: (vHalf * 2 * 180) / Math.PI,
    aspect,
    near: c.clip?.[0] ?? 0.1,
    far: c.clip?.[1] ?? 400,
    width,
    height,
  };
}

/** NDC (−1…1, y up) → design px (y down). */
export const ndcToDesign = (x: number, y: number, width: number, height: number): { x: number; y: number } => ({
  x: ((x + 1) / 2) * width,
  y: ((1 - y) / 2) * height,
});

export interface LionPlacement {
  /** three.js world. */
  readonly position: Vec3;
  /** Turn about three.js +Y (radians): the Blender Z yaw (the Z-up → Y-up swap is a proper rotation, so the angle carries over). */
  readonly yaw: number;
  readonly scale: number;
}

/** `camera.json › lion` as a three.js transform; identity when absent. */
export function lionPlacement(cam: CameraJson): LionPlacement {
  const l = cam.lion;
  return { position: blenderToThree(vec3(l?.location)), yaw: ((l?.yaw_deg ?? 0) * Math.PI) / 180, scale: l?.scale ?? 1 };
}

/** A point of the lion's own frame (three.js axes) → three.js world, by `p`. */
export function placeLionPoint(p: LionPlacement, [x, y, z]: Vec3): Vec3 {
  const c = Math.cos(p.yaw);
  const s = Math.sin(p.yaw);
  return [p.position[0] + p.scale * (x * c + z * s), p.position[1] + p.scale * y, p.position[2] + p.scale * (z * c - x * s)];
}

export interface SpringSpec {
  readonly bone: string;
  readonly axis: 'x' | 'y' | 'z';
  /** Stiffness (1/s²) and damping (1/s). */
  readonly k: number;
  readonly c: number;
  /** How much the source's vertical motion (and `impulse`) swings it; the sign sets the direction. */
  readonly gain: number;
  /** The bone whose motion drives it. */
  readonly src: string;
}

/**
 * Secondary motion on the lion (bones as in the unified rig). Ears and pompom: soft and loosely damped, so they flop
 * and bounce. Cloth: one pitch spring per spine bone from spine3 back, each softer and freer than the one before
 * (the chain is parented, so the swing grows and lags toward the tail), driven by the hips it hangs from.
 */
export const LION_SPRINGS: readonly SpringSpec[] = [
  { bone: 'ear_L', axis: 'z', k: 85, c: 5.5, gain: -1.6, src: 'head_ctrl' },
  { bone: 'ear_R', axis: 'z', k: 85, c: 5.5, gain: 1.6, src: 'head_ctrl' },
  { bone: 'horn_pom', axis: 'x', k: 110, c: 4.5, gain: 2.4, src: 'head_ctrl' },
  { bone: 'spine3', axis: 'x', k: 120, c: 10, gain: 0.18, src: 'front_hips' },
  { bone: 'spine4', axis: 'x', k: 105, c: 9, gain: 0.22, src: 'front_hips' },
  { bone: 'spine5', axis: 'x', k: 90, c: 8, gain: 0.28, src: 'rear_hips' },
  { bone: 'spine6', axis: 'x', k: 75, c: 7, gain: 0.34, src: 'rear_hips' },
  { bone: 'spine7', axis: 'x', k: 62, c: 6, gain: 0.4, src: 'rear_hips' },
  { bone: 'tail', axis: 'x', k: 60, c: 5, gain: 1.3, src: 'rear_hips' },
];

export interface SpringState {
  /** Angle offset (rad) added on top of the animated pose. */
  th: number;
  /** Angular velocity (rad/s). */
  w: number;
}

/** One semi-implicit Euler step; `dv` is the source's vertical velocity change this frame (m/s). */
export function stepSpring(s: SpringState, spec: SpringSpec, dv: number, dtSec: number): void {
  s.w += (-spec.k * s.th - spec.c * s.w) * dtSec - spec.gain * dv * ACCEL_GAIN;
  s.th = Math.max(-SPRING_LIMIT, Math.min(SPRING_LIMIT, s.th + s.w * dtSec));
}

/** `impulse(strength)` on one spring. */
export function kickSpring(s: SpringState, spec: SpringSpec, strength: number): void {
  s.w += strength * spec.gain * IMPULSE_SCALE;
}

/**
 * One cross-fade step. `raw` (updated in place) holds each action's un-normalised weight: `target` rises and
 * the others fall by `dt / fade`. Returns the weights normalised to sum 1, so a new fade always starts from
 * the mix on screen (three's own crossFadeFrom restarts the outgoing action at weight 1, which pops when a
 * reaction lands mid-fade) and the bind pose never leaks in.
 */
export function stepBlend<K>(raw: Map<K, number>, target: K, dtSec: number, fadeSec: number): Map<K, number> {
  const step = fadeSec <= 0 ? 1 : Math.max(0, dtSec) / fadeSec;
  for (const [k, w] of raw) raw.set(k, k === target ? Math.min(1, w + step) : Math.max(0, w - step));
  if (!raw.has(target)) raw.set(target, Math.min(1, step));
  let sum = 0;
  for (const w of raw.values()) sum += w;
  const out = new Map<K, number>();
  for (const [k, w] of raw) out.set(k, sum > 0 ? w / sum : k === target ? 1 : 0);
  return out;
}

/** Whether `play(clip)` loops by default. */
export const loopsByDefault = (clip: string, o?: PlayOptions): boolean => o?.loop ?? LOOP_CLIPS.has(clip);

// --- runtime ----------------------------------------------------------------------------------------------

let stageSeq = 0;

/**
 * Builds the 3D stage for `scene` from the GLB bytes (`cache.binary`). Resolves `null` with a console.warn when
 * WebGL is unavailable, the GLB does not parse, or the scene shut down meanwhile.
 */
export async function createThreeStage(scene: Scene, glb: ArrayBuffer, opts: StageOptions): Promise<ThreeStage | null> {
  let gone = false;
  const onGone = (): void => {
    gone = true;
  };
  scene.events.once('shutdown', onGone);
  scene.events.once('destroy', onGone);
  const unhook = (): void => {
    scene.events.off('shutdown', onGone);
    scene.events.off('destroy', onGone);
  };
  let renderer: THREE_NS.WebGLRenderer | undefined;
  try {
    const [THREE, { GLTFLoader }, { MeshoptDecoder }, { RoomEnvironment }] = await Promise.all([
      import('three'),
      import('three/addons/loaders/GLTFLoader.js'),
      import('three/addons/libs/meshopt_decoder.module.js'),
      import('three/addons/environments/RoomEnvironment.js'),
    ]);
    const pose = cameraPose(opts.camera);
    const ratio = opts.pixelRatio ?? 1;
    const canvas = document.createElement('canvas');
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(ratio);
    renderer.setSize(pose.width, pose.height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = opts.exposure ?? DEFAULT_EXPOSURE;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;

    if (typeof MeshoptDecoder.ready?.then === 'function') await MeshoptDecoder.ready;
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
    const gltf = await loader.parseAsync(glb, '');
    if (gone) {
      disposeObject(gltf.scene);
      throw new Error('the scene shut down while the GLB was parsing');
    }
    const stage = buildStage(THREE, scene, renderer, gltf, pose, opts, new RoomEnvironment());
    unhook();
    return stage;
  } catch (err) {
    unhook();
    console.warn('three-stage: 3D unavailable — the game plays its fallback sprite', err);
    if (renderer) {
      renderer.dispose();
      renderer.forceContextLoss();
    }
    return null;
  }
}

interface Clip {
  readonly clip: THREE_NS.AnimationClip;
  /** Two actions per clip so a clip can cross-fade into itself (a hop retriggered mid-hop). */
  readonly actions: THREE_NS.AnimationAction[];
}

interface Running {
  readonly name: string;
  readonly action: THREE_NS.AnimationAction;
  readonly loop: boolean;
  resolve?: (() => void) | undefined;
  ended: boolean;
}

function disposeObject(root: THREE_NS.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE_NS.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
    // A skinned mesh's skeleton owns a bone texture on the GPU.
    (o as THREE_NS.SkinnedMesh).skeleton?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      for (const v of Object.values(m)) if (v && typeof v === 'object' && (v as THREE_NS.Texture).isTexture) (v as THREE_NS.Texture).dispose();
      m.dispose();
    }
  });
}

/** Material look (satin and fabric, never plastic; fur cards alpha-to-coverage), from the web3d viewer. */
function tuneMaterials(THREE: Three, root: THREE_NS.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE_NS.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Skinned bounds lag the pose (a rear-up leaves the bind box): never cull the lion.
    mesh.frustumCulled = false;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!(m instanceof THREE.MeshStandardMaterial)) continue;
      const fur = m.name.startsWith('rt_fur');
      if (m.name === 'qingyu') {
        // the silver forehead mirror
        m.metalness = 1;
        m.roughness = 0.12;
        m.color.set(0xd9dee6);
      }
      if (m instanceof THREE.MeshPhysicalMaterial && m.sheen > 0) {
        m.sheenColor.multiplyScalar(0.3);
        m.sheenRoughness = Math.max(m.sheenRoughness, 0.6);
      }
      if (fur) {
        m.alphaTest = FUR_ALPHA_TEST;
        m.alphaToCoverage = true;
        m.transparent = false;
        m.side = THREE.DoubleSide;
        m.shadowSide = THREE.DoubleSide;
        m.roughness = 0.85;
        if (m instanceof THREE.MeshPhysicalMaterial) {
          m.sheen = 0;
          m.specularIntensity = 0.15;
        }
        // soft translucent-looking fur: lift with its own colour so self-shadowed cards stay bright
        if (m.map) {
          m.emissiveMap = m.map;
          m.emissive.setScalar(FUR_GLOW);
        } else {
          m.emissive.copy(m.color).multiplyScalar(FUR_GLOW);
        }
      }
      m.needsUpdate = true;
    }
  });
}

function buildStage(
  THREE: Three,
  scene: Scene,
  renderer: THREE_NS.WebGLRenderer,
  gltf: { scene: THREE_NS.Group; animations: THREE_NS.AnimationClip[] },
  pose: CameraPose,
  opts: StageOptions,
  room: THREE_NS.Scene,
): ThreeStage {
  const world = new THREE.Scene();
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(room, 0.04);
  world.environment = envRT.texture;
  world.environmentIntensity = ENV_INTENSITY;
  pmrem.dispose();
  room.traverse((o) => {
    const mesh = o as THREE_NS.Mesh;
    if (mesh.isMesh) {
      mesh.geometry.dispose();
      (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((m) => m.dispose());
    }
  });

  const camera = new THREE.PerspectiveCamera(pose.vfovDeg, pose.aspect, pose.near, pose.far);
  camera.position.set(...pose.position);
  camera.up.set(...pose.up);
  camera.lookAt(pose.position[0] + pose.forward[0], pose.position[1] + pose.forward[1], pose.position[2] + pose.forward[2]);
  camera.updateMatrixWorld();

  // Where the lion stands (camera.json › lion; the shadow camera follows it).
  const place = lionPlacement(opts.camera);
  const shadowHalf = SHADOW_HALF * place.scale;

  // Lights: the Blender sun (direction, colour, strength), a cool fill and a sky/ground hemisphere.
  const sunJson = opts.camera.sun;
  const sunDir = new THREE.Vector3(...blenderToThree(vec3(sunJson?.direction_to_sun, DEFAULT_SUN))).normalize();
  const sun = new THREE.DirectionalLight(new THREE.Color(sunJson?.color_srgb ?? DEFAULT_SUN_COLOR), (sunJson?.energy ?? DEFAULT_SUN_ENERGY) * SUN_ENERGY_TO_INTENSITY);
  sun.target.position.set(...placeLionPoint(place, SHADOW_TARGET));
  sun.position.copy(sun.target.position).addScaledVector(sunDir, SHADOW_DIST);
  sun.castShadow = true;
  sun.shadow.mapSize.set(SHADOW_MAP, SHADOW_MAP);
  Object.assign(sun.shadow.camera, { left: -shadowHalf, right: shadowHalf, top: shadowHalf, bottom: -shadowHalf, near: 1, far: SHADOW_DIST * 2 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.radius = 4;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.02;
  const fill = new THREE.DirectionalLight(FILL_COLOR, FILL_INTENSITY);
  fill.position.set(...FILL_POS);
  world.add(sun, sun.target, fill, new THREE.HemisphereLight(HEMI_SKY, HEMI_GROUND, HEMI_INTENSITY));

  // Shadow catcher on the courtyard floor (Blender z = 0): only the shadow shows; the floor is pre-rendered.
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE), new THREE.ShadowMaterial({ opacity: SHADOW_OPACITY }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  world.add(floor);

  const lion = gltf.scene;
  tuneMaterials(THREE, lion);
  lion.position.set(...place.position);
  lion.rotation.set(0, place.yaw, 0);
  lion.scale.setScalar(place.scale);
  world.add(lion);
  lion.updateMatrixWorld(true);
  const bones = new Map<string, THREE_NS.Object3D>();
  lion.traverse((o) => {
    if (!bones.has(o.name)) bones.set(o.name, o);
  });

  // --- Phaser side: a canvas texture whose source image is the WebGL canvas --------------------------------
  // `textures.addCanvas` needs a 2D context, so the texture is made on a pooled 2D canvas and its source image
  // is pointed at the WebGL canvas; `refresh()` then uploads the WebGL canvas straight to Phaser's GL texture
  // (no 2D copy, no readback). The pooled canvas is put back before the texture is removed.
  const key = `three-stage.${++stageSeq}`;
  const glCanvas = renderer.domElement;
  const tex = scene.textures.createCanvas(key, glCanvas.width, glCanvas.height);
  if (!tex) throw new Error(`texture key ${key} is taken`);
  const source = tex.source[0];
  if (!source) throw new Error('canvas texture has no source');
  const pooled = source.image;
  source.image = glCanvas;
  const image = scene.add.image(0, 0, key).setOrigin(0, 0).setDisplaySize(pose.width, pose.height);

  // --- animation -----------------------------------------------------------------------------------------
  const mixer = new THREE.AnimationMixer(lion);
  const clips = new Map<string, Clip>();
  const additive = new Map<string, THREE_NS.AnimationAction>();
  for (const clip of gltf.animations) {
    if (ADDITIVE_CLIPS.has(clip.name)) continue;
    clips.set(clip.name, { clip, actions: [] });
  }
  const additiveAction = (name: string): THREE_NS.AnimationAction | undefined => {
    const hit = additive.get(name);
    if (hit) return hit;
    const src = gltf.animations.find((c) => c.name === name);
    if (!src) return undefined;
    const clip = THREE.AnimationUtils.makeClipAdditive(src.clone());
    // Constant tracks add nothing once additive: drop them.
    clip.tracks = clip.tracks.filter((t) => {
      const v = t.values;
      const n = t.getValueSize();
      for (let i = n; i < v.length; i++) if (Math.abs((v[i] ?? 0) - (v[i % n] ?? 0)) > 1e-4) return true;
      return false;
    });
    const a = mixer.clipAction(clip);
    a.blendMode = THREE.AdditiveAnimationBlendMode;
    a.setLoop(THREE.LoopOnce, 1);
    a.clampWhenFinished = false;
    additive.set(name, a);
    return a;
  };
  // Base-layer weights: `target` ramps up, everything else ramps down, normalised to sum 1 (stepBlend).
  const blend = new Map<THREE_NS.AnimationAction, number>();
  let target: THREE_NS.AnimationAction | undefined;
  let fadeSec = DEFAULT_FADE_MS / 1000;
  const applyBlend = (dtSec: number): void => {
    if (!target) return;
    const weights = stepBlend(blend, target, dtSec, fadeSec);
    for (const [a, w] of weights) {
      if (w <= 0 && a !== target) {
        a.stop();
        blend.delete(a);
        continue;
      }
      a.setEffectiveWeight(w);
    }
  };
  /** An action of `entry` not in the blend (a clip replayed mid-fade gets a twin, so nothing restarts). */
  const actionFor = (entry: Clip): THREE_NS.AnimationAction => {
    const free = entry.actions.find((a) => !blend.has(a));
    if (free) return free;
    const a = mixer.clipAction(entry.actions.length === 0 ? entry.clip : entry.clip.clone());
    entry.actions.push(a);
    return a;
  };

  // --- springs (offsets are removed before every mixer step / action change, so bind poses stay clean) ------
  const springs = LION_SPRINGS.flatMap((spec) => {
    const bone = bones.get(spec.bone);
    const src = bones.get(spec.src) ?? lion;
    return bone ? [{ spec, bone, src, state: { th: 0, w: 0 } as SpringState, applied: 0, lastY: Number.NaN, lastV: 0 }] : [];
  });
  const tmp = new THREE.Vector3();
  const unapplySprings = (): void => {
    for (const s of springs) {
      s.bone.rotation[s.spec.axis] -= s.applied;
      s.applied = 0;
    }
  };
  const applySprings = (dtSec: number): void => {
    for (const s of springs) {
      s.src.getWorldPosition(tmp);
      const v = Number.isNaN(s.lastY) || dtSec <= 0 ? 0 : (tmp.y - s.lastY) / dtSec;
      const dv = Number.isNaN(s.lastY) ? 0 : v - s.lastV;
      s.lastY = tmp.y;
      s.lastV = v;
      if (dtSec > 0) stepSpring(s.state, s.spec, dv, dtSec);
      s.bone.rotation[s.spec.axis] += s.state.th;
      s.applied = s.state.th;
    }
  };
  const restPose = <T>(fn: () => T): T => {
    const offsets = springs.map((s) => s.applied);
    unapplySprings();
    try {
      return fn();
    } finally {
      springs.forEach((s, i) => {
        const th = offsets[i] ?? 0;
        s.bone.rotation[s.spec.axis] += th;
        s.applied = th;
      });
    }
  };

  let running: Running | undefined;
  let baseClip = clips.has(BASE_CLIP) ? BASE_CLIP : undefined;
  let baseOptions: PlayOptions = {};

  const startClip = (name: string, o: PlayOptions | undefined): Promise<void> => {
    const entry = clips.get(name);
    if (!entry) {
      console.warn(`three-stage: no clip "${name}"`);
      return Promise.resolve();
    }
    const loop = loopsByDefault(name, o);
    const fadeMs = Math.max(0, o?.fadeMs ?? DEFAULT_FADE_MS);
    const prev = running;
    const next = actionFor(entry);
    restPose(() => {
      next.stop();
      next.reset();
      next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, loop ? Infinity : 1);
      next.clampWhenFinished = !loop;
      next.timeScale = o?.timeScale ?? 1;
      next.play();
      // The blend (see stepBlend) ramps `next` up from whatever mix is showing, so a reaction mid-clip
      // never snaps; a zero fade cuts at once.
      fadeSec = fadeMs / 1000;
      target = next;
      if (fadeMs === 0) {
        for (const a of blend.keys()) if (a !== next) a.stop();
        blend.clear();
      }
      blend.set(next, fadeMs === 0 ? 1 : 0);
      applyBlend(0);
    });
    prev?.resolve?.();
    if (loop) {
      baseClip = name;
      baseOptions = { ...(o?.timeScale !== undefined ? { timeScale: o.timeScale } : {}), loop: true };
      running = { name, action: next, loop, ended: false };
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      running = { name, action: next, loop, resolve, ended: false };
    });
  };

  mixer.addEventListener('finished', (e) => {
    if (running && e.action === running.action && !running.loop) {
      running.ended = true;
      const r = running.resolve;
      running.resolve = undefined;
      r?.();
    }
  });

  const actor: LionActor = {
    play: (clip, o) => startClip(clip, o),
    layer: (clip, weight = 1) => {
      const a = additiveAction(clip);
      if (!a) {
        console.warn(`three-stage: no clip "${clip}"`);
        return;
      }
      restPose(() => {
        a.stop();
        a.reset();
        a.setEffectiveWeight(weight);
        a.play();
      });
    },
    current: () => running?.name ?? '',
    setNodeVisible: (name, v) => {
      const node = lion.getObjectByName(name);
      if (node) node.visible = v;
    },
    impulse: (strength) => {
      for (const s of springs) kickSpring(s.state, s.spec, strength);
    },
    screenPoint: (name) => {
      const node = bones.get(name) ?? lion;
      node.getWorldPosition(tmp);
      tmp.project(camera);
      return ndcToDesign(tmp.x, tmp.y, pose.width, pose.height);
    },
  };

  if (baseClip) void startClip(baseClip, { fadeMs: 0 });

  // --- pause and lifetime --------------------------------------------------------------------------------
  let paused = false;
  let asleep = false;
  let disposed = false;
  const hidden = (): boolean => typeof document !== 'undefined' && document.visibilityState === 'hidden';
  const onSleep = (): void => {
    asleep = true;
  };
  const onWake = (): void => {
    asleep = false;
  };

  const frame = (dtMs: number): void => {
    const dt = Math.min(Math.max(dtMs, 0), MAX_STEP_MS) / 1000;
    unapplySprings();
    // A one-shot that ended last frame (and was not followed by another play) fades back to the base loop.
    if (running?.ended && baseClip && running.name !== baseClip) void startClip(baseClip, baseOptions);
    applyBlend(dt);
    mixer.update(dt);
    applySprings(dt);
    renderer.render(world, camera);
    tex.refresh();
  };

  const stage: ThreeStage = {
    image,
    actor,
    update: (dtMs) => {
      if (disposed || paused || asleep || hidden()) return;
      frame(dtMs);
    },
    setPaused: (p) => {
      paused = p;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      scene.events.off('sleep', onSleep);
      scene.events.off('pause', onSleep);
      scene.events.off('wake', onWake);
      scene.events.off('resume', onWake);
      scene.events.off('shutdown', stage.dispose);
      scene.events.off('destroy', stage.dispose);
      for (const s of springs) s.state.th = s.state.w = 0;
      mixer.stopAllAction();
      mixer.uncacheRoot(lion);
      disposeObject(world);
      envRT.dispose();
      sun.shadow.map?.dispose();
      image.destroy();
      // Put the pooled 2D canvas back so the texture's destroy returns it to Phaser's CanvasPool.
      source.image = pooled;
      if (scene.textures.exists(key)) scene.textures.remove(key);
      renderer.renderLists.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      glCanvas.width = 1;
      glCanvas.height = 1;
    },
  };
  scene.events.on('sleep', onSleep);
  scene.events.on('pause', onSleep);
  scene.events.on('wake', onWake);
  scene.events.on('resume', onWake);
  scene.events.once('shutdown', stage.dispose);
  scene.events.once('destroy', stage.dispose);

  // First frame now so the image is never blank.
  frame(0);
  return stage;
}
