import { writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  expect,
  test,
  type Browser,
  type CDPSession,
  type Page,
} from "@playwright/test";

const REPORT = join(process.cwd(), "lag", "row-panel-lag-report.md");
const EDIT_REPORT = join(process.cwd(), "lag", "row-panel-edit-lag-report.md");
const FOLLOWS = 30;
const OPENS = 10;
const FOLLOW_EXTRA_MS = 5;
const OPEN_MS = 50;
const FRAME_MS = 50;
const SETTLE_MS = 80;
const EDITS = 10;
const TYPED = "panel field typing";
const TYPING_MS = 16;

interface PanelLag {
  moves: number[];
  follows: number[];
  opens: number[];
  edits: number[];
  typing: number[];
  typingWork: number[];
  typingFrom: number | null;
  longFrames: number[];
  watching: boolean;
  watched: [number, number][];
}

interface LagWindow {
  __panel: PanelLag;
}

interface RunResult {
  rate: number;
  move: number;
  follow: number;
  open: number;
  longFrames: number[];
}

interface EditRunResult {
  rate: number;
  move: number;
  follow: number;
  edit: number;
  typing: number;
  typingWork: number;
  longFrames: number[];
}

// Runs in the page: a key press or a pointer press is timed to the frame after the panel shows the row it asked for.
function installCollector(): void {
  const state: PanelLag = {
    moves: [],
    follows: [],
    opens: [],
    edits: [],
    typing: [],
    typingWork: [],
    typingFrom: null,
    longFrames: [],
    watching: false,
    watched: [],
  };
  Object.assign(window, { __panel: state });
  const timeToFrame = (started: number, into: number[]) => {
    requestAnimationFrame(() => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        into.push(performance.now() - started);
      };
      channel.port2.postMessage(null);
    });
  };
  const whenTitled = (
    started: number,
    before: string | null,
    into: number[],
  ) => {
    const observer = new MutationObserver(() => {
      const label = document
        .querySelector("[data-part=row-panel]")
        ?.getAttribute("aria-label");
      if (label && label !== before) {
        observer.disconnect();
        timeToFrame(started, into);
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["aria-label"],
    });
  };
  const currentTitle = () =>
    document
      .querySelector("[data-part=row-panel]")
      ?.getAttribute("aria-label") ?? null;
  document.addEventListener(
    "keydown",
    (event) => {
      if (!state.watching || event.key !== "ArrowDown") {
        return;
      }
      const title = currentTitle();
      if (title === null) {
        timeToFrame(event.timeStamp, state.moves);
      } else {
        whenTitled(event.timeStamp, title, state.follows);
      }
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target as Element | null;
      if (state.watching && target?.closest("[data-row-open]")) {
        whenTitled(event.timeStamp, currentTitle(), state.opens);
      }
    },
    true,
  );
  document.addEventListener(
    "pointerdown",
    (event) => {
      const target = event.target as Element | null;
      if (!state.watching || !target?.closest('[data-row-panel="edit"]')) {
        return;
      }
      const started = event.timeStamp;
      const observer = new MutationObserver(() => {
        if (document.querySelector("[data-panel-editor]")) {
          observer.disconnect();
          timeToFrame(started, state.edits);
        }
      });
      observer.observe(document.body, { subtree: true, childList: true });
    },
    true,
  );
  document.addEventListener(
    "keydown",
    (event) => {
      const target = event.target as Element | null;
      if (
        state.watching &&
        event.key.length === 1 &&
        target?.matches("[data-panel-editor]")
      ) {
        timeToFrame(event.timeStamp, state.typing);
        state.typingFrom = event.timeStamp;
      }
    },
    true,
  );
  document.addEventListener("input", (event) => {
    const target = event.target as Element | null;
    if (
      !state.watching ||
      state.typingFrom === null ||
      !target?.matches("[data-panel-editor]")
    ) {
      return;
    }
    const started = state.typingFrom;
    state.typingFrom = null;
    // React renders a discrete input in a microtask queued earlier in this dispatch, so this one runs after it.
    queueMicrotask(() => state.typingWork.push(performance.now() - started));
  });
  // The browser delivers a frame's entry late, so a frame counts by when it started, not when it arrives.
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const inWatch = state.watched.some(
        ([from, to]) => entry.startTime >= from && entry.startTime < to,
      );
      if (inWatch) {
        state.longFrames.push(Math.round(entry.duration));
      }
    }
  }).observe({ type: "long-animation-frame" });
}

