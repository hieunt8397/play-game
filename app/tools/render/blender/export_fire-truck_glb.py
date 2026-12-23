"""Build runtime actors for fire-truck using the same models as the stills."""
import argparse
import json
import math
import shutil
from pathlib import Path
import sys

import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Vector


sys.path.insert(0,str(Path(__file__).resolve().parent))
from build_fire_truck import (CAT_BRANCH, CAT_FUR, FLAME_SLOT_SCALES, PIG_FUR, STAGE_OFFSET, STAGE_TARGET, Set,
                              animal, bell, camera, cloud, color, descendants, flame, flower,
                              hydrant, landscape, lighting, miniature, on_plane, principled,
                              rainbow, render, rescue_flame_slots, rescue_scenery, set_eyes,
                              set_ladder, smooth_paw, station, stroke, tree, truck)

APP = Path(__file__).resolve().parents[3]


def named(stage, root, suffix, point, parts):
    node = stage.empty(root.name + '.' + suffix, point, root)
    bpy.context.view_layer.update()
    for part in parts:
        transform = part.matrix_world.copy()
        part.parent = node
        part.matrix_world = transform
    return node


def animal_actor(stage, kind, name):
    rig = animal(stage, kind, (0,0,0),1,0,kind=='dog',name=name)
    root, body, head = (rig[key] for key in ('root', 'body', 'head'))
    body.name, head.name = name + '.body', name + '.head'
    tail = rig['tail']
    tail.name = name+'.tail'
    bpy.context.view_layer.update()
    meshes = list(descendants(root))
    markers = [root,body,head,tail]
    for side, letter in ((-1,'L'),(1,'R')):
        paw = smooth_paw(stage,rig,side,{'dog':'#FF9A3C','cat':CAT_FUR,'pig':PIG_FUR}[kind],
                         (side*.37,-.25,.31))
        markers.append(named(stage,root,'arm_'+letter,(side*.23,-.12,.53),[paw]))
        parts = [obj for obj in meshes if obj.type=='MESH' and any(
                 part+letter in obj.name for part in ('-leg','-legF','-legB','-paw','-hind'))]
        markers.append(named(stage,root,'leg_'+letter,(side*.20,0,.32),parts))
    for node in markers[4:]:
        node.parent = body
    if name == 'shiba':
        helmet = stage.empty('shiba.helmet',parent=head)
        for obj in meshes:
            if obj.name.startswith('helmet-'):
                obj.parent = helmet
        markers.append(helmet)
    eyes = stage.empty(name+'.eyes',parent=head)
    for _, obj in rig['eyes']:
        obj.parent = eyes
    lids = stage.empty(name + '.lids', parent=head)
    for side in (-1, 1):
        stroke(stage,'closed-eye',(side*.244,-.532,.462),.09,.032,.024,'ink',lids,True)
    return root, [*markers, eyes, lids]


DOOR_ROLL = (0,.52,.47)


def door_actor(stage):
    root = stage.empty('door')
    drum = stage.empty('station.door',(0,-1.35,3.97),root)
    nodes = []
    for index in range(16):
        rise = .36+index*.225
        width = 2*math.sqrt(1.58**2-max(0,rise-2.37)**2)
        slat = stage.empty(f'station.door.slat_{index:02}',(0,-.20,rise-3.97),drum)
        stage.box('vanilla-roll-slat',(0,0,0),(width,.13,.238), '#E5BB91' if index else 'cream',slat,.05)
        nodes.append(slat)
    stage.disk('roll-housing',DOOR_ROLL,.21,3.18,'#E6BF94',drum,(0,90,0),seg=32)
    return root,[root,drum,*nodes]


