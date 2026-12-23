import { DROP_COUNT, VISUAL as V } from '../../content/games/fire-truck.ts';
import type { GameObjects } from 'phaser';
import type { Point } from '../../content/layout-types.ts';
import { Tokens } from '../../core/tokens.ts';
import { beat, clamp, ease, HEIGHT, jetY, mix, TAU, WIDTH, type HitMap } from './choreography.ts';
import { FIRE_TRUCK_TIMING as T, type FireTruckCue, type FireTruckStep, type FireTruckTarget } from './model.ts';

const E = V.effect;
const M = Tokens.Timing;
const NEVER = -Infinity;
const CENTRE_X = 0, CENTRE_Y = 1, NORMAL_X = 2, NORMAL_Y = NORMAL_X + 1, SAMPLE_STRIDE = NORMAL_Y + 1;
const DROP = 'drop', PUFF = 'puff', RIPPLE = 'ripple', CROWN = 'crown', PUDDLE = 'puddle';
const particle = () => ({ start: NEVER, duration: 0, kind: DROP as string, x: 0, y: 0, vx: 0, vy: 0, size: 0 });
const jet = () => ({ start: NEVER, duration: 0, shot: NEVER, endX: 0, endY: 0, fountain: false, drops: 0 });
const reactions = () => ({ kick: NEVER, hint: NEVER, wet: NEVER, pop: NEVER, squash: NEVER });

export const targetKey = (target: FireTruckTarget): string => target.kind === 'flame' ? `flame-${target.slot}` : target.kind;

/** Fixed pools and strips, shared by the WebGL and Canvas renderers. */
export class FireEffects {
  private readonly particles = Array.from({ length: E.maxDrops }, particle);
  private readonly jets = Array.from({ length: E.maxJets }, jet);
  private pi = 0;
  private ji = 0;
  private readonly samples = new Float32Array((E.jetSegments + 1) * SAMPLE_STRIDE);
  private readonly defaultFountain = { x: V.p.sky[0], y: V.p.sky[1] };
  readonly reactions: Record<string, ReturnType<typeof reactions>> = {};
  readonly look = { x: WIDTH / 2, y: HEIGHT / 2 };
  readonly aim = { x: WIDTH / 2, y: HEIGHT / 2 };
  aimAt = NEVER;
  bell = NEVER;
  yieldAt = NEVER;
  purrAt = NEVER;
  private previousPhase: FireTruckStep['phase'] | undefined;
  clock = 0;
  private readonly reduced: boolean;
  private readonly hits: HitMap;

  constructor(reduced: boolean, hits: HitMap) {
    this.reduced = reduced;
    this.hits = hits;
    for (const name of Object.keys(hits)) this.reactions[name] = reactions();
  }

  private add(kind: string, duration: number, x: number, y: number, vx: number, vy: number, size: number): void {
    const item = this.particles[this.pi]!;
    this.pi = (this.pi + 1) % this.particles.length;
    item.kind = kind; item.start = this.clock; item.duration = duration;
    item.x = x; item.y = y; item.vx = vx; item.vy = vy; item.size = size;
  }

  private burst(at: Point, puff: boolean, count: number): void {
    for (let i = 0; i < count; i++) {
      const angle = Math.PI * (i + 0.5) / count;
      const range = E.sprayLead + (1 - E.sprayLead) * Math.abs(Math.sin(i * count));
      this.add(puff ? PUFF : DROP, puff ? M.fireTruckSteamMs : M.fireTruckSplashMs, at.x, at.y,
        E.splashSpeed * range * Math.cos(angle), -E.splashRise * range * Math.sin(angle), puff ? E.puffSize : E.dropSize * range);
    }
  }

  private launch(at: Point, duration: number, drops: number, age = 0, shot = NEVER): void {
    const item = this.jets[this.ji]!;
    this.ji = (this.ji + 1) % this.jets.length;
    item.start = this.clock - age; item.shot = shot; item.duration = duration; item.drops = drops;
    item.endX = at.x; item.endY = at.y;
    item.fountain = shot === NEVER;
  }

