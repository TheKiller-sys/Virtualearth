import fs from 'node:fs';
import path from 'node:path';
import { DigitalEarth } from '../sim/world.js';

// Persistencia: el mundo se guarda y se recupera íntegro.
// Formato: JSON con las capas del terreno en base64 (compacto y portable).

const DEFAULT_DIR = path.resolve('saves');

export function snapshotPath(name = 'world', dir = DEFAULT_DIR) {
  const safe = String(name).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(dir, `${safe}.dews.json`);
}

export function saveSnapshot(world, { name = 'world', dir = DEFAULT_DIR, compress = false } = {}) {
  const t0 = Date.now();
  fs.mkdirSync(dir, { recursive: true });
  const file = snapshotPath(name, dir);
  const data = world.toJSON();
  data.meta = {
    savedAt: new Date().toISOString(),
    tick: world.clock.tick,
    seed: world.seedString,
    version: 1,
  };
  const json = JSON.stringify(data);
  fs.writeFileSync(file, json, 'utf8');
  return {
    ok: true,
    file,
    bytes: Buffer.byteLength(json),
    ticks: world.clock.tick,
    durationMs: Date.now() - t0,
  };
}

export function loadSnapshot({ name = 'world', dir = DEFAULT_DIR } = {}) {
  const file = snapshotPath(name, dir);
  if (!fs.existsSync(file)) return { ok: false, reason: 'not_found', file };
  const raw = fs.readFileSync(file, 'utf8');
  const data = JSON.parse(raw);
  const world = DigitalEarth.fromJSON(data);
  return { ok: true, world, file, meta: data.meta ?? null };
}

export function listSnapshots(dir = DEFAULT_DIR) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir)
    .filter((f) => f.endsWith('.dews.json'))
    .map((f) => {
      const full = path.join(dir, f);
      const stat = fs.statSync(full);
      let meta = null;
      try {
        const parsed = JSON.parse(fs.readFileSync(full, 'utf8'));
        meta = parsed.meta ?? null;
      } catch { /* snapshot corrupto: se lista igual */ }
      return { name: f.replace('.dews.json', ''), file: full, bytes: stat.size, modified: stat.mtime.toISOString(), meta };
    })
    .sort((a, b) => (a.modified < b.modified ? 1 : -1));
}

export function deleteSnapshot({ name = 'world', dir = DEFAULT_DIR } = {}) {
  const file = snapshotPath(name, dir);
  if (!fs.existsSync(file)) return { ok: false, reason: 'not_found' };
  fs.unlinkSync(file);
  return { ok: true };
}

// Autoguardado: guarda cada N ticks simulados sin bloquear el bucle.
export function createAutosaver(world, { name = 'autosave', dir = DEFAULT_DIR, everyTicks = 1440 } = {}) {
  let lastSavedTick = -1;
  return function maybeSave() {
    const tick = world.clock.tick;
    if (tick < lastSavedTick + everyTicks) return null;
    if (tick === 0) return null;
    lastSavedTick = tick;
    try {
      return saveSnapshot(world, { name, dir });
    } catch (err) {
      return { ok: false, reason: 'write_failed', error: String(err) };
    }
  };
}
