# Múa lân (spec-mua-lan-dep, A2): the lion's animation clips on BODY_RIG. Imported by export_lion_glb.py, never run.
#
# Every clip is a set of channel curves (degrees / metres, 30 fps) fed through one pose function. Rewritten for the
# restyle (2026-12-01): every move is 2-3x the old amplitude and has anticipation (a crouch / wind-up before it),
# squash (a crouch on landing), a bounce (an overshoot while settling) and follow-through (the cloth ripples from
# spine1 to the tail with a lag, the cloth / tail / ears / pompom trail the body's vertical motion). Rig facts:
# - the legs keep their feet under the hips: a two-bone solve from THIGH_LEN / SHIN_LEN (lion_body) and the rest
#   hip-to-ankle distance read from the rig (knees bent at rest, bending forward); lifting the hips past a straight
#   leg lifts the feet (the hops);
# - the sleeping / lying pose is a hip height above the floor (`lie_f`, `lie_r` 0..1), not a fixed drop, so it
#   follows the rig's hip height;
# - every spine bone the rig has (spine1..spine7, tail) gets the lagged head-follow, sway and ripple.
# All channels default to the neutral standing pose, so every one-shot starts and ends at it (clean cross-fades with
# `idle`). Signs (Blender bone space): head_p + = nose down, neck_p + = head up, head_t / neck_t + = turn to its left
# (+X; the camera is on its right, -X), root_yaw + = turn left, spine/tail pitch + = up.
#
# Clips (frame 0 … L at 30 fps):
#   loops     sleep, idle
#   one-shots wake (sleep -> idle pose), lie_down (idle -> sleep pose), look, scratch, creep, hop, hop_wild, sway, bow,
#             shake, nuzzle, rear_catch, chew, happy
#   additive  blink (lids), snap (jaw) — the runtime makes them additive (reference = frame 0 = rest)
import math

import bpy

import lion_body  # the A1 rig contract (THIGH_LEN, SHIN_LEN, HEAD_PIVOT, SPINE): no fallback, a wrong rig bakes wrong solves

FPS = 30
R = math.radians
CATCH_FRAME = 30  # rear_catch: the jaw snaps shut on the lì xì (runtime shows node `lixi` from here)

# leg geometry (A1 contract: lion_body.THIGH_LEN / SHIN_LEN); configure(rig) adds the rest hip-to-ankle distances
THIGH_LEN = float(lion_body.THIGH_LEN)
SHIN_LEN = float(lion_body.SHIN_LEN)
HEAD_PIVOT = tuple(lion_body.HEAD_PIVOT)
GEO = {'D0_F': THIGH_LEN + SHIN_LEN, 'D0_R': THIGH_LEN + SHIN_LEN, 'FH_Z': HEAD_PIVOT[2] - 0.2, 'RH_Z': HEAD_PIVOT[2] - 0.2,
       'HEAD_Z': HEAD_PIVOT[2]}
SPINE_BONES = list(lion_body.SPINE)
# where the hips sit when lying (the old, approved sleep pose: front hips 0.51 m, rear 0.47 m, head pivot 0.71 m)
LIE_HEAD_Z, LIE_RH_Z = 0.71, 0.47
MIN_SPAN = 0.25  # the shortest hip-to-ankle distance, as a share of THIGH_LEN + SHIN_LEN (a deep kneel)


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


def waves(*parts, base=0.0):
    """Sum of (amp, period, phase) sines: a loop channel that never repeats inside its clip."""
    return lambda f: base + sum(a * math.sin(2 * math.pi * f / p + ph) for a, p, ph in parts)


SLEEP = dict(neck_p=-30, head_p=14, head_r=6, ear=-18, ear_up=-15, lid=180, lie_f=1.0, lie_r=1.0, tail_p=-10)

CLIPS = {}


def clip(name, length, loop=False, **ch):
    CLIPS[name] = (length, loop, {k: (curve(v) if isinstance(v, list) else v) for k, v in ch.items()})


# ------------------------------------------------------------------------------------------------ loops
clip('sleep', 120, loop=True,
     neck_p=wave(2.5, 120, base=SLEEP['neck_p']), head_p=SLEEP['head_p'], head_r=SLEEP['head_r'],
     ear=[(0, -18), (78, -18), (82, -4), (86, -18), (90, -6), (95, -18), (120, -18)],
     ear_up=SLEEP['ear_up'], lid=SLEEP['lid'], lie_f=1.0, lie_r=1.0,
     fh_up=wave(0.02, 120), rh_up=wave(0.02, 120, math.pi),
     tail_p=wave(4, 120, base=SLEEP['tail_p']), ripple=1.5, rip_p=60)
# idle: weight shifts (side to side, front to back), breathing, slow head sweeps that favour the camera side (-X);
# every channel is ~0 at frame 0 (one-shots start and end at the neutral pose, so the cross-fade into idle is clean)
def _sweep(amp, bias):
    return lambda f: amp * math.sin(2 * math.pi * f / 120) - bias * (1 - math.cos(2 * math.pi * f / 120))


