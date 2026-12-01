# Builds art/lion-dance.blend (Múa lân đón Tết, spec-mua-lan W2): the Tết courtyard (sân đình) in warm afternoon light,
# rendered as parallax plates for the runtime-3D lion (core/three-stage.ts draws the lion with three.js between the
# `mid` and `front` plates), plus the instruments, the lantern meter, the hanging lì xì and the fallback lion sprite.
#
# Run by `npm run art:build -- lion-dance` (tools/render/build.ts), never by hand:
#   blender -b --factory-startup art/src/map-v3.blend --python-exit-code 1 --python build_lion_dance.py -- \
#     --out <tmp>/lion-dance.blend --params <tmp>/params.json --camera <tmp>/camera.json --lion <lion source> \
#     --court <folder with gate.glb and cherry.glb>
# Nothing of the source scene is kept (the court starts from an empty file).
#
# Plates (content/assets.ts › LION_DANCE_PLATES; one Blender scene each, all sharing the same camera and Sun). The
# runtime draws them bottom to top: sky-day | sky-sunset (crossfade) → floor → far → mid → [the three.js lion] → front.
#   - sky-day, sky-sunset: the world alone (opaque);
#   - floor: the Bát Tràng terracotta tiles with scattered peach petals (transparent elsewhere); the sprites live here,
#     so the instruments' contact shadows are baked into the floor;
#   - far: the temple gate (ptdtch "Vietnam Temple Gate", CC-BY; its Hán characters replaced by Vietnamese words),
#     the courtyard walls and the distant trees;
#   - mid: the red posts with Vietnamese câu đối banners, the lantern strings and bunting, the peach tree (Jagobo
#     "Cherry Blossom Trees", CC-BY, recoloured to peach-blossom pink and filled out), the kumquat tree, and the
#     bamboo pole whose arm holds the lì xì over the lion;
#   - front: a big lantern edge top-left and a few near petals.
# Every plate but the sky is rendered with the other collections indirect-only, so it keeps their shadows and bounce.
#
# Sprites (all in the `floor` plate's scene; frames `<object>/<state>/00`, rendered in place, full frame):
#   - drum, gong, cymbals: states idle and struck;
#   - lantern-1 … lantern-8 (the energy meter along the high string, left to right): states off and on;
#   - lixi: the hanging red envelope with its short string (hidden at runtime when the lion snaps it);
#   - lion: the fallback lion (when WebGL or the GLB fails), states sleep, stand, hop and bow, posed from the clips of
#     `--lion` (W1's art/lion.blend, or a lion.glb with the same clips; LION_CLIP_POSES names the clip and the moment).
# Layout (`layout.floor`): hit.drum/gong/cymbals (hulls of each instrument), hit.lion (the standing lion),
# hit.lantern-N; anchor.lion (the floor origin under the lion), anchor.lixi (the envelope's centre),
# anchor.drum/gong/cymbals (each one's ground pivot), anchor.lantern-N (each lantern's hanging point: its swing pivot).
# The lion keeps its own frame (origin on the floor, facing -Y) in the GLB and in art/lion.blend; LION_LOCATION,
# LION_YAW_DEG and LION_SCALE place it on the court (camera.json › lion, which three.js applies too: spec-mua-lan-dep).
# The camera is fitted so the standing lion (measured from the source) is LION_HEIGHT_FRAC of the screen height with
# its floor origin at LION_FLOOR_PX; the lì xì is hung where its sprite clears the idle lion's head (place_lixi), and
# the meter lanterns keep off the lion (lantern_params). `--camera` receives the camera.json three.js matches (Blender
# Z-up; see its `note`). Every constant is in Blender world units (metres) unless its name says otherwise.
import json
import math
import os
import random
import sys

import bmesh
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import add_empty, eval_world_verts, hull_object, parse_args  # noqa: E402

DESIGN = [1024, 768]  # set from params in main
RENDER = [2048, 1536]
PLATES = ('sky-day', 'sky-sunset', 'floor', 'far', 'mid', 'front')
CONTENT = ('floor', 'far', 'mid', 'front')
SEED = 7
SAMPLES = 96  # Cycles samples (adaptive, denoised)
SPRITE_SAMPLES = 64

# --- the lion on the court: a runtime transform (camera.json › lion), never baked into the GLB --------------------
# In its own frame the lion faces -Y with its floor origin at (0,0,0) (the body runs back along +Y). Turned by
# LION_YAW_DEG about Blender Z its face looks about 20° off the camera axis (a 3/4 view: both eyes and the mouth face
# the child). three.js applies the same numbers to the live lion, so the plates and the 3D lion cannot drift.
LION_LOCATION = (0.0, 0.0, 0.0)
LION_YAW_DEG = -28.0
LION_SCALE = 1.0
M_LION = Matrix.Translation(LION_LOCATION) @ Matrix.Rotation(math.radians(LION_YAW_DEG), 4, 'Z') @ Matrix.Scale(LION_SCALE, 4)


def lion_world(p):
    """A point of the lion's own frame → Blender world."""
    return M_LION @ Vector(p)


# --- the camera: 3/4 front of the lion, slightly elevated ------------------------------------------------------
CAM_DIR = (-0.72, -0.62, 0.15)  # from the target toward the camera
LENS = 26.0
SENSOR = 36.0
TARGET0 = (0.1, 0.5, 1.38)
CAM_DIST0 = 5.1
LION_HEIGHT_FRAC = 0.5  # spec-mua-lan-dep: the standing lion (its projected rect) is about half the screen height
LION_HEIGHT_MIN_FRAC = 0.45  # spec-mua-lan-dep acceptance: the build fails below this
LION_FLOOR_PX = (556.0, 610.0)  # design px of the lion's floor origin (near the middle bottom)
FIT_PASSES = 60
FIT_SAMPLES = 9  # idle-clip moments sampled for the lì xì and lantern clearances

# --- the lì xì: hanging high above the standing lion's head (the scene's sprite flies to the jaw at the rear-up) -----
LIXI_SIZE = (0.225, 0.025, 0.33)  # stylised (big for a lì xì): the closer camera draws it about as big as before
LIXI_STRING = 0.11  # from the envelope top up to the bamboo arm (short: the arm stays in frame)
LIXI_FWD = 0.1  # the envelope hangs this far ahead of the head top (toward the muzzle, lion frame)
LIXI_HEAD_CLEAR_PX = 16.0  # its sprite keeps this far (design px) above the idle lion's head, ears and pompom
LIXI_TOP_MIN_PX = 6.0  # the arm tip stays at least this far inside the top edge
LIXI_C = (0.0, 0.0, 0.0)  # the envelope's centre (Blender world): set by place_lixi before the court is built
POLE_GROUND = (0.9, 1.9)  # (fwd, right) of the bamboo pole's foot (see ground())
POLE_H_MIN = 2.4

# --- the lantern meter: 8 lanterns on a high string between the two red posts (design px) ----------------------------
LANTERNS = 8
POST_TOP_PX = ((150.0, 80.0), (888.0, 80.0))  # the string ends (the post tops); clear of the Home/Speaker zones; the end lanterns' padded hulls stay under the rect top
POST_DEPTH = 6.4  # their distance from the camera along its view axis
STRING_SAG = 0.2
LANTERN_R = 0.23
LANTERN_DROP = 0.08  # the cord between the string and the lantern's cap
LANTERN_END_PX = 26.0  # the first and last lantern keep this far (design px) from the post tops
LIXI_CLEAR_PX = 62.0  # no lantern within this far (design px) of the lì xì's centre
# A lantern (tassel included) keeps this far (design px) above and beside the standing lion's hull: its tap area is
# padded by hitPad (24) and must stay targetGap (24) from the lion's raw hull (render.ts keeps hit.lion unpadded).
LANTERN_LION_CLEAR_PX = 50.0
LANTERN_IDLE_CLEAR_PX = 6.0  # and this far from the idle lion's head as it sweeps (the lit lanterns stay in sight)

# --- the instruments: design-px boxes (x0, y0, x1, y1), y1 = the ground line; each is fitted into its box -----------
# Padded by hitPad (24) each hull stays inside the interactive rect (x 24…1000, y 66…694) and off the Home/Speaker
# zones; two padded hulls are ≥ 2 × targetGap (48) apart (the raw boxes ≥ 96), and each padded hull is ≥ targetGap from
# the standing lion's raw hull (render.ts keeps hit.lion unpadded). The half-screen lion fills the middle, so the drum
# stands left of it and the gong (back) and the cymbals (front) right of it: nothing hides behind the lion.
BOXES = {
    'drum': (40.0, 440.0, 250.0, 668.0),
    'cymbals': (740.0, 576.0, 990.0, 668.0),
    'gong': (772.0, 280.0, 976.0, 474.0),
}
PLACE_PASSES = 6
YAW = {'drum': -18.0, 'cymbals': 18.0, 'gong': 22.0}  # degrees, turned toward the lion

# --- the fallback lion: each state is a moment of a clip (its name, the share of its length) ---------------------
# Both sources (art/lion.blend: actions on the rig; lion.glb: its animations) are posed by clip, never by frame number.
LION_CLIP_POSES = {'sleep': ('sleep', 0.5), 'stand': ('idle', 0.0), 'hop': ('hop', 0.45), 'bow': ('bow', 0.5)}
LION_STAND_STATE = 'stand'
LION_IDLE_CLIP = 'idle'
LION_JAW_BONE = 'jaw'

# --- Vietnamese words in place of the gate's Hán characters (no Hán characters anywhere) ------------------------
GATE_SIGN = 'CHÚC MỪNG NĂM MỚI'
GATE_BOARDS = (('TẾT', 'ĐẾN'), ('XUÂN', 'VỀ'))  # the left and right side boards of the gate
BANNERS = (('AN', 'KHANG', 'THỊNH', 'VƯỢNG'), ('VẠN', 'SỰ', 'NHƯ', 'Ý'))  # the câu đối on the left and right posts
FONT = 'C:/Windows/Fonts/timesbd.ttf'  # a bold serif with Vietnamese diacritics; Blender's own font otherwise

COLL = {}
LION = {}  # the loaded lion (load_lion): objs, root, states, stand points, idle points, jaw, head top


def fail(msg):
    raise RuntimeError(f'build_lion_dance: {msg}')


def log(msg):
    print(f'build_lion_dance: {msg}')


def srgb(h, a=1.0):
    h = h.lstrip('#')
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple((v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4) for v in c) + (a,)


# ================================================================== scene helpers

def new_coll(name, parent):
    c = bpy.data.collections.new(name)
    parent.children.link(c)
    return c


def put(obj, coll):
    for c in list(obj.users_collection):
        c.objects.unlink(obj)
    coll.objects.link(obj)
    return obj


