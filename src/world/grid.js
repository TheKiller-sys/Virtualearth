import { WORLD_CONFIG, BIOME } from './config.js';

// Rejilla del mundo: arrays tipados planos, sin objetos por celda.
// 65536 celdas caben de sobra en memoria y el acceso es O(1).

export class WorldGrid {
  constructor(width = WORLD_CONFIG.width, height = WORLD_CONFIG.height) {
    this.width = width;
    this.height = height;
    this.size = width * height;
    const n = this.size;

    // Geografía
    this.elevation = new Float32Array(n);       // 0..1 normalizado
    this.soilDepth = new Float32Array(n);       // metros de suelo fértil
    this.sediment = new Float32Array(n);        // acumulación transitoria
    this.rockHardness = new Float32Array(n);    // 0..1 resistencia a erosión
    this.cave = new Uint8Array(n);              // 1 = sistema de cuevas bajo la celda
    this.caveCeiling = new Float32Array(n);     // elevación del techo de la cueva
    this.volcanic = new Float32Array(n);        // 0..1 actividad volcánica residual

    // Agua
    this.riverFlow = new Float32Array(n);       // acumulación de flujo (unidades de celda)
    this.waterDepth = new Float32Array(n);      // profundidad de agua en metros
    this.soilWater = new Float32Array(n);       // humedad del suelo 0..1
    this.groundWater = new Float32Array(n);     // acuífero 0..1
    this.isFreshWater = new Uint8Array(n);

    // Clima
    this.temperatureBase = new Float32Array(n); // media anual sin variación diaria
    this.temperature = new Float32Array(n);     // temperatura instantánea °C
    this.airMoisture = new Float32Array(n);     // vapor de columna (kg/m²)
    this.cloud = new Float32Array(n);           // cobertura nubosa 0..1
    this.precip = new Float32Array(n);          // precipitación del paso (mm)
    this.snow = new Float32Array(n);            // espesor de nieve (cm)
    this.windX = new Float32Array(n);
    this.windY = new Float32Array(n);
    this.lightning = new Float32Array(n);       // contador de descargas recientes

    // Biosfera
    this.biome = new Uint8Array(n).fill(BIOME.OCEAN);
    this.vegetation = new Float32Array(n);      // biomasa vegetal 0..1
    this.nutrients = new Float32Array(n);       // fertilidad 0..1
    this.decay = new Float32Array(n);           // materia orgánica en descomposición
    this.fuel = new Float32Array(n);            // combustible disponible
    this.fire = new Float32Array(n);            // intensidad de combustión 0..1
    this.burnScar = new Float32Array(n);        // cicatriz de incendio 0..1
    this.ash = new Float32Array(n);             // ceniza depositada

    // Recursos
    this.mineral = new Uint8Array(n);           // bitmask MINERAL.*
    this.oreGrade = new Float32Array(n);        // ley del yacimiento 0..1

    // Auxiliares
    this.coastDistance = new Float32Array(n);   // tiles hasta el mar (para bioma/pluviosidad)
    this.flowDir = new Int32Array(n);           // índice vecino de drenaje (-1 = sin salida)
  }

  idx(x, y) {
    return y * this.width + x;
  }

  inBounds(x, y) {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  cellFromIndex(i) {
    return { x: i % this.width, y: (i / this.width) | 0 };
  }

  // Vecindad de Moore (8 vecinos) con índices y coordenadas.
  neighbors(i, diagonal = true) {
    const w = this.width;
    const h = this.height;
    const x = i % w;
    const y = (i / w) | 0;
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (!diagonal && dx !== 0 && dy !== 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        out.push(ny * w + nx);
      }
    }
    return out;
  }

  neighborIndices(i, diagonal = true) {
    const w = this.width;
    const h = this.height;
    const x = i % w;
    const y = (i / w) | 0;
    const out = [];
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (!diagonal && dx !== 0 && dy !== 0) continue;
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
        out.push(ny * w + nx);
      }
    }
    return out;
  }

  // Muestreo bilineal para campos continuos (temperatura, humedad).
  sample(field, x, y) {
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const fx = x - x0;
    const fy = y - y0;
    const w = this.width;
    const h = this.height;
    const cx = (v, m) => (v < 0 ? 0 : v >= m ? m - 1 : v);
    const i00 = cx(y0, h) * w + cx(x0, w);
    const i10 = cx(y0, h) * w + cx(x0 + 1, w);
    const i01 = cx(y0 + 1, h) * w + cx(x0, w);
    const i11 = cx(y0 + 1, h) * w + cx(x0 + 1, w);
    const a = field[i00] * (1 - fx) + field[i10] * fx;
    const b = field[i01] * (1 - fx) + field[i11] * fx;
    return a * (1 - fy) + b * fy;
  }

  // Viento interpolado en una posición continua.
  sampleWind(x, y) {
    return { x: this.sample(this.windX, x, y), y: this.sample(this.windY, x, y) };
  }

  elevationAt(x, y) {
    const cx = Math.max(0, Math.min(this.width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.round(y)));
    return this.elevation[cy * this.width + cx];
  }

  biomeAt(x, y) {
    const cx = Math.max(0, Math.min(this.width - 1, Math.round(x)));
    const cy = Math.max(0, Math.min(this.height - 1, Math.round(y)));
    return this.biome[cy * this.width + cx];
  }
}
