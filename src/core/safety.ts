import { execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";

function resolveAbsoluteCommand(command: string): string {
  if (command.includes("/") || command.includes("\\")) {
    return command;
  }

  const isWin = process.platform === "win32";
  const fixedDirs = isWin
    ? [
        "C:\\Program Files\\Git\\cmd",
        "C:\\Program Files\\Git\\bin",
        "C:\\Program Files\\nodejs",
        "C:\\Windows\\system32",
        "C:\\Windows"
      ]
    : ["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/usr/local/bin"];

  const extensions = isWin ? [".exe", ".cmd", ".bat", ""] : [""];

  for (const dir of fixedDirs) {
    for (const ext of extensions) {
      const fullPath = path.join(dir, `${command}${ext}`);
      if (existsSync(fullPath)) {
        return fullPath;
      }
    }
  }

  if (command === "node") {
    return process.execPath;
  }

  return command;
}

function getSanitizedEnv(): NodeJS.ProcessEnv {
  const isWin = process.platform === "win32";
  const fixedPath = isWin
    ? "C:\\Program Files\\Git\\cmd;C:\\Program Files\\nodejs;C:\\Windows\\system32;C:\\Windows"
    : "/usr/bin:/bin:/usr/sbin:/sbin:/usr/local/bin";

  return {
    ...process.env,
    PATH: fixedPath
  };
}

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
    const gitPath = resolveAbsoluteCommand("git");
    return execFileSync(gitPath, ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: getSanitizedEnv()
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

  const gitPath = resolveAbsoluteCommand("git");
  const branchExists = (() => {
    try {
      execFileSync(gitPath, ["rev-parse", "--verify", targetBranch], {
        cwd,
        stdio: "ignore",
        env: getSanitizedEnv()
      });
      return true;
    } catch {
      return false;
    }
  })();

  if (branchExists) {
    execFileSync(gitPath, ["checkout", targetBranch], { cwd, stdio: "pipe", env: getSanitizedEnv() });
  } else {
    execFileSync(gitPath, ["checkout", "-b", targetBranch], { cwd, stdio: "pipe", env: getSanitizedEnv() });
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
    const gitPath = resolveAbsoluteCommand("git");
    execFileSync(gitPath, ["checkout", "--", filePath], {
      cwd,
      stdio: ["ignore", "pipe", "pipe"],
      env: getSanitizedEnv()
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
    const absCommand = resolveAbsoluteCommand(command);
    const useShell = process.platform === "win32" && !pathIsExecutable(command);
    const child = spawn(absCommand, args, {
      cwd,
      shell: useShell,
      stdio: ["ignore", "pipe", "pipe"],
      env: getSanitizedEnv()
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
