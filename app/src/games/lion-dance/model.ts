// Múa lân show model (2026-11-30, spec-mua-lan), pure and Phaser-free: free play, no score, no timer, no right or wrong.
// Behind injected ports (audio, view) so every rule is node-testable; the scene clock drives `tick`.
// Phases of one show:
//   asleep → the lion lies asleep and breathes; any tap wakes it (an instrument still sounds and counts);
//   waking → the wake clip (`wakeMs`: a yawn, a stretch, "Lân thức dậy rồi!"); taps sound and count, the lion waits;
//   dance  → free play. Every tap reacts at once: the drum a hop (tempo from the drum-tap gaps: ≥ fastTaps taps under
//            `fastGapMs` apart dance wild, "Nhanh quá!"; slowTaps taps `slowGapMs`…`restGapMs` apart sway, "Chậm thôi…";
//            each line ≤ once per `tempoLineGapMs`), the gong a bow with a blink, the cymbals a head shake (reduced
//            motion: a happy nod, never a shake; a wild hop becomes a plain hop), the lion a nuzzle with a blink, a
//            lantern swings and glows. The latest tap's move wins (it cross-fades over whatever plays). Idle, the lion
//            blinks and now and then fidgets (looks around, scratches, creeps toward the lì xì). An instrument or the
//            lion adds 1 energy, a lantern `lanternEnergy`; the lanterns light one by one; at `energyFull` →
//   finale → never cut short: the rear-up, the catch (the lì xì in the mouth, "Lân đớp lì xì!"), the chew, the happy
//            nod, the sunset with auto fireworks and "Chúc mừng năm mới!"; every tap launches a firework at its point;
//            after `finaleMs` →
//   reset  → the bow, the lion lies down, the day sky comes back; after `resetMs` a new show begins asleep.
// The idle hint (no tap for `idleHintMs`, while asleep or dancing): the drum bounces and the prompt plays, at most
// `hintMax` times per quiet stretch. Instrument and Tết-word names play at most once per `nameGapMs` each, and only
// when the voice is quiet.
// Home keeps `{ energy, phase }` while the lion dances with some energy (`hasProgress`); `resumeShow` validates it and
// a resumed show starts awake with its lanterns lit. Nothing else is kept.
import { CLIPS, CLIP_MS, FIDGETS, LANTERNS, WORLD, type Fidget, type InstrumentId, type Move, type NameSubject } from '../../content/games/lion-dance.ts';
import type { Point } from '../../content/layout-types.ts';
import { Tokens } from '../../core/tokens.ts';

export type ShowPhase = 'asleep' | 'waking' | 'dance' | 'finale' | 'reset';
export type FinaleStep = 'rear' | 'catch' | 'chew' | 'happy' | 'sunset';
export type ResetStep = 'bow' | 'lie';

export interface ShowAudio {
  /** A one-shot sound (an instrument's hit and the fireworks are pooled notes: never queued). */
  hit(id: string): void;
  sfx(id: string): void;
  say(id: string): number;
  setPrompt(id: string): void;
  readonly voiceBusy: boolean;
}

export interface ShowView {
  /** The lion lies asleep (looping, breathing). */
  sleep(): void;
  /** The wake clip; the scene then idles. */
  wake(): void;
  /** The lion stands idle at once (a resumed show). */
  stand(): void;
  /** A dance move (one-shot, back to idle). `blink` layers a blink on top. */
  move(move: Move, blink: boolean): void;
  fidget(f: Fidget): void;
  blink(): void;
  /** Instrument `i` is struck (its struck frame and a bounce). */
  strike(i: InstrumentId): void;
  /** Lantern `n` was tapped: it swings and glows. */
  lantern(n: number): void;
  /** `lit` lanterns now glow (the energy meter: 0 … LANTERNS). */
  lanterns(lit: number): void;
  /** The idle hint: the drum bounces. */
  hint(): void;
  finale(step: FinaleStep): void;
  /** A firework at `at` (a tap) or somewhere in the sky band (`undefined`: the scene picks). */
  firework(at: Point | undefined): void;
  reset(step: ResetStep): void;
}

export interface ShowLines {
  readonly prompt: string;
  readonly wake: string;
  readonly fast: string;
  readonly slow: string;
  readonly catchLine: string;
  readonly newYear: string;
  name(subject: NameSubject): string;
}

