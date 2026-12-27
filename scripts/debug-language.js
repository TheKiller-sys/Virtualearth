import { DigitalEarth } from '../src/sim/world.js';
import { LanguageSystem } from '../src/brain/language.js';

const calls = { n: 0, noMatch: 0, noSecond: 0, lowScore: 0, ok: 0, scores: [] };
const orig = LanguageSystem.prototype.juxtapose;
LanguageSystem.prototype.juxtapose = function (tick) {
  calls.n++;
  const a = this.bestMatch(0.45);
  if (!a) { calls.noMatch++; return null; }
  const NF = this.current.length;
  const residual = new Float32Array(NF);
  for (let i = 0; i < NF; i++) residual[i] = Math.max(0, Math.min(1, this.current[i] - a.entry.sem[i] * 0.7));
  let second = null; let bestScore = 0;
  for (const e of this.lexicon.values()) {
    if (e.form === a.entry.form || e.strength < 0.08) continue;
    const aff = this.affinity(e.sem, residual);
    if (aff > bestScore) { bestScore = aff; second = e; }
  }
  calls.scores.push(Math.round(bestScore * 100) / 100);
  if (!second) { calls.noSecond++; return null; }
  if (bestScore < 0.15) { calls.lowScore++; return null; }
  calls.ok++;
  return orig.call(this, tick);
};

const w = new DigitalEarth({ seed: 'digital-earth-brain' });
w.init();
for (let n = 0; n < 3600; n += 100) w.step(100);
console.log('llamadas', calls.n, 'sin match', calls.noMatch, 'sin segunda', calls.noSecond, 'score bajo', calls.lowScore, 'ok', calls.ok);
console.log('scores', calls.scores.slice(0, 20));
for (const [id, b] of w.brains.brains) {
  console.log(id, 'saliencia', b.language.salience.toFixed(2), 'lex', b.language.lexicon.size, 'composed', b.language.composed);
  console.log('  estado actual', Array.from(b.language.current).map((v) => v.toFixed(2)).join(','));
}