clip('idle', 120, loop=True, breath=1.6,
     shift_x=wave(0.05, 120), body_sway=wave(7, 120),
     fh_up=waves((0.035, 120, 0.0), (0.012, 40, 0.0)), rh_up=waves((-0.03, 120, 0.0), (0.01, 40, math.pi)),
     head_t=_sweep(14, 9), neck_t=_sweep(6, 4), head_r=waves((7, 120, 0.0)),
     head_p=waves((4, 60, 0.0), (2, 40, 0.0)), neck_p=waves((4, 120, 0.0), (2, 60, 0.0)),
     ear=waves((6, 60, 0.0), (3, 40, 0.0)), ear_up=waves((5, 60, 0.0)), pom=waves((8, 40, 0.0)),
     tail_t=wave(10, 60), ripple=3.0, rip_p=40, ripple_side=wave(3, 120))

# ------------------------------------------------------------------------------------------------ wake / lie down
clip('wake', 100,
     lid=[(0, 180), (10, 180), (13, 120), (16, 180), (20, 90), (24, 160), (30, 30), (40, 45), (62, 20), (76, 0)],
     lie_f=[(0, 1), (30, 1), (52, 0.55), (72, 0), (88, 0)],
     lie_r=[(0, 1), (32, 0.85), (52, 0), (88, 0)],
     fh_up=[(0, 0), (52, -0.06), (72, 0.02), (80, -0.04), (90, 0)],
     rh_up=[(0, 0), (40, 0), (52, 0.06), (70, 0.06), (82, -0.03), (92, 0)],
     stretch=[(0, 0), (34, 0), (50, 1.2), (68, 1.2), (82, 0)],
     jaw=[(0, 0), (36, 0), (46, 52), (62, 56), (70, 6), (74, 0)],
     neck_p=[(0, -30), (30, -30), (42, -6), (50, 22), (66, 22), (78, -6), (88, 4), (96, 0)],
     head_p=[(0, 14), (30, 14), (50, -22), (66, -22), (78, 8), (88, -3), (96, 0)],
     head_r=[(0, 6), (35, 6), (56, -10), (70, 4), (82, 0)],
     head_t=[(0, 0), (76, 0), (80, -14), (84, 14), (88, -8), (94, 0)],
     ear=[(0, -18), (36, -18), (52, 0), (76, 0), *alt(78, 90, 4, 34, -12), (94, 0)],
     ear_up=[(0, -15), (40, -15), (54, 0), (76, 0), *alt(78, 90, 4, 28, -16), (94, 0)],
     pom=[(0, 0), (76, 0), *alt(78, 90, 4, 30, -24), (96, 0)],
     tail_p=[(0, -10), (50, -10), (64, -26), (80, 12), (90, 0)],
     ripple=[(0, 0), (48, 0), (56, 8), (90, 8), (100, 0)], rip_p=26)
clip('lie_down', 70,
     neck_p=[(0, 0), (8, 8), (20, -30), (32, -22), (56, -30), (70, -30)],
     head_p=[(0, 0), (8, -6), (20, 14), (70, 14)], head_r=[(0, 0), (30, 0), (56, 6), (70, 6)],
     lie_f=[(0, 0), (6, 0), (22, 0.6), (32, 0.55), (52, 1), (70, 1)],
     lie_r=[(0, 0), (22, 0), (54, 1), (70, 1)],
     fh_up=[(0, 0), (6, 0.03), (16, 0), (70, 0)],
     lid=[(0, 0), (30, 0), (38, 120), (42, 60), (56, 180), (70, 180)],
     jaw=[(0, 0), (28, 0), (36, 30), (44, 0)],
     ear=[(0, 0), (20, 0), (56, -18), (70, -18)], ear_up=[(0, 0), (20, 0), (56, -15), (70, -15)],
     tail_p=[(0, 0), (30, 0), (56, -10), (70, -10)],
     ripple=[(0, 0), (20, 0), (30, 6), (56, 4), (70, 0)], rip_p=30)

# ------------------------------------------------------------------------------------------------ idle variety
clip('look', 90,  # looks far left, then toward the camera / right, with a curious head tilt
     head_t=[(0, 0), (4, 6), (14, -44), (32, -44), (38, -40), (48, 42), (64, 42), (80, -4), (86, 0)],
     neck_t=[(0, 0), (16, -18), (34, -18), (50, 18), (66, 18), (82, 0)],
     head_r=[(0, 0), (16, 18), (32, 20), (48, -18), (64, -22), (80, 0)],
     head_p=[(0, 0), (16, -6), (32, -6), (40, 4), (50, -6), (66, -6), (82, 0)],
     body_sway=[(0, 0), (16, -8), (34, -8), (50, 8), (66, 8), (82, 0)],
     fh_up=[(0, 0), (12, 0.03), (34, 0.03), (42, -0.04), (50, 0.03), (66, 0.03), (82, 0)],
     ear=[(0, 0), (8, 22), (70, 22), (84, 0)], ear_up=[(0, 0), (8, 16), (70, 16), (84, 0)],
     ripple=[(0, 0), (40, 0), (46, 5), (60, 0)], rip_p=24)
