import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test, type CDPSession, type Page } from "@playwright/test";

const REPORT = join(process.cwd(), "lag", "lag-report.md");
const ROWS = 15;
const WORD = "Lag check ";
const BURST_ROWS = 10;
const BURST_TEXT = "The quick brown fox 0123456789";
const GRADE_A_MS = 16;
const GRADE_B_MS = 50;
const SETTLE_MS = 60;

type Phase = "idle" | "start" | "typing" | "move";

interface Sample {
  phase: Phase;
  paint: number;
  event: number;
}

interface Collected {
  samples: Sample[];
  longFrames: number[];
  strayMutations: number;
  cellMutations: number;
}

interface Stats {
  count: number;
  p50: number;
  p95: number;
  max: number;
  eventP95: number;
  eventMax: number;
}

interface RunResult {
  rate: number;
  phases: Record<Exclude<Phase, "idle">, Stats>;
  longFrames: number[];
  strayMutations: number;
  cellMutations: number;
  burstLost: number;
  burstCells: number;
  saveMs: number;
  saveCells: number;
}

// Runs in the page, where a key press is timed to the frame after it twice: by the Event Timing API, which reports only presses of 16 ms and over in steps of 8 ms, and by a frame callback, which times every press to the millisecond.
function installCollector(): void {
  const state = {
    phase: "idle" as Phase,
    watching: false,
    samples: [] as Sample[],
    longFrames: [] as number[],
    strayMutations: 0,
    cellMutations: 0,
  };
  Object.assign(window, { __lag: state });
  const byStart = new Map<number, Sample>();
  document.addEventListener(
    "keydown",
    (event) => {
      if (state.phase === "idle") {
        return;
      }
      const sample: Sample = { phase: state.phase, paint: 0, event: 0 };
      const started = event.timeStamp;
      state.samples.push(sample);
      byStart.set(Math.round(started), sample);
      requestAnimationFrame(() => {
        const channel = new MessageChannel();
        channel.port1.onmessage = () => {
          sample.paint = performance.now() - started;
        };
        channel.port2.postMessage(null);
      });
    },
    true,
  );
  new PerformanceObserver((list) => {
    for (const entry of list.getEntries()) {
      const sample = byStart.get(Math.round(entry.startTime));
      if (sample && entry.name.startsWith("key")) {
        sample.event = Math.max(sample.event, entry.duration);
      }
    }
  }).observe({
    type: "event",
    durationThreshold: 16,
    buffered: true,
  } as PerformanceObserverInit);
  new PerformanceObserver((list) => {
    if (state.phase === "idle") {
      return;
    }
    for (const entry of list.getEntries()) {
      state.longFrames.push(Math.round(entry.duration));
    }
  }).observe({ type: "long-animation-frame" });
  new MutationObserver((records) => {
    if (!state.watching) {
      return;
    }
    for (const record of records) {
      const target =
        record.target instanceof Element
          ? record.target
          : record.target.parentElement;
      if (target?.closest("[data-editing]")) {
        state.cellMutations += 1;
      } else {
        state.strayMutations += 1;
      }
    }
  }).observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
}

interface LagWindow {
  __lag: Collected & { phase: Phase; watching: boolean };
}

async function setPhase(page: Page, phase: Phase, watching = false) {
  await page.evaluate(
    ([next, watch]) => {
      const lag = (window as unknown as LagWindow).__lag;
      lag.phase = next as Phase;
      lag.watching = watch as boolean;
    },
    [phase, watching] as const,
  );
}

async function press(page: Page, phase: Phase, key: string, watch = false) {
  await setPhase(page, phase, watch);
  await page.keyboard.press(key);
  await page.waitForTimeout(SETTLE_MS);
  await setPhase(page, "idle");
}

function cell(page: Page, row: number, field: string) {
  return page.locator(`[data-row="${row}"] [data-field="${field}"]`);
}

function percentile(values: number[], share: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  const at = Math.min(sorted.length - 1, Math.ceil(sorted.length * share) - 1);
  return sorted[Math.max(at, 0)] ?? 0;
}

