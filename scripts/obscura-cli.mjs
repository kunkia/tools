import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = path.join(root, '.tmp');
fs.mkdirSync(tmpDir, { recursive: true });
const outfile = path.join(tmpDir, 'obscura-cli.cjs');

await build({
  entryPoints: [path.join(root, 'engine/src/cli.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: ['node18'],
  outfile,
  logLevel: 'warning',
});

const res = spawnSync(process.execPath, [outfile, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(res.status ?? 1);