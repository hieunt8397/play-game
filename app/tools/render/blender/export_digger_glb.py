"""Export rigid digger toys with named pivots and locally decoded meshopt."""

import argparse
import json
import struct
import sys
from pathlib import Path

import bpy
from mathutils.bvhtree import BVHTree

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_digger as art

APP = Path(__file__).resolve().parents[3]
VEHICLES = dict(excavator=art.excavator, dump_truck=art.truck, roller=art.roller, crane=art.crane)
MODELS = (*VEHICLES, 'span', 'pile', 'hole_fill', 'clump', 'bone', 'shell', 'duck', 'shiba')


def model(name):
    if name in VEHICLES:
        return VEHICLES[name]()
    if name == 'span':
        return art.span(1, True)
    if name == 'pile':
        return art.pile()
    if name in ('bone', 'shell', 'duck'):
        art.surprise_props()
        return bpy.data.objects['surprise.' + name]
    if name == 'shiba':
        return art.shiba()
    root = art.pivot(name)
    if name == 'clump':
        art.stone('rounded clump', root, (0, 0, .12), (.23, .18, .15), 'clod', 2)
    else:
        art.heap('rising fill', root, (0, 0, -.035), (1.15, 1.55, .21), 'dirt', 2)
    return root


def ambient_tree(parts, graph):
    vertices, faces = [], []
    for part in parts:
        if part.type != 'MESH' or part.hide_render:
            continue
        evaluated = part.evaluated_get(graph)
        data = evaluated.to_mesh()
        start = len(vertices)
        vertices.extend(part.matrix_world @ vertex.co for vertex in data.vertices)
        faces.extend(tuple(start + index for index in polygon.vertices) for polygon in data.polygons)
        evaluated.to_mesh_clear()
    return BVHTree.FromPolygons(vertices, faces)


AMBIENT_RAYS = ((0, 0, 1), (.75, 0, .66), (-.75, 0, .66), (0, .75, .66), (0, -.75, .66),
                (.64, .64, .42), (-.64, .64, .42), (.64, -.64, .42), (-.64, -.64, .42))


def ambient(tree, position, normal):
    tangent = normal.orthogonal().normalized()
    bitangent = normal.cross(tangent)
    origin = position + normal * .003
    distance_limit = .32
    blocked = 0
    for horizontal, vertical, outward in AMBIENT_RAYS:
        ray = horizontal * tangent + vertical * bitangent + outward * normal
        distance = tree.ray_cast(origin, ray, distance_limit)[3]
        if distance is not None:
            blocked += (1 - distance / distance_limit) ** 1.6
    return max(.72, .91 + .09 * (.5 + .5 * normal.z) - .24 * blocked / len(AMBIENT_RAYS))