clip('scratch', 70,
     neck_t=[(0, 0), (8, -60), (52, -60), (62, 6), (66, 0)], head_t=[(0, 0), (8, -38), (52, -38), (62, 4), (66, 0)],
     head_r=[(0, 0), (8, 20), (52, 20), (62, 0)], head_p=[(0, 0), (8, 14), (52, 14), (62, 0)],
     neck_p=[(0, 0), (8, -18), (52, -18), (62, 2), (66, 0)],
     body_sway=[(0, 0), (8, -10), (52, -10), (62, 0)],
     kick_rr=[(0, 0), (10, 0), *alt(12, 48, 6, -48, 16), (52, 0)],
     rh_up=[(0, 0), (8, -0.06), (52, -0.06), (60, 0)], rh_pitch=[(0, 0), (8, 6), (52, 6), (60, 0)],
     lid=[(0, 0), (10, 0), (16, 90), (46, 90), (54, 0)],
     jaw=[(0, 0), (10, 0), *alt(12, 46, 6, 16, 2), (50, 0)],
     ear=[(0, 0), (14, -16), (50, -16), (60, 0)], ear_flap=[(0, 0), (12, 0), *alt(14, 46, 6, 10, -10), (50, 0)],
     ripple=[(0, 0), (10, 0), (16, 6), (48, 6), (56, 0)], rip_p=12)
clip('creep', 120,  # sneaks forward low, stretches up toward the lì xì with a sniff, sneaks back
     root_y=[(0, 0), (50, -0.3), (80, -0.3), (112, 0)],
     root_x=[(0, 0), (50, -0.08), (80, -0.08), (112, 0)],
     step_fl=[(0, 0), *[(4 + 8 * i, -18 if i % 2 == 0 else 8) for i in range(6)], (50, 0), (82, 0),
              *[(84 + 6 * i, -16 if i % 2 == 0 else 8) for i in range(4)], (110, 0)],
     step_fr=[(0, 0), *[(4 + 8 * i, 8 if i % 2 == 0 else -18) for i in range(6)], (50, 0), (82, 0),
              *[(84 + 6 * i, 8 if i % 2 == 0 else -16) for i in range(4)], (110, 0)],
     fh_up=[(0, 0), (8, -0.12), (50, -0.12), (58, 0.08), (76, 0.08), (86, -0.08), (108, -0.08), (116, 0)],
     rh_up=[(0, 0), (8, -0.08), (50, -0.08), (56, 0), (82, 0), (88, -0.06), (108, -0.06), (116, 0)],
     neck_p=[(0, 0), (8, -14), (48, -14), (58, 26), (76, 26), (86, -6), (112, 0)],
     head_p=[(0, 0), (8, 6), (48, 6), (58, -24), (76, -24), (86, 3), (112, 0)],
     head_t=[(0, 0), (12, 14), (24, -14), (36, 14), (48, 0), (112, 0)],
     head_r=[(0, 0), (58, 0), (64, 14), (72, -10), (78, 0)],
     jaw=[(0, 0), (58, 0), *alt(60, 72, 4, 12, 0), (76, 0)],
     ear=[(0, 0), (8, 24), (100, 24), (112, 0)], ear_up=[(0, 0), (56, 0), (60, 20), (76, 20), (84, 0)],
     tail_p=[(0, 0), (8, -16), (100, -16), (112, 0)],
     ripple=[(0, 0), (6, 4), (50, 4), (58, 7), (100, 4), (112, 0)], rip_p=16)

# ------------------------------------------------------------------------------------------------ reactions
clip('hop', 24,  # one bouncy hop: crouch 0-5, launch 5-8, air 8-13, land 13-16 (squash), bounce 16-24
     fh_up=[(0, 0), (5, -0.22), (8, 0.08), (13, 0.02), (15, -0.2), (19, 0.03), (24, 0)],
     rh_up=[(0, 0), (5, -0.18), (8, 0.08), (13, 0.02), (15, -0.16), (19, 0.03), (24, 0)],
     root_up=[(0, 0), (6, 0), (10, 0.30), (11, 0.30), (14, 0), (24, 0)],
     tuck_air=[(0, 0), (7, 0), (10, 0.8), (11, 0.8), (14, 0), (24, 0)],
     head_p=[(0, 0), (5, 16), (9, -24), (13, -8), (15, 18), (19, -6), (24, 0)],
     neck_p=[(0, 0), (5, -12), (9, 16), (15, -10), (19, 4), (24, 0)],
     jaw=[(0, 0), (7, 0), (10, 30), (14, 12), (18, 0)],
     ear_up=[(0, 0), (5, 18), (9, -34), (14, 30), (18, -14), (22, 4), (24, 0)],
     ear_flap=[(0, 0), (9, 0), (12, 22), (16, -16), (20, 6), (24, 0)],
     tail_p=[(0, 0), (5, 10), (10, -26), (15, 14), (20, -4), (24, 0)],
     pom=[(0, 0), (5, -22), (10, 38), (15, -28), (20, 10), (24, 0)],
     ripple=[(0, 0), (8, 0), (12, 8), (20, 5), (24, 0)], rip_p=14)
