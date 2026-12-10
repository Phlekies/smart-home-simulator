import type { CoverageMapResult } from '../generated/coverage-map.ts';
import type { Device, Material, Point, Wall } from '../generated/project.ts';

export type CoverageClassValue = 'favourable' | 'marginal' | 'insufficient' | 'no-data';

export type CoverageCellSample = {
  x: number;
  y: number;
  column: number;
  row: number;
  index: number;
  forward_dbm: number | null;
  reverse_dbm: number | null;
  forward_margin_db: number | null;
  reverse_margin_db: number | null;
  limiting_margin_db: number | null;
  coverage_class: CoverageClassValue | null;
  status: 'computed' | 'partial' | 'not-computed';
};

export type MaterialVisualKind = 'concrete' | 'brick' | 'wood' | 'glass' | 'drywall' | 'metal' | 'generic';

export type MaterialVisualStyle = {
  kind: MaterialVisualKind;
  stroke: string;
  opacity: number;
  dasharray?: string;
  label: string;
};

export type DeviceIconKind = 'router' | 'camera' | 'thermostat' | 'plug' | 'smoke' | 'sensor' | 'generic';

export type SnapEndpointResult = {
  point: Point;
  snappedVertex: Point | null;
  lockedAngleDeg: number | null;
};

const COVERAGE_CLASS_COLORS: Record<CoverageClassValue, string> = {
  favourable: '#2ea06b',
  marginal: '#d99b26',
  insufficient: '#d9534f',
  'no-data': '#64748b',
};

const COVERAGE_CLASS_LABELS: Record<CoverageClassValue, string> = {
  favourable: 'Favorable',
  marginal: 'Marginal',
  insufficient: 'Insuficiente',
  'no-data': 'Sin datos',
};

const VERTEX_SNAP_RADIUS_M = 0.3;
const GRID_STEP_M = 0.1;
const MIN_COORD_M = -10000;
const MAX_COORD_M = 10000;

