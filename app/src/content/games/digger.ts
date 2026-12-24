import { DIGGER_VOICE_LINES } from '../voice-lines.ts';
import { ATLASES, screenBackgrounds } from '../assets.ts';
import type { GameAssets, ScreenRequirements } from './types.ts';

export const DIGGER_LINES = Object.fromEntries(
  DIGGER_VOICE_LINES.map(({ id, text }) => [id, text.replace(/\s*\|\s*/g, ' ')]),
) as Readonly<Record<(typeof DIGGER_VOICE_LINES)[number]['id'], string>>;

export const DIGGER_MOVE_MS = { scoop: 2400, dump: 4600, roll: 2000, span: 2600, convoy: 10800, reset: 2450 } as const;
export const DIGGER_CUES = { reveal: 0.28, drop: 0.65, dumpDrop: 0.318, clack: 0.87, horns: [0.105, 0.145, 0.184, 0.222] } as const;
export const DIGGER_CLUMPS = { scoop: { reduced: 5, normal: 18 }, dump: { reduced: 8, normal: 52 } } as const;
export const DIGGER_HINT_MAX = 2;
export const DIGGER_COUNTS = ['vo.digger.count.one', 'vo.digger.count.two', 'vo.digger.count.three'] as const;
export const DIGGER_PROMPTS = { dig: 'vo.digger.prompt.dig', dump: 'vo.digger.prompt.dump', roll: 'vo.digger.prompt.roll', bridge: 'vo.digger.prompt.bridge' } as const;
export const DIGGER_NAMES = { excavator: 'vo.digger.name.excavator', truck: 'vo.digger.name.truck', roller: 'vo.digger.name.roller', crane: 'vo.digger.name.crane', bridge: 'vo.digger.name.bridge' } as const;
export const DIGGER_SFX = {
  engine: 'sfx.digger.engine', honk: 'sfx.digger.honk', tap: 'sfx.digger.tap',
  splash: 'sfx.digger.splash', rumble: 'sfx.digger.rumble', clack: 'sfx.digger.clack',
} as const;

export const DIGGER_MACHINES = ['excavator', 'truck', 'roller', 'crane'] as const;
export const DIGGER_SURPRISES = ['bone', 'shell', 'duck'] as const;
export const DIGGER_MODELS = ['excavator', 'dump_truck', 'roller', 'crane', 'span', 'pile', 'hole_fill', 'clump', ...DIGGER_SURPRISES, 'shiba'] as const;
export const DIGGER_BINARIES = DIGGER_MODELS.map((model) => ({ model, key: `glb.digger.${model}`, path: `assets/digger/${model}.glb` }));
export const DIGGER_PARENT = 'vo.digger.parent.1';
export const diggerFrame = (model: string, state: string): string => `${model.replaceAll('_', '-')}/${state}/00`;
export const assets: GameAssets = {
  atlases: [ATLASES.digger],
  images: screenBackgrounds('digger').flatMap(({ ref }) => ref ? [ref] : []),
  binaries: DIGGER_BINARIES,
  audio: [...DIGGER_VOICE_LINES.map(({ id }) => id), DIGGER_PARENT, ...Object.values(DIGGER_SFX)],
};

const DIGGER_HITS = ['excavator', 'dump-truck', 'roller', 'crane', 'pile', 'hole', 'shiba', ...DIGGER_SURPRISES, 'span-1', 'span-2', 'span-3'] as const;
export const screen: ScreenRequirements = {
  anchors: DIGGER_HITS,
  hits: DIGGER_HITS,
  slots: [],
  frames: [
    ...['excavator', 'roller', 'crane'].flatMap((id) => ['awake', 'asleep'].map((state) => diggerFrame(id, state))),
    ...['empty-awake', 'empty-asleep', 'full-awake', 'full-asleep'].map((state) => diggerFrame('dump-truck', state)),
    ...['pile', 'shiba', 'span', 'span-2', 'span-3', 'clump', ...DIGGER_SURPRISES].map((id) => diggerFrame(id, 'idle')),
  ],
};

