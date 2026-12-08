# Row panel editing lag report

Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.

Measured on the production build of the demo's `/editing` page, a memory grid with `EditableRowPanel`, in Chromium 159.0.8154.6, with the panel opened before following is timed, since the orders report grades opening. Each press is timed from the key or pointer press to the frame after the panel shows what it asked for; Long Animation Frames report frames that block the page. The marks hold at normal speed; figures at 4x slowdown are reported, not graded.

**Result: every mark is met.**

## CPU at 1x (normal speed)

| Measure                                                                              | p95     | Mark                     |
| ------------------------------------------------------------------------------------ | ------- | ------------------------ |
| Moving without a panel: Down to the next frame (30 presses)                          | 39.3 ms | the grid's own cost      |
| Following with `EditableRowPanel` mounted, not editing (30 presses)                  | 44.2 ms | at most 5 ms over moving |
| Edit to the editors shown, the chunk loaded (11 presses)                             | 37.7 ms | at most 50 ms            |
| Typing in a panel field: the key's work, to React's render done (18 letters)         | 3.6 ms  | at most 16 ms, one frame |
| Typing in a panel field: to the next frame, which waits for the display (18 letters) | 24.8 ms | reported, not graded     |

- Frames blocking the page for over 50 ms while following, editing and typing: 0 (mark: none).

## CPU at 4x slowdown

| Measure                                                                              | p95      | Mark                 |
| ------------------------------------------------------------------------------------ | -------- | -------------------- |
| Moving without a panel: Down to the next frame (30 presses)                          | 132.8 ms | the grid's own cost  |
| Following with `EditableRowPanel` mounted, not editing (30 presses)                  | 311.4 ms | reported, not graded |
| Edit to the editors shown, the chunk loaded (11 presses)                             | 171.5 ms | reported, not graded |
| Typing in a panel field: the key's work, to React's render done (18 letters)         | 18.3 ms  | reported, not graded |
| Typing in a panel field: to the next frame, which waits for the display (18 letters) | 44.8 ms  | reported, not graded |

- Frames blocking the page for over 50 ms while following, editing and typing: 60, the longest 455 ms.