export interface ShowSounds {
  instrument(i: InstrumentId): string;
  readonly drumRim: string;
  readonly firework: string;
  readonly sparkle: string;
  readonly chomp: string;
  readonly yawn: string;
}

export interface ShowTimings {
  readonly wakeMs: number;
  readonly fastGapMs: number;
  readonly slowGapMs: number;
  readonly restGapMs: number;
  readonly tempoLineGapMs: number;
  readonly nameGapMs: number;
  readonly blinkMinMs: number;
  readonly blinkMaxMs: number;
  readonly fidgetMinMs: number;
  readonly fidgetMaxMs: number;
  readonly idleHintMs: number;
  readonly hintMax: number;
  readonly catchAtMs: number;
  readonly chewAtMs: number;
  readonly happyAtMs: number;
  readonly sunsetAtMs: number;
  readonly finaleMs: number;
  readonly autoFireworkGapMs: number;
  readonly lieAtMs: number;
  readonly resetMs: number;
  readonly maxDtMs: number;
}

export function defaultShowTimings(): ShowTimings {
  const t = Tokens.Timing;
  return {
    wakeMs: t.lionWakeMs,
    fastGapMs: t.lionFastGapMs,
    slowGapMs: t.lionSlowGapMs,
    restGapMs: t.lionRestGapMs,
    tempoLineGapMs: t.lionTempoLineGapMs,
    nameGapMs: t.lionNameGapMs,
    blinkMinMs: t.lionBlinkMinMs,
    blinkMaxMs: t.lionBlinkMaxMs,
    fidgetMinMs: t.lionFidgetMinMs,
    fidgetMaxMs: t.lionFidgetMaxMs,
    idleHintMs: t.lionIdleHintMs,
    hintMax: Tokens.ui.lionHintMax,
    catchAtMs: t.lionCatchAtMs,
    chewAtMs: t.lionChewAtMs,
    happyAtMs: t.lionHappyAtMs,
    sunsetAtMs: t.lionSunsetAtMs,
    finaleMs: t.lionFinaleMs,
    autoFireworkGapMs: t.lionAutoFireworkGapMs,
    lieAtMs: t.lionLieAtMs,
    resetMs: t.lionResetMs,
    maxDtMs: t.lionMaxTickMs,
  };
}

/** The resumable part of a show (`SnapshotPartials['lion-dance']`). */
export type ShowPartial = { energy: number; phase: string };
export interface ShowProgress {
  questionIndex: number;
  partial: ShowPartial;
}
/** A show a snapshot allows: awake with some energy (below full). */
export interface ShowResume {
  readonly energy: number;
  readonly phase: 'dance';
}

export interface ShowOptions {
  readonly audio: ShowAudio;
  readonly view: ShowView;
  readonly lines: ShowLines;
  readonly sounds: ShowSounds;
  /** Random in [0, 1) (the fidgets, the blink gaps). */
  readonly rng: () => number;
  readonly reduced: boolean;
  readonly resume?: ShowResume | null;
  readonly timings?: ShowTimings;
}

export interface ShowController {
  /** The stage opens: asleep (or awake for a resumed show); the prompt plays and becomes the Speaker prompt. */
  start(): void;
  tapInstrument(i: InstrumentId): void;
  tapLion(): void;
  tapLantern(n: number): void;
  /** The optional peach tree. */
  tapPeach(): void;
  /** A tap no target took (the background): wakes the lion while asleep; a firework at `p` in the finale. */
  tapAnywhere(p: Point): void;
  /** True when a tap at any point belongs to the finale (fireworks only; no instrument or lion move). */
  readonly takesEveryTap: boolean;
  tick(dtMs: number): void;
  stop(): void;
  progress(): ShowProgress;
  readonly phase: ShowPhase;
  readonly energy: number;
  /** Lanterns lit (0 … LANTERNS). */
  readonly lit: number;
  /** The last move asked of the lion (tests, diagnostics). */
  readonly lastMove: Move | undefined;
  /** Home keeps a snapshot: the lion dances with some energy. */
  readonly hasProgress: boolean;
}

/** Lanterns lit for `energy`: one more every energyFull / LANTERNS. */
export function litFor(energy: number): number {
  return Math.max(0, Math.min(LANTERNS, Math.floor((energy / WORLD.energyFull) * LANTERNS + WORLD.litEps)));
}

