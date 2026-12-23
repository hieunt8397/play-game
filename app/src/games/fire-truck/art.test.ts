import { readFileSync } from 'node:fs';
import { Euler, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { VISUAL as V } from '../../content/games/fire-truck.ts';
import { HEIGHT, WIDTH } from './choreography.ts';
import { mattePlate } from './plates.ts';

type WheelAsset = {
  nodes: { name: string; mesh?: number; rotation?: [number, number, number, number] }[];
  meshes: { primitives: { attributes: { POSITION: number } }[] }[];
  accessors: { min: number[]; max: number[] }[];
};

describe('Fire Truck art at runtime', () => {
  it.each(['car', 'car-lilac', 'car-yellow'])('keeps the real %s wheel mesh on its axle through a full roll', (name) => {
    const bytes = readFileSync(new URL(`../../../public/assets/fire-truck/${name}.glb`, import.meta.url));
    const asset = JSON.parse(bytes.toString('utf8', 20, 20 + bytes.readUInt32LE(12))) as WheelAsset;
    const runtimeAxis = String(V.rig.carAxle);
    for (const corner of ['FL', 'FR', 'RL', 'RR']) {
      const joint = asset.nodes.find((item) => item.name === `car.wheel_${corner}`)!;
      const paint = asset.nodes.find((item) => item.name === `${joint.name}.paint`)!;
      const bounds = asset.accessors[asset.meshes[paint.mesh!]!.primitives[0]!.attributes.POSITION]!;
      const extents = bounds.max.map((value, axis) => value - bounds.min[axis]!);
      const thin = extents.indexOf(Math.min(...extents));
      const paintRest = new Quaternion(...(paint.rotation ?? [0, 0, 0, 1]));
      const jointRest = new Quaternion(...(joint.rotation ?? [0, 0, 0, 1]));
      const localAxle = new Vector3(Number(thin === 0), Number(thin === 1), Number(thin === 2)).applyQuaternion(paintRest);
      const bodyYaw = new Quaternion().setFromEuler(new Euler(0, Math.PI / 3, 0));
      const restAxle = localAxle.clone().applyQuaternion(jointRest).applyQuaternion(bodyYaw);
      expect(Math.abs(restAxle.y)).toBeLessThan(0.02);
      for (let turn = 0; turn <= 8; turn++) {
        const angle = turn * Math.PI / 4;
        const spin = new Quaternion().setFromEuler(new Euler(runtimeAxis === 'x' ? angle : 0,
          runtimeAxis === 'z' ? angle : 0, runtimeAxis === 'y' ? -angle : 0, 'YZX'));
        const axle = localAxle.clone().applyQuaternion(spin).applyQuaternion(jointRest).applyQuaternion(bodyYaw);
        expect(axle.distanceTo(restAxle)).toBeLessThan(0.02);
      }
    }
  });

  it.each([true, false])('feathers the moving edge but leaves the settled foreground whole (station %s)', (station) => {
    const pixels = new Uint8ClampedArray(WIDTH * HEIGHT * V.plates.pixelSize).fill(255);
    const settled = pixels.slice();
    mattePlate(pixels, WIDTH, HEIGHT, station, true);
    mattePlate(settled, WIDTH, HEIGHT, station, false);
    const sample = (array: Uint8ClampedArray, fromEdge: number, row: number) =>
      array[(row * WIDTH + (station ? WIDTH - 1 - fromEdge : fromEdge)) * V.plates.pixelSize + V.plates.alphaChannel];
    expect(sample(pixels, 0, 350)).toBe(0);
    expect(sample(pixels, V.plates.sideFeather / 2, 350)).toBe(128);
    expect(sample(pixels, V.plates.sideFeather, 350)).toBe(255);
    expect(sample(settled, 0, 350)).toBe(255);
    expect(sample(settled, 200, 108)).toBe(station ? 0 : 254);
    expect(sample(settled, 200, 730)).toBe(0);
  });
});