def car_actor(stage, paint):
    root = stage.empty('car')
    wheels = []
    stage.box('rounded-car-body',(0,0,.54),(1.42,2.3,.72),paint,root,.31,seg=6)
    stage.box('rounded-car-roof',(0,.14,1.02),(1.23,1.34,.67),paint,root,.28,seg=6)
    stage.box('car-windscreen',(0,-.51,1.05),(1.08,.12,.43),'window',root,.185,seg=5)
    stage.box('car-cream-bumper',(0,-1.06,.40),(1.24,.22,.19),'cream',root,.09)
    stroke(stage,'car-smile',(0,-1.14,.62),.14,.074,.024,'ink',root)
    for side in (-1,1):
        stage.oval('car-eye',(side*.247,-.579,1.059),(.090,.041,.113),'ink',root,seg=(18,12))
        stage.oval('car-glint',(side*.247-.022,-.614,1.099),(.024,.010,.027),'white',root,seg=(12,8))
        stage.oval('car-rouge',(side*.415,-1.065,.64),(.103,.051,.061),'blush',root,seg=(18,10))
        for direction in (-1,1):
            suffix = ('F' if direction < 0 else 'R') + ('L' if side < 0 else 'R')
            wheel = stage.empty('car.wheel_'+suffix,(side*.648,direction*.717,.302),root)
            wheels.append(wheel)
            stage.disk('car-tyre',(side*.070,0,0),.302,.22,'tyre',wheel,(0,90,0),seg=48)
            stage.disk('car-hub',(side*.188,0,0),.166,.065,'cream',wheel,(0,90,0),seg=20)
    return root, [root,*wheels]


def actors(stage, model):
    if model == 'truck':
        root, joints = truck(stage,(0,0,0),0)
        joints['lids'].scale = (1,)*3
        return root,[root,*joints.values()]
    if model in ('shiba','cat','neighbour'):
        return animal_actor(stage, {'shiba':'dog','cat':'cat','neighbour':'pig'}[model],model)
    if model.startswith('flame'):
        index = int(model[-1])
        root = flame(stage,index,(0,0,0))
        body = next(obj for obj in root.children if obj.name.endswith('.body'))
        alternate = flame(stage,index,(0,0,0),sneeze=True)
        alternate_face = next(obj for obj in descendants(alternate) if obj.name.startswith(f'{model}.face'))
        alternate_face.parent = body
        alternate_face.name = f'{model}.sneeze'
        alternate_face.location.y = .47
        for obj in reversed(list(descendants(alternate))):
            bpy.data.objects.remove(obj,do_unlink=True)
        return root,[obj for obj in descendants(root) if obj.type=='EMPTY']
    if model == 'bell':
        root, swing = bell(stage,(0,0,0))
        return root,[root,swing]
    if model == 'door':
        return door_actor(stage)
    return car_actor(stage,{'car':'mint','car-lilac':'lilac','car-yellow':'yellow'}[model])


MODELS = ('truck','shiba','cat',*(f'flame_{index}' for index in range(1,6)),
          'bell','door','car','car-lilac','car-yellow','neighbour')


def paint_material():
    material = color('#FFFFFF')
    material = material.copy()
    material.name = 'Toy vinyl, painted'
    attribute = material.node_tree.nodes.new('ShaderNodeVertexColor')
    attribute.layer_name = 'AO'
    material.node_tree.links.new(attribute.outputs['Color'],principled(material).inputs['Base Color'])
    return material


def collect_geometry(root, nodes, stage):
    bpy.context.view_layer.update()
    graph = bpy.context.evaluated_depsgraph_get()
    groups = {node: ([],[],[],[]) for node in nodes}
    objects = list(descendants(root))
    for obj in objects:
        if obj.type != 'MESH':
            continue
        joint = obj.parent
        while joint not in groups:
            joint = joint.parent
        evaluated = obj.evaluated_get(graph)
        mesh = evaluated.to_mesh()
        transform = joint.matrix_world.inverted() @ evaluated.matrix_world
        normal_transform = transform.to_3x3().inverted_safe().transposed()
        vertices, polygons, colours, normals = groups[joint]
        start = len(vertices)
        attribute = mesh.color_attributes.get('FlamePalette') or next(iter(mesh.color_attributes),None)
        material = mesh.materials[0]
        tint = principled(material).inputs['Base Color'].default_value if material else (1,1,1,1)
        for index, vertex in enumerate(mesh.vertices):
            pos = transform @ vertex.co
            normal = (normal_transform @ vertex.normal).normalized()
            pigment = attribute.data[index].color if attribute and attribute.domain=='POINT' else tint
            occlusion = .975+.025*normal.z if root.name in ('cat','neighbour') else .92+.08*normal.z
            vertices.append(pos)
            normals.append(normal)
            colours.append(tuple(value*occlusion for value in pigment[:3])+(1,))
        polygons.extend(tuple(start+index for index in polygon.vertices) for polygon in mesh.polygons)
        evaluated.to_mesh_clear()
    for obj in reversed(objects):
        if obj not in groups:
            bpy.data.objects.remove(obj,do_unlink=True)
    material = paint_material()
    triangles, calls = 0, 0
    for node, (vertices, polygons, colours, normals) in groups.items():
        node['name'] = node.name
        if not polygons:
            continue
        data = bpy.data.meshes.new(node.name+'.geometry')
        data.from_pydata(vertices,[],polygons)
        data.update()
        for polygon in data.polygons:
            polygon.use_smooth = True
        data.normals_split_custom_set_from_vertices(normals)
        data.materials.append(material)
        paint = data.color_attributes.new(name='AO',type='BYTE_COLOR',domain='POINT')
        for cell, pigment in zip(paint.data,colours):
            cell.color = pigment
        geometry = bpy.data.objects.new(node.name+'.paint',data)
        stage.collection.objects.link(geometry)
        geometry.parent = node
        triangles += sum(len(polygon)-2 for polygon in polygons)
        calls += 1
    return triangles,calls


