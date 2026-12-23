"""Máy xúc công trường art gate. Vehicle local front is -Y, wheel axes are X.

blender -b --factory-startup -t 9 --python build_digger.py -- --out DIR --shot all --quality final
"""

import argparse
import math
import random
import sys
import time
from array import array
from pathlib import Path

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import add_empty, descendants, hex_to_linear, principled
from cute import _MATS, blob, chibi, chibi_materials, lathe, mat, mesh_obj, rbox, rod, rounded_profile, torus_bm


PALETTE = dict(yellow='FFC53D', honey='DF9530', gold='FFE08A', orange='FF9A4D',
               coral='FC745F', red='F2545B', blue='5BB8F0', azure='399DD7', mint='7ED9B0',
               jade='48B995', cream='FFF4DC', white='FFFDF6', glass='CCF4FF', gasket='7CCADF',
               tyre='4A4A5E', tread='62627C', ink='2B2B3A', pink='FF9CB1',
               grass='AAE877', greenside='85D067', leaf='70CE67', lightleaf='A4E377',
               darkleaf='52B775', farleaf='91D998', far='A3E2B2', hill='A9E76E',
               sand='FBE3B0', packed='E6B981', shoulder='CD9765', water='63C8F2',
               teal='8DDEE5', ripple='BEF3FA', dirt='B9794A', clod='CB8953', rim='BD8353',
               clay='9D603B', wood='C68C57', plank='EDB57A', steel='96ADC9',
               silver='C1D9ED', rock='A4A8BE', chalk='D1D2DE', slate='79839E', studio='FFF0D3', cloud='FFFDF8')
RAD, TAU = math.radians, math.tau
JOINTS = {'excavator': ('turret', 'boom', 'stick', 'bucket', 'bucket_tip', 'track_L', 'track_R'),
          'dump_truck': ('bed', 'load', 'wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR'),
          'roller': ('drum', 'wheel_L', 'wheel_R'),
          'crane': ('turntable', 'boom', 'extension', 'cable', 'hook')}
PROPS = ('bridge.span_1', 'bridge.span_2', 'bridge.span_3', 'dirt.pile', 'hole',
         'surprise.bone', 'surprise.shell', 'surprise.duck')
SITE_SHOTS = ('opening', 'dig', 'scoop', 'convoy')
RIVER_SHIFT = -1.65
ROAD_CENTRE, ROAD_HALF, ROAD_Z = -.12, 2.10, .095
PIT_X, PIT_Y = -.25, -.34
COLL = None


def paint(key):
    landscape_keys = ('grass', 'greenside', 'hill', 'farleaf', 'far', 'leaf', 'lightleaf', 'darkleaf', 'sand', 'dirt')
    material = mat(PALETTE[key], .35 if key in ('glass', 'ink', 'water') else .50 if key in landscape_keys else .44)
    shader = principled(material)
    shader.inputs['Coat Weight'].default_value = .19 if key not in landscape_keys else .015
    shader.inputs['Coat Roughness'].default_value = .33
    material.diffuse_color = hex_to_linear(PALETTE[key])
    return material


def pivot(name, loc=(0, 0, 0), parent=None):
    obj = add_empty(name, loc, COLL)
    obj.parent = parent
    return obj


def box(name, parent, loc, size, radius, colour, rot=(0, 0, 0), seg=2):
    return rbox(name, size, radius, paint(colour), COLL, parent, loc, rot, seg)


def egg(name, parent, loc, size, colour, rot=(0, 0, 0), seg=(20, 11), shape=None):
    return blob(name, paint(colour), COLL, parent, loc, size, rot, seg, shape)


def capsule(name, parent, start, end, radius, colour, seg=12):
    return rod(name, start, end, radius, paint(colour), COLL, parent, seg)


def disc(name, parent, loc, radius, width, colour, rot=(0, 90, 0), rounding=.20, seg=32):
    rounding = min(rounding, width * .45 / radius)
    return lathe(name, rounded_profile(radius, -width / 2, width / 2, rounding, 2),
                 paint(colour), COLL, parent, loc, rot, max(14, round(seg * .82)))


def arc(name, parent, loc, radius, thick, colour, rot, angles, segments=20):
    obj = mesh_obj(name, torus_bm(radius, thick, angles, seg=segments, tube=8), paint(colour), COLL)
    obj.parent, obj.location = parent, loc
    obj.rotation_euler = tuple(map(RAD, rot))
    return obj


def beam(name, parent, start, end, width, depth, colour):
    start, end = Vector(start), Vector(end)
    delta = end - start
    obj = box(name, parent, (start + end) / 2, (width, depth, delta.length + depth * .48),
              min(width, depth) * .40, colour)
    obj.rotation_euler = delta.to_track_quat('Z', 'Y').to_euler()
    return obj