def mat(name, col, rough=0.6, metal=0.0, emit=None, estr=0.0, sheen=0.0, coat=0.0, sss=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = srgb(col) if isinstance(col, str) else col
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Coat Weight'].default_value = coat
    b.inputs['Subsurface Weight'].default_value = sss
    if emit:
        b.inputs['Emission Color'].default_value = srgb(emit)
        b.inputs['Emission Strength'].default_value = estr
    return m


def mesh_obj(name, bm, coll, material=None, smooth=False):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    if material:
        me.materials.append(material)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    return o


def prim(kind, coll, material=None, smooth=True, **kw):
    getattr(bpy.ops.mesh, f'primitive_{kind}_add')(**kw)
    o = put(bpy.context.object, coll)
    if material:
        o.data.materials.append(material)
    if smooth:
        for p in o.data.polygons:
            p.use_smooth = True
    return o


def box(name, center, size, rot, material, coll, bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    o = mesh_obj(name, bm, coll, material)
    o.location = center
    o.rotation_euler = (0, 0, rot)
    if bevel:
        mod = o.modifiers.new('bevel', 'BEVEL')
        mod.width = bevel
        mod.segments = 3
    return o


def import_glb(path, coll):
    if not os.path.isfile(path):
        fail(f'model missing: {path}')
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for o in new:
        put(o, coll)
    return new


def bounds(objs):
    mn = Vector((1e9,) * 3)
    mx = -mn
    for o in objs:
        if o.type != 'MESH':
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn = Vector(map(min, mn, w))
            mx = Vector(map(max, mx, w))
    return mn, mx


def holder_for(objs, name, coll):
    """Parent the import's roots under one empty so it can be placed and scaled as a unit."""
    h = bpy.data.objects.new(name, None)
    coll.objects.link(h)
    for o in objs:
        if o.parent is None:
            o.parent = h
    return h


def catenary(a, b, sag, n):
    return [a.lerp(b, t) - Vector((0, 0, sag * 4 * t * (1 - t))) for t in (i / (n - 1) for i in range(n))]


def rope(points, radius, material, coll, name='rope'):
    cu = bpy.data.curves.new(name, 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = radius
    cu.bevel_resolution = 2
    sp = cu.splines.new('POLY')
    sp.points.add(len(points) - 1)
    for p, q in zip(sp.points, points):
        p.co = (q.x, q.y, q.z, 1)
    o = bpy.data.objects.new(name, cu)
    coll.objects.link(o)
    cu.materials.append(material)
    return o


def lathe(name, profile, coll, material, segments=48, smooth=True):
    """Revolve (r, z) points around Z."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        ring = [bm.verts.new((r * math.cos(2 * math.pi * k / segments), r * math.sin(2 * math.pi * k / segments), z)) for k in range(segments)]
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            bm.faces.new((a[k], a[(k + 1) % segments], b[(k + 1) % segments], b[k]))
    return mesh_obj(name, bm, coll, material, smooth)


def load_font():
    try:
        return bpy.data.fonts.load(FONT, check_existing=True)
    except Exception as ex:  # noqa: BLE001 — another OS: Blender's own font (it has the Vietnamese letters too)
        log(f'font {FONT} unavailable ({ex}); using Blender\'s default font')
        return None


def text(name, body, size, material, coll, font):
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = body
    if font:
        cu.font = font
    cu.align_x = 'CENTER'
    cu.align_y = 'CENTER'
    cu.size = size
    cu.extrude = 0.004
    cu.space_line = 1.05
    t = bpy.data.objects.new(name, cu)
    coll.objects.link(t)
    cu.materials.append(material)
    return t


# ================================================================== camera

class Cam:
    """The fitted camera, its ground axes and projection to design px."""

    def __init__(self, scene):
        self.scene = scene
        data = bpy.data.cameras.new('CamLion')
        data.lens = LENS
        data.sensor_width = SENSOR
        data.sensor_fit = 'HORIZONTAL'
        data.clip_start = 0.1
        data.clip_end = 400
        self.obj = bpy.data.objects.new('CamLion', data)
        scene.collection.objects.link(self.obj)
        scene.camera = self.obj
        self.dir = Vector(CAM_DIR).normalized()
        self.target = Vector(TARGET0)
        self.dist = CAM_DIST0
        self.place()

    def place(self):
        self.obj.location = self.target + self.dir * self.dist
        self.obj.rotation_euler = (self.target - self.obj.location).to_track_quat('-Z', 'Y').to_euler()
        bpy.context.view_layer.update()

    def project(self, p):
        v = world_to_camera_view(self.scene, self.obj, Vector(p))
        return Vector((v.x * DESIGN[0], (1 - v.y) * DESIGN[1]))

    def fit(self, stand_pts):
        """Distance and target so the standing lion (its projected rect, from `stand_pts`) is LION_HEIGHT_FRAC tall
        with its floor origin at LION_FLOOR_PX."""
        want_h = LION_HEIGHT_FRAC * DESIGN[1]
        origin = lion_world((0, 0, 0))
        for _ in range(FIT_PASSES):
            o, r = self.project(origin), self.rect(stand_pts)
            self.dist *= (r[3] - r[1]) / want_h
            m = self.obj.matrix_world.to_3x3()
            right, up = m.col[0].normalized(), m.col[1].normalized()
            ppm = self.ppm(origin)
            self.target += right * (o.x - LION_FLOOR_PX[0]) / ppm - up * (o.y - LION_FLOOR_PX[1]) / ppm
            self.place()
        o, r = self.project(origin), self.rect(stand_pts)
        log(f'camera fitted: lion floor {o.x:.1f},{o.y:.1f}, standing rect ({r[0]:.0f},{r[1]:.0f})-({r[2]:.0f},{r[3]:.0f}), '
            f'{r[3] - r[1]:.1f} px ({(r[3] - r[1]) / DESIGN[1] * 100:.1f} %), distance {self.dist:.3f}')
        flat = Vector((self.dir.x, self.dir.y, 0)).normalized()
        self.view = -flat  # the ground direction the camera looks along
        self.side = Vector((self.view.y, -self.view.x, 0))  # screen-right on the ground
        self.face_rot = math.atan2(-self.view.x, self.view.y)  # turns a -Y-facing prop toward the camera

    def ppm(self, p):
        """Design px per metre at world point `p` (its depth along the view axis)."""
        m = self.obj.matrix_world.to_3x3()
        depth = (Vector(p) - self.obj.location).dot(-m.col[2].normalized())
        return LENS / SENSOR * DESIGN[0] / depth

    def ground(self, fwd, right, z=0.0):
        """A ground point `fwd` m along the view axis (from the lion's middle) and `right` m to screen-right."""
        mid = lion_world((0, 0.6, 0))
        return Vector((mid.x, mid.y, 0)) + self.view * fwd + self.side * right + Vector((0, 0, z))

    def ray(self, px, py):
        """The camera ray (origin, unit direction) through design px (px, py)."""
        cam = self.obj
        tr, br, bl, tl = [cam.matrix_world @ v for v in cam.data.view_frame(scene=self.scene)]
        u, v = px / DESIGN[0], py / DESIGN[1]
        top = tl.lerp(tr, u)
        bottom = bl.lerp(br, u)
        p = top.lerp(bottom, v)
        return cam.location.copy(), (p - cam.location).normalized()

    def floor_at(self, px, py, z=0.0):
        o, d = self.ray(px, py)
        if abs(d.z) < 1e-6:
            fail(f'the ray through ({px}, {py}) never meets the floor')
        return o + d * ((z - o.z) / d.z)

    def at_depth(self, px, py, depth):
        o, d = self.ray(px, py)
        fwd = -self.obj.matrix_world.to_3x3().col[2].normalized()
        return o + d * (depth / d.dot(fwd))

    def rect(self, pts):
        sp = [self.project(p) for p in pts]
        xs, ys = [p.x for p in sp], [p.y for p in sp]
        return (min(xs), min(ys), max(xs), max(ys))


# ================================================================== worlds and light

def day_world():
    world = bpy.data.worlds.new('sky-day')
    sky_nodes(world, ('#FFE3BC', '#FBD3B0', '#BFD5EE', '#7FB0E4'), '#FFF4EA', 1.0)
    return world


def sunset_world():
    world = bpy.data.worlds.new('sky-sunset')
    sky_nodes(world, ('#FFD08A', '#FFB070', '#F6A0A0', '#B98FD0'), '#FFE6C8', 1.05)
    return world


def sky_nodes(world, stops, cloud, strength):
    """A vertical gradient (horizon → zenith) with soft clouds in a band above the horizon."""
    world.use_nodes = True
    wn = world.node_tree
    bg = next(n for n in wn.nodes if n.type == 'BACKGROUND')
    tc = wn.nodes.new('ShaderNodeTexCoord')
    sep = wn.nodes.new('ShaderNodeSeparateXYZ')
    wn.links.new(tc.outputs['Generated'], sep.inputs['Vector'])
    ramp = wn.nodes.new('ShaderNodeValToRGB')
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.0, srgb(stops[0])
    els[1].position, els[1].color = 0.34, srgb(stops[3])
    e = els.new(0.10)
    e.color = srgb(stops[1])
    e = els.new(0.20)
    e.color = srgb(stops[2])
    wn.links.new(sep.outputs['Z'], ramp.inputs['Fac'])
    noise = wn.nodes.new('ShaderNodeTexNoise')
    noise.inputs['Scale'].default_value = 3.2
    noise.inputs['Detail'].default_value = 6
    noise.inputs['Roughness'].default_value = 0.55
    mapping = wn.nodes.new('ShaderNodeMapping')
    mapping.inputs['Scale'].default_value = (1.0, 1.0, 3.5)
    wn.links.new(tc.outputs['Generated'], mapping.inputs['Vector'])
    wn.links.new(mapping.outputs['Vector'], noise.inputs['Vector'])
    cr = wn.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.56
    cr.color_ramp.elements[0].color = (0, 0, 0, 1)
    cr.color_ramp.elements[1].position = 0.74
    cr.color_ramp.elements[1].color = (1, 1, 1, 1)
    wn.links.new(noise.outputs['Fac'], cr.inputs['Fac'])
    band = wn.nodes.new('ShaderNodeMapRange')
    wn.links.new(sep.outputs['Z'], band.inputs['Value'])
    band.inputs['From Min'].default_value = 0.04
    band.inputs['From Max'].default_value = 0.16
    cm = wn.nodes.new('ShaderNodeMath')
    cm.operation = 'MULTIPLY'
    wn.links.new(cr.outputs['Color'], cm.inputs[0])
    wn.links.new(band.outputs['Result'], cm.inputs[1])
    mix = wn.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    wn.links.new(cm.outputs['Value'], mix.inputs['Factor'])
    wn.links.new(ramp.outputs['Color'], mix.inputs[6])
    mix.inputs[7].default_value = srgb(cloud)
    wn.links.new(mix.outputs[2], bg.inputs['Color'])
    bg.inputs['Strength'].default_value = strength


SUN_ROT = (55.0, 0.0, -30.0)  # degrees: low and warm, from camera-left and a little behind
SUN_COLOR = '#FFDDB2'
SUN_ENERGY = 3.6


def make_sun(scene):
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    scene.collection.objects.link(sun)
    sun.data.energy = SUN_ENERGY
    sun.data.color = srgb(SUN_COLOR)[:3]
    sun.data.angle = math.radians(3)
    sun.rotation_euler = tuple(math.radians(v) for v in SUN_ROT)
    return sun


# ================================================================== floor plate

def build_floor(cam):
    coll = COLL['floor']
    floor = prim('plane', coll, smooth=False, size=80, location=(0, 0, 0))
    floor.name = 'floor'
    fm = bpy.data.materials.new('floor')
    fm.use_nodes = True
    nt = fm.node_tree
    fb = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    ftc = nt.nodes.new('ShaderNodeTexCoord')
    brick = nt.nodes.new('ShaderNodeTexBrick')
    brick.offset = 0.0
    brick.squash = 1.0
    brick.inputs['Scale'].default_value = 1.6
    brick.inputs['Mortar Size'].default_value = 0.012
    brick.inputs['Brick Width'].default_value = 1.0
    brick.inputs['Row Height'].default_value = 1.0
    brick.inputs['Color1'].default_value = srgb('#CC6A48')
    brick.inputs['Color2'].default_value = srgb('#BC5D3E')
    brick.inputs['Mortar'].default_value = srgb('#8E6A52')
    nt.links.new(ftc.outputs['Object'], brick.inputs['Vector'])
    fn = nt.nodes.new('ShaderNodeTexNoise')
    fn.inputs['Scale'].default_value = 1.6
    fn.inputs['Detail'].default_value = 8
    nt.links.new(ftc.outputs['Object'], fn.inputs['Vector'])
    fmix = nt.nodes.new('ShaderNodeMix')
    fmix.data_type = 'RGBA'
    fmix.blend_type = 'MULTIPLY'
    fmix.inputs['Factor'].default_value = 0.35
    nt.links.new(brick.outputs['Color'], fmix.inputs[6])
    nt.links.new(fn.outputs['Color'], fmix.inputs[7])
    nt.links.new(fmix.outputs[2], fb.inputs['Base Color'])
    fb.inputs['Roughness'].default_value = 0.72
    fbump = nt.nodes.new('ShaderNodeBump')
    fbump.inputs['Strength'].default_value = 0.35
    nt.links.new(brick.outputs['Fac'], fbump.inputs['Height'])
    nt.links.new(fbump.outputs['Normal'], fb.inputs['Normal'])
    floor.data.materials.append(fm)

    to_lion = M_LION.inverted()

    def lion_zone(p):  # the lion's footprint mostly clear of petals (a few under it look natural)
        q = to_lion @ Vector((p.x, p.y, 0))
        return abs(q.x) < 0.8 and -1.0 < q.y < 2.7 and random.random() < 0.85

    scatter_petals(cam, coll, 2600, cam.ground(2.0, 0.0), 8.0, 6.0, lion_zone, 'petals_floor')


M_PETAL = None
PETAL_SRC = None


def petal_source():
    global M_PETAL, PETAL_SRC
    if PETAL_SRC is None:
        M_PETAL = mat('petal', '#F7A0C4', rough=0.5, sheen=0.3)
        bm = bmesh.new()
        bmesh.ops.create_circle(bm, cap_ends=True, radius=0.022, segments=8)
        for v in bm.verts:
            v.co.y *= 0.65
        PETAL_SRC = bm
    return PETAL_SRC


def scatter_petals(cam, coll, count, center, rx, ry, keep_out, name, zoff=0.003):
    src = petal_source()
    bm = bmesh.new()
    for _ in range(count):
        p = center + cam.side * random.uniform(-rx, rx) + cam.view * random.uniform(-ry, ry)
        if keep_out and keep_out(p):
            continue
        rot = Matrix.Rotation(random.uniform(0, 6.28), 4, 'Z') @ Matrix.Rotation(random.uniform(-0.3, 0.3), 4, 'X')
        s = random.uniform(0.7, 1.3)
        vs = [bm.verts.new((Matrix.Translation((p.x, p.y, zoff)) @ rot @ Matrix.Scale(s, 4)) @ v.co) for v in src.verts]
        bm.faces.new(vs)
    return mesh_obj(name, bm, coll, M_PETAL)


# ================================================================== far plate

GATE_FWD = 9.5
GATE_RIGHT = 0.6
GATE_SCALE = 1.35
M_GOLD = None


def build_far(cam, court_dir, font):
    coll = COLL['far']
    gate_objs = import_glb(os.path.join(court_dir, 'gate.glb'), coll)
    vietnamese_gate(gate_objs, coll, font)
    gate = holder_for(gate_objs, 'gate', coll)
    gate.scale = (GATE_SCALE,) * 3
    gate.rotation_euler = (0, 0, cam.face_rot)
    gate.location = cam.ground(GATE_FWD, GATE_RIGHT)
    for o in gate_objs:
        for slot in getattr(o, 'material_slots', []):
            m = slot.material
            b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m and m.node_tree else None
            if b:
                b.inputs['Roughness'].default_value = max(0.55, b.inputs['Roughness'].default_value)
                b.inputs['Specular IOR Level'].default_value = 0.35

    m_wall = mat('wall', '#E9D8B4', rough=0.85)
    m_base = mat('wallbase', '#8E5A3C', rough=0.8)
    m_tile = mat('walltile', '#7A3A26', rough=0.6)
    m_medal = mat('medal', '#C8962E', rough=0.45, metal=0.4)
    for sgn in (-1, 1):
        for k in range(2):
            c = cam.ground(GATE_FWD - 0.3 - k * 0.8, sgn * (7.4 + k * 6.0))
            rot = cam.face_rot - sgn * 0.08
            box('wall', c + Vector((0, 0, 1.25)), (6.0, 0.45, 2.5), rot, m_wall, coll)
            box('wallbase', c + Vector((0, 0, 0.25)), (6.05, 0.5, 0.5), rot, m_base, coll)
            box('walltile', c + Vector((0, 0, 2.62)), (6.3, 0.9, 0.22), rot, m_tile, coll, bevel=0.03)
            for j in (-1.5, 1.5):
                med = prim('cylinder', coll, m_medal, radius=0.38, depth=0.06, vertices=40)
                med.rotation_euler = (math.pi / 2, 0, rot)
                med.location = c + cam.side * j - cam.view * 0.26 + Vector((0, 0, 1.4))
    distant_trees(cam, coll)


def vietnamese_gate(gate_objs, coll, font):
    """The gate model carries Hán characters (gold meshes) on its sign and its two side boards: they are removed and
    Vietnamese words are set in their place (gate-local coordinates; the gate's front faces -Y)."""
    gold_name = 'Opaque(226,177,83)'
    # The sign over the gateway (y ≈ -0.85, z 3.33…3.78; its frame is the widest gold mesh there) and the two side
    # boards (x ±1.91…2.54, z 0.18…2.02, y ≈ -0.055; their frames are the tallest gold meshes there).
    sign_frame = board_frames = None
    sign_chars, board_chars = [], []
    for o in gate_objs:
        if o.type != 'MESH' or gold_name not in o.name:
            continue
        mn, mx = bounds([o])
        w, h = mx.x - mn.x, mx.z - mn.z
        if mn.y < -0.75 and 3.2 < mn.z < 3.9:
            if w > 2.0:
                sign_frame = o
            else:
                sign_chars.append(o)
        elif abs(mn.y + 0.06) < 0.02 and mx.z < 2.1 and 1.8 < abs((mn.x + mx.x) / 2) < 2.6:
            if h > 1.5:
                board_frames = (board_frames or []) + [o]
            else:
                board_chars.append(o)
    if sign_frame is None or not board_frames or len(board_frames) != 2 or not sign_chars or not board_chars:
        fail(f'gate.glb: the sign or the side boards were not found (sign {sign_frame is not None}, boards {len(board_frames or [])}, chars {len(sign_chars)}/{len(board_chars)})')
    for o in sign_chars + board_chars:
        gate_objs.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
    m_gold = mat('gate_gold', '#FFD45A', rough=0.3, metal=0.6)
    mn, mx = bounds([sign_frame])
    t = text('gate_sign', GATE_SIGN, (mx.z - mn.z) * 0.42, m_gold, coll, font)
    t.rotation_euler = (math.pi / 2, 0, 0)
    t.location = ((mn.x + mx.x) / 2, mn.y - 0.012, (mn.z + mx.z) / 2)
    bpy.context.view_layer.update()
    if t.dimensions.x > (mx.x - mn.x) * 0.86:
        t.data.size *= (mx.x - mn.x) * 0.86 / t.dimensions.x
    gate_objs.append(t)
    for frame, words in zip(sorted(board_frames, key=lambda o: bounds([o])[0].x), GATE_BOARDS):
        mn, mx = bounds([frame])
        w, h = mx.x - mn.x, mx.z - mn.z
        t = text(f'gate_board_{words[0]}', '\n'.join(words), w * 0.3, m_gold, coll, font)
        t.rotation_euler = (math.pi / 2, 0, 0)
        t.location = ((mn.x + mx.x) / 2, mn.y - 0.012, (mn.z + mx.z) / 2)
        bpy.context.view_layer.update()
        k = min(w * 0.78 / max(t.dimensions.x, 1e-6), h * 0.8 / max(t.dimensions.y, 1e-6))
        t.data.size *= k
        gate_objs.append(t)


TREE_GREENS = ('#5F9450', '#6FA35A', '#7CAE63', '#558A4A', '#87B56B')


def distant_trees(cam, coll):
    """Soft cluster trees behind the walls: a trunk and 5–8 lumpy crowns in varied greens, hazed by distance."""
    trunk = mat('farTrunk', '#6B5040', rough=0.9)
    leaf_mats = [mat(f'farLeaf{i}', c, rough=0.85, sheen=0.25) for i, c in enumerate(TREE_GREENS)]
    for i in range(18):
        right = -19 + i * 2.25 + random.uniform(-0.6, 0.6)
        fwd = GATE_FWD + 3.0 + random.uniform(0.0, 3.5)
        base = cam.ground(fwd, right)
        hgt = random.uniform(3.6, 5.6)
        t = prim('cylinder', coll, trunk, radius=0.16, depth=hgt * 0.7, vertices=12, location=base + Vector((0, 0, hgt * 0.35)))
        t.name = 'farTrunk'
        crown_c = base + Vector((0, 0, hgt * 0.78))
        r0 = random.uniform(1.1, 1.6)
        for j in range(random.randint(5, 8)):
            d = Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-0.4, 0.8)))
            r = r0 * random.uniform(0.55, 0.85)
            c = crown_c + d * r0 * 0.75
            s = prim('ico_sphere', coll, random.choice(leaf_mats), radius=r, subdivisions=3, location=c)
            s.scale = (1.0, 1.0, 0.88)
            disp = s.modifiers.new('d', 'DISPLACE')
            tex = bpy.data.textures.new(f'farN{i}_{j}', 'CLOUDS')
            tex.noise_scale = 0.45
            disp.texture = tex
            disp.strength = 0.35


# ================================================================== mid plate

M_LANTERN = None


def lantern_material(name, glow):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Base Color'].default_value = srgb('#D8202A')
    b.inputs['Roughness'].default_value = 0.55
    b.inputs['Subsurface Weight'].default_value = 0.3
    b.inputs['Subsurface Radius'].default_value = (0.4, 0.1, 0.05)
    b.inputs['Emission Color'].default_value = srgb('#FF6A30' if glow < 2 else '#FF9440')
    b.inputs['Emission Strength'].default_value = glow
    w = nt.nodes.new('ShaderNodeTexWave')  # paper ribs
    w.wave_type = 'BANDS'
    w.bands_direction = 'Z'
    w.inputs['Scale'].default_value = 9.0
    tc = nt.nodes.new('ShaderNodeTexCoord')
    nt.links.new(tc.outputs['Generated'], w.inputs['Vector'])
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.25
    nt.links.new(w.outputs['Fac'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def lantern(pos, r, coll, body_mat, shell_coll=None):
    """A round red paper lantern hanging at `pos` (its centre): gold caps, a gold knot and a red tassel. The paper
    shell goes into `shell_coll` (the on/off states), the rest into `coll`."""
    s = prim('uv_sphere', shell_coll or coll, body_mat, radius=r, segments=32, ring_count=18, location=pos)
    s.scale = (1, 1, 0.82)
    parts = [s]
    for dz in (0.8, -0.8):
        parts.append(prim('cylinder', coll, M_GOLD, radius=r * 0.42, depth=r * 0.16, vertices=24, location=pos + Vector((0, 0, dz * r))))
    parts.append(prim('uv_sphere', coll, M_GOLD, radius=r * 0.12, location=pos + Vector((0, 0, -1.0 * r))))
    parts.append(prim('cone', coll, M_TASSEL, radius1=r * 0.22, radius2=r * 0.06, depth=r * 0.9, vertices=20, location=pos + Vector((0, 0, -1.55 * r))))
    return parts


M_TASSEL = None
M_STRING = None
FAN_FLAGS = []


def build_mid(cam, court_dir, font, sprites, layout):
    global M_LANTERN, M_TASSEL, M_STRING
    coll = COLL['mid']
    M_LANTERN = lantern_material('lantern', 0.9)
    M_TASSEL = mat('tassel', '#E23A2A', rough=0.7, sheen=0.5)
    M_STRING = mat('string', '#5A2A1A', rough=0.8)
    m_pillar = mat('pillar', '#B3202A', rough=0.45, coat=0.2)
    m_base = mat('postbase', '#8E5A3C', rough=0.8)

    # The two red posts carry the meter's string: their tops are at POST_TOP_PX, POST_DEPTH from the camera.
    tops = [cam.at_depth(px, py, POST_DEPTH) for px, py in POST_TOP_PX]
    posts = []
    for top in tops:
        foot = Vector((top.x, top.y, 0.0))
        h = top.z + 0.25
        prim('cylinder', coll, m_pillar, radius=0.12, depth=h, vertices=24, location=foot + Vector((0, 0, h / 2)))
        prim('cylinder', coll, M_GOLD, radius=0.18, depth=0.18, vertices=24, location=foot + Vector((0, 0, h + 0.05)))
        prim('uv_sphere', coll, M_GOLD, radius=0.13, location=foot + Vector((0, 0, h + 0.2)))
        prim('cylinder', coll, m_base, radius=0.22, depth=0.3, vertices=24, location=foot + Vector((0, 0, 0.15)))
        posts.append((foot, h))

    # The meter string and its 8 lanterns (sprites lantern-1…8, left to right).
    a, b = tops
    rope(catenary(a, b, STRING_SAG, 32), 0.012, M_STRING, coll, 'meter_string')
    meter_lanterns(cam, a, b, sprites, layout)

    # Two strings fan from the gate's eaves to the posts with little flags (no lanterns: only the meter's lanterns
    # hang at that height, so a child never mistakes a background lantern for one of them).
    FAN_FLAGS[:] = [mat('fan_y', '#F4C430', rough=0.6, sheen=0.4), mat('fan_r', '#D9262E', rough=0.6, sheen=0.4)]
    gate_top = cam.ground(GATE_FWD - 1.2, GATE_RIGHT, 4.3)
    for side, top in zip((-1, 1), tops):
        s0 = gate_top + cam.side * side * 2.8
        s1 = top - Vector((0, 0, 0.3))
        rope(catenary(s0, s1, 0.5, 24), 0.012, M_STRING, coll, 'fan_string')
        pts = catenary(s0, s1, 0.5, 30)
        for i in range(2, 28, 2):  # little bunting flags along it
            p, q = pts[i], pts[i + 1]
            bm = bmesh.new()
            v1, v2 = bm.verts.new(p), bm.verts.new(q)
            bm.faces.new((v1, v2, bm.verts.new((p + q) / 2 - Vector((0, 0, 0.2)))))
            mesh_obj('fan_flag', bm, coll, FAN_FLAGS[i % len(FAN_FLAGS)])

    # Bunting under the meter string: little triangle flags (red / yellow / pink / green).
    flag_cols = [mat('flag_r', '#D9262E', rough=0.6, sheen=0.4), mat('flag_y', '#F4C430', rough=0.6, sheen=0.4),
                 mat('flag_p', '#EF7FA8', rough=0.6, sheen=0.4), mat('flag_g', '#3FA35B', rough=0.6, sheen=0.4)]
    fa, fb = a - Vector((0, 0, 0.85)), b - Vector((0, 0, 0.85))
    pts = catenary(fa, fb, 0.6, 40)
    rope(pts, 0.008, M_STRING, coll, 'bunting')
    for i in range(1, 39):
        p, q = pts[i], pts[i + 1]
        d = (q - p).normalized()
        bm = bmesh.new()
        w = (q - p).length * 0.9
        v1, v2 = bm.verts.new(p), bm.verts.new(p + d * w)
        v3 = bm.verts.new(p + d * w * 0.5 - Vector((0, 0, 0.26)))
        bm.faces.new((v1, v2, v3))
        mesh_obj('flag', bm, coll, flag_cols[i % 4])

    # Câu đối: red cloth banners with a gold border hanging on the posts, Vietnamese words in gold, one under another.
    m_banner = mat('banner', '#C4161F', rough=0.5, sheen=0.6)
    m_banner_gold = mat('bannergold', '#F2C14E', rough=0.35, metal=0.5)
    m_banner_txt = mat('bannertext', '#FFD860', rough=0.3, metal=0.55)
    for (foot, h), words in zip(posts, BANNERS):
        c = foot - cam.view * 0.16 + Vector((0, 0, h * 0.52))
        bh = h * 0.56
        box('banner', c, (0.62, 0.02, bh), cam.face_rot, m_banner, coll)
        box('banner_edge', c - cam.view * 0.012, (0.66, 0.012, bh + 0.04), cam.face_rot, m_banner_gold, coll)
        box('banner_in', c - cam.view * 0.02, (0.54, 0.012, bh - 0.08), cam.face_rot, m_banner, coll)
        t = text(f'cau_doi_{words[0]}', '\n'.join(words), 0.2, m_banner_txt, coll, font)
        t.rotation_euler = (math.pi / 2, 0, cam.face_rot)
        t.location = c - cam.view * 0.04
        bpy.context.view_layer.update()
        k = min(0.46 / max(t.dimensions.x, 1e-6), (bh - 0.3) / max(t.dimensions.y, 1e-6))
        t.data.size *= k

    peach_tree(cam, court_dir, coll, layout)
    kumquat(cam, coll)
    lixi_pole(cam, coll, sprites, layout)


def lantern_params(cam, a, b):
    """Where the meter lanterns hang along the string (its parameter t, left to right): evenly over the string's screen
    width, leaving LIXI_CLEAR_PX either side of the lì xì free (the envelope never hangs among the lanterns) and every
    place where the lantern would come within LANTERN_LION_CLEAR_PX of the lion (its standing and idle hull)."""
    def at(t):
        return a.lerp(b, t) - Vector((0, 0, STRING_SAG * 4 * t * (1 - t)))

    def sx(t):
        return cam.project(at(t)).x

    def t_at(x):
        lo, hi = 0.0, 1.0
        for _ in range(40):
            mid = (lo + hi) / 2
            if sx(mid) < x:
                lo = mid
            else:
                hi = mid
        return (lo + hi) / 2

    def free(x):
        if abs(x - lx) < LIXI_CLEAR_PX:
            return False
        p = at(t_at(x))
        centre = p - Vector((0, 0, LANTERN_DROP + LANTERN_R * 0.82 + 0.02))
        c = cam.project(centre)
        top, bottom = cam.project(p).y, cam.project(centre - Vector((0, 0, 2.0 * LANTERN_R))).y  # string … tassel tip
        half = LANTERN_R * cam.ppm(centre)
        box = [(c.x - half, top), (c.x + half, top), (c.x + half, bottom), (c.x - half, bottom)]
        return poly_distance(box, LION['stand_px']) >= LANTERN_LION_CLEAR_PX and poly_distance(box, LION['idle_px']) >= LANTERN_IDLE_CLEAR_PX

    x0, x1 = sx(0.0) + LANTERN_END_PX, sx(1.0) - LANTERN_END_PX
    lx = cam.project(LIXI_C).x
    spans, start, step = [], None, 2.0
    n = int((x1 - x0) / step)
    for i in range(n + 1):
        x = x0 + i * step
        if free(x):
            start = x if start is None else start
        elif start is not None:
            spans.append((start, x - step))
            start = None
    if start is not None:
        spans.append((start, x1))
    total = sum(v - u for u, v in spans)
    if total <= 0:
        fail('no room on the meter string for the lanterns (the lion or the lì xì covers it): lower LION_FLOOR_PX or POST_TOP_PX')
    # Evenly spaced along the free spans laid end to end: lanterns in one span are `total / LANTERNS` apart.
    xs = []
    for j in range(LANTERNS):
        d = total * (j + 0.5) / LANTERNS
        for u, v in spans:
            if d <= v - u:
                xs.append(u + d)
                break
            d -= v - u
    log('meter lanterns at x ' + ', '.join(f'{x:.0f}' for x in xs) + f' (lì xì at {lx:.0f}; free spans '
        + ', '.join(f'{u:.0f}–{v:.0f}' for u, v in spans) + ')')
    return [t_at(x) for x in xs]


def hull2d(pts):
    """The convex hull (counter-clockwise) of 2D points (x, y)."""
    p = sorted(set((round(q[0], 2), round(q[1], 2)) for q in pts))
    if len(p) < 3:
        return p

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for q in p:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], q) <= 0:
            lower.pop()
        lower.append(q)
    for q in reversed(p):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], q) <= 0:
            upper.pop()
        upper.append(q)
    return lower[:-1] + upper[:-1]


