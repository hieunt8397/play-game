// Lính cứu hỏa: a free-play island ride. The model owns progression; the scene presents it in 3D or sprites.
import { CANVAS, type GameObjects } from 'phaser';
import { assets, FIRE_TRUCK_LINES, FIRE_TRUCK_SFX, plateKey, VISUAL as V } from '../../content/games/fire-truck.ts';
import type { Point } from '../../content/layout-types.ts';
import { LAYOUTS } from '../../content/layouts.ts';
import type { Snapshot } from '../../content/types.ts';
import { audio } from '../../core/audio-director.ts';
import { bus } from '../../core/bus.ts';
import { createTapRouter } from '../../core/input/tap-router.ts';
import { createTapTarget } from '../../core/input/tap-target.ts';
import { prefersReducedMotion } from '../../core/reduced-motion.ts';
import { mulberry32, questionSeed } from '../../core/rng.ts';
import { Tokens } from '../../core/tokens.ts';
import { createToyStage } from '../../core/toy-stage.ts';
import { MiniGameBase } from '../mini-game-base.ts';
import { choreograph, createPose, HEIGHT, targetAt, TAU, WIDTH } from './choreography.ts';
import { FireEffects } from './effects.ts';
import { TravelPlate } from './plates.ts';
import { createFireTruckController, type FireTruckController, type FireTruckProgress, type FireTruckSnapshot } from './model.ts';
import { SpritePicture } from './sprites.ts';
import { ART, flameKeys, picturePoints, WorldPicture } from './world.ts';

const LAYOUT = LAYOUTS['fire-truck'];
const M = Tokens.Timing;
const PROMPT = FIRE_TRUCK_LINES.bellHint;
const PROMPTS = { station: PROMPT, spray: FIRE_TRUCK_LINES.sprayHint, ladder: FIRE_TRUCK_LINES.ladderHint } as const;

export class FireTruck extends MiniGameBase<'fire-truck'> {
  private controller: FireTruckController | undefined;
  private state: FireTruckSnapshot | undefined;
  private readonly pose = createPose();
  private points = picturePoints();
  private fx: FireEffects | undefined;
  private water: GameObjects.Graphics | undefined;
  private rainbow: GameObjects.Image | undefined;
  private sprites: SpritePicture | undefined;
  private world: WorldPicture | undefined;
  private station: TravelPlate | undefined;
  private stationFront: GameObjects.Image | undefined;
  private rescue: TravelPlate | undefined;
  private town: GameObjects.TileSprite | undefined;
  private road: GameObjects.TileSprite | undefined;
  private music: string | undefined;
  private prompt: string | undefined;
  private paused = false;
  private visit = 0;
  private opening: 'prompt' | 'invite' | undefined;

  constructor() { super('fire-truck'); }

  protected build(): void {
    this.startFreePlay();
    this.reduced = prefersReducedMotion(window);
    this.cameras.main.setBackgroundColor(Tokens.colors.sky.css);
    this.points = picturePoints();
    this.fx = new FireEffects(this.reduced, this.points.hits);
    this.paused = false;
    this.prompt = undefined;
    this.music = audio.musicId;
    audio.fadeOutMusic(M.fireTruckMusicFadeMs);
    this.makePlates();
    this.sprites = new SpritePicture(this, this.points, LAYOUT);
    this.water = this.add.graphics().setDepth(V.depth.effects);

    this.controller = createFireTruckController({
      rng: mulberry32(questionSeed(this.seed, V.rngSlot)), reduced: this.reduced, resume: this.resumeAt,
      audio: {
        get voiceBusy() { return audio.voiceBusy; },
        say: (id) => { audio.say(id); },
        sfx: (id) => {
          // A siren tap replaces, rather than layers onto, the previous toy siren.
          if (id === FIRE_TRUCK_SFX.siren) audio.note(id, 1);
          else audio.sfx(id);
        },
      },
      view: {
        render: (state) => { this.state = state; },
        cue: (cue) => { if (this.state) this.fx?.cue(cue, this.state.step); },
      },
    });

    const router = createTapRouter(this, { multiTouch: { pointers: V.pointerCount } });
    this.attachReactions(router);
    createTapTarget(router, { area: { contains: () => true }, onPress: (at) => this.press(at) });
    this.events.on('pause', this.pause, this).on('sleep', this.pause, this);
    this.events.on('resume', this.wake, this).on('wake', this.wake, this);
    this.events.once('shutdown', this.close, this).once('destroy', this.close, this);
    this.opening = this.resumeAt === null ? 'prompt' : undefined;
    bus.scoped(this).on('speech:ended', () => this.tryOpening());
    this.controller.start();
    this.paint(0);
    this.tryOpening();
    void this.start3d(++this.visit);
  }

