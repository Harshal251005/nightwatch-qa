import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { CheckpointState } from "./types.js";

export class CheckpointManager {
  private readonly checkpointPath: string;
  private readonly tempPath: string;

  constructor(checkpointPath = path.resolve(process.cwd(), "state", "checkpoint.json")) {
    this.checkpointPath = checkpointPath;
    this.tempPath = `${checkpointPath}.tmp`;
    mkdirSync(path.dirname(this.checkpointPath), { recursive: true });
  }

  exists(): boolean {
    return existsSync(this.checkpointPath);
  }

  read(): CheckpointState | null {
    if (!existsSync(this.checkpointPath)) {
      return null;
    }
    try {
      const raw = readFileSync(this.checkpointPath, "utf8");
      const parsed = JSON.parse(raw) as CheckpointState;
      if (!parsed || typeof parsed.runId !== "string" || !Array.isArray(parsed.completedTestIds)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  writeAtomic(state: CheckpointState): CheckpointState {
    const updated: CheckpointState = {
      ...state,
      updatedAt: new Date().toISOString(),
      totalCheckpoints: state.totalCheckpoints + 1
    };
    const payload = `${JSON.stringify(updated, null, 2)}\n`;
    writeFileSync(this.tempPath, payload, "utf8");
    renameSync(this.tempPath, this.checkpointPath);
    return updated;
  }

  createInitial(runId: string, branch: string): CheckpointState {
    const now = new Date().toISOString();
    return {
      runId,
      startedAt: now,
      updatedAt: now,
      branch,
      cycle: 1,
      resumeCount: 0,
      totalCheckpoints: 0,
      completedTestIds: [],
      currentTestId: null,
      results: {}
    };
  }

  getPath(): string {
    return this.checkpointPath;
  }
}