def consolidate(root):
    """Bake evaluated parts, paint and soft bottom shading without moving hinges."""
    art.optimize(bpy.context.scene)
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    source = list(art.descendants(root))
    occluders = ambient_tree(source, graph)
    joints = {root, *(part for part in source if part.name.startswith(root.name + '.'))}
    buckets = {joint: [] for joint in joints}
    for part in source:
        if part.type != 'MESH':
            continue
        owner = part.parent
        while owner not in joints:
            owner = owner.parent
        buckets[owner].append(part)
    material = bpy.data.materials.new('Toy vinyl')
    material.use_nodes = True
    shader = art.principled(material)
    shader.inputs['Roughness'].default_value = .44
    colour = material.node_tree.nodes.new('ShaderNodeVertexColor')
    colour.layer_name = 'Paint'
    material.node_tree.links.new(colour.outputs['Color'], shader.inputs['Base Color'])
    for joint, parts in sorted(buckets.items(), key=lambda item: item[0].name):
        joint['name'] = joint.name
        if not parts:
            continue
        vertices, faces, colours, normals = [], [], [], []
        inverse = joint.matrix_world.inverted()
        for part in parts:
            if joint.name.endswith('.lids') and part.name.startswith('upper lid'):
                continue
            evaluated = part.evaluated_get(graph)
            data = evaluated.to_mesh()
            matrix = inverse @ part.matrix_world
            normal_matrix = matrix.to_3x3().inverted_safe().transposed()
            world_normal_matrix = part.matrix_world.to_3x3().inverted_safe().transposed()
            offset = len(vertices)
            vertices.extend(matrix @ point.co for point in data.vertices)
            data.calc_loop_triangles()
            visibility = {}
            for triangle in data.loop_triangles:
                faces.append(tuple(offset + index for index in triangle.vertices))
                base = art.principled(data.materials[triangle.material_index]).inputs['Base Color'].default_value
                for index in triangle.loops:
                    local_normal = data.corner_normals[index].vector
                    vertex = data.loops[index].vertex_index
                    key = vertex, tuple(round(value, 4) for value in local_normal)
                    if key not in visibility:
                        position = part.matrix_world @ data.vertices[vertex].co
                        visibility[key] = ambient(occluders, position, (world_normal_matrix @ local_normal).normalized())
                    ao = visibility[key]
                    colours.append((*[channel * ao for channel in base[:3]], 1))
                    normals.append((normal_matrix @ local_normal).normalized())
            evaluated.to_mesh_clear()
        data = bpy.data.meshes.new(joint.name + ' paint')
        data.from_pydata(vertices, [], faces)
        data.materials.append(material)
        data.polygons.foreach_set('use_smooth', [True] * len(faces))
        data.normals_split_custom_set(normals)
        attribute = data.color_attributes.new(name='Paint', type='BYTE_COLOR', domain='CORNER')
        attribute.data.foreach_set('color', [value for colour in colours for value in colour])
        painted = bpy.data.objects.new(joint.name + '.paint', data)
        art.COLL.objects.link(painted)
        painted.parent = joint
    for joint in joints - {root}:
        parent = joint.parent
        while parent not in joints:
            parent = parent.parent
        if joint.parent != parent:
            world = joint.matrix_world.copy()
            joint.parent = parent
            joint.matrix_world = world
    for part in reversed(source):
        if part not in joints:
            bpy.data.objects.remove(part, do_unlink=True)


def read_glb(path):
    data = path.read_bytes()
    return json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])


def export_models(out):
    out.mkdir(parents=True, exist_ok=True)
    for name in MODELS:
        art.reset('GLB ' + name)
        root = model(name)
        root.location, root.rotation_euler, root.scale = (0, 0, 0), (0, 0, 0), (1, 1, 1)
        root.name = name
        if name == 'shiba':
            bpy.data.objects['shiba.head'].rotation_euler = (0, 0, 0)
        consolidate(root)
        for part in bpy.context.selected_objects:
            part.select_set(False)
        for part in [root, *art.descendants(root)]:
            part.select_set(True)
        path = out / (name + '.glb')
        bpy.ops.export_scene.gltf(filepath=str(path), export_format='GLB', use_selection=True,
            export_yup=True, export_animations=False, export_extras=True, export_texcoords=False,
            export_image_format='WEBP', export_vertex_color='NAME', export_vertex_color_name='Paint',
            export_meshopt_compression_enable=True, export_meshopt_extension='EXT_meshopt_compression')
        gltf = read_glb(path)
        primitives = [primitive for mesh in gltf['meshes'] for primitive in mesh['primitives']]
        triangles = sum(gltf['accessors'][primitive['indices']]['count'] // 3 for primitive in primitives)
        print(f'MODEL {name}: {path.stat().st_size} bytes, {triangles} triangles, {len(primitives)} draws', flush=True)
        assert name not in VEHICLES or (triangles <= 20_000 and len(primitives) <= 25), name
    assert sum((out / (name + '.glb')).stat().st_size for name in MODELS) <= 5 * 1024 * 1024


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--out', type=Path, default=APP / 'public/assets/digger')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    export_models(args.out)


if __name__ == '__main__':
    main()
