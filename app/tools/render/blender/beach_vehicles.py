"""Round, upright toy vehicles for the island. Both face -Y; scale is baked into the meshes."""
import math

import bmesh
import bpy
from mathutils import Vector

from common import add_empty
from cute import blob, lathe, mat, mesh_obj, rbox, rod, rounded_profile, torus


class Toy:
    def __init__(self, coll):
        self.coll = coll
        self.cream = mat('#EBC490', .43)
        self.rubber = mat('#293343', .54)
        self.tread = mat('#414C60', .53)
        self.dark = mat('#253447', .39)
        self.metal = mat('#A9BAC8', .29)

    def pivot(self, name, at, parent=None):
        obj = add_empty(name, at, self.coll)
        obj.parent = parent
        return obj

    def box(self, name, parent, at, size, radius, material, rot=(0, 0, 0)):
        return rbox(name, size, radius, material, self.coll, parent, at, rot, seg=5)

    def ball(self, name, parent, at, size, material):
        return blob(name, material, self.coll, parent, at, size, seg=(32, 16))

    def bar(self, name, parent, start, end, radius, material):
        return rod(name, start, end, radius, material, self.coll, parent)

    def disc(self, name, parent, at, radius, depth, material, rot=(0, 0, 0), rounding=.17):
        profile = rounded_profile(radius, -depth / 2, depth / 2, min(rounding, depth * .46 / radius))
        return lathe(name, profile, material, self.coll, parent, at, rot, seg=32)

    def prism(self, name, parent, profile, left, right, bevel, material):
        """Bevel an extruded YZ profile, including the molded cab and its windshield rake."""
        mesh = bmesh.new()
        near, far = [[mesh.verts.new((xx, yy, zz)) for yy, zz in profile] for xx in (left, right)]
        mesh.faces.new(near[::-1])
        mesh.faces.new(far)
        for index in range(len(near)):
            nxt = (index + 1) % len(near)
            mesh.faces.new((near[index], near[nxt], far[nxt], far[index]))
        bmesh.ops.recalc_face_normals(mesh, faces=list(mesh.faces))
        bmesh.ops.bevel(mesh, geom=list(mesh.edges), offset=bevel, segments=5, profile=.5,
                        affect='EDGES', clamp_overlap=True)
        obj = mesh_obj(name, mesh, material, self.coll)
        obj.parent = parent
        obj.modifiers.new('Smooth plastic bevels', 'WEIGHTED_NORMAL').weight = 35
        return obj

    def cab(self, parent, at, dimensions, paint, trim):
        cab = self.pivot('upright cab', at, parent)
        width, depth, height = dimensions
        front, back = -depth / 2, depth / 2
        sill, rake = .35 * height, .63
        roof = front + rake * (height - sill)
        profile = [(front + .04, 0), (front - .05, .16 * height), (front, sill),
                   (roof, height), (back - .10, height), (back, .82 * height), (back, 0)]
        self.prism('molded cab shell', cab, profile, -width / 2, width / 2, .115, paint)
        face = self.pivot('raked windshield surface', (0, front + rake * (.63 * height - sill), .63 * height), cab)
        face.rotation_euler.x = -math.atan(rake)
        self.box('windshield surround', face, (0, -.030, 0), (.93 * width, .088, .57 * height), .042, self.dark)
        self.box('blue windshield', face, (0, -.078, 0), (.85 * width, .068, .51 * height), .033, mat('#83C9DD', .32))
        self.box('glass rim highlight', face, (0, -.113, .208 * height), (.65 * width, .011, .028), .005,
                 mat('#A0D6DE', .36))
        eyes, lids = [], []
        for side in (-1, 1):
            eye = self.pivot('blink eye', (side * .208 * width, -.114, .022 * height), face)
            eyes.append(eye)
            self.ball('glossy ink oval', eye, (0, 0, 0), (.126 * width, .043, .155 * height), mat('#16263D', .23))
            self.ball('big eye sparkle', eye, (-.040 * width, -.041, .055 * height),
                      (.035 * width, .013, .044 * height), mat('#FFF4E1', .29))
            self.ball('little eye sparkle', eye, (.040 * width, -.040, -.050 * height),
                      (.016 * width, .010, .019 * height), mat('#C7E9F2', .33))
            lid = self.pivot('closed eye', eye.location, face)
            lids.append(lid)
            arch = [(width * fraction, -.013, height * rise)
                    for fraction, rise in ((-.103, -.012), (-.052, .023), (0, .034), (.052, .023), (.103, -.012))]
            for start, end in zip(arch, arch[1:]):
                self.bar('closed eyelid arc', lid, start, end, .024, self.dark)
            self.ball('pink cheek', face, (side * .325 * width, -.115, -.133 * height),
                      (.062 * width, .018, .030 * height), mat('#E68089', .42))
        smile = [(-.074 * width, -.124, -.117 * height), (-.037 * width, -.124, -.151 * height),
                 (0, -.124, -.16 * height), (.037 * width, -.124, -.151 * height),
                 (.074 * width, -.124, -.117 * height)]
        for start, end in zip(smile, smile[1:]):
            self.bar('little smile', face, start, end, .016, self.dark)
        self.box('colored roof cap', cab, (0, (roof + back) / 2, height - .015),
                 (.94 * width, back - roof + .10, .145), .071, trim)
        for side in (-1, 1):
            xx = side * width / 2
            glass = [(front + .12, .43 * height), (roof + .035, .86 * height), (back - .11, .86 * height),
                     (back - .085, .44 * height)]
            self.prism('side glazing', cab, glass, xx - .026, xx + .026, .022, mat('#387D99', .34))
            self.box('door handle', cab, (xx + side * .018, back - .22, .31 * height), (.057, .19, .071), .025, self.cream)
        return cab, eyes, lids


