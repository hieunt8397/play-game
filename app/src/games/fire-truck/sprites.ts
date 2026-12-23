import type { GameObjects, Scene } from 'phaser';
import { ATLAS, FLAME_SLOTS, PARKED_TRUCK, PLACE, VISUAL as V, frame } from '../../content/games/fire-truck.ts';
import type { Point, ScreenLayout } from '../../content/layout-types.ts';
import type { Placement } from '../../core/toy-stage.ts';
import { Tokens } from '../../core/tokens.ts';
import { beat, ease, makeProjector, mix, part, TAU, type ShowPose } from './choreography.ts';
import type { FireEffects } from './effects.ts';
import type { FireTruckSnapshot } from './model.ts';
import { ART, carPlace, CAT_GROUND, dance, dogPlace, flameKeys, PIG, place, RESCUE, STATION, truckPlace, type PicturePoints } from './world.ts';

const S = V.sprites;
const M = Tokens.Timing;
const PALETTE = V.palette;
const spriteFrame = {
  asleep: frame('truck', 'asleep'), awake: frame('truck', 'awake'),
  ladder: ['ladder-1', 'ladder-2', 'ladder-3'].map((key) => frame('truck', key)),
  shiba: frame('shiba'), cheer: frame('shiba', 'cheer'), cat: frame('cat'), neighbour: frame('neighbour'),
  flames: ['1', '2', '3', '4', '5'].map((key) => frame('flame', key)),
  sneeze: frame('flame', 'sneezing'), car: frame('car'), bell: frame('bell'),
};
type Sprite = { image: GameObjects.Image; key: string };
type Trim = { spriteSourceSize?: { x: number; y: number; w: number; h: number }; sourceSize?: { w: number; h: number } };
const empty = (): Placement => ({ x: 0, y: 0, z: 0, yaw: 0, scale: 1 });

/** Pre-rendered actors run the same show when WebGL is unavailable (including while GLBs load). */
export class SpritePicture {
  private readonly truck: Sprite | undefined;
  private readonly parked: GameObjects.Image | undefined;
  private readonly dog: Sprite | undefined;
  private readonly cat: Sprite | undefined;
  private readonly ladderCap: Sprite | undefined;
  private readonly neighbour: Sprite | undefined;
  private readonly bell: Sprite | undefined;
  private readonly fires: (Sprite | undefined)[];
  private readonly cars: (Sprite | undefined)[];
  private readonly images: GameObjects.Image[] = [];
  private readonly door: GameObjects.Graphics;
  private readonly tools: GameObjects.Graphics;
  private readonly project = makeProjector(ART);
  private readonly first = empty();
  private readonly second = empty();
  private readonly at = empty();
  private readonly truckAt = empty();
  private readonly screen = { x: 0, y: 0 };
  private readonly referenceScale = this.project(RESCUE, this.screen);
  private readonly parkedBase = { x: 0, y: 0 };
  private readonly parkedScale = this.project(STATION, this.parkedBase);
  private readonly branch = { x: 0, y: 0 };
  private readonly floor = { x: 0, y: 0 };
  private readonly scene: Scene;
  private readonly points: PicturePoints;
  private readonly layout: ScreenLayout;

  constructor(scene: Scene, points: PicturePoints, layout: ScreenLayout) {
    this.scene = scene;
    this.points = points;
    this.layout = layout;
    this.door = scene.add.graphics().setDepth(V.depth.shutter);
    this.tools = scene.add.graphics().setDepth(V.depth.actors);
    this.truck = this.make(spriteFrame.asleep);
    if (scene.textures.exists(PARKED_TRUCK.asleep) && scene.textures.exists(PARKED_TRUCK.awake)) {
      const parked = scene.add.image(0, 0, PARKED_TRUCK.asleep).setDepth(V.depth.actors);
      if (parked.width && parked.height) {
        parked.setOrigin((this.parkedBase.x - S.parkedCrop.x) / parked.width, (this.parkedBase.y - S.parkedCrop.y) / parked.height);
        this.parked = parked;
        this.images.push(parked);
      } else parked.destroy();
    }
    this.dog = this.make(spriteFrame.shiba);
    this.cat = this.make(spriteFrame.cat);
    this.ladderCap = this.make(spriteFrame.ladder[0]!);
    this.neighbour = this.make(spriteFrame.neighbour);
    this.bell = this.make(spriteFrame.bell, false);
    this.fires = FLAME_SLOTS.map(() => this.make(spriteFrame.flames[0]!));
    this.cars = PLACE.cars.map(() => this.make(spriteFrame.car));
    this.project(place(PLACE.branch), this.branch);
    this.project(CAT_GROUND, this.floor);
  }

