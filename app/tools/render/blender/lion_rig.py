# Múa lân (spec-mua-lan, W1): head + body -> one real-time lion. Imported by export_lion_glb.py, never run.
#
# Moved from the approved prototypes (scratchpad lion/full/assemble.py, lion/web3d/unify_rig.py):
# - assemble: the head (scale 1.2) rides the body's HEAD_SOCKET (neck bone);
# - one armature (BODY_RIG) drives everything: new bones head_ctrl, jaw, lid_L/R, ear_L/R, horn_pom replace the
#   head's empties; rigid head parts are joined per bone (`head_<bone>`), the cloth, legs and their fur are one
#   skinned mesh (`lion_body`);
# - fur: particle hair -> alpha hair cards (brows, moustache, chin, ear rims, lashes, crest, tail); the hem fringe,
#   paw cuffs and pompoms get SHELL fur (stacked offset layers `rt_shell_<colour>_<k>`, alpha-cut harder outward)
#   with cards only along their silhouette (the hem's and cuffs' lower edge, around the pompoms);
# - glTF-friendly materials (lid colours and AO baked into the `AO` colour attribute, the fabric bump -> normal map);
# - AO baked per vertex (ray cast at rest) into the `AO` colour attribute (exported as COLOR_0);
# - the lì xì: mesh node `lixi`, parented to the jaw bone and posed in the shut mouth (the runtime hides/shows it).
import math
import os
import random

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, kdtree
from mathutils.bvhtree import BVHTree

import lion_head

EMPTY_BONE = {'HEAD': 'head_ctrl', 'JAW': 'jaw', 'LID_L': 'lid_L', 'LID_R': 'lid_R', 'EAR_L': 'ear_L', 'EAR_R': 'ear_R'}
HEAD_SCALE = 1.2
SHELLS = {'hem': (6, 0.030), 'cuff': (5, 0.022), 'knee': (4, 0.02), 'pompom': (6, None)}  # layers, thickness (pompom: 0.8 r)


def srgb(h):
    return lion_head.srgb(h)


def assemble(head, sock):
    H = head['HEAD']
    H.scale = (HEAD_SCALE,) * 3
    H.parent = sock
    H.matrix_parent_inverse = sock.matrix_world.inverted()
    bpy.context.view_layer.update()


def mouth_target(head):
    """Where the lì xì sits in the shut mouth (world, rest pose): in front of the lower lip, top edge tucked in."""
    lip = head['parts'][lion_head.LOWER_LIP]
    mw = lip.matrix_world
    pts = [mw @ v.co for v in lip.data.vertices]
    front = min(pts, key=lambda p: p.y)
    top_z = max(p.z for p in pts if p.y < front.y + 0.05)
    return Vector((front.x, front.y - 0.03, top_z - 0.11)), front, top_z


# ---------------------------------------------------------------------------------------------- textures
def _save_png(name, rgba, outdir):
    """rgba: top row first, linear RGB (encoded to sRGB here: an 8-bit colour image), straight alpha."""
    h, w = rgba.shape[:2]
    px = np.array(rgba[::-1], np.float32)
    c = np.clip(px[..., :3], 0, 1)
    px[..., :3] = np.where(c <= 0.0031308, 12.92 * c, 1.055 * np.power(c, 1 / 2.4) - 0.055)
    im = bpy.data.images.new(name, w, h, alpha=True)
    im.pixels.foreach_set(np.ascontiguousarray(px).ravel())
    im.filepath_raw = os.path.join(outdir, name + '.png')
    im.file_format = 'PNG'
    im.save()
    im.source = 'FILE'
    im.reload()
    im.pack()
    return im


def tuft(size, strands, seed):
    """One soft tuft: alpha + luminance, root at row 0 (bottom of the card), tips at the top."""
    r = np.random.default_rng(seed)
    a = np.zeros((size, size), np.float32)
    lum = np.zeros((size, size), np.float32)
    yy, xx = np.mgrid[0:21, 0:21] - 10
    for _ in range(strands):
        x0 = r.uniform(0.08, 0.92)
        lean = r.uniform(-0.1, 0.1)
        bend = r.uniform(-0.1, 0.1)
        length = r.uniform(0.6, 0.98)
        w0 = r.uniform(3.0, 5.0)
        br = r.uniform(0.84, 1.0)
        for t in np.linspace(0, 1, 120):
            v = t * length
            x = x0 + (lean * t + bend * t * t) * (1 - 0.5 * abs(x0 - 0.5))
            px, py = x * (size - 1), v * (size - 1)
            rad = max(0.8, w0 * (1 - t) ** 0.7)
            k = np.clip((rad + 1.4 - np.sqrt((xx - (px - round(px))) ** 2 + (yy - (py - round(py))) ** 2)) / 2.2, 0, 1)
            cx, cy = int(round(px)), int(round(py))
            x1, x2, y1, y2 = cx - 10, cx + 11, cy - 10, cy + 11
            if x1 < 0 or y1 < 0 or x2 > size or y2 > size:
                continue
            sub = a[y1:y2, x1:x2]
            lum[y1:y2, x1:x2] = np.where(k > sub, br, lum[y1:y2, x1:x2])
            a[y1:y2, x1:x2] = np.maximum(sub, k)
    return a, lum


