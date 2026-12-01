// Múa lân đón Tết (2026-11-30, spec-mua-lan): an island ride (the flying lion in the island sky). Free play from the
// start (MiniGameBase.startFreePlay): no rounds, no score, no right or wrong. A Tết courtyard in warm afternoon light;
// the lion lies asleep; the first tap wakes it; every tap on the drum, the gong, the cymbals, the lion or a lantern gets
// an instant reaction; the lanterns light one by one; when the energy is full the lion rears up and snaps the lì xì,
// the sky warms to a sunset and fireworks burst (every tap another firework); then it bows, lies down, and a new show
// begins. Home goes back to the island (`round:leave`); a dancing lion with some energy is kept (`leaveSnapshot`).
// The scene only wires Phaser: the parallax plates (the sunset sky fades in over the day sky), the lanterns, the
// instruments, the lion — real-time 3D through core/three-stage (spec-mua-lan's scoped AD-7 exception), or the
// pre-rendered fallback sprite moved by tweens when WebGL or the GLB fails — the fireworks, the tap areas (multi-touch:
// the drum and the gong together) and the pure model (model.ts) that decides everything.
import type { GameObjects, Time, Tweens, Types } from 'phaser';
import { ATLASES, screenBackgrounds } from '../../content/assets';
import cameraJson from '../../content/generated/lion-dance.camera.json';
import {
  CATCH_LINE,
  CLIPS,
  FAST_LINE,
  HEAD_BONE,
  JAW_BONE,
  INSTRUMENT_IDS,
  INSTRUMENT_SFX,
  LANTERNS,
  LANTERN_IDS,
  LION_GLB,
  LION_HIT,
  LIXI_ANCHOR,
  LIXI_FRAME,
  LIXI_NODE,
  MOTION,
  NEW_YEAR_LINE,
  PEACH_HIT,
  PLATES,
  PLATE_ORDER,
  PROMPT_LINE,
  REACTIONS,
  SFX,
  SLOW_LINE,
  WAKE_LINE,
  WORLD,
  fallbackFrame,
  instrumentFrame,
  lanternFrame,
  nameLine,
  type FallbackState,
  type Fidget,
  type InstrumentId,
  type Move,
} from '../../content/games/lion-dance';
import type { Point, ScreenLayout } from '../../content/layout-types';
import { LAYOUTS } from '../../content/layouts';
import type { Snapshot } from '../../content/types';
import { audio } from '../../core/audio-director';
import { bus } from '../../core/bus';
import { pointInPolygon } from '../../core/input/polygon';
import { createTapRouter } from '../../core/input/tap-router';
import { createTapTarget } from '../../core/input/tap-target';
import type { ReactionSet } from '../../core/reactions';
import { amplitude, prefersReducedMotion } from '../../core/reduced-motion';
import { mulberry32, questionSeed } from '../../core/rng';
import { createThreeStage, type CameraJson, type LionActor, type ThreeStage } from '../../core/three-stage';
import { Tokens } from '../../core/tokens';
import { firework } from '../../core/ui/firework';
import { originFor, type TrimmedRect } from '../../core/ui/sprite-pivot';
import { MiniGameBase } from '../mini-game-base';
import { createShowController, resumeShow, type FinaleStep, type ResetStep, type ShowController, type ShowProgress } from './model';

interface FrameData {
  readonly spriteSourceSize?: { x: number; y: number; w: number; h: number };
}

/** One step of a tween chain (the chain sets the target). */
type Step = Omit<Types.Tweens.TweenBuilderConfig, 'targets'>;

/** Draw order, back to front. */
// The hanging lì xì draws above the lion: it hangs beside the standing head and must stay visible until the catch.
const LAYERS = ['sky', 'sunset', 'far', 'mid', 'lantern', 'floor', 'lion', 'lixi', 'instrument', 'front', 'firework'] as const;
const Depth = Object.fromEntries(LAYERS.map((l, i) => [l, i + 1])) as Record<(typeof LAYERS)[number], number>;
const PLATE_DEPTH: Readonly<Record<string, number>> = {
  [PLATES.skyDay]: Depth.sky,
  [PLATES.skySunset]: Depth.sunset,
  [PLATES.far]: Depth.far,
  [PLATES.mid]: Depth.mid,
  [PLATES.floor]: Depth.floor,
  [PLATES.front]: Depth.front,
};
const SINE = 'Sine.easeInOut';
const FB = MOTION.fb;
/** The question-seed slot of the scene's own rng (the fidgets, the blink gaps, where an auto firework bursts). */
const RNG_SLOT = 1;