def mesh(name, parent, coords, faces, colours, indices=None, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(coords, [], faces)
    bm = bmesh.new()
    bm.from_mesh(data)
    if indices:
        bm.faces.ensure_lookup_table()
        for idx, slot in enumerate(indices):
            bm.faces[idx].material_index = slot
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(data)
    bm.free()
    obj = bpy.data.objects.new(name, data)
    COLL.objects.link(obj)
    obj.parent = parent
    for colour in colours:
        data.materials.append(paint(colour))
    for poly in data.polygons:
        poly.use_smooth = True
    if bevel:
        mod = obj.modifiers.new('Rolled edges', 'BEVEL')
        mod.width, mod.segments, mod.harden_normals = bevel, 3, True
        obj.modifiers.new('Even vinyl panels', 'WEIGHTED_NORMAL').keep_sharp = True
    return obj


def cab(parent, name, at, size, body, shadow, brim):
    mount = pivot('cab', at, parent)
    wide, deep, tall = size
    box('round cab shell', mount, (0, 0, 0), size, .24, body, seg=5)
    box('cap with rolled rim', mount, (0, .015, tall * .451), (wide * 1.035, deep * 1.04, tall * .21), .12, brim, seg=4)
    for side in (-1, 1):
        xx = wide * side * .49
        box('window gasket', mount, (xx, .035, tall * .102), (.071, deep * .78, tall * .58), .033, shadow)
        box('window blue edging', mount, (xx + side * .032, .019, tall * .102), (.045, deep * .69, tall * .51), .021, 'gasket')
        box('wraparound side glass', mount, (xx + side * .052, -.010, tall * .129), (.035, deep * .60, tall * .41), .017, 'glass')
        box('small door pull', mount, (xx + side * .042, deep * .13, -tall * .24), (.071, deep * .19, .067), .032, brim)
    front = -deep * .548 - .055
    box('windscreen gasket', mount, (0, -deep * .484, tall * .080), (wide * .934, .16, tall * .707), .078, shadow, seg=4)
    box('windscreen', mount, (0, -deep * .548, tall * .082), (wide * .856, .11, tall * .632), .052, 'glass', seg=4)
    eyes = pivot(name + '.eyes', (0, front, tall * .120), mount)
    lids = pivot(name + '.lids', (0, front, tall * .120), mount)
    for side in (-1, 1):
        xx = side * wide * .188
        eye_height = min(.153 * wide, tall * .167)
        egg('ink oval eye', eyes, (xx, -.042, 0), (wide * .114, .073, eye_height), 'ink')
        egg('big eye sparkle', eyes, (xx - wide * .033, -.105, eye_height * .38),
            (wide * .035, .017, eye_height * .28), 'white', seg=(14, 9))
        egg('small eye sparkle', eyes, (xx + wide * .035, -.105, -eye_height * .35),
            (wide * .015, .011, eye_height * .13), 'white', seg=(12, 8))
        egg('pink cheek', mount, (side * wide * .314, front - .008, tall * .008),
            (wide * .076, .029, tall * .045), 'pink', seg=(16, 9))
        arc('upper lid', lids, (xx, -.052, .01), wide * .119, wide * .015,
            'gasket', (90, 0, 0), (28, 152), 13)
        arc('shut eye line', lids, (xx, -.109, 0), wide * .089, wide * .015,
            'ink', (90, 0, 0), (211, 329), 13).hide_render = True
    arc('little smile', mount, (0, front - .055, tall * .004), wide * .102, wide * .017,
        'ink', (90, 0, 0), (211, 329), 16)


def blink(name, openness):
    eyes, lids = (bpy.data.objects[name + ending] for ending in ('.eyes', '.lids'))
    eyes.scale.z = max(.02, openness)
    for obj in lids.children:
        obj.hide_render = (openness > .15) == obj.name.startswith('shut eye line')


def lamps(parent, wide, front, height):
    for side in (-1, 1):
        box('lamp setting', parent, (side * wide, front, height), (.29, .12, .19), .058, 'honey')
        egg('vanilla headlamp', parent, (side * wide, front - .063, height), (.105, .024, .062), 'white', seg=(16, 9))


def wheel(parent, name, side, loc, radius, hub, lugs=True):
    axle = pivot(name, loc, parent)
    disc('balloon tyre', axle, (0, 0, 0), radius, radius * .78, 'tyre', rounding=.24)
    disc('tyre inner lip', axle, (side * radius * .361, 0, 0), radius * .78, radius * .13, 'tread', seg=24)
    disc('painted rim', axle, (side * radius * .433, 0, 0), radius * .58, radius * .185, hub, seg=24)
    disc('vanilla hub cap', axle, (side * radius * .54, 0, 0), radius * .30, radius * .117, 'cream', seg=20)
    if lugs:
        for idx in range(10):
            angle = TAU * idx / 10
            box('moulded tyre lug', axle, (0, math.sin(angle) * radius * .976, math.cos(angle) * radius * .976),
                (radius * .49, radius * .226, radius * .081), radius * .037, 'tread', (-math.degrees(angle), 0, 0), 2)


TRACK_R, TRACK_H = .405, .70


def belt_path(fraction, radius=TRACK_R):
    travel = fraction % 1 * (4 * TRACK_H + TAU * radius)
    straight = 2 * TRACK_H
    if travel < straight:
        return (-TRACK_H + travel, radius, 0)
    travel -= straight
    if travel < math.pi * radius:
        angle = travel / radius
        return (TRACK_H + radius * math.sin(angle), radius * math.cos(angle), -angle)
    travel -= math.pi * radius
    if travel < straight:
        return (TRACK_H - travel, -radius, -math.pi)
    angle = (travel - straight) / radius + math.pi
    return (-TRACK_H + radius * math.sin(angle), radius * math.cos(angle), -angle)


def band_faces(rings, samples, wrap=True):
    return [(i * samples + j, i * samples + (j + 1) % samples,
             ((i + 1) % rings) * samples + (j + 1) % samples, ((i + 1) % rings) * samples + j)
            for i in range(rings if wrap else rings - 1) for j in range(samples)]


def track(parent, side):
    root = pivot('excavator.track_' + ('L' if side < 0 else 'R'), (side * .786, 0, .442), parent)
    samples = 56
    profile = ((-.265, .291), (-.265, .357), (-.235, .395), (-.201, .403),
               (.201, .403), (.235, .395), (.265, .357), (.265, .291))
    coords = [(xx, *belt_path(idx / samples, rr)[:2]) for xx, rr in profile for idx in range(samples)]
    mesh('smooth continuous belt', root, coords, band_faces(len(profile), samples), ('tyre',))
    box('track inset', root, (0, 0, 0), (.425, 1.90, .575), .19, 'tread', seg=4)
    for yy in (-.683, 0, .683):
        hub = pivot('sprocket', (0, yy, 0), root)
        radius = .252 if yy else .217
        disc('sprocket lip', hub, (side * .233, 0, 0), radius, .127, 'honey', seg=24)
        disc('sprocket cap', hub, (side * .307, 0, 0), radius * .69, .075, 'gold', seg=20)
        for idx in range(4):
            angle = TAU * idx / 4 + .70
            egg('track stud', hub, (side * .345, math.cos(angle) * radius * .44, math.sin(angle) * radius * .44),
                (.019, .036, .036), 'cream', seg=(9, 6))
    for idx in range(26):
        box('track shoe', root, (0, 0, 0), (.469, .155, .069), .033, 'tread', seg=2)['phase'] = idx / 26
    scroll_track(root, 0)


def scroll_track(root, phase):
    root['belt_phase'] = phase
    for obj in root.children:
        if 'phase' in obj:
            yy, zz, roll = belt_path(obj['phase'] + phase)
            obj.location = (0, yy, zz)
            obj.rotation_euler.x = roll
        elif obj.name.startswith('sprocket'):
            obj.rotation_euler.x = -phase * (4 * TRACK_H + TAU * TRACK_R) / .25


def bucket(parent):
    outer = ((.18, .17), (.30, -.06), (.24, -.34), (.03, -.51), (-.37, -.56), (-.70, -.39))
    inner = ((.10, .11), (.19, -.07), (.14, -.28), (-.01, -.41), (-.35, -.45), (-.67, -.26))
    coords = [(xx, yy, zz) for xx, profile in ((-.55, outer), (.55, outer), (-.55, inner), (.55, inner))
              for yy, zz in profile]
    count = len(outer)
    faces, slots = [], []
    for idx in range(count - 1):
        nxt = idx + 1
        faces.extend(((idx, nxt, count + nxt, count + idx),
                      (2 * count + idx, 3 * count + idx, 3 * count + nxt, 2 * count + nxt),
                      (idx, 2 * count + idx, 2 * count + nxt, nxt),
                      (count + idx, count + nxt, 3 * count + nxt, 3 * count + idx)))
        slots.extend((0, 1, 0, 0))
    for idx in (0, count - 1):
        faces.append((idx, count + idx, 3 * count + idx, 2 * count + idx))
        slots.append(0)
    mesh('curved open bucket', parent, coords, faces, ('honey', 'gold'), slots, bevel=.044)
    profile = ((.18, .17), (.28, -.16), (.16, -.38), (-.35, -.50), (-.64, -.33), (-.46, -.24), (-.07, .12))
    count = len(profile)
    for side in (-1, 1):
        coords = [(side * .502 + xx, yy, zz) for xx in (-.066, .066) for yy, zz in profile]
        faces = [tuple(range(count)), tuple(range(count, 2 * count))] + band_faces(2, count, False)
        mesh('bucket cheek', parent, coords, faces, ('yellow',), bevel=.052)
    for idx in range(4):
        box('rounded digging tooth', parent, ((idx - 1.5) * .274, -.735, -.333),
            (.225, .25, .135), .061, 'gold', (-20, 0, 0))
    disc('bucket pin', parent, (0, 0, 0), .128, 1.05, 'cream', seg=24)
    pivot('excavator.bucket_tip', (0, -.846, -.290), parent)


BOOM_END, STICK_END = Vector((0, -1.03, 1.23)), Vector((0, -.94, -.96))


def excavator():
    root = pivot('excavator')
    for side in (-1, 1):
        track(root, side)
    box('track bridge', root, (0, 0, .65), (1.59, 1.78, .40), .18, 'tyre')
    disc('slew bearing', root, (0, .012, .879), .70, .252, 'honey', (0, 0, 0), seg=40)
    turret = pivot('excavator.turret', (0, .012, .99), root)
    box('round counterweight', turret, (0, .202, .31), (1.95, 1.76, .64), .29, 'yellow', seg=5)
    box('counterweight trim', turret, (0, .966, .26), (1.44, .235, .17), .080, 'gold')
    cab(turret, 'excavator', (-.326, -.215, .86), (1.12, 1.30, 1.23), 'yellow', 'honey', 'gold')
    for idx in range(3):
        box('engine vent', turret, (-.964, .44 + idx * .16, .345), (.038, .089, .139), .017, 'honey')
    boom = pivot('excavator.boom', (.56, -.39, .44), turret)
    beam('bent boom heel', boom, (0, 0, 0), (0, -.238, .84), .38, .32, 'yellow')
    beam('bent boom head', boom, (0, -.18, .82), BOOM_END, .35, .31, 'yellow')
    beam('boom sculpted inset', boom, (-.165, -.30, .86), (-.165, -.995, 1.17), .080, .117, 'gold')
    disc('boom hinge pin', boom, (0, 0, 0), .205, .470, 'honey', seg=28)
    disc('lower hinge cap', boom, (-.245, 0, 0), .113, .081, 'cream', seg=24)
    stick = pivot('excavator.stick', BOOM_END, boom)
    beam('stick', stick, (0, 0, 0), STICK_END, .290, .298, 'yellow')
    beam('hydraulic jacket', stick, (-.17, -.02, -.221), (-.17, -.448, -.608), .145, .16, 'honey')
    capsule('hydraulic rod', stick, (-.17, -.392, -.562), (-.17, -.88, -.94), .065, 'cream')
    disc('elbow pin', stick, (0, 0, 0), .149, .423, 'honey', seg=24)
    disc('elbow pin cap', stick, (-.226, 0, 0), .083, .072, 'cream', seg=20)
    bucket(pivot('excavator.bucket', STICK_END, stick))
    return root


def heap(name, parent, loc, radii, colour='dirt', salt=0):
    def contour(direction):
        angle = math.atan2(direction.y, direction.x)
        crown = .97 + .056 * math.cos(3 * angle + salt) + .038 * math.sin(5 * angle + .5 + salt)
        zz = direction.z if direction.z >= 0 else direction.z * .20
        return Vector((crown * direction.x + .12 * max(0, zz), crown * direction.y, zz))
    return egg(name, parent, loc, radii, colour, seg=(36, 18), shape=contour)


def truck():
    root = pivot('dump_truck')
    box('ladder frame', root, (0, .07, .677), (1.61, 3.41, .38), .14, 'tyre')
    for yy, end in ((-.986, 'F'), (1.075, 'R')):
        for side, hand in ((-1, 'L'), (1, 'R')):
            wheel(root, f'dump_truck.wheel_{end}{hand}', side, (side * .775, yy, .536), .532, 'coral')
    box('rounded footboard', root, (0, -.39, .679), (2.04, .47, .244), .107, 'cream')
    cab(root, 'dump_truck', (0, -.946, 1.363), (1.64, 1.49, 1.52), 'orange', 'honey', 'gold')
    box('front bumper', root, (0, -1.735, .586), (1.59, .224, .207), .097, 'cream')
    lamps(root, .529, -1.691, .872)
    for idx in range(3):
        box('grille slot', root, ((idx - 1) * .13, -1.693, .789), (.072, .06, .137), .028, 'honey')
    bed = pivot('dump_truck.bed', (0, 1.756, .945), root)
    box('bed foundation', bed, (0, -1.016, .081), (1.92, 2.14, .281), .125, 'red', seg=4)
    box('smooth bed floor', bed, (0, -1.016, .227), (1.65, 1.89, .105), .050, 'coral')
    for side in (-1, 1):
        box('sloped bed wall', bed, (side * .891, -1.033, .419), (.206, 2.197, .592), .100, 'coral', (0, side * 11, 0), 4)
        box('rolled bed rail', bed, (side * .951, -1.022, .675), (.244, 2.235, .175), .083, 'orange')
        for yy in (-.425, -1.048, -1.679):
            box('moulded bed rib', bed, (side * .991, yy, .393), (.115, .206, .50), .055, 'orange', (13, side * 10, 0))
    box('tailgate', bed, (0, -.020, .366), (1.86, .221, .574), .104, 'red')
    box('tailgate trim', bed, (0, .108, .525), (1.58, .084, .145), .040, 'orange')
    box('cab guard', bed, (0, -2.043, .432), (1.81, .22, .672), .107, 'red', (-12, 0, 0))
    box('cab guard visor', bed, (0, -2.099, .755), (1.77, .362, .164), .079, 'orange')
    disc('tipper axle', bed, (0, 0, 0), .108, 1.80, 'honey', seg=24)
    load = pivot('dump_truck.load', (0, -1.034, .242), bed)
    heap('soft load in truck', load, (0, 0, .055), (.76, .88, .49))
    return root


def roller():
    root = pivot('roller')
    box('roller waist', root, (0, .14, .768), (1.54, 2.39, .53), .239, 'jade', seg=4)
    for side, hand in ((-1, 'L'), (1, 'R')):
        wheel(root, 'roller.wheel_' + hand, side, (side * .76, .847, .543), .54, 'mint')
        beam('drum fork', root, (side * .86, .013, .933), (side * .86, -.96, .59), .227, .244, 'mint')
        disc('fork pin', root, (side * .979, -.96, .59), .167, .085, 'cream', seg=24)
    drum = pivot('roller.drum', (0, -.96, .59), root)
    disc('heavy steel drum', drum, (0, 0, 0), .59, 1.57, 'steel', rounding=.16, seg=48)
    for side in (-1, 1):
        disc('rounded drum rim', drum, (side * .712, 0, 0), .586, .151, 'silver', rounding=.13, seg=36)
        disc('jade insert', drum, (side * .795, 0, 0), .408, .114, 'jade', seg=28)
        disc('cream drum hub', drum, (side * .86, 0, 0), .222, .076, 'cream', seg=24)
        for idx in range(4):
            angle = TAU * idx / 4 + .5
            egg('drum pin', drum, (side * .855, .308 * math.sin(angle), .308 * math.cos(angle)),
                (.026, .043, .043), 'mint', seg=(12, 8))
    cab(root, 'roller', (0, .453, 1.453), (1.58, 1.62, 1.43), 'mint', 'jade', 'cream')
    box('roller nose', root, (0, -.739, 1.025), (1.66, .795, .413), .194, 'mint', seg=4)
    lamps(root, .553, -1.063, 1.049)
    box('beacon base', root, (.421, .444, 2.241), (.326, .326, .105), .050, 'jade')
    disc('amber beacon', root, (.421, .444, 2.349), .131, .182, 'orange', (0, 0, 0), seg=24)
    return root


CRANE_TIP = Vector((0, -3.46, 2.19))


def crane():
    root = pivot('crane')
    box('wide crane chassis', root, (0, .127, .64), (1.80, 3.54, .466), .19, 'azure')
    for side in (-1, 1):
        for yy in (-1.083, .392, 1.209):
            wheel(root, 'crane wheel', side, (side * .829, yy, .469), .47, 'blue', lugs=False)
    cab(root, 'crane', (0, -1.115, 1.271), (1.68, 1.26, 1.29), 'blue', 'azure', 'cream')
    box('crane bumper', root, (0, -1.78, .647), (1.68, .204, .214), .096, 'cream')
    lamps(root, .534, -1.751, .836)
    for side in (-1, 1):
        box('folded outrigger', root, (side * .95, -.13, .675), (.366, .43, .28), .106, 'gold')
    disc('slew collar', root, (0, .54, .956), .71, .257, 'blue', (0, 0, 0), seg=36)
    table = pivot('crane.turntable', (0, .54, 1.051), root)
    box('ballast', table, (0, .193, .278), (1.65, 1.75, .543), .247, 'blue', seg=4)
    box('ballast bumper', table, (0, 1.011, .275), (1.29, .215, .18), .086, 'cream')
    boom = pivot('crane.boom', (0, .304, .483), table)
    tip = CRANE_TIP
    beam('telescoping boom outer', boom, (0, 0, 0), tip * .62, .55, .46, 'azure')
    beam('telescoping boom middle', boom, tip * .51, tip * .85, .432, .366, 'blue')
    tip_slide = pivot('crane.extension', parent=boom)
    beam('telescoping boom inner', tip_slide, tip * .51, tip, .326, .312, 'gold')
    for along, wide, deep in ((.657, .55, .47), (.876, .45, .43), (.964, .43, .41)):
        sleeve = box('rounded cream collar', tip_slide if along > .9 else boom, tip * along,
                     (wide, deep, .154), .053, 'cream', seg=5)
        sleeve.rotation_euler = tip.to_track_quat('Z', 'Y').to_euler()
    for side in (-1, 1):
        beam('support piston', boom, (side * .27, .03, -.09), (side * .27, -.95, .45), .13, .155, 'blue')
        disc('boom cap', boom, (side * .279, 0, 0), .195, .105, 'cream', seg=24)
        disc('pulley cheek', tip_slide, (side * .155, tip.y, tip.z), .181, .113, 'honey', seg=22)
    cable = pivot('crane.cable', tip, tip_slide)
    for xx in (-.061, .061):
        capsule('rounded hoist line', cable, (xx, 0, .033), (xx, 0, -1.066), .035, 'tyre')
    hook = pivot('crane.hook', (0, 0, -1.05), cable)
    box('yellow pulley block', hook, (0, 0, .011), (.409, .257, .267), .111, 'honey')
    for side in (-1, 1):
        box('block inset grip', hook, (0, side * .127, .025), (.261, .050, .102), .023, 'tyre', (0, -22, 0))
    arc('safety hook', hook, (0, 0, -.232), .147, .060, 'honey', (90, 0, 0), (91, 388), 26)
    return root


def bend_crane(pitch, length, yaw=0):
    bpy.data.objects['crane.turntable'].rotation_euler.z = RAD(yaw)
    bpy.data.objects['crane.boom'].rotation_euler.x = RAD(pitch)
    cable = bpy.data.objects['crane.cable']
    cable.rotation_euler.x = RAD(-pitch)
    cable.scale.z = length
    bpy.data.objects['crane.hook'].scale.z = 1 / length


def fit_arm(root, target, bucket_pitch):
    """Elbow-up two-link solve including the side offset of the arm mount."""
    bpy.context.view_layer.update()
    turret, boom, stick, scoop = (bpy.data.objects['excavator.' + name] for name in ('turret', 'boom', 'stick', 'bucket'))
    point = root.matrix_world.inverted() @ Vector(target) - turret.location
    turret.rotation_euler.z = math.atan2(point.x, -point.y) - math.asin(boom.location.x / math.hypot(point.x, point.y))
    local = turret.rotation_euler.to_matrix().transposed() @ point - boom.location
    reach, rise = -local.y, local.z
    length_a, length_b = BOOM_END.length, STICK_END.length
    cosine = (reach ** 2 + rise ** 2 - length_a ** 2 - length_b ** 2) / (2 * length_a * length_b)
    assert -1 < cosine < 1, f'bucket pin out of reach: {target}, {reach:.2f}, {rise:.2f}'
    elbow = -math.acos(cosine)
    shoulder = math.atan2(rise, reach) - math.atan2(length_b * math.sin(elbow), length_a + length_b * cosine)
    boom.rotation_euler.x = math.atan2(BOOM_END.z, -BOOM_END.y) - shoulder
    stick.rotation_euler.x = math.atan2(STICK_END.z, -STICK_END.y) - shoulder - elbow - boom.rotation_euler.x
    scoop.rotation_euler.x = RAD(bucket_pitch) - boom.rotation_euler.x - stick.rotation_euler.x
    bpy.context.view_layer.update()
    assert (scoop.matrix_world.translation - Vector(target)).length < .001


def stone(name, parent, loc, radii, colour, salt):
    def contour(direction):
        angle = math.atan2(direction.y, direction.x)
        return direction * (1 + .078 * math.sin(3 * angle + salt) + .058 * math.cos(5 * angle + 4 * direction.z))
    return egg(name, parent, loc, radii, colour, (0, 0, salt * 27), (18, 12), contour)


def span(index, complete=False):
    root = pivot(f'bridge.span_{index}')
    box('moulded bridge deck', root, (0, 0, 0), (1.53, 3.22, .30), .14, 'rock', seg=4)
    box('bridge wearing surface', root, (0, 0, .103), (1.53, 2.88, .17), .077, 'sand' if complete else 'packed')
    for side in (-1, 1):
        yy = side * 1.488
        for xx in (-.53, .53):
            box('rounded bridge rail post', root, (xx, yy, .26), (.16, .173, .30), .071, 'chalk')
        box('low rounded bridge rail', root, (0, yy, .37), (1.51, .148, .139), .065, 'chalk')
        box('bridge gold reflector', root, (0, side * 1.584, .135), (.33, .048, .12), .022, 'gold')
        box('lifting lug', root, (0, yy, .342), (.204, .194, .128), .057, 'slate')
    return root


def river_edge(yy):
    delta = -.52 * math.tanh(yy * .29) + .23 * math.sin(yy * .43)
    return 2.91 + RIVER_SHIFT + delta, 7.21 + RIVER_SHIFT + delta + .11 * math.sin(yy * .56)


def terrain(complete):
    rows = sorted({-39 + idx * .47 for idx in range(151)} | {ROAD_CENTRE - ROAD_HALF, ROAD_CENTRE + ROAD_HALF})
    cells = len(rows) - 1
    for side in (-1, 1):
        def grass_coords(yy):
            lip = river_edge(yy)[0 if side < 0 else 1]
            cut = -2.12 if side < 0 else lip + 2.5
            return [(side * 45, yy, -.10), (cut, yy, -.10), (lip + side * .75, yy, -.10),
                    (lip + side * .36, yy, -.085), (lip + side * .12, yy, -.12),
                    (lip - side * .035, yy, -.23), (lip - side * .16, yy, -.42),
                    (lip - side * .28, yy, -.54), (lip - side * .44, yy, -.67)]
        coords = [pt for yy in rows for pt in grass_coords(yy)]
        count = 9
        faces, slots = [], []
        for idx in range(cells):
            for col, slot in enumerate((0, 0, 0, 0, 1, 1, 2, 2)):
                if not complete and side < 0 and col in (1, 2, 3) and ROAD_CENTRE - ROAD_HALF <= rows[idx] < ROAD_CENTRE + ROAD_HALF:
                    continue
                faces.append((idx * count + col, idx * count + col + 1, (idx + 1) * count + col + 1, (idx + 1) * count + col))
                slots.append(slot)
        mesh('rounded grassy bank', None, coords, faces, ('grass', 'greenside', 'shoulder'), slots)
    coords = []
    for idx in range(151):
        yy = -39 + .47 * idx
        left, right = river_edge(yy)
        coords.extend(((left - .32, yy, -.565), (left - .29, yy, -.55), (left + .10, yy, -.55),
                       (right - .13, yy, -.55), (right + .29, yy, -.55), (right + .32, yy, -.565)))
    faces = [(idx * 6 + col, idx * 6 + col + 1, (idx + 1) * 6 + col + 1, (idx + 1) * 6 + col)
             for idx in range(150) for col in range(5)]
    mesh('blue water ribbon', None, coords, faces, ('water', 'teal'), [1, 1, 0, 1, 1] * 150)
    rng = random.Random(413)
    for idx in range(37):
        yy = rng.uniform(-11.5, 10.7)
        left, right = river_edge(yy)
        xx = rng.uniform(left + .24, right - .26)
        egg('soft water glint', None, (xx, yy, -.542), (rng.uniform(.18, .47), rng.uniform(.034, .075), .014),
            'ripple' if idx % 4 == 0 else 'teal', (0, 0, rng.uniform(-15, 15)), (18, 8))
    for idx, (xx, yy) in enumerate(((2.71, 1.03), (2.71, -1.02), (4.13, 1.03), (4.13, -1.02))):
        box('pier base', None, (xx, yy, -.529), (.61, .64, .40), .171, 'slate')
        box('river stone pier', None, (xx, yy, -.39), (.47, .48, .90), .145, 'rock', (0, 0, -10 + idx * 7), 4)
        box('pier cap', None, (xx, yy, .016), (.55, .55, .169), .077, 'chalk', seg=4)
        curve = arc('water curls at pier', None, (xx, yy + .033, -.541), .389, .021,
                    'ripple', (0, 0, 17 + idx * 10), (193, 328))
        curve.scale.y = .76


def onto_bank(x, y, clearance, east=False):
    left, right = river_edge(y)
    return max(x, right + clearance) if east else min(x, left - clearance)


def road(complete, foundation=-.105):
    surf = 'sand' if complete else 'packed'
    centre, wid, top = ROAD_CENTRE, ROAD_HALF, ROAD_Z
    root = pivot('hole', (PIT_X, PIT_Y, 0))
    left, right = river_edge(centre)
    xlo, xhi = -32 - PIT_X, left + .10 - PIT_X
    ylo, yhi = centre - wid - PIT_Y, centre + wid - PIT_Y
    angles = sorted({TAU * idx / 96 for idx in range(96)} |
                    {math.atan2(yy, xx) % TAU for xx in (xlo, xhi) for yy in (ylo, yhi)})
    coords = []
    bowl = ((.04, -.66), (.56, -.64), (.85, -.49), (1.05, -.22), (1.16, .048), (1.26, top))
    if complete:
        bowl = ((.08, top),)
    for rr, zz in bowl:
        coords.extend((rr * math.cos(angle), rr * math.sin(angle) * 1.38, zz) for angle in angles)
    for drop, expand in ((0, 0), (-.045, .05), (foundation - top, .075)):
        for angle in angles:
            xx, yy = math.cos(angle), math.sin(angle)
            cap = min(abs((xhi if xx >= 0 else xlo) / (xx or .000001)), abs((yhi if yy >= 0 else ylo) / (yy or .000001)))
            coords.append(((cap + expand) * xx, (cap + expand) * yy, top + drop))
    samples = len(angles)
    indices = ([0, 0, 1, 1, 2, 3, 3, 3, 3] if not complete else [3] * 4)
    roadbed = mesh('continuous sculpted western road', None, coords,
                   [tuple(range(samples - 1, -1, -1))] + band_faces(len(bowl) + 3, samples, False),
                   ('clay', 'dirt', 'rim', surf), [indices[0]] + [slot for slot in indices[1:] for _ in angles])
    roadbed.location = root.location
    roadbed['pit_vertex_count'] = 0 if complete else len(bowl) * samples
    box('matching eastern approach', None, (right + 14, centre, -.055), (28.12, wid * 2 + .13, .30), .121, surf, seg=4)
    if complete:
        for xx in (-11.4, -8.9, -6.3, -3.7, -1.1, 6.45, 8.7, 10.95):
            box('inlaid lane mark', None, (xx, centre, top + .008), (.63, .093, .019), .009, 'cream')
    else:
        for idx, (xx, yy, size) in enumerate(((.96, -.42, .106), (-.65, -.71, .079), (.49, .99, .098), (-.50, -1.05, .089))):
            stone('crumb on rim', root, (xx, yy, top + .003), (size, size * .71, size * .55), 'clod', idx)
    if not complete:
        rng = random.Random(780)
        for idx in range(80):
            xx = rng.uniform(-8.4, 7.9)
            yy = rng.uniform(-wid + .10, wid - .10) + centre
            if (xx - PIT_X) ** 2 + (yy - PIT_Y) ** 2 < 1.34 ** 2 or left -.05 < xx < right + .05:
                continue
            size = rng.uniform(.022, .096)
            stone('small unfinished aggregate', None, (xx, yy, top - .001), (size, size * .64, size * .36),
                  'sand' if idx % 3 else 'shoulder', idx)


def cone(xx, yy, zz=0):
    box('rubber cone foot', None, (xx, yy, zz + .042), (.42, .42, .109), .052, 'orange', (0, 0, 12))
    profile = [(0, .074), (.159, .074), (.157, .10), (.125, .216), (.096, .326),
               (.072, .441), (.056, .471), (.030, .479), (0, .481)]
    obj = lathe('soft traffic cone', profile, [paint('orange'), paint('cream')], COLL, None, (xx, yy, zz), seg=28)
    for poly in obj.data.polygons:
        height = sum(obj.data.vertices[idx].co.z for idx in poly.vertices) / len(poly.vertices)
        poly.material_index = 1 if .22 < height < .33 else 0


def fence(xstart, ystart, count, slope):
    for idx in range(count):
        xx, yy = xstart + idx * .83, ystart + idx * slope
        box('fence post', None, (xx, yy, .282), (.176, .192, .76), .084, 'wood')
        disc('post peg', None, (xx, yy - .106, .477), .034, .039, 'cream', (90, 0, 0), seg=14)
        if idx:
            for height in (.221, .456):
                wood = beam('fence rail', None, (xx - .83, yy - slope, height), (xx, yy, height), .113, .137, 'plank')
                wood.location.y -= .035


def tree(xx, yy, scale, colour, salt):
    root = pivot('woodland toy', (xx, yy, -.11))
    root.scale = (scale,) * 3
    capsule('tree trunk', root, (0, 0, -.13), (.035, .033, 1.196), .139, 'wood')
    for idx, (dx, dy, dz, rx, ry, rz) in enumerate(((0, .08, 1.61, .73, .57, .96), (-.43, -.023, 1.46, .48, .48, .56),
                                                 (.37, .01, 1.64, .54, .50, .66), (-.09, -.097, 2.12, .56, .51, .67))):
        stone('canopy lobe', root, (dx, dy, dz), (rx, ry, rz), colour if idx != 3 else 'lightleaf', salt + idx)


def cloud(xx, yy, zz, scale):
    root = pivot('cotton cloud', (xx, yy, zz))
    root.scale = (scale,) * 3
    white = principled(paint('cloud'))
    white.inputs['Emission Color'].default_value = (1., .99, .97, 1.)
    white.inputs['Emission Strength'].default_value = .21
    for dx, dy, dz, rx, ry, rz in ((0, 0, 0, 1.80, .57, .38), (-.75, -.04, .16, .78, .52, .55),
                                   (.18, 0, .38, .88, .58, .69), (.92, .06, .08, .74, .57, .46)):
        egg('cloud puff', root, (dx, dy, dz), (rx, ry, rz), 'cloud', seg=(34, 18)).visible_shadow = False


def landscape(front):
    for idx, (xx, yy, rx, rz) in enumerate(((-19, 17, 8, 4.3), (-11, 18, 8.1, 4.7),
                                            (-1, 20, 7, 5.6), (10, 19, 8, 4.6), (17, 18, 7, 5))):
        egg('distant curved hill', None, (xx * 1.12, yy + 10.4, -.72), (rx + .8, 6.1, rz * .56),
            'far' if idx % 2 else 'farleaf', seg=(54, 26))
    for xx, yy, rx, rz, green in ((-10, 12.2, 7.0, 2.52, 'hill'), (-3.8, 13.1, 5.3, 2.31, 'farleaf'),
                                  (4.65, 15.8, 6.1, 3.53, 'hill'), (14.1, 11.0, 7.2, 2.88, 'hill')):
        egg('sunlit middle hill', None, (xx, yy + 9.7, -.84), (rx, 4.6, rz * .85), green, seg=(54, 24))
    for xx, yy, zz, scale in ((-9.45, 18.0, 3.38, .86), (-4.0, 20.8, 3.55, .89),
                               (3.93, 21.2, 3.55, .86), (9.64, 18.3, 3.27, .71)):
        cloud(xx, yy, zz, scale)
    for idx, (xx, yy, sz, green) in enumerate(((-9.67, 4.37, 1.04, 'leaf'), (-7.34, 5.68, .75, 'darkleaf'),
                                              (-4.78, 8.2, .77, 'leaf'), (-1.81, 7.52, 1.11, 'leaf'),
                                              (.10, 9.42, .80, 'darkleaf'), (8.74, 7.39, .98, 'leaf'),
                                              (11.19, 4.85, 1.16, 'darkleaf'))):
        tree(onto_bank(xx, yy, .67, idx >= 5), yy, sz, green, idx + .1)
    fence(-8.07, 3.40, 5, .116)
    fence(7.20, 2.38, 5, .039)
    fence(-12.2, -3.33, 4, -.07)
    rng = random.Random(53)
    for idx in range(45):
        yy = rng.uniform(-8, 9)
        xx = rng.uniform(-13, 11)
        left, right = river_edge(yy)
        if -1.89 < yy < 1.67 or left - .29 < xx < right + .29 or (-1.66 < xx < 2.16 and -5 < yy < -1.91):
            continue
        if idx % 3 == 0:
            for side in (-1, 0, 1):
                egg('rounded grass blade', None, (xx + side * .081, yy, -.027), (.09, .045, .146 if side == 0 else .115),
                    'greenside', (0, side * 35, 0), (12, 8))
        else:
            rr = rng.uniform(.095, .233)
            stone('riverbank pebble', None, (xx, yy, -.058), (rr, rr * .73, rr * .52), 'chalk' if idx % 2 else 'sand', idx)
    for xx, yy in ((-7.75, -4.85), (-7.23, -4.6), (-3.73, -4.37), (-2.44, -4.73),
                   (-2.13, -4.59), (8.06, -5.08), (-5.44, 3.8), (.59, 3.75)):
        xx = onto_bank(xx, yy, .48, xx > 7)
        capsule('flower stem', None, (xx, yy, -.12), (xx, yy, .21), .026, 'darkleaf', 8)
        for petal in range(5):
            angle = TAU * petal / 5
            egg('cream daisy petal', None, (xx + .085 * math.cos(angle), yy + .085 * math.sin(angle), .167),
                (.062, .047, .033), 'cream', (0, 0, math.degrees(angle)), (12, 8))
        egg('honey daisy centre', None, (xx, yy, .191), (.066, .066, .040), 'yellow', seg=(14, 9))
    for yy, offset in ((-2.72, .40), (-5.48, .46), (-7.20, .54), (3.28, .42), (6.48, .47)):
        xx = river_edge(yy)[0] - offset
        for blade in range(-1, 2):
            egg('shore tufts', None, (xx + blade * .091, yy + blade * .069, -.007),
                (.069, .05, .183 - abs(blade) * .045), 'darkleaf' if blade == 0 else 'leaf',
                (0, blade * 31, -9), (14, 8))
    for xx, yy, zz in ((-8.46, -2.31, -.10), (-1.49, -2.54, -.10), (1.06, -2.56, -.10),
                       (.57, 2.51, -.10), (8.07, -2.37, -.10), (7.16, 1.02, .088)):
        if front or xx < 0 or xx > 7:
            cone(onto_bank(xx, yy, .46, xx > 7), yy, zz)


def pile(complete=False):
    root = pivot('dirt.pile', (-5.87 if complete else -5.49, -1.03 if complete else -1.89, -.035))
    if not complete:
        heap('big scoopable dirt hill', root, (0, .04, .09), (1.41, 1.26, 1.73), salt=5)
    for idx, (xx, yy, zz, rr) in enumerate(((-1.26, -.51, .087, .28), (-.67, -1.05, .105, .33),
                                            (.27, -1.36, .069, .266), (.98, -.82, .12, .34),
                                            (1.58, -.31, .10, .248), (-.86, .99, .075, .25))):
        if not complete or idx in (0, 2, 3):
            stone('rounded dirt clump', root, (xx, yy, zz), (rr, rr * .82, rr * .63), 'clod' if idx % 2 else 'dirt', idx)
    return root


def surprise_props():
    bone = pivot('surprise.bone', (-8.75, -.54, -.45))
    capsule('fossil shaft', bone, (-.29, 0, 0), (.29, 0, 0), .081, 'cream')
    for side in (-1, 1):
        for yy in (-.074, .074):
            egg('bone knuckle', bone, (side * .24, yy, 0), (.111, .10, .078), 'cream', seg=(16, 10))
    shell = pivot('surprise.shell', (-8.75, -.54, -.66))
    for idx in range(7):
        ang = (idx - 3) * 13
        egg('scallop shell rib', shell, (math.sin(RAD(ang)) * .147, 0, .07),
            (.060, .047, .25), 'pink' if idx % 2 else 'cream', (0, ang, 0), (16, 9))
    duck = pivot('surprise.duck', (-8.75, -.54, -.90))
    egg('rubber duck belly', duck, (0, .035, .12), (.171, .227, .112), 'yellow', seg=(19, 12))
    egg('rubber duck head', duck, (0, -.08, .266), (.103, .105, .109), 'gold', seg=(19, 12))
    egg('rubber duck beak', duck, (0, -.184, .234), (.067, .07, .035), 'orange', seg=(16, 9))
    for side in (-1, 1):
        egg('rubber duck eye', duck, (side * .056, -.161, .289), (.023, .019, .022), 'ink', seg=(12, 8))
    for root in (bone, shell, duck):
        for obj in root.children:
            obj.hide_render = True


def shiba(wave=False):
    colours = dict(iconInk='#1F2433', counterTop='#FFFFFF', tintPink='#FF9EC4', creaturePink='#FF6FA8')
    rig = chibi('dog', 'Shiba', COLL, chibi_materials(colours, '#FF9A3C', '#FFF8EE'))
    head, root, body = rig['head'], rig['root'], rig['body']
    for name in ('head', 'root', 'body', 'tail'):
        rig[name].name = 'shiba' if name == 'root' else 'shiba.' + name
    root.location, root.scale = (.59, -5.52, -.088), (1.18,) * 3
    root.rotation_euler.z = RAD(8 if not wave else 9)
    head.rotation_euler.y = RAD(-7 if wave else 5)
    helmet = pivot('shiba.helmet', (0, -.04, .80), head)
    disc('hard hat brim', helmet, (0, -.045, -.027), .577, .127, 'yellow', (0, 0, 0), seg=44)
    def molded_crown(direction):
        ridge = .14 * math.exp(-((direction.x / .17) ** 2)) * max(0, direction.z) ** .72
        return Vector((direction.x, direction.y, direction.z + ridge))
    egg('one-piece molded crown', helmet, (0, .035, .016), (.512, .486, .31), 'yellow', seg=(64, 32), shape=molded_crown)
    eyes, lids = (pivot('shiba.' + key, (0, 0, 0), head) for key in ('eyes', 'lids'))
    for _, eye in rig['eyes']:
        eye.parent = eyes
    for side, letter in ((-1, 'L'), (1, 'R')):
        for prefix in ('ear', 'ear-in'):
            ear = bpy.data.objects['Shiba-' + prefix + letter]
            ear.location.x *= 1.33
            ear.location.z -= .14
            ear.scale.z *= .74
        leg = pivot('shiba.leg_' + letter, (side * .20, -.14, .15), body)
        for prefix in ('leg', 'paw', 'hind'):
            part = bpy.data.objects['Shiba-' + prefix + letter]
            part.location -= leg.location
            part.parent = leg
        arm = pivot('shiba.arm_' + letter, (side * .33, -.13, .66), body)
        capsule('short orange forearm', arm, (0, 0, 0), (side * .14, -.13, -.25), .109, 'orange', 14)
        egg('soft cream paw', arm, (side * .145, -.14, -.25), (.108, .116, .119), 'cream')
        arc('Shiba shut eye', lids, (side * .24, -.586, .457), .077, .012, 'ink',
            (90, 0, 0), (211, 329), 13).hide_render = True
    for material in {slot.material for obj in rig['meshes'] for slot in obj.material_slots}:
        shader = principled(material)
        shader.inputs['Roughness'].default_value = .43
        shader.inputs['Coat Weight'].default_value = .09
    if wave:
        bpy.data.objects['shiba.arm_L'].rotation_euler.y = RAD(108)
        rig['tail'].rotation_euler.z = RAD(-20)
    return root


def place(obj, xx, yy, zz, yaw=0, scale=1):
    obj.location, obj.rotation_euler.z, obj.scale = (xx, yy, zz), RAD(yaw), (scale,) * 3


def hang_span(root):
    hook = bpy.data.objects['crane.hook']
    bpy.context.view_layer.update()
    at = hook.matrix_world @ Vector((0, 0, -.94))
    place(root, *at, 5)
    root.rotation_euler.x = RAD(22)
    bpy.context.view_layer.update()
    lead = hook.matrix_world @ Vector((0, 0, -.33))
    local = root.matrix_world.inverted()
    for side in (-1, 1):
        lug = root.matrix_world @ Vector((0, side * 1.488, .38))
        capsule('span lifting sling', root, local @ lead, local @ lug, .041, 'slate')
    hold = root.constraints.new('CHILD_OF')
    hold.name, hold.target = 'Suspended from hook', hook
    hold.inverse_matrix = hook.matrix_world.inverted()
    bpy.context.view_layer.update()
    assert (root.matrix_world.translation - at).length < .001


CONVOY = ((6.61, .08, .094, 57, .81), (3.37, -.18, .192, 58, .83),
          (-.71, -.13, .094, 58, .89), (-4.74, .12, .094, 59, .86))


def set_site(shot):
    complete = shot == 'convoy'
    terrain(complete)
    road(complete)
    landscape(not complete)
    pile(complete)
    surprise_props()
    dog = shiba(complete)
    digger, tipper, compactor, lifter = excavator(), truck(), roller(), crane()
    spans = [span(idx, complete) for idx in range(1, 4)]
    load = bpy.data.objects['dump_truck.load']
    if complete:
        for machine, at in zip((digger, tipper, compactor, lifter), CONVOY):
            place(machine, *at)
        bend_crane(20, .46, 177)
        for idx, deck in enumerate(spans):
            place(deck, 1.90 + idx * 1.497, -.12, .004)
        fit_arm(digger, (6.86, -.65, 1.66), -26)
        load.scale = (.001,) * 3
        dog.location.x = -.66
    else:
        place(digger, -4.62, 1.20, .093, 18, 1.06)
        place(tipper, -2.51, -1.02, .094, -21, .96)
        place(compactor, -.22, 3.25, -.097, -20, 1.04)
        place(lifter, 6.31, 3.72, -.094, -11)
        bend_crane(-10, 1.06, -63)
        hang_span(spans[0])
        for idx, deck in enumerate(spans[1:]):
            place(deck, 6.27, -2.02, .053 + idx * .54, -3 + 3 * idx, 1.02)
        load.scale = (.001,) * 3
        if shot == 'opening':
            fit_arm(digger, (-4.04, -.68, 1.21), -9)
        elif shot == 'dig':
            pin = Vector((-4.67, -1.68, 1.53))
            fit_arm(digger, pin, 16)
            for idx, (dx, dy, dz, rr) in enumerate(((.13, -.57, -.35, .121), (.34, -.54, -.50, .085),
                                                   (.23, -.77, -.69, .112), (.42, -.77, -.84, .081),
                                                   (.22, -.92, -1.03, .100), (.39, -.96, -1.22, .071))):
                stone('loose clod sliding off the dig face', None, pin + Vector((dx, dy, dz)),
                      (rr, rr * .81, rr * .83), 'clod' if idx % 2 else 'dirt', idx)
        elif shot == 'scoop':
            load.scale = (.96, .96, .81)
            bpy.context.view_layer.update()
            target = tipper.matrix_world @ Vector((0, .82, 1.43))
            pin = target + Vector((-.57, .39, 1.42))
            fit_arm(digger, pin, 25)
            scoop = bpy.data.objects['excavator.bucket']
            heap('heaped bucket dirt', scoop, (0, -.24, -.25), (.468, .417, .39), salt=3)
            offsets = ((.62, -.42, -.23, .105), (.40, -.37, -.49, .093), (.57, -.52, -.66, .121),
                       (.34, -.39, -.83, .090), (.65, -.33, -1.01, .078), (.48, -.22, -1.18, .115))
            for idx, (dx, dy, dz, rr) in enumerate(offsets):
                stone('falling soft dirt clump', None, pin + Vector((dx, dy, dz)), (rr, rr * .89, rr * 1.01),
                      'clod' if idx % 3 else 'dirt', idx)
            bpy.data.objects['dirt.pile'].scale = (.98, 1, .81)


def reset(name):
    global COLL
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _MATS.clear()
    scene = bpy.context.scene
    scene.name = name.title() + ' | Máy xúc công trường'
    COLL = bpy.data.collections.new('Handmade toy shapes')
    scene.collection.children.link(COLL)
    return scene


def aim(obj, direction):
    obj.rotation_euler = Vector(direction).to_track_quat('-Z', 'Y').to_euler()


def camera(scene, target, distance, pitch, lens=51, skew=0):
    data = bpy.data.cameras.new('Fixed long-lens view')
    data.lens, data.sensor_fit, data.clip_end = lens, 'HORIZONTAL', 190
    cam = bpy.data.objects.new(data.name, data)
    scene.collection.objects.link(cam)
    pitch, skew = RAD(pitch), RAD(skew)
    offset = Vector((math.sin(skew) * math.cos(pitch), -math.cos(skew) * math.cos(pitch), math.sin(pitch)))
    cam.location = Vector(target) + offset * distance
    aim(cam, -offset)
    scene.camera = cam
    return cam


def lighting(scene, view):
    world = bpy.data.worlds.new('Blue bounce and clear morning gradient')
    world.use_nodes = True
    scene.world = world
    nodes, links = world.node_tree.nodes, world.node_tree.links
    output = nodes.get('World Output')
    fill = nodes.get('Background')
    studio_light = scene.name.startswith('Lineup') or ' test ' in scene.name.lower()
    fill.inputs['Color'].default_value = (1., .945, .855, 1.) if studio_light else (.73, .87, 1., 1.)
    fill.inputs['Strength'].default_value = .74 if studio_light else .63
    sky = nodes.new('ShaderNodeBackground')
    sky.inputs['Strength'].default_value = .92
    position = nodes.new('ShaderNodeTexCoord')
    axes = nodes.new('ShaderNodeSeparateXYZ')
    remap = nodes.new('ShaderNodeMapRange')
    remap.inputs['From Min'].default_value = .115
    remap.inputs['From Max'].default_value = .29
    positive = nodes.new('ShaderNodeMath')
    positive.operation = 'ABSOLUTE'
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.color_ramp.elements[0].color = hex_to_linear('#63C6FF')
    ramp.color_ramp.elements[1].color = hex_to_linear('#D1F6FF')
    links.new(position.outputs['Normal'], axes.inputs[0])
    links.new(axes.outputs['Z'], positive.inputs[0])
    links.new(positive.outputs[0], remap.inputs['Value'])
    links.new(remap.outputs[0], ramp.inputs[0])
    links.new(ramp.outputs[0], sky.inputs['Color'])
    path = nodes.new('ShaderNodeLightPath')
    mix = nodes.new('ShaderNodeMixShader')
    links.new(path.outputs['Is Camera Ray'], mix.inputs[0])
    links.new(fill.outputs[0], mix.inputs[1])
    links.new(sky.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], output.inputs['Surface'])
    sun = bpy.data.objects.new('Morning sun', bpy.data.lights.new('Morning sun', 'SUN'))
    scene.collection.objects.link(sun)
    sun.data.energy, sun.data.angle = 2.28, RAD(12)
    sun.data.color = (1, .91, .77)
    aim(sun, (.64, .37, -.93))
    softbox = bpy.data.objects.new('Large cool silk', bpy.data.lights.new('Large cool silk', 'AREA'))
    scene.collection.objects.link(softbox)
    softbox.location = (2, -7, 11)
    softbox.data.energy, softbox.data.shape, softbox.data.size = 690, 'DISK', 10
    softbox.data.color = (1, .95, .88) if studio_light else (.87, .94, 1.)
    aim(softbox, (0, 5, -10))
    scene.view_settings.view_transform = view
    scene.view_settings.look = 'AgX - Medium High Contrast' if view == 'AgX' else 'None'
    scene.view_settings.exposure = -.19 if view == 'Standard' else .39


