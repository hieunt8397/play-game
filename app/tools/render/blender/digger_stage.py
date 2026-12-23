"""Make the two pipeline plate scenes and project the playable toy-stage setup."""

import json
import math
from pathlib import Path

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

import build_digger as art

SIZE = (1024, 768)
VEHICLES = tuple(art.JOINTS)
STACK = [(6.27, -2.02, .053 + idx * .54, -3 + 3 * idx, 1) for idx in range(3)]
LAID = [(1.90 + idx * 1.497, -.12, .004, 0, 1) for idx in range(3)]
FLAT_Z = .094
TRACK_Z = .192


def placement(position, yaw=0, scale=1):
    return dict(zip(('x', 'y', 'z', 'yaw', 'scale'), (*position, yaw, scale)))


def at(obj):
    return placement(obj.location, obj.rotation_euler.z, obj.scale.x)


def rotations(*names):
    return {name: {'rotate': dict(zip('xyz', bpy.data.objects[name].rotation_euler))} for name in names}


def excavator_pose():
    return rotations(*('excavator.' + key for key in ('turret', 'boom', 'stick', 'bucket')))


def crane_pose(pitch, length, yaw, extension=0):
    art.bend_crane(pitch, length, yaw)
    travel = art.CRANE_TIP * extension
    bpy.data.objects['crane.extension'].location = travel
    result = rotations(*('crane.' + key for key in ('turntable', 'boom', 'cable')))
    result['crane.extension'] = {'move': list(travel)}
    result['crane.cable']['scale'] = [1, 1, length]
    result['crane.hook'] = {'scale': [1, 1, 1 / length]}
    return result


def hook_over(root, target, lift):
    """Match the world-space hook to the centre of the span's lift sling."""
    bpy.context.view_layer.update()
    table = bpy.data.objects['crane.turntable'].matrix_world.translation
    offset = Vector(target[:3]) - table
    yaw = math.degrees(math.atan2(offset.x, -offset.y) - root.rotation_euler.z)
    # The boom base is offset in the rotating table. Solve the radial reach of its tip.
    low, high = -61., 7.
    radius = math.hypot(offset.x, offset.y)
    maximum = -(art.CRANE_TIP.y * math.cos(art.RAD(high)) - art.CRANE_TIP.z * math.sin(art.RAD(high)))
    extension = max(0, (radius + .304) / maximum - 1)
    for _ in range(30):
        middle = (low + high) / 2
        angle = art.RAD(middle)
        reach = -(art.CRANE_TIP.y * math.cos(angle) - art.CRANE_TIP.z * math.sin(angle)) * (1 + extension) - .304
        if reach < radius:
            low = middle
        else:
            high = middle
    pitch = (low + high) / 2
    crane_pose(pitch, 1, yaw, extension)
    bpy.context.view_layer.update()
    tip = bpy.data.objects['crane.cable'].matrix_world.translation
    assert (tip.xy - Vector(target[:2])).length < .012, (target, list(tip), pitch)
    length = (tip.z - target[2] - lift) / 1.05
    assert length >= .12, (target, length)
    return crane_pose(pitch, length, yaw, extension)


def camera_data(scene):
    cam = scene.camera
    hfov = cam.data.angle_x
    vfov = 2 * math.atan(math.tan(hfov / 2) * SIZE[1] / SIZE[0])
    sun = bpy.data.objects['Morning sun']
    return dict(stage=list(SIZE), render=list(SIZE), camera=dict(
        location=list(cam.location), rotation_euler_xyz=list(cam.rotation_euler), target=[.10, .06, 1.55],
        lens_mm=cam.data.lens, sensor_width_mm=cam.data.sensor_width, sensor_fit='HORIZONTAL',
        hfov_deg=math.degrees(hfov), vfov_deg=math.degrees(vfov), clip=[cam.data.clip_start, cam.data.clip_end],
        note='Blender Z-up. Y-up (x, z, -y). Poses use Blender local axes; yaw is radians.'), sun=dict(
        rotation_euler_xyz=list(sun.rotation_euler), direction_to_sun=list(-Vector((.64, .37, -.93)).normalized()),
        color_srgb='#FFE9CA', energy=sun.data.energy), stageOptions=dict(
        exposure=.98, environment=.31, skyFill='#E8F3FF', groundFill='#A8D6AC',
        shadow=dict(center=[0, -.2, 0], radius=15, softness=10, opacity=.2)))