def poly_distance(a, b):
    """The distance between two convex polygons (0 when they overlap)."""
    def inside(p, poly):
        sign = 0
        for (ax, ay), (bx, by) in zip(poly, poly[1:] + poly[:1]):
            c = (bx - ax) * (p[1] - ay) - (by - ay) * (p[0] - ax)
            if c != 0:
                if sign and (c > 0) != (sign > 0):
                    return False
                sign = c
        return True

    def seg(p, a, b):
        dx, dy = b[0] - a[0], b[1] - a[1]
        L = dx * dx + dy * dy
        t = 0.0 if L == 0 else max(0.0, min(1.0, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L))
        return math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy)

    def cross(p, q, r):
        return (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])

    def edges(poly):
        return list(zip(poly, poly[1:] + poly[:1]))

    if any(inside(p, b) for p in a) or any(inside(p, a) for p in b):
        return 0.0
    for p0, p1 in edges(a):
        for q0, q1 in edges(b):
            if cross(p0, p1, q0) * cross(p0, p1, q1) < 0 and cross(q0, q1, p0) * cross(q0, q1, p1) < 0:
                return 0.0
    d = math.inf
    for P, Q in ((a, b), (b, a)):
        for p in P:
            for e0, e1 in zip(Q, Q[1:] + Q[:1]):
                d = min(d, seg(p, e0, e1))
    return d