def reset_scene():
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj,do_unlink=True)
    return Set(bpy.context.scene,'')


def export_model(model, path):
    stage = reset_scene()
    root,nodes = actors(stage,model)
    if model in ('cat','shiba','neighbour'):
        for obj in descendants(root):
            if obj.type=='MESH' and len(obj.data.polygons)>160:
                obj.modifiers.new('Runtime chibi budget','DECIMATE').ratio = .65
    triangles,calls = collect_geometry(root,nodes,stage)
    for obj in (root,*descendants(root)):
        obj.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,
        export_yup=True,export_animations=False,export_image_format='WEBP',export_vertex_color='NAME',
        export_vertex_color_name='AO',export_all_vertex_colors=False,export_cameras=False,
        export_lights=False,export_extras=True,export_meshopt_compression_enable=True,
        export_meshopt_extension='EXT_meshopt_compression')
    print(f'ACTOR {model} bytes={path.stat().st_size} triangles={triangles} draws={calls}',flush=True)


PLATES = ('station-back','station-front','rescue','drive-sky','drive-town','drive-road','rainbow')
SPRITES = ('truck-asleep','truck-awake','truck-ladder-1','truck-ladder-2','truck-ladder-3',
           'shiba-idle','shiba-cheer','cat',*(f'flame_{i}' for i in range(1,6)),
           'flame-sneezing','bell','neighbour','car','drop','puff')


def frame(stage):
    camera(stage,STAGE_TARGET,STAGE_OFFSET,52)
    stage.scene.render.resolution_x,stage.scene.render.resolution_y = 1024,768
    return stage.scene.camera


def projection(stage, point):
    coord = world_to_camera_view(stage.scene,stage.scene.camera,Vector(point))
    return round(1024*coord.x,2),round(768*(1-coord.y),2)


def placed(point, yaw=0, scale=1):
    return dict(zip(('x','y','z','yaw','scale'),[round(value,6) for value in (*point,math.radians(yaw),scale)]))


def flame_bounds(stage, places):
    envelopes = [[float('inf'),float('inf'),-float('inf'),-float('inf')] for _ in range(8)]
    for index in range(1,6):
        root = flame(stage,index,(0,0,0))
        family = list(descendants(root))
        bpy.context.view_layer.update()
        points = [obj.matrix_world @ vertex.co for obj in family if obj.type=='MESH' for vertex in obj.data.vertices]
        for slot,envelope in enumerate(envelopes):
            place = places[f'flame-{slot}']
            at = Vector((place['x'],place['y'],place['z']))
            pixels = [projection(stage,at+point*place['scale']) for point in points]
            xs,ys = zip(*pixels)
            bounds = min(xs),min(ys),max(xs),max(ys)
            assert min(bounds[2]-bounds[0],bounds[3]-bounds[1])>=110, (slot,index,bounds)
            envelope[:] = [min(envelope[0],bounds[0]),min(envelope[1],bounds[1]),
                           max(envelope[2],bounds[2]),max(envelope[3],bounds[3])]
        for obj in reversed(family):
            bpy.data.objects.remove(obj,do_unlink=True)
    for slot, (left,top,right,bottom) in enumerate(envelopes):
        assert 0<left<right<1024 and 60<=top<bottom<=700, (slot,envelopes[slot])
        assert top>=130 or (left>=130 and right<=894), (slot,envelopes[slot])
        for other,(x0,y0,x1,y1) in enumerate(envelopes[:slot]):
            assert max(left,x0)>=min(right,x1) or max(top,y0)>=min(bottom,y1), (slot,other,envelopes[slot],envelopes[other])
        print(f'FLAME SLOT {slot}: envelope {left:.1f},{top:.1f}–{right:.1f},{bottom:.1f}',flush=True)
    return envelopes


