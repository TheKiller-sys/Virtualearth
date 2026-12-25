// Cliente de render top-down de Digital Earth. Sin build: ES modules nativos.
// El render es opcional: el mundo sigue simulándose aunque nadie mire.

const canvas = document.getElementById('view');
const ctx = canvas.getContext('2d', { alpha: false });
const hud = document.getElementById('hud');

let snapshot = null;
let live = null;
let layerImage = null;
let layerName = 'biome';
let zoom = 3;
let camX = 0;
let camY = 0;
let dragging = false;
let dragStart = null;
let lastDrag = null;
let followHumans = true;

const BIOME_COLORS = [
  '#1a4e82', '#0c2a52', '#d6c794', '#3a7aa8', '#488eba', '#8a9585', '#2e593f',
  '#387036', '#769c4e', '#b09852', '#d4ba7a', '#1e6a2c', '#746e68', '#e2e8ec',
  '#4a5c3e', '#483a38',
];
const BIOME_LEGEND = [
  ['Océano', '#1a4e82'], ['Profundo', '#0c2a52'], ['Playa', '#d6c794'], ['Río/Lago', '#3a7aa8'],
  ['Tundra', '#8a9585'], ['Taiga', '#2e593f'], ['Bosque', '#387036'], ['Pradera', '#769c4e'],
  ['Sabana', '#b09852'], ['Desierto', '#d4ba7a'], ['Selva', '#1e6a2c'], ['Montaña', '#746e68'],
  ['Nieve', '#e2e8ec'], ['Pantano', '#4a5c3e'], ['Volcánico', '#483a38'],
];

// --- Utilidades ------------------------------------------------------------

function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  return res.json();
}

// --- Carga de capas --------------------------------------------------------

async function loadLayers() {
  const data = await api('/api/world/layers');
  if (!data.ok) return;
  snapshot = data;

  const w = data.width;
  const h = data.height;
  const rgb = new Uint8ClampedArray(w * h * 4);

  const biome = b64ToBytes(data.biome);
  const elev = b64ToBytes(data.elevation);
  const temp = b64ToBytes(data.temperature);
  const veg = b64ToBytes(data.vegetation);
  const snow = b64ToBytes(data.snow);
  const fire = b64ToBytes(data.fire);
  const cloud = b64ToBytes(data.cloud);
  const water = b64ToBytes(data.water);
  const fresh = b64ToBytes(data.fresh);

  for (let i = 0; i < w * h; i++) {
    let r, g, b;
    const e = elev[i];

    switch (layerName) {
      case 'temperature': {
        // Azul (frío) -> rojo (calor)
        const t = temp[i] / 255;
        r = Math.round(255 * Math.min(1, t * 1.6));
        g = Math.round(255 * Math.min(1, 1 - Math.abs(t - 0.5) * 2) * 0.75);
        b = Math.round(255 * Math.max(0, 1 - t * 1.6));
        break;
      }
      case 'elevation': {
        const v = e;
        r = g = b = Math.round(v * 255);
        break;
      }
      case 'vegetation': {
        const v = veg[i] / 255;
        r = Math.round(40 + v * 40);
        g = Math.round(60 + v * 170);
        b = Math.round(30 + v * 30);
        break;
      }
      case 'water': {
        const dep = water[i] / 255;
        const isWater = e < 106 || fresh[i] === 1;
        if (isWater) {
          r = Math.round(20 + 30 * (1 - dep));
          g = Math.round(70 + 60 * (1 - dep));
          b = Math.round(120 + 90 * (1 - dep));
        } else {
          r = g = b = Math.round(20 + e * 0.35);
        }
        break;
      }
      default: {
        const base = BIOME_COLORS[biome[i]] ?? '#1a4e82';
        r = parseInt(base.slice(1, 3), 16);
        g = parseInt(base.slice(3, 5), 16);
        b = parseInt(base.slice(5, 7), 16);
        // Sombreado por elevación
        const shade = 0.82 + (e / 255) * 0.45;
        r = Math.min(255, r * shade);
        g = Math.min(255, g * shade);
        b = Math.min(255, b * shade);
        // Nieve
        const sn = snow[i] / 255;
        if (sn > 0.02) {
          r = r + (240 - r) * sn * 0.85;
          g = g + (245 - g) * sn * 0.85;
          b = b + (250 - b) * sn * 0.85;
        }
        // Nubes
        const cl = cloud[i] / 255;
        if (cl > 0.01) {
          r = r + (255 - r) * cl * 0.55;
          g = g + (255 - g) * cl * 0.55;
          b = b + (255 - b) * cl * 0.55;
        }
        // Fuego
        const fi = fire[i] / 255;
        if (fi > 0.02) {
          r = r + (255 - r) * fi;
          g = g + (140 - g) * fi;
          b = b + (40 - b) * fi;
        }
        break;
      }
    }

    const o = i * 4;
    rgb[o] = r;
    rgb[o + 1] = g;
    rgb[o + 2] = b;
    rgb[o + 3] = 255;
  }

  const off = document.createElement('canvas');
  off.width = w;
  off.height = h;
  off.getContext('2d').putImageData(new ImageData(rgb, w, h), 0, 0);
  layerImage = off;

  if (followHumans && snapshot.humans?.length) {
    const alive = snapshot.humans.filter((h) => h.alive);
    const h = alive[0] ?? snapshot.humans[0];
    camX = h.x - canvas.width / (2 * zoom);
    camY = h.y - canvas.height / (2 * zoom);
  }
  draw();
}