def fire_truck(coll):
    toy = Toy(coll)
    red, bright, deep = mat('#BF263A', .33), mat('#D43740', .31), mat('#791F31', .41)
    gold = mat('#DA932F', .32)
    root = toy.pivot('fire-truck ground', (0, 0, 0))
    # Only the chassis above the axles bobs; the wheels and fire bay stay planted.
    spring = toy.pivot('fire-truck suspension', (0, 0, 0), root)
    bay = toy.pivot('parking pad', (0, 0, 0), root)
    fire_bay(toy, bay)
    for index in range(5):
        finish = deep if index % 2 else toy.cream
        toy.box('curb block', bay, (1.17, -.78 + .37 * index, .062), (.12, .36, .124), .044, finish)
    hydrant = toy.pivot('hydrant', (1.30, 1.26, 0), root)
    toy.disc('hydrant flange', hydrant, (0, 0, .073), .21, .146, deep)
    toy.disc('hydrant barrel', hydrant, (0, 0, .27), .133, .43, red)
    toy.ball('hydrant bonnet', hydrant, (0, 0, .50), (.17, .17, .117), bright)
    toy.disc('hydrant valve', hydrant, (0, 0, .588), .070, .065, gold)
    for side in (-1, 1):
        toy.disc('hydrant nozzle', hydrant, (side * .141, 0, .29), .083, .12, toy.cream, (0, 90, 0))
        for yy in (-.65, .54):
            xx = side * .835
            toy.disc('fat rubber tire', root, (xx, yy, .474), .404, .325, toy.rubber, (0, 90, 0), .26)
            toy.disc('recessed tire shoulder', root, (xx + side * .166, yy, .474), .294, .040, toy.tread, (0, 90, 0))
            toy.disc('warm wheel hub', root, (xx + side * .192, yy, .474), .223, .071, gold, (0, 90, 0))
            toy.disc('cream hub center', root, (xx + side * .231, yy, .474), .102, .027, toy.cream, (0, 90, 0))
            for bolt in range(5):
                theta = math.tau * bolt / 5
                toy.ball('wheel lug', root, (xx + side * .231, yy + .158 * math.cos(theta), .474 + .158 * math.sin(theta)),
                         (.024, .026, .026), deep)
    toy.box('truck underframe', spring, (0, .02, .59), (1.67, 2.55, .31), .14, deep)
    toy.box('rear body', spring, (0, .53, 1.09), (1.73, 1.46, 1.05), .249, red)
    toy.box('upper rear deck', spring, (0, .52, 1.58), (1.62, 1.34, .21), .101, bright)
    for side in (-1, 1):
        xx = side * .843
        toy.box('long cream stripe', spring, (xx, .33, 1.463), (.095, 1.55, .134), .044, toy.cream)
        for yy in (.11, .52):
            toy.box('locker gasket', spring, (xx, yy, 1.126), (.090, .42, .43), .043, deep)
            toy.box('locker door', spring, (xx + side * .051, yy, 1.126), (.050, .364, .360), .024, bright)
            toy.box('locker pull', spring, (xx + side * .086, yy, 1.223), (.038, .225, .063), .017, toy.cream)
        toy.disc('hose reel well', spring, (xx, .94, 1.12), .24, .11, deep, (0, 90, 0))
        toy.disc('hose coil', spring, (xx + side * .059, .94, 1.12), .195, .08, gold, (0, 90, 0))
        torus('hose winding', .151, .029, toy.dark, coll, spring, (xx + side * .101, .94, 1.12), (0, 90, 0))
    cab, eyes, lids = toy.cab(spring, (0, -.70, .69), (1.77, 1.23, 1.34), bright, red)
    toy.box('cream bumper', spring, (0, -1.27, .548), (1.79, .28, .205), .096, toy.cream)
    toy.box('smile grille', cab, (0, -.643, .228), (.46, .104, .112), .051, deep)
    toy.box('grille glint', cab, (0, -.70, .246), (.27, .020, .027), .009, toy.cream)
    for side in (-1, 1):
        toy.disc('headlamp rim', cab, (side * .61, -.629, .21), .141, .090, deep, (76, 0, 0))
        toy.disc('amber headlamp', cab, (side * .61, -.672, .219), .108, .065, gold, (76, 0, 0))
        toy.box('ladder saddle', spring, (side * .31, .36, 1.69), (.23, 1.20, .14), .064, deep)
        toy.bar('gold ladder rail', spring, (side * .34, -.35, 1.86), (side * .34, 1.16, 1.77), .070, gold)
    for index in range(6):
        yy = -.20 + index * .248
        zz = 1.845 - .046 * (yy + .28)
        toy.bar('ladder rung', spring, (-.375, yy, zz), (.375, yy, zz), .047, toy.cream)
    beacons = []
    for side, color in ((-1, '#147BD9'), (1, '#208CE8')):
        at = (side * .56, -.63, 2.096)
        toy.disc('beacon base', spring, at, .162, .072, toy.cream)
        dome = mat(color, .24).copy()
        shader = dome.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Emission Color'].default_value = shader.inputs['Base Color'].default_value
        shader.inputs['Emission Strength'].default_value = .18
        beacons.append(shader.inputs['Emission Strength'])
        toy.ball('blue beacon dome', spring, (at[0], at[1], 2.159), (.126, .130, .117), dome)
    return root, {'suspension': spring, 'eyes': eyes, 'lids': lids, 'beacons': beacons}


