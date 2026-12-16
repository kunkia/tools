import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');

fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(path.join(dist, 'assets'), { recursive: true });

const abs = (p) => path.join(root, p);

// 1) Obscura engine (browser IIFE that defines global `Obscura`)
await build({
  entryPoints: [abs('engine/src/browser.ts')],
  bundle: true,
  format: 'iife',
  globalName: 'Obscura',
  platform: 'browser',
  target: ['es2020'],
  define: { 'process.env.NODE_ENV': '"production"' },
  minify: true,
  legalComments: 'none',
  outfile: path.join(dist, 'assets/obscura-browser.js'),
  logLevel: 'warning',
});

// 2) Stylesheet
await build({
  entryPoints: [abs('src/styles/app.css')],
  bundle: true,
  minify: true,
  outfile: path.join(dist, 'assets/app.css'),
  logLevel: 'warning',
});

// 3) Page entry bundles (ESM with shared chunks)
await build({
  entryPoints: {
    home: abs('src/entries/home.ts'),
    base64: abs('src/entries/base64.ts'),
    obfuscator: abs('src/entries/obfuscator.ts'),
  },
  bundle: true,
  format: 'esm',
  splitting: true,
  target: ['es2020'],
  minify: true,
  entryNames: '[name]',
  chunkNames: 'chunks/[name]-[hash]',
  outdir: path.join(dist, 'assets'),
  logLevel: 'warning',
});

// 4) HTML pages with the inline theme/language bootstrap
const bootstrap = fs.readFileSync(abs('src/shared/bootstrap.js'), 'utf8');
const pages = [
  { name: 'home', out: 'index.html' },
  { name: 'base64', out: 'base64/index.html' },
  { name: 'obfuscator', out: 'obfuscator/index.html' },
];
for (const page of pages) {
  const tpl = fs.readFileSync(abs(`src/pages/${page.name}.html`), 'utf8');
  if (!tpl.includes('<!--BOOTSTRAP-->')) throw new Error(`Bootstrap placeholder missing in ${page.name}.html`);
  const html = tpl.replace('<!--BOOTSTRAP-->', `<script>\n${bootstrap}\n  </script>`);
  const target = path.join(dist, page.out);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, html, 'utf8');
}

const files = [];
const walk = (dir, rel = '') => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const r = rel ? `${rel}/${entry.name}` : entry.name;
    if (entry.isDirectory()) walk(path.join(dir, entry.name), r);
    else files.push({ path: r, size: fs.statSync(path.join(dir, entry.name)).size });
  }
};
walk(dist);

console.log('Build complete → dist/');
for (const f of files.sort((a, b) => a.path.localeCompare(b.path))) {
  console.log(`  ${f.path.padEnd(42)} ${(f.size / 1024).toFixed(1).padStart(8)} KB`);
}