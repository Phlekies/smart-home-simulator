import type { CoverageMapResult } from '../generated/coverage-map.ts';
import type { Device, Material, Point, Project, Radio, Wall } from '../generated/project.ts';
import type { CoverageClass, LinkResult, SimulationResult } from '../generated/simulation-result.ts';
import { mapExtent } from './coverage.ts';

const END_TOLERANCE = 1e-9;
const PARALLEL_EPSILON = 1e-10;

export type WallIntersection3D = {
  wallId: string;
  t: number;
  x: number;
  y: number;
  z: number;
  point: Point;
};

export type Material3DPalette = {
  color: string;
  roughness: number;
  metalness: number;
  opacity: number;
};

export type DirectionalConeParams = {
  yawRad: number;
  azimuthRad: number;
  beamwidthRad: number;
  halfAngleRad: number;
  direction: [number, number, number];
  length: number;
  coneHeight: number;
  coneRadius: number;
};

export type CoveragePlaneTransform = {
  position: [number, number, number];
  width: number;
  depth: number;
  repeat: [number, number];
  offset: [number, number];
};

export type SceneBounds3D = {
  center: [number, number, number];
  size: [number, number, number];
  span: number;
  maxZ: number;
};

export type DeviceSummary3D = {
  limitingMarginDb: number | null;
  coverageClass: CoverageClass;
  color: string;
};

function crossingParameter(a: Point, b: Point, wall: Wall): [number, number, number] | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const wx = wall.end.x - wall.start.x;
  const wy = wall.end.y - wall.start.y;
  const determinant = dx * wy - dy * wx;
  if (Math.abs(determinant) < PARALLEL_EPSILON) return null;

  const qx = wall.start.x - a.x;
  const qy = wall.start.y - a.y;
  const t = (qx * wy - qy * wx) / determinant;
  const u = (qx * dy - qy * dx) / determinant;
  if (!(t > 1e-9 && t < 1 - 1e-9 && u >= -END_TOLERANCE && u <= 1 + END_TOLERANCE)) return null;

  const z = a.z + t * (b.z - a.z);
  if (z < wall.start.z || z > wall.start.z + wall.height_m) return null;
  return [t, u, z];
}

/**
 * Exact 3D intersection points where direct ray a -> b crosses closed/unknown walls
 * within their vertical interval [start.z, start.z + height_m].
 * Matches the simulator's direct-path crossing rules (open doors ignored, endpoint
 * disambiguation so grazing free ends/outside corners do not count as crossings).
 */
export function linkWallIntersections3D(a: Point, b: Point, walls: Wall[]): WallIntersection3D[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const closedWalls = walls.filter(wall => wall.door !== 'open');

  type HitRecord = { order: number; wall: Wall; t: number; z: number };
  type EndpointHit = HitRecord & { side: number };

  const chosen = new Map<number, HitRecord>();
  const endpoints = new Map<string, EndpointHit[]>();

  closedWalls.forEach((wall, order) => {
    const hit = crossingParameter(a, b, wall);
    if (!hit) return;
    const [t, u, z] = hit;
    if (u > END_TOLERANCE && u < 1 - END_TOLERANCE) {
      chosen.set(order, { order, wall, t, z });
      return;
    }
    const here = u <= END_TOLERANCE ? wall.start : wall.end;
    const other = u <= END_TOLERANCE ? wall.end : wall.start;
    const side = dx * (other.y - here.y) - dy * (other.x - here.x);
    if (side !== 0) {
      const key = `${here.x.toFixed(6)},${here.y.toFixed(6)}`;
      const group = endpoints.get(key) ?? [];
      group.push({ order, wall, t, z, side });
      endpoints.set(key, group);
    }
  });

  for (const group of endpoints.values()) {
    const left = group.filter(item => item.side > 0);
    const right = group.filter(item => item.side < 0);
    let counted: EndpointHit[];
    if (left.length !== right.length) {
      counted = left.length < right.length ? left : right;
    } else if (left.length > 0) {
      const leftMin = Math.min(...left.map(item => item.order));
      const rightMin = Math.min(...right.map(item => item.order));
      counted = leftMin <= rightMin ? left : right;
    } else {
      counted = [];
    }
    for (const item of counted) {
      chosen.set(item.order, item);
    }
  }

  return Array.from(chosen.values())
    .sort((first, second) => first.t - second.t || first.order - second.order)
    .map(({ wall, t, z }) => {
      const x = a.x + t * dx;
      const y = a.y + t * dy;
      return { wallId: wall.id, t, x, y, z, point: { x, y, z } };
    });
}

/**
 * Physically inspired PBR surface appearance for architectural wall materials.
 */
export function material3DPalette(material?: Pick<Material, 'id' | 'name'> | null): Material3DPalette {
  const descriptor = `${material?.id ?? ''} ${material?.name ?? ''}`.toLowerCase();

  if (/glass|vidrio|cristal|ventan/.test(descriptor)) {
    return { color: '#7dd3fc', roughness: 0.12, metalness: 0.16, opacity: 0.34 };
  }
  if (/metal|steel|acero|hierro|alumin|chapa|blind/.test(descriptor)) {
    return { color: '#64748b', roughness: 0.32, metalness: 0.78, opacity: 0.94 };
  }
  if (/brick|ladrillo|mampost|terracot/.test(descriptor)) {
    return { color: '#b96d53', roughness: 0.88, metalness: 0.04, opacity: 0.92 };
  }
  if (/concrete|hormig|cemento|piedra|stone|bloque/.test(descriptor)) {
    return { color: '#8f9aa1', roughness: 0.92, metalness: 0.06, opacity: 0.94 };
  }
  if (/wood|mader|roble|pino|carpint/.test(descriptor)) {
    return { color: '#ab7e52', roughness: 0.72, metalness: 0.04, opacity: 0.88 };
  }
  if (/drywall|tabique|pladur|yeso|plaster|gypsum|cart[oó]n/.test(descriptor)) {
    return { color: '#d4dcd4', roughness: 0.84, metalness: 0.02, opacity: 0.86 };
  }
  return { color: '#99aba3', roughness: 0.8, metalness: 0.05, opacity: 0.86 };
}

export const COVERAGE_COLORS_3D = {
  favourable: '#34d399',
  marginal: '#fbbf24',
  insufficient: '#f87171',
  'no-data': '#94a3b8',
} as const;

export function coverageClassColor3D(coverageClass?: string | null): string {
  if (coverageClass === 'favourable') return COVERAGE_COLORS_3D.favourable;
  if (coverageClass === 'marginal') return COVERAGE_COLORS_3D.marginal;
  if (coverageClass === 'insufficient') return COVERAGE_COLORS_3D.insufficient;
  return COVERAGE_COLORS_3D['no-data'];
}

/**
 * High-contrast 3D link ray color driven by coverage_class with fallback to status.
 */
export function linkColor3D(linkResult?: LinkResult | null): string {
  if (!linkResult) return COVERAGE_COLORS_3D['no-data'];
  if (linkResult.coverage_class) return coverageClassColor3D(linkResult.coverage_class);

  switch (linkResult.status) {
    case 'above-threshold':
      return COVERAGE_COLORS_3D.favourable;
    case 'below-threshold':
    case 'incompatible':
      return COVERAGE_COLORS_3D.insufficient;
    case 'unverified':
    case 'unsupported':
    default:
      return COVERAGE_COLORS_3D['no-data'];
  }
}

/**
 * Orientation and cone geometry parameters for a directional antenna in Three.js
 * coordinates where X = x, Y = z (up), Z = y.
 *
 * A local cone opening along +X rotated by rotation-y = yawRad points toward
 * (cos(orientation_deg), 0, sin(orientation_deg)).
 */
export function directionalConeParams(radio: Radio, length = 4.2): DirectionalConeParams | null {
  if (radio.antenna === 'omnidirectional') return null;
  if (!Number.isFinite(radio.beamwidth_deg) || radio.beamwidth_deg <= 0 || radio.beamwidth_deg >= 360) {
    return null;
  }
  const orientationDeg = Number.isFinite(radio.orientation_deg) ? radio.orientation_deg : 0;
  const azimuthRad = (orientationDeg * Math.PI) / 180;
  const yawRad = -azimuthRad;
  const beamwidthRad = (radio.beamwidth_deg * Math.PI) / 180;
  const halfAngleRad = beamwidthRad / 2;
  const clampedHalf = Math.min(halfAngleRad, Math.PI * 0.44);
  const safeLength = Math.max(0.5, length);
  const coneHeight = safeLength * Math.cos(clampedHalf);
  const coneRadius = safeLength * Math.sin(clampedHalf);
  const direction: [number, number, number] = [Math.cos(azimuthRad), 0, Math.sin(azimuthRad)];

  return {
    yawRad,
    azimuthRad,
    beamwidthRad,
    halfAngleRad,
    direction,
    length: safeLength,
    coneHeight,
    coneRadius,
  };
}

