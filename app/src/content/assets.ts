// Image assets per screen (Story 1.4). Paths are relative to the app base (public/). Produced by
// `npm run render -- <screen>` + `npm run atlas -- <screen>`; checked by `npm run check`.

// Story 7.1: 'home' is the yard behind the island's home station (content/home.ts). Story 7.2: 'animal-pens', the yard's pen game. Story 7.3: 'band', the yard's stage game. Story 7.4: 'bedtime', the yard's bed game. Story 8.1: 'pet-clinic', the yard's clinic game. Story 8.2: 'dress-up', the yard's wardrobe game. 2026-10-30: 'garden', the yard's garden game (Trồng cây); 'car-wash', the yard's car-wash game (Rửa xe). 2026-11-11: 'plane', the yard's plane game (Phi công nhí). 2026-11-12: 'train', the yard's train game (Tàu hỏa chở bạn); 'rocket', the yard's rocket game (Tên lửa lên Mặt Trăng).
export const SCREEN_IDS = ['map', 'ice-cream', 'pizza', 'dino-puzzle', 'shadow-match', 'race', 'fishing', 'touch-talk', 'home', 'animal-pens', 'band', 'bedtime', 'pet-clinic', 'dress-up', 'garden', 'car-wash', 'plane', 'train', 'rocket', 'lion-dance', 'digger', 'fire-truck'] as const;
export type ScreenId = (typeof SCREEN_IDS)[number];

export interface AtlasRef {
  /** Phaser texture key, `atlas.<screen>`. */
  readonly key: string;
  readonly png: string;
  /** JSON hash (free-tex-packer `JsonHash`); for a multi-page atlas, one Phaser multiatlas JSON. */
  readonly json: string;
  /**
   * Story 3.3: the most pages this atlas may use (absent = one page: `png` + a JSON hash). With more,
   * `npm run atlas` writes `<screen>-<n>.png` (n from 0) and one Phaser multiatlas `<screen>.json`
   * listing them; Map loads it with `load.multiatlas`. `png` is then page 0.
   */
  readonly pages?: number;
}

export interface BackgroundRef {
  /** Phaser texture key, `bg.<screen>`. */
  readonly key: string;
  readonly path: string;
}

/**
 * Story 3.3: screens whose atlas may span several pages (the dino frames cannot fit one 2048² page). Story 8.2: the
 * outfit overlays (11 items over every Shiba frame) push ice-cream and dress-up over one page.
 */
export const ATLAS_MAX_PAGES: Readonly<Partial<Record<ScreenId, number>>> = { map: 3, 'dino-puzzle': 4, 'shadow-match': 3, 'touch-talk': 3, 'pet-clinic': 3, 'ice-cream': 3, 'dress-up': 2, garden: 3, 'car-wash': 4, plane: 3, train: 3, rocket: 4, 'lion-dance': 2, digger: 2 };

/** The folder of every atlas (a multiatlas loads its pages from here). */
export const ATLAS_DIR = 'assets/atlases/';

/** Page `n` (from 0) of a multi-page atlas. */
export const atlasPagePng = (id: string, n: number): string => `${ATLAS_DIR}${id}-${n}.png`;

const atlas = (id: ScreenId): AtlasRef => {
  const pages = ATLAS_MAX_PAGES[id];
  const json = `${ATLAS_DIR}${id}.json`;
  return pages !== undefined && pages > 1
    ? { key: `atlas.${id}`, png: atlasPagePng(id, 0), json, pages }
    : { key: `atlas.${id}`, png: `${ATLAS_DIR}${id}.png`, json };
};

const background = (id: ScreenId): BackgroundRef => ({ key: `bg.${id}`, path: `assets/bg/${id}.png` });

/**
 * Story 4.5: screens made of several plates (one Blender scene each in one .blend, one merged layout and
 * one atlas, one background per plate). Unlisted screens have a single plate. Story 4.6: sea, street,
 * kitchen; 2026-10-21: bathroom, bakery, picnic.
 */
export const TOUCH_TALK_PLATES = ['sea', 'street', 'kitchen', 'bathroom', 'bakery', 'picnic'] as const;
export type TouchTalkPlate = (typeof TOUCH_TALK_PLATES)[number];
/**
 * 2026-11-30 (spec-mua-lan): the Múa lân courtyard's parallax plates (tools/render/blender/build_lion_dance.py), each a
 * full-frame layer (`bg.lion-dance.<plate>`): the day and the sunset sky (opaque), then transparent `far`, `mid`,
 * `floor` and `front`. The floor plate cuts out whatever stands on it (holdout), so it may be drawn above or below far
 * and mid; the three.js lion goes above all of them but `front`.
 */
