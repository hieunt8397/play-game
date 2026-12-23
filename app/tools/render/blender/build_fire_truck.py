"""Deterministic stills for Linh cuu hoa, in headless Blender 5.2."""
import argparse
import math
from pathlib import Path
import random
import sys
import time

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import descendants, hex_to_linear, principled
from cute import blob, chibi, chibi_materials, lathe, mat, rbox, rod, rounded_profile, torus

PALETTE = dict(red='#F2545B', cherry='#DA384D', ruby='#B72E49', cream='#FFF4DC',
               white='#FFFDF2', yellow='#FFC53D', orange='#FF9A4D', gold='#D8872E',
               sky='#5BB8F0', ice='#A2EBFF', water='#63C8F2', mint='#7ED9B0',
               grass='#A9E57B', sand='#FBE3B0', dirt='#B9794A', tyre='#4A4A5E',
               ink='#2B2B3A', blush='#FF9DAD', berry='#932D48', blue='#4779A9',
               lilac='#A596E0', teal='#529F94', leaf='#7DCC72', deep='#56AA72',
               bark='#AA6752', pink='#F7ABAA', window='#9CDEF1')
SHOTS = ('station', 'spray', 'ladder', 'rainbow', 'lineup', 'island', 'joints')
WHEELS = ('wheel_FL', 'wheel_FR', 'wheel_RL', 'wheel_RR')
TRUCK_JOINTS = (*WHEELS, 'light_L', 'light_R', 'ladder_base', 'ladder_1', 'ladder_2',
                'ladder_3', 'basket', 'hose_base', 'nozzle', 'nozzle_tip', 'eyes', 'lids')
CAT_BRANCH = (3.65, 1.55, 4.01)
STAGE_TARGET, STAGE_OFFSET = (.38,.65,2.78), (0,-19.85,7.49)
CAT_FUR, CAT_PATCH = '#FFF7E9', '#BA9AEE'
PIG_FUR, PIG_LIGHT = '#FFA7BE', '#FFD1DC'


def color(key, rough=.43):
    material = mat(PALETTE.get(key, key), rough)
    shader = principled(material)
    shader.inputs['Coat Weight'].default_value = .16
    shader.inputs['Coat Roughness'].default_value = .28
    return material


class Set:
    def __init__(self, scene, prefix):
        self.scene, self.collection, self.prefix = scene, scene.collection, prefix

    def id(self, name):
        if self.prefix=='station / ' and (name in ('station','station.door','bell','bell.swing')):
            return name
        if self.prefix=='rainbow / ' and name=='rainbow':
            return name
        return self.prefix + name

    def empty(self, name, loc=(0, 0, 0), parent=None, yaw=0, scale=1):
        obj = bpy.data.objects.new(self.id(name), None)
        self.collection.objects.link(obj)
        obj.parent, obj.location = parent, loc
        obj.rotation_euler.z = math.radians(yaw)
        obj.scale = (scale,) * 3
        obj.empty_display_size = .14
        return obj

    def box(self, name, loc, size, pigment, parent=None, bevel=.1, rot=(0, 0, 0), seg=3):
        return rbox(self.id(name), size, bevel, color(pigment), self.collection, parent, loc, rot, seg)

    def oval(self, name, loc, size, pigment, parent=None, rot=(0, 0, 0), seg=(20, 12), shape=None):
        return blob(self.id(name), color(pigment), self.collection, parent, loc, size, rot, seg, shape)

    def revolve(self, name, loc, profile, pigment, parent=None, rot=(0, 0, 0), seg=28):
        return lathe(self.id(name), profile, color(pigment), self.collection, parent, loc, rot, seg)

    def disk(self, name, loc, radius, depth, pigment, parent=None, rot=(0, 0, 0), seg=24):
        profile = rounded_profile(radius, -depth/2, depth/2, min(.24, .44*depth/radius), steps=3)
        return self.revolve(name, loc, profile, pigment, parent, rot, seg)

    def bar(self, name, start, end, radius, pigment, parent=None):
        axial = (Vector(end) - Vector(start)).normalized() * radius
        return rod(self.id(name), Vector(start)-axial, Vector(end)+axial, radius, color(pigment),
                   self.collection, parent, seg=12)

    def tube(self, name, points, radius, pigment, parent=None, taper=None, sides=12, reference=None):
        points = [Vector(point) for point in points]
        vertices, faces = [], []
        for index, point in enumerate(points):
            tangent = points[min(index+1, len(points)-1)] - points[max(index-1, 0)]
            if reference is None:
                rotation = tangent.to_track_quat('Z', 'Y')
                axis_a = rotation @ Vector((1,0,0))
                axis_b = rotation @ Vector((0,1,0))
            else:
                axis_a = Vector(reference).cross(tangent).normalized()
                axis_b = tangent.cross(axis_a).normalized()
            thickness = radius * (taper(index/(len(points)-1)) if taper else 1)
            for side in range(sides):
                angle = math.tau * side/sides
                vertices.append(point+thickness*(axis_a*math.cos(angle)+axis_b*math.sin(angle)))
        faces.append(tuple(reversed(range(sides))))
        for index in range(len(points)-1):
            start = index*sides
            for side in range(sides):
                next_side = (side+1)%sides
                faces.append((start+side, start+next_side, start+next_side+sides, start+side+sides))
        faces.append(tuple(range(len(vertices)-sides, len(vertices))))
        return self.mesh(name, vertices, faces, pigment, parent, True)

    def mesh(self, name, vertices, faces, pigment, parent=None, smooth=False):
        mesh = bpy.data.meshes.new(self.id(name))
        mesh.from_pydata(vertices, [], faces)
        mesh.update()
        obj = bpy.data.objects.new(self.id(name), mesh)
        self.collection.objects.link(obj)
        obj.parent = parent
        obj.data.materials.append(color(pigment))
        for poly in mesh.polygons:
            poly.use_smooth = smooth
        return obj

    def plaque(self, name, points, front, back, pigment, parent=None, bevel=.04):
        count = len(points)
        obj = self.mesh(name, [(x, y, z) for y in (front, back) for x,z in points],
                        [tuple(range(count)), tuple(reversed(range(count, 2*count)))] +
                        [(i, i+count, (i+1)%count+count, (i+1)%count) for i in range(count)], pigment, parent)
        modifier = obj.modifiers.new('Rounded toy edges', 'BEVEL')
        modifier.width, modifier.segments = bevel, 4
        obj.modifiers.new('Clean broad faces', 'WEIGHTED_NORMAL')
        return obj


def bezier(start, first, second, end, steps=25):
    start, first, second, end = map(Vector, (start, first, second, end))
    return [(1-t)**3*start + 3*t*(1-t)**2*first + 3*t*t*(1-t)*second + t**3*end
            for t in (index/(steps-1) for index in range(steps))]


def stroke(stage, name, center, width, depth, thickness, pigment, parent=None, up=False):
    xpos, ypos, zpos = center
    return stage.tube(name, [(xpos + width*t, ypos, zpos + (1 if up else -1)*depth*(1-t*t))
                             for t in (index/5-1 for index in range(11))], thickness, pigment,
                      parent, lambda t: .3+.7*math.sin(math.pi*t)**.42, sides=8)


def toy_tyre(stage, axle, side):
    profile = ((-.188,.237),(-.213,.357),(-.162,.445),(-.087,.477),
               (.096,.477),(.166,.447),(.204,.369),(.182,.235))
    vertices, faces = [], []
    count, depth = 96, len(profile)
    for ring, (width, radius) in enumerate(profile):
        for index in range(count):
            angle = math.tau*index/count
            shoulder = (0,.18,1,.16,.16,1,.18,0)[ring]
            tread = .014*(.5-.5*math.cos(angle*12+(ring%2)*.64))
            axial = width + math.copysign(shoulder*tread,width)
            vertices.append((side*(.115+axial),radius*math.sin(angle),radius*math.cos(angle)))
    for ring in range(depth):
        for index in range(count):
            next_index, next_ring = (index+1)%count, (ring+1)%depth
            face = (ring*count+index,ring*count+next_index,next_ring*count+next_index,next_ring*count+index)
            faces.append(tuple(reversed(face)) if side>0 else face)
    stage.mesh('soft-tread-tyre',vertices,faces,'tyre',axle,True)
    stage.oval('wheel-rim',(side*.296,0,0),(.052,.253,.253),'cream',axle,seg=(16,10))
    stage.oval('wheel-hubcap',(side*.346,0,0),(.034,.120,.120),'yellow',axle,seg=(14,8))


