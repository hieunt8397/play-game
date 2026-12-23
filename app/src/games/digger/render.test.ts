import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import type { Scene } from 'phaser';
import { Vector3, WebGLRenderTarget, type Object3D, type Scene as ThreeScene } from 'three';
import { expect, it, vi } from 'vitest';
import { DIGGER_MODELS, DIGGER_MOVE_MS, DIGGER_VIS as V } from '../../content/games/digger';
import { LAYOUTS } from '../../content/layouts';
import { createToyStage } from '../../core/toy-stage';
import { diggerArt } from './art';
import type { DiggerMove, DiggerSite } from './model';
import { createMotion } from './motion';
import { makeSpriteRender, makeStageRender, newLifeFrame, projector } from './render';

const draw = vi.hoisted(() => vi.fn((scene: ThreeScene) => scene.updateMatrixWorld(true)));

vi.mock('three', async (original) => ({
  ...await original<typeof import('three')>(),
  WebGLRenderer: class {
    readonly domElement: HTMLCanvasElement;
    readonly shadowMap = { enabled: false, type: 0 };
    readonly render = draw;
    constructor({ canvas }: { canvas: HTMLCanvasElement }) { this.domElement = canvas; }
    setPixelRatio() {}
    setSize(width: number, height: number) { this.domElement.width = width; this.domElement.height = height; }
    setClearColor() {}
    dispose() {}
    forceContextLoss() {}
  },
  PMREMGenerator: class {
    fromScene() { return new WebGLRenderTarget(4, 4); }
    dispose() {}
  },
}));

const published = (file: string) => new URL(`../../../public/assets/${file}`, import.meta.url);
const site: DiggerSite = { step: 'dig', scoops: 0, dumped: false, passes: 0, spans: 0, revealedSurprise: null, nextTarget: 'excavator', queued: 0, reduced: false };
const move = (name: DiggerMove['name'], progress: number): DiggerMove => ({ name, progress, number: 1, speed: 1, durationMs: DIGGER_MOVE_MS[name] });

function joint(root: Object3D, name: string): Object3D {
  let found: Object3D | undefined;
  root.traverse((node) => { if (node.userData.name === name) found = node; });
  if (!found) throw new Error(`Missing joint ${name}`);
  return found;
}

it('poses the shipped excavator boom and hangs the carried span under the real crane hook', async () => {
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }), visibilityState: 'visible' });
  const image = { setOrigin: () => image, setDisplaySize: () => image, destroy: vi.fn() };
  const scene = { events: new EventEmitter(), add: { image: () => image }, textures: {
    createCanvas: () => ({ source: [{ image: {} }], refresh: vi.fn() }), exists: () => true, remove: vi.fn(),
  } } as unknown as Scene;
  try {
    const models = Object.fromEntries(DIGGER_MODELS.map((name) => {
      const bytes = readFileSync(published(`digger/${name}.glb`));
      return [name, new Uint8Array(bytes).buffer];
    }));
    const stage = await createToyStage(scene, models, { ...diggerArt.stageOptions, camera: diggerArt.camera });
    if (!stage) throw new Error('Could not initialize the test stage');
    try {
      const render = makeStageRender(stage, diggerArt.poses);
      const life = newLifeFrame();
      const motion = createMotion(diggerArt.places, diggerArt.deck);
      render.apply(motion.sample(site, undefined), life);
      stage.update(16);
      const world = draw.mock.lastCall![0];
      const boom = joint(world, 'excavator.boom');
      const rest = boom.quaternion.clone();
      render.apply(motion.sample(site, move('scoop', V.scoop.dip)), life);
      stage.update(16);
      expect(boom.quaternion.angleTo(rest)).toBeGreaterThan(.01);

      const carried = motion.sample({ ...site, step: 'bridge', scoops: 3, dumped: true, passes: 3, nextTarget: 'crane' }, move('span', .6));
      expect(carried.carried).toBe('span_1');
      render.apply(carried, life);
      stage.update(16);
      const span = world.children.find((actor) => actor.getObjectByName('span'))!;
      const hook = joint(world, 'crane.hook').getWorldPosition(new Vector3());
      const hung = span.getWorldPosition(new Vector3());
      expect(hung.x).toBeCloseTo(hook.x, 6);
      expect(hung.z).toBeCloseTo(hook.z, 6);
      expect(hook.y - hung.y).toBeCloseTo(V.rest.spanOffset, 6);
    } finally { stage.dispose(); }
  } finally { vi.unstubAllGlobals(); }
});

type AtlasFrame = { filename: string; sourceSize: { w: number; h: number }; spriteSourceSize: { x: number; y: number; w: number; h: number } };

it('uses the published empty and full sprite frames and keeps the truck tap bounds on its drawn trim', () => {
  const atlas = JSON.parse(readFileSync(published('atlases/digger.json'), 'utf8')) as { textures: { frames: AtlasFrame[] }[] };
  const frames = new Map(atlas.textures.flatMap(({ frames }) => frames.map((frame) => [frame.filename, frame] as const)));
  const get = (name: string) => {
    const data = frames.get(name);
    if (!data) throw new Error(`Unpublished frame ${name}`);
    return { name, realWidth: data.sourceSize.w, realHeight: data.sourceSize.h, customData: data };
  };
  const createImage = (x: number, y: number, _key: string, name: string) => ({
    x, y, frame: get(name), originX: 0, originY: 0, scaleX: 1, scaleY: 1, visible: true,
    setPosition(x: number, y: number) { this.x = x; this.y = y; return this; },
    setOrigin(x: number, y: number) { this.originX = x; this.originY = y; return this; },
    setFrame(frame: string) { this.frame = get(frame); return this; },
    setScale(x: number, y: number) { this.scaleX = x; this.scaleY = y; return this; },
    setVisible(visible: boolean) { this.visible = visible; return this; },
    setRotation() { return this; },
    setDepth() { return this; },
  });
  const addImage = vi.fn(createImage);
  const graphics = { setDepth: () => graphics, clear: vi.fn() };
  const scene = { add: { image: addImage, graphics: () => graphics }, textures: {
    exists: () => true, get: () => ({ has: (frame: string) => frames.has(frame), get }),
  } } as unknown as Scene;
  const render = makeSpriteRender(scene, LAYOUTS.digger, projector(diggerArt.camera), diggerArt.places);
  const motion = createMotion(diggerArt.places);
  const life = newLifeFrame();
  const empty = 'dump-truck/empty-awake/00';
  const image = addImage.mock.results[addImage.mock.calls.findIndex(([, , , name]) => name === empty)]!.value;
  const checkBounds = () => {
    const hit = render.hit('truck')!;
    const { x, y, w, h } = image.frame.customData.spriteSourceSize;
    expect(hit.x).toBeCloseTo(image.x + (x - image.originX * image.frame.realWidth) * image.scaleX);
    expect(hit.y).toBeCloseTo(image.y + (y - image.originY * image.frame.realHeight) * image.scaleY);
    expect(hit.w).toBeCloseTo(w * Math.abs(image.scaleX));
    expect(hit.h).toBeCloseTo(h * image.scaleY);
    return hit.x;
  };
  render.apply(motion.sample(site, undefined), life);
  expect(image.frame.name).toBe(empty);
  const before = checkBounds();
  render.apply(motion.sample({ ...site, step: 'dump', scoops: 3, nextTarget: 'truck' }, move('dump', V.dump.pull)), life);
  expect(image.frame.name).toBe('dump-truck/full-awake/00');
  expect(checkBounds()).not.toBeCloseTo(before);
});
