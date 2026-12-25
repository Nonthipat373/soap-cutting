// The logic tests, with the slow falling-pieces test split by shape and run side by side.
import { spawn } from 'node:child_process';
import { FORMS } from '../src/forms.js';
const run = (files, env = {}) => new Promise((done) => {
  let out = '';
  const p = spawn(process.execPath, ['--test', ...files], { env: { ...process.env, ...env } });
  for (const s of [p.stdout, p.stderr]) s.on('data', (d) => (out += d));
  p.on('exit', (code) => done({ code, out }));
});
const jobs = await Promise.all([
  run(['test/soap.test.js', 'test/pieces.test.js']),
  ...FORMS.map((f) => run(['test/rest.js'], { SHAPE: f.id })),
]);
let [pass, fail] = [0, 0];
for (const { code, out } of jobs) {
  pass += +(out.match(/^ℹ pass (\d+)/m)?.[1] ?? 0);
  fail += Math.max(+(out.match(/^ℹ fail (\d+)/m)?.[1] ?? 0), code ? 1 : 0);
  for (const line of out.match(/^\w+: \d+ pieces.*$/gm) ?? []) console.log(line);
  if (code) console.log(out);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
