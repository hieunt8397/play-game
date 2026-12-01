# Múa lân (spec-mua-lan, W1): the lion's cloth BODY, legs and BODY_RIG. Imported by export_lion_glb.py, never run.
#
# Moved from the approved prototype (scratchpad lion/body/body_build.py) with the parent's fixes (2026-11-30):
# - the cloth's inner lining is a warm gold, not dark maroon (no dark lining under the chin);
# - the legs are puffy gathered trousers (thigh / knee / calf / ankle shape, radial gathers), not plain tubes;
# - the hem fringe and the paw cuffs are fur *base* meshes (`fur_hem_l/r`, `fur_cuff_<k>`): lion_rig.py grows shell
#   fur on them; the crest and the tail keep particle hair that lion_rig.py turns into alpha cards.
#
# Redesign (spec-mua-lan-dep, 2026-12-01): the legs are the dancers' legs in red satin trousers with white fur bands at
# knee (`fur_knee_<k>`) and ankle and a slight knee bend at rest; the front hips and HEAD_PIVOT sit 0.28 m higher;
# the cloth is ~25 % longer, fuller and flaring at the rump, gold on top shading to red on the lower sides; spine6 and
# spine7 join the cloth chain; the tail is about twice as fluffy.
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

# ---------------------------------------------------------------------------------------------- rig contract
# (spec-mua-lan-dep, A1) module constants and pure-math helpers that lion_clips.py (A2) imports (inside Blender).
# The legs are the two dancers' legs: thigh_<k> runs hip joint -> knee, shin_<k> knee -> ankle (connected). At rest
# the knees are already bent forward (-Y); the hip joint sits straight above the ankle. Pose-space signs (bone local
# X): a NEGATIVE thigh rotation swings the knee forward, a POSITIVE shin rotation bends the knee further.
THIGH_LEN = 0.46            # m, hip joint -> knee
SHIN_LEN = 0.44             # m, knee -> ankle
LEG_LEN = THIGH_LEN + SHIN_LEN
ANKLE_Z = 0.06              # shin tail (ankle) height
HIP_DROP = 0.21             # the hip joint (thigh head) sits this far below its *_hips bone head
FRONT_HIP_Z = 1.13          # front_hips bone head (was 0.85): the front dancer stands tall, the head rides high
REAR_HIP_Z = 1.03           # rear_hips bone head (was 0.85): the rear dancer bends more at the knee
HEAD_PIVOT = (0, 0, 1.33)   # neck bone / HEAD_SOCKET (was 1.05)
LEGS = {'FL': (0.17, 0.25), 'FR': (-0.17, 0.25), 'RL': (0.17, 1.65), 'RR': (-0.17, 1.65)}  # (x, y) of each foot
ROOT_HEAD = (0, 0.95, 0.0)
FRONT_HIPS_HEAD = (0, 0.30, FRONT_HIP_Z)
REAR_HIPS_HEAD = (0, 1.60, REAR_HIP_Z)
SPINE = ['spine1', 'spine2', 'spine3', 'spine4', 'spine5', 'spine6', 'spine7', 'tail']  # cloth chain, front -> back
SPINE_FRONT = SPINE[:4]     # chained from front_hips (spine1 parent front_hips)
SPINE_REAR = SPINE[4:]      # chained from rear_hips (spine5 parent rear_hips)
LEG_BONES = ['thigh_FL', 'shin_FL', 'thigh_FR', 'shin_FR', 'thigh_RL', 'shin_RL', 'thigh_RR', 'shin_RR']
BODY_BONES = ['root', 'front_hips', 'rear_hips', 'neck'] + SPINE + LEG_BONES
HEAD_BONES = ['head_ctrl', 'jaw', 'lid_L', 'lid_R', 'ear_L', 'ear_R', 'horn_pom']  # added by lion_rig.unify()
BONES = BODY_BONES + HEAD_BONES  # every bone in the exported rig


def hip_joint_z(kind):
    """Rest height of the hip joint (thigh head) for 'F' (front) or 'R' (rear) legs."""
    return (FRONT_HIP_Z if kind == 'F' else REAR_HIP_Z) - HIP_DROP