def studio():
    return box('seamless cream studio sweep', None, (0, 0, -.191), (130, 130, .38), .16, 'studio')


def shot_scene(shot, view):
    scene = reset(shot)
    if shot in SITE_SHOTS:
        set_site(shot)
        camera(scene, (.10, .06, 1.55), 22.4, 22, 49, -1)
    elif shot == 'lineup':
        studio()
        for builder, xx, yy, yaw in ((excavator, -5.77, -.32, 32), (truck, -1.88, -.06, 39),
                                     (roller, 2.02, .08, 40), (crane, 5.76, .42, 39)):
            place(builder(), xx, yy, .012, yaw)
        bend_crane(-11, .86, -20)
        bpy.data.objects['dump_truck.load'].scale = (.001,) * 3
        camera(scene, (.23, -.14, 1.59), 23.7, 24, 52, -2)
    elif shot == 'island':
        root = excavator()
        place(root, -.61, .26, .053, 41)
        at = (1.04, -.88, 0)
        def sand_profile(direction):
            return Vector((direction.x, direction.y, direction.z if direction.z > 0 else direction.z * .10))
        egg('smooth beach sand mound', None, at, (1.19, .94, .69), 'sand', seg=(72, 38), shape=sand_profile)
        fit_arm(root, (.68, -.52, 1.52), -3)
        heap('golden sand visibly heaped in bucket', bpy.data.objects['excavator.bucket'],
             (0, -.286, -.225), (.473, .412, .47), 'packed')
        for idx, (xx, yy, rr) in enumerate(((1.62, -1.38, .115), (1.52, -.57, .133), (2.03, -.84, .172),
                                            (1.94, -1.28, .080), (.81, -1.65, .089))):
            stone('sand crumb', None, (xx, yy, rr * .28), (rr, rr * .72, rr * .59), 'sand', idx)
        camera(scene, (.11, -.23, 1.09), 8.85, 45, 57, -8)
        catcher = box('transparent beach shadow catcher', None, (0, 0, -.125), (22, 22, .25), .10, 'sand')
        catcher.is_shadow_catcher = True
    else:
        raise ValueError(shot)
    lighting(scene, view)
    optimize(scene)
    return scene


