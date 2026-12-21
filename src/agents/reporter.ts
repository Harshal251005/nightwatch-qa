import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { NightShiftLogger } from "../core/logger.js";
import type { CheckpointState, TestExecutionRecord } from "../core/types.js";

export class ReporterAgent {
  private readonly reportPath: string;
  private readonly logger: NightShiftLogger;

  constructor(
    logger: NightShiftLogger,
    reportPath = path.resolve(process.cwd(), "runs", "morning-report.md")
  ) {
    this.logger = logger;
    this.reportPath = reportPath;
    mkdirSync(path.dirname(this.reportPath), { recursive: true });
  }

  generate(state: CheckpointState, sonarStatus: "OK" | "WARN" | "ERROR" = "OK"): string {
    const startedMs = Date.parse(state.startedAt);
    const updatedMs = Date.parse(state.updatedAt);
    const durationSec = Math.max(0, Math.round((updatedMs - startedMs) / 1000));
    const durationFormatted = this.formatDuration(durationSec);
    const records = Object.values(state.results).sort((a, b) => a.id.localeCompare(b.id));

    const passedCount = records.filter((r) => r.gateStatus === "PASSED").length;
    const failedCount = records.filter((r) => r.gateStatus === "FAILED_ROLLBACK").length;
    const avgStability =
      records.length > 0
        ? Math.round(records.reduce((acc, r) => acc + r.stabilityRate, 0) / records.length)
        : 0;

    const rows = records.map((r) => this.formatRow(r)).join("\n");
    const manualReviewItems = records
      .filter((r) => r.gateStatus !== "PASSED")
      .map((r) => `- **${r.id}** (\`${r.file}\`): ${r.rootCause} [${r.gateStatus}]`);

    const reviewSection =
      manualReviewItems.length > 0
        ? manualReviewItems.join("\n")
        : "- None — all queued flaky tests passed 5x stability verification and TypeScript/lint gates.";

    const md = `# NightWatch QA — Morning Shift Report

Generated: \`${new Date().toISOString()}\`

## Run Summary

| Metric | Value |
| --- | --- |
| Run ID | \`${state.runId}\` |
| Git Branch | \`${state.branch}\` |
| Start Timestamp (ISO) | \`${state.startedAt}\` |
| End Timestamp (ISO) | \`${state.updatedAt}\` |
| Run Duration | ${durationFormatted} (${durationSec}s) |
| Total Cycles | ${state.cycle} |
| Total Checkpoints Saved | ${state.totalCheckpoints} |
| Resume Count | ${state.resumeCount} |
| Tests Passed / Total | ${passedCount} / ${records.length} |
| Rollbacks Triggered | ${failedCount} |
| Average Stability Rate | ${avgStability}% |

## SonarQube Quality Gate

- **Status:** \`${sonarStatus}\`
- **Project Key:** \`nightwatch-qa\`
- **Target:** 0 bugs / 0 vulnerabilities

## Needs Human Review

${reviewSection}

## Test Remediation Table

| ID | Root Cause | Fix Applied | Stability Rate | Gate Status |
| --- | --- | --- | --- | --- |
${rows || "| - | No tests processed yet | - | - | PENDING |"}

## Copy-Pasteable PR Summary

\`\`\`markdown
## NightWatch QA: Autonomous Flaky Test Remediation

- **Branch:** \`${state.branch}\`
- **Tests Stabilized:** ${passedCount}/${records.length} (${avgStability}% avg stability across 5x verification runs)
- **Checkpoints Saved:** ${state.totalCheckpoints} (Resumed ${state.resumeCount} time(s))
- **SonarQube Quality Gate:** ${sonarStatus}

### Key Fixes
${records.map((r) => `- \`${r.id}\`: ${r.fixApplied} (${r.stabilityRate}%)`).join("\n")}
\`\`\`
`;

    writeFileSync(this.reportPath, md, "utf8");
    this.logger.log("REPORT_GENERATED", `Updated ${this.reportPath}`);
    return this.reportPath;
  }

  private formatRow(record: TestExecutionRecord): string {
    const safeCause = record.rootCause.replaceAll("|", "\\|");
    const safeFix = record.fixApplied.replaceAll("|", "\\|");
    return `| ${record.id} | ${safeCause} | ${safeFix} | ${record.stabilityRate}% (${record.passedRuns}/${record.totalRuns}) | ${record.gateStatus} |`;
  }

  private formatDuration(totalSeconds: number): string {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return `${hours}h ${minutes}m ${seconds}s`;
  }
}
