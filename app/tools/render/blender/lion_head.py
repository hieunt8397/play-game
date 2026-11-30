# Múa lân (spec-mua-lan, W1): the lion's head. Imported by export_lion_glb.py, never run.
#
# "lion dance head-2" by harrylanxi0417 (Sketchfab 12b1b6b5282a4410a0bdcbc31f6e30bf, CC BY 4.0), archived at
# assets/_dl/sketchfab-2026-11-30/lion-head-harry/head.glb. Moved from the approved prototype (scratchpad
# lion/head2/head_build.py): world transform, rig empties (HEAD, JAW, EAR_L/R, LID_L/R), satin / pearl / mirror
# materials, eyelid shells, particle fur on the brows, moustache, chin, ear rims and lashes (lion_rig.py turns it into
# alpha cards) and the pompoms (cores only: lion_rig.py grows shell fur on them). Rest pose: jaw shut, lids open.
# Parent's fix (2026-11-30): the ear and horn pompoms are bigger, so their flaps read on screen.
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

S = 0.03125
OFF = Vector((0.16, 4.0, 15.5))
T = Matrix.Translation((0, 0, 1.05)) @ Matrix.Scale(S, 4) @ Matrix.Translation(-OFF)

JAW_IDS = [23, 26, 29, 32, 35, 38, 41, 44, 47, 50, 74, 75, 76, 77, 83]
EAR_SETS = {'EAR_L': [11, 14], 'EAR_R': [17, 20]}
EYE_GROUPS = {'LID_L': [114, 116, 117, 118], 'LID_R': [122, 124, 125, 126]}
HORN = {102, 148, 151, 154, 157, 160}
EYE = {114, 115, 116, 117, 96, 99, 122, 123, 124, 125}
FABRIC_IMG = {'Image_0', 'Image_1'}
POMPOM_R = {'horn': 0.046, 'ear': 0.042}
LOWER_LIP = 23