def optimize(scene):
    ratios = {'excavator': .65, 'dump_truck': .75, 'roller': .91, 'crane': .78, 'shiba': .24}
    for name, ratio in ratios.items():
        root = scene.objects.get(name)
        if root is None:
            continue
        for obj in descendants(root):
            if obj.type == 'MESH' and len(obj.data.polygons) > 62 and not obj.modifiers:
                modifier = obj.modifiers.new('Runtime triangle budget', 'DECIMATE')
                modifier.ratio = ratio




def triangles(objects, graph):
    count = 0
    for obj in objects:
        if obj.type == 'MESH':
            evaluated = obj.evaluated_get(graph)
            data = evaluated.to_mesh()
            data.calc_loop_triangles()
            count += len(data.loop_triangles)
            evaluated.to_mesh_clear()
    return count


def projected_bounds(scene, positions):
    points = [world_to_camera_view(scene, scene.camera, position) for position in positions]
    return (min(pt.x for pt in points) * 1024, (1 - max(pt.y for pt in points)) * 768,
            max(pt.x for pt in points) * 1024, (1 - min(pt.y for pt in points)) * 768)


def bounds_check(scene, shot, name, positions, min_short=110):
    edges = projected_bounds(scene, positions)
    print(f'DESIGN BOUNDS {shot}/{name}: ' + ', '.join(str(round(edge)) for edge in edges), flush=True)
    left, top, right, bottom = edges
    assert 0 <= left < right <= 1024 and 60 <= top < bottom <= 700, (shot, name, edges)
    assert min(right - left, bottom - top) >= min_short, (shot, name, edges)
    assert top >= 130 or (left > 130 and right < 894), (shot, name, edges)


