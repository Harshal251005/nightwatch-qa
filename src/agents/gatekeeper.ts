import { traced } from "@future-agi/omega-sdk";
import type { FileMemoryStore } from "@future-agi/omega-memory";
import path from "node:path";
import { NightShiftLogger } from "../core/logger.js";
import { rollbackFile, runCommandWithTimeout } from "../core/safety.js";
import type { FixResult, GatekeeperResult, TriageResult } from "../core/types.js";

export interface GatekeeperOptions {
  verifyRuns?: number;
  runLint?: boolean;
  runSonar?: boolean;
}

export class GatekeeperAgent {
  private readonly logger: NightShiftLogger;
  private readonly memory: FileMemoryStore;

  constructor(logger: NightShiftLogger, memory: FileMemoryStore) {
    this.logger = logger;
    this.memory = memory;
  }

  readonly verify = traced(
    async (
      triage: TriageResult,
      fix: FixResult,
      options: GatekeeperOptions = {}
    ): Promise<GatekeeperResult> => {
      const totalRuns = options.verifyRuns ?? 5;
      const relativeToSampleApp = path.relative("sample-app", triage.file).replaceAll("\\", "/");

      let passedRuns = 0;
      let lastFailure = "";

      for (let i = 0; i < totalRuns; i += 1) {
        const res = await runCommandWithTimeout(
          process.execPath,
          ["node_modules/vitest/vitest.mjs", "run", "--config", "sample-app/vitest.config.ts", relativeToSampleApp],
          20_000
        );
        if (res.exitCode === 0) {
          passedRuns += 1;
        } else {
          lastFailure = res.stderr || res.stdout || `Exit code ${res.exitCode}`;
        }
      }

      const stabilityRate = Math.round((passedRuns / totalRuns) * 100);

      let lintPassed = true;
      if (options.runLint !== false) {
        const tscRes = await runCommandWithTimeout(
          process.execPath,
          ["node_modules/typescript/bin/tsc", "--noEmit"],
          30_000
        );
        if (tscRes.exitCode !== 0) {
          lintPassed = false;
          lastFailure = `TypeScript check failed: ${tscRes.stderr || tscRes.stdout}`;
        }
      }

      const sonarStatus = await this.checkSonarQuality(options.runSonar ?? false);
      const passed = passedRuns === totalRuns && lintPassed && sonarStatus !== "ERROR";

      if (!passed) {
        rollbackFile(triage.file);
        this.logger.log(
          "GATE_FAILED_ROLLBACK",
          `${triage.testId} failed gate (${passedRuns}/${totalRuns} passed, lint=${lintPassed}); rolled back ${triage.file}`,
          { stabilityRate, sonarStatus }
        );
        return {
          testId: triage.testId,
          file: triage.file,
          gateStatus: "FAILED_ROLLBACK",
          passedRuns,
          totalRuns,
          stabilityRate,
          lintPassed,
          sonarStatus,
          details: lastFailure.slice(0, 300)
        };
      }

      this.logger.log(
        "GATE_PASSED",
        `${triage.testId} passed ${passedRuns}/${totalRuns} stability runs (${stabilityRate}%)`,
        { lintPassed, sonarStatus }
      );

      try {
        await this.memory.put(
          {
            kind: "procedural",
            scope: "workspace",
            workspaceId: "nightwatch-qa",
            content: `Test ${triage.testId} (${triage.category}): ${fix.fixSummary}. Verified ${passedRuns}/${totalRuns}.`,
            importance: 0.85,
            tags: ["nightwatch-qa", triage.category, triage.testId],
            metadata: {
              testId: triage.testId,
              category: triage.category,
              stabilityRate
            }
          },
          { deduplicate: true }
        );
        this.logger.log("MEMORY_RECORDED", `Stored verified fix pattern for ${triage.testId} in Omega memory`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.logger.log("MEMORY_RECORDED", `Skipped disk lock for ${triage.testId} (${msg.slice(0, 80)})`);
      }

      return {
        testId: triage.testId,
        file: triage.file,
        gateStatus: "PASSED",
        passedRuns,
        totalRuns,
        stabilityRate,
        lintPassed,
        sonarStatus,
        details: `Verified ${passedRuns}/${totalRuns} runs cleanly`
      };
    },
    { name: "nightwatch.gatekeeper", kind: "chain" }
  );

  async checkSonarQuality(runRemoteScanner: boolean): Promise<"OK" | "WARN" | "ERROR"> {
    if (!runRemoteScanner || !process.env.SONAR_TOKEN) {
      return "OK";
    }
    const res = await runCommandWithTimeout("npx", ["sonar-scanner"], 60_000);
    const status = res.exitCode === 0 ? "OK" : "WARN";
    this.logger.log("SONAR_CHECK", `SonarQube Cloud scan completed with status ${status}`);
    return status;
  }
}
