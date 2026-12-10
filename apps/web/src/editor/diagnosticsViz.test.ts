import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeScenarioLink,
  buildBudgetWaterfall,
  candidateCoverageClass,
  coverageClassMeta,
  MARGIN_BAR_MAX_DB,
  MARGIN_BAR_MIN_DB,
  marginBarMetrics,
  normalizeCoverageClass,
  summarizeInstallation,
} from './diagnosticsViz.ts';
import { genericRadio } from './connections.ts';
import type { Project } from '../generated/project.ts';
import type { CandidateEvaluation } from '../generated/placement-search.ts';
import type { LinkScenarioResult } from '../generated/scenario-result.ts';
import type { DirectionResult, LinkResult, SimulationResult } from '../generated/simulation-result.ts';

function sampleProject(): Project {
  return {
    format: 'smart-environment-simulator',
    version: 1,
    name: 'Piso de prueba',
    units: 'm',
    building: {
      width_m: 10,
      depth_m: 8,
      materials: [
        {
          id: 'concrete',
          name: 'Hormigón armado',
          loss_db_24ghz: 12,
          loss_db_5ghz: 18,
          extra_loss_db_per_cm: 0.2,
          evidence: 'Test',
          uncertainty: {
            loss_db_24ghz_low: 9,
            loss_db_24ghz_high: 16,
            loss_db_5ghz_low: 14,
            loss_db_5ghz_high: 22,
            source: 'Rango de ensayo',
          },
        },
        {
          id: 'drywall',
          name: 'Tabique ligero',
          loss_db_24ghz: 3,
          loss_db_5ghz: 5,
          extra_loss_db_per_cm: 0,
          evidence: 'Test',
        },
      ],
      walls: [
        {
          id: 'w1',
          start: { x: 3, y: 0, z: 0 },
          end: { x: 3, y: 8, z: 0 },
          height_m: 2.6,
          thickness_m: 0.2,
          material_id: 'concrete',
        },
        {
          id: 'w2',
          start: { x: 6, y: 0, z: 0 },
          end: { x: 6, y: 8, z: 0 },
          height_m: 2.6,
          thickness_m: 0.1,
          material_id: 'drywall',
          door: 'unknown',
        },
      ],
    },
    devices: [
      {
        id: 'router',
        name: 'Router salón',
        role: 'access-point',
        position: { x: 1, y: 4, z: 1.5 },
        evidence: 'Test',
        radios: [
          {
            ...genericRadio('wifi-24'),
            protocol: 'wifi',
            frequency_hz: 2.412e9,
            bandwidth_hz: 20e6,
            channel: 1,
            tx_power_dbm: 20,
            tx_gain_dbi: 3,
            rx_gain_dbi: 3,
            sensitivity_dbm: -88,
            polarization_deg: 0,
          },
        ],
      },
      {
        id: 'sensor',
        name: 'Window sensor',
        role: 'endpoint',
        position: { x: 8, y: 4, z: 1.5 },
        evidence: 'Test',
        radios: [
          {
            ...genericRadio('wifi-24'),
            protocol: 'wifi',
            frequency_hz: 2.412e9,
            bandwidth_hz: 20e6,
            channel: 1,
            tx_power_dbm: 0,
            tx_gain_dbi: 0,
            rx_gain_dbi: 0,
            sensitivity_dbm: -82,
            polarization_deg: 0,
          },
        ],
      },
      {
        id: 'camera',
        name: 'Cámara pasillo',
        role: 'endpoint',
        position: { x: 7, y: 2, z: 2.2 },
        evidence: 'Test',
        radios: [
          {
            ...genericRadio('wifi-24'),
            protocol: 'wifi',
            frequency_hz: 2.412e9,
            bandwidth_hz: 20e6,
            channel: 1,
            tx_power_dbm: 14,
            tx_gain_dbi: 1,
            rx_gain_dbi: 1,
            sensitivity_dbm: -80,
          },
        ],
      },
      {
        id: 'plug',
        name: 'Enchufe cocina',
        role: 'endpoint',
        position: { x: 2, y: 2, z: 0.4 },
        evidence: 'Test',
        radios: [
          {
            ...genericRadio('wifi-24'),
            protocol: 'wifi',
            frequency_hz: 2.412e9,
            bandwidth_hz: 20e6,
            channel: 1,
            tx_power_dbm: 15,
            tx_gain_dbi: 0,
            rx_gain_dbi: 0,
            sensitivity_dbm: -82,
          },
        ],
      },
      {
        id: 'unknown-dev',
        name: 'Termostato nuevo',
        role: 'endpoint',
        position: { x: 4, y: 6, z: 1.4 },
        evidence: 'Test',
        radios: [{ ...genericRadio('r1'), protocol: 'unknown', tx_power_dbm: null, sensitivity_dbm: null }],
      },
    ],
    links: [
      { id: 'link-plug', source_device_id: 'router', source_radio_id: 'wifi-24', target_device_id: 'plug', target_radio_id: 'wifi-24' },
      { id: 'link-unknown', source_device_id: 'router', source_radio_id: 'wifi-24', target_device_id: 'unknown-dev', target_radio_id: 'r1' },
      { id: 'link-camera', source_device_id: 'router', source_radio_id: 'wifi-24', target_device_id: 'camera', target_radio_id: 'wifi-24' },
      { id: 'link-sensor', source_device_id: 'router', source_radio_id: 'wifi-24', target_device_id: 'sensor', target_radio_id: 'wifi-24' },
    ],
    settings: { path_loss_exponent: 2.1, extra_loss_db_per_m: 0.2, system_gain_db: 1.5 },
    migration_notes: [],
    legacy_source: null,
  };
}

