export type FlakeCategory =
  | "race-condition"
  | "timing-assertion"
  | "unseeded-random"
  | "unhandled-mock"
  | "real-regression"
  | "unknown";

export type GateStatus = "PASSED" | "FAILED_ROLLBACK" | "SKIPPED" | "PENDING";

export interface TestItem {
  id: string;
  file: string;
  title: string;
}

export interface TriageResult {
  testId: string;
  file: string;
  classification: "flaky" | "real-regression";
  category: FlakeCategory;
  rootCause: string;
  recommendedStrategy: string;
  confidence: number;
  omegaTraceId: string;
}

export interface FixResult {
  testId: string;
  file: string;
  applied: boolean;
  fixSummary: string;
  targetLineHint?: string;
}

export interface GatekeeperResult {
  testId: string;
  file: string;
  gateStatus: GateStatus;
  passedRuns: number;
  totalRuns: number;
  stabilityRate: number;
  lintPassed: boolean;
  sonarStatus: "OK" | "WARN" | "ERROR";
  details: string;
}

export interface TestExecutionRecord {
  id: string;
  file: string;
  category: FlakeCategory;
  rootCause: string;
  fixApplied: string;
  stabilityRate: number;
  passedRuns: number;
  totalRuns: number;
  gateStatus: GateStatus;
  cyclesVerified: number;
  lastUpdatedAt: string;
}

export interface CheckpointState {
  runId: string;
  startedAt: string;
  updatedAt: string;
  branch: string;
  cycle: number;
  resumeCount: number;
  totalCheckpoints: number;
  completedTestIds: string[];
  currentTestId: string | null;
  results: Record<string, TestExecutionRecord>;
}