def truck(stage, at, yaw, asleep=False, name='fire_truck'):
    root = stage.empty(name, at, yaw=yaw)
    pivots = {}

    def joint(part, loc, parent=root):
        pivots[part] = stage.empty(f'{name}.{part}', loc, parent)
        return pivots[part]

    stage.box('underbody',(0,0,.54),(1.65,3.55,.40),'ruby',root,.17,seg=1)
    stage.box('cream-running-board',(0,0,.73),(1.91,3.57,.18),'cream',root,.08)
    stage.box('rounded-cab',(0,-.80,1.42),(1.92,1.94,1.68),'red',root,.35,seg=6)
    stage.box('red-tank',(0,.96,1.24),(1.84,1.74,1.24),'red',root,.23,seg=5)
    stage.box('tank-deck',(0,1.0,1.87),(1.77,1.58,.18),'cream',root,.08)
    stage.box('windscreen-gasket',(0,-1.735,1.67),(1.56,.19,.84),'cream',root,.18,seg=5)
    stage.box('blue-windscreen',(0,-1.817,1.66),(1.42,.19,.72),'window',root,.28,seg=5)
    stage.box('roof-cap',(0,-.78,2.26),(1.79,1.66,.21),'cherry',root,.10,seg=5)
    stage.box('front-bumper',(0,-1.78,.62),(1.85,.32,.25),'cream',root,.12)
    stage.box('rear-bumper',(0,1.84,.64),(1.83,.30,.23),'cream',root,.11)
    stage.box('face-panel',(0,-1.735,1.075),(.90,.12,.31),'cream',root,.11)
    stroke(stage,'smile',(0,-1.811,1.13),.21,.102,.041,'ink',root)
    eyes = joint('eyes',(0,-1.929,1.66))
    lids = joint('lids',(0,-1.938,1.66))
    for side in (-1,1):
        stage.oval('eye',(side*.33,0,.015),(.158,.078,.216),'ink',eyes,seg=(18,10))
        stage.oval('eye-main-glint',(side*.33-.049,-.070,.10),(.051,.024,.062),'white',eyes,seg=(12,7))
        stage.oval('eye-little-glint',(side*.33+.061,-.066,-.038),(.024,.012,.028),'ice',eyes,seg=(10,6))
        stroke(stage,'sleepy-lid',(side*.33,-.014,.014),.158,.067,.035,'ink',lids)
        stage.oval('cheek',(side*.58,-1.917,1.454),(.101,.027,.050),'blush',root,seg=(12,7))
        stage.oval('headlamp-bezel',(side*.67,-1.736,1.086),(.171,.083,.177),'ruby',root,seg=(14,8))
        stage.oval('headlamp',(side*.67,-1.801,1.086),(.129,.055,.13),'yellow',root,seg=(14,8))
        stage.box('cab-side-trim',(side*.959,-.67,1.691),(.13,.94,.69),'cream',root,.30)
        stage.box('cab-side-glass',(side*1.022,-.66,1.699),(.11,.78,.54),'window',root,.24)
        stage.box('side-window-shine',(side*1.081,-.841,1.822),(.028,.23,.05),'ice',root,.03,(21,0,0),seg=2)
        stage.box('cab-handle',(side*.954,-.326,1.22),(.14,.235,.078),'cream',root,.05,seg=2)
        stage.box('tool-bay-rim',(side*.904,1.05,1.388),(.131,1.19,.65),'cream',root,.064)
        stage.box('tool-bay',(side*.977,1.05,1.393),(.095,1.07,.52),'cherry',root,.045)
        for height in (1.24,1.38,1.52):
            stage.box('bay-moulding',(side*1.03,1.05,height),(.041,.89,.052),'red',root,.019,seg=2)
        stage.box('tail-lamp',(side*.66,1.831,1.05),(.23,.16,.22),'yellow',root,.08)
        light = joint('light_L' if side < 0 else 'light_R',(side*.49,-.98,2.344))
        stage.disk('beacon-foot',(0,0,.028),.227,.08,'cream',light,seg=14)
        stage.oval('beacon-dome',(0,0,.13),(.174,.168,.16),'orange' if not asleep else 'gold',light,seg=(16,9))
        stage.oval('beacon-glint',(-.065,-.12,.19),(.045,.035,.045),'yellow',light,seg=(10,6))
        for longitudinal in (-1,1):
            wheel_name = f'wheel_{"F" if longitudinal < 0 else "R"}{"L" if side < 0 else "R"}'
            axle = joint(wheel_name,(side*.86,longitudinal*1.12,.474))
            toy_tyre(stage,axle,side)
    stage.box('rear-hatch',(0,1.827,1.423),(1.04,.13,.63),'cherry',root,.065)
    stage.box('rear-hatch-handle',(0,1.912,1.54),(.33,.09,.09),'cream',root,.04,seg=2)
    stage.disk('rear-hose-spool',(0,1.944,1.262),.19,.115,'cream',root,(90,0,0),seg=16)
    stage.disk('rear-hose-spool-center',(0,2.01,1.262),.101,.07,'sky',root,(90,0,0),seg=14)
    stage.disk('ladder-pedestal',(0,.63,1.984),.444,.22,'cherry',root,seg=18)
    base = joint('ladder_base',(0,.63,2.035))
    base.rotation_euler.z = math.pi
    base['rest_pose'] = '180 deg Z, ladder nested over the cab'
    stage.disk('ladder-turntable',(0,0,.125),.365,.23,'yellow',base,seg=16)
    first = joint('ladder_1',(0,0,.42),base)
    for side in (-1,1):
        stage.oval('ladder-hinge',(side*.32,0,.42),(.092,.17,.17),'orange',base,seg=(14,8))
    second = joint('ladder_2',(0,.08,.126),first)
    third = joint('ladder_3',(0,.08,.11),second)
    for part,width,height,pigment in ((first,.30,.134,'yellow'),(second,.221,.10,'orange'),(third,.141,.09,'cream')):
        for side in (-1,1):
            stage.box('ladder-stile',(side*width,.88,0),(.12,1.99,height),pigment,part,.047,seg=2)
        for rung in range(4):
            stage.box('ladder-rung',(0,.27+.43*rung,0),(2*width,.09,height*.84),pigment,part,.04,seg=2)
    basket = joint('basket',(0,1.81,0),third)
    stage.box('basket-floor',(0,.12,.027),(.88,.62,.13),'red',basket,.065)
    for side in (-1,1):
        stage.box('basket-side',(side*.39,.10,.209),(.09,.58,.40),'orange',basket,.045)
    stage.box('basket-toe-cap',(0,-.16,.237),(.78,.11,.45),'yellow',basket,.055)
    stage.box('basket-grab-bar',(0,.37,.091),(.79,.10,.12),'orange',basket,.049)
    hose = joint('hose_base',(.81,.51,1.80))
    nozzle = joint('nozzle',(0,0,.07),hose)
    for offset,radius,length,pigment in ((.07,.137,.21,'yellow'),(.23,.095,.26,'cherry'),(.45,.126,.15,'cream'),(.537,.083,.027,'blue')):
        stage.disk('nozzle-fitting',(0,offset,0),radius,length,pigment,nozzle,(90,0,0),seg=14)
    joint('nozzle_tip',(0,.55,0),nozzle)
    hose['rest_pose'] = 'Parked on the right deck; hand-held pose extends the flexible supply.'
    set_eyes(pivots,asleep)
    for obj in descendants(root):
        if obj.type=='MESH' and obj.name.rsplit(' / ',1)[-1].split('.')[0] in {
                'ladder-rung','bay-moulding','cab-handle','tank-deck','side-window-shine',
                'rear-hatch','beacon-foot','nozzle-fitting','ladder-pedestal','ladder-turntable',
                'rear-hose-spool-center','rear-hose-spool','ladder-hinge','headlamp-bezel',
                'windscreen-gasket','rear-bumper','cab-side-trim','tool-bay','tool-bay-rim'}:
            obj.modifiers.new('Trim triangle budget','DECIMATE').ratio = .48
    return root,pivots


def set_eyes(pivots, asleep):
    for joint, on in (('eyes', not asleep), ('lids', asleep)):
        pivots[joint].scale = (1 if on else .0001,)*3


FLAME_CROWNS = (
    ((.63,.65),(.56,.91),(.38,.72),(.33,.91),(.12,1.22),(-.08,1.29),(-.03,1.05),(-.22,.72),(-.34,.83),(-.49,1.02),(-.48,.78)),
    ((.65,.57),(.59,.84),(.38,.74),(.21,1.03),(.30,1.18),(.07,1.16),(-.15,.86),(-.25,.74),(-.42,.94),(-.52,1.13),(-.55,.85)),
    ((.66,.61),(.62,.89),(.44,.80),(.32,.98),(.15,1.22),(.03,1.22),(.01,.99),(-.17,.84),(-.29,.98),(-.38,.79),(-.53,.74),(-.58,.93),(-.65,.74)),
    ((.65,.59),(.60,.86),(.44,.88),(.29,1.09),(.31,1.20),(.11,1.11),(-.01,.81),(-.20,.74),(-.38,.97),(-.55,1.04),(-.51,.84),(-.63,.70)),
    ((.66,.63),(.52,.91),(.34,1.00),(.39,.82),(.22,.76),(.04,1.07),(-.15,1.23),(-.26,1.24),(-.22,1.03),(-.38,.76),(-.54,.86),(-.62,.94),(-.63,.76)),
)


def smooth_outline(points):
    points = list(map(Vector,points))
    outline = []
    for index, start in enumerate(points):
        prev, end, last = (points[(index+offset)%len(points)] for offset in (-1,1,2))
        for step in range(4):
            fraction = step/4
            outline.append(start.lerp(end,fraction) + fraction*(1-fraction)*(
                (1-fraction)*((end-prev)*.5-end+start) - fraction*((last-start)*.5-end+start)))
    return outline


def vertex_paint(obj, colors):
    name = 'Soft vinyl vertex color'
    material = bpy.data.materials.get(name)
    if material is None:
        material = color('#FFFFFE').copy()
        material.name = name
        principled(material).inputs['Coat Weight'].default_value = .055
        principled(material).inputs['Roughness'].default_value = .47
        nodes = material.node_tree.nodes
        attribute = nodes.new('ShaderNodeVertexColor')
        attribute.layer_name = 'Vinyl'
        material.node_tree.links.new(attribute.outputs['Color'],principled(material).inputs['Base Color'])
    layer = obj.data.color_attributes.new(name='Vinyl',type='FLOAT_COLOR',domain='POINT')
    layer.data.foreach_set('color',[channel for rgba in colors for channel in rgba])
    obj.data.materials.clear()
    obj.data.materials.append(material)


