import assert from 'node:assert/strict';
import test from 'node:test';
import type { ScenarioResult } from '../generated/scenario-result.ts';
import { wallLength } from './geometry.ts';
import {
  createDemoProject,
  DEMO_EXAMPLE_ID,
  DEMO_ROOMS,
  nextDoorState,
  projectScenarioToSimulation,
} from './demoProject.ts';

test('demo project satisfies core structural invariants and returns fresh detached copies', () => {
  const first = createDemoProject();
  const second = createDemoProject();

  assert.equal(DEMO_EXAMPLE_ID, 'demo');
  assert.equal(first.format, 'smart-environment-simulator');
  assert.equal(first.version, 1);
  assert.equal(first.units, 'm');
  assert.ok(first.name.length > 0);
  assert.ok(first.building.width_m > 0 && first.building.depth_m > 0);
  assert.ok(first.building.walls.length >= 10);
  assert.ok(first.building.materials.length >= 4);
  assert.ok(first.devices.length >= 6);
  assert.ok(first.links.length >= 5);

  first.name = 'Modified copy';
  first.devices[0].position.x = 999;
  assert.notEqual(second.name, 'Modified copy');
  assert.notEqual(second.devices[0].position.x, 999);
});

test('every wall, device, radio, material and link reference in the demo project is valid', () => {
  const project = createDemoProject();
  const materialIds = new Set(project.building.materials.map(m => m.id));
  const wallIds = new Set<string>();

  for (const wall of project.building.walls) {
    assert.ok(!wallIds.has(wall.id), `duplicate wall id ${wall.id}`);
    wallIds.add(wall.id);
    assert.ok(materialIds.has(wall.material_id), `missing material ${wall.material_id}`);
    assert.ok(wallLength(wall) >= 0.1, `wall ${wall.id} too short`);
    assert.equal(wall.start.z, wall.end.z);
    assert.ok(wall.height_m > 0 && wall.thickness_m > 0);
  }

  const deviceById = new Map(project.devices.map(d => [d.id, d]));
  assert.equal(deviceById.size, project.devices.length);

  for (const device of project.devices) {
    assert.ok(device.radios.length >= 1 && device.radios.length <= 8);
    assert.ok(device.position.x >= 0 && device.position.x <= project.building.width_m);
    assert.ok(device.position.y >= 0 && device.position.y <= project.building.depth_m);
    for (const radio of device.radios) {
      assert.equal(radio.protocol, 'wifi');
      assert.equal(radio.frequency_hz, 2_437_000_000);
      assert.equal(radio.channel, 6);
      assert.ok(typeof radio.tx_power_dbm === 'number');
      assert.ok(typeof radio.sensitivity_dbm === 'number');
    }
  }

  const linkIds = new Set<string>();
  for (const link of project.links) {
    assert.ok(!linkIds.has(link.id), `duplicate link id ${link.id}`);
    linkIds.add(link.id);
    const source = deviceById.get(link.source_device_id);
    const target = deviceById.get(link.target_device_id);
    assert.ok(source, `missing source ${link.source_device_id}`);
    assert.ok(target, `missing target ${link.target_device_id}`);
    assert.ok(source.radios.some(r => r.id === link.source_radio_id));
    assert.ok(target.radios.some(r => r.id === link.target_radio_id));
  }
});

test('demo project preserves headline RF showcase: gateway router, asymmetric weak sensor, unknown door and uncertain material', () => {
  const project = createDemoProject();

  const router = project.devices.find(d => d.role === 'access-point');
  assert.ok(router, 'expected an access-point router');
  assert.equal(router.data_connection?.kind, 'gateway');

  const windowSensor = project.devices.find(d => d.id === 'S4');
  assert.ok(windowSensor, 'expected weak-return window sensor S4');
  assert.ok((windowSensor.radios[0].tx_power_dbm ?? 0) < 0, 'window sensor should have weak TX power for asymmetric return failure');

  const camera = project.devices.find(d => d.id === 'S6');
  assert.ok(camera, 'expected directional security camera S6');
  assert.equal(camera.radios[0].antenna, 'directional');

  const unknownDoor = project.building.walls.find(w => w.door === 'unknown');
  assert.ok(unknownDoor, 'expected at least one unknown-state door for scenario comparison');

  const uncertainMaterial = project.building.materials.find(m => m.uncertainty != null);
  assert.ok(uncertainMaterial, 'expected at least one material with uncertainty range');
  assert.ok(uncertainMaterial.uncertainty!.loss_db_24ghz_low <= uncertainMaterial.loss_db_24ghz);
  assert.ok(uncertainMaterial.loss_db_24ghz <= uncertainMaterial.uncertainty!.loss_db_24ghz_high);
});

