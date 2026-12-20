import { execFileSync, spawn } from "node:child_process";

function pathIsExecutable(command: string): boolean {
  return command.includes("\\") || command.includes("/") || command.endsWith(".exe");
}

export interface ExecResult {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut: boolean;
}

const PROTECTED_BRANCHES = new Set(["main", "master"]);

export function getCurrentBranch(cwd = process.cwd()): string {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"]
    }).trim();
  } catch {
    return "unknown";
  }
}

export function ensureFeatureBranch(
  targetBranch = "nightshift/auto-fix",
  cwd = process.cwd()
): { branch: string; switched: boolean } {
  const current = getCurrentBranch(cwd);
  if (current !== "unknown" && !PROTECTED_BRANCHES.has(current)) {
    return { branch: current, switched: false };
  }

  const branchExists = (() => {
    try {
      execFileSync("git", ["rev-parse", "--verify", targetBranch], {
        cwd,
        stdio: "ignore"
      });
      return true;
    } catch {
      return false;
    }
  })();

  if (branchExists) {
    execFileSync("git", ["checkout", targetBranch], { cwd, stdio: "pipe" });
  } else {
    execFileSync("git", ["checkout", "-b", targetBranch], { cwd, stdio: "pipe" });
  }

  const after = getCurrentBranch(cwd);
  if (PROTECTED_BRANCHES.has(after)) {
    throw new Error(`Safety guard refused to operate on protected branch '${after}'.`);
  }
  return { branch: after, switched: true };
}

export function rollbackFile(filePath: string, cwd = process.cwd()): boolean {
  const current = getCurrentBranch(cwd);
  if (PROTECTED_BRANCHES.has(current)) {
    throw new Error(`Refusing git checkout rollback on protected branch '${current}'.`);
  }
  try {
    execFileSync("git", ["checkout", "--", filePath], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"]
    });
    return true;
  } catch {
    return false;
  }
}

export function runCommandWithTimeout(
  command: string,
  args: string[],
  timeoutMs: number,
  cwd = process.cwd()
): Promise<ExecResult> {
  return new Promise((resolve) => {
    const useShell = process.platform === "win32" && !pathIsExecutable(command);
    const child = spawn(command, args, {
      cwd,
      shell: useShell,
      stdio: ["ignore", "pipe", "pipe"]
    });

    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, timeoutMs);

    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8");
    });

    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8");
    });

    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: code ?? (timedOut ? 124 : 1),
        stdout,
        stderr,
        timedOut
      });
    });

    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({
        exitCode: 1,
        stdout,
        stderr: `${stderr}\n${err.message}`.trim(),
        timedOut
      });
    });
  });
}
