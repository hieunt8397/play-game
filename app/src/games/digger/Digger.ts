// Máy xúc công trường: one free-play show on a fixed construction site. The model owns input order and timing;
// this scene connects its ports to a toy stage, or the same show played with the atlas sprites.
import type { GameObjects } from 'phaser';
import { screenBackgrounds } from '../../content/assets';
import { DIGGER_BINARIES, DIGGER_MACHINES, DIGGER_SFX, DIGGER_VIS as V } from '../../content/games/digger';
import type { Point } from '../../content/layout-types';
import { LAYOUTS } from '../../content/layouts';
import type { Snapshot } from '../../content/types';
import { audio } from '../../core/audio-director';
import { bus } from '../../core/bus';
import { pointInPolygon } from '../../core/input/polygon';
import { createTapRouter } from '../../core/input/tap-router';
import { prefersReducedMotion } from '../../core/reduced-motion';
import { mulberry32, questionSeed } from '../../core/rng';
import { Tokens } from '../../core/tokens';
import { createToyStage, type ToyParticleEmission, type ToyParticles, type ToyStage } from '../../core/toy-stage';
import { MiniGameBase } from '../mini-game-base';
import { diggerArt } from './art';
import { createDiggerController, resumeDigger, type DiggerController, type DiggerMachine, type DiggerMove, type DiggerProgress, type DiggerReaction, type DiggerSite, type DiggerTarget } from './model';
import { actorIds, createMotion, mix, pulse, range, type Choreography } from './motion';
import { makeSpriteRender, makeStageRender, newLifeFrame, paddedHit, projector, type DiggerRender } from './render';

const TAP_ACTORS = [...DIGGER_MACHINES, 'pile', 'shiba'] as const;
type TapActor = (typeof TAP_ACTORS)[number];
const timing = Tokens.Timing;
const cueVector = (): [number, number, number] => [0, 0, 0];
const freshProgress: DiggerProgress = { questionIndex: 0, partial: { v: 1, built: 0, surprise: 'bone', surpriseScoop: 1, move: null, queued: 0 } };
const noPoint = { x: 0, y: 0 };
const circle = Math.PI * 2;

interface Effect { x: number; y: number; tx: number; ty: number; age: number; total: number; scale: number; colour: number; kind: 'dirt' | 'dust' | 'ripple' | 'spark' }
const newEffect = (): Effect => ({ x: 0, y: 0, tx: 0, ty: 0, age: 0, total: 0, scale: 0, colour: 0, kind: 'dust' });

export class Digger extends MiniGameBase<'digger'> {
  private readonly project = projector(diggerArt.camera);
  private readonly motion = createMotion(diggerArt.places, diggerArt.deck);
  private readonly life = newLifeFrame();
  private readonly layout = LAYOUTS.digger;
  private readonly river = this.layout.hits.river ?? riverPolygon(this.project);
  private readonly effects = Array.from({ length: V.particle.max }, newEffect);
  private readonly feedback = Object.fromEntries(TAP_ACTORS.map((id) => [id, { until: 0, hint: false }])) as Record<TapActor, { until: number; hint: boolean }>;
  private readonly finger = { ...noPoint };
  private readonly projected = { ...noPoint };
  private readonly source = cueVector();
  private readonly destination = cueVector();
  private readonly position = cueVector();
  private readonly velocity = cueVector();
  private readonly emission: ToyParticleEmission = { at: this.position, velocity: this.velocity, size: 0, lifeMs: 0 };
  private readonly fromPx = { ...noPoint };
  private readonly toPx = { ...noPoint };
  private readonly sling = { ...noPoint };
  private readonly pourStart = cueVector();
  private readonly pourEnd = cueVector();
  private rand = Math.random;
  private controller: DiggerController | undefined;
  private state: DiggerSite | undefined;
  private current: DiggerMove | undefined;
  private frame: Choreography | undefined;
  private stage: ToyStage | undefined;
  private display: DiggerRender | undefined;
  private fallback: DiggerRender | undefined;
  private particles: ToyParticles | undefined;
  private road: GameObjects.Image | undefined;
  private graphics: GameObjects.Graphics | undefined;
  private groundGlow: GameObjects.Graphics | undefined;
  private clock = 0;
  private fingerUntil = 0;
  private effectIndex = 0;
  private glowSince = 0;
  private surpriseScoop = 0;
  private pourLeft = 0;
  private pourCount = 0;
  private pouringFromDump = false;
  private emitAt = 0;
  private paused = false;
  private advancing = false;
  private visit = 0;
  private prompt: string | undefined;
  private outerMusic: string | undefined;