def meter_lanterns(cam, a, b, sprites, layout):
    """The energy meter: LANTERNS lanterns hanging from the high string. They all look alike, so one sprite `lantern`
    (states off: unlit paper, on: glowing) is rendered at GENERIC_LANTERN's place and the runtime draws it at each
    anchor.lantern-N: the visible centre (cord included) of lantern N, so its cord top meets the string there.
    hit.lantern-N is lantern N's hull. The other lanterns' geometry is built only for their hulls and anchors."""
    lit = lantern_material('lantern_on', 7.0)
    dg = bpy.context.evaluated_depsgraph_get
    for i, t in enumerate(lantern_params(cam, a, b)):
        n = i + 1
        p = a.lerp(b, t) - Vector((0, 0, STRING_SAG * 4 * t * (1 - t)))
        keep = i == GENERIC_LANTERN
        if keep:
            sp = sprite(sprites, 'lantern', movable=1)
            off, on = state(sp, 'lantern', 'off'), state(sp, 'lantern', 'on')
        else:
            sp = off = on = COLL['scratch']
        centre = p - Vector((0, 0, LANTERN_DROP + LANTERN_R * 0.82 + 0.02))
        cord = meshes_of([rope([p, centre + Vector((0, 0, LANTERN_R * 0.82))], 0.006, M_STRING, sp, 'lantern-cord')])
        parts = lantern(centre, LANTERN_R, sp, M_LANTERN, off)
        shell_on = prim('uv_sphere', on, lit, radius=LANTERN_R, segments=32, ring_count=18, location=centre)
        shell_on.scale = (1, 1, 0.82)
        bpy.context.view_layer.update()
        hull_object(f'hit.lantern-{n}', eval_world_verts(parts + [shell_on], dg()), layout)
        r = cam.rect(eval_world_verts(parts + cord, dg()))
        depth = (centre - cam.obj.location).dot(-cam.obj.matrix_world.to_3x3().col[2].normalized())
        add_empty(f'anchor.lantern-{n}', cam.at_depth((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, depth), layout)
        if not keep:
            for o in parts + cord + [shell_on]:
                bpy.data.objects.remove(o, do_unlink=True)


GENERIC_LANTERN = 3  # the meter lantern whose look is the shared `lantern` frame (a middle one)


PEACH_TINT = '#FFB4D2'
PEACH_H = 5.0
PEACH_HIT_PX = (64.0, 262.0, 230.0, 360.0)  # (x0, y0, x1, y1): the tree's tap area is its part inside this box (padded by hitPad it stays in the rect)
PEACH_BASE_PX = (96.0, 372.0)  # the trunk's foot (design px): behind the lantern string, left of the gate


def peach_tree(cam, court_dir, coll, layout):
    """Hoa đào: the big tree of the CC-BY cherry pack, recoloured to a pinker peach blossom and filled out with a
    second, slightly larger and turned copy of its blossom cards, standing back-left behind the drum."""
    cherry = import_glb(os.path.join(court_dir, 'cherry.glb'), coll)
    bpy.context.view_layer.update()
    meshes = [o for o in cherry if o.type == 'MESH']
    tallest = max(meshes, key=lambda o: bounds([o])[1].z - bounds([o])[0].z)
    tmn, tmx = bounds([tallest])

    def inside(o):
        a, b = bounds([o])
        c = (a + b) / 2
        return tmn.x - 0.1 * (tmx.x - tmn.x) <= c.x <= tmx.x + 0.1 * (tmx.x - tmn.x) and tmn.y - 0.3 * (tmx.y - tmn.y) <= c.y <= tmx.y + 0.3 * (tmx.y - tmn.y)

    big = [o for o in meshes if inside(o)]
    for o in [o for o in meshes if o not in big]:
        cherry.remove(o)
        bpy.data.objects.remove(o, do_unlink=True)
    foliage = []
    for o in big:
        for slot in o.material_slots:
            m = slot.material
            b = next((n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None) if m and m.node_tree else None
            if not (b and 'foliage' in m.name):
                continue
            if o not in foliage:
                foliage.append(o)
            img = next((n for n in m.node_tree.nodes if n.type == 'TEX_IMAGE'), None)
            if img and not m.get('bhc_peach'):
                m['bhc_peach'] = 1
                mixn = m.node_tree.nodes.new('ShaderNodeMix')
                mixn.data_type = 'RGBA'
                mixn.blend_type = 'MULTIPLY'
                mixn.inputs['Factor'].default_value = 1.0
                m.node_tree.links.new(img.outputs['Color'], mixn.inputs[6])
                mixn.inputs[7].default_value = srgb(PEACH_TINT)
                hsv = m.node_tree.nodes.new('ShaderNodeHueSaturation')
                hsv.inputs['Hue'].default_value = 0.5
                hsv.inputs['Saturation'].default_value = 1.05
                hsv.inputs['Value'].default_value = 1.9
                m.node_tree.links.new(mixn.outputs[2], hsv.inputs['Color'])
                m.node_tree.links.new(hsv.outputs['Color'], b.inputs['Base Color'])
                b.inputs['Subsurface Weight'].default_value = 0.25
    if not foliage:
        fail('cherry.glb: no foliage material found')
    mn, mx = bounds(big)
    centre = (mn + mx) / 2
    for o in foliage:  # fuller: a second blossom layer, a little larger and turned about the trunk
        dup = o.copy()
        dup.data = o.data.copy()
        coll.objects.link(dup)
        cherry.append(dup)
        pivot = Vector((centre.x, centre.y, o.matrix_world.translation.z))
        dup.matrix_world = Matrix.Translation(pivot) @ Matrix.Rotation(math.radians(37), 4, 'Z') @ Matrix.Scale(1.07, 4) @ Matrix.Translation(-pivot) @ o.matrix_world
    tree = holder_for(cherry, 'peach', coll)
    s = PEACH_H / (mx.z - mn.z)
    tree.scale = (s,) * 3
    base = cam.floor_at(*PEACH_BASE_PX)
    tree.location = base - Vector((centre.x * s, centre.y * s, mn.z * s))
    # hit.peach: the part of the tree between the lantern row and the drum ("Hoa đào!"), kept left of the lion
    bpy.context.view_layer.update()
    pts = [w for w in eval_world_verts([o for o in cherry if o.type == 'MESH'], bpy.context.evaluated_depsgraph_get())
           if PEACH_HIT_PX[1] <= cam.project(w).y <= PEACH_HIT_PX[3] and PEACH_HIT_PX[0] <= cam.project(w).x <= PEACH_HIT_PX[2]]
    if len(pts) < 3:
        fail('the peach tree has no points in PEACH_HIT_PX')
    hull_object('hit.peach', pts, layout)


def kumquat(cam, coll):
    """Cây quất in a glazed blue pot: a leafy ball of leaf cards, orange fruits and a few tiny red envelopes."""
    kq = cam.floor_at(880, 395)
    m_pot = mat('pot', '#2B5FA8', rough=0.25, coat=0.6)
    m_rim = mat('potrim', '#F2EBDD', rough=0.3, coat=0.5)
    pot = prim('cylinder', coll, m_pot, radius=0.55, depth=0.8, vertices=48, location=kq + Vector((0, 0, 0.4)))
    bev = pot.modifiers.new('bevel', 'BEVEL')
    bev.width = 0.04
    bev.segments = 3
    prim('torus', coll, m_rim, major_radius=0.56, minor_radius=0.05, location=kq + Vector((0, 0, 0.8)))
    prim('torus', coll, m_rim, major_radius=0.5, minor_radius=0.035, location=kq + Vector((0, 0, 0.12)))
    prim('cylinder', coll, mat('trunk', '#5B3A24', rough=0.8), radius=0.05, depth=0.7, location=kq + Vector((0, 0, 1.1)))
    bush_c = kq + Vector((0, 0, 1.75))
    bush = prim('ico_sphere', coll, mat('bushcore', '#1F5A2A', rough=0.8), radius=0.75, subdivisions=4, location=bush_c)
    bush.scale = (1.0, 1.0, 0.95)
    dd = bush.modifiers.new('d', 'DISPLACE')
    tx = bpy.data.textures.new('bushn', 'CLOUDS')
    tx.noise_scale = 0.35
    dd.texture = tx
    dd.strength = 0.18
    bm = bmesh.new()
    pts = [(0.0, -0.07), (0.022, -0.035), (0.026, 0.0), (0.02, 0.04), (0.0, 0.075), (-0.02, 0.04), (-0.026, 0.0), (-0.022, -0.035)]
    bm.faces.new([bm.verts.new((x, y, 0)) for x, y in pts])
    leaf = mesh_obj('leaf_src', bm, coll, mat('leaf', '#2F7A3A', rough=0.45, sheen=0.2))
    fruit = prim('uv_sphere', coll, mat('fruit', '#FF8A12', rough=0.3, coat=0.4), radius=0.045, segments=12, ring_count=8, location=(0, 0, 0))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * 0.07, v.co.y * 0.005, v.co.z * 0.11))
    env = mesh_obj('env_src', bm, coll, mat('envelope', '#D7131E', rough=0.4))
    instance_on_sphere(coll, leaf, 2600, bush_c, 0.8, (0.9, 1.4), 'leaves', 0.12, True)
    instance_on_sphere(coll, fruit, 120, bush_c, 0.83, (0.85, 1.2), 'fruits', 0.06, False)
    instance_on_sphere(coll, env, 14, bush_c, 0.86, (0.9, 1.1), 'envelopes', 0.02, False)
    for o in (leaf, fruit, env):
        bpy.data.objects.remove(o, do_unlink=True)


def instance_on_sphere(coll, src, count, centre, radius, scale, name, jitter, face_out):
    bm = bmesh.new()
    me = src.data
    for _ in range(count):
        d = Vector((random.gauss(0, 1), random.gauss(0, 1), random.gauss(0, 1) * 0.95)).normalized()
        p = centre + d * radius * random.uniform(0.92, 1.0 + jitter)
        rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4() if face_out else Matrix.Identity(4)
        rot = rot @ Matrix.Rotation(random.uniform(0, 6.28), 4, 'Z') @ Matrix.Rotation(random.uniform(-0.6, 0.6), 4, 'X')
        sc = random.uniform(*scale)
        vs = [bm.verts.new((Matrix.Translation(p) @ rot @ Matrix.Scale(sc, 4)) @ v.co) for v in me.vertices]
        for f in me.polygons:
            bm.faces.new([vs[i] for i in f.vertices])
    return mesh_obj(name, bm, coll, me.materials[0] if me.materials else None, smooth=True)


def lixi_rect(cam, c):
    """The design-px rect of the hanging lì xì centred at `c` (the envelope and its string up to the arm's tip)."""
    hx, hz = LIXI_SIZE[0] / 2, LIXI_SIZE[2] / 2
    pts = [c + cam.side * sx * hx + Vector((0, 0, sz * hz)) for sx in (-1, 1) for sz in (-1, 1)]
    pts.append(c + Vector((0, 0, hz + LIXI_STRING)))
    return cam.rect(pts)


def place_lixi(cam):
    """Sets LIXI_C: above the standing lion's head top (a little toward the muzzle), raised until its sprite keeps
    LIXI_HEAD_CLEAR_PX above every idle pose of the lion under it (head sweeps, ears, pompom)."""
    global LIXI_C
    top = LION['top']
    fwd = (M_LION.to_3x3() @ Vector((0, -1, 0))).normalized()
    base = Vector((top.x, top.y, 0)) + fwd * LIXI_FWD * LION_SCALE
    idle = [cam.project(p) for p in LION['idle_pts']]
    z = top.z + LIXI_SIZE[2] / 2
    for _ in range(30):
        c = base + Vector((0, 0, z))
        r = lixi_rect(cam, c)
        under = [p.y for p in idle if r[0] - LIXI_HEAD_CLEAR_PX <= p.x <= r[2] + LIXI_HEAD_CLEAR_PX]
        over = r[3] + LIXI_HEAD_CLEAR_PX - min(under, default=math.inf)
        if over <= 0.25:
            break
        z += over / cam.ppm(c) + 0.002
    else:
        fail('the lì xì did not settle above the lion\'s head')
    LIXI_C = tuple(base + Vector((0, 0, z)))
    r = lixi_rect(cam, Vector(LIXI_C))
    log(f'lì xì at {LIXI_C[0]:.3f},{LIXI_C[1]:.3f},{LIXI_C[2]:.3f}: sprite ({r[0]:.0f},{r[1]:.0f})-({r[2]:.0f},{r[3]:.0f}), '
        f'{min(under, default=math.inf) - r[3]:.0f} px above the idle head')
    if r[1] < LIXI_TOP_MIN_PX:
        fail(f'the lì xì\'s string top is at y {r[1]:.0f}: off the top edge (lower LION_FLOOR_PX)')


def lixi_pole(cam, coll, sprites, layout):
    """The lì xì pole: a segmented bamboo pole beside the lion whose arm bends out over the lion's muzzle; the envelope
    hangs from the arm's tip on a short gold string (sprite `lixi`; anchor.lixi is its centre)."""
    m_bamboo = mat('bamboo', '#C9A55A', rough=0.5, coat=0.3)
    m_node = mat('bamboonode', '#A8873F', rough=0.5)
    foot = cam.ground(*POLE_GROUND)
    lixi_c = Vector(LIXI_C)
    tip = lixi_c + Vector((0, 0, LIXI_SIZE[2] / 2 + LIXI_STRING))
    seg = 0.72
    n = max(int(POLE_H_MIN / seg), math.ceil((tip.z - 0.1) / seg))  # the pole top a little under the arm's tip
    for k in range(n):
        z0 = k * seg
        prim('cylinder', coll, m_bamboo, radius=0.055, depth=seg - 0.01, vertices=20, location=foot + Vector((0, 0, z0 + seg / 2)))
        prim('torus', coll, m_node, major_radius=0.058, minor_radius=0.012, location=foot + Vector((0, 0, z0 + seg)))
    top = foot + Vector((0, 0, n * seg))
    # the arm: a bamboo rod lashed to the pole top, rising a little then bowing down to the tip (a gentle catenary)
    arm = catenary(top + Vector((0, 0, -0.15)), tip + Vector((0, 0, 0.03)), -0.22, 20)
    rope(arm, 0.035, m_bamboo, coll, 'arm')
    for k in (3, 9, 15):  # bamboo nodes along the arm
        prim('uv_sphere', coll, m_node, radius=0.041, segments=12, ring_count=8, location=arm[k])
    rope([top + Vector((0, 0, -0.05)), top + Vector((0, 0, -0.3))], 0.07, mat('lashing', '#B22222', rough=0.7), coll, 'lashing')
    # the envelope (sprite): red with a gold border band and a gold flower medallion (nothing written, no money)
    sp = sprite(sprites, 'lixi', movable=1)
    rope([tip, lixi_c + Vector((0, 0, LIXI_SIZE[2] / 2))], 0.007, mat('lixistring', '#D4A23A', rough=0.4, metal=0.5), sp, 'lixi_string')
    m_red = mat('lixi', '#D7141F', rough=0.35, coat=0.3)
    m_gold = mat('lixigold', '#F4C542', rough=0.3, metal=0.6)
    env = box('lixi_env', lixi_c, LIXI_SIZE, cam.face_rot, m_red, sp, bevel=0.008)
    front = -cam.view
    ks = LIXI_SIZE[0] / 0.3  # the trim was drawn for a 0.3 m wide envelope
    box('lixi_band', lixi_c + front * 0.016 + Vector((0, 0, LIXI_SIZE[2] * 0.3)), (LIXI_SIZE[0] * 1.002, 0.004, 0.035 * ks), cam.face_rot, m_gold, sp)
    for k in range(8):  # the medallion: a gold flower of 8 petals around a disc
        a = 2 * math.pi * k / 8
        off = (cam.side * math.cos(a) + Vector((0, 0, math.sin(a)))) * 0.045 * ks
        petal = prim('uv_sphere', sp, m_gold, radius=0.03 * ks, segments=12, ring_count=8, location=lixi_c + front * 0.017 + off - Vector((0, 0, 0.03 * ks)))
        petal.scale = (1.0, 0.25, 1.0)
        petal.rotation_euler = (0, 0, cam.face_rot)
    disc = prim('cylinder', sp, m_gold, radius=0.035 * ks, depth=0.006, vertices=24, location=lixi_c + front * 0.019 - Vector((0, 0, 0.03 * ks)))
    disc.rotation_euler = (math.pi / 2, 0, cam.face_rot)
    prim('torus', sp, M_GOLD, major_radius=0.05 * ks, minor_radius=0.006, location=lixi_c + Vector((0, 0, LIXI_SIZE[2] / 2 + 0.02)))
    # anchor.lixi: the sprite's visible centre (string included); the runtime draws the frame centred on it
    objs = meshes_of([o for o in sp.all_objects if o.type in ('MESH', 'CURVE')])
    bpy.context.view_layer.update()
    r = cam.rect(eval_world_verts(objs, bpy.context.evaluated_depsgraph_get()))
    depth = (lixi_c - cam.obj.location).dot(-cam.obj.matrix_world.to_3x3().col[2].normalized())
    add_empty('anchor.lixi', cam.at_depth((r[0] + r[2]) / 2, (r[1] + r[3]) / 2, depth), layout)
    del env


# ================================================================== front plate

def build_front(cam):
    coll = COLL['front']
    fwd = (Vector(cam.target) - cam.obj.location).normalized()
    at = cam.obj.location + fwd * 2.4 + Vector((0, 0, 1.15)) + cam.side * -1.35
    lantern(at, 0.2, coll, M_LANTERN)
    rope([at + Vector((0, 0, 0.85)), at + Vector((0, 0, 0.25))], 0.006, M_STRING, coll, 'front_cord')
    near = cam.obj.location + fwd * 3.0
    near.z = 0
    scatter_petals(cam, coll, 60, near + cam.side * -1.2, 1.2, 0.8, None, 'petals_front')


# ================================================================== sprites

def sprite(sprites, name, movable=0, **props):
    c = new_coll(f'sprite.{name}', sprites)
    c['movable'] = movable
    for k, v in props.items():
        c[k] = v
    return c


def state(sprite_coll, name, st):
    c = new_coll(f'state.{name}-{st}', sprite_coll)
    c['bhc_state'] = st
    return c


def fit_in_box(cam, root, objs, box_px):
    """Scales `root` (on the floor under the box's bottom-centre) until the projected meshes fill the box."""
    x0, y0, x1, y1 = box_px
    for _ in range(PLACE_PASSES):
        root.location = cam.floor_at((x0 + x1) / 2, y1)
        bpy.context.view_layer.update()
        pts = eval_world_verts(objs, bpy.context.evaluated_depsgraph_get())
        r = cam.rect(pts)
        k = min((x1 - x0) / (r[2] - r[0]), (y1 - y0) / (r[3] - r[1]))
        root.scale = root.scale * k
        bpy.context.view_layer.update()
        pts = eval_world_verts(objs, bpy.context.evaluated_depsgraph_get())
        r = cam.rect(pts)
        # keep the bottom-centre of the projected meshes on the box's bottom-centre
        dx = (x0 + x1) / 2 - (r[0] + r[2]) / 2
        root.location = cam.floor_at((x0 + x1) / 2 + dx, y1 + (y1 - r[3]))
        bpy.context.view_layer.update()
    return cam.rect(eval_world_verts(objs, bpy.context.evaluated_depsgraph_get()))


def root_empty(name, coll, yaw_deg, cam):
    e = bpy.data.objects.new(name, None)
    coll.objects.link(e)
    e.rotation_euler = (0, 0, cam.face_rot + math.radians(yaw_deg))
    return e


def parent_all(objs, root):
    for o in objs:
        if o.parent is None:
            o.parent = root
            o.matrix_parent_inverse = root.matrix_world.inverted()


DRUM_TILT = 55.0  # degrees about X: the drum's head faces the camera, tipped up
DRUM_Z = 0.95  # the drum's centre above the floor (it rests in the stand's ring)


def build_drum(cam, sprites, layout):
    """Trống: a red lacquered barrel drum with gold bands and brass studs, its head tilted toward the camera on a
    wooden stand; idle: the two sticks rest crossed on the head; struck: one stick strikes the centre, the other up."""
    sp = sprite(sprites, 'drum')
    idle, struck = state(sp, 'drum', 'idle'), state(sp, 'drum', 'struck')
    root = root_empty('drum-root', sp, YAW['drum'], cam)
    red = mat('drumRed', '#C8161E', rough=0.35, coat=0.6)
    gold = mat('drumGold', '#E9B23E', rough=0.3, metal=0.75)
    brass = mat('drumStud', '#F2C35A', rough=0.25, metal=0.9)
    hide = mat('drumHead', '#F4E3C3', rough=0.6, sheen=0.2)
    wood = mat('drumWood', '#7A4A2A', rough=0.55, coat=0.2)
    wrap = mat('stickWrap', '#D21F2A', rough=0.6, sheen=0.4)
    parts = []
    # the drum: axis along local Z, then tilted back so the head faces up-front
    body = lathe('drum_body', [(0.40, -0.3), (0.46, -0.18), (0.48, 0.0), (0.46, 0.18), (0.40, 0.3)], sp, red, 64)
    parts.append(body)
    for z in (-0.27, 0.27):
        parts.append(prim('torus', sp, gold, major_radius=0.415, minor_radius=0.022, major_segments=64, location=(0, 0, z)))
    for z in (-0.12, 0.12):
        parts.append(prim('torus', sp, gold, major_radius=0.47, minor_radius=0.012, major_segments=64, location=(0, 0, z)))
    for z, r in ((-0.235, 0.425), (0.235, 0.425)):
        for k in range(28):
            a = 2 * math.pi * k / 28
            parts.append(prim('uv_sphere', sp, brass, radius=0.016, segments=10, ring_count=6, location=(r * math.cos(a), r * math.sin(a), z)))
    head = prim('cylinder', sp, hide, radius=0.4, depth=0.012, vertices=64, location=(0, 0, 0.3))
    parts.append(head)
    parts.append(prim('cylinder', sp, hide, radius=0.4, depth=0.012, vertices=64, location=(0, 0, -0.3)))
    parts.append(prim('torus', sp, mat('drumHeadRing', '#C8161E', rough=0.5), major_radius=0.17, minor_radius=0.012, major_segments=48, location=(0, 0, 0.307)))
    centre = prim('cylinder', sp, mat('drumHeadSun', '#F2B230', rough=0.4, metal=0.3), radius=0.09, depth=0.004, vertices=32, location=(0, 0, 0.307))
    parts.append(centre)
    drum = bpy.data.objects.new('drum-tilt', None)
    sp.objects.link(drum)
    for o in parts:
        o.parent = drum
    drum.rotation_euler = (math.radians(DRUM_TILT), 0, 0)  # the head faces the camera (-Y) and up
    drum.location = (0, 0, DRUM_Z)
    drum.parent = root
    # the stand: three splayed wooden legs and a ring under the drum
    for k in range(4):
        a = 2 * math.pi * k / 4 + math.pi / 4
        foot = Vector((0.46 * math.cos(a), 0.46 * math.sin(a), 0.0))
        topp = Vector((0.3 * math.cos(a), 0.3 * math.sin(a), 0.56))
        leg = rope([foot, topp], 0.03, wood, sp, 'drum_leg')
        leg.parent = root
    ring = prim('torus', sp, wood, major_radius=0.33, minor_radius=0.028, location=(0, 0, 0.56))
    ring.parent = root

    def stick(coll, a, b):
        s = rope([a, b], 0.018, wood, coll, 'drum_stick')
        w = rope([a, a.lerp(b, 0.28)], 0.024, wrap, coll, 'drum_wrap')
        tip = prim('uv_sphere', coll, wood, radius=0.03, segments=12, ring_count=8, location=b)
        for o in (s, w, tip):
            o.parent = root
        return [s, w, tip]

    # the head's frame: its centre, its normal n (toward the camera and up) and its in-plane axes u (right), v (up)
    tilt = Matrix.Rotation(math.radians(DRUM_TILT), 3, 'X')
    n, u, v = tilt @ Vector((0, 0, 1)), Vector((1, 0, 0)), tilt @ Vector((0, 1, 0))
    hc = Vector((0, 0, DRUM_Z)) + n * 0.3
    stick(idle, hc + u * -0.5 + v * -0.2 + n * 0.03, hc + u * 0.16 + v * 0.1 + n * 0.03)
    stick(idle, hc + u * 0.5 + v * -0.2 + n * 0.03, hc + u * -0.16 + v * 0.1 + n * 0.03)
    s1 = stick(struck, hc + u * 0.42 + v * -0.1 + n * 0.42, hc + u * 0.03 + n * 0.04)
    s2 = stick(struck, hc + u * -0.5 + v * -0.32 + n * 0.1, hc + u * -0.22 + v * 0.02 + n * 0.3)  # lifted, ready for the next beat
    for o in s1 + s2:
        o.visible_shadow = False
    return finish_instrument(cam, 'drum', sp, root, layout)


