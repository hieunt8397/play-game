// Lính cứu hỏa show model (2026-12-23, spec-linh-cuu-hoa), pure and renderer-free.
// The scene supplies design-space hits and a clock. The same render state and cues drive 3D or sprites.
import type { Point } from '../../content/layout-types.ts';
import { isJsonOnly } from '../../core/snapshot.ts';
import { shuffled } from '../../core/rng.ts';
import { Tokens } from '../../core/tokens.ts';
import { DROP_COUNT, FALLBACK_ART, FIRE_TRUCK_LIMITS, FIRE_TRUCK_LINES, FIRE_TRUCK_SFX, FIRE_TRUCK_VOICE, FLAME_FACES, FLAME_SLOTS } from '../../content/games/fire-truck.ts';

export { FIRE_TRUCK_SFX, FIRE_TRUCK_VOICE, FLAME_FACES, FLAME_SLOTS } from '../../content/games/fire-truck.ts';
export const FIRE_TRUCK_TIMING = {
  ...FIRE_TRUCK_LIMITS,
  driveMs: Tokens.Timing.fireTruckDriveMs, fastestDriveMs: Tokens.Timing.fireTruckFastestDriveMs,
  departureMs: Tokens.Timing.fireTruckDepartureMs, driveEpsilonMs: Tokens.Timing.fireTruckDriveEpsilonMs,
  shotGapMs: Tokens.Timing.fireTruckShotGapMs, shotFlightMs: Tokens.Timing.fireTruckShotFlightMs,
  ladderSectionMs: Tokens.Timing.fireTruckLadderSectionMs, catBoardMs: Tokens.Timing.fireTruckCatBoardMs,
  catDownMs: Tokens.Timing.fireTruckCatDownMs, catPurrMs: Tokens.Timing.fireTruckCatPurrMs,
  rainbowMs: Tokens.Timing.fireTruckRainbowMs, fountainGapMs: Tokens.Timing.fireTruckFountainGapMs,
  resetMs: Tokens.Timing.fireTruckResetMs, sleepAfterMs: Tokens.Timing.fireTruckSleepAfterMs,
  idleHintMs: Tokens.Timing.fireTruckIdleHintMs, nameSpacingMs: Tokens.Timing.fireTruckNameSpacingMs,
  nameRepeatMs: Tokens.Timing.fireTruckNameRepeatMs, sirenMaxMs: Tokens.Timing.fireTruckSirenMaxMs,
  sirenFromMs: Tokens.Timing.fireTruckSirenFromMs, sirenGapMs: Tokens.Timing.fireTruckSirenGapMs,
  lightCycleMs: Tokens.Timing.fireTruckLightCycleMs,
} as const;

export type FireTruckVoiceId = keyof typeof FIRE_TRUCK_VOICE;
export type FireTruckSoundId = (typeof FIRE_TRUCK_SFX)[keyof typeof FIRE_TRUCK_SFX];

type FlameSlot = (typeof FLAME_SLOTS)[number];
export type FireTruckFlame = { readonly slot: FlameSlot; readonly face: (typeof FLAME_FACES)[number]; readonly hits: 0 | 1 | 2 };
export type FireTruckTarget = { readonly kind: 'flame'; readonly slot: FlameSlot }
  | { readonly kind: 'bell' | 'truck' | 'ladder' | 'cat' | 'shiba' | 'house' | 'neighbour' | 'sky' | 'ground' };
export type FireTruckTap = { readonly target: FireTruckTarget; readonly at: Readonly<Point> };
/** Coordinates are the exact finger positions in design space, not flame centres. */
export type FireTruckShot = FireTruckTap & { readonly launchAtMs: number };

export type FireTruckStep = { readonly phase: 'station' }
  /** First departureMs: door, helmet, board, lights. The clock is normalized to driveMs, so boosts never skip poses. */
  | { readonly phase: 'drive'; readonly elapsedMs: number; readonly boosts: number }
  /** Shots with launchAtMs <= elapsedMs are in flight; draw them at (elapsedMs - launchAtMs) / shotFlightMs. */
  | { readonly phase: 'spray'; readonly elapsedMs: number; readonly nextShotAtMs: number; readonly aim: Readonly<Point> | null; readonly shots: FireTruckShot[] }
  /** Timeline: each section, then board, descend, and purr. Sections are requested, not necessarily shown yet. */
  | { readonly phase: 'ladder'; readonly elapsedMs: number; readonly sections: number }
  | { readonly phase: 'rainbow'; readonly elapsedMs: number }
  /** Drive home until sleepAfterMs, then settle down. */
  | { readonly phase: 'reset'; readonly elapsedMs: number };

