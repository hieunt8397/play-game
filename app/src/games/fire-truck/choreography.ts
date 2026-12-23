import { FALLBACK_ART, VISUAL as V } from '../../content/games/fire-truck.ts';
import type { Point, ScreenLayout } from '../../content/layout-types.ts';
import { pointInPolygon } from '../../core/input/polygon.ts';
import { cameraPose } from '../../core/three-canvas.ts';
import { Tokens } from '../../core/tokens.ts';
import { FIRE_TRUCK_TIMING as T, type FireTruckSnapshot, type FireTruckTarget } from './model.ts';

const M = Tokens.Timing;
export const [WIDTH, HEIGHT] = FALLBACK_ART.stage;
export const TAU = 2 * Math.PI;
export const clamp = (value: number): number => Math.min(1, Math.max(0, value));
export const mix = (from: number, to: number, amount: number): number => from + (to - from) * amount;
export const part = (value: number, start: number, end: number): number => clamp((value - start) / (end - start));
export const ease = (value: number): number => value * value * (V.units.smoothstep - 2 * value);
export const beat = (value: number): number => Math.sin(Math.PI * value);
export const signedAngle = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));
export const lensFor = (height: number, vfov: number): number => height / (2 * Math.tan(vfov * Math.PI / V.units.degreesPerTurn));

/** The fixed camera also projects the still-sprite pivots when there is no graphics context. */
export function makeProjector(config: Parameters<typeof cameraPose>[0]) {
  const { width, height, position, forward, up, vfovDeg } = cameraPose(config);
  const [fx, fy, fz] = forward;
  const [ux, uy, uz] = up;
  const rightX = fy * uz - fz * uy;
  const rightY = fz * ux - fx * uz;
  const rightZ = fx * uy - fy * ux;
  const lens = lensFor(height, vfovDeg);
  return (world: { x: number; y: number; z: number }, out: { x: number; y: number }): number => {
    const dx = world.x - position[0];
    const dy = world.z - position[1];
    const dz = -world.y - position[2];
    const scale = lens / (dx * fx + dy * fy + dz * fz);
    out.x = width / 2 + (dx * rightX + dy * rightY + dz * rightZ) * scale;
    out.y = height / 2 - (dx * ux + dy * uy + dz * uz) * scale;
    return scale;
  };
}

export interface ShowPose {
  station: number; rescue: number; street: number; stationX: number; rescueX: number; scroll: number; roll: number;
  depart: number; exit: number; arrive: number; leave: number; home: number; returning: boolean; parking: number;
  sleeping: boolean; wake: number; door: number; board: number; helmet: boolean; dismount: number;
  suspension: number; lean: number; beacon: number;
  sections: number; catBoard: number; catDown: number; catExit: number; rainbow: number; joy: number;
}

export const createPose = (): ShowPose => ({ station: 1, rescue: 0, street: 0, stationX: 0, rescueX: WIDTH, scroll: 0, roll: 0,
  depart: 0, exit: 0, arrive: 0, leave: 0, home: 0, returning: false, parking: 0,
  sleeping: true, wake: 0, door: V.wake.shutterRest, board: 0, helmet: false, dismount: 0,
  suspension: 0, lean: 0, beacon: 0, sections: 0, catBoard: 0, catDown: 0, catExit: 0, rainbow: 0, joy: 0 });

const LADDER_OUT = T.ladderSections * T.ladderSectionMs;
const CAT_BOARDED = LADDER_OUT + T.catBoardMs;
const CAT_EXIT = CAT_BOARDED + T.catDownMs * (1 - V.ladder.dismount);

