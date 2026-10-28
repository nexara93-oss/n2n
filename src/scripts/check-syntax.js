const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const files = [];
const skip = new Set(['node_modules', '.git', 'data']);

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (skip.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))) {
      files.push(full);
    }
  }
}

walk(root);
let failed = 0;
for (const file of files) {
  try {
    execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    console.log('ok  ', path.relative(root, file));
  } catch (error) {
    failed += 1;
    console.error('FAIL', path.relative(root, file));
    console.error(String(error.stderr || error.message));
  }
}
if (failed) process.exit(1);
console.log(`\n${files.length} files checked.`);
