import assert from 'node:assert/strict';
import test from 'node:test';
import type { Material, Wall } from '../generated/project.ts';
import { coverageFixture } from './coverageFixture.ts';
import {
  coverageClassColor,
  coverageClassLabel,
  deviceIconKind,
  materialVisualStyle,
  sampleCoverageCell,
  snapWallEndpoint,
} from './planVisuals.ts';

function makeMaterial(id: string, name: string, loss24 = 3): Material {
  return {
    id,
    name,
    loss_db_24ghz: loss24,
    loss_db_5ghz: loss24 + 2,
    extra_loss_db_per_cm: 0,
    evidence: 'Test fixture',
  };
}

function makeWall(id: string, x1: number, y1: number, x2: number, y2: number): Wall {
  return {
    id,
    start: { x: x1, y: y1, z: 0 },
    end: { x: x2, y: y2, z: 0 },
    height_m: 2.6,
    thickness_m: 0.12,
    material_id: 'drywall',
  };
}

test('sampleCoverageCell returns exact cell values inside the grid and null outside', () => {
  const { result } = coverageFixture();
  result.parameters.grid = {
    origin_x_m: 1,
    origin_y_m: 2,
    width_m: 2,
    depth_m: 2,
    resolution_m: 1,
    height_m: 1.4,
  };
  result.columns = 2;
  result.rows = 2;
  result.cells = {
    forward_dbm: [-55, -68, -72, null],
    reverse_dbm: [-60, -75, -80, null],
    forward_margin_db: [25, 12, 8, null],
    reverse_margin_db: [20, 5, -2, null],
    status: ['computed', 'computed', 'computed', 'not-computed'],
    coverage_class: ['favourable', 'marginal', 'insufficient', 'no-data'],
  };

  const c00 = sampleCoverageCell(result, 1.2, 2.3);
  assert.ok(c00);
  assert.equal(c00.column, 0);
  assert.equal(c00.row, 0);
  assert.equal(c00.forward_dbm, -55);
  assert.equal(c00.reverse_dbm, -60);
  assert.equal(c00.forward_margin_db, 25);
  assert.equal(c00.reverse_margin_db, 20);
  assert.equal(c00.limiting_margin_db, 20);
  assert.equal(c00.coverage_class, 'favourable');
  assert.equal(c00.status, 'computed');

  const c10 = sampleCoverageCell(result, 2.9, 2.1);
  assert.ok(c10);
  assert.equal(c10.column, 1);
  assert.equal(c10.row, 0);
  assert.equal(c10.coverage_class, 'marginal');
  assert.equal(c10.limiting_margin_db, 5);

  const c01 = sampleCoverageCell(result, 1.5, 3.5);
  assert.ok(c01);
  assert.equal(c01.coverage_class, 'insufficient');
  assert.equal(c01.limiting_margin_db, -2);

  const c11 = sampleCoverageCell(result, 2.5, 3.5);
  assert.ok(c11);
  assert.equal(c11.status, 'not-computed');
  assert.equal(c11.coverage_class, 'no-data');
  assert.equal(c11.limiting_margin_db, null);

  assert.equal(sampleCoverageCell(result, 0.99, 2.5), null);
  assert.equal(sampleCoverageCell(result, 1.5, 1.99), null);
  assert.equal(sampleCoverageCell(result, 3.0, 2.5), null);
  assert.equal(sampleCoverageCell(result, 1.5, 4.0), null);
  assert.equal(sampleCoverageCell(result, Number.NaN, 2.5), null);
});

test('sampleCoverageCell tolerates legacy saved maps without coverage_class', () => {
  const { result } = coverageFixture();
  const sample = sampleCoverageCell(result, 2.5, -2.9);
  assert.ok(sample);
  assert.equal(sample.forward_dbm, -70);
  assert.equal(sample.reverse_dbm, -80);
  assert.equal(sample.coverage_class, null);
  assert.equal(sample.status, 'partial');
});