/** What the model asks of the lion; the 3D actor and the fallback sprite both implement it. */
interface LionView {
  sleep(): void;
  wake(): void;
  stand(): void;
  move(move: Move, blink: boolean): void;
  fidget(f: Fidget): void;
  blink(): void;
  finale(step: FinaleStep): void;
  reset(step: ResetStep): void;
  /** The head on screen (design px). */
  head(): Point;
  /** The mouth on screen (design px): where the lì xì goes. */
  jaw(): Point;
}

export class LionDance extends MiniGameBase<'lion-dance'> {
  private layout: ScreenLayout = LAYOUTS['lion-dance'];
  private ctl: ShowController | undefined;
  private warned = new Set<string>();
  private stage: ThreeStage | undefined;
  private fallback: FallbackLion | undefined;
  private lion: LionView | undefined;
  private sunset: GameObjects.Image | undefined;
  private lixi: GameObjects.Image | undefined;
  /** Where the lì xì hangs; how it moves: hanging, flying to the mouth (`fly.t` 0 → 1 from `fly.from`), held in the mouth. */
  private lixiHome: Point = { x: 0, y: 0 };
  private lixiMode: 'hang' | 'fly' | 'held' = 'hang';
  private lixiFly = { t: 0, from: { x: 0, y: 0 } as Point };
  /** In the mouth, the sprite's pivot sits this far (design px) above the jaw (MOTION.lixiHeldRaiseShare of its drawn height). */
  private lixiRaise = 0;
  private instruments = new Map<InstrumentId, { img: GameObjects.Image; home: Point; timer?: Time.TimerEvent | undefined }>();
  /** `glowing`: lit by a tap until its timer ends (the energy meter never switches it off meanwhile). */
  private lanterns: ({ img: GameObjects.Image; lit: boolean; glowing: boolean; timer?: Time.TimerEvent | undefined } | undefined)[] = [];
  private outerMusic: string | undefined;
  private rand: () => number = Math.random;
  private closed = false;

  constructor() {
    super('lion-dance');
  }

  protected override reactionSet(): ReactionSet {
    return REACTIONS;
  }