/**
 * World position, dimensions, and UV crop for rendering a 2D coverage raster
 * on a horizontal PlaneGeometry (rotated -PI/2 around X) at its true elevation.
 */
export function coveragePlaneTransform(result: CoverageMapResult): CoveragePlaneTransform {
  const extent = mapExtent(result);
  const heightM = result.parameters.grid.height_m;
  const y = Math.abs(heightM) < 0.004 ? 0.006 : heightM;
  const repeatX = extent.textureWidth > 0 ? Math.min(1, extent.width / extent.textureWidth) : 1;
  const repeatY = extent.textureHeight > 0 ? Math.min(1, extent.height / extent.textureHeight) : 1;

  return {
    position: [extent.x + extent.width / 2, y, extent.y + extent.height / 2],
    width: extent.width,
    depth: extent.height,
    repeat: [repeatX, repeatY],
    offset: [0, 1 - repeatY],
  };
}

export function sceneBounds3D(project: Project): SceneBounds3D {
  const xs = [0, project.building.width_m];
  const ys = [0, project.building.depth_m];
  const zs = [0, 2.6];

  for (const wall of project.building.walls) {
    xs.push(wall.start.x, wall.end.x);
    ys.push(wall.start.y, wall.end.y);
    zs.push(wall.start.z, wall.start.z + wall.height_m);
  }
  for (const device of project.devices) {
    xs.push(device.position.x);
    ys.push(device.position.y);
    zs.push(device.position.z);
  }

  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);

  const sx = Math.max(2, maxX - minX);
  const sy = Math.max(2, maxZ - minZ);
  const sz = Math.max(2, maxY - minY);

  return {
    center: [(minX + maxX) / 2, (minZ + maxZ) / 2, (minY + maxY) / 2],
    size: [sx, sy, sz],
    span: Math.max(sx, sz, 6),
    maxZ,
  };
}

const CLASS_SEVERITY: Record<NonNullable<CoverageClass>, number> = {
  insufficient: 0,
  marginal: 1,
  'no-data': 2,
  favourable: 3,
};

/**
 * Summarizes the worst limiting margin and coverage class across links incident to a device.
 */
export function deviceSummary3D(
  device: Device,
  project: Project,
  result?: SimulationResult | null,
): DeviceSummary3D {
  if (!result) {
    return { limitingMarginDb: null, coverageClass: null, color: COVERAGE_COLORS_3D['no-data'] };
  }
  const incidentIds = new Set(
    project.links
      .filter(link => link.source_device_id === device.id || link.target_device_id === device.id)
      .map(link => link.id),
  );
  const incidentResults = result.links.filter(item => incidentIds.has(item.id));
  if (incidentResults.length === 0) {
    return { limitingMarginDb: null, coverageClass: null, color: COVERAGE_COLORS_3D['no-data'] };
  }

  let worstMargin: number | null = null;
  let worstClass: NonNullable<CoverageClass> | null = null;
  let fallbackColor: string = COVERAGE_COLORS_3D['no-data'];

  for (const linkResult of incidentResults) {
    const candidateMargin = linkResult.limiting_margin_db ?? (() => {
      const f = linkResult.forward?.margin_db;
      const r = linkResult.reverse?.margin_db;
      if (f != null && r != null) return Math.min(f, r);
      return f ?? r ?? null;
    })();
    if (candidateMargin !== null && (worstMargin === null || candidateMargin < worstMargin)) {
      worstMargin = candidateMargin;
    }

    const cls = linkResult.coverage_class;
    if (cls && (worstClass === null || CLASS_SEVERITY[cls] < CLASS_SEVERITY[worstClass])) {
      worstClass = cls;
    } else if (!cls) {
      const c = linkColor3D(linkResult);
      if (c === COVERAGE_COLORS_3D.insufficient) fallbackColor = c;
      else if (c === COVERAGE_COLORS_3D.favourable && fallbackColor === COVERAGE_COLORS_3D['no-data']) fallbackColor = c;
    }
  }

  return {
    limitingMarginDb: worstMargin,
    coverageClass: worstClass,
    color: worstClass ? coverageClassColor3D(worstClass) : fallbackColor,
  };
}
