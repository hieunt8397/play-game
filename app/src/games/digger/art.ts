import cameraJson from '../../content/generated/digger.camera.json';
import { DIGGER_VIS as V } from '../../content/games/digger';
import type { Placement, ToyCamera, ToyStageOptions } from '../../core/toy-stage';
import type { Poses } from './motion';

const source = cameraJson.places;
const places: Record<string, Placement> = {
  ...source,
  truck: source.dump_truck,
  truck_loading: source.dump_truck_loading,
  truck_dump: source.dump_truck_dumping,
  truck_parked: { ...source.dump_truck_parked, scale: V.dump.parkScale },
  roller_start: { ...source.roller_roll_start, x: V.roll.startX },
  roller_end: source.roller_roll_end,
  hole: source.hole_fill,
  bone: source.surprise,
  duck: source.surprise,
  shell: source.surprise,
  span_1: source.span_stacked_1,
  span_2: source.span_stacked_2,
  span_3: source.span_stacked_3,
  span_stack_1: source.span_stacked_1,
  span_stack_2: source.span_stacked_2,
  span_stack_3: source.span_stacked_3,
  convoy_truck_start: source.convoy_dump_truck_start,
  convoy_truck_bridge: source.convoy_dump_truck_bridge,
  convoy_truck_end: source.convoy_dump_truck_end,
};

export const diggerArt = {
  camera: cameraJson as unknown as ToyCamera,
  stageOptions: cameraJson.stageOptions as unknown as Omit<ToyStageOptions, 'camera'>,
  deck: cameraJson.convoyDeck,
  places,
  poses: cameraJson.poses as unknown as Poses,
};
