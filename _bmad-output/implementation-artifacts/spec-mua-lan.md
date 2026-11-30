---
title: 'Trò mới: Múa lân đón Tết'
type: 'feature'
created: '2026-11-30'
status: 'done'
baseline_commit: 'b16dafb235f257e9188af8e7ca82ad06f1a050d7'
route: 'dispatch'
review_loop_iteration: 0
context: ['spec-7-3-ban-nhac.md', '../planning-artifacts/architecture/architecture-be-hoc-choi-2026-10-08/ARCHITECTURE-SPINE.md', '../planning-artifacts/prds/prd-be-hoc-choi-2026-10-08/research-hap-dan-tre-3-tuoi.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** On 2026-11-30 the parent asked for more "wow" games and chose Múa lân. The parent wants the art to be truly beautiful ("đồ họa phải thật đẹp"), and the motion "giống thật và mượt nhất". Tết 2027 falls on 6 Feb 2027.

**Approach:** Add a new free-play game, `lion-dance`. There are no rounds and no right or wrong. One show:
1. **Stage.** A bright, festive Tết courtyard (sân đình) in warm afternoon light: red lanterns, a peach-blossom tree, a kumquat tree, câu đối banners, and a lì xì hanging high on a bamboo pole. The lion lies asleep. A drum (trống), a gong (chiêng) and cymbals (chũm chọe) sit at the front.
2. **Wake.** The first tap wakes the lion: its eyelids flutter, it gives a big yawn and a stretch, its ears twitch. Voice: "Lân thức dậy rồi!".
3. **Dance** (free play). Every tap gets an instant 3D reaction:
   - **Drum:** hop on the beat. Fast taps make a wild dance, slow taps a calm sway.
   - **Gong:** a deep bow with a blink.
   - **Cymbals:** a fast head shake with ear flaps.
   - **Tap on the lion:** it nuzzles toward the camera and blinks.
   - **Tap on a lantern:** the lantern swings and glows.
   - **Idle:** the lion is never frozen. It breathes, looks around and blinks, and sometimes scratches an itch or creeps curiously toward the lì xì.
4. **Finale.** When the energy is full (the lanterns light up one by one), the lion crouches, rears up on its hind legs, snaps the lì xì into its mouth so the envelope is clearly visible, chews, lands, and nods happily with its ears flapping. The sky warms to a golden sunset and fireworks burst. Every tap launches another firework. Voice: "Chúc mừng năm mới!".
5. **Reset.** The lion bows, lies down again, and a new show begins.

Learning is by naming, never by quiz: the instrument names, Tết words (lân, lì xì, đèn lồng, pháo hoa, hoa đào), and fast/slow ("Nhanh quá!", "Chậm thôi…").

Decisions (the parent's, 2026-11-30):
- **Entry point:** "cho con lân bay trên trời ở đảo". It is a new island ride, like the plane, train and rocket. A small pre-rendered lion flies across the island sky, drifting and bobbing. Tapping it opens the game; Home returns to the island.
- **Lion:** the parent rejected the iwty sculpt and the self-painted lion ("lân múa chán quá, màu cũng chán"). The approved lion is the Sketchfab head "lion dance head-2" by harrylanxi0417 (`12b1b6b5282a4410a0bdcbc31f6e30bf`, CC-BY 4.0), plus a cloth body built by the agent:
  - **Head:** yellow satin with a rainbow brocade forehead, white fur trim, a red pompom on a pearl horn, pink ear pompoms and a silver forehead mirror.
  - **Body:** gold fish-scale fabric, a rainbow spine, a red hem band and a thick white fringe.
  - **Legs:** puffy yellow trousers and paw boots.
  - **Moving parts:** the jaw, eyelids and ears move.
  - The parent approved the stills and the 14 s dance video ("ừ được rồi") and asked that the flaws found be fixed during implementation:
    - the lì xì must show in the mouth at the catch
    - no dark lining visible under the chin
    - legs with shape, not plain tubes
    - ear and pompom flaps big enough to see
    - a crouch before every hop
    - a real background
- **Rendering:** the parent chose **real-time 3D** ("3D chạy trực tiếp") over pre-rendered clips, for the smoothest, most responsive motion.
  - The lion is a skinned GLB drawn by three.js at the display frame rate.
  - Clips cross-fade into each other, and reactions layer on top of what is playing (additive).
  - Spring secondary motion drives the ears, pompoms, tail and spine.
  - This is a scoped exception to AD-7/AD-10 ("no runtime 3D"), for `lion-dance` only. The spine records it.
  - Everything else (backdrop, instruments, the island sprite) stays pre-rendered from Blender.

## Boundaries & Constraints

**Always:**
- **Free play** (`startFreePlay`), with a pure model in `games/lion-dance/` covering phase, tempo from tap intervals, energy, and the move picked per tap, plus its tests. `leaveSnapshot` keeps `{ energy, phase }`; an invalid partial gives a fresh show.
- **Taps:**
  - Taps only, multi-touch, through `core/input`.
  - Each instrument ≥ 150 px, with a hit area ≥ 120 px and ≥ 2 × `targetGap` apart, clear of the HUD.
  - The finale comes after about 25–40 taps.
  - When nobody taps, an idle hint bounces the drum: "Xoài ơi, gõ trống nào!".
- **Calm, never scary:**
  - The lion never snarls and its eyes are never angry.
  - The drum is warm, never a boom. The firework sound is a soft "bụp" plus a sparkle.
  - Every sound is ≤ 0.8 s, high-passed at 150 Hz, and passes `audio:check`.
  - No flash and nothing > 3 Hz.
  - Reduced motion: smaller hops and no shake.
- **Voice** (Thắm via `npm run tts`, no praise): the instrument names, the lines above, "Lân đớp lì xì!", and a parent invite at most once per visit: "Bố mẹ gõ chiêng cùng Xoài nhé!".
- **Performance:**
  - The GLB is ≤ 8 MiB (precache cap), the lion ≤ 120k triangles, textures ≤ 2048 px.
  - Hold ≥ 50 fps on a mid iPad. The three.js renderer pauses when the scene sleeps.
  - Its GPU resources are disposed on shutdown.
- **Look parity:** the in-game lion must look close to the approved Cycles stills. The fur becomes alpha cards, and the materials are satin or fabric, never plastic. Compare screenshots before the review loop.
- **Licences:**
  - Only CC0/CC-BY assets, archived under `assets/_dl/` with `SOURCE.txt`.
  - Credit harrylanxi0417 and any prop in `public/CREDITS.txt` and README › Assets and provenance.
  - Never put the Sketchfab key in code, logs or commits.
- Back up every edited art file to `_backup/2026-11-30-mua-lan/`.

**Never:**
- A score, a timer, a fail sound, red "wrong" feedback, or the word "sai".
- Firecrackers, smoke, money shown in the lì xì.
- 3D anywhere outside `lion-dance`.
- Changes to other games beyond adding the ride to the island map.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected |
|---|---|---|
| Wake | asleep, any tap | sound, wake clip, "Lân thức dậy rồi!" |
| Fast drum | ≥ 3 drum taps < 350 ms apart | wild dance, "Nhanh quá!" (≤ once / 8 s) |
| Tap mid-clip | a hop playing, gong tapped | cross-fade to the bow within 120 ms, no pop |
| Two at once | drum + gong in the same frame | both sounds play; the later tap's move wins |
| Finale taps | finale running, tap anywhere | a firework at the tap point; the finale is never cut short |
| Leave mid-show | Home during dance | snapshot `{ energy, phase }`; resumes with the lanterns lit |
| GLB missing or WebGL fails | load error | `console.warn`; a static pre-rendered lion sprite still dances via tweens, and the game stays playable |

</frozen-after-approval>

## Code Map

All paths are under `app/` unless noted.

- **Architecture:** `_bmad-output/planning-artifacts/architecture/.../ARCHITECTURE-SPINE.md` AD-7 (line 159) and AD-10. Add an amendment: runtime 3D is allowed for `lion-dance` only, through `core/three-stage.ts`.
- **3D stage:**
  - New `src/core/three-stage.ts` wraps three.js: an offscreen WebGL canvas, `GLTFLoader.parse` of an `ArrayBuffer`, `AnimationMixer`, springs, `render(dt)` and `dispose()`.
  - Each frame the canvas is pushed into a Phaser `CanvasTexture` (`textures.addCanvas` + `refresh()`), shown as an Image. Z-order with the backdrop, instruments and fireworks therefore stays in Phaser, and taps stay in `core/input`.
  - `three` is loaded by dynamic import, so only this game pays the cost.
- **Loading** (games never load):
  - `src/core/game-assets.ts` (`LoadCall`, `CacheKind`, `loadPlan`, `releasePlan`): add a `binary` kind.
  - Branch on it in `scenes/Map.ts` `loadGame` (~line 818) and `scenes/game-loader.ts`, using Phaser `load.binary`.
  - Add `glb` to `RUNTIME_GLOB` in `vite.config.ts` and to `RUNTIME_EXTENSIONS` in `tools/lint/check-precache.ts`.
- **Game:**
  - `src/games/lion-dance/{model.ts,LionDance.ts}` plus tests. Mirror `games/band/` (the `round.ts` ports, `createTapRouter`, `createTapTarget`, `pointInPolygon` on `LAYOUTS['lion-dance'].hits`).
  - `src/core/ui/firework.ts`, based on `core/ui/sparkle.ts`.
- **Wiring:**
  - `content/types.ts` (`RIDE_GAME_IDS`, `SnapshotPartials`), `content/stations.ts` `RIDES`, `content/games/{index,lion-dance}.ts`, `games/registry.ts`.
  - `content/{assets,layouts,parent-invite,voice-lines,audio-catalog}.ts`, `core/{timing,tokens}.ts`.
- **Ride:**
  - `src/core/map-rides.ts`, `src/scenes/map-rides-view.ts` (tap, `focus`, `open`, `pulse`, `tick` drift loop), `scenes/Map.ts` idle invite list (~line 351).
  - `content/assets.ts` `MAP_RIDES` and `MAP_RIDE_FRAMES`.
  - `tools/render/blender/map_rides.py` for the flying-lion frames, plus `anchor.lion-dance` and `hit.lion-dance`.
  - `tools/layout/rules.ts` `MAP_RIDE_ANCHORS` and `validateMapRides`.
- **Art build:**
  - `tools/render/blender/build_lion_dance.py`: the backdrop parallax layers, the instruments, the fallback sprite and the `camera.json` that three.js matches.
  - `tools/render/blender/export_lion_glb.py`: the head polish, the body, the unified rig, fur cards, the clips and the GLB.
  - Prototypes in the session scratchpad (`lion/head2/head_build.py`, `lion/body/body_build.py`, `lion/full/{assemble,dance}.py`, `lion/web3d/`, `lion/court/`) move into these two scripts.
  - Hook them up in `tools/render/{blender,build,render}.ts`, `tools/atlas/pack.ts`, `tools/layout/rules.ts` (`validateLionDance`) and `tools/lint/validate-content.ts`.
- **Audio:** `tools/audio/make-lion-dance.ts` (the prototype is in scratchpad `lion/audio/`), following `make-band.ts`.
- **Tests to update:** `home.test.ts:96`, `registry.test.ts` (~173/185/204), `snapshot.test.ts` (~147), `validate.test.ts`, `yard-flow.test`, `render.test`, `pack.test`, `validate-content.test`.

## Tasks & Acceptance

**Execution:**
- [x] `export_lion_glb.py`: unified rig (`jaw`, `lid_*`, `ear_*`, `head_ctrl`, spine, legs) and fur cards. Clips: `sleep`, `wake`, `idle`, `look`, `scratch`, `creep`, `hop`, `hop_wild`, `sway`, `bow`, `shake`, `nuzzle`, `rear_catch` (with the lì xì in the mouth), `chew`, `happy`, `lie_down`. Fix the flaws listed in Intent. Output `public/assets/lion-dance/lion.glb` (≤ 8 MiB).
- [x] `build_lion_dance.py`: backdrop layers (day plus a sunset variant), instruments, lanterns, fallback sprite, `camera.json`.
- [x] `core/three-stage.ts`, the `binary` load kind, and the precache globs.
- [x] `games/lion-dance/model.ts` + test: phases, tempo, energy, move choice, snapshot.
- [x] `LionDance.ts` + `firework.ts`: the scene, clip and reaction mapping, springs, lantern meter, finale, fallback.
- [x] The island ride.
- [x] Wiring: content, registry, audio, voice (tts), layout rules, credits, spine amendment.

**Acceptance Criteria:**
- Given the island, when Xoài taps the flying lion, then the courtyard opens with the lion asleep and breathing, and Home returns to the island.
- Given the lion is dancing, when any instrument is tapped, then the lion visibly starts reacting within 120 ms, and the motion cross-fades with no snap or pop.
- Given about 30 taps, when the energy is full, then the lion catches the lì xì with the envelope visible in its mouth, fireworks burst over a sunset sky, and a new show follows without any menu.
- Given an iPad-class device, when the dance runs, then it holds ≥ 50 fps, and leaving the game frees the WebGL context.
- Given a WebGL failure, when the game opens, then the fallback sprite plays and nothing crashes.
- Given the CREDITS file, when it is read, then every Sketchfab model used is listed with its author, licence and URL.

## Implementation Notes

**Parallel split.** The parent asked for parallel agents. There are five workstreams. Each owns its files and edits shared files only at its listed touch points.
- Re-read a shared file just before editing it, and change the smallest region possible.
- Run targeted tests (vitest on your files, `tsc` on your files) while working.
- A full `npm run check` may be red until integration, because the new `GameId` makes exhaustive Records fail. The integrator (the orchestrating session) makes it green at the end.

- **W1 · Lion GLB** (art)
  - **Owns:**
    - `tools/render/blender/export_lion_glb.py` and any `lion_*.py` helpers
    - `app/public/assets/lion-dance/lion.glb`
    - `assets/_dl/sketchfab-2026-11-30/lion-head-harry/` (already downloaded)
    - backups
  - **Starts from the scratchpad prototypes**, all under `C:\Users\NGUYEN~1\AppData\Local\Temp\claude\031f68ec9beeabff\ae10a4b9-bc11-4c06-8c9e-2171da674419\scratchpad\lion\`:
    - `head2/head_build.py`
    - `body/body_build.py`
    - `full/assemble.py` (head scale 1.2)
    - `full/dance.py` (the approved choreography)
    - `web3d/{unify_rig.py,export_glb.py,viewer.html}`
  - **Bones:** as in `web3d/unify_rig.py`.
  - **Deliverables:**
    - Every clip named in Tasks, spelled exactly. One-shots start and end near the `idle` pose so cross-fades are clean.
    - `blink` and `snap` as short clips that the runtime makes additive.
    - A mesh node named `lixi` (the red envelope) parented to the `jaw` bone, posed in the mouth, and visible in the file. The runtime hides and shows it.
    - The Intent flaws fixed.
    - Shell fur for the hem, cuffs and pompoms, with cards only at the silhouette.
    - Baked AO into the base colour or vertex colour.
  - **No runtime CDN:** the app is offline-first.
    - Prefer `EXT_meshopt_compression`; the decoder is the local `three/examples/jsm/libs/meshopt_decoder.module.js`.
    - Otherwise no geometry compression.
    - WebP textures are allowed.
    - The file must be ≤ 8 MiB.
- **W2 · Stage art**
  - **Owns:**
    - `tools/render/blender/build_lion_dance.py`
    - the lion-dance entries in `tools/render/{blender,build,render}.ts` and the `tools/atlas/pack.ts` hook
    - `lionDanceLimits` and `validateLionDance` in `tools/layout/rules.ts`
    - the lion-dance branch of `tools/lint/validate-content.ts`
    - the generated atlas, bg and layout
    - `src/content/generated/lion-dance.camera.json`
    - the lion-dance entries in `content/assets.ts` (`SCREEN_IDS`, `ATLASES`, `BACKGROUNDS`, `ATLAS_MAX_PAGES`)
    - the import in `content/layouts.ts`
  - **Starts from** scratchpad `court/court.py` and its `camera.json`; the format stays the same.
  - **Fixes:** Vietnamese câu đối (no Hán characters), fuller and pinker peach blossoms, a bamboo arm holding the lì xì, nicer distant trees.
  - **Layout object names:**
    - hits: `hit.drum`, `hit.gong`, `hit.cymbals`, `hit.lion`, `hit.lantern.1`…`hit.lantern.8`
    - anchors: `anchor.lion` (the floor origin), `anchor.lixi`, `anchor.drum`, `anchor.gong`, `anchor.cymbals`, `anchor.lantern.1`…`8`
  - **Frames:**
    - drum, gong and cymbals, each idle and struck
    - `lantern.off` and `lantern.on`
    - the fallback lion sprites `lion.sleep`, `lion.stand`, `lion.hop`, `lion.bow`
    - backgrounds: the day and sunset sky, `far`, `mid`, `floor`, `front`
  - **Lion size:** enlarge the lion in frame to about 34% of the height while the rear-up still reaches the lì xì.
- **W3 · Runtime 3D + loading**
  - **Owns:**
    - `src/core/three-stage.ts` + test
    - the `binary` kind in `src/core/game-assets.ts`
    - its branches in `scenes/Map.ts` `loadGame` and `scenes/game-loader.ts`
    - `vite.config.ts` and `tools/lint/check-precache.ts` (add `glb`)
    - the `three` dependency in `app/package.json`
    - the AD-7 amendment in ARCHITECTURE-SPINE.md
  - **API contract** (W4 codes against it):
    ```ts
    createThreeStage(scene: Phaser.Scene, glb: ArrayBuffer, opts: {
      camera: CameraJson /* the Blender camera.json format */,
      pixelRatio?: number,
      exposure?: number,
    }): Promise<ThreeStage | null>  // null + console.warn on WebGL or parse failure
    ThreeStage {
      image: Phaser.GameObjects.Image  // full-stage canvas texture; caller sets depth
      actor: LionActor
      update(dtMs: number): void
      setPaused(p: boolean): void
      dispose(): void
    }
    LionActor {
      play(clip, o?: { fadeMs?: number; loop?: boolean; timeScale?: number }): Promise<void>  // resolves when a one-shot ends
      layer(clip, weight?): void  // additive one-shot
      current(): string
      setNodeVisible(name, v): void
      impulse(strength: number): void  // kicks the springs
      screenPoint(bone: string): { x: number; y: number }  // design px
    }
    ```
  - **Rendering:**
    - transparent background, a shadow catcher on z = 0 using the sun from the camera JSON
    - ACES tone mapping, sRGB output
    - springs on `ear_L`, `ear_R`, `horn_pom`, `tail`, `spine5`
    - pause when hidden
- **W4 · Game + content + audio**
  - **Owns:**
    - `src/games/lion-dance/*` (`model.ts` + test, `LionDance.ts` + test)
    - `src/core/ui/firework.ts`
    - `SnapshotPartials` in `content/types.ts`
    - `content/games/{index,lion-dance}.ts`, `games/registry.ts`
    - `content/{parent-invite,voice-lines,audio-catalog}.ts`, including the ride's `vo.shell.*` lines
    - the lion-dance entries in `core/{timing,tokens}.ts`
    - `tools/audio/make-lion-dance.ts` (the prototype is scratchpad `audio/make-lion-dance.ts`) and its sfx
    - the tts voice lines
    - CREDITS and README provenance: harrylanxi0417, plus ptdtch "Vietnam Temple Gate" and Jagobo "Cherry Blossom Trees", both CC-BY
    - the `registry`, `snapshot`, `validate` and `yard-flow` tests
  - **Contracts:** codes against the W3 API and the W2 layout names. Clip names come from Tasks.
- **W5 · Island ride**
  - **Owns:**
    - `RIDE_GAME_IDS` in `content/types.ts`, `content/stations.ts` `RIDES`
    - `core/map-rides.ts`, `scenes/map-rides-view.ts`
    - the ride and invite parts of `scenes/Map.ts`
    - `tools/render/blender/map_rides.py` and the map rebuild
    - `MAP_RIDES` and `MAP_RIDE_FRAMES` in `content/assets.ts`
    - `MAP_RIDE_ANCHORS` and `validateMapRides` in `tools/layout/rules.ts`
    - `home.test.ts`
  - **Flying-lion frames:** rendered from the lion assembled by W1 (or scratchpad `full/lion_scene.blend` until W1 lands).

## Spec Change Log

- 2026-11-30: changed the hero lion from iwty to the harrylanxi0417 head plus the agent-built body, the look from dusk to a bright day, and the art from pre-rendered frames to runtime 3D. All of these were the parent's decisions after the art gate. The v1 spec is backed up in `_backup/2026-11-30-mua-lan/`.

## Review Triage Log

Review iteration 0 (blind-hunter BH, edge-case EC, verification-gap VG):

| # | Finding | Verdict | Route | Evidence |
|---|---|---|---|---|
| 1 | EC: a move during `wake` leaves `sleep` as the base loop, so the lion lies down after every move | high | patch | `ActorLion.wake` → `oneShot` only returns to idle if `current()===wake`. `move()`/`fidget()` use plain `play`, so `three-stage` falls back to `baseClip`, which is still `sleep`. Fix: route moves, fidgets and finale steps through `oneShot` (idle after), and `lie_down` through `oneShot(…, sleep)` |
| 2 | BH: lie-down then a stand-up pop before sleep | low | patch (with #1) | `lie_down` is 2.33 s and the reset gap is 2.2 s, so there is no pop today, but it is fragile. Fixed by #1's `oneShot(lieDown, sleep)` |
| 3 | BH+EC: `lightLanterns` resets a tapped, still-glowing unlit lantern to off | medium | patch | `lightLanterns` sets every unlit lantern to `lanternFrame(false)` whenever the lit count changes |
| 4 | BH+EC: strike and lantern `delayedCall`s are never cancelled, so frames flicker on fast re-taps | low | patch | No timer handle is kept; fix: keep one per object and remove it before rescheduling |
| 5 | BH+EC: a 3D takeover in the finale before `catch` shows two lì xì | low | patch | `start3d` shows `LIXI_NODE` in any finale step; fix: only when the hanging sprite is already hidden |
| 6 | BH: `disposeObject` never disposes `SkinnedMesh.skeleton`, so the bone texture leaks per visit | low | patch | A direct one-line fix |
| 7 | BH: `LIXI_FRAME` is missing from the screen's required frames; the header comment says the fallback sits on `anchor.lion` | low | patch | A direct correction |
| 8 | BH: the lion hit area is static while it creeps; dead `head()` / `JAW_BONE` | low | reject | The spec does not ask for a moving hit; the creep is small; fixing it adds machinery |
| 9 | BH: uneven tap reactions in `waking` / `reset` | low | reject | Transient phases; would need new branches |
| 10 | BH: the fallback lion has no catch or chew | low | reject | The fallback is degraded mode (no WebGL, rare); the I/O row only requires that it stays playable |
| 11 | BH: stale comments, `drumCount` not reset, `drumMove` computed twice | low | reject | Cosmetic |
| 12 | BH: the review diff omits the camera/layout JSON, the GLB and the spec | false | reject | Excluded from the diff for size; all are present in the tree and checked by `npm run check` / `validate:content` |
| 13 | BH: the scene and the model share one RNG | low | reject | Negligible effect on idle variety |
| 14 | EC: NaN `dtMs` freezes the model | false | reject | Phaser's update delta is always finite; there is no NaN caller |
| 15 | VG: the flying lion's moving tap area in `map-rides-view` is untested | high (pre-verified) | patch | Add a stubbed-Phaser view test |
| 16 | VG: binary load dispatch in Map / game-loader is untested | medium (pre-verified) | defer | Filed as defer: the scenes have no harness |
| 17 | VG: finale tap routing in the scene is never exercised | medium (pre-verified) | patch | Add a scene test through to the finale |
| 18 | VG: `createThreeStage` runtime (null, pause, dispose, play promise) is untested | medium (pre-verified) | patch | Add a mocked-three runtime test |
| 19 | VG: a 3D takeover mid-show is untested | medium (pre-verified) | patch | Add a deferred-stage test (covers #5 too) |
| 20 | VG: the `validateMapRides` lion rule has no failing-case test | medium (pre-verified) | patch | Add the three failing-message cases |
| 21 | VG: the `build.ts` lion-dance branch is untested | low | reject | Developer-only Blender tool; unlikely to bite |
| 22 | Browser E2E: `setFrame()` resets the origin, so lanterns are off-screen and instruments vanish after a tap | high | patch | Fixed with `setFrame(f, false, false)`; re-check passed |
| 23 | Browser E2E: a hop interrupting a hop starts idle on top (same-name guard) | high | patch | Per-ActorLion sequence guard; re-check logged no stray idle |
| 24 | Browser E2E: the lì xì covers the head, the rear-up misses it, it is barely visible after the catch | medium | patch | Hung higher (`lixiLiftPx`), flies to the jaw on the rear-up, then follows the jaw (`lixiHeldRaisePx`); the GLB node stays hidden |

## Verification

**Commands:**
- `cd app && npm run check`: all green.
- `cd app && npm run audio:check`: the new sounds pass.

**Manual checks:**
- Headless Chrome via CDP:
  - open the ride
  - drum fast and slow, then gong and cymbals
  - reach the finale and tap fireworks
  - leave and resume
  - log fps
  - compare the lion screenshots with `scratchpad lion/full/lion_q.png`
