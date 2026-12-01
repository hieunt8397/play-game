# Múa lân (spec-mua-lan, W1): builds the real-time lion and writes app/public/assets/lion-dance/lion.glb.
#
#   blender -b --factory-startup --python-exit-code 1 --python export_lion_glb.py -- \
#     [--out <lion.glb>] [--blend <lion.blend>] [--work <dir>] [--stills <dir>] [--quality 85]
#
# Pipeline (moved from the approved scratchpad prototypes lion/{head2,body,full,web3d}):
#   lion_body.build()   cloth body, puffy trousers, paw boots, BODY_RIG         (lion_body.py)
#   lion_head.build()   harrylanxi0417 head (CC BY 4.0), lids, fur, pompoms      (lion_head.py)
#   lion_rig.assemble() / unify()  one rig, fur cards + shell fur, AO, `lixi`    (lion_rig.py)
#   lion_clips.bake()   every clip as an action (30 fps)                        (lion_clips.py)
#   glTF export: skinned, all bones, actions, WebP textures, EXT_meshopt_compression (decoded by three's local
#   meshopt_decoder.module.js — no CDN), COLOR_0 = the `AO` attribute; then the GLB's JSON is patched: hair
#   cards are double-sided MASK, shell layers single-sided MASK with cutoffs rising outward, and sheen = tint x weight.
#
# Runtime contract (W3/W4): bones root, front_hips, rear_hips, neck, spine1-7, tail, thigh_/shin_{FL,FR,RL,RR},
# head_ctrl, jaw, lid_L, lid_R, ear_L, ear_R, horn_pom. Mesh node `lixi` (child of the jaw bone) is the envelope in
# the mouth — visible in the file; the runtime hides it until rear_catch's CATCH_FRAME. Materials named rt_fur_* /
# rt_shell_* are alpha-tested hair (alphaToCoverage recommended). Every clip keys every bone at every frame: do not
# strip "constant" tracks at runtime (sleep holds the lids shut with one). glTF space: Y up, metres, the floor is
# y = 0, the lion stands at the origin facing +Z (its left is +X); the printed LIXI lines give the envelope's rest and
# catch positions (rear_catch, CATCH_FRAME).
import json
import math
import os
import struct
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lion_body  # noqa: E402
import lion_clips  # noqa: E402
import lion_head  # noqa: E402
import lion_rig  # noqa: E402

APP = os.path.abspath(os.path.join(HERE, '..', '..', '..'))
ROOT = os.path.dirname(APP)
HEAD_GLB = os.path.join(ROOT, 'assets', '_dl', 'sketchfab-2026-11-30', 'lion-head-harry', 'head.glb')


def arg(name, default=None):
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    return a[a.index(name) + 1] if name in a else default


OUT = os.path.abspath(arg('--out', os.path.join(APP, 'public', 'assets', 'lion-dance', 'lion.glb')))
WORK = os.path.abspath(arg('--work', os.path.join(os.environ.get('TEMP', '/tmp'), 'lion-glb-work')))
BLEND = arg('--blend')
STILLS = arg('--stills')
QUALITY = int(arg('--quality', '85'))
MAX_BYTES = 8 * 1024 * 1024
MAX_TRIS = 120_000
SHELL_CUT = (0.06, 0.86)  # alpha cutoff of the innermost / outermost shell layer


def sheen_table():
    """Blender sheen per material: the glTF exporter writes the tint at full strength and drops Sheen Weight, which
    washes every satin out in three.js; the GLB gets sheenColorFactor = tint x weight instead."""
    out = {}
    for m in bpy.data.materials:
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m.use_nodes else None
        if b is None:
            continue
        w = b.inputs['Sheen Weight'].default_value
        tint = list(b.inputs['Sheen Tint'].default_value)[:3]
        out[m.name] = ([round(c * w, 4) for c in tint], round(b.inputs['Sheen Roughness'].default_value, 3), w)
    return out


