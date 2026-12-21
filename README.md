# NightWatch QA

Autonomous overnight multi-agent flaky-test remediation system built in **TypeScript / Node.js 22+** for the **WeMakeDevs Night Shift Hackathon** (Omega + Tirion compatible + SonarQube Cloud ready).

NightWatch QA triages failing/flaky Vitest suites, applies minimal scoped fixes on a protected feature branch (`nightshift/auto-fix`), verifies stability across **5x repeated runs + TypeScript/Sonar checks**, rolls back any failing patch via `git checkout -- <file>`, persists atomic checkpoints (`state/checkpoint.json.tmp` → `state/checkpoint.json`), and generates `runs/night-shift.log` + `runs/morning-report.md`.

## Architecture

```text
nightwatch-qa/
├── src/
│   ├── agents/
│   │   ├── triage.ts          # OmegaRuntime + FileMemoryStore failure classifier
│   │   ├── fixer.ts           # Minimal, scoped AST/text patcher
│   │   ├── gatekeeper.ts      # 5x stability verification + tsc + SonarQube + rollback
│   │   └── reporter.ts        # Generates runs/morning-report.md
│   ├── core/
│   │   ├── checkpoint.ts      # Atomic write (.tmp + renameSync) & resume state
│   │   ├── logger.ts          # Append-only ISO-8601 logger -> runs/night-shift.log
│   │   ├── safety.ts          # Git branch guard (never touch main) & rollback helper
│   │   └── types.ts           # Shared domain types
│   ├── index.ts               # Omega orchestrator with SIGINT/SIGTERM handling
│   └── overnight-runner.ts    # Continuous 6+ hour cycle loop
├── sample-app/
│   ├── src/helpers.ts         # App helpers (AsyncCache, AsyncCounter, RNG, backoff)
│   ├── tests/                 # 12 flaky/broken Vitest tests (NW-01 through NW-12)
│   └── vitest.config.ts
├── runs/
│   ├── night-shift.log        # Append-only ISO-8601 event log
│   └── morning-report.md      # Regenerated every cycle & on shutdown
├── state/
│   └── checkpoint.json        # Atomic checkpoint state (gitignored)
├── sonar-project.properties   # Preconfigured for SonarQube Cloud
└── package.json
```

## Quick Start (Windows PowerShell)

### 1. Install & Build

```powershell
npm install
npm run build
npx tsc --noEmit
```

### 2. Verify Initial Sample App Failures (Optional)

```powershell
npm run test:sample
```

### 3. Run 2-Minute Quick-Test Verification

```powershell
npm run start -- --quick-test
```

To reset `sample-app/tests/` and `state/checkpoint.json` for a fresh demo run:

```powershell
git checkout -- sample-app/tests/
Remove-Item -Force -ErrorAction SilentlyContinue state/checkpoint.json, state/checkpoint.json.tmp, runs/night-shift.log, runs/morning-report.md
```

### 4. Test Pull-the-Plug Checkpoint Resilience

1. Start a run:
   ```powershell
   npm run start -- --quick-test
   ```
2. Press **Ctrl+C** (`SIGINT`) mid-run after a few tests complete.
3. Restart with:
   ```powershell
   npm run start
   ```
4. Verify `RESUMED FROM CHECKPOINT` in `runs/night-shift.log` and confirm already-completed test IDs are skipped:
   ```powershell
   Select-String -Path runs/night-shift.log -Pattern "RESUMED FROM CHECKPOINT"
   ```

### 5. Run Full 6-Hour Overnight Mode

```powershell
npm run start -- --duration-hours=6
# Or customize cooldown between cycles (ms):
npm run start -- --duration-hours=6 --cooldown-ms=120000
```

## Omega & Tirion Integration

- **Omega Packages:** Uses `@future-agi/omega-core` (`OmegaRuntime`, `EchoModelProvider`, `TraceSink`), `@future-agi/omega-sdk` (`traced`, `setTraceSink`), and `@future-agi/omega-memory` (`FileMemoryStore`).
- **Omega Spec & Validation:**
  ```powershell
  npm run validate
  npm run framework
  ```

## SonarQube Cloud Setup

1. Create a project on [SonarQube Cloud](https://sonarcloud.io/) and update `sonar.organization` and `sonar.projectKey` in `sonar-project.properties`.
2. Export your token in PowerShell (never commit tokens to the repository):
   ```powershell
   $env:SONAR_TOKEN = "your_sonarcloud_token"
   ```
3. Run the scanner manually or let NightWatch QA invoke it during gatekeeping:
   ```powershell
   npx sonar-scanner
   ```

## Hackathon Submission Checklist

1. Ensure `npm run build` and `npx tsc --noEmit` exit with code `0`.
2. Run `npm run start -- --quick-test` and include `runs/morning-report.md` and `runs/night-shift.log` as evidence.
3. Push the `nightshift/auto-fix` branch (never force-push `main`), open a PR using the copy-pasteable PR summary from `runs/morning-report.md`, and attach your SonarQube Cloud Quality Gate badge/screenshot.