/**
 * The drum's move from the times (ms, oldest first) of its taps so far, the latest last: wild once the last `fastTaps`
 * taps are each under `fastGapMs` apart; a sway once the last `slowTaps` are each `slowGapMs`…`restGapMs` apart; else a
 * hop. Reduced motion never dances wild.
 */
export function drumMove(times: readonly number[], t: Pick<ShowTimings, 'fastGapMs' | 'slowGapMs' | 'restGapMs'>, reduced: boolean): { move: Move; tempo: 'fast' | 'slow' | 'even' } {
  const gaps = (n: number): number[] | undefined => {
    if (times.length < n) return undefined;
    const tail = times.slice(-n);
    return tail.slice(1).map((v, i) => v - tail[i]!);
  };
  const fast = gaps(WORLD.fastTaps);
  if (fast && fast.every((g) => g < t.fastGapMs)) return { move: reduced ? CLIPS.hop : CLIPS.hopWild, tempo: 'fast' };
  const slow = gaps(WORLD.slowTaps);
  if (slow && slow.every((g) => g >= t.slowGapMs && g <= t.restGapMs)) return { move: CLIPS.sway, tempo: 'slow' };
  return { move: CLIPS.hop, tempo: 'even' };
}

/** The lion's move for a non-drum tap. Reduced motion: no shake (a happy nod instead). */
export function tapMove(what: 'gong' | 'cymbals' | 'lion', reduced: boolean): { move: Move; blink: boolean } {
  if (what === 'gong') return { move: CLIPS.bow, blink: true };
  if (what === 'lion') return { move: CLIPS.nuzzle, blink: true };
  return { move: reduced ? CLIPS.happy : CLIPS.shake, blink: false };
}