  cue(cue: FireTruckCue, step: FireTruckStep): void {
    switch (cue.type) {
      case 'tap': {
        const { at, target, reaction } = cue;
        this.look.x = at.x; this.look.y = at.y;
        const item = this.reactions[targetKey(target)];
        if (item) item.kick = this.clock;
        if (reaction === 'ring') this.bell = this.clock;
        if (reaction === 'pull-aside') this.yieldAt = this.clock;
        if (reaction === 'sprinkle') this.burst(at, false, this.reduced ? 2 : E.sprinkleCount);
        if (step.phase !== 'rainbow') this.add(RIPPLE, M.fireTruckTapRippleMs, at.x, at.y, 0, 0, E.tapRadius);
        break;
      }
      case 'hint': {
        const item = this.reactions[targetKey(cue.target)];
        if (item) item.hint = this.clock;
        break;
      }
      case 'fire':
        this.aim.x = cue.at.x; this.aim.y = cue.at.y; this.aimAt = this.clock;
        // Sync picks up the arc after the nozzle has been posed, including shots restored from Home.
        break;
      case 'land': {
        const name = targetKey(cue.target);
        const item = this.reactions[name];
        const { effect } = cue;
        if (item && effect === 'flame-hit') item.squash = this.clock;
        if (item && effect === 'steam') item.pop = this.clock;
        if (item && (effect === 'shake-off' || effect === 'drip-off')) item.wet = this.clock;
        this.burst(cue.at, false, this.reduced ? DROP_COUNT.reduced : E.splashCount);
        this.add(CROWN, M.fireTruckSplashMs, cue.at.x, cue.at.y, 0, 0, E.foamSpread);
        if (cue.at.y >= E.wetGroundY) this.add(PUDDLE, M.fireTruckSteamMs, cue.at.x, cue.at.y, 0, 0, E.puddleRadius);
        if (effect === 'steam') {
          const hit = this.hits[name] ?? cue.at;
          this.burst(hit, true, this.reduced ? 2 : E.puffCount);
        }
        break;
      }
      case 'fountain': {
        const at = cue.at ?? this.defaultFountain;
        this.aim.x = at.x; this.aim.y = at.y; this.aimAt = this.clock;
        this.launch(at, M.fireTruckFountainFlightMs, cue.drops);
        break;
      }
      case 'purr': this.purrAt = this.clock; break;
    }
  }

  sync(step: FireTruckStep): void {
    if (step.phase !== this.previousPhase) {
      if (step.phase === 'station' || step.phase === 'spray') {
        for (const item of this.jets) item.start = item.shot = NEVER;
        if (step.phase === 'station') this.yieldAt = this.aimAt = NEVER;
      }
      this.previousPhase = step.phase;
    }
    if (step.phase !== 'spray') return;
    for (let index = 0; index < step.shots.length; index++) {
      const shot = step.shots[index]!;
      const age = step.elapsedMs - shot.launchAtMs;
      if (age < 0) break;
      let drawn = false;
      for (const item of this.jets) if (item.shot === shot.launchAtMs) { drawn = true; break; }
      if (!drawn) this.launch(shot.at, T.shotFlightMs + M.fireTruckShotTailMs, this.reduced ? DROP_COUNT.reduced : DROP_COUNT.normal,
        age, shot.launchAtMs);
    }
  }

  active(since: number, duration: number): number { return clamp((this.clock - since) / duration); }
  kick(key: string): number {
    const item = this.reactions[key];
    if (!item) return 0;
    return E.hint * (beat(this.active(item.hint, M.fireTruckHintBounceMs)) + beat(this.active(item.kick, M.fireTruckTapRippleMs)));
  }
  shake(key: string): number {
    const item = this.reactions[key];
    if (!item || this.reduced) return 0;
    const wave = this.active(item.wet, M.fireTruckShakeMs);
    return E.shake * beat(wave) * Math.sin(wave * TAU * E.shakeCycles);
  }
  flame(key: string): number {
    const item = this.reactions[key];
    if (!item) return 1;
    return 1 - E.squash * beat(this.active(item.squash, M.fireTruckTapRippleMs));
  }
  pop(key: string): number { return this.active(this.reactions[key]?.pop ?? NEVER, M.fireTruckFlamePopMs); }