def fire_bay(toy, root):
    mesh = bmesh.new()
    outline = [(side_x * (1.00 + .24 * math.cos(angle)), side_y * (.81 + .24 * math.sin(angle)))
               for side_x, side_y, steps in ((1, 1, range(9)), (-1, 1, range(8, -1, -1)),
                                               (-1, -1, range(9)), (1, -1, range(8, -1, -1)))
               for angle in (math.pi * index / 16 for index in steps)]
    previous = None
    for height, shrink in ((-.041, .97), (.018, 1), (.047, .990), (.070, .964)):
        ring = [mesh.verts.new((xx * shrink, yy * shrink - .03, height)) for xx, yy in outline]
        if previous is None:
            mesh.faces.new(ring[::-1])
        else:
            for index in range(len(ring)):
                nxt = (index + 1) % len(ring)
                mesh.faces.new((previous[index], previous[nxt], ring[nxt], ring[index]))
        previous = ring
    top = mesh.faces.new(ring)
    top.material_index = 1
    surface = mesh_obj('rounded stone fire bay', mesh, [mat('#C1A383', .75), mat('#CEB69D', .73)], toy.coll)
    surface.parent = root
    surface.modifiers.new('Smooth stone rim', 'WEIGHTED_NORMAL').weight = 45


def track(toy, root, side):
    xx = side * .64
    radius, wheelbase = .305, .54
    profile = [(end * (wheelbase + radius * math.sin(theta)), radius - radius * math.cos(theta))
               for end, angles in ((1, range(13)), (-1, range(12, -1, -1)))
               for theta in (math.pi * index / 12 for index in angles)]
    toy.prism('rubber track carcass', root, profile, xx - .209, xx + .209, .035, toy.rubber)
    for end in (-1, 1):
        for step in range(7):
            theta = math.pi * step / 6
            yy = end * (wheelbase + radius * math.sin(theta))
            zz = radius - (radius - .023) * math.cos(theta)
            toy.box('wraparound track cleat', root, (xx, yy, zz), (.455, .111, .068), .029,
                    toy.tread, (end * -math.degrees(theta), 0, 0))
    for index in range(-4, 5):
        for zz in (.030, 2 * radius - .022):
            toy.box('straight track cleat', root, (xx, index * .15, zz), (.455, .11, .063), .028, toy.tread)
    toy.box('recessed track frame', root, (xx + side * .215, 0, .302), (.049, 1.48, .355), .024, toy.dark)
    for yy in (-.55, -.28, 0, .28, .55):
        rr = .21 if abs(yy) > .5 else .134
        toy.disc('track roller', root, (xx + side * .236, yy, .303), rr, .079, toy.tread, (0, 90, 0))
        toy.disc('track roller hub', root, (xx + side * .282, yy, .303), rr * .64, .044, mat('#AE6D24', .43), (0, 90, 0))
        toy.disc('roller axle pin', root, (xx + side * .31, yy, .303), rr * .26, .039, toy.metal, (0, 90, 0))


