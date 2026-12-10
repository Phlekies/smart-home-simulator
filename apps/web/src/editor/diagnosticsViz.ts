import type { Link, Material, Point, Project, Radio, Wall } from '../generated/project.ts';
import type { CandidateEvaluation } from '../generated/placement-search.ts';
import type { LinkScenarioResult, ScenarioOutcome } from '../generated/scenario-result.ts';
import type { DirectionResult, LinkResult, SimulationResult } from '../generated/simulation-result.ts';

export type CoverageClassValue = 'favourable' | 'marginal' | 'insufficient' | 'no-data';

export type CoverageClassMeta = {
  id: CoverageClassValue;
  label: string;
  shortLabel: string;
  color: string;
  swatchColor: string;
  bgColor: string;
  borderColor: string;
  cssClass: string;
  icon: string;
  description: string;
  severity: number;
};

export type PlacementPin = {
  id: string;
  rank: number;
  label: string;
  position: Point;
  worstMarginDb: number | null;
  coverageClass?: CoverageClassValue | null;
  deltaDb: number | null;
  selected?: boolean;
};

export const MARGIN_BAR_MIN_DB = -20;
export const MARGIN_BAR_MAX_DB = 45;
export const DEFAULT_RESERVE_DB = 10;

const COVERAGE_CLASS_META: Record<CoverageClassValue, CoverageClassMeta> = {
  favourable: {
    id: 'favourable',
    label: 'Favorable',
    shortLabel: 'Favorable',
    color: '#1b6d46',
    swatchColor: '#2ea06b',
    bgColor: '#e2f5eb',
    borderColor: '#98d6b6',
    cssClass: 'coverage-favourable',
    icon: '✓',
    description: 'Supera la reserva provisional de diseño en ambos sentidos y en el peor caso declarado.',
    severity: 3,
  },
  marginal: {
    id: 'marginal',
    label: 'Marginal',
    shortLabel: 'Marginal',
    color: '#8c5a06',
    swatchColor: '#d99b26',
    bgColor: '#fdf2d8',
    borderColor: '#e9c472',
    cssClass: 'coverage-marginal',
    icon: '▲',
    description: 'Por encima de 0 dB, pero con margen ajustado o dependiente de puertas o materiales inciertos.',
    severity: 1,
  },
  insufficient: {
    id: 'insufficient',
    label: 'Insuficiente',
    shortLabel: 'Insuficiente',
    color: '#a32a29',
    swatchColor: '#d9534f',
    bgColor: '#fde7e6',
    borderColor: '#eca3a0',
    cssClass: 'coverage-insufficient',
    icon: '✕',
    description: 'Al menos un sentido queda por debajo de la sensibilidad declarada (< 0 dB).',
    severity: 0,
  },
  'no-data': {
    id: 'no-data',
    label: 'Sin datos',
    shortLabel: 'Sin datos',
    color: '#475569',
    swatchColor: '#64748b',
    bgColor: '#eef2f6',
    borderColor: '#cbd5e1',
    cssClass: 'coverage-no-data',
    icon: '?',
    description: 'Faltan parámetros de radio, radios incompatibles o posición fuera del alcance del modelo.',
    severity: 2,
  },
};

/**
 * Consume API coverage_class directly without ever recomputing the class on the frontend.
 * Only falls back to 'no-data' when absent or unrecognized.
 */
export function normalizeCoverageClass(cls: string | null | undefined): CoverageClassValue {
  if (cls === 'favourable' || cls === 'marginal' || cls === 'insufficient' || cls === 'no-data') {
    return cls;
  }
  return 'no-data';
}

export function coverageClassMeta(cls: string | null | undefined): CoverageClassMeta {
  return COVERAGE_CLASS_META[normalizeCoverageClass(cls)];
}

export function formatSignedDb(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return 'Sin datos';
  const normalized = Math.abs(value) < Math.pow(10, -digits) / 2 ? 0 : value;
  const sign = normalized > 0 ? '+' : '';
  return `${sign}${normalized.toFixed(digits)} dB`;
}