def build_gong(cam, sprites, layout):
    """Chiêng: a bronze gong with a raised boss hanging by red cords in a red lacquered frame with gold caps; idle: the
    padded mallet leans on the frame; struck: the mallet's head on the boss and the gong swung a little."""
    sp = sprite(sprites, 'gong')
    idle, struck = state(sp, 'gong', 'idle'), state(sp, 'gong', 'struck')
    root = root_empty('gong-root', sp, YAW['gong'], cam)
    bronze = mat('gongBronze', '#C9973A', rough=0.28, metal=0.95)
    bronze_dark = mat('gongBronzeDark', '#9C6E24', rough=0.35, metal=0.95)
    frame_m = mat('gongFrame', '#A8141C', rough=0.4, coat=0.4)
    gold = mat('gongGold', '#E9B23E', rough=0.3, metal=0.75)
    cord = mat('gongCord', '#D21F2A', rough=0.7, sheen=0.4)
    wood = mat('gongWood', '#7A4A2A', rough=0.55, coat=0.2)
    pad = mat('malletPad', '#C8161E', rough=0.7, sheen=0.5)
    R, H, W = 0.44, 1.55, 0.62  # gong radius, frame height, frame half width
    gc = Vector((0, 0, 0.92))  # the gong's centre

    def disc(coll, tilt):
        d = bpy.data.objects.new(f'gong-disc-{coll.name}', None)
        coll.objects.link(d)
        prof = [(0.0, 0.07), (0.06, 0.068), (0.1, 0.04), (0.12, 0.01), (0.2, 0.012), (R - 0.04, 0.0), (R, -0.02), (R, -0.05), (R - 0.03, -0.05), (0.0, -0.03)]
        g = lathe('gong_face', prof, coll, bronze, 64)
        ring1 = prim('torus', coll, bronze_dark, major_radius=0.26, minor_radius=0.006, major_segments=64, location=(0, 0, 0.008))
        ring2 = prim('torus', coll, bronze_dark, major_radius=0.34, minor_radius=0.005, major_segments=64, location=(0, 0, 0.005))
        for o in (g, ring1, ring2):
            o.parent = d
        d.rotation_euler = (math.radians(90 + tilt), 0, 0)  # face -Y
        d.location = gc
        d.parent = root
        objs = [g, ring1, ring2]
        for k, x in enumerate((-0.2, 0.2)):  # cords up to the crossbar
            top = Vector((x * 1.6, 0, H - 0.04))
            at = gc + Vector((x, 0, R * 0.92))
            c = rope([at, top], 0.012, cord, coll, 'gong_cord')
            c.parent = root
            objs.append(c)
        return objs

    idle_disc = disc(idle, 0.0)
    struck_disc = disc(struck, -7.0)
    frame = []
    for sx in (-1, 1):
        post = prim('cylinder', sp, frame_m, radius=0.045, depth=H, vertices=20, location=(sx * W, 0, H / 2))
        cap = prim('uv_sphere', sp, gold, radius=0.07, location=(sx * W, 0, H + 0.05))
        foot = box('gong_foot', Vector((sx * W, 0, 0.04)), (0.14, 0.5, 0.08), 0.0, frame_m, sp, bevel=0.015)
        brace = rope([Vector((sx * W, -0.2, 0.08)), Vector((sx * W, 0, 0.42))], 0.02, frame_m, sp, 'gong_brace')
        brace2 = rope([Vector((sx * W, 0.2, 0.08)), Vector((sx * W, 0, 0.42))], 0.02, frame_m, sp, 'gong_brace')
        frame += [post, cap, foot, brace, brace2]
    bar = rope(catenary(Vector((-W - 0.14, 0, H + 0.02)), Vector((W + 0.14, 0, H + 0.02)), -0.06, 16), 0.04, frame_m, sp, 'gong_bar')
    frame.append(bar)
    for sx in (-1, 1):  # curled gold ends of the crossbar
        frame.append(prim('torus', sp, gold, major_radius=0.06, minor_radius=0.018, location=(sx * (W + 0.16), 0, H + 0.08)))
    for o in frame:
        o.parent = root

    def mallet(coll, handle_a, head_c):
        h = rope([handle_a, head_c], 0.016, wood, coll, 'mallet_handle')
        p = prim('uv_sphere', coll, pad, radius=0.075, segments=20, ring_count=12, location=head_c)
        for o in (h, p):
            o.parent = root
        return [h, p]

    mallet(idle, Vector((W + 0.02, -0.12, 0.05)), Vector((W - 0.05, -0.1, 0.62)))
    m2 = mallet(struck, Vector((0.55, -0.62, 0.55)), gc + Vector((0.0, -0.12, 0.0)))
    for o in m2 + struck_disc:
        o.visible_shadow = False
    del idle_disc
    return finish_instrument(cam, 'gong', sp, root, layout)


def build_cymbals(cam, sprites, layout):
    """Chũm chọe: two brass cymbals with red ribbons on a red velvet cushion with gold tassels; idle: they lie apart,
    one leaning on the other; struck: they stand clashed together just above the cushion."""
    sp = sprite(sprites, 'cymbals')
    idle, struck = state(sp, 'cymbals', 'idle'), state(sp, 'cymbals', 'struck')
    root = root_empty('cymbals-root', sp, YAW['cymbals'], cam)
    brass = mat('cymbalBrass', '#E8B84A', rough=0.22, metal=0.95)
    velvet = mat('cushion', '#B3121C', rough=0.8, sheen=0.8)
    gold = mat('cushionGold', '#E9B23E', rough=0.3, metal=0.75)
    ribbon = mat('cymbalRibbon', '#E0202A', rough=0.6, sheen=0.5)
    cush = box('cushion', Vector((0, 0, 0.07)), (1.3, 0.56, 0.14), 0.0, velvet, sp, bevel=0.06)
    cush.parent = root
    for sx in (-1, 1):
        for sy in (-1, 1):
            t = prim('cone', sp, gold, radius1=0.04, radius2=0.012, depth=0.09, vertices=12, location=(sx * 0.63, sy * 0.26, 0.06))
            t.rotation_euler = (0, math.pi, 0)
            t.parent = root
    R = 0.3

    def cymbal(coll, loc, rot):
        c = bpy.data.objects.new(f'cymbal-{coll.name}', None)
        coll.objects.link(c)
        prof = [(0.0, 0.075), (0.05, 0.072), (0.075, 0.03), (0.09, 0.022), (R - 0.02, 0.0), (R, -0.008), (R - 0.01, -0.016), (0.09, 0.008), (0.07, 0.016), (0.0, 0.06)]
        d = lathe('cymbal', prof, coll, brass, 64)
        rib = prim('torus', coll, ribbon, major_radius=0.04, minor_radius=0.011, location=(0, 0, 0.115))  # the hand loop
        rib.rotation_euler = (math.pi / 2, 0, 0)
        knot = prim('uv_sphere', coll, ribbon, radius=0.03, segments=12, ring_count=8, location=(0, 0, 0.085))
        for o in (d, rib, knot):
            o.parent = c
        c.rotation_euler = tuple(math.radians(v) for v in rot)
        c.location = loc
        c.parent = root
        return [d, rib, knot]

    cymbal(idle, Vector((-0.32, 0.02, 0.16)), (0, -8, 0))
    cymbal(idle, Vector((0.32, -0.02, 0.16)), (0, 8, 0))
    # clashed: pressed face to face, lifted over the cushion's middle and tipped toward the camera
    a = cymbal(struck, Vector((0, 0, 0.4)), (-62, 0, 0))
    b = cymbal(struck, Vector((0, 0, 0.4)), (118, 0, 0))
    for o in a + b:
        o.visible_shadow = False
    return finish_instrument(cam, 'cymbals', sp, root, layout)


def finish_instrument(cam, name, sp, root, layout):
    objs = meshes_of([o for o in sp.all_objects if o.type in ('MESH', 'CURVE')])
    rect = fit_in_box(cam, root, objs, BOXES[name])
    pts = eval_world_verts(objs, bpy.context.evaluated_depsgraph_get())
    hull_object(f'hit.{name}', pts, layout)
    add_empty(f'anchor.{name}', root.matrix_world.translation.copy(), layout)
    log(f'{name} ({rect[0]:.0f},{rect[1]:.0f})-({rect[2]:.0f},{rect[3]:.0f}) {rect[2] - rect[0]:.0f}×{rect[3] - rect[1]:.0f}')
    return rect


def meshes_of(objs):
    """The curve objects (ropes, cords) are replaced by mesh objects of their evaluated shape (they render the same),
    so the fitting and the hull see them."""
    out = []
    for o in objs:
        if o.type == 'CURVE':
            dg = bpy.context.evaluated_depsgraph_get()
            me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
            m = bpy.data.objects.new(o.name, me)
            for c in o.users_collection:
                c.objects.link(m)
            m.parent = o.parent
            m.matrix_parent_inverse = o.matrix_parent_inverse.copy()
            m.matrix_basis = o.matrix_basis.copy()
            m.visible_shadow = o.visible_shadow
            bpy.data.objects.remove(o, do_unlink=True)
            out.append(m)
        else:
            out.append(o)
    return out


# ================================================================== the lion (measured for the fit; the fallback sprite)

SKIP_LION = ('Plane', 'sun', 'fill', 'cam', 'lixi', 'floor', 'lantern')
IDLE_PTS_PER_POSE = 20000  # the idle poses' upper points kept for the clearances (a stride sample)


