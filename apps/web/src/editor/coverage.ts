import type { CoverageMapParameters, CoverageMapResult } from '../generated/coverage-map.ts';
import type { Project } from '../generated/project.ts';
import { stableEcho } from './echo.ts';
import { coverageClassColor } from './planVisuals.ts';

export type CoverageRequest = CoverageMapParameters & { project: Project };
export type NumericMapMetric = 'forward_dbm' | 'reverse_dbm' | 'forward_margin_db' | 'reverse_margin_db';
export type MapMetric = NumericMapMetric | 'coverage_class';
export type CoverageLayer = { result: CoverageMapResult; imageUrl: string; metric: MapMetric };

export const numericMetrics: readonly NumericMapMetric[] = [
  'forward_dbm',
  'reverse_dbm',
  'forward_margin_db',
  'reverse_margin_db',
];

export const allMapMetrics: readonly MapMetric[] = [
  'coverage_class',
  'forward_dbm',
  'reverse_dbm',
  'forward_margin_db',
  'reverse_margin_db',
];

const _metricNames = {
  forward_dbm: 'Señal AP → perfil',
  reverse_dbm: 'Señal perfil → AP',
  forward_margin_db: 'Margen AP → perfil',
  reverse_margin_db: 'Margen perfil → AP',
} as Record<MapMetric, string>;

// Keep coverage_class non-enumerable so Object.keys(metricNames) in savedMap.ts stays strictly
// the 4 numeric cell arrays while metricNames['coverage_class'] works everywhere.
Object.defineProperty(_metricNames, 'coverage_class', {
  value: 'Clasificación de cobertura',
  enumerable: false,
  configurable: true,
  writable: false,
});

export const metricNames: Record<MapMetric, string> = _metricNames;

const PERCEPTUAL_STOPS: ReadonlyArray<readonly [number, number, number]> = [
  [68, 30, 108],
  [59, 82, 139],
  [33, 145, 140],
  [94, 201, 98],
  [244, 224, 77],
];

export const MAP_SCALE_GRADIENT = `linear-gradient(90deg, ${PERCEPTUAL_STOPS.map(
  ([r, g, b], i) => `rgb(${r}, ${g}, ${b}) ${(i / (PERCEPTUAL_STOPS.length - 1)) * 100}%`,
).join(', ')})`;

const VALID_COVERAGE_CLASSES = new Set(['favourable', 'marginal', 'insufficient', 'no-data']);

export function mapExtent(result: CoverageMapResult) {
  const grid = result.parameters.grid;
  return {
    x: grid.origin_x_m,
    y: grid.origin_y_m,
    width: grid.width_m,
    height: grid.depth_m,
    textureWidth: result.columns * grid.resolution_m,
    textureHeight: result.rows * grid.resolution_m,
  };
}

export function mapGridDimensions(grid: Pick<CoverageMapParameters['grid'], 'width_m' | 'depth_m' | 'resolution_m'>) {
  return {
    columns: Math.max(1, Math.ceil(grid.width_m / grid.resolution_m - 1e-9)),
    rows: Math.max(1, Math.ceil(grid.depth_m / grid.resolution_m - 1e-9)),
  };
}

export function rasterCellSize(columns: number, rows: number) {
  return Math.max(1, Math.min(6, Math.floor(24000 / Math.max(columns, rows))));
}

function interpolatePerceptual(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  const scaled = clamped * (PERCEPTUAL_STOPS.length - 1);
  const lowIndex = Math.min(PERCEPTUAL_STOPS.length - 2, Math.floor(scaled));
  const frac = scaled - lowIndex;
  const [r1, g1, b1] = PERCEPTUAL_STOPS[lowIndex];
  const [r2, g2, b2] = PERCEPTUAL_STOPS[lowIndex + 1];
  const r = Math.round(r1 + (r2 - r1) * frac);
  const g = Math.round(g1 + (g2 - g1) * frac);
  const b = Math.round(b1 + (b2 - b1) * frac);
  return `rgb(${r}, ${g}, ${b})`;
}

export function mapColor(value: number | string | null | undefined, metric: MapMetric): string {
  if (metric === 'coverage_class') {
    if (typeof value === 'string') return coverageClassColor(value);
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value <= 0 ? coverageClassColor('insufficient') : coverageClassColor('favourable');
    }
    return coverageClassColor('no-data');
  }
  if (value === null || value === undefined || typeof value !== 'number' || !Number.isFinite(value)) {
    return '#737d80';
  }
  const margin = metric.includes('margin');
  const min = margin ? -30 : -100;
  const max = margin ? 40 : -30;
  const t = Math.max(0, Math.min(1, (value - min) / (max - min)));
  return interpolatePerceptual(t);
}

export function validateMapResult(result: CoverageMapResult, request: CoverageRequest, expectedHash: string) {
  const { project: _project, ...parameters } = request;
  const dimensions = mapGridDimensions(parameters.grid);
  const size = result.columns * result.rows;
  if (result.request_hash !== expectedHash || stableEcho(result.parameters) !== stableEcho(parameters)) {
    throw new Error('El mapa recibido pertenece a otros parámetros. Vuelve a calcular.');
  }
  const hasInvalidCoverageClass = result.cells.coverage_class != null && (
    !Array.isArray(result.cells.coverage_class)
    || result.cells.coverage_class.length !== size
    || result.cells.coverage_class.some(cls => !VALID_COVERAGE_CLASSES.has(cls))
  );
  if (
    !Number.isInteger(result.columns) || !Number.isInteger(result.rows) || result.columns < 1 || result.rows < 1 || size > 40000
    || result.columns !== dimensions.columns || result.rows !== dimensions.rows
    || [...numericMetrics, 'status'].some(name => {
      const values = result.cells[name as keyof typeof result.cells];
      return !Array.isArray(values) || values.length !== size;
    })
    || hasInvalidCoverageClass
    || result.points.length !== parameters.points.length
  ) {
    throw new Error('El mapa recibido está incompleto o tiene dimensiones no válidas.');
  }
}
