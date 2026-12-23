import { FIRE_TRUCK_VOICE_LINES } from '../voice-lines.ts';
import { ATLASES, screenBackgrounds } from '../assets.ts';
import type { GameAssets, ScreenRequirements } from './types.ts';
import type { Placement, ToyCamera, ToyStageOptions, Vec3 } from '../../core/toy-stage.ts';

export const FIRE_TRUCK_VOICE = Object.fromEntries(
  FIRE_TRUCK_VOICE_LINES.map(({ id, text }) => [id, text.replace(/\s*\|\s*/g, ' ')]),
) as Readonly<Record<(typeof FIRE_TRUCK_VOICE_LINES)[number]['id'], string>>;

export const FIRE_TRUCK_LIMITS = { maxBoosts: 4, queuedShots: 6, ladderSections: 3, hintMax: 2 } as const;
export const DROP_COUNT = { normal: 9, reduced: 3 } as const;
export const FLAME_SLOTS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
export const FLAME_FACES = [0, 1, 2, 3, 4] as const;
export const FIRE_TRUCK_LINES = {
  safety: 'vo.fire-truck.safety', bellHint: 'vo.fire-truck.prompt.bell', sprayHint: 'vo.fire-truck.prompt.spray',
  ladderHint: 'vo.fire-truck.prompt.ladder', bell: 'vo.fire-truck.name.bell', truck: 'vo.fire-truck.name.truck',
  hose: 'vo.fire-truck.name.hose', ladder: 'vo.fire-truck.name.ladder', rainbow: 'vo.fire-truck.name.rainbow',
  counts: ['vo.fire-truck.count.0', 'vo.fire-truck.count.1', 'vo.fire-truck.count.2', 'vo.fire-truck.count.3', 'vo.fire-truck.count.4', 'vo.fire-truck.count.5'],
} as const;
export const FIRE_TRUCK_SFX = {
  tap: 'sfx.fire-truck.tap', bell: 'sfx.fire-truck.bell', siren: 'sfx.fire-truck.siren',
  water: 'sfx.fire-truck.water', rattle: 'sfx.fire-truck.rattle', sneeze: 'sfx.fire-truck.sneeze',
  purr: 'sfx.fire-truck.purr', fountain: 'sfx.fire-truck.fountain',
} as const;
export const FIRE_TRUCK_PARENT = 'vo.fire-truck.parent.1';

export const MODELS = ['truck', 'shiba', 'cat', 'flame_1', 'flame_2', 'flame_3', 'flame_4', 'flame_5',
  'bell', 'door', 'car', 'car-lilac', 'car-yellow', 'neighbour'] as const;
export const PLATES = ['station-back', 'station-front', 'drive-sky', 'drive-town', 'drive-road', 'rescue'] as const;
export const ATLAS = 'atlas.fire-truck';
export const plateKey = (plate: string): string => `bg.fire-truck.${plate}`;
export const frame = (actor: string, pose = 'idle'): string => `${actor}/${pose}/00`;
export const PARKED_TRUCK = { asleep: 'fire-truck.parked-asleep', awake: 'fire-truck.parked-awake' } as const;
export const FRAME_SETS = {
  truck: ['asleep', 'awake', 'ladder-1', 'ladder-2', 'ladder-3'], shiba: ['idle', 'cheer'],
  flame: ['1', '2', '3', '4', '5', 'sneezing'],
  cat: ['idle'], bell: ['idle'], neighbour: ['idle'], car: ['idle'], drop: ['idle'], puff: ['idle'],
} as const;

export const assets: GameAssets = {
  atlases: [ATLASES['fire-truck']],
  images: [...screenBackgrounds('fire-truck').map(({ ref }) => ref),
    ...Object.entries(PARKED_TRUCK).map(([pose, key]) => ({ key, path: `assets/fire-truck/parked-${pose}.png` }))],
  binaries: MODELS.map((model) => ({ key: `glb.fire-truck.${model}`, path: `assets/fire-truck/${model}.glb` })),
  audio: [...Object.keys(FIRE_TRUCK_VOICE), FIRE_TRUCK_PARENT, ...Object.values(FIRE_TRUCK_SFX)],
};

export const screen: ScreenRequirements = {
  anchors: ['truck', 'bell', 'shiba', 'cat', 'neighbour', ...FLAME_SLOTS.map((slot) => `flame-${slot}`)],
  hits: ['truck', 'bell', 'shiba', 'cat', 'neighbour', ...FLAME_SLOTS.map((slot) => `flame-${slot}`)],
  slots: [], frames: Object.entries(FRAME_SETS).flatMap(([actor, poses]) => poses.map((pose) => frame(actor, pose))),
};

