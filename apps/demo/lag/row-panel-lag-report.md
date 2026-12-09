# Row panel lag report

Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.

Measured on the production build of the demo's `/orders` page in Chromium 159.0.8154.6. Each press is timed from the key or pointer press to the frame after the panel shows the row it asked for; Long Animation Frames report frames that block the page. The marks hold at normal speed; at 4x slowdown the orders grid's own move is several times the panel's cost, so those figures are reported, not graded.

**Result: every mark is met.**

## CPU at 1x (normal speed)

| Measure                                                     | p95     | Mark                     |
| ----------------------------------------------------------- | ------- | ------------------------ |
| Moving without a panel: Down to the next frame (30 presses) | 35.0 ms | the grid's own cost      |
| Following: Down to the panel showing the row (30 presses)   | 34.5 ms | at most 5 ms over moving |
| Opening: a row's title to the panel showing it (11 clicks)  | 43.3 ms | at most 50 ms            |

- Frames blocking the page for over 50 ms while opening, following, expanding and resizing: 0 (mark: none).

## CPU at 4x slowdown

| Measure                                                     | p95      | Mark                 |
| ----------------------------------------------------------- | -------- | -------------------- |
| Moving without a panel: Down to the next frame (30 presses) | 316.7 ms | the grid's own cost  |
| Following: Down to the panel showing the row (30 presses)   | 323.9 ms | reported, not graded |
| Opening: a row's title to the panel showing it (11 clicks)  | 253.1 ms | reported, not graded |

- Frames blocking the page for over 50 ms while opening, following, expanding and resizing: 100, the longest 234 ms.