async function watch(page: Page, watching: boolean) {
  await page.evaluate((next) => {
    const state = (window as unknown as LagWindow).__panel;
    state.watching = next;
    if (next) {
      state.watched.push([performance.now(), Infinity]);
    } else {
      state.watched[state.watched.length - 1][1] = performance.now();
    }
  }, watching);
}

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1);
  return sorted[Math.max(at, 0)] ?? 0;
}

async function measureMoves(page: Page, field = "customer_name") {
  await page.locator(`[data-row="0"] [data-field="${field}"]`).click();
  for (let step = 0; step < FOLLOWS; step++) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(SETTLE_MS);
  }
  await page.keyboard.press("Control+Home");
  await page.locator('[data-row="0"] [data-row-open]').waitFor();
}

async function measureOpens(page: Page) {
  for (let row = 0; row < OPENS; row++) {
    await page.locator(`[data-row="${row}"] [data-row-open]`).click();
    await page.waitForTimeout(SETTLE_MS);
    await page.keyboard.press("F6");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(SETTLE_MS);
  }
}

async function measureFollows(page: Page, field = "customer_name") {
  await page.locator('[data-row="0"] [data-row-open]').click();
  await page.locator(`[data-row="0"] [data-field="${field}"]`).click();
  for (let step = 0; step < FOLLOWS; step++) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(SETTLE_MS);
  }
}

