# Múa lân (spec-mua-lan, W1): the lion's animation clips on BODY_RIG. Imported by export_lion_glb.py, never run.
#
# Every clip is a set of channel curves (degrees / metres, 30 fps) fed through one pose function ported from the
# approved choreography (scratchpad lion/full/dance.py): legs keep their feet under the hips (crouch solve), the cloth
# spine follows the head turn with a lag, the ears flop with the head's motion. All channels default to the neutral
# standing pose, so every one-shot starts and ends at it (clean cross-fades with `idle`). Parent's fixes: a crouch
# before every hop, ear / pompom flaps big enough to see, the lì xì caught in the mouth (`rear_catch`).
#
# Clips (frame 0 … L at 30 fps):
#   loops     sleep, idle
#   one-shots wake (sleep -> idle pose), lie_down (idle -> sleep pose), look, scratch, creep, hop, hop_wild, sway, bow,
#             shake, nuzzle, rear_catch, chew, happy
#   additive  blink (lids), snap (jaw) — the runtime makes them additive (reference = frame 0 = rest)
import math

import bpy

FPS = 30
R = math.radians
CATCH_FRAME = 30  # rear_catch: the jaw snaps shut on the lì xì (runtime shows node `lixi` from here)


def ease(t):
    return t * t * (3 - 2 * t)


def curve(keys):
    keys = sorted(keys)

    def f(x):
        if x <= keys[0][0]:
            return keys[0][1]
        for (a, va), (b, vb) in zip(keys, keys[1:]):
            if x <= b:
                return va + (vb - va) * ease((x - a) / (b - a)) if b > a else vb
        return keys[-1][1]
    return f


def alt(start, end, period, a, b):
    out, v, f = [], 0, start
    while f <= end + 1e-6:
        out.append((f, a if v % 2 == 0 else b))
        v += 1
        f += period / 2
    return out


def wave(amp, period, phase=0.0, base=0.0):
    return lambda f: base + amp * math.sin(2 * math.pi * f / period + phase)


SLEEP = dict(neck_p=-30, head_p=14, head_r=6, ear=-18, ear_up=-15, lid=180, fh_up=-0.34, rh_up=-0.38, tail_p=-10)

CLIPS = {}


def clip(name, length, loop=False, **ch):
    CLIPS[name] = (length, loop, {k: (curve(v) if isinstance(v, list) else v) for k, v in ch.items()})


# ------------------------------------------------------------------------------------------------ loops
clip('sleep', 120, loop=True,
     neck_p=wave(2.0, 120, base=SLEEP['neck_p']), head_p=SLEEP['head_p'], head_r=SLEEP['head_r'],
     ear=[(0, -18), (78, -18), (82, -6), (86, -18), (90, -8), (95, -18), (120, -18)],
     ear_up=SLEEP['ear_up'], lid=SLEEP['lid'],
     fh_up=wave(0.014, 120, base=SLEEP['fh_up']), rh_up=wave(0.014, 120, -0.5, SLEEP['rh_up']),
     tail_p=wave(3, 120, base=SLEEP['tail_p']))
clip('idle', 120, loop=True, breath=1, sway=1,
     head_t=wave(5, 120), head_p=wave(2, 60), ear=wave(4, 60), ear_up=wave(3, 60))

# ------------------------------------------------------------------------------------------------ wake / lie down
clip('wake', 100,
     lid=[(0, 180), (10, 180), (13, 120), (16, 180), (20, 90), (24, 160), (30, 30), (40, 45), (62, 20), (76, 0)],
     fh_up=[(0, -0.34), (30, -0.34), (55, -0.06), (72, -0.06), (88, 0)],
     rh_up=[(0, -0.38), (34, -0.30), (55, 0.04), (72, 0.04), (88, 0)],
     stretch=[(0, 0), (34, 0), (50, 1), (68, 1), (82, 0)],
     jaw=[(0, 0), (36, 0), (46, 48), (62, 50), (72, 4), (76, 0)],
     neck_p=[(0, -30), (30, -30), (42, -8), (50, 14), (66, 14), (82, 0)],
     head_p=[(0, 14), (30, 14), (50, -12), (66, -12), (82, 0)],
     head_r=[(0, 6), (35, 6), (56, -6), (82, 0)],
     ear=[(0, -18), (36, -18), (52, 0), (76, 0), *alt(78, 90, 4, 26, -8), (94, 0)],
     ear_up=[(0, -15), (40, -15), (54, 0), (76, 0), *alt(78, 90, 4, 22, -12), (94, 0)],
     tail_p=[(0, -10), (50, -10), (64, -24), (84, 0)])
