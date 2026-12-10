import type { Project, Radio, Wall } from '../generated/project.ts';
import type { ScenarioResult } from '../generated/scenario-result.ts';
import type { LinkResult, SimulationResult } from '../generated/simulation-result.ts';

export const DEMO_EXAMPLE_ID = 'demo';

export type QuickScenarioId = 'nominal' | 'best' | 'worst';

export type DemoRoom = {
  name: string;
  x: number;
  y: number;
};

/** Room labels aligned with the demo apartment layout (m). */
export const DEMO_ROOMS: readonly DemoRoom[] = [
  { name: 'Salón', x: 8.5, y: 8.2 },
  { name: 'Dormitorio', x: 9.8, y: 24.0 },
  { name: 'Cocina', x: 20.5, y: 5.2 },
  { name: 'Entrada', x: 37.7, y: 6.2 },
  { name: 'Pasillo', x: 18.8, y: 14.3 },
  { name: 'Baño', x: 25.4, y: 14.3 },
  { name: 'Estudio', x: 23.5, y: 22.5 },
  { name: 'Dormitorio 2', x: 35.1, y: 18.0 },
];

const DEMO_SOURCE = 'Valor ilustrativo de la demostración';
const DEMO_DEVICE_EVIDENCE = 'Dispositivo genérico ilustrativo de la demostración; compatibilidad funcional sin verificar';
const DEMO_MATERIAL_EVIDENCE = 'Hipótesis empírica heredada; sin calibración experimental';

function wifi24Radio(overrides: Partial<Radio> = {}): Radio {
  return {
    id: 'radio-1',
    protocol: 'wifi',
    frequency_hz: 2_437_000_000,
    bandwidth_hz: 20_000_000,
    channel: 6,
    tx_power_dbm: 10,
    tx_gain_dbi: 0,
    rx_gain_dbi: 0,
    sensitivity_dbm: -82,
    noise_figure_db: 7,
    antenna: 'omnidirectional',
    orientation_deg: 0,
    beamwidth_deg: 360,
    pattern_sharpness: 1.8,
    side_lobe_attenuation_db: 18,
    polarization_deg: 0,
    provenance: {
      tx_power_dbm: { provenance: 'declared', source: DEMO_SOURCE },
      sensitivity_dbm: { provenance: 'declared', source: DEMO_SOURCE },
    },
    ...overrides,
  };
}

/**
 * Built-in 2.4 GHz Wi-Fi apartment demonstration based on docs/images/demo-apartment.shsim.json.
 * Highlights:
 * - Asymmetric uplink failure on Window sensor (S4: strong downlink, weak -20 dBm return).
 * - Marginal / scenario-sensitive Security camera (S6: directional, crosses unknown wood door wall-10
 *   and drywall with declared uncertainty range).
 * Returns a fresh detached Project on every call.
 */