def stage_data():
    scene = art.shot_scene('opening', 'Standard')
    data = camera_data(scene)
    objects = bpy.data.objects
    places = {name: at(objects[name]) for name in (*VEHICLES, 'shiba')}
    places.update(pile=at(objects['dirt.pile']), hole=placement((art.PIT_X, art.PIT_Y, 0)),
                  surprise=placement((-5.47, -2.18, 1.58), scale=1.5),
                  dump_truck_loading=at(objects['dump_truck']),
                  dump_truck_dumping=placement((-2.42, -.17, FLAT_Z), art.RAD(-76), .96),
                  dump_truck_parked=placement((-3.05, -1.83, FLAT_Z), art.RAD(32), .91),
                  roller_parked=at(objects['roller']), roller_roll_start=placement((-6.9, -.27, FLAT_Z), art.RAD(62)),
                  roller_roll_end=placement((.04, -.22, FLAT_Z), art.RAD(62), .91),
                  crane_parked=at(objects['crane']), crane_working=placement((6.14, 1.05, FLAT_Z), art.RAD(-11)),
                  hole_fill=placement((art.PIT_X, art.PIT_Y, -.69)))
    poses = {'excavator.rest': excavator_pose(), 'shiba.idle': rotations('shiba.head', 'shiba.arm_L', 'shiba.arm_R', 'shiba.tail'),
             'dump_truck.bed_down': {'dump_truck.bed': {'rotate': {'x': 0}}},
             'dump_truck.bed_tipped': {'dump_truck.bed': {'rotate': {'x': art.RAD(-53)}}},
             'crane.rest': crane_pose(-10, 1.06, -63)}
    for amount, scale in enumerate((0, .54, .78, 1)):
        poses['dump_truck.load_' + str(amount)] = {'dump_truck.load': {'scale': [scale, scale, scale], 'show': amount > 0}}
    for stage, scale in enumerate((1, .82, .57, 0)):
        poses['pile.stage_' + str(stage)] = {'pile': {'scale': [scale, scale, scale], 'show': scale > 0}}
    poses['hole_fill.risen'] = {'hole_fill': {'move': [0, 0, .69]}}
    for name in (*VEHICLES, 'shiba'):
        for state in ('awake', 'asleep'):
            awake = state == 'awake'
            poses[name + '.' + state] = {name + '.eyes': {'show': awake}, name + '.lids': {'show': not awake}}
    for idx, (stack, laid) in enumerate(zip(STACK, LAID), 1):
        for label, loc in (('stacked', stack), ('laid', laid)):
            places[f'span_{label}_{idx}'] = placement(loc[:3], art.RAD(loc[3]), loc[4])
    crane = objects['crane']
    art.place(crane, 6.14, 1.05, FLAT_Z, -11)
    for idx, (stack, gap) in enumerate(zip(STACK, LAID), 1):
        poses[f'crane.over_stack_{idx}'] = hook_over(crane, stack, .87)
        poses[f'crane.lifted_{idx}'] = hook_over(crane, stack, 1.41)
        poses[f'crane.over_gap_{idx}'] = hook_over(crane, gap, 1.41)
        poses[f'crane.lowered_{idx}'] = hook_over(crane, gap, .87)
    for shot, label in (('dig', 'reach_in'), ('scoop', 'swung_over_truck'), ('convoy', 'convoy')):
        scene = art.shot_scene(shot, 'Standard')
        objects = bpy.data.objects
        poses['excavator.' + label] = excavator_pose()
        if shot == 'dig':
            root = objects['excavator']
            art.fit_arm(root, (-4.68, -1.66, 1.56), -36)
            poses['excavator.scooped'] = excavator_pose()
            art.fit_arm(root, (-4.63, -1.60, 2.40), -36)
            poses['excavator.lifted'] = excavator_pose()
        elif shot == 'scoop':
            bucket = objects['excavator.bucket']
            bucket.rotation_euler.x -= art.RAD(49)
            poses['excavator.bucket_opened'] = excavator_pose()
        else:
            poses['shiba.waving'] = rotations('shiba.head', 'shiba.arm_L', 'shiba.arm_R', 'shiba.tail')
            places['shiba_convoy'] = at(objects['shiba'])
            poses['crane.convoy'] = crane_pose(20, .46, 177)
            for idx, name in enumerate(VEHICLES):
                root = objects[name]
                places[f'convoy_{name}_bridge'] = at(root)
                for point, x in (('start', -13 - idx * 4.05), ('end', 27 - idx * 4.05)):
                    art.place(root, x, root.location.y, FLAT_Z, math.degrees(root.rotation_euler.z), root.scale.x)
                    bpy.context.view_layer.update()
                    bounds = art.projected_bounds(scene, art.visible_bounds(art.descendants(root)))
                    assert (bounds[2] < 0 if point == 'start' else bounds[0] > 1024), (name, point, bounds)
                    places[f'convoy_{name}_{point}'] = at(root)
    data.update(places=places, poses=poses, convoyDeck=dict(left=1.135, right=5.659, z=TRACK_Z))
    return data