export function createShowController(opts: ShowOptions): ShowController {
  const T = opts.timings ?? defaultShowTimings();
  const { audio, view, lines, sounds, rng, reduced } = opts;

  let phase: ShowPhase = 'asleep';
  let energy = 0;
  let lit = 0;
  let clock = 0;
  /** Time in the current phase (waking, finale, reset). */
  let phaseClock = 0;
  let stopped = false;
  let lastMove: Move | undefined;
  let lastTapAt = 0;
  let hints = 0;
  let drumTimes: number[] = [];
  let drumCount = 0;
  const saidAt = new Map<string, number>();
  let busyUntil = 0;
  let nextBlinkAt = 0;
  let nextFidgetAt = 0;
  /** The finale's steps done so far (in FINALE order) and its auto fireworks launched. */
  let finaleDone = 0;
  let autoFired = 0;
  let resetDone = 0;

  const between = (a: number, b: number): number => a + (b - a) * rng();
  const planIdle = (): void => {
    nextBlinkAt = clock + between(T.blinkMinMs, T.blinkMaxMs);
    nextFidgetAt = Math.max(busyUntil, clock) + between(T.fidgetMinMs, T.fidgetMaxMs);
  };

  /** Says `id` unless the voice is busy or it was said less than `gapMs` ago. */
  const sayRarely = (id: string, gapMs: number): void => {
    const at = saidAt.get(id);
    if (audio.voiceBusy || (at !== undefined && clock - at < gapMs)) return;
    saidAt.set(id, clock);
    audio.say(id);
  };

  const enter = (p: ShowPhase): void => {
    phase = p;
    phaseClock = 0;
  };

  const setLit = (n: number): void => {
    if (n === lit) return;
    if (n > lit) audio.sfx(sounds.sparkle);
    lit = n;
    view.lanterns(lit);
  };

  const addEnergy = (n: number): void => {
    if (phase === 'finale' || phase === 'reset') return;
    energy = Math.min(WORLD.energyFull, energy + n);
    setLit(litFor(energy));
    if (energy >= WORLD.energyFull && phase === 'dance') startFinale();
  };

  const startFinale = (): void => {
    enter('finale');
    finaleDone = 0;
    autoFired = 0;
    setLit(LANTERNS);
    lastMove = undefined;
    view.finale('rear');
    finaleDone = 1;
  };

  const doMove = (move: Move, blink: boolean): void => {
    lastMove = move;
    busyUntil = clock + (CLIP_MS[move] ?? 0);
    view.move(move, blink);
    planIdle();
  };

  const wake = (): void => {
    enter('waking');
    audio.sfx(sounds.yawn);
    view.wake();
    audio.say(lines.wake);
    saidAt.set(lines.wake, clock);
  };

  /** Every tap: the hint stretch restarts. Returns false when nothing more should happen (stopped). */
  const touched = (): boolean => {
    if (stopped) return false;
    lastTapAt = clock;
    hints = 0;
    return true;
  };

  const FINALE: readonly { step: FinaleStep; at: () => number }[] = [
    { step: 'rear', at: () => 0 },
    { step: 'catch', at: () => T.catchAtMs },
    { step: 'chew', at: () => T.chewAtMs },
    { step: 'happy', at: () => T.happyAtMs },
    { step: 'sunset', at: () => T.sunsetAtMs },
  ];

  const runFinale = (): void => {
    while (finaleDone < FINALE.length && phaseClock >= FINALE[finaleDone]!.at()) {
      const { step } = FINALE[finaleDone]!;
      finaleDone++;
      view.finale(step);
      if (step === 'catch') {
        audio.sfx(sounds.chomp);
        audio.say(lines.catchLine);
        saidAt.set(lines.catchLine, clock);
      } else if (step === 'sunset') {
        audio.say(lines.newYear);
        saidAt.set(lines.newYear, clock);
      }
    }
    if (finaleDone >= FINALE.length) {
      while (autoFired < WORLD.autoFireworks && phaseClock >= T.sunsetAtMs + autoFired * T.autoFireworkGapMs) {
        autoFired++;
        audio.hit(sounds.firework);
        view.firework(undefined);
      }
    }
    if (phaseClock >= T.finaleMs) {
      enter('reset');
      resetDone = 1;
      view.reset('bow');
    }
  };

  const runReset = (): void => {
    if (resetDone === 1 && phaseClock >= T.lieAtMs) {
      resetDone = 2;
      view.reset('lie');
    }
    if (phaseClock >= T.resetMs) {
      enter('asleep');
      energy = 0;
      drumTimes = [];
      lastMove = undefined;
      busyUntil = clock;
      setLit(0);
      view.sleep();
      lastTapAt = clock;
      hints = 0;
    }
  };

  const ctl: ShowController = {
    start() {
      const r = opts.resume;
      if (r) {
        energy = Math.min(r.energy, WORLD.energyFull - 1);
        lit = litFor(energy);
        enter('dance');
        view.lanterns(lit);
        view.stand();
        planIdle();
      } else {
        view.sleep();
        view.lanterns(0);
      }
      audio.setPrompt(lines.prompt);
      audio.say(lines.prompt);
      saidAt.set(lines.prompt, clock);
      lastTapAt = clock;
    },

    tapInstrument(i) {
      if (!touched()) return;
      if (phase === 'finale') return ctl.tapAnywhere({ x: Number.NaN, y: Number.NaN });
      if (phase === 'reset') {
        audio.hit(sounds.instrument(i));
        view.strike(i);
        return;
      }
      // The drum: fast taps alternate "tùng" and "cắc" (the rim), as a lion-dance drummer does.
      let sound = sounds.instrument(i);
      if (i === 'drum') {
        drumTimes.push(clock);
        if (drumTimes.length > WORLD.drumHistory) drumTimes = drumTimes.slice(-WORLD.drumHistory);
        drumCount++;
        const { tempo } = drumMove(drumTimes, T, reduced);
        if (tempo === 'fast' && drumCount % 2 === 0) sound = sounds.drumRim;
      }
      audio.hit(sound);
      view.strike(i);
      if (phase === 'asleep') {
        wake();
        addEnergy(1);
        return;
      }
      if (phase === 'waking') {
        addEnergy(1);
        return;
      }
      if (i === 'drum') {
        const { move, tempo } = drumMove(drumTimes, T, reduced);
        doMove(move, false);
        if (tempo === 'fast') sayRarely(lines.fast, T.tempoLineGapMs);
        else if (tempo === 'slow') sayRarely(lines.slow, T.tempoLineGapMs);
        else sayRarely(lines.name('drum'), T.nameGapMs);
      } else {
        const { move, blink } = tapMove(i, reduced);
        doMove(move, blink);
        sayRarely(lines.name(i), T.nameGapMs);
      }
      addEnergy(1);
    },

    tapLion() {
      if (!touched()) return;
      if (phase === 'finale') return;
      if (phase === 'asleep') {
        wake();
        return;
      }
      if (phase !== 'dance') return;
      const { move, blink } = tapMove('lion', reduced);
      doMove(move, blink);
      audio.sfx(sounds.sparkle);
      sayRarely(lines.name('lion'), T.nameGapMs);
      addEnergy(1);
    },

    tapLantern(n) {
      if (!touched()) return;
      if (phase === 'finale') return;
      view.lantern(n);
      if (phase === 'asleep') {
        wake();
        return;
      }
      if (phase === 'reset') return;
      sayRarely(lines.name('lantern'), T.nameGapMs);
      addEnergy(WORLD.lanternEnergy);
    },

    tapPeach() {
      if (!touched()) return;
      if (phase === 'finale') return;
      if (phase === 'asleep') {
        wake();
        return;
      }
      audio.sfx(sounds.sparkle);
      sayRarely(lines.name('peach'), T.nameGapMs);
    },

    tapAnywhere(p) {
      if (stopped) return;
      lastTapAt = clock;
      hints = 0;
      if (phase === 'asleep') {
        wake();
        return;
      }
      if (phase !== 'finale') return;
      audio.hit(sounds.firework);
      view.firework(Number.isFinite(p.x) && Number.isFinite(p.y) ? p : undefined);
      sayRarely(lines.name('firework'), T.nameGapMs);
    },

    get takesEveryTap() {
      return phase === 'finale';
    },

    tick(dtMs) {
      if (stopped) return;
      const dt = Math.max(0, Math.min(dtMs, T.maxDtMs));
      clock += dt;
      phaseClock += dt;
      if (phase === 'waking' && phaseClock >= T.wakeMs) {
        enter('dance');
        busyUntil = clock;
        planIdle();
        if (energy >= WORLD.energyFull) startFinale();
      }
      if (phase === 'finale') runFinale();
      else if (phase === 'reset') runReset();
      if (phase === 'dance') {
        if (clock >= nextBlinkAt) {
          view.blink();
          nextBlinkAt = clock + between(T.blinkMinMs, T.blinkMaxMs);
        }
        if (clock >= nextFidgetAt && clock >= busyUntil) {
          const f = pickFidget(rng());
          busyUntil = clock + (CLIP_MS[f] ?? 0);
          view.fidget(f);
          nextFidgetAt = busyUntil + between(T.fidgetMinMs, T.fidgetMaxMs);
        }
      }
      if ((phase === 'asleep' || phase === 'dance') && hints < T.hintMax && clock - lastTapAt >= T.idleHintMs) {
        hints++;
        lastTapAt = clock;
        view.hint();
        if (!audio.voiceBusy) audio.say(lines.prompt);
      }
    },

    stop() {
      stopped = true;
    },

    progress() {
      return { questionIndex: 0, partial: { energy, phase } };
    },

    get phase() {
      return phase;
    },
    get energy() {
      return energy;
    },
    get lit() {
      return lit;
    },
    get lastMove() {
      return lastMove;
    },
    get hasProgress() {
      return phase === 'dance' && energy > 0;
    },
  };
  return ctl;
}