  private press(at: Point): void {
    if (!this.state || this.paused) return;
    this.controller?.tap({ at, target: targetAt(at, this.state, this.points.hits, LAYOUT) });
  }

  protected progress(): FireTruckProgress { return this.controller!.progress(); }
  protected override leaveSnapshot(): Snapshot<'fire-truck'> | undefined { return this.controller ? this.snapshot() : undefined; }

  override update(_time: number, delta: number): void {
    if (this.paused || !this.fx) return;
    this.fx.clock += delta;
    this.tryOpening();
    this.controller?.update(delta);
    this.paint(delta);
  }

  private tryOpening(): void {
    if (!this.opening || this.paused) return;
    if (this.state?.step.phase !== 'station') { this.opening = undefined; return; }
    if (audio.voiceBusy) return;
    if (this.opening === 'prompt') {
      this.opening = 'invite';
      this.controller?.restartIdle();
      audio.say(PROMPT);
    } else {
      this.opening = undefined;
      this.inviteParent();
    }
  }

  private makePlates(): void {
    this.image('drive-sky', V.depth.back);
    this.town = this.strip('drive-town', V.depth.town);
    this.road = this.strip('drive-road', V.depth.road);
    this.station = new TravelPlate(this, true);
    this.rescue = new TravelPlate(this, false);
    this.rainbow = this.image('rainbow', V.depth.rainbow);
    this.stationFront = this.image('station-front', V.depth.front);
    const house = this.points.hits.house!;
    house.x = V.p.house[0]; house.y = V.p.house[1];
    for (const key of flameKeys) {
      const at = LAYOUT.anchors[key];
      if (at) Object.assign(this.points.hits[key]!, at);
    }
  }

  private image(name: string, depth: number): GameObjects.Image | undefined {
    const key = plateKey(name);
    return this.textures.exists(key) ? this.add.image(0, 0, key).setOrigin(0).setDisplaySize(WIDTH, HEIGHT).setDepth(depth) : undefined;
  }

  private strip(name: string, depth: number): GameObjects.TileSprite | undefined {
    const key = plateKey(name);
    return this.textures.exists(key) ? this.add.tileSprite(0, 0, WIDTH, HEIGHT, key).setOrigin(0).setDepth(depth) : undefined;
  }