clip('hop_wild', 34,  # wild: a quick hop, a big twisting hop with a head toss and a body ripple, a bouncy landing
     fh_up=[(0, 0), (3, -0.13), (5, 0.05), (10, 0.02), (12, -0.12), (14, -0.2), (16, 0.08), (23, 0.02),
            (25, -0.2), (29, 0.04), (34, 0)],
     rh_up=[(0, 0), (3, -0.11), (5, 0.05), (10, 0.02), (12, -0.1), (14, -0.17), (16, 0.08), (23, 0.02),
            (25, -0.17), (29, 0.04), (34, 0)],
     root_up=[(0, 0), (4, 0), (7, 0.22), (8, 0.22), (11, 0), (15, 0), (19, 0.48), (21, 0.48), (24, 0), (34, 0)],
     root_yaw=[(0, 0), (5, 0), (8, 12), (15, 12), (20, -14), (24, 0), (34, 0)],
     tuck_air=[(0, 0), (4, 0), (7, 0.7), (8, 0.7), (11, 0), (15, 0), (19, 1.0), (21, 1.0), (24, 0), (34, 0)],
     neck_p=[(0, 0), (3, -10), (7, 10), (12, -12), (14, -16), (19, 22), (21, 22), (25, -12), (29, 4), (34, 0)],
     head_p=[(0, 0), (3, 12), (7, -14), (12, 14), (14, 18), (19, -48), (21, -48), (25, 18), (29, -6), (34, 0)],
     head_t=[(0, 0), (3, -10), (8, 18), (14, -26), (20, 30), (25, -16), (30, 6), (34, 0)],
     head_r=[(0, 0), (8, -14), (14, 10), (20, -22), (25, 14), (30, -4), (34, 0)],
     jaw=[(0, 0), (5, 0), (8, 24), (12, 6), (17, 10), (20, 44), (24, 18), (28, 0)],
     ear_up=[(0, 0), (3, 16), (7, -30), (12, 28), (14, 20), (19, -42), (23, 38), (27, -20), (31, 8), (34, 0)],
     ear_flap=[(0, 0), *alt(6, 30, 6, 34, -24), (34, 0)],
     tail_p=[(0, 0), (3, 10), (8, -20), (14, 14), (20, -32), (26, 16), (31, -4), (34, 0)],
     wag=[(0, 0), (8, 1), (28, 1), (34, 0)],
     pom=[(0, 0), (3, -18), (8, 30), (14, -24), (20, 44), (25, -34), (30, 12), (34, 0)],
     ripple=[(0, 0), (6, 6), (14, 12), (26, 14), (32, 4), (34, 0)], rip_p=12,
     ripple_side=[(0, 0), (8, 4), (14, 10), (24, 12), (32, 2), (34, 0)])
clip('sway', 54,  # calm: one slow, wide side-to-side sway with the weight shifting
     neck_t=[(0, 0), (14, 22), (40, -22), (54, 0)], head_r=[(0, 0), (14, -14), (40, 14), (54, 0)],
     head_t=[(0, 0), (14, 12), (40, -12), (54, 0)], body_sway=[(0, 0), (14, 12), (40, -12), (54, 0)],
     shift_x=[(0, 0), (14, 0.09), (40, -0.09), (54, 0)],
     fh_up=[(0, 0), (14, -0.07), (27, 0.01), (40, -0.07), (54, 0)],
     rh_up=[(0, 0), (14, -0.04), (27, 0.01), (40, -0.04), (54, 0)],
     head_p=[(0, 0), (14, 6), (27, -4), (40, 6), (54, 0)],
     ear=[(0, 0), (14, 16), (40, -16), (54, 0)], lid=[(0, 0), (14, 40), (40, 40), (52, 0)],
     pom=[(0, 0), (16, 16), (42, -16), (54, 0)],
     tail_t=[(0, 0), (16, -18), (42, 18), (54, 0)],
     ripple=[(0, 0), (10, 4), (44, 4), (54, 0)], rip_p=27,
     ripple_side=[(0, 0), (10, 6), (44, 6), (54, 0)])