def visible_bounds(objects):
    return (obj.matrix_world @ Vector(point) for obj in objects
            if obj.type == 'MESH' and not obj.hide_render for point in obj.bound_box)


def validate(scene, shot):
    names = set(scene.objects.keys())
    roots = tuple(JOINTS) if shot != 'island' else ('excavator',)
    graph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for name in roots:
        joints = [name] + [name + '.' + joint for joint in (*JOINTS[name], 'eyes', 'lids')]
        assert set(joints) <= names, set(joints) - names
        root = scene.objects[name]
        children = descendants(root)
        count = triangles(children, graph)
        print(f'TRIANGLES {shot}/{name}: {count:,}', flush=True)
        assert count <= 20_000, (shot, name, count)
        total += count
        if shot in SITE_SHOTS:
            bounds_check(scene, shot, name, visible_bounds(children))
    if shot in SITE_SHOTS:
        assert set(PROPS) <= names, set(PROPS) - names
        bounds_check(scene, shot, 'Shiba', visible_bounds(descendants(scene.objects['shiba'])))
        if shot != 'convoy':
            bounds_check(scene, shot, 'dirt.pile', visible_bounds(descendants(scene.objects['dirt.pile'])))
            roadbed = scene.objects['continuous sculpted western road']
            pit = (roadbed.matrix_world @ vertex.co for vertex in roadbed.data.vertices[:roadbed['pit_vertex_count']])
            bounds_check(scene, shot, 'hole', pit)
            for name in ('bridge.span_1', 'bridge.span_2', 'bridge.span_3'):
                bounds_check(scene, shot, name, visible_bounds(descendants(scene.objects[name])))
        total += sum(triangles(descendants(scene.objects[prop]), graph) for prop in PROPS)
        total += triangles(descendants(scene.objects['shiba']), graph)
        print(f'TRIANGLES {shot}/interactive: {total:,}', flush=True)
        assert total <= 90_000, (shot, total)
    return total


