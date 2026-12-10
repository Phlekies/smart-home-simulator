import assert from 'node:assert/strict';
import test from 'node:test';
import type { Device, Material, Point, Project, Radio, Wall } from '../generated/project.ts';
import type { LinkResult, SimulationResult } from '../generated/simulation-result.ts';
import { coverageFixture } from './coverageFixture.ts';
import {
  COVERAGE_COLORS_3D,
  coveragePlaneTransform,
  deviceSummary3D,
  directionalConeParams,
  linkColor3D,
  linkWallIntersections3D,
  material3DPalette,
  sceneBounds3D,
} from './scene3dGeometry.ts';

function wall(
  id: string,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  overrides: Partial<Wall> = {},
): Wall {
  return {
    id,
    start: { x: x1, y: y1, z: 0 },
    end: { x: x2, y: y2, z: 0 },
    height_m: 2.6,
    thickness_m: 0.12,
    material_id: 'drywall',
    door: null,
    ...overrides,
  };
}

function radio(overrides: Partial<Radio> = {}): Radio {
  return {
    id: 'radio-1',
    protocol: 'wifi',
    frequency_hz: 2437000000,
    bandwidth_hz: 20000000,
    channel: 6,
    tx_power_dbm: 15,
    tx_gain_dbi: 3,
    rx_gain_dbi: 3,
    sensitivity_dbm: -80,
    noise_figure_db: 7,
    antenna: 'directional',
    orientation_deg: 0,
    beamwidth_deg: 90,
    pattern_sharpness: 1.8,
    side_lobe_attenuation_db: 18,
    polarization_deg: 0,
    ...overrides,
  };
}

function linkResult(overrides: Partial<LinkResult> = {}): LinkResult {
  return {
    id: 'link-1',
    compatibility: 'radio-compatible',
    status: 'above-threshold',
    forward: null,
    reverse: null,
    reasons: [],
    ...overrides,
  };
}

test('linkWallIntersections3D computes exact 3D crossing coordinates ordered along the ray', () => {
  const a: Point = { x: 0, y: 2, z: 1.0 };
  const b: Point = { x: 10, y: 2, z: 2.0 };
  const walls: Wall[] = [
    wall('far', 7, 0, 7, 5),
    wall('near', 2.5, 0, 2.5, 5),
  ];

  const hits = linkWallIntersections3D(a, b, walls);
  assert.equal(hits.length, 2);
  assert.equal(hits[0].wallId, 'near');
  assert.ok(Math.abs(hits[0].x - 2.5) < 1e-9);
  assert.ok(Math.abs(hits[0].y - 2.0) < 1e-9);
  assert.ok(Math.abs(hits[0].z - 1.25) < 1e-9);
  assert.deepEqual(hits[0].point, { x: hits[0].x, y: hits[0].y, z: hits[0].z });

  assert.equal(hits[1].wallId, 'far');
  assert.ok(Math.abs(hits[1].x - 7.0) < 1e-9);
  assert.ok(Math.abs(hits[1].y - 2.0) < 1e-9);
  assert.ok(Math.abs(hits[1].z - 1.7) < 1e-9);
});

test('linkWallIntersections3D excludes open doors and includes closed or unknown doors', () => {
  const a: Point = { x: 0, y: 5, z: 1.4 };
  const b: Point = { x: 12, y: 5, z: 1.4 };
  const walls: Wall[] = [
    wall('open-door', 3, 2, 3, 8, { door: 'open' }),
    wall('closed-door', 6, 2, 6, 8, { door: 'closed' }),
    wall('unknown-door', 9, 2, 9, 8, { door: 'unknown' }),
  ];

  const hits = linkWallIntersections3D(a, b, walls);
  assert.deepEqual(hits.map(h => h.wallId), ['closed-door', 'unknown-door']);
});

test('linkWallIntersections3D respects vertical wall bounds [start.z, start.z + height_m]', () => {
  const a: Point = { x: 0, y: 0, z: 1.0 };
  const b: Point = { x: 10, y: 0, z: 4.0 };
  const walls: Wall[] = [
    // At x=2 (t=0.2), ray z = 1.6 -> inside [0, 2.5]
    wall('hit-low', 2, -2, 2, 2, { start: { x: 2, y: -2, z: 0 }, end: { x: 2, y: 2, z: 0 }, height_m: 2.5 }),
    // At x=8 (t=0.8), ray z = 3.4 -> above [0, 2.5]
    wall('miss-over', 8, -2, 8, 2, { start: { x: 8, y: -2, z: 0 }, end: { x: 8, y: 2, z: 0 }, height_m: 2.5 }),
    // At x=5 (t=0.5), ray z = 2.5 -> below elevated partition [3.0, 5.0]
    wall('miss-under', 5, -2, 5, 2, { start: { x: 5, y: -2, z: 3.0 }, end: { x: 5, y: 2, z: 3.0 }, height_m: 2.0 }),
  ];

  const hits = linkWallIntersections3D(a, b, walls);
  assert.deepEqual(hits.map(h => h.wallId), ['hit-low']);
  assert.ok(Math.abs(hits[0].z - 1.6) < 1e-9);
});