  draw(graphics: GameObjects.Graphics, nozzle: Point): void {
    graphics.clear();
    for (const item of this.jets) {
      const age = this.active(item.start, item.duration);
      if (age >= 1) continue;
      const elapsed = age * item.duration;
      const front = item.fountain ? ease(clamp(elapsed / T.shotFlightMs * 2 + E.sprayLead)) : clamp(elapsed / T.shotFlightMs);
      const lift = item.fountain ? Math.min(E.skyRise, Math.abs(item.endX - nozzle.x) * E.playScale) : Math.min(E.jetRise, E.minLift + Math.abs(item.endX - nozzle.x) * E.playScale);
      const bend = item.fountain ? (item.endX < nozzle.x ? -E.fountainCurve : E.fountainCurve) : 0;
      const wave = this.reduced ? 0 : age * E.waveSpeed;
      const alpha = item.fountain ? 1 - ease(clamp((age - E.fadeFrom) / (1 - E.fadeFrom)))
        : 1 - ease(clamp((elapsed - T.shotFlightMs) / M.fireTruckShotTailMs));
      this.strip(graphics, nozzle.x, nozzle.y, item.endX, item.endY, lift, bend, front, wave, E.jetWidth, E.jetEnd, E.jetSegments, alpha, true);
      for (let index = 0; index < item.drops; index++) {
        const span = (age * E.waveSpeed + index / item.drops) % 1;
        const along = front * span;
        const drift = Math.sin(index + span * TAU) * beat(span) * E.dotDrift;
        graphics.fillStyle(V.ink.core, alpha).fillCircle(mix(nozzle.x, item.endX, along) + drift + bend * beat(along),
          jetY(nozzle.y, item.endY, lift, along) - Math.abs(drift), E.dropSize * mix(E.jetLip, 1, span));
      }
      if (item.fountain && front === 1) {
        const falling = ease(clamp(age * E.waveSpeed - E.sprayLead));
        for (let index = 0; index < E.ribbonCount; index++) {
          const fan = (index / (E.ribbonCount - 1) - 0.5) * 2;
          const endX = item.endX + fan * E.ribbonSpread;
          const endY = item.endY + E.ribbonFall * mix(E.jetLip, 1, Math.abs(fan));
          this.strip(graphics, item.endX, item.endY, endX, endY, E.ribbonLift, 0, falling,
            wave, E.ribbonWidth, E.ribbonWidth * E.jetLip, E.ribbonSegments, alpha, false);
          const drop = falling * ((age * E.waveSpeed + index / E.ribbonCount) % 1);
          graphics.fillStyle(V.ink.foam, alpha).fillCircle(mix(item.endX, endX, drop) + fan * E.dropSize,
            jetY(item.endY, endY, E.ribbonLift, drop) + E.dropSize, E.dropSize * E.jetLip);
        }
      }
    }
    for (const item of this.particles) {
      const age = this.active(item.start, item.duration);
      if (age >= 1) continue;
      if (item.kind === RIPPLE) {
        graphics.lineStyle(E.dropSize * (1 - age), V.ink.gloss, E.jetLip * (1 - age))
          .strokeCircle(item.x, item.y, mix(E.tapStart, item.size, ease(age)));
      } else if (item.kind === PUDDLE) {
        const radius = mix(E.tapStart, item.size, ease(age));
        graphics.fillStyle(V.ink.water, E.jetLip * (1 - age)).fillEllipse(item.x, item.y, radius * 2, radius * E.rippleFlat * 2);
        graphics.lineStyle(E.dropSize * E.jetLip, V.ink.foam, 1 - age).strokeEllipse(item.x, item.y, radius, radius * E.rippleFlat);
      } else if (item.kind === CROWN) {
        graphics.fillStyle(V.ink.gloss, 1 - age);
        for (let index = 0; index < E.foamBuds; index++) {
          const fan = (index / (E.foamBuds - 1) - 0.5) * 2;
          graphics.fillCircle(item.x + fan * item.size * ease(age), item.y - E.foamHeight * fan * fan * beat(age), E.dropSize * (1 - age));
        }
      } else {
        const seconds = age * item.duration / V.units.msPerSecond;
        const x = item.x + item.vx * seconds;
        const y = item.y + item.vy * seconds + (item.kind === DROP ? E.gravity * seconds * seconds : 0);
        graphics.fillStyle(item.kind === PUFF ? V.ink.gloss : V.ink.core, 1 - age)
          .fillCircle(x, y, item.size * (item.kind === PUFF ? 1 + age : 1));
      }
    }
  }