function summarize(samples: Sample[], phase: Phase): Stats {
  const own = samples.filter((sample) => sample.phase === phase);
  const paints = own.map((sample) => sample.paint);
  const events = own.map((sample) => sample.event);
  return {
    count: own.length,
    p50: percentile(paints, 0.5),
    p95: percentile(paints, 0.95),
    max: Math.max(0, ...paints),
    eventP95: percentile(events, 0.95),
    eventMax: Math.max(0, ...events),
  };
}

async function open(page: Page) {
  await page.addInitScript(installCollector);
  await page.goto("/editing?edit=1");
  await page.locator("[data-part=edit-bar]").waitFor();
  await cell(page, 0, "title").waitFor();
}

async function measureKeys(page: Page) {
  for (let row = 0; row < ROWS; row++) {
    await cell(page, row, "title").click();
    for (const field of ["title", "note"]) {
      await press(page, "start", "x");
      for (const letter of WORD) {
        await press(page, "typing", letter === " " ? "Space" : letter, true);
      }
      await press(page, "move", field === "title" ? "Tab" : "Enter");
    }
  }
}

async function measureBurst(page: Page): Promise<number> {
  await cell(page, ROWS, "title").click();
  for (let row = 0; row < BURST_ROWS; row++) {
    await page.keyboard.type(`${BURST_TEXT} ${row}`, { delay: 0 });
    await page.keyboard.press("Tab");
    await page.keyboard.type(`${BURST_TEXT} note ${row}`, { delay: 0 });
    await page.keyboard.press("Tab");
  }
  let lost = 0;
  for (let row = 0; row < BURST_ROWS; row++) {
    const title = await cell(page, ROWS + row, "title").innerText();
    const note = await cell(page, ROWS + row, "note").innerText();
    lost += Number(title !== `${BURST_TEXT} ${row}`);
    lost += Number(note !== `${BURST_TEXT} note ${row}`);
  }
  return lost;
}

async function measureSave(page: Page): Promise<[number, number]> {
  const cells = Number(
    await page.locator("[data-edit-changes]").getAttribute("data-edit-changes"),
  );
  const elapsed = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const save = document.querySelector<HTMLElement>("[data-edit-save]");
        const started = performance.now();
        new MutationObserver((_records, observer) => {
          const saved =
            !document.querySelector("[data-part=edit-bar]") &&
            !document.querySelector("[data-edit]");
          if (saved) {
            observer.disconnect();
            requestAnimationFrame(() => resolve(performance.now() - started));
          }
        }).observe(document.body, { subtree: true, childList: true });
        save?.click();
      }),
  );
  return [elapsed, cells];
}

async function run(page: Page, client: CDPSession, rate: number) {
  await client.send("Emulation.setCPUThrottlingRate", { rate: 1 });
  await open(page);
  await client.send("Emulation.setCPUThrottlingRate", { rate });
  await measureKeys(page);
  const burstLost = await measureBurst(page);
  const collected = await page.evaluate(() => {
    const lag = (window as unknown as LagWindow).__lag;
    return {
      samples: lag.samples,
      longFrames: lag.longFrames,
      strayMutations: lag.strayMutations,
      cellMutations: lag.cellMutations,
    };
  });
  const [saveMs, saveCells] = await measureSave(page);
  const result: RunResult = {
    rate,
    phases: {
      typing: summarize(collected.samples, "typing"),
      start: summarize(collected.samples, "start"),
      move: summarize(collected.samples, "move"),
    },
    longFrames: collected.longFrames,
    strayMutations: collected.strayMutations,
    cellMutations: collected.cellMutations,
    burstLost,
    burstCells: BURST_ROWS * 2,
    saveMs,
    saveCells,
  };
  return result;
}

function grade(ms: number): string {
  if (ms <= GRADE_A_MS) {
    return "A";
  }
  return ms <= GRADE_B_MS ? "B" : "fail";
}

function ms(value: number): string {
  return `${value.toFixed(1)} ms`;
}

const LABELS: Record<Exclude<Phase, "idle">, string> = {
  typing: "1. Typing in an editor",
  start: "2. Starting an edit by typing",
  move: "3. Moving on with Tab or Enter",
};