def pose_positions(nodes):
    return {obj.name:(obj.location.copy(),obj.rotation_euler.copy()) for obj in nodes}


def pose_delta(nodes, rest):
    result = {}
    for obj in nodes:
        location,rotation = rest[obj.name]
        move = [round(value,6) for value in obj.location-location]
        rotate = {axis:round(after-before,6) for axis,after,before in zip('xyz',obj.rotation_euler,rotation)
                  if abs(after-before)>1e-6}
        if any(move) or rotate:
            result[obj.name] = {**({'move':move} if any(move) else {}),**({'rotate':rotate} if rotate else {})}
    return result


def write_stage(camera_path, layout_path):
    stage = reset_scene()
    cam = frame(stage)
    places = dict(
        truck_station=placed((-1.689,1.779,.315),3),truck_road=placed((-.62,-2.08,.083),70),
        truck_drive=placed((-.75,-1.84,.083),60),truck_rescue=placed((.52,-1.69,.083),-31),
        bell=placed((3.32,-.11,0)),door=placed((-1.70,1.69,0),-7),
        shiba_station=placed((1.67,-1.88,.083),-12,1.02),shiba_truck=placed((.88,-2.20,1.50),-18,.54),
        shiba_nozzle=placed((2.77,-2.59,.087),-24),shiba_cheer=placed((2.66,-2.68,.215),-13),
        cat_branch=placed(CAT_BRANCH,-9,1.31),cat_basket=placed((3.10,1.20,3.99),-48,.85),
        cat_ground=placed((4.58,-2.61,.087),13,.99),
        neighbour=placed((5.51,-.15,.087),-15,.99),car=placed((5.19,-2.42,.087),-58,.78),
        car_second=placed((-4.95,-2.52,.087),52,.74),car_third=placed((6.15,-2.63,.087),-57,.73))
    drive = places['truck_drive']
    driver,drive_joints = truck(stage,(drive['x'],drive['y'],drive['z']),math.degrees(drive['yaw']))
    bpy.context.view_layer.update()
    places['shiba_drive'] = placed(drive_joints['basket'].matrix_world @ Vector((0,.10,.105)),36,.46)
    for obj in reversed(list(descendants(driver))):
        bpy.data.objects.remove(obj,do_unlink=True)
    flame_points = rescue_flame_slots(stage)
    for index, point in enumerate(flame_points):
        places[f'flame-{index}'] = placed(point,0,FLAME_SLOT_SCALES[index])
    for key in tuple(places):
        if '_' in key:
            places[key.replace('_','-')] = places.pop(key)
    envelopes = flame_bounds(stage,places)

    root,joints = truck(stage,(.52,-1.69,.083),-31)
    nodes = list(joints.values())
    rest = pose_positions(nodes)
    poses = {'ladder-0': {obj.name:{'rotate':{'x':0,'z':0},'move':[0,0,0]}
                         for name,obj in joints.items() if name.startswith('ladder') or name=='basket'}}
    set_ladder(root,joints,(3.10,1.13,3.88))
    extended = pose_delta(nodes,rest)
    for index in (1,2,3):
        poses[f'ladder-{index}'] = json.loads(json.dumps(extended))
        for name in ('ladder_2','ladder_3'):
            key = f'fire_truck.{name}'
            poses[f'ladder-{index}'][key]['move'][1] *= max(0,(index-(1 if name.endswith('2') else 2))/(2 if name.endswith('2') else 1))
    poses['ladder-lowered'] = {
        **poses['ladder-0'], 'fire_truck.ladder_base':{'rotate':{'z':extended['fire_truck.ladder_base']['rotate']['z']}},
        'fire_truck.ladder_1':{'rotate':{'x':-.35}}, 'fire_truck.basket':{'rotate':{'x':.35}}}
    for joint in nodes:
        if joint.name not in poses['ladder-0']:
            continue
        joint.location,joint.rotation_euler = rest[joint.name]
        lowered = poses['ladder-lowered'][joint.name].get('rotate',{})
        for axis,value in lowered.items():
            joint.rotation_euler['xyz'.index(axis)] = value
    bpy.context.view_layer.update()
    basket = joints['basket'].matrix_world @ Vector((0,.07,.115))
    places['cat-lowered'] = placed(basket,-48,.85)
    bpy.context.view_layer.update()
    handle = Vector((2.23,-2.81,.91))
    hose_pos = root.matrix_world.inverted() @ handle - rest['fire_truck.hose_base'][0]
    poses['hose-stowed'] = {'fire_truck.hose_base':{'move':[0,0,0],'rotate':{'z':0}},
                          'fire_truck.nozzle':{'rotate':{'x':0}}}
    for label, direction in [(f'flame-{i}', point+Vector((0,0,.91))-handle)
                             for i,point in enumerate(flame_points)]+[('sky',Vector((.45,.34,1)))]:
        direction.normalize()
        poses[f'hose-{label}'] = {'fire_truck.hose_base':{'move':list(hose_pos),
                                'rotate':{'z':math.atan2(-direction.x,direction.y)-root.rotation_euler.z}},
                                'fire_truck.nozzle':{'rotate':{'x':math.asin(direction.z)}}}
    poses.update({'lids-open':{'fire_truck.eyes':{'move':[0,0,0]},'fire_truck.lids':{'move':[0,.23,0]}},
                  'lids-closed':{'fire_truck.eyes':{'move':[0,.27,0]},'fire_truck.lids':{'move':[0,0,0]}},
                  'shiba-cheering':{'shiba.arm_L':{'rotate':{'y':1.9}},'shiba.arm_R':{'rotate':{'y':-1.9}},
                                    'shiba.head':{'rotate':{'x':-.15}}},
                  'shiba-holding-nozzle':{'shiba.arm_L':{'rotate':{'x':-.91,'y':.37}},
                                           'shiba.head':{'rotate':{'y':-.08}}},
                  'shiba-shake-off':{'shiba.body':{'rotate':{'y':.21}},'shiba.head':{'rotate':{'y':-.39}},
                                     'shiba.tail':{'rotate':{'z':.52}}},
                  'cat-waving':{'cat.arm_L':{'rotate':{'y':2.1}},'cat.head':{'rotate':{'y':.16}}}})
    for index in range(1,6):
        for state,offset in (('smile',0),('sneeze',.47)):
            prefix = f'flame_{index}'
            poses[f'flame-{index}-{state}'] = {f'{prefix}.face':{'move':[0,offset,0]},
                                               f'{prefix}.sneeze':{'move':[0,-offset,0]}}
    door,door_nodes = door_actor(stage)
    poses['door-closed'] = {'station.door':{'rotate':{'x':0}}}
    poses['door-open'] = {'station.door':{'rotate':{'x':0}}}
    for slat in door_nodes[2:]:
        index = int(slat.name[-2:])
        angle = index*math.tau/16
        poses['door-closed'][slat.name] = {'move':[0,0,0],'rotate':{'x':0}}
        poses['door-open'][slat.name] = {'move':[0,DOOR_ROLL[1]-slat.location.y+.19*math.cos(angle),
                                              DOOR_ROLL[2]+.19*math.sin(angle)-slat.location.z],
                                        'rotate':{'x':angle}}
    lighting(stage,False,'Standard')
    bpy.context.view_layer.update()
    sun = stage.scene.objects['Warm morning sun']
    fov = math.degrees(2*math.atan(cam.data.sensor_width/(2*cam.data.lens)))
    camera_path.parent.mkdir(parents=True,exist_ok=True)
    camera_path.write_text(json.dumps(dict(stage=[1024,768],render=[2048,1536],camera=dict(
        location=list(cam.location),rotation_euler_xyz=list(cam.rotation_euler),target=STAGE_TARGET,
        lens_mm=cam.data.lens,sensor_width_mm=cam.data.sensor_width,sensor_fit='HORIZONTAL',hfov_deg=fov,
        vfov_deg=math.degrees(2*math.atan(math.tan(math.radians(fov)/2)*.75)),clip=[cam.data.clip_start,cam.data.clip_end]),
        sun=dict(rotation_euler_xyz=list(sun.rotation_euler),direction_to_sun=list(sun.rotation_euler.to_matrix() @ Vector((0,0,1))),
                 energy=sun.data.energy,color=list(sun.data.color),angle=sun.data.angle),
        places=places,poses=poses,stageOptions=dict(exposure=.96,environment=.32,skyFill='#FFF4E9',groundFill='#E2C09C',
                                                   shadow=dict(center=[0,-1,0],radius=11,softness=12,opacity=.22))),indent=2)+'\n')
    places['ladder'] = placed((.85,-.68,2.20),-31)
    first = ('truck-station','bell','door','shiba-station','cat-branch','neighbour','car','ladder',
             *(f'flame-{index}' for index in range(8)))
    centers = {'truck-station':1.2,'bell':1.88,'door':1.84,'shiba-station':1,'cat-branch':.75,
               'neighbour':.78,'car':.56}
    anchor_sizes = {'bell':(120,238),'truck-station':(152,199),'door':(220,253),'shiba-station':(115,161),
                    'cat-branch':(120,174),'neighbour':(120,145),'car':(157,113),'ladder':(137,112)}
    anchors,hits = {},{}
    for key in first:
        place = places[key]
        x,y = projection(stage,(place['x'],place['y'],place['z']+centers.get(key,.90 if key!='ladder' else .08)))
        name = {'truck-station':'truck','shiba-station':'shiba','cat-branch':'cat'}.get(key,key)
        anchors[name] = {'x':x,'y':y}
        width,height = anchor_sizes.get(key,(112,112))
        xx,yy = max(width/2,min(1024-width/2,x)),max(height/2,min(768-height/2,y))
        if key.startswith('flame-'):
            left,top,right,bottom = envelopes[int(key[-1])]
            left,top,right,bottom = left-.36,top-.36,right+.36,bottom+.36
        else:
            left,top,right,bottom = xx-width/2,yy-height/2,xx+width/2,yy+height/2
        hits[name] = [dict(x=px,y=py) for px,py in ((left,top),(right,top),(right,bottom),(left,bottom))]
    layout_path.parent.mkdir(parents=True,exist_ok=True)
    layout_path.write_text(json.dumps(dict(v=1,screenId='fire-truck', renderScale=1,design={'width':1024,'height':768},
                                           anchors=anchors,hits=hits,slots={},paths={}),indent=2)+'\n')


