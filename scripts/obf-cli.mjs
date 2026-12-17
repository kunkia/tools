// Local CLI wrapper around the bundled nodejs_obfuscator engine:
//   npm run obf:cli -- input.js -o output.js [--strength max] [--help]
// Flags are documented by `--help` (same as nodejs_obfuscator's src/cli.js).
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { vendorUglify } from './vendor-uglify.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
vendorUglify();

const cli = path.join(root, 'engine-nodejs/src/cli.js');
const res = spawnSync(process.execPath, [cli, ...process.argv.slice(2)], { stdio: 'inherit' });
process.exit(res.status ?? 1);