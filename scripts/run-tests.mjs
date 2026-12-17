import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const testsDir = path.join(rootDir, 'tests');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kr-tests-'));

try {
  const testFiles = fs
    .readdirSync(testsDir)
    .filter((f) => f.endsWith('.test.ts'))
    .sort();

  const compiled = [];
  for (const file of testFiles) {
    const outfile = path.join(tmpDir, file.replace(/\.ts$/, '.mjs'));
    await build({
      entryPoints: [path.join(testsDir, file)],
      outfile,
      bundle: true,
      platform: 'node',
      format: 'esm',
      target: 'node22',
      external: ['node:*'],
    });
    compiled.push(outfile);
  }

  execFileSync(process.execPath, ['--test', ...compiled], { stdio: 'inherit' });
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
