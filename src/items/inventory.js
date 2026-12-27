import { ITEMS } from './items.js';

// Inventario: objetos con cantidad, masa y volumen. La capacidad es física.

// Capacidad de acarreo de un adulto: ~45 kg y 60 L es lo que un cuerpo humano
// puede transportar con esfuerzo. Con 22 kg NINGUNA construcción era posible:
// una pared cuesta 6 piedras × 6 kg = 36 kg, así que `canBuild` fallaba siempre
// por `missing_materials` y el cerebro no podía construir nunca.
export function createInventory(capacityKg = 45, capacityL = 60) {
  return { capacityKg, capacityL, items: [], totalMassKg: 0, totalVolumeL: 0 };
}

export function totalMass(inv) {
  let m = 0;
  for (const it of inv.items) {
    const info = ITEMS[it.id];
    m += (info?.massKg ?? 0.1) * it.quantity;
  }
  return Math.round(m * 100) / 100;
}

export function totalVolume(inv) {
  let v = 0;
  for (const it of inv.items) {
    const info = ITEMS[it.id];
    v += (info?.volumeL ?? 0.1) * it.quantity;
  }
  return Math.round(v * 100) / 100;
}

export function canCarry(inv, itemId, quantity = 1) {
  const info = ITEMS[itemId];
  if (!info) return { ok: false, reason: 'unknown_item' };
  const addMass = (info.massKg ?? 0.1) * quantity;
  const addVol = (info.volumeL ?? 0.1) * quantity;
  if (totalMass(inv) + addMass > inv.capacityKg) return { ok: false, reason: 'too_heavy' };
  if (totalVolume(inv) + addVol > inv.capacityL) return { ok: false, reason: 'too_bulky' };
  return { ok: true };
}

export function addItem(inv, itemId, quantity = 1) {
  const info = ITEMS[itemId];
  if (!info) return { ok: false, reason: 'unknown_item' };
  const check = canCarry(inv, itemId, quantity);
  if (!check.ok) return check;

  const existing = inv.items.find((it) => it.id === itemId);
  if (existing) {
    existing.quantity += quantity;
  } else {
    inv.items.push({ id: itemId, quantity, freshnessTicks: info.freshnessTicks ?? null, durability: null });
  }
  inv.totalMassKg = totalMass(inv);
  inv.totalVolumeL = totalVolume(inv);
  return { ok: true, quantity };
}

export function removeItem(inv, itemId, quantity = 1) {
  const idx = inv.items.findIndex((it) => it.id === itemId);
  if (idx < 0) return null;
  const entry = inv.items[idx];
  const info = ITEMS[itemId];
  const take = Math.min(quantity, entry.quantity);
  entry.quantity -= take;
  if (entry.quantity <= 0) inv.items.splice(idx, 1);
  inv.totalMassKg = totalMass(inv);
  inv.totalVolumeL = totalVolume(inv);
  return { id: itemId, quantity: take, name: info?.name ?? itemId };
}

export function countItem(inv, itemId) {
  return inv.items.find((it) => it.id === itemId)?.quantity ?? 0;
}

export function hasItems(inv, needs) {
  for (const [id, qty] of Object.entries(needs)) {
    if (countItem(inv, id) < qty) return false;
  }
  return true;
}

export function consume(inv, needs) {
  if (!hasItems(inv, needs)) return false;
  for (const [id, qty] of Object.entries(needs)) removeItem(inv, id, qty);
  return true;
}

// Degradación de perecederos: el tiempo estropea la comida.
export function stepInventory(inv, dtTicks) {
  let spoiled = 0;
  for (let i = inv.items.length - 1; i >= 0; i--) {
    const it = inv.items[i];
    const info = ITEMS[it.id];
    if (!info?.perishable || it.freshnessTicks <= 0) continue;
    it.freshnessTicks -= dtTicks;
    if (it.freshnessTicks <= 0) {
      const to = info.spoilTo ?? 'decay';
      const qty = it.quantity;
      inv.items.splice(i, 1);
      if (ITEMS[to]) {
        const ex = inv.items.find((x) => x.id === to);
        if (ex) ex.quantity += qty;
        else inv.items.push({ id: to, quantity: qty, freshnessTicks: null, durability: null });
      }
      spoiled += qty;
    }
  }
  if (spoiled) {
    inv.totalMassKg = totalMass(inv);
    inv.totalVolumeL = totalVolume(inv);
  }
  return spoiled;
}

export function listContents(inv) {
  return inv.items.map((it) => ({
    id: it.id,
    name: ITEMS[it.id]?.name ?? it.id,
    quantity: it.quantity,
    massKg: Math.round((ITEMS[it.id]?.massKg ?? 0) * it.quantity * 100) / 100,
    edible: (ITEMS[it.id]?.nutritionKj ?? 0) > 0,
    freshnessTicks: it.freshnessTicks,
  }));
}

export function toJSON(inv) {
  return { capacityKg: inv.capacityKg, capacityL: inv.capacityL, items: inv.items };
}

export function fromJSON(data) {
  const inv = createInventory(data.capacityKg ?? 45, data.capacityL ?? 60);
  inv.items = data.items ?? [];
  inv.totalMassKg = totalMass(inv);
  inv.totalVolumeL = totalVolume(inv);
  return inv;
}