test('materialVisualStyle distinguishes concrete, brick, wood, glass, drywall, and metal', () => {
  const concrete = materialVisualStyle(makeMaterial('concrete', 'Hormigón armado', 14));
  const brick = materialVisualStyle(makeMaterial('brick', 'Ladrillo hueco', 7));
  const wood = materialVisualStyle(makeMaterial('wood', 'Puerta de madera', 3));
  const glass = materialVisualStyle(makeMaterial('glass', 'Vidrio doble', 2));
  const drywall = materialVisualStyle(makeMaterial('drywall', 'Tabique pladur', 3));
  const metal = materialVisualStyle(makeMaterial('steel', 'Chapa metálica', 20));

  assert.equal(concrete.kind, 'concrete');
  assert.equal(brick.kind, 'brick');
  assert.equal(wood.kind, 'wood');
  assert.equal(glass.kind, 'glass');
  assert.ok(glass.opacity < 1);
  assert.equal(drywall.kind, 'drywall');
  assert.equal(metal.kind, 'metal');

  const strokes = new Set([concrete.stroke, brick.stroke, wood.stroke, glass.stroke, drywall.stroke, metal.stroke]);
  assert.equal(strokes.size, 6);

  // Loss-based fallback for unnamed custom material
  assert.equal(materialVisualStyle(makeMaterial('custom-heavy', 'Bloque especial', 12)).kind, 'concrete');
  assert.equal(materialVisualStyle(makeMaterial('custom-mid', 'Muro compuesto', 6.5)).kind, 'brick');
  assert.equal(materialVisualStyle(makeMaterial('custom-light', 'Panel interior', 2)).kind, 'drywall');
});

test('deviceIconKind classifies Spanish and English device names and roles', () => {
  assert.equal(deviceIconKind({ role: 'access-point', name: 'Salón' }), 'router');
  assert.equal(deviceIconKind({ role: 'controller', name: 'Coordinador Zigbee' }), 'router');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Cámara entrada' }), 'camera');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Front Doorbell Camera' }), 'camera');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Termostato salón' }), 'thermostat');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Hallway Thermostat' }), 'thermostat');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Enchufe cocina' }), 'plug');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Smart Plug TV' }), 'plug');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Detector de humo' }), 'smoke');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Kitchen Smoke Sensor' }), 'smoke');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Sensor ventana' }), 'sensor');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Window contact' }), 'sensor');
  assert.equal(deviceIconKind({ role: 'endpoint', name: 'Dispositivo 1' }), 'generic');
});

test('snapWallEndpoint snaps to nearby wall vertices, locks 45-degree angles, and snaps to 0.1 m otherwise', () => {
  const existingWalls = [makeWall('w1', 4.25, 3.75, 8.0, 3.75)];
  const origin = { x: 0, y: 0, z: 0 };

  // Within 0.3 m of (4.25, 3.75) -> exact vertex snap
  assert.deepEqual(
    snapWallEndpoint({ x: 4.1, y: 3.9, z: 0 }, origin, existingWalls, false),
    { x: 4.25, y: 3.75, z: 0 },
  );

  // Far from vertices, no angle lock -> 0.1 m grid snap
  assert.deepEqual(
    snapWallEndpoint({ x: 2.34, y: 1.67, z: 0 }, origin, existingWalls, false),
    { x: 2.3, y: 1.7, z: 0 },
  );

  // Angle lock near 0 degrees (horizontal) -> exact Y of otherEnd
  assert.deepEqual(
    snapWallEndpoint({ x: 5.04, y: 1.48, z: 0 }, { x: 1.25, y: 1.25, z: 0 }, [], true),
    { x: 5.0, y: 1.25, z: 0 },
  );

  // Angle lock near 90 degrees (vertical) -> exact X of otherEnd
  assert.deepEqual(
    snapWallEndpoint({ x: 1.4, y: 5.64, z: 0 }, { x: 1.25, y: 1.25, z: 0 }, [], true),
    { x: 1.25, y: 5.6, z: 0 },
  );

  // Angle lock near 45 degrees -> exact equal deltas on X and Y
  const diag = snapWallEndpoint({ x: 3.12, y: 2.92, z: 0 }, { x: 1, y: 1, z: 0 }, [], true);
  assert.equal(diag.x - 1, diag.y - 1);
  assert.equal(diag.x, 3);
  assert.equal(diag.y, 3);
});

test('coverageClassColor and coverageClassLabel return semantic accessible values', () => {
  assert.equal(coverageClassColor('favourable'), '#2ea06b');
  assert.equal(coverageClassColor('marginal'), '#d99b26');
  assert.equal(coverageClassColor('insufficient'), '#d9534f');
  assert.equal(coverageClassColor('no-data'), '#64748b');
  assert.equal(coverageClassColor(null), '#64748b');
  assert.equal(coverageClassColor(undefined), '#64748b');

  assert.equal(coverageClassLabel('favourable'), 'Favorable');
  assert.equal(coverageClassLabel('marginal'), 'Marginal');
  assert.equal(coverageClassLabel('insufficient'), 'Insuficiente');
  assert.equal(coverageClassLabel('no-data'), 'Sin datos');
  assert.equal(coverageClassLabel(null), 'Sin datos');
});