def keep_station_front(root):
    names = ('station-front','garage-arch-trim','roof-','frieze','firehouse-emblem','flame-pictogram','sculpted-flame',
             'station-porthole','arch-foot','station-kickplate','entry-lamp','side-wall')
    front = set(obj for obj in descendants(root) if obj.name.startswith(names))
    for obj in list(front):
        front.update(descendants(obj))
    return front


def plate(stage, name):
    frame(stage)
    lighting(stage,False,'Standard')
    if name.startswith('station-'):
        home,door = station(stage)
        front = keep_station_front(home)
        if name=='station-front':
            for obj in descendants(home):
                if obj.type=='MESH' and obj not in front:
                    obj.hide_render = True
        else:
            landscape(stage,True)
            hydrant(stage,(-5.46,-.28,0),.84)
            for obj in descendants(door):
                obj.hide_render = True
            for obj in front:
                if obj.type=='MESH':
                    obj.visible_camera = False
            data = bpy.data.lights.new('Warm cream bay','AREA')
            data.energy,data.color,data.shape,data.size = 52,(1,.86,.67),'DISK',1.9
            panel = bpy.data.objects.new('Warm cream bay',data)
            stage.collection.objects.link(panel)
            panel.parent,panel.location = home,(0,-.71,3.48)
    elif name in ('rescue','rainbow'):
        rescue_scenery(stage)
        if name=='rainbow':
            holdout = bpy.data.materials.new('Rescue silhouette holdout')
            holdout.use_nodes = True
            nodes = holdout.node_tree.nodes
            holdout.node_tree.links.new(nodes.new('ShaderNodeHoldout').outputs[0],nodes['Material Output'].inputs['Surface'])
            for obj in stage.scene.objects:
                if obj.type=='MESH':
                    obj.data.materials.clear()
                    obj.data.materials.append(holdout)
            rainbow(stage)
    elif name=='drive-sky':
        for x,z,scale in ((-11,5.2,1.65),(-4.1,5.0,1.3),(3,5.32,1.45),(11,5.06,1.40)):
            cloud(stage,x,21,z,scale)
        for x,z,xsize in ((-17,2.3,12),(-5,3.3,13),(10,2.6,14),(22,3.3,14)):
            stage.oval('distant-hill',(x,22,-1.18),(xsize,8,z),'#A7DEAE',seg=(36,20))
        stage.box('green-underlay',(0,8,-.07),(100,45,.1),'grass',bevel=.04)
    elif name=='drive-town':
        for x, y, scale, wall, roof in ((-5.1,2.7,.94,'#FFD7A7','#FDA599'),(-1.03,4.1,.87,'#FFCA9E','#7DBFC8'),
                                       (-3.20,7.80,.96,'#FFE8BC','#9DAEE2'),
                                       (3.3,3.4,1.04,'#F5D4D3','#A696D8'),(6.05,4.8,.7,'#FFE4A6','#EF9A92')):
            miniature(stage,x,y,scale,wall,roof)
        tree(stage,(.80,3.21,0),.68,name='drive-tree')
        tree(stage,(4.91,6.50,0),.80,name='drive-back-tree')
        for x,y,scale in ((-6.20,1.64,.67),(-3.7,2.16,.87),(1.60,2.01,.86),(5.75,2.90,.64),(6.75,2.15,.55)):
            for dx,dy,level in ((-.32,.10,.30),(.08,.16,.40),(.35,-.06,.23)):
                stage.oval('drive-round-hedge',(x+dx*scale,y+dy,level*scale),(.48*scale,.34*scale,.41*scale),
                           'leaf' if dx<0 else 'deep',seg=(22,14))
        for x,y in ((-5.90,1.32),(-3.31,1.11),(-.77,2.32),(2.04,1.07),(4.64,1.50),(6.45,1.25)):
            for index,pigment in enumerate(('yellow','white','blush')):
                flower(stage,(x+index*.20,y+(index%2)*.16,0),.65+index*.09,pigment,name='drive-flower')
        for index in range(6):
            stage.box('drive-fence-picket',(-2.85+index*.33,2.44,.31),(.14,.14,.62),'cream',bevel=.068,seg=5)
        for z in (.22,.43):
            stage.box('drive-fence-rail',(-2.025,2.51,z),(1.84,.13,.09),'#F7DCAC',bevel=.043,seg=4)
        lamp = stage.empty('drive-lamp',(1.98,1.02,0))
        stage.disk('drive-lamp-foot',(0,0,.08),.23,.16,'teal',lamp)
        stage.bar('drive-lamp-post',(0,0,.15),(0,0,2.33),.079,'teal',lamp)
        stage.oval('drive-lamp-globe',(0,0,2.43),(.24,.23,.29),'#FFF1B3',lamp)
        stage.disk('drive-lamp-cap',(0,0,2.64),.25,.105,'teal',lamp)
        hydrant(stage,(4.94,1.10,0),.60)
    elif name=='drive-road':
        stage.box('road-verge',(0,-4.1,-.05),(100,10,.1),'grass',bevel=.045)
        stage.box('pale-curb',(0,-2.34,.005),(100,4.58,.12),'cream',bevel=.058,seg=5)
        stage.box('peach-street',(0,-2.54,.035),(100,4,.096),'#F3C9A0',bevel=.047,seg=5)
        bpy.context.view_layer.update()
        mark_width = on_plane(stage.scene.camera,(1024,660),-3.92).x-on_plane(stage.scene.camera,(0,660),-3.92).x
        for index in range(8):
            stage.box('road-mark',(STAGE_TARGET[0]+mark_width*((index+.5)/8-.5),-3.92,.089),(.79,.117,.022),
                      '#FFF1CD',bevel=.011,seg=2)


