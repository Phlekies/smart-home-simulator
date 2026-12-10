import { useEffect, useId, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { Point, Project, Wall } from './generated/project';
import type { LinkResult, SimulationResult } from './generated/simulation-result';
import { referenceBounds } from './editor/reference';
import type { PlanReference } from './editor/reference';
import type { CoverageLayer } from './editor/coverage';
import { mapExtent, metricNames } from './editor/coverage';
import {
  coverageClassColor,
  coverageClassLabel,
  deviceIconKind,
  materialVisualStyle,
  sampleCoverageCell,
  snapWallEndpointWithInfo,
} from './editor/planVisuals';
import type { CoverageCellSample, DeviceIconKind } from './editor/planVisuals';
import { doorNames } from './editor/uncertainty';
import { downloadBlob } from './editor/files';
import { createPlanImage } from './editor/planImage';
import { panView, visibleBounds, zoomView } from './editor/viewport';
import type { Bounds, View } from './editor/viewport';
import './plan-visuals.css';

export type PlacementPin = {
  id: string;
  rank: number;
  label: string;
  position: Point;
  worstMarginDb: number | null;
  coverageClass?: string | null;
  deltaDb: number | null;
  selected?: boolean;
};

type Pan = { pointerId: number; clientX: number; clientY: number; view: View; worldPerPixel: number };

type Drag =
  | {
      kind: 'device' | 'wall';
      id: string;
      pointerId: number;
      anchor: Point;
      x: number;
      y: number;
      minX: number;
      minY: number;
      maxX: number;
      maxY: number;
      appliedX: number;
      appliedY: number;
      started: boolean;
    }
  | {
      kind: 'wall-start' | 'wall-end';
      id: string;
      pointerId: number;
      fixedEnd: Point;
      lastPoint: Point;
      started: boolean;
    };

type ProbeState = {
  x: number;
  y: number;
  sample: CoverageCellSample;
};

type SnapFeedback = {
  snappedVertex: Point | null;
  lockedAngleDeg: number | null;
  origin: Point | null;
  target: Point | null;
};

const snap = (n: number) => Math.round(n * 10) / 10;
const clamp = (n: number, min = -10000, max = 10000) => Math.max(min, Math.min(max, n));
const planMetres = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 3 });

function formatSignedDb(value: number): string {
  const rounded = Math.abs(value) < 0.05 ? 0 : value;
  const sign = rounded > 0 ? '+' : '';
  return `${sign}${rounded.toFixed(1)} dB`;
}

function formatDbm(value: number | null): string {
  return value === null ? 'Sin datos' : `${value.toFixed(1)} dBm`;
}

function formatMargin(value: number | null): string {
  return value === null ? 'Sin datos' : formatSignedDb(value);
}

function linkSemanticColor(linkResult: LinkResult | undefined): string {
  if (!linkResult) return '#6e8e83';
  if (linkResult.coverage_class) return coverageClassColor(linkResult.coverage_class);
  if (linkResult.status === 'below-threshold' || linkResult.status === 'incompatible') return '#d9534f';
  if (linkResult.status === 'above-threshold') return '#2ea06b';
  return '#6e8e83';
}

function linkLimitingMargin(linkResult: LinkResult | undefined): number | null {
  if (!linkResult) return null;
  if (linkResult.limiting_margin_db !== undefined && linkResult.limiting_margin_db !== null) {
    return linkResult.limiting_margin_db;
  }
  const fwd = linkResult.forward?.margin_db;
  const rev = linkResult.reverse?.margin_db;
  if (typeof fwd === 'number' && typeof rev === 'number') return Math.min(fwd, rev);
  if (typeof fwd === 'number' && fwd < 0) return fwd;
  if (typeof rev === 'number' && rev < 0) return rev;
  return null;
}

function DeviceGlyph({ kind }: { kind: DeviceIconKind }) {
  const stroke = '#0f1c1b';
  switch (kind) {
    case 'router':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <path d="M -0.18 -0.02 A 0.22 0.22 0 0 1 0.18 -0.02" fill="none" stroke={stroke} strokeWidth=".065" strokeLinecap="round" />
          <path d="M -0.10 0.06 A 0.12 0.12 0 0 1 0.10 0.06" fill="none" stroke={stroke} strokeWidth=".065" strokeLinecap="round" />
          <circle cx="0" cy="0.16" r=".055" fill={stroke} />
        </g>
      );
    case 'camera':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <rect x="-0.20" y="-0.11" width="0.27" height="0.22" rx="0.05" fill={stroke} />
          <polygon points="0.08,-0.04 0.22,-0.12 0.22,0.12 0.08,0.04" fill={stroke} />
          <circle cx="-0.07" cy="0" r=".055" fill="#79d9b2" />
        </g>
      );
    case 'thermostat':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <circle cx="0" cy="0" r=".19" fill="none" stroke={stroke} strokeWidth=".055" />
          <line x1="0" y1="0" x2="0.10" y2="-0.09" stroke={stroke} strokeWidth=".06" strokeLinecap="round" />
          <circle cx="0" cy="0" r=".045" fill={stroke} />
        </g>
      );
    case 'plug':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <line x1="-0.08" y1="-0.18" x2="-0.08" y2="-0.04" stroke={stroke} strokeWidth=".06" strokeLinecap="round" />
          <line x1="0.08" y1="-0.18" x2="0.08" y2="-0.04" stroke={stroke} strokeWidth=".06" strokeLinecap="round" />
          <path d="M -0.15 -0.04 H 0.15 V 0.05 A 0.15 0.15 0 0 1 -0.15 0.05 Z" fill={stroke} />
          <line x1="0" y1="0.14" x2="0" y2="0.22" stroke={stroke} strokeWidth=".06" strokeLinecap="round" />
        </g>
      );
    case 'smoke':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <circle cx="0" cy="0" r=".19" fill="none" stroke={stroke} strokeWidth=".05" strokeDasharray=".09 .05" />
          <circle cx="0" cy="0" r=".08" fill={stroke} />
        </g>
      );
    case 'sensor':
      return (
        <g pointerEvents="none" aria-hidden="true">
          <polygon points="0,-0.20 0.18,0 0,0.20 -0.18,0" fill="none" stroke={stroke} strokeWidth=".06" strokeLinejoin="round" />
          <circle cx="0" cy="0" r=".055" fill={stroke} />
        </g>
      );
    default:
      return <circle cx="0" cy="0" r=".10" fill={stroke} pointerEvents="none" aria-hidden="true" />;
  }
}