def flame_shell(stage, parent, index):
    silhouette = smooth_outline(((0,0),(.30,.02),(.53,.13),(.65,.33),(.67,.50),*FLAME_CROWNS[index-1],
                                 (-.67,.50),(-.65,.30),(-.53,.12),(-.30,.02)))
    vertices, faces = [(0,.31,.43)], []
    count = len(silhouette)
    rings = 12
    for ring in range(1,rings):
        theta = math.pi*ring/rings
        for xx,zz in silhouette:
            vertices.append((xx*math.sin(theta),.339*math.cos(theta)*(1-.37*max(0,zz-.55)),
                             .43+(zz-.43)*math.sin(theta)))
    vertices.append((0,-.339,.43))
    for index_vertex in range(count):
        next_vertex = (index_vertex+1)%count
        faces.append((0,1+next_vertex,1+index_vertex))
        for ring in range(rings-2):
            begin = 1+ring*count
            faces.append((begin+index_vertex,begin+next_vertex,begin+next_vertex+count,begin+index_vertex+count))
        begin = 1+(rings-2)*count
        faces.append((begin+index_vertex,begin+next_vertex,len(vertices)-1))
    obj = stage.mesh('sculpted-flame',vertices,faces,'orange',parent,True)
    vortex = obj.modifiers.new('Continuous vinyl volume','REMESH')
    vortex.mode, vortex.voxel_size = 'VOXEL', .028
    smooth = obj.modifiers.new('Round the valley between tongues','SMOOTH')
    smooth.factor, smooth.iterations = 1, 19
    reduction = obj.modifiers.new('Keep silhouette, simplify interior','DECIMATE')
    reduction.ratio = .24
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    old = obj.data
    obj.modifiers.clear()
    obj.data = mesh
    bpy.data.meshes.remove(old)
    vertices = [vertex.co.copy() for vertex in mesh.vertices]
    faces = [tuple(poly.vertices) for poly in mesh.polygons]
    for poly in mesh.polygons:
        poly.use_smooth = True
    colors = tuple(Vector(hex_to_linear(value)) for value in ('#FFD94A','#FFC036','#FF862D','#F54D43'))
    pivot = (0,.33,.72,1.21)

    def pigment(height):
        interval = next((idx for idx in range(3) if height<pivot[idx+1]),2)
        frac = min(1,max(0,(height-pivot[interval])/(pivot[interval+1]-pivot[interval])))
        return colors[interval].lerp(colors[interval+1],frac)

    vertex_paint(obj,(pigment(vertex[2]) for vertex in vertices))
    return obj,BVHTree.FromPolygons(vertices,faces)


def flame(stage, index, at, scale=1, sneeze=False, yaw=0):
    name = f'flame_{index}'
    root = stage.empty(name, at, yaw=yaw, scale=scale)
    body = stage.empty(name+'.body', parent=root)
    face = stage.empty(name+'.face', parent=body)
    arms = stage.empty(name+'.arms', (0,0,.37), body)
    _, surface = flame_shell(stage,body,index)

    def front(xx,zz,offset=0):
        point = surface.ray_cast((xx,-2,zz),(0,1,0))[0]
        assert point is not None,(xx,zz)
        return point.y-offset

    count, rings = 40, 4
    vertices, faces = [(0,front(0,.43,.037),.43)],[]
    for ring in range(1,rings+1):
        for step in range(count):
            theta = math.tau*step/count
            xx = math.cos(theta)*.46*ring/rings
            zz = .43+math.sin(theta)*.235*ring/rings
            vertices.append((xx,front(xx,zz,.017 if ring==rings else .039),zz))
    for index_vertex in range(count):
        next_vertex = (index_vertex+1)%count
        faces.append((0,1+index_vertex,1+next_vertex))
        for ring in range(rings-1):
            begin = 1+ring*count
            faces.append((begin+index_vertex,begin+index_vertex+count,begin+next_vertex+count,begin+next_vertex))
    stage.mesh('smooth-honey-face',vertices,faces,'#FFE27A',face,True)
    for side in (-1,1):
        if sneeze or (index==2 and side<0) or index==4:
            stroke(stage,'squeeze-eye',(side*.185,front(side*.185,.53,.055),.53),.086,.048,.023,'ink',face,True)
        else:
            stretch = .083 if index!=5 or side<0 else .068
            eye_y = front(side*.174,.53,.051)
            stage.oval('flame-eye',(side*.174,eye_y,.53),(.062,.030,stretch),'ink',face,seg=(16,10))
            stage.oval('flame-glint',(side*.174-.020,eye_y-.024,.559),(.019,.011,.024),'white',face,seg=(12,8))
        cheek = side*(.288 if sneeze else .294)
        stage.oval('puffed-cheek' if sneeze else 'flame-rouge',(cheek,front(cheek,.41,.048),.41),
                   (.119,.075,.080) if sneeze else (.072,.023,.039),'#FF9A78',face,seg=(16,10))
        height = .024+(.10 if (index+side)%3==0 else 0)
        stage.oval('stubby-flame-arm',(side*.641,-.038,height),(.14,.106,.10),'#FFAB39',arms,
                   (0,-side*27,0),seg=(16,10))
    mouth_y = front(0,.36,.057)
    if index==2 and not sneeze:
        stroke(stage,'flame-smirk',(.014,mouth_y,.399),.116,.061,.024,'berry',face)
    else:
        wide = .077 if index==5 else (.139 if index==4 else .109)
        tall = .101 if sneeze else (.071 if index in (1,5) else .061)
        stage.oval('sneeze-mouth' if sneeze else 'flame-mouth',(0,mouth_y,.354),(wide,.034,tall),'berry',face,seg=(18,10))
        if index!=5 or sneeze:
            stage.oval('flame-tongue',(.010,mouth_y-.029,.318),(wide*.62,.017,.024),'#F58996',face,seg=(14,8))
        if index==3 and not sneeze:
            stage.box('flame-tooth',(-.032,mouth_y-.031,.389),(.054,.025,.037),'white',face,.012,seg=2)
    return root


def animal(stage, kind, at, size, yaw, helmet=False, name=None):
    name = name or ('shiba' if kind=='dog' else 'cat')
    colours = dict(iconInk=PALETTE['ink'], counterTop=PALETTE['white'],
                   tintPink=PALETTE['blush'], creaturePink='#F287A0')
    fur, light = {'cat':(CAT_FUR,'#FFFCF3'), 'pig':(PIG_FUR,PIG_LIGHT)}.get(kind,('#FF9A3C','#FFF8EE'))
    materials = chibi_materials(colours,fur,light)
    for material in materials.values():
        shader = principled(material)
        shader.inputs['Roughness'].default_value = .43
        shader.inputs['Coat Weight'].default_value = .10
    rig = chibi(kind,stage.id(name),stage.collection,materials)
    root = rig['root']
    root.name = stage.id(name)
    root.location, root.scale = at, (size,)*3
    root.rotation_euler.z = math.radians(yaw)
    for mesh in rig['meshes']:
        if len(mesh.data.polygons)>650:
            mesh.modifiers.new('Toy triangle budget','DECIMATE').ratio = .54 if 'head' in mesh.name or 'torso' in mesh.name else .34
    if kind=='cat':
        style_cat(stage,rig)
    if helmet:
        head = rig['head']
        stage.oval('helmet-crown',(0,.035,.87),(.61,.61,.378),'red',head,(8,0,0),(32,16))
        stage.oval('helmet-brim',(0,-.06,.771),(.684,.72,.11),'cherry',head,(9,0,0),(32,14))
        stage.oval('helmet-crest',(0,-.02,1.166),(.127,.38,.088),'red',head,(-17,0,0),(20,12))
        stage.plaque('helmet-shield',[(-.153,.80),(.153,.80),(.167,1.02),(0,1.10),(-.167,1.02)],-.59,-.51,'yellow',head,.031)
        stage.oval('helmet-emblem',(0,-.621,.944),(.063,.023,.076),'cream',head,seg=(14,8))
        stage.box('coat-collar',(0,-.23,.805),(.50,.34,.15),'red',rig['body'],.07)
        stage.oval('coat-badge',(0,-.422,.706),(.091,.037,.091),'yellow',rig['body'],seg=(14,8))
    return rig


def style_cat(stage,rig):
    base = Vector(hex_to_linear(CAT_FUR))
    lilac = Vector(hex_to_linear(CAT_PATCH))
    for obj in tuple(rig['meshes']):
        suffix = obj.name.split('-')[-1]
        if '-ear' in obj.name or suffix.startswith(('stripe','whisker')):
            rig['meshes'].remove(obj)
            bpy.data.objects.remove(obj,do_unlink=True)
        elif suffix in ('skull','torso','tail-tip','tail-a','tail-b'):
            centers = ([(Vector((.70,-.46,.52)),.69),(Vector((-.86,.42,.38)),.71)] if suffix=='skull' else
                       [(Vector((.96,-.29,.15)),.68),(Vector((-.66,.37,-.62)),.54)])
            if suffix.startswith('tail') or '-tail-' in obj.name:
                obj.data.materials[0] = color(CAT_PATCH)
            else:
                def patch(point):
                    strength = max(direction.normalized().dot(point.co.normalized())-cutoff for direction,cutoff in centers)
                    fraction = min(1,max(0,strength/.10+.50))
                    return base.lerp(lilac,fraction*fraction*(3-2*fraction))
                vertex_paint(obj,(patch(point) for point in obj.data.vertices))
    head = rig['head']

    def ear_shape(direction):
        top = max(0,direction.z)
        return Vector((direction.x*(1-.48*top),direction.y*(1-.44*top),direction.z+.14*top**3))

    for side in (-1,1):
        ear = stage.oval('rounded-cat-ear',(side*.36,.028,.794),(.218,.154,.295),
                         CAT_PATCH if side>0 else CAT_FUR,head,(0,side*24,0),seg=(40,26),shape=ear_shape)
        ear_base = lilac if side>0 else base
        inset = Vector(hex_to_linear('#F3AEBD'))

        def ear_pigment(point):
            xx, yy, zz = (coordinate/radius for coordinate,radius in zip(point.co,(.218,.154,.295)))
            border = math.hypot(xx/.53,(zz-.23)/.66)
            amount = max(0,min(1,(1-border)*7))*max(0,min(1,(-yy-.30)*8))
            return ear_base.lerp(inset,amount)

        vertex_paint(ear,(ear_pigment(point) for point in ear.data.vertices))
        ear.modifiers.new('Ear silhouette budget','DECIMATE').ratio = .43
        for zoffset in (-.033,.030):
            stage.bar('soft-whisker',(side*.206,-.556,.242+zoffset),
                      (side*.403,-.533,.245+1.75*zoffset),.018,'#817389',head)
    rig['nose'].data.materials[0] = color('#F18DAB')