test('DEMO_ROOMS labels fall cleanly inside the demo building bounds', () => {
  const project = createDemoProject();
  assert.ok(DEMO_ROOMS.length >= 5);
  const names = new Set<string>();
  for (const room of DEMO_ROOMS) {
    assert.ok(room.name.trim().length > 0);
    assert.ok(!names.has(room.name), `duplicate room label ${room.name}`);
    names.add(room.name);
    assert.ok(room.x > 1.3 && room.x < 41.6, `${room.name} x out of perimeter`);
    assert.ok(room.y > 1.3 && room.y < 28.6, `${room.name} y out of perimeter`);
  }
});

test('nextDoorState cycles unknown -> open -> closed -> unknown and turns plain wall into open door', () => {
  assert.equal(nextDoorState('unknown'), 'open');
  assert.equal(nextDoorState('open'), 'closed');
  assert.equal(nextDoorState('closed'), 'unknown');
  assert.equal(nextDoorState(null), 'open');
  assert.equal(nextDoorState(undefined), 'open');
});

test('projectScenarioToSimulation projects best and worst outcomes while preserving API coverage_class', () => {
  const makeDir = (tx: string, rx: string, margin: number | null) => ({
    tx_device_id: tx,
    rx_device_id: rx,
    distance_m: 10,
    path_loss_db: 60,
    wall_loss_db: 6,
    crossed_wall_ids: ['wall-10'],
    received_power_dbm: -70,
    noise_dbm: -95,
    snr_db: 25,
    margin_db: margin,
  });

  const scenarioResult: ScenarioResult = {
    engine: 'quick-estimate',
    engine_version: '0.2.0',
    input_hash: 'abc1234567890',
    elapsed_ms: 4.2,
    scope: 'Direct path',
    limitations: ['Uncalibrated'],
    classification: {
      id: 'coverage-class-v1',
      design_reserve_db: 10,
      rule: 'Limiting margin >= 10 dB',
      failure_criterion: 'packet loss',
      calibrated: false,
    },
    scenarios: [
      { id: 'nominal', name: 'Nominal', doors: {}, materials: {} },
      { id: 'best', name: 'Best', doors: { 'wall-10': 'open' }, materials: { drywall: 'low' } },
      { id: 'worst', name: 'Worst', doors: { 'wall-10': 'closed' }, materials: { drywall: 'high' } },
    ],
    links: [
      {
        id: 'link-S6',
        compatibility: 'radio-compatible',
        outcomes: [
          { scenario_id: 'nominal', forward: makeDir('S6', 'H1', 12), reverse: makeDir('H1', 'S6', 2), coverage_class: 'marginal' },
          { scenario_id: 'best', forward: makeDir('S6', 'H1', 18), reverse: makeDir('H1', 'S6', 11), coverage_class: 'favourable' },
          { scenario_id: 'worst', forward: makeDir('S6', 'H1', 4), reverse: makeDir('H1', 'S6', -5), coverage_class: 'insufficient' },
        ],
        forward_range_dbm: [-78, -64],
        reverse_range_dbm: [-69, -53],
        hypotheses: ['wall-10'],
        margin_sign: 'depends-on-hypotheses',
        reasons: [],
        coverage_class: 'insufficient',
      },
    ],
  };

  const best = projectScenarioToSimulation(scenarioResult, 'best');
  assert.equal(best.links[0].status, 'above-threshold');
  assert.equal(best.links[0].coverage_class, 'favourable');
  assert.equal(best.links[0].limiting_margin_db, 11);
  assert.equal(best.links[0].worst_case_limiting_margin_db, -5);
  assert.equal(best.classification?.design_reserve_db, 10);

  const worst = projectScenarioToSimulation(scenarioResult, 'worst');
  assert.equal(worst.links[0].status, 'below-threshold');
  assert.equal(worst.links[0].coverage_class, 'insufficient');
  assert.equal(worst.links[0].limiting_margin_db, -5);
});