  constructor() { super('digger'); }

  protected build(): void {
    this.startFreePlay();
    this.reduced = prefersReducedMotion(window);
    this.cameras.main.setBackgroundColor(Tokens.colors.sky.css);
    this.visit++;
    this.paused = false;
    this.clock = this.fingerUntil = this.pourLeft = 0;
    this.current = this.state = this.frame = undefined;
    for (const effect of this.effects) effect.total = 0;
    for (const id of TAP_ACTORS) this.feedback[id].until = 0;
    this.rand = mulberry32(questionSeed(this.seed, V.idle.rngSlot));
    const restored = resumeDigger(this.resumeAt);
    const resume = restored ? this.resumeAt : null;
    this.surpriseScoop = restored?.surpriseScoop ?? 0;
    if (resume) this.acceptResume();
    this.outerMusic = audio.musicId;
    audio.fadeOutMusic(timing.diggerMusicFadeMs);

    this.road = undefined;
    for (const { plate, ref } of screenBackgrounds('digger')) {
      if (!ref || !this.textures.exists(ref.key)) continue;
      const isRoad = plate === 'road-flat';
      const image = this.add.image(0, 0, ref.key).setOrigin(0).setDepth(isRoad ? V.depth.road : V.depth.site);
      image.setDisplaySize(this.layout.design.width, this.layout.design.height);
      if (isRoad) this.road = image;
    }
    this.graphics = this.add.graphics().setDepth(V.depth.effects);
    this.groundGlow = this.add.graphics().setDepth(V.depth.hint);
    this.display = this.fallback = makeSpriteRender(this, this.layout, this.project, diggerArt.places);

    let opening: 'prompt' | 'invite' | undefined = resume ? undefined : 'prompt';
    const controller = createDiggerController({
      rng: this.rand, resume, reduced: this.reduced,
      audio: {
        say: (line) => audio.say(line),
        sfx: (sound, target) => {
          audio.note(sound, V.hit.pointers + V.particle.reducedDust);
          if (this.current?.name === 'convoy' && target && this.isMachine(target) && sound === DIGGER_SFX.honk) {
            this.feedback[target].until = this.clock + timing.diggerTapMs;
            this.dustAt(target);
          }
          if (sound === DIGGER_SFX.clack) { this.poseNow(); this.clack(); }
        },
        setPrompt: (id) => { this.prompt = id; audio.setPrompt(id); },
        get voiceBusy() { return audio.voiceBusy; },
      },
      view: {
        site: (state) => {
          if (this.current?.progress === 1) this.current = undefined;
          if (!state.revealedSurprise) this.surpriseScoop = 0;
          else if (!this.state?.revealedSurprise && this.current?.name === 'scoop') this.surpriseScoop = this.current.number;
          if (this.state?.nextTarget !== state.nextTarget) this.glowSince = this.clock;
          this.state = state;
          if (!this.advancing) this.poseNow();
        },
        move: (move) => { opening = undefined; this.current = move; if (!this.advancing) this.poseNow(); },
        react: (target, reaction) => this.reactTo(target, reaction),
        hint: (target, kind) => {
          this.glowSince = this.clock;
          if (kind === 'bounce') {
            this.feedback[target].until = this.clock + timing.diggerTapMs;
            this.feedback[target].hint = true;
          }
        },
        dirt: (from, clumps) => this.startPour(from, clumps),
      },
    });
    this.controller = controller;
    const router = createTapRouter(this, { multiTouch: { pointers: V.hit.pointers } });
    router.add({ contains: () => true, isEnabled: () => !this.paused, onPress: (point) => this.tap(point) });

    const speakOpening = (): void => {
      if (!opening || audio.voiceBusy) return;
      if (opening === 'prompt' && this.prompt) {
        opening = 'invite';
        audio.say(this.prompt);
      } else {
        opening = undefined;
        this.inviteParent();
      }
    };
    bus.scoped(this).on('speech:ended', speakOpening);
    this.events.on('pause', this.pauseStage, this).on('sleep', this.pauseStage, this)
      .on('resume', this.resumeStage, this).on('wake', this.resumeStage, this);
    this.events.once('shutdown', this.close, this);
    controller.start();
    speakOpening();
    this.startStage();
  }