clip('bow', 46,  # a wind-up, then a deep bow dipping the chin to the ground with a blink, a springy rise
     neck_p=[(0, 0), (5, 10), (15, -52), (26, -52), (34, 10), (39, -4), (46, 0)],
     head_p=[(0, 0), (5, -8), (15, 26), (26, 26), (34, -8), (39, 3), (46, 0)],
     fh_up=[(0, 0), (5, 0.03), (15, -0.32), (26, -0.32), (34, 0.03), (39, -0.03), (46, 0)],
     rh_up=[(0, 0), (5, 0.0), (15, 0.06), (26, 0.06), (34, -0.03), (46, 0)],
     lid=[(0, 0), (16, 0), (19, 180), (23, 180), (27, 0)],
     ear_up=[(0, 0), (5, 10), (15, -20), (26, -20), (32, 26), (37, -12), (42, 4), (46, 0)],
     ear=[(0, 0), (15, -16), (28, -16), (38, 0)],
     tail_p=[(0, 0), (5, -6), (15, 26), (26, 26), (34, -10), (40, 0)],
     pom=[(0, 0), (5, -10), (15, 28), (28, -28), (34, 14), (40, -4), (46, 0)],
     ripple=[(0, 0), (12, 6), (30, 10), (42, 4), (46, 0)], rip_p=18)
clip('shake', 30,  # fast, big head shake with ear flaps (the runtime skips it under reduced motion)
     head_t=[(0, 0), (3, -10), *alt(5, 22, 6, 40, -40), (28, 0)], neck_t=[(0, 0), *alt(6, 23, 6, 14, -14), (28, 0)],
     head_r=[(0, 0), *alt(5, 22, 6, -14, 14), (28, 0)],
     body_sway=[(0, 0), *alt(7, 24, 6, -6, 6), (29, 0)],
     ear_flap=[(0, 0), *alt(7, 25, 6, -46, 40), (30, 0)], ear_up=[(0, 0), *alt(7, 25, 6, 30, -24), (30, 0)],
     jaw=[(0, 0), (4, 18), (22, 18), (28, 0)], lid=[(0, 0), (4, 70), (22, 70), (28, 0)],
     fh_up=[(0, 0), (3, -0.06), (22, -0.04), (26, 0.02), (30, 0)],
     pom=[(0, 0), *alt(7, 25, 6, 36, -36), (30, 0)],
     ripple_side=[(0, 0), (6, 8), (24, 8), (30, 0)], ripple=[(0, 0), (6, 3), (24, 3), (30, 0)], rip_p=6)
clip('nuzzle', 50,  # leans toward the camera (its right, front), rubs its cheek, eyes half shut
     neck_t=[(0, 0), (4, 6), (14, -38), (38, -38), (46, 4), (50, 0)], neck_p=[(0, 0), (14, -16), (38, -16), (48, 0)],
     head_t=[(0, 0), (14, -20), (38, -20), (48, 0)],
     head_r=[(0, 0), (14, 0), (19, 16), (25, -12), (31, 16), (37, -10), (44, 0)],
     shift_x=[(0, 0), (4, 0.02), (14, -0.09), (38, -0.09), (48, 0)],
     fh_up=[(0, 0), (14, -0.08), (38, -0.08), (46, 0.02), (50, 0)],
     body_sway=[(0, 0), (14, -8), (38, -8), (48, 0)],
     lid=[(0, 0), (12, 0), (16, 110), (34, 110), (40, 0)], jaw=[(0, 0), (14, 10), (36, 10), (42, 0)],
     ear=[(0, 0), (14, -18), (36, -18), (46, 0)], ear_up=[(0, 0), (14, -14), (36, -14), (42, 18), (48, 0)],
     wag=[(0, 0), (14, 1), (36, 1), (44, 0)],
     ripple=[(0, 0), (14, 4), (38, 4), (48, 0)], rip_p=20)
F = CATCH_FRAME
clip('rear_catch', 80,  # crouch, rear up high on the hind legs, snap the lì xì at F, chew, land (squash), settle
     fh_up=[(0, 0), (9, -0.16), (21, 0.44), (44, 0.44), (52, -0.14), (58, 0.03), (64, 0)],
     fh_pitch=[(0, 0), (9, 0), (21, -18), (44, -18), (52, 0)],
     rh_up=[(0, 0), (9, -0.12), (21, -0.09), (44, -0.09), (52, -0.12), (58, 0.02), (64, 0)],
     tuck_front=[(0, 0), (9, 0), (21, 1), (44, 1), (52, 0)],
     neck_p=[(0, 0), (9, -12), (21, 26), (F, 32), (44, 22), (52, -10), (58, 6), (66, 0)],
     head_p=[(0, 0), (9, 12), (21, -24), (F, -8), *alt(F + 3, 44, 6, -12, -3), (46, -4), (52, 14), (58, -4), (66, 0)],
     head_r=[(0, 0), (21, 0), (F, -10), (46, 0)],
     jaw=[(0, 0), (16, 0), (22, 52), (F - 3, 52), (F, 0), *alt(F + 3, 45, 6, 18, 0), (48, 0)],
     lid=[(0, 0), (F - 1, 0), (F + 1, 90), (F + 4, 0)],
     ear_up=[(0, 0), (9, 14), (18, -26), (22, 14), (F, 34), (F + 4, -16), (40, 12), (46, 0), (52, -32), (57, 20),
             (62, -6), (66, 0)],
     ear=[(0, 0), (21, 16), (46, 16), (56, 0)],
     tail_p=[(0, 0), (9, 8), (21, -20), (44, -20), (52, 14), (58, -4), (64, 0)],
     pom=[(0, 0), (9, -16), (21, 20), (F, -34), (F + 4, 28), (F + 8, 0), (52, -30), (57, 22), (62, -6), (66, 0)],
     ripple=[(0, 0), (14, 6), (30, 8), (46, 4), (56, 10), (70, 0)], rip_p=16)
