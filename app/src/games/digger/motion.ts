import { DIGGER_CUES, DIGGER_MACHINES, DIGGER_VIS as V } from '../../content/games/digger';
import type { Placement, Vec3 } from '../../core/toy-stage';
import type { DiggerMove, DiggerSite } from './model';

export const unit = (value: number): number => Math.max(0, Math.min(1, value));
export const mix = (from: number, to: number, t: number): number => from + (to - from) * t;
export const range = (t: number, from: number, to: number): number => unit((t - from) / (to - from));
export const ease = (t: number): number => t * t * (V.math.cubic - 2 * t);
export const eased = (t: number, from: number, to: number): number => ease(range(t, from, to));
export const pulse = (t: number): number => Math.sin(Math.PI * unit(t));
export const angle = (from: number, to: number, t: number): number => from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * t;
const flat: Vec3 = [0, 0, 0];

export function place(out: Placement, from: Placement, to = from, t = 0): void {
  if (t === 1) { Object.assign(out, to); return; }
  if (t === 0) { Object.assign(out, from); return; }
  out.x = mix(from.x, to.x, t);
  out.y = mix(from.y, to.y, t);
  out.z = mix(from.z, to.z, t);
  out.yaw = angle(from.yaw, to.yaw, t);
  out.scale = mix(from.scale, to.scale, t);
}

/** A resolved pose key: the same timeline runs in 3D, in sprites and on resume. */
export interface PoseMix { from: string; to: string; t: number }
export interface JointPose { rotate?: Partial<Record<'x' | 'y' | 'z', number>>; move?: Vec3; scale?: number | Vec3; show?: boolean }
export type Poses = Readonly<Record<string, Readonly<Record<string, JointPose>>>>;

export const jointAngle = (a: JointPose | undefined, b: JointPose | undefined, axis: 'x' | 'y' | 'z', t: number): number =>
  angle(a?.rotate?.[axis] ?? 0, b?.rotate?.[axis] ?? 0, t);
export function jointMove(out: [number, number, number], a: JointPose | undefined, b: JointPose | undefined, t: number): void {
  const from = a?.move ?? flat;
  const to = b?.move ?? flat;
  for (let index = 0; index < out.length; index++) out[index] = mix(from[index]!, to[index]!, t);
}

const setPose = (out: PoseMix, from: string, to = from, t = 0): void => { out.from = from; out.to = to; out.t = t; };
const cross = (out: PoseMix, from: string, to: string, t: number, start: number, end: number): void => {
  setPose(out, from, to, eased(t, start, end));
};

export const actorIds = [...DIGGER_MACHINES, 'pile', 'hole', 'span_1', 'span_2', 'span_3', 'shiba', 'bone', 'shell', 'duck'] as const;
export type ActorId = (typeof actorIds)[number];
export const spanIds = ['span_1', 'span_2', 'span_3'] as const;
const stacks = ['span_stack_1', 'span_stack_2', 'span_stack_3'] as const;
const laid = ['span_laid_1', 'span_laid_2', 'span_laid_3'] as const;
const pickPoses = ['crane.over_stack_1', 'crane.over_stack_2', 'crane.over_stack_3'] as const;
const liftPoses = ['crane.lifted_1', 'crane.lifted_2', 'crane.lifted_3'] as const;
const overPoses = ['crane.over_gap_1', 'crane.over_gap_2', 'crane.over_gap_3'] as const;
const lowerPoses = ['crane.lowered_1', 'crane.lowered_2', 'crane.lowered_3'] as const;
const ARM = { rest: 'excavator.rest', reach: 'excavator.reach_in', curl: 'excavator.scooped', lift: 'excavator.lifted', over: 'excavator.swung_over_truck', open: 'excavator.bucket_opened', convoy: 'excavator.convoy' } as const;
const CRANE = { rest: 'crane.rest', convoy: 'crane.convoy' } as const;
export const convoyIds = DIGGER_MACHINES.map((machine) => ({ start: `convoy_${machine}_start`, bridge: `convoy_${machine}_bridge`, end: `convoy_${machine}_end` }));

type Turn = readonly [number, number, number, number, number, number];
const bezier = (start: number, first: number, second: number, end: number, share: number): number => {
  const lead = mix(start, first, share);
  const middle = mix(first, second, share);
  const trail = mix(second, end, share);
  return mix(mix(lead, middle, share), mix(middle, trail, share), share);
};
const tangent = (start: number, first: number, second: number, end: number, share: number): number =>
  mix(mix(first - start, second - first, share), mix(second - first, end - second, share), share);

