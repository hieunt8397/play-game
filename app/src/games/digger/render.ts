import type { Scene } from 'phaser';
import { ATLASES } from '../../content/assets';
import { DIGGER_MACHINES, DIGGER_VIS as V, diggerFrame } from '../../content/games/digger';
import type { Point, ScreenLayout } from '../../content/layout-types';
import { cameraPose, type BlenderCamera } from '../../core/three-canvas';
import type { Placement, ToyActor, ToyNode, ToyStage, Vec3 } from '../../core/toy-stage';
import { actorIds, jointAngle, jointMove, mix, spanIds, unit, type ActorId, type Choreography, type PoseMix, type Poses } from './motion';

export type DiggerRect = { x: number; y: number; w: number; h: number };
export type Project = (x: number, y: number, z: number, out: MutablePoint) => void;
export type MutablePoint = { x: number; y: number };
export type Life = { hop: number; tilt: number; breathe: number; wink: boolean; look: number; wave: number; tail: number };
export type LifeFrame = Record<ActorId, Life>;
export type Marker = 'bucket' | 'bed' | 'tailgate' | 'drum' | 'hook';

export interface DiggerRender {
  apply(frame: Choreography, life: LifeFrame): void;
  point(marker: Marker, out: [number, number, number]): boolean;
  hit(id: ActorId): DiggerRect | undefined;
  setVisible(on: boolean): void;
}


/** Match Blender's camera for sprite movement, even when there is no WebGL context. */
export function projector(camera: BlenderCamera): Project {
  const { position, up, forward, vfovDeg, aspect, width, height } = cameraPose(camera);
  const [fx, fy, fz] = forward;
  const [ux, uy, uz] = up;
  const rx = fy * uz - fz * uy;
  const ry = fz * ux - fx * uz;
  const rz = fx * uy - fy * ux;
  const focal = Math.tan(vfovDeg * Math.PI / V.math.fullTurnDeg);
  return (x, y, z, out) => {
    const dx = x - position[0];
    const dy = z - position[1];
    const dz = -y - position[2];
    const depth = (dx * fx + dy * fy + dz * fz) * focal;
    out.x = width / 2 * (1 + (dx * rx + dy * ry + dz * rz) / (depth * aspect));
    out.y = height / 2 * (1 - (dx * ux + dy * uy + dz * uz) / depth);
  };
}

const modelName = (id: ActorId): string => id === 'truck' ? 'dump_truck' : id === 'hole' ? 'hole_fill' : id.startsWith('span_') ? 'span' : id;
const names = {
  bucket: ['excavator.bucket_tip', 'excavator.bucket'],
  bed: ['dump_truck.load', 'dump_truck.bed'],
  tailgate: ['dump_truck.chute', 'dump_truck.tailgate', 'dump_truck.bed'],
  drum: ['roller.drum'], hook: ['crane.hook'],
} as const;
const emptyLife = (): Life => ({ hop: 0, tilt: 0, breathe: 0, wink: false, look: 0, wave: 0, tail: 0 });
export const newLifeFrame = (): LifeFrame => Object.fromEntries(actorIds.map((id) => [id, emptyLife()])) as LifeFrame;
const wheelNames = {
  excavator: ['excavator.track_L', 'excavator.track_R'],
  truck: ['dump_truck.wheel_FL', 'dump_truck.wheel_FR', 'dump_truck.wheel_RL', 'dump_truck.wheel_RR'],
  roller: ['roller.drum', 'roller.wheel_L', 'roller.wheel_R'],
  crane: ['crane.wheel_FL', 'crane.wheel_FR', 'crane.wheel_ML', 'crane.wheel_MR', 'crane.wheel_RL', 'crane.wheel_RR'],
};

function optionalNode(actor: ToyActor, candidates: readonly string[]): ToyNode | undefined {
  for (const name of candidates) {
    try { return actor.node(name); } catch { /* Some art variants lack optional face / FX pivots. */ }
  }
  return undefined;
}

