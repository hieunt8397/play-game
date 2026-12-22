---
title: 'Tàu hỏa: chỉ còn biển và khu vui chơi Wolfoo'
type: 'feature'
created: '2026-12-22'
status: 'done'
route: 'oneshot'
review_loop_iteration: 0
context: ['spec-tau-hoa.md']
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The parent asked on 2026-12-22: "sửa cho t lai trò tàu hỏa đi, chỉ cho tàu đi đến biển và khu vui chơi, ko cần hội chợ nữa, có thể thay thành đi đến khu vui chơi wolfoo". The train still ends some trips at the fair.

**Approach:** Trips end only at the beach or at the playground. The fair is removed, and the playground becomes the Wolfoo playground ("khu vui chơi Wolfoo"): new art with a Wolfoo-like wolf cub, and a new arrival line.

</frozen-after-approval>

## Implementation Notes

- Reading of the request: two destinations, not three. The old plain playground is replaced by the Wolfoo one.
- The id stays `playground`, so a saved trip to it still resumes. A saved trip to `fair` fails `isDestination` and starts a fresh trip.
- Two destinations never repeat in a row (the shuffle bag), so they alternate: beach, Wolfoo, beach, …
- Wolfoo is script-built from `cute.py` shapes in the game's toy style (light grey fur, cream face, red shirt, blue shorts, black boots with red laces); no artwork, logo or audio of the show is used. He stands on the castle's deck, above the friends dropped in front.
- Backup of the replaced files: `_backup/2026-12-22-tau-wolfoo/`.
- This spec supersedes the destination lines of `spec-tau-hoa.md` (≥ 3 destinations, a fair, a plain playground).
- Wolfoo is Sconnect's character: family use only. Do not publish or share the game with it in without permission.
- Not checked: how the voice says "Wolfoo" (a parent should listen), and a real iPad.

## Review Triage Log

Blind Hunter, 2026-12-22 (15 findings):

- Stale header comment in `train.ts` — low, patched.
- Stale `art.train` comment in `tokens.ts` — low, patched.
- The deck pokes through the slide — low (seen in the render), patched.
- The slide's end hangs in the air — low (its end was off the mat), patched.
- Dropped friends cover the sign and props — low, rejected: the full art shows while the train arrives and waits; Wolfoo stays clear of them (browser screenshot), and the old playground was covered the same way.
- The ears look stuck on — low, patched (sunk into the head).
- The left side is cluttered, the pose reads as a T — low, patched (one arm up, the tail on the other side).
- Wolfoo never reacts at drop-off — an idea, not a defect; deferred.
- A saved trip to the fair is lost — false: snapshots live only in the in-memory SessionStore (`core/snapshot.ts`), so none survives the app update that removes the fair.
- Alternation after a resume is untested — low, patched (`trip.test.ts`).
- The old spec still asks for three destinations — low, patched here (the superseding note above).
- No verification record — low, patched (below).
- Nobody has listened to "Wolfoo" — maybe-false: a parent listening settles it; deferred, medium unverified.
- The character limit is easy to miss — low, patched (the note above; also in the README row).
- Partly staged change — false as a defect: the commit stages the whole set together.