def leg_span(kind):
    """Rest vertical distance hip joint -> ankle ('F' 0.86 m, 'R' 0.76 m)."""
    return hip_joint_z(kind) - ANKLE_Z


def leg_angles(span):
    """Two-bone solve with the ankle straight below the hip joint at distance `span`. Returns (thigh, knee) in degrees:
    thigh = forward tilt of the thigh from vertical, knee = total knee bend (thigh tilt + shin back-tilt)."""
    s = min(max(span, 0.2 * LEG_LEN), 0.999 * LEG_LEN)
    a, b = THIGH_LEN, SHIN_LEN
    alpha = math.acos(max(-1.0, min(1.0, (a * a + s * s - b * b) / (2 * a * s))))
    beta = math.acos(max(-1.0, min(1.0, (b * b + s * s - a * a) / (2 * b * s))))
    return math.degrees(alpha), math.degrees(alpha + beta)


def leg_rest(k):
    """Rest (hip joint, knee, ankle) world positions of leg k in 'FL', 'FR', 'RL', 'RR' (knee bent forward, -Y)."""
    lx, ly = LEGS[k]
    hz = hip_joint_z(k[0])
    alpha = math.radians(leg_angles(leg_span(k[0]))[0])
    return ((lx, ly, hz), (lx, ly - THIGH_LEN * math.sin(alpha), hz - THIGH_LEN * math.cos(alpha)), (lx, ly, ANKLE_Z))