export function makeStageRender(stage: ToyStage, poses: Poses): DiggerRender {
  const actors = Object.fromEntries(actorIds.map((id) => [id, stage.spawn(modelName(id))])) as Record<ActorId, ToyActor>;
  const pointNodes = {
    bucket: optionalNode(actors.excavator, names.bucket), bed: optionalNode(actors.truck, names.bed),
    tailgate: optionalNode(actors.truck, names.tailgate), drum: optionalNode(actors.roller, names.drum), hook: optionalNode(actors.crane, names.hook),
  };
  const bed = optionalNode(actors.truck, ['dump_truck.bed']);
  const bedLoad = optionalNode(actors.truck, ['dump_truck.load']);
  const bucket = optionalNode(actors.excavator, ['excavator.bucket']);
  const bucketLoad = optionalNode(actors.excavator, ['excavator.load', 'excavator.bucket_load']);
  const payload = bucketLoad ? [] : V.particle.bucketPayload.map((placement) => ({ placement, actor: stage.spawn('clump') }));
  const cable = optionalNode(actors.crane, ['crane.cable']);
  const tailgate = optionalNode(actors.truck, ['dump_truck.tailgate']);
  const armL = optionalNode(actors.shiba, ['shiba.arm_L']);
  const tail = optionalNode(actors.shiba, ['shiba.tail']);
  const bedDown = poses['dump_truck.bed_down']?.['dump_truck.bed'];
  const bedUp = poses['dump_truck.bed_tipped']?.['dump_truck.bed'];
  const waving = poses['shiba.waving']?.['shiba.arm_L'];
  const loadKeys = ['dump_truck.load_0', 'dump_truck.load_1', 'dump_truck.load_2', 'dump_truck.load_3'].map((name) => {
    const scale = poses[name]?.['dump_truck.load']?.scale;
    return typeof scale === 'number' ? scale : scale?.[2] ?? 0;
  });
  const jointNames = [...new Set(Object.values(poses).flatMap((pose) => Object.keys(pose)))];
  const entries = jointNames.flatMap((name) => {
    const model = name.split('.')[0];
    const id = model === 'dump_truck' ? 'truck' : model;
    const actor = actors[id as ActorId];
    const node = actor && optionalNode(actor, [name]);
    return node ? [{ name, model, node }] : [];
  });
  const jointSets = { arm: entries.filter(({ model }) => model === 'excavator'), crane: entries.filter(({ model }) => model === 'crane') };
  const drives = DIGGER_MACHINES.map((id) => ({ id, nodes: id === 'excavator' ? [] : wheelNames[id].flatMap((name) => optionalNode(actors[id], [name]) ?? []) }));
  const faces = [...DIGGER_MACHINES, 'shiba' as const].map((id) => {
    const name = modelName(id);
    const actor = actors[id];
    return { id, eyes: optionalNode(actor, [`${name}.eyes`]), lids: optionalNode(actor, [`${name}.lids`]), head: optionalNode(actor, [`${name}.head`]), body: optionalNode(actor, [`${name}.body`]) };
  });
  const squash = [...DIGGER_MACHINES, 'pile' as const].map((id) => ({ id, node: optionalNode(actors[id], [modelName(id)]) }));
  const move: [number, number, number] = [0, 0, 0];
  const scale: [number, number, number] = [1, 1, 1];
  const loadScale: [number, number, number] = [1, 1, 1];
  const scratch: Placement = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
  const offset: Partial<Placement> = { x: 0, y: 0, z: 0 };
  const applyJoints = (mixing: PoseMix, joints: typeof entries): void => {
    const from = poses[mixing.from];
    const to = poses[mixing.to];
    for (const { name, node } of joints) {
      const a = from?.[name];
      const b = to?.[name];
      node.rotate('x', jointAngle(a, b, 'x', mixing.t));
      node.rotate('y', jointAngle(a, b, 'y', mixing.t));
      node.rotate('z', jointAngle(a, b, 'z', mixing.t));
      jointMove(move, a, b, mixing.t);
      node.move(move);
      const sa = a?.scale ?? 1, sb = b?.scale ?? 1;
      for (let axis = 0; axis < scale.length; axis++) scale[axis] = mix(typeof sa === 'number' ? sa : sa[axis]!, typeof sb === 'number' ? sb : sb[axis]!, mixing.t);
      node.scale(scale);
      if (a?.show !== undefined || b?.show !== undefined) node.show((mixing.t < .5 ? a?.show : b?.show) ?? true);
    }
  };
  const load = (node: ToyNode | undefined, level: number, max: number): void => {
    if (!node) return;
    node.show(level > 0);
    loadScale[0] = loadScale[1] = mix(V.rest.bedFlare, 1, unit(level));
    loadScale[2] = Math.max(V.rest.bedMin, level / max);
    node.scale(loadScale);
  };
  const placed = (id: ActorId, frame: Choreography, life: LifeFrame): void => {
    const at = frame.at[id];
    scratch.x = at.x;
    scratch.y = at.y;
    scratch.z = at.z + life[id].hop;
    scratch.yaw = at.yaw + life[id].tilt;
    scratch.scale = at.scale;
    actors[id].place(scratch);
    actors[id].setVisible(frame.visible[id]);
  };
  return {
    apply(frame, life) {
      for (const id of actorIds) placed(id, frame, life);
      for (const { id, node } of squash) {
        scale[0] = scale[1] = 1;
        scale[2] = 1 + life[id].breathe;
        node?.scale(scale);
      }
      applyJoints(frame.arm, jointSets.arm);
      applyJoints(frame.crane, jointSets.crane);
      const a = poses[frame.arm.from]?.['excavator.bucket'];
      const b = poses[frame.arm.to]?.['excavator.bucket'];
      bucket?.rotate('x', jointAngle(a, b, 'x', frame.arm.t) + frame.bucketShake);
      bed?.rotate('x', jointAngle(bedDown, bedUp, 'x', frame.bed));
      tailgate?.rotate('x', V.dump.gateAngle * frame.bed);
      const lower = Math.floor(frame.bedLoad);
      const bedScale = mix(loadKeys[lower] ?? 0, loadKeys[Math.min(V.rest.full, lower + 1)] ?? 0, frame.bedLoad - lower);
      bedLoad?.show(frame.bedLoad > 0);
      loadScale[0] = loadScale[1] = mix(bedScale, Math.sqrt(bedScale), frame.bed);
      loadScale[2] = bedScale * V.dump.loadHeight;
      bedLoad?.scale(loadScale);
      move[0] = 0;
      move[2] = V.dump.loadLift * bedScale;
      move[1] = frame.bedSlide;
      bedLoad?.move(move);
      load(bucketLoad, frame.bucketLoad, 1);
      for (const { actor } of payload) actor.setVisible(frame.bucketLoad > 0);
      if (payload.length && frame.bucketLoad > 0 && bucket) {
        const pivot = bucket.world();
        const lip = pointNodes.bucket?.world() ?? pivot;
        const yaw = frame.at.excavator.yaw;
        for (const { actor, placement: [along, across, height, size] } of payload) {
          scratch.x = mix(pivot[0], lip[0], along) + across * Math.cos(yaw);
          scratch.y = mix(pivot[1], lip[1], along) + across * Math.sin(yaw);
          scratch.z = mix(pivot[2], lip[2], along) + height;
          scratch.yaw = yaw + along * Math.PI;
          scratch.scale = Math.sqrt(frame.bucketLoad) * size;
          actor.place(scratch);
        }
      }
      for (const { id, nodes } of drives) for (const node of nodes) node.rotate('x', -frame.wheel[id]);
      for (const { id, eyes, lids, head, body } of faces) {
        const activity = life[id];
        if (lids) { eyes?.show(!activity.wink); lids.show(activity.wink); }
        head?.rotate('z', activity.look);
        if (id === 'shiba' && body) {
          scale[0] = scale[1] = 1;
          scale[2] = 1 + activity.breathe;
          body.scale(scale);
        }
      }
      armL?.rotate('y', life.shiba.wave > 0 ? (waving?.rotate?.y ?? 0) + life.shiba.wave : 0);
      tail?.rotate('z', life.shiba.tail);
      const grabbed = frame.carried;
      if (grabbed && pointNodes.hook) {
        const from = poses[frame.crane.from]?.['crane.cable'];
        const to = poses[frame.crane.to]?.['crane.cable'];
        cable?.rotate('y', jointAngle(from, to, 'y', frame.crane.t) + frame.slingSwing);
        const hook = pointNodes.hook.world();
        offset.x = hook[0]; offset.y = hook[1]; offset.z = hook[2] - V.rest.spanOffset;
        actors[grabbed].place(offset);
      }
    },
    point(marker, out) {
      const target = pointNodes[marker];
      if (!target) return false;
      const world = target.world();
      out[0] = world[0]; out[1] = world[1]; out[2] = world[2];
      return true;
    },
    hit(id) { return actors[id].screenRect(); },
    setVisible(on) { stage.image.setVisible(on); },
  };
}