  protected progress(): DiggerProgress { return this.controller?.progress() ?? freshProgress; }

  protected override leaveSnapshot(): Snapshot<'digger'> | undefined {
    return this.controller?.hasProgress ? this.snapshot() : undefined;
  }

  override update(_time: number, delta: number): void {
    if (!this.controller || this.paused) return;
    const dt = Math.min(delta, timing.diggerMaxFrameMs);
    this.clock += dt;
    const previous = this.current;
    this.advancing = true;
    this.controller.update(dt);
    this.advancing = false;
    this.poseNow();
    if (!this.reduced && previous?.name === 'scoop' && this.current?.name === 'scoop' && this.current.number === previous.number) {
      for (const cue of V.scoop.crumbs) if (previous.progress < cue && this.current.progress >= cue) this.dropCrumb();
    }
    while (this.pourLeft > 0 && this.clock >= this.emitAt) this.pour();
    this.drawEffects(dt);
    this.stage?.update(dt);
  }

  private startStage(): void {
    // Phaser already probed the browser. Do not ask Three to log an error for a known Canvas-only device.
    if (this.game?.renderer && !('gl' in this.game.renderer)) {
      console.warn('digger: WebGL unavailable — playing the fallback sprites');
      return;
    }
    const models: Record<string, ArrayBuffer> = {};
    for (const { model, key } of DIGGER_BINARIES) {
      const bytes: unknown = this.cache.binary.get(key);
      if (!(bytes instanceof ArrayBuffer)) {
        console.warn(`digger: missing ${key} — playing the fallback sprites`);
        return;
      }
      models[model] = bytes;
    }
    const visit = this.visit;
    void createToyStage(this, models, { camera: diggerArt.camera, ...diggerArt.stageOptions }).then((stage) => {
      if (!stage) return;
      if (visit !== this.visit || !this.controller) { stage.dispose(); return; }
      try {
        const renderer = makeStageRender(stage, diggerArt.poses);
        const palette = V.palette.dirt.map((value) => `#${value.toString(V.math.hex)}`);
        this.particles = stage.particles({ max: V.particle.max, model: 'clump', colours: palette });
        stage.image.setDepth(V.depth.actors);
        stage.setPaused(this.paused);
        this.stage = stage;
        this.display = renderer;
        this.poseNow();
        this.fallback?.setVisible(false);
      } catch (error) {
        stage.dispose();
        this.stage = this.particles = undefined;
        this.display = this.fallback;
        console.warn('digger: 3D props unavailable — playing the fallback sprites', error);
      }
    }).catch((error: unknown) => console.warn('digger: 3D unavailable — playing the fallback sprites', error));
  }

  private pauseStage(): void { this.paused = true; this.stage?.setPaused(true); }
  private resumeStage(): void { this.paused = false; this.stage?.setPaused(false); }

  private close(): void {
    this.visit++;
    this.controller = undefined;
    this.events.off('pause', this.pauseStage, this).off('sleep', this.pauseStage, this)
      .off('resume', this.resumeStage, this).off('wake', this.resumeStage, this);
    audio.stopNotes();
    if (this.prompt) audio.clearPrompt(this.prompt);
    this.prompt = undefined;
    if (this.outerMusic !== undefined) audio.music(this.outerMusic, timing.diggerMusicFadeMs);
    this.outerMusic = undefined;
    this.stage?.dispose();
    this.stage = this.display = this.fallback = this.particles = this.road = this.graphics = this.groundGlow = undefined;
  }

  private isMachine(target: DiggerTarget): target is DiggerMachine { return DIGGER_MACHINES.some((id) => target === id); }

