// Múa lân đón Tết content (2026-11-30, spec-mua-lan): an island ride (the flying lion in the island sky). Free play: no
// rounds, no score, no right or wrong. One show:
//   1. Stage: a bright Tết courtyard (sân đình) in warm afternoon light — red lanterns, a peach-blossom tree, a kumquat
//      tree, câu đối banners and a lì xì hanging high on a bamboo pole. The lion lies asleep; a drum (trống), a gong
//      (chiêng) and cymbals (chũm chọe) sit at the front.
//   2. Wake: the first tap wakes the lion (eyelids flutter, a big yawn and stretch, the ears twitch): "Lân thức dậy rồi!".
//   3. Dance: every tap gets an instant reaction — the drum a hop on the beat (fast taps a wild dance, slow taps a calm
//      sway), the gong a deep bow with a blink, the cymbals a fast head shake with ear flaps, the lion a nuzzle toward
//      the camera, a lantern swings and glows. Idle, the lion breathes, looks around, blinks, scratches an itch or
//      creeps curiously toward the lì xì.
//   4. Finale: when the energy is full (the lanterns light one by one), the lion rears up and snaps the lì xì into its
//      mouth, chews, lands and nods; the sky warms to a sunset and fireworks burst; every tap launches another firework.
//   5. Reset: the lion bows, lies down again, and a new show begins.
// The lion is real-time 3D (core/three-stage: a skinned GLB, spec-mua-lan's scoped AD-7 exception); everything else is
// pre-rendered (tools/render/blender/build_lion_dance.py):
//   - plates (`bg.lion-dance.<plate>`): the day sky, the sunset sky, `far`, `mid`, `floor`, `front` (parallax layers);
//   - frames: `<instrument>/<idle|struck>/00` (rendered in place), `lantern/<off|on>/00` (placed on `anchor.lantern-<n>`),
//     the fallback lion `lion/<sleep|stand|hop|bow>/00` (drawn where it was rendered) and `lixi/idle/00` (the hanging lì xì);
//   - layout: hits drum, gong, cymbals, lion, lantern-1…8 (and an optional peach); anchors lion (the floor origin), lixi,
//     drum, gong, cymbals, lantern-1…8.
import { ATLASES, screenBackgrounds } from '../assets.ts';
import type { ReactionSet } from '../../core/reactions.ts';
import type { BinaryRef, GameAssets, ScreenRequirements } from './types.ts';

/** The instruments at the front, left to right. */
export const INSTRUMENT_IDS = ['drum', 'gong', 'cymbals'] as const;
export type InstrumentId = (typeof INSTRUMENT_IDS)[number];

/** The lanterns on the strings across the courtyard (they light one by one as the energy grows). */
export const LANTERNS = 8;

/**
 * The lion's clips in the GLB (tools/render/blender/export_lion_glb.py), spelled exactly. One-shots start and end near
 * the `idle` pose; `blink` and `snap` are short clips the runtime layers on top (additive).
 */
export const CLIPS = {
  sleep: 'sleep',
  wake: 'wake',
  idle: 'idle',
  look: 'look',
  scratch: 'scratch',
  creep: 'creep',
  hop: 'hop',
  hopWild: 'hop_wild',
  sway: 'sway',
  bow: 'bow',
  shake: 'shake',
  nuzzle: 'nuzzle',
  rearCatch: 'rear_catch',
  chew: 'chew',
  happy: 'happy',
  lieDown: 'lie_down',
  blink: 'blink',
  snap: 'snap',
} as const;
export type ClipName = (typeof CLIPS)[keyof typeof CLIPS];

/** A dance move (a one-shot clip that returns to `idle`). */
export type Move = typeof CLIPS.hop | typeof CLIPS.hopWild | typeof CLIPS.sway | typeof CLIPS.bow | typeof CLIPS.shake | typeof CLIPS.nuzzle | typeof CLIPS.happy;
/** An idle fidget. */
export type Fidget = typeof CLIPS.look | typeof CLIPS.scratch | typeof CLIPS.creep;
export const FIDGETS: readonly Fidget[] = [CLIPS.look, CLIPS.scratch, CLIPS.creep];

