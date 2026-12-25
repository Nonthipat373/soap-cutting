// The parts are independent, so they run side by side, except `play`, which
// measures frame rate and needs the machine to itself.
import { spawn } from 'node:child_process';
import { FORMS } from '../src/forms.js';
const run = (part) => new Promise((done) =>
  spawn(process.execPath, ['test/browser.mjs', part], { stdio: 'inherit', timeout: 60000 }).on('exit', (c) => done(c === 0)));
const ok = [];
const queue = ['sides', 'soaps', 'touch', 'deal', 'sound', ...FORMS.map((f) => `shape:${f.id}`)];
const lane = async () => {
  while (queue.length) ok.push(await run(queue.shift()));
};
await Promise.all([lane(), lane(), lane(), lane()]);
ok.push(await run('play'));
console.log(ok.every(Boolean) ? 'browser checks passed' : 'browser checks FAILED');
process.exit(ok.every(Boolean) ? 0 : 1);
