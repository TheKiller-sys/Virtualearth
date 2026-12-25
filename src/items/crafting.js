import { ITEMS } from './items.js';
import { hasItems, consume, addItem, countItem } from './inventory.js';

// Recetas de fabricación. Cada una consume tiempo y recursos.
// 'tools' indica la herramienta mínima necesaria (opcional).

export const RECIPES = {
  wooden_spear: {
    id: 'wooden_spear', output: 'wooden_spear', quantity: 1,
    inputs: { wood: 2, fiber: 2 },
    ticks: 40, requiresTool: null,
    description: 'Lanza para cazar a distancia corta.',
  },
  stone_axe: {
    id: 'stone_axe', output: 'stone_axe', quantity: 1,
    inputs: { wood: 2, stone: 2, fiber: 1 },
    ticks: 60, requiresTool: null,
  },
  stone_pickaxe: {
    id: 'stone_pickaxe', output: 'stone_pickaxe', quantity: 1,
    inputs: { wood: 2, stone: 3, fiber: 1 },
    ticks: 70, requiresTool: null,
  },
  iron_knife: {
    id: 'iron_knife', output: 'iron_knife', quantity: 1,
    inputs: { iron: 1, wood: 1 },
    ticks: 90, requiresTool: 'stone_axe',
  },
  torch: {
    id: 'torch', output: 'torch', quantity: 1,
    inputs: { wood: 1, fiber: 1 },
    ticks: 20, requiresTool: null,
  },
  door: {
    id: 'door', output: 'door', quantity: 1,
    inputs: { wood: 4 },
    ticks: 80, requiresTool: 'stone_axe',
  },
  window: {
    id: 'window', output: 'window', quantity: 1,
    inputs: { wood: 2, fiber: 1 },
    ticks: 60, requiresTool: 'stone_axe',
  },
  berries_bundle: {
    id: 'berries_bundle', output: 'berries', quantity: 2,
    inputs: { fiber: 1 },
    ticks: 20, requiresTool: null,
    description: 'Empaqueta bayas recolectadas.',
    requiresItem: 'berries',
  },
};

export function recipeAvailability(inv, recipe) {
  if (!recipe) return { ok: false, reason: 'unknown_recipe' };
  if (!hasItems(inv, recipe.inputs)) return { ok: false, reason: 'missing_inputs', missing: missingInputs(inv, recipe) };
  if (recipe.requiresItem && countItem(inv, recipe.requiresItem) < 1) {
    return { ok: false, reason: 'missing_item', item: recipe.requiresItem };
  }
  return { ok: true };
}

function missingInputs(inv, recipe) {
  const out = {};
  for (const [id, qty] of Object.entries(recipe.inputs)) {
    const have = countItem(inv, id);
    if (have < qty) out[id] = { need: qty, have };
  }
  return out;
}

// dryRun = true valida sin consumir.
export function craft(inv, recipe, dryRun = false) {
  const check = recipeAvailability(inv, recipe);
  if (!check.ok) return check;
  if (dryRun) return { ok: true, itemId: recipe.output, quantity: recipe.quantity };

  consume(inv, recipe.inputs);
  const res = addItem(inv, recipe.output, recipe.quantity);
  if (!res.ok) {
    // No cabe en el inventario: devuelve los materiales.
    for (const [id, qty] of Object.entries(recipe.inputs)) addItem(inv, id, qty);
    return { ok: false, reason: 'inventory_full' };
  }
  return { ok: true, itemId: recipe.output, quantity: recipe.quantity, name: ITEMS[recipe.output]?.name };
}

export function availableRecipes(inv) {
  return Object.values(RECIPES).map((r) => ({
    id: r.id,
    output: r.output,
    name: ITEMS[r.output]?.name ?? r.output,
    ticks: r.ticks,
    canCraft: recipeAvailability(inv, r).ok,
    inputs: r.inputs,
  }));
}
