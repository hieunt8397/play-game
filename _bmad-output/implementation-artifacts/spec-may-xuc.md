---
title: 'Trò mới: Máy xúc công trường'
type: 'feature'
created: '2026-12-23'
status: 'done'
baseline_commit: '698886ba0f8cb1f75c4b1b123529d66cf139ac60'
route: 'dispatch'
review_loop_iteration: 0
context: ['{project-root}/_bmad-output/planning-artifacts/architecture/architecture-be-hoc-choi-2026-10-08/ARCHITECTURE-SPINE.md', '{project-root}/_bmad-output/planning-artifacts/prds/prd-be-hoc-choi-2026-10-08/research-hap-dan-tre-3-tuoi.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** On 2026-12-23 the parent asked for new games and chose this one ("làm trò 1 2 đi"). Xoài loves vehicles, and the island has no construction machines.

**Approach:** A new free-play game, `digger`: one construction site by a small river, seen from a fixed camera. Xoài builds a road and a bridge by tapping.

1. **Dig.** Tap the dirt pile or the excavator: it scoops, swings and drops the dirt into the dump truck. Three scoops fill the truck. One scoop per show turns up a surprise (dinosaur bone, giant shell or rubber duck).
2. **Dump.** Tap the truck: it drives to the hole in the road, tilts its bed, and the dirt rumbles out.
3. **Roll.** Tap the road roller: each tap rolls one pass. Three passes make the road flat and shiny.
4. **Bridge.** Tap the crane: each tap lowers one span onto the river posts with a "cộc". Three spans finish the bridge.
5. **Convoy (finale).** All the machines cross the new bridge in a line, honking, while Shiba in a hard hat waves. Tapping a machine honks it.
6. **Reset.** A new dirt pile arrives and the show restarts, with another surprise.

Learning is by naming, never by quiz: máy xúc, xe ben, xe lu, cần cẩu, cây cầu, and counting scoops and spans một–hai–ba.

Decisions (the parent's, 2026-12-23, "theo m khuyên đi"):
- **Rendering:** real-time 3D, like Múa lân. This widens the "3D only in `lion-dance`" rule to `digger` and `fire-truck`, and to no other game. Backdrops, fallback sprites and island sprites stay pre-rendered.
- **Entry point:** the empty beach at the bottom of the island. A small digger scoops sand there; tapping it opens the game.

## Boundaries & Constraints

**Always:**
- Taps only. The next machine glows and bounces as a hint, but every machine reacts at any time: tapped out of turn, it honks and does a small trick.
- Every tap gets a visible reaction and a sound within 100 ms. Taps during a move queue (up to 2) and speed the move up; nobody has to wait.
- Art: rounded, smooth "cute toy" machines with friendly eyes, modelled new with real joints (boom, stick, bucket, tilting bed, drum, crane hook, wheels). Dirt falls as many small soft clumps.
- The parent sees still pictures of the machines and the site, and approves them, before they are animated.
- Sounds: soft engine, "bíp bíp" and rumble, ≤ 0.8 s each, never harsh. Voice (Thắm) ≤ 8 words a line, no praise. Reduced motion: no shake, fewer clumps.
- Leaving mid-show resumes at the same step; an invalid snapshot starts a fresh show.
- ≥ 50 fps on a mid iPad; each file ≤ 8 MiB. Only CC0/CC-BY sources, credited.
- Back up every edited art file to `_backup/2026-12-23-may-xuc-cuu-hoa/`.

**Never:**
- A score, timer, fail sound, red "wrong" feedback, or the word "sai".
- Crashes, machines falling into the river, anyone in danger.
- Rewards or decorations placed on the island (dropped by the parent on 2026-10-21).
- Behaviour changes to other games, including `lion-dance`.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|---|---|---|---|
| Scoop | dig step, tap the pile | scoop, swing, drop; count voiced | N/A |
| Impatient taps | 5 fast taps on the pile | move speeds up, at most 2 queued | extra taps still puff dust and sound |
| Out of turn | dig step, tap the crane | crane honks and wiggles; step unchanged | N/A |
| Nobody taps | 8 s idle | next machine bounces, "Xoài ơi, chạm máy xúc nào!" | N/A |
| Leave mid-show | Home with 2 spans laid | re-entry shows the flat road and 2 spans | invalid snapshot → fresh show |
| 3D unavailable | WebGL or GLB fails | playable with pre-rendered sprites | `console.warn`, no crash |

</frozen-after-approval>

## Code Map

Paths are under `app/` unless noted.

- `src/core/three-stage.ts` -- hosts one lion only: bone names, springs, fur, shadow target and placement are hard-coded (~lines 76, 220, 250, 390, 466). Reuse its renderer, camera JSON, canvas-to-Phaser texture, pause and dispose.
- `src/games/lion-dance/{model,LionDance}.ts` -- pattern: pure model with injected ports, tap router, snapshot, finale/reset, sprite fallback. `src/games/train/trip.ts`, `src/games/car-wash/cycle.ts` -- timed phases and hints.
- `src/content/{types,stations,assets,layouts,voice-lines,audio-catalog,parent-invite}.ts`, `src/content/games/`, `src/games/registry.ts`, `src/core/{timing,tokens}.ts` -- wiring for one new game.
- `src/core/map-rides.ts`, `src/scenes/map-rides-view.ts`, `src/scenes/Map.ts` (~348) -- island rides and idle invites. Free beach: about x 300–450, y 640–725 design px (`fire-truck` takes x 500–650).
- `tools/render/blender/cute.py` -- rounded-toy helpers (`rbox`, `lathe`, `rod`, `torus`, `wheel`, `blob`); `export_lion_glb.py` -- GLB export with meshopt and WebP; `map_rides.py` (~1123) -- island ride sprites; `build_train.py` (~976) -- river and stone bridge to adapt.
- `tools/{layout/rules,atlas/pack,lint/validate-content,render/*}.ts` -- per-game hooks.
- Tests with fixed lists or counts: `registry.test.ts` (~181), `snapshot.test.ts` (~169, expects 18), `pack.test.ts` (~108).
- Do not change: `lion.glb`, other games' art.

## Tasks & Acceptance

**Execution:**
- [x] `tools/render/blender/build_digger.py` -- model the four machines, dirt, surprises, spans, site backdrop and Shiba; render stills for approval, then layout, fallback sprites and camera JSON -- art gate first.
- [x] `src/core/toy-stage.ts` + test -- generic real-time stage: several GLB actors, code-driven named nodes, instanced particles, whole-scene shadow, full disposal; share code with `three-stage.ts` without changing the lion -- `fire-truck` reuses it.
- [x] `tools/render/blender/export_digger_glb.py` -- export the machines with named pivots -- a test checks the names exist.
- [x] `src/games/digger/model.ts` + test -- steps, queue, surprises, snapshot, every matrix row.
- [x] `src/games/digger/Digger.ts` + test -- scene, joint motion, particles, hints, finale, fallback.
- [x] `tools/audio/make-digger.ts` + voice lines -- sounds and TTS.
- [x] Wiring, island entry, layout rules, credits, and the AD-7 amendment in ARCHITECTURE-SPINE.md.

**Acceptance Criteria:**
- Given the island, when Xoài taps the digger, then the site opens, and Home returns to the island.
- Given only taps on the glowing machine, when 10 taps are made, then the convoy crosses the bridge and a new show follows with no menu.
- Given the bucket is moving, when it drops dirt, then clumps leave the bucket and land in the truck without passing through it.
- Given the same iPad-class device, when the convoy runs, then it holds ≥ 50 fps, and leaving frees the WebGL context.
- Given `lion-dance`, when it runs after the change, then its tests pass and its screenshots match.

## Implementation Notes

## Spec Change Log

- 2026-12-23, parent decision: "xong thì commit và push luôn nhá, t duyệt trên ipad". The approval of still pictures before modelling and code is waived; the coordinator checks the pictures, and the parent judges the finished games on the iPad. The sounds were approved by the parent on the same day ("duyệt hết").

- 2026-12-24, parent review on the iPad: "ở trò máy xúc t vẫn thấy xe lu đang đi đè lên xe khác". The roller started its first pass at the left end of the road, through the parked excavator (2.2 m overlap). Now the excavator drives out on the left during the dump and comes back for the convoy, the truck parks in the front left corner, and the roller has the road to itself. The dump lasts 4.6 s and a pass 2 s, so these drives are not rushed. A test checks that no two machines overlap from the dump to the reset.

## Review Triage Log

Iteration 0, 2026-12-23, three Codex sol reviewers that did not write the code.

| Layer | Finding | Verdict | Route | Evidence |
|---|---|---|---|---|
| blind+edge | Third scoop: the pile glows while the truck is the next target | medium | patch | `hintTarget()` maps every target to the pile while step is `dig`, but `nextTarget()` already returns the truck during scoop 3, and a tap on the pile then only puffs. |
| blind+edge | `pendingName` keeps only the latest machine name | low | reject | Happens only in very fast play; the latest name matches what is on screen, a queue would speak stale names. |
| blind | A hint blocked by speech still counts | low | reject | The bounce is still shown and the prompt can be repeated with the Speaker; needs extra state. |
| blind | Opening prompt is skipped while the ride name is still playing | medium | patch | `build()` says the prompt only when `!audio.voiceBusy`; the `speech:ended` handler plays only the parent invitation, so the child waits 8 s for the first instruction. |
| blind+gap | Sprite fallback has no scoop poses | low | reject | The matrix asks for a playable sprite fallback, which it is; only devices without WebGL 2 see it. |
| blind+edge | Sprite fallback has no Shiba wave frame | low | reject | Same fallback; Shiba tilts instead of waving. |
| blind | Missing arm joints are skipped silently | false | reject | `tools/render/digger-glb.test.ts` fails when a named joint is missing from the shipped GLBs. |
| blind | A live WebGL context loss is not handled | maybe-false | defer | three re-uploads on restore and the lion has the same design; settle it by losing the context on a real iPad. Would be medium. |
| blind | New clumps are stepped by the whole frame | low | reject | One frame (about 17 ms) of a 275 ms flight; not visible. |
| blind+edge | Scoop clumps slide on past their landing point in the truck | medium | patch | `pour()` gives scoops the dump roll time and the batch keeps the horizontal velocity after contact, so a clump can cross the bed wall (acceptance criterion 3). |
| blind+edge+gap | GLB export writes files before the budget checks | low | reject | Developer only; the script fails loudly and the files are in git. |
| blind | `render -- fire-truck` ignores edits of the .blend | low | reject | The script is the source for this game; noted in README with the asset rows. |
| blind+edge+gap | Fire-truck render publishes a layout without its rules and merges the folder | low | reject | `atlas` and `validate:content` stop a bad layout before it ships; developer only. |
| edge | Negative or non-finite frame delta | false | reject | Phaser never passes one to `update`. |
| edge | 3D finishes loading while the scene is paused | low | reject | The first update after resume draws it. |
| edge | 3D takes over in the middle of a sprite pour | low | reject | One pour of at most 1.2 s, once, during loading. |
| edge | Pour source is fixed at the start of the pour | low | reject | Bucket and bed are held still for almost the whole pour; the frames show no gap. |
| edge | Reduced-motion clump disappears at the landing time | low | reject | The load grows at the same moment. |
| edge | Non-finite particle values | false | reject | All callers compute from finite content values. |
| edge | Actors outside the clipping planes keep a tap area | false | reject | Fixed camera; every actor stays between the planes, off-screen boxes cannot be tapped. |
| edge | Shiba jumps from the bridge to his place at the first reset frame | medium | patch | `convoy` moves him to `shibaConvoy`, `reset` starts from `home.shiba`; about 100 px in the captured frames. |
| edge+gap | The island may invite to an invisible beach ride | false | reject | `validate:content` requires every beach frame and hull. |
| edge+gap | `validateDigger` measures the box, not the hull width | low | patch | A thin diagonal hull would pass; `minWidth` already exists, a direct correction. |
| edge | Build publishes the blend before the camera file | low | reject | Developer only, fails loudly, in git. |
| edge | Fire-truck build replaces files before it has finished | low | reject | As above. |
| gap | No test taps a beach ride on the map view | medium | patch | Pre-verified by the layer. |
| gap | No test sees the beach frames change | medium | patch | Pre-verified by the layer. |
| gap | No test covers the ride sound on entry | low | defer | `Map.ts` has no scene test at all; needs a new harness. |
| gap | No test covers the joints applied by `makeStageRender` | medium | patch | Pre-verified by the layer. |
| gap | No test covers the real sprite fallback | medium | patch | Pre-verified by the layer. |
| gap | No test covers the road crop while rolling | medium | patch | Pre-verified by the layer. |
| gap | Beach sprite animation is not compared in pixels | low | defer | Needs a Blender fixture. |
| gap | The fire-truck render branch has no test | low | patch | Sent with the fire-truck review. |

## Verification

**Commands:**
- `cd app && npm run check` -- expected: exit 0
- `cd app && npm run audio:check` -- expected: exit 0

**Manual checks:**
- Play one full show in Chrome at 1024×768 and at a phone size; look at a screenshot of every step.