function makeDirection(overrides: Partial<DirectionResult> = {}): DirectionResult {
  return {
    tx_device_id: 'router',
    rx_device_id: 'sensor',
    distance_m: 7,
    path_loss_db: 58,
    wall_loss_db: 19,
    crossed_wall_ids: ['w1', 'w2'],
    received_power_dbm: -51.4,
    noise_dbm: -94,
    snr_db: 42.6,
    margin_db: 30.6,
    ...overrides,
  };
}

test('coverageClassMeta returns Spanish metadata for every class and falls back only to no-data', () => {
  assert.equal(coverageClassMeta('favourable').label, 'Favorable');
  assert.equal(coverageClassMeta('marginal').label, 'Marginal');
  assert.equal(coverageClassMeta('insufficient').label, 'Insuficiente');
  assert.equal(coverageClassMeta('no-data').label, 'Sin datos');

  assert.equal(normalizeCoverageClass(null), 'no-data');
  assert.equal(normalizeCoverageClass(undefined), 'no-data');
  assert.equal(normalizeCoverageClass('something-else'), 'no-data');
  assert.equal(coverageClassMeta(undefined).cssClass, 'coverage-no-data');
  assert.ok(coverageClassMeta('insufficient').severity < coverageClassMeta('marginal').severity);
  assert.ok(coverageClassMeta('marginal').severity < coverageClassMeta('no-data').severity);
  assert.ok(coverageClassMeta('no-data').severity < coverageClassMeta('favourable').severity);
});

test('marginBarMetrics normalizes -20..+45 dB with exact 0 dB and +10 dB marks', () => {
  const span = MARGIN_BAR_MAX_DB - MARGIN_BAR_MIN_DB;
  const zero = marginBarMetrics(0, 10);
  assert.equal(zero.formatted, '0.0 dB');
  assert.equal(zero.zone, 'marginal');
  assert.ok(Math.abs(zero.zeroPct - (20 / span) * 100) < 1e-9);
  assert.ok(Math.abs(zero.reservePct - (30 / span) * 100) < 1e-9);
  assert.equal(zero.valuePct, zero.zeroPct);
  assert.equal(zero.clampedLow, false);
  assert.equal(zero.clampedHigh, false);

  const low = marginBarMetrics(-32.4, 10);
  assert.equal(low.clampedLow, true);
  assert.equal(low.valuePct, 0);
  assert.equal(low.zone, 'insufficient');
  assert.equal(low.formatted, '-32.4 dB');

  const high = marginBarMetrics(52.3, 15);
  assert.equal(high.clampedHigh, true);
  assert.equal(high.valuePct, 100);
  assert.equal(high.zone, 'favourable');
  assert.ok(Math.abs(high.reservePct - (35 / span) * 100) < 1e-9);

  const missing = marginBarMetrics(null);
  assert.equal(missing.valuePct, null);
  assert.equal(missing.fillWidthPct, null);
  assert.equal(missing.zone, 'no-data');
  assert.equal(missing.formatted, 'Sin datos');
});