def configure_render(scene, output, width, height, samples, transparent=False):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.seed = 441
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = width, height, 100
    scene.render.film_transparent = transparent
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    scene.render.filepath = str(output)


def clean_island_alpha(output):
    """Remove near-zero Cycles shadow-catcher noise without cutting the contact shadow."""
    image = bpy.data.images.load(str(output), check_existing=False)
    image.colorspace_settings.name = 'Non-Color'
    width, height = image.size
    pixels = array('f', [0.]) * (width * height * 4)
    image.pixels.foreach_get(pixels)
    for index in range(3, len(pixels), 4):
        alpha = pixels[index]
        if alpha <= .035:
            pixels[index] = 0.
        elif alpha < .12:
            pixels[index] = alpha * (alpha - .035) / .085
    image.pixels.foreach_set(pixels)
    image.save()
    bpy.data.images.remove(image)


def render(scene, output, width, height, samples, transparent=False):
    configure_render(scene, output, width, height, samples, transparent)
    start = time.perf_counter()
    bpy.ops.render.render(write_still=True)
    if transparent:
        clean_island_alpha(output)
    print(f'RENDER {output.name}: {time.perf_counter() - start:.1f}s ({width}x{height}; {samples} spp)', flush=True)


def joint_pose(name, stage):
    objects = bpy.data.objects
    if name == 'excavator':
        for joint, values in (('turret', (-33, 0, 22)), ('boom', (-19, 0, 23)),
                              ('stick', (-22, 0, 17)), ('bucket', (8, 0, -28))):
            setattr(objects[name + '.' + joint].rotation_euler, 'z' if joint == 'turret' else 'x', RAD(values[stage]))
        for side, sign in (('L', 1), ('R', -1)):
            scroll_track(objects['excavator.track_' + side], sign * (stage - 1) * .335)
    elif name == 'dump_truck':
        objects['dump_truck.bed'].rotation_euler.x = RAD((0, -22, -44)[stage])
        objects['dump_truck.load'].scale = ((1., .72, .32)[stage],) * 3
        for joint in JOINTS[name][2:]:
            objects[name + '.' + joint].rotation_euler.x = (stage - 1) * 2.75
    elif name == 'roller':
        for joint in JOINTS[name]:
            objects[name + '.' + joint].rotation_euler.x = (stage - 1) * 2.45
    else:
        bend_crane((-24, -8, 8)[stage], (1.17, .85, .54)[stage], (-49, 1, 31)[stage])
        objects['crane.extension'].location = CRANE_TIP * (0, .15, .29)[stage]
        objects['crane.hook'].rotation_euler.z = RAD((stage - 1) * 32)
    blink(name, (1., .56, 0.)[stage])


