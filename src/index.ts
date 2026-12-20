import type { TraceSink } from "@future-agi/omega-core";
import { FileMemoryStore } from "@future-agi/omega-memory";
import { setTraceSink } from "@future-agi/omega-sdk";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { FixerAgent } from "./agents/fixer.js";
import { GatekeeperAgent } from "./agents/gatekeeper.js";
import { ReporterAgent } from "./agents/reporter.js";
import { TriageAgent } from "./agents/triage.js";
import { CheckpointManager } from "./core/checkpoint.js";
import { NightShiftLogger } from "./core/logger.js";
import { ensureFeatureBranch } from "./core/safety.js";
import { OvernightRunner, type RunnerConfig } from "./overnight-runner.js";

interface CliOptions {
  quickTest: boolean;
  durationHours: number | null;
  cooldownMs: number;
  verifyRuns: number;
  fresh: boolean;
  runLint: boolean;
  runSonar: boolean;
}

function parseArgs(argv: string[]): CliOptions {
  let quickTest = false;
  let durationHours: number | null = null;
  let cooldownMs = 60_000;
  let verifyRuns = 5;
  let fresh = false;
  let runLint = true;
  let runSonar = true;

  for (const arg of argv) {
    if (arg === "--quick-test") {
      quickTest = true;
      cooldownMs = 5_000;
    } else if (arg.startsWith("--duration-hours=")) {
      const parsed = Number(arg.split("=")[1]);
      if (!Number.isNaN(parsed) && parsed > 0) {
        durationHours = parsed;
      }
    } else if (arg.startsWith("--cooldown-ms=")) {
      const parsed = Number(arg.split("=")[1]);
      if (!Number.isNaN(parsed) && parsed >= 0) {
        cooldownMs = parsed;
      }
    } else if (arg.startsWith("--verify-runs=")) {
      const parsed = Number(arg.split("=")[1]);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        verifyRuns = parsed;
      }
    } else if (arg === "--fresh") {
      fresh = true;
    } else if (arg === "--no-lint") {
      runLint = false;
    } else if (arg === "--no-sonar") {
      runSonar = false;
    }
  }

  return {
    quickTest,
    durationHours,
    cooldownMs,
    verifyRuns,
    fresh,
    runLint,
    runSonar
  };
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const logger = new NightShiftLogger();
  const checkpoints = new CheckpointManager();

  const traceSink: TraceSink = {
    record: () => {
      // Spans are captured via Omega SDK tracing without external network dependency
    }
  };
  setTraceSink(traceSink);

  const memoryStore = new FileMemoryStore(
    path.resolve(process.cwd(), "state", "omega-memory.json")
  );

  const branchInfo = ensureFeatureBranch("nightshift/auto-fix");
  logger.log(
    "BRANCH_GUARD",
    branchInfo.switched
      ? `Switched from protected branch to feature branch '${branchInfo.branch}'`
      : `Operating safely on feature branch '${branchInfo.branch}'`
  );

  let state = !options.fresh ? checkpoints.read() : null;
  if (state) {
    state = checkpoints.writeAtomic({
      ...state,
      branch: branchInfo.branch,
      resumeCount: state.resumeCount + 1
    });
    logger.log(
      "RESUMED FROM CHECKPOINT",
      `Resuming run ${state.runId} at cycle ${state.cycle} (${state.completedTestIds.length} completed)`,
      {
        resumeCount: state.resumeCount,
        completedTestIds: state.completedTestIds
      }
    );
    logger.log("RESUMED", `Continuing from next uncompleted test item`);
  } else {
    state = checkpoints.createInitial(`nw-${randomUUID().slice(0, 8)}`, branchInfo.branch);
    state = checkpoints.writeAtomic(state);
    logger.log("ORCHESTRATOR_START", `Initialized new NightWatch QA run ${state.runId}`, {
      quickTest: options.quickTest,
      durationHours: options.durationHours ?? 0
    });
  }

  const triage = new TriageAgent(logger, memoryStore);
  const fixer = new FixerAgent(logger);
  const gatekeeper = new GatekeeperAgent(logger, memoryStore);
  const reporter = new ReporterAgent(logger);
  const runner = new OvernightRunner(logger, checkpoints, triage, fixer, gatekeeper, reporter);

  let shuttingDown = false;
  const handleSignal = (signal: NodeJS.Signals): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    runner.requestStop();
    logger.log("ORCHESTRATOR_STOP", `Received ${signal}; flushing checkpoint and morning report`);
    if (state) {
      state = checkpoints.writeAtomic(state);
      reporter.generate(state, "OK");
    }
    process.exit(0);
  };

  process.on("SIGINT", () => handleSignal("SIGINT"));
  process.on("SIGTERM", () => handleSignal("SIGTERM"));

  const runnerConfig: RunnerConfig = options.quickTest
    ? {
        durationMs: 120_000,
        cooldownMs: options.cooldownMs,
        verifyRuns: options.verifyRuns,
        runLint: options.runLint,
        runSonar: options.runSonar
      }
    : options.durationHours !== null
      ? {
          durationMs: options.durationHours * 3_600_000,
          cooldownMs: options.cooldownMs,
          verifyRuns: options.verifyRuns,
          runLint: options.runLint,
          runSonar: options.runSonar
        }
      : {
          durationMs: 0,
          cooldownMs: 0,
          verifyRuns: options.verifyRuns,
          maxCycles: state.cycle,
          runLint: options.runLint,
          runSonar: options.runSonar
        };

  state = await runner.run(state, runnerConfig);
  reporter.generate(state, "OK");
  logger.log("ORCHESTRATOR_STOP", `NightWatch QA finished run ${state.runId}`, {
    totalCycles: state.cycle,
    totalCheckpoints: state.totalCheckpoints,
    resumeCount: state.resumeCount
  });
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.stack ?? err.message : String(err);
  process.stderr.write(`Fatal NightWatch QA error: ${message}\n`);
  process.exit(1);
});
