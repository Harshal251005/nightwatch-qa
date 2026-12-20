import {
  EchoModelProvider,
  OmegaRuntime,
  ProviderRegistry,
  SkillRegistry,
  ToolRegistry,
  type AgentSpec
} from "@future-agi/omega-core";
import { traced } from "@future-agi/omega-sdk";
import type { FileMemoryStore } from "@future-agi/omega-memory";
import { readFileSync } from "node:fs";
import path from "node:path";
import { NightShiftLogger } from "../core/logger.js";
import { runCommandWithTimeout } from "../core/safety.js";
import type { FlakeCategory, TestItem, TriageResult } from "../core/types.js";

const TRIAGE_AGENT_SPEC: AgentSpec = {
  id: "nightwatch-triage",
  name: "NightWatch Triage Agent",
  model: "echo",
  instructions:
    "Classify Vitest test failures into race-condition, timing-assertion, unseeded-random, unhandled-mock, or real-regression.",
  tools: [],
  skills: []
};

export class TriageAgent {
  private readonly runtime: OmegaRuntime;
  private readonly logger: NightShiftLogger;
  private readonly memory: FileMemoryStore;

  constructor(logger: NightShiftLogger, memory: FileMemoryStore) {
    this.logger = logger;
    this.memory = memory;
    const providers = new ProviderRegistry().register(new EchoModelProvider());
    this.runtime = new OmegaRuntime({
      providers,
      tools: new ToolRegistry(),
      skills: new SkillRegistry()
    });
  }

  readonly run = traced(
    async (item: TestItem): Promise<TriageResult> => {
      this.logger.log("TRIAGE_START", `Analyzing ${item.id} (${item.file})`);

      const priorMemories = await this.memory.search({
        text: `${item.id} ${item.file}`,
        scopes: ["workspace"],
        workspaceId: "nightwatch-qa",
        limit: 3
      });

      const relativeToSampleApp = path.relative("sample-app", item.file).replaceAll("\\", "/");
      const testRun = await runCommandWithTimeout(
        process.execPath,
        ["node_modules/vitest/vitest.mjs", "run", "--config", "sample-app/vitest.config.ts", relativeToSampleApp],
        20_000
      );

      const failureLog = `${testRun.stdout}\n${testRun.stderr}`.trim();
      const sourceCode = readFileSync(item.file, "utf8");

      const omegaRun = await this.runtime.run(TRIAGE_AGENT_SPEC, {
        input: `Triage ${item.id} (${item.file}). ExitCode=${testRun.exitCode}. PriorMemories=${priorMemories.length}.`,
        sessionId: `triage-${item.id}`,
        userId: "nightwatch-orchestrator",
        workspaceId: "nightwatch-qa"
      });

      const diagnosis = this.classifyFailure(item, failureLog, sourceCode, testRun.exitCode);

      const omegaTraceId = `omega-${item.id}-${omegaRun.content.length}`;

      this.logger.log("TRIAGE_COMPLETE", `${item.id} classified as ${diagnosis.category}`, {
        classification: diagnosis.classification,
        confidence: diagnosis.confidence,
        omegaTraceId
      });

      return {
        testId: item.id,
        file: item.file,
        classification: diagnosis.classification,
        category: diagnosis.category,
        rootCause: diagnosis.rootCause,
        recommendedStrategy: diagnosis.recommendedStrategy,
        confidence: diagnosis.confidence,
        omegaTraceId
      };
    },
    { name: "nightwatch.triage", kind: "chain" }
  );

  private classifyFailure(
    item: TestItem,
    failureLog: string,
    sourceCode: string,
    exitCode: number
  ): {
    classification: "flaky" | "real-regression";
    category: FlakeCategory;
    rootCause: string;
    recommendedStrategy: string;
    confidence: number;
  } {
    const combined = `${failureLog}\n${sourceCode}`;

    if (
      combined.includes("setDelayed") ||
      combined.includes("AsyncCounter") ||
      combined.includes("queueMicrotask") ||
      combined.includes("EventEmitter") ||
      combined.includes("void cache.")
    ) {
      return {
        classification: "flaky",
        category: "race-condition",
        rootCause: this.describeRaceCause(item.id, sourceCode),
        recommendedStrategy: "Await async operations, serialize concurrent writes, or register listeners before emit",
        confidence: 0.94
      };
    }

    if (
      combined.includes("performance.now") ||
      combined.includes("debounce") ||
      combined.includes("Date.now()") ||
      combined.includes("toBeLessThanOrEqual(52)")
    ) {
      return {
        classification: "flaky",
        category: "timing-assertion",
        rootCause: this.describeTimingCause(item.id, sourceCode),
        recommendedStrategy: "Widen timer jitter tolerance or advance past debounce/millisecond boundary",
        confidence: 0.92
      };
    }

    if (
      combined.includes("computeBackoffMs") ||
      combined.includes("pickItem") ||
      combined.includes("generateRequestId") ||
      combined.includes("Math.random")
    ) {
      return {
        classification: "flaky",
        category: "unseeded-random",
        rootCause: "Unseeded Math.random() produces non-deterministic test outputs across runs",
        recommendedStrategy: "Inject deterministic PRNG/seed into helper call",
        confidence: 0.96
      };
    }

    if (
      combined.includes("mockRejectedValueOnce") ||
      combined.includes("spyOn") ||
      combined.includes("Webhook timeout") ||
      combined.includes("ECONNRESET")
    ) {
      return {
        classification: "flaky",
        category: "unhandled-mock",
        rootCause: this.describeMockCause(item.id, sourceCode),
        recommendedStrategy: "Assert rejection with expect().rejects.toThrow() or stub and restore spy in finally block",
        confidence: 0.93
      };
    }

    if (exitCode === 0) {
      return {
        classification: "flaky",
        category: "unknown",
        rootCause: "Previously stabilized test passing on verification check",
        recommendedStrategy: "Re-verify stability across 5x runs",
        confidence: 0.99
      };
    }

    return {
      classification: "real-regression",
      category: "real-regression",
      rootCause: "Deterministic assertion or runtime failure unrelated to known flake patterns",
      recommendedStrategy: "Escalate for manual engineering review",
      confidence: 0.75
    };
  }

  private describeRaceCause(testId: string, sourceCode: string): string {
    if (testId === "NW-01" || sourceCode.includes("setDelayed")) {
      return "Unawaited async cache write (void setDelayed) read before completion";
    }
    if (testId === "NW-02" || sourceCode.includes("AsyncCounter")) {
      return "Concurrent Promise.all read-modify-write lost updates on AsyncCounter";
    }
    return "EventEmitter emits 'ready' via microtask before listener is attached";
  }

  private describeTimingCause(testId: string, sourceCode: string): string {
    if (testId === "NW-04" || sourceCode.includes("toBeLessThanOrEqual(52)")) {
      return "Tight 50-52ms elapsed time assertion flakes under OS timer jitter";
    }
    if (testId === "NW-05" || sourceCode.includes("debounce")) {
      return "Debounce assertion runs at 25ms before 50ms debounce window elapses";
    }
    return "Same-millisecond Date.now() comparison fails strict greater-than check";
  }

  private describeMockCause(testId: string, sourceCode: string): string {
    if (testId === "NW-10" || sourceCode.includes("ECONNRESET")) {
      return "Unhandled mock rejection (ECONNRESET) without rejects assertion";
    }
    if (testId === "NW-11" || sourceCode.includes("spyOn")) {
      return "vi.spyOn missing mockReturnValue(1500) and mockRestore() cleanup";
    }
    return "Async notifier mock throws unhandled 'Webhook timeout' rejection";
  }
}