def strand_field(size=512, n=2400, seed=11):
    """Tileable shell-fur field: alpha = strand height tapering toward its centre (outer shells keep only tips)."""
    r = np.random.default_rng(seed)
    alpha = np.zeros((size, size), np.float32)
    lum = np.ones((size, size), np.float32) * 0.9
    for _ in range(n):
        cx, cy = r.uniform(0, size, 2)
        rad = r.uniform(4.0, 8.0)
        hgt = r.uniform(0.25, 1.0) ** 0.6
        br = r.uniform(0.82, 1.0)
        R = int(rad) + 2
        xs = np.arange(int(cx) - R, int(cx) + R + 1)
        ys = np.arange(int(cy) - R, int(cy) + R + 1)
        X, Y = np.meshgrid(xs, ys)
        d = np.hypot(X + 0.5 - cx, Y + 0.5 - cy) / rad
        v = hgt * np.sqrt(np.clip(1 - d * d, 0, 1))
        Xi, Yi = X % size, Y % size
        cur = alpha[Yi, Xi]
        sel = v > cur
        alpha[Yi[sel], Xi[sel]] = v[sel]
        lum[Yi[sel], Xi[sel]] = br * (0.85 + 0.15 * (1 - d[sel]))
    return alpha, lum


# ---------------------------------------------------------------------------------------------- main
def unify(body, head, outdir):
    random.seed(7)
    rng = np.random.default_rng(7)
    scene = bpy.context.scene
    rig = body['rig']
    spine_weights = body['spine_weights']
    os.makedirs(outdir, exist_ok=True)

    target, lip_front, lip_top = mouth_target(head)
    for b in rig.pose.bones:
        b.rotation_mode = 'XYZ'
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    EW = {n: bpy.data.objects[n].matrix_world.copy() for n in list(EMPTY_BONE) + ['HEAD_SOCKET']}
    POM_HORN = bpy.data.objects['pompom_horn'].matrix_world.translation.copy()

    def bone_of(o):
        if 'bone' in o:
            return o['bone']
        if o.name == 'pompom_horn':
            return 'horn_pom'
        p = o.parent
        while p is not None:
            if p.name in EMPTY_BONE:
                return EMPTY_BONE[p.name]
            p = p.parent
        return None

    # ---------------------------------------------------------------- fur textures and materials
    TUFTS = [tuft(384, 260, seed=i) for i in range(4)]
    FURMAT = {}

    def card_material(root, tip):
        key = tuple(round(c, 2) for c in list(root[:3]) + list(tip[:3]))
        if key in FURMAT:
            return FURMAT[key]
        name = 'rt_fur_%d' % len(FURMAT)
        size = 384
        img = np.zeros((size * 2, size * 2, 4), np.float32)
        v = np.linspace(0, 1, size)[:, None]
        ao = 0.72 + 0.28 * np.clip(v / 0.35, 0, 1)
        r0, t0 = np.array(root[:3]), np.array(tip[:3])
        grad = r0[None, None, :] * (1 - v[..., None]) + t0[None, None, :] * v[..., None]
        for i, (a, lum) in enumerate(TUFTS):
            ox, oy = (i % 2) * size, (i // 2) * size
            lumf = np.where(a > 0.02, lum, 0.92)  # colour under transparent texels too: no dark fringes when filtered
            img[oy:oy + size, ox:ox + size, :3] = grad * (lumf * ao)[..., None]
            img[oy:oy + size, ox:ox + size, 3] = a
        im = _save_png(name, img[::-1], outdir)  # row 0 of `img` = root = v 0 (bottom of the image)
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        nt = m.node_tree
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        tx = nt.nodes.new('ShaderNodeTexImage')
        tx.image = im
        nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
        rd = nt.nodes.new('ShaderNodeMath')
        rd.operation = 'ROUND'
        nt.links.new(tx.outputs['Alpha'], rd.inputs[0])
        nt.links.new(rd.outputs[0], b.inputs['Alpha'])
        b.inputs['Roughness'].default_value = 0.8
        b.inputs['Sheen Weight'].default_value = 0.5
        b.inputs['Specular IOR Level'].default_value = 0.2
        m.use_backface_culling = False
        FURMAT[key] = m
        return m

    FIELD = strand_field()
    SHELLMAT = {}

    def shell_materials(cname, root, tip, n):
        """n materials rt_shell_<cname>_<k> (k = 1 inner … n outer); alpha cutoffs are patched into the GLB."""
        if cname in SHELLMAT:
            return SHELLMAT[cname]
        a, lum = FIELD
        t0 = np.array(tip[:3])
        rgba = np.zeros(a.shape + (4,), np.float32)
        rgba[..., :3] = t0[None, None, :] * lum[..., None]
        rgba[..., 3] = a
        im = _save_png('rt_shell_' + cname, rgba, outdir)
        mats = []
        for k in range(1, n + 1):
            m = bpy.data.materials.new('rt_shell_%s_%d' % (cname, k))
            m.use_nodes = True
            nt = m.node_tree
            b = next(nn for nn in nt.nodes if nn.type == 'BSDF_PRINCIPLED')
            tx = nt.nodes.new('ShaderNodeTexImage')
            tx.image = im
            nt.links.new(tx.outputs['Color'], b.inputs['Base Color'])
            nt.links.new(tx.outputs['Alpha'], b.inputs['Alpha'])
            b.inputs['Roughness'].default_value = 0.85
            b.inputs['Sheen Weight'].default_value = 0.5
            b.inputs['Specular IOR Level'].default_value = 0.15
            mats.append(m)
        SHELLMAT[cname] = (mats, list(root), list(tip))
        return SHELLMAT[cname]

    WHITE = (srgb('#F1E7DE'), srgb('#FFFFFF'))

    # ---------------------------------------------------------------- particle hair -> cards
    FUR_PLAN = {'fur_tail': (0.6, 2, 'sphere'), 'fur_crest': (0.6, 1, 'up'),
                'lid_l_shell': (0.35, 1, 'surface'), 'lid_r_shell': (0.35, 1, 'surface')}
    DEFAULT_PLAN = (0.3, 1, 'surface')
    cards = {}

    def add_card_geo(tgt, mat, verts, faces, uvs, nrm, weights=None):
        d = cards.setdefault(tgt, {}).setdefault(mat, {'v': [], 'f': [], 'uv': [], 'n': [], 'w': []})
        base = len(d['v'])
        d['v'] += verts
        d['f'] += [tuple(base + i for i in f) for f in faces]
        d['uv'] += uvs
        d['n'] += nrm
        if weights is not None:
            d['w'] += [weights] * len(verts)

    def card(tgt, mat, sel, W, n, wts=None, segs=None):
        """Two crossed quads along the polyline `sel` (root first), width W, shading normal n."""
        segs = len(sel) - 1
        d = (sel[-1] - sel[0]).normalized()
        rv = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1)))
        w1 = d.cross(rv)
        if w1.length < 1e-4:
            w1 = d.orthogonal()
        w1.normalize()
        w2 = d.cross(w1).normalized()
        tile = random.randrange(4)
        ou, ov = (tile % 2) * 0.5, (tile // 2) * 0.5
        for wv in (w1, w2):
            verts, uvs = [], []
            for si, s in enumerate(sel):
                tv = si / segs
                verts += [s - wv * W * 0.5, s + wv * W * 0.5]
                uvs += [(ou + 0.01, ov + 0.01 + tv * 0.48), (ou + 0.49, ov + 0.01 + tv * 0.48)]
            faces = [(2 * k, 2 * k + 1, 2 * k + 3, 2 * k + 2) for k in range(segs)]
            add_card_geo(tgt, mat, verts, faces, uvs, [n] * len(verts), wts)

    def src_colours(o, st):
        smat = o.material_slots[st.material - 1].material if 0 < st.material <= len(o.material_slots) else None
        if smat and smat.use_nodes:
            rp = next((n for n in smat.node_tree.nodes if n.type == 'VALTORGB'), None)
            if rp:
                return list(rp.color_ramp.elements[0].color), list(rp.color_ramp.elements[-1].color)
        return list(WHITE[0]), list(WHITE[1])

    for o in [o for o in bpy.data.objects if o.type == 'MESH' and len(o.particle_systems)]:
        e = o.evaluated_get(dg)
        mw = e.matrix_world
        emesh = e.to_mesh()
        wverts = [mw @ v.co for v in emesh.vertices]
        bvh = BVHTree.FromPolygons(wverts, [tuple(p.vertices) for p in emesh.polygons])
        centroid = sum(wverts, Vector()) / len(wverts)
        kd = kdtree.KDTree(len(wverts))
        for i, v in enumerate(wverts):
            kd.insert(v, i)
        kd.balance()
        area = sum(p.area for p in emesh.polygons) * (mw.to_scale()[0] ** 2)
        tgt = bone_of(o)
        vg_names = {g.index: g.name for g in o.vertex_groups}
        vweights = None
        if tgt is None:
            vweights = [{vg_names[g.group]: g.weight for g in v.groups if g.group in vg_names and vg_names[g.group] != 'furmask'}
                        for v in o.data.vertices]
        keep, segs, mode = FUR_PLAN.get(o.name, DEFAULT_PLAN)
        for pi, psys in enumerate(e.particle_systems):
            mod = [m for m in e.modifiers if m.type == 'PARTICLE_SYSTEM'][pi]
            mat = card_material(*src_colours(o, psys.settings))
            parts = list(psys.particles)
            n_keep = max(1, int(len(parts) * keep))
            idx = rng.choice(len(parts), n_keep, replace=False)
            spacing = math.sqrt(max(area, 1e-6) / n_keep)
            for j in idx:
                p = parts[j]
                keys = [mw @ k.co_object(e, mod, p) for k in p.hair_keys]
                if len(keys) < 2:
                    continue
                L = sum((keys[i + 1] - keys[i]).length for i in range(len(keys) - 1))
                if L < 1e-4:
                    continue
                sel = [keys[round(t * (len(keys) - 1))] for t in np.linspace(0, 1, segs + 1)]
                d = (sel[-1] - sel[0]).normalized()
                sel = [s - d * 0.15 * L for s in sel]
                W = min(max(spacing * 2.6, L * 0.5), L * 1.1)
                root = keys[0]
                if mode == 'surface':
                    hit = bvh.find_nearest(root)
                    n = hit[1] if hit[0] is not None else (root - centroid)
                elif mode == 'sphere':
                    n = root - centroid
                else:  # up
                    n = Vector((0, 0, 1)) + (root - centroid) * 0.5
                n = n.normalized() if n.length > 1e-6 else Vector((0, 0, 1))
                wts = None
                if tgt is None:
                    _, vi, _ = kd.find(root)
                    wts = vweights[vi]
                card(tgt or '__skin__', mat, sel, W, n, wts)
        e.to_mesh_clear()

    # ---------------------------------------------------------------- materials: glTF-friendly
    lid = bpy.data.materials.get('lid')
    if lid:
        at = next(n for n in lid.node_tree.nodes if n.type == 'ATTRIBUTE')
        rp = next(n for n in lid.node_tree.nodes if n.type == 'VALTORGB')
        for o in bpy.data.objects:
            if o.type == 'MESH' and any(m == lid for m in o.data.materials) and at.attribute_name in o.data.attributes:
                me = o.data
                vals = [d.value for d in me.attributes[at.attribute_name].data]
                ca = me.attributes.new('LIDC', 'FLOAT_COLOR', 'POINT')
                for i, v in enumerate(vals):
                    ca.data[i].color = tuple(rp.color_ramp.evaluate(v)[:3]) + (1.0,)
        b = next(n for n in lid.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        for l in list(b.inputs['Base Color'].links):
            lid.node_tree.links.remove(l)
        cn = lid.node_tree.nodes.new('ShaderNodeVertexColor')  # the AO attribute carries the lid colours
        cn.layer_name = 'AO'
        lid.node_tree.links.new(cn.outputs['Color'], b.inputs['Base Color'])

    fab = bpy.data.materials.get('body-fabric')
    if fab:
        nt = fab.node_tree
        bump = next(n for n in nt.nodes if n.type == 'BUMP')
        htex = bump.inputs['Height'].links[0].from_node
        him = htex.image
        w, h = him.size
        px = np.array(him.pixels[:], np.float32).reshape(h, w, 4)[..., 0]
        s = 6.0
        gx = (np.roll(px, -1, 1) - np.roll(px, 1, 1)) * 0.5 * s
        gy = (np.roll(px, -1, 0) - np.roll(px, 1, 0)) * 0.5 * s
        nrm = np.dstack([-gx, -gy, np.ones_like(px)])
        nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
        img = np.dstack([nrm * 0.5 + 0.5, np.ones_like(px)])
        nim = bpy.data.images.new('body_normal', w, h, alpha=False)
        nim.pixels.foreach_set(img.astype(np.float32).ravel())
        nim.pack()
        nim.colorspace_settings.name = 'Non-Color'
        ntex = nt.nodes.new('ShaderNodeTexImage')
        ntex.image = nim
        if htex.inputs['Vector'].is_linked:
            nt.links.new(htex.inputs['Vector'].links[0].from_socket, ntex.inputs['Vector'])
        nmap = nt.nodes.new('ShaderNodeNormalMap')
        nt.links.new(ntex.outputs['Color'], nmap.inputs['Color'])
        b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        nt.links.new(nmap.outputs['Normal'], b.inputs['Normal'])
        nt.nodes.remove(bump)
        nt.nodes.remove(htex)

    # ---------------------------------------------------------------- strip particles, decimate, apply solidify
    def apply_mod(o, m):
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o]):
            bpy.ops.object.modifier_apply(modifier=m.name)

    DECIMATE = {'body_cloth': 0.26, 'Object_11': 0.4, 'Object_14': 0.4, 'Object_17': 0.4, 'Object_20': 0.4,
                'Object_68': 0.45, 'Object_148': 0.5}
    # the head's other dense trims (rims, horn rings, lip roll): 1100+ triangles each
    for i in (168, 167, 164, 163, 145, 142, 139, 80, 5, 160, 157, 154, 151):
        DECIMATE.setdefault('Object_%d' % i, 0.6)
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        if o.data.users > 1:
            o.data = o.data.copy()
        for m in list(o.modifiers):
            if m.type == 'PARTICLE_SYSTEM':
                o.modifiers.remove(m)
        if o.name in ('fur_tail', 'fur_crest'):
            o.data.materials.clear()
            o.data.materials.append(body['furbase'])
        r = DECIMATE.get(o.name) or (0.4 if o.name.startswith(('pant_', 'shoe_', 'Torus')) else None)
        if r:
            dm = o.modifiers.new('dec', 'DECIMATE')
            dm.ratio = r
            o.modifiers.move(o.modifiers.find(dm.name), 0)
            apply_mod(o, dm)
        for m in list(o.modifiers):
            if m.type == 'SOLIDIFY':
                apply_mod(o, m)
        # drop the head-fur ramp materials (now unused slots) so they never export
        for i in reversed(range(len(o.data.materials))):
            m = o.data.materials[i]
            if m and m.name.startswith('head-fur-'):
                used = any(p.material_index == i for p in o.data.polygons)
                if not used:
                    o.data.materials.pop(index=i)

    # ---------------------------------------------------------------- shell fur (+ silhouette cards)
    def grow_shells(o, n, thick, mats):
        """Adds n offset copies of o's faces (vertex groups and UVs kept); layer k gets mats[k-1]."""
        me = o.data
        base_slot = len(me.materials)
        for m in mats:
            me.materials.append(m)
        bm = bmesh.new()
        bm.from_mesh(me)
        bm.normal_update()
        orig = list(bm.faces)
        orig_v = list(bm.verts)
        nrm = {v: v.normal.copy() for v in orig_v}
        for k in range(1, n + 1):
            d = thick * (k / n) ** 0.85
            ret = bmesh.ops.duplicate(bm, geom=orig + orig_v)
            vmap, fmap = ret['vert_map'], ret['face_map']
            for v0 in orig_v:
                vmap[v0].co = v0.co + nrm[v0] * d
            for f0 in orig:
                fmap[f0].material_index = base_slot + k - 1
        bm.to_mesh(me)
        bm.free()
        me.update()

    for o in [o for o in bpy.data.objects if o.type == 'MESH' and 'shell' in o]:
        kind = o['shell']
        n, thick = SHELLS[kind]
        if kind == 'pompom':
            r = max(o.dimensions) / 2 / max(o.matrix_world.to_scale())
            thick = r * 0.8
            root, tip = srgb(o['fur_root']), srgb(o['fur_tip'])
            cname = 'red' if o.name == 'pompom_horn' else 'pink'
        else:
            root, tip = WHITE
            cname = 'white'
        mats, _, _ = shell_materials(cname, root, tip, n)
        # base layer colour = root of the fluff
        bm_ = o.data.materials[0]
        bb = next(nn for nn in bm_.node_tree.nodes if nn.type == 'BSDF_PRINCIPLED')
        bb.inputs['Base Color'].default_value = tuple(root[:3]) + (1,)
        grow_shells(o, n, thick, mats)
        cm = card_material(root, tip)
        mw = o.matrix_world
        if kind == 'pompom':
            c = mw.translation.copy()
            R = r * max(mw.to_scale())
            tgt = bone_of(o)
            for i in range(30):
                u = Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1))).normalized()
                L = R * random.uniform(0.75, 1.05)
                p0 = c + u * R * 0.85
                card(tgt, cm, [p0, p0 + u * L], L * 0.9, u)
    # hem: hanging cards along the lower edge of each roll
    for side, (bottom, out) in body['hem'].items():
        outv = Vector(out.tolist())
        for j in range(len(bottom)):
            for _ in range(3):
                p0 = Vector(bottom[j].tolist()) + Vector((0, random.uniform(-0.012, 0.012), 0.022)) + outv * random.uniform(0.0, 0.025)
                dirn = (Vector((0, 0, -1)) + outv * random.uniform(0.15, 0.5) + Vector((0, random.uniform(-0.2, 0.2), 0))).normalized()
                L = random.uniform(0.045, 0.08)
                wts = {k: float(v[0]) for k, v in spine_weights(np.array([p0.y])).items() if v[0] > 1e-3}
                card("__skin__", card_material(*WHITE), [p0, p0 + dirn * L * 0.5, p0 + dirn * L], L * 0.6,
                     (outv - Vector((0, 0, 0.3))).normalized(), wts)
    # cuffs: short cards around their lower edge
    for k in ('FL', 'FR', 'RL', 'RR'):
        cobj = bpy.data.objects['fur_cuff_' + k]
        c = cobj.matrix_world.translation if cobj.matrix_world.translation.length > 0 else None
        vs = [cobj.matrix_world @ v.co for v in cobj.data.vertices]
        cx = sum((v for v in vs), Vector()) / len(vs)
        for i in range(16):
            a = 2 * math.pi * (i + random.uniform(-0.3, 0.3)) / 16
            outv = Vector((math.cos(a), math.sin(a), 0))
            p0 = Vector((cx.x, cx.y, cx.z - 0.004)) + outv * 0.09  # (dep) the ankle cuff follows the shin
            dirn = (outv * 0.6 + Vector((0, 0, -1))).normalized()
            L = random.uniform(0.035, 0.05)
            card('__skin__', card_material(*WHITE), [p0, p0 + dirn * L], L * 0.9, outv, {'shin_' + k: 1.0})

    # ---------------------------------------------------------------- new bones
    bpy.context.view_layer.objects.active = rig
    for o in bpy.context.selected_objects:
        o.select_set(False)
    rig.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    eb = rig.data.edit_bones

    def new_bone(name, pos, parent, mat=None, length=0.06):
        b = eb.new(name)
        b.head = pos
        b.tail = pos + Vector((0, length, 0))
        b.roll = 0
        if mat is not None:
            m = mat.to_3x3().normalized().to_4x4()
            m.translation = pos
            b.matrix = m
        b.parent = eb[parent]
        b.use_deform = False
        return b

    new_bone('head_ctrl', EW['HEAD_SOCKET'].translation.copy(), 'neck', length=0.1)
    new_bone('jaw', EW['JAW'].translation.copy(), 'head_ctrl')
    new_bone('lid_L', EW['LID_L'].translation.copy(), 'head_ctrl', mat=EW['LID_L'], length=0.04)
    new_bone('lid_R', EW['LID_R'].translation.copy(), 'head_ctrl', mat=EW['LID_R'], length=0.04)
    new_bone('ear_L', EW['EAR_L'].translation.copy(), 'head_ctrl')
    new_bone('ear_R', EW['EAR_R'].translation.copy(), 'head_ctrl')
    new_bone('horn_pom', POM_HORN.copy(), 'head_ctrl', length=0.04)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.context.view_layer.update()

    # ---------------------------------------------------------------- rigid head parts: bake world, join per bone
    groups = {}
    for o in list(bpy.data.objects):
        if o.type != 'MESH':
            continue
        bn = bone_of(o)
        if bn is None:
            continue
        mw = o.matrix_world.copy()
        o.parent = None
        o.data.transform(mw)
        o.matrix_world = Matrix.Identity(4)
        groups.setdefault(bn, []).append(o)

    def build_card_obj(name, tgt):
        objs = []
        for mat, d in cards.get(tgt, {}).items():
            me = bpy.data.meshes.new(name)
            me.from_pydata([tuple(v) for v in d['v']], [], d['f'])
            uvl = me.uv_layers.new(name='UVMap')
            for poly in me.polygons:
                for li in poly.loop_indices:
                    uvl.data[li].uv = d['uv'][me.loops[li].vertex_index]
            me.materials.append(mat)
            me.normals_split_custom_set_from_vertices([tuple(n) for n in d['n']])
            ob = bpy.data.objects.new(name, me)
            scene.collection.objects.link(ob)
            if d['w']:
                for vi, wd in enumerate(d['w']):
                    for g, wv in wd.items():
                        vg = ob.vertex_groups.get(g) or ob.vertex_groups.new(name=g)
                        vg.add([vi], wv, 'REPLACE')
            objs.append(ob)
        return objs

    def join(objs, name):
        objs = [o for o in objs if o]
        if not objs:
            return None
        with bpy.context.temp_override(active_object=objs[0], object=objs[0], selected_objects=objs,
                                       selected_editable_objects=objs):
            bpy.ops.object.join()
        objs[0].name = name
        objs[0].data.name = name
        return objs[0]

    for bn, objs in groups.items():
        objs += build_card_obj('cards_' + bn, bn)
        j = join(objs, 'head_' + bn)
        for g in list(j.vertex_groups):
            j.vertex_groups.remove(g)
        j.parent = rig
        j.parent_type = 'BONE'
        j.parent_bone = bn
        bpy.context.view_layer.update()
        j.matrix_world = Matrix.Identity(4)

    # ---------------------------------------------------------------- skinned body
    bodyparts = [o for o in bpy.data.objects if o.type == 'MESH' and o.parent == rig and o.parent_type == 'OBJECT']
    for o in bodyparts:
        mw = o.matrix_world.copy()
        if mw != Matrix.Identity(4):
            o.data.transform(mw)
            o.matrix_world = Matrix.Identity(4)
    skin_cards = build_card_obj('cards_body', '__skin__')
    for c in skin_cards:
        c.parent = rig
        am = c.modifiers.new('rig', 'ARMATURE')
        am.object = rig
    bodyj = join(bodyparts + skin_cards, 'lion_body')
    for m in [m for m in bodyj.modifiers if m.type == 'ARMATURE'][1:]:
        bodyj.modifiers.remove(m)
    for g in list(bodyj.vertex_groups):
        if g.name not in rig.data.bones:
            bodyj.vertex_groups.remove(g)

    # ---------------------------------------------------------------- dedupe materials (never the shell layers)
    def mat_key(m):
        if not m or not m.use_nodes or m.name.startswith('rt_shell'):
            return None
        b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
        if not b:
            return None
        im = None
        if b.inputs['Base Color'].is_linked:
            fn = b.inputs['Base Color'].links[0].from_node
            im = fn.image.name if fn.type == 'TEX_IMAGE' and fn.image else fn.bl_idname
        return (im, tuple(round(c, 3) for c in b.inputs['Base Color'].default_value), round(b.inputs['Roughness'].default_value, 3),
                round(b.inputs['Sheen Weight'].default_value, 3), round(b.inputs['Coat Weight'].default_value, 3),
                round(b.inputs['Metallic'].default_value, 3), b.inputs['Normal'].is_linked, b.inputs['Alpha'].is_linked)

    canon = {}
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        me = o.data
        uniq, remap = [], []
        for m in list(me.materials):
            k = mat_key(m)
            c = canon.setdefault(k, m) if k else m
            if c not in uniq:
                uniq.append(c)
            remap.append(uniq.index(c))
        mi = np.empty(len(me.polygons), np.int32)
        me.polygons.foreach_get('material_index', mi)
        if remap:
            mi = np.array(remap, np.int32)[np.clip(mi, 0, len(remap) - 1)]
        me.materials.clear()
        for m in uniq:
            me.materials.append(m)
        me.polygons.foreach_set('material_index', mi)
        me.update()

    # ---------------------------------------------------------------- remove empties
    for o in list(bpy.data.objects):
        if o.type == 'EMPTY':
            bpy.data.objects.remove(o, do_unlink=True)

    lixi = make_lixi(rig, target)
    bake_ao([o for o in bpy.data.objects if o.type == 'MESH' and o != lixi])
    return {'lixi_target': target, 'lip_front': lip_front}