function path(origin: Placement, turns: readonly Turn[]) {
  let distance = 0;
  let lastX = origin.x, lastY = origin.y;
  const samples = V.convoy.routeSampleCount;
  const legs = turns.map(([ax, ay, bx, by, x, y]) => {
    const fromX = lastX, fromY = lastY;
    const marks = [distance];
    const atX = (share: number) => bezier(fromX, ax, bx, x, share);
    const atY = (share: number) => bezier(fromY, ay, by, y, share);
    const yawAt = (share: number) => Math.atan2(tangent(fromX, ax, bx, x, share), -tangent(fromY, ay, by, y, share));
    for (let sample = 1; sample <= samples; sample++) {
      const nextX = atX(sample / samples), nextY = atY(sample / samples);
      distance += Math.hypot(nextX - lastX, nextY - lastY);
      marks.push(distance);
      lastX = nextX; lastY = nextY;
    }
    return { marks, atX, atY, yawAt };
  });
  return {
    distance, x: lastX, y: lastY,
    drive(out: Placement, share: number): void {
      const travelled = distance * share;
      let leg = legs[0]!;
      for (const next of legs) {
        leg = next;
        if (travelled <= leg.marks[samples]!) break;
      }
      let low = 0, high: number = samples;
      while (high - low > 1) {
        const middle = (low + high) >>> 1;
        if (leg.marks[middle]! < travelled) low = middle;
        else high = middle;
      }
      const along = (low + range(travelled, leg.marks[low]!, leg.marks[high]!)) / samples;
      out.x = leg.atX(along); out.y = leg.atY(along);
      out.yaw = angle(origin.yaw, leg.yawAt(along), eased(share, 0, V.convoy.turnIn));
    },
  };
}

export interface Choreography {
  readonly at: Record<ActorId, Placement>;
  readonly arm: PoseMix;
  readonly crane: PoseMix;
  readonly wheel: Record<(typeof DIGGER_MACHINES)[number], number>;
  readonly visible: Record<ActorId, boolean>;
  bed: number;
  bedLoad: number;
  bedSlide: number;
  spring: number;
  bucketLoad: number;
  bucketShake: number;
  hole: number;
  road: number;
  /** During a pass the reveal edge is the point on the ground directly below the roller drum. */
  roadAtDrum: boolean;
  carried: (typeof spanIds)[number] | null;
  slingT: number;
  slingSwing: number;
  working: boolean;
}