clip('lie_down', 70,
     neck_p=[(0, 0), (12, -28), (24, -20), (56, -30), (70, -30)],
     head_p=[(0, 0), (12, 14), (70, 14)], head_r=[(0, 0), (30, 0), (56, 6), (70, 6)],
     fh_up=[(0, 0), (12, -0.1), (24, -0.08), (52, -0.34), (70, -0.34)],
     rh_up=[(0, 0), (20, 0), (54, -0.38), (70, -0.38)],
     lid=[(0, 0), (30, 0), (38, 120), (42, 60), (56, 180), (70, 180)],
     jaw=[(0, 0), (28, 0), (36, 22), (44, 0)],
     ear=[(0, 0), (20, 0), (56, -18), (70, -18)], ear_up=[(0, 0), (20, 0), (56, -15), (70, -15)],
     tail_p=[(0, 0), (30, 0), (56, -10), (70, -10)])

# ------------------------------------------------------------------------------------------------ idle variety
clip('look', 90,
     head_t=[(0, 0), (12, -28), (30, -28), (44, 26), (62, 26), (78, 0)],
     neck_t=[(0, 0), (14, -10), (32, -10), (46, 10), (64, 10), (80, 0)],
     head_r=[(0, 0), (14, 10), (30, 12), (44, -10), (62, -12), (78, 0)],
     ear=[(0, 0), (8, 14), (70, 14), (84, 0)], ear_up=[(0, 0), (8, 10), (70, 10), (84, 0)])
clip('scratch', 70,
     neck_t=[(0, 0), (8, -48), (52, -48), (62, 0)], head_t=[(0, 0), (8, -30), (52, -30), (62, 0)],
     head_r=[(0, 0), (8, 14), (52, 14), (62, 0)], head_p=[(0, 0), (8, 10), (52, 10), (62, 0)],
     neck_p=[(0, 0), (8, -12), (52, -12), (62, 0)],
     kick_rr=[(0, 0), (10, 0), *alt(12, 48, 6, -34, 12), (52, 0)],
     rh_up=[(0, 0), (8, -0.03), (52, -0.03), (60, 0)], rh_pitch=[(0, 0), (8, 4), (52, 4), (60, 0)],
     lid=[(0, 0), (10, 0), (16, 80), (46, 80), (54, 0)],
     jaw=[(0, 0), (10, 0), *alt(12, 46, 6, 10, 2), (50, 0)],
     ear=[(0, 0), (14, -10), (50, -10), (60, 0)])
clip('creep', 120,
     root_y=[(0, 0), (50, -0.2), (80, -0.2), (112, 0)],
     root_x=[(0, 0), (50, -0.06), (80, -0.06), (112, 0)],
     step_fl=[(0, 0), *[(4 + 8 * i, -14 if i % 2 == 0 else 6) for i in range(6)], (50, 0), (82, 0),
              *[(84 + 6 * i, -12 if i % 2 == 0 else 6) for i in range(4)], (110, 0)],
     step_fr=[(0, 0), *[(4 + 8 * i, 6 if i % 2 == 0 else -14) for i in range(6)], (50, 0), (82, 0),
              *[(84 + 6 * i, 6 if i % 2 == 0 else -12) for i in range(4)], (110, 0)],
     fh_up=[(0, 0), (8, -0.05), (50, -0.05), (56, 0), (82, 0), (88, -0.04), (108, -0.04), (116, 0)],
     rh_up=[(0, 0), (8, -0.04), (50, -0.04), (56, 0), (82, 0), (88, -0.03), (108, -0.03), (116, 0)],
     neck_p=[(0, 0), (8, -8), (48, -8), (58, 18), (76, 18), (86, -4), (112, 0)],
     head_p=[(0, 0), (8, 4), (48, 4), (58, -16), (76, -16), (86, 2), (112, 0)],
     head_t=[(0, 0), (12, 10), (24, -10), (36, 10), (48, 0), (112, 0)],
     head_r=[(0, 0), (58, 0), (64, 10), (72, -6), (78, 0)],
     jaw=[(0, 0), (58, 0), *alt(60, 72, 4, 8, 0), (76, 0)],
     ear=[(0, 0), (8, 16), (100, 16), (112, 0)], ear_up=[(0, 0), (56, 0), (60, 14), (76, 14), (84, 0)],
     tail_p=[(0, 0), (8, -12), (100, -12), (112, 0)])