def scoop_bucket(toy, parent):
    section = [(.205, .105), (.320, -.090), (.307, -.303), (.200, -.472), (.024, -.552),
               (-.222, -.530), (-.520, -.358), (-.505, -.263), (-.198, -.412),
               (.013, -.445), (.164, -.383), (.219, -.252), (.214, -.108), (.135, .037)]
    mesh = bmesh.new()
    near, far = [[mesh.verts.new((xx, yy, zz)) for yy, zz in section] for xx in (-.37, .37)]
    for index in range(len(near)):
        nxt = (index + 1) % len(near)
        mesh.faces.new((near[index], far[index], far[nxt], near[nxt]))
    barrel = mesh_obj('curved open bucket shell', mesh, toy.dark, toy.coll)
    barrel.parent = parent
    cheek = section[:8] + [(-.35, -.19), (-.12, .075)]
    for side in (-1, 1):
        xx = side * .37
        toy.prism('bucket side cheek', parent, cheek, xx - .038, xx + .038, .026, toy.tread)
        toy.disc('bucket pivot cap', parent, (side * .414, .025, 0), .118, .067, toy.metal, (0, 90, 0))
    toy.bar('bucket cutting edge', parent, (-.39, -.50, -.321), (.39, -.50, -.321), .049, toy.tread)
    for xx in (-.265, -.09, .09, .265):
        toy.box('blunt scoop tooth', parent, (xx, -.54, -.345), (.124, .172, .088), .037, toy.metal, (28, 0, 0))