  protected build(): void {
    this.startFreePlay();
    this.cameras.main.setBackgroundColor(Tokens.colors.sky.css);
    this.reduced = prefersReducedMotion(window);
    this.layout = LAYOUTS['lion-dance'];
    this.instruments = new Map();
    this.lanterns = [];
    this.stage = undefined;
    this.lion = undefined;
    this.closed = false;
    this.rand = mulberry32(questionSeed(this.seed, RNG_SLOT));
    const resume = resumeShow(this.resumeAt);
    if (this.resumeAt && !resume) console.warn('lion-dance: bad resume — a fresh show');
    // The courtyard has its own drums: the island loop fades out and comes back when the stage closes.
    this.outerMusic = audio.musicId;
    audio.fadeOutMusic(Tokens.Timing.lionMusicFadeMs);

    this.addPlates();
    this.addLanterns();
    this.addInstruments();
    this.lixi = this.placeAt(LIXI_FRAME, this.anchor(LIXI_ANCHOR), Depth.lixi, 'top');
    this.lixi?.setY(this.lixi.y - MOTION.lixiLiftPx);
    this.lixiHome = this.lixi ? { x: this.lixi.x, y: this.lixi.y } : { x: 0, y: 0 };
    this.lixiRaise = (this.frameRect(LIXI_FRAME)?.height ?? 0) * MOTION.lixiHeldScale * MOTION.lixiHeldRaiseShare;
    this.lixiMode = 'hang';

    // The fallback lion shows at once; the 3D lion replaces it as soon as the GLB is up (or it stays, on a failure).
    this.fallback = new FallbackLion(this, this.layout, this.reduced, (f) => this.frameRect(f));
    this.lion = this.fallback;
    this.start3d();

    const router = createTapRouter(this, { multiTouch: { pointers: Tokens.ui.lionPointers } });
    this.attachReactions(router);
    const ctl = createShowController({
      rng: this.rand,
      reduced: this.reduced,
      resume,
      lines: {
        prompt: PROMPT_LINE,
        wake: WAKE_LINE,
        fast: FAST_LINE,
        slow: SLOW_LINE,
        catchLine: CATCH_LINE,
        newYear: NEW_YEAR_LINE,
        name: nameLine,
      },
      sounds: { instrument: (i) => INSTRUMENT_SFX[i], drumRim: SFX.drumRim, firework: SFX.firework, sparkle: SFX.sparkle, chomp: SFX.chomp, yawn: SFX.yawn },
      audio: {
        hit: (id) => audio.note(id, Tokens.ui.lionPointers + 2),
        sfx: (id) => audio.sfx(id),
        say: (id) => audio.say(id),
        setPrompt: (id) => audio.setPrompt(id),
        get voiceBusy() {
          return audio.voiceBusy;
        },
      },
      view: {
        sleep: () => this.lion?.sleep(),
        wake: () => this.lion?.wake(),
        stand: () => this.lion?.stand(),
        move: (m, b) => this.lion?.move(m, b),
        fidget: (f) => this.lion?.fidget(f),
        blink: () => this.lion?.blink(),
        strike: (i) => this.strike(i),
        lantern: (n) => this.swingLantern(n),
        lanterns: (n) => this.lightLanterns(n),
        hint: () => this.hintDrum(),
        finale: (s) => this.finale(s),
        firework: (p) => this.burst(p),
        reset: (s) => this.reset(s),
      },
    });
    this.ctl = ctl;

    // Lowest first: a tap nothing else takes (wakes the sleeping lion); the finale's catch-all wins over everything.
    createTapTarget(router, { area: { contains: () => this.ctl?.phase === 'asleep' }, onPress: (p) => this.ctl?.tapAnywhere(p) });
    const peach = this.layout.hits[PEACH_HIT];
    if (peach) createTapTarget(router, { area: { contains: (p) => pointInPolygon(p, peach) }, onPress: () => this.ctl?.tapPeach() });
    this.hull(router, LION_HIT, () => this.ctl?.tapLion());
    LANTERN_IDS.forEach((id, n) => this.hull(router, id, () => this.ctl?.tapLantern(n)));
    for (const i of INSTRUMENT_IDS) this.hull(router, i, () => this.ctl?.tapInstrument(i));
    router.add({ z: 1, contains: () => this.ctl?.takesEveryTap ?? false, isEnabled: () => true, onPress: (p) => this.ctl?.tapAnywhere(p) });

    // The parent invitation (at most once a visit; never on a resumed start) waits until the voice is quiet.
    let invitePending = !resume;
    bus.scoped(this).on('speech:ended', () => {
      if (!invitePending || audio.voiceBusy) return;
      invitePending = false;
      this.inviteParent();
    });
    this.events.once('shutdown', () => this.close());
    ctl.start();
  }

  protected progress(): ShowProgress {
    return this.ctl?.progress() ?? { questionIndex: 0, partial: { energy: 0, phase: 'asleep' } };
  }

  /** Home while the lion dances with some energy: the show (its energy, the lit lanterns) comes back next time. */
  protected override leaveSnapshot(): Snapshot<'lion-dance'> | undefined {
    return this.ctl?.hasProgress ? this.snapshot() : undefined;
  }

  protected override leave(): void {
    this.ctl?.stop();
    audio.stopNotes();
    super.leave();
  }

  override update(_time: number, delta: number): void {
    this.ctl?.tick(delta);
    this.stage?.update(delta);
    this.followLixi();
  }

  /** The lì xì flies to the mouth (rear-up) and then stays in it (from the catch until the reset). */
  private followLixi(): void {
    const lixi = this.lixi;
    if (!lixi || !this.lion || this.lixiMode === 'hang') return;
    // The sprite's pivot is the top of its string: raise it so the envelope itself sits between the lips.
    const at = this.lion.jaw();
    const jaw = { x: at.x, y: at.y - this.lixiRaise };
    if (this.lixiMode === 'held') {
      lixi.setPosition(jaw.x, jaw.y);
      return;
    }
    const { t, from } = this.lixiFly;
    lixi.setPosition(from.x + (jaw.x - from.x) * t, from.y + (jaw.y - from.y) * t);
  }

  // --- the lion ----------------------------------------------------------------------------------------------