def raster(stage,path,width,height,transparent):
    render(stage.scene,path,'draft',write=False)
    scene = stage.scene
    scene.render.resolution_x,scene.render.resolution_y = width,height
    scene.render.film_transparent = transparent
    scene.render.image_settings.color_mode = 'RGBA' if transparent else 'RGB'
    if width>=1024:
        scene.cycles.samples = 32
    bpy.ops.render.render(write_still=True)


def sprite(stage,name):
    if name.startswith('truck'):
        root,joints = truck(stage,(0,0,0),-31)
        set_eyes(joints,name=='truck-asleep')
        if 'ladder' in name:
            index = int(name[-1])
            set_ladder(root,joints,(2.58,2.82,3.797))
            for part,extension in (('ladder_2',max(0,(index-1)/2)),('ladder_3',max(0,index-2))):
                joints[part].location.y = .08+(joints[part].location.y-.08)*extension
    elif name.startswith('shiba'):
        rig = animal(stage,'dog',(0,0,0),1,-13,True)
        if name=='shiba-cheer':
            for side in (-1,1):
                smooth_paw(stage,rig,side,'#FF9A3C',(side*.49,-.28,1.04))
    elif name=='cat':
        animal(stage,'cat',(0,0,0),1,-9)
    elif name.startswith('flame'):
        flame(stage,5 if name=='flame-sneezing' else int(name[-1]),(0,0,0),sneeze=name=='flame-sneezing')
    elif name=='bell':
        bell(stage,(0,0,0))
    elif name=='car':
        root,_ = car_actor(stage,'mint')
        root.rotation_euler.z = math.radians(-31)
    elif name=='neighbour':
        animal(stage,'pig',(0,0,0),1,-15,name=name)
    elif name=='drop':
        stage.oval('blue-water-drop',(0,0,.34),(.24,.19,.34),'water',seg=(28,16))
        stage.oval('white-drop-shine',(-.07,-.16,.43),(.065,.033,.092),'white',seg=(18,10))
    else:
        for index,(xx,zz) in enumerate(((-.23,.18),(0,.28),(.23,.18))):
            stage.oval('little-mist-puff',(xx,0,zz),(.27,.19,.21+.03*(index==1)),'white',seg=(22,14))
    bpy.context.view_layer.update()
    vertices = [obj.matrix_world @ Vector(vertex) for obj in stage.scene.objects if obj.type=='MESH'
                for vertex in obj.bound_box if max(obj.scale)>.001]
    lo,hi = (Vector([function(point[index] for point in vertices) for index in range(3)]) for function in (min,max))
    focus = lo.lerp(hi,.5)
    camera(stage,focus,Vector((.051,-1,.376)).normalized()*max(hi-lo)*2.27,46)
    lighting(stage,True,'Standard')


