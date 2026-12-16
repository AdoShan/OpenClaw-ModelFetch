import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const [command, ...args] = process.argv.slice(2);

if (!command) {
  console.error('Usage: node scripts/run-openclaw.mjs <plugin command> [args...]');
  process.exit(2);
}

const stateDir = mkdtempSync(join(tmpdir(), 'model-fetch-openclaw-'));
const executable = join(root, 'node_modules', '.bin', 'openclaw');
const inheritedEnv = { ...process.env };
delete inheritedEnv.OPENCLAW_COMPATIBILITY_HOST_VERSION;
delete inheritedEnv.OPENCLAW_PROFILE;

try {
  const result = spawnSync(executable, ['plugins', command, ...args], {
    cwd: root,
    env: {
      ...inheritedEnv,
      HOME: stateDir,
      OPENCLAW_STATE_DIR: join(stateDir, 'state'),
      OPENCLAW_CONFIG_PATH: join(stateDir, 'openclaw.json'),
    },
    stdio: 'inherit',
  });

  if (result.error) {
    console.error(`Failed to run the locked local OpenClaw CLI: ${result.error.message}`);
    process.exitCode = 1;
  } else {
    process.exitCode = result.status ?? 1;
  }
} finally {
  rmSync(stateDir, { recursive: true, force: true });
}