test('linkWallIntersections3D ignores parallel rays and grazing wall endpoints', () => {
  const a: Point = { x: 0, y: 4, z: 1.4 };
  const b: Point = { x: 10, y: 4, z: 1.4 };
  const walls: Wall[] = [
    wall('collinear', 2, 4, 8, 4),
    wall('graze-free-end', 5, 4, 5, 9),
  ];

  assert.deepEqual(linkWallIntersections3D(a, b, walls), []);
});

test('linkWallIntersections3D counts a straight joint once regardless of drawing direction', () => {
  const a: Point = { x: 0, y: 5, z: 1.2 };
  const b: Point = { x: 10, y: 5, z: 1.2 };
  const walls: Wall[] = [
    wall('north', 5, 0, 5, 5),
    wall('south', 5, 10, 5, 5),
  ];

  const hits = linkWallIntersections3D(a, b, walls);
  assert.equal(hits.length, 1);
  assert.ok(Math.abs(hits[0].x - 5) < 1e-9);
  assert.ok(Math.abs(hits[0].y - 5) < 1e-9);
});

test('material3DPalette differentiates realistic PBR parameters across architectural materials', () => {
  const mk = (id: string, name: string): Material => ({
    id,
    name,
    loss_db_24ghz: 5,
    loss_db_5ghz: 8,
    extra_loss_db_per_cm: 0,
    evidence: 'test',
  });

  const concrete = material3DPalette(mk('concrete', 'Hormigón armado'));
  const brick = material3DPalette(mk('brick', 'Ladrillo'));
  const wood = material3DPalette(mk('wood', 'Madera'));
  const glass = material3DPalette(mk('glass', 'Vidrio'));
  const drywall = material3DPalette(mk('drywall', 'Tabique'));
  const metal = material3DPalette(mk('metal-door', 'Puerta metálica'));

  assert.ok(glass.opacity < 0.5 && glass.roughness < 0.25, 'glass should be translucent and glossy');
  assert.ok(metal.metalness > 0.6 && metal.roughness < 0.45, 'metal should be metallic');
  assert.ok(concrete.roughness > 0.85, 'concrete should be matte/rough');
  assert.notEqual(brick.color, concrete.color);
  assert.notEqual(wood.color, drywall.color);
  assert.notEqual(drywall.color, glass.color);
});

test('linkColor3D maps coverage_class and falls back cleanly to status', () => {
  assert.equal(linkColor3D(undefined), COVERAGE_COLORS_3D['no-data']);
  assert.equal(linkColor3D(linkResult({ coverage_class: 'favourable' })), '#34d399');
  assert.equal(linkColor3D(linkResult({ coverage_class: 'marginal' })), '#fbbf24');
  assert.equal(linkColor3D(linkResult({ coverage_class: 'insufficient' })), '#f87171');
  assert.equal(linkColor3D(linkResult({ coverage_class: 'no-data' })), '#94a3b8');

  // Fallback to status when coverage_class is absent or null
  assert.equal(linkColor3D(linkResult({ coverage_class: null, status: 'above-threshold' })), '#34d399');
  assert.equal(linkColor3D(linkResult({ coverage_class: undefined, status: 'below-threshold' })), '#f87171');
  assert.equal(linkColor3D(linkResult({ coverage_class: undefined, status: 'incompatible' })), '#f87171');
  assert.equal(linkColor3D(linkResult({ coverage_class: undefined, status: 'unverified' })), '#94a3b8');
  assert.equal(linkColor3D(linkResult({ coverage_class: undefined, status: 'unsupported' })), '#94a3b8');
});

test('directionalConeParams returns null for omnidirectional or full-circle radios', () => {
  assert.equal(directionalConeParams(radio({ antenna: 'omnidirectional', beamwidth_deg: 90 })), null);
  assert.equal(directionalConeParams(radio({ antenna: 'directional', beamwidth_deg: 360 })), null);
  assert.equal(directionalConeParams(radio({ antenna: 'directional', beamwidth_deg: 0 })), null);
});

