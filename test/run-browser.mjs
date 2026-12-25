// The parts are independent, so they run side by side, except `play`, which
// measures frame rate and needs the machine to itself.
import { spawn } from 'node:child_process';
const run = (part) => new Promise((done) =>
  spawn(process.execPath, ['test/browser.mjs', part], { stdio: 'inherit', timeout: 60000 }).on('exit', (c) => done(c === 0)));
const ok = [...(await Promise.all(['soaps', 'touch', 'sound'].map(run))), await run('play')];
console.log(ok.every(Boolean) ? 'browser checks passed' : 'browser checks FAILED');
process.exit(ok.every(Boolean) ? 0 : 1);
