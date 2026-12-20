import { readdirSync } from "node:fs";
import path from "node:path";
import { FixerAgent } from "./agents/fixer.js";
import { GatekeeperAgent } from "./agents/gatekeeper.js";
import { ReporterAgent } from "./agents/reporter.js";
import { TriageAgent } from "./agents/triage.js";
import { CheckpointManager } from "./core/checkpoint.js";
import { NightShiftLogger } from "./core/logger.js";
import type { CheckpointState, TestItem } from "./core/types.js";

export interface RunnerConfig {
  durationMs: number;
  cooldownMs: number;
  verifyRuns: number;
  maxCycles?: number;
  runLint: boolean;
  runSonar: boolean;
}

export function discoverSampleTests(testsDir = path.resolve(process.cwd(), "sample-app", "tests")): TestItem[] {
  const entries = readdirSync(testsDir)
    .filter((name) => name.endsWith(".test.ts"))
    .sort((a, b) => a.localeCompare(b));

  return entries.map((filename) => {
    const match = /^(nw-\d+)/i.exec(filename);
    const id = match ? match[1].toUpperCase() : filename.replace(/\.test\.ts$/, "").toUpperCase();
    return {
      id,
      file: path.join("sample-app", "tests", filename).replaceAll("\\", "/"),
      title: filename
    };
  });
}

export class OvernightRunner {
  private readonly logger: NightShiftLogger;
  private readonly checkpoints: CheckpointManager;
  private readonly triage: TriageAgent;
  private readonly fixer: FixerAgent;
  private readonly gatekeeper: GatekeeperAgent;
  private readonly reporter: ReporterAgent;
  private stopRequested = false;

  constructor(
    logger: NightShiftLogger,
    checkpoints: CheckpointManager,
    triage: TriageAgent,
    fixer: FixerAgent,
    gatekeeper: GatekeeperAgent,
    reporter: ReporterAgent
  ) {
    this.logger = logger;
    this.checkpoints = checkpoints;
    this.triage = triage;
    this.fixer = fixer;
    this.gatekeeper = gatekeeper;
    this.reporter = reporter;
  }

  requestStop(): void {
    this.stopRequested = true;
  }

  isStopRequested(): boolean {
    return this.stopRequested;
  }

  async run(initialState: CheckpointState, config: RunnerConfig): Promise<CheckpointState> {
    let state = initialState;
    const queue = discoverSampleTests();
    const deadlineMs = Date.now() + config.durationMs;

    while (!this.stopRequested) {
      this.logger.log("CYCLE_START", `Starting cycle ${state.cycle} (${queue.length} tests queued)`);

      for (const item of queue) {
        if (this.stopRequested) {
          break;
        }

        if (state.completedTestIds.includes(item.id)) {
          continue;
        }

        // Atomic checkpoint BEFORE processing test item
        state = this.checkpoints.writeAtomic({
          ...state,
          currentTestId: item.id
        });
        this.logger.log("CHECKPOINT_SAVED", `Pre-item checkpoint saved for ${item.id}`, {
          cycle: state.cycle,
          totalCheckpoints: state.totalCheckpoints
        });

        try {
          const triageResult = await this.triage.run(item);
          const fixResult = await this.fixer.applyFix(triageResult);
          const gateResult = await this.gatekeeper.verify(triageResult, fixResult, {
            verifyRuns: config.verifyRuns,
            runLint: config.runLint,
            runSonar: config.runSonar
          });

          const prev = state.results[item.id];
          const nextResults = {
            ...state.results,
            [item.id]: {
              id: item.id,
              file: item.file,
              category: triageResult.category,
              rootCause: triageResult.rootCause,
              fixApplied:
                fixResult.applied || !prev ? fixResult.fixSummary : prev.fixApplied,
              stabilityRate: gateResult.stabilityRate,
              passedRuns: gateResult.passedRuns,
              totalRuns: gateResult.totalRuns,
              gateStatus: gateResult.gateStatus,
              cyclesVerified: (prev?.cyclesVerified ?? 0) + 1,
              lastUpdatedAt: new Date().toISOString()
            }
          };

          state = {
            ...state,
            completedTestIds: [...state.completedTestIds, item.id],
            currentTestId: null,
            results: nextResults
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          this.logger.log("ERROR", `Unhandled error processing ${item.id}: ${message}`);
          state = {
            ...state,
            completedTestIds: [...state.completedTestIds, item.id],
            currentTestId: null
          };
        }

        // Atomic checkpoint AFTER processing test item
        state = this.checkpoints.writeAtomic(state);
        this.logger.log("CHECKPOINT_SAVED", `Post-item checkpoint saved for ${item.id}`, {
          completed: state.completedTestIds.length,
          total: queue.length,
          totalCheckpoints: state.totalCheckpoints
        });
      }

      this.reporter.generate(state, "OK");
      this.logger.log("CYCLE_END", `Completed cycle ${state.cycle}`, {
        completed: state.completedTestIds.length,
        totalCheckpoints: state.totalCheckpoints
      });

      if (this.stopRequested) {
        break;
      }

      if (config.maxCycles !== undefined && state.cycle >= config.maxCycles) {
        break;
      }

      if (Date.now() >= deadlineMs) {
        break;
      }

      // Prepare next cycle and sleep for cooldown interval
      state = this.checkpoints.writeAtomic({
        ...state,
        cycle: state.cycle + 1,
        completedTestIds: [],
        currentTestId: null
      });

      const remainingMs = deadlineMs - Date.now();
      const sleepMs = Math.min(config.cooldownMs, Math.max(0, remainingMs));
      if (sleepMs > 0) {
        await this.interruptibleSleep(sleepMs);
      }
    }

    return state;
  }

  private async interruptibleSleep(ms: number): Promise<void> {
    const stepMs = 500;
    let elapsed = 0;
    while (elapsed < ms && !this.stopRequested) {
      const chunk = Math.min(stepMs, ms - elapsed);
      await new Promise((resolve) => setTimeout(resolve, chunk));
      elapsed += chunk;
    }
  }
}