# ------------------------------------------------------------------------------------------------ reactions
clip('hop', 22,  # crouch 0-5, launch 5-9, air 9-13, land 13-16, settle 16-22
     fh_up=[(0, 0), (5, -0.08), (8, 0.03), (13, 0.0), (16, -0.06), (22, 0)],
     rh_up=[(0, 0), (5, -0.07), (8, 0.03), (13, 0.0), (16, -0.05), (22, 0)],
     root_up=[(0, 0), (6, 0), (10, 0.13), (12, 0.13), (15, 0), (22, 0)],
     tuck_air=[(0, 0), (7, 0), (10, 0.6), (12, 0.6), (15, 0), (22, 0)],
     head_p=[(0, 0), (5, 8), (9, -10), (13, -4), (16, 8), (22, 0)],
     neck_p=[(0, 0), (5, -6), (9, 8), (16, -4), (22, 0)],
     jaw=[(0, 0), (7, 0), (10, 22), (14, 10), (18, 0)],
     ear_up=[(0, 0), (5, 12), (9, -28), (13, 24), (17, -12), (22, 0)],
     ear_flap=[(0, 0), (9, 0), (12, 14), (16, -10), (22, 0)],
     tail_p=[(0, 0), (5, 6), (10, -18), (16, 4), (22, 0)],
     pom=[(0, 0), (5, -15), (10, 28), (16, -18), (22, 0)])
clip('hop_wild', 28,  # deeper crouch, higher hop, head toss and twist
     fh_up=[(0, 0), (6, -0.12), (9, 0.04), (16, 0.0), (19, -0.08), (28, 0)],
     rh_up=[(0, 0), (6, -0.1), (9, 0.04), (16, 0.0), (19, -0.07), (28, 0)],
     root_up=[(0, 0), (7, 0), (12, 0.21), (14, 0.21), (18, 0), (28, 0)],
     root_yaw=[(0, 0), (7, 0), (12, 12), (18, -6), (24, 0)],
     tuck_air=[(0, 0), (8, 0), (12, 0.9), (14, 0.9), (18, 0), (28, 0)],
     head_t=[(0, 0), (6, -8), (12, 22), (18, -14), (24, 0)],
     head_r=[(0, 0), (12, -12), (18, 10), (24, 0)],
     head_p=[(0, 0), (6, 10), (11, -14), (16, -4), (19, 10), (28, 0)],
     neck_p=[(0, 0), (6, -8), (11, 12), (19, -6), (28, 0)],
     jaw=[(0, 0), (8, 0), (12, 32), (17, 14), (22, 0)],
     ear_up=[(0, 0), (6, 16), (11, -36), (15, 30), (19, -18), (24, 8), (28, 0)],
     ear_flap=[(0, 0), *alt(10, 24, 6, 26, -18), (28, 0)],
     tail_p=[(0, 0), (6, 8), (12, -24), (19, 6), (28, 0)], wag=[(0, 0), (10, 1), (22, 1), (28, 0)],
     pom=[(0, 0), (6, -18), (12, 32), (19, -22), (24, 8), (28, 0)])
clip('sway', 48,  # calm: one slow side-to-side sway
     neck_t=[(0, 0), (12, 12), (36, -12), (48, 0)], head_r=[(0, 0), (12, -8), (36, 8), (48, 0)],
     head_t=[(0, 0), (12, 6), (36, -6), (48, 0)], body_sway=[(0, 0), (12, 6), (36, -6), (48, 0)],
     root_x=[(0, 0), (12, 0.03), (36, -0.03), (48, 0)],
     fh_up=[(0, 0), (12, -0.03), (24, 0), (36, -0.03), (48, 0)],
     ear=[(0, 0), (12, 10), (36, -10), (48, 0)], lid=[(0, 0), (12, 30), (36, 30), (46, 0)],
     tail_t=[(0, 0), (14, -10), (38, 10), (48, 0)])
clip('bow', 40,  # deep bow with a blink
     neck_p=[(0, 0), (10, -32), (22, -32), (34, 0)], head_p=[(0, 0), (10, 16), (22, 16), (34, 0)],
     fh_up=[(0, 0), (10, -0.12), (22, -0.12), (34, 0)], rh_up=[(0, 0), (10, 0.03), (22, 0.03), (34, 0)],
     lid=[(0, 0), (12, 0), (15, 180), (19, 180), (23, 0)],
     ear_up=[(0, 0), (10, -12), (22, -12), (27, 18), (32, -8), (38, 0)],
     ear=[(0, 0), (10, -10), (24, -10), (34, 0)],
     tail_p=[(0, 0), (10, -20), (22, -20), (34, 0)], pom=[(0, 0), (10, 15), (24, -18), (30, 8), (36, 0)])