  /** Builds the 3D lion from the GLB loaded by Map; on any failure the fallback sprite keeps dancing. */
  private start3d(): void {
    const glb = this.cache.binary.get(LION_GLB.key) as ArrayBuffer | undefined;
    if (!(glb instanceof ArrayBuffer)) {
      console.warn(`lion-dance: "${LION_GLB.key}" is missing — the fallback lion dances`);
      return;
    }
    void createThreeStage(this, glb, { camera: cameraJson as unknown as CameraJson })
      .then((stage) => {
        if (!stage) return;
        if (this.closed) {
          stage.dispose();
          return;
        }
        this.stage = stage;
        stage.image.setDepth(Depth.lion);
        const view = new ActorLion(stage.actor, this.reduced);
        // Take over in the pose the show is in.
        const phase = this.ctl?.phase ?? 'asleep';
        if (phase === 'asleep' || phase === 'reset') view.sleep();
        else view.stand();
            this.fallback?.hide();
        this.lion = view;
      })
      .catch((e: unknown) => console.warn('lion-dance: the 3D lion failed — the fallback lion dances', e));
  }

  private close(): void {
    this.closed = true;
    this.ctl?.stop();
    audio.stopNotes();
    audio.clearPrompt(PROMPT_LINE);
    this.stage?.dispose();
    this.stage = undefined;
    if (this.outerMusic !== undefined) audio.music(this.outerMusic, Tokens.Timing.lionMusicFadeMs);
    this.outerMusic = undefined;
  }

  // --- helpers -----------------------------------------------------------------------------------------------

  private warnOnce(what: string, msg: string): void {
    if (this.warned.has(what)) return;
    this.warned.add(what);
    console.warn(msg);
  }

  private anchor(id: string): Point | undefined {
    const p = this.layout.anchors[id];
    if (!p) this.warnOnce(`anchor.${id}`, `lion-dance: anchor "${id}" is missing from the layout`);
    return p;
  }

  private hull(router: ReturnType<typeof createTapRouter>, id: string, onPress: () => void): void {
    const poly = this.layout.hits[id];
    if (!poly) {
      this.warnOnce(`hit.${id}`, `lion-dance: hit "${id}" is missing from the layout`);
      return;
    }
    createTapTarget(router, { area: { contains: (p) => pointInPolygon(p, poly) }, onPress });
  }

  /** A frame's visible rect (design px), or undefined when the atlas lacks it. */
  private frameRect(frame: string): TrimmedRect | undefined {
    const key = ATLASES['lion-dance'].key;
    if (!this.textures.exists(key) || !this.textures.get(key).has(frame)) return undefined;
    const ss = (this.textures.get(key).get(frame).customData as FrameData | undefined)?.spriteSourceSize;
    const rs = this.layout.renderScale;
    return ss ? { x: ss.x / rs, y: ss.y / rs, width: ss.w / rs, height: ss.h / rs } : undefined;
  }

  /**
   * A full-frame image of `frame` with its visible top-centre (`top`) or bottom-centre (`bottom`) as the pivot, placed
   * at `at` (moved so its visible centre sits on `at`), or where it was rendered (`at` undefined).
   */
  private placeAt(frame: string, at: Point | undefined, depth: number, pivot: 'top' | 'bottom'): GameObjects.Image | undefined {
    const rect = this.frameRect(frame);
    if (!rect) {
      this.warnOnce(frame, `lion-dance: frame "${frame}" is missing`);
      return undefined;
    }
    const rs = this.layout.renderScale;
    const p = { x: rect.x + rect.width / 2, y: pivot === 'top' ? rect.y : rect.y + rect.height };
    const o = originFor(p, this.layout.design);
    const pos = at ? { x: at.x, y: at.y + (pivot === 'top' ? -rect.height / 2 : rect.height / 2) } : p;
    return this.add.image(pos.x, pos.y, ATLASES['lion-dance'].key, frame).setScale(1 / rs).setOrigin(o.x, o.y).setDepth(depth);
  }