function eventNote(stats: Stats): string {
  return stats.eventMax === 0
    ? "none of 16 ms or over"
    : `p95 ${stats.eventP95} ms, max ${stats.eventMax} ms`;
}

function renderRun(result: RunResult, needed: string): string[] {
  const rows = (Object.keys(LABELS) as (keyof typeof LABELS)[]).map((phase) => {
    const stats = result.phases[phase];
    return `| ${LABELS[phase]} | ${stats.count} | ${ms(stats.p50)} | ${ms(stats.p95)} | ${ms(stats.max)} | ${eventNote(stats)} | **${grade(stats.p95)}** |`;
  });
  const worst = Math.max(0, ...result.longFrames);
  return [
    `## CPU at ${result.rate}x${result.rate === 1 ? " (normal speed)" : " slowdown"}`,
    "",
    `Needed: ${needed} at the 95th percentile.`,
    "",
    "| Number | Presses | p50 | p95 | Max | Event Timing | Grade |",
    "| --- | --- | --- | --- | --- | --- | --- |",
    ...rows,
    `| 4. Saving the drafts | ${result.saveCells} cells | | | ${ms(result.saveMs)} | | not graded |`,
    "",
    `- Frames blocking the page for over 50 ms: ${result.longFrames.length}${worst > 0 ? `, the longest ${worst} ms` : ""}.`,
    `- A fast burst of typing and Tab over ${result.burstCells} cells lost ${result.burstLost} of them.`,
    `- While typing, ${result.strayMutations} DOM changes fell outside the active cell and ${result.cellMutations} inside it.`,
    "",
  ];
}

function isMet(result: RunResult, limit: number): boolean {
  const phases = Object.values(result.phases);
  return (
    phases.every((stats) => stats.count > 0 && stats.p95 <= limit) &&
    result.burstLost === 0 &&
    result.strayMutations === 0
  );
}

function render(normal: RunResult, slowed: RunResult, version: string) {
  const met =
    isMet(normal, GRADE_A_MS) &&
    isMet(slowed, GRADE_B_MS) &&
    normal.longFrames.length === 0;
  return [
    "# Editing lag report",
    "",
    "Written by `bun run --filter demo lag`, which needs `bun run build` first. Do not edit by hand.",
    "",
    `Measured on the production build of the demo's \`/editing\` page in ${version}, typing and tabbing across ${ROWS} rows. Each key press is timed from the press to the frame after it, by a frame callback (p50, p95 and max) and by the Event Timing API, which reports only presses of 16 ms and over. Long Animation Frames report frames that block the page, and a MutationObserver counts what each keystroke changes.`,
    "",
    `Grades: A is at most ${GRADE_A_MS} ms, B at most ${GRADE_B_MS} ms, and over that fails. The marks are A at normal speed and B at 4x slowdown, no frame blocking over 50 ms at normal speed, no lost keystrokes, and no change outside the active cell.`,
    "",
    `**Result: ${met ? "every mark is met" : "a mark is missed"}.**`,
    "",
    ...renderRun(normal, "A"),
    ...renderRun(slowed, "B"),
  ].join("\n");
}

test("editing stays within the lag marks", async ({ browser }) => {
  test.setTimeout(600_000);
  const results: RunResult[] = [];
  for (const rate of [1, 4]) {
    const context = await browser.newContext({
      viewport: { width: 1500, height: 900 },
    });
    const page = await context.newPage();
    const client = await context.newCDPSession(page);
    results.push(await run(page, client, rate));
    await context.close();
  }
  const [normal, slowed] = results;
  const report = render(normal, slowed, `Chromium ${browser.version()}`);
  writeFileSync(
    REPORT,
    `${report}
`,
  );
  console.log(report);
  expect(isMet(normal, GRADE_A_MS), "A at normal speed").toBe(true);
  expect(isMet(slowed, GRADE_B_MS), "B at 4x slowdown").toBe(true);
  expect(normal.longFrames, "frames over 50 ms at normal speed").toEqual([]);
});
