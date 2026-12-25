// Bundles everything into one docs/index.html: opens with a double click, and
// GitHub Pages can serve the docs/ folder as is.
import { build } from 'esbuild';
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const { outputFiles } = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: !process.env.PLAIN,
  format: 'iife',
  target: 'es2022',
  write: false,
});
const js = outputFiles[0].text.replaceAll('</script', '<\\/script');
const css = await readFile('src/style.css', 'utf8');
const html = (await readFile('src/index.html', 'utf8'))
  .replace('/*CSS*/', () => css)
  .replace('/*JS*/', () => js);
await mkdir('docs', { recursive: true });
await writeFile('docs/index.html', html);

// The licences of the libraries inside that page.
const text = (path) => readFile(`node_modules/${path}`, 'utf8');
const clipper = (await text('clipper-lib/clipper.js')).match(/\/\*[\s\S]*?\*\//)[0];
await writeFile('docs/licenses.txt', [
  ['three', await text('three/LICENSE')],
  ['@dimforge/rapier3d-compat', await text('@dimforge/rapier3d-compat/LICENSE')],
  ['clipper-lib', clipper],
].map(([name, licence]) => `==== ${name} ====\n\n${licence.trim()}\n`).join('\n'));
console.log(`docs/index.html ${(html.length / 1024).toFixed(0)} kB`);
