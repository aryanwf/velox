import { describe, expect, it } from 'vitest';
import { defaultVehicleConfig } from '../../src/core/vehicleConfig';
import { createGarage } from '../../src/game/career/garage';
import { parseSave, SAVE_VERSION } from '../../src/game/save';
import { readSaveFile, writeSaveFile } from '../../src/game/saveFile';
import { parsePreferences } from '../../src/core/preferences';

const price = (garage: ReturnType<typeof createGarage>, slot: string, id: string) => garage.view.parts.find((p) => p.slot === slot && p.id === id)!.price;

describe('wheels in the garage', () => {
  it('sells designs, tyres and the larger size once for all cars; what a car comes with is free', () => {
    const save = parseSave({ version: SAVE_VERSION, credits: 100_000 });
    const garage = createGarage(save, () => {});
    const { actions } = garage;
    expect(price(garage, 'rims', 'stock')).toBeNull();
    expect(price(garage, 'rimSize', 'stock')).toBeNull();
    for (const [slot, id] of [['rims', 'classic'], ['rimSize', 'large'], ['tyres', 'slick']] as const) {
      expect(price(garage, slot, id)).toBe(900);
      expect(actions.buyPart(slot, id)).toBe(true);
      expect(price(garage, slot, id)).toBeNull();
    }
    expect(save.credits).toBe(100_000 - 2700);
    expect(actions.buyCar('gt')).toBe(true);
    for (const [slot, id] of [['rims', 'classic'], ['rimSize', 'large'], ['tyres', 'slick']] as const) expect(price(garage, slot, id)).toBeNull();
    expect(price(garage, 'rims', 'star')).toBe(900);
    expect(actions.buyCar('hatch')).toBe(true);
    // The hatch comes on rally tyres; on another car they have to be bought.
    expect(price(garage, 'tyres', 'rally')).toBeNull();
    actions.selectCar('gt');
    expect(price(garage, 'tyres', 'rally')).toBe(900);
  });

  it('keeps each car’s wheels, also through export and import', () => {
    const save = parseSave({ version: SAVE_VERSION, credits: 100_000 });
    const { actions, view } = createGarage(save, () => {});
    const config = structuredClone(view.config);
    config.parts.rims = 'mesh';
    config.parts.rimSize = 'large';
    config.wheelPaint = { rim: { color: '#8a5a32', finish: 'gloss' }, caliper: '#e0b21c' };
    actions.saveConfig(config);
    actions.buyCar('gt');
    expect(view.config).toEqual(defaultVehicleConfig('gt'));
    const file = readSaveFile(writeSaveFile(save, parsePreferences({})));
    if (typeof file === 'string') throw new Error(file);
    expect(file.save.cars.h7!.config).toEqual(config);
    expect(file.save.cars.gt!.config).toEqual(defaultVehicleConfig('gt'));
  });

  it('leaves the wheels of an old save as they were', () => {
    const { parts, wheelPaint, ...old } = defaultVehicleConfig('hatch');
    const { rimSize, ...before } = parts;
    const config = parseSave({ version: SAVE_VERSION, model: 'hatch', cars: { hatch: { config: { ...old, parts: before } } } }).cars.hatch!.config;
    expect(config.parts).toEqual(parts);
    expect(config.wheelPaint).toEqual(wheelPaint);
    expect(rimSize).toBe('stock');
  });
});