def sprite_frame(name):
    for group in ('truck','shiba','flame'):
        if name.startswith(group+'-') or name.startswith(group+'_'):
            return group+'/'+name[len(group)+1:]+'/00'
    return name+'/idle/00'


def runtime_art(out, camera_path, layout_path, mode, reuse):
    write_stage(camera_path,layout_path)
    if mode=='metadata':
        return
    out.mkdir(parents=True,exist_ok=True)
    for name in PLATES:
        target = out/f'bg-{name}.png'
        if reuse and (reuse/target.name).is_file():
            shutil.copyfile(reuse/target.name,target)
            continue
        stage = reset_scene()
        plate(stage,name)
        raster(stage,target,1024,768,name in ('station-front','drive-town','drive-road','rainbow'))
    if mode=='plates':
        return
    (out/'frames').mkdir(exist_ok=True)
    for name in SPRITES:
        target = out/'frames'/f'{sprite_frame(name)}.png'
        target.parent.mkdir(parents=True,exist_ok=True)
        if reuse and (reuse/'frames'/f'{name}.png').is_file():
            shutil.copyfile(reuse/'frames'/f'{name}.png',target)
            continue
        stage = reset_scene()
        sprite(stage,name)
        raster(stage,target,384,384,True)


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--out',type=Path,default=APP/'public/assets/fire-truck')
    parser.add_argument('--model',choices=MODELS)
    parser.add_argument('--runtime',choices=('all','plates','metadata'))
    parser.add_argument('--reuse',type=Path,help='Use already rendered inputs from the same builder revision')
    parser.add_argument('--camera',type=Path,default=APP/'src/content/generated/fire-truck.camera.json')
    parser.add_argument('--layout',type=Path,default=APP/'src/content/generated/fire-truck.layout.json')
    args = parser.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    if args.runtime:
        runtime_art(args.out,args.camera,args.layout,args.runtime,args.reuse)
        return
    args.out.mkdir(parents=True,exist_ok=True)
    for model in (args.model,) if args.model else MODELS:
        export_model(model,args.out/f'{model}.glb')


if __name__ == '__main__':
    main()