def window(stage,name,x,y,z,width,height,parent,shutters=None):
    # Height origin is at the center; the sill is a real shelf for the flames.
    stage.box(name+'-trim',(x,y,z),(width+.18,.20,height+.17),'cream',parent,.09)
    stage.box(name+'-glass',(x,y-.108,z),(width,.095,height),'window',parent,.075)
    stage.box(name+'-cross',(x,y-.169,z),(width,.055,.074),'white',parent,.025)
    stage.box(name+'-mullion',(x,y-.172,z),(.074,.058,height),'white',parent,.025)
    stage.box(name+'-shelf',(x,y-.12,z-height/2-.074),(width+.28,.51,.17),'cream',parent,.08)
    if shutters:
        for side in (-1,1):
            sx = x+side*(width/2+.24)
            stage.box(name+'-shutter',(sx,y+.02,z),(.29,.14,height+.12),shutters,parent,.056)
            for height_off in (-.24,0,.24):
                stage.box(name+'-slat',(sx,y-.061,z+height_off),(.21,.045,.044),'#FFCC70',parent,.019,seg=2)


def arch(radius, spring, steps=32):
    return [(radius*math.cos(math.pi*idx/steps), spring+radius*math.sin(math.pi*idx/steps)) for idx in range(steps+1)]


def roll_door(stage, root):
    drum = stage.empty('station.door',(0,-1.35,3.97),root)
    drum['rest_pose'] = 'Open at 0; positive local X unrolls to the floor at 2.95 rad.'
    stage.disk('roll-up-drum',(0,0,.02),.231,3.15,'#6B85A9',drum,(0,90,0),seg=32)
    count, step, radius = 15, .222, .24
    for index in range(count):
        slat = stage.box('rolling-slat',(0,0,0),(2.99,.11,.232),'#7D97B7' if index!=count-1 else 'cream',
                         drum,.045)
        drop = f'(1.22*roll-{(count-1-index)*step:.3f})'
        width = f'max(.12,min(1.0,sqrt(max(.025,2.56-max(0,1.60-{drop})**2))/1.48))'
        # Work in drum space: unwound slats remain vertical while the drum turns.
        for prop,axis,expr in (('location',1,f'-{radius}*cos(roll)-{drop}*sin(roll)'),
                               ('location',2,f'{radius}*sin(roll)-{drop}*cos(roll)'),
                               ('rotation_euler',0,'-roll'),
                               ('scale',0,f'(.001 if {drop}<0.005 else {width})'),
                               ('scale',1,f'(.001 if {drop}<0.005 else 1.0)'),
                               ('scale',2,f'(.001 if {drop}<0.005 else 1.0)')):
            driver = slat.driver_add(prop,axis).driver
            driver.type = 'SCRIPTED'
            variable = driver.variables.new()
            variable.name = 'roll'
            variable.type = 'SINGLE_PROP'
            variable.targets[0].id = drum
            variable.targets[0].data_path = 'rotation_euler.x'
            driver.expression = expr
    return drum


