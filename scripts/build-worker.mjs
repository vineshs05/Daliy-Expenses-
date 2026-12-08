import { build } from 'esbuild';
import { readdir, readFile, mkdir, copyFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
const assets = {};
async function visit(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) await visit(file);
    else {
      const key = '/' + path.relative('dist/client', file).replaceAll('\\', '/');
      assets[key] = {
        body: (await readFile(file)).toString('base64'),
        type:
          {
            '.html': 'text/html; charset=utf-8',
            '.js': 'text/javascript; charset=utf-8',
            '.css': 'text/css; charset=utf-8',
            '.svg': 'image/svg+xml',
            '.png': 'image/png',
            '.webmanifest': 'application/manifest+json',
            '.woff2': 'font/woff2',
          }[path.extname(file)] || 'application/octet-stream',
      };
    }
  }
}
await writeFile(
  'dist/client/smartspend-setup.sql',
  (await readFile('supabase/migrations/001_initial.sql', 'utf8')) +
    '\n' +
    (await readFile('supabase/migrations/002_expense_details.sql', 'utf8')),
);
await copyFile('supabase/migrations/002_expense_details.sql', 'dist/client/smartspend-upgrade.sql');
await visit('dist/client');
await mkdir('dist/server', { recursive: true });
await mkdir('dist/.openai', { recursive: true });
await copyFile('.openai/hosting.json', 'dist/.openai/hosting.json');
await build({
  entryPoints: ['worker/index.ts'],
  outfile: 'dist/server/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  plugins: [
    {
      name: 'embedded-assets',
      setup(b) {
        b.onResolve({ filter: /^smartspend:assets$/ }, () => ({
          path: 'assets',
          namespace: 'embedded',
        }));
        b.onLoad({ filter: /.*/, namespace: 'embedded' }, () => ({
          contents: 'export default ' + JSON.stringify(assets),
          loader: 'js',
        }));
      },
    },
  ],
});
console.log('Built hosted API and ' + Object.keys(assets).length + ' embedded frontend assets.');