  private tap(point: Point): void {
    this.finger.x = point.x;
    this.finger.y = point.y;
    this.fingerUntil = this.clock + timing.diggerLookMs;
    const target = this.pick(point);
    this.controller?.tap(target);
    this.poseNow();
  }

  /** Actual model/sprite bounds follow moving targets; authored hulls are the idle targets only. */
  private pick(point: Point): DiggerTarget {
    let best: TapActor | undefined;
    let bestScore = Infinity;
    for (const id of TAP_ACTORS) {
      const rect = this.display?.hit(id);
      if (rect && paddedHit(rect, point)) {
        const middleX = rect.x + rect.w / 2;
        const middleY = rect.y + rect.h / 2;
        const score = (point.x - middleX) ** 2 + (point.y - middleY) ** 2;
        if (score < bestScore) { best = id; bestScore = score; }
      } else if (!this.current && this.state?.step === 'dig') {
        const hull = this.layout.hits[id === 'truck' ? 'dump-truck' : id];
        if (hull && pointInPolygon(point, hull) && best === undefined) best = id;
      }
    }
    return best ?? (pointInPolygon(point, this.river) ? 'river' : 'ground');
  }

  private poseNow(): void {
    if (!this.state || !this.display) return;
    const frame = this.frame = this.motion.sample(this.state, this.current, this.surpriseScoop);
    const hint = this.hintTarget();
    const glow = this.glowBeat();
    let index = 0;
    for (const id of actorIds) {
      const life = this.life[id];
      const beat = (this.clock + index++ * timing.diggerBlinkStaggerMs) / timing.diggerBreathMs;
      const blink = (this.clock + index * timing.diggerBlinkStaggerMs) / timing.diggerBlinkMs;
      const key = id as TapActor;
      const feedback = this.feedback[key];
      const impulse = feedback && feedback.until > this.clock ? 1 - (feedback.until - this.clock) / timing.diggerTapMs : 1;
      const responding = impulse > 0 && impulse < 1;
      const reduced = this.reduced;
      life.wink = blink % 1 < V.idle.lidShare;
      life.breathe = reduced ? -V.feedback.nod * pulse(impulse) : Math.sin(beat * circle) * V.idle.breathe;
      life.hop = reduced || !responding || id === 'pile' || id === 'shiba' ? 0 : pulse(impulse) * (feedback?.hint ? V.feedback.hop : V.idle.bounce + V.feedback.hop);
      if (id === hint && !reduced) life.breathe -= V.feedback.glowSquash * glow;
      if (id === 'truck') life.hop += frame.spring;
      life.tilt = reduced || !responding || feedback?.hint ? 0 : pulse(impulse) * Math.sin(impulse * circle * V.feedback.wiggles) * V.feedback.wiggle;
      this.project(frame.at[id].x, frame.at[id].y, frame.at[id].z, this.projected);
      life.look = this.fingerUntil > this.clock ? Math.sign(this.finger.x - this.projected.x) * V.idle.look * range(this.fingerUntil - this.clock, 0, timing.diggerLookMs) : 0;
      life.wave = id === 'shiba' && (responseOrConvoy(responding, this.current)) ? V.idle.paw * (1 + (reduced ? 0 : Math.sin(beat * circle))) : 0;
      life.tail = reduced ? 0 : V.idle.look * Math.sin(beat * circle);
    }
    this.display.apply(frame, this.life);
    this.revealRoad(frame);
  }

  private revealRoad(frame: Choreography): void {
    const road = this.road;
    if (!road) return;
    if (this.current?.name === 'reset') {
      road.setVisible(frame.road > 0).setAlpha(frame.road).setCrop();
      return;
    }
    let share = frame.road === 0 ? 0 : mix(V.roll.revealFloor, V.roll.revealFinal, frame.road);
    if (this.state?.passes === V.rest.full) share = 1;
    if (frame.roadAtDrum || (this.state?.step === 'roll' && frame.road > 0)) {
      const marker = this.destination;
      if (!this.display?.point('drum', marker)) {
        const roller = frame.at.roller;
        marker[0] = roller.x + Math.sin(roller.yaw) * V.roll.drumOffset;
        marker[1] = roller.y - Math.cos(roller.yaw) * V.roll.drumOffset;
      }
      this.project(marker[0], marker[1], frame.at.roller.z, this.projected);
      share = range(this.projected.x, 0, this.layout.design.width);
    }
    road.setVisible(share > 0).setAlpha(1).setCrop(0, 0, road.frame.width * share, road.frame.height);
  }

