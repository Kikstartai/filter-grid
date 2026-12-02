# Editing lag report

Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.

Measured on the production build of the demo's `/editing` page in Chromium 159.0.8154.6, typing and tabbing across 15 rows. Each key press is timed from the press to the frame after it, by a frame callback (p50, p95 and max) and by the Event Timing API, which reports only presses of 16 ms and over. Long Animation Frames report frames that block the page, and a MutationObserver counts what each keystroke changes.

Grades: A is at most 16 ms, B at most 50 ms, and over that fails. The marks are A at normal speed and B at 4x slowdown, no frame blocking over 50 ms at normal speed, no lost keystrokes, and no change outside the active cell.

**Result: a mark is missed.**

## CPU at 1x (normal speed)

Needed: A at the 95th percentile.

| Number                         | Presses  | p50    | p95     | Max     | Event Timing         | Grade      |
| ------------------------------ | -------- | ------ | ------- | ------- | -------------------- | ---------- |
| 1. Typing in an editor         | 300      | 3.6 ms | 6.3 ms  | 11.6 ms | p95 0 ms, max 16 ms  | **A**      |
| 2. Starting an edit by typing  | 30       | 6.2 ms | 11.7 ms | 13.9 ms | p95 16 ms, max 16 ms | **A**      |
| 3. Moving on with Tab or Enter | 30       | 7.4 ms | 17.8 ms | 19.9 ms | p95 16 ms, max 24 ms | **B**      |
| 4. Saving the drafts           | 50 cells |        |         | 66.2 ms |                      | not graded |

- Frames blocking the page for over 50 ms: 0.
- A fast burst of typing and Tab over 20 cells lost 0 of them.
- While typing, 0 DOM changes fell outside the active cell and 900 inside it.

## CPU at 4x slowdown

Needed: B at the 95th percentile.

| Number                         | Presses  | p50     | p95     | Max      | Event Timing         | Grade      |
| ------------------------------ | -------- | ------- | ------- | -------- | -------------------- | ---------- |
| 1. Typing in an editor         | 300      | 13.9 ms | 25.0 ms | 42.2 ms  | p95 24 ms, max 40 ms | **B**      |
| 2. Starting an edit by typing  | 30       | 19.2 ms | 28.0 ms | 29.6 ms  | p95 24 ms, max 32 ms | **B**      |
| 3. Moving on with Tab or Enter | 30       | 25.9 ms | 41.0 ms | 46.9 ms  | p95 40 ms, max 40 ms | **B**      |
| 4. Saving the drafts           | 50 cells |         |         | 264.4 ms |                      | not graded |

- Frames blocking the page for over 50 ms: 0.
- A fast burst of typing and Tab over 20 cells lost 0 of them.
- While typing, 0 DOM changes fell outside the active cell and 900 inside it.