/** Absolute state for every joint and plate, including frames that are first seen via Home resume. */
export function choreograph(out: ShowPose, { step }: FireTruckSnapshot, clock: number, reduced: boolean): void {
  const { phase } = step;
  const elapsed = 'elapsedMs' in step ? step.elapsedMs : 0;
  const drive = phase === 'drive';
  const reset = phase === 'reset';
  const onSite = phase === 'spray' || phase === 'ladder' || phase === 'rainbow';
  const travel = drive ? elapsed / T.driveMs : reset ? clamp(elapsed / T.sleepAfterMs) : 0;
  const sleepy = phase === 'station' || (reset && elapsed >= T.sleepAfterMs);
  const departure = drive ? part(elapsed, 0, T.departureMs) : 0;
  const moving = V.drive;
  const wake = V.wake;
  out.depart = departure;
  out.exit = drive ? ease(part(elapsed, T.departureMs * moving.rollStart, T.driveMs * moving.stationExit)) : 0;
  out.arrive = drive ? ease(part(travel, moving.rescueEntry, 1)) : Number(onSite);
  out.leave = reset ? ease(part(travel, 0, moving.returnExit)) : 0;
  out.home = reset ? ease(part(travel, moving.returnEntry, moving.returnAlign)) : 0;
  out.returning = reset;
  out.parking = reset ? ease(part(travel, moving.returnAlign, 1)) : 0;
  const stationSlide = ease(part(out.exit, moving.stationSlideStart, 1));
  out.station = phase === 'station' ? 1 : drive ? 1 - stationSlide : reset ? out.home : 0;
  out.rescue = onSite ? 1 : drive ? out.arrive : reset ? 1 - out.leave : 0;
  out.stationX = -WIDTH * (1 - out.station);
  out.rescueX = WIDTH * (1 - out.rescue);
  out.street = phase === 'station' || onSite ? 0 : 1 - Math.max(out.station, out.rescue);
  const rolling = drive ? part(elapsed, T.departureMs * moving.rollStart, T.driveMs) : travel;
  const openRoad = moving.travelPx - WIDTH * 2;
  out.scroll = drive ? -out.stationX + openRoad * ease(part(travel, moving.stationExit, moving.rescueEntry)) + WIDTH * out.arrive
    : reset ? moving.travelPx - (WIDTH * (out.leave + out.home) + openRoad * ease(part(travel, moving.returnExit, moving.returnEntry))) : onSite ? moving.travelPx : 0;
  out.roll = (drive ? out.scroll / moving.travelPx + out.exit * moving.exitWheelShare : -travel) * moving.worldTravel / moving.wheelWorldRadius;
  out.sleeping = sleepy || (drive && departure < wake.blinkStart);
  out.wake = drive ? beat(departure) * wake.stretch : 0;
  out.door = drive ? mix(wake.shutterRest, 1, ease(part(departure, wake.doorStart, wake.doorEnd)))
    : reset ? mix(1, wake.shutterRest, ease(part(elapsed, T.sleepAfterMs, T.resetMs))) : wake.shutterRest;
  out.board = drive ? ease(part(departure, wake.boardStart, wake.boardEnd)) : reset ? 1 - ease(part(elapsed, T.sleepAfterMs, T.resetMs)) : 0;
  out.helmet = drive ? departure >= wake.helmetAt : onSite || (reset && !sleepy);
  out.dismount = phase === 'spray' ? ease(part(elapsed, 0, T.departureMs)) : Number(onSite);
  const suspension = drive ? beat(rolling) : reset ? beat(travel) : 0;
  out.suspension = reduced ? 0 : suspension * Math.sin(out.scroll / moving.springSpacing * TAU);
  out.lean = reduced ? 0 : suspension * Math.cos(out.scroll / moving.springSpacing * TAU) * moving.suspensionTilt;
  out.beacon = sleepy ? 0 : (1 - Math.cos(clock / T.lightCycleMs * TAU)) / 2 * (drive ? ease(part(departure, wake.helmetAt, wake.boardEnd)) : 1);
  out.sections = phase === 'ladder' ? Math.min(step.sections, elapsed / T.ladderSectionMs) : 0;
  out.catBoard = phase === 'ladder' ? ease(part(elapsed, LADDER_OUT, CAT_BOARDED)) : Number(phase === 'rainbow' || reset);
  out.catDown = phase === 'ladder' ? ease(part(elapsed, CAT_BOARDED, CAT_EXIT)) : Number(phase === 'rainbow' || reset);
  out.catExit = phase === 'ladder' ? ease(part(elapsed, CAT_EXIT, CAT_BOARDED + T.catDownMs)) : Number(phase === 'rainbow' || reset);
  out.rainbow = phase === 'rainbow' ? part(elapsed, 0, M.fireTruckRainbowGrowMs) : reset ? 1 : 0;
  out.joy = phase === 'rainbow' && !reduced ? ease(part(elapsed, 0, M.fireTruckDanceMs)) : 0;
}

export type MutablePoint = { x: number; y: number };
export type HitAnchor = MutablePoint & { visible: boolean; w: number; h: number };
export type HitMap = Readonly<Record<string, HitAnchor>>;
const LADDER = { kind: 'ladder' } as const;
const SKY = { kind: 'sky' } as const;
const GROUND = { kind: 'ground' } as const;
const ACTOR_TARGETS = [{ kind: 'cat' }, { kind: 'shiba' }, { kind: 'neighbour' }, LADDER, { kind: 'truck' }, { kind: 'house' }] as const;

/** A moving hull follows the picture; plate hulls are accepted only where the actor is in its exported pose. */
export function targetAt(at: Point, state: FireTruckSnapshot, hits: HitMap, layout?: ScreenLayout): FireTruckTarget {
  const { phase } = state.step;
  const contains = (id: string, fixed = false): boolean => {
    const box = hits[id];
    if (!box?.visible) return false;
    const polygon = fixed ? layout?.hits[id] : undefined;
    if (polygon && pointInPolygon(at, polygon)) return true;
    return Math.abs(at.x - box.x) <= Math.max(box.w, V.minTarget) / 2 && Math.abs(at.y - box.y) <= Math.max(box.h, V.minTarget) / 2;
  };
  if (phase === 'station' && contains('bell', true)) return { kind: 'bell' };
  if (phase === 'spray') {
    let nearest = Infinity;
    let slot: (typeof state.flames)[number]['slot'] | undefined;
    for (const flame of state.flames) {
      const key = `flame-${flame.slot}`;
      if (flame.hits >= 2 || !contains(key, true)) continue;
      const box = hits[key]!;
      const dx = at.x - box.x;
      const dy = at.y - box.y;
      const distance = dx * dx + dy * dy;
      if (distance < nearest) { nearest = distance; slot = flame.slot; }
    }
    if (slot !== undefined) return { kind: 'flame', slot };
  }
  for (const target of ACTOR_TARGETS) {
    if (target.kind === 'ladder' && phase !== 'spray' && phase !== 'ladder') continue;
    if (contains(target.kind, target.kind === 'house')) return target;
  }
  return at.y < HEIGHT * V.hitSkyShare ? SKY : GROUND;
}

export function jetY(start: number, end: number, rise: number, fraction: number): number {
  return mix(start, end, fraction) - V.units.quadraticPeak * rise * fraction * (1 - fraction);
}