  private addPlates(): void {
    const rs = this.layout.renderScale;
    const plates = screenBackgrounds('lion-dance');
    for (const { plate, ref } of plates) {
      if (!ref) continue;
      if (!this.textures.exists(ref.key)) {
        this.warnOnce(ref.key, `lion-dance: texture "${ref.key}" is missing — plate skipped`);
        continue;
      }
      const name = plate ?? PLATES.skyDay;
      const depth = PLATE_DEPTH[name] ?? Depth.mid + PLATE_ORDER.indexOf(name) * MOTION.plateDepthStep;
      const img = this.add.image(0, 0, ref.key).setOrigin(0).setScale(1 / rs).setDepth(depth);
      if (name === PLATES.skySunset) {
        img.setAlpha(0);
        this.sunset = img;
      }
    }
  }

  private addLanterns(): void {
    for (let n = 0; n < LANTERNS; n++) {
      const img = this.placeAt(lanternFrame(false), this.anchor(LANTERN_IDS[n]!), Depth.lantern, 'top');
      this.lanterns.push(img ? { img, lit: false, glowing: false } : undefined);
    }
  }

  private addInstruments(): void {
    for (const i of INSTRUMENT_IDS) {
      // Rendered in place: the struck frame swaps in on the same pivot.
      const img = this.placeAt(instrumentFrame(i, 'idle'), undefined, Depth.instrument, 'bottom');
      if (img) this.instruments.set(i, { img, home: { x: img.x, y: img.y } });
    }
  }

  // --- the model's view --------------------------------------------------------------------------------------

  private strike(i: InstrumentId): void {
    const v = this.instruments.get(i);
    if (!v) return;
    const rs = this.layout.renderScale;
    const key = ATLASES['lion-dance'].key;
    this.tweens.killTweensOf(v.img);
    v.img.setScale(1 / rs).setFrame(instrumentFrame(i, 'struck'), false, false);
    const ms = Tokens.Timing.lionStrikeMs;
    this.tweens.add({ targets: v.img, scale: amplitude(MOTION.strikeScale, this.reduced) / rs, duration: ms / 2, ease: 'Quad.easeOut', yoyo: true });
    v.timer?.remove();
    v.timer = this.time.delayedCall(ms * MOTION.struckShare * 2, () => {
      v.timer = undefined;
      if (v.img.active && v.img.texture.key === key) v.img.setFrame(instrumentFrame(i, 'idle'), false, false);
    });
  }

  private hintDrum(): void {
    const v = this.instruments.get('drum');
    if (!v) return;
    const rs = this.layout.renderScale;
    this.tweens.killTweensOf(v.img);
    v.img.setScale(1 / rs);
    this.tweens.add({ targets: v.img, scale: amplitude(MOTION.hintScale, this.reduced) / rs, duration: Tokens.Timing.lionStrikeMs * MOTION.hintStrikes, ease: SINE, yoyo: true, repeat: 1 });
  }

  /** A tapped lantern swings on its string and glows for a while (it stays lit once the energy lit it). */
  private swingLantern(n: number): void {
    const l = this.lanterns[n];
    if (!l) return;
    const deg = this.reduced ? MOTION.lanternSwingDeg * Tokens.ui.reducedMotionAmplitude : MOTION.lanternSwingDeg;
    const ms = Tokens.Timing.lionLanternMs;
    this.tweens.killTweensOf(l.img);
    l.img.setAngle(0).setFrame(lanternFrame(true), false, false);
    this.tweens.chain({
      targets: l.img,
      tweens: MOTION.lanternSteps.map(([a, t]) => ({ angle: deg * a, duration: ms * t, ease: SINE })),
    });
    l.glowing = true;
    l.timer?.remove();
    l.timer = this.time.delayedCall(ms, () => {
      l.glowing = false;
      l.timer = undefined;
      if (l.img.active && !l.lit) l.img.setFrame(lanternFrame(false), false, false);
    });
  }

  private lightLanterns(lit: number): void {
    this.lanterns.forEach((l, n) => {
      if (!l) return;
      l.lit = n < lit;
      l.img.setFrame(lanternFrame(l.lit || l.glowing), false, false);
    });
  }

  private finale(step: FinaleStep): void {
    this.lion?.finale(step);
    const lixi = this.lixi;
    if (step === 'rear' && lixi) {
      this.lixiMode = 'fly';
      this.lixiFly = { t: 0, from: { x: lixi.x, y: lixi.y } };
      this.tweens.add({ targets: this.lixiFly, t: 1, duration: Tokens.Timing.lionCatchAtMs, ease: SINE });
    }
    if (step === 'catch' && lixi) {
      this.lixiMode = 'held';
      lixi.setScale(MOTION.lixiHeldScale / this.layout.renderScale).setDepth(Depth.lion + MOTION.plateDepthStep);
      this.followLixi();
    }
    if (step === 'sunset' && this.sunset) {
      this.tweens.killTweensOf(this.sunset);
      this.tweens.add({ targets: this.sunset, alpha: 1, duration: Tokens.Timing.lionSunsetFadeMs, ease: SINE });
    }
  }