def patch_glb(path, sheen):
    with open(path, 'rb') as fh:
        data = fh.read()
    magic, ver, _ = struct.unpack_from('<III', data, 0)
    jlen, jtype = struct.unpack_from('<II', data, 12)
    j = json.loads(data[20:20 + jlen].decode('utf-8'))
    rest = data[20 + jlen:]
    shells = {}
    for m in j.get('materials', []):
        n = m.get('name', '')
        ext = m.get('extensions', {})
        if 'KHR_materials_sheen' in ext and n in sheen:
            col, rough, w = sheen[n]
            if w <= 1e-3:
                del ext['KHR_materials_sheen']
            else:
                ext['KHR_materials_sheen'] = {'sheenColorFactor': col, 'sheenRoughnessFactor': max(rough, 0.3)}
        if n.startswith('rt_shell_'):
            cname, k = n[len('rt_shell_'):].rsplit('_', 1)
            shells.setdefault(cname, []).append((int(k), m))
        elif n.startswith('rt_fur'):
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = 0.5
            m['doubleSided'] = True
    for cname, lst in shells.items():
        nmax = max(k for k, _ in lst)
        for k, m in lst:
            t = (k - 1) / max(nmax - 1, 1)
            m['alphaMode'] = 'MASK'
            m['alphaCutoff'] = round(SHELL_CUT[0] + (SHELL_CUT[1] - SHELL_CUT[0]) * t ** 1.15, 3)
            m['doubleSided'] = False
    js = json.dumps(j, separators=(',', ':')).encode('utf-8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    total = 12 + 8 + len(js) + len(rest)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<III', magic, ver, total))
        fh.write(struct.pack('<II', len(js), jtype))
        fh.write(js)
        fh.write(rest)
    return j


def main():
    os.makedirs(WORK, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.fps = lion_clips.FPS

    body = lion_body.build()
    head = lion_head.build(HEAD_GLB)
    lion_rig.assemble(head, body['socket'])
    info = lion_rig.unify(body, head, WORK)
    rig = body['rig']
    clips = lion_clips.bake(rig)

    # ------------------------------------------------------------------ checks: triangles, textures
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    tris = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes)
    for o in meshes:
        print('MESH %-18s tris=%6d mats=%s' % (o.name, sum(len(p.vertices) - 2 for p in o.data.polygons),
                                              [m.name for m in o.data.materials]))
    print('TOTAL_TRIS', tris)
    assert tris <= MAX_TRIS, 'lion has %d triangles (cap %d)' % (tris, MAX_TRIS)
    for im in bpy.data.images:
        if im.size[0] > 2048 or im.size[1] > 2048:
            im.scale(min(im.size[0], 2048), min(im.size[1], 2048))

    # catch geometry (world, Blender Z-up): the lì xì at rear_catch's catch frame
    lixi = bpy.data.objects['lixi']
    lion_clips.pose_at(rig, 'rear_catch', lion_clips.CATCH_FRAME)
    catch = lixi.matrix_world.translation.copy()
    lion_clips.pose_at(rig, 'idle', 0)
    rest = lixi.matrix_world.translation.copy()
    if BLEND:
        os.makedirs(os.path.dirname(os.path.abspath(BLEND)), exist_ok=True)
        bpy.ops.file.pack_all()
        bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(BLEND), copy=True)

    # ------------------------------------------------------------------ export
    for o in bpy.context.selected_objects:
        o.select_set(False)
    for o in [rig] + meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = rig
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    sheen = sheen_table()
    bpy.ops.export_scene.gltf(
        filepath=OUT, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_skins=True, export_def_bones=False, export_leaf_bone=False, export_animations=True,
        export_animation_mode='ACTIONS', export_force_sampling=True, export_frame_step=1,
        export_optimize_animation_size=False, export_optimize_animation_keep_anim_armature=True,
        export_image_format='WEBP', export_image_quality=QUALITY, export_materials='EXPORT', export_normals=True,
        export_texcoords=True, export_tangents=False, export_vertex_color='NAME', export_vertex_color_name='AO',
        export_all_vertex_colors=False, export_cameras=False, export_lights=False, export_extras=False,
        export_meshopt_compression_enable=True, export_meshopt_extension='EXT_meshopt_compression')
    j = patch_glb(OUT, sheen)
    size = os.path.getsize(OUT)
    print('GLB', OUT, size, 'bytes')
    print('ANIMS', [a['name'] for a in j.get('animations', [])])
    print('EXT', j.get('extensionsUsed'), 'REQ', j.get('extensionsRequired'))
    print('CLIPS', json.dumps(clips))
    # glTF is Y-up, -Blender Y = +glTF Z: the lion faces +Z in the GLB
    print('LIXI rest (gltf xyz) %.3f %.3f %.3f' % (rest.x, rest.z, -rest.y))
    print('LIXI catch (gltf xyz) %.3f %.3f %.3f  at %.3fs' % (catch.x, catch.z, -catch.y,
                                                             lion_clips.CATCH_FRAME / lion_clips.FPS))
    assert size <= MAX_BYTES, 'lion.glb is %d bytes (cap %d)' % (size, MAX_BYTES)

    if STILLS:
        stills(rig, STILLS)