def load_lion(source):
    """Loads the lion from `source` (W1's art/lion.blend, or a lion.glb with the same clips) under `lion-root` (the
    court transform M_LION), bakes the fallback states (LION_CLIP_POSES) and measures it: the standing points (their
    3D hull, for the camera fit), the idle clip's upper points (for the lì xì and the lanterns), the standing head top
    and the jaw. Fills LION."""
    if source.lower().endswith('.blend'):
        objs = append_blend_lion(source)
    elif source.lower().endswith('.glb'):
        objs = import_glb(source, bpy.context.scene.collection)
        for o in objs:
            if 'lixi' in o.name.lower():  # the in-mouth envelope: the scene's own sprite is used instead
                o.hide_render = True
                o.hide_viewport = True
    else:
        fail(f'--lion must be a .glb or a .blend: {source}')
    rig = next((o for o in objs if o.type == 'ARMATURE'), None)
    if rig is None:
        fail(f'the lion source has no armature: {source}')
    root = bpy.data.objects.new('lion-root', None)
    bpy.context.scene.collection.objects.link(root)
    root.matrix_world = M_LION
    bpy.context.view_layer.update()
    for o in objs:
        if o.parent is None:
            o.parent = root
            o.matrix_parent_inverse = Matrix.Identity(4)
    meshes = [o for o in objs if o.type == 'MESH']
    actions = clip_actions()
    dg = bpy.context.evaluated_depsgraph_get
    idle = []
    for k in range(FIT_SAMPLES):
        set_clip(rig, actions, LION_IDLE_CLIP, k / (FIT_SAMPLES - 1))
        pts = eval_world_verts(meshes, dg())
        zmax = max(p.z for p in pts)
        upper = [p for p in pts if p.z > zmax * 0.5]
        idle += upper[::max(1, len(upper) // IDLE_PTS_PER_POSE)]
    states = pose_from_clips(rig, actions)
    bpy.context.scene.frame_set(states[LION_STAND_STATE][0])
    bpy.context.view_layer.update()
    stand = eval_world_verts(meshes, dg())
    if not stand:
        fail('the lion source has no visible mesh')
    jaw = rig.pose.bones.get(LION_JAW_BONE)
    LION.update(objs=objs, root=root, rig=rig, states=states, stand=stand, stand_hull=hull_points(stand), idle_pts=idle,
                top=max(stand, key=lambda p: p.z),
                jaw=(rig.matrix_world @ jaw.head) if jaw else None)
    log(f'lion: {len(meshes)} meshes, {len(stand)} vertices, head top {LION["top"].z:.3f} m, '
        f'{len(LION["stand_hull"])} hull points, {len(idle)} idle points')
    bpy.context.scene.frame_set(1)


def hull_points(pts):
    """The vertices of the 3D convex hull of `pts` (their projection's extremes are the projected hull's)."""
    bm = bmesh.new()
    verts = [bm.verts.new(p) for p in pts]
    res = bmesh.ops.convex_hull(bm, input=verts)
    out = [g.co.copy() for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
    bm.free()
    return out


def measure_lion_on_screen(cam):
    """The lion's screen hulls the lanterns keep off: the standing pose (its tap area) and the idle poses' upper points."""
    LION['stand_px'] = hull2d([tuple(cam.project(p)) for p in LION['stand_hull']])
    LION['idle_px'] = hull2d([tuple(cam.project(p)) for p in LION['idle_pts']])
    log('lion screen hull (standing): ' + ' '.join(f'{x:.0f},{y:.0f}' for x, y in LION['stand_px'][::max(1, len(LION['stand_px']) // 24)]))


def build_lion(cam, sprites, layout):
    """The fallback lion (sprite `lion`, movable: no shadow in the plate): the loaded lion (placed by M_LION) posed for
    each state. hit.lion is the hull of the standing pose; anchor.lion the floor origin."""
    states = LION['states']
    sp = sprite(sprites, 'lion', movable=1, states=json.dumps(states, separators=(',', ':')))
    for o in LION['objs'] + [LION['root']]:
        put(o, sp)
    hull_object('hit.lion', LION['stand_hull'], layout)
    add_empty('anchor.lion', lion_world((0, 0, 0)), layout)
    r = cam.rect(LION['stand_hull'])
    log(f'lion standing ({r[0]:.0f},{r[1]:.0f})-({r[2]:.0f},{r[3]:.0f}) {r[2] - r[0]:.0f}×{r[3] - r[1]:.0f} ({(r[3] - r[1]) / DESIGN[1] * 100:.1f} % of the height)')
    return r


def append_blend_lion(path):
    """art/lion.blend's lion (its rig, meshes and every action: the clips) linked into the scene; cameras, lights, the
    floor, props and the in-mouth `lixi` are dropped."""
    if not os.path.isfile(path):
        fail(f'lion source missing: {path}')
    with bpy.data.libraries.load(path) as (src, dst):
        dst.objects = list(src.objects)
        dst.actions = list(src.actions)
    keep = []
    for o in dst.objects:
        if o is None:
            continue
        chain, p = [o.name], o.parent
        while p is not None:
            chain.append(p.name)
            p = p.parent
        mats = [s.material.name for s in o.material_slots if s.material]
        if o.type in ('CAMERA', 'LIGHT') or any(n.startswith(SKIP_LION) for n in chain) or any(m.startswith(SKIP_LION) for m in mats):
            bpy.data.objects.remove(o, do_unlink=True)
            continue
        bpy.context.scene.collection.objects.link(o)
        keep.append(o)
    return keep


def clip_actions():
    """The source's clips by name (`Armature|hop.001` → `hop`)."""
    return {a.name.split('|')[-1].split('.')[0]: a for a in bpy.data.actions}


def set_clip(rig, actions, clip, frac):
    """Poses `rig` at `frac` of `clip`'s length (its NLA tracks dropped, so only that action drives it)."""
    act = actions.get(clip) or next((a for n, a in actions.items() if n.endswith(clip)), None)
    if act is None:
        fail(f'the lion has no clip "{clip}"; clips: {", ".join(sorted(actions))}')
    if rig.animation_data is None:
        rig.animation_data_create()
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    rig.animation_data.action = act
    if getattr(act, 'slots', None) and len(act.slots) > 0:
        rig.animation_data.action_slot = act.slots[0]
    f0, f1 = act.frame_range
    bpy.context.scene.frame_set(int(round(f0 + (f1 - f0) * frac)))
    bpy.context.view_layer.update()


def pose_from_clips(rig, actions):
    """Samples each state's clip moment (LION_CLIP_POSES) onto one new action, the states at frames 10, 20, … (the
    sprite's `states` prop poses the lion by timeline frame)."""
    poses = {}
    for st, (clip, frac) in LION_CLIP_POSES.items():
        set_clip(rig, actions, clip, frac)
        poses[st] = {pb.name: pb.matrix_basis.copy() for pb in rig.pose.bones}
    baked = bpy.data.actions.new('fallback_poses')
    rig.animation_data.action = baked
    if getattr(baked, 'slots', None) is not None and len(baked.slots) > 0:
        rig.animation_data.action_slot = baked.slots[0]
    states = {}
    for i, (st, pose) in enumerate(poses.items()):
        f = 10 * (i + 1)
        for pb in rig.pose.bones:
            pb.matrix_basis = pose[pb.name]
            pb.keyframe_insert('location', frame=f)
            pb.keyframe_insert('rotation_quaternion' if pb.rotation_mode == 'QUATERNION' else 'rotation_euler', frame=f)
            pb.keyframe_insert('scale', frame=f)
        states[st] = [f]
    return states


# ================================================================== plates, render settings, camera.json

def render_settings(scene, transparent, samples=SAMPLES):
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.render.resolution_x, scene.render.resolution_y = RENDER
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'Standard'
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = -0.25
    scene.render.film_transparent = transparent
    scene.frame_start, scene.frame_end = 1, 50


def make_plates(master, cam, sun, worlds, sprites, layouts):
    """One scene per plate, all linking the content collections, the camera and the Sun. A content plate renders its
    own collection and keeps the others indirect-only; a sky plate excludes them all. The sprites and the layout live
    in the `floor` plate."""
    scenes = {}
    for name in PLATES:
        sc = master if name == 'floor' else bpy.data.scenes.new(name)
        sc.name = name
        sc.use_fake_user = True
        if sc is not master:
            sc.collection.objects.link(cam.obj)
            sc.collection.objects.link(sun)
            for c in CONTENT:
                sc.collection.children.link(COLL[c])
            sc.collection.children.link(layouts[name])
        sc.camera = cam.obj
        sc.world = worlds['sky-sunset'] if name == 'sky-sunset' else worlds['sky-day']
        render_settings(sc, transparent=not name.startswith('sky'))
        scenes[name] = sc
    for name, sc in scenes.items():
        bpy.context.window_manager.windows[0].scene = sc  # a new scene gets its layer collections only once shown
        vl = sc.view_layers[0]
        for c in CONTENT:
            lc = vl.layer_collection.children[c]
            if name.startswith('sky'):
                lc.exclude = True
            else:
                lc.exclude = False
                # The floor plate cuts out (holdout) whatever stands on it, so it may be drawn above or below far
                # and mid; the others keep the rest indirect-only (their shadows and bounce).
                lc.holdout = name == 'floor' and c in ('far', 'mid')
                lc.indirect_only = c != name and not lc.holdout
    return scenes


def write_camera_json(path, cam, sun, rects):
    p = cam.project
    to_lion = M_LION.inverted()
    tail_y = max((to_lion @ v).y for v in LION['stand_hull'])  # the tail tip, back along the lion's own +Y
    info = {
        'stage': list(DESIGN),
        'render': list(RENDER),
        'camera': {
            'location': [round(v, 4) for v in cam.obj.location],
            'rotation_euler_xyz': [round(v, 6) for v in cam.obj.rotation_euler],
            'target': [round(v, 4) for v in cam.target],
            'lens_mm': LENS, 'sensor_width_mm': SENSOR, 'sensor_fit': 'HORIZONTAL',
            'hfov_deg': round(math.degrees(2 * math.atan(SENSOR / 2 / LENS)), 3),
            'vfov_deg': round(math.degrees(2 * math.atan(SENSOR * DESIGN[1] / DESIGN[0] / 2 / LENS)), 3),
            'clip': [0.1, 400],
            'note': 'Blender Z-up. three.js (Y-up): (x, y, z)_three = (x, z, -y)_blender. Camera looks along its -Z.',
        },
        'sun': {'rotation_euler_xyz': [round(v, 6) for v in sun.rotation_euler],
                'direction_to_sun': [round(v, 4) for v in (sun.matrix_world.to_3x3() @ Vector((0, 0, 1)))],
                'color_srgb': SUN_COLOR, 'energy': SUN_ENERGY},
        'lion': {
            'location': [round(v, 4) for v in LION_LOCATION],
            'yaw_deg': LION_YAW_DEG,
            'scale': LION_SCALE,
            'note': 'Placement of the GLB lion (its own frame: floor origin, facing -Y), Blender world: '
                    'translate(location) · rotateZ(yaw_deg) · scale. three.js: position (x, z, -y), rotation.y = yaw.',
        },
        'floor': 'z = 0; the lion stands on it where `lion` puts it',
        'plates': ['sky-day|sky-sunset', 'floor', 'far', 'mid', '<three.js lion>', 'front'],
        'screen_px': {
            'lion_origin': rnd(p(lion_world((0, 0, 0)))),
            'lion_muzzle_floor': rnd(p(lion_world((0, -0.45, 0)))),
            'lion_tail_floor': rnd(p(lion_world((0, tail_y, 0)))),
            'lion_head_top_standing': rnd(p(LION['top'])),
            'lion_jaw_standing': rnd(p(LION['jaw'] if LION['jaw'] is not None else LION['top'])),
            'lixi_centre': rnd(p(LIXI_C)),
            'lixi_top_of_string': rnd(p(Vector(LIXI_C) + Vector((0, 0, LIXI_SIZE[2] / 2 + LIXI_STRING)))),
        },
        'lixi_world': [round(v, 3) for v in LIXI_C],
        'lion_height_frac': round((rects['lion'][3] - rects['lion'][1]) / DESIGN[1], 4),
        'stage_scale_px_per_m_at_origin': None,
        'instrument_rects_px': {k: [round(v, 1) for v in r] for k, r in rects.items()},
    }
    a, b = p(lion_world((-0.5, 0, 0))), p(lion_world((0.5, 0, 0)))
    info['stage_scale_px_per_m_at_origin'] = round(math.hypot(a.x - b.x, a.y - b.y), 1)
    with open(path, 'w', encoding='utf8') as f:
        json.dump(info, f, indent=2)
        f.write('\n')
    log(f'camera.json: lion origin {info["screen_px"]["lion_origin"]}, lì xì {info["screen_px"]["lixi_centre"]}')


def rnd(v):
    return [round(v.x, 1), round(v.y, 1)]


def enable_gpu():
    """Cycles on the GPU when there is one (this process only; the render step runs on whatever its Blender has)."""
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        for kind in ('OPTIX', 'CUDA', 'HIP', 'ONEAPI', 'METAL'):
            try:
                prefs.compute_device_type = kind
            except TypeError:
                continue
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == kind]
            if gpus:
                for d in prefs.devices:
                    d.use = True
                return True
    except Exception as ex:  # noqa: BLE001 — no Cycles preferences in this build: CPU
        log(f'gpu: {ex}')
    return False


def main():
    global DESIGN, RENDER, M_GOLD
    args = parse_args('build_lion_dance', required=('out', 'params', 'camera', 'lion', 'court'))
    params = args['params']
    DESIGN = [params['design']['width'], params['design']['height']]
    RENDER = [round(DESIGN[0] * params['renderScale']), round(DESIGN[1] * params['renderScale'])]
    random.seed(SEED)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    master = bpy.context.scene
    master.name = 'floor'
    render_settings(master, transparent=True)
    for name in CONTENT:
        COLL[name] = new_coll(name, master.collection)
    sprites = new_coll('sprites', master.collection)
    COLL['scratch'] = new_coll('scratch', master.collection)  # helper geometry, removed before saving
    layouts = {name: bpy.data.collections.new(f'layout.{name}') for name in PLATES}
    for c in layouts.values():
        c.hide_render = True
    master.collection.children.link(layouts['floor'])
    worlds = {'sky-day': day_world(), 'sky-sunset': sunset_world()}
    master.world = worlds['sky-day']
    sun = make_sun(master)
    load_lion(args['lion'])
    cam = Cam(master)
    cam.fit(LION['stand_hull'])
    r = cam.rect(LION['stand_hull'])
    if (r[3] - r[1]) / DESIGN[1] < LION_HEIGHT_MIN_FRAC:
        fail(f'the standing lion is {(r[3] - r[1]) / DESIGN[1] * 100:.1f} % of the screen height (min {LION_HEIGHT_MIN_FRAC * 100:.0f} %)')
    measure_lion_on_screen(cam)
    place_lixi(cam)
    M_GOLD = mat('gold', '#E4AE3A', rough=0.35, metal=0.7)
    font = load_font()
    layout = layouts['floor']

    build_floor(cam)
    build_far(cam, args['court'], font)
    build_mid(cam, args['court'], font, sprites, layout)
    build_front(cam)
    for o in COLL['front'].all_objects:
        o.visible_shadow = False
    rects = {
        'drum': build_drum(cam, sprites, layout),
        'gong': build_gong(cam, sprites, layout),
        'cymbals': build_cymbals(cam, sprites, layout),
    }
    rects['lion'] = build_lion(cam, sprites, layout)
    for name, r in rects.items():  # the gaps the TypeScript rules check (raw boxes; the hulls are padded by hitPad)
        for other, q in rects.items():
            if name < other:
                gx = max(q[0] - r[2], r[0] - q[2], 0)
                gy = max(q[1] - r[3], r[1] - q[3], 0)
                log(f'gap {name}–{other}: {math.hypot(gx, gy):.0f} px (boxes)')
    for o in list(COLL['scratch'].all_objects):
        bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(COLL.pop('scratch'))
    write_camera_json(args['camera'], cam, sun, rects)
    make_plates(master, cam, sun, worlds, sprites, layouts)
    bpy.context.window_manager.windows[0].scene = master
    master.frame_set(1)
    bpy.ops.wm.save_as_mainfile(filepath=args['out'], compress=True)
    log(f'saved {args["out"]}')


main()