/** The mesh node of the red envelope (parented to the `jaw` bone): hidden until the catch. */
export const LIXI_NODE = 'lixi';
/** The bones the scene reads on screen (the nuzzle's sparkle, the catch). */
export const HEAD_BONE = 'head_ctrl';
export const JAW_BONE = 'jaw';

/**
 * About how long each one-shot lasts (ms): the model's "busy" window, so an idle fidget never starts over a move. The
 * clips themselves keep their own length; a later tap cross-fades into the next clip at any time.
 */
export const CLIP_MS: Readonly<Record<string, number>> = {
  [CLIPS.wake]: 2400, // = Timing.lionWakeMs
  // the clip lengths in lion.glb (tools/render/blender/lion_clips.py, frames / 30 fps)
  [CLIPS.look]: 3000, // 90
  [CLIPS.scratch]: 2333, // 70
  [CLIPS.creep]: 4000, // 120
  [CLIPS.hop]: 800, // 24
  [CLIPS.hopWild]: 1133, // 34
  [CLIPS.sway]: 1800, // 54
  [CLIPS.bow]: 1533, // 46
  [CLIPS.shake]: 1000, // 30
  [CLIPS.nuzzle]: 1667, // 50
  [CLIPS.happy]: 2200, // 66
};

/** Sounds: our own recipes (tools/audio/make-lion-dance.ts). */
export const SFX = {
  drum: 'sfx.lion-dance.drum',
  drumRim: 'sfx.lion-dance.drum-rim',
  gong: 'sfx.lion-dance.gong',
  cymbals: 'sfx.lion-dance.cymbals',
  firework: 'sfx.lion-dance.firework',
  sparkle: 'sfx.lion-dance.sparkle',
  chomp: 'sfx.lion-dance.chomp',
  yawn: 'sfx.lion-dance.yawn-whoosh',
} as const;

/** Each instrument's own sound. */
export const INSTRUMENT_SFX: Readonly<Record<InstrumentId, string>> = { drum: SFX.drum, gong: SFX.gong, cymbals: SFX.cymbals };

/**
 * Voice (Thắm, `npm run tts`): naming only, never a question, no praise. The prompt (the idle hint and the Speaker
 * prompt), the wake, fast and slow, the catch, the new-year wish, the instrument names, the Tết words (lân, đèn lồng,
 * pháo hoa, hoa đào; lì xì is in the catch line) and the parent line.
 */
export const PROMPT_LINE = 'vo.lion-dance.prompt';
export const WAKE_LINE = 'vo.lion-dance.wake';
export const FAST_LINE = 'vo.lion-dance.fast';
export const SLOW_LINE = 'vo.lion-dance.slow';
export const CATCH_LINE = 'vo.lion-dance.catch';
export const NEW_YEAR_LINE = 'vo.lion-dance.new-year';
export const PARENT_LINE = 'vo.lion-dance.parent.1';
export const NAME_SUBJECTS = ['drum', 'gong', 'cymbals', 'lion', 'lantern', 'firework', 'peach'] as const;
export type NameSubject = (typeof NAME_SUBJECTS)[number];
export const nameLine = (s: NameSubject): string => `vo.lion-dance.name.${s}`;

// --- frames, anchors, hits ------------------------------------------------------------------------------------------

