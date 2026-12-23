// Shared bridge from an offscreen three.js renderer to a full-stage Phaser image.
// Only type imports here; each stage loads its three.js runtime on demand.
import type { GameObjects, Scene } from 'phaser';
import type * as THREE_NS from 'three';

type Vec3 = readonly [number, number, number];

export interface BlenderCamera {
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
    /** Blender scene-linear RGB, if the export does not include an sRGB hex colour. */
    readonly color?: readonly number[];
    /** Blender sun strength (W/m²). */
    readonly energy?: number;
  };
}

export const vec3 = (a: readonly number[] | undefined, fallback: Vec3 = [0, 0, 0]): Vec3 => [a?.[0] ?? fallback[0], a?.[1] ?? fallback[1], a?.[2] ?? fallback[2]];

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
export function cameraPose(cam: BlenderCamera): CameraPose {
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

export function makeCamera(THREE: typeof THREE_NS, pose: CameraPose): THREE_NS.PerspectiveCamera {
  const camera = new THREE.PerspectiveCamera(pose.vfovDeg, pose.aspect, pose.near, pose.far);
  camera.position.set(...pose.position);
  camera.up.set(...pose.up);
  camera.lookAt(pose.position[0] + pose.forward[0], pose.position[1] + pose.forward[1], pose.position[2] + pose.forward[2]);
  camera.updateMatrixWorld();
  return camera;
}

export const DEFAULT_EXPOSURE = 0.9;

export function makeRenderer(
  THREE: typeof THREE_NS, width: number, height: number, ratio: number, exposure: number,
  toneMapping: THREE_NS.ToneMapping = THREE.ACESFilmicToneMapping,
): THREE_NS.WebGLRenderer {
  const canvas = document.createElement('canvas');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' });
  try {
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height, false);
    renderer.setClearColor(0x000000, 0);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = toneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    return renderer;
  } catch (err) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw err;
  }
}

export interface CanvasImage {
  readonly image: GameObjects.Image;
  refresh(): void;
  dispose(): void;
}

export function attachCanvas(scene: Scene, key: string, canvas: HTMLCanvasElement, width: number, height: number): CanvasImage {
  // Upload directly from the offscreen WebGL canvas, with no 2D copy or readback.
  const texture = scene.textures.createCanvas(key, canvas.width, canvas.height);
  if (!texture) throw new Error(`texture key ${key} is taken`);
  const source = texture.source[0];
  const pooled = source?.image;
  let image: GameObjects.Image | undefined;
  const dispose = (): void => {
    image?.destroy();
    // Restore the original canvas so Phaser returns it to its CanvasPool.
    if (source && pooled) source.image = pooled;
    if (scene.textures.exists(key)) scene.textures.remove(key);
  };
  try {
    if (!source) throw new Error('canvas texture has no source');
    source.image = canvas;
    image = scene.add.image(0, 0, key);
    image.setOrigin(0, 0).setDisplaySize(width, height);
    return { image, refresh: () => texture.refresh(), dispose };
  } catch (err) {
    dispose();
    throw err;
  }
}