def pose_regression(root, name, stage):
    bpy.context.view_layer.update()
    chain = {'excavator': ('turret', 'boom', 'stick', 'bucket', 'bucket_tip'),
             'crane': ('turntable', 'boom', 'extension', 'cable', 'hook'), 'dump_truck': ('bed', 'load')}
    parent = root
    for joint in chain.get(name, ()):
        obj = bpy.data.objects[name + '.' + joint]
        assert obj.parent == parent, obj.name
        assert (obj.matrix_world.translation - parent.matrix_world @ obj.location).length < .0001
        parent = obj
    if name == 'crane':
        cable = bpy.data.objects['crane.cable']
        hook = bpy.data.objects['crane.hook']
        delta = cable.matrix_world.translation - hook.matrix_world.translation
        assert abs(delta.x) + abs(delta.y) < .0001 and delta.z > .1, (stage, delta)


def prop_pose(stage):
    ground = studio()
    ground.location.z -= .74
    road(stage == 2, -.74)
    mound = pile(stage == 2)
    place(mound, -2.08, .43, .119, -13, (.64, .49, .64)[stage])
    surprise_props()
    name = PROPS[5 + stage]
    reveal = bpy.data.objects[name]
    place(reveal, -1.92, -.967, .227 if stage == 0 else .11, (-19, -10, 34)[stage], 1.54)
    for obj in reveal.children:
        obj.hide_render = False
    for idx in range(3):
        deck = span(idx + 1)
        loc = (2.35, .54, .187 + idx * .242) if stage == 0 else (1.73 + .80 * idx, .42, .190)
        place(deck, *loc, (-9 + idx * 8 if stage == 0 else (9 - idx * 8 if stage == 1 else 0)), .53)
    assert set(PROPS) <= set(bpy.context.scene.objects.keys())
    return ('Stack and fossil', 'Place and shell', 'Finish and duck')[stage]