def cottage(stage, at, name='rescue-house', size=1, wall='#FFD9A7', roof='#8189D0', hero=True, yaw=0):
    home = stage.empty(name, at, yaw=yaw, scale=size)
    stage.box('foundation',(0,0,.18),(4.12,2.92,.36),'sand',home,.16)
    stage.box('ground-floor',(0,0,1.0),(3.92,2.70,1.86),wall,home,.22,seg=5)
    stage.box('floor-band',(0,0,1.94),(4.01,2.79,.19),'cream',home,.09)
    stage.box('upper-floor',(0,0,2.93),(3.91,2.70,1.94),wall,home,.20,seg=5)
    stage.plaque('gable',[(-1.96,3.73),(1.96,3.73),(0,5.28)],-1.34,1.34,wall,home,.11)
    pitch = 36
    for side in (-1,1):
        sx = 1.075*side
        stage.box('roof-underlay',(sx,0,4.565),(2.87,3.19,.22),'#6467AC',home,.11,(0,side*pitch,0),seg=5)
        for row in range(4):
            for col in range(7 if hero else 4):
                tiles = 7 if hero else 4
                along = .21+.35*row
                direction = math.radians(pitch)
                xpos = side*(1.075+ (along-.68)*math.cos(direction)*1.95)
                zpos = 4.735 - (along-.68)*math.sin(direction)*1.95
                ypos = (col-(tiles-1)/2)*3.11/tiles
                shade = (roof,'#9197DC',roof,roof)[(col+row*2+(side+1)//2)%4] if hero else roof
                stage.box('roof-tile',(xpos,ypos,zpos),(.82,3.33/tiles,.205),shade,home,.09,(0,side*pitch,0))
        stage.bar('gable-trim',(side*2.18,-1.585,3.79),(0,-1.585,5.35),.10,'cream',home)
    stage.bar('roof-ridge',(0,-1.67,5.47),(0,1.65,5.47),.124,roof,home)
    stage.box('chimney',(-.79,.25,4.69),(.66,.73,1.05),'#E28D77',home,.15,seg=5)
    stage.box('chimney-cap',(-.79,.25,5.21),(.93,.92,.24),'cream',home,.10)
    stage.box('chimney-recess',(-.79,.25,5.343),(.46,.49,.051),'#A96467',home,.022)
    points = [(-.57,.29),(.57,.29)] + arch(.57,.98)
    stage.plaque('door-frame',points,-1.49,-1.28,'cream',home,.038)
    stage.plaque('mint-door',[(-.445,.29),(.445,.29)] + arch(.445,.97),-1.564,-1.44,'teal',home,.036)
    stage.box('doorstep',(0,-1.58,.115),(1.24,.66,.23),'sand',home,.10)
    stage.disk('door-porthole',(0,-1.588,1.05),.198,.084,'cream',home,(90,0,0))
    stage.disk('door-glass',(0,-1.631,1.05),.141,.075,'window',home,(90,0,0))
    stage.oval('door-knob',(.272,-1.63,.76),(.074,.048,.077),'yellow',home,seg=(16,10))
    for side in (-1,1):
        window(stage,'upper-window',side*.96,-1.35,2.74,.94,1.03,home,'gold' if hero else None)
        window(stage,'lower-window',side*1.46,-1.35,1.64,.78,.64,home)
    stage.disk('attic-trim',(0,-1.403,4.30),.314,.152,'cream',home,(90,0,0))
    stage.disk('attic-glass',(0,-1.49,4.30),.225,.077,'window',home,(90,0,0))
    for depth in (-.60,.56):
        side_window = stage.empty('side-window', (1.946,depth,0),home,yaw=90)
        window(stage,'side-glass',0,0,2.75,.65,.94,side_window)
    return home


def station(stage):
    root = stage.empty('station',(-1.70,1.69,0),yaw=-7)
    stage.box('station-footing',(0,.23,.14),(5.96,3.87,.28),'sand',root,.13)
    stage.box('rear-wall',(0,1.97,2.34),(5.37,.32,4.52),'#E5BA8C',root,.13)
    for side in (-1,1):
        stage.box('side-wall',(side*2.594,.21,2.34),(.32,3.80,4.60),'red',root,.13)
    radius, spring = 1.60, 2.37
    profile = [(-2.76,.25),(-radius,.25)] + list(reversed(arch(radius,spring))) + [(radius,.25),(2.76,.25),(2.76,4.72),(-2.76,4.72)]
    stage.plaque('station-front',profile,-1.76,-1.40,'red',root,.078)
    door = roll_door(stage,root)
    upright = [.25+(spring-.25)*index/12 for index in range(12)]
    stage.tube('garage-arch-trim',[(-radius,-1.79,z) for z in upright]+
               [(x,-1.79,z) for x,z in reversed(arch(radius,spring,48))]+
               [(radius,-1.79,z) for z in reversed(upright)],.20,'cream',root,sides=24,reference=(0,1,0))
    stage.box('roof-shadow',(0,.12,4.69),(5.88,4.06,.27),'ruby',root,.13,seg=5)
    stage.box('roof-cap',(0,.10,4.92),(6.02,4.21,.31),'cream',root,.145,seg=5)
    stage.box('roof-inlay',(0,.14,5.126),(5.57,3.82,.16),'red',root,.079,seg=5)
    stage.box('frieze',(0,-1.795,4.34),(2.33,.16,.56),'cherry',root,.16,seg=5)
    stage.disk('firehouse-emblem',(0,-1.91,4.36),.296,.12,'cream',root,(90,0,0))
    emblem = stage.empty('flame-pictogram',(0,-1.98,4.165),root,scale=.302)
    emblem.scale.y = .14
    flame_shell(stage,emblem,1)
    for side in (-1,1):
        xx = side*2.24
        window(stage,'station-porthole',xx,-1.775,3.29,.54,.67,root)
        stage.box('arch-foot',(side*1.60,-1.77,.32),(.47,.38,.25),'cream',root,.09)
        stage.box('station-kickplate',(side*2.32,-1.77,.37),(.67,.16,.34),'#DB5B60',root,.075)
        stage.oval('entry-lamp',(xx,-1.91,2.57),(.13,.12,.16),'yellow',root)
    stage.box('garage-interior-false-back',(0,1.85,2.0),(4.94,.15,3.82),'#F9DDB0',root,.07)
    stage.box('garage-interior-floor',(0,.31,.27),(3.46,3.63,.09),'#D7A776',root,.043)
    for side in (-1,1):
        stage.box('cream-inner-lining',(side*2.38,.23,2.33),(.17,3.55,4.45),'#F9DDB0',root,.07)
        stage.box('bay-parking-stripe',(side*1.21,.28,.321),(.09,3.3,.018),'#FFF0B9',root,.007)
        stage.box('rear-locker',(1.29+side*.33,1.52,1.12),(.62,.47,1.60),'#D4A06F',root,.11)
        stage.box('locker-handle',(1.29+side*.33,1.27,1.19),(.075,.05,.29),'cream',root,.02)
    stage.box('interior-ceiling-light',(0,.0,3.72),(1.18,.44,.12),'white',root,.055)
    stage.box('station-ramp',(0,-2.16,.125),(3.34,1.34,.19),'sand',root,.08,(7,0,0),seg=4)
    return root,door


def bell(stage, at):
    root = stage.empty('bell',at)
    stage.box('bell-plinth',(0,0,.12),(1.12,.96,.24),'sand',root,.115)
    stage.box('bell-post',(0,.42,1.78),(.43,.48,3.40),'cherry',root,.195,seg=6)
    stage.box('bell-crossbar',(0,-.058,3.386),(.43,1.42,.37),'red',root,.177,seg=6)
    stage.oval('post-knob',(0,.43,3.65),(.204,.20,.219),'yellow',root,seg=(24,16))
    stage.disk('hinge-cap',(0,-.64,3.37),.137,.078,'cream',root,(90,0,0))
    swing = stage.empty('bell.swing',(0,-.55,3.31),root)
    stage.bar('bell-hook',(0,0,-.01),(0,0,-.30),.091,'gold',swing)
    profile = [(0,-.25),(.18,-.26),(.29,-.32),(.38,-.43),(.40,-.60),(.43,-.81),(.49,-.97),
               (.64,-1.11),(.66,-1.19),(.63,-1.25),(.56,-1.27),(.51,-1.22),(.46,-1.13),(.345,-.96),
               (.29,-.76),(.28,-.55),(.235,-.44),(0,-.39)]
    stage.revolve('hollow-golden-bell',(0,0,0),profile,'yellow',swing,seg=64)
    torus(stage.id('golden-lip'),.594,.053,color('orange'),stage.collection,swing,(0,0,-1.206))
    torus(stage.id('bell-detail'),.412,.032,color('#FFDA75'),stage.collection,swing,(0,0,-.735))
    stage.bar('clapper-stem',(0,0,-.91),(0,0,-1.18),.047,'gold',swing)
    stage.oval('round-clapper',(0,0,-1.255),(.147,.147,.16),'gold',swing)
    stage.oval('bell-boss',(0,-.391,-.598),(.107,.052,.107),'#FFE68A',swing)
    return root,swing


def hydrant(stage, at, size=1):
    root = stage.empty('hydrant', at, scale=size)
    stage.disk('hydrant-foot',(0,0,.11),.33,.22,'ruby',root,seg=28)
    stage.disk('hydrant-body',(0,0,.50),.25,.73,'red',root,seg=28)
    for side in (-1,1):
        stage.disk('hydrant-port',(side*.247,0,.54),.135,.21,'red',root,(0,90,0))
        stage.disk('hydrant-port-cap',(side*.359,0,.54),.15,.09,'cream',root,(0,90,0))
    stage.disk('hydrant-main-cap',(0,-.263,.48),.156,.119,'yellow',root,(90,0,0))
    stage.oval('hydrant-top',(0,0,.858),(.286,.29,.19),'red',root)
    stage.box('hydrant-bolt',(0,0,1.045),(.16,.16,.12),'yellow',root,.033)
    return root


def flower(stage, at, size, pigment, name='flower'):
    root = stage.empty(name,at,scale=size)
    stage.bar('flower-stem',(0,0,0),(.045,0,.31),.032,'deep',root)
    stage.oval('flower-leaf',(-.062,0,.126),(.10,.068,.038),'deep',root,(0,32,0),(12,7))
    for index in range(5):
        angle = math.tau*index/5
        stage.oval('petal',(.045+math.cos(angle)*.092,-.018,.34+math.sin(angle)*.085),
                   (.066,.052,.063),pigment,root,seg=(12,8))
    stage.oval('flower-core',(.045,-.057,.34),(.07,.043,.067),'yellow',root,seg=(12,8))


def tree(stage, at, size=1, hero=False, name='tree'):
    root = stage.empty(name,at,scale=size)
    stem = [(0,0,-.16),(-.09,.0,.42),(-.09,0,1.27),(.025,.045,2.13),(.12,.084,3.06),(.03,.17,4.22)]
    path = bezier(stem[0],stem[1],stem[2],stem[3],18)+bezier(stem[3],stem[4],stem[5],(0,.23,5.31),22)[1:]
    stage.tube('smooth-tree-trunk',path,.40,'bark',root,lambda t: .99-.61*t+.40*math.exp(-15*t),sides=32,reference=(0,1,0))
    for endpoint in ((-.88,-.08,4.74),(.97,-.09,4.41),(.65,.48,5.0)):
        stage.tube('rounded-fork',bezier((0,0,2.97),(.29*endpoint[0],0,3.44),endpoint,endpoint),.182,'bark',root,
                   lambda t: 1-.8*t,sides=16)
    if hero:
        local = Vector(CAT_BRANCH)-Vector(at)
        branch = bezier((0,0,3.13),(-.82,-.13,3.67),(local.x-.06,local.y,local.z-.18),
                        (local.x-.81,local.y-.14,local.z+.29),34)
        stage.tube('tapered-cat-branch',branch,.255,'bark',root,lambda t: .021+.979*(1-t)**.72,sides=24)
        for start,end,width in ((branch[15],(-1.53,-.40,4.37),.112),
                                 (branch[23],(-2.17,-1.04,4.24),.080),
                                 (branch[28],(-2.35,-.64,4.43),.056)):
            tips = bezier(start,Vector(start)+Vector((-.17,-.06,.07)),Vector(end)+Vector((.10,.04,-.11)),end,18)
            stage.tube('branch-twig',tips,width,'bark',root,lambda t: .015+.985*(1-t)**.75,sides=14)
            for side in (-1,1):
                stage.oval('branch-leaf',(end[0]+side*.088,end[1],end[2]+.035),(.175,.089,.098),
                           '#83CF64' if side>0 else '#68BA64',root,(0,-side*32,0),seg=(18,10))
    for index, (loc,radii) in enumerate((((0,.29,5.31),(1.34,1.02,.94)),
            ((-.86,.30,4.78),(1.01,.92,.77)),((.97,.38,4.79),(1.01,.95,.89)),
            ((.51,.91,5.38),(1.11,.86,.90)),((-.32,.76,5.82),(1.13,.87,.82)),
            ((.34,-.34,5.14),(.94,.68,.75)),((-.56,-.27,5.34),(.86,.69,.71)))):
        stage.oval('soft-leaf-crown',loc,radii,('leaf','#86CC69','#75C36F','deep','#92D977','leaf','#8ED778')[index],root,seg=(32,18))
    return root


def cloud(stage, x, y, z, scale):
    root = stage.empty('cumulus',(x,y,z),scale=scale)
    shader = principled(color('#FFFFFF'))
    shader.inputs['Emission Color'].default_value = hex_to_linear('#F4FBFF')
    shader.inputs['Emission Strength'].default_value = .22
    for offset, dims in (((-.67,0,-.09),(.71,.41,.40)),((.68,.04,-.07),(.73,.40,.38)),
                         ((0,.11,.18),(.83,.59,.52)),((-.16,-.2,-.13),(.95,.43,.285))):
        puff = stage.oval('cloud-puff',offset,dims,'#FFFFFF',root,seg=(28,16))
        puff.visible_shadow = False


def miniature(stage, x, y, size, wall, roof, window_offset=0):
    root = stage.empty('townhouse',(x,y,0),scale=size)
    stage.box('townhouse-body',(0,0,1.1),(2.64,2.18,2.20),wall,root,.23,seg=5)
    stage.plaque('townhouse-gable',[(-1.27,1.97),(1.27,1.97),(0,3.02)],-1.02,1.02,wall,root,.069)
    for side in (-1,1):
        stage.box('townhouse-roof',(side*.72,0,2.53),(1.95,2.54,.22),roof,root,.105,(0,side*36,0),seg=4)
        window(stage,'townhouse-window',side*.67+window_offset,-1.07,1.41,.49,.56,root)
    stage.box('townhouse-door',(0,-1.08,.50),(.61,.16,.95),'teal',root,.075)


def landscape(stage, for_station):
    ground = stage.mesh('green-stage',[(-110,-72,-.036),(110,-72,-.036),(110,29,-.036),(-110,29,-.036)],
                        [(0,1,2,3)],'grass')
    ground['role'] = 'Static scenery, excluded from interactive triangles'
    stage.box('pale-curb',(0,-2.34,.005),(60,4.58,.12),'cream',bevel=.058,seg=5)
    stage.box('peach-street',(0,-2.54,.035),(60,4.00,.096),'#F3C9A0',bevel=.047,seg=5)
    for x in range(-18,19,2):
        stage.box('road-mark',(x,-3.92,.089),(.82,.117,.022),'#FFF1CD',bevel=.011,seg=2)
    for xpos, width, height, mint in ((-24,15,6,True),(-10,12,4.1,False),(3,12,5,True),(17,12,6,False),(27,10,5,True)):
        stage.oval('distant-green-hill',(xpos,23,-1.31),(width,8,height*.59),'#BBE8A0' if mint else '#9EDCB0',seg=(36,20))
    for x,y,z,size in ((-12,20,4.58,1.53),(-4.3,22,4.85,1.10),(4.4,22,4.87,1.20),(12.3,21,4.61,1.49),
                         (20.8,27,4.9,1.45),(-24,20,5.0,1.35)):
        cloud(stage,x,y,z-(.89 if for_station else 0),size)
    for idx,(x,y,size,wall,roof) in enumerate(((-10.4,7.2,1.06,'#FFD7A7','#FDA599'),
            (-7.1,10.2,.93,'#FFCA9E','#7DBFC8'),(-1.2,11.2,1.02,'#F5D4D3','#A696D8'),
            (3.7,9.3,1.04,'#FFE4A6','#EF9A92'),(8.5,7.9,1.20,'#C4E6CC','#72B2CA'),
            (12.25,10.2,1.14,'#FAD9BB','#D7A8DA'))):
        miniature(stage,x,y,size,wall,roof,window_offset=.17 if x==8.5 else 0)
    for idx,(x,y,size) in enumerate(((-7.75,4.4,.62),(-11.2,8.9,.72),(7.4,6.3,.60),(11,6.5,.77),(1.1,10.2,.58))):
        tree(stage,(x,y,0),size,name='street-tree')
    garden = ((-6.5,.72),(-6.23,.45),(-5.84,.52),(6.65,.60),(6.94,.35),(7.33,.65))
    for index,(x,y) in enumerate(garden):
        flower(stage,(x,y,0),1+(index%3)*.28,('white','pink','white','yellow')[index%4])
    for index,(x,y) in enumerate(((-5.6,2.25),(-5.1,2.4),(6.55,1.7),(6.93,2.01),(-8.50,2.41),(7.38,3.8))):
        stage.oval('low-garden-shrub',(x,y,.25),(.6,.43,.40),('leaf','deep','#8DD17C')[index%3])
    for x in (() if for_station else (-6.1,-5.65,-5.2,6.8,7.25,7.7)):
        stage.box('picket',(x,2.35,.40),(.24,.14,.83),'cream',bevel=.066)
    for x in (() if for_station else (-5.65,7.25)):
        for height in (.25,.55):
            stage.box('fence-rail',(x,2.43,height),(1.19,.12,.105),'cream',bevel=.045)


def world_pos(obj):
    bpy.context.view_layer.update()
    return obj.matrix_world.translation.copy()


def set_ladder(root, joints, destination):
    origin = world_pos(joints['ladder_1'])
    dx,dy,dz = Vector(destination)-origin
    span = math.hypot(dx,dy)
    corrected = math.atan2(dz,span)-math.asin(.236/math.hypot(span,dz))
    reach = math.sqrt(span*span+dz*dz-.236**2) - 1.97
    joints['ladder_base'].rotation_euler.z = math.atan2(-dx,dy)-root.rotation_euler.z
    joints['ladder_1'].rotation_euler.x = corrected
    joints['ladder_2'].location.y = .08 + reach/2
    joints['ladder_3'].location.y = .08 + reach/2
    joints['basket'].rotation_euler.x = -corrected
    assert (world_pos(joints['basket'])-Vector(destination)).length < .001
    assert 0 <= reach/2 <= 1.55, reach


def aim_hose(stage, root, joints, handle, direction):
    hose, nozzle = joints['hose_base'], joints['nozzle']
    bpy.context.view_layer.update()
    hose.location = root.matrix_world.inverted() @ Vector(handle)
    direction = Vector(direction).normalized()
    hose.rotation_euler.z = math.atan2(-direction.x,direction.y)-root.rotation_euler.z
    nozzle.rotation_euler.x = math.asin(direction.z)
    origin = root.matrix_world @ Vector((.90,.79,1.70))
    down = origin + Vector((.37,-.10,-.40))
    mid = Vector((handle[0]+.73,handle[1]+.58,.13))
    last = world_pos(nozzle)
    hose_curve = bezier(origin,down,mid+Vector((.6,.30,0)),mid,24)
    hose_curve += bezier(mid,mid+Vector((-.44,-.2,0)),last-direction*.65,last,28)[1:]
    return stage.tube('sunflower-hose',hose_curve,.079,'gold',sides=16)


def droplet(stage,name,point,radius,direction,pigment='water'):
    shape = stage.oval(name,point,(radius*.78,radius*.78,radius*1.55),pigment,seg=(14,9))
    shape.rotation_mode = 'QUATERNION'
    shape.rotation_quaternion = Vector(direction).to_track_quat('Z','Y')


def water_materials():
    for key in ('water','ice','#B5EFFF','#F1FCFF'):
        shader = principled(color(key))
        shader.inputs['Roughness'].default_value = .18
        shader.inputs['Coat Weight'].default_value = .42
        shader.inputs['IOR'].default_value = 1.333
        shader.inputs['Transmission Weight'].default_value = .55 if key!='#F1FCFF' else .10
        shader.inputs['Emission Color'].default_value = hex_to_linear(PALETTE.get(key,key) if key!='water' else '#82E4FF')
        shader.inputs['Emission Strength'].default_value = .09


def jet(stage,name,start,landing,height,radius,seed,effervescent=True):
    water_materials()
    start,end = Vector(start),Vector(landing)
    points = [start+(end-start)*t+Vector((0,0,4*height*t*(1-t))) for t in (i/60 for i in range(61))]
    stage.tube(name,points,radius,'water',taper=lambda t: .58+.48*math.sin(math.pi*t/2)+.07*math.cos(t*52),sides=20)
    for side,pigment in ((-1,'#F1FCFF'),(1,'ice')):
        strand = [point+Vector((side*radius*.29*math.sin(i*.136+side*.6),-.48*radius, .69*radius*math.cos(i*.123)))
                  for i,point in enumerate(points)]
        stage.tube(name+'-gloss-streak',strand,radius*(.20 if side<0 else .25),pigment,
                   taper=lambda t:.13+.87*math.sin(math.pi*t)**.8,sides=9)
    rng = random.Random(seed)
    for i in range(43 if effervescent else 12):
        index = rng.randrange(9,60)
        radius_drop = radius*rng.uniform(.22,.56)
        drift = Vector((rng.uniform(-1,1),rng.uniform(-1,1),rng.uniform(-1,1)))*radius*rng.uniform(1.2,3.5)
        droplet(stage,'aqua-drop',points[index]+drift,radius_drop,points[index]-points[index-2],('water','ice','#F1FCFF')[i%3])
    return points


def splash(stage,center):
    rng = random.Random(217)
    center = Vector(center)
    stage.oval('water-impact-glob',center,(.16,.11,.094),'ice',seg=(22,12))
    for index in range(13):
        rad = -.57+2.92*index/12
        direction = Vector((math.cos(rad),-.21-rng.random()*.40,math.sin(rad)))
        length = rng.uniform(.19,.43)
        end = center+direction*length
        stage.tube('splash-petal',bezier(center,center+direction*.10,end+Vector((0,0,.06)),end,15),
                   rng.uniform(.024,.043),'ice',taper=lambda t: 1-.85*t,sides=10)
        droplet(stage,'splash-pearl',end+direction*.10,.047,direction,'#F1FCFF')


def rainbow(stage):
    root = stage.empty('rainbow',(0,10.1,.0))
    shades = ('#FF7891','#FFAE61','#FFE370','#A9E885','#6FDDD2','#74C8FA','#BAA8FA')
    for index,pigment in enumerate(shades):
        shader = principled(color(pigment))
        shader.inputs['Emission Color'].default_value = hex_to_linear(pigment)
        shader.inputs['Emission Strength'].default_value = .27
        radius = 8.65-index*.315
        points = [(radius*math.cos(angle),0,.10+radius*.727*math.sin(angle))
                  for angle in (-.22+(math.pi+.44)*i/124 for i in range(125))]
        band = stage.tube('rainbow-band',points,.179,pigment,root,sides=20)
        band.visible_shadow = False
    return root


def on_plane(cam, pixel, depth_y):
    corners = cam.data.view_frame(scene=bpy.context.scene)
    left, right = min(corner.x for corner in corners),max(corner.x for corner in corners)
    bottom, top = min(corner.y for corner in corners),max(corner.y for corner in corners)
    across, up = pixel[0]/1024,1-pixel[1]/768
    direction = cam.matrix_world.to_3x3() @ Vector((left+across*(right-left),bottom+up*(top-bottom),corners[0].z))
    return cam.location+direction*((depth_y-cam.location.y)/direction.y)


def rescue_flame_slots(stage):
    bpy.context.view_layer.update()
    layout = ((257,195,2.50),(104,338,1.13),(272,327,.83),(438,338,.54),
              (108,477,1.12),(274,457,.22),(436,477,.54),(440,195,2.50))
    return [on_plane(stage.scene.camera,(across,down),depth) for across,down,depth in layout]


FLAME_SLOT_SCALES = (1.52,1.51,1.49,1.48,1.51,1.44,1.48,1.52)


def rescue_scenery(stage):
    landscape(stage,False)
    home = cottage(stage,(-2.88,2.50,0),yaw=-8)
    home.scale.x = 1.30
    tree(stage,(5.10,2.30,0),hero=True)
    hydrant(stage,(-5.86,-.30,0),.83)
    points = rescue_flame_slots(stage)
    to_local = home.matrix_world.inverted()
    for index in range(1,7):
        slot = to_local @ points[index]
        width = .91 if index in (2,5) else .73
        front, back = slot.y-(.14 if index==5 else .25),-1.26
        stage.box('flame-window-sill',(slot.x,(front+back)/2,slot.z-.071),
                  (width,back-front,.142),'cream',home,.062,seg=5)
        if index in (2,5):
            for side in (-1,1):
                stage.box('painted-sill-bracket',(slot.x+side*.29,-1.43,slot.z-.18),
                          (.13,.21,.22),'#EDBA87',home,.057,seg=4)
    for obj in descendants(home):
        if 'chimney' in obj.name:
            obj.hide_render = True
    for index in (0,7):
        cap = points[index]
        stage.box('little-roof-chimney',cap-Vector((0,0,.53)),(.52,.59,1.02),'#E79C86',bevel=.091,seg=5)
        stage.box('little-roof-chimney-cap',cap-Vector((0,0,.081)),(.76,.74,.162),'cream',bevel=.074,seg=5)
    return points


def fountain(stage, at, size, seed):
    water_materials()
    origin = Vector(at)
    spread = 1.16*size
    crown = origin+Vector((0,0,.71*size))
    stage.oval('fountain-puddle',origin+Vector((0,0,-.023)),(spread*.96,spread*.77,.033),'ice',seg=(24,12))
    stage.tube('fountain-uprush',bezier(origin,origin+Vector((.04,0,.27)),crown-Vector((.09,0,.12)),crown,26),
               .102*size,'water',taper=lambda t: 1-.38*t,sides=24)
    for index in range(6):
        angle = math.tau*(index+.18)/6
        distance = spread*(.67+(index%3)*.126)
        landing = origin+Vector((math.cos(angle)*distance,math.sin(angle)*distance,.003))
        jet(stage,'round-fountain-plume',crown,landing,size*(.52+.16*(index%3)),.047*size,seed+index,False)


def rescue(stage, shot):
    slots = rescue_scenery(stage)
    root,joints = truck(stage,(.52,-1.69,.083),-31)
    if shot=='ladder':
        destination = Vector((3.10,1.13,3.88))
        set_ladder(root,joints,destination)
        rig = animal(stage,'cat',(3.45,1.37,3.985),.94,-48)
        rig['head'].rotation_euler.x = .09
        rig['tail'].rotation_euler.y = .21
        rig['body'].rotation_euler.y = -.075
        for obj in tuple(rig['meshes']):
            if '-pawL' in obj.name:
                rig['meshes'].remove(obj)
                bpy.data.objects.remove(obj,do_unlink=True)
        smooth_paw(stage,rig,-1,CAT_FUR,(-.44,-.34,.75))
        animal(stage,'dog',(2.90,-2.38,.086),.88,-13,True)['head'].rotation_euler.x = .18
    elif shot=='spray':
        animal(stage,'cat',CAT_BRANCH,1.31,-9)
        bpy.context.view_layer.update()
        for index,slot in enumerate((1,0,3,4,5),1):
            flame(stage,index,slots[slot],FLAME_SLOT_SCALES[slot],index==5)
        impact = slots[5]+Vector((.51,0,1.30))
        handle = (2.23,-2.81,.91)
        direction = impact-Vector(handle)+Vector((0,0,4*1.36))
        aim_hose(stage,root,joints,handle,direction)
        dog = animal(stage,'dog',(2.77,-2.59,.087),1,-24,True)
        hose_paw(stage,dog,(-.26,-.35,.90))
        jet(stage,'main-water-arc',world_pos(joints['nozzle_tip']),impact,1.36,.122,92)
        splash(stage,impact)
    else:
        rainbow(stage)
        dog = animal(stage,'dog',(2.66,-2.68,.215),1.0,-13,True)
        dog['head'].rotation_euler.x = -.15
        dog['body'].rotation_euler.y = -.10
        grasp = hose_paw(stage,dog,(.74,-.47,1.16),1)
        aim_hose(stage,root,joints,world_pos(grasp),(.45,.34,1))
        cheer_paw(stage,dog,-1,'#FF9A3C',1.10)
        cat = animal(stage,'cat',(4.58,-2.61,.44),.99,13)
        cat['body'].rotation_euler.y = -.15
        cat['head'].rotation_euler.y = .12
        cheer_paw(stage,cat,-1,CAT_FUR)
        cheer_paw(stage,cat,1,CAT_PATCH)
        fountain(stage,(-4.12,-2.40,.087),1.08,18)
        fountain(stage,(6.10,-2.11,.087),.93,82)
        tip = world_pos(joints['nozzle_tip'])
        skyburst = tip+Vector((.28,.78,1.32))
        stage.tube('hose-upward-fountain',bezier(tip,tip+Vector((0,.18,.55)),skyburst-Vector((-.015,.24,.48)),skyburst,32),
                   .095,'water',taper=lambda t: 1-.39*t,sides=24)
        for index in range(5):
            angle = math.tau*(index+.33)/5
            landing = Vector((3.58+math.cos(angle)*1.45,-.94+math.sin(angle)*.75,.095))
            jet(stage,'hose-fountain-crown',skyburst,landing,.85+.12*(index%3),.060,533+index,False)
            stage.oval('hose-fountain-puddle',landing,(.22,.17,.018),'ice',seg=(14,8))
    return root,joints


def hose_paw(stage, dog, grip, side=-1):
    stage.bar('raised-firefighter-arm',(side*.29,-.19,.65),grip,.121,'#FF9A3C',dog['body'])
    return stage.oval('shiba-hose-mitten',grip,(.154,.13,.135),'cream',dog['body'],seg=(16,10))


def cheer_paw(stage,rig,side,pigment,height=.87):
    smooth_paw(stage,rig,side,pigment,(side*.50,-.30,height))


def smooth_paw(stage,rig,side,pigment,end):
    start = Vector((side*.23,-.12,.53))
    finish = Vector(end)
    bend = start.lerp(finish,.52)+Vector((side*.07,.015,-.025))
    path = bezier(start,bend,finish.lerp(bend,.24),finish+Vector((0,0,.08)),22)
    return stage.tube('soft-raised-paw',path,.141,pigment,rig['body'],sides=20,
                      taper=lambda t: (1-.22*t)*math.sqrt(max(.0005,1-max(0,(t-.73)/.27)**2)))


def lighting(stage, studio=False, transform='AgX'):
    scene = stage.scene
    scene.world = bpy.data.worlds.new(stage.id('Marshmallow sky'))
    scene.world.use_nodes = True
    nodes = scene.world.node_tree.nodes
    links = scene.world.node_tree.links
    source = nodes.get('Background')
    source.inputs['Color'].default_value = hex_to_linear('#E2F0FF' if not studio else '#EFF0FF')
    source.inputs['Strength'].default_value = .73 if not studio else .66
    camera_sky = nodes.new('ShaderNodeBackground')
    camera_sky.inputs['Color'].default_value = hex_to_linear('#94DDF8' if not studio else '#FBDFB8')
    camera_sky.inputs['Strength'].default_value = 1.03
    mask = nodes.new('ShaderNodeLightPath')
    merge = nodes.new('ShaderNodeMixShader')
    for output, target in ((mask.outputs['Is Camera Ray'],0),(source.outputs[0],1),(camera_sky.outputs[0],2)):
        links.new(output,merge.inputs[target])
    links.new(merge.outputs[0],nodes.get('World Output').inputs[0])
    scene.view_settings.view_transform = transform
    scene.view_settings.look = 'AgX - Medium High Contrast' if transform=='AgX' else 'None'
    scene.view_settings.exposure = .35 if transform=='AgX' else -.35

    def light(name, kind, at, to, energy, tint):
        data = bpy.data.lights.new(stage.id(name),kind)
        obj = bpy.data.objects.new(stage.id(name),data)
        stage.collection.objects.link(obj)
        obj.location = at
        obj.rotation_euler = (Vector(to)-obj.location).to_track_quat('-Z','Y').to_euler()
        data.energy, data.color = energy, tint
        return data

    sun = light('Warm morning sun','SUN',(-7,-8,12),(0,0,0),1.93,(1,.95,.87))
    sun.angle = math.radians(21)
    fill = light('Cloud bounce','AREA',(4,-7,10),(0,0,1.5),730,(.72,.88,1))
    fill.shape,fill.size = 'DISK',8.0
    if studio:
        rim = light('Studio rim','AREA',(1,6,8),(0,0,1.5),560,(.92,.96,1))
        rim.shape,rim.size = 'DISK',6.0


def camera(stage, target, offset, lens=52):
    data = bpy.data.cameras.new(stage.id('camera'))
    obj = bpy.data.objects.new(stage.id('camera'),data)
    stage.collection.objects.link(obj)
    obj.location = Vector(target)+Vector(offset)
    obj.rotation_euler = (-Vector(offset)).to_track_quat('-Z','Y').to_euler()
    data.lens, data.clip_end = lens, 200
    stage.scene.camera = obj


def showroom(stage):
    stage.mesh('cream-sweep',[(-100,-100,0),(100,-100,0),(100,100,0),(-100,100,0)],[(0,1,2,3)],'#F7E1BD')


def station_shot(stage):
    landscape(stage,True)
    house,door = station(stage)
    bpy.context.view_layer.update()
    root,joints = truck(stage,house.matrix_world @ Vector((0,.09,.315)),3,True)
    bell_root,swing = bell(stage,(3.32,-.11,0))
    swing.scale = (1.24,)*3
    animal(stage,'dog',(1.67,-1.88,.083),1.02,-12,True)
    hydrant(stage,(-5.46,-.28,0),.84)
    light = bpy.data.lights.new(stage.id('Garage ceiling bounce'),'AREA')
    light.energy, light.color, light.shape, light.size = 43, (1,.86,.67), 'DISK', 1.9
    panel = bpy.data.objects.new(stage.id('Garage ceiling bounce'),light)
    stage.collection.objects.link(panel)
    panel.parent, panel.location = house, (0,-1.34,3.40)
    panel.rotation_euler.x = math.radians(25)
    bounce = light.copy()
    bounce.energy, bounce.size = 49, 1.55
    room = bpy.data.objects.new(stage.id('Soft amber garage fill'),bounce)
    stage.collection.objects.link(room)
    room.parent,room.location = house,(-1.39,.52,2.72)
    room.rotation_euler = Vector((1,.16,-.39)).to_track_quat('-Z','Y').to_euler()
    return root,joints


def build(shot, transform, primary):
    scene = bpy.data.scenes.new(shot.capitalize())
    bpy.context.window.scene = scene
    stage = Set(scene,'' if primary else shot+' / ')
    trucks = []
    if shot=='station':
        trucks.append(station_shot(stage)[0])
        camera(stage,(-.45,.35,2.19),(1.25,-16.55,6.18),52)
    elif shot in ('spray','ladder','rainbow'):
        camera(stage,STAGE_TARGET,STAGE_OFFSET,52)
        scene.render.resolution_x,scene.render.resolution_y = 1024,768
        trucks.append(rescue(stage,shot)[0])
    elif shot=='lineup':
        showroom(stage)
        trucks.append(truck(stage,(-2.47,1.05,0),-36)[0])
        trucks.append(truck(stage,(2.47,1.06,0),142,name='fire_truck_rear')[0])
        for index in range(1,6):
            flame(stage,index,((index-3)*1.90,-2.32,0),1.04,False,(-6,8,-4,6,-7)[index-1])
        camera(stage,(0,-.41,1.35),(.15,-13.4,6.38),50)
    elif shot=='island':
        trucks.append(truck(stage,(-.34,.10,0),-37)[0])
        hydrant(stage,(1.59,-.63,0),.68)
        camera(stage,(.04,.07,.88),(1.0,-7.49,7.49),52)
    lighting(stage,shot in ('island','lineup'),transform)
    return stage,trucks


def triangle_count(objects):
    graph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in objects:
        if obj.type=='MESH':
            evaluated = obj.evaluated_get(graph)
            mesh = evaluated.to_mesh()
            mesh.calc_loop_triangles()
            total += len(mesh.loop_triangles)
            evaluated.to_mesh_clear()
    return total


def check_framing(scene, names):
    scene.render.resolution_x,scene.render.resolution_y = 1024,768
    graph = bpy.context.evaluated_depsgraph_get()
    for name in names:
        points = []
        root = scene.objects[name]
        for obj in root.children_recursive:
            if obj.type!='MESH' or obj.matrix_world.to_scale().length<.005:
                continue
            evaluated = obj.evaluated_get(graph)
            for vertex in evaluated.data.vertices:
                uv = world_to_camera_view(scene,scene.camera,evaluated.matrix_world @ vertex.co)
                points.append((uv.x*1024,(1-uv.y)*768))
        left,right = min(x for x,y in points),max(x for x,y in points)
        top,bottom = min(y for x,y in points),max(y for x,y in points)
        print(f'FRAMING {name}: {right-left:.1f} x {bottom-top:.1f} design px, y {top:.1f}–{bottom:.1f}',flush=True)
        assert min(right-left,bottom-top)>=110 and top>=60 and bottom<=700,name


def check_joints(stage, root):
    def get(name):
        obj = stage.scene.objects.get(stage.id(name))
        assert obj is not None, name
        return obj

    assert root is get('fire_truck')
    chains = (('ladder_base','ladder_1','ladder_2','ladder_3','basket'),
              ('hose_base','nozzle','nozzle_tip'))
    for part in TRUCK_JOINTS:
        assert get('fire_truck.'+part).type=='EMPTY'
    for chain in chains:
        parent = root
        for part in chain:
            joint = get('fire_truck.'+part)
            assert joint.parent is parent, joint.name
            parent = joint


def render(scene, location, quality, square=False, tile=False, write=True):
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = 32 if quality=='final' and not tile else 16
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = .037 if quality=='final' else .08
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.render.threads_mode,scene.render.threads = 'FIXED',8
    if tile:
        width,height = 384,288
    elif square:
        width = height = 1024 if quality=='final' else 384
    else:
        width,height = (2048,1536) if quality=='final' else (512,384)
    scene.render.resolution_x,scene.render.resolution_y = width,height
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = square
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGBA' if square else 'RGB'
    scene.render.image_settings.compression = 35
    scene.render.filepath = str(location)
    if not write:
        return
    started = time.perf_counter()
    bpy.ops.render.render(write_still=True,scene=scene.name)
    print(f'RENDER {Path(location).stem}: {time.perf_counter()-started:.1f}s',flush=True)


def pose_check(out, quality, transform):
    import numpy as np

    cases = ('0 - Parked','1 - Lift','2 - Extend','3 - Hose and blink','4 - Bell and shutter','5 - Character poses')
    sheet = np.ones((288*2,384*3,4),dtype=np.float32)
    held = []
    for index,title in enumerate(cases):
        scene = bpy.data.scenes.new('Rig check '+title)
        bpy.context.window.scene = scene
        stage = Set(scene,f'joint {index} / ')
        lighting(stage,True,transform)
        showroom(stage)
        if index <= 3:
            root,joints = truck(stage,(0,0,0),-28)
            check_joints(stage,root)
            if index==1 or index==2:
                joints['ladder_base'].rotation_euler.z = math.radians(42 if index==1 else -40)
                elevation = math.radians(32 if index==1 else 49)
                joints['ladder_1'].rotation_euler.x = elevation
                joints['ladder_2'].location.y += .78 if index==1 else 1.52
                joints['ladder_3'].location.y += .35 if index==1 else 1.52
                joints['basket'].rotation_euler.x = -elevation
                bpy.context.view_layer.update()
                assert abs(joints['basket'].matrix_world.to_euler().x)<.005
            if index==3:
                for axle in WHEELS:
                    joint = joints[axle]
                    joint.rotation_euler.x = math.radians(270)
                    stage.oval('temporary axle travel witness',(0,-.32,0),(.29,.058,.058),'ice',joint,seg=(10,6))
                for side,name in ((-1,'light_L'),(1,'light_R')):
                    joints[name].rotation_euler.z = side*math.radians(170)
                set_eyes(joints,True)
                aim_hose(stage,root,joints,(1.82,-.51,1.19),(.6,-1,.72))
                marker = world_pos(joints['nozzle_tip'])
                stage.oval('nozzle marker witness',marker,(.092,.092,.092),'sky')
            camera(stage,(.76,.38,3.28) if index==2 else ((0,.68,2.47) if index==1 else (.05,.08,1.30)),
                   (1.20,-14.0,5.65) if index==2 else ((1.15,-11.35,4.40) if index==1 else (1.15,-7.0,3.03)),46)
        elif index==4:
            root,door = station(stage)
            bell_root,swing = bell(stage,(2.45,-.25,0))
            assert door.name.startswith(stage.id('station.door')) and swing.parent is bell_root
            door.rotation_euler.x = 2.95
            swing.rotation_euler.y = .37
            camera(stage,(.05,.10,2.37),(.72,-12.7,4.87),44)
        else:
            for index_flame in range(1,6):
                root = flame(stage,index_flame,((index_flame-3)*1.17,-1.35,0),.82,index_flame==5)
                body = next(part for part in root.children if '.body' in part.name)
                body.scale = (1.0,.98,.76+.10*index_flame)
                for part in body.children:
                    part.rotation_euler.y = .26 if '.arms' in part.name else -.09
            cat = animal(stage,'cat',(-1.41,.54,0),.79,15)
            shiba = animal(stage,'dog',(1.36,.50,0),.80,-14,True)
            for rig,side in ((cat,1),(shiba,-1)):
                rig['head'].rotation_euler.y = .26*side
                rig['tail'].rotation_euler.x = -.31*side
            arc = rainbow(stage)
            arc.location = (0,2.47,.06)
            arc.scale = (.33,.33,.34)
            camera(stage,(0,0,1.32),(.25,-8.85,4.18),45)
        location = out / f'joint-tile-{index}.png'
        render(scene,location,quality,tile=True)
        image = bpy.data.images.load(str(location),check_existing=False)
        pixels = np.empty(288*384*4,dtype=np.float32)
        image.pixels.foreach_get(pixels)
        row,col = 1-index//3,index%3
        sheet[row*288:(row+1)*288,col*384:(col+1)*384] = pixels.reshape((288,384,4))
        held.append((location,image))
    image = bpy.data.images.new('Joint ranges',1152,576,alpha=True)
    image.pixels.foreach_set(sheet.ravel())
    image.filepath_raw = str(out/'joints.png')
    image.file_format = 'PNG'
    image.save()
    for location,loaded in held:
        bpy.data.images.remove(loaded)
        location.unlink()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',required=True,type=Path)
    parser.add_argument('--shot',required=True,choices=(*SHOTS,'all'))
    parser.add_argument('--quality',required=True,choices=('draft','final'))
    parser.add_argument('--transform',choices=('AgX','Standard'),default='Standard',help='Draft color comparison')
    parser.add_argument('--scene-only',action='store_true',help='Build the blend without regenerating stills')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:])
    args.out = args.out.resolve()
    args.out.mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    origin = bpy.context.scene
    shots = ('spray','station','ladder','rainbow','lineup','island') if args.shot=='all' else (args.shot,)
    scenes = {}
    for shot in shots:
        if shot=='joints':
            continue
        stage,trucks = build(shot,args.transform,args.shot!='all' or shot=='spray')
        scenes[shot] = stage.scene
        for root in trucks:
            count = triangle_count(descendants(root))
            print(f'TRIANGLES {root.name}: {count:,}',flush=True)
            assert count<=20000,(root.name,count)
        check_joints(stage,trucks[0])
        if shot=='spray':
            interactive = ['fire_truck','cat','shiba','rescue-house','tree','hydrant']
            interactive.extend(f'flame_{num}' for num in range(1,6))
            for index in range(1,6):
                flame_name = f'flame_{index}'
                flame_root,body,face,arms = (stage.scene.objects[flame_name+suffix] for suffix in ('','.body','.face','.arms'))
                assert body.parent is flame_root and face.parent is body and arms.parent is body
            total = 0
            for name in interactive:
                root = stage.scene.objects[name]
                family = descendants(root)
                if name in ('rescue-house','tree'):
                    for obj in family:
                        if obj.type=='MESH':
                            modifier = obj.modifiers.new('Stage triangle budget','DECIMATE')
                            modifier.ratio = .40
                if name.startswith('flame_') or name in ('cat','shiba'):
                    for obj in family:
                        if obj.type=='MESH' and len(obj.data.polygons)>120 and not obj.modifiers:
                            modifier = obj.modifiers.new('Character triangle budget','DECIMATE')
                            modifier.ratio = .62
                count = triangle_count(family)
                print(f'TRIANGLES {name} in play: {count:,}',flush=True)
                total += count
            print(f'TRIANGLES rescue interactive set: {total:,}',flush=True)
            assert total<=90000,total
            check_framing(stage.scene,('fire_truck','cat','shiba',*(f'flame_{num}' for num in range(1,6))))
        elif shot=='station':
            for name in ('station.door','bell','bell.swing','shiba'):
                assert stage.id(name) in stage.scene.objects,name
        elif shot=='rainbow':
            assert stage.id('rainbow') in stage.scene.objects
        render(stage.scene,args.out/f'{shot}.png',args.quality,square=shot=='island',write=not args.scene_only)
    if scenes:
        bpy.data.scenes.remove(origin)
        bpy.context.window.scene = scenes.get('spray',next(iter(scenes.values())))
        for screen in bpy.data.screens:
            for area in screen.areas:
                if area.type=='VIEW_3D':
                    area.spaces.active.region_3d.view_perspective = 'CAMERA'
        bpy.context.preferences.filepaths.save_version = 0
        bpy.ops.wm.save_as_mainfile(filepath=str(args.out/'scene.blend'))
    if args.shot in ('all','joints') and not args.scene_only:
        pose_check(args.out,args.quality,args.transform)


if __name__=='__main__':
    main()
