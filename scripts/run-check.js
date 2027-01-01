'use strict';

// Let Electron release all profile files before removing the temporary directory.
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'airframe-test-'));
try {
  const args = ['.', ...process.argv.slice(2), '--user-data-dir=' + profile];
  const result = spawnSync(require('electron'), args, {
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
    windowsHide: true,
    timeout: 90000,
  });
  if (result.error) throw result.error;
  process.exitCode = result.status ?? 1;
} finally {
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
}