def joints(output, view):
    import tempfile

    width, height, columns, rows = 320, 230, 3, 5
    gutter = 5
    sw, sh = columns * (width + gutter) + gutter, rows * (height + gutter) + gutter
    sheet = array('f', [.87, .82, .74, 1.]) * (sw * sh)
    started = time.perf_counter()
    with tempfile.TemporaryDirectory(prefix='.joint-tiles-', dir=output.parent) as temp:
        for row, (name, builder) in enumerate(zip((*JOINTS, 'site props'), (excavator, truck, roller, crane, None))):
            for col in range(columns):
                scene = reset(f'{name} test {col + 1}')
                if builder is None:
                    caption = prop_pose(col)
                    dis = 12.2
                    camera(scene, (.26, 0, .61), dis, 36, 52, -5)
                else:
                    root = builder()
                    place(root, 0, 0, .016, 35)
                    studio()
                    joint_pose(name, col)
                    pose_regression(root, name, col)
                    target_z = 2.05 if name == 'crane' else 1.36
                    dis = 15.8 if name == 'crane' else 9.5 if name == 'excavator' else 8.5
                    camera(scene, (.23 if name == 'excavator' else .07, 0, target_z), dis, 23, 53, -4)
                    caption = f'{name.replace("_", " ").title()}  /  {col + 1}'
                lighting(scene, view)
                optimize(scene)
                marker = bpy.data.curves.new('Joint sample caption', 'FONT')
                marker.body = caption
                marker.size, marker.align_x = .069, 'CENTER'
                label = bpy.data.objects.new('Joint sample caption', marker)
                COLL.objects.link(label)
                label.parent = scene.camera
                label.location = (0, dis * .086, -dis * .4)
                label.visible_shadow = label.visible_diffuse = label.visible_glossy = False
                marker.materials.append(paint('ink'))
                tile = Path(temp) / f'{row}-{col}.png'
                render(scene, tile, width, height, 16)
                image = bpy.data.images.load(str(tile), check_existing=False)
                image.colorspace_settings.name = 'Non-Color'
                pixels = array('f', [0]) * (width * height * 4)
                image.pixels.foreach_get(pixels)
                for yy in range(height):
                    to = ((rows - row - 1) * (height + gutter) + gutter + yy) * sw + gutter + col * (width + gutter)
                    sheet[to * 4:(to + width) * 4] = pixels[yy * width * 4:(yy + 1) * width * 4]
        contact = bpy.data.images.new('Joint pose contact sheet', width=sw, height=sh, alpha=False)
        contact.colorspace_settings.name = 'Non-Color'
        contact.pixels.foreach_set(sheet)
        contact.filepath_raw, contact.file_format = str(output), 'PNG'
        contact.save()
    print(f'POSE TEST {output.name}: {time.perf_counter() - started:.1f}s', flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    shots = (*SITE_SHOTS, 'lineup', 'island')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--shot', choices=(*shots, 'joints', 'all'), default='all')
    parser.add_argument('--quality', choices=('draft', 'final'), default='draft')
    parser.add_argument('--view', choices=('Standard', 'AgX'), default='Standard')
    parser.add_argument('--params', type=Path)
    parser.add_argument('--camera', type=Path)
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    out = args.out.resolve()
    if args.params is not None:
        from digger_stage import build
        build(out, args.camera)
        return
    out.mkdir(parents=True, exist_ok=True)
    sequence = shots if args.shot == 'all' else (args.shot,)
    for shot in sequence:
        if shot == 'joints':
            break
        scene = shot_scene(shot, args.view)
        final = args.quality == 'final'
        width, height = (1024, 1024) if shot == 'island' else (2048, 1536)
        if not final:
            width, height = ((512, 512) if shot == 'island' else (512, 384))
        scene.render.resolution_x, scene.render.resolution_y = width, height
        bpy.context.view_layer.update()
        validate(scene, shot)
        render(scene, out / (shot + '.png'), width, height, 40 if final else 16, shot == 'island')
        if shot == 'opening':
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_as_mainfile(filepath=str(out / 'scene.blend'), compress=True)
    if args.shot in ('joints', 'all'):
        joints(out / 'joints.png', args.view)


if __name__ == '__main__':
    main()