clip('shake', 30,  # fast head shake with ear flaps (the runtime skips it under reduced motion)
     head_t=[(0, 0), *alt(4, 22, 6, 24, -24), (28, 0)], neck_t=[(0, 0), *alt(5, 23, 6, 8, -8), (28, 0)],
     head_r=[(0, 0), *alt(4, 22, 6, -8, 8), (28, 0)],
     ear_flap=[(0, 0), *alt(6, 24, 6, -32, 28), (29, 0)], ear_up=[(0, 0), *alt(6, 24, 6, 22, -18), (29, 0)],
     jaw=[(0, 0), (4, 12), (22, 12), (28, 0)], lid=[(0, 0), (4, 60), (22, 60), (28, 0)],
     pom=[(0, 0), *alt(6, 24, 6, 24, -24), (29, 0)])
clip('nuzzle', 50,  # leans toward the camera (front-left), rubs, eyes half shut
     neck_t=[(0, 0), (12, -24), (38, -24), (48, 0)], neck_p=[(0, 0), (12, -10), (38, -10), (48, 0)],
     head_t=[(0, 0), (12, -12), (38, -12), (48, 0)],
     head_r=[(0, 0), (12, 0), (18, 10), (24, -8), (30, 10), (36, -6), (44, 0)],
     root_y=[(0, 0), (12, -0.06), (38, -0.06), (48, 0)], root_x=[(0, 0), (12, -0.04), (38, -0.04), (48, 0)],
     lid=[(0, 0), (12, 0), (16, 100), (34, 100), (40, 0)], jaw=[(0, 0), (14, 6), (36, 6), (42, 0)],
     ear=[(0, 0), (14, -12), (36, -12), (46, 0)], ear_up=[(0, 0), (14, -10), (36, -10), (42, 12), (48, 0)],
     wag=[(0, 0), (14, 1), (36, 1), (44, 0)])
F = CATCH_FRAME
clip('rear_catch', 80,  # crouch, rear up on the hind legs, snap the lì xì at F, chew, land, settle
     fh_up=[(0, 0), (8, -0.08), (20, 0.30), (46, 0.30), (54, -0.06), (62, 0)],
     fh_pitch=[(0, 0), (8, 0), (20, -14), (46, -14), (54, 0)],
     rh_up=[(0, 0), (8, -0.06), (20, -0.07), (46, -0.07), (54, -0.05), (62, 0)],
     tuck_front=[(0, 0), (8, 0), (20, 1), (46, 1), (54, 0)],
     neck_p=[(0, 0), (8, -6), (20, 18), (F, 24), (44, 18), (54, 0), (60, 4), (66, 0)],
     head_p=[(0, 0), (8, 4), (20, -16), (F, -6), *alt(F + 3, 44, 6, -9, -3), (46, -4), (54, 0)],
     head_r=[(0, 0), (20, 0), (F, -8), (46, 0)],
     jaw=[(0, 0), (16, 0), (22, 46), (F - 3, 46), (F, 0), *alt(F + 3, 45, 6, 14, 0), (48, 0)],
     lid=[(0, 0), (F - 1, 0), (F + 1, 90), (F + 4, 0)],
     ear_up=[(0, 0), (18, -20), (22, 10), (F, 26), (F + 4, -12), (40, 10), (46, 0), (54, -26), (58, 16), (64, 0)],
     ear=[(0, 0), (20, 12), (46, 12), (56, 0)],
     tail_p=[(0, 0), (8, 0), (20, -14), (46, -14), (54, 0)],
     pom=[(0, 0), (F, -26), (F + 4, 22), (F + 8, 0), (54, -22), (58, 16), (64, 0)])
clip('chew', 36,
     jaw=[(0, 0), *alt(2, 30, 6, 16, 0), (34, 0)], head_p=[(0, 0), *alt(2, 30, 6, -4, 2), (34, 0)],
     ear=[(0, 0), (4, 10), (30, 10), (36, 0)], lid=[(0, 0), (4, 40), (30, 40), (36, 0)])