def stills(rig, outdir):
    """Cycles check stills on a plain floor (same camera as the approved lion_q.png)."""
    from mathutils import Vector
    os.makedirs(outdir, exist_ok=True)
    scene = bpy.context.scene
    bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, 0))
    fm = bpy.data.materials.new('floor')
    fm.use_nodes = True
    fb = next(n for n in fm.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    fb.inputs['Base Color'].default_value = lion_head.srgb('#A44836')
    fb.inputs['Roughness'].default_value = 0.7
    bpy.context.object.data.materials.append(fm)
    world = bpy.data.worlds.new('day')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs['Color'].default_value = lion_head.srgb('#C9D6E6')
    world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    scene.collection.objects.link(sun)
    sun.data.energy = 3.4
    sun.data.color = lion_head.srgb('#FFE6C8')[:3]
    sun.rotation_euler = (math.radians(48), 0, math.radians(-40))
    cam = bpy.data.cameras.new('cam')
    cam.lens = 50
    camo = bpy.data.objects.new('cam', cam)
    scene.collection.objects.link(camo)
    scene.camera = camo
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1000, 700
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.exposure = -0.35
    target = Vector((0, 1.0, 1.0))  # (dep) taller, longer lion
    shots = [('rest', 'idle', 0, (-0.62, -0.75, 0.2), 6.4), ('side', 'idle', 0, (-1.0, -0.05, 0.08), 6.4),
             ('low', 'idle', 0, (-0.3, -1.0, -0.05), 4.8),
             ('catch', 'rear_catch', lion_clips.CATCH_FRAME + 2, (-0.62, -0.75, 0.2), 6.6),
             ('crouch', 'hop', 5, (-0.62, -0.75, 0.2), 6.4), ('air', 'hop_wild', 13, (-0.62, -0.75, 0.2), 6.4),
             ('sleep', 'sleep', 0, (-0.62, -0.75, 0.2), 6.4), ('happy', 'happy', 8, (-0.62, -0.75, 0.2), 6.4),
             ('shake', 'shake', 7, (-0.62, -0.75, 0.2), 6.4),
             ('catch_close', 'rear_catch', lion_clips.CATCH_FRAME + 3, (-0.55, -0.8, 0.1), 2.2, 'lixi'),
             ('chin_close', 'idle', 0, (-0.35, -0.9, -0.25), 2.4, 'lixi'),
             ('ears_up', 'hop', 13, (-0.2, -1.0, 0.15), 3.0, 'head'),
             ('ears_down', 'hop', 9, (-0.2, -1.0, 0.15), 3.0, 'head')]
    for tag, name, fr, d, dist, *aim in shots:
        lion_clips.pose_at(rig, name, fr)
        lixi = bpy.data.objects['lixi']
        lixi.hide_render = name != 'rear_catch' and tag not in ('rest', 'low')
        tgt = target
        if aim and aim[0] == 'lixi':
            tgt = lixi.matrix_world.translation + Vector((0, 0, 0.15))
        elif aim:
            tgt = rig.matrix_world @ rig.pose.bones['head_ctrl'].head
        camo.location = tgt + Vector(d).normalized() * dist
        camo.rotation_euler = (tgt - camo.location).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = os.path.join(outdir, 'w1_%s.png' % tag)
        bpy.ops.render.render(write_still=True)


main()
