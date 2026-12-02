/**
 * Data definitions for goods and buildings. Every good is a physical thing that has to be
 * moved by someone, and how it moves (dragged, carried on a shoulder, in a basket, on a
 * cart) is part of its definition so the renderer can show it.
 */

export type ItemType = 'log' | 'plank' | 'firewood' | 'stone' | 'clay' | 'berries' | 'grain' | 'meat' | 'hide';

export type CarryStyle = 'drag' | 'shoulder' | 'basket' | 'sack' | 'arms';

export interface ItemDef {
  name: string;
  /** How one villager moves it. */
  carry: CarryStyle;
  /** How many units one villager moves per trip. */
  perTrip: number;
  /** Walking speed multiplier while carrying (dragging a log is slow). */
  speed: number;
}

export const ITEMS: Record<ItemType, ItemDef> = {
  log: { name: 'Log', carry: 'drag', perTrip: 1, speed: 0.45 },
  plank: { name: 'Planks', carry: 'shoulder', perTrip: 2, speed: 0.8 },
  firewood: { name: 'Firewood', carry: 'arms', perTrip: 4, speed: 0.85 },
  stone: { name: 'Stone', carry: 'arms', perTrip: 1, speed: 0.6 },
  clay: { name: 'Clay', carry: 'basket', perTrip: 2, speed: 0.75 },
  berries: { name: 'Berries', carry: 'basket', perTrip: 6, speed: 0.95 },
  grain: { name: 'Grain', carry: 'sack', perTrip: 2, speed: 0.75 },
  meat: { name: 'Meat', carry: 'shoulder', perTrip: 2, speed: 0.8 },
  hide: { name: 'Hides', carry: 'shoulder', perTrip: 2, speed: 0.85 },
};

export type Role = 'woodcutter' | 'sawyer' | 'builder' | 'hauler';

export type BuildingKind = 'woodcutter' | 'logYard' | 'sawpit' | 'storehouse' | 'house';

export interface Recipe {
  input: ItemType;
  inputQty: number;
  output: ItemType;
  outputQty: number;
  /** Seconds of work per batch. */
  time: number;
  role: Role;
  /** How many inputs it likes to have queued. */
  inputBuffer: number;
  /** Stops working when this many outputs are waiting to be collected. */
  outputCap: number;
}

export interface BuildingDef {
  name: string;
  /** Footprint in tiles (centred on the building position). */
  w: number;
  h: number;
  /** Materials needed to construct it. */
  cost: Partial<Record<ItemType, number>>;
  /** Seconds of builder work per material unit installed. */
  buildTimePerUnit: number;
  /** Goods it stores, with capacity. */
  stores?: Partial<Record<ItemType, number>>;
  recipe?: Recipe;
  /** Workplace radius in tiles for gatherers (e.g. woodcutters). */
  workRadius?: number;
}

export const BUILDINGS: Record<BuildingKind, BuildingDef> = {
  woodcutter: { name: "Woodcutter's lodge", w: 2, h: 2, cost: { log: 3 }, buildTimePerUnit: 6, workRadius: 22 },
  logYard: { name: 'Log yard', w: 3, h: 2, cost: { log: 2 }, buildTimePerUnit: 4, stores: { log: 16 } },
  sawpit: {
    name: 'Saw pit',
    w: 2,
    h: 2,
    cost: { log: 2 },
    buildTimePerUnit: 5,
    recipe: { input: 'log', inputQty: 1, output: 'plank', outputQty: 4, time: 16, role: 'sawyer', inputBuffer: 2, outputCap: 12 },
  },
  storehouse: {
    name: 'Storehouse',
    w: 3,
    h: 2,
    cost: { log: 4, plank: 4 },
    buildTimePerUnit: 6,
    stores: { plank: 40, firewood: 60, stone: 30, clay: 30, berries: 60, grain: 60, meat: 30, hide: 30 },
  },
  house: { name: 'Timber house', w: 2, h: 2, cost: { log: 4, plank: 6 }, buildTimePerUnit: 7 },
};

/** Total material units in a building's cost. */
export function costTotal(kind: BuildingKind): number {
  return Object.values(BUILDINGS[kind].cost).reduce((a, b) => a + (b ?? 0), 0);
}
