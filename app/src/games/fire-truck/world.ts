import cameraJson from '../../content/generated/fire-truck.camera.json';
import { FLAME_FACES, FLAME_SLOTS, JOINT, PLACE, VISUAL as V, type FireTruckArt, type Pose } from '../../content/games/fire-truck.ts';
import { cameraPose } from '../../core/three-canvas.ts';
import type { Placement, ToyActor, ToyNode, ToyStage } from '../../core/toy-stage.ts';
import { Tokens } from '../../core/tokens.ts';
import { beat, clamp, ease, lensFor, makeProjector, mix, part, signedAngle, TAU, WIDTH, type HitAnchor, type MutablePoint, type ShowPose } from './choreography.ts';
import type { FireEffects } from './effects.ts';
import type { FireTruckSnapshot } from './model.ts';

export const ART = cameraJson as unknown as FireTruckArt;
const M = Tokens.Timing;
const R = V.rig;
const J = JOINT.truck;
const ORIGIN: Placement = { x: 0, y: 0, z: 0, yaw: 0, scale: 1 };
export const place = (key: string): Placement => ART.places?.[key] ?? ORIGIN;
const W = V.wake;
const DOOR = place(PLACE.door);
const stationHome = place(PLACE.station);
export const STATION = { ...stationHome, y: W.parkDepth, z: W.parkHeight, yaw: DOOR.yaw };
export const ROAD = place(PLACE.road), DRIVE = place(PLACE.drive), RESCUE = place(PLACE.rescue);
const GATE = { ...STATION, x: STATION.x - Math.sin(STATION.yaw) * (W.gateDepth - STATION.y), y: W.gateDepth };
const DOG_STATION = place(PLACE.shibaStation), DOG_NOZZLE = place(PLACE.shibaNozzle);
const DOG_DRIVE = place(PLACE.shibaDrive);
const dogDX = DOG_DRIVE.x - DRIVE.x, dogDY = DOG_DRIVE.y - DRIVE.y;
const dogLocalX = dogDX * Math.cos(DRIVE.yaw) + dogDY * Math.sin(DRIVE.yaw);
const dogLocalY = -dogDX * Math.sin(DRIVE.yaw) + dogDY * Math.cos(DRIVE.yaw);
const DOG_STEP = { ...DOG_STATION, x: STATION.x + W.stepWidth, y: W.stepDepth };
const CAT_BRANCH = place(PLACE.branch), CAT_BASKET = place(PLACE.basket);
const catHome = place(PLACE.catGround), pigHome = place(PLACE.neighbour);
export const CAT_GROUND = { ...catHome, x: catHome.x - V.idle.catAway, y: catHome.y - V.idle.catForward };
export const PIG = { ...pigHome, x: pigHome.x + V.idle.pigAway };
const camera = cameraPose(ART);
const { forward, up } = camera;
const screenRightX = forward[1] * up[2] - forward[2] * up[1];
const screenRightY = forward[2] * up[0] - forward[0] * up[2];
const screenRightZ = forward[0] * up[1] - forward[1] * up[0];
const lens = lensFor(camera.height, camera.vfovDeg);
const AXES = ['x', 'y', 'z'] as const;
const ladderNames = JOINT.ladder.map((key) => `${J}.${key}`);
const ladderPoses = ['ladder-0', 'ladder-1', 'ladder-2', 'ladder-3', 'ladder-lowered'].map((key) => ART.poses?.[key]);
const doors = [ART.poses?.['door-closed'], ART.poses?.['door-open']];
const hoseParked = ART.poses?.['hose-stowed'], hoseSky = ART.poses?.['hose-sky'];
const DOOR_NAMES = Object.keys(doors[1] ?? {});
export const flameKeys = FLAME_SLOTS.map((slot) => `flame-${slot}`);
const flamePlaces = flameKeys.map(place);
const carPlaces = PLACE.cars.map(place);
const truckJoints = [...JOINT.wheels, ...JOINT.hose, ...JOINT.ladder, ...JOINT.beacons, JOINT.eyes, JOINT.lids].map((key) => `${J}.${key}`);