clip('happy', 60,  # happy nods with the ears flapping, tail wagging
     head_p=[(0, 0), *alt(4, 44, 8, 14, -4), (52, 0)], neck_p=[(0, 0), *alt(4, 44, 8, 6, -2), (52, 0)],
     head_r=[(0, 0), *alt(4, 44, 16, 8, -8), (52, 0)],
     ear_flap=[(0, 0), *alt(4, 48, 8, 30, -18), (54, 0)], ear_up=[(0, 0), *alt(6, 48, 8, 24, -14), (54, 0)],
     wag=[(0, 0), (6, 1), (48, 1), (56, 0)], jaw=[(0, 0), (6, 20), (46, 20), (52, 0)],
     lid=[(0, 0), (6, 50), (46, 50), (52, 0)],
     fh_up=[(0, 0), *alt(4, 44, 8, -0.02, 0.015), (52, 0)],
     pom=[(0, 0), *alt(4, 48, 8, 20, -16), (54, 0)])

# ------------------------------------------------------------------------------------------------ additive layers
clip('blink', 7, only=('lid_L', 'lid_R'), lid=[(0, 0), (2, 180), (3, 180), (6, 0)])
clip('snap', 8, only=('jaw', 'head_ctrl'), jaw=[(0, 0), (2, 42), (4, 30), (7, 0)], head_p=[(0, 0), (2, -8), (4, -6), (7, 0)])


# ------------------------------------------------------------------------------------------------ pose
def breath(f):
    return 0.014 * math.sin(2 * math.pi * f / 60)


def crouch_angles(drop):
    drop = max(drop, 0.0)
    th = math.degrees(math.acos(max(1 - drop / 0.58, 0.2)))
    return -th, 2 * th


def make_pose_fn(length, loop, ch):
    def g(name, f):
        v = ch.get(name)
        if v is None:
            return 0.0
        if loop:
            f = f % length
        return v(f) if callable(v) else v

    def headturn(f):
        return g('neck_t', f) + g('head_t', f)

    def pose(f):
        out = {}
        fade = 1.0 if loop else min(1.0, max(0.0, (length - f) / 12))  # one-shots: lagged follow-through settles by the end

        def ht(x):
            h = headturn(f)
            return h + fade * (headturn(x) - h)

        def lagg(name, x):
            v = g(name, f)
            return v + fade * (g(name, x) - v)
        ba, sa = g('breath', f), g('sway', f)
        fu = g('fh_up', f) + ba * breath(f)
        ru = g('rh_up', f) + ba * breath(f)
        out['root'] = ((g('root_x', f), g('root_up', f), -g('root_y', f)), (0, g('root_yaw', f), 0))
        out['front_hips'] = ((0, fu, 0), (g('fh_pitch', f), 0, 0))
        out['rear_hips'] = ((0, ru, 0), (g('rh_pitch', f), 0, 0))
        out['neck'] = (None, (g('neck_p', f) + 120 * ba * breath(f), g('neck_r', f), g('neck_t', f)))
        lagc = [(0.22, 2), (0.18, 5), (0.12, 8), (-0.10, 11), (-0.16, 14)]
        for i, (k, lag) in enumerate(lagc):
            ph = 2 * math.pi * (f - 3 * lag) / 60
            sw = k * ht(f - lag) + sa * 1.6 * math.sin(ph) + lagg('body_sway', f - lag) * (1 if i < 3 else -0.6)
            pitch = sa * 1.2 * math.sin(ph) + 60 * ba * breath(f - lag)
            out['spine%d' % (i + 1)] = (None, (pitch, 0, sw))
        wag = g('wag', f) * 18 * math.sin(2 * math.pi * f / 12)
        out['tail'] = (None, (-8 + g('tail_p', f) + sa * 3 * math.sin(2 * math.pi * f / 60) - 12 * g('tuck_front', f), 0,
                              -0.3 * ht(f - 18) + wag + g('tail_t', f)))
        fth, fsh = crouch_angles(-fu) if fu < 0 else (0, 0)
        rth, rsh = crouch_angles(-ru) if ru < 0 else (0, 0)
        st, tf, ta = g('stretch', f), g('tuck_front', f), g('tuck_air', f)
        sfl, sfr, kr = g('step_fl', f), g('step_fr', f), g('kick_rr', f)
        lift_fl, lift_fr = max(0, -sfl) / 14, max(0, -sfr) / 14
        out['thigh_FL'] = (None, (fth + sfl - 30 * st - 55 * tf - 20 * ta, 0, 0))
        out['shin_FL'] = (None, (fsh + 30 * lift_fl + 10 * st + 85 * tf + 40 * ta, 0, 0))
        out['thigh_FR'] = (None, (fth + sfr - 30 * st - 60 * tf - 20 * ta, 0, 0))
        out['shin_FR'] = (None, (fsh + 30 * lift_fr + 10 * st + 80 * tf + 40 * ta, 0, 0))
        out['thigh_RL'] = (None, (rth - sfr * 0.7 + 18 * st - 20 * ta, 0, 0))
        out['shin_RL'] = (None, (rsh + 40 * ta, 0, 0))
        out['thigh_RR'] = (None, (rth - sfl * 0.7 + kr + 18 * st - 20 * ta, 0, 0))
        out['shin_RR'] = (None, (rsh + 30 * min(abs(kr) / 12, 1) + 40 * ta, 0, 0))
        out['head_ctrl'] = (None, (g('head_p', f), g('head_r', f), g('head_t', f)))
        out['jaw'] = (None, (g('jaw', f), 0, 0))
        lv = g('lid', f)
        out['lid_L'] = out['lid_R'] = (None, (lv, 0, 0))
        flop = fade * (-0.8 * (headturn(f) - headturn(f - 4)) + 0.5 * (g('head_p', f) - g('head_p', f - 3)))
        e, ef, eu = g('ear', f), g('ear_flap', f), g('ear_up', f)
        out['ear_L'] = (None, (0, -eu, e + ef + flop))
        out['ear_R'] = (None, (0, eu, -(e + ef) + flop))
        out['horn_pom'] = (None, (g('pom', f), 0, 0))
        return out
    return pose