export type JointPose = { rotate?: Partial<Record<'x' | 'y' | 'z', number>>; move?: Vec3 };
export type Pose = Readonly<Record<string, JointPose>>;
export interface FireTruckArt extends ToyCamera {
  places?: Readonly<Record<string, Placement>>;
  poses?: Readonly<Record<string, Pose>>;
  stageOptions?: Omit<ToyStageOptions, 'camera'>;
}

export const FALLBACK_ART: FireTruckArt = {
  stage: [1024, 768], camera: { location: [8, -17, 10], rotation_euler_xyz: [1.13, 0, 0.39], lens_mm: 38, sensor_width_mm: 36 },
  sun: { direction_to_sun: [-0.4, -0.7, 0.57] },
};
export const PLACE = {
  station: 'truck-station', road: 'truck-road', drive: 'truck-drive', rescue: 'truck-rescue',
  bell: 'bell', door: 'door', shibaStation: 'shiba-station', shibaTruck: 'shiba-truck', shibaNozzle: 'shiba-nozzle',
  branch: 'cat-branch', basket: 'cat-basket', lowered: 'cat-lowered', catGround: 'cat-ground', neighbour: 'neighbour', shibaDrive: 'shiba-drive',
  cars: ['car', 'car-second', 'car-third'],
} as const;
export const JOINT = {
  truck: 'fire_truck', wheels: ['wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'],
  ladder: ['ladder_base', 'ladder_1', 'ladder_2', 'ladder_3', 'basket'],
  hose: ['hose_base', 'nozzle', 'nozzle_tip'], bell: 'bell.swing', door: 'station.door',
  eyes: 'eyes', lids: 'lids', head: 'head', tail: 'tail', leftArm: 'arm_L', rightArm: 'arm_R',
  helmet: 'shiba.helmet', beacons: ['light_L', 'light_R'],
} as const;