# cloth tube profile along +Y: top height, half width, hem height
CLOTH_KY = [0.00, 0.26, 0.60, 1.02, 1.45, 1.78, 2.05, 2.25, 2.40]
CLOTH_KZT = [1.56, 1.47, 1.36, 1.24, 1.25, 1.30, 1.26, 1.17, 1.08]
CLOTH_KHW = [0.30, 0.30, 0.29, 0.28, 0.31, 0.34, 0.31, 0.22, 0.06]
CLOTH_KHEM = [0.86, 0.80, 0.76, 0.74, 0.73, 0.72, 0.78, 0.92, 1.04]
SPINE_Y = [0.04, 0.38, 0.74, 1.08, 1.42, 1.74, 2.00, 2.22, 2.46]  # joints of spine1 .. tail (head of each, + tail end)
SPINE_BELOW_TOP = 0.2       # spine bones run this far under the cloth's top line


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
        # (dep) gold on top, shifting through orange to red scales on the lower sides toward the hem
        c = L(c, hexf('#F08A1C'), smooth(dm, 0.22, 0.48) * 0.55)
        c = L(c, hexf('#D8261C'), smooth(dm, 0.42, 0.76) * 0.85)
        c = L(c, hexf('#8E3E06') * (1 - 0.35 * smooth(dm, 0.42, 0.76))[..., None], smooth(q, 0.86, 0.94))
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
    M_PANT, bp = principled('pant-satin', '#C8141C', rough=0.36, sheen=0.55, spec=0.5)  # (dep) red satin trousers
    bp.inputs['Sheen Tint'].default_value = srgb('#FFB0A0')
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
    # (dep) ~25 % longer (1.90 -> 2.40 m), the front carried high behind the raised head, sloping to a full,
    # flaring rump over the rear dancer, then a short drape to the tail
    NS, NM = 160, 91
    ys = np.linspace(CLOTH_KY[0], CLOTH_KY[-1], NS)
    ZT, HW, HEM = (spline(CLOTH_KY, k, ys) for k in (CLOTH_KZT, CLOTH_KHW, CLOTH_KHEM))
    P = np.zeros((NS, NM, 3))
    VV = np.zeros((NS, NM))
    for j, y in enumerate(ys):
        zt, hw, hem = ZT[j], max(HW[j], 0.02), HEM[j]
        rt = min(0.78 * hw, 0.6 * (zt - hem))
        zsh = zt - rt
        side_z = np.linspace(hem, zsh, 50)[:-1]
        flare = 0.07 * (1 - smooth(y, 2.05, 2.38)) + 0.07 * np.exp(-((y - 1.75) / 0.32) ** 2)  # fuller at the rump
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
    step = 4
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
    tail_y = CLOTH_KY[-1]
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.08, segments=32, ring_count=16,
                                         location=(0, tail_y, float(spline(CLOTH_KY, CLOTH_KZT, tail_y)) + 0.01))
    tail = bpy.context.object
    tail.name = 'fur_tail'
    bm = bmesh.new()
    bm.from_mesh(tail.data)
    TD = Vector((0, 0.6, 0.8)).normalized()
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.dot(TD) < 0.15], context='FACES')
    bm.to_mesh(tail.data)
    bm.free()

    # -------------------------------------------------------------- legs: the dancers' red satin trousers (dep)
    # Built along the bent hip -> knee -> ankle chain. `s` = distance up the leg from the ankle (knee at SHIN_LEN).
    def trouser(name, k):
        rear = k[0] == 'R'
        hip, knee, ankle = (np.array(p) for p in leg_rest(k))
        # (s, radius): ankle gather (under the cuff), shin puff, knee band, thigh puff, waist (hidden in the cloth)
        prof = [(0.04, 0.048), (0.09, 0.070), (0.19, 0.098), (0.30, 0.100), (SHIN_LEN - 0.015, 0.074),
                (SHIN_LEN + 0.07, 0.100), (SHIN_LEN + 0.22, 0.118 if rear else 0.112), (SHIN_LEN + 0.36, 0.112),
                (LEG_LEN, 0.098), (LEG_LEN + 0.05, 0.092)]
        ss_, rs = np.array([p[0] for p in prof]), np.array([p[1] for p in prof])
        ss = np.linspace(ss_[0], ss_[-1], 56)
        segs = 36
        a = np.linspace(0, 2 * np.pi, segs + 1)
        rr = spline(ss_, rs, ss)
        # gathers: radial satin folds, strongest at the ankle and knee bands, soft long folds on the puffs
        g = 0.6 * np.exp(-((ss - 0.06) / 0.04) ** 2) + 0.5 * np.exp(-((ss - SHIN_LEN) / 0.045) ** 2) + 0.2
        R = rr[:, None] * (1 + 0.085 * g[:, None] * np.cos(7 * a[None] + 2.4 * ss[:, None]))
        R += 0.004 * np.sin(ss * 55)[:, None] * (1 - g[:, None])
        # calf and seat bulge toward the back of the leg
        back = 0.012 * np.exp(-((ss - 0.2) / 0.07) ** 2) + (0.02 if rear else 0.01) * np.exp(-((ss - 0.72) / 0.12) ** 2)
        sd = (knee - ankle) / np.linalg.norm(knee - ankle)
        td = (hip - knee) / np.linalg.norm(hip - knee)
        th_s, th_t = math.atan2(-sd[1], sd[2]), math.atan2(-td[1], td[2])  # tilt from vertical (+ = leaning forward)
        V = np.zeros((len(ss), segs + 1, 3))
        for j, s in enumerate(ss):
            c = ankle + sd * s if s <= SHIN_LEN else knee + td * (s - SHIN_LEN)
            th = th_s + (th_t - th_s) * float(smooth(s, SHIN_LEN - 0.07, SHIN_LEN + 0.07))
            nb = np.array([0, math.cos(th), math.sin(th)])  # "back" of the leg, perpendicular to the leg axis
            ox = R[j] * np.cos(a)
            ob = R[j] * np.sin(a) * 1.08 + back[j] * (0.5 + 0.5 * np.sin(a))
            V[j] = c[None] + np.outer(ox, [1, 0, 0]) + np.outer(ob, nb)
        uvs = np.c_[(a[None] * rr[:, None]).ravel() / TU, (np.repeat(ss, segs + 1) / LEG_LEN)]
        o = mesh_obj(name, V.reshape(-1, 3), grid_faces(len(ss), segs + 1, flip=True), uvs)
        return o

    def fur_band(name, center, axis, major, minor, kind='cuff', segs=(20, 6)):
        o = add_prim(bpy.ops.mesh.primitive_torus_add, major_radius=major, minor_radius=minor, major_segments=segs[0],
                     minor_segments=segs[1], location=tuple(center), rotation=(math.atan2(-axis[1], axis[2]), 0, 0))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=False)
        o.name = name
        o.data.materials.append(M_FURBASE)
        bpy.ops.object.shade_smooth()
        o['shell'] = kind
        return o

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
        pant = trouser('pant_' + k, k)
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
        hip, knee, ankle = (np.array(p) for p in leg_rest(k))
        sd = (knee - ankle) / np.linalg.norm(knee - ankle)
        td = (hip - knee) / np.linalg.norm(hip - knee)
        cuff = fur_band('fur_cuff_' + k, ankle + sd * 0.062, sd, 0.072, 0.026)
        kb = (sd + td) / np.linalg.norm(sd + td)
        kband = fur_band("fur_knee_" + k, knee, kb, 0.086, 0.026, kind="knee", segs=(18, 5))
        leg_objs[k] = [pant, shoe, sole, claw, cuff, kband]

    # -------------------------------------------------------------- rig (BODY_RIG)
    arm = bpy.data.armatures.new('BODY_RIG')
    rig = link(bpy.data.objects.new('BODY_RIG', arm))
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode='EDIT')
    zt = lambda y: float(spline(CLOTH_KY, CLOTH_KZT, y)) - SPINE_BELOW_TOP
    hp = HEAD_PIVOT
    B = {
        'root': (ROOT_HEAD, (ROOT_HEAD[0], ROOT_HEAD[1], ROOT_HEAD[2] + 0.25), None, False),
        'front_hips': (FRONT_HIPS_HEAD, (0, FRONT_HIPS_HEAD[1], FRONT_HIP_Z + 0.15), 'root', False),
        'rear_hips': (REAR_HIPS_HEAD, (0, REAR_HIPS_HEAD[1], REAR_HIP_Z + 0.15), 'root', False),
        'neck': ((hp[0], 0.35, hp[2]), tuple(hp), 'front_hips', False),
    }
    for i, s in enumerate(SPINE):
        y0, y1 = SPINE_Y[i], SPINE_Y[i + 1]
        parent = 'front_hips' if s == SPINE_FRONT[0] else 'rear_hips' if s == SPINE_REAR[0] else SPINE[i - 1]
        B[s] = ((0, y0, zt(y0)), (0, y1, zt(min(y1, CLOTH_KY[-1])) - (0.03 if y1 > CLOTH_KY[-1] else 0)), parent,
                parent == SPINE[i - 1] if i else False)
    for k in LEGS:
        hips = 'front_hips' if k[0] == 'F' else 'rear_hips'
        hip, knee, ankle = leg_rest(k)
        B['thigh_' + k] = (hip, knee, hips, False)
        B['shin_' + k] = (knee, ankle, 'thigh_' + k, True)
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
        hip, knee, ankle = (np.array(p) for p in leg_rest(k))
        for o in objs:
            p = vco(o)

            def proj(a, b_):
                d = b_ - a
                t = np.clip(((p - a) @ d) / (d @ d), 0, 1)
                return t, np.linalg.norm(p - (a + t[:, None] * d[None]), axis=1)
            ts, ds = proj(ankle, knee)
            tt, dt = proj(knee, hip)
            s = np.where(ds <= dt, ts * SHIN_LEN, SHIN_LEN + tt * THIGH_LEN)
            wt = smooth(s, SHIN_LEN - 0.06, SHIN_LEN + 0.06)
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
    add_fur(tail, 700, 0.34, clump=0.5, rough=0.02)  # (dep) about twice as fluffy

    sock = link(bpy.data.objects.new('HEAD_SOCKET', None))
    sock.parent = rig
    sock.parent_type = 'BONE'
    sock.parent_bone = 'neck'
    bpy.context.view_layer.update()
    sock.matrix_world = Matrix.Translation(HEAD_PIVOT)
    bpy.context.view_layer.update()
    return {'rig': rig, 'socket': sock, 'spine_weights': spine_weights, 'hem': hem_lines, 'furbase': M_FURBASE}