  private reactTo(target: DiggerTarget, reaction: DiggerReaction): void {
    if (target !== 'river' && target !== 'ground') {
      this.feedback[target].until = this.clock + timing.diggerTapMs;
      this.feedback[target].hint = false;
    }
    const { x, y } = this.finger;
    this.effect(reaction === 'ripple' ? 'ripple' : 'spark', x, y, x, y, timing.diggerTapMs, 1, reaction === 'ripple' ? V.palette.ripple : V.palette.sparkle);
    if (reaction === 'puff') this.dust(x, y);
  }

  private clack(): void {
    if (!this.frame || !this.current) return;
    const id = `span_${this.current.number}` as 'span_1' | 'span_2' | 'span_3';
    const { x, y, z } = this.frame.at[id];
    this.project(x, y, z, this.projected);
    this.effect('ripple', this.projected.x, this.projected.y, this.projected.x, this.projected.y, timing.diggerRippleMs, 1, V.palette.ripple);
  }

  private dustAt(id: TapActor): void {
    const where = this.frame?.at[id];
    if (!where) return;
    this.project(where.x, where.y, where.z, this.projected);
    this.dust(this.projected.x, this.projected.y);
  }

  private dust(x: number, y: number): void {
    const count = this.reduced ? V.particle.reducedDust : V.particle.dust;
    for (let index = 0; index < count; index++) {
      const drift = (this.rand() - .5) * V.feedback.ring;
      this.effect('dust', x, y, x + drift, y - Math.abs(drift), timing.diggerDustMs, this.rand() + .5, V.palette.dust);
    }
  }

  private effect(kind: Effect['kind'], x: number, y: number, tx: number, ty: number, total: number, scale: number, colour: number, delay = 0): void {
    const effect = this.effects[this.effectIndex]!;
    this.effectIndex = (this.effectIndex + 1) % this.effects.length;
    effect.x = x; effect.y = y; effect.tx = tx; effect.ty = ty; effect.age = -delay;
    effect.total = total; effect.kind = kind; effect.scale = scale; effect.colour = colour;
  }

  private startPour(from: 'truck' | 'excavator', clumps: number): void {
    this.poseNow();
    const frame = this.frame;
    if (!frame) return;
    const scoop = from === 'excavator';
    const source = this.pourStart;
    const target = this.pourEnd;
    const bucket = frame.at[from];
    const destination = frame.at[scoop ? 'truck' : 'hole'];
    if (!this.display?.point(scoop ? 'bucket' : 'tailgate', source)) {
      source[0] = bucket.x; source[1] = bucket.y; source[2] = bucket.z + V.particle.fallbackSource;
    }
    if (!scoop) source[2] += V.particle.dumpLip;
    if (!scoop || !this.display?.point('bed', target)) {
      target[0] = destination.x; target[1] = destination.y;
      target[2] = destination.z + (scoop ? V.particle.fallbackBed : 0);
    }
    target[2] = scoop ? target[2] + frame.bedLoad * V.particle.loadFloor : V.particle.holeFloor;
    this.project(source[0], source[1], source[2], this.fromPx);
    this.project(target[0], target[1], target[2], this.toPx);
    if (!this.stage) {
      const startRect = this.display?.hit(from);
      const bed = scoop ? this.display?.hit('truck') : undefined;
      if (startRect) {
        const joint = scoop ? V.fallback.bucket : V.fallback.tipper;
        this.fromPx.x = startRect.x + startRect.w * joint[0];
        this.fromPx.y = startRect.y + startRect.h * joint[1];
      }
      if (bed) {
        this.toPx.x = bed.x + bed.w * V.fallback.truckBed[0];
        this.toPx.y = bed.y + bed.h * V.fallback.truckBed[1];
      }
    }
    this.pouringFromDump = !scoop;
    this.pourLeft = this.pourCount = clumps;
    this.emitAt = this.clock;
  }