  private reset(step: ResetStep): void {
    this.lion?.reset(step);
    if (step === 'lie') {
      this.lixiMode = 'hang';
      if (this.lixi) {
        this.tweens.killTweensOf(this.lixiFly);
        this.lixi.setPosition(this.lixiHome.x, this.lixiHome.y).setScale(1 / this.layout.renderScale).setDepth(Depth.lixi).setVisible(true).setAlpha(0);
      }
      if (this.lixi) this.tweens.add({ targets: this.lixi, alpha: 1, duration: Tokens.Timing.lionSunsetFadeMs / 2 });
      if (this.sunset) {
        this.tweens.killTweensOf(this.sunset);
        this.tweens.add({ targets: this.sunset, alpha: 0, duration: Tokens.Timing.lionSunsetFadeMs, ease: SINE });
      }
    }
  }

  /** A firework at the tap point, or (`undefined`) somewhere in the sky band. */
  private burst(at: Point | undefined): void {
    const { width, height } = this.layout.design;
    const p = at ?? {
      x: width * (WORLD.skyLeft + (WORLD.skyRight - WORLD.skyLeft) * this.rand()),
      y: height * (WORLD.skyTop + (WORLD.skyBottom - WORLD.skyTop) * this.rand()),
    };
    firework(this, p, {
      radius: MOTION.fireworkRadius,
      sag: MOTION.fireworkSag,
      durationMs: Tokens.Timing.lionFireworkMs,
      depth: Depth.firework,
      reduced: this.reduced,
      count: MOTION.fireworkSparks,
      rng: this.rand,
    });
  }
}

/** The 3D lion (core/three-stage): clips cross-fade, reactions layer on top, the springs get a kick per move. */
class ActorLion implements LionView {
  private lieDown: Promise<void> | undefined;
  /** Bumped on every play this view issues: a one-shot's follow-up runs only if nothing was played since. */
  private seq = 0;
  private readonly actor: LionActor;
  private readonly reduced: boolean;

  constructor(actor: LionActor, reduced: boolean) {
    this.actor = actor;
    this.reduced = reduced;
    actor.setNodeVisible(LIXI_NODE, false);
  }

  private kick(clip: string): void {
    const k = MOTION.impulse[clip];
    if (k !== undefined) this.actor.impulse(this.reduced ? k * Tokens.ui.reducedMotionAmplitude : k);
  }

  /** A one-shot, then the idle loop (the base pose becomes `idle` again after the sleep). */
  private oneShot(clip: string, then: string = CLIPS.idle, fadeMs: number = Tokens.Timing.lionFadeMs): Promise<void> {
    this.kick(clip);
    const run = this.play(clip, { fadeMs, loop: false });
    const mine = this.seq;
    void run.then(() => {
      if (this.seq === mine) void this.play(then, { fadeMs: Tokens.Timing.lionFadeMs * 2, loop: true });
    });
    return run;
  }

  private play(clip: string, o: { fadeMs: number; loop: boolean }): Promise<void> {
    this.seq++;
    return this.actor.play(clip, o);
  }

  sleep(): void {
    this.actor.setNodeVisible(LIXI_NODE, false);
    // Still lying down: its one-shot goes on into the sleep loop by itself (it never stands up in between).
    if (this.lieDown && this.actor.current() === CLIPS.lieDown) return;
    void this.play(CLIPS.sleep, { fadeMs: Tokens.Timing.lionFadeMs * 2, loop: true });
  }

  wake(): void {
    this.actor.layer(CLIPS.blink);
    void this.oneShot(CLIPS.wake);
  }

  stand(): void {
    void this.play(CLIPS.idle, { fadeMs: Tokens.Timing.lionFadeMs * 2, loop: true });
  }

  move(move: Move, blink: boolean): void {
    void this.oneShot(move);
    if (blink) this.actor.layer(CLIPS.blink);
  }