/** A fidget from a roll in [0, 1) by WORLD.fidgetWeights (creep: the curious walk toward the lì xì). */
export function pickFidget(roll: number): Fidget {
  const w = WORLD.fidgetWeights;
  const total = w.reduce((a, b) => a + b, 0);
  let x = roll * total;
  for (let i = 0; i < FIDGETS.length; i++) {
    x -= w[i] ?? 0;
    if (x < 0) return FIDGETS[i]!;
  }
  return FIDGETS[FIDGETS.length - 1]!;
}

/**
 * The resume a snapshot allows, or null (a fresh show): `questionIndex` 0, phase 'dance' and a finite energy above 0
 * and below full. Anything else (asleep, mid-finale, a bad partial) starts a fresh show.
 */
export function resumeShow(resumeAt: { readonly questionIndex: number; readonly partial?: unknown } | null): ShowResume | null {
  if (!resumeAt || resumeAt.questionIndex !== 0) return null;
  const p = resumeAt.partial;
  if (typeof p !== 'object' || p === null || Array.isArray(p)) return null;
  const { energy, phase } = p as Partial<Record<keyof ShowPartial, unknown>>;
  if (phase !== 'dance') return null;
  if (typeof energy !== 'number' || !Number.isFinite(energy) || energy <= 0 || energy >= WORLD.energyFull) return null;
  return { energy, phase };
}