  private make(key: string, bottom = true, depth = V.depth.actors as number): Sprite | undefined {
    if (!this.scene.textures.exists(ATLAS) || !this.scene.textures.get(ATLAS).has(key)) return undefined;
    const image = this.scene.add.image(0, 0, ATLAS, key).setDepth(depth);
    const sprite = { image, key };
    this.setFrame(sprite, key, bottom);
    this.images.push(image);
    return sprite;
  }

  private setFrame(sprite: Sprite, key: string, bottom = true): void {
    sprite.image.setFrame(key);
    sprite.key = key;
    const data = sprite.image.frame.customData as Trim;
    const crop = data.spriteSourceSize;
    if (!crop) { sprite.image.setOrigin(0.5, bottom ? 1 : 0.5); return; }
    sprite.image.setOrigin((crop.x + crop.w / 2) / (data.sourceSize?.w ?? sprite.image.frame.realWidth),
      (crop.y + crop.h * (bottom ? 1 : 0.5)) / (data.sourceSize?.h ?? sprite.image.frame.realHeight));
  }

  private put(sprite: Sprite | undefined, key: string, x: number, y: number, scale: number, alpha: number, angle = 0, stretch = 1): void {
    if (!sprite) return;
    if (sprite.key !== key) this.setFrame(sprite, key);
    sprite.image.setPosition(x, y).setScale(scale, scale * stretch).setAlpha(alpha).setRotation(angle).setVisible(alpha > 0);
  }

  private hit(key: string, x: number, y: number, width: number, height: number, visible: boolean): void {
    const hit = this.points.hits[key]!;
    hit.x = x; hit.y = y; hit.w = width; hit.h = height; hit.visible = visible;
  }

  private anchor(key: string): Point { return this.layout.anchors[key] ?? this.screen; }