def worksite(toy, root):
    patch = toy.pivot('dig site', (.91, -1.46, .008), root)
    mesh = bmesh.new()

    def surface(radius, theta):
        ripple = 1 + .037 * math.cos(3 * theta + .8) + .022 * math.sin(5 * theta)
        across = .92 * radius * ripple * math.cos(theta)
        along = .74 * radius * ripple * math.sin(theta)
        dome = .42 * (1 - radius * radius) ** 1.25
        cut = .23 * math.exp(-((across + .55) / .26) ** 2 - ((along - .03) / .31) ** 2)
        height = dome - cut * min(1, 4 * (1 - radius))
        return across, along, max(0, height) - .018

    crest = mesh.verts.new(surface(0, 0))
    previous = None
    for ring in range(1, 25):
        rim = []
        for index in range(48):
            rim.append(mesh.verts.new(surface(ring / 24, math.tau * index / 48)))
        for index in range(len(rim)):
            nxt = (index + 1) % len(rim)
            if previous is None:
                mesh.faces.new((crest, rim[index], rim[nxt]))
            else:
                mesh.faces.new((previous[index], rim[index], rim[nxt], previous[nxt]))
        previous = rim
    damp = mat('#D9A860', .84)
    obj = mesh_obj('rounded damp sand, scooped side', mesh, damp, toy.coll)
    obj.parent = patch
    for xx, yy, size in ((-.71, -.51, .105), (-.48, -.79, .087), (.77, -.59, .085), (.93, -.48, .055)):
        toy.ball('sand clump', patch, (xx, yy, .022), (size, size * .83, size * .67), damp)
    cone = toy.pivot('road cone', (-.18, -.98, 0), root)
    orange = mat('#DB6328', .43)
    toy.box('cone foot', cone, (0, 0, .038), (.368, .368, .076), .037, orange)
    lathe('cone bell', [(0, .045), (.141, .045), (.144, .075), (.078, .271), (.042, .365), (.025, .378), (0, .378)],
          orange, toy.coll, cone)
    lathe('cone cream band', [(.117, .161), (.119, .169), (.097, .229), (.091, .239)], toy.cream, toy.coll, cone)
    return damp


