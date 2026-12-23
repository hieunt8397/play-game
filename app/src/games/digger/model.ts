// Construction site show (2026-12-23, spec-may-xuc), pure and renderer-free. The scene owns the clock,
// animation poses and audio playback. This model owns dig → dump → roll → bridge → convoy → reset.
import { randInt } from '../../core/rng.ts';
import { Tokens } from '../../core/tokens.ts';
import { DIGGER_LINES, DIGGER_MOVE_MS, DIGGER_CUES, DIGGER_CLUMPS as CLUMPS, DIGGER_HINT_MAX, DIGGER_COUNTS as COUNTS, DIGGER_PROMPTS, DIGGER_NAMES, DIGGER_SFX } from '../../content/games/digger.ts';

export { DIGGER_LINES, DIGGER_MOVE_MS, DIGGER_CUES } from '../../content/games/digger.ts';
const PACING = { glowMs: Tokens.Timing.diggerGlowMs, hintMs: Tokens.Timing.diggerHintMs, nameGapMs: Tokens.Timing.diggerNameGapMs, hintMax: DIGGER_HINT_MAX } as const;

export type DiggerLine = keyof typeof DIGGER_LINES;
export type DiggerSound = (typeof DIGGER_SFX)[keyof typeof DIGGER_SFX];
export type DiggerMachine = 'excavator' | 'truck' | 'roller' | 'crane';
export type DiggerTarget = DiggerMachine | 'pile' | 'shiba' | 'river' | 'ground';
export type DiggerStep = 'dig' | 'dump' | 'roll' | 'bridge' | 'convoy' | 'reset';
export type DiggerMoveName = keyof typeof DIGGER_MOVE_MS;
export type DiggerSurprise = 'bone' | 'shell' | 'duck';
export type DiggerReaction = 'puff' | 'wiggle' | 'nod' | 'honk' | 'wave' | 'ripple';

export interface DiggerMove {
  readonly name: DiggerMoveName;
  /** The scoop, roll pass or span number (1–3); 1 for other moves. */
  readonly number: number;
  /** Nominal duration, not a new playback clock: pose the animation at `progress` on every call. */
  readonly durationMs: number;
  readonly progress: number;
  readonly speed: 1 | 2;
}

export interface DiggerSite {
  readonly step: DiggerStep;
  readonly scoops: number;
  readonly dumped: boolean;
  readonly passes: number;
  readonly spans: number;
  readonly revealedSurprise: DiggerSurprise | null;
  /** Highlight the next actionable machine, even if its tap would be buffered; null when the buffer is full. */
  readonly nextTarget: DiggerMachine | null;
  readonly queued: number;
  readonly reduced: boolean;
}

export interface DiggerAudio {
  /** Soft, pooled one-shots (≤ 0.8 s); `at` is their source, if applicable. */
  sfx(id: DiggerSound, at?: DiggerTarget): void;
  say(id: DiggerLine): void;
  /** Register the Speaker prompt without playing it. */
  setPrompt(id: DiggerLine): void;
  /** True from the moment a line (including Speaker playback) starts until it ends. */
  readonly voiceBusy: boolean;
}

export interface DiggerView {
  /** Rebuild committed dirt/road/bridge and highlight state. Also called before the first (possibly resumed) pose. */
  site(state: DiggerSite): void;
  /** Drives joint poses, the crossing and Shiba's convoy wave. The outgoing pose at 1 precedes commitment. */
  move(move: DiggerMove): void;
  /** Instant overlay; never replace the pose clock. Use `nod`, not a shake, in reduced motion. */
  react(target: DiggerTarget, reaction: DiggerReaction): void;
  hint(target: DiggerMachine, kind: 'glow' | 'bounce'): void;
  /** One-shot from the bucket into the truck or the truck bed into the road. Pose has already reached the drop. */
  dirt(from: 'excavator' | 'truck', clumps: number): void;
}

/** JSON-only `SnapshotPartials.digger`; `built` counts finished moves in the fixed ten-action sequence. */
export type DiggerPartial = {
  v: 1;
  built: number;
  surprise: DiggerSurprise;
  surpriseScoop: number;
  move: { name: DiggerMoveName; elapsedMs: number } | null;
  queued: number;
};
export type DiggerProgress = { questionIndex: 0; partial: DiggerPartial };