export function between(out: Placement, from: Placement, to: Placement, t: number): void {
  out.x = mix(from.x, to.x, t); out.y = mix(from.y, to.y, t); out.z = mix(from.z, to.z, t);
  out.yaw = from.yaw + signedAngle(from.yaw, to.yaw) * t;
  out.scale = mix(from.scale, to.scale, t);
}

export function truckPlace(out: Placement, first: Placement, second: Placement, pose: ShowPose): void {
  if (pose.returning) {
    between(first, RESCUE, DRIVE, pose.leave);
    first.yaw += Math.PI * pose.leave;
    between(second, GATE, STATION, pose.parking);
    between(out, first, second, pose.home);
    out.y -= V.drive.returnArc * beat(pose.home);
  } else {
    between(first, STATION, GATE, ease(part(pose.exit, 0, V.drive.carAside)));
    between(second, first, DRIVE, ease(part(pose.exit, V.drive.carAside, 1)));
    between(out, second, RESCUE, pose.arrive);
  }
}

function cabPlace(out: Placement, truck: Placement): void {
  out.x = truck.x + dogLocalX * Math.cos(truck.yaw) - dogLocalY * Math.sin(truck.yaw);
  out.y = truck.y + dogLocalX * Math.sin(truck.yaw) + dogLocalY * Math.cos(truck.yaw);
  out.z = truck.z + DOG_DRIVE.z - DRIVE.z;
  out.yaw = truck.yaw + DOG_DRIVE.yaw - DRIVE.yaw; out.scale = DOG_DRIVE.scale;
}

export function slidePlace(out: Placement, pixels: number): void {
  if (!pixels) return;
  const [x, y, z] = camera.position;
  const depth = (out.x - x) * forward[0] + (out.z - y) * forward[1] + (-out.y - z) * forward[2];
  const shift = pixels * depth / lens;
  out.x += shift * screenRightX; out.y -= shift * screenRightZ; out.z += shift * screenRightY;
}

export function dance(clock: number, pose: ShowPose, offset: number): number {
  return pose.joy * Math.sin(clock / M.fireTruckDanceMs * TAU + offset);
}

export function carPlace(out: Placement, index: number, truck: Placement, pose: ShowPose, giveWay: number, reduced: boolean): void {
  const home = carPlaces[index]!;
  const delta = (pose.scroll / V.drive.travelPx - Number(pose.returning)) * V.drive.worldTravel;
  between(out, home, home, 0);
  out.x = (pose.returning ? -1 : 1) * (carPlaces[0]!.x + index * V.drive.carSpacing) - delta;
  const proximity = 1 - ease(clamp(Math.abs(out.x - truck.x) / V.drive.giveWayRange));
  const yieldAmount = Math.max(proximity, giveWay);
  out.y = V.drive.carLane + V.drive.carClearance * yieldAmount;
  out.yaw += R.exitLean * yieldAmount;
  out.z += pose.suspension * R.suspension / 2 + (reduced ? 0 : V.drive.carHop * beat(yieldAmount));
}

export function dogPlace(out: Placement, cab: Placement, truck: Placement, pose: ShowPose, reduced: boolean): void {
  cabPlace(cab, truck);
  let hop = 0;
  if (pose.rescue > 0 && !pose.returning) {
    between(out, cab, DOG_NOZZLE, pose.dismount);
    hop = beat(pose.dismount);
  } else if (pose.returning && pose.rescue > 0) {
    between(out, DOG_NOZZLE, cab, pose.leave);
    hop = beat(pose.leave);
  } else if (pose.board < W.boardTurn) {
    between(out, DOG_STATION, DOG_STEP, ease(part(pose.board, 0, W.boardTurn)));
  } else {
    const leap = ease(part(pose.board, W.boardTurn, 1));
    between(out, DOG_STEP, cab, leap);
    hop = beat(leap);
  }
  if (!reduced) out.z += W.hopWorld * hop;
}