  private pour(): void {
    const dump = this.pouringFromDump;
    const duration = dump ? timing.diggerDumpPourMs : timing.diggerScoopPourMs;
    this.emitAt += duration / Math.max(1, this.pourCount - 1) / (this.current?.speed ?? 1);
    this.pourLeft--;
    const source = this.pourStart;
    const target = this.destination;
    const scatter = dump ? V.particle.dumpScatter : V.particle.scatter;
    const edge = dump && !this.reduced && this.rand() > V.particle.dumpEdge;
    const scatterX = (this.rand() - .5) * scatter * (edge ? V.particle.edgeReach : 1);
    const scatterY = (this.rand() - .5) * scatter * (edge ? V.particle.edgeReach : 1);
    target[0] = this.pourEnd[0] + scatterX;
    target[1] = this.pourEnd[1] + scatterY;
    target[2] = dump ? mix(V.particle.holeFloor, V.particle.maxFillFloor, this.frame?.hole ?? 0) : this.pourEnd[2];
    const size = (dump ? V.particle.dumpSize : V.particle.size) * (V.particle.small + this.rand() * V.particle.variety);
    const colour = Math.floor(this.rand() * V.palette.dirt.length);
    const flight = (dump ? timing.diggerDumpFlightMs : timing.diggerScoopFlightMs) * (1 + (this.rand() - .5) * V.particle.flightVariety);
    const roll = dump && !this.reduced ? timing.diggerDumpRollMs * (edge ? 2 : 1) : 0;
    if (this.particles) {
      this.position[0] = source[0]; this.position[1] = source[1]; this.position[2] = source[2];
      if (dump) {
        this.position[1] += (this.rand() - .5) * V.particle.dumpSourceJitter;
        this.position[2] += (this.rand() - .5) * V.particle.dumpSourceJitter;
      }
      this.clump(flight, roll, size, colour);
    } else {
      this.effect('dirt', this.fromPx.x, this.fromPx.y, this.toPx.x + scatterX * V.particle.pixelSize, this.toPx.y + scatterY * V.particle.pixelSize, flight + roll, size / V.particle.size, V.palette.dirt[colour]!);
    }
    const sent = this.pourCount - this.pourLeft;
    const dustAt = dump && !this.reduced ? V.particle.dumpDustEvery : V.particle.scoopDustEvery;
    if (sent % dustAt === 0) {
      const drift = (this.rand() - .5) * V.particle.dustSpread;
      const scale = dump && !this.reduced ? V.particle.dumpDustScale : V.particle.scoopDustScale;
      this.effect('dust', this.toPx.x + scatterX * V.particle.pixelSize, this.toPx.y,
        this.toPx.x + drift, this.toPx.y - V.particle.dustRise, dump ? timing.diggerDumpDustMs : timing.diggerDustMs, scale, V.palette.dust, flight);
    }
  }

  private clump(flight: number, roll: number, size: number, colour: number): void {
    const seconds = flight / V.math.msPerSecond;
    const target = this.destination;
    this.velocity[0] = (target[0] - this.position[0]) / seconds;
    this.velocity[1] = (target[1] - this.position[1]) / seconds;
    this.velocity[2] = (target[2] - this.position[2]) / seconds + V.particle.gravity * seconds / 2;
    this.emission.gravity = V.particle.gravity;
    this.emission.floorZ = target[2];
    this.emission.bounce = this.reduced ? 0 : V.particle.bounce;
    this.emission.lifeMs = flight + roll;
    this.emission.size = size;
    this.emission.colour = colour;
    this.particles?.emit(this.emission);
  }

  private dropCrumb(): void {
    if (!this.particles || !this.display?.point('bucket', this.position)) return;
    this.destination[0] = this.position[0] + (this.rand() - .5) * V.particle.scatter;
    this.destination[1] = this.position[1] + (this.rand() - .5) * V.particle.scatter;
    this.destination[2] = 0;
    this.clump(timing.diggerDumpFlightMs, 0, V.particle.crumbSize, 1);
  }

  private hintTarget(): TapActor | undefined {
    const target = this.state?.nextTarget;
    return target === 'excavator' ? 'pile' : target ?? undefined;
  }