clip('chew', 36,
     jaw=[(0, 0), *alt(2, 30, 6, 22, 0), (34, 0)], head_p=[(0, 0), *alt(2, 30, 6, -7, 3), (34, 0)],
     head_r=[(0, 0), *alt(2, 30, 12, 6, -6), (34, 0)],
     ear=[(0, 0), (4, 14), (30, 14), (36, 0)], ear_flap=[(0, 0), *alt(4, 30, 6, 8, -8), (34, 0)],
     lid=[(0, 0), (4, 50), (30, 50), (36, 0)], wag=[(0, 0), (6, 1), (30, 1), (36, 0)])
clip('happy', 66,  # a short rear-up with a paw paddle, a squashy landing, then happy nods with the ears flapping
     fh_up=[(0, 0), (6, -0.12), (16, 0.32), (26, 0.32), (32, -0.12), (36, 0.03), (40, 0),
            *alt(42, 58, 8, -0.04, 0.015), (66, 0)],
     rh_up=[(0, 0), (6, -0.1), (16, -0.06), (26, -0.06), (32, -0.1), (36, 0.02), (40, 0), (66, 0)],
     fh_pitch=[(0, 0), (6, 0), (16, -14), (26, -14), (32, 0)],
     tuck_front=[(0, 0), (6, 0), (14, 1), (16, 0.7), (18, 1), (20, 0.7), (22, 1), (24, 0.7), (26, 1), (32, 0)],
     neck_p=[(0, 0), (6, -10), (16, 20), (26, 20), (32, -10), (38, 4), *alt(42, 58, 8, 8, -2), (66, 0)],
     head_p=[(0, 0), (6, 12), (16, -20), *alt(18, 26, 4, -6, -20), (32, 14), (38, -4), *alt(42, 58, 8, 20, -6), (66, 0)],
     head_r=[(0, 0), (16, 0), *alt(18, 58, 16, 12, -12), (66, 0)],
     ear_flap=[(0, 0), *alt(4, 60, 8, 38, -24), (66, 0)], ear_up=[(0, 0), *alt(6, 60, 8, 30, -18), (66, 0)],
     wag=[(0, 0), (6, 1), (56, 1), (64, 0)], jaw=[(0, 0), (8, 26), (54, 26), (60, 0)],
     lid=[(0, 0), (8, 50), (54, 50), (60, 0)],
     tail_p=[(0, 0), (6, 8), (16, -18), (26, -18), (32, 12), (40, 0)],
     pom=[(0, 0), *alt(4, 60, 8, 28, -22), (66, 0)],
     ripple=[(0, 0), (10, 6), (32, 10), (56, 5), (66, 0)], rip_p=16)

# ------------------------------------------------------------------------------------------------ additive layers
clip('blink', 7, only=('lid_L', 'lid_R'), lid=[(0, 0), (2, 180), (3, 180), (6, 0)])
clip('snap', 8, only=('jaw', 'head_ctrl'), jaw=[(0, 0), (2, 42), (4, 30), (7, 0)], head_p=[(0, 0), (2, -8), (4, -6), (7, 0)])


# ------------------------------------------------------------------------------------------------ rig geometry
def configure(rig):
    """Reads the rest leg / hip geometry from `rig` (knees bent at rest: hip-to-ankle shorter than THIGH+SHIN)."""
    bones = rig.data.bones

    def d0(k):
        th, sh = bones.get('thigh_' + k), bones.get('shin_' + k)
        if th is None or sh is None:
            return None
        return (th.head_local - sh.tail_local).length

    df = [d for d in (d0('FL'), d0('FR')) if d]
    dr = [d for d in (d0('RL'), d0('RR')) if d]
    full = THIGH_LEN + SHIN_LEN
    if df:
        GEO['D0_F'] = min(sum(df) / len(df), full)
    if dr:
        GEO['D0_R'] = min(sum(dr) / len(dr), full)
    for key, name in (('FH_Z', 'front_hips'), ('RH_Z', 'rear_hips')):
        if bones.get(name):
            GEO[key] = bones[name].head_local.z
    if bones.get('head_ctrl'):
        GEO['HEAD_Z'] = bones['head_ctrl'].head_local.z
    elif bones.get('neck'):
        GEO['HEAD_Z'] = bones['neck'].tail_local.z


