import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import camera from '../../src/content/generated/digger.camera.json';

const required = {
  excavator: ['turret', 'boom', 'stick', 'bucket', 'bucket_tip', 'track_L', 'track_R', 'eyes', 'lids'],
  dump_truck: ['bed', 'load', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR', 'eyes', 'lids'],
  roller: ['drum', 'wheel_L', 'wheel_R', 'eyes', 'lids'],
  crane: ['turntable', 'boom', 'extension', 'cable', 'hook', 'eyes', 'lids'],
  shiba: ['body', 'head', 'arm_L', 'arm_R', 'leg_L', 'leg_R', 'tail', 'eyes', 'lids', 'helmet'],
  span: [], pile: [], hole_fill: [], clump: [], bone: [], shell: [], duck: [],
};

interface Glb {
  nodes: { name?: string; extras?: { name?: string }; children?: number[] }[];
  accessors: { count: number }[];
  meshes: { primitives: { indices: number; attributes: Record<string, number> }[] }[];
  extensionsUsed: string[];
}

describe('Digger toy-stage GLB contract', () => {
  it('exports the exact joint names and paint, fits the geometry budgets, and resolves every pose target', () => {
    let bytes = 0;
    let visibleDraws = 0;
    let visibleTriangles = 0;
    const nodes = new Set<string>();
    for (const [name, parts] of Object.entries(required)) {
      const buffer = readFileSync(new URL(`../../public/assets/digger/${name}.glb`, import.meta.url));
      bytes += buffer.byteLength;
      expect(buffer.toString('ascii', 0, 4)).toBe('glTF');
      expect(buffer.readUInt32LE(4)).toBe(2);
      const json = JSON.parse(buffer.toString('utf8', 20, 20 + buffer.readUInt32LE(12))) as Glb;
      expect(json.extensionsUsed).toContain('EXT_meshopt_compression');
      expect(json.extensionsUsed).not.toContain('KHR_draco_mesh_compression');
      const originalNames = json.nodes.map((node) => node.extras?.name);
      expect(originalNames).toContain(name);
      for (const part of parts) expect(originalNames, name).toContain(`${name}.${part}`);
      for (const original of originalNames) if (original) nodes.add(original);
      const primitives = json.meshes.flatMap((mesh) => mesh.primitives);
      expect(primitives.every((primitive) => 'COLOR_0' in primitive.attributes)).toBe(true);
      const triangles = primitives.reduce((total, primitive) => total + json.accessors[primitive.indices]!.count / 3, 0);
      if (parts.length > 0) {
        expect(primitives.length, name).toBeLessThanOrEqual(25);
        expect(triangles, name).toBeLessThanOrEqual(20_000);
      }
      visibleDraws += primitives.length * (name === 'span' ? 3 : 1);
      visibleTriangles += triangles * (name === 'span' ? 3 : 1);
    }
    expect(bytes).toBeLessThanOrEqual(5 * 1024 * 1024);
    expect(visibleDraws).toBeLessThanOrEqual(120);
    expect(visibleTriangles).toBeLessThanOrEqual(90_000);
    for (const [pose, joints] of Object.entries(camera.poses)) {
      for (const name of Object.keys(joints)) expect(nodes, pose).toContain(name);
    }
  });
});