def collection(parent, name):
    result = bpy.data.collections.new(name)
    parent.children.link(result)
    return result


def rehome(objects, target):
    for obj in objects:
        for owner in list(obj.users_collection):
            owner.objects.unlink(obj)
        target.objects.link(obj)


def members(root):
    return [root, *art.descendants(root)]


def sprite(scene, name, root, states):
    name = name.replace('_', '-')
    group = collection(scene.collection, 'sprite.' + name)
    group['bhc_detached'] = True
    group['movable'] = True
    if len(states) == 1 and states[0][0] == 'idle':
        rehome(members(root), group)
        return
    objects = members(root)
    for idx, (label, change) in enumerate(states):
        state = collection(group, 'state.' + label + '.' + name)
        state['bhc_state'] = label
        if idx < len(states) - 1:
            copies = {obj: obj.copy() for obj in objects}
            for obj, copy in copies.items():
                copy.parent = copies.get(obj.parent, obj.parent)
                state.objects.link(copy)
            change(copies)
        else:
            rehome(objects, state)
            change({obj: obj for obj in objects})


def no_change(_):
    pass


def asleep(copies):
    for obj, copy in copies.items():
        if obj.parent is not None and obj.parent.name.endswith('.eyes'):
            copy.hide_render = True
        if obj.name.startswith('shut eye line'):
            copy.hide_render = False
        if obj.name.startswith('upper lid'):
            copy.hide_render = True


def anchor_layout(scene, root, name, layout, minimum=110):
    name = name.replace('_', '-')
    bpy.context.view_layer.update()
    at = root.matrix_world.translation
    anchor = bpy.data.objects.new('anchor.' + name, None)
    layout.objects.link(anchor)
    anchor.location = at
    bounds = list(art.visible_bounds(members(root)))
    if not bounds:
        bounds = [at]
    left, top, right, bottom = art.projected_bounds(scene, bounds)
    width = min(1024, max(minimum + 2, right - left + 10))
    height = min(768, max(minimum + 2, bottom - top + 10))
    left = min(1024 - width, max(0, (left + right - width) / 2))
    top = min(768 - height, max(0, (top + bottom - height) / 2))
    cam = scene.camera
    def point(x, y):
        vfov_tan = math.tan(cam.data.angle_x / 2) * .75
        return cam.matrix_world @ Vector(((2 * x / 1024 - 1) * vfov_tan / .75 * 12,
                                          (1 - 2 * y / 768) * vfov_tan * 12, -12))
    vertices = [point(x, y) for x, y in ((left, top), (left + width, top), (left + width, top + height), (left, top + height))]
    mesh = bpy.data.meshes.new(name + ' hit hull')
    mesh.from_pydata(vertices, [], [(0, 1, 2, 3)])
    layout.objects.link(bpy.data.objects.new('hit.' + name, mesh))


