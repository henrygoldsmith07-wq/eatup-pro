const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const testDir = path.join(root, 'tests');
const files = fs.readdirSync(testDir)
  .filter(file => /^(ui_app_.*|css_.*)_test\.js$/.test(file))
  .sort();
let passed = 0;
let failed = 0;
let uiChecks = 0;
let cssClasses = 0;
for (const file of files) {
  const result = spawnSync(process.execPath, [path.join(testDir, file)], {
    encoding: 'utf8',
    env: process.env,
  });
  const output = `${result.stdout || ''}${result.stderr || ''}`;
  fs.writeFileSync(path.join(__dirname, `${file}.log`), output);
  const code = result.status === null ? 1 : result.status;
  if (code === 0) passed += 1;
  else {
    failed += 1;
    console.log(`FAIL ${file}\n${output}`);
  }
  const matches = [...output.matchAll(/(\d+)\s+checks(?:\s+passed)?/g)];
  const match = matches.length ? matches[matches.length - 1] : null;
  if (file.startsWith('ui_app_') && match) uiChecks += Number(match[1]);
  if (file.startsWith('css_')) {
    const classMatch = output.match(/(\d+)\s+referenced classes/);
    if (classMatch) cssClasses = Number(classMatch[1]);
  }
  console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${file}${match ? ` (${match[1]} checks)` : ''}`);
}
const summary = [
  `Passed: ${passed}, Failed: ${failed}`,
  `UI suites checks: ${uiChecks}; css utility classes: ${cssClasses}; combined: ${uiChecks + cssClasses}`,
  '',
].join('\n');
fs.writeFileSync(path.join(__dirname, 'all-ui-final.log'), summary);
console.log(summary);
process.exit(failed ? 1 : 0);