# ---------------------------------------------------------------------------------------------- lì xì
def make_lixi(rig, target):
    """The red envelope (no money, no text): satin red with a gold band and a gold plum blossom."""
    def pmat(name, hexc, rough, metal=0.0, sheen=0.0):
        m = bpy.data.materials.new(name)
        m.use_nodes = True
        b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Base Color'].default_value = srgb(hexc)
        b.inputs['Roughness'].default_value = rough
        b.inputs['Metallic'].default_value = metal
        b.inputs['Sheen Weight'].default_value = sheen
        return m

    red = pmat('lixi_red', '#D81A22', 0.45, sheen=0.4)
    gold = pmat('lixi_gold', '#F2B428', 0.3, metal=0.85)
    W, T, H = 0.16, 0.02, 0.23
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * W, v.co.y * T, v.co.z * H))
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=0.006, segments=3, affect='EDGES')
    for f in bm.faces:
        f.material_index = 0
        f.smooth = True
    # gold band near the top
    ret = bmesh.ops.create_cube(bm, size=1.0)
    for v in ret['verts']:
        v.co = Vector((v.co.x * (W + 0.002), v.co.y * (T + 0.003), v.co.z * 0.018 + H * 0.3))
    for f in {f for v in ret['verts'] for f in v.link_faces}:
        f.material_index = 1
    # plum blossom on the front face (-Y)
    for i in range(6):
        if i < 5:
            a = 2 * math.pi * i / 5 + math.pi / 2
            c = Vector((0.022 * math.cos(a), -T / 2 - 0.002, -0.02 + 0.022 * math.sin(a)))
            r = 0.014
        else:
            c, r = Vector((0, -T / 2 - 0.004, -0.02)), 0.009
        ret = bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=6, radius=1.0)
        for v in ret['verts']:
            v.co = c + Vector((v.co.x * r, v.co.y * 0.004, v.co.z * r))
        for f in {f for v in ret['verts'] for f in v.link_faces}:
            f.material_index = 1
            f.smooth = True
    me = bpy.data.meshes.new('lixi')
    bm.to_mesh(me)
    bm.free()
    me.materials.append(red)
    me.materials.append(gold)
    o = bpy.data.objects.new('lixi', me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = rig
    o.parent_type = 'BONE'
    o.parent_bone = 'jaw'
    bpy.context.view_layer.update()
    o.matrix_world = Matrix.Translation(target) @ Matrix.Rotation(math.radians(-8), 4, 'X')
    return o


# ---------------------------------------------------------------------------------------------- AO
def bake_ao(objs, rays=14, dist=0.22, strength=0.8):
    """Per-vertex ambient occlusion at rest into the `AO` colour attribute (times the lid colours, shell layer
    brightness). Occluders: every opaque face (not cards, not shell layers)."""
    t0 = __import__('time').time()
    occ_v, occ_f = [], []
    for o in objs:
        me = o.data
        mw = o.matrix_world
        mats = [m.name if m else '' for m in me.materials]
        base = len(occ_v)
        occ_v += [mw @ v.co for v in me.vertices]
        for p in me.polygons:
            mn = mats[p.material_index] if p.material_index < len(mats) else ''
            if mn.startswith(('rt_fur', 'rt_shell')):
                continue
            occ_f.append(tuple(base + i for i in p.vertices))
    bvh = BVHTree.FromPolygons(occ_v, occ_f)
    rng = np.random.default_rng(3)
    # cosine-weighted hemisphere directions (z-up), rotated per vertex
    u1, u2 = rng.random(rays), rng.random(rays)
    dirs = np.c_[np.sqrt(u1) * np.cos(2 * np.pi * u2), np.sqrt(u1) * np.sin(2 * np.pi * u2), np.sqrt(1 - u1)]
    for o in objs:
        me = o.data
        mw = o.matrix_world
        n3 = mw.to_3x3().inverted().transposed()
        mats = [m.name if m else '' for m in me.materials]
        vmat = np.zeros(len(me.vertices), np.int32)
        for p in me.polygons:
            for vi in p.vertices:
                vmat[vi] = p.material_index
        lidc = me.attributes.get('LIDC')
        lidv = np.ones((len(me.vertices), 4), np.float32)
        if lidc:
            lidc.data.foreach_get('color', lidv.ravel())
        ao = np.ones(len(me.vertices), np.float32)
        tint = np.ones((len(me.vertices), 3), np.float32)
        for i, v in enumerate(me.vertices):
            mn = mats[vmat[i]] if vmat[i] < len(mats) else ''
            if mn.startswith('rt_fur'):
                continue
            p = mw @ v.co
            n = (n3 @ v.normal).normalized()
            t = n.orthogonal().normalized()
            b = n.cross(t)
            hits = 0
            for dx, dy, dz in dirs:
                d = t * dx + b * dy + n * dz
                if bvh.ray_cast(p + n * 0.003, d, dist)[0] is not None:
                    hits += 1
            ao[i] = 1 - strength * hits / rays
            if mn.startswith('rt_shell'):
                k = int(mn.rsplit('_', 1)[1])
                ao[i] *= 0.72 + 0.28 * min(1.0, k / 5)
            if lidc and lidv[i, 3] > 0.5:  # lids rest tucked inside the eye: their rest AO is meaningless
                tint[i] = lidv[i, :3]
                ao[i] = 1.0
        col = me.color_attributes.new('AO', 'FLOAT_COLOR', 'POINT')
        arr = np.c_[tint * ao[:, None], np.ones(len(ao))].astype(np.float32)
        col.data.foreach_set('color', arr.ravel())
        me.color_attributes.active_color = col
        me.color_attributes.render_color_index = me.color_attributes.find('AO')
        if lidc:
            me.attributes.remove(me.attributes['LIDC'])
    print('AO baked in %.1fs' % (__import__('time').time() - t0))