function joints(actor: ToyActor, names: readonly string[]): Record<string, ToyNode> {
  return Object.fromEntries(names.map((name) => [name, actor.node(name)]));
}

const petJoints = (name: string): string[] => ['body', JOINT.head, JOINT.leftArm, JOINT.rightArm, JOINT.tail, JOINT.eyes, JOINT.lids].map((key) => `${name}.${key}`);

export interface PicturePoints {
  readonly hits: Record<string, HitAnchor>;
  readonly nozzle: MutablePoint;
  readonly beacons: readonly [MutablePoint, MutablePoint];
}

const point = (): MutablePoint => ({ x: 0, y: 0 });
const hit = (): HitAnchor => ({ x: 0, y: 0, w: V.minTarget, h: V.minTarget, visible: false });
export function picturePoints(): PicturePoints {
  const hits = Object.fromEntries(['truck', 'bell', 'door', 'ladder', 'shiba', 'cat', 'neighbour', 'house', 'sky', 'ground', ...flameKeys].map((key) => [key, hit()]));
  return { hits, nozzle: { x: V.p.nozzle[0], y: V.p.nozzle[1] }, beacons: [point(), point()] };
}

/** Pose controller for the Blender rig. Every transform is absolute and relative to the exported rest pose. */
export class WorldPicture {
  private readonly truck: ToyActor;
  private readonly truckNodes: Record<string, ToyNode>;
  private readonly pets: { name: string; actor: ToyActor; nodes: Record<string, ToyNode> }[];
  private readonly flames: { actor: ToyActor; root: ToyNode; arms: ToyNode; face: ToyNode; sneeze: ToyNode }[];
  private readonly bell: ToyActor;
  private readonly swing: ToyNode;
  private readonly door: ToyActor;
  private readonly doorNodes: Record<string, ToyNode>;
  private readonly cars: { actor: ToyActor; wheels: ToyNode[]; root: ToyNode }[];
  private readonly project = makeProjector(ART);
  private readonly camera = cameraPose(ART);
  private readonly first = { ...ORIGIN };
  private readonly second = { ...ORIGIN };
  private readonly vehicle = { ...ORIGIN };
  private readonly bellAt = { ...ORIGIN };
  private readonly doorAt = { ...ORIGIN };
  private readonly actorPlace = { ...ORIGIN };
  private readonly scratch = { x: 0, y: 0, z: 0 };
  private readonly offset: [number, number, number] = [0, 0, 0];
  private readonly stretch: [number, number, number] = [1, 1, 1];
  private readonly aim = point();
  private aimed = false;
  readonly stage: ToyStage;
  readonly points: PicturePoints;

  constructor(stage: ToyStage, points: PicturePoints) {
    this.stage = stage;
    this.points = points;
    this.truck = stage.spawn('truck', STATION);
    this.truckNodes = joints(this.truck, [J, ...truckJoints]);
    this.pets = ['shiba', 'cat', 'neighbour'].map((name) => {
      const actor = stage.spawn(name);
      const keys = petJoints(name);
      if (name === 'shiba') keys.push(JOINT.helmet);
      return { name, actor, nodes: joints(actor, keys) };
    });
    this.bell = stage.spawn('bell', place(PLACE.bell));
    this.swing = this.bell.node(JOINT.bell);
    this.door = stage.spawn('door', place(PLACE.door));
    this.doorNodes = joints(this.door, DOOR_NAMES);
    this.flames = FLAME_FACES.map((index) => {
      const name = `flame_${index + 1}`;
      const actor = stage.spawn(name);
      return { actor, root: actor.node(name), arms: actor.node(`${name}.arms`), face: actor.node(`${name}.face`), sneeze: actor.node(`${name}.sneeze`) };
    });
    this.cars = (['car', 'car-lilac', 'car-yellow'] as const).map((name) => {
      const actor = stage.spawn(name);
      return { actor, wheels: JOINT.wheels.map((wheel) => actor.node(`car.${wheel}`)), root: actor.node('car') };
    });
    this.stage.image.setDepth(V.depth.actors);
    const rect = this.bell.screenRect();
    Object.assign(this.points.hits.bell!, { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, w: rect.w, h: rect.h });
  }

