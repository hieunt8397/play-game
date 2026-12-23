// The Map's stations (Story 1.4). Layout ids on the map (spec 1.4 › Reserved ids):
//   anchors[id] ground pivot, anchors[`${id}-stop`] kart parking point, hits[id] hit polygon,
//   slots[...] decoration slots listed here. `npm run check` validates them against map.layout.json.
// Story 1.5 adds the parent-facing `label` (also the text of `vo.shell.station-name.<id>`) and
// `awake`: only awake stations open a game and get invitations; sleeping ones bounce with a happy
// sound. Story 1.7 may derive `awake` from games/registry.ts instead.
// Story 7.1: one shell station, `home` ("Nhà Xoài"), is not a game: its kart trip opens the yard
// (scenes/HomeYard, content/home.ts) instead of a MiniGame. It is not a GameId (Scene key === GameId
// stays true for real games) and has no decoration slot.
// Story 7.2: only the island games (ISLAND_GAME_IDS) have a station; the yard games open from the yard.
// 2026-11-13 (spec-dao-moi-xe-ra-dao): the rides (RIDES) — the train on its loop round the island, the plane on its
// airstrip, the rocket on its launch pad — are not stations: no kart stop, no road; a tap opens their game.
import { ISLAND_GAME_IDS, type IslandGameId, type RideGameId } from './types.ts';

/** Story 7.1: the shell station that opens the yard. */
export const HOME_STATION = 'home' as const;
export type HomeStationId = typeof HOME_STATION;
/** Every island station id: the 7 games and the home station. */
export type StationId = IslandGameId | HomeStationId;
export const STATION_IDS: readonly StationId[] = [...ISLAND_GAME_IDS, HOME_STATION];

/** Story 7.1: true for the home station (its trip opens the yard). */
export function isHomeStation(id: string): id is HomeStationId {
  return id === HOME_STATION;
}

export interface Station {
  readonly id: StationId;
  /** Station label under the station (parent-facing, UX-DR42); same text as its name line. */
  readonly label: string;
  /** True when the station's game is playable (ice-cream; Story 3.1 wakes pizza, Story 3.3 dino-puzzle, Story 3.5 shadow-match, Story 4.1 race, Story 4.3 fishing, Story 4.5 touch-talk; Story 7.1 home opens the yard). */
  readonly awake: boolean;
  /**
   * Decoration slot ids on the map (`slot.<id>-<n>` objects in art/map.blend), n = 1..k with no gaps.
   * The order is the art pipeline's slot order (build_map.py, the layout checks); the runtime no longer
   * uses slots (island decorations were removed, 2026-10-21).
   */
  readonly slots: readonly string[];
}

/**
 * Decoration slots per station (Story 2.2, review loop 1b): up to 2 points beside each station, placed
 * by build_map.py (SLOT_OFFSETS). A second slot exists only where it fits the decoration rules beside
 * the station (tools/layout/rules.ts › validateDecorations); the rule is >= 1 for a game station.
 * Story 7.1: the pizza station's second slot gave its ground to the home station (slots are unused at
 * runtime); the home station has none (the validator requires slots only for game stations).
 */
const SLOT_COUNT: Readonly<Record<StationId, number>> = {
  'ice-cream': 2,
  pizza: 1,
  race: 2,
  fishing: 1,
  'touch-talk': 1,
  'dino-puzzle': 1,
  'shadow-match': 1,
  home: 0,
};

/** The decoration slot ids of a station: `<id>-1..count`. */
export const slotIds = (id: StationId, count: number = SLOT_COUNT[id]): string[] =>
  Array.from({ length: count }, (_, i) => `${id}-${i + 1}`);

const station = (id: StationId, label: string, awake = false): Station => ({
  id,
  label,
  awake,
  slots: slotIds(id),
});

export const STATIONS: readonly Station[] = [
  station('ice-cream', 'Xe kem', true),
  station('pizza', 'Tiệm pizza', true),
  station('race', 'Đường đua', true),
  station('fishing', 'Hồ cá', true),
  station('touch-talk', 'Chạm là nói', true),
  station('dino-puzzle', 'Công viên khủng long', true),
  station('shadow-match', 'Hang tìm bóng', true),
  // Story 7.1: Nhà Xoài, the yard with 5 play corners (always awake: it opens the yard, not a game).
  station(HOME_STATION, 'Nhà Xoài', true),
];

/** The 7 game stations (decorations, play-again icons and the GAME_IDS checks use these). */
export const GAME_STATIONS: readonly (Station & { readonly id: IslandGameId })[] = STATIONS.filter(
  (s): s is Station & { readonly id: IslandGameId } => s.id !== HOME_STATION,
);

/**
 * 2026-11-13: a ride on the island. Layout ids on the map: `anchors[id]` its home spot (Ga tàu for the train, the
 * airstrip, the launch pad: the camera zooms there and the post-round pull-back comes back there), `hits[id]` the
 * tap area of the parked or stopped ride (the train's moving tap area follows it; core/map-rides).
 */
export interface Ride {
  readonly id: RideGameId;
  /** Parent-facing label (same text as its name line `vo.shell.station-name.<id>`). */
  readonly label: string;
}

export const RIDES: readonly Ride[] = [
  { id: 'train', label: 'Tàu hỏa' },
  { id: 'plane', label: 'Máy bay' },
  { id: 'rocket', label: 'Tên lửa' },
  // 2026-11-30 (spec-mua-lan): the lion flying in the sky over the island.
  { id: 'lion-dance', label: 'Múa lân' },
  { id: 'digger', label: 'Máy xúc công trường' },
  { id: 'fire-truck', label: 'Lính cứu hỏa' },
];

/** The rail loop round the island (`path.rail`, closed: its last point joins its first). */
export const RAIL_PATH = 'rail';
/** The plane's loop over the sea (`path.plane-loop`, closed; it starts and ends at the airstrip). */
export const PLANE_LOOP_PATH = 'plane-loop';

/** Where the kart starts on the map (`anchor.kart-start`). */
export const KART_START_ANCHOR = 'kart-start';
/** The kart frame on the map atlas (the Map's tappable prop in Epic 1). */
export const KART_FRAME = 'kart/idle/00';
/** The drivable road centreline (`path.road`). */
export const ROAD_PATH = 'road';
/** The kart parking anchor of a station. */
export const stopAnchor = (id: StationId): string => `${id}-stop`;
/** The idle frame of a station on the map atlas. */
export const stationFrame = (id: string): string => `${id}/idle/00`;