/** JSON-only Home partial. Frame consumers must treat it (and all nested parts) as read-only. */
export type FireTruckSnapshot = { readonly version: 1; readonly step: FireTruckStep; readonly flames: FireTruckFlame[] };
export type FireTruckProgress = { readonly questionIndex: 0; readonly partial: FireTruckSnapshot };

export type FireTruckCue =
  | ({ readonly type: 'tap'; readonly reaction: 'bounce' | 'ring' | 'pull-aside' | 'wiggle' | 'sprinkle' } & FireTruckTap)
  | ({ readonly type: 'fire'; readonly flightMs: number; readonly drops: number } & FireTruckShot)
  | ({ readonly type: 'land'; readonly effect: 'splash' | 'shake-off' | 'drip-off' | 'flame-hit' | 'steam' } & FireTruckShot)
  | { readonly type: 'hint'; readonly target: FireTruckTarget }
  | { readonly type: 'fountain'; readonly at: Readonly<Point> | undefined; readonly drops: number }
  | { readonly type: 'purr' };

export interface FireTruckAudio {
  readonly voiceBusy: boolean;
  say(id: FireTruckVoiceId): void;
  /** Play immediately; the siren asset must be a soft ≤800 ms toy sound, mixed no louder than voice. */
  sfx(id: FireTruckSoundId): void;
}

export interface FireTruckView {
  /** Set poses from state, including on resume. Keep breathing/dancing/tail loops alive while waiting. No shakes when reduced. */
  render(state: FireTruckSnapshot, reduced: boolean): void;
  /** Transient feedback; `fire.at` is also the nozzle's new aim point. A fountain without a point aims skyward. */
  cue(cue: FireTruckCue): void;
}

export interface FireTruckOptions {
  readonly view: FireTruckView;
  readonly audio: FireTruckAudio;
  readonly rng: () => number;
  readonly reduced: boolean;
  /** MiniGameBase.resumeAt (or null for a fresh visit). Untrusted data is validated here. */
  readonly resume?: { readonly questionIndex: number; readonly partial?: unknown } | null | undefined;
}

export interface FireTruckController {
  start(): void;
  tap(tap: FireTruckTap): void;
  update(dtMs: number): void;
  stop(): void;
  /** A detached Home snapshot; available throughout the visit, even mid-motion. */
  progress(): FireTruckProgress;
  readonly phase: FireTruckStep['phase'];
  restartIdle(): void;
}

const T = FIRE_TRUCK_TIMING;
const SFX = FIRE_TRUCK_SFX;
const SAFETY = FIRE_TRUCK_LINES.safety;
const THREE_SECTIONS = T.ladderSections * T.ladderSectionMs;
const CAT_GROUND = THREE_SECTIONS + T.catBoardMs + T.catDownMs;
const LADDER_END = CAT_GROUND + T.catPurrMs;
const TARGETS = ['bell', 'truck', 'ladder', 'cat', 'shiba', 'house', 'neighbour', 'sky', 'ground'];
const flamesLeft = (flames: FireTruckFlame[]): number => flames.filter((flame) => flame.hits < 2).length;

function newShow(rng: () => number, previous: FireTruckFlame[] = []): FireTruckSnapshot {
  const slots = shuffled(FLAME_SLOTS, rng).slice(0, FLAME_FACES.length + 1);
  if (slots.slice(0, FLAME_FACES.length).every((slot) => previous.some((flame) => flame.slot === slot))) {
    const lastActive = FLAME_FACES.length - 1;
    slots[lastActive] = slots[FLAME_FACES.length]!;
  }
  const active = slots.slice(0, FLAME_FACES.length);
  const faces = shuffled(FLAME_FACES, rng);
  // At most four slots carry over; each forbids one offset, so one of the five rotations always works.
  const offset = FLAME_FACES.find((shift) => active.every((slot, index) => !previous.some(
    (flame) => flame.slot === slot && flame.face === faces[(index + shift) % faces.length],
  )))!;
  return {
    version: 1, step: { phase: 'station' },
    flames: active.map((slot, index) => ({ slot, face: faces[(index + offset) % faces.length]!, hits: 0 })),
  };
}