def excavator(coll):
    toy = Toy(coll)
    yellow, ochre = mat('#FFC53D', .36), mat('#EDB133', .44)
    gold, orange = mat('#FFCA3D', .38), mat('#E4832B', .39)
    root = toy.pivot('digger ground', (0, 0, 0))
    for side in (-1, 1):
        track(toy, root, side)
    toy.box('undercarriage frame', root, (0, 0, .41), (1.37, 1.57, .305), .107, toy.rubber)
    toy.disc('turntable bearing', root, (0, .11, .651), .64, .22, toy.dark)
    turret = toy.pivot('excavator swivel', (0, .11, .733), root)
    toy.box('turntable deck', turret, (0, -.01, .11), (1.77, 1.81, .27), .132, ochre)
    toy.box('rounded rear counterweight', turret, (0, .57, .49), (1.83, 1.04, .91), .38, yellow)
    toy.box('engine hatch', turret, (.41, .32, .91), (.73, .62, .115), .055, ochre)
    for index in range(4):
        toy.box('engine louver', turret, (.22 + index * .13, .32, .968), (.059, .35, .033), .016, toy.dark)
    toy.box('counterweight stripe', turret, (-.86, .58, .44), (.095, .72, .118), .045, toy.cream)
    _, eyes, lids = toy.cab(turret, (-.43, -.40, .257), (.87, 1.08, 1.14), gold, ochre)
    for lid in lids:
        for part in lid.children:
            part.hide_render = True
    toy.box('cab access step', turret, (-.83, -.48, .122), (.31, .57, .118), .055, toy.dark)
    toy.box('boom pedestal', turret, (.47, -.455, .376), (.54, .62, .59), .114, orange)
    boom = toy.pivot('excavator boom hinge', (.47, -.52, .55), turret)
    toy.prism('swept boom', boom, [(.19, -.12), (-.28, .44), (-.71, 1.19), (-1.17, 1.31),
                                  (-1.30, 1.08), (-.88, .91), (-.50, .21), (-.13, -.16)], -.17, .17, .073, gold)
    stick = toy.pivot('excavator stick hinge', (0, -1.14, 1.17), boom)
    toy.prism('tapered dipper stick', stick, [(.177, .113), (-.09, .16), (-.29, -.16), (-.82, -.987),
                                            (-.71, -1.10), (-.53, -.965), (.032, -.226)], -.127, .127, .057, yellow)
    bucket = toy.pivot('excavator bucket hinge', (0, -.705, -.995), stick)
    bucket.rotation_euler.x = math.radians(-13)
    scoop_bucket(toy, bucket)
    for part, radius, width in ((boom, .152, .218), (stick, .138, .184), (bucket, .105, .138)):
        for side in (-1, 1):
            toy.disc('orange joint cap', part, (side * width, 0, 0), radius, .092, orange, (0, 90, 0))
    damp = worksite(toy, root)
    load = toy.pivot('bucket load', (0, -.10, -.373), bucket)
    for xx, yy, zz, size in ((0, -.025, .05, .245), (-.189, .015, .065, .15), (.17, -.045, .073, .17),
                             (.03, -.20, .108, .139)):
        toy.ball('damp sand in bucket', load, (xx, yy, zz), (size, size * .91, size * .68), damp)
    clods = [toy.ball('falling sand clod', root, (0, 0, 0), (rr * .9, rr, rr * .78), damp)
             for rr in (.125, .101, .088, .071)]
    hydraulics = []
    for name, base, tip, radius in (
        ('lift', (turret, (.246, -.33, .41)), (boom, (-.23, -.686, .951)), .093),
        ('dipper', (boom, (-.20, -.588, .905)), (stick, (-.18, -.375, -.448)), .063),
    ):
        barrel = toy.bar(f'{name} cylinder', turret, (0, 0, 0), (0, 0, .76), radius, orange)
        piston = toy.bar(f'{name} chrome piston', turret, (0, 0, 0), (0, 0, .84), radius * .58, toy.metal)
        hydraulics.append((base, tip, barrel, piston))
    return root, {'swivel': turret, 'boom': boom, 'stick': stick, 'bucket': bucket, 'eyes': eyes,
                  'hydraulics': hydraulics, 'load': load, 'clods': clods}


def align_hydraulics(hydraulics):
    """Re-seat the rigid barrels and sliding rods after posing the hinges."""
    bpy.context.view_layer.update()
    for (base, base_at), (tip, tip_at), barrel, piston in hydraulics:
        inverse = barrel.parent.matrix_world.inverted()
        start = inverse @ base.matrix_world @ Vector(base_at)
        end = inverse @ tip.matrix_world @ Vector(tip_at)
        axis = (end - start).normalized()
        rotation = axis.to_track_quat('Z', 'Y')
        barrel.location, barrel.rotation_quaternion = start, rotation
        piston.location, piston.rotation_quaternion = end - .84 * axis, rotation


def key_visibility(parts, visible, frame):
    for part in parts:
        # The sprite renderer owns hide_render when isolating a collection.
        part.scale = (1.0 if visible else .00001,) * 3
        part.keyframe_insert('scale', frame=frame)