export function createDemoProject(): Project {
  return structuredClone<Project>({
    format: 'smart-environment-simulator',
    version: 1,
    name: 'Piso demo · Wi-Fi 2.4 GHz',
    units: 'm',
    building: {
      width_m: 43.6,
      depth_m: 30.6,
      walls: [
        { id: 'wall-1', start: { x: 1.3, y: 1.3, z: 0 }, end: { x: 41.6, y: 1.3, z: 0 }, height_m: 2.6, thickness_m: 0.12, material_id: 'brick', door: null },
        { id: 'wall-2', start: { x: 41.6, y: 1.3, z: 0 }, end: { x: 41.6, y: 28.6, z: 0 }, height_m: 2.6, thickness_m: 0.12, material_id: 'brick', door: null },
        { id: 'wall-3', start: { x: 41.6, y: 28.6, z: 0 }, end: { x: 1.3, y: 28.6, z: 0 }, height_m: 2.6, thickness_m: 0.12, material_id: 'brick', door: null },
        { id: 'wall-4', start: { x: 1.3, y: 28.6, z: 0 }, end: { x: 1.3, y: 1.3, z: 0 }, height_m: 2.6, thickness_m: 0.12, material_id: 'brick', door: null },
        { id: 'wall-5', start: { x: 15.6, y: 1.3, z: 0 }, end: { x: 15.6, y: 19.5, z: 0 }, height_m: 2.6, thickness_m: 0.08, material_id: 'drywall', door: null },
        { id: 'wall-6', start: { x: 28.6, y: 9.1, z: 0 }, end: { x: 28.6, y: 28.6, z: 0 }, height_m: 2.6, thickness_m: 0.08, material_id: 'drywall', door: null },
        { id: 'wall-7', start: { x: 1.3, y: 19.5, z: 0 }, end: { x: 15.6, y: 19.5, z: 0 }, height_m: 2.6, thickness_m: 0.08, material_id: 'drywall', door: null },
        { id: 'wall-8', start: { x: 15.6, y: 9.1, z: 0 }, end: { x: 28.6, y: 9.1, z: 0 }, height_m: 2.6, thickness_m: 0.08, material_id: 'drywall', door: null },
        { id: 'wall-9', start: { x: 15.6, y: 19.5, z: 0 }, end: { x: 28.6, y: 19.5, z: 0 }, height_m: 2.6, thickness_m: 0.08, material_id: 'drywall', door: null },
        { id: 'wall-10', start: { x: 22.1, y: 9.1, z: 0 }, end: { x: 22.1, y: 19.5, z: 0 }, height_m: 2.6, thickness_m: 0.06, material_id: 'wood', door: 'unknown' },
        { id: 'wall-11', start: { x: 33.8, y: 1.3, z: 0 }, end: { x: 33.8, y: 9.1, z: 0 }, height_m: 2.6, thickness_m: 0.06, material_id: 'wood', door: null },
      ],
      materials: [
        {
          id: 'drywall',
          name: 'Tabique (Drywall)',
          loss_db_24ghz: 3.0,
          loss_db_5ghz: 5.0,
          extra_loss_db_per_cm: 0.0,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: {
            loss_db_24ghz_low: 2.0,
            loss_db_24ghz_high: 7.0,
            loss_db_5ghz_low: 3.0,
            loss_db_5ghz_high: 10.0,
            source: 'Composición del tabique desconocida (ilustrativo)',
          },
        },
        {
          id: 'brick',
          name: 'Ladrillo',
          loss_db_24ghz: 6.0,
          loss_db_5ghz: 9.0,
          extra_loss_db_per_cm: 0.1,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: null,
        },
        {
          id: 'concrete',
          name: 'Hormigón',
          loss_db_24ghz: 10.0,
          loss_db_5ghz: 15.0,
          extra_loss_db_per_cm: 0.2,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: null,
        },
        {
          id: 'glass',
          name: 'Vidrio',
          loss_db_24ghz: 2.0,
          loss_db_5ghz: 3.0,
          extra_loss_db_per_cm: 0.0,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: null,
        },
        {
          id: 'wood',
          name: 'Madera',
          loss_db_24ghz: 3.0,
          loss_db_5ghz: 5.0,
          extra_loss_db_per_cm: 0.05,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: null,
        },
        {
          id: 'metal-door',
          name: 'Puerta metálica',
          loss_db_24ghz: 18.0,
          loss_db_5ghz: 25.0,
          extra_loss_db_per_cm: 0.0,
          evidence: DEMO_MATERIAL_EVIDENCE,
          uncertainty: null,
        },
      ],
      power_outlets: [],
      network_ports: [],
    },
    devices: [
      {
        id: 'H1',
        name: 'Router Wi-Fi',
        role: 'access-point',
        position: { x: 5.0, y: 4.0, z: 1.3 },
        radios: [wifi24Radio({ tx_power_dbm: 20, sensitivity_dbm: -90 })],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: {
          kind: 'gateway',
          link_id: null,
          note: 'Router del operador (ilustrativo)',
        },
      },
      {
        id: 'S1',
        name: 'Thermostat',
        role: 'endpoint',
        position: { x: 7.0, y: 12.0, z: 1.4 },
        radios: [wifi24Radio()],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
      {
        id: 'S2',
        name: 'Smoke detector',
        role: 'endpoint',
        position: { x: 24.0, y: 5.0, z: 1.4 },
        radios: [wifi24Radio()],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
      {
        id: 'S3',
        name: 'Door sensor',
        role: 'endpoint',
        position: { x: 40.0, y: 3.0, z: 1.4 },
        radios: [wifi24Radio()],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
      {
        id: 'S4',
        name: 'Window sensor',
        role: 'endpoint',
        position: { x: 4.0, y: 26.0, z: 1.4 },
        radios: [wifi24Radio({ tx_power_dbm: -20 })],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
      {
        id: 'S5',
        name: 'Smart plug',
        role: 'endpoint',
        position: { x: 20.0, y: 25.0, z: 1.4 },
        radios: [wifi24Radio()],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
      {
        id: 'S6',
        name: 'Security camera',
        role: 'endpoint',
        position: { x: 39.0, y: 26.0, z: 1.4 },
        radios: [
          wifi24Radio({
            tx_power_dbm: 10,
            tx_gain_dbi: 3,
            rx_gain_dbi: 3,
            sensitivity_dbm: -64,
            antenna: 'directional',
            orientation_deg: 225,
            beamwidth_deg: 120,
            provenance: {
              tx_power_dbm: { provenance: 'declared', source: DEMO_SOURCE },
              sensitivity_dbm: { provenance: 'standard-minimum', source: 'IEEE 802.11 HT20 MCS7 (ilustrativo)' },
            },
          }),
        ],
        evidence: DEMO_DEVICE_EVIDENCE,
        data_connection: null,
      },
    ],
    links: [
      { id: 'link-S1', source_device_id: 'S1', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
      { id: 'link-S2', source_device_id: 'S2', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
      { id: 'link-S3', source_device_id: 'S3', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
      { id: 'link-S4', source_device_id: 'S4', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
      { id: 'link-S5', source_device_id: 'S5', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
      { id: 'link-S6', source_device_id: 'S6', source_radio_id: 'radio-1', target_device_id: 'H1', target_radio_id: 'radio-1' },
    ],
    settings: {
      path_loss_exponent: 2.1,
      extra_loss_db_per_m: 0.0,
      system_gain_db: 0.0,
    },
    migration_notes: [
      'Proyecto sintético de demostración: valores ilustrativos, no medidos ni de un producto real.',
    ],
    legacy_source: null,
    plan_reference: null,
  });
}

/** Cycle a door obstacle through unknown -> open -> closed -> unknown (or null -> open). */
export function nextDoorState(current: Wall['door'] | undefined): Wall['door'] {
  if (current === 'unknown') return 'open';
  if (current === 'open') return 'closed';
  if (current === 'closed') return 'unknown';
  return 'open';
}

function limitingMargin(forward: number | null | undefined, reverse: number | null | undefined): number | null {
  if (forward == null || reverse == null) return null;
  return Math.min(forward, reverse);
}

function deriveScenarioLinkStatus(
  compatibility: LinkResult['compatibility'],
  forwardMargin: number | null | undefined,
  reverseMargin: number | null | undefined,
  hasOutcome: boolean,
): LinkResult['status'] {
  if (compatibility === 'incompatible') return 'incompatible';
  if (compatibility === 'unverified') return 'unverified';
  if (!hasOutcome) return 'unsupported';
  if (forwardMargin == null || reverseMargin == null) return 'unverified';
  return forwardMargin >= 0 && reverseMargin >= 0 ? 'above-threshold' : 'below-threshold';
}

/**
 * Project one scenario ('nominal' | 'best' | 'worst') from a ScenarioResult onto
 * a SimulationResult shape so the 2D/3D canvas and diagnostics dock can inspect
 * best/worst hypotheses seamlessly while preserving API-provided coverage_class.
 */
export function projectScenarioToSimulation(
  scenarioResult: ScenarioResult,
  scenarioId: QuickScenarioId,
): SimulationResult {
  const links: LinkResult[] = scenarioResult.links.map(link => {
    const outcome = link.outcomes.find(item => item.scenario_id === scenarioId) ?? null;
    const worstOutcome = link.outcomes.find(item => item.scenario_id === 'worst') ?? null;
    const forward = outcome?.forward ?? null;
    const reverse = outcome?.reverse ?? null;
    const limiting = limitingMargin(forward?.margin_db, reverse?.margin_db);
    const worstLimiting = limitingMargin(worstOutcome?.forward?.margin_db, worstOutcome?.reverse?.margin_db);
    return {
      id: link.id,
      compatibility: link.compatibility,
      status: deriveScenarioLinkStatus(link.compatibility, forward?.margin_db, reverse?.margin_db, outcome !== null),
      forward,
      reverse,
      reasons: [...link.reasons],
      coverage_class: outcome?.coverage_class ?? link.coverage_class ?? null,
      limiting_margin_db: limiting,
      worst_case_limiting_margin_db: worstLimiting,
    };
  });
  return {
    engine: scenarioResult.engine,
    engine_version: scenarioResult.engine_version,
    input_hash: scenarioResult.input_hash,
    elapsed_ms: scenarioResult.elapsed_ms,
    scope: scenarioResult.scope,
    limitations: [...scenarioResult.limitations],
    links,
    classification: scenarioResult.classification ?? null,
  };
}
