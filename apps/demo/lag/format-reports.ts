import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

export default function formatReports(): void {
  const paths = [
    join("lag", "lag-report.md"),
    join("lag", "row-panel-lag-report.md"),
    join(process.env.TIMING_OUT ?? "lag", "orders-timing.md"),
  ].filter((path) => existsSync(path));
  if (paths.length === 0) {
    return;
  }
  execFileSync("bun", ["x", "prettier", "--write", ...paths], {
    stdio: "ignore",
  });
}