/** Shared choreography and effects; screen positions use the 1024 × 768 design frame. */
export const VISUAL = {
  depth: { back: 1, town: 2, road: 3, plate: 4, rainbow: 5, actors: 6, shutter: 7, front: 8, effects: 9 },
  p: {
    truckStation: [385, 575], truckRoad: [638, 640], truckDrive: [493, 641], truckRescue: [381, 688],
    shibaStation: [586, 565], bell: [232, 441], door: [387, 556],
    catBranch: [837, 302], catGround: [771, 675], neighbour: [907, 606], rainbow: [550, 347],
    nozzle: [525, 552], ladder: [382, 510], house: [591, 389], sky: [649, 152],
    cars: [[1070, 647], [1310, 621], [1550, 662]],
    flames: [[394, 278], [509, 234], [623, 217], [736, 267], [431, 383], [549, 362], [674, 388], [570, 475]],
  },
  size: { truck: [310, 222], shiba: [124, 145], cat: [105, 123], flame: [110, 119], bell: [122, 128],
    door: [318, 351], neighbour: [119, 132], rainbow: [742, 275], car: [158, 105], ladder: [43, 190] },
  palette: { sky: 0xa9e5fb, grass: 0x9fd77d, road: 0x8fabb7, station: 0xf4c084, door: 0xd29466,
    house: 0xf6c99e, roof: 0xf0806a, trunk: 0xa77755, leaves: 0x75b963, truck: 0xf26863, tyre: 0x424764,
    trim: 0xffd867, metal: 0xffefd7, window: 0x97dbfa, critter: 0xf0ab68, cat: 0xffd88f, neighbour: 0xf4a5af,
    face: 0x4d3957, flame: 0xff9a47, flameLight: 0xffdc63, water: 0x4dbbdd, foam: 0xc5f5ff, gloss: 0xffffff,
    iris: 0xe3f5fb, rainbow: [0xf78e9f, 0xffbc82, 0xffe599, 0xa9dfa4, 0xa2dff7, 0xc7b0ec] },
  minTarget: 110, hitSkyShare: 0.41, pointerCount: 4, rngSlot: 1, renderRatio: 0.8,
  units: { degreesPerTurn: 360, msPerSecond: 1000, smoothstep: 3, quadraticPeak: 4 },
  drive: { rollStart: 0.87, stationExit: 0.4, rescueEntry: 0.69, returnExit: 0.34, returnEntry: 0.54, returnAlign: 0.75,
    travelPx: 3180, wheelRadius: 43, wheelWorldRadius: 0.474, worldTravel: 22,
    suspensionPx: 9, suspensionTilt: 0.033, springSpacing: 215, townParallax: 0.56, carAside: 0.48,
    carSpacing: 7, carLane: -0.75, carClearance: 0.95, carHop: 0.28, giveWayRange: 3.3, stationSlideStart: 0.55,
    exitWheelShare: 0.25, returnArc: 1.8 },
  plates: { sideFeather: 210, settlePx: 100, skyClear: { station: 117, rescue: 85 }, skyFade: 24,
    skyBlueStart: 10, skyBlueEnd: 19, roadFeatherTop: 594, roadFeatherEnd: 648, alphaChannel: 3, pixelSize: 4 },
  wake: { blinkStart: 0.12, stretch: 0.09, doorStart: 0.22, doorEnd: 0.53, boardStart: 0.46,
    boardEnd: 0.86, helmetAt: 0.48, swingRad: 0.39, hopWorld: 0.82,
    shutterRest: 0.61, archHalfSpan: 1.57, truckHalfLength: 2.03, truckHalfWidth: 1.02,
    parkDepth: 3.99, parkHeight: 0.085, gateDepth: -1.1, stepDepth: -1.82, stepWidth: -0.12, boardTurn: 0.44 },
  idle: { breath: 0.023, dance: 0.095, lean: 0.055, tail: 0.34, head: 0.13, look: 0.18, hopPx: 7,
    danceHop: 0.14, danceSway: 0.13, catAway: 0.52, catForward: 0.49, pigAway: 0.22,
    dancePhase: { truck: 0, shiba: 1, cat: 2, pig: 3 } },
  ladder: { wiggle: 0.068, boardHop: 0.12, groundHop: 0.18, dismount: 0.24, reach: 4.7, basketFloor: 0.12 },
  rig: { suspension: 0.065, truckCentre: 1.25, shibaCentre: 0.7, catCentre: 0.64, nozzleDepth: 2.3,
    pitchLo: -1.23, pitchHi: 1.33, sneezeSquash: 0.38, truckCab: [0, -1.04, 1.25],
    ladderGoal: 3, carRoll: 0.302, carAxle: 'x', exitLean: 0.28, stepSwing: 0.39 },
  effect: { maxDrops: 180, maxJets: 12, jetWidth: 16, jetEnd: 26, jetGloss: 0.12, jetLip: 0.57, jetRise: 120,
    fadeFrom: 0.85,
    jetSegments: 16, ribbonSegments: 9, wavePx: 4, waveTurns: 2.3, waveSpeed: 2.1, wetGroundY: 570,
    ribbonCount: 6, ribbonSpread: 150, ribbonFall: 145, ribbonLift: 56, ribbonWidth: 8, fountainCurve: 69, dotDrift: 24,
    foamSpread: 31, foamHeight: 16, foamBuds: 7, rippleFlat: 0.3, puddleRadius: 57, glossOffset: 0.54,
    sprayLead: 0.17, minLift: 42, skyRise: 110, shake: 0.19, squash: 0.36, purr: 0.15, hint: 0.15,
    tapRadius: 46, tapStart: 9, splashSpeed: 118, splashRise: 100, gravity: 225, dropSize: 6, puffSize: 27,
    puffCount: 6, splashCount: 16, sprinkleCount: 5, shakeCycles: 3, sneezeLift: 24, playScale: 0.42,
    light: 0.16, beaconSpread: 39, beaconRadius: 21,
    rainbowBand: 17, rainbowStart: 96, rainbowSpan: 1.19, rainbowLine: 20,
  },
  ink: { water: 0x268fc9, core: 0x6bcff4, foam: 0xd8f8ff, gloss: 0xffffff, sun: 0xffd867 },
  rainbow: { shimmer: 0.036 },
  sprites: { truck: 1.49, truckDrive: 1.55, ladder: 1.32, shiba: 0.72, cat: 0.64, flame: 0.58, bell: 1.33,
    ladderFrames: [{ x: 73, y: 99, cut: 160, bottom: 318 }, { x: 76, y: 100, cut: 167, bottom: 316 },
      { x: 80, y: 103, cut: 178, bottom: 313 }], ladderCanvas: 384, ladderRetraction: 0.72, ladderBouncePx: 44,
    truckGround: 1.68, wobble: 0.025, bellWobble: 0.12, bellX: 731, bellY: 461, petSole: 6,
    parkedCrop: { x: 280, y: 280 }, parkedTurnEnd: 0.72, parkedReturnStart: 0.82,
    neighbour: 0.49, rainbow: 3.84, car: 0.67, trimTruck: 0.78, doorWidth: 285, doorHeight: 232, doorSlats: 16,
    nozzleLength: 34, nozzleWidth: 13, nozzleHandHeight: 0.81, carTravel: 900, settleTilt: 0.03,
  },
} as const;