# ------------------------------------------------------------------------------------------------ bake
def _fcurve(act, rig, path, index, group):
    if hasattr(act, 'fcurve_ensure_for_datablock'):
        return act.fcurve_ensure_for_datablock(rig, path, index=index, group_name=group)
    return act.fcurves.new(path, index=index, action_group=group)


def bake(rig, names=None):
    """Creates one action per clip on `rig` (all pose bones keyed every frame), each on its own muted NLA track."""
    pb = rig.pose.bones
    for b in pb:
        b.rotation_mode = 'XYZ'
    if not rig.animation_data:
        rig.animation_data_create()
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    rig.animation_data.action = None
    bpy.context.scene.render.fps = FPS
    info = {}
    for name in (names or CLIPS):
        length, loop, ch = CLIPS[name]
        only = ch.pop('only', None)
        pose = make_pose_fn(length, loop, ch)
        frames = list(range(0, length + 1))
        samples = [pose(f) for f in frames]
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        rig.animation_data.action = act
        for b in pb:
            keyed = only is None or b.name in only
            for prop, idx in (('location', 0), ('rotation_euler', 1)):
                for axis in range(3):
                    vals = []
                    for s in samples:
                        v = s.get(b.name) if keyed else None
                        val = 0.0
                        if v is not None and v[idx] is not None:
                            val = v[idx][axis]
                            if prop == 'rotation_euler':
                                val = math.radians(val)
                        vals.append(val)
                    fc = _fcurve(act, rig, 'pose.bones["%s"].%s' % (b.name, prop), axis, b.name)
                    fc.keyframe_points.add(len(frames))
                    co = []
                    for fr, val in zip(frames, vals):
                        co += [fr, val]
                    fc.keyframe_points.foreach_set('co', co)
                    fc.keyframe_points.foreach_set('interpolation', [1] * len(frames))  # LINEAR
                    fc.update()
        rig.animation_data.action = None
        tr = rig.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 0, act)
        tr.mute = True
        info[name] = {'frames': length, 'seconds': round(length / FPS, 3), 'loop': loop}
    for b in pb:
        b.location = (0, 0, 0)
        b.rotation_euler = (0, 0, 0)
    return info


def pose_at(rig, name, frame):
    """Poses `rig` at a clip frame (for checks and stills)."""
    length, loop, ch = CLIPS[name]
    ch = {k: v for k, v in ch.items() if k != 'only'}
    p = make_pose_fn(length, loop, ch)(frame)
    for b in rig.pose.bones:
        b.rotation_mode = 'XYZ'
        loc, rot = p.get(b.name, (None, None))
        b.location = loc if loc else (0, 0, 0)
        b.rotation_euler = tuple(math.radians(v) for v in rot) if rot else (0, 0, 0)
    bpy.context.view_layer.update()
