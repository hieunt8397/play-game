---
title: 'Múa lân: làm lại con lân cho đẹp (dàn cảnh, thân, động tác)'
type: 'feature'
created: '2026-12-01'
status: 'done'
baseline_commit: 'b119af0c5d2156e50ffe46efaf8ff37ad7f059d5'
route: 'dispatch'
review_loop_iteration: 0
context:
  - '{project-root}/_bmad-output/implementation-artifacts/spec-mua-lan.md'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The parent finds the shipped lion-dance lion unattractive. It is small, about 34 % of screen height, and stands far back. Body and face are in near profile, so the child barely sees the face. The front legs are thick yellow tubes, so the head looks like it sits on pillars and the lion reads as a dog. The body cloth is a short stiff box, and everything is one yellow. The lì xì hangs in front of the head. The dance moves are so small that hop, hop_wild and idle look the same.

**Approach:** The parent approved this direction ("ok, làm lại theo đề xuất của m đi"). Keep the Sketchfab head (harrylanxi0417, CC-BY) and rebuild the rest:
- **Staging:** bring the lion forward, about 1.6× bigger on screen, with its body turned to a 3/4 view so the face looks out at the child. Move the lì xì high, clear of the head.
- **Body:** legs become the dancers' legs (red trousers, white fur bands, bent knees). The head is carried higher. The body cloth is longer, more spine bones let it ripple, and the tail is fluffy. Colours split: yellow head, yellow-red body, red legs.
- **Choreography:** redo every clip at 2–3× the amplitude, with anticipation, squash, bounce and follow-through on the cloth, ears and pompom. Add a head toss, a dip low to the ground, a rear-up and a body ripple. Hop, hop_wild and idle must be clearly different.

## Boundaries & Constraints

**Always:**
- Game behaviour stays the same: rules, events, timings in `core/timing.ts`, voice and sounds.
- Every clip name in `content/games/lion-dance.ts › CLIPS` is unchanged.
- `rear_catch` still shuts its jaw at 1.0 s (frame 30 at 30 fps).
- `blink` and `snap` stay additive.
- The GLB stays at or under 8 MiB, offline and meshopt-compressed. The scene stays at 60 fps on desktop.
- The WebGL-less fallback lion frames are re-rendered from the new lion and still line up.
- Credits are unchanged.
- No hit area overlaps another. All instruments stay fully visible and tappable, and the lion's hit covers the new lion.
- `npm run check` passes.

**Never:**
- Do not replace the head model, add clip names or change the game's state machine.
- Do not use any CDN.
- Do not expose the Sketchfab key from `.env`.

</frozen-after-approval>

## Code Map

- `app/tools/render/blender/lion_body.py`
  - Cloth tube: the `KY/KZT/KHW/KHEM` profile and the `make_fabric` palette.
  - `trouser()` legs and `LEGS` positions.
  - `B` bone table: front/rear hips at z 0.85, `HEAD_PIVOT` (0,0,1.05), `spine1..5` and `tail`.
  - `spine_weights()`; tail sphere and particle fur.
- `app/tools/render/blender/lion_rig.py` -- shell fur on `fur_hem_*` and `fur_cuff_*`, card fur, AO bake, unified rig with head bones (`head_ctrl`, `jaw`, `lid_*`, `ear_*`, `horn_pom`).
- `app/tools/render/blender/lion_clips.py`
  - The `clip(...)` channel tables.
  - `make_pose_fn`: crouch solve `crouch_angles` (hard-coded leg length 0.58), spine lag, ear flop.
  - `CATCH_FRAME = 30`.
- `app/tools/render/blender/export_lion_glb.py`
  - Writes `public/assets/lion-dance/lion.glb` and `art/lion.blend`.
  - Asserts `MAX_TRIS` and `MAX_BYTES`; has a stills option.
- `app/tools/render/blender/build_lion_dance.py`
  - Camera fit: `CAM_DIR`, `LENS`, `LION_TOP`, `LION_HEIGHT_FRAC` 0.34, `LION_FLOOR_PX`.
  - Lì xì: `LIXI_C`/`lixi_pole`.
  - Fallback lion: `LION_BLEND_FRAMES` holds old blend frame numbers; `LION_GLB_CLIPS`.
  - Writes the plates, atlas, `lion-dance.layout.json` and `lion-dance.camera.json`.
- `app/src/core/three-stage.ts`
  - `buildStage` adds `gltf.scene` at the world origin.
  - `SHADOW_TARGET`; `LION_SPRINGS` covers ears, pompom, tail and spine5.
  - `CameraJson` type.
- `app/src/games/lion-dance/LionDance.ts` + test -- the lì xì sprite: `LIXI_ANCHOR`, `MOTION.lixiLiftPx/lixiHeldRaisePx`, flight to `lion.jaw()`.
- `app/src/content/games/lion-dance.ts` -- `CLIPS` names (frozen), `CLIP_MS` busy windows, `MOTION`.
- `app/tools/layout/rules.ts › validateLionDance` + `lion-dance-rules.test.ts` -- layout rules.
- Reuse: the Blender bin and headless Chrome CDP flow (`scratchpad/e2e/flow*.mjs`).

