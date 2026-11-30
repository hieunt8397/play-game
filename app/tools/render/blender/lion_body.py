# Múa lân (spec-mua-lan, W1): the lion's cloth BODY, legs and BODY_RIG. Imported by export_lion_glb.py, never run.
#
# Moved from the approved prototype (scratchpad lion/body/body_build.py) with the parent's fixes (2026-11-30):
# - the cloth's inner lining is a warm gold, not dark maroon (no dark lining under the chin);
# - the legs are puffy gathered trousers (thigh / knee / calf / ankle shape, radial gathers), not plain tubes;
# - the hem fringe and the paw cuffs are fur *base* meshes (`fur_hem_l/r`, `fur_cuff_<k>`): lion_rig.py grows shell
#   fur on them; the crest and the tail keep particle hair that lion_rig.py turns into alpha cards.
#
# World axes: the lion faces -Y, +X is its left, Z up, the floor is z = 0. Every length is in metres.
import math

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector


def srgb(h):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (1.0,)


def hexf(h):
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def smooth(v, a, b):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def spline(xs, ys, x):
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    m = np.gradient(ys, xs)
    i = np.clip(np.searchsorted(xs, x) - 1, 0, len(xs) - 2)
    h = xs[i + 1] - xs[i]
    t = (x - xs[i]) / h
    return ((2 * t ** 3 - 3 * t ** 2 + 1) * ys[i] + (t ** 3 - 2 * t ** 2 + t) * h * m[i]
            + (-2 * t ** 3 + 3 * t ** 2) * ys[i + 1] + (t ** 3 - t ** 2) * h * m[i + 1])


TU, ARC = 0.42, 1.9  # fabric texture: metres per U tile, metres across the full V range
LEGS = {'FL': (0.17, 0.25), 'FR': (-0.17, 0.25), 'RL': (0.17, 1.35), 'RR': (-0.17, 1.35)}
SPINE = ['spine1', 'spine2', 'spine3', 'spine4', 'spine5', 'tail']
HEAD_PIVOT = (0, 0, 1.05)