test('summarizeInstallation counts classes, sorts by criticality, respects API coverage_class, and generates plain Spanish summaries', () => {
  const project = sampleProject();
  const links: LinkResult[] = [
    {
      id: 'link-plug',
      compatibility: 'radio-compatible',
      status: 'above-threshold',
      forward: makeDirection({ rx_device_id: 'plug', margin_db: 28.4 }),
      reverse: makeDirection({ tx_device_id: 'plug', rx_device_id: 'router', margin_db: 24.1 }),
      reasons: [],
      coverage_class: 'favourable',
      limiting_margin_db: 24.1,
      worst_case_limiting_margin_db: 24.1,
    },
    {
      id: 'link-unknown',
      compatibility: 'unverified',
      status: 'unverified',
      forward: null,
      reverse: null,
      reasons: ['Falta potencia de transmisión de Termostato nuevo; no se calcula esa dirección.'],
      coverage_class: 'no-data',
      limiting_margin_db: null,
      worst_case_limiting_margin_db: null,
    },
    {
      id: 'link-camera',
      compatibility: 'radio-compatible',
      status: 'above-threshold',
      forward: makeDirection({ rx_device_id: 'camera', margin_db: 18.2 }),
      reverse: makeDirection({ tx_device_id: 'camera', rx_device_id: 'router', margin_db: 11.4 }),
      reasons: [],
      coverage_class: 'marginal',
      limiting_margin_db: 11.4,
      worst_case_limiting_margin_db: 4.2,
    },
    {
      id: 'link-sensor',
      compatibility: 'radio-compatible',
      status: 'below-threshold',
      forward: makeDirection({ rx_device_id: 'sensor', margin_db: 30.6 }),
      reverse: makeDirection({ tx_device_id: 'sensor', rx_device_id: 'router', margin_db: -1.4 }),
      reasons: [],
      coverage_class: 'insufficient',
      limiting_margin_db: -1.4,
      worst_case_limiting_margin_db: -5.4,
    },
  ];
  const simResult: SimulationResult = {
    engine: 'quick-estimate',
    engine_version: '0.2.0',
    input_hash: 'a'.repeat(64),
    elapsed_ms: 1.5,
    scope: 'Test',
    limitations: [],
    links,
    classification: {
      id: 'coverage-class-v1',
      design_reserve_db: 10,
      rule: 'Regla de prueba',
      failure_criterion: 'Criterio de prueba',
      calibrated: false,
    },
  };

  const summary = summarizeInstallation(project, simResult);
  assert.deepEqual(summary.counts, {
    favourable: 1,
    marginal: 1,
    insufficient: 1,
    noData: 1,
    total: 4,
  });
  assert.deepEqual(
    summary.items.map(item => item.linkId),
    ['link-sensor', 'link-camera', 'link-unknown', 'link-plug'],
  );

  // Insufficient asymmetric link explains that router reaches well while sensor fails to respond
  const sensorItem = summary.items[0];
  assert.equal(sensorItem.coverageClass, 'insufficient');
  assert.equal(sensorItem.limitingDirection, 'reverse');
  assert.match(sensorItem.summary, /Router salón llega bien \(\+30\.6 dB\)/);
  assert.match(sensorItem.summary, /Window sensor no consigue responder \(-1\.4 dB\)/);

  // Marginal link whose nominal >= 10 dB but worst case < 10 dB explains hypothesis dependence
  const cameraItem = summary.items[1];
  assert.equal(cameraItem.coverageClass, 'marginal');
  assert.equal(cameraItem.dependsOnHypotheses, true);
  assert.match(cameraItem.summary, /Depende de puertas o paredes inciertas/);
  assert.match(cameraItem.summary, /\+4\.2 dB/);

  // Never recalculates coverage_class if API returns marginal despite high margins
  const apiOverrideResult: SimulationResult = {
    ...simResult,
    links: [{ ...links[0], coverage_class: 'marginal' }],
  };
  assert.equal(summarizeInstallation(project, apiOverrideResult).items[0].coverageClass, 'marginal');
});