  private glowBeat(): number {
    return this.reduced ? 0 : pulse((this.clock - this.glowSince) % timing.diggerGlowMs / timing.diggerGlowMs);
  }

  private drawEffects(dt: number): void {
    const graphics = this.graphics;
    if (!graphics) return;
    graphics.clear();
    this.groundGlow?.clear();
    const carried = this.frame?.carried;
    if (carried && this.frame) {
      const span = this.frame.at[carried];
      const hook = this.source;
      if (!this.display?.point('hook', hook)) {
        hook[0] = span.x; hook[1] = span.y; hook[2] = span.z + V.rest.spanOffset;
      }
      this.project(hook[0], hook[1], hook[2], this.sling);
      graphics.lineStyle(V.feedback.line, V.palette.sling, 1);
      for (let side = -1; side <= 1; side += 2) {
        const reach = side * V.rest.slingDx;
        this.project(hook[0] + Math.sin(span.yaw) * reach, hook[1] - Math.cos(span.yaw) * reach, hook[2] - V.rest.spanOffset + V.rest.slingTop, this.projected);
        graphics.lineBetween(this.sling.x, this.sling.y, this.projected.x, this.projected.y);
      }
    }
    const next = this.hintTarget();
    if (next && this.frame && this.groundGlow) {
      const at = this.frame.at[next];
      this.project(at.x, at.y, 0, this.projected);
      const beat = this.glowBeat();
      const glow = this.reduced ? V.feedback.glowReduced : V.feedback.glowBase + V.feedback.glowPulse * beat;
      for (let layer = 0; layer < V.feedback.glowLayers; layer++) {
        const share = layer / V.feedback.glowLayers;
        const size = 2 * (1 + beat * V.feedback.glowStretch) * mix(1, V.feedback.glowCore, share);
        this.groundGlow.fillStyle(V.palette.glow, V.feedback.glowAlpha * glow * (1 - share))
          .fillEllipse(this.projected.x, this.projected.y, V.feedback.glowRx * size, V.feedback.glowRy * size);
      }
    }
    for (const effect of this.effects) {
      if (effect.age >= effect.total) continue;
      if (effect.age < 0) { effect.age += dt; continue; }
      const share = effect.age / effect.total;
      const alpha = 1 - share;
      const { x, y, tx, ty, kind, colour, scale } = effect;
      if (kind === 'spark' || kind === 'ripple') {
        const extent = kind === 'ripple' ? V.feedback.ring : V.feedback.spark;
        const radius = mix(V.feedback.spark, extent, this.reduced ? 1 : share) * scale;
        const height = kind === 'ripple' ? radius : radius * 2;
        graphics.lineStyle(V.feedback.line, colour, alpha).strokeEllipse(x, y, radius * 2, height);
      } else {
        const arc = kind === 'dirt' && !this.reduced ? V.feedback.spark * pulse(share) : 0;
        graphics.fillStyle(colour, kind === 'dirt' ? 1 : alpha * V.feedback.dustAlpha)
          .fillCircle(mix(x, tx, share), mix(y, ty, share) - arc, V.particle.pixelSize * scale * (kind === 'dirt' ? 1 : mix(V.feedback.dustStart, 1, share)));
      }
      effect.age += dt;
    }
  }
}

function responseOrConvoy(responding: boolean, move: DiggerMove | undefined): boolean {
  return responding || move?.name === 'convoy';
}

/** Same two banks as the plate, in design space; no GL context or picking pass is needed. */
function riverPolygon(project: ReturnType<typeof projector>): Point[] {
  const { xLeft, xRight, minY, maxY, step, z, bend, rate, ripple, rate2, eastBank, eastRate } = V.river;
  const left: Point[] = [];
  const right: Point[] = [];
  for (let y = minY; y <= maxY; y += step) {
    const wave = -bend * Math.tanh(y * rate) + ripple * Math.sin(y * rate2);
    const west = { x: 0, y: 0 };
    const east = { x: 0, y: 0 };
    project(xLeft + wave, y, z, west);
    project(xRight + wave + eastBank * Math.sin(y * eastRate), y, z, east);
    left.push(west);
    right.unshift(east);
  }
  return left.concat(right);
}