def lie_drops():
    """Front / rear hip drops (m) of the lying pose: the head pivot and rear hips at the approved sleep heights."""
    deepest = MIN_SPAN * (THIGH_LEN + SHIN_LEN) + 0.02  # the legs fold no shorter than this (feet never sink)
    return (min(max(GEO['HEAD_Z'] - LIE_HEAD_Z, 0.0), GEO['D0_F'] - deepest),
            min(max(GEO['RH_Z'] - LIE_RH_Z, 0.0), GEO['D0_R'] - deepest))


def _two_bone(dist):
    """Thigh angle from the hip-ankle line and knee bend (radians) for a hip-to-ankle distance."""
    T, S = THIGH_LEN, SHIN_LEN
    dist = min(max(dist, MIN_SPAN * (T + S), abs(T - S) + 1e-3), T + S - 1e-6)
    a = math.acos(max(-1.0, min(1.0, (T * T + dist * dist - S * S) / (2 * T * dist))))
    g = math.acos(max(-1.0, min(1.0, (T * T + S * S - dist * dist) / (2 * T * S))))
    return a, math.pi - g


def crouch_angles(drop, rest=None):
    """(thigh, shin) X rotations in degrees that keep the foot under the hip when the hip moves down by `drop` (m)
    from the rest pose (negative drop = up: the legs straighten, then stay straight). Knees bend forward."""
    d0 = GEO['D0_F'] if rest is None else rest
    a0, b0 = _two_bone(d0)
    a, b = _two_bone(d0 - drop)
    return -math.degrees(a - a0), math.degrees(b - b0)


# ------------------------------------------------------------------------------------------------ pose
def breath(f):
    return 0.016 * math.sin(2 * math.pi * f / 60)


# head-follow gain and lag (frames) per spine bone, spine1 … spine7, tail (the cloth turns after the head)
FOLLOW = [(0.20, 2), (0.16, 4), (0.11, 6), (0.04, 8), (-0.05, 10), (-0.10, 12), (-0.14, 14)]
RIPPLE_LAG = 2.2  # frames between neighbouring spine bones: the ripple travels spine1 -> tail
RIPPLE_GAIN = [0.35, 0.5, 0.65, 0.8, 0.9, 1.0, 1.0, 0.8]
TRAIL_GAIN = [0.0, 0.3, 0.6, 0.8, 1.0, 1.2, 1.2, 1.0]  # deg per (m/s) of vertical body motion: the cloth trails behind