export const LION_DANCE_PLATES = ['sky-day', 'sky-sunset', 'far', 'mid', 'floor', 'front'] as const;
export type LionDancePlate = (typeof LION_DANCE_PLATES)[number];
export const DIGGER_PLATES = ['site', 'road-flat'] as const;
export type DiggerPlate = (typeof DIGGER_PLATES)[number];
export const FIRE_TRUCK_PLATES = ['station-back', 'station-front', 'rescue', 'drive-sky', 'drive-town', 'drive-road', 'rainbow'] as const;
export const FIRE_TRUCK_FRAMES = [
  'truck/asleep/00', 'truck/awake/00', 'truck/ladder-1/00', 'truck/ladder-2/00', 'truck/ladder-3/00',
  'shiba/idle/00', 'shiba/cheer/00', 'cat/idle/00', 'flame/1/00', 'flame/2/00', 'flame/3/00', 'flame/4/00',
  'flame/5/00', 'flame/sneezing/00', 'bell/idle/00', 'neighbour/idle/00', 'car/idle/00', 'drop/idle/00', 'puff/idle/00',
] as const;
export const SCREEN_PLATES: Readonly<Partial<Record<ScreenId, readonly string[]>>> = { 'touch-talk': TOUCH_TALK_PLATES, 'lion-dance': LION_DANCE_PLATES, digger: DIGGER_PLATES, 'fire-truck': FIRE_TRUCK_PLATES };
type PlatedScreen = 'touch-talk' | 'lion-dance' | 'digger' | 'fire-truck';
/** A background id: a single-plate screen, or `<screen>-<plate>`. */
export type BackgroundId = Exclude<ScreenId, PlatedScreen> | `touch-talk-${TouchTalkPlate}` | `lion-dance-${LionDancePlate}` | `digger-${DiggerPlate}` | `fire-truck-${(typeof FIRE_TRUCK_PLATES)[number]}`;
const plateBackground = (id: ScreenId, plate: string): BackgroundRef => ({ key: `bg.${id}.${plate}`, path: `assets/bg/${id}-${plate}.png` });

export const ATLASES: Readonly<Record<ScreenId, AtlasRef>> = {
  map: atlas('map'),
  'ice-cream': atlas('ice-cream'),
  pizza: atlas('pizza'),
  'dino-puzzle': atlas('dino-puzzle'),
  'shadow-match': atlas('shadow-match'),
  race: atlas('race'),
  fishing: atlas('fishing'),
  'touch-talk': atlas('touch-talk'),
  home: atlas('home'),
  'animal-pens': atlas('animal-pens'),
  band: atlas('band'),
  bedtime: atlas('bedtime'),
  'pet-clinic': atlas('pet-clinic'),
  'dress-up': atlas('dress-up'),
  garden: atlas('garden'),
  'car-wash': atlas('car-wash'),
  plane: atlas('plane'),
  train: atlas('train'),
  rocket: atlas('rocket'),
  'lion-dance': atlas('lion-dance'),
  digger: atlas('digger'),
  'fire-truck': atlas('fire-truck'),
};

export const BACKGROUNDS: Readonly<Record<BackgroundId, BackgroundRef>> = {
  map: background('map'),
  'ice-cream': background('ice-cream'),
  pizza: background('pizza'),
  'dino-puzzle': background('dino-puzzle'),
  'shadow-match': background('shadow-match'),
  race: background('race'),
  fishing: background('fishing'),
  'touch-talk-sea': plateBackground('touch-talk', 'sea'),
  'touch-talk-street': plateBackground('touch-talk', 'street'),
  'touch-talk-kitchen': plateBackground('touch-talk', 'kitchen'),
  'touch-talk-bathroom': plateBackground('touch-talk', 'bathroom'),
  'touch-talk-bakery': plateBackground('touch-talk', 'bakery'),
  'touch-talk-picnic': plateBackground('touch-talk', 'picnic'),
  home: background('home'),
  'animal-pens': background('animal-pens'),
  band: background('band'),
  bedtime: background('bedtime'),
  'pet-clinic': background('pet-clinic'),
  'dress-up': background('dress-up'),
  garden: background('garden'),
  'car-wash': background('car-wash'),
  plane: background('plane'),
  train: background('train'),
  rocket: background('rocket'),
  'lion-dance-sky-day': plateBackground('lion-dance', 'sky-day'),
  'lion-dance-sky-sunset': plateBackground('lion-dance', 'sky-sunset'),
  'lion-dance-far': plateBackground('lion-dance', 'far'),
  'lion-dance-mid': plateBackground('lion-dance', 'mid'),
  'lion-dance-floor': plateBackground('lion-dance', 'floor'),
  'lion-dance-front': plateBackground('lion-dance', 'front'),
  'digger-site': plateBackground('digger', 'site'),
  'digger-road-flat': plateBackground('digger', 'road-flat'),
  'fire-truck-station-back': plateBackground('fire-truck', 'station-back'),
  'fire-truck-station-front': plateBackground('fire-truck', 'station-front'),
  'fire-truck-rescue': plateBackground('fire-truck', 'rescue'),
  'fire-truck-drive-sky': plateBackground('fire-truck', 'drive-sky'),
  'fire-truck-drive-town': plateBackground('fire-truck', 'drive-town'),
  'fire-truck-drive-road': plateBackground('fire-truck', 'drive-road'),
  'fire-truck-rainbow': plateBackground('fire-truck', 'rainbow'),
};