  private strip(graphics: GameObjects.Graphics, fromX: number, fromY: number, toX: number, toY: number,
    lift: number, bend: number, front: number, wave: number, startWidth: number, endWidth: number, segments: number, alpha: number, glossy: boolean): void {
    const points = this.samples;
    const dx = toX - fromX, dy = toY - fromY;
    for (let index = 0; index <= segments; index++) {
      const span = front * index / segments;
      const envelope = beat(span);
      const offset = index * SAMPLE_STRIDE;
      points[offset + CENTRE_X] = mix(fromX, toX, span) + bend * envelope;
      points[offset + CENTRE_Y] = jetY(fromY, toY, lift, span) + (this.reduced ? 0 : E.wavePx * envelope * Math.sin(TAU * (span * E.waveTurns - wave)));
      const slope = dy - V.units.quadraticPeak * lift * (1 - 2 * span);
      const radius = mix(startWidth, endWidth, span) / 2;
      const tangentX = dx + bend * Math.PI * Math.cos(span * Math.PI);
      const normal = radius / (Math.hypot(slope, tangentX) || 1);
      points[offset + NORMAL_X] = -slope * normal;
      points[offset + NORMAL_Y] = tangentX * normal;
    }
    this.layer(graphics, segments, 0, 1, V.ink.water, alpha);
    this.layer(graphics, segments, 0, E.jetLip, V.ink.core, alpha);
    if (glossy) this.layer(graphics, segments, -E.glossOffset * (dx < 0 ? -1 : 1), E.jetGloss, V.ink.gloss, alpha * E.jetLip);
    const end = segments * SAMPLE_STRIDE;
    graphics.fillStyle(V.ink.water, alpha).fillCircle(points[end + CENTRE_X]!, points[end + CENTRE_Y]!, mix(startWidth, endWidth, front) / 2);
    graphics.fillStyle(V.ink.core, alpha).fillCircle(points[end + CENTRE_X]!, points[end + CENTRE_Y]!, mix(startWidth, endWidth, front) * E.jetLip / 2);
  }

  private layer(graphics: GameObjects.Graphics, segments: number, shift: number, width: number, color: number, opacity: number): void {
    const points = this.samples;
    const top = shift + width, bottom = shift - width;
    graphics.fillStyle(color, opacity).beginPath();
    graphics.moveTo(points[CENTRE_X]! + top * points[NORMAL_X]!, points[CENTRE_Y]! + top * points[NORMAL_Y]!);
    for (let index = 1; index <= segments; index++) {
      const offset = index * SAMPLE_STRIDE;
      graphics.lineTo(points[offset + CENTRE_X]! + top * points[offset + NORMAL_X]!, points[offset + CENTRE_Y]! + top * points[offset + NORMAL_Y]!);
    }
    for (let index = segments; index >= 0; index--) {
      const offset = index * SAMPLE_STRIDE;
      graphics.lineTo(points[offset + CENTRE_X]! + bottom * points[offset + NORMAL_X]!, points[offset + CENTRE_Y]! + bottom * points[offset + NORMAL_Y]!);
    }
    graphics.closePath().fillPath();
  }
}