export interface DiggerOptions {
  readonly audio: DiggerAudio;
  readonly view: DiggerView;
  /** Random in [0, 1). Sampled for the surprise kind and scoop number, not for time or playback. */
  readonly rng: () => number;
  readonly reduced: boolean;
  /** A shared resume envelope (`questionIndex`, `partial`). Invalid data starts a fresh site. */
  readonly resume?: unknown;
}

export interface DiggerController {
  start(): void;
  tap(target: DiggerTarget): DiggerReaction;
  update(dtMs: number): void;
  progress(): DiggerProgress;
  readonly state: DiggerSite;
  /** Persist even during the very first move or at rest; this is free play, not a question. */
  readonly hasProgress: boolean;
}

const SURPRISES = ['bone', 'shell', 'duck'] as const;
const MACHINES: readonly DiggerMachine[] = ['excavator', 'truck', 'roller', 'crane'];
const QUEUE_MAX = 2;

const DIG = { step: 'dig', name: 'scoop', target: 'excavator', first: 0 } as const;
const DUMP = { step: 'dump', name: 'dump', target: 'truck', first: COUNTS.length } as const;
const ROLL = { step: 'roll', name: 'roll', target: 'roller', first: DUMP.first + 1 } as const;
const BRIDGE = { step: 'bridge', name: 'span', target: 'crane', first: ROLL.first + COUNTS.length } as const;
const BUILD_MOVES = BRIDGE.first + COUNTS.length;

function task(built: number): typeof DIG | typeof DUMP | typeof ROLL | typeof BRIDGE | null {
  if (built < DUMP.first) return DIG;
  if (built < ROLL.first) return DUMP;
  if (built < BRIDGE.first) return ROLL;
  return built < BUILD_MOVES ? BRIDGE : null;
}

function matches(target: DiggerTarget, machine: DiggerMachine | undefined): boolean {
  return target === machine || (target === 'pile' && machine === 'excavator');
}

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function integer(value: unknown, low: number, high: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= low && value <= high;
}

/** Validate a resume envelope and detach it from persisted data. */
export function resumeDigger(resume: unknown): DiggerPartial | null {
  const envelope = record(resume);
  if (envelope?.questionIndex !== 0) return null;
  const partial = record(envelope.partial);
  if (!partial || partial.v !== 1) return null;
  const { built, queued, surprise, surpriseScoop } = partial;
  if (!integer(built, 0, BUILD_MOVES) || !integer(queued, 0, QUEUE_MAX) || !integer(surpriseScoop, 1, COUNTS.length)) return null;
  if (surprise !== 'bone' && surprise !== 'shell' && surprise !== 'duck') return null;
  const next = task(built);
  if (partial.move === null) {
    if (!next || queued !== 0) return null;
    return { v: 1, built, surprise, surpriseScoop, move: null, queued };
  }
  const move = record(partial.move);
  if (!move) return null;
  const { name, elapsedMs } = move;
  if (next ? name !== next.name || built + 1 + queued > BUILD_MOVES : (name !== 'convoy' && name !== 'reset') || queued !== 0) return null;
  const validName = name as DiggerMoveName;
  if (typeof elapsedMs !== 'number' || !Number.isFinite(elapsedMs) || elapsedMs < 0 || elapsedMs >= DIGGER_MOVE_MS[validName]) return null;
  return { v: 1, built, surprise, surpriseScoop, move: { name: validName, elapsedMs }, queued };
}