// --- Render ----------------------------------------------------------------

function draw() {
  if (!snapshot || !layerImage) return;
  const w = snapshot.width;
  const h = snapshot.height;
  const ent = live ?? snapshot;

  ctx.imageSmoothingEnabled = false;
  ctx.fillStyle = '#06090c';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const sx = Math.max(0, Math.floor(camX));
  const sy = Math.max(0, Math.floor(camY));
  const sw = Math.min(w - sx, Math.ceil(canvas.width / zoom) + 1);
  const sh = Math.min(h - sy, Math.ceil(canvas.height / zoom) + 1);
  if (sw <= 0 || sh <= 0) return;

  ctx.drawImage(layerImage, sx, sy, sw, sh, 0, 0, sw * zoom, sh * zoom);

  const toScreen = (x, y) => [(x - sx) * zoom, (y - sy) * zoom];

  // Paleta por especie animal (para distinguir depredadores de presas).
  const ANIMAL_COLORS = {
    WOLF: '#d94b4b', FOX: '#e08a3c', EAGLE: '#c25a2a', SNAKE: '#7ac943',
    DEER: '#c9a86a', RABBIT: '#d8c9a0', GOAT: '#b4a488', CHICKEN: '#e8dcb5',
  };

  // Animales
  for (const a of ent.animals ?? []) {
    if (a.x < sx - 2 || a.y < sy - 2 || a.x > sx + sw + 2 || a.y > sy + sh + 2) continue;
    const [px, py] = toScreen(a.x, a.y);
    ctx.fillStyle = a.h ? '#ff5b5b' : (ANIMAL_COLORS[a.sp] ?? 'rgba(255,210,90,0.9)');
    const s = Math.max(1.5, zoom * 0.42);
    ctx.fillRect(px - s / 2, py - s / 2, s, s);
  }

  // Estructuras
  for (const s of ent.structures ?? []) {
    const [px, py] = toScreen(s.x, s.y);
    if (px < -20 || py < -20 || px > canvas.width + 20 || py > canvas.height + 20) continue;
    ctx.fillStyle = s.lit ? '#ff9a3c' : '#9aa7b4';
    ctx.strokeStyle = '#000';
    ctx.lineWidth = 1;
    ctx.fillRect(px - zoom * 0.5, py - zoom * 0.5, zoom, zoom);
    ctx.strokeRect(px - zoom * 0.5, py - zoom * 0.5, zoom, zoom);
  }

  // Humanos
  for (const hum of ent.humans ?? []) {
    const [px, py] = toScreen(hum.x, hum.y);
    if (px < -40 || py < -40 || px > canvas.width + 40 || py > canvas.height + 40) continue;
    const r = Math.max(3, zoom * 0.9);
    if (!hum.alive) {
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fillStyle = '#8a2b33';
      ctx.fill();
      continue;
    }
    // Halo: color de linaje genético; verde brillante si tiene cerebro externo.
    ctx.beginPath();
    ctx.arc(px, py, r + 2.5, 0, Math.PI * 2);
    ctx.fillStyle = hum.brainConnected ? '#35e07f' : (hum.color ?? '#8ea4b8');
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = '#08120c';
    ctx.stroke();
    // Cuerpo
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fillStyle = hum.pregnant ? '#ffd1e8' : (hum.hurt ? '#ff8a8a' : '#f4f8ff');
    ctx.fill();
    // Sexo: marca interna (M azul / F rosa).
    ctx.beginPath();
    ctx.arc(px, py, r * 0.42, 0, Math.PI * 2);
    ctx.fillStyle = hum.sex === 'F' ? '#e05a9a' : '#3a7bd5';
    ctx.fill();
    // Acción en curso: pequeño anillo pulsante.
    if (hum.action) {
      ctx.beginPath();
      ctx.arc(px, py, r + 5 + Math.sin(Date.now() / 200) * 1.2, 0, Math.PI * 2);
      ctx.strokeStyle = hum.action === 'attack' || hum.action === 'attackHuman' ? '#ff4040'
        : hum.action === 'reproduce' ? '#ff7ad0'
        : hum.action === 'eat' ? '#8cff9a'
        : hum.action === 'drink' ? '#59c8ff'
        : hum.action === 'travel' ? '#ffe066' : '#b0b8c4';
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.font = '10px ui-monospace, monospace';
    ctx.fillStyle = '#dff1ff';
    ctx.fillText(`${hum.id.replace('HUMAN_', 'H')}·g${hum.generation ?? 0}`, px + r + 4, py - r - 2);
  }

  // Eventos recientes: destellos sobre el mapa (ataques, nacimientos, muertes).
  const nowTick = ent.tick ?? 0;
  const flashes = [];
  for (const e of ent.events ?? []) {
    const ageTicks = nowTick - (e.tick ?? 0);
    if (ageTicks < 0 || ageTicks > 60) continue;
    if (e.x === undefined || e.y === undefined) continue;
    if (e.type === 'attack' || e.type === 'hunt' || e.type === 'birth' || e.type === 'organism_death' || e.type === 'conception') {
      flashes.push(e);
    }
  }
  for (const e of flashes) {
    const [px, py] = toScreen(e.x, e.y);
    const ageTicks = nowTick - (e.tick ?? 0);
    const life = 1 - ageTicks / 60;
    const rad = Math.max(4, zoom * (0.8 + (1 - life) * 2.5));
    let col = '255,255,255';
    if (e.type === 'attack' || e.type === 'hunt') col = '255,80,80';
    else if (e.type === 'birth') col = '120,255,160';
    else if (e.type === 'conception') col = '255,120,210';
    else if (e.type === 'organism_death') col = '160,160,180';
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(${col},${0.7 * life})`;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    if (e.type === 'birth') {
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = `rgba(120,255,160,${life})`;
      ctx.fillText('nace', px + rad + 2, py);
    } else if (e.type === 'attack') {
      ctx.font = '10px ui-monospace, monospace';
      ctx.fillStyle = `rgba(255,80,80,${life})`;
      ctx.fillText('⚔', px + rad + 2, py);
    }
  }
}

// --- Panel -----------------------------------------------------------------

async function refreshPanel() {
  const [world, humans] = await Promise.all([api('/api/world'), api('/api/humans')]);
  if (world.ok) {
    const d = world.world.clock;
    document.getElementById('clock').innerHTML = `
      <div class="row"><span>Día</span><b>${d.day}</b></div>
      <div class="row"><span>Hora</span><b>${d.clock}</b></div>
      <div class="row"><span>Estación</span><b>${d.seasonEs}</b></div>
      <div class="row"><span>Año ${d.year} · mes ${d.month}</span><b>${d.speed}x</b></div>
      <div class="row"><span>Plantas</span><b>${world.world.populations.plants}</b></div>
      <div class="row"><span>Animales</span><b>${world.world.populations.animals}</b></div>
      <div class="row"><span>Estructuras</span><b>${world.world.structures}</b></div>
      <div class="row"><span>Temp. media</span><b>${world.world.climate ? world.world.climate.meanTemperatureC.toFixed(1) + ' °C' : '—'}</b></div>
    `;
  }

  if (humans.ok) {
    const el = document.getElementById('humans');
    el.innerHTML = humans.humans.map((h) => {
      const i = h.interoception;
      const cls = `human ${h.alive ? '' : 'dead'} ${h.brain?.connected ? 'connected' : ''}`;
      const bar = (v, label) => `
        <div class="row"><span>${label}</span><span>${Math.round(v * 100)}%</span></div>
        <div class="bar"><i style="width:${Math.max(0, Math.min(100, v * 100))}%"></i></div>`;
      const g = h.genome;
      return `
        <div class="${cls}">
          <div class="row"><b>${h.id}</b><span>${h.alive ? h.status : 'MUERTO (' + (h.causeOfDeath ?? '?') + ')'}</span></div>
          <div class="row"><span>edad ${h.ageYears} a · ${h.sex}${h.pregnant ? ' · EMBARAZADA' : ''}</span><span>${h.position.x.toFixed(1)}, ${h.position.y.toFixed(1)}</span></div>
          <div class="row"><span>generación</span><span>g${h.generation ?? 0} · ${g ? g.genes.size.toFixed(2) + '/' + g.genes.strength.toFixed(2) : '—'}</span></div>
          <div class="row"><span>cerebro</span><span>${h.brain?.connected ? h.brain.brainId : 'INSTINTO'}</span></div>
          ${h.action ? `<div class="row"><span>acción</span><span>${h.action.type} (${Math.round(h.action.ticksLeft)})</span></div>` : ''}
          ${bar(i.hunger, 'hambre')}
          ${bar(i.thirst, 'sed')}
          ${bar(i.fatigue, 'fatiga')}
          ${bar(i.energyReserveKj / 42000, 'reserva energética')}
          <div class="row"><span>FC ${Math.round(i.heartRateBpm)} lpm · ${i.coreTemperatureC.toFixed(1)} °C</span><span>SpO₂ ${Math.round(i.oxygenSaturation * 100)}%</span></div>
          <div class="row"><span>glucosa ${i.bloodGlucoseMmol.toFixed(1)} mM</span><span>hidrat. ${Math.round(i.hydration * 100)}%</span></div>
        </div>`;
    }).join('');
  }
}

async function refreshLog() {
  const data = await api(`/api/events?since=${Math.max(0, (snapshot?.tick ?? 0) - 3000)}`);
  if (!data.ok) return;
  const log = document.getElementById('log');
  log.innerHTML = data.events.slice(-40).reverse()
    .map((e) => `<div>t${e.tick} · ${e.type}${e.humanId ? ' · ' + e.humanId : ''}${e.cause ? ' · ' + e.cause : ''}</div>`)
    .join('');
}

// --- Controles -------------------------------------------------------------

const speeds = document.getElementById('speeds');
for (const s of [0, 1, 4, 16, 64, 256]) {
  const b = document.createElement('button');
  b.textContent = s === 0 ? 'PAUSA' : `${s}x`;
  b.onclick = async () => {
    await api('/api/world/time', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(s === 0 ? { paused: true } : { paused: false, speed: s }),
    });
    [...speeds.children].forEach((c) => c.classList.remove('active'));
    b.classList.add('active');
  };
  speeds.appendChild(b);
}

const layersEl = document.getElementById('layers');
for (const name of ['biome', 'elevation', 'temperature', 'vegetation', 'water']) {
  const b = document.createElement('button');
  b.textContent = name;
  if (name === layerName) b.classList.add('active');
  b.onclick = () => {
    layerName = name;
    [...layersEl.children].forEach((c) => c.classList.remove('active'));
    b.classList.add('active');
    loadLayers();
  };
  layersEl.appendChild(b);
}

const legendEl = document.createElement('div');
legendEl.className = 'legend';
legendEl.innerHTML = BIOME_LEGEND.map(([n, c]) => `<span><i class="sw" style="background:${c}"></i>${n}</span>`).join('');
layersEl.appendChild(legendEl);

// Zoom con rueda
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const prevZoom = zoom;
  zoom = Math.max(1, Math.min(20, zoom * (e.deltaY < 0 ? 1.15 : 0.87)));
  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left;
  const my = e.clientY - rect.top;
  camX += mx / prevZoom - mx / zoom;
  camY += my / prevZoom - my / zoom;
  followHumans = false;
  draw();
}, { passive: false });

// Pan con arrastre
canvas.addEventListener('mousedown', (e) => {
  dragging = true;
  dragStart = { x: e.clientX, y: e.clientY, camX, camY };
  canvas.classList.add('dragging');
});
window.addEventListener('mousemove', (e) => {
  if (!dragging) return;
  camX = dragStart.camX - (e.clientX - dragStart.x) / zoom;
  camY = dragStart.camY - (e.clientY - dragStart.y) / zoom;
  followHumans = false;
  draw();
});
window.addEventListener('mouseup', () => {
  dragging = false;
  canvas.classList.remove('dragging');
});

function resize() {
  const stage = document.getElementById('stage');
  canvas.width = stage.clientWidth;
  canvas.height = stage.clientHeight;
  draw();
}
window.addEventListener('resize', resize);

// --- Bucle del cliente -----------------------------------------------------

async function loadLive() {
  const data = await api('/api/world/live');
  if (!data.ok) return;
  live = data;
  if (followHumans) {
    const alive = (data.humans ?? []).filter((h) => h.alive);
    const h = alive[0] ?? (data.humans ?? [])[0];
    if (h) {
      camX = h.x - canvas.width / (2 * zoom);
      camY = h.y - canvas.height / (2 * zoom);
    }
  }
  draw();
  if (data.dna) renderDna(data.dna);
}

function renderDna(dna) {
  const el = document.getElementById('dna');
  if (!el) return;
  const pct = (v) => `${Math.round((v ?? 0) * 100)}%`;
  const mg = dna.meanHumanGenome ?? {};
  const ma = dna.meanAnimalGenome ?? {};
  el.innerHTML = `
    <div class="row"><span>nacimientos</span><b>${dna.births ?? 0}</b></div>
    <div class="row"><span>muertes</span><b>${dna.deaths ?? 0}</b></div>
    <div class="row"><span>mutaciones</span><b>${dna.mutations ?? 0}</b></div>
    <div class="row"><span>máx. generación</span><b>${dna.maxGeneration ?? 0}</b></div>
    <div class="row"><span>diversidad hum.</span><b>${(dna.humanDiversity ?? 0).toFixed(3)}</b></div>
    <div class="row"><span>diversidad anim.</span><b>${(dna.animalDiversity ?? 0).toFixed(3)}</b></div>
    <div class="dna-genes">
      <span>tamaño ${pct(mg.size)}</span>
      <span>fuerza ${pct(mg.strength)}</span>
      <span>velocidad ${pct(mg.speed)}</span>
      <span>fertilidad ${pct(mg.fertility)}</span>
      <span>agresión ${pct(mg.aggression)}</span>
      <span>longevidad ${pct(mg.longevity)}</span>
      <span>toler. frío ${pct(mg.coldTolerance)}</span>
      <span>toler. calor ${pct(mg.heatTolerance)}</span>
    </div>
  `;
}

resize();
await loadLayers();
await refreshPanel();
await loadLive();

// Render en tiempo real: refresco ligero ~4 veces por segundo.
setInterval(loadLive, 250);

// Capas de terreno: refresco pesado menos frecuente.
setInterval(async () => {
  await loadLayers();
  hud.textContent = snapshot
    ? `tick ${snapshot.tick} · día ${snapshot.clock.day} · ${snapshot.clock.clock} · ${snapshot.clock.seasonEs} · ${snapshot.clock.speed}x · capa: ${layerName} · zoom ${zoom.toFixed(1)}`
    : 'cargando…';
}, 3000);

setInterval(refreshPanel, 1200);
setInterval(refreshLog, 2500);