  private apply(node: ToyNode, name: string, from: Pose | undefined, to: Pose | undefined, t: number, addX = 0, addZ = 0): void {
    const first = from?.[name], second = to?.[name];
    for (const axis of AXES) {
      const start = first?.rotate?.[axis] ?? 0, end = second?.rotate?.[axis] ?? 0;
      node.rotate(axis, start + signedAngle(start, end) * t + (axis === 'x' ? addX : axis === 'z' ? addZ : 0));
    }
    for (let dim = 0; dim < AXES.length; dim++) this.offset[dim] = mix(first?.move?.[dim] ?? 0, second?.move?.[dim] ?? 0, t);
    node.move(this.offset);
  }

  private pointHit(name: string, at: Placement, centre: number, width: number, height: number, visible: boolean): void {
    const hit = this.points.hits[name]!;
    this.scratch.x = at.x; this.scratch.y = at.y; this.scratch.z = at.z + centre * at.scale;
    this.project(this.scratch, hit);
    hit.visible = visible; hit.w = width; hit.h = height;
  }

  private nodePoint(node: ToyNode, out: MutablePoint): void {
    const world = node.world();
    this.scratch.x = world[0]; this.scratch.y = world[1]; this.scratch.z = world[2];
    this.project(this.scratch, out);
  }

  private positionTruck(pose: ShowPose, breath: number, fx: FireEffects): void {
    const at = this.vehicle;
    truckPlace(at, this.first, this.second, pose);
    this.truck.place(at);
    const root = this.truckNodes[J]!;
    const joy = dance(fx.clock, pose, V.idle.dancePhase.truck);
    root.rotate('y', pose.lean + joy * V.idle.lean);
    this.offset[0] = 0; this.offset[1] = 0; this.offset[2] = pose.suspension * R.suspension + Math.abs(joy) * V.idle.danceHop;
    root.move(this.offset);
    const swell = pose.wake + breath + fx.kick('truck');
    this.stretch[0] = 1 + swell / 2; this.stretch[1] = 1 + swell / 2; this.stretch[2] = 1 + swell;
    root.scale(this.stretch);
    for (const name of JOINT.wheels) this.truckNodes[`${J}.${name}`]!.rotate('x', pose.roll);
    this.pointHit('truck', at, R.truckCentre, ...V.size.truck, true);
  }

  private ladder(pose: ShowPose, fx: FireEffects, reduced: boolean): void {
    const whole = Math.floor(pose.sections);
    let first = ladderPoses[whole], second = ladderPoses[Math.min(whole + 1, R.ladderGoal)];
    let t = ease(pose.sections - whole);
    if (pose.sections >= R.ladderGoal && pose.catDown > 0) { first = ladderPoses[R.ladderGoal]; second = ladderPoses.at(-1); t = pose.catDown; }
    if (pose.catExit > 0) { first = ladderPoses.at(-1); second = ladderPoses[0]; t = pose.catExit; }
    if (pose.returning || pose.rainbow > 0) { first = second = ladderPoses[0]; t = 0; }
    const wiggle = reduced ? 0 : V.ladder.wiggle * fx.kick('ladder') / V.effect.hint * Math.sin(fx.clock / M.fireTruckAimMs);
    for (const name of ladderNames) this.apply(this.truckNodes[name]!, name, first, second, t, 0, name === ladderNames[0] ? wiggle : 0);
    const hit = this.points.hits.ladder!;
    this.nodePoint(this.truckNodes[`${J}.ladder_1`]!, hit);
    hit.visible = pose.rescue > 0;
  }