def make_pose_fn(length, loop, ch):
    def g(name, f):
        v = ch.get(name)
        if v is None:
            return 0.0
        if loop:
            f = f % length
        elif f < 0:
            f = 0
        return v(f) if callable(v) else v

    def headturn(f):
        return g('neck_t', f) + g('head_t', f)

    lie_df, lie_dr = lie_drops()

    def up_f(f):
        return g('fh_up', f) - lie_df * g('lie_f', f)

    def up_r(f):
        return g('rh_up', f) - lie_dr * g('lie_r', f)

    def body_v(f):
        """Vertical body speed (m/s) at frame f: what the cloth, tail, ears and pompom trail behind."""
        def h(x):
            return g('root_up', x) + 0.5 * (up_f(x) + up_r(x))
        return (h(f) - h(f - 2)) * FPS / 2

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
        fu = up_f(f) + ba * breath(f)
        ru = up_r(f) + ba * breath(f)
        out['root'] = ((g('root_x', f), g('root_up', f), -g('root_y', f)), (0, g('root_yaw', f), 0))
        sx = g('shift_x', f)  # weight shift: the hips move sideways, the legs lean (feet stay planted)
        out['front_hips'] = ((sx, fu, 0), (g('fh_pitch', f), 0, 0))
        out['rear_hips'] = ((sx, ru, 0), (g('rh_pitch', f), 0, 0))
        out['neck'] = (None, (g('neck_p', f) + 120 * ba * breath(f), g('neck_r', f), g('neck_t', f)))

        rip_p = g('rip_p', f) or 20.0
        for i, bone in enumerate(SPINE_BONES):
            lagr = i * RIPPLE_LAG
            x = f - lagr
            ph = 2 * math.pi * x / rip_p
            rip = RIPPLE_GAIN[i] * (lagg('ripple', x) * math.sin(ph))
            rip_s = RIPPLE_GAIN[i] * (lagg('ripple_side', x) * math.sin(ph + 1.3))
            trail = -TRAIL_GAIN[i] * fade * body_v(f - 1.5 * i)
            if bone == 'tail':
                wag = g('wag', f) * 18 * math.sin(2 * math.pi * f / 12)
                pitch = (-8 + g('tail_p', f) + sa * 3 * math.sin(2 * math.pi * f / 60) - 12 * g('tuck_front', f)
                         + rip + trail)
                side = -0.3 * ht(f - 18) + wag + g('tail_t', f) + rip_s
            else:
                k, lag = FOLLOW[i]
                phs = 2 * math.pi * (f - 3 * lag) / 60
                side = (k * ht(f - lag) + sa * 1.6 * math.sin(phs) + lagg('body_sway', f - lag) * (1 if i < 4 else -0.6)
                        + rip_s)
                pitch = sa * 1.2 * math.sin(phs) + 60 * ba * breath(f - lag) + rip + trail
            out[bone] = (None, (pitch, 0, side))

        rest_f, rest_r = GEO['D0_F'], GEO['D0_R']
        fth, fsh = crouch_angles(-fu, rest_f)
        flean = math.degrees(math.asin(max(-0.5, min(0.5, sx / max(rest_f + fu, 0.2)))))
        rlean = math.degrees(math.asin(max(-0.5, min(0.5, sx / max(rest_r + ru, 0.2)))))
        rth, rsh = crouch_angles(-ru, rest_r)
        st, tf, ta = g('stretch', f), g('tuck_front', f), g('tuck_air', f)
        sfl, sfr, kr = g('step_fl', f), g('step_fr', f), g('kick_rr', f)
        lift_fl, lift_fr = max(0, -sfl) / 14, max(0, -sfr) / 14
        out['thigh_FL'] = (None, (fth + sfl - 30 * st - 55 * tf - 50 * ta, 0, flean))
        out['shin_FL'] = (None, (fsh + 30 * lift_fl + 10 * st + 85 * tf + 95 * ta, 0, 0))
        out['thigh_FR'] = (None, (fth + sfr - 30 * st - 60 * tf - 50 * ta, 0, flean))
        out['shin_FR'] = (None, (fsh + 30 * lift_fr + 10 * st + 80 * tf + 95 * ta, 0, 0))
        out['thigh_RL'] = (None, (rth - sfr * 0.7 + 18 * st - 28 * ta, 0, rlean))
        out['shin_RL'] = (None, (rsh + 60 * ta, 0, 0))
        out['thigh_RR'] = (None, (rth - sfl * 0.7 + kr + 18 * st - 28 * ta, 0, rlean))
        out['shin_RR'] = (None, (rsh + 30 * min(abs(kr) / 12, 1) + 60 * ta, 0, 0))
        out['head_ctrl'] = (None, (g('head_p', f), g('head_r', f), g('head_t', f)))
        out['jaw'] = (None, (g('jaw', f), 0, 0))
        lv = g('lid', f)
        out['lid_L'] = out['lid_R'] = (None, (lv, 0, 0))
        # follow-through: the ears flop against the head's turn / nod and the body's vertical motion
        bv = fade * body_v(f - 2)
        flop = fade * (-1.2 * (headturn(f) - headturn(f - 4)) + 0.8 * (g('head_p', f) - g('head_p', f - 3)))
        e, ef, eu = g('ear', f), g('ear_flap', f), g('ear_up', f) + 4.0 * bv
        out['ear_L'] = (None, (0, -eu, e + ef + flop))
        out['ear_R'] = (None, (0, eu, -(e + ef) + flop))
        pom_follow = fade * (1.2 * (g('head_p', f) - g('head_p', f - 3))) - 5.0 * bv
        out['horn_pom'] = (None, (g('pom', f) + pom_follow, 0, 0))
        return out
    return pose


# ------------------------------------------------------------------------------------------------ bake
def _fcurve(act, rig, path, index, group):
    if hasattr(act, 'fcurve_ensure_for_datablock'):
        return act.fcurve_ensure_for_datablock(rig, path, index=index, group_name=group)
    return act.fcurves.new(path, index=index, action_group=group)


def bake(rig, names=None):
    """Creates one action per clip on `rig` (all pose bones keyed every frame), each on its own muted NLA track."""
    configure(rig)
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
        only = ch.get('only')
        ch = {k: v for k, v in ch.items() if k != 'only'}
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
    configure(rig)
    length, loop, ch = CLIPS[name]
    ch = {k: v for k, v in ch.items() if k != 'only'}
    p = make_pose_fn(length, loop, ch)(frame)
    for b in rig.pose.bones:
        b.rotation_mode = 'XYZ'
        loc, rot = p.get(b.name, (None, None))
        b.location = loc if loc else (0, 0, 0)
        b.rotation_euler = tuple(math.radians(v) for v in rot) if rot else (0, 0, 0)
    bpy.context.view_layer.update()