def animate_fire_truck(joints, frames):
    spring = joints['suspension']
    for index, frame in enumerate(frames):
        phase = math.tau * index / len(frames)
        spring.location.z = .047 * (1 - math.cos(phase))
        spring.keyframe_insert('location', frame=frame)
        closed = index == 4
        key_visibility([part for eye in joints['eyes'] for part in eye.children], not closed, frame)
        key_visibility([part for lid in joints['lids'] for part in lid.children], closed, frame)
        for side, emission in enumerate(joints['beacons']):
            emission.default_value = .12 + .95 * (.5 + .5 * math.sin(phase + side * math.pi)) ** 2
            emission.keyframe_insert('default_value', frame=frame)


# Distance forward and height of the bucket hinge (from the boom pivot), bucket tilt, turret yaw.
# Reach, bite, curl, lift, slew, tip, release, then an eased return to the neutral pose.
SCOOP = ((1.02, -.30, -15, -10), (1.11, -.45, -26, -7), (1.25, -.62, -35, -2),
         (1.19, -.55, -5, 2), (1.12, -.28, 18, 7), (1.04, .01, 21, 15),
         (.99, .19, 12, 22), (1.06, .18, -22, 25), (1.12, .09, -45, 22),
         (1.08, -.08, -30, 13), (1.03, -.22, -17, 2), (1.01, -.28, -13, -6))


def animate_excavator(root, joints, frames):
    swivel, boom, stick, bucket = (joints[part] for part in ('swivel', 'boom', 'stick', 'bucket'))
    first, second = stick.location, bucket.location
    upper, lower = first.length, second.length
    upper_reference = math.atan2(first.z, -first.y)
    lower_reference = math.atan2(second.z, -second.y)
    release = None
    for index, (frame, (reach, height, tilt, turn)) in enumerate(zip(frames, SCOOP)):
        bend = -math.acos((reach * reach + height * height - upper * upper - lower * lower) / (2 * upper * lower))
        elevation = math.atan2(height, reach) - math.atan2(lower * math.sin(bend), upper + lower * math.cos(bend))
        swivel.rotation_euler.z = math.radians(turn)
        boom.rotation_euler.x = upper_reference - elevation
        stick.rotation_euler.x = lower_reference - elevation - bend - boom.rotation_euler.x
        bucket.rotation_euler.x = math.radians(tilt) - boom.rotation_euler.x - stick.rotation_euler.x
        for joint in (swivel, boom, stick, bucket):
            joint.keyframe_insert('rotation_euler', frame=frame)
        align_hydraulics(joints['hydraulics'])
        for _, _, barrel, piston in joints['hydraulics']:
            for part in (barrel, piston):
                part.keyframe_insert('location', frame=frame)
                part.keyframe_insert('rotation_quaternion', frame=frame)
        key_visibility(joints['load'].children, 3 <= index <= 7, frame)
        if index == 7:
            release = root.matrix_world.inverted() @ bucket.matrix_world @ Vector((0, -.47, -.34))
        for order, clod in enumerate(joints['clods']):
            if release is not None:
                fall = max(0, index - 7.4 - .14 * order)
                lifetime = release.z - .28 * fall * fall
                clod.location = release + Vector((.091 * (order - 1.5) + .061 * fall, -.12 * fall - .06 * order,
                                                  max(.07, lifetime) - release.z))
            clod.keyframe_insert('location', frame=frame)
            key_visibility((clod,), 8 <= index <= 10 and lifetime > .07, frame)


def shadow_sand(coll, at):
    """A render-only receiver at beach height, never visible in or baked into the plate."""
    mesh = bpy.data.meshes.new('beach shadow receiver')
    mesh.from_pydata([(-5, -5, 0), (5, -5, 0), (5, 5, 0), (-5, 5, 0)], [], [(0, 1, 2, 3)])
    obj = bpy.data.objects.new('beach shadow receiver', mesh)
    coll.objects.link(obj)
    obj.location = at
    obj.is_shadow_catcher = True
    obj['beach_shadow_receiver'] = 1
    mesh.materials.append(mat('#D9B980', .85))
    return obj