def srgb(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (a,)


def W(v):
    return T @ Vector(v)


def verts(o):
    n = len(o.data.vertices)
    a = np.empty(n * 3, np.float32)
    o.data.vertices.foreach_get('co', a)
    return a.reshape(n, 3)


def normals(o):
    n = len(o.data.vertices)
    a = np.empty(n * 3, np.float32)
    o.data.vertices.foreach_get('normal', a)
    return a.reshape(n, 3)


def sm(v, a, b):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def build(glb):
    """Imports and dresses the head into the current scene. Returns {'HEAD': empty, 'parts': {id: obj}}."""
    scene = bpy.context.scene
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=glb)
    new = [o for o in bpy.data.objects if o not in before]

    parts = {}
    for o in new:
        if o.type == 'MESH':
            mw = o.matrix_world.copy()
            o.parent = None
            o.data.transform(T @ mw)
            o.matrix_world = Matrix.Identity(4)
            parts[int(o.name.split('_')[1].split('.')[0])] = o
    for o in new:
        if o.type != 'MESH':
            bpy.data.objects.remove(o, do_unlink=True)
    for o in parts.values():
        for p in o.data.polygons:
            p.use_smooth = True

    def empty(name, loc, parent=None, size=0.05):
        e = bpy.data.objects.new(name, None)
        e.empty_display_size = size
        scene.collection.objects.link(e)
        e.matrix_world = Matrix.Translation(loc) if not isinstance(loc, Matrix) else loc
        if parent:
            mw = e.matrix_world.copy()
            e.parent = parent
            e.matrix_world = mw
        return e

    def attach(o, parent):
        mw = o.matrix_world.copy()
        o.parent = parent
        o.matrix_parent_inverse = parent.matrix_world.inverted()
        o.matrix_world = mw

    HEAD = empty('HEAD', Vector((0, 0, 1.05)), size=0.15)
    JAW = empty('JAW', W((0.16, 0.58, 12.3)), HEAD)

    ears = {}
    for name, ids in EAR_SETS.items():
        v = np.vstack([verts(parts[i]) for i in ids])
        side = 1 if name == 'EAR_L' else -1
        ax = v[:, 0] * side
        inner = v[ax < ax.min() + 0.15 * (ax.max() - ax.min())]
        root = Vector(inner.mean(0).tolist())
        ears[name] = (empty(name, root, HEAD), v, root)

    # eyelids
    lid_mat = bpy.data.materials.new('lid')
    lid_mat.use_nodes = True
    lnt = lid_mat.node_tree
    lb = next(n for n in lnt.nodes if n.type == 'BSDF_PRINCIPLED')
    lattr = lnt.nodes.new('ShaderNodeAttribute')
    lattr.attribute_name = 'lidrim'
    lramp = lnt.nodes.new('ShaderNodeValToRGB')
    lramp.color_ramp.elements[0].position = 0.55
    lramp.color_ramp.elements[0].color = srgb('#F2C21E')
    lramp.color_ramp.elements[1].position = 0.62
    lramp.color_ramp.elements[1].color = srgb('#D2141E')
    lnt.links.new(lattr.outputs['Fac'], lramp.inputs['Fac'])
    lnt.links.new(lramp.outputs['Color'], lb.inputs['Base Color'])
    lb.inputs['Roughness'].default_value = 0.45
    lb.inputs['Sheen Weight'].default_value = 0.5
    lb.inputs['Coat Weight'].default_value = 0.25

    lids = {}
    for name, ids in EYE_GROUPS.items():
        v = np.vstack([verts(parts[i]) for i in ids])
        c0 = v.mean(0)
        evals, evecs = np.linalg.eigh(np.cov((v - c0).T))
        f = evecs[:, 0]
        if f @ (c0 - np.array([0.0, 0.05, 1.15])) < 0:
            f = -f
        f = Vector(f.tolist()).normalized()
        a = Vector((0, 0, 1)).cross(f).normalized()
        up = f.cross(a).normalized()
        R = np.array([a[:], up[:], f[:]])
        lc = (v - c0) @ R.T
        lo_, hi_ = lc.min(0), lc.max(0)
        mid = (lo_ + hi_) / 2
        base = np.array([mid[0], mid[1], lo_[2]])
        C = Vector((c0 + base @ R).tolist())
        rad = ((hi_ - lo_) / 2 * np.array([1.08, 1.1, 0])) + np.array([0.006, 0.006, (hi_[2] - lo_[2]) * 1.12 + 0.008])
        frame = Matrix((a, up, f)).transposed().to_4x4()
        frame.translation = C
        orient = empty(name + '_ORIENT', frame, HEAD, 0.04)
        lid_e = empty(name, frame, orient, 0.04)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1.0)
        lo = bpy.context.object
        lo.name = name.lower() + '_shell'
        me = lo.data
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.delete(bm, geom=[vv for vv in bm.verts if vv.co.z < -1e-4], context='VERTS')
        bm.to_mesh(me)
        bm.free()
        sv = verts(lo)
        rim = (1 - np.clip(sv[:, 2] / 0.3, 0, 1)).astype(np.float32)
        at = me.attributes.new('lidrim', 'FLOAT', 'POINT')
        at.data.foreach_set('value', rim)
        for p_ in me.polygons:
            p_.use_smooth = True
        me.transform(frame @ Matrix.Rotation(math.pi, 4, 'X') @ Matrix.Diagonal((rad[0], rad[1], rad[2], 1.0)))
        lo.matrix_world = Matrix.Identity(4)
        sol = lo.modifiers.new('thick', 'SOLIDIFY')
        sol.thickness = 0.004
        me.materials.clear()
        me.materials.append(lid_mat)
        attach(lo, lid_e)
        lids[name] = (lid_e, lo)

    for i, o in parts.items():
        if i in JAW_IDS:
            attach(o, JAW)
        elif i in EAR_SETS['EAR_L']:
            attach(o, ears['EAR_L'][0])
        elif i in EAR_SETS['EAR_R']:
            attach(o, ears['EAR_R'][0])
        else:
            attach(o, HEAD)

    # materials: satin fabric, pearly horn, glossy painted eyes, silver forehead mirror (never plastic)
    done = set()
    for i, o in parts.items():
        for m in o.data.materials:
            if m is None or not m.use_nodes or m.name in done:
                continue
            b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
            if b is None:
                continue
            done.add(m.name)
            imgs = {n.image.name.split('.')[0] for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image}
            b.inputs['Metallic'].default_value = 0.0
            if m.name.startswith('qingyu'):
                b.inputs['Base Color'].default_value = srgb('#E8EEF4')
                b.inputs['Metallic'].default_value = 1.0
                b.inputs['Roughness'].default_value = 0.08
            elif i in HORN:
                b.inputs['Roughness'].default_value = 0.28
                b.inputs['Coat Weight'].default_value = 0.8
                b.inputs['Coat Roughness'].default_value = 0.08
            elif i in EYE:
                b.inputs['Roughness'].default_value = 0.3
                b.inputs['Coat Weight'].default_value = 1.0
                b.inputs['Coat Roughness'].default_value = 0.04
            elif imgs & FABRIC_IMG:
                b.inputs['Roughness'].default_value = 0.5
                b.inputs['Specular IOR Level'].default_value = 0.3
                b.inputs['Sheen Weight'].default_value = 0.6
                b.inputs['Sheen Roughness'].default_value = 0.35
                b.inputs['Sheen Tint'].default_value = (1, 0.95, 0.85, 1)
            else:
                b.inputs['Roughness'].default_value = 0.4
                b.inputs['Coat Weight'].default_value = 0.35
                b.inputs['Coat Roughness'].default_value = 0.15

    # fur (particle hair; lion_rig.py turns it into cards, reading root/tip colours from the ramp)
    def fur_material(name, col, tip):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        rp = nt.nodes.new('ShaderNodeValToRGB')
        rp.color_ramp.elements[0].color = srgb(col)
        rp.color_ramp.elements[1].color = srgb(tip)
        nt.links.new(rp.outputs['Color'], b.inputs['Base Color'])
        return m

    FUR_W = fur_material('head-fur-white', '#F4E6E6', '#FFFFFF')
    FUR_RED = fur_material('head-fur-red', '#C80C2A', '#FF4A6A')
    FUR_PINK = fur_material('head-fur-pink', '#E8487E', '#FFB0CC')

    def add_fur(o, mat, count, length, children=10, group=None, rough=0.004, clump=0.3):
        o.data.materials.append(mat)
        slot = len(o.data.materials)
        mod = o.modifiers.new('fur', 'PARTICLE_SYSTEM')
        ps = mod.particle_system
        st = ps.settings
        st.type = 'HAIR'
        st.count = count
        st.emit_from = 'FACE'
        st.use_emit_random = True
        st.normal_factor = 1.0
        st.factor_random = 0.0
        st.hair_length = length
        st.material = slot
        st.child_type = 'NONE'
        st.clump_factor = clump
        st.roughness_1 = rough
        st.roughness_1_size = 0.05
        st.roughness_2 = rough * 2
        st.roughness_endpoint = length * 0.15
        if group:
            ps.vertex_group_density = group
        return ps

    def vgroup(o, w, name='furmask'):
        g = o.vertex_groups.new(name=name)
        idx = np.nonzero(w > 0.02)[0]
        for k in idx.tolist():
            g.add([k], float(w[k]), 'REPLACE')
        return name

    for i in (8, 65):
        o = parts[i]
        add_fur(o, FUR_W, 1600, 0.04, group=vgroup(o, sm(normals(o)[:, 2], 0.15, 0.7)))
    for i in (59, 62):
        o = parts[i]
        nv = normals(o)
        add_fur(o, FUR_W, 900, 0.03, group=vgroup(o, sm(nv[:, 2], 0.1, 0.6) * sm(-nv[:, 1], -0.3, 0.3)))
    o = parts[5]
    nv = normals(o)
    add_fur(o, FUR_W, 1800, 0.035, group=vgroup(o, sm(-nv[:, 2] * 0.8 - nv[:, 1] * 0.4, 0.3, 0.75)))
    o = parts[LOWER_LIP]
    nv = normals(o)
    add_fur(o, FUR_W, 1500, 0.05, group=vgroup(o, sm(-nv[:, 2] - nv[:, 1] * 0.5, 0.0, 0.5)))
    for name in ('EAR_L', 'EAR_R'):
        e, v, root = ears[name]
        o = parts[EAR_SETS[name][0]]
        vv = verts(o)
        d = np.linalg.norm(vv - np.array(root[:]), axis=1)
        add_fur(o, FUR_W, 1200, 0.035, group=vgroup(o, sm(d, np.percentile(d, 55), np.percentile(d, 85))))
    for name, (le, lo) in lids.items():
        rim = np.empty(len(lo.data.vertices), np.float32)
        lo.data.attributes['lidrim'].data.foreach_get('value', rim)
        add_fur(lo, FUR_W, 500, 0.025, group=vgroup(lo, sm(rim, 0.85, 1.0)), clump=0.6)

    # pompoms: cores (shell fur in lion_rig.py); colours = root / tip of the fluff
    def pompom(name, loc, r, col, tip, parent):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=loc)
        o = bpy.context.object
        o.name = name
        core = bpy.data.materials.new(name + '-core')
        core.use_nodes = True
        cb = next(n for n in core.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        cb.inputs['Base Color'].default_value = srgb(col)
        cb.inputs['Roughness'].default_value = 0.8
        cb.inputs['Sheen Weight'].default_value = 0.8
        o.data.materials.append(core)
        bpy.ops.object.shade_smooth()
        o['shell'] = 'pompom'
        o['fur_root'] = col
        o['fur_tip'] = tip
        attach(o, parent)
        return o

    horn_tip = verts(parts[160])
    ht = horn_tip[np.argmin(horn_tip[:, 1])]
    pompom('pompom_horn', Vector(ht.tolist()) + Vector((0, -0.022, 0.012)), POMPOM_R['horn'], '#C80C2A', '#FF5A78', HEAD)
    for name in ('EAR_L', 'EAR_R'):
        e, v, root = ears[name]
        d = np.linalg.norm(v - np.array(root[:]), axis=1)
        tip = Vector(v[np.argmax(d)].tolist())
        pompom('pompom_' + name.lower(), tip, POMPOM_R['ear'], '#E8487E', '#FFB8D2', e)
    return {'HEAD': HEAD, 'parts': parts}
