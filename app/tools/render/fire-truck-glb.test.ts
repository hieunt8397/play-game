import { existsSync, readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import blocking from '../../src/content/generated/fire-truck.camera.json';

const wheels = ['FL', 'FR', 'RL', 'RR'].map((corner) => `wheel_${corner}`);
const chibi = ['body', 'head', 'arm_L', 'arm_R', 'leg_L', 'leg_R', 'tail', 'eyes', 'lids'];
const flames = Array.from({ length: 5 }, (_, index) => `flame_${index + 1}`);
const trucks = ['light_L', 'light_R', 'ladder_base', 'ladder_1', 'ladder_2', 'ladder_3', 'basket', 'hose_base', 'nozzle', 'nozzle_tip', 'eyes', 'lids', ...wheels];
const models: Record<string, string[]> = {
  truck: ['fire_truck', ...trucks.map((joint) => `fire_truck.${joint}`)],
  shiba: ['shiba', ...[...chibi, 'helmet'].map((joint) => `shiba.${joint}`)],
  cat: ['cat', ...chibi.map((joint) => `cat.${joint}`)],
  neighbour: ['neighbour', ...chibi.map((joint) => `neighbour.${joint}`)],
  bell: ['bell', 'bell.swing'], door: ['door', 'station.door'],
  ...Object.fromEntries(flames.map((flame) => [flame, [flame, ...['body', 'face', 'arms'].map((joint) => `${flame}.${joint}`)]])),
  ...Object.fromEntries(['car', 'car-yellow', 'car-lilac'].map((car) => [car, ['car', ...wheels.map((wheel) => `car.${wheel}`)]])),
};

interface Asset {
  nodes: { name: string; children?: number[]; extras?: { name?: string } }[];
  meshes: { primitives: { indices: number }[] }[];
  accessors: { count: number }[];
  extensionsUsed?: string[];
}

describe('fire-truck runtime art', () => {
  it('parents the shipped basket to the ladder', () => {
    const glb = readFileSync(new URL('../../public/assets/fire-truck/truck.glb', import.meta.url));
    const { nodes } = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as Asset;
    const ladder = nodes.findIndex((node) => node.name === 'fire_truck.ladder_base');
    const basket = nodes.findIndex((node) => node.name === 'fire_truck.basket');
    expect(basket).toBeGreaterThanOrEqual(0);
    const descendants = (index: number): number[] => (nodes[index]!.children ?? []).flatMap((child) => [child, ...descendants(child)]);
    expect(descendants(ladder)).toContain(basket);
  });

  it('ships the rainbow as a translucent stage plate, not an actor or atlas frame', async () => {
    const assets = new URL('../../public/assets/', import.meta.url);
    expect(existsSync(new URL('fire-truck/rainbow.glb', assets))).toBe(false);
    expect(blocking.places).not.toHaveProperty('rainbow');
    const atlas = JSON.parse(readFileSync(new URL('atlases/fire-truck.json', assets), 'utf8')) as { frames: Record<string, unknown> };
    expect(atlas.frames).not.toHaveProperty('rainbow/idle/00');
    const { data, info } = await sharp(readFileSync(new URL('bg/fire-truck-rainbow.png', assets))).raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height, info.channels]).toEqual([1024, 768, 4]);
    expect(data[(700 * info.width + 512) * 4 + 3]).toBe(0);
    expect(data.some((value, index) => index % 4 === 3 && value === 255)).toBe(true);
    expect(data.some((value, index) => index % 4 === 3 && value > 0 && value < 255)).toBe(true);
  });

  it('wraps both driving strips with matching edge pixels', async () => {
    for (const name of ['town', 'road']) {
      const path = new URL(`../../public/assets/bg/fire-truck-drive-${name}.png`, import.meta.url);
      const { data, info } = await sharp(readFileSync(path)).raw().toBuffer({ resolveWithObject: true });
      const stride = info.width * info.channels;
      for (let row = 0; row < info.height; row++) {
        const left = row * stride;
        const right = left + stride - info.channels;
        if (data[left + 3] === 0 && data[right + 3] === 0) continue;
        expect(data.compare(data, right, right + info.channels, left, left + info.channels), name).toBe(0);
      }
    }
  });

  it('ships the exact pose nodes with meshopt and within the budgets', () => {
    const known = new Set<string>();
    const costs: Record<string, { draws: number; triangles: number }> = {};
    let bytes = 0;
    for (const [model, names] of Object.entries(models)) {
      const glb = readFileSync(new URL(`../../public/assets/fire-truck/${model}.glb`, import.meta.url));
      expect(glb.toString('ascii', 0, 4), model).toBe('glTF');
      const asset = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12))) as Asset;
      const actual = new Set(asset.nodes.map(({ name, extras }) => extras?.name ?? name));
      for (const name of names) expect(actual, model).toContain(name);
      for (const name of actual) known.add(name);
      expect(asset.extensionsUsed, model).toContain('EXT_meshopt_compression');
      const primitives = asset.meshes.flatMap(({ primitives }) => primitives);
      const triangles = primitives.reduce((count, primitive) => count + asset.accessors[primitive.indices]!.count / 3, 0);
      costs[model] = { draws: primitives.length, triangles };
      if (model.startsWith('car') || model === 'truck') {
        expect(triangles, model).toBeLessThanOrEqual(20_000);
        expect(primitives.length, model).toBeLessThanOrEqual(25);
      }
      bytes += glb.length;
    }
    expect(bytes).toBeLessThanOrEqual(5 * 1024 * 1024);
    const crew = ['truck', 'shiba'];
    const station = ['bell', 'door'];
    const traffic = ['car', 'car-lilac', 'car-yellow'];
    const rescue = ['cat', 'neighbour', ...flames];
    const scenes = {
      station: { cast: [...crew, ...station], triangles: 90_000 },
      departure: { cast: [...crew, ...station, ...traffic], triangles: 90_000 },
      road: { cast: [...crew, ...traffic], triangles: 90_000 },
      arrival: { cast: [...crew, ...traffic, ...rescue], triangles: 120_000 },
      rescue: { cast: [...crew, ...rescue], triangles: 120_000 },
      finale: { cast: [...crew, 'cat', 'neighbour'], triangles: 90_000 },
      return: { cast: [...crew, ...traffic, 'cat', 'neighbour'], triangles: 90_000 },
    };
    for (const [name, { cast, triangles }] of Object.entries(scenes)) {
      expect(cast.reduce((total, actor) => total + costs[actor]!.draws, 0), name).toBeLessThanOrEqual(120);
      expect(cast.reduce((total, actor) => total + costs[actor]!.triangles, 0), name).toBeLessThanOrEqual(triangles);
    }
    for (const [pose, joints] of Object.entries(blocking.poses)) {
      for (const joint of Object.keys(joints)) expect(known, pose).toContain(joint);
    }
  });
});