  draw(state: FireTruckSnapshot, pose: ShowPose, fx: FireEffects, reduced: boolean): void {
    this.door.clear(); this.tools.clear();
    const breath = 1 + V.idle.breath * Math.sin(fx.clock / M.fireTruckBreathMs * TAU);
    const road = pose.street;
    truckPlace(this.truckAt, this.first, this.second, pose);
    const projection = this.project(this.truckAt, this.screen);
    const depth = projection / this.referenceScale;
    const tx = this.screen.x, pivotY = this.screen.y;
    const heading = this.truckAt.yaw;
    this.at.x = this.truckAt.x;
    this.at.y = this.truckAt.y - S.truckGround * Math.max(Math.abs(Math.cos(heading)), Math.abs(Math.sin(heading)));
    this.at.z = this.truckAt.z;
    this.project(this.at, this.screen);
    const joy = dance(fx.clock, pose, V.idle.dancePhase.truck);
    const ty = this.screen.y - (pose.suspension + Math.abs(joy)) * V.drive.suspensionPx;
    const section = Math.ceil(pose.sections * (1 - pose.catDown)) || Number(pose.catBoard > 0);
    const ladder = section > 0 && pose.catExit < 1;
    const truckKey = pose.sleeping ? spriteFrame.asleep : ladder ? spriteFrame.ladder[section - 1]! : spriteFrame.awake;
    const truckScale = mix(S.truck, S.truckDrive, road) * depth * (ladder ? S.ladder : 1);
    const wobble = Math.max(-S.wobble, Math.min(S.wobble, pose.lean + joy * V.idle.lean));
    const front = !this.parked || pose.rescue > 0 ? 0 : pose.returning ? ease(part(pose.home, S.parkedReturnStart, 1))
      : 1 - ease(part(pose.exit, V.drive.carAside, S.parkedTurnEnd));
    const stretch = breath + pose.wake + fx.kick('truck');
    const ladderHop = fx.kick('ladder') * S.ladderBouncePx;
    const truckY = ty - ladderHop;
    if (this.parked) {
      const texture = pose.sleeping ? PARKED_TRUCK.asleep : PARKED_TRUCK.awake;
      if (this.parked.texture.key !== texture) this.parked.setTexture(texture);
      this.parked.setPosition(tx, pivotY).setAlpha(front).setVisible(front > 0)
        .setScale(projection / this.parkedScale, projection / this.parkedScale * stretch);
    }
    const frameFit = S.ladderFrames[Math.max(1, section) - 1]!;
    const visibleCap = ladder && this.ladderCap && this.truck;
    const heightScale = truckScale * stretch;
    const hingeY = truckY + (frameFit.cut - frameFit.bottom) * heightScale;
    const retraction = 1 - pose.catDown * S.ladderRetraction;
    this.put(this.truck, truckKey, tx, visibleCap ? hingeY : truckY, truckScale, 1 - front, visibleCap ? 0 : wobble, stretch);
    if (visibleCap) {
      this.put(this.ladderCap, truckKey, tx, hingeY, truckScale, 1, 0, stretch * retraction);
      const truck = this.truck!.image, cap = this.ladderCap!.image;
      truck.setOrigin(truck.originX, frameFit.cut / S.ladderCanvas)
        .setCrop(0, frameFit.cut, S.ladderCanvas, S.ladderCanvas - frameFit.cut);
      cap.setOrigin(truck.originX, frameFit.cut / S.ladderCanvas).setCrop(0, 0, S.ladderCanvas, frameFit.cut);
    } else {
      this.ladderCap?.image.setVisible(false);
      this.truck?.image.setCrop();
    }
    this.truck?.image.setFlipX(road > pose.station && !pose.returning);
    this.hit('truck', tx, ty - V.size.truck[1] / 2, ...V.size.truck, true);
    this.hit('ladder', tx, ty - V.size.truck[1] * S.trimTruck, V.minTarget, V.minTarget, pose.rescue > 0);

    const swing = fx.active(fx.bell, M.fireTruckBellSwingMs);
    this.put(this.bell, spriteFrame.bell, S.bellX + pose.stationX, S.bellY, S.bell, Number(pose.station > 0),
      reduced ? 0 : S.bellWobble * (1 - swing) * Math.sin(swing * TAU * 2), 1 + fx.kick('bell'));
    this.hit('bell', S.bellX + pose.stationX, S.bellY, ...V.size.bell, pose.station > 0);
    const door = this.anchor('door');
    const opened = pose.door * S.doorHeight;
    const top = door.y - S.doorHeight / 2;
    if (pose.station > 0 && pose.door < 1) {
      const left = door.x + pose.stationX - S.doorWidth / 2;
      this.door.fillStyle(PALETTE.door).fillRect(left, top, S.doorWidth, S.doorHeight - opened);
      this.door.lineStyle(2, PALETTE.station);
      for (let i = 0; i < S.doorSlats; i++) {
        const y = top + S.doorHeight / S.doorSlats * i - opened;
        if (y > top) this.door.lineBetween(left, y, left + S.doorWidth, y);
      }
    }

    dogPlace(this.at, this.first, this.truckAt, pose, reduced);
    const petDepth = this.project(this.at, this.screen) / this.referenceScale;
    const dogJoy = dance(fx.clock, pose, V.idle.dancePhase.shiba);
    const sx = this.screen.x, sy = this.screen.y + S.petSole * this.at.scale - Math.abs(dogJoy) * V.idle.hopPx;
    this.put(this.dog, pose.rainbow > 0 ? spriteFrame.cheer : spriteFrame.shiba, sx, sy, S.shiba * this.at.scale * petDepth,
      1, fx.shake('shiba') + dogJoy * V.idle.lean, breath + fx.kick('shiba'));
    this.hit('shiba', sx, sy - V.size.shiba[1] / 2, ...V.size.shiba, true);

    const bx = tx + frameFit.x * truckScale, by = hingeY + (frameFit.y - frameFit.cut) * heightScale * retraction;
    const cx = mix(mix(this.branch.x + pose.rescueX, bx, pose.catBoard), this.floor.x + pose.rescueX, pose.catExit);
    const catJoy = dance(fx.clock, pose, V.idle.dancePhase.cat);
    const cy = mix(mix(this.branch.y, by, pose.catBoard), this.floor.y, pose.catExit) - V.idle.hopPx * (beat(pose.catExit) + Math.abs(catJoy));
    const purr = V.effect.purr * beat(fx.active(fx.purrAt, M.fireTruckShakeMs));
    this.put(this.cat, spriteFrame.cat, cx, cy, S.cat, Number(pose.rescue > 0), fx.shake('cat') + catJoy * V.idle.lean, breath + fx.kick('cat') + purr);
    this.hit('cat', cx, cy - V.size.cat[1] / 2, ...V.size.cat, pose.rescue > 0);
    this.project(PIG, this.screen);
    const pigJoy = dance(fx.clock, pose, V.idle.dancePhase.pig);
    this.put(this.neighbour, spriteFrame.neighbour, this.screen.x + pose.rescueX, this.screen.y - Math.abs(pigJoy) * V.idle.hopPx,
      S.neighbour, Number(pose.rescue > 0), fx.shake('neighbour') + pigJoy * V.idle.lean, breath + fx.kick('neighbour'));
    this.hit('neighbour', this.screen.x, this.screen.y - V.size.neighbour[1] / 2, ...V.size.neighbour, pose.rescue > 0);
    for (const flame of state.flames) {
      const key = flameKeys[flame.slot]!;
      const spot = this.anchor(key), pop = fx.pop(key);
      this.hit(key, spot.x, spot.y, ...V.size.flame, pose.rescue > 0 && flame.hits < 2);
      const t = fx.clock / M.fireTruckDanceMs * TAU + flame.slot;
      const dance = V.idle.dance * Math.sin(t);
      this.put(this.fires[flame.slot], flame.hits < 2 ? spriteFrame.flames[flame.face]! : spriteFrame.sneeze,
        spot.x + pose.rescueX, spot.y + V.size.flame[1] / 2 - (reduced ? 0 : V.idle.hopPx * Math.sin(t)), S.flame,
        Number(pose.rescue > 0) * (flame.hits < 2 ? 1 : 1 - pop), reduced ? 0 : dance, (1 + dance + fx.kick(key)) * fx.flame(key) * (flame.hits < 2 ? 1 : 1 - pop));
    }

    const giveWay = beat(fx.active(fx.yieldAt, M.fireTruckBellSwingMs));
    for (let i = 0; i < this.cars.length; i++) {
      carPlace(this.at, i, this.truckAt, pose, giveWay, reduced);
      this.project(this.at, this.screen);
      this.put(this.cars[i], spriteFrame.car, this.screen.x, this.screen.y, S.car, Number(road > 0), pose.lean);
      this.cars[i]?.image.setFlipX(this.at.yaw > 0);
    }
    const beaconY = ty - V.size.truck[1] * S.trimTruck;
    this.points.beacons[0].x = tx - V.effect.beaconSpread; this.points.beacons[0].y = beaconY;
    this.points.beacons[1].x = tx + V.effect.beaconSpread; this.points.beacons[1].y = beaconY;
    const nozzle = this.points.nozzle;
    nozzle.x = sx; nozzle.y = sy - V.size.shiba[1] * S.nozzleHandHeight * petDepth / 2;
    const aim = state.step.phase === 'spray' ? state.step.aim : state.step.phase === 'rainbow' ? fx.aim : undefined;
    if (pose.rescue > 0 && aim) {
      const angle = Math.atan2(aim.y - nozzle.y - V.effect.jetRise, aim.x - nozzle.x);
      const startX = nozzle.x, startY = nozzle.y;
      nozzle.x += Math.cos(angle) * S.nozzleLength; nozzle.y += Math.sin(angle) * S.nozzleLength;
      this.tools.lineStyle(S.nozzleWidth, PALETTE.trim).lineBetween(startX, startY, nozzle.x, nozzle.y);
    }
  }

  hide(): void { for (const image of this.images) image.setVisible(false); this.door.setVisible(false); this.tools.setVisible(false); }
}