## Tasks & Acceptance

**Execution:**

*A1 — body and rig:* `lion_body.py`, `lion_rig.py`, `export_lion_glb.py`
- **Legs:** dancer legs in red satin trousers (#C8141C family) with white fur bands at knee and ankle, and a slight knee bend at rest. The shoes stay gold with red soles.
- **Head height:** front hips and `HEAD_PIVOT` go up about 0.25–0.3 m, so the head sits high above the front legs.
- **Cloth:** about 25 % longer, flaring and fuller at the rump. Add `spine6` and `spine7` before `tail`, re-weighted. The palette shifts toward red on the lower sides and hem, with gold on top.
- **Tail:** about 2× fluffier.
- **Constants:** export `THIGH_LEN`, `SHIN_LEN`, `HEAD_PIVOT` and the bone list as module constants for A2. Export the meshopt GLB and `art/lion.blend`.

*A2 — choreography:* `lion_clips.py`
- Rewrite every clip, keeping the names and lengths within ±30 %, and `rear_catch` exactly 80 frames with `CATCH_FRAME` 30.
- Read the crouch leg length from the A1 constants.
- Add a cloth ripple travelling `spine1→tail` with lag.
- Moves:
  - `hop_wild`: head toss, body ripple, two quick hops.
  - `bow`: dip to the ground.
  - `happy`: a short rear-up and nods.
  - `idle`: weight shifts, breathing and slow head sweeps.

*A2, runtime side:*
- `three-stage.ts › LION_SPRINGS`: add cloth springs on spine3–7 and stronger ear and pompom springs.
- `content/games/lion-dance.ts › CLIP_MS`: sync to the new clip lengths.

*B — staging:* `build_lion_dance.py`, `three-stage.ts`, `LionDance.ts`, `rules.ts` + tests
- **Lion transform:** add a `lion: {location, yaw_deg, scale}` block to `camera.json`. Yaw about -28° (Blender Z) puts the face about 20° off the camera axis. `buildStage` applies the transform to the lion; `SHADOW_TARGET` follows it, defaulting to identity.
- **Framing:** refit so the standing lion is about 50 % of screen height, with its floor origin near the middle bottom.
- **Instruments:** re-place them so none hides behind the lion.
- **Lì xì:** move `LIXI_C` above the raised head. Its sprite must not overlap the head in the idle pose.
- **Fallback frames:** take them from the new `art/lion.blend` clips, not frame numbers.
- **Validation:** update `validateLionDance` and its tests for the new layout.
- **Rebuild:** rebuild plates and atlas after A1 and A2 land.

**Acceptance Criteria:**
- Given the awake lion standing, when the court is shown at 1024×768, then:
  - the lion is at least 45 % of screen height;
  - both eyes and the mouth face the viewer;
  - no part of the lì xì covers the head.
- Given the clips in the GLB, when hop, hop_wild and idle are sampled at their peak frames, then the head and root differ visibly: hop_wild root rise at least 2× the old 0.21 m-equivalent at screen scale, head toss at least 40°.
- Given the finale, when `rear_catch` plays, then the lì xì sprite lands in the mouth at 1.0 s and follows the jaw.
- Given a device without WebGL, when the court loads, then the fallback lion frames show the new lion at the same spot.

## Implementation Notes

- **A1 (body and rig):**
  - Legs: red satin trousers along a bent hip→knee→ankle chain, with white `fur_knee_<k>` bands and ankle cuffs.
  - Hips and head: `FRONT_HIP_Z` 1.13, `REAR_HIP_Z` 1.03, `HEAD_PIVOT` z 1.33.
  - Cloth: 1.90 → 2.40 m, palette gold → red, spine1–7 + tail. Tail sphere 0.08 m, hair 0.34.
  - Budget: 117.7k triangles (cap 120k), GLB 6.62 MiB.
  - Backups in `_backup/2026-12-01-mua-lan-dep/`.
- **A2 (choreography):**
  - `lion_clips.py` rewritten around a two-bone leg solve, configured from the rig. Cloth ripple on every spine bone; feet stay planted.
  - Clip lengths: hop 24, hop_wild 34, sway 54, bow 46, happy 66 frames; rear_catch 80, catch at frame 30.
  - Measured: hop_wild root rise 0.48 m with a 67° head toss; hop 0.30 m.
  - `LION_SPRINGS` now covers ears, pompom, spine3–7 and tail. `CLIP_MS` equals the GLB clip lengths.
- **B (staging):**
  - `LION_YAW_DEG` -28, scale 1, so the face is about 21° off the camera axis. These go to `camera.json › lion`, and `buildStage` applies them.
  - The camera is fitted on the lion hull: standing lion 384 px, 50 % of screen height.
  - `place_lixi` keeps the lì xì 16 px or more clear of the idle head. Lanterns avoid the lion hull.
  - Instruments: drum on the left, gong at the back right, cymbals at the front right.
  - Fallback frames come from clip moments.
- **Final GLB:** re-exported by the orchestrator at 09:08 with A2's final clips, before B's rebuild.
- Review patches applied (rows 1, 4–6, 16, 17). Orchestrator shrank the held lì xì (`lixiHeldScale` 0.85 → 0.6) after the browser E2E showed it covering the lower face. Final: `npm run check` 2288 tests pass; E2E run from sleep to new show with 0 exceptions.

## Spec Change Log

## Review Triage Log

| # | Layer | Finding | Verdict | Evidence / route |
|---|---|---|---|---|
| 1 | blind | Measured `lion_height_frac` never enforced at ≥0.45 | low | Builder only logs it; a one-line `fail()` is a direct guard → patch |
| 2 | blind | No check of choreography amplitudes | low | A2 measured 0.48 m / 67° in Blender; a Python-side test harness is new complexity → reject |
| 3 | blind+vg | `CLIP_MS` / spring bones not checked against the GLB | medium | Matches today (vg parsed the GLB); guard protects future rebuilds → defer |
| 4 | blind+edge | `lion_clips.py` silently falls back to old leg lengths (0.30/0.28, pivot 1.05) if `import lion_body` fails | medium | Lines 28–37: `except ImportError` → `getattr(...,0.30)`; stale numbers would bake wrong crouches → patch (raise) |
| 5 | blind | Unused `crouch_delta`/`KNEE_REST` exports duplicate the clip solver | low | grep: no callers outside `lion_body.py` → patch (delete) |
| 6 | blind | `leg_s` custom prop per trouser bloats files | low | Never read; `export_extras=False`, so it stays out of the GLB but sits in `art/lion.blend` → patch (delete) |
| 7 | blind | Clip lookup may pick `idle.001` on name collision | maybe-false | Would need a duplicate action in `art/lion.blend`; the fresh export has none → reject (low if true) |
| 8 | blind | Lantern hits may touch each other | low | Already true before; one string, allowed by rule → reject |
| 9 | blind | `screen_px` read via untyped casts | low | A rename falls back gracefully; adding types is extra surface → reject |
| 10 | blind | `lixiLiftPx` = 0 left as dead config | false | It is a documented tuning knob, still applied; not a defect |
| 11 | blind | Fallback jaw ignores pose and scale | low | The fallback has no rear frame (known since spec-mua-lan); offset tracks tweens → reject |
| 12 | blind | Identity test expects `-0` | low | Passes deterministically; brittle only → reject |
| 13 | blind | Spec manual checks reference scratchpad | false | Fix would edit this spec → reject |
| 14 | blind | Tail not truly 2× | low | Radius 1.6×, hair 1.4×; reads clearly fuller in stills → reject |
| 15 | blind | No game-camera stills of new moves | low | B's browser E2E covers it → reject |
| 16 | vg | `buildStage` yaw/scale/sun target untested (only origin projected) | medium | Pre-verified gap: inverting yaw passes all tests → patch (test) |
| 17 | vg | Fallback lì xì-in-mouth path untested | medium | Pre-verified gap → patch (test) |
| 18 | edge | No guard for `lion.scale` ≤0/NaN | false | `camera.json` is generated by our builder with scale 1; unreachable |
| 19 | edge | Empty `pts` → raw `max()` ValueError | false | Fails loudly; still a build failure, correct behaviour |
| 20 | edge | `place_lixi` with no idle points under the envelope | low | Unreachable with the lion under the pole; fix adds a guard → reject |
| 21 | edge | Last free lantern span unchecked by up to 2 px | low | Negligible; lantern rule still validates distance → reject |
| 22 | edge | = #4 | medium | Grouped with #4 |

## Design Notes

Placement is a runtime transform from `camera.json`, not baked into the GLB. That keeps one lion asset in its own frame (facing -Y at the origin). Blender, for the plates and fallback, and three.js, for the live lion, read the same numbers, so they cannot drift.

A1 and A2 run in parallel against the contract above: the bone names, plus `spine6`/`spine7` and the leg-length constants. B writes its code in parallel and runs the final rebuild once the GLB and `art/lion.blend` exist.

## Verification

**Commands:**
- `cd app && npm run check` -- expected: typecheck, lint, all tests, content and precache pass.
- Run `export_lion_glb.py` and then `build_lion_dance.py` through Blender 5.2 headless. Expected: the asserts pass and the GLB is at or under 8 MiB.

**Manual checks:**
- Run a headless Chrome E2E pass (wake → drum slow/fast → gong → cymbals → finale) and compare screenshots against `scratchpad/e2e/r03-awake.png`. Confirm the bigger, 3/4-facing lion, visible motion differences, the lì xì in the mouth, no console errors and about 60 fps.