  fidget(f: Fidget): void {
    void this.oneShot(f, CLIPS.idle, Tokens.Timing.lionFadeMs * MOTION.fidgetFades);
  }

  blink(): void {
    this.actor.layer(CLIPS.blink);
  }

  finale(step: FinaleStep): void {
    if (step === 'rear') void this.oneShot(CLIPS.rearCatch); else if (step === 'catch') {
      // The scene's lì xì sprite rides in the mouth (the GLB's own `lixi` card stays hidden: it reads too small).
      this.actor.layer(CLIPS.snap);
      this.actor.impulse(MOTION.impulse[CLIPS.happy] ?? 0.5);
    } else if (step === 'chew') void this.oneShot(CLIPS.chew);
    else if (step === 'happy') void this.oneShot(CLIPS.happy);
  }

  reset(step: ResetStep): void {
    if (step === 'bow') {
      void this.oneShot(CLIPS.bow);
    } else {
      this.lieDown = this.oneShot(CLIPS.lieDown, CLIPS.sleep);
    }
  }

  head(): Point {
    return this.actor.screenPoint(HEAD_BONE);
  }

  jaw(): Point {
    return this.actor.screenPoint(JAW_BONE);
  }
}

/**
 * The fallback lion (WebGL or the GLB failed, or while the GLB is still parsing): the pre-rendered `lion/<state>/00`
 * frames on the lion's floor pivot, moved by tweens. Never frozen: it breathes; reduced motion halves every motion and
 * never shakes.
 */
class FallbackLion implements LionView {
  private img: GameObjects.Image | undefined;
  private home: Point = { x: 0, y: 0 };
  private baseScale = 1;
  private breath: Tweens.Tween | undefined;
  private hidden = false;
  private readonly scene: LionDance;
  private readonly reduced: boolean;

  constructor(scene: LionDance, layout: ScreenLayout, reduced: boolean, frameRect: (f: string) => TrimmedRect | undefined) {
    this.scene = scene;
    this.reduced = reduced;
    const rect = frameRect(fallbackFrame('sleep'));
    if (!rect) {
      console.warn(`lion-dance: frame "${fallbackFrame('sleep')}" is missing — no fallback lion`);
      return;
    }
    const rs = layout.renderScale;
    const pivot = { x: rect.x + rect.width / 2, y: rect.y + rect.height };
    const o = originFor(pivot, layout.design);
    this.home = pivot;
    this.baseScale = 1 / rs;
    this.img = scene.add.image(pivot.x, pivot.y, ATLASES['lion-dance'].key, fallbackFrame('sleep')).setScale(this.baseScale).setOrigin(o.x, o.y).setDepth(Depth.lion);
    this.breathe();
  }

  hide(): void {
    this.hidden = true;
    this.breath?.stop();
    if (this.img) {
      this.scene.tweens.killTweensOf(this.img);
      this.img.destroy();
    }
    this.img = undefined;
  }

  private amp(v: number): number {
    return this.reduced ? v * Tokens.ui.reducedMotionAmplitude : v;
  }

  private show(state: FallbackState): GameObjects.Image | undefined {
    const img = this.img;
    if (!img || this.hidden) return undefined;
    this.scene.tweens.killTweensOf(img);
    img.setFrame(fallbackFrame(state), false, false).setPosition(this.home.x, this.home.y).setAngle(0).setScale(this.baseScale);
    return img;
  }

  private breathe(): void {
    const img = this.img;
    if (!img) return;
    this.breath = this.scene.tweens.add({ targets: img, scaleY: this.baseScale * amplitude(MOTION.fallbackBreath, this.reduced), duration: FB.breathMs, ease: SINE, yoyo: true, repeat: -1 });
  }

  /** Shows `state`, runs `tweens` on it, then stands (or `rest`) and breathes again. */
  private act(state: FallbackState, tweens: Step[], rest: FallbackState = 'stand'): void {
    const img = this.show(state);
    if (!img) return;
    if (tweens.length === 0) {
      this.breathe();
      return;
    }
    this.scene.tweens.chain({
      targets: img,
      tweens: tweens as Types.Tweens.TweenBuilderConfig[],
      onComplete: () => {
        if (!this.img || this.hidden) return;
        this.show(rest);
        this.breathe();
      },
    });
  }

  sleep(): void {
    this.act('sleep', []);
  }