// World distances are Blender metres; hit sizes and drawn effects are design pixels.
export const DIGGER_VIS = {
  math: { hex: 16, msPerSecond: 1000, cubic: 3, fullTurnDeg: 360 },
  depth: { site: 1, fill: 1.5, road: 2, deck: 2.5, hint: 2.7, actors: 3, effects: 8 },
  hit: { size: 110, pointers: 5, pad: 10 },
  scoop: { dip: .27, curl: .38, lift: .49, swing: .61, open: .83, settle: .88, shake: .09, shakes: 2, crumbs: [.45, .51, .57], land: .78, dipEnd: .94, spring: .095 },
  dump: {
    pull: .2, tip: .355, slide: .303, empty: .584, down: .658, gateAngle: .86, fillRise: .6, loadSlide: .78, loadLift: .36, loadHeight: 1.25, spring: .14, springEnd: .673, fillStart: .392,
    // Both leave the road before the roller needs it: the excavator drives out on the left, the truck parks in front.
    fold: .1, gone: .62, excavatorAway: [[-5.6, 1.2, -8.5, 2.7, -11.5, 2.7]], parkScale: .85, truckAway: [[-4.9, -.9, -6.1, -5.1, -4.2, -6]],
  },
  roll: { startX: -6.4, go: .16, firstApproach: .41, end: .9, drumRadius: .59, drumOffset: .96, revealFloor: .06, revealFinal: .8, fillFlatten: .16 },
  span: { pick: .23, lift: .39, swing: .70, sway: .042, cycles: 2 },
  convoy: { gather: .246, end: .99, bridgeRamp: .52, distance: 23.6, deckLane: .85, laneY: -.12, routeSampleCount: 32, turnIn: .16 },
  lineup: {
    roller: { start: 0, end: .97, paths: [[-.85, 1.35, -2.05, 3.77, -2.8, 3.38], [-3.55, 2.99, -2.05, -.1, -.33, -.12]] },
    truck: { start: .09, end: .96, paths: [[-5.65, -5.1, -6.7, -3.48, -4.18, -3.18]] },
    excavator: { start: .05, end: 1, paths: [[-10.5, 2.72, -9.4, 2.72, -8.03, 2.72]] },
    crane: { start: 0, end: 1, paths: [[6.03, -.12, 4.31, -.12, 2.92, -.12], [0.34, -.12, -5.12, -.44, -9.1, -.44], [-12.02, -.44, -13.0, -2.9, -11.88, -2.9]] },
    merge: { roller: 1, truck: 4.85, excavator: 6.2, crane: 7.8 },
  },
  reset: {
    climb: .31, popEnd: .79, pop: .34, control: 2.9, actorSlide: 10, incomingY: { excavator: 2.67, truck: -5.7, roller: 4.7, crane: 6.9 },
    truckTurns: [[-9.4, -5.7, -4.4, -6.2, -2.57, -4.97], [-1.0, -3.74, -1.0, -.19, -1.75, .11]],
    truckTurnOut: [-2.0, .19], stagger: .075, first: .1, exitTail: 3,
  },
  idle: { breathe: .009, bounce: .035, paw: .37, look: .11, lidShare: .065, rngSlot: 1 },
  surprise: { jump: .65, fromScale: .16, overshoot: .18, flight: .24 },
  feedback: { hop: .13, nod: .047, wiggle: .081, wiggles: 2, dustAlpha: .66, glowRx: 79, glowRy: 32, glowReduced: .84, glowBase: .64, glowPulse: .3, glowLayers: 9, glowCore: .52, glowAlpha: .13, glowStretch: .11, glowSquash: .047, spark: 6, ring: 40, line: 3, dustStart: .6 },
  particle: {
    max: 112, gravity: 18, scatter: .63, dumpScatter: 1.85, size: .98, dumpSize: 1.22, small: .52, variety: 1.05,
    dumpEdge: .79, edgeReach: 1.42, bounce: .24, dust: 4, reducedDust: 1, dumpDustEvery: 5, scoopDustEvery: 6,
    dustSpread: 36, dustRise: 24, dumpDustScale: 4.3, scoopDustScale: 1.8, pixelSize: 7, fallbackSource: 2.8,
    fallbackBed: 1.2, loadFloor: .085, holeFloor: -.12, maxFillFloor: .15, dumpSourceJitter: .52, dumpLip: .48, flightVariety: .28,
    bucketPayload: [[.23, -.22, -.08, .96], [.44, .19, -.03, 1.04], [.54, -.14, -.08, .86], [.23, .02, .19, .77]], crumbSize: .46,
  },
  palette: { dirt: [0xa16740, 0xbd8056, 0xdd9e63], dust: 0xefc693, glow: 0xffe5a0, ripple: 0xd0fbf8, sparkle: 0xfff7db, sling: 0x525663 },
  river: { xLeft: 1.26, xRight: 5.56, minY: -15, maxY: 39, step: 3, z: -.27, bend: .52, rate: .29, ripple: .23, rate2: .43, eastBank: .11, eastRate: .56 },
  rest: { full: 3, bedMin: .025, bedFlare: .34, wheelRadius: .46, spanOffset: .87, slingDx: 1.49, slingTop: .42 },
  fallback: { truckBed: [0.43, .5], bucket: [.73, .64], tipper: [.82, .48], pileScale: [1, .84, .66, 0], smash: .025, fillX: 1.01, fillY: 1.35, fillAlpha: .88 },
} as const;