export type PlanProps = {
  project: Project;
  selected: string;
  onSelect: (id: string) => void;
  onMove: (id: string, x: number, y: number) => void;
  result: SimulationResult | null;
  tool: 'select' | 'wall';
  selectedWallId: string | null;
  reference: PlanReference | null;
  coverageLayer: CoverageLayer | null;
  onSelectWall: (id: string) => void;
  onAddWall: (start: Point, end: Point) => void;
  onMoveWall: (id: string, dx: number, dy: number) => void;
  onGestureStart: () => void;
  onGestureEnd: () => void;
  onEditWallEndpoints?: (id: string, start: Point, end: Point) => void;
  onToggleDoor?: (id: string) => void;
  highlightedLinkId?: string | null;
  highlightedWallIds?: string[];
  placementPins?: PlacementPin[];
  hoveredPinId?: string | null;
  onHoverPin?: (id: string | null) => void;
  onSelectPin?: (id: string) => void;
  roomLabels?: Array<{ name: string; x: number; y: number }>;
  smoothMap?: boolean;
};

export default function Plan({
  project,
  selected,
  onSelect,
  onMove,
  result,
  tool,
  selectedWallId,
  reference,
  coverageLayer,
  onSelectWall,
  onAddWall,
  onMoveWall,
  onGestureStart,
  onGestureEnd,
  onEditWallEndpoints,
  onToggleDoor,
  highlightedLinkId = null,
  highlightedWallIds,
  placementPins,
  hoveredPinId = null,
  onHoverPin,
  onSelectPin,
  roomLabels,
  smoothMap = false,
}: PlanProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const mapClipId = useId();
  const smoothFilterId = useId();
  const glowFilterId = useId();
  const drag = useRef<Drag | null>(null);
  const [frozenBounds, setFrozenBounds] = useState<Bounds | null>(null);
  const [drawingStart, setDrawingStart] = useState<Point | null>(null);
  const [drawingEnd, setDrawingEnd] = useState<Point | null>(null);
  const [drawingMessage, setDrawingMessage] = useState('');
  const [snapFeedback, setSnapFeedback] = useState<SnapFeedback | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [probe, setProbe] = useState<ProbeState | null>(null);
  const [view, setView] = useState<View | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportMessage, setExportMessage] = useState('');
  const exportPending = useRef(false);
  const latestExport = useRef({ project, coverageLayer, reference });
  latestExport.current = { project, coverageLayer, reference };
  const pan = useRef<Pan | null>(null);
  const endGesture = useRef(onGestureEnd);
  endGesture.current = onGestureEnd;

  const allX = project.devices
    .map(d => d.position.x)
    .concat(project.building.walls.flatMap(w => [w.start.x, w.end.x]))
    .concat((placementPins ?? []).map(p => p.position.x));
  const allY = project.devices
    .map(d => d.position.y)
    .concat(project.building.walls.flatMap(w => [w.start.y, w.end.y]))
    .concat((placementPins ?? []).map(p => p.position.y));
  const imageBounds = reference?.visible ? referenceBounds(reference.widthPx, reference.heightPx, reference.placement) : null;
  const calibration = reference?.visible ? reference.calibration : null;
  if (imageBounds) {
    allX.push(imageBounds.minX, imageBounds.maxX);
    allY.push(imageBounds.minY, imageBounds.maxY);
  }
  const mapGrid = coverageLayer ? mapExtent(coverageLayer.result) : null;
  if (mapGrid) {
    allX.push(mapGrid.x, mapGrid.x + mapGrid.width);
    allY.push(mapGrid.y, mapGrid.y + mapGrid.height);
  }
  const liveBounds = {
    minX: Math.min(0, ...allX) - 2,
    minY: Math.min(0, ...allY) - 2,
    maxX: Math.max(project.building.width_m, ...allX) + 2,
    maxY: Math.max(project.building.depth_m, ...allY) + 2,
  };
  const bounds = frozenBounds ?? liveBounds;
  const visible = visibleBounds(bounds, view);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;

  useEffect(() => {
    if (!coverageLayer) setProbe(null);
  }, [coverageLayer]);

  useEffect(() => {
    // Ctrl/Cmd + wheel zooms around the pointer; a plain wheel keeps scrolling the page.
    const svg = svgRef.current;
    if (!svg) return;
    function wheel(event: WheelEvent) {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const matrix = svgRef.current?.getScreenCTM();
      const at = matrix ? new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse()) : undefined;
      setView(current => zoomView(boundsRef.current, current, event.deltaY < 0 ? 1.25 : 1 / 1.25, at && { x: at.x, y: at.y }));
    }
    svg.addEventListener('wheel', wheel, { passive: false });
    return () => svg.removeEventListener('wheel', wheel);
  }, []);

  function startPan(event: PointerEvent<SVGSVGElement>) {
    const svg = svgRef.current;
    if (!svg || !view) return false;
    const width = svg.getBoundingClientRect().width || 1;
    pan.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: event.clientY,
      view,
      worldPerPixel: (visible.maxX - visible.minX) / width,
    };
    svg.setPointerCapture(event.pointerId);
    event.preventDefault();
    return true;
  }

  async function exportImage() {
    const svg = svgRef.current;
    if (!svg || exportPending.current) return;
    const snapshot = latestExport.current;
    const apId = snapshot.coverageLayer?.result.parameters.access_point_device_id;
    const apName = snapshot.project.devices.find(device => device.id === apId)?.name;
    exportPending.current = true;
    setExporting(true);
    setExportMessage('Preparando la imagen…');
    try {
      const { blob, width, height } = await createPlanImage(svg, liveBounds, snapshot.project.name, snapshot.coverageLayer, apName);
      if (svgRef.current !== svg) return;
      const current = latestExport.current;
      if (
        current.project !== snapshot.project
        || current.coverageLayer !== snapshot.coverageLayer
        || JSON.stringify(current.reference) !== JSON.stringify(snapshot.reference)
      ) {
        throw new Error('El plano o el mapa cambió durante la exportación. Vuelve a preparar la imagen.');
      }
      const slug = snapshot.project.name
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Za-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      downloadBlob(blob, `${slug || 'plano'}.png`);
      setExportMessage(`Imagen del plano completo exportada (${width} × ${height} px).`);
    } catch (e) {
      if (svgRef.current === svg) setExportMessage(`No se pudo exportar la imagen. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      exportPending.current = false;
      if (svgRef.current === svg) setExporting(false);
    }
  }

  useEffect(() => {
    setDrawingStart(null);
    setDrawingEnd(null);
    setDrawingMessage('');
    setSnapFeedback(null);
    setFrozenBounds(null);
  }, [tool]);

  useEffect(
    () => () => {
      if (drag.current?.started) endGesture.current();
    },
    [],
  );

  function rawPosition(event: { clientX: number; clientY: number }): Point | null {
    const matrix = svgRef.current?.getScreenCTM();
    if (!matrix) return null;
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
    return { x: clamp(p.x), y: clamp(p.y), z: 0 };
  }

  function position(event: { clientX: number; clientY: number }): Point | null {
    const p = rawPosition(event);
    if (!p) return null;
    return { x: clamp(snap(p.x)), y: clamp(snap(p.y)), z: 0 };
  }

  function finishDrag() {
    if (pan.current) {
      if (svgRef.current?.hasPointerCapture(pan.current.pointerId)) svgRef.current.releasePointerCapture(pan.current.pointerId);
      pan.current = null;
    }
    const current = drag.current;
    drag.current = null;
    setSnapFeedback(null);
    if (!drawingStart) setFrozenBounds(null);
    if (current?.started) onGestureEnd();
    if (current && svgRef.current?.hasPointerCapture(current.pointerId)) svgRef.current.releasePointerCapture(current.pointerId);
  }

  function startDrag(event: PointerEvent<SVGGElement>, kind: 'device' | 'wall', id: string) {
    if (tool !== 'select' || event.button !== 0 || drag.current) return;
    const anchor = position(event);
    if (!anchor) return;
    event.stopPropagation();
    event.preventDefault();
    const device = project.devices.find(d => d.id === id);
    const wall = project.building.walls.find(w => w.id === id);
    if (kind === 'device' && device) {
      onSelect(id);
      drag.current = {
        kind,
        id,
        pointerId: event.pointerId,
        anchor,
        x: device.position.x,
        y: device.position.y,
        minX: device.position.x,
        maxX: device.position.x,
        minY: device.position.y,
        maxY: device.position.y,
        appliedX: 0,
        appliedY: 0,
        started: false,
      };
    } else if (kind === 'wall' && wall) {
      onSelectWall(id);
      drag.current = {
        kind,
        id,
        pointerId: event.pointerId,
        anchor,
        x: wall.start.x,
        y: wall.start.y,
        minX: Math.min(wall.start.x, wall.end.x),
        maxX: Math.max(wall.start.x, wall.end.x),
        minY: Math.min(wall.start.y, wall.end.y),
        maxY: Math.max(wall.start.y, wall.end.y),
        appliedX: 0,
        appliedY: 0,
        started: false,
      };
    }
    if (drag.current) {
      setProbe(null);
      setFrozenBounds(liveBounds);
      svgRef.current?.setPointerCapture(event.pointerId);
    }
  }

  function startWallHandleDrag(event: PointerEvent<SVGGElement>, wall: Wall, endKind: 'wall-start' | 'wall-end') {
    if (tool !== 'select' || event.button !== 0 || drag.current || !onEditWallEndpoints) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectWall(wall.id);
    const fixedEnd = endKind === 'wall-start' ? wall.end : wall.start;
    const movingEnd = endKind === 'wall-start' ? wall.start : wall.end;
    drag.current = {
      kind: endKind,
      id: wall.id,
      pointerId: event.pointerId,
      fixedEnd: { ...fixedEnd },
      lastPoint: { ...movingEnd },
      started: false,
    };
    setProbe(null);
    setFrozenBounds(liveBounds);
    svgRef.current?.setPointerCapture(event.pointerId);
  }

  function move(event: PointerEvent<SVGSVGElement>) {
    const panning = pan.current;
    if (panning && event.pointerId === panning.pointerId) {
      setView(
        panView(
          bounds,
          panning.view,
          -(event.clientX - panning.clientX) * panning.worldPerPixel,
          -(event.clientY - panning.clientY) * panning.worldPerPixel,
        ),
      );
      return;
    }

    const raw = rawPosition(event);
    if (!raw) return;

    // Wall drawing preview with vertex snap + Shift 45° lock
    if (tool === 'wall' && drawingStart) {
      const snapped = snapWallEndpointWithInfo(raw, drawingStart, project.building.walls, event.shiftKey);
      setDrawingEnd(snapped.point);
      setSnapFeedback({
        snappedVertex: snapped.snappedVertex,
        lockedAngleDeg: snapped.lockedAngleDeg,
        origin: drawingStart,
        target: snapped.point,
      });
    }

    const current = drag.current;
    if (current && event.pointerId === current.pointerId) {
      if (current.kind === 'wall-start' || current.kind === 'wall-end') {
        if (!onEditWallEndpoints) return;
        const otherWalls = project.building.walls.filter(w => w.id !== current.id);
        const snapped = snapWallEndpointWithInfo(raw, current.fixedEnd, otherWalls, event.shiftKey);
        const nextPoint = snapped.point;
        setSnapFeedback({
          snappedVertex: snapped.snappedVertex,
          lockedAngleDeg: snapped.lockedAngleDeg,
          origin: current.fixedEnd,
          target: nextPoint,
        });
        if (Math.hypot(nextPoint.x - current.fixedEnd.x, nextPoint.y - current.fixedEnd.y) < 0.1 - 1e-8) return;
        if (nextPoint.x === current.lastPoint.x && nextPoint.y === current.lastPoint.y) return;
        if (!current.started) {
          onGestureStart();
          current.started = true;
        }
        current.lastPoint = nextPoint;
        if (current.kind === 'wall-start') {
          onEditWallEndpoints(current.id, nextPoint, current.fixedEnd);
        } else {
          onEditWallEndpoints(current.id, current.fixedEnd, nextPoint);
        }
        return;
      }

      if (current.kind !== 'device' && current.kind !== 'wall') return;
      const point = { x: clamp(snap(raw.x)), y: clamp(snap(raw.y)), z: 0 };
      const dx = clamp(snap(point.x - current.anchor.x), -10000 - current.minX, 10000 - current.maxX);
      const dy = clamp(snap(point.y - current.anchor.y), -10000 - current.minY, 10000 - current.maxY);
      if (dx === current.appliedX && dy === current.appliedY) return;
      if (!current.started) {
        onGestureStart();
        current.started = true;
      }
      if (current.kind === 'device') onMove(current.id, current.x + dx, current.y + dy);
      else onMoveWall(current.id, dx - current.appliedX, dy - current.appliedY);
      current.appliedX = dx;
      current.appliedY = dy;
      return;
    }

    // Hover coverage probe when idle
    if (coverageLayer && !pan.current && !drag.current) {
      const sample = sampleCoverageCell(coverageLayer.result, raw.x, raw.y);
      setProbe(sample ? { x: raw.x, y: raw.y, sample } : null);
    } else if (probe) {
      setProbe(null);
    }
  }

  function draw(event: PointerEvent<SVGSVGElement>) {
    // Middle button pans in any tool; in Select, dragging the empty background pans too.
    const background = event.target === event.currentTarget || (event.target as Element).classList?.contains('plan-background');
    if (view && (event.button === 1 || (tool === 'select' && event.button === 0 && background)) && startPan(event)) return;
    if (tool !== 'wall' || event.button !== 0 || !event.isPrimary) return;
    const raw = rawPosition(event);
    if (!raw) return;
    event.currentTarget.focus({ preventScroll: true });
    if (!drawingStart) {
      const startSnapped = snapWallEndpointWithInfo(raw, raw, project.building.walls, false).point;
      setFrozenBounds(liveBounds);
      setDrawingStart(startSnapped);
      setDrawingEnd(startSnapped);
      setDrawingMessage('Elige el final de la pared. Mantén Shift para bloquear 45°/90°. Escape cancela.');
    } else {
      const endSnapped = snapWallEndpointWithInfo(raw, drawingStart, project.building.walls, event.shiftKey).point;
      if (Math.hypot(endSnapped.x - drawingStart.x, endSnapped.y - drawingStart.y) < 0.1 - 1e-8) {
        setDrawingMessage('La pared debe medir al menos 0,1 m. Elige otro punto.');
      } else {
        onAddWall(drawingStart, endSnapped);
        setDrawingStart(null);
        setDrawingEnd(null);
        setSnapFeedback(null);
        setFrozenBounds(null);
        setDrawingMessage('Pared creada. Elige el inicio de otra pared.');
      }
    }
  }

  function keyboardMove(event: KeyboardEvent<SVGGElement>, kind: 'device' | 'wall', id: string) {
    if (tool !== 'select') return;
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      event.stopPropagation();
      if (kind === 'wall') onSelectWall(id);
      else onSelect(id);
      return;
    }
    const step = event.shiftKey ? 1 : 0.1;
    const offsets: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const offset = offsets[event.key];
    if (!offset) return;
    event.preventDefault();
    event.stopPropagation();
    if (kind === 'device') {
      const device = project.devices.find(d => d.id === id);
      if (!device) return;
      onSelect(id);
      onGestureStart();
      onMove(id, clamp(device.position.x + offset[0]), clamp(device.position.y + offset[1]));
    } else {
      const wall = project.building.walls.find(w => w.id === id);
      if (!wall) return;
      const dx = clamp(offset[0], -10000 - Math.min(wall.start.x, wall.end.x), 10000 - Math.max(wall.start.x, wall.end.x));
      const dy = clamp(offset[1], -10000 - Math.min(wall.start.y, wall.end.y), 10000 - Math.max(wall.start.y, wall.end.y));
      onSelectWall(id);
      onGestureStart();
      onMoveWall(id, dx, dy);
    }
    onGestureEnd();
  }

  // Active link & highlighted walls computation
  const activeLinkId = highlightedLinkId ?? hoveredLinkId;
  const highlightedWalls = new Set<string>(highlightedWallIds ?? []);
  if (activeLinkId && result) {
    const activeLinkResult = result.links.find(l => l.id === activeLinkId);
    for (const wallId of activeLinkResult?.forward?.crossed_wall_ids ?? []) highlightedWalls.add(wallId);
    for (const wallId of activeLinkResult?.reverse?.crossed_wall_ids ?? []) highlightedWalls.add(wallId);
  }

  // Parallel link grouping so margin pills never collide on multi-radio links
  const pairCounts = new Map<string, number>();
  const linkOffsets = new Map<string, number>();
  for (const link of project.links) {
    const pairKey = [link.source_device_id, link.target_device_id].sort().join('::');
    const seen = pairCounts.get(pairKey) ?? 0;
    pairCounts.set(pairKey, seen + 1);
    linkOffsets.set(link.id, seen);
  }

  // Hovered placement pin & ghost sightline targets
  const hoveredPin = hoveredPinId ? (placementPins ?? []).find(pin => pin.id === hoveredPinId) ?? null : null;
  const ghostTargetDevices = hoveredPin
    ? (() => {
        const linkedIds = new Set<string>();
        const hubIds = new Set(
          project.devices
            .filter(d => d.role === 'access-point' || d.role === 'controller')
            .map(d => d.id),
        );
        for (const link of project.links) {
          if (hubIds.has(link.source_device_id)) linkedIds.add(link.target_device_id);
          else if (hubIds.has(link.target_device_id)) linkedIds.add(link.source_device_id);
          else {
            linkedIds.add(link.source_device_id);
            linkedIds.add(link.target_device_id);
          }
        }
        return project.devices.filter(d => linkedIds.has(d.id) && !hubIds.has(d.id));
      })()
    : [];

  const previewLength = drawingStart && drawingEnd ? Math.hypot(drawingEnd.x - drawingStart.x, drawingEnd.y - drawingStart.y) : 0;
  const zoomBy = (factor: number) => setView(current => zoomView(bounds, current, factor));
  const selectedWall = selectedWallId ? project.building.walls.find(w => w.id === selectedWallId) ?? null : null;
  const mapBlurStdDev = coverageLayer ? Math.max(0.08, coverageLayer.result.parameters.grid.resolution_m * 0.32) : 0.16;
  const apDisplayName = coverageLayer
    ? project.devices.find(device => device.id === coverageLayer.result.parameters.access_point_device_id)?.name
      ?? coverageLayer.result.parameters.access_point_device_id
    : '';

  return (
    <>
      <div className="plan-overlay">
        <div className="plan-controls" role="toolbar" aria-label="Vista del plano">
          <button type="button" onClick={() => zoomBy(1.5)} disabled={(view?.scale ?? 1) >= 20} aria-label="Acercar el plano">
            ＋
          </button>
          <button type="button" onClick={() => zoomBy(1 / 1.5)} disabled={!view} aria-label="Alejar el plano">
            －
          </button>
          <button type="button" onClick={() => setView(null)} disabled={!view}>
            Ver todo
          </button>
          <button type="button" aria-disabled={exporting || undefined} onClick={() => void exportImage()}>
            Exportar imagen
          </button>
          <span className="plan-zoom" role="status">
            {view ? `Zoom ×${view.scale.toFixed(1)} · arrastra el fondo para desplazar` : 'Plano completo'}
            {exportMessage ? ` · ${exportMessage}` : ''}
          </span>
        </div>
      </div>

      <svg
        ref={svgRef}
        className={`plan ${tool === 'wall' ? 'is-drawing' : ''} ${view ? 'is-zoomed' : ''}`}
        tabIndex={0}
        role="group"
        aria-label="Plano de la vivienda. Selecciona y arrastra paredes o dispositivos; usa Dibujar pared para crear obstáculos. Más y menos acercan o alejan, 0 muestra todo y las flechas desplazan el plano ampliado."
        viewBox={`${visible.minX} ${visible.minY} ${visible.maxX - visible.minX} ${visible.maxY - visible.minY}`}
        onPointerDown={draw}
        onPointerMove={move}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onPointerLeave={() => {
          setProbe(null);
          setHoveredLinkId(null);
        }}
        onLostPointerCapture={() => {
          if (drag.current) finishDrag();
        }}
        onKeyDown={event => {
          if ((event.ctrlKey || event.metaKey) && !event.altKey && ['z', 'y'].includes(event.key.toLowerCase())) {
            finishDrag(); // Complete the current pointer gesture before App navigates its history.
          }
          if (event.target === event.currentTarget && !event.ctrlKey && !event.metaKey && !event.altKey) {
            const step = (visible.maxX - visible.minX) / 10;
            const pans: Record<string, [number, number]> = {
              ArrowLeft: [-step, 0],
              ArrowRight: [step, 0],
              ArrowUp: [0, -step],
              ArrowDown: [0, step],
            };
            if (event.key === '+' || event.key === '=') {
              event.preventDefault();
              zoomBy(1.5);
              return;
            }
            if (event.key === '-') {
              event.preventDefault();
              zoomBy(1 / 1.5);
              return;
            }
            if (event.key === '0') {
              event.preventDefault();
              setView(null);
              return;
            }
            if (view && pans[event.key]) {
              event.preventDefault();
              setView(panView(bounds, view, ...pans[event.key]));
              return;
            }
          }
          if (event.key === 'Escape') {
            event.preventDefault();
            setDrawingStart(null);
            setDrawingEnd(null);
            setSnapFeedback(null);
            setFrozenBounds(null);
            setDrawingMessage('Dibujo cancelado.');
            finishDrag();
          }
        }}
      >
        <defs>
          <pattern id="grid" width="1" height="1" patternUnits="userSpaceOnUse">
            <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#38534b" strokeWidth=".025" />
          </pattern>
          {mapGrid && (
            <clipPath id={mapClipId}>
              <rect x={mapGrid.x} y={mapGrid.y} width={mapGrid.width} height={mapGrid.height} />
            </clipPath>
          )}
          <filter id={smoothFilterId} x="-5%" y="-5%" width="110%" height="110%">
            <feGaussianBlur stdDeviation={mapBlurStdDev} />
          </filter>
          <filter id={glowFilterId} x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="0.14" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {reference?.visible && imageBounds && (
          <image
            href={reference.url}
            x={imageBounds.minX}
            y={imageBounds.minY}
            width={imageBounds.maxX - imageBounds.minX}
            height={imageBounds.maxY - imageBounds.minY}
            opacity={reference.opacity}
            pointerEvents="none"
          />
        )}

        {coverageLayer && mapGrid && (
          <g clipPath={`url(#${mapClipId})`} pointerEvents="none">
            <image
              href={coverageLayer.imageUrl}
              x={mapGrid.x}
              y={mapGrid.y}
              width={mapGrid.textureWidth}
              height={mapGrid.textureHeight}
              preserveAspectRatio="none"
              opacity={smoothMap ? '.78' : '.80'}
              filter={smoothMap ? `url(#${smoothFilterId})` : undefined}
              style={{ imageRendering: smoothMap ? 'auto' : 'pixelated' }}
              pointerEvents="none"
            />
          </g>
        )}

        <rect
          className="plan-background"
          x={bounds.minX}
          y={bounds.minY}
          width={bounds.maxX - bounds.minX}
          height={bounds.maxY - bounds.minY}
          fill="url(#grid)"
        />

        {/* Subtle room labels in background */}
        {roomLabels && roomLabels.length > 0 && (
          <g pointerEvents="none" aria-hidden="true">
            {roomLabels.map((room, index) => (
              <text
                key={`${room.name}-${index}`}
                x={room.x}
                y={room.y}
                textAnchor="middle"
                dominantBaseline="central"
                fontSize=".44"
                fontWeight="600"
                letterSpacing=".06"
                fill="rgba(226, 238, 232, 0.56)"
                paintOrder="stroke"
                stroke="rgba(12, 22, 21, 0.72)"
                strokeWidth=".14"
              >
                {room.name.toUpperCase()}
              </text>
            ))}
          </g>
        )}

        {imageBounds && (
          <g pointerEvents="none" aria-hidden="true">
            <line
              x1={imageBounds.minX}
              y1={imageBounds.minY - 0.4}
              x2={imageBounds.maxX}
              y2={imageBounds.minY - 0.4}
              stroke="#dfcfa0"
              strokeWidth=".04"
            />
            <text
              x={(imageBounds.minX + imageBounds.maxX) / 2}
              y={imageBounds.minY - 0.6}
              textAnchor="middle"
              fontSize=".4"
              fill="#dfcfa0"
            >
              Imagen · {(imageBounds.maxX - imageBounds.minX).toFixed(2)} m
            </text>
          </g>
        )}

        {/* Links + semantic margin pills + luminous highlight */}
        {project.links.map(link => {
          const a = project.devices.find(d => d.id === link.source_device_id);
          const b = project.devices.find(d => d.id === link.target_device_id);
          if (!a || !b) return null;
          const linkResult = result?.links.find(l => l.id === link.id);
          const color = linkSemanticColor(linkResult);
          const margin = linkLimitingMargin(linkResult);
          const isHighlighted = activeLinkId === link.id;
          const isDimmed = activeLinkId !== null && !isHighlighted;

          // Compute midpoint with slight perpendicular offset for parallel links
          const dx = b.position.x - a.position.x;
          const dy = b.position.y - a.position.y;
          const segLen = Math.hypot(dx, dy) || 1;
          const pairKey = [link.source_device_id, link.target_device_id].sort().join('::');
          const totalOnPair = pairCounts.get(pairKey) ?? 1;
          const pairIndex = linkOffsets.get(link.id) ?? 0;
          const offsetStep = totalOnPair > 1 ? (pairIndex - (totalOnPair - 1) / 2) * 0.55 : 0;
          const mx = (a.position.x + b.position.x) / 2 + (-dy / segLen) * offsetStep;
          const my = (a.position.y + b.position.y) / 2 + (dx / segLen) * offsetStep;

          const marginLabel = margin !== null ? formatSignedDb(margin) : null;
          const pillWidth = marginLabel ? Math.max(1.35, marginLabel.length * 0.19 + 0.42) : 0;

          return (
            <g
              key={link.id}
              opacity={isDimmed ? 0.34 : 1}
              onPointerEnter={tool === 'select' ? () => setHoveredLinkId(link.id) : undefined}
              onPointerLeave={tool === 'select' ? () => setHoveredLinkId(prev => (prev === link.id ? null : prev)) : undefined}
            >
              {tool === 'select' && (
                <line
                  className="plan-link-hit"
                  x1={a.position.x}
                  y1={a.position.y}
                  x2={b.position.x}
                  y2={b.position.y}
                  stroke="transparent"
                  strokeWidth="12"
                  vectorEffect="non-scaling-stroke"
                />
              )}
              {isHighlighted && (
                <line
                  x1={a.position.x}
                  y1={a.position.y}
                  x2={b.position.x}
                  y2={b.position.y}
                  stroke={color}
                  strokeWidth=".26"
                  opacity=".38"
                  filter={`url(#${glowFilterId})`}
                  pointerEvents="none"
                />
              )}
              <line
                x1={a.position.x}
                y1={a.position.y}
                x2={b.position.x}
                y2={b.position.y}
                pointerEvents="none"
                stroke={color}
                strokeWidth={isHighlighted ? '.13' : '.085'}
                strokeDasharray={isHighlighted ? undefined : '.32 .18'}
                opacity={isHighlighted ? '.98' : '.85'}
              />
              {marginLabel && segLen >= 1.1 && (
                <g transform={`translate(${mx} ${my})`} pointerEvents="none">
                  <rect
                    x={-pillWidth / 2}
                    y={-0.25}
                    width={pillWidth}
                    height={0.5}
                    rx={0.22}
                    fill={isHighlighted ? '#0a1615' : 'rgba(12, 23, 22, 0.9)'}
                    stroke={color}
                    strokeWidth={isHighlighted ? '.075' : '.055'}
                  />
                  <circle cx={-pillWidth / 2 + 0.22} cy={0} r={0.095} fill={color} />
                  <text
                    x={0.1}
                    y={0.02}
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize=".29"
                    fontWeight="700"
                    fill="#f1f5f9"
                  >
                    {marginLabel}
                  </text>
                </g>
              )}
            </g>
          );
        })}

        {/* Walls colored by material, highlighted crossed walls, double-click door toggle */}
        {project.building.walls.map((wall, index) => {
          const material = project.building.materials.find(m => m.id === wall.material_id);
          const matStyle = materialVisualStyle(material);
          const isSelected = selectedWallId === wall.id;
          const isCrossedHighlight = highlightedWalls.has(wall.id);
          const wallStroke = isSelected
            ? '#f3cf88'
            : isCrossedHighlight
              ? '#fbbf24'
              : wall.door === 'open'
                ? '#72decb'
                : wall.door === 'unknown'
                  ? '#cdaaf4'
                  : matStyle.stroke;
          const wallOpacity = isSelected || isCrossedHighlight ? 1 : wall.door === 'open' ? 0.88 : matStyle.opacity;
          const strokeWidth = Math.max(0.17, wall.thickness_m);
          const midX = (wall.start.x + wall.end.x) / 2;
          const midY = (wall.start.y + wall.end.y) / 2;
          const wallLength = Math.hypot(wall.end.x - wall.start.x, wall.end.y - wall.start.y);

          return (
            <g
              key={wall.id}
              role="button"
              tabIndex={tool === 'select' ? 0 : -1}
              aria-label={`Seleccionar pared ${index + 1}${material ? ` · ${material.name}` : ''}${wall.door ? ` · ${doorNames[wall.door]}` : ''}${wall.door && onToggleDoor ? ' · doble clic para alternar puerta' : ''}`}
              aria-pressed={isSelected}
              className="plan-wall"
              onKeyDown={event => keyboardMove(event, 'wall', wall.id)}
              onPointerDown={event => startDrag(event, 'wall', wall.id)}
              onDoubleClick={
                wall.door && onToggleDoor
                  ? event => {
                      event.stopPropagation();
                      onToggleDoor(wall.id);
                    }
                  : undefined
              }
            >
              <line
                x1={wall.start.x}
                y1={wall.start.y}
                x2={wall.end.x}
                y2={wall.end.y}
                stroke="transparent"
                strokeWidth="16"
                vectorEffect="non-scaling-stroke"
              />
              {isCrossedHighlight && (
                <line
                  x1={wall.start.x}
                  y1={wall.start.y}
                  x2={wall.end.x}
                  y2={wall.end.y}
                  stroke="#fbbf24"
                  strokeWidth={strokeWidth + 0.24}
                  strokeLinecap="round"
                  opacity=".42"
                  filter={`url(#${glowFilterId})`}
                  pointerEvents="none"
                />
              )}
              <circle cx={wall.start.x} cy={wall.start.y} r=".1" fill="transparent" pointerEvents="none" />
              <circle cx={wall.end.x} cy={wall.end.y} r=".1" fill="transparent" pointerEvents="none" />
              <line
                x1={wall.start.x}
                y1={wall.start.y}
                x2={wall.end.x}
                y2={wall.end.y}
                pointerEvents="none"
                stroke={wallStroke}
                opacity={wallOpacity}
                strokeDasharray={wall.door === 'open' ? '.18 .28' : wall.door === 'unknown' ? '.38 .18' : matStyle.dasharray}
                strokeWidth={strokeWidth}
                strokeLinecap="square"
              />
              {wall.door && (
                <g pointerEvents="none" aria-hidden="true">
                  <circle cx={wall.start.x} cy={wall.start.y} r=".09" fill="#0d1918" stroke={wallStroke} strokeWidth=".045" />
                  <circle cx={wall.end.x} cy={wall.end.y} r=".09" fill="#0d1918" stroke={wallStroke} strokeWidth=".045" />
                </g>
              )}
              {isSelected && (
                <text
                  x={midX}
                  y={midY - 0.35}
                  textAnchor="middle"
                  fontSize=".46"
                  fontWeight="600"
                  fill="#f3cf88"
                  paintOrder="stroke"
                  stroke="#142221"
                  strokeWidth=".15"
                  pointerEvents="none"
                >
                  {wallLength.toFixed(2)} m{material ? ` · ${material.name}` : ''}
                </text>
              )}
            </g>
          );
        })}

        {/* Draggable CAD endpoint handles for the selected wall */}
        {tool === 'select' && selectedWall && onEditWallEndpoints && (
          <g className="plan-wall-handles">
            {(
              [
                ['wall-start', selectedWall.start, 'Mover inicio de la pared'],
                ['wall-end', selectedWall.end, 'Mover final de la pared'],
              ] as const
            ).map(([endKind, pt, label]) => (
              <g
                key={endKind}
                className="plan-wall-handle"
                role="slider"
                aria-label={label}
                onPointerDown={event => startWallHandleDrag(event, selectedWall, endKind)}
              >
                <circle cx={pt.x} cy={pt.y} r=".42" fill="transparent" />
                <circle
                  className="plan-handle-dot"
                  cx={pt.x}
                  cy={pt.y}
                  r=".19"
                  fill="#f3cf88"
                  stroke="#0f1c1b"
                  strokeWidth=".06"
                />
              </g>
            ))}
          </g>
        )}

        {calibration && (
          <g pointerEvents="none" aria-hidden="true">
            <line
              x1={calibration.pointA.x}
              y1={calibration.pointA.y}
              x2={calibration.pointB.x}
              y2={calibration.pointB.y}
              stroke="#142221"
              strokeWidth="4"
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={calibration.pointA.x}
              y1={calibration.pointA.y}
              x2={calibration.pointB.x}
              y2={calibration.pointB.y}
              stroke="#f3cf88"
              strokeWidth="2"
              vectorEffect="non-scaling-stroke"
            />
            {[calibration.pointA, calibration.pointB].map((point, index) => (
              <circle key={index} cx={point.x} cy={point.y} r=".07" fill="#f3cf88" stroke="#142221" strokeWidth=".04" />
            ))}
            <text
              x={(calibration.pointA.x + calibration.pointB.x) / 2}
              y={(calibration.pointA.y + calibration.pointB.y) / 2 - 0.26}
              textAnchor="middle"
              fontSize=".4"
              fill="#f3cf88"
              paintOrder="stroke"
              stroke="#142221"
              strokeWidth=".12"
            >
              A–B · {planMetres.format(calibration.distanceM)} m
            </text>
          </g>
        )}

        {/* Placement candidate numbered pins (#1, #2, #3...) */}
        {placementPins && placementPins.length > 0 && (
          <g className="plan-placement-pins">
            {placementPins.map(pin => {
              const color = pin.coverageClass ? coverageClassColor(pin.coverageClass) : '#38bdf8';
              const isActive = Boolean(pin.selected) || hoveredPinId === pin.id;
              const deltaText = pin.deltaDb !== null ? formatSignedDb(pin.deltaDb) : null;
              return (
                <g
                  key={pin.id}
                  className="plan-pin"
                  transform={`translate(${pin.position.x} ${pin.position.y})`}
                  role="button"
                  tabIndex={0}
                  aria-label={`Candidato #${pin.rank} · ${pin.label}${deltaText ? ` · ${deltaText}` : ''}`}
                  onPointerEnter={() => onHoverPin?.(pin.id)}
                  onPointerLeave={() => onHoverPin?.(null)}
                  onPointerDown={event => {
                    event.stopPropagation();
                  }}
                  onClick={event => {
                    event.stopPropagation();
                    onSelectPin?.(pin.id);
                  }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      event.stopPropagation();
                      onSelectPin?.(pin.id);
                    }
                  }}
                >
                  {isActive && (
                    <circle
                      r=".66"
                      fill={`${color}30`}
                      stroke={color}
                      strokeWidth=".065"
                      filter={`url(#${glowFilterId})`}
                    />
                  )}
                  <circle
                    r={isActive ? '.42' : '.36'}
                    fill={color}
                    stroke="#0d1a19"
                    strokeWidth=".08"
                  />
                  <text
                    x="0"
                    y="0.02"
                    textAnchor="middle"
                    dominantBaseline="central"
                    fontSize=".31"
                    fontWeight="800"
                    fill="#ffffff"
                    pointerEvents="none"
                  >
                    #{pin.rank}
                  </text>
                  {(isActive || pin.rank === 1) && deltaText && (
                    <g transform="translate(0 -0.66)" pointerEvents="none">
                      <rect
                        x={-0.78}
                        y={-0.21}
                        width={1.56}
                        height={0.42}
                        rx={0.16}
                        fill="rgba(10, 20, 19, 0.92)"
                        stroke={color}
                        strokeWidth=".045"
                      />
                      <text
                        x="0"
                        y="0.01"
                        textAnchor="middle"
                        dominantBaseline="central"
                        fontSize=".24"
                        fontWeight="700"
                        fill="#f1f5f9"
                      >
                        {deltaText}
                      </text>
                    </g>
                  )}
                </g>
              );
            })}
          </g>
        )}

        {/* Devices with vector SVG icons and high-contrast dark pill labels */}
        {project.devices.map(device => {
          const iconKind = deviceIconKind(device);
          const isHub = device.role === 'controller' || device.role === 'access-point' || iconKind === 'router';
          const isSelected = selected === device.id;
          const badgeFill = isHub ? '#f3b26f' : '#79d9b2';
          const labelWidth = Math.max(1.35, Math.min(5.2, device.name.length * 0.21 + 0.56));

          return (
            <g
              key={device.id}
              transform={`translate(${device.position.x} ${device.position.y})`}
              role="button"
              tabIndex={tool === 'select' ? 0 : -1}
              aria-label={`Seleccionar ${device.name}`}
              className="plan-device"
              onKeyDown={event => keyboardMove(event, 'device', device.id)}
              onPointerDown={event => startDrag(event, 'device', device.id)}
            >
              {isSelected && (
                <circle r=".78" fill={`${badgeFill}24`} stroke={badgeFill} strokeWidth=".065" />
              )}
              <circle r=".42" fill={badgeFill} stroke="#0f1c1b" strokeWidth=".09" />
              <DeviceGlyph kind={iconKind} />
              <g transform="translate(0 0.78)" pointerEvents="none">
                <rect
                  x={-labelWidth / 2}
                  y={-0.24}
                  width={labelWidth}
                  height={0.48}
                  rx={0.18}
                  fill="rgba(10, 20, 19, 0.91)"
                  stroke={isSelected ? badgeFill : 'rgba(148, 184, 168, 0.42)'}
                  strokeWidth={isSelected ? '.055' : '.038'}
                />
                <text
                  x="0"
                  y="0.02"
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize=".32"
                  fontWeight="600"
                  fill="#f2f7f4"
                >
                  {device.name}
                </text>
              </g>
            </g>
          );
        })}

        {/* Single draft/ephemeral group removed cleanly during PNG export */}
        <g data-plan-draft="" pointerEvents="none">
          {/* Ghost sightlines from hovered placement pin to linked devices */}
          {hoveredPin &&
            ghostTargetDevices.map(target => (
              <line
                key={`ghost-${target.id}`}
                x1={hoveredPin.position.x}
                y1={hoveredPin.position.y}
                x2={target.position.x}
                y2={target.position.y}
                stroke={hoveredPin.coverageClass ? coverageClassColor(hoveredPin.coverageClass) : '#38bdf8'}
                strokeWidth=".08"
                strokeDasharray=".22 .18"
                opacity=".78"
              />
            ))}

          {/* Coverage hover cell reticle */}
          {probe && coverageLayer && (
            <g>
              <rect
                x={
                  coverageLayer.result.parameters.grid.origin_x_m
                  + probe.sample.column * coverageLayer.result.parameters.grid.resolution_m
                }
                y={
                  coverageLayer.result.parameters.grid.origin_y_m
                  + probe.sample.row * coverageLayer.result.parameters.grid.resolution_m
                }
                width={coverageLayer.result.parameters.grid.resolution_m}
                height={coverageLayer.result.parameters.grid.resolution_m}
                fill="rgba(255, 255, 255, 0.14)"
                stroke="#ffffff"
                strokeWidth=".05"
              />
              <circle cx={probe.x} cy={probe.y} r=".07" fill="#ffffff" stroke="#0d1a19" strokeWidth=".03" />
            </g>
          )}

          {/* Wall drawing preview */}
          {drawingStart && drawingEnd && (
            <g>
              <line
                x1={drawingStart.x}
                y1={drawingStart.y}
                x2={drawingEnd.x}
                y2={drawingEnd.y}
                stroke="#f3cf88"
                strokeWidth=".12"
                strokeDasharray=".25 .15"
              />
              <circle cx={drawingStart.x} cy={drawingStart.y} r=".16" fill="#f3cf88" />
              <circle cx={drawingEnd.x} cy={drawingEnd.y} r=".14" fill="#f3cf88" />
              <text
                x={(drawingStart.x + drawingEnd.x) / 2}
                y={(drawingStart.y + drawingEnd.y) / 2 - 0.42}
                textAnchor="middle"
                fill="#f3cf88"
                fontSize=".48"
                fontWeight="650"
                paintOrder="stroke"
                stroke="#142221"
                strokeWidth=".15"
              >
                {previewLength.toFixed(2)} m
                {snapFeedback?.lockedAngleDeg != null ? ` · ${snapFeedback.lockedAngleDeg}°` : ''}
              </text>
            </g>
          )}

          {/* CAD vertex snap ring and angle lock indicator */}
          {snapFeedback?.snappedVertex && (
            <g>
              <circle
                cx={snapFeedback.snappedVertex.x}
                cy={snapFeedback.snappedVertex.y}
                r=".30"
                fill="none"
                stroke="#4ade80"
                strokeWidth=".065"
              />
              <circle cx={snapFeedback.snappedVertex.x} cy={snapFeedback.snappedVertex.y} r=".09" fill="#4ade80" />
            </g>
          )}
          {snapFeedback?.lockedAngleDeg != null && snapFeedback.origin && snapFeedback.target && !drawingStart && (
            <text
              x={(snapFeedback.origin.x + snapFeedback.target.x) / 2}
              y={(snapFeedback.origin.y + snapFeedback.target.y) / 2 + 0.55}
              textAnchor="middle"
              fill="#7dd3fc"
              fontSize=".40"
              fontWeight="600"
              paintOrder="stroke"
              stroke="#142221"
              strokeWidth=".13"
            >
              {snapFeedback.lockedAngleDeg}°
            </text>
          )}
        </g>
      </svg>

      {/* Interactive mouse coverage probe HUD */}
      {probe && coverageLayer && (
        <aside
          className={`plan-probe ${!coverageLayer ? 'is-compact-bottom' : ''}`}
          aria-label="Inspección del punto bajo el cursor"
        >
          <div className="plan-probe-header">
            <span className="plan-probe-coords">
              X {probe.x.toFixed(2)} m · Y {probe.y.toFixed(2)} m
            </span>
            <span
              className="plan-probe-pill"
              style={{ background: coverageClassColor(probe.sample.coverage_class) }}
            >
              {coverageClassLabel(probe.sample.coverage_class)}
            </span>
          </div>
          {probe.sample.status === 'not-computed' ? (
            <p className="plan-probe-status">Celda sin calcular (dentro de una pared o demasiado cerca del AP).</p>
          ) : (
            <dl className="plan-probe-grid">
              <dt>AP → perfil</dt>
              <dd>
                {formatDbm(probe.sample.forward_dbm)} ({formatMargin(probe.sample.forward_margin_db)})
              </dd>
              <dt>Perfil → AP</dt>
              <dd>
                {formatDbm(probe.sample.reverse_dbm)} ({formatMargin(probe.sample.reverse_margin_db)})
              </dd>
              <dt>Margen limitante</dt>
              <dd>{formatMargin(probe.sample.limiting_margin_db)}</dd>
            </dl>
          )}
          {probe.sample.status === 'partial' && (
            <p className="plan-probe-status">Dato parcial: faltan parámetros de una dirección o sensibilidad.</p>
          )}
        </aside>
      )}

      {/* Compact non-overlapping bottom caption bar */}
      {coverageLayer && (
        <footer className="plan-caption-bar">
          <span>
            <strong>{metricNames[coverageLayer.metric]}</strong> · AP {apDisplayName} · Perfil{' '}
            {coverageLayer.result.parameters.profile.name}
          </span>
          <span className="plan-caption-meta">
            {coverageLayer.result.frequency_hz / 1e6} MHz · z {coverageLayer.result.parameters.grid.height_m} m · celda{' '}
            {coverageLayer.result.parameters.grid.resolution_m} m · sin calibrar
          </span>
        </footer>
      )}

      {tool === 'wall' && (
        <p className={`drawing-hint ${coverageLayer ? 'with-caption' : ''}`} role="status">
          {drawingMessage || 'Haz clic en el inicio y el final de la pared. Shift bloquea 45°/90°. Escape cancela.'}
        </p>
      )}
    </>
  );
}