export function createDiggerController({ audio, view, rng, reduced, resume }: DiggerOptions): DiggerController {
  const fresh = (previous?: DiggerSurprise): DiggerPartial => {
    const choices = SURPRISES.filter((surprise) => surprise !== previous);
    return { v: 1, built: 0, surprise: choices[randInt(rng, choices.length)]!, surpriseScoop: 1 + randInt(rng, COUNTS.length), move: null, queued: 0 };
  };
  let show = resumeDigger(resume) ?? fresh();
  let started = false;
  let idleMs = 0;
  let glowAt: number = PACING.glowMs;
  let hintAt: number = PACING.hintMs;
  let hints = 0;
  let nameCooldownMs = 0;
  const pendingCounts: DiggerLine[] = [];
  let pendingName: DiggerLine | null = null;

  const nextTarget = (): DiggerMachine | null => {
    if (show.queued >= QUEUE_MAX) return null;
    return task(show.built + (show.move ? 1 : 0) + show.queued)?.target ?? null;
  };
  const site = (): DiggerSite => ({
    step: task(show.built)?.step ?? (show.move?.name === 'reset' ? 'reset' : 'convoy'),
    scoops: Math.min(show.built, DUMP.first),
    dumped: show.built >= ROLL.first,
    passes: Math.max(0, Math.min(show.built, BRIDGE.first) - ROLL.first),
    spans: Math.max(0, show.built - BRIDGE.first),
    revealedSurprise: show.built >= show.surpriseScoop ||
      (show.move?.name === 'scoop' && show.built + 1 === show.surpriseScoop && show.move.elapsedMs >= DIGGER_CUES.reveal * DIGGER_MOVE_MS.scoop)
      ? show.surprise : null,
    nextTarget: nextTarget(), queued: show.queued, reduced,
  });
  const publish = (): void => view.site(site());
  const syncPrompt = (): void => {
    const next = task(show.built);
    audio.setPrompt(next ? DIGGER_PROMPTS[next.step] : DIGGER_NAMES.bridge);
  };
  const resetIdle = (): void => {
    idleMs = 0;
    glowAt = PACING.glowMs;
    hintAt = PACING.hintMs;
    hints = 0;
  };
  const sayPending = (): void => {
    if (audio.voiceBusy) return;
    const count = pendingCounts.shift();
    if (count) audio.say(count);
    else if (pendingName && nameCooldownMs === 0) {
      audio.say(pendingName);
      pendingName = null;
      nameCooldownMs = PACING.nameGapMs;
    }
  };
  const pose = (move: NonNullable<DiggerPartial['move']>): void => {
    const durationMs = DIGGER_MOVE_MS[move.name];
    const current = task(show.built);
    view.move({ name: move.name, number: current ? show.built - current.first + 1 : 1,
      durationMs, progress: move.elapsedMs / durationMs, speed: show.queued > 0 ? 2 : 1 });
  };
  const startMove = (name: DiggerMoveName): void => {
    const move = { name, elapsedMs: 0 };
    show.move = move;
    const current = task(show.built);
    if (current && current.first === show.built) pendingName = DIGGER_NAMES[current.target];
    if (name === 'convoy') pendingName = DIGGER_NAMES.bridge;
    publish();
    pose(move);
  };
  const finishMove = (name: DiggerMoveName): void => {
    show.move = null;
    if (name === 'reset') {
      show = fresh(show.surprise);
      pendingCounts.length = 0;
      pendingName = null;
      resetIdle();
      syncPrompt();
    } else if (name === 'convoy') {
      startMove('reset');
      return;
    } else {
      const current = task(show.built)!;
      if (name === 'scoop' || name === 'span') pendingCounts.push(COUNTS[show.built - current.first]!);
      show.built++;
      if (task(show.built) !== current) syncPrompt();
      if (show.built === BUILD_MOVES) {
        startMove('convoy');
        return;
      }
      if (show.queued > 0) {
        show.queued--;
        startMove(task(show.built)!.name);
        return;
      }
      resetIdle();
    }
    publish();
  };
  const advance = (move: NonNullable<DiggerPartial['move']>, elapsedMs: number): void => {
    const before = move.elapsedMs;
    const durationMs = DIGGER_MOVE_MS[move.name];
    const crossed = (at: number): boolean => before < at * durationMs && elapsedMs >= at * durationMs;
    const poseAt = (atMs: number): void => {
      move.elapsedMs = atMs;
      pose(move);
    };
    if (move.name === 'scoop' && show.built + 1 === show.surpriseScoop && crossed(DIGGER_CUES.reveal)) {
      poseAt(DIGGER_CUES.reveal * durationMs);
      publish();
    }
    if (move.name === 'scoop' || move.name === 'dump') {
      const drop = move.name === 'scoop' ? DIGGER_CUES.drop : DIGGER_CUES.dumpDrop;
      if (crossed(drop)) {
        poseAt(drop * durationMs);
        const from = move.name === 'scoop' ? 'excavator' : 'truck';
        view.dirt(from, CLUMPS[move.name][reduced ? 'reduced' : 'normal']);
        audio.sfx(DIGGER_SFX.rumble, from);
      }
    }
    if (move.name === 'span' && crossed(DIGGER_CUES.clack)) {
      poseAt(DIGGER_CUES.clack * durationMs);
      audio.sfx(DIGGER_SFX.clack, 'crane');
    }
    if (move.name === 'convoy') {
      for (const [index, at] of DIGGER_CUES.horns.entries()) {
        if (crossed(at)) {
          poseAt(at * durationMs);
          audio.sfx(DIGGER_SFX.honk, MACHINES[index]!);
        }
      }
    }
    if (elapsedMs !== move.elapsedMs) poseAt(elapsedMs);
  };
  const idle = (dtMs: number): void => {
    idleMs += dtMs;
    const next = task(show.built)!;
    if (idleMs >= hintAt && hints < PACING.hintMax) {
      hints++;
      hintAt = idleMs + PACING.hintMs;
      glowAt = idleMs + PACING.glowMs;
      view.hint(next.target, 'bounce');
      if (!audio.voiceBusy) audio.say(DIGGER_PROMPTS[next.step]);
    } else if (idleMs >= glowAt) {
      glowAt = idleMs + PACING.glowMs;
      view.hint(next.target, 'glow');
    }
  };
  const react = (target: DiggerTarget, reaction: DiggerReaction, sound: DiggerSound): DiggerReaction => {
    view.react(target, reaction);
    audio.sfx(sound, target);
    return reaction;
  };

  const controller: DiggerController = {
    start() {
      if (started) return;
      started = true;
      syncPrompt();
      publish();
      if (show.move) pose(show.move);
    },
    tap(target) {
      controller.start();
      resetIdle();
      if (matches(target, nextTarget() ?? undefined)) {
        react(target, 'puff', DIGGER_SFX.engine);
        if (show.move) {
          show.queued++;
          publish();
          pose(show.move);
        } else startMove(task(show.built)!.name);
        sayPending();
        return 'puff';
      }
      if (show.move && matches(target, task(show.built)?.target)) return react(target, 'puff', DIGGER_SFX.tap);
      if (target === 'shiba') return react(target, 'wave', DIGGER_SFX.tap);
      if (target === 'river') return react(target, 'ripple', DIGGER_SFX.splash);
      if (target === 'pile' || target === 'ground') return react(target, 'puff', DIGGER_SFX.tap);
      return react(target, show.move?.name === 'convoy' ? 'honk' : reduced ? 'nod' : 'wiggle', DIGGER_SFX.honk);
    },
    update(dtMs) {
      if (!started || !Number.isFinite(dtMs) || dtMs <= 0) return;
      let remaining = dtMs;
      while (remaining > 0 && show.move) {
        const move = show.move;
        const speed = show.queued > 0 ? 2 : 1;
        const durationMs = DIGGER_MOVE_MS[move.name];
        const leftMs = (durationMs - move.elapsedMs) / speed;
        const used = Math.min(remaining, leftMs);
        const elapsedMs = used === leftMs ? durationMs : move.elapsedMs + used * speed;
        nameCooldownMs = Math.max(0, nameCooldownMs - used);
        advance(move, elapsedMs);
        remaining -= used;
        if (elapsedMs >= durationMs) finishMove(move.name);
        sayPending();
      }
      if (remaining > 0) {
        nameCooldownMs = Math.max(0, nameCooldownMs - remaining);
        sayPending();
        idle(remaining);
      }
    },
    progress() {
      return { questionIndex: 0, partial: { ...show, move: show.move ? { ...show.move } : null } };
    },
    get state() { return site(); },
    get hasProgress() { return started; },
  };
  return controller;
}
