# Editing lag report

Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.

Measured on the production build of the demo's `/editing` page in Chromium 159.0.8154.6, typing and tabbing across 15 rows. Each key press is timed from the press to the frame after it, by a frame callback (p50, p95 and max) and by the Event Timing API, which reports only presses of 16 ms and over. Long Animation Frames report frames that block the page, and a MutationObserver counts what each keystroke changes.

Grades: A is at most 16 ms, B at most 50 ms, and over that fails. The marks are A at normal speed and B at 4x slowdown, no frame blocking over 50 ms at normal speed, no lost keystrokes, and no change outside the active cell.

**Result: every mark is met.**

## CPU at 1x (normal speed)

Needed: A at the 95th percentile.

| Number                         | Presses  | p50    | p95     | Max     | Event Timing          | Grade      |
| ------------------------------ | -------- | ------ | ------- | ------- | --------------------- | ---------- |
| 1. Typing in an editor         | 300      | 2.7 ms | 3.6 ms  | 6.6 ms  | none of 16 ms or over | **A**      |
| 2. Starting an edit by typing  | 30       | 4.4 ms | 12.4 ms | 16.7 ms | p95 16 ms, max 16 ms  | **A**      |
| 3. Moving on with Tab or Enter | 30       | 5.1 ms | 14.6 ms | 15.6 ms | p95 0 ms, max 16 ms   | **A**      |
| 4. Saving the drafts           | 50 cells |        |         | 42.8 ms |                       | not graded |

- Frames blocking the page for over 50 ms: 0.
- A fast burst of typing and Tab over 20 cells lost 0 of them.
- While typing, 0 DOM changes fell outside the active cell and 900 inside it.

## CPU at 4x slowdown

Needed: B at the 95th percentile.

| Number                         | Presses  | p50     | p95     | Max      | Event Timing         | Grade      |
| ------------------------------ | -------- | ------- | ------- | -------- | -------------------- | ---------- |
| 1. Typing in an editor         | 300      | 14.4 ms | 19.0 ms | 25.3 ms  | p95 16 ms, max 24 ms | **B**      |
| 2. Starting an edit by typing  | 30       | 19.9 ms | 24.7 ms | 30.5 ms  | p95 24 ms, max 32 ms | **B**      |
| 3. Moving on with Tab or Enter | 30       | 28.4 ms | 36.2 ms | 38.1 ms  | p95 32 ms, max 32 ms | **B**      |
| 4. Saving the drafts           | 50 cells |         |         | 309.1 ms |                      | not graded |

- Frames blocking the page for over 50 ms: 0.
- A fast burst of typing and Tab over 20 cells lost 0 of them.
- While typing, 0 DOM changes fell outside the active cell and 900 inside it.