async function measureResize(page: Page) {
  await page.locator("[data-row-panel=expand]").click();
  await page.waitForTimeout(SETTLE_MS);
  await page.locator("[data-row-panel=collapse]").click();
  await page.waitForTimeout(SETTLE_MS);
  const box = await page.locator("[data-part=row-panel-handle]").boundingBox();
  if (!box) {
    throw new Error("the handle has no box");
  }
  const y = box.y + box.height / 2;
  await page.mouse.move(box.x + box.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(box.x - 200, y, { steps: 20 });
  await page.mouse.move(box.x + 100, y, { steps: 20 });
  await page.mouse.up();
  await page.waitForTimeout(SETTLE_MS);
}

async function run(page: Page, client: CDPSession, rate: number) {
  await page.addInitScript(installCollector);
  await page.goto("/orders");
  await page.locator("[data-status=loaded]").waitFor({ state: "attached" });
  await page.locator('[data-row="0"] [data-row-open]').waitFor();
  await client.send("Emulation.setCPUThrottlingRate", { rate });
  await watch(page, true);
  await measureMoves(page);
  await measureOpens(page);
  await measureFollows(page);
  await measureResize(page);
  await watch(page, false);
  const collected = await page.evaluate(
    () => (window as unknown as LagWindow).__panel,
  );
  const result: RunResult = {
    rate,
    move: percentile(collected.moves, 0.95),
    follow: percentile(collected.follows, 0.95),
    open: percentile(collected.opens, 0.95),
    longFrames: collected.longFrames,
  };
  expect(collected.follows.length, "every follow timed").toBe(FOLLOWS);
  expect(collected.opens.length, "every open timed").toBe(OPENS + 1);
  return result;
}

async function measureEdits(page: Page) {
  const edit = page.locator('[data-row-panel="edit"]');
  await edit.hover();
  await page.waitForTimeout(1000);
  for (let step = 0; step < EDITS; step++) {
    await edit.click();
    await page.locator("[data-panel-editor]").first().waitFor();
    await page.waitForTimeout(SETTLE_MS);
    await page.locator('[data-row-panel="cancel"]').click();
    await edit.waitFor();
    await page.waitForTimeout(SETTLE_MS);
  }
}

async function measureTyping(page: Page) {
  await page.locator('[data-row-panel="edit"]').click();
  await page.locator('[data-panel-editor="title"]').click();
  for (const letter of TYPED) {
    await page.keyboard.press(letter === " " ? "Space" : letter);
    await page.waitForTimeout(30);
  }
  await page.locator('[data-row-panel="save"]').click();
  await page.locator('[data-row-panel="edit"]').waitFor();
}

async function runEditing(
  page: Page,
  client: CDPSession,
  rate: number,
): Promise<EditRunResult> {
  await page.addInitScript(installCollector);
  await page.goto("/editing");
  await page.locator("[data-status=loaded]").waitFor({ state: "attached" });
  await page.locator('[data-row="0"] [data-row-open]').waitFor();
  await client.send("Emulation.setCPUThrottlingRate", { rate });
  await watch(page, true);
  await measureMoves(page, "owner");
  await watch(page, false);
  await page.locator('[data-row="0"] [data-row-open]').click();
  await page.locator("[data-part=row-panel]").waitFor();
  await page.waitForTimeout(SETTLE_MS);
  await watch(page, true);
  await measureFollows(page, "owner");
  await measureEdits(page);
  await measureTyping(page);
  await watch(page, false);
  const collected = await page.evaluate(
    () => (window as unknown as LagWindow).__panel,
  );
  expect(collected.follows.length, "every follow timed").toBe(FOLLOWS);
  expect(collected.edits.length, "every Edit timed").toBe(EDITS + 1);
  expect(collected.typing.length, "every letter timed").toBe(TYPED.length);
  return {
    rate,
    move: percentile(collected.moves, 0.95),
    follow: percentile(collected.follows, 0.95),
    edit: percentile(collected.edits, 0.95),
    typing: percentile(collected.typing, 0.95),
    typingWork: percentile(collected.typingWork, 0.95),
    longFrames: collected.longFrames,
  };
}

function isEditMet(result: EditRunResult): boolean {
  return (
    result.follow - result.move <= FOLLOW_EXTRA_MS &&
    result.edit <= OPEN_MS &&
    result.typingWork <= TYPING_MS &&
    result.longFrames.every((frame) => frame <= FRAME_MS)
  );
}

function renderEditRun(result: EditRunResult): string[] {
  const graded = result.rate === 1;
  const mark = (text: string) => (graded ? text : "reported, not graded");
  const worst = Math.max(0, ...result.longFrames);
  return [
    `## CPU at ${result.rate}x${graded ? " (normal speed)" : " slowdown"}`,
    "",
    "| Measure | p95 | Mark |",
    "| --- | --- | --- |",
    `| Moving without a panel: Down to the next frame (${FOLLOWS} presses) | ${ms(result.move)} | the grid's own cost |`,
    `| Following with \`EditableRowPanel\` mounted, not editing (${FOLLOWS} presses) | ${ms(result.follow)} | ${mark(`at most ${FOLLOW_EXTRA_MS} ms over moving`)} |`,
    `| Edit to the editors shown, the chunk loaded (${EDITS + 1} presses) | ${ms(result.edit)} | ${mark(`at most ${OPEN_MS} ms`)} |`,
    `| Typing in a panel field: the key's work, to React's render done (${TYPED.length} letters) | ${ms(result.typingWork)} | ${mark(`at most ${TYPING_MS} ms, one frame`)} |`,
    `| Typing in a panel field: to the next frame, which waits for the display (${TYPED.length} letters) | ${ms(result.typing)} | reported, not graded |`,
    "",
    `- Frames blocking the page for over ${FRAME_MS} ms while following, editing and typing: ${result.longFrames.filter((frame) => frame > FRAME_MS).length}${worst > 0 ? `, the longest ${worst} ms` : ""}${graded ? " (mark: none)" : ""}.`,
    "",
  ];
}

function ms(value: number): string {
  return `${value.toFixed(1)} ms`;
}

function isMet(result: RunResult): boolean {
  return (
    result.follow - result.move <= FOLLOW_EXTRA_MS &&
    result.open <= OPEN_MS &&
    result.longFrames.every((frame) => frame <= FRAME_MS)
  );
}

function renderRun(result: RunResult): string[] {
  const graded = result.rate === 1;
  const mark = (text: string) => (graded ? text : "reported, not graded");
  const worst = Math.max(0, ...result.longFrames);
  return [
    `## CPU at ${result.rate}x${graded ? " (normal speed)" : " slowdown"}`,
    "",
    "| Measure | p95 | Mark |",
    "| --- | --- | --- |",
    `| Moving without a panel: Down to the next frame (${FOLLOWS} presses) | ${ms(result.move)} | the grid's own cost |`,
    `| Following: Down to the panel showing the row (${FOLLOWS} presses) | ${ms(result.follow)} | ${mark(`at most ${FOLLOW_EXTRA_MS} ms over moving`)} |`,
    `| Opening: a row's title to the panel showing it (${OPENS + 1} clicks) | ${ms(result.open)} | ${mark(`at most ${OPEN_MS} ms`)} |`,
    "",
    `- Frames blocking the page for over ${FRAME_MS} ms while opening, following, expanding and resizing: ${result.longFrames.filter((frame) => frame > FRAME_MS).length}${worst > 0 ? `, the longest ${worst} ms` : ""}${graded ? " (mark: none)" : ""}.`,
    "",
  ];
}

async function measureEach<T>(
  browser: Browser,
  measure: (page: Page, client: CDPSession, rate: number) => Promise<T>,
): Promise<T[]> {
  const results: T[] = [];
  for (const rate of [1, 4]) {
    const context = await browser.newContext({
      viewport: { width: 1500, height: 900 },
    });
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    results.push(await measure(page, client, rate));
    await context.close();
  }
  return results;
}

function writeReport(
  path: string,
  title: string,
  measured: string,
  met: boolean,
  sections: string[],
) {
  const report = [
    `# ${title}`,
    "",
    "Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.",
    "",
    measured,
    "",
    `**Result: ${met ? "every mark is met" : "a mark is missed"}.**`,
    "",
    ...sections,
  ].join("\n");
  writeFileSync(path, `${report}\n`);
  console.log(report);
}

test("the row panel stays within the lag marks", async ({ browser }) => {
  test.setTimeout(300_000);
  const results = await measureEach(browser, run);
  const [normal] = results;
  writeReport(
    REPORT,
    "Row panel lag report",
    `Measured on the production build of the demo's \`/orders\` page in Chromium ${browser.version()}. Each press is timed from the key or pointer press to the frame after the panel shows the row it asked for; Long Animation Frames report frames that block the page. The marks hold at normal speed; at 4x slowdown the orders grid's own move is several times the panel's cost, so those figures are reported, not graded.`,
    isMet(normal),
    results.flatMap(renderRun),
  );
  expect(isMet(normal), "marks at normal speed").toBe(true);
});

test("editing one row in the panel stays within the lag marks", async ({
  browser,
}) => {
  test.setTimeout(300_000);
  const results = await measureEach(browser, runEditing);
  const [normal] = results;
  writeReport(
    EDIT_REPORT,
    "Row panel editing lag report",
    `Measured on the production build of the demo's \`/editing\` page, a memory grid with \`EditableRowPanel\`, in Chromium ${browser.version()}, with the panel opened before following is timed, since the orders report grades opening. Each press is timed from the key or pointer press to the frame after the panel shows what it asked for; Long Animation Frames report frames that block the page. The marks hold at normal speed; figures at 4x slowdown are reported, not graded.`,
    isEditMet(normal),
    results.flatMap(renderEditRun),
  );
  expect(isEditMet(normal), "editing marks at normal speed").toBe(true);
});