  wake(): void {
    this.act('stand', [{ scaleY: this.baseScale * FB.stretch, duration: FB.stretchMs, ease: SINE, yoyo: true }]);
  }

  stand(): void {
    this.act('stand', []);
  }

  move(move: Move, _blink: boolean): void {
    const y = this.home.y;
    const hop = (px: number, ms: number): Step[] => [
      { scaleY: this.baseScale * FB.squash, duration: ms * (FB.hopShares[0] ?? 0), ease: 'Quad.easeOut' },
      { y: y - this.amp(px), scaleY: this.baseScale, duration: ms * (FB.hopShares[1] ?? 0), ease: 'Quad.easeOut' },
      { y, duration: ms * (FB.hopShares[2] ?? 0), ease: 'Quad.easeIn' },
    ];
    if (move === CLIPS.hop) this.act('hop', hop(MOTION.fallbackHopPx, FB.hopMs));
    else if (move === CLIPS.hopWild) this.act('hop', hop(MOTION.fallbackWildPx, FB.wildMs));
    else if (move === CLIPS.sway) this.act('stand', [{ angle: this.amp(FB.swayDeg), duration: FB.swayMs, ease: SINE, yoyo: true }, { angle: -this.amp(FB.swayDeg), duration: FB.swayMs, ease: SINE, yoyo: true }]);
    else if (move === CLIPS.bow) this.act('bow', [{ y: y + this.amp(MOTION.fallbackBowPx), duration: FB.bowMs, ease: SINE, yoyo: true, hold: FB.holdMs }]);
    else if (move === CLIPS.shake && !this.reduced) this.act('stand', [{ angle: MOTION.fallbackShakeDeg, duration: FB.shakeMs, ease: SINE, yoyo: true, repeat: 2 }]);
    else if (move === CLIPS.nuzzle) this.act('stand', [{ scale: this.baseScale * amplitude(MOTION.fallbackNuzzle, this.reduced), duration: FB.nuzzleMs, ease: SINE, yoyo: true, hold: FB.holdMs }]);
    else this.act('stand', [{ y: y - this.amp(FB.nodPx), duration: FB.nodMs, ease: SINE, yoyo: true, repeat: 1 }]);
  }

  fidget(f: Fidget): void {
    if (f === CLIPS.creep) this.act('stand', [{ x: this.home.x + this.amp(FB.creepPx), duration: FB.creepMs, ease: SINE, yoyo: true, hold: FB.creepHoldMs }]);
    else this.act('stand', [{ angle: this.amp(f === CLIPS.scratch ? FB.scratchDeg : FB.lookDeg), duration: FB.fidgetMs, ease: SINE, yoyo: true, repeat: 1 }]);
  }

  blink(): void {
    // The sprite has no eyelids: nothing.
  }

  finale(step: FinaleStep): void {
    if (step === 'rear') this.act('stand', [{ y: this.home.y - this.amp(MOTION.fallbackRearPx), duration: FB.rearMs, ease: 'Quad.easeOut', yoyo: true, hold: FB.rearHoldMs }]);
    else if (step === 'happy') this.move(CLIPS.happy, false);
  }

  reset(step: ResetStep): void {
    if (step === 'bow') this.move(CLIPS.bow, false);
    else this.sleep();
  }

  /** Where the sprite is now, relative to where it was rendered (its tweens move it). */
  private offset(): Point {
    return this.img ? { x: this.img.x - this.home.x, y: this.img.y - this.home.y } : { x: 0, y: 0 };
  }

  head(): Point {
    const top = (cameraJson as { screen_px?: { lion_head_top_standing?: readonly number[] } }).screen_px?.lion_head_top_standing;
    const o = this.offset();
    return top && top.length >= 2 ? { x: top[0]! + o.x, y: top[1]! + o.y } : { x: this.home.x + o.x, y: this.home.y - FB.headPx + o.y };
  }

  /** The standing jaw Blender measured (camera.json), moved with the sprite. */
  jaw(): Point {
    const jaw = (cameraJson as { screen_px?: { lion_jaw_standing?: readonly number[] } }).screen_px?.lion_jaw_standing;
    const o = this.offset();
    return jaw && jaw.length >= 2 ? { x: jaw[0]! + o.x, y: jaw[1]! + o.y } : this.head();
  }
}