export const INSTRUMENT_STATES = ['idle', 'struck'] as const;
export type InstrumentState = (typeof INSTRUMENT_STATES)[number];
export const instrumentFrame = (i: InstrumentId, s: InstrumentState): string => `${i}/${s}/00`;
export const lanternFrame = (lit: boolean): string => `lantern/${lit ? 'on' : 'off'}/00`;
export const FALLBACK_STATES = ['sleep', 'stand', 'hop', 'bow'] as const;
export type FallbackState = (typeof FALLBACK_STATES)[number];
export const fallbackFrame = (s: FallbackState): string => `lion/${s}/00`;
/** The lì xì on its bamboo arm, its own sprite on `anchor.lixi` (it disappears at the catch). */
export const LIXI_FRAME = 'lixi/idle/00';

/** Layout ids (Blender `anchor.<id>` / `hit.<id>`). */
export const LION_ANCHOR = 'lion';
export const LIXI_ANCHOR = 'lixi';
export const LION_HIT = 'lion';
/** Optional: the peach-blossom tree (a tap names "Hoa đào!") when the layout has it. */
export const PEACH_HIT = 'peach';
export const lanternId = (n: number): string => `lantern-${n + 1}`;
const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
export const LANTERN_IDS: readonly string[] = range(LANTERNS).map(lanternId);

/** The plates, back to front (`bg.lion-dance.<plate>`); the sunset sky fades in over the day sky in the finale. */
export const PLATES = { skyDay: 'sky-day', skySunset: 'sky-sunset', far: 'far', mid: 'mid', floor: 'floor', front: 'front' } as const;
export const PLATE_ORDER: readonly string[] = [PLATES.skyDay, PLATES.skySunset, PLATES.far, PLATES.mid, PLATES.floor, PLATES.front];

/** What `lion-dance.layout.json` and `atlas.lion-dance` must hold. */
export const LION_DANCE_SCREEN: ScreenRequirements = {
  anchors: [LION_ANCHOR, LIXI_ANCHOR, ...INSTRUMENT_IDS, ...LANTERN_IDS],
  hits: [...INSTRUMENT_IDS, LION_HIT, ...LANTERN_IDS],
  slots: [],
  frames: [
    ...INSTRUMENT_IDS.flatMap((i) => INSTRUMENT_STATES.map((s) => instrumentFrame(i, s))),
    lanternFrame(false),
    lanternFrame(true),
    ...FALLBACK_STATES.map(fallbackFrame),
    LIXI_FRAME,
  ],
};
export const screen = LION_DANCE_SCREEN;

/** The lion GLB (tools/render/blender/export_lion_glb.py; ≤ 8 MiB), an ArrayBuffer in `cache.binary`. */
export const LION_GLB: BinaryRef = { key: 'glb.lion-dance', path: 'assets/lion-dance/lion.glb' };

export const assets: GameAssets = {
  atlases: [ATLASES['lion-dance']],
  images: screenBackgrounds('lion-dance').flatMap((b) => (b.ref ? [b.ref] : [])),
  binaries: [LION_GLB],
  audio: [PROMPT_LINE, WAKE_LINE, FAST_LINE, SLOW_LINE, CATCH_LINE, NEW_YEAR_LINE, PARENT_LINE, ...NAME_SUBJECTS.map(nameLine), ...Object.values(SFX)],
};

/** FR30/FR31: nothing is ever "other". */
export const REACTIONS: ReactionSet = { correct: ['bounce'], choseOther: [] };

/** The model's world constants (games/lion-dance/model.ts). */
export const WORLD = {
  /** The energy is full after this much: an instrument or the lion adds 1, a lantern lanternEnergy (≈ 25–40 taps). */
  energyFull: 30,
  lanternEnergy: 0.5,
  /** Drum taps closer than fastGapMs are fast; ≥ fastTaps such taps in a row dance wild. Gaps over slowGapMs (up to restGapMs) are slow; slowTaps in a row sway. */
  fastTaps: 3,
  slowTaps: 3,
  /** The drum taps the tempo looks back over; the float slack of the lantern count (an exact share lights its lantern). */
  drumHistory: 8,
  litEps: 1e-9,
  /** The fidget weights (look, scratch, creep). */
  fidgetWeights: [3, 2, 2],
  /** The finale's auto fireworks: how many, and the sky band they burst in (shares of the screen). */
  autoFireworks: 6,
  skyTop: 0.08,
  skyBottom: 0.42,
  skyLeft: 0.12,
  skyRight: 0.88,
} as const;