  private paint(delta: number): void {
    const { state, fx } = this;
    if (!state || !fx) return;
    const phase = state.step.phase;
    const prompt = phase === 'station' || phase === 'spray' || phase === 'ladder' ? PROMPTS[phase] : undefined;
    if (prompt !== this.prompt) {
      if (prompt) audio.setPrompt(prompt);
      else if (this.prompt) audio.clearPrompt(this.prompt);
      this.prompt = prompt;
    }
    const pose = this.pose;
    choreograph(pose, state, fx.clock, this.reduced);
    this.station?.place(pose.stationX, pose.station > 0);
    this.stationFront?.setVisible(pose.station > 0).setX(pose.stationX);
    this.rescue?.place(pose.rescueX, pose.rescue > 0);
    if (this.rainbow) {
      const reveal = Math.min(WIDTH, Math.ceil(WIDTH * pose.rainbow));
      const visible = pose.rescue > 0 && reveal > 0;
      this.rainbow.setVisible(visible).setX(pose.rescueX);
      if (visible) {
        this.rainbow.setCrop(0, 0, reveal, HEIGHT);
        const shimmer = this.reduced ? 0 : V.rainbow.shimmer * (1 + Math.sin(fx.clock / M.fireTruckRainbowShimmerMs * TAU));
        this.rainbow.setAlpha(1 - shimmer);
      }
    }
    this.town?.setTilePosition(pose.scroll * V.drive.townParallax, 0);
    this.road?.setTilePosition(pose.scroll, 0);
    this.points.hits.house!.visible = pose.rescue > 0;

    if (this.world) {
      this.world.draw(state, pose, fx, delta, this.reduced);
      this.world.stage.update(delta);
    } else this.sprites?.draw(state, pose, fx, this.reduced);
    fx.sync(state.step);
    if (this.water) {
      fx.draw(this.water, this.points.nozzle);
      if (pose.beacon > 0) {
        this.water.fillStyle(V.ink.sun, V.effect.light * pose.beacon);
        for (const point of this.points.beacons) {
          this.water.fillCircle(point.x, point.y, V.effect.beaconRadius);
        }
      }
    }
  }

  private async start3d(visit: number): Promise<void> {
    if (this.game?.renderer?.type === CANVAS) {
      console.warn('fire-truck: WebGL is unavailable — playing with sprites');
      return;
    }
    const models: Record<string, ArrayBuffer> = {};
    for (const asset of assets.binaries ?? []) {
      const bytes = this.cache.binary.get(asset.key) as unknown;
      if (!(bytes instanceof ArrayBuffer)) {
        console.warn(`fire-truck: ${asset.key} is missing — playing with sprites`);
        return;
      }
      models[asset.key.slice(asset.key.lastIndexOf('.') + 1)] = bytes;
    }
    try {
      const stage = await createToyStage(this, models, { pixelRatio: V.renderRatio, ...ART.stageOptions, camera: ART });
      if (!stage) return;
      if (this.visit !== visit) { stage.dispose(); return; }
      this.installWorld(stage);
    } catch (error) {
      console.warn('fire-truck: the 3D rig is unavailable — playing with sprites', error);
    }
  }

  private installWorld(stage: NonNullable<Awaited<ReturnType<typeof createToyStage>>>): void {
    try {
      const world = new WorldPicture(stage, this.points);
      if (this.state && this.fx) world.draw(this.state, this.pose, this.fx, 0, this.reduced);
      if (!this.paused) stage.update(0);
      stage.setPaused(this.paused);
      this.world = world;
      this.sprites?.hide();
    } catch (error) {
      stage.dispose();
      throw error;
    }
  }

  private pause(): void { this.paused = true; this.world?.stage.setPaused(true); audio.stopNotes(); }
  private wake(): void { this.paused = false; this.world?.stage.setPaused(false); }

  private close(): void {
    this.visit++;
    this.events.off('pause', this.pause, this).off('sleep', this.pause, this);
    this.events.off('resume', this.wake, this).off('wake', this.wake, this).off('destroy', this.close, this);
    this.controller?.stop();
    this.controller = undefined;
    this.opening = undefined;
    this.state = undefined;
    this.fx = undefined;
    audio.stopNotes();
    if (this.prompt) audio.clearPrompt(this.prompt);
    if (this.music !== undefined) audio.music(this.music, M.fireTruckMusicFadeMs);
    this.music = this.prompt = undefined;
    this.world?.stage.dispose();
    this.world = undefined;
    this.sprites = undefined;
    this.station?.destroy();
    this.rescue?.destroy();
    this.station = this.rescue = undefined;
    this.rainbow = undefined;
    this.water = undefined;
  }
}