test('buildBudgetWaterfall reconstructs every link budget step and reconciles exactly with received_power_dbm', () => {
  const project = sampleProject();
  const link = project.links.find(item => item.id === 'link-sensor')!;
  // Forward: txPower=20, txGain=3, rxGain=0, systemGain=1.5 => +24.5
  // pathLoss=58.0, w1=12 + 20*0.2 = 16.0 dB, w2=3.0 dB => wallLoss=19.0
  // extraLoss=0.2*7 = 1.4 dB, polarization=0
  // received = 20 + 3 + 0 + 1.5 - 58 - 19 - 1.4 = -53.9 dBm
  const forwardDir: DirectionResult = {
    tx_device_id: 'router',
    rx_device_id: 'sensor',
    distance_m: 7,
    path_loss_db: 58,
    wall_loss_db: 19,
    crossed_wall_ids: ['w1', 'w2'],
    received_power_dbm: -53.9,
    noise_dbm: -94,
    snr_db: 40.1,
    margin_db: 28.1,
  };

  const wf = buildBudgetWaterfall(project, link, 'forward', forwardDir);
  assert.equal(wf.reconciled, true);
  assert.ok(Math.abs(wf.residualDb) < 1e-9);
  assert.equal(wf.txPowerDbm, 20);
  assert.equal(wf.receivedPowerDbm, -53.9);
  assert.equal(wf.sensitivityDbm, -82);
  assert.equal(wf.marginDb, 28.1);
  assert.equal(wf.largestWallId, 'w1');
  assert.equal(wf.largestWallLossDb, 16);

  const kinds = wf.steps.map(step => step.kind);
  assert.deepEqual(kinds, ['tx', 'gain', 'path-loss', 'wall', 'wall', 'other-loss', 'received']);

  const wallSteps = wf.steps.filter(step => step.kind === 'wall');
  assert.equal(wallSteps[0].isLargestWall, true);
  assert.equal(wallSteps[0].deltaDb, -16);
  assert.match(wallSteps[0].label, /Hormigón armado/);
  assert.equal(wallSteps[1].isLargestWall, false);
  assert.equal(wallSteps[1].deltaDb, -3);

  // Last step before received ends at exact received_power_dbm
  const beforeFinal = wf.steps[wf.steps.length - 2];
  assert.ok(Math.abs(beforeFinal.endDbm - forwardDir.received_power_dbm) < 1e-9);

  // Reverse direction with high-bound scenario wall loss (w1 high = 16 + 4 = 20 dB, w2 = 3 dB => 23 dB)
  // txPower=0, txGain=0, rxGain=3, systemGain=1.5 => +4.5
  // received = 4.5 - 58 - 23 - 1.4 = -77.9 dBm
  const reverseDir: DirectionResult = {
    tx_device_id: 'sensor',
    rx_device_id: 'router',
    distance_m: 7,
    path_loss_db: 58,
    wall_loss_db: 23,
    crossed_wall_ids: ['w1', 'w2'],
    received_power_dbm: -77.9,
    noise_dbm: -94,
    snr_db: 16.1,
    margin_db: 10.1,
  };
  const wfRev = buildBudgetWaterfall(project, link, 'reverse', reverseDir);
  assert.equal(wfRev.reconciled, true);
  assert.ok(Math.abs(wfRev.residualDb) < 1e-9);
  assert.equal(wfRev.txName, 'Window sensor');
  assert.equal(wfRev.rxName, 'Router salón');
  assert.equal(wfRev.largestWallLossDb, 20);
});

test('candidateCoverageClass aggregates API target classes and analyzeScenarioLink detects sensitivity to hypotheses', () => {
  const candidate: CandidateEvaluation = {
    candidate_id: 'c1',
    label: 'Pasillo',
    source: 'candidate',
    position: { x: 4, y: 4, z: 1.5 },
    targets: [
      {
        device_id: 'a',
        link_id: 'l1',
        forward_margin_db: 25,
        reverse_margin_db: 18,
        limiting_margin_db: 18,
        limiting_direction: 'reverse',
        status: 'complete',
        reason: null,
        coverage_class: 'favourable',
      },
      {
        device_id: 'b',
        link_id: 'l2',
        forward_margin_db: 20,
        reverse_margin_db: 6,
        limiting_margin_db: 6,
        limiting_direction: 'reverse',
        status: 'complete',
        reason: null,
        coverage_class: 'marginal',
      },
    ],
    complete_targets: 2,
    worst_margin_db: 6,
    mean_margin_db: 12,
    worst_target_id: 'b',
    delta_worst_margin_db: 7.4,
  };
  assert.equal(candidateCoverageClass(candidate), 'marginal');

  const scenarioLink: LinkScenarioResult = {
    id: 'link-camera',
    compatibility: 'radio-compatible',
    coverage_class: 'marginal',
    forward_range_dbm: [-78, -62],
    reverse_range_dbm: [-84, -68],
    hypotheses: ['w2'],
    margin_sign: 'depends-on-hypotheses',
    reasons: [],
    outcomes: [
      {
        scenario_id: 'nominal',
        coverage_class: 'marginal',
        forward: makeDirection({ margin_db: 14 }),
        reverse: makeDirection({ margin_db: 5 }),
      },
      {
        scenario_id: 'best',
        coverage_class: 'favourable',
        forward: makeDirection({ margin_db: 22 }),
        reverse: makeDirection({ margin_db: 13 }),
      },
      {
        scenario_id: 'worst',
        coverage_class: 'insufficient',
        forward: makeDirection({ margin_db: 8 }),
        reverse: makeDirection({ margin_db: -2 }),
      },
    ],
  };

  const analysis = analyzeScenarioLink(scenarioLink);
  assert.equal(analysis.overallClass, 'marginal');
  assert.equal(analysis.classChangesAcrossScenarios, true);
  assert.equal(analysis.signChangesAcrossScenarios, true);
  assert.equal(analysis.sensitiveToHypotheses, true);
  assert.equal(analysis.minLimitingMarginDb, -2);
  assert.equal(analysis.maxLimitingMarginDb, 13);
  assert.equal(analysis.nominalLimitingMarginDb, 5);
  assert.equal(analysis.bestLimitingMarginDb, 13);
  assert.equal(analysis.worstLimitingMarginDb, -2);
});