test('directionalConeParams maps orientation_deg accurately into Three.js (X=x, Y=z, Z=y)', () => {
  const rotateLocalPlusX = (yawRad: number): [number, number, number] => [
    Math.cos(yawRad),
    0,
    -Math.sin(yawRad),
  ];

  // 0 deg -> +X in Three.js
  const east = directionalConeParams(radio({ orientation_deg: 0, beamwidth_deg: 90 }));
  assert.ok(east);
  assert.ok(Math.abs(east.beamwidthRad - Math.PI / 2) < 1e-9);
  assert.ok(Math.abs(east.halfAngleRad - Math.PI / 4) < 1e-9);
  const eastVec = rotateLocalPlusX(east.yawRad);
  assert.ok(Math.abs(eastVec[0] - 1) < 1e-9 && Math.abs(eastVec[2]) < 1e-9);

  // 90 deg -> +y in project -> +Z in Three.js
  const south = directionalConeParams(radio({ orientation_deg: 90, beamwidth_deg: 60 }));
  assert.ok(south);
  const southVec = rotateLocalPlusX(south.yawRad);
  assert.ok(Math.abs(southVec[0]) < 1e-9 && Math.abs(southVec[2] - 1) < 1e-9);

  // 225 deg (like demo Security camera pointing towards (-x, -y)) -> (-X, 0, -Z) in Three.js
  const nw = directionalConeParams(radio({ orientation_deg: 225, beamwidth_deg: 120 }));
  assert.ok(nw);
  const nwVec = rotateLocalPlusX(nw.yawRad);
  assert.ok(Math.abs(nwVec[0] + Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(nwVec[2] + Math.SQRT1_2) < 1e-9);
  assert.ok(Math.abs(Math.atan2(nw.coneRadius, nw.coneHeight) - Math.PI / 3) < 1e-9);
});

test('coveragePlaneTransform aligns raster center, elevation and clipped UV window', () => {
  const { result } = coverageFixture();
  // Fixture: origin (2, -3), width 1.2, depth 0.2, resolution 1 -> textureWidth 2, textureHeight 1, height 1.4
  const transform = coveragePlaneTransform(result);
  assert.ok(Math.abs(transform.position[0] - 2.6) < 1e-9);
  assert.ok(Math.abs(transform.position[1] - 1.4) < 1e-9);
  assert.ok(Math.abs(transform.position[2] - (-2.9)) < 1e-9);
  assert.ok(Math.abs(transform.repeat[0] - 0.6) < 1e-9);
  assert.ok(Math.abs(transform.repeat[1] - 0.2) < 1e-9);
  assert.ok(Math.abs(transform.offset[0] - 0) < 1e-9);
  assert.ok(Math.abs(transform.offset[1] - 0.8) < 1e-9);
});

test('deviceSummary3D picks the worst limiting margin and most severe coverage class across incident links', () => {
  const r = radio();
  const ap: Device = { id: 'ap', name: 'Router', role: 'access-point', position: { x: 2, y: 2, z: 1.3 }, radios: [r], evidence: 'test' };
  const sensor: Device = { id: 's1', name: 'Window sensor', role: 'endpoint', position: { x: 8, y: 6, z: 1.4 }, radios: [r], evidence: 'test' };
  const project: Project = {
    format: 'smart-environment-simulator',
    version: 1,
    name: 'Test',
    units: 'm',
    building: {
      width_m: 12,
      depth_m: 8,
      walls: [wall('w1', 0, 0, 12, 0)],
      materials: [{ id: 'drywall', name: 'Drywall', loss_db_24ghz: 3, loss_db_5ghz: 5, extra_loss_db_per_cm: 0, evidence: 'test' }],
    },
    devices: [ap, sensor],
    links: [
      { id: 'l-good', source_device_id: 'ap', source_radio_id: 'radio-1', target_device_id: 's1', target_radio_id: 'radio-1' },
      { id: 'l-bad', source_device_id: 's1', source_radio_id: 'radio-1', target_device_id: 'ap', target_radio_id: 'radio-1' },
    ],
    settings: { path_loss_exponent: 2.1, extra_loss_db_per_m: 0, system_gain_db: 0 },
    migration_notes: [],
    legacy_source: null,
  };
  const sim: SimulationResult = {
    engine: 'quick-estimate',
    engine_version: '0.2.0',
    input_hash: 'h',
    elapsed_ms: 1,
    scope: 'test',
    limitations: [],
    links: [
      linkResult({ id: 'l-good', coverage_class: 'favourable', limiting_margin_db: 18.2 }),
      linkResult({ id: 'l-bad', coverage_class: 'insufficient', status: 'below-threshold', limiting_margin_db: -1.4 }),
    ],
  };

  const summary = deviceSummary3D(sensor, project, sim);
  assert.equal(summary.limitingMarginDb, -1.4);
  assert.equal(summary.coverageClass, 'insufficient');
  assert.equal(summary.color, '#f87171');

  const bounds = sceneBounds3D(project);
  assert.deepEqual(bounds.center, [6, 1.3, 4]);
  assert.equal(bounds.span, 12);
});

