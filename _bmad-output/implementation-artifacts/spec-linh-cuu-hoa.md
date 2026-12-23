---
title: 'Trò mới: Lính cứu hỏa'
type: 'feature'
created: '2026-12-23'
status: 'done'
baseline_commit: '698886ba0f8cb1f75c4b1b123529d66cf139ac60'
route: 'dispatch'
review_loop_iteration: 0
context: ['{project-root}/_bmad-output/planning-artifacts/architecture/architecture-be-hoc-choi-2026-10-08/ARCHITECTURE-SPINE.md', '{project-root}/_bmad-output/planning-artifacts/prds/prd-be-hoc-choi-2026-10-08/research-hap-dan-tre-3-tuoi.md', '{project-root}/_bmad-output/implementation-artifacts/spec-may-xuc.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** On 2026-12-23 the parent asked for new games and chose this one ("làm trò 1 2 đi"). Xoài loves vehicles and pretend play, and no game lets him be the rescuer.

**Approach:** A new free-play game, `fire-truck`. Xoài helps Shiba, the firefighter.

1. **Bell.** The truck sleeps in the station. Tap the bell: the door rolls up, Shiba puts on the helmet and hops in, the lights turn on.
2. **Drive.** The truck drives through the toy town for about 6 seconds. Tapping it sounds the siren and speeds it up; other cars move aside.
3. **Spray.** Five cheeky little flames with funny faces dance on a toy house. Tap a flame: the hose turns and water arcs onto it. After two hits it sneezes "hắt xì!" and puffs into a small steam cloud. Water goes wherever Xoài taps: Shiba, the cat or a neighbour gets soaked and shakes it off.
4. **Ladder.** A cat is stuck in the tree. Each tap extends the ladder one section. After three, the cat climbs into the basket, comes down and purrs.
5. **Rainbow (finale).** The hose sprays the sky and a big rainbow appears. Every tap makes another fountain.
6. **Reset.** The truck drives home and falls asleep; the next show has different flame places and faces.

Learning is by naming, never by quiz: xe cứu hỏa, chuông, vòi nước, cái thang, cầu vồng, counting the flames, and the number 114.

Decisions (the parent's, 2026-12-23, "theo m khuyên đi"):
- **Rendering:** real-time 3D, like Múa lân. This widens the "3D only in `lion-dance`" rule to `digger` and `fire-truck`, and to no other game. Backdrops, fallback sprites and island sprites stay pre-rendered.
- **Entry point:** the empty beach at the bottom of the island. A small fire truck stands there; tapping it opens the game.

## Boundaries & Constraints

**Always:**
- Taps only; several fingers may spray. Tapping anything at any step gives a reaction and a sound within 100 ms.
- Never scary: the flames are small, round, giggling characters. The house is never damaged or blackened, nobody is inside, nobody cries.
- Fire is not a toy: once per visit the voice says "Thấy lửa, Xoài gọi người lớn nhé!". Flames appear only on the toy house, and only water affects them.
- Siren: a soft toy "í o", ≤ 0.8 s per tap, no louder than the voice. Lights glow slowly (< 3 Hz), no flashing.
- Art: rounded, smooth "cute toy" truck with friendly eyes, modelled new with real joints (wheels, ladder base, ladder sections, hose nozzle), in the same style as `digger`.
- The parent sees still pictures of the truck, the flames and the scenes, and approves them, before they are animated.
- Voice (Thắm) ≤ 8 words a line, no praise. Reduced motion: no shake, fewer drops.
- Leaving mid-show resumes at the same step; an invalid snapshot starts a fresh show.
- ≥ 50 fps on a mid iPad; each file ≤ 8 MiB. Only CC0/CC-BY sources, credited.
- Back up every edited art file to `_backup/2026-12-23-may-xuc-cuu-hoa/`.

**Never:**
- A score, timer, fail sound, red "wrong" feedback, or the word "sai". Flames never spread or come back.
- Smoke-filled scenes, burnt things, people or animals in the fire.
- Rewards or decorations placed on the island (dropped by the parent on 2026-10-21).
- Behaviour changes to other games.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Ring | station, tap the bell | ding, door up, Shiba in, drive starts | N/A |
| Two flames at once | two fingers on two flames | both get hit; the hose sweeps between them | N/A |
| Water elsewhere | spray step, tap Shiba | Shiba is soaked and shakes; flames unchanged | N/A |
| Ladder early | spray step, tap the ladder | it wiggles and rattles; step unchanged | N/A |
| Nobody taps | 8 s idle | next target bounces, "Xoài ơi, phun nước nào!" | N/A |
| Leave mid-show | Home with 2 flames left | re-entry shows those 2 flames | invalid snapshot → fresh show |
| 3D unavailable | WebGL or GLB fails | playable with pre-rendered sprites | `console.warn`, no crash |

</frozen-after-approval>

## Code Map

Paths are under `app/` unless noted. Wiring files, test counts, layout hooks and game patterns are the same as in the Code Map of `spec-may-xuc.md`.

- `src/core/toy-stage.ts` -- built by `spec-may-xuc.md`: actors, code-driven nodes, particles (water here). Extend only by adding.
- `tools/render/blender/cute.py` -- toy helpers, chibi Shiba (~189) and cat with head and tail controls.
- `tools/render/blender/build_car_wash.py` -- hose (~338), rainbow (~693). `build_rocket.py` (~734) -- toon flames to restyle with faces.
- `assets/kenney/kenney_car-kit/` firetruck (CC0) -- proportion reference only: faceted, no separate ladder.
- `assets/tinytreats/` house and trees, `assets/kaykit/KayKit-City-Builder-Bits-1.0-main/` buildings and hydrant -- CC0 town pieces.
- `src/games/train/Train.ts` -- scrolling scenery pattern for the drive.
- `src/core/input/tap-router.ts` (~68) -- multi-touch is opt-in; request 4 pointers as `LionDance.ts` (~168) does.

## Tasks & Acceptance

**Execution:**
- [x] `tools/render/blender/build_fire_truck.py` -- truck, station, street layers, house, flames with faces, tree, cat, rainbow; stills for approval, then layout, fallback sprites and camera JSON -- art gate first.
- [x] `tools/render/blender/export_fire_truck_glb.py` -- export with named pivots -- a test checks the names exist.
- [x] `src/games/fire-truck/model.ts` + test -- steps, flame hits, ladder, snapshot, every matrix row.
- [x] `src/games/fire-truck/FireTruck.ts` + test -- scenes, hose aim, water arc, soaked reactions, finale, fallback.
- [x] `tools/audio/make-fire-truck.ts` + voice lines -- bell, siren, water, sneezes, purr and TTS.
- [x] Wiring, island entry, layout rules, credits.

**Acceptance Criteria:**
- Given the island, when Xoài taps the fire truck, then the station opens with the truck asleep, and Home returns to the island.
- Given the spray step, when any point is tapped, then the nozzle turns to it and the water lands within 40 px of the finger.
- Given all flames are out and the cat is down, when the finale runs, then the rainbow appears and a new show follows with no menu.
- Given an iPad-class device, when four fingers spray, then it holds ≥ 50 fps, and leaving frees the WebGL context.

## Implementation Notes

## Spec Change Log

- 2026-12-23, parent decision: "xong thì commit và push luôn nhá, t duyệt trên ipad". The approval of still pictures before modelling and code is waived; the coordinator checks the pictures, and the parent judges the finished games on the iPad. The sounds were approved by the parent on the same day ("duyệt hết").

## Review Triage Log

Iteration 0, 2026-12-23, three Codex sol reviewers that did not write the code, and the coordinator's own look at the frames.

| Layer | Finding | Verdict | Route | Evidence |
|---|---|---|---|---|
| blind+edge | Queued water jets are drawn before their launch time | medium | patch | `effects.sync` starts up to `jetsAhead: 4` future shots at once, so the hose does not sweep between two flames (matrix row 2) and water touches a flame long before the hit. |
| blind+edge | The first ladder tap erases "Hết đốm lửa rồi!" | low | patch | `enter` keeps the pending zero count, `name(ladder)` overwrites the same slot; a direct correction. |
| blind | Resuming at ladder, rainbow or reset skips the safety line | medium | patch | `start()` schedules it only for `spray`; the frozen block asks for it once per visit. |
| blind+edge | A saved shot may name a flame that is not in the show, or lie far off screen | low | patch | `isSnapshot` checks only that the slot id exists and the numbers are finite; a direct correction. |
| blind | Resuming mid-rainbow does not redraw the fountain in flight | low | reject | The next one comes within 1.2 s, and every tap makes one. |
| blind | Sprite fallback: no ladder tap or hint movement | low | patch | Matrix rows "Ladder early" and "Nobody taps"; the fallback is being corrected anyway. |
| blind+edge | Sprite fallback: the ladder stays up while the cat comes down | low | patch | `sprites.ts` keeps `ladder-3` until the cat is on the ground; the frames to step down exist. |
| blind+edge+gap | Sprite fallback: Shiba wears the helmet from the start | low | reject | Needs a new sprite; only devices without WebGL 2 see it. Same decision as Máy xúc. |
| blind | A live WebGL context loss is not handled | maybe-false | defer | Already deferred with Máy xúc. |
| blind+edge+gap | The render command can publish art and then fail on the camera file | low | reject | Developer only, fails loudly, in git. Same decision as Máy xúc. |
| blind | The exporter cache is keyed by file existence only | low | reject | Opt-in developer variable. |
| blind+edge+gap | The geometry budget test leaves out the neighbour and the arrival overlap | low | patch | 90,052 and 114,328 triangles against a limit of 90,000 that the test never applies to them; measured frame time is 16.6 ms, so the test gets the real casts and an honest limit. |
| edge | A frame that spans a launch and its landing shows no arc | low | reject | Needs a frame of 350 ms or more. |
| edge | A spray clock near the maximum safe integer | false | reject | Not reachable: 285,000 years of spraying. |
| edge | A missing later frame or bell frame shows the default frame | false | reject | `validate:content` requires every frame of `FRAME_SETS`. |
| edge | A road plate narrower than the blend window | false | reject | The exporter always writes 1024x768. |
| edge | The render publishes a layout without its rules, and obsolete frames survive | low | reject | `atlas` and `validate:content` stop it before it ships. Same decision as Máy xúc. |
| edge+gap | The exporter cache misses every sprite | low | reject | Only slower. |
| edge | With six shots waiting, a further tap only sprinkles | low | reject | The sprinkle is drawn at the finger at once; a longer queue would keep the hose busy after the child has stopped. |
| edge | Counts are skipped when several flames go out during one line | low | reject | The latest count is the true one; a queue would speak stale numbers. |
| gap | The parent invitation is not loaded, so it is silent | medium | patch | `vo.fire-truck.parent.1` is missing from `assets.audio`; `digger.ts` lists its own. |
| gap | No test sends two real fingers through the router | medium | patch | Pre-verified by the layer. |
| gap | No test checks the model manifest against the actors | medium | patch | Pre-verified by the layer. |
| gap | No test covers the real fallbacks (Canvas, missing GLB, broken rig) | medium | patch | Pre-verified by the layer. |
| gap | No test covers the 3D basket carrying the cat | medium | patch | Pre-verified by the layer. |
| gap | No test sees the cars give way to the siren | medium | patch | Pre-verified by the layer. |
| gap | No test sees the road and town strips move | medium | patch | Pre-verified by the layer. |
| gap | No test counts drops with reduced motion | medium | patch | Pre-verified by the layer. |
| gap | No test checks that the rainbow is visible | medium | patch | Pre-verified by the layer. |
| gap | No test checks the Speaker prompt after the first step | medium | patch | Pre-verified by the layer. |
| gap | No test checks the spoken counts 4 to 1 | medium | patch | Pre-verified by the layer. |
| gap | No test checks that the siren stops on pause and Home | medium | patch | Pre-verified by the layer. |
| gap | `audio:check` is not part of `npm run check` or the deploy | low | defer | True for every sound of the project; needs ffmpeg in CI. |
| gap | The fire-truck branch of `render` has no test | low | patch | Pre-verified by the layer. |
| coordinator | The opening prompt is never spoken; the first instruction comes after 8 s | medium | patch | `build()` only registers the Speaker prompt; same defect as Máy xúc. |
| coordinator | Hard vertical cut where the travelling plates meet | medium | patch | Seen in the captured frames of the drive, both directions. |
| coordinator | Slivers of cut clouds in the station sky | medium | patch | Seen at rest, `continuousSkyPx` crops through the clouds of the plate. |
| coordinator | The small cars' wheels turn about the wrong axis | medium | patch | Seen in the captured frames: the wheels splay out. |
| coordinator | Sprite fallback: tilted truck in the station, wrong sizes | medium | patch | Seen in the captured fallback frames. |

## Verification

**Commands:**
- `cd app && npm run check` -- expected: exit 0
- `cd app && npm run audio:check` -- expected: exit 0

**Manual checks:**
- Play one full show in Chrome at 1024×768 and at a phone size; look at a screenshot of every step.

## Changes after the iPad review

- 2026-12-23, the parent: "xe cứu hỏa chạy hơi nhanh, còi ko rõ". This replaces the drive time and siren lines above. The drive takes 9.5 s (6.5 s at full boost, was 6 and 3.5) and the drive home 5.2 s (was 1.6). The siren is higher and brighter, peaks near -10.7 dBFS (was -19, still below the voice) and calls by itself every 0.9 s on the way out; a tap restarts the beat, so two never overlap.