const empty = (scale = 1): Placement => ({ x: 0, y: 0, z: 0, yaw: 0, scale });
export type Places = Readonly<Record<string, Placement>>;
export function createMotion(places: Places, deck?: { left: number; right: number; z: number }) {
  const home = Object.fromEntries(actorIds.map((id) => [id, places[id] ?? empty()])) as Record<ActorId, Placement>;
  const at = Object.fromEntries(actorIds.map((id) => [id, empty()])) as Choreography['at'];
  const visible = Object.fromEntries(actorIds.map((id) => [id, true])) as Choreography['visible'];
  const arm = { from: '', to: '', t: 0 };
  const crane = { from: '', to: '', t: 0 };
  const wheel = { excavator: 0, truck: 0, roller: 0, crane: 0 };
  const frame: Choreography = { at, visible, arm, crane, wheel, bed: 0, bedLoad: 0, bedSlide: 0, spring: 0, bucketLoad: 0, bucketShake: 0,
    hole: 0, road: 0, roadAtDrum: false, carried: null, slingT: 0, slingSwing: 0, working: false };
  const where = (id: string, or: Placement): Placement => places[id] ?? or;
  const travel = (id: (typeof DIGGER_MACHINES)[number], from: Placement, to: Placement, share: number): void => {
    place(at[id], from, to, share);
    const distance = Math.hypot(to.x - from.x, to.y - from.y);
    wheel[id] = distance * share / (id === 'roller' ? V.roll.drumRadius : V.rest.wheelRadius);
  };
  const dumpFrom = where('truck_loading', home.truck);
  const dumpAt = where('truck_dump', home.truck);
  const truckAway = path(dumpAt, V.dump.truckAway);
  const dumpPark = { ...where('truck_parked', dumpFrom) };
  truckAway.drive(dumpPark, 1);
  const excavatorAway = path(home.excavator, V.dump.excavatorAway);
  const excavatorGone = { ...home.excavator };
  excavatorAway.drive(excavatorGone, 1);
  const rollFrom = where('roller_start', home.roller);
  const rollEnd = where('roller_end', home.roller);
  const rollPark = where('roller_parked', home.roller);
  const craneWorking = where('crane_working', home.crane);
  const shibaConvoy = where('shiba_convoy', home.shiba);
  const rollSegments = Array.from({ length: V.rest.full + 1 }, (_, index) => {
    const at = empty();
    place(at, rollFrom, rollEnd, index / V.rest.full);
    return at;
  });
  const stack = stacks.map((key, index) => where(key, home[spanIds[index]!])).reverse();
  const finished = laid.map((key, index) => where(key, home[spanIds[index]!]));
  const routes = convoyIds.map((keys, index) => {
    const id = DIGGER_MACHINES[index]!;
    const rest = id === 'excavator' ? excavatorGone : id === 'truck' ? dumpPark : id === 'roller' ? rollEnd : id === 'crane' ? craneWorking : home[id];
    const { start, end, paths } = V.lineup[id];
    const lineup = path(rest, paths);
    const homecoming = id === 'truck' ? dumpFrom : id === 'roller' ? rollPark : home[id];
    const entrance = { ...homecoming, x: homecoming.x + (id === 'crane' ? V.reset.actorSlide : -V.reset.actorSlide), y: V.reset.incomingY[id], yaw: (id === 'crane' ? -1 : 1) * Math.PI / 2 };
    const control = V.reset.control;
    const returning = path(entrance, id === 'truck' ? [...V.reset.truckTurns, [...V.reset.truckTurnOut,
      homecoming.x - Math.sin(homecoming.yaw), homecoming.y + Math.cos(homecoming.yaw), homecoming.x, homecoming.y]] :
      [[entrance.x + Math.sin(entrance.yaw) * control, entrance.y,
        homecoming.x - Math.sin(homecoming.yaw) * control, homecoming.y + Math.cos(homecoming.yaw) * control, homecoming.x, homecoming.y]]);
    return { rest, lineup, returning, start, end, scale: where(keys.start, rest).scale, homecoming };
  });

  function sample(site: DiggerSite, move: DiggerMove | undefined, surpriseScoop = 0): Choreography {
    const t = move?.progress ?? 0;
    const name = move?.name;
    const number = move?.number ?? 1;
    const reduced = site.reduced;
    for (const id of actorIds) { place(at[id], home[id]); visible[id] = true; }
    wheel.excavator = wheel.truck = wheel.roller = wheel.crane = 0;
    place(at.truck, site.dumped ? dumpPark : dumpFrom);
    if (site.dumped) place(at.excavator, excavatorGone);
    place(at.roller, site.passes === 0 ? rollPark : rollSegments[site.passes]!);
    if (site.spans > 0) place(at.crane, craneWorking);
    setPose(arm, site.dumped && name !== 'reset' ? ARM.convoy : ARM.rest);
    setPose(crane, CRANE.rest);
    frame.bed = frame.bedSlide = frame.spring = frame.bucketLoad = frame.bucketShake = frame.slingT = frame.slingSwing = 0;
    frame.bedLoad = site.dumped ? 0 : site.scoops;
    frame.hole = site.dumped ? 1 : 0;
    frame.road = site.passes === V.rest.full ? 1 : 0;
    frame.roadAtDrum = false;
    frame.carried = null;
    frame.working = name !== undefined;
    at.pile.scale *= V.fallback.pileScale[site.scoops]!;
    for (let index = 0; index < spanIds.length; index++) {
      place(at[spanIds[index]!], index < site.spans ? finished[index]! : stack[index]!);
    }
    for (const id of ['bone', 'shell', 'duck'] as const) visible[id] = site.revealedSurprise === id && site.step === 'dig';
    if (site.revealedSurprise && move?.name === 'scoop' && t >= DIGGER_CUES.reveal) {
      const id = site.revealedSurprise;
      const pop = range(t, DIGGER_CUES.reveal, DIGGER_CUES.reveal + V.surprise.flight);
      // Only fly out on the scoop that revealed it; subsequent scoops leave it on display.
      if (visible[id] && move.number === surpriseScoop) {
        place(at[id], home.pile, home[id], ease(pop));
        at[id].z += reduced ? 0 : pulse(pop) * V.surprise.jump;
        at[id].scale = home[id].scale * (mix(V.surprise.fromScale, 1, ease(pop)) + (reduced ? 0 : pulse(pop) * V.surprise.overshoot));
      }
    }

    switch (name) {
      case 'scoop': {
        const { dip, curl, lift, swing, open, settle, shake, shakes } = V.scoop;
        if (t < dip) cross(arm, ARM.rest, ARM.reach, t, 0, dip);
        else if (t < curl) cross(arm, ARM.reach, ARM.curl, t, dip, curl);
        else if (t < lift) cross(arm, ARM.curl, ARM.lift, t, curl, lift);
        else if (t < swing) cross(arm, ARM.lift, ARM.over, t, lift, swing);
        else if (t < open) cross(arm, ARM.over, ARM.open, t, swing, DIGGER_CUES.drop);
        else if (t < settle) cross(arm, ARM.open, ARM.over, t, open, settle);
        else cross(arm, ARM.over, ARM.rest, t, settle, 1);
        const poured = eased(t, DIGGER_CUES.drop, open);
        frame.bedLoad += eased(t, V.scoop.land, settle);
        if (!reduced) frame.spring = -V.scoop.spring * pulse(range(t, V.scoop.land, V.scoop.dipEnd));
        at.pile.scale = home.pile.scale * mix(V.fallback.pileScale[site.scoops]!, V.fallback.pileScale[number]!, eased(t, dip, lift));
        frame.bucketLoad = eased(t, dip, curl) * (1 - poured);
        if (!reduced && t > swing && t < open) {
          const share = range(t, swing, open);
          frame.bucketShake = pulse(share) * Math.sin(Math.PI * 2 * shakes * share) * shake;
        }
        break;
      }
      case 'dump': {
        const { pull, tip, empty, down, fold, gone } = V.dump;
        if (t < pull) travel('truck', dumpFrom, dumpAt, eased(t, 0, pull));
        else if (t < down) travel('truck', dumpFrom, dumpAt, 1);
        else {
          const share = eased(t, down, 1);
          place(at.truck, dumpAt, dumpPark, share);
          truckAway.drive(at.truck, share);
          wheel.truck = (Math.hypot(dumpAt.x - dumpFrom.x, dumpAt.y - dumpFrom.y) + truckAway.distance * share) / V.rest.wheelRadius;
        }
        cross(arm, ARM.rest, ARM.convoy, t, 0, fold);
        excavatorAway.drive(at.excavator, eased(t, 0, gone));
        wheel.excavator = excavatorAway.distance * eased(t, 0, gone) / V.rest.wheelRadius;
        frame.bed = eased(t, pull, tip) * (1 - eased(t, empty, down));
        frame.hole = eased(t, V.dump.fillStart, empty);
        const drain = range(t, DIGGER_CUES.dumpDrop, empty);
        frame.bedLoad *= 1 - drain;
        frame.bedSlide = V.dump.loadSlide * eased(t, V.dump.slide, empty);
        if (!reduced) frame.spring = V.dump.spring * pulse(range(t, empty, V.dump.springEnd));
        break;
      }
      case 'roll': {
        const { end } = V.roll;
        const go = number === 1 ? V.roll.firstApproach : V.roll.go;
        const from = rollSegments[number - 1]!;
        const to = rollSegments[number]!;
        if (number === 1 && t < go) travel('roller', rollPark, from, eased(t, 0, go));
        else travel('roller', from, to, eased(t, go, end));
        frame.roadAtDrum = t >= go && t < end;
        frame.road = (t >= end ? number : site.passes) / V.rest.full;
        if (number === V.rest.full) frame.hole *= 1 - eased(t, go, end - V.roll.fillFlatten);
        break;
      }
      case 'span': {
        const { pick, lift, swing, sway, cycles } = V.span;
        const index = number - 1;
        const top = spanIds.length - number;
        const id = spanIds[index]!;
        const clack = DIGGER_CUES.clack;
        if (site.spans === 0) travel('crane', home.crane, craneWorking, eased(t, 0, pick));
        if (t < pick) cross(crane, CRANE.rest, pickPoses[top]!, t, 0, pick);
        else if (t < lift) cross(crane, pickPoses[top]!, liftPoses[top]!, t, pick, lift);
        else if (t < swing) cross(crane, liftPoses[top]!, overPoses[index]!, t, lift, swing);
        else if (t < clack) cross(crane, overPoses[index]!, lowerPoses[index]!, t, swing, clack);
        else cross(crane, lowerPoses[index]!, CRANE.rest, t, clack, 1);
        const slide = eased(t, pick, clack);
        place(at[id], stack[index]!, finished[index]!, slide);
        if (t >= pick && t < clack) {
          const share = range(t, pick, clack);
          frame.carried = id;
          frame.slingT = share;
          frame.slingSwing = reduced ? 0 : pulse(share) * Math.sin(Math.PI * 2 * cycles * share) * sway;
          at[id].z += pulse(share);
        }
        break;
      }
      case 'convoy': {
        const { gather, end, bridgeRamp } = V.convoy;
        const approach = eased(t, 0, gather);
        const crossed = V.convoy.distance * eased(t, gather, end);
        cross(crane, CRANE.rest, CRANE.convoy, t, 0, gather);
        place(at.shiba, home.shiba, shibaConvoy, approach);
        for (let index = 0; index < DIGGER_MACHINES.length; index++) {
          const id = DIGGER_MACHINES[index]!;
          const { lineup, rest, scale, start, end: joined } = routes[index]!;
          const share = eased(range(t, 0, gather), start, joined);
          place(at[id], rest);
          if (t < gather) lineup.drive(at[id], share);
          else {
            const merge = V.lineup.merge[id];
            const merging = range(crossed, 0, merge);
            at[id].x = lineup.x + crossed;
            at[id].y = mix(lineup.y, V.convoy.laneY, ease(merging));
            at[id].yaw = Math.atan2(1, -(V.convoy.laneY - lineup.y) * merging * (1 - merging) * (2 * V.math.cubic) / merge);
          }
          at[id].scale = mix(rest.scale, scale, share);
          wheel[id] = (lineup.distance * share + crossed) / (id === 'roller' ? V.roll.drumRadius : V.rest.wheelRadius);
          if (deck) {
            const onDeck = eased(at[id].x, deck.left - bridgeRamp, deck.left + bridgeRamp) * (1 - eased(at[id].x, deck.right - bridgeRamp, deck.right + bridgeRamp))
              * (1 - eased(Math.abs(at[id].y - V.convoy.laneY), 0, V.convoy.deckLane));
            at[id].z = mix(at[id].z, deck.z, onDeck);
          }
        }
        break;
      }
      case 'reset': {
        const { climb, popEnd, pop, first, stagger, exitTail } = V.reset;
        const shift = eased(t, 0, climb);
        const returnShare = eased(t, climb, 1);
        place(at.shiba, shibaConvoy, home.shiba, ease(t));
        for (let index = 0; index < DIGGER_MACHINES.length; index++) {
          const id = DIGGER_MACHINES[index]!;
          const route = routes[index]!;
          const enter = eased(t, first + index * stagger, 1);
          place(at[id], route.homecoming);
          route.returning.drive(at[id], enter);
          wheel[id] = route.returning.distance * enter / (id === 'roller' ? V.roll.drumRadius : V.rest.wheelRadius);
          visible[id] = enter > 0;
          if (id === 'crane' && t < first) {
            const exit = eased(t, 0, first);
            place(at[id], route.rest);
            at[id].x = route.lineup.x + V.convoy.distance + exit * exitTail;
            at[id].y = V.convoy.laneY;
            at[id].yaw = Math.PI / 2;
            at[id].scale = route.scale;
            wheel[id] = (route.lineup.distance + V.convoy.distance + exit * exitTail) / V.rest.wheelRadius;
            visible[id] = true;
          }
        }
        place(at.pile, home.pile);
        const growth = eased(t, 0, popEnd);
        at.pile.scale *= growth + (reduced ? 0 : pop * pulse(growth) * growth);
        frame.road = 1 - shift;
        frame.hole = 1 - shift;
        for (let index = 0; index < spanIds.length; index++) {
          const id = spanIds[index]!;
          place(at[id], t < climb ? finished[index]! : stack[index]!);
          at[id].scale *= t < climb ? 1 - shift : returnShare;
        }
        break;
      }
    }
    if (site.step === 'roll' && name !== 'roll') frame.road = site.passes / V.rest.full;
    visible.pile = at.pile.scale > 0;
    visible.hole = frame.hole > 0 && site.passes < V.rest.full;
    at.hole.z += frame.hole * V.dump.fillRise;
    return frame;
  }
  return { sample };
}