export function formatDbm(value: number | null | undefined, digits = 1): string {
  if (value == null || !Number.isFinite(value)) return 'Sin datos';
  const normalized = Math.abs(value) < Math.pow(10, -digits) / 2 ? 0 : value;
  return `${normalized.toFixed(digits)} dBm`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export type MarginBarMetrics = {
  minDb: number;
  maxDb: number;
  reserveDb: number;
  zeroPct: number;
  reservePct: number;
  valuePct: number | null;
  fillStartPct: number | null;
  fillWidthPct: number | null;
  clampedLow: boolean;
  clampedHigh: boolean;
  zone: CoverageClassValue;
  formatted: string;
};

export function marginBarMetrics(
  marginDb: number | null | undefined,
  reserveDb: number = DEFAULT_RESERVE_DB,
): MarginBarMetrics {
  const minDb = MARGIN_BAR_MIN_DB;
  const maxDb = MARGIN_BAR_MAX_DB;
  const span = maxDb - minDb;
  const safeReserve = Number.isFinite(reserveDb) ? reserveDb : DEFAULT_RESERVE_DB;
  const zeroPct = clamp(((0 - minDb) / span) * 100, 0, 100);
  const reservePct = clamp(((safeReserve - minDb) / span) * 100, 0, 100);

  if (marginDb == null || !Number.isFinite(marginDb)) {
    return {
      minDb,
      maxDb,
      reserveDb: safeReserve,
      zeroPct,
      reservePct,
      valuePct: null,
      fillStartPct: null,
      fillWidthPct: null,
      clampedLow: false,
      clampedHigh: false,
      zone: 'no-data',
      formatted: 'Sin datos',
    };
  }

  const clamped = clamp(marginDb, minDb, maxDb);
  const valuePct = ((clamped - minDb) / span) * 100;
  const zone: CoverageClassValue =
    marginDb < 0 ? 'insufficient' : marginDb < safeReserve ? 'marginal' : 'favourable';

  return {
    minDb,
    maxDb,
    reserveDb: safeReserve,
    zeroPct,
    reservePct,
    valuePct,
    fillStartPct: 0,
    fillWidthPct: valuePct,
    clampedLow: marginDb < minDb,
    clampedHigh: marginDb > maxDb,
    zone,
    formatted: formatSignedDb(marginDb, 1),
  };
}

export type LinkHealthItem = {
  linkId: string;
  configured: Link | null;
  result: LinkResult;
  sourceName: string;
  targetName: string;
  sourceDeviceId: string | null;
  targetDeviceId: string | null;
  sourceRadioId: string;
  targetRadioId: string;
  coverageClass: CoverageClassValue;
  meta: CoverageClassMeta;
  forwardMarginDb: number | null;
  reverseMarginDb: number | null;
  limitingMarginDb: number | null;
  worstCaseLimitingMarginDb: number | null;
  limitingDirection: 'forward' | 'reverse' | 'equal' | null;
  asymmetryDb: number | null;
  dependsOnHypotheses: boolean;
  summary: string;
  crossedWallIds: string[];
};

export type InstallationCounts = {
  favourable: number;
  marginal: number;
  insufficient: number;
  noData: number;
  total: number;
};

export type InstallationSummary = {
  counts: InstallationCounts;
  reserveDb: number;
  items: LinkHealthItem[];
};

function finiteOrNull(value: number | null | undefined): number | null {
  return value != null && Number.isFinite(value) ? value : null;
}

function buildPlainLanguageSummary(params: {
  coverageClass: CoverageClassValue;
  sourceName: string;
  targetName: string;
  forwardMarginDb: number | null;
  reverseMarginDb: number | null;
  limitingMarginDb: number | null;
  worstCaseLimitingMarginDb: number | null;
  reserveDb: number;
  result: LinkResult;
}): string {
  const {
    coverageClass,
    sourceName,
    targetName,
    forwardMarginDb,
    reverseMarginDb,
    limitingMarginDb,
    worstCaseLimitingMarginDb,
    reserveDb,
    result,
  } = params;
  const reserveLabel = `+${Number.isInteger(reserveDb) ? reserveDb : reserveDb.toFixed(1)} dB`;

  if (coverageClass === 'insufficient') {
    if (forwardMarginDb !== null && reverseMarginDb !== null) {
      if (forwardMarginDb >= 0 && reverseMarginDb < 0) {
        const reach = forwardMarginDb >= reserveDb ? 'llega bien' : 'llega justo';
        return `${sourceName} ${reach} (${formatSignedDb(forwardMarginDb)}), pero ${targetName} no consigue responder (${formatSignedDb(reverseMarginDb)}).`;
      }
      if (forwardMarginDb < 0 && reverseMarginDb >= 0) {
        return `${targetName} responde (${formatSignedDb(reverseMarginDb)}), pero ${sourceName} no alcanza el umbral (${formatSignedDb(forwardMarginDb)}).`;
      }
      return `Falla en ambos sentidos: ida ${sourceName} → ${targetName} (${formatSignedDb(forwardMarginDb)}) y vuelta (${formatSignedDb(reverseMarginDb)}).`;
    }
    if (forwardMarginDb !== null && forwardMarginDb < 0) {
      return `La señal de ${sourceName} a ${targetName} queda por debajo del umbral (${formatSignedDb(forwardMarginDb)}); falta el margen de vuelta.`;
    }
    if (reverseMarginDb !== null && reverseMarginDb < 0) {
      return `El retorno desde ${targetName} queda por debajo del umbral (${formatSignedDb(reverseMarginDb)}); falta el margen de ida.`;
    }
    return 'Al menos un sentido queda por debajo del umbral mínimo de sensibilidad (0 dB).';
  }

  if (coverageClass === 'marginal') {
    const hasWorstDrop =
      limitingMarginDb !== null &&
      worstCaseLimitingMarginDb !== null &&
      worstCaseLimitingMarginDb < limitingMarginDb - 0.05;

    if (hasWorstDrop && limitingMarginDb >= reserveDb && worstCaseLimitingMarginDb < reserveDb) {
      return `Depende de puertas o paredes inciertas: nominal ${formatSignedDb(limitingMarginDb)}, pero en el peor caso baja a ${formatSignedDb(worstCaseLimitingMarginDb)}.`;
    }
    if (forwardMarginDb !== null && reverseMarginDb !== null) {
      const diff = forwardMarginDb - reverseMarginDb;
      if (hasWorstDrop) {
        if (diff >= 3) {
          return `El retorno de ${targetName} es el punto débil (${formatSignedDb(reverseMarginDb)} frente a ${formatSignedDb(forwardMarginDb)} en ida) y en el peor caso baja a ${formatSignedDb(worstCaseLimitingMarginDb)}.`;
        }
        if (diff <= -3) {
          return `La ida desde ${sourceName} es el punto débil (${formatSignedDb(forwardMarginDb)} frente a ${formatSignedDb(reverseMarginDb)} en vuelta) y en el peor caso baja a ${formatSignedDb(worstCaseLimitingMarginDb)}.`;
        }
        return `Margen ajustado (${formatSignedDb(limitingMarginDb)}) y sensible a hipótesis abiertas: en el peor caso baja a ${formatSignedDb(worstCaseLimitingMarginDb)}.`;
      }
      if (diff >= 3) {
        const reach = forwardMarginDb >= reserveDb ? 'llega con holgura' : 'llega sobre el umbral';
        return `${sourceName} ${reach} (${formatSignedDb(forwardMarginDb)}), pero el retorno de ${targetName} queda justo (${formatSignedDb(reverseMarginDb)} < ${reserveLabel}).`;
      }
      if (diff <= -3) {
        const reach = reverseMarginDb >= reserveDb ? 'responde con holgura' : 'responde sobre el umbral';
        return `${targetName} ${reach} (${formatSignedDb(reverseMarginDb)}), pero la ida desde ${sourceName} queda justa (${formatSignedDb(forwardMarginDb)} < ${reserveLabel}).`;
      }
      return `Ambos sentidos superan 0 dB, pero el margen limitante (${formatSignedDb(limitingMarginDb)}) queda por debajo de la reserva (${reserveLabel}).`;
    }
    return `Margen positivo, pero por debajo de la reserva provisional de ${reserveLabel}.`;
  }

  if (coverageClass === 'favourable') {
    if (forwardMarginDb !== null && reverseMarginDb !== null) {
      const diff = forwardMarginDb - reverseMarginDb;
      if (diff >= 10) {
        return `Ambos sentidos superan la reserva (${reserveLabel}); el retorno de ${targetName} (${formatSignedDb(reverseMarginDb)}) es el lado más justo frente a ${formatSignedDb(forwardMarginDb)} en ida.`;
      }
      if (diff <= -10) {
        return `Ambos sentidos superan la reserva (${reserveLabel}); la ida desde ${sourceName} (${formatSignedDb(forwardMarginDb)}) es el lado más justo frente a ${formatSignedDb(reverseMarginDb)} en vuelta.`;
      }
      return `Buen margen en ambos sentidos: limitante ${formatSignedDb(limitingMarginDb)} (supera la reserva de ${reserveLabel}).`;
    }
    return `Supera la reserva provisional de diseño (${reserveLabel}) en ambos sentidos.`;
  }

  // no-data
  if (result.status === 'incompatible') {
    return result.reasons[0] ?? 'Radios incompatibles: revisa protocolo, banda o canal configurado.';
  }
  if (result.status === 'unsupported') {
    return result.reasons[0] ?? 'Fuera del alcance del modelo (banda o ancho de banda no soportado).';
  }
  if (result.reasons.length > 0) {
    return result.reasons[0];
  }
  return 'Faltan parámetros de radio o verificación para clasificar este enlace.';
}

export function summarizeInstallation(project: Project, result: SimulationResult): InstallationSummary {
  const reserveDb = finiteOrNull(result.classification?.design_reserve_db) ?? DEFAULT_RESERVE_DB;
  const counts: InstallationCounts = {
    favourable: 0,
    marginal: 0,
    insufficient: 0,
    noData: 0,
    total: result.links.length,
  };

  const indexed = result.links.map((linkResult, originalIndex) => {
    const configured = project.links.find(item => item.id === linkResult.id) ?? null;
    const sourceDevice = configured
      ? project.devices.find(device => device.id === configured.source_device_id)
      : project.devices.find(device => device.id === linkResult.forward?.tx_device_id);
    const targetDevice = configured
      ? project.devices.find(device => device.id === configured.target_device_id)
      : project.devices.find(device => device.id === linkResult.forward?.rx_device_id);

    const sourceName = sourceDevice?.name ?? configured?.source_device_id ?? linkResult.forward?.tx_device_id ?? 'Origen';
    const targetName = targetDevice?.name ?? configured?.target_device_id ?? linkResult.forward?.rx_device_id ?? 'Destino';

    const coverageClass = normalizeCoverageClass(linkResult.coverage_class);
    const meta = COVERAGE_CLASS_META[coverageClass];

    if (coverageClass === 'favourable') counts.favourable += 1;
    else if (coverageClass === 'marginal') counts.marginal += 1;
    else if (coverageClass === 'insufficient') counts.insufficient += 1;
    else counts.noData += 1;

    const forwardMarginDb = finiteOrNull(linkResult.forward?.margin_db);
    const reverseMarginDb = finiteOrNull(linkResult.reverse?.margin_db);
    const apiLimiting = finiteOrNull(linkResult.limiting_margin_db);
    const limitingMarginDb =
      apiLimiting !== null
        ? apiLimiting
        : forwardMarginDb !== null && reverseMarginDb !== null
          ? Math.min(forwardMarginDb, reverseMarginDb)
          : null;
    const worstCaseLimitingMarginDb = finiteOrNull(linkResult.worst_case_limiting_margin_db);

    let limitingDirection: 'forward' | 'reverse' | 'equal' | null = null;
    if (forwardMarginDb !== null && reverseMarginDb !== null) {
      if (Math.abs(forwardMarginDb - reverseMarginDb) < 0.05) limitingDirection = 'equal';
      else limitingDirection = forwardMarginDb < reverseMarginDb ? 'forward' : 'reverse';
    } else if (forwardMarginDb !== null && forwardMarginDb < 0) {
      limitingDirection = 'forward';
    } else if (reverseMarginDb !== null && reverseMarginDb < 0) {
      limitingDirection = 'reverse';
    }

    const asymmetryDb =
      forwardMarginDb !== null && reverseMarginDb !== null
        ? Math.abs(forwardMarginDb - reverseMarginDb)
        : null;

    const dependsOnHypotheses =
      limitingMarginDb !== null &&
      worstCaseLimitingMarginDb !== null &&
      worstCaseLimitingMarginDb < limitingMarginDb - 0.05;

    const wallSet = new Set<string>();
    for (const id of linkResult.forward?.crossed_wall_ids ?? []) wallSet.add(id);
    for (const id of linkResult.reverse?.crossed_wall_ids ?? []) wallSet.add(id);

    const summary = buildPlainLanguageSummary({
      coverageClass,
      sourceName,
      targetName,
      forwardMarginDb,
      reverseMarginDb,
      limitingMarginDb,
      worstCaseLimitingMarginDb,
      reserveDb,
      result: linkResult,
    });

    const item: LinkHealthItem = {
      linkId: linkResult.id,
      configured,
      result: linkResult,
      sourceName,
      targetName,
      sourceDeviceId: sourceDevice?.id ?? configured?.source_device_id ?? null,
      targetDeviceId: targetDevice?.id ?? configured?.target_device_id ?? null,
      sourceRadioId: configured?.source_radio_id ?? '',
      targetRadioId: configured?.target_radio_id ?? '',
      coverageClass,
      meta,
      forwardMarginDb,
      reverseMarginDb,
      limitingMarginDb,
      worstCaseLimitingMarginDb,
      limitingDirection,
      asymmetryDb,
      dependsOnHypotheses,
      summary,
      crossedWallIds: [...wallSet],
    };

    return { item, originalIndex };
  });

  indexed.sort((a, b) => {
    const sevDiff = a.item.meta.severity - b.item.meta.severity;
    if (sevDiff !== 0) return sevDiff;
    const marginA = a.item.worstCaseLimitingMarginDb ?? a.item.limitingMarginDb;
    const marginB = b.item.worstCaseLimitingMarginDb ?? b.item.limitingMarginDb;
    if (marginA !== null && marginB !== null && Math.abs(marginA - marginB) > 1e-9) {
      return marginA - marginB;
    }
    if (marginA !== null && marginB === null) return -1;
    if (marginA === null && marginB !== null) return 1;
    return a.originalIndex - b.originalIndex;
  });

  return {
    counts,
    reserveDb,
    items: indexed.map(entry => entry.item),
  };
}

// --- Link Budget Waterfall reconstruction (mirrors services/simulator/src/smart_environment/engines.py) ---

function antennaGainDb(radio: Radio, peakGain: number, angleDeg: number): number {
  if (radio.antenna === 'omnidirectional' || radio.beamwidth_deg >= 360) {
    return peakGain;
  }
  const delta = Math.abs((((angleDeg - radio.orientation_deg + 180) % 360) + 360) % 360 - 180);
  const half = Math.max(1, radio.beamwidth_deg / 2);
  const floor = peakGain - radio.side_lobe_attenuation_db;
  if (delta <= half) {
    const amplitude = Math.pow(Math.max(Math.cos((delta / half) * (Math.PI / 2)), 1e-3), radio.pattern_sharpness);
    return Math.max(peakGain + 20 * Math.log10(amplitude), floor);
  }
  return floor - 6 * Math.min(1, (delta - half) / Math.max(1, 180 - half));
}

function materialLossDb(material: Material, frequencyHz: number, bound: 'nominal' | 'low' | 'high'): number {
  const highBand = frequencyHz >= 3e9;
  const uncertainty = material.uncertainty;
  if (bound === 'nominal' || !uncertainty) {
    return highBand ? material.loss_db_5ghz : material.loss_db_24ghz;
  }
  if (bound === 'low') {
    return highBand ? uncertainty.loss_db_5ghz_low : uncertainty.loss_db_24ghz_low;
  }
  return highBand ? uncertainty.loss_db_5ghz_high : uncertainty.loss_db_24ghz_high;
}

function wallLossForBound(
  wall: Wall,
  material: Material | undefined,
  frequencyHz: number,
  bound: 'nominal' | 'low' | 'high',
): number {
  if (!material) return 0;
  return materialLossDb(material, frequencyHz, bound) + wall.thickness_m * 100 * material.extra_loss_db_per_cm;
}

export type WaterfallStepKind = 'tx' | 'gain' | 'path-loss' | 'wall' | 'other-loss' | 'received';

export type WaterfallStep = {
  id: string;
  label: string;
  detail: string;
  kind: WaterfallStepKind;
  deltaDb: number;
  startDbm: number;
  endDbm: number;
  wallId?: string;
  isLargestWall?: boolean;
};

export type BudgetWaterfall = {
  direction: 'forward' | 'reverse';
  txName: string;
  rxName: string;
  txRadioId: string;
  rxRadioId: string;
  steps: WaterfallStep[];
  txPowerDbm: number;
  receivedPowerDbm: number;
  sensitivityDbm: number | null;
  marginDb: number | null;
  noiseDbm: number;
  snrDb: number;
  largestWallStepId: string | null;
  largestWallLabel: string | null;
  largestWallLossDb: number | null;
  largestWallId: string | null;
  reconciled: boolean;
  residualDb: number;
};

export function buildBudgetWaterfall(
  project: Project,
  link: Link,
  direction: 'forward' | 'reverse',
  dirResult: DirectionResult,
): BudgetWaterfall {
  const isForward = direction === 'forward';
  const txDeviceId = isForward ? link.source_device_id : link.target_device_id;
  const rxDeviceId = isForward ? link.target_device_id : link.source_device_id;
  const txRadioId = isForward ? link.source_radio_id : link.target_radio_id;
  const rxRadioId = isForward ? link.target_radio_id : link.source_radio_id;

  const txDevice = project.devices.find(device => device.id === txDeviceId);
  const rxDevice = project.devices.find(device => device.id === rxDeviceId);
  const txRadio = txDevice?.radios.find(radio => radio.id === txRadioId);
  const rxRadio = rxDevice?.radios.find(radio => radio.id === rxRadioId);

  const txName = txDevice?.name ?? txDeviceId;
  const rxName = rxDevice?.name ?? rxDeviceId;
  const frequencyHz = txRadio?.frequency_hz ?? 2.412e9;

  const angleDeg =
    txDevice && rxDevice
      ? (Math.atan2(rxDevice.position.y - txDevice.position.y, rxDevice.position.x - txDevice.position.x) * 180) / Math.PI
      : 0;

  const txGain = txRadio ? antennaGainDb(txRadio, txRadio.tx_gain_dbi, angleDeg) : 0;
  const rxGain = rxRadio ? antennaGainDb(rxRadio, rxRadio.rx_gain_dbi, angleDeg + 180) : 0;
  const systemGain = project.settings.system_gain_db ?? 0;
  const totalGain = txGain + rxGain + systemGain;

  const extraLoss = (project.settings.extra_loss_db_per_m ?? 0) * dirResult.distance_m;
  const polarizationLoss =
    txRadio && rxRadio
      ? -20 *
        Math.log10(
          Math.max(Math.abs(Math.cos(((txRadio.polarization_deg - rxRadio.polarization_deg) * Math.PI) / 180)), 0.05),
        )
      : 0;
  const otherLoss = extraLoss + polarizationLoss;

  // Resolve per-wall losses, matching nominal/low/high scenario bounds if applicable
  const materialsById = new Map(project.building.materials.map(material => [material.id, material]));
  const wallsById = new Map(
    project.building.walls.map((wall, index) => [wall.id, { wall, number: index + 1 }]),
  );

  const crossedEntries = dirResult.crossed_wall_ids.map(wallId => {
    const info = wallsById.get(wallId);
    const material = info ? materialsById.get(info.wall.material_id) : undefined;
    return { wallId, info, material };
  });

  const boundsToTry: Array<'nominal' | 'low' | 'high'> = ['nominal', 'high', 'low'];
  let chosenWallLosses = crossedEntries.map(entry =>
    entry.info ? wallLossForBound(entry.info.wall, entry.material, frequencyHz, 'nominal') : 0,
  );
  let bestWallDiff = Math.abs(chosenWallLosses.reduce((sum, v) => sum + v, 0) - dirResult.wall_loss_db);

  for (const bound of boundsToTry) {
    const candidate = crossedEntries.map(entry =>
      entry.info ? wallLossForBound(entry.info.wall, entry.material, frequencyHz, bound) : 0,
    );
    const diff = Math.abs(candidate.reduce((sum, v) => sum + v, 0) - dirResult.wall_loss_db);
    if (diff < bestWallDiff - 1e-6) {
      chosenWallLosses = candidate;
      bestWallDiff = diff;
    }
  }

  // If project tx_power_dbm is missing in a stale edit, back-calculate it cleanly from dirResult
  const txPowerDbm =
    txRadio?.tx_power_dbm != null && Number.isFinite(txRadio.tx_power_dbm)
      ? txRadio.tx_power_dbm
      : dirResult.received_power_dbm - totalGain + dirResult.path_loss_db + dirResult.wall_loss_db + otherLoss;

  const steps: WaterfallStep[] = [];
  let running = txPowerDbm;

  steps.push({
    id: 'tx',
    label: 'Potencia TX',
    detail: `${txName} (${txRadioId})`,
    kind: 'tx',
    deltaDb: txPowerDbm,
    startDbm: txPowerDbm,
    endDbm: running,
  });

  if (Math.abs(totalGain) >= 0.05) {
    const gainParts: string[] = [];
    if (Math.abs(txGain) >= 0.05) gainParts.push(`TX ${txGain >= 0 ? '+' : ''}${txGain.toFixed(1)} dBi`);
    if (Math.abs(rxGain) >= 0.05) gainParts.push(`RX ${rxGain >= 0 ? '+' : ''}${rxGain.toFixed(1)} dBi`);
    if (Math.abs(systemGain) >= 0.05) gainParts.push(`sistema ${systemGain >= 0 ? '+' : ''}${systemGain.toFixed(1)} dB`);
    const next = running + totalGain;
    steps.push({
      id: 'gain',
      label: 'Ganancia antenas / sistema',
      detail: gainParts.join(' · ') || 'Ganancia neta',
      kind: 'gain',
      deltaDb: totalGain,
      startDbm: running,
      endDbm: next,
    });
    running = next;
  }

  {
    const next = running - dirResult.path_loss_db;
    steps.push({
      id: 'path-loss',
      label: 'Pérdida por distancia',
      detail: `${dirResult.distance_m.toFixed(1)} m en espacio/propagación`,
      kind: 'path-loss',
      deltaDb: -dirResult.path_loss_db,
      startDbm: running,
      endDbm: next,
    });
    running = next;
  }

  let largestWallStepId: string | null = null;
  let largestWallLabel: string | null = null;
  let largestWallLossDb: number | null = null;
  let largestWallId: string | null = null;

  crossedEntries.forEach((entry, index) => {
    const loss = chosenWallLosses[index];
    const next = running - loss;
    const stepId = `wall-${entry.wallId}-${index}`;
    const wallLabel = entry.info
      ? `Pared ${entry.info.number} · ${entry.material?.name ?? entry.info.wall.material_id}`
      : `Pared ${entry.wallId}`;
    const thicknessDetail = entry.info ? `${(entry.info.wall.thickness_m * 100).toFixed(0)} cm` : 'detalle no disponible';
    const doorDetail = entry.info?.wall.door ? ` · puerta ${entry.info.wall.door === 'unknown' ? 'desconocida' : 'cerrada'}` : '';

    steps.push({
      id: stepId,
      label: wallLabel,
      detail: `${thicknessDetail}${doorDetail}`,
      kind: 'wall',
      deltaDb: -loss,
      startDbm: running,
      endDbm: next,
      wallId: entry.wallId,
      isLargestWall: false,
    });

    if (loss > 0 && (largestWallLossDb === null || loss > largestWallLossDb)) {
      largestWallLossDb = loss;
      largestWallStepId = stepId;
      largestWallLabel = wallLabel;
      largestWallId = entry.wallId;
    }

    running = next;
  });

  if (largestWallStepId) {
    const targetStep = steps.find(step => step.id === largestWallStepId);
    if (targetStep) targetStep.isLargestWall = true;
  }

  const wallDiff = dirResult.wall_loss_db - chosenWallLosses.reduce((sum, v) => sum + v, 0);
  if (Math.abs(wallDiff) >= 0.05) {
    const next = running - wallDiff;
    steps.push({
      id: 'wall-adjust',
      label: 'Ajuste pérdida de paredes',
      detail: 'Diferencia por hipótesis de escenario',
      kind: 'other-loss',
      deltaDb: -wallDiff,
      startDbm: running,
      endDbm: next,
    });
    running = next;
  }

  if (Math.abs(otherLoss) >= 0.05) {
    const otherParts: string[] = [];
    if (Math.abs(extraLoss) >= 0.05) otherParts.push(`extra ${extraLoss.toFixed(1)} dB`);
    if (Math.abs(polarizationLoss) >= 0.05) otherParts.push(`polarización ${polarizationLoss.toFixed(1)} dB`);
    const next = running - otherLoss;
    steps.push({
      id: 'other-loss',
      label: 'Otras pérdidas / polarización',
      detail: otherParts.join(' · ') || 'Pérdidas adicionales',
      kind: 'other-loss',
      deltaDb: -otherLoss,
      startDbm: running,
      endDbm: next,
    });
    running = next;
  }

  const residualDb = dirResult.received_power_dbm - running;
  const reconciled = Math.abs(residualDb) <= 0.1;

  if (!reconciled) {
    steps.push({
      id: 'reconcile',
      label: 'Ajuste del modelo',
      detail: 'Diferencia frente a la señal calculada',
      kind: 'other-loss',
      deltaDb: residualDb,
      startDbm: running,
      endDbm: dirResult.received_power_dbm,
    });
    running = dirResult.received_power_dbm;
  }

  const sensitivityDbm = finiteOrNull(rxRadio?.sensitivity_dbm);
  const marginDb = finiteOrNull(dirResult.margin_db);

  steps.push({
    id: 'received',
    label: 'Señal recibida',
    detail:
      sensitivityDbm !== null
        ? `Sensibilidad ${formatDbm(sensitivityDbm)} · margen ${formatSignedDb(marginDb)}`
        : 'Sensibilidad del receptor sin definir',
    kind: 'received',
    deltaDb: dirResult.received_power_dbm,
    startDbm: dirResult.received_power_dbm,
    endDbm: dirResult.received_power_dbm,
  });

  return {
    direction,
    txName,
    rxName,
    txRadioId,
    rxRadioId,
    steps,
    txPowerDbm,
    receivedPowerDbm: dirResult.received_power_dbm,
    sensitivityDbm,
    marginDb,
    noiseDbm: dirResult.noise_dbm,
    snrDb: dirResult.snr_db,
    largestWallStepId,
    largestWallLabel,
    largestWallLossDb,
    largestWallId,
    reconciled,
    residualDb,
  };
}

// --- Helpers for PlacementSearch & ScenarioPanel ---

/**
 * Aggregates API-provided target coverage_class values for a placement candidate
 * without ever recomputing coverage_class from margins.
 */
export function candidateCoverageClass(candidate: CandidateEvaluation): CoverageClassValue {
  if (!candidate.targets.length) return 'no-data';
  let worst: CoverageClassValue = 'favourable';
  const rank: Record<CoverageClassValue, number> = {
    insufficient: 0,
    'no-data': 1,
    marginal: 2,
    favourable: 3,
  };
  for (const target of candidate.targets) {
    const cls = normalizeCoverageClass(target.coverage_class);
    if (rank[cls] < rank[worst]) worst = cls;
  }
  return worst;
}

export function outcomeLimitingMargin(outcome: ScenarioOutcome): number | null {
  const fwd = finiteOrNull(outcome.forward?.margin_db);
  const rev = finiteOrNull(outcome.reverse?.margin_db);
  if (fwd === null || rev === null) return null;
  return Math.min(fwd, rev);
}

export type ScenarioLinkAnalysis = {
  overallClass: CoverageClassValue;
  classChangesAcrossScenarios: boolean;
  signChangesAcrossScenarios: boolean;
  sensitiveToHypotheses: boolean;
  minLimitingMarginDb: number | null;
  maxLimitingMarginDb: number | null;
  nominalLimitingMarginDb: number | null;
  bestLimitingMarginDb: number | null;
  worstLimitingMarginDb: number | null;
};

export function analyzeScenarioLink(link: LinkScenarioResult): ScenarioLinkAnalysis {
  const overallClass = normalizeCoverageClass(link.coverage_class);
  const distinctClasses = new Set<CoverageClassValue>();
  const margins: number[] = [];

  let nominalLimitingMarginDb: number | null = null;
  let bestLimitingMarginDb: number | null = null;
  let worstLimitingMarginDb: number | null = null;

  for (const outcome of link.outcomes) {
    if (outcome.coverage_class) {
      distinctClasses.add(normalizeCoverageClass(outcome.coverage_class));
    }
    const lim = outcomeLimitingMargin(outcome);
    if (lim !== null) {
      margins.push(lim);
      if (outcome.scenario_id === 'nominal') nominalLimitingMarginDb = lim;
      else if (outcome.scenario_id === 'best') bestLimitingMarginDb = lim;
      else if (outcome.scenario_id === 'worst') worstLimitingMarginDb = lim;
    }
  }

  const classChangesAcrossScenarios = distinctClasses.size > 1;
  const signChangesAcrossScenarios = link.margin_sign === 'depends-on-hypotheses';

  return {
    overallClass,
    classChangesAcrossScenarios,
    signChangesAcrossScenarios,
    sensitiveToHypotheses: classChangesAcrossScenarios || signChangesAcrossScenarios,
    minLimitingMarginDb: margins.length ? Math.min(...margins) : null,
    maxLimitingMarginDb: margins.length ? Math.max(...margins) : null,
    nominalLimitingMarginDb,
    bestLimitingMarginDb,
    worstLimitingMarginDb,
  };
}