  private nozzle(pose: ShowPose, fx: FireEffects, state: FireTruckSnapshot, dt: number): void {
    const [base, head, tip] = JOINT.hose;
    const key = `${J}.${base}`, nozzleKey = `${J}.${head}`;
    const spray = state.step.phase === 'spray';
    const active = spray || state.step.phase === 'rainbow';
    const amount = spray ? pose.dismount : active ? 1 : 0;
    const baseNode = this.truckNodes[key]!, headNode = this.truckNodes[nozzleKey]!;
    this.apply(baseNode, key, hoseParked, hoseSky, amount);
    this.apply(headNode, nozzleKey, hoseParked, hoseSky, amount);
    const target = state.step.phase === 'spray' ? state.step.aim : active && Number.isFinite(fx.aimAt) ? fx.aim : undefined;
    if (target) {
      const gain = this.aimed ? clamp(dt / M.fireTruckAimMs) : 1;
      this.aim.x = mix(this.aim.x, target.x, gain); this.aim.y = mix(this.aim.y, target.y, gain);
      this.aimed = true;
      const origin = headNode.world();
      const { forward, up, position, height, vfovDeg } = this.camera;
      const lens = lensFor(height, vfovDeg);
      const x = (this.aim.x - WIDTH / 2) / lens;
      const y = (height / 2 - this.aim.y + V.effect.minLift) / lens;
      const rightX = forward[1] * up[2] - forward[2] * up[1];
      const rightY = forward[2] * up[0] - forward[0] * up[2];
      const rightZ = forward[0] * up[1] - forward[1] * up[0];
      const distance = -(origin[1] + R.nozzleDepth + position[2]) / (forward[2] + x * rightZ + y * up[2]);
      const dx = position[0] + distance * (forward[0] + x * rightX + y * up[0]) - origin[0];
      const dz = position[1] + distance * (forward[1] + x * rightY + y * up[1]) - origin[2];
      baseNode.rotate('z', Math.atan2(-dx, R.nozzleDepth) - this.vehicle.yaw);
      headNode.rotate('x', Math.max(R.pitchLo, Math.min(R.pitchHi, Math.atan2(dz, Math.hypot(dx, R.nozzleDepth)))));
    } else this.aimed = false;
    this.nodePoint(this.truckNodes[`${J}.${tip}`]!, this.points.nozzle);
  }

  private petNodes(nodes: Record<string, ToyNode>, name: string, fx: FireEffects, blink: boolean, breath: number,
    pose: Pose | undefined, action: number, hop: number): void {
    const shake = fx.shake(name);
    const head = `${name}.${JOINT.head}`, tail = `${name}.${JOINT.tail}`;
    const body = `${name}.body`, left = `${name}.${JOINT.leftArm}`, right = `${name}.${JOINT.rightArm}`;
    const wet = clamp(Math.abs(shake) / V.effect.shake);
    const gaze = (fx.look.x / WIDTH - 0.5) * V.idle.look;
    this.apply(nodes[head]!, head, undefined, pose, action, 0, gaze + shake);
    if (wet > 0 && name === 'shiba') this.apply(nodes[head]!, head, pose, ART.poses?.['shiba-shake-off'], wet, 0, gaze + shake);
    this.apply(nodes[left]!, left, undefined, pose, action, -R.stepSwing * hop);
    this.apply(nodes[right]!, right, undefined, pose, action, R.stepSwing * hop);
    nodes[tail]!.rotate('z', Math.sin(fx.clock / M.fireTruckDanceMs * TAU) * V.idle.tail + shake);
    const purr = name === 'cat' ? V.effect.purr * beat(fx.active(fx.purrAt, M.fireTruckShakeMs)) : 0;
    nodes[body]!.scale(1 + breath + fx.kick(name) + purr);
    nodes[body]!.rotate('z', shake);
    nodes[`${name}.${JOINT.eyes}`]!.show(!blink);
    nodes[`${name}.${JOINT.lids}`]!.show(blink);
  }