def build():
    """Builds the body into the current (empty) scene. Returns {'rig', 'socket', 'spine_weights', 'hem': {...}}."""
    scene = bpy.context.scene

    def link(o):
        scene.collection.objects.link(o)
        return o

    # -------------------------------------------------------------- fabric texture: scales, rainbow spine, red hem band
    def make_fabric():
        W, H = 448, 2048
        U, V = np.meshgrid((np.arange(W) + 0.5) / W * TU, (np.arange(H) + 0.5) / H)
        dm = np.abs(V - 0.5) * ARC
        w, h = 0.07, 0.035
        D = np.maximum(dm - 0.08, 0)
        r = np.floor(D / h)

        def cell(rr):
            off = (rr % 2) * w / 2
            c = np.round((U - off) / w) * w + off
            return U - c, D - rr * h

        dx, dy = cell(r)
        inside = dx * dx + dy * dy <= h * h
        dx2, dy2 = cell(r + 1)
        odx, ody = np.where(inside, dx, dx2), np.where(inside, dy, dy2)
        q = np.sqrt(odx ** 2 + ody ** 2) / h
        du = np.minimum(np.hypot(odx - w / 2, ody + h), np.hypot(odx + w / 2, ody + h)) - h
        shadow = 1 - 0.42 * np.exp(-np.maximum(du, 0) / 0.006)
        L = lambda a, b, t: a + (b - a) * t[..., None]
        c = L(hexf('#FFE066'), hexf('#F7B81F'), smooth(q, 0.0, 0.6))
        c = L(c, hexf('#E08A0C'), smooth(q, 0.55, 0.86))
        c = L(c, hexf('#E8641A'), smooth(dm, 0.45, 0.82) * 0.45)
        c = L(c, hexf('#8E3E06'), smooth(q, 0.86, 0.94))
        c = L(c, hexf('#FFF4C0'), np.exp(-((ody / h - 0.45) ** 2 + (odx / h) ** 2) / 0.05) * 0.35)
        c = c * shadow[..., None]
        hgt = (1 - np.clip(q, 0, 1) ** 2) * 0.8 * shadow - 0.3 * smooth(q, 0.86, 0.95)
        tri = np.abs((U / 0.035) % 1 - 0.5) * 2
        band = np.floor((dm + 0.006 * tri) / 0.011).astype(int)
        pal = np.array([hexf(x) for x in ('#E8331E', '#F57F17', '#FFD23F', '#2BAE4E', '#2A8FD6', '#D6338A')])
        spine = dm < 0.066
        c[spine] = pal[band[spine] % 6]
        hgt[spine] = 0.4
        trim = (dm >= 0.066) & (dm < 0.08)
        c[trim] = hexf('#E8A317')
        c[(dm >= 0.07) & (dm < 0.0745)] = hexf('#FFF8EC')
        hgt[trim] = 0.6
        hb = dm >= 0.83
        c[hb] = hexf('#C4161C')
        hgt[hb] = 0.3
        gold = hb & ((dm < 0.842) | (dm > 0.936))
        wave_c = 0.889 + 0.02 * np.sin(2 * np.pi * U / 0.084)
        gold |= hb & (np.abs(dm - wave_c) < 0.0035)
        dots = hb & (np.hypot((U % 0.084) - 0.021, dm - 0.889) < 0.007)
        dots |= hb & (np.hypot((U % 0.084) - 0.063, dm - 0.889) < 0.007)
        c[gold | dots] = hexf('#F2B526')
        hgt[gold | dots] = 0.7

        def to_image(name, arr, noncolor):
            img = bpy.data.images.new(name, W, H, alpha=False)
            px = np.ones((H, W, 4), np.float32)
            px[..., :3] = arr if arr.ndim == 3 else arr[..., None]
            img.pixels.foreach_set(np.clip(px, 0, 1).ravel())
            img.pack()
            if noncolor:
                img.colorspace_settings.name = 'Non-Color'
            return img

        return to_image('body_fabric', c, False), to_image('body_height', np.clip(hgt * 0.5 + 0.3, 0, 1), True)

    IMG_COL, IMG_H = make_fabric()

    def principled(name, color, rough=0.5, sheen=0.0, spec=0.5):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = srgb(color)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Sheen Weight'].default_value = sheen
        b.inputs['Specular IOR Level'].default_value = spec
        return m, b

    M_CLOTH, b = principled('body-fabric', '#F5B820', rough=0.42, sheen=0.45, spec=0.45)
    nt = M_CLOTH.node_tree
    uvn = nt.nodes.new('ShaderNodeTexCoord')
    tc = nt.nodes.new('ShaderNodeTexImage')
    tc.image = IMG_COL
    th = nt.nodes.new('ShaderNodeTexImage')
    th.image = IMG_H
    for t in (tc, th):
        nt.links.new(uvn.outputs['UV'], t.inputs['Vector'])
    nt.links.new(tc.outputs['Color'], b.inputs['Base Color'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.5
    bump.inputs['Distance'].default_value = 0.004
    nt.links.new(th.outputs['Color'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    b.inputs['Sheen Tint'].default_value = srgb('#FFE0A0')
    # fix "dark lining under the chin": a warm gold satin lining instead of maroon
    M_LINING, _ = principled('body-lining', '#E2A21E', rough=0.6, sheen=0.4)
    M_SHOE, _ = principled('shoe-gold', '#F2AE1A', rough=0.38, sheen=0.3)
    M_SHOE_RED, _ = principled('shoe-red', '#C8141C', rough=0.45, sheen=0.3)
    M_CLAW, _ = principled('claw', '#FFF7EA', rough=0.25, spec=0.6)
    M_PANT, _ = principled('pant-satin', '#F4B41E', rough=0.4, sheen=0.5)
    M_FURBASE, _ = principled('fur-white', '#FFF9F0', rough=0.55, sheen=0.6)

    def mesh_obj(name, verts, faces, uvs=None):
        me = bpy.data.meshes.new(name)
        me.from_pydata([tuple(v) for v in verts], [], [tuple(f) for f in faces])
        me.update()
        if uvs is not None:
            uvl = me.uv_layers.new(name='UVMap')
            li = np.empty(len(me.loops), np.int64)
            me.loops.foreach_get('vertex_index', li)
            uvl.data.foreach_set('uv', np.asarray(uvs, np.float32)[li].ravel())
        for p in me.polygons:
            p.use_smooth = True
        return link(bpy.data.objects.new(name, me))

    def grid_faces(nj, ni, flip=False, wrap=False):
        f = []
        for j in range(nj - 1):
            for i in range(ni - (0 if wrap else 1)):
                i2 = (i + 1) % ni
                a, b_, c, d = j * ni + i, (j + 1) * ni + i, (j + 1) * ni + i2, j * ni + i2
                f.append((a, d, c, b_) if flip else (a, b_, c, d))
        return f

    # -------------------------------------------------------------- cloth tube
    KY = [0.00, 0.22, 0.48, 0.85, 1.28, 1.55, 1.75, 1.90]
    KZT = [1.30, 1.18, 1.10, 0.98, 1.12, 1.10, 1.05, 1.00]
    KHW = [0.30, 0.29, 0.27, 0.25, 0.28, 0.26, 0.19, 0.05]
    KHEM = [0.62, 0.54, 0.50, 0.50, 0.50, 0.58, 0.74, 0.95]
    NS, NM = 150, 91
    ys = np.linspace(KY[0], KY[-1], NS)
    ZT, HW, HEM = (spline(KY, k, ys) for k in (KZT, KHW, KHEM))
    P = np.zeros((NS, NM, 3))
    VV = np.zeros((NS, NM))
    for j, y in enumerate(ys):
        zt, hw, hem = ZT[j], max(HW[j], 0.02), HEM[j]
        rt = min(0.78 * hw, 0.6 * (zt - hem))
        zsh = zt - rt
        side_z = np.linspace(hem, zsh, 50)[:-1]
        flare = 0.07 * (1 - smooth(y, 1.6, 1.9))
        side_x = hw + flare * (zsh - side_z) / max(zsh - hem, 1e-3)
        tht = np.linspace(-np.pi / 2, np.pi / 2, 81)
        arc = np.c_[hw * np.sin(tht), zsh + rt * np.cos(tht)]
        poly = np.r_[np.c_[-side_x, side_z], arc, np.c_[side_x[::-1], side_z[::-1]]]
        seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(poly, axis=0), axis=1))]
        t = np.linspace(0, seg[-1], NM)
        px, pz = np.interp(t, seg, poly[:, 0]), np.interp(t, seg, poly[:, 1])
        low = np.clip((zsh - pz) / max(zsh - hem, 1e-3), 0, 1)
        fold = np.sin(2 * np.pi * y / 0.17 + 0.8 * np.sin(6.0 * y))
        px = px + np.sign(px) * 0.016 * fold * low ** 1.3
        pz = pz + 0.010 * np.cos(2 * np.pi * y / 0.17) * low ** 6
        P[j, :, 0], P[j, :, 1], P[j, :, 2] = px, y, pz
        VV[j] = t / seg[-1]
    uv = np.c_[(np.repeat(ys, NM) / TU), VV.ravel()]
    cloth = mesh_obj('body_cloth', P.reshape(-1, 3), grid_faces(NS, NM), uv)
    cloth.data.update()
    mid = NS // 2 * NM + NM // 2
    if cloth.data.vertices[mid].normal.z < 0:
        cloth.data.flip_normals()
    cloth.data.materials.append(M_CLOTH)
    cloth.data.materials.append(M_LINING)
    sol = cloth.modifiers.new('thick', 'SOLIDIFY')
    sol.thickness = 0.008
    sol.offset = -1
    sol.material_offset = 1
    sol.material_offset_rim = 1

    def ribbon(name, a, b_):
        V = np.stack([a, b_], 1)
        return mesh_obj(name, V.reshape(-1, 3), grid_faces(NS, 2))

    def orient(obj, d):
        me = obj.data
        me.update()
        nrm = np.empty(len(me.polygons) * 3)
        me.polygons.foreach_get('normal', nrm)
        if (nrm.reshape(-1, 3) @ np.asarray(d)).mean() < 0:
            me.flip_normals()

    UP = np.array([0, 0, 1.0])
    # hem fringe base: a soft roll hanging along each hem edge (shell fur grows on it in lion_rig.py)
    hem_lines = {}
    RING = 8
    step = 3
    for side, row in (('l', 0), ('r', NM - 1)):
        out = np.array([np.sign(P[NS // 2, row, 0]), 0, 0])
        line = P[::step, row, :]
        n = len(line)
        ang = np.linspace(0, 2 * np.pi, RING + 1)
        V = np.zeros((n, RING + 1, 3))
        UVs = np.zeros((n, RING + 1, 2))
        for j in range(n):
            taper = min(1.0, (j + 1) / 4, (n - j) / 4) ** 0.5
            ro, ru = 0.032 * taper, 0.05 * taper
            c = line[j] + out * 0.014 - UP * 0.032
            V[j] = c + np.outer(np.cos(ang) * ro, out) + np.outer(np.sin(ang) * ru, UP)
            UVs[j, :, 0] = line[j, 1] / 0.2
            UVs[j, :, 1] = ang / (2 * np.pi) * 1.3  # ~0.26 m around the roll / 0.2 m tiles
        faces = grid_faces(n, RING + 1)
        o = mesh_obj('fur_hem_' + side, V.reshape(-1, 3), faces, UVs.reshape(-1, 2))
        o.data.update()
        # outward normals
        if (np.array(o.data.vertices[(RING + 1) * (n // 2)].normal) @ out) < 0:
            o.data.flip_normals()
        o.data.materials.append(M_FURBASE)
        o['shell'] = 'hem'
        bottom = line + out * 0.014 - UP * (0.032 + 0.05)
        hem_lines[side] = (bottom, out)
    top = P[:, NM // 2, :] + UP * 0.004
    crest = ribbon('fur_crest', top + np.array([0.022, 0, 0]), top - np.array([0.022, 0, 0]))
    orient(crest, UP)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.05, segments=32, ring_count=16, location=(0, 1.9, 1.01))
    tail = bpy.context.object
    tail.name = 'fur_tail'
    bm = bmesh.new()
    bm.from_mesh(tail.data)
    TD = Vector((0, 0.6, 0.8)).normalized()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.dot(TD) < 0.15], context='FACES')
    bm.to_mesh(tail.data)
    bm.free()

    # -------------------------------------------------------------- legs: gathered puffy trousers ("legs with shape")
    def trouser(name, loc, rear):
        # (z, radius): ankle gather, calf puff, knee pinch, thigh puff, waist
        prof = [(0.11, 0.056), (0.15, 0.074), (0.21, 0.106), (0.27, 0.114), (0.335, 0.094), (0.40, 0.104),
                (0.50, 0.122 if rear else 0.116), (0.62, 0.118), (0.74, 0.104), (0.86, 0.092)]
        zs, rs = np.array([p[0] for p in prof]), np.array([p[1] for p in prof])
        zz = np.linspace(zs[0], zs[-1], 44)
        segs = 40
        a = np.linspace(0, 2 * np.pi, segs + 1)
        rr = spline(zs, rs, zz)
        # gathers: radial fabric folds, strongest at the ankle and knee bands, softer on the puffs
        g = 0.55 * np.exp(-((zz - 0.13) / 0.04) ** 2) + 0.45 * np.exp(-((zz - 0.335) / 0.04) ** 2) + 0.18
        R = rr[:, None] * (1 + 0.05 * g[:, None] * np.cos(8 * a[None] + 3.0 * zz[:, None]))
        R += 0.004 * np.sin(zz * 60)[:, None] * (1 - g[:, None])
        # calf / haunch bulge toward the back (+Y), shin a little forward
        back = 0.012 * np.exp(-((zz - 0.24) / 0.06) ** 2) + (0.018 if rear else 0.006) * np.exp(-((zz - 0.55) / 0.1) ** 2)
        V = np.zeros((len(zz), segs + 1, 3))
        V[..., 0] = loc[0] + R * np.cos(a)[None]
        V[..., 1] = loc[1] + R * np.sin(a)[None] * 1.1 + back[:, None] * (0.5 + 0.5 * np.sin(a)[None])
        V[..., 2] = zz[:, None]
        uvs = np.c_[(a[None] * rr[:, None]).ravel() / TU, (0.5 + (0.25 + (0.65 - np.repeat(zz, segs + 1))) / ARC)]
        return mesh_obj(name, V.reshape(-1, 3), grid_faces(len(zz), segs + 1, flip=True), uvs)

    def add_prim(op, **kw):
        op(**kw)
        return bpy.context.object

    def join(objs, name):
        bpy.ops.object.select_all(action='DESELECT')
        for o in objs:
            o.select_set(True)
        bpy.context.view_layer.objects.active = objs[0]
        bpy.ops.object.join()
        o = bpy.context.object
        o.name = name
        return o

    leg_objs = {}
    for k, (lx, ly) in LEGS.items():
        pant = trouser('pant_' + k, (lx, ly), k[0] == 'R')
        pant.data.materials.append(M_PANT)
        boot = add_prim(bpy.ops.mesh.primitive_uv_sphere_add, radius=1, segments=40, ring_count=20, location=(lx, ly - 0.035, 0.0))
        boot.scale = (0.085, 0.135, 0.11)
        bpy.ops.object.transform_apply(scale=True)
        parts = [boot]
        for tx in (-0.048, 0.0, 0.048):
            parts.append(add_prim(bpy.ops.mesh.primitive_uv_sphere_add, radius=0.036, segments=24, ring_count=12,
                                  location=(lx + tx, ly - 0.15, 0.036)))
        shoe = join(parts, 'shoe_' + k)
        for v in shoe.data.vertices:
            v.co.z = max(v.co.z, 0.0)
        shoe.data.materials.append(M_SHOE)
        bpy.ops.object.shade_smooth()
        sole = add_prim(bpy.ops.mesh.primitive_torus_add, major_radius=1, minor_radius=0.12, major_segments=48, minor_segments=12,
                        location=(lx, ly - 0.045, 0.018))
        sole.scale = (0.088, 0.15, 0.12)
        bpy.ops.object.transform_apply(scale=True)
        sole.data.materials.append(M_SHOE_RED)
        bpy.ops.object.shade_smooth()
        claws = []
        for tx in (-0.048, 0.0, 0.048):
            claws.append(add_prim(bpy.ops.mesh.primitive_cone_add, radius1=0.013, radius2=0.0, depth=0.04, vertices=16,
                                  location=(lx + tx, ly - 0.19, 0.03), rotation=(math.radians(-100), 0, 0)))
        claw = join(claws, 'claws_' + k)
        claw.data.materials.append(M_CLAW)
        bpy.ops.object.shade_smooth()
        cuff = add_prim(bpy.ops.mesh.primitive_torus_add, major_radius=0.074, minor_radius=0.024, major_segments=20,
                        minor_segments=6, location=(lx, ly, 0.122))
        cuff.name = 'fur_cuff_' + k
        cuff.data.materials.append(M_FURBASE)
        bpy.ops.object.shade_smooth()
        cuff['shell'] = 'cuff'
        leg_objs[k] = [pant, shoe, sole, claw, cuff]

    # -------------------------------------------------------------- rig (BODY_RIG)
    arm = bpy.data.armatures.new('BODY_RIG')
    rig = link(bpy.data.objects.new('BODY_RIG', arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    B = {
        'root': ((0, 0.8, 0.0), (0, 0.8, 0.25), None, False),
        'front_hips': ((0, 0.3, 0.85), (0, 0.3, 1.0), 'root', False),
        'rear_hips': ((0, 1.3, 0.85), (0, 1.3, 1.0), 'root', False),
        'neck': ((0, 0.35, 1.05), (0, 0.0, 1.05), 'front_hips', False),
        'spine1': ((0, 0.05, 1.27), (0, 0.45, 1.11), 'front_hips', False),
        'spine2': ((0, 0.45, 1.11), (0, 0.88, 0.99), 'spine1', True),
        'spine3': ((0, 0.88, 0.99), (0, 1.12, 1.08), 'spine2', True),
        'spine4': ((0, 1.12, 1.08), (0, 1.45, 1.12), 'rear_hips', False),
        'spine5': ((0, 1.45, 1.12), (0, 1.72, 1.06), 'spine4', True),
        'tail': ((0, 1.72, 1.06), (0, 1.98, 1.02), 'spine5', True),
    }
    for k, (lx, ly) in LEGS.items():
        hips = 'front_hips' if k[0] == 'F' else 'rear_hips'
        B['thigh_' + k] = ((lx, ly, 0.64), (lx, ly, 0.34), hips, False)
        B['shin_' + k] = ((lx, ly, 0.34), (lx, ly, 0.06), 'thigh_' + k, True)
    for name, (h, t, parent, conn) in B.items():
        eb = arm.edit_bones.new(name)
        eb.head, eb.tail, eb.roll = Vector(h), Vector(t), 0.0
        if parent:
            eb.parent = arm.edit_bones[parent]
            eb.use_connect = conn
    bpy.ops.object.mode_set(mode='OBJECT')
    for bn in arm.bones:
        if not (bn.name.startswith('spine') or bn.name in ('tail', 'neck') or bn.name.startswith(('thigh', 'shin'))):
            bn.use_deform = False

    CEN = np.array([(B[s][0][1] + B[s][1][1]) / 2 for s in SPINE])

    def spine_weights(yv):
        w = np.exp(-((yv[:, None] - CEN[None]) / 0.2) ** 2)
        w /= w.sum(1, keepdims=True)
        wn = 1 - smooth(yv, 0.02, 0.22)
        out = {s: w[:, i] * (1 - wn) for i, s in enumerate(SPINE)}
        out['neck'] = wn
        return out

    def bind(obj, weights):
        for name, wv in weights.items():
            g = obj.vertex_groups.get(name) or obj.vertex_groups.new(name=name)
            idx = np.nonzero(wv > 1e-3)[0]
            for i, wi in zip(idx.tolist(), wv[idx].tolist()):
                g.add([i], wi, 'REPLACE')
        md = obj.modifiers.new('rig', 'ARMATURE')
        md.object = rig
        if obj.modifiers.find('rig') > 0:
            obj.modifiers.move(obj.modifiers.find('rig'), 0)
        mw = obj.matrix_world.copy()
        obj.parent = rig
        obj.matrix_world = mw

    def vco(obj):
        n = len(obj.data.vertices)
        a = np.empty(n * 3)
        obj.data.vertices.foreach_get('co', a)
        return (np.array(obj.matrix_world) @ np.c_[a.reshape(n, 3), np.ones(n)].T).T[:, :3]

    for o in (cloth, bpy.data.objects['fur_hem_l'], bpy.data.objects['fur_hem_r'], crest, tail):
        bind(o, spine_weights(vco(o)[:, 1]))
    for k, objs in leg_objs.items():
        for o in objs:
            z = vco(o)[:, 2]
            wt = smooth(z, 0.30, 0.38)
            bind(o, {'thigh_' + k: wt, 'shin_' + k: 1 - wt})

    # -------------------------------------------------------------- particle hair (crest, tail): lion_rig.py makes cards
    def add_fur(obj, count, length, children=24, clump=0.25, rough=0.006, radius=0.0011):
        obj.data.materials.clear()
        obj.data.materials.append(M_FURBASE)
        obj.modifiers.new('fur', 'PARTICLE_SYSTEM')
        s = obj.particle_systems[-1].settings
        s.type = 'HAIR'
        s.count = count
        s.emit_from = 'FACE'
        s.use_advanced_hair = False
        s.child_type = 'INTERPOLATED'
        s.child_percent = 4
        s.rendered_child_count = children
        s.clump_factor = clump
        s.roughness_1 = rough
        s.roughness_endpoint = rough * 1.5
        s.roughness_2 = rough * 0.6
        s.root_radius = 1.0
        s.tip_radius = 0.2
        s.radius_scale = radius
        s.use_close_tip = True
        s.material = 1
        s.hair_length = length
        return s

    add_fur(crest, 800, 0.085, clump=0.35, rough=0.008)
    add_fur(tail, 700, 0.24, clump=0.6, rough=0.014)

    sock = link(bpy.data.objects.new('HEAD_SOCKET', None))
    sock.parent = rig
    sock.parent_type = 'BONE'
    sock.parent_bone = 'neck'
    bpy.context.view_layer.update()
    sock.matrix_world = Matrix.Translation(HEAD_PIVOT)
    bpy.context.view_layer.update()
    return {'rig': rig, 'socket': sock, 'spine_weights': spine_weights, 'hem': hem_lines, 'furbase': M_FURBASE}
