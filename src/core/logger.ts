import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

export type LogEventType =
  | "ORCHESTRATOR_START"
  | "ORCHESTRATOR_STOP"
  | "BRANCH_GUARD"
  | "CYCLE_START"
  | "CYCLE_END"
  | "TRIAGE_START"
  | "TRIAGE_COMPLETE"
  | "PATCH_APPLIED"
  | "GATE_PASSED"
  | "GATE_FAILED_ROLLBACK"
  | "CHECKPOINT_SAVED"
  | "RESUMED"
  | "RESUMED FROM CHECKPOINT"
  | "REPORT_GENERATED"
  | "SONAR_CHECK"
  | "MEMORY_RECORDED"
  | "ERROR";

export class NightShiftLogger {
  private readonly logFilePath: string;

  constructor(logFilePath = path.resolve(process.cwd(), "runs", "night-shift.log")) {
    this.logFilePath = logFilePath;
    mkdirSync(path.dirname(this.logFilePath), { recursive: true });
  }

  log(event: LogEventType, message: string, meta?: Record<string, unknown>): void {
    const timestamp = new Date().toISOString();
    const metaSuffix = meta ? ` | ${JSON.stringify(meta)}` : "";
    const line = `[${timestamp}] [${event}] ${message}${metaSuffix}\n`;
    appendFileSync(this.logFilePath, line, "utf8");
    process.stdout.write(line);
  }

  getLogPath(): string {
    return this.logFilePath;
  }
}
