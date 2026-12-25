// Catálogo de objetos, materiales y recursos.
// Cada objeto tiene propiedades físicas reales: masa, volumen, dureza,
// conductividad térmica, valor nutritivo, si es combustible, etc.

export const ITEMS = {
  wood: {
    id: 'wood', name: 'Madera', category: 'material',
    massKg: 2.5, volumeL: 4, hardness: 0.4, flammable: true, burnKj: 16000,
    thermalConductivity: 0.12, nutritionKj: 0, waterMl: 0,
  },
  stone: {
    id: 'stone', name: 'Piedra', category: 'material',
    massKg: 6, volumeL: 2.5, hardness: 0.7, flammable: false,
    thermalConductivity: 1.8, nutritionKj: 0, waterMl: 0,
  },
  iron: {
    id: 'iron', name: 'Hierro', category: 'mineral',
    massKg: 7.8, volumeL: 1.2, hardness: 0.85, flammable: false,
    thermalConductivity: 60, nutritionKj: 0, waterMl: 0, smeltTempC: 1538,
  },
  copper: {
    id: 'copper', name: 'Cobre', category: 'mineral',
    massKg: 8.9, volumeL: 1.1, hardness: 0.7, flammable: false,
    thermalConductivity: 380, nutritionKj: 0, waterMl: 0, smeltTempC: 1085,
  },
  coal: {
    id: 'coal', name: 'Carbón', category: 'mineral',
    massKg: 1.5, volumeL: 1.5, hardness: 0.3, flammable: true, burnKj: 24000,
    thermalConductivity: 0.2, nutritionKj: 0, waterMl: 0,
  },
  clay: {
    id: 'clay', name: 'Arcilla', category: 'material',
    massKg: 2.3, volumeL: 1.5, hardness: 0.2, flammable: false,
    thermalConductivity: 0.8, nutritionKj: 0, waterMl: 0,
  },
  fiber: {
    id: 'fiber', name: 'Fibra vegetal', category: 'material',
    massKg: 0.2, volumeL: 0.4, hardness: 0.1, flammable: true, burnKj: 6000,
    thermalConductivity: 0.05, nutritionKj: 0, waterMl: 0,
  },
  leather: {
    id: 'leather', name: 'Cuero', category: 'material',
    massKg: 0.8, volumeL: 1, hardness: 0.25, flammable: true, burnKj: 12000,
    thermalConductivity: 0.14, nutritionKj: 0, waterMl: 0,
  },
  // --- Comida y bebida -----------------------------------------------------
  water_flask: {
    id: 'water_flask', name: 'Odre de agua', category: 'drink',
    massKg: 1.2, volumeL: 1.2, hardness: 0.1, flammable: false,
    nutritionKj: 0, waterMl: 1000,
  },
  berries: {
    id: 'berries', name: 'Bayas', category: 'food', perishable: true,
    massKg: 0.06, volumeL: 0.1, hardness: 0.05, flammable: false,
    nutritionKj: 180, waterMl: 60, freshnessTicks: 1440 * 4, spoilTo: 'decay',
  },
  meat_raw: {
    id: 'meat_raw', name: 'Carne cruda', category: 'food', perishable: true,
    massKg: 0.5, volumeL: 0.6, hardness: 0.05, flammable: false,
    nutritionKj: 1400, waterMl: 180, risk: 0.25, freshnessTicks: 1440 * 2, spoilTo: 'decay',
  },
  meat_cooked: {
    id: 'meat_cooked', name: 'Carne asada', category: 'food', perishable: true,
    massKg: 0.38, volumeL: 0.5, hardness: 0.05, flammable: false,
    nutritionKj: 1700, waterMl: 120, risk: 0.01, freshnessTicks: 1440 * 3, spoilTo: 'decay',
  },
  mushroom_food: {
    id: 'mushroom_food', name: 'Hongo comestible', category: 'food', perishable: true,
    massKg: 0.05, volumeL: 0.08, hardness: 0.05, flammable: false,
    nutritionKj: 90, waterMl: 70, freshnessTicks: 1440 * 2, spoilTo: 'decay',
  },
  seeds: {
    id: 'seeds', name: 'Semillas', category: 'food',
    massKg: 0.02, volumeL: 0.05, hardness: 0.05, flammable: true,
    nutritionKj: 120, waterMl: 10,
  },
  decay: {
    id: 'decay', name: 'Materia en descomposición', category: 'material',
    massKg: 0.4, volumeL: 0.5, hardness: 0.02, flammable: false,
    nutritionKj: 20, waterMl: 100, risk: 0.6,
  },
  // --- Herramientas --------------------------------------------------------
  wooden_spear: {
    id: 'wooden_spear', name: 'Lanza de madera', category: 'tool',
    massKg: 1.4, volumeL: 3, hardness: 0.4, flammable: true, burnKj: 9000,
    tool: { use: 'hunt', power: 0.45, durability: 600 }, damageBonus: 0.3,
  },
  stone_axe: {
    id: 'stone_axe', name: 'Hacha de piedra', category: 'tool',
    massKg: 2.2, volumeL: 2, hardness: 0.6, flammable: false,
    tool: { use: 'cut', power: 0.6, durability: 900 }, damageBonus: 0.25,
  },
  stone_pickaxe: {
    id: 'stone_pickaxe', name: 'Pico de piedra', category: 'tool',
    massKg: 2.6, volumeL: 2, hardness: 0.75, flammable: false,
    tool: { use: 'mine', power: 0.7, durability: 1000 }, damageBonus: 0.35,
  },
  iron_knife: {
    id: 'iron_knife', name: 'Cuchillo de hierro', category: 'tool',
    massKg: 0.3, volumeL: 0.4, hardness: 0.9, flammable: false,
    tool: { use: 'cut', power: 1.0, durability: 2400 }, damageBonus: 0.6,
  },
  torch: {
    id: 'torch', name: 'Antorcha', category: 'tool',
    massKg: 0.4, volumeL: 0.6, hardness: 0.1, flammable: true, burnKj: 8000,
    tool: { use: 'light', power: 0.5, durability: 480 }, lightRadius: 6,
  },
  // --- Estructuras ---------------------------------------------------------
  door: {
    id: 'door', name: 'Puerta', category: 'component',
    massKg: 12, volumeL: 40, hardness: 0.4, flammable: true,
  },
  window: {
    id: 'window', name: 'Ventana', category: 'component',
    massKg: 5, volumeL: 20, hardness: 0.3, flammable: true,
  },
};

export const ITEM_IDS = Object.keys(ITEMS);

export function itemInfo(id) {
  return ITEMS[id] ?? null;
}

export function isEdible(id) {
  const info = ITEMS[id];
  return !!info && (info.nutritionKj ?? 0) > 0;
}

export function isDrink(id) {
  const info = ITEMS[id];
  return !!info && (info.waterMl ?? 0) > 0 && (info.nutritionKj ?? 0) === 0;
}

export function burnEnergy(id, quantity = 1) {
  const info = ITEMS[id];
  if (!info || !info.flammable) return 0;
  return (info.burnKj ?? 0) * quantity;
}