const record = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const inRange = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
const isSlot = (value: unknown): value is FlameSlot => FLAME_SLOTS.some((slot) => slot === value);
const [WIDTH, HEIGHT] = FALLBACK_ART.stage;
const isPoint = (value: unknown): value is Point => record(value) && inRange(value.x, 0, WIDTH) && inRange(value.y, 0, HEIGHT);

function isSnapshot(value: unknown): value is FireTruckSnapshot {
  if (!record(value) || value.version !== 1 || !isJsonOnly(value) || !record(value.step)) return false;
  const { flames, step } = value;
  if (!Array.isArray(flames) || flames.length !== FLAME_FACES.length) return false;
  if (!flames.every((flame: unknown) => record(flame) && isSlot(flame.slot)
    && FLAME_FACES.some((face) => face === flame.face) && [0, 1, 2].some((hits) => hits === flame.hits))) return false;
  const layout = flames as FireTruckFlame[];
  if (new Set(layout.map((flame) => flame.slot)).size !== flames.length
    || new Set(layout.map((flame) => flame.face)).size !== flames.length) return false;
  const allNew = layout.every((flame) => flame.hits === 0);
  const allOut = layout.every((flame) => flame.hits === 2);
  const { elapsedMs } = step;
  switch (step.phase) {
    case 'station': return allNew;
    case 'drive': return allNew && inRange(elapsedMs, 0, T.driveMs) && elapsedMs < T.driveMs
      && inRange(step.boosts, 0, T.maxBoosts) && Number.isInteger(step.boosts);
    case 'ladder': return allOut && inRange(step.sections, 0, T.ladderSections) && Number.isInteger(step.sections)
      && inRange(elapsedMs, 0, step.sections < T.ladderSections ? step.sections * T.ladderSectionMs : LADDER_END)
      && elapsedMs < LADDER_END;
    case 'rainbow': return allOut && inRange(elapsedMs, 0, T.rainbowMs) && elapsedMs < T.rainbowMs;
    case 'reset': return allOut && inRange(elapsedMs, 0, T.resetMs) && elapsedMs < T.resetMs;
    case 'spray': {
      const { aim, shots, nextShotAtMs } = step;
      if (!inRange(elapsedMs, 0, Number.MAX_SAFE_INTEGER) || !inRange(nextShotAtMs, 0, elapsedMs + (T.queuedShots + 1) * T.shotGapMs)
        || (aim !== null && !isPoint(aim)) || !Array.isArray(shots) || (allOut && shots.length === 0)
        || shots.length > T.queuedShots + Math.ceil(T.shotFlightMs / T.shotGapMs)) return false;
      let lastLaunch = -Infinity;
      let latestFlight: Record<string, unknown> | undefined;
      let pending = 0;
      for (const shot of shots as unknown[]) {
        if (!record(shot) || !isPoint(shot.at) || !record(shot.target)
          || !inRange(shot.launchAtMs, Math.max(0, lastLaunch + T.shotGapMs), nextShotAtMs)
          || shot.launchAtMs + T.shotFlightMs <= elapsedMs) return false;
        const { kind, slot } = shot.target;
        if (kind === 'flame' ? !layout.some((flame) => flame.slot === slot) : !TARGETS.some((target) => target === kind)) return false;
        lastLaunch = shot.launchAtMs;
        if (lastLaunch > elapsedMs) pending++;
        else latestFlight = shot;
      }
      return pending <= T.queuedShots && (shots.length === 0 ? nextShotAtMs <= elapsedMs : lastLaunch + T.shotGapMs === nextShotAtMs
        && latestFlight !== undefined && isPoint(latestFlight.at) && isPoint(aim) && aim.x === latestFlight.at.x && aim.y === latestFlight.at.y);
    }
    default: return false;
  }
}