/** Every background of a screen with its plate (undefined for a single-plate screen). */
export function screenBackgrounds(id: ScreenId): { plate: string | undefined; ref: BackgroundRef }[] {
  const plates = SCREEN_PLATES[id];
  const all = BACKGROUNDS as Readonly<Record<string, BackgroundRef>>;
  return plates ? plates.map((plate) => ({ plate, ref: all[`${id}-${plate}`]! })) : [{ plate: undefined, ref: all[id]! }];
}

/** Frames every atlas must hold: `<object>/<state>/<nn>`. */
export const FRAME_NAME = /^[a-z0-9]+(-[a-z0-9]+)*\/[a-z0-9]+(-[a-z0-9]+)*\/\d{2}$/;

/**
 * The Map kart (Story 1.7). `artFacing` is the x direction the rendered frame faces: the kart in
 * `kart/idle/00` faces down-left (towards the camera), so −1; travel to the right mirrors it.
 */
export const MAP_KART = { frame: 'kart/idle/00', artFacing: -1 } as const;

/**
 * The island guide Shiba (Story 5.2): its own map sprite (`sprite.shiba` in build_map.py) beside
 * the ice-cream truck, with `anchor.shiba` / `hit.shiba` in the map layout. The one source of its
 * frame names: idle, and the 4 wave frames played in order (core/map-guide › waveFrame).
 */
export const MAP_GUIDE = {
  id: 'shiba',
  idle: 'shiba/idle/00',
  wave: ['shiba/wave/00', 'shiba/wave/01', 'shiba/wave/02', 'shiba/wave/03'],
} as const;

/**
 * Story 5.6: the island's ambient dressing (build_map.py). The whale (`sprite.whale`, `anchor.whale`, its
 * water pivot) and the fountain (`sprite.fountain`, `anchor.fountain`, its ground pivot) are full-frame
 * sprites with frame states and no tap target. The cloud and the foam wave are detached frames rendered at
 * their first anchor (the `-1` pivot) and drawn at every anchor of their list.
 */
export const MAP_AMBIENT = {
  whale: {
    id: 'whale',
    idle: 'whale/idle/00',
    spout: ['whale/spout/00', 'whale/spout/01', 'whale/spout/02', 'whale/spout/03'],
  },
  fountain: {
    id: 'fountain',
    spray: ['fountain/spray/00', 'fountain/spray/01', 'fountain/spray/02'],
  },
  cloud: { frame: 'ambient/cloud/00', anchors: ['cloud-1', 'cloud-2', 'cloud-3'] },
  wave: { frame: 'ambient/wave/00', anchors: ['wave-1', 'wave-2', 'wave-3', 'wave-4', 'wave-5'] },
} as const;

/**
 * 2026-11-13 (spec-dao-moi-xe-ra-dao): the rides and the railway on the map (tools/render/blender/map_rides.py). The
 * train's engine and cars and the plane are rendered in 16 headings (h0 = world east, counter-clockwise in 22.5° steps;
 * 2026-11-27 spec-sua-tau-va-ten-lua-tren-dao: 8 before; the runtime turns each by the residual to its rail tangent)
 * at their anchor (`anchors.train`, `anchors.plane`): the runtime moves and scales them (core/map-rides). The volcano,
 * the occluders (`anchors.occ-<n>`) and the crossing's barriers are drawn on their anchors by depth.
 */
