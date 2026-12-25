import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

// Verificación de sintaxis de todos los módulos del proyecto.

const roots = ['src', 'public', 'scripts'];
const files = [];

function walk(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else if (entry.name.endsWith('.js')) files.push(full);
  }
}

for (const r of roots) walk(r);

let failed = 0;
for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    failed++;
    console.error(`✗ ${file}`);
    console.error((res.stderr || '').split('\n').slice(0, 6).join('\n'));
  } else {
    console.log(`✓ ${file}`);
  }
}

console.log(`\n${files.length - failed}/${files.length} archivos OK`);
process.exit(failed ? 1 : 0);