export function createFireTruckController({ audio, view, rng, reduced, resume }: FireTruckOptions): FireTruckController {
  const partial = resume?.partial;
  let state = resume?.questionIndex === 0 && isSnapshot(partial) ? structuredClone(partial) : newShow(rng);
  let running = false;
  let clockMs = 0;
  let idleMs = 0;
  let hints = 0;
  let safetySpoken = false;
  let safetyPending = false;
  let pendingHint: FireTruckVoiceId | undefined;
  let pendingName: FireTruckVoiceId | undefined;
  let nameAfterMs = 0;
  let sirenAtMs = 0;
  const lastNamed = new Map<FireTruckVoiceId, number>();

  const render = (): void => view.render(state, reduced);
  const setStep = (step: FireTruckStep): void => { state = { ...state, step }; };
  const drops = reduced ? DROP_COUNT.reduced : DROP_COUNT.normal;
  const ladderLimit = (step: Extract<FireTruckStep, { phase: 'ladder' }>): number =>
    step.sections < T.ladderSections ? step.sections * T.ladderSectionMs : LADDER_END;

  function speak(): void {
    if (audio.voiceBusy) return;
    if (safetyPending) {
      safetyPending = false;
      safetySpoken = true;
      audio.say(SAFETY);
    } else if (pendingHint && pendingName !== FIRE_TRUCK_LINES.counts[0]) {
      const line = pendingHint;
      pendingHint = undefined;
      audio.say(line);
    } else if (pendingName && clockMs >= nameAfterMs) {
      const line = pendingName;
      pendingName = undefined;
      lastNamed.set(line, clockMs);
      audio.say(line);
    } else return;
    nameAfterMs = clockMs + T.nameSpacingMs;
  }

  /** The truck keeps calling "í o" on its way out; a tap restarts the beat instead of doubling it. */
  function siren(): void {
    const { step } = state;
    if (step.phase !== 'drive' || step.elapsedMs < T.sirenFromMs || clockMs < sirenAtMs) return;
    sirenAtMs = clockMs + T.sirenGapMs;
    audio.sfx(SFX.siren);
  }

  function name(line: FireTruckVoiceId): void {
    if (pendingName === FIRE_TRUCK_LINES.counts[0]) return;
    if (clockMs - (lastNamed.get(line) ?? -Infinity) >= T.nameRepeatMs) pendingName = line;
  }

  function resetIdle(): void {
    idleMs = 0;
    hints = 0;
    pendingHint = undefined;
  }

  function fountain(at?: Readonly<Point>): void {
    view.cue({ type: 'fountain', at, drops });
    audio.sfx(SFX.fountain);
  }

  function enter(step: FireTruckStep): void {
    setStep(step);
    resetIdle();
    // The last flame's line may still wait for a quiet voice when the rescue begins.
    if (pendingName !== FIRE_TRUCK_LINES.counts[0]) pendingName = undefined;
    render();
    switch (step.phase) {
      case 'spray':
        safetyPending = !safetySpoken;
        name(FIRE_TRUCK_LINES.counts[FLAME_FACES.length]!);
        break;
      case 'rainbow':
        name(FIRE_TRUCK_LINES.rainbow);
        fountain();
        break;
    }
    speak();
  }

  function launch(shot: FireTruckShot): void {
    view.cue({ type: 'fire', ...shot, flightMs: T.shotFlightMs, drops });
  }

  function land(shot: FireTruckShot): void {
    const { target } = shot;
    let effect: Extract<FireTruckCue, { type: 'land' }>['effect'] = 'splash';
    if (target.kind === 'flame') {
      const flame = state.flames.find((item) => item.slot === target.slot);
      if (flame && flame.hits < 2) {
        const hits = flame.hits === 0 ? 1 : 2;
        state = { ...state, flames: state.flames.map((item) => item === flame ? { ...flame, hits } : item) };
        effect = hits === 2 ? 'steam' : 'flame-hit';
        if (effect === 'steam') {
          audio.sfx(SFX.sneeze);
          name(FIRE_TRUCK_LINES.counts[flamesLeft(state.flames)]!);
        }
      }
    } else if (target.kind === 'shiba' || target.kind === 'cat' || target.kind === 'neighbour') {
      effect = reduced ? 'drip-off' : 'shake-off';
    }
    render();
    view.cue({ type: 'land', ...shot, effect });
  }

  function queue(tap: FireTruckTap, step: Extract<FireTruckStep, { phase: 'spray' }>): void {
    const launchAtMs = Math.max(step.elapsedMs, step.nextShotAtMs);
    const immediate = launchAtMs === step.elapsedMs;
    const shot = { ...tap, launchAtMs };
    setStep({ ...step, aim: immediate ? shot.at : step.aim, nextShotAtMs: launchAtMs + T.shotGapMs, shots: [...step.shots, shot] });
    render();
    if (immediate) launch(shot);
  }

  function tap({ at, target }: FireTruckTap): void {
    if (!running) return;
    resetIdle();
    const input = { at: { ...at }, target: { ...target } };
    const step = state.step;
    let reaction: Extract<FireTruckCue, { type: 'tap' }>['reaction'] = 'bounce';
    let sound: FireTruckSoundId = SFX.tap;
    let takeShot = false;
    if (step.phase === 'station' && target.kind === 'bell') {
      reaction = 'ring';
      sound = SFX.bell;
    } else if (step.phase === 'drive' && target.kind === 'truck') {
      reaction = 'pull-aside';
      sound = SFX.siren;
      sirenAtMs = clockMs + T.sirenGapMs;
    } else if (step.phase === 'spray') {
      takeShot = flamesLeft(state.flames) > 0 && step.shots.filter((shot) => shot.launchAtMs > step.elapsedMs).length < T.queuedShots;
      reaction = target.kind === 'ladder' && !reduced ? 'wiggle' : takeShot ? 'bounce' : 'sprinkle';
      sound = target.kind === 'ladder' ? SFX.rattle : SFX.water;
    } else if (step.phase === 'ladder' && target.kind === 'ladder') {
      reaction = reduced ? 'bounce' : 'wiggle';
      sound = SFX.rattle;
    }
    view.cue({ type: 'tap', ...input, reaction });
    if (step.phase !== 'rainbow') audio.sfx(sound);

    switch (step.phase) {
      case 'station':
        if (target.kind === 'bell') {
          enter({ phase: 'drive', elapsedMs: 0, boosts: 0 });
          name(FIRE_TRUCK_LINES.bell);
        } else if (target.kind === 'truck') name(FIRE_TRUCK_LINES.truck);
        break;
      case 'drive':
        if (target.kind === 'truck') {
          setStep({ ...step, boosts: Math.min(T.maxBoosts, step.boosts + 1) });
          render();
          name(FIRE_TRUCK_LINES.truck);
        }
        break;
      case 'spray':
        if (takeShot) queue(input, step);
        if (!pendingName || !FIRE_TRUCK_LINES.counts.some((line) => line === pendingName)) name(FIRE_TRUCK_LINES.hose);
        break;
      case 'ladder':
        if (step.sections < T.ladderSections) {
          setStep({ ...step, sections: step.sections + 1 });
          render();
          name(FIRE_TRUCK_LINES.ladder);
        }
        break;
      case 'rainbow': fountain(input.at); break;
    }
    speak();
  }

  function waitingTarget(): FireTruckTarget | undefined {
    const step = state.step;
    switch (step.phase) {
      case 'station': return { kind: 'bell' };
      case 'spray': {
        const flame = state.flames.find((item) => item.hits < 2);
        return flame && { kind: 'flame', slot: flame.slot };
      }
      case 'ladder':
        return step.sections < T.ladderSections && step.elapsedMs === ladderLimit(step) ? { kind: 'ladder' } : undefined;
      default: return undefined;
    }
  }

  function hint(target: FireTruckTarget): void {
    hints++;
    idleMs = 0;
    view.cue({ type: 'hint', target });
    pendingHint = target.kind === 'bell' ? FIRE_TRUCK_LINES.bellHint
      : target.kind === 'ladder' ? FIRE_TRUCK_LINES.ladderHint : FIRE_TRUCK_LINES.sprayHint;
  }

  function nextMove(step: FireTruckStep): { atMs: number; rate: number } {
    let atMs = Infinity;
    let rate = 1;
    switch (step.phase) {
      case 'drive':
        atMs = T.driveMs;
        rate += (T.driveMs / T.fastestDriveMs - 1) * (step.boosts / T.maxBoosts);
        break;
      case 'spray':
        for (const shot of step.shots) {
          atMs = Math.min(atMs, shot.launchAtMs > step.elapsedMs ? shot.launchAtMs : shot.launchAtMs + T.shotFlightMs);
        }
        break;
      case 'ladder': {
        const limit = ladderLimit(step);
        if (step.elapsedMs < limit) atMs = step.elapsedMs < CAT_GROUND ? Math.min(limit, CAT_GROUND) : limit;
        else rate = 0;
        break;
      }
      case 'rainbow': atMs = Math.min(T.rainbowMs, (Math.floor(step.elapsedMs / T.fountainGapMs) + 1) * T.fountainGapMs); break;
      case 'reset': atMs = T.resetMs; break;
    }
    return { atMs, rate };
  }

  function arrive(step: FireTruckStep): void {
    switch (step.phase) {
      case 'drive': enter({ phase: 'spray', elapsedMs: 0, nextShotAtMs: 0, aim: null, shots: [] }); break;
      case 'spray': {
        const flying = step.shots.find((shot) => shot.launchAtMs === step.elapsedMs);
        const landed = step.shots.find((shot) => shot.launchAtMs + T.shotFlightMs === step.elapsedMs);
        setStep({ ...step, aim: flying?.at ?? step.aim, shots: landed ? step.shots.filter((shot) => shot !== landed) : step.shots });
        if (landed) land(landed);
        if (flying) {
          render();
          launch(flying);
        }
        // Finish admitted shots, but do not let new taps delay the rescue once the house is clear.
        if (flamesLeft(state.flames) === 0 && step.shots.every((shot) => shot === landed)) {
          speak();
          enter({ phase: 'ladder', elapsedMs: 0, sections: 0 });
        }
        break;
      }
      case 'ladder':
        if (step.elapsedMs === CAT_GROUND) {
          render();
          audio.sfx(SFX.purr);
          view.cue({ type: 'purr' });
        } else if (step.elapsedMs === LADDER_END) enter({ phase: 'rainbow', elapsedMs: 0 });
        break;
      case 'rainbow':
        if (step.elapsedMs === T.rainbowMs) enter({ phase: 'reset', elapsedMs: 0 });
        else {
          render();
          fountain();
        }
        break;
      case 'reset':
        state = newShow(rng, state.flames);
        enter(state.step);
        break;
    }
  }

  function update(dtMs: number): void {
    if (!running || !Number.isFinite(dtMs) || dtMs <= 0) return;
    let remaining = dtMs;
    speak();
    while (remaining > 0) {
      const step = state.step;
      const beforeMs = 'elapsedMs' in step ? step.elapsedMs : 0;
      const { atMs, rate } = nextMove(step);
      const toMove = (atMs - beforeMs) / (rate || 1);
      const target = hints < T.hintMax ? waitingTarget() : undefined;
      const toHint = target ? T.idleHintMs - idleMs : Infinity;
      const toName = pendingName && !audio.voiceBusy && clockMs < nameAfterMs ? nameAfterMs - clockMs : Infinity;
      const delta = Math.min(remaining, toMove, toHint, toName);
      const reachedMove = delta === toMove || (step.phase === 'drive' && toMove - delta <= T.driveEpsilonMs);
      remaining -= delta;
      clockMs += delta;
      if (target) idleMs += delta;
      if ('elapsedMs' in step && rate > 0 && delta > 0) {
        const elapsedMs = reachedMove ? atMs : beforeMs + delta * rate;
        setStep({ ...step, elapsedMs });
      }
      if (reachedMove) arrive(state.step);
      if (target && delta === toHint) {
        const stillWaiting = waitingTarget();
        if (stillWaiting) hint(stillWaiting);
      }
      siren();
      speak();
    }
    render();
  }

  return {
    start() {
      if (running) return;
      running = true;
      render();
      const { phase } = state.step;
      if (phase !== 'station' && phase !== 'drive' && !safetySpoken) {
        safetyPending = true;
        speak();
      }
    },
    tap, update, restartIdle: resetIdle,
    stop() { running = false; },
    progress: () => ({ questionIndex: 0, partial: structuredClone(state) }),
    get phase() { return state.step.phase; },
  };
}