export const MAP_RIDES = {
  headings: 16,
  engine: 'train-engine',
  cars: ['train-car-1', 'train-car-2', 'train-car-3'],
  plane: 'plane',
  rocket: { idle: 'rocket/idle/00', puff: ['rocket/puff-1/00', 'rocket/puff-2/00', 'rocket/puff-3/00'] },
  crossings: ['crossing-near', 'crossing-far'],
  volcano: 'volcano',
  /** Layout ids (map.layout.json). */
  anchors: {
    tunnelIn: 'rail-tunnel-in',
    tunnelOut: 'rail-tunnel-out',
    crossingFrom: 'rail-crossing-from',
    crossingTo: 'rail-crossing-to',
    signal: 'rail-signal',
  },
  gaTau: 'ga-tau',
  railUp: 'rail-up',
  /** The rail points a sprite in front hides from the camera (the train draws under every sprite there). */
  railBack: 'rail-back',
  planeLoopUp: 'plane-loop-up',
  compass: 'compass',
  /**
   * 2026-11-30 (spec-mua-lan): the flying lion (`sprite.lion-dance`, `anchors['lion-dance']` its middle,
   * `hits['lion-dance']`): `frames` paddling poses facing screen right (fly-r) and left (fly-l).
   */
  lion: { sprite: 'lion-dance', frames: 4 },
  beach: {
    digger: { frames: 12, frameMs: 150, restMs: 900, tapSfx: 'sfx.digger.honk' },
    'fire-truck': { frames: 8, frameMs: 175, restMs: 850, tapSfx: 'sfx.fire-truck.bell' },
  },
} as const;

export type BeachRideId = keyof typeof MAP_RIDES.beach;
export const BEACH_RIDE_IDS = Object.keys(MAP_RIDES.beach) as BeachRideId[];
export const isBeachRide = (id: string): id is BeachRideId => Object.hasOwn(MAP_RIDES.beach, id);
export const beachFrameName = (id: BeachRideId, frame: number): string => `${id}/idle/${String(frame).padStart(2, '0')}`;

/** A heading frame of a ride sprite (`<sprite>/h<k>/00`). */
export const headingFrameName = (sprite: string, k: number): string => `${sprite}/h${k}/00`;
/** A frame of a still sprite in its one state (`<sprite>/<state>/00`). */
export const stateFrameName = (sprite: string, state = 'idle'): string => `${sprite}/${state}/00`;

/** A flying-lion pose frame (`lion-dance/fly-<r|l>/<nn>`). */
export const lionFrameName = (facing: 'r' | 'l', k: number): string => `${MAP_RIDES.lion.sprite}/fly-${facing}/${String(k).padStart(2, '0')}`;

/** Every map atlas frame of MAP_RIDES (validate:content requires them). */
export const MAP_RIDE_FRAMES: readonly string[] = [
  ...[MAP_RIDES.engine, ...MAP_RIDES.cars, MAP_RIDES.plane].flatMap((s) => Array.from({ length: MAP_RIDES.headings }, (_v, k) => headingFrameName(s, k))),
  MAP_RIDES.rocket.idle,
  ...MAP_RIDES.rocket.puff,
  ...MAP_RIDES.crossings.flatMap((c) => [stateFrameName(c, 'up'), stateFrameName(c, 'down')]),
  stateFrameName(MAP_RIDES.volcano),
  ...(['r', 'l'] as const).flatMap((f) => Array.from({ length: MAP_RIDES.lion.frames }, (_v, k) => lionFrameName(f, k))),
  ...BEACH_RIDE_IDS.flatMap((id) => Array.from({ length: MAP_RIDES.beach[id].frames }, (_v, k) => beachFrameName(id, k))),
];

/** Story 5.6: every map atlas frame of MAP_AMBIENT. */
export const MAP_AMBIENT_FRAMES: readonly string[] = [
  MAP_AMBIENT.whale.idle,
  ...MAP_AMBIENT.whale.spout,
  ...MAP_AMBIENT.fountain.spray,
  MAP_AMBIENT.cloud.frame,
  MAP_AMBIENT.wave.frame,
];

/** Story 5.6: every map layout anchor of MAP_AMBIENT (build_map.py writes them; validate:content requires them). */
export const MAP_AMBIENT_ANCHORS: readonly string[] = [
  MAP_AMBIENT.whale.id,
  MAP_AMBIENT.fountain.id,
  ...MAP_AMBIENT.cloud.anchors,
  ...MAP_AMBIENT.wave.anchors,
];