  private positionPets(pose: ShowPose, fx: FireEffects, blink: boolean, breath: number, reduced: boolean): void {
    const [dog, cat, neighbour] = this.pets;
    const out = this.actorPlace;
    const cab = this.first;
    dogPlace(out, cab, this.vehicle, pose, reduced);
    this.dancePet(out, fx, pose, V.idle.dancePhase.shiba);
    dog!.actor.place(out);
    dog!.nodes[JOINT.helmet]!.show(pose.helmet);
    const dogPose = ART.poses?.[pose.rainbow > 0 ? 'shiba-cheering' : 'shiba-holding-nozzle'];
    this.petNodes(dog!.nodes, 'shiba', fx, blink, breath, dogPose, pose.rainbow > 0 ? pose.rainbow : pose.dismount, beat(pose.board));
    this.pointHit('shiba', out, R.shibaCentre, ...V.size.shiba, true);

    const basket = this.truckNodes[`${J}.basket`]!.world();
    const dock = this.second;
    dock.x = basket[0]; dock.y = basket[1]; dock.z = basket[2] + V.ladder.basketFloor; dock.scale = CAT_BASKET.scale; dock.yaw = CAT_BASKET.yaw;
    if (pose.catExit >= 1) between(out, CAT_GROUND, CAT_GROUND, 0);
    else if (pose.catExit > 0) {
      between(out, dock, CAT_GROUND, pose.catExit);
      out.z += (reduced ? 0 : V.ladder.groundHop) * beat(pose.catExit);
    } else {
      between(out, CAT_BRANCH, dock, pose.catBoard);
      out.z += (reduced ? 0 : V.ladder.boardHop) * beat(pose.catBoard);
    }
    const visible = pose.rescue > 0;
    slidePlace(out, pose.rescueX);
    this.dancePet(out, fx, pose, V.idle.dancePhase.cat);
    cat!.actor.place(out); cat!.actor.setVisible(visible);
    const wave = (1 - pose.catBoard) * (0.5 + Math.sin(fx.clock / M.fireTruckBreathMs * TAU) / 2);
    this.petNodes(cat!.nodes, 'cat', fx, blink, breath, ART.poses?.['cat-waving'], wave, 0);
    this.pointHit('cat', out, R.catCentre, ...V.size.cat, visible);
    between(out, PIG, PIG, 0);
    slidePlace(out, pose.rescueX);
    this.dancePet(out, fx, pose, V.idle.dancePhase.pig);
    neighbour!.actor.place(out); neighbour!.actor.setVisible(visible);
    this.petNodes(neighbour!.nodes, 'neighbour', fx, blink, breath, undefined, 0, 0);
    this.pointHit('neighbour', out, R.catCentre, ...V.size.neighbour, visible);
  }

  private dancePet(out: Placement, fx: FireEffects, pose: ShowPose, offset: number): void {
    const joy = dance(fx.clock, pose, offset);
    out.z += Math.abs(joy) * V.idle.danceHop;
    out.yaw += joy * V.idle.danceSway;
  }