function normalizeText(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

function clampCoord(value: number): number {
  return Math.max(MIN_COORD_M, Math.min(MAX_COORD_M, value));
}

function snapToGrid(value: number): number {
  return Math.round(value / GRID_STEP_M) * GRID_STEP_M;
}

function roundClean(value: number): number {
  return Math.round(value * 1e6) / 1e6;
}

export function normalizeCoverageClass(cls: string | null | undefined): CoverageClassValue {
  if (cls === 'favourable' || cls === 'marginal' || cls === 'insufficient' || cls === 'no-data') {
    return cls;
  }
  return 'no-data';
}

export function coverageClassColor(cls: string | null | undefined): string {
  return COVERAGE_CLASS_COLORS[normalizeCoverageClass(cls)];
}

export function coverageClassLabel(cls: string | null | undefined): string {
  return COVERAGE_CLASS_LABELS[normalizeCoverageClass(cls)];
}

export function sampleCoverageCell(result: CoverageMapResult, x: number, y: number): CoverageCellSample | null {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const { grid } = result.parameters;
  if (!Number.isFinite(grid.resolution_m) || grid.resolution_m <= 0) return null;
  if (result.columns < 1 || result.rows < 1) return null;

  const relX = x - grid.origin_x_m;
  const relY = y - grid.origin_y_m;
  if (relX < 0 || relY < 0 || relX >= grid.width_m || relY >= grid.depth_m) {
    return null;
  }

  const column = Math.min(result.columns - 1, Math.floor(relX / grid.resolution_m));
  const row = Math.min(result.rows - 1, Math.floor(relY / grid.resolution_m));
  if (column < 0 || row < 0 || column >= result.columns || row >= result.rows) {
    return null;
  }

  const index = row * result.columns + column;
  const { cells } = result;
  if (index < 0 || index >= cells.status.length) return null;

  const forwardMargin = cells.forward_margin_db[index] ?? null;
  const reverseMargin = cells.reverse_margin_db[index] ?? null;
  let limitingMargin: number | null = null;
  if (forwardMargin !== null && reverseMargin !== null) {
    limitingMargin = Math.min(forwardMargin, reverseMargin);
  } else if (forwardMargin !== null && forwardMargin < 0) {
    limitingMargin = forwardMargin;
  } else if (reverseMargin !== null && reverseMargin < 0) {
    limitingMargin = reverseMargin;
  }

  const rawClass = Array.isArray(cells.coverage_class) ? cells.coverage_class[index] ?? null : null;

  return {
    x,
    y,
    column,
    row,
    index,
    forward_dbm: cells.forward_dbm[index] ?? null,
    reverse_dbm: cells.reverse_dbm[index] ?? null,
    forward_margin_db: forwardMargin,
    reverse_margin_db: reverseMargin,
    limiting_margin_db: limitingMargin,
    coverage_class: rawClass,
    status: cells.status[index],
  };
}

export function materialVisualStyle(material: Material | undefined | null): MaterialVisualStyle {
  if (!material) {
    return { kind: 'generic', stroke: '#9eb0a8', opacity: 1, label: 'Pared' };
  }
  const text = normalizeText(`${material.id} ${material.name}`);

  if (/(vidrio|cristal|glass|ventana|window|acristal)/.test(text)) {
    return { kind: 'glass', stroke: '#5cc8d8', opacity: 0.78, label: material.name };
  }
  if (/(metal|acero|steel|aluminio|aluminum|chapa|blindad|hierro|iron)/.test(text)) {
    return { kind: 'metal', stroke: '#93a8ba', opacity: 1, label: material.name };
  }
  if (/(hormigon|concrete|armado|estructural|carga|piedra|stone|bloque|cemento)/.test(text)) {
    return { kind: 'concrete', stroke: '#5d7285', opacity: 1, label: material.name };
  }
  if (/(ladrillo|brick|mampost|ceram|adobe|terracot|fabrica|fachada)/.test(text)) {
    return { kind: 'brick', stroke: '#c77c5c', opacity: 1, label: material.name };
  }
  if (/(madera|wood|roble|pino|timber|puerta|door|carpinter|dm|mdf)/.test(text)) {
    return { kind: 'wood', stroke: '#c69253', opacity: 1, label: material.name };
  }
  if (/(tabique|drywall|pladur|yeso|gypsum|plaster|carton|ligero|partition)/.test(text)) {
    return { kind: 'drywall', stroke: '#b5c2bc', opacity: 1, label: material.name };
  }

  // Fallback by 2.4 GHz attenuation so custom materials remain visually distinct.
  if (material.loss_db_24ghz >= 10) {
    return { kind: 'concrete', stroke: '#5d7285', opacity: 1, label: material.name };
  }
  if (material.loss_db_24ghz >= 5) {
    return { kind: 'brick', stroke: '#c77c5c', opacity: 1, label: material.name };
  }
  return { kind: 'drywall', stroke: '#b5c2bc', opacity: 1, label: material.name };
}

export function deviceIconKind(device: Pick<Device, 'role' | 'name'>): DeviceIconKind {
  const name = normalizeText(device.name);

  if (
    device.role === 'access-point'
    || device.role === 'router'
    || device.role === 'controller'
    || device.role === 'bridge'
    || /\b(router|ap|wifi|wi-fi|gateway|hub|coordinador|coordinator|controller|controlador|bridge|puente|repeater|repetidor|mesh)\b/.test(name)
    || /punto de acceso|access point/.test(name)
  ) {
    return 'router';
  }
  if (/(camara|camera|\bcam\b|timbre|doorbell|video|cctv|vigilancia)/.test(name)) {
    return 'camera';
  }
  if (/(termostato|thermostat|clima|hvac|calefaccion|radiador|aire acondicionado|\bac\b)/.test(name)) {
    return 'thermostat';
  }
  if (/(enchufe|plug|outlet|\btoma\b|socket|interruptor|switch|\brele\b|relay|bombilla|lampara|light|lamp)/.test(name)) {
    return 'plug';
  }
  if (/(humo|smoke|incendio|fire|alarma|alarm|sirena|siren|\bgas\b|\bco2\b|monoxido|fuga|leak)/.test(name)) {
    return 'smoke';
  }
  if (/(sensor|ventana|window|puerta|door|movimiento|motion|\bpir\b|presencia|presence|temperatura|temperature|humedad|humidity|contacto|contact|detector)/.test(name)) {
    return 'sensor';
  }
  return 'generic';
}

function closestVertex(target: Point, otherWalls: Wall[], radius: number): Point | null {
  let best: Point | null = null;
  let bestDist = radius + 1e-9;
  for (const wall of otherWalls) {
    for (const vertex of [wall.start, wall.end]) {
      const dist = Math.hypot(vertex.x - target.x, vertex.y - target.y);
      if (dist <= bestDist) {
        bestDist = dist;
        best = vertex;
      }
    }
  }
  return best;
}

export function snapWallEndpointWithInfo(
  point: Point,
  otherEnd: Point,
  otherWalls: Wall[],
  lockAngles: boolean,
): SnapEndpointResult {
  const z = Number.isFinite(point.z) ? point.z : 0;

  if (lockAngles) {
    const dx = point.x - otherEnd.x;
    const dy = point.y - otherEnd.y;
    const rawDist = Math.hypot(dx, dy);
    if (rawDist < 1e-9) {
      return {
        point: { x: clampCoord(roundClean(otherEnd.x)), y: clampCoord(roundClean(otherEnd.y)), z },
        snappedVertex: null,
        lockedAngleDeg: 0,
      };
    }

    const sector = Math.round(Math.atan2(dy, dx) / (Math.PI / 4));
    const angleRad = sector * (Math.PI / 4);
    const angleDeg = ((sector * 45) % 360 + 360) % 360;
    const ux = Math.cos(angleRad);
    const uy = Math.sin(angleRad);
    const projected = Math.max(0, dx * ux + dy * uy);

    let snappedX: number;
    let snappedY: number;

    if (angleDeg % 90 === 0) {
      // Exact horizontal or vertical: keep the orthogonal coordinate fixed to otherEnd.
      if (angleDeg === 0 || angleDeg === 180) {
        const sign = angleDeg === 0 ? 1 : -1;
        snappedX = snapToGrid(otherEnd.x + sign * projected);
        snappedY = otherEnd.y;
      } else {
        const sign = angleDeg === 90 ? 1 : -1;
        snappedX = otherEnd.x;
        snappedY = snapToGrid(otherEnd.y + sign * projected);
      }
    } else {
      // Exact 45° diagonal: equal delta on both axes, snapped in 0.1 m increments.
      const signX = ux >= 0 ? 1 : -1;
      const signY = uy >= 0 ? 1 : -1;
      const leg = snapToGrid(projected / Math.SQRT2);
      snappedX = otherEnd.x + signX * leg;
      snappedY = otherEnd.y + signY * leg;
    }

    const candidate: Point = {
      x: clampCoord(roundClean(snappedX)),
      y: clampCoord(roundClean(snappedY)),
      z,
    };

    // If a wall vertex is within snap radius AND lies right on this locked 45° ray, snap to it.
    let bestAlignedVertex: Point | null = null;
    let bestAlignedDist = VERTEX_SNAP_RADIUS_M + 1e-9;
    for (const wall of otherWalls) {
      for (const vertex of [wall.start, wall.end]) {
        const vx = vertex.x - otherEnd.x;
        const vy = vertex.y - otherEnd.y;
        const vProj = vx * ux + vy * uy;
        const perp = Math.abs(vx * (-uy) + vy * ux);
        const distToCand = Math.hypot(vertex.x - candidate.x, vertex.y - candidate.y);
        if (vProj > 0.05 && perp <= 0.02 && distToCand <= bestAlignedDist) {
          bestAlignedDist = distToCand;
          bestAlignedVertex = vertex;
        }
      }
    }

    if (bestAlignedVertex) {
      return {
        point: { x: clampCoord(roundClean(bestAlignedVertex.x)), y: clampCoord(roundClean(bestAlignedVertex.y)), z },
        snappedVertex: bestAlignedVertex,
        lockedAngleDeg: angleDeg,
      };
    }

    return { point: candidate, snappedVertex: null, lockedAngleDeg: angleDeg };
  }

  const vertex = closestVertex(point, otherWalls, VERTEX_SNAP_RADIUS_M);
  if (vertex) {
    return {
      point: { x: clampCoord(roundClean(vertex.x)), y: clampCoord(roundClean(vertex.y)), z },
      snappedVertex: vertex,
      lockedAngleDeg: null,
    };
  }

  return {
    point: { x: clampCoord(roundClean(snapToGrid(point.x))), y: clampCoord(roundClean(snapToGrid(point.y))), z },
    snappedVertex: null,
    lockedAngleDeg: null,
  };
}

export function snapWallEndpoint(
  point: Point,
  otherEnd: Point,
  otherWalls: Wall[],
  lockAngles: boolean,
): Point {
  return snapWallEndpointWithInfo(point, otherEnd, otherWalls, lockAngles).point;
}
