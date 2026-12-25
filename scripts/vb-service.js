#!/usr/bin/env node
// Lanzador del servicio VirtualBrain para Digital Earth.
//
// VirtualBrain (cerebro-digital-v4) es una app Express+SQLite que en su .env
// trae rutas de Docker (/app/database/...) y una API key de LLM que puede estar
// caducada. Este script lo arranca con el entorno corregido para Windows sin
// tocar su .env:
//
//   node scripts/vb-service.js                 # arranca VB en el puerto 3100
//   node scripts/vb-service.js --port 3100
//   node scripts/vb-service.js --install       # instala deps si faltan
//   node scripts/vb-service.js --check         # solo comprueba si responde
//
// Variables de entorno opcionales:
//   VB_DIR       ruta del proyecto VirtualBrain
//   VB_LLM_*     proveedor LLM a usar (por defecto se leen de AetherCode)
//   VB_ADMIN_TOKEN

import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const argv = process.argv.slice(2);
const has = (f) => argv.includes(`--${f}`);
const arg = (name, def = null) => {
  const i = argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const next = argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
};

const VB_DIR = arg('dir', process.env.VB_DIR ?? 'D:/Josue/Paginas y eso/VirtualBrain-General-main');
const PORT = Number(arg('port', process.env.VB_PORT ?? 3100));
const AETHER_ENV = process.env.AETHER_ENV_FILE
  ?? 'D:/SandBox Aether/Optimizaciones/AetherCode-main v2.0/dist/AetherCode/resources/app/.env';

if (!fs.existsSync(VB_DIR)) {
  console.error(`[vb-service] no existe VB_DIR: ${VB_DIR}`);
  process.exit(1);
}

const ping = async (url) => {
  try {
    const r = await fetch(`${url}/api/ping`, { signal: AbortSignal.timeout(4000) });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  }
};

const url = `http://127.0.0.1:${PORT}`;

if (has('check')) {
  const p = await ping(url);
  console.log(p ? `[vb-service] VirtualBrain responde: ${JSON.stringify(p)}` : `[vb-service] VirtualBrain NO responde en ${url}`);
  process.exit(p ? 0 : 1);
}

// --- Dependencias ---------------------------------------------------------
if (!fs.existsSync(path.join(VB_DIR, 'node_modules')) || has('install')) {
  console.log('[vb-service] instalando dependencias de VirtualBrain...');
  const r = spawnSync('npm install --no-audit --no-fund', { cwd: VB_DIR, shell: true, stdio: 'inherit' });
  if (r.status !== 0) {
    console.error('[vb-service] npm install falló');
    process.exit(1);
  }
}

// --- LLM: leer credenciales de AetherCode si VB no tiene una válida ---------
function readEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

const aether = readEnv(AETHER_ENV);
const env = {
  ...process.env,
  PORT: String(PORT),
  NODE_ENV: 'production',
  DATABASE_PATH: path.join(VB_DIR, 'database', 'cerebro.db'),
  ADMIN_TOKEN: process.env.VB_ADMIN_TOKEN ?? randomBytes(32).toString('hex'),
  // Rutas de Docker del .env original no existen en Windows.
  VALIDATION_STRICT: 'false',
  VERBOSE_LOGS: 'false',
};

// Solo se inyecta el LLM si el usuario lo pidió explícitamente o si VB no tiene key.
if (process.env.VB_LLM_API_KEY) {
  env.LLM_PROVIDER = 'openai';
  env.LLM_BASE_URL = process.env.VB_LLM_BASE_URL ?? aether.LLM_BASE_URL ?? '';
  env.LLM_MODEL = process.env.VB_LLM_MODEL ?? aether.LLM_MODEL ?? '';
  env.LLM_API_KEY = process.env.VB_LLM_API_KEY;
} else if (aether.LLM_API_KEY) {
  env.LLM_PROVIDER = 'openai';
  env.LLM_BASE_URL = aether.LLM_BASE_URL ?? '';
  env.LLM_MODEL = aether.LLM_MODEL ?? '';
  env.LLM_API_KEY = aether.LLM_API_KEY;
}
if (process.env.VB_LLM_TIMEOUT_MS) env.LLM_TIMEOUT_MS = process.env.VB_LLM_TIMEOUT_MS;

fs.mkdirSync(path.join(VB_DIR, 'database'), { recursive: true });

const existing = await ping(url);
if (existing) {
  console.log(`[vb-service] ya hay una instancia respondiendo en ${url} (uptime ${existing.uptimeSec}s). No se lanza otra.`);
  process.exit(0);
}

const logFile = path.join(VB_DIR, 'vb-boot.log');
const log = fs.openSync(logFile, 'w');
const child = spawn('node', ['server.js'], {
  cwd: VB_DIR,
  env,
  stdio: ['ignore', log, log],
  detached: true,
});
child.unref();

console.log(`[vb-service] VirtualBrain lanzado en ${url} (PID ${child.pid})`);
console.log(`[vb-service] log: ${logFile}`);
console.log(`[vb-service] LLM: ${env.LLM_MODEL ?? 'no configurado'} @ ${env.LLM_BASE_URL ?? '-'}`);

// Espera activa al /api/ping
const deadline = Date.now() + 120000;
let up = null;
process.stdout.write('[vb-service] esperando arranque');
while (Date.now() < deadline) {
  await new Promise((r) => setTimeout(r, 2000));
  process.stdout.write('.');
  up = await ping(url);
  if (up) break;
}
process.stdout.write('\n');
if (up) {
  console.log(`[vb-service] listo · uptime ${up.uptimeSec}s · heap ${up.heapMB} MB`);
  process.exit(0);
}
console.error('[vb-service] NO respondió en 120 s. Últimas líneas del log:');
const tail = fs.readFileSync(logFile, 'utf8').split(/\r?\n/).slice(-25).join('\n');
console.error(tail);
process.exit(1);