  draw(state: FireTruckSnapshot, pose: ShowPose, fx: FireEffects, dt: number, reduced: boolean): void {
    const clock = fx.clock;
    const breath = Math.sin(clock / M.fireTruckBreathMs * TAU) * V.idle.breath;
    const blink = clock % M.fireTruckBlinkGapMs > M.fireTruckBlinkGapMs - M.fireTruckBlinkMs;
    this.positionTruck(pose, breath, fx);
    this.ladder(pose, fx, reduced);
    this.nozzle(pose, fx, state, dt);
    this.truckNodes[`${J}.${JOINT.eyes}`]!.show(!pose.sleeping && !blink);
    this.truckNodes[`${J}.${JOINT.lids}`]!.show(pose.sleeping || blink);
    for (let index = 0; index < JOINT.beacons.length; index++) {
      const node = this.truckNodes[`${J}.${JOINT.beacons[index]!}`]!;
      node.scale(1 + pose.beacon * V.effect.light);
      this.nodePoint(node, this.points.beacons[index]!);
    }
    this.bell.setVisible(pose.station > 0);
    this.door.setVisible(pose.station > 0);
    const bellHome = place(PLACE.bell);
    between(this.bellAt, bellHome, bellHome, 0);
    between(this.doorAt, DOOR, DOOR, 0);
    slidePlace(this.bellAt, pose.stationX);
    slidePlace(this.doorAt, pose.stationX);
    this.bell.place(this.bellAt);
    this.door.place(this.doorAt);
    this.points.hits.bell!.visible = pose.station > 0;
    const swing = fx.active(fx.bell, M.fireTruckBellSwingMs);
    this.swing.rotate('y', reduced ? 0 : V.wake.swingRad * (1 - swing) * Math.sin(swing * TAU * 2));
    this.swing.scale(1 + fx.kick('bell'));
    for (const name of DOOR_NAMES) this.apply(this.doorNodes[name]!, name, doors[0], doors[1], pose.door);
    this.positionPets(pose, fx, blink, breath, reduced);

    for (const flame of state.flames) {
      const key = flameKeys[flame.slot]!;
      const item = this.flames[flame.face]!, home = flamePlaces[flame.slot]!;
      const pop = fx.pop(key);
      const visible = pose.rescue > 0 && (flame.hits < 2 || pop < 1);
      item.actor.setVisible(visible);
      this.points.hits[key]!.visible = visible;
      if (!visible) continue;
      between(this.actorPlace, home, home, 0);
      slidePlace(this.actorPlace, pose.rescueX);
      const dance = clock / M.fireTruckDanceMs * TAU + flame.slot;
      item.actor.place(this.actorPlace);
      item.root.rotate('y', reduced ? 0 : V.idle.lean * Math.sin(dance));
      item.arms.rotate('y', reduced ? 0 : V.idle.tail * Math.sin(dance));
      const squash = fx.flame(key) * (flame.hits >= 2 ? (1 - pop) * (1 + R.sneezeSquash * beat(pop)) : 1);
      this.stretch[0] = 1 + V.effect.squash * (1 - squash);
      this.stretch[1] = this.stretch[0];
      this.stretch[2] = squash * (1 + fx.kick(key) + V.idle.dance * Math.sin(dance));
      item.root.scale(this.stretch);
      item.face.scale(1 + V.idle.dance * Math.cos(dance));
      const face = flame.face + 1;
      const popping = flame.hits >= 2;
      const expression = ART.poses?.[`flame-${face}-${popping ? 'sneeze' : 'smile'}`];
      this.apply(item.face, `flame_${face}.face`, undefined, expression, 1);
      this.apply(item.sneeze, `flame_${face}.sneeze`, undefined, expression, 1);
      item.face.show(!popping); item.sneeze.show(popping);
    }

    const giveWay = beat(fx.active(fx.yieldAt, M.fireTruckBellSwingMs));
    for (let index = 0; index < this.cars.length; index++) {
      const car = this.cars[index]!;
      const delta = (pose.scroll / V.drive.travelPx - Number(pose.returning)) * V.drive.worldTravel;
      carPlace(this.actorPlace, index, this.vehicle, pose, giveWay, reduced);
      car.actor.setVisible(pose.street > 0);
      car.actor.place(this.actorPlace);
      car.root.rotate('y', pose.lean);
      for (const wheel of car.wheels) wheel.rotate(R.carAxle, Math.abs(delta) / R.carRoll);
    }
  }
}