interface SpriteTrim { x: number; y: number; w: number; h: number }
type SpriteFrameData = { spriteSourceSize?: SpriteTrim };
const pointFor = (layout: ScreenLayout, id: ActorId): Point | undefined => layout.anchors[id] ?? layout.anchors[modelName(id)];

export function makeSpriteRender(scene: Scene, layout: ScreenLayout, project: Project, places: Readonly<Record<string, Placement>>): DiggerRender {
  const key = ATLASES.digger.key;
  const texture = scene.textures.exists(key) ? scene.textures.get(key) : undefined;
  const sprites = actorIds.flatMap((id) => {
    const sprite = id === 'span_2' || id === 'span_3' ? id : modelName(id);
    const baseState = id === 'truck' ? 'empty-awake' : DIGGER_MACHINES.some((machine) => id === machine) ? 'awake' : 'idle';
    const base = diggerFrame(sprite, baseState);
    if (!texture?.has(base)) return [];
    const frame = texture.get(base);
    const ss = (frame.customData as SpriteFrameData).spriteSourceSize;
    const width = ss?.w ?? frame.cutWidth;
    const height = ss?.h ?? frame.cutHeight;
    const baked = places[id] ?? places[sprite];
    const foot = ss ? { x: (ss.x + width / 2) / layout.renderScale, y: (ss.y + height) / layout.renderScale } : pointFor(layout, id);
    const pivot = { x: (ss?.x ?? 0) + width / 2, y: (ss?.y ?? 0) + height };
    const image = scene.add.image(0, 0, key, base).setOrigin(pivot.x / frame.realWidth, pivot.y / frame.realHeight);
    const projected = { x: 0, y: 0 };
    const forward = { x: 0, y: 0 };
    if (baked) {
      project(baked.x, baked.y, baked.z, projected);
      project(baked.x + Math.sin(baked.yaw), baked.y - Math.cos(baked.yaw), baked.z, forward);
    }
    const offsetX = width === frame.realWidth ? 0 : (foot?.x ?? projected.x) - projected.x;
    const offsetY = height === frame.realHeight ? 0 : (foot?.y ?? projected.y) - projected.y;
    const deck = id.startsWith('span_');
    return [{ id, sprite, base, image, width, height, baked, deck, offsetX, offsetY, projected, facing: forward.x - projected.x, rect: { x: 0, y: 0, w: 0, h: 0 } }];
  });
  const byId = new Map(sprites.map((sprite) => [sprite.id, sprite]));
  const fill = scene.add.graphics().setDepth(V.depth.fill);
  const fillA = { x: 0, y: 0 }, fillB = { x: 0, y: 0 }, fillC = { x: 0, y: 0 };
  let visible = true;
  return {
    apply(frame, life) {
      fill.clear();
      if (visible && frame.visible.hole) {
        const { x, y, z } = frame.at.hole;
        const growth = Math.sqrt(frame.hole);
        project(x, y, z, fillA);
        project(x + V.fallback.fillX * growth, y, z, fillB);
        project(x, y + V.fallback.fillY * growth, z, fillC);
        fill.fillStyle(V.palette.dirt[1], V.fallback.fillAlpha)
          .fillEllipse(fillA.x, fillA.y, Math.abs(fillB.x - fillA.x) * 2, Math.abs(fillC.y - fillA.y) * 2);
      }
      for (const entry of sprites) {
        const { image, id, baked, projected } = entry;
        const at = frame.at[id];
        const idle = life[id];
        project(at.x, at.y, at.z + idle.hop, projected);
        const x = projected.x + entry.offsetX;
        const y = projected.y + entry.offsetY;
        const size = at.scale / (baked?.scale ?? 1) / layout.renderScale;
        const eye = idle.wink ? 'asleep' : 'awake';
        const active = id === 'truck' ? `${frame.bedLoad > V.rest.bedFlare ? 'full' : 'empty'}-${eye}` : id === 'shiba' && idle.wave !== 0 ? 'wave' : eye;
        const next = diggerFrame(entry.sprite, active);
        const nextFrame = texture?.has(next) ? next : entry.base;
        const pivotX = image.originX, pivotY = image.originY;
        if (image.frame.name !== nextFrame) image.setFrame(nextFrame).setOrigin(pivotX, pivotY);
        const scoopNod = id === 'excavator' ? frame.bucketShake : 0;
        const tip = id === 'truck' ? frame.bed * V.feedback.wiggle : 0;
        const roll = id === 'roller' && frame.roadAtDrum ? V.fallback.smash : 0;
        const wag = id === 'shiba' ? idle.wave * V.feedback.wiggle : 0;
        project(at.x + Math.sin(at.yaw), at.y - Math.cos(at.yaw), at.z + idle.hop, fillA);
        const face = (id === 'truck' || id === 'crane' || id === 'excavator' || id === 'roller') && Math.sign(fillA.x - projected.x) !== Math.sign(entry.facing) ? -1 : 1;
        image.setPosition(x, y).setScale(face * size, size * (1 + idle.breathe - roll)).setRotation(idle.tilt + tip + wag + scoopNod)
          .setDepth(entry.deck && frame.carried !== id ? V.depth.deck : V.depth.actors + y / layout.design.height).setVisible(visible && frame.visible[id]);
        const rect = entry.rect;
        rect.w = entry.width * size;
        rect.h = entry.height * size;
        rect.x = x - rect.w / 2;
        rect.y = y - rect.h;
      }
    },
    point() { return false; },
    hit(id) { const entry = byId.get(id); return entry?.image.visible ? entry.rect : undefined; },
    setVisible(on) { visible = on; fill.setVisible(on); for (const { image } of sprites) image.setVisible(on); },
  };
}

export function paddedHit(rect: DiggerRect | undefined, point: Point): boolean {
  if (!rect || rect.w === 0 || rect.h === 0) return false;
  const dx = Math.max(V.hit.pad, (V.hit.size - rect.w) / 2);
  const dy = Math.max(V.hit.pad, (V.hit.size - rect.h) / 2);
  return point.x >= rect.x - dx && point.x <= rect.x + rect.w + dx && point.y >= rect.y - dy && point.y <= rect.y + rect.h + dy;
}

export function atVec(at: Placement, out: [number, number, number]): Vec3 {
  out[0] = at.x; out[1] = at.y; out[2] = at.z;
  return out;
}

export { spanIds };