def build(output, camera):
    from export_digger_glb import export_models, model
    data = stage_data()
    scene = art.shot_scene('opening', 'Standard')
    scene.name = 'site'
    bpy.context.preferences.filepaths.save_version = 0
    art.configure_render(scene, output, *data['render'], 8)
    layout = collection(scene.collection, 'layout.site')
    layout.hide_render = True
    objects = bpy.data.objects
    for name in (*VEHICLES, 'shiba', 'dirt.pile', 'hole'):
        anchor_layout(scene, objects[name], 'pile' if name == 'dirt.pile' else name, layout)
    for name in VEHICLES:
        states = [('asleep', asleep), ('awake', no_change)]
        if name == 'dump_truck':
            def full(copies):
                copies[objects['dump_truck.load']].scale = (1, 1, 1)
            def full_asleep(copies):
                full(copies)
                asleep(copies)
            states = [('empty-asleep', asleep), ('empty-awake', no_change),
                      ('full-asleep', full_asleep), ('full-awake', full)]
        sprite(scene, name, objects[name], states)
    for idx, loc in enumerate(STACK, 1):
        span = objects[f'bridge.span_{idx}']
        for constraint in list(span.constraints):
            span.constraints.remove(constraint)
        for child in list(span.children):
            if child.name.startswith('span lifting sling'):
                objects.remove(child, do_unlink=True)
        span.rotation_euler.x = 0
        art.place(span, *loc)
        anchor_layout(scene, span, f'span_{idx}', layout)
        sprite(scene, 'span' if idx == 1 else f'span_{idx}', span, [('idle', no_change)])
    for name, source in (('pile', 'dirt.pile'), ('shiba', 'shiba'), ('bone', 'surprise.bone'),
                         ('shell', 'surprise.shell'), ('duck', 'surprise.duck'), ('clump', None)):
        root = model('clump') if source is None else objects[source]
        if name in ('bone', 'shell', 'duck', 'clump'):
            pos = data['places']['surprise']
            art.place(root, pos['x'], pos['y'], pos['z'], scale=pos['scale'])
            if name != 'clump':
                anchor_layout(scene, root, name, layout)
        sprite(scene, name, root, [('idle', no_change)])
    old = set(art.COLL.objects)
    art.road(True)
    new = set(art.COLL.objects) - old
    flat = bpy.data.scenes.new('road-flat')
    flat.world, flat.camera = scene.world, scene.camera
    flat.view_settings.view_transform, flat.view_settings.exposure = 'Standard', scene.view_settings.exposure
    for obj in new:
        flat.collection.objects.link(obj)
        art.COLL.objects.unlink(obj)
    for obj in scene.objects:
        if obj.type in ('CAMERA', 'LIGHT'):
            flat.collection.objects.link(obj)
    collection(flat.collection, 'layout.road-flat').hide_render = True
    art.configure_render(flat, output, *data['render'], 12, transparent=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(output), compress=True)
    if camera:
        camera.write_text(json.dumps(data, indent=2) + '\n', encoding='utf-8')
    export_models(Path(__file__).resolve().parents[3] / 'public/assets/digger')
    print('build_digger: saved plate scenes, stage data and GLBs', flush=True)