/** The scene's small numbers (games/lion-dance/LionDance.ts): px are design px, shares split a Timing duration. */
export const MOTION = {
  /** A struck instrument grows to this scale on its feet and springs back; the hint bounce. */
  strikeScale: 1.1,
  hintScale: 1.12,
  /** A tapped lantern swings ± this many degrees (half under reduced motion), twice, settling. */
  lanternSwingDeg: 12,
  /** The springs' kick per move (LionActor.impulse). */
  impulse: { hop: 0.6, hop_wild: 1, sway: 0.3, bow: 0.5, shake: 0.9, nuzzle: 0.4, happy: 0.7, rear_catch: 1, wake: 0.5, lie_down: 0.3 } as Readonly<Record<string, number>>,
  /** A firework: how many sparks, how far they fly (design px), how far they sag (gravity) by the end. */
  fireworkSparks: 14,
  fireworkRadius: 110,
  fireworkSag: 40,
  /** The fallback sprite: a hop's height, a wild hop's, the bow's dip and tilt, the shake's tilt, the nuzzle's grow, the breathing scale, the rear-up's lift. */
  fallbackHopPx: 40,
  fallbackWildPx: 60,
  fallbackBowPx: 14,
  fallbackShakeDeg: 6,
  fallbackNuzzle: 1.08,
  fallbackBreath: 1.015,
  fallbackRearPx: 70,
  /** A struck instrument shows its struck frame this share of Timing.lionStrikeMs. */
  struckShare: 0.5,
  /** The idle hint's bounce lasts this many Timing.lionStrikeMs (each way); a fidget cross-fades over this many Timing.lionFadeMs. */
  hintStrikes: 1.5,
  fidgetFades: 3,
  /** A tapped lantern's swing: [share of the swing angle, share of Timing.lionLanternMs] per step (it settles). */
  lanternSteps: [
    [1, 0.2],
    [-0.6, 0.3],
    [0.3, 0.25],
    [0, 0.25],
  ] as readonly (readonly [number, number])[],
  /**
   * The hanging lì xì sits this far (design px) above its anchor. 0 since spec-mua-lan-dep: the builder hangs it clear of
   * the idle lion's head (build_lion_dance.py › place_lixi), so the sprite meets its bamboo arm. In the mouth it is drawn
   * at this scale.
   */
  lixiLiftPx: 0,
  lixiHeldScale: 0.6,
  /**
   * In the mouth, the sprite's pivot (the top of its string) sits this share of its drawn height above the jaw point, so
   * the envelope is between the lips (browser check: 50 px on the 96 px frame, before spec-mua-lan-dep).
   */
  lixiHeldRaiseShare: 0.52,
  /** Unknown plates draw between the mid and the floor, this far apart in depth. */
  plateDepthStep: 0.01,
  /** The fallback sprite's tweens (ms, px, degrees, scales). */
  fb: {
    breathMs: 1400,
    stretch: 1.06,
    stretchMs: 500,
    squash: 0.94,
    hopShares: [0.25, 0.35, 0.4] as readonly number[],
    hopMs: 600,
    wildMs: 500,
    swayDeg: 4,
    swayMs: 500,
    bowMs: 500,
    holdMs: 200,
    shakeMs: 110,
    nuzzleMs: 450,
    nodPx: 12,
    nodMs: 260,
    creepPx: 30,
    creepMs: 1000,
    creepHoldMs: 400,
    lookDeg: 2,
    scratchDeg: 3,
    fidgetMs: 400,
    rearMs: 900,
    rearHoldMs: 600,
    headPx: 100,
  },
} as const;
