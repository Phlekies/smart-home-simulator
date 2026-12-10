import { Component, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, ReactNode } from 'react';
import { api } from './api';
import Plan from './Plan';
import type { PlacementPin } from './Plan';
import WallInspector from './WallInspector';
import NumberField from './NumberField';
import WallCreator from './WallCreator';
import PlanReference from './PlanReference';
import PositionComparison from './PositionComparison';
import LinkHealthSummary from './LinkHealthSummary';
import AccessPointDiagnostics from './AccessPointDiagnostics';
import DataConnectionEditor from './DataConnectionEditor';
import RadioProvenanceEditor from './RadioProvenanceEditor';
import ReportPanel from './ReportPanel';
import ConnectionEditor from './ConnectionEditor';
import CoveragePanel from './CoveragePanel';
import PlacementSearch from './PlacementSearch';
import ScenarioPanel from './ScenarioPanel';
import WorkspaceHeader from './WorkspaceHeader';
import type { EngineInfo } from './WorkspaceHeader';
import AnalysisDock from './AnalysisDock';
import type { AnalysisTabId } from './AnalysisDock';
import type { CoverageLayer } from './editor/coverage';
import {
  linksUsingRadio,
  MAX_RADIOS,
  withAddedConnection,
  withAddedRadio,
  withRemovedConnection,
  withRemovedRadio,
} from './editor/connections';
import { clearDanglingDataConnections } from './editor/dataConnections';
import { radioEditPatch } from './editor/radioProvenance';
import { installationReportFormats, requestInstallationReport } from './editor/installationReport';
import { captureComparison, samePositionConfiguration } from './editor/comparison';
import type { ComparisonBase } from './editor/comparison';
import { bindReference, defaultReferenceView, sameSimulationProject } from './editor/referencePersistence';
import type { LocalReferenceImage } from './editor/referencePersistence';
import { adoptHistory, editHistory, emptyHistory, finishGesture, redoHistory, startGesture, undoHistory } from './editor/history';
import { translateWall } from './editor/geometry';
import { doorNames, validatedMaterialPatch } from './editor/uncertainty';
import { automaticAssumptions } from './editor/scenarios';
import { useProjectRecovery } from './useProjectRecovery';
import { downloadText } from './editor/files';
import { creationSteps } from './editor/onboarding';
import type { StepId } from './editor/onboarding';
import {
  createDemoProject,
  DEMO_EXAMPLE_ID,
  DEMO_ROOMS,
  nextDoorState,
  projectScenarioToSimulation,
} from './editor/demoProject';
import type { QuickScenarioId } from './editor/demoProject';
import type { Device, PlanReference as SavedReference, Point, Project, Radio } from './generated/project';
import type { ScenarioAssumptions, ScenarioResult } from './generated/scenario-result';
import type { SimulationResult } from './generated/simulation-result';

const Scene3D = lazy(() => import('./Scene3D'));

const LIVE_DEBOUNCE_MS = 90;

const DOOR_SHORT_LABELS = {
  open: 'Abierta',
  closed: 'Cerrada',
  unknown: 'Inc.',
} as const;

class SceneBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p className="scene-error">No se pudo iniciar la vista 3D. Puedes seguir trabajando en Plano 2D.</p>
      : this.props.children;
  }
}

function newProject(materials?: Project['building']['materials']): Project {
  return {
    format: 'smart-environment-simulator',
    version: 1,
    name: 'Mi entorno inteligente',
    units: 'm',
    building: {
      width_m: 12,
      depth_m: 10,
      materials: materials
        ? structuredClone(materials)
        : [{
            id: 'drywall',
            name: 'Tabique genérico',
            loss_db_24ghz: 3,
            loss_db_5ghz: 5,
            extra_loss_db_per_cm: 0,
            evidence: 'Hipótesis empírica sin calibrar',
          }],
      walls: [[0, 0, 12, 0], [12, 0, 12, 10], [12, 10, 0, 10], [0, 10, 0, 0]].map(([x, y, x2, y2], index) => ({
        id: `wall-${index}`,
        start: { x, y, z: 0 },
        end: { x: x2, y: y2, z: 0 },
        height_m: 2.6,
        thickness_m: 0.12,
        material_id: materials?.[0].id ?? 'drywall',
      })),
    },
    devices: [],
    links: [],
    settings: { path_loss_exponent: 2.1, extra_loss_db_per_m: 0, system_gain_db: 0 },
    migration_notes: [],
    legacy_source: null,
  };
}

function deviceGlyph(device: Device): { symbol: string; isHub: boolean } {
  const lower = device.name.toLowerCase();
  if (device.role === 'access-point' || device.role === 'controller' || device.role === 'router' || lower.includes('router')) {
    return { symbol: '◈', isHub: true };
  }
  if (lower.includes('camera') || lower.includes('cámara') || lower.includes('camara')) return { symbol: '◎', isHub: false };
  if (lower.includes('thermostat') || lower.includes('termostato')) return { symbol: '◌', isHub: false };
  if (lower.includes('plug') || lower.includes('enchufe')) return { symbol: '⚡', isHub: false };
  if (lower.includes('smoke') || lower.includes('humo')) return { symbol: '◍', isHub: false };
  if (lower.includes('window') || lower.includes('ventana') || lower.includes('door') || lower.includes('puerta') || lower.includes('sensor')) {
    return { symbol: '◉', isHub: false };
  }
  return { symbol: '●', isHub: false };
}

type DeviceHealthDot = {
  tone: 'ok' | 'warn' | 'danger' | 'neutral';
  title: string;
  marginText: string | null;
};

function deviceLinkHealth(deviceId: string, project: Project, result: SimulationResult | null): DeviceHealthDot | null {
  const connectedIds = new Set(
    project.links
      .filter(link => link.source_device_id === deviceId || link.target_device_id === deviceId)
      .map(link => link.id),
  );
  if (!connectedIds.size) return null;
  if (!result) {
    return { tone: 'neutral', title: `${connectedIds.size} enlaces sin evaluar`, marginText: null };
  }
  const links = result.links.filter(link => connectedIds.has(link.id));
  if (!links.length) return { tone: 'neutral', title: 'Sin resultado', marginText: null };

  const rank: Record<DeviceHealthDot['tone'], number> = { neutral: 0, ok: 1, warn: 2, danger: 3 };
  const toneLabels: Record<DeviceHealthDot['tone'], string> = {
    danger: 'Insuficiente',
    warn: 'Marginal',
    ok: 'Favorable',
    neutral: 'Sin datos',
  };

  let worstTone: DeviceHealthDot['tone'] | null = null;
  let worstMargin: number | null = null;

  for (const link of links) {
    const margin = link.limiting_margin_db ?? (
      link.forward?.margin_db != null && link.reverse?.margin_db != null
        ? Math.min(link.forward.margin_db, link.reverse.margin_db)
        : null
    );
    if (margin != null && (worstMargin === null || margin < worstMargin)) worstMargin = margin;

    let next: DeviceHealthDot['tone'] = 'neutral';
    if (link.coverage_class === 'insufficient') next = 'danger';
    else if (link.coverage_class === 'marginal') next = 'warn';
    else if (link.coverage_class === 'favourable') next = 'ok';
    else if (link.coverage_class === 'no-data') next = 'neutral';
    else if (link.status === 'below-threshold' || link.status === 'incompatible') next = 'danger';
    else if (link.status === 'above-threshold') next = 'ok';

    if (worstTone === null || rank[next] > rank[worstTone]) {
      worstTone = next;
    }
  }

  const finalTone: DeviceHealthDot['tone'] = worstTone ?? 'neutral';
  const marginText = worstMargin === null ? null : `${worstMargin >= 0 ? '+' : ''}${worstMargin.toFixed(1)} dB`;
  const toneLabel = toneLabels[finalTone];
  return {
    tone: finalTone,
    title: marginText ? `${toneLabel} · peor margen ${marginText}` : toneLabel,
    marginText,
  };
}

export default function App() {
  const [history, setHistory] = useState(() => emptyHistory<Project>());
  const historyRef = useRef(history);
  historyRef.current = history;
  const project = history.present;
  const recovery = useProjectRecovery(project);
  const [referenceImage, setReferenceImage] = useState<LocalReferenceImage | null>(null);
  const [referenceView, setReferenceView] = useState(defaultReferenceView);
  const reference = bindReference(project?.plan_reference, referenceImage, referenceView);
  useEffect(() => () => { if (referenceImage) URL.revokeObjectURL(referenceImage.url); }, [referenceImage]);

  const [projectEpoch, setProjectEpoch] = useState(0);
  const [simRevision, setSimRevision] = useState(0);
  const gestureChanged = history.gestureBase !== null && JSON.stringify(history.present) !== JSON.stringify(history.gestureBase);
  const canUndo = history.past.length > 0 || gestureChanged;
  const canRedo = history.future.length > 0 && !gestureChanged;

  const [selected, setSelected] = useState('');
  const [selectedWallId, setSelectedWallId] = useState<string | null>(null);
  const [tool, setTool] = useState<'select' | 'wall'>('select');
  const [radioId, setRadioId] = useState('');
  const [activePopover, setActivePopover] = useState<'reference' | 'wall-creator' | null>(null);

  const [liveMode, setLiveMode] = useState(true);
  const liveModeRef = useRef(liveMode);
  liveModeRef.current = liveMode;
  const [activeScenario, setActiveScenario] = useState<QuickScenarioId>('nominal');
  const activeScenarioRef = useRef<QuickScenarioId>(activeScenario);
  activeScenarioRef.current = activeScenario;

  const [result, setResult] = useState<SimulationResult | null>(null);
  const [scenarioCache, setScenarioCache] = useState<{ revision: number; data: ScenarioResult } | null>(null);
  const nominalCacheRef = useRef<{ revision: number; data: SimulationResult } | null>(null);
  const scenarioCacheRef = useRef<{ revision: number; data: ScenarioResult } | null>(null);

  const [comparisonBase, setComparisonBase] = useState<ComparisonBase | null>(null);
  const [coverageLayer, setCoverageLayer] = useState<CoverageLayer | null>(null);
  const coverageRef = useRef(coverageLayer);
  coverageRef.current = coverageLayer;

  const [engines, setEngines] = useState<EngineInfo[]>([]);
  const [view, setView] = useState<'2d' | '3d'>('2d');
  const [hasOpened3D, setHasOpened3D] = useState(false);
  const [busy, setBusy] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [quickReportPending, setQuickReportPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const [exampleId, setExampleId] = useState(DEMO_EXAMPLE_ID);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [savedRevision, setSavedRevision] = useState<number | null>(null);

  const [activeDockTab, setActiveDockTab] = useState<AnalysisTabId>('diagnostics');
  const [dockCollapsed, setDockCollapsed] = useState(false);

  const [selectedLinkId, setSelectedLinkId] = useState<string | null>(null);
  const [hoveredLinkId, setHoveredLinkId] = useState<string | null>(null);
  const [placementPins, setPlacementPins] = useState<PlacementPin[]>([]);
  const [hoveredPinId, setHoveredPinId] = useState<string | null>(null);
  const [selectedPinId, setSelectedPinId] = useState<string | null>(null);
  const [smoothMap, setSmoothMap] = useState(true);

  const revision = useRef(0);
  const loadSequence = useRef(0);
  const fileInput = useRef<HTMLInputElement>(null);
  const projectName = useRef<HTMLInputElement>(null);
  const deviceName = useRef<HTMLInputElement>(null);
  const radioInput = useRef<HTMLSelectElement>(null);
  const popoverContainerRef = useRef<HTMLDivElement>(null);

  function focusProject() {
    window.requestAnimationFrame(() => projectName.current?.focus({ preventScroll: true }));
  }

  function hasInvalidEditorFields(): boolean {
    return document.querySelector('.project-name[aria-invalid="true"], .properties-panel input[aria-invalid="true"]') !== null;
  }

  function checkEditorFields() {
    const invalid = document.querySelector<HTMLInputElement>('.project-name[aria-invalid="true"], .properties-panel input[aria-invalid="true"]');
    if (!invalid) return true;
    let details = invalid.closest('details');
    while (details) {
      details.open = true;
      details = details.parentElement?.closest('details') ?? null;
    }
    invalid.focus();
    setError('Hay un campo pendiente de corregir. Su valor todavía no se ha aplicado al proyecto.');
    return false;
  }

  function clearSimulationCaches() {
    nominalCacheRef.current = null;
    scenarioCacheRef.current = null;
    setScenarioCache(null);
  }

  function adopt(next: Project, options?: { focusTitle?: boolean; example?: string }) {
    setCoverageLayer(null);
    setComparisonBase(null);
    setReferenceImage(null);
    setReferenceView(defaultReferenceView());
    setProjectEpoch(value => value + 1);
    revision.current += 1;
    setSimRevision(revision.current);
    clearSimulationCaches();
    setHistory(previous => adoptHistory(previous, next));
    setSavedRevision(null);
    setSelected(next.devices[0]?.id ?? '');
    setSelectedWallId(null);
    setSelectedLinkId(null);
    setHoveredLinkId(null);
    setPlacementPins([]);
    setHoveredPinId(null);
    setSelectedPinId(null);
    setTool('select');
    setActivePopover(null);
    setRadioId('');
    setActiveScenario('nominal');
    setResult(null);
    setUpdating(false);
    setError('');
    setExampleId(options?.example ?? '');
    if (options?.focusTitle !== false) focusProject();
  }

  function loadDemo(focusTitle = false) {
    loadSequence.current += 1;
    setLoading(false);
    setNotice('');
    adopt(createDemoProject(), { focusTitle, example: DEMO_EXAMPLE_ID });
  }

  async function loadExample(id: string) {
    if (id === DEMO_EXAMPLE_ID) {
      loadDemo(true);
      return;
    }
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const next = await api<Project>(`/examples/${id}`);
      if (sequence === loadSequence.current) {
        adopt(next, { focusTitle: true, example: id });
      }
    } catch (e) {
      if (sequence === loadSequence.current) setError(`No se pudo abrir el ejemplo. ${String(e)}`);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }

  // Instant startup on the built-in 2.4 GHz demo apartment when no recovery copy is pending.
  useEffect(() => {
    if (recovery.pending) {
      setLoading(false);
      return;
    }
    if (!historyRef.current.present) {
      loadDemo(false);
    }
    return () => { loadSequence.current += 1; };
  }, [recovery.pending]);

  useEffect(() => {
    void api<EngineInfo[]>('/engines').then(setEngines).catch(() => setEngines([]));
  }, []);

  // Close toolbar popovers on Escape or outside pointer click.
  useEffect(() => {
    if (!activePopover) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setActivePopover(null);
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (target && popoverContainerRef.current && !popoverContainerRef.current.contains(target)) {
        setActivePopover(null);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [activePopover]);

  // Open the WallCreator <details> automatically when its popover opens so no second click is needed.
  useEffect(() => {
    if (activePopover !== 'wall-creator') return;
    const details = popoverContainerRef.current?.querySelector<HTMLDetailsElement>('.wall-creator');
    if (details) details.open = true;
  }, [activePopover]);

  async function restoreProject() {
    if (recovery.inspection.kind !== 'available') return;
    const sequence = ++loadSequence.current;
    setLoading(true);
    setError('');
    try {
      const next = await api<Project>('/projects/import', recovery.inspection.project);
      if (sequence === loadSequence.current) {
        adopt(next);
        recovery.accept(next);
        setNotice(liveModeRef.current ? 'Proyecto recuperado. Recalculando estimación…' : 'Proyecto recuperado. Ejecuta una nueva estimación para obtener resultados.');
      }
    } catch (e) {
      if (sequence === loadSequence.current) {
        setError(`No se pudo restaurar el proyecto. Comprueba que la API local esté activa y que los datos sean válidos. La copia se conserva. ${String(e)}`);
      }
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }

  function change(edit: (p: Project) => void) {
    if (loading) return;
    revision.current += 1;
    setSimRevision(revision.current);
    clearSimulationCaches();
    setCoverageLayer(null);
    setError('');
    if (!liveModeRef.current) {
      setResult(null);
      setNotice('Cambios pendientes de simular.');
    } else {
      setNotice('');
    }
    setHistory(previous => editHistory(previous, edit));
  }

  function saveReference(saved: SavedReference | null) {
    if (loading) return;
    setHistory(previous => editHistory(previous, draft => { draft.plan_reference = saved ? structuredClone(saved) : null; }));
    setTool('select');
    setView('2d');
    setError('');
    setNotice(saved
      ? 'Referencia calibrada incluida en el proyecto. La geometría de cálculo se conserva.'
      : 'Referencia retirada. Puedes deshacerlo; la geometría se conserva.');
  }

  function selectDevice(id: string) { setSelected(id); setSelectedWallId(null); }
  function selectWall(id: string) { setSelected(''); setSelectedWallId(id); }
  function beginGesture() { setHistory(startGesture); }
  function endGesture() { setHistory(finishGesture); }

  function editWallEndpoints(id: string, start: Point, end: Point) {
    if (![start.x, start.y, end.x, end.y].every(value => Number.isFinite(value) && Math.abs(value) <= 10_000)) return;
    if (Math.hypot(end.x - start.x, end.y - start.y) < 1e-6) return;
    change(p => {
      const wall = p.building.walls.find(item => item.id === id);
      if (!wall) return;
      wall.start = { x: start.x, y: start.y, z: wall.start.z };
      wall.end = { x: end.x, y: end.y, z: wall.end.z };
    });
  }

  function toggleDoor(id: string) {
    change(p => {
      const wall = p.building.walls.find(item => item.id === id);
      if (!wall) return;
      wall.door = nextDoorState(wall.door);
    });
  }

  function travelHistory(direction: 'undo' | 'redo') {
    const current = historyRef.current;
    const changed = current.gestureBase !== null && JSON.stringify(current.present) !== JSON.stringify(current.gestureBase);
    if (direction === 'undo' ? !current.past.length && !changed : !current.future.length || changed) return;
    const next = direction === 'undo' ? undoHistory(current) : redoHistory(current);
    const physicalChange = !sameSimulationProject(current.present, next.present);
    if (physicalChange) {
      revision.current += 1;
      setSimRevision(revision.current);
      clearSimulationCaches();
      setCoverageLayer(null);
      if (!liveModeRef.current) setResult(null);
    }
    setTool('select');
    setHistory(next);
    setNotice(physicalChange
      ? (liveModeRef.current
        ? (direction === 'undo' ? 'Cambio deshecho.' : 'Cambio rehecho.')
        : (direction === 'undo' ? 'Cambio deshecho. Ejecuta una nueva estimación.' : 'Cambio rehecho. Ejecuta una nueva estimación.'))
      : 'Cambio de referencia deshecho o rehecho. Se conservan los resultados de radio.');
  }

  useEffect(() => {
    function keyboard(event: KeyboardEvent) {
      if (loadingRef.current) return;
      const target = event.target;
      if (target instanceof Element && target.closest('input, textarea, select, [contenteditable="true"], .reference-panel')) return;
      if ((event.ctrlKey || event.metaKey) && !event.altKey && (event.key.toLowerCase() === 'z' || event.key.toLowerCase() === 'y')) {
        event.preventDefault();
        travelHistory(event.shiftKey || event.key.toLowerCase() === 'y' ? 'redo' : 'undo');
      }
    }
    document.addEventListener('keydown', keyboard);
    return () => document.removeEventListener('keydown', keyboard);
  }, []);

  async function executeSimulation(
    targetProject: Project,
    targetScenario: QuickScenarioId,
    targetRev: number,
    signal?: AbortSignal,
  ): Promise<SimulationResult | null> {
    if (targetScenario === 'nominal') {
      if (nominalCacheRef.current?.revision === targetRev) {
        return nominalCacheRef.current.data;
      }
      const computed = await api<SimulationResult>('/simulations', { project: targetProject, engine: 'quick-estimate' }, signal);
      if (targetRev !== revision.current) return null;
      nominalCacheRef.current = { revision: targetRev, data: computed };
      return computed;
    }

    if (scenarioCacheRef.current?.revision === targetRev) {
      return projectScenarioToSimulation(scenarioCacheRef.current.data, targetScenario);
    }
    const computedScenario = await api<ScenarioResult>(
      '/scenario-simulations',
      { project: targetProject, scenarios: [], engine: 'quick-estimate' },
      signal,
    );
    if (targetRev !== revision.current) return null;
    scenarioCacheRef.current = { revision: targetRev, data: computedScenario };
    setScenarioCache({ revision: targetRev, data: computedScenario });
    return projectScenarioToSimulation(computedScenario, targetScenario);
  }

  // Real-time debounced simulation when liveMode is active.
  useEffect(() => {
    if (!liveMode || !project || loading || recovery.pending) {
      setUpdating(false);
      return;
    }
    if (!project.links.length) {
      setResult(null);
      setUpdating(false);
      return;
    }
    if (hasInvalidEditorFields()) {
      setUpdating(false);
      return;
    }

    const targetRev = revision.current;
    const targetScenario = activeScenario;

    // Instant switch when result is already cached for this revision.
    if (targetScenario === 'nominal' && nominalCacheRef.current?.revision === targetRev) {
      setResult(nominalCacheRef.current.data);
      setUpdating(false);
      return;
    }
    if (targetScenario !== 'nominal' && scenarioCacheRef.current?.revision === targetRev) {
      setResult(projectScenarioToSimulation(scenarioCacheRef.current.data, targetScenario));
      setUpdating(false);
      return;
    }

    const controller = new AbortController();
    const delay = result === null ? 0 : LIVE_DEBOUNCE_MS;
    setUpdating(true);

    const timer = window.setTimeout(() => {
      void executeSimulation(project, targetScenario, targetRev, controller.signal)
        .then(computed => {
          if (!computed || controller.signal.aborted) return;
          if (targetRev === revision.current && targetScenario === activeScenarioRef.current) {
            setResult(computed);
            setError('');
            setUpdating(false);
          }
        })
        .catch(e => {
          if (controller.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return;
          if (targetRev === revision.current && targetScenario === activeScenarioRef.current) {
            setError(`No se pudo simular en vivo. ${String(e)}`);
            setUpdating(false);
          }
        });
    }, delay);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [project, simRevision, liveMode, activeScenario, loading, recovery.pending]);

  async function run(scenarioOverride?: QuickScenarioId) {
    if (!project || !checkEditorFields()) return;
    const targetRev = revision.current;
    const targetScenario = scenarioOverride ?? activeScenarioRef.current;
    setBusy(true);
    setUpdating(true);
    setError('');
    setNotice('');
    try {
      const computed = await executeSimulation(project, targetScenario, targetRev);
      if (computed && targetRev === revision.current && targetScenario === activeScenarioRef.current) {
        setResult(computed);
        setNotice(targetScenario === 'nominal'
          ? 'Estimación completada.'
          : `Escenario «${targetScenario === 'best' ? 'Mejor caso' : 'Peor caso'}» calculado.`);
      } else if (targetRev !== revision.current) {
        setNotice('El proyecto cambió durante el cálculo.');
      }
    } catch (e) {
      if (targetRev === revision.current) setError(`No se pudo simular. ${String(e)}`);
    } finally {
      setBusy(false);
      setUpdating(false);
    }
  }

  function handleScenarioChange(nextScenario: QuickScenarioId) {
    if (nextScenario === activeScenario) return;
    setActiveScenario(nextScenario);
    activeScenarioRef.current = nextScenario;
    if (!liveModeRef.current && project?.links.length) {
      void run(nextScenario);
    }
  }

  const device = project?.devices.find(d => d.id === selected);
  const wall = project?.building.walls.find(w => w.id === selectedWallId);
  const radio = device?.radios.find(r => r.id === radioId) ?? device?.radios[0];

  // Active scenario assumptions ready for future CoveragePanel integration.
  const activeScenarioAssumptions: ScenarioAssumptions | null = useMemo(() => {
    if (!project || activeScenario === 'nominal') return null;
    const fromCache = scenarioCache?.revision === simRevision
      ? scenarioCache.data.scenarios.find(item => item.id === activeScenario)
      : undefined;
    if (fromCache) return fromCache;
    const fallback = automaticAssumptions(project).find(item => item.id === activeScenario);
    if (!fallback) return null;
    return {
      ...fallback,
      name: activeScenario === 'best' ? 'Mejor caso' : 'Peor caso',
    };
  }, [project, activeScenario, scenarioCache, simRevision]);

  const activeRoomLabels = useMemo(
    () => (exampleId === DEMO_EXAMPLE_ID ? [...DEMO_ROOMS] : undefined),
    [exampleId],
  );
  const highlightedLinkId = hoveredLinkId ?? selectedLinkId;
  const highlightedWallIds = useMemo(() => {
    if (!highlightedLinkId || !result) return undefined;
    const match = result.links.find(item => item.id === highlightedLinkId);
    if (!match) return undefined;
    const ids = new Set<string>([
      ...(match.forward?.crossed_wall_ids ?? []),
      ...(match.reverse?.crossed_wall_ids ?? []),
    ]);
    return ids.size ? [...ids] : undefined;
  }, [highlightedLinkId, result]);

  function editDevice(patch: Partial<Device>) {
    change(p => {
      const d = p.devices.find(item => item.id === selected);
      if (d) Object.assign(d, patch);
    });
  }

  function editRadio(patch: Partial<Radio>) {
    change(p => {
      const d = p.devices.find(item => item.id === selected);
      const r = d?.radios.find(item => item.id === radio?.id);
      if (r) Object.assign(r, radioEditPatch(r, patch));
    });
  }

  function addRadio() {
    if (!project || !device || loading || !checkEditorFields()) return;
    let index = 1;
    while (device.radios.some(existing => existing.id === `radio-${index}`)) index += 1;
    const id = `radio-${index}`;
    try {
      const next = withAddedRadio(project, device.id, id);
      change(draft => Object.assign(draft, next));
      setRadioId(id);
      setNotice('Radio genérica añadida. Completa protocolo, canal, potencia y sensibilidad.');
      window.requestAnimationFrame(() => radioInput.current?.focus());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo añadir la radio.');
    }
  }

  function removeRadio() {
    if (!project || !device || !radio || loading) return;
    try {
      const count = linksUsingRadio(project, device.id, radio.id).length;
      const next = withRemovedRadio(project, device.id, radio.id);
      change(draft => {
        Object.assign(draft, next);
        clearDanglingDataConnections(draft);
      });
      setRadioId(next.devices.find(item => item.id === device.id)!.radios[0].id);
      setNotice(`Radio y ${count} ${count === 1 ? 'enlace asociado retirados' : 'enlaces asociados retirados'}.`);
      window.requestAnimationFrame(() => radioInput.current?.focus());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo retirar la radio.');
    }
  }

  function addConnection(targetDeviceId: string, targetRadioId: string): string | null {
    if (!project || !device || !radio || loading) return 'Espera a que termine la carga del proyecto.';
    if (!checkEditorFields()) return 'Corrige los campos pendientes del equipo antes de crear un enlace.';
    try {
      const next = withAddedConnection(project, {
        id: crypto.randomUUID(),
        source_device_id: device.id,
        source_radio_id: radio.id,
        target_device_id: targetDeviceId,
        target_radio_id: targetRadioId,
      });
      change(draft => Object.assign(draft, next));
      setNotice(liveModeRef.current ? 'Enlace añadido.' : 'Enlace añadido. Ejecuta una nueva estimación.');
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'No se pudo crear el enlace.';
    }
  }

  function removeConnection(id: string): string | null {
    if (!project || loading) return 'Espera a que termine la carga del proyecto.';
    try {
      const next = withRemovedConnection(project, id);
      change(draft => {
        Object.assign(draft, next);
        clearDanglingDataConnections(draft);
      });
      setNotice('Enlace retirado. Puedes deshacer el cambio.');
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'No se pudo retirar el enlace.';
    }
  }

  async function importFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > 2_000_000) {
      setError('El archivo supera el límite local de 2 MB.');
      return;
    }
    const sequence = ++loadSequence.current;
    setLoading(true);
    try {
      const next = await api<Project>('/projects/import', JSON.parse(await file.text()));
      if (sequence === loadSequence.current) {
        adopt(next);
        setNotice(`Abierto: ${file.name}`);
      }
    } catch (e) {
      if (sequence === loadSequence.current) setError(`Archivo no válido. ${String(e)}`);
    } finally {
      if (sequence === loadSequence.current) setLoading(false);
    }
  }

  function download(data: unknown, filename: string) {
    downloadRaw(JSON.stringify(data, null, 2), filename);
  }

  function downloadRaw(data: string, filename: string) {
    downloadText(data, filename);
  }

  async function saveProject() {
    if (!project || !checkEditorFields()) return;
    const current = project;
    try {
      const validated = await api<Project>('/projects/import', project);
      if (current !== historyRef.current.present) {
        setNotice('El proyecto cambió durante la validación. Guarda de nuevo.');
        return;
      }
      download(validated, 'entorno.shsim.json');
      setSavedRevision(revision.current);
      setNotice('Proyecto validado y guardado como JSON.');
    } catch (e) {
      setError(`Revisa los datos antes de guardar. ${String(e)}`);
    }
  }

  async function downloadReport() {
    if (!project || loading || quickReportPending || !checkEditorFields()) return;
    const current = project;
    const map = coverageRef.current?.result ?? null;
    const stale = () => current !== historyRef.current.present || map?.request_hash !== coverageRef.current?.result.request_hash;
    setQuickReportPending(true);
    setError('');
    setNotice('Preparando informe Markdown…');
    try {
      const text = await requestInstallationReport('markdown', current, map);
      if (stale()) {
        setNotice('El proyecto o el mapa cambió mientras se preparaba el informe. Descárgalo de nuevo.');
        return;
      }
      const format = installationReportFormats.markdown;
      downloadText(text, format.filename, format.type);
      setNotice(map
        ? 'Informe Markdown descargado con el resumen del mapa visible.'
        : 'Informe Markdown descargado. Calcula un mapa si quieres incluirlo.');
    } catch (e) {
      if (!stale()) setError(`No se pudo preparar el informe. ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setQuickReportPending(false);
    }
  }

  function goToStep(step: StepId) {
    if (!project || loading) return;
    if (step === 'walls') { setView('2d'); setTool('wall'); return; }
    if (step === 'devices') { addDevice(); return; }
    if (step === 'estimate') { void run(); return; }
    if (step === 'save') { void saveProject(); return; }
    const pending = project.devices.find(d =>
      d.radios.some(r => r.tx_power_dbm === null || r.sensitivity_dbm === null || r.protocol === 'unknown' || r.channel === null),
    ) ?? project.devices[0];
    if (pending) {
      selectDevice(pending.id);
      setRadioId('');
      window.requestAnimationFrame(() => deviceName.current?.focus());
    }
  }

  function addDevice() {
    const id = crypto.randomUUID();
    change(p => p.devices.push({
      id,
      name: `Dispositivo ${p.devices.length + 1}`,
      role: 'endpoint',
      position: { x: p.building.width_m / 2, y: p.building.depth_m / 2, z: 1.4 },
      evidence: 'Equipo genérico definido por el usuario; funciones sin verificar',
      radios: [{
        id: 'radio-1',
        protocol: 'unknown',
        frequency_hz: 2.412e9,
        bandwidth_hz: 20e6,
        channel: null,
        tx_power_dbm: 0,
        tx_gain_dbi: 0,
        rx_gain_dbi: 0,
        sensitivity_dbm: null,
        noise_figure_db: 7,
        antenna: 'omnidirectional',
        orientation_deg: 0,
        beamwidth_deg: 360,
        pattern_sharpness: 1.8,
        side_lobe_attenuation_db: 18,
        polarization_deg: 0,
      }],
    }));
    selectDevice(id);
    setRadioId('');
    setTool('select');
    setNotice('Dispositivo añadido. Completa su nombre y datos de radio.');
    window.requestAnimationFrame(() => deviceName.current?.focus());
  }

  function addWall(start: Point, end: Point) {
    if (!project || project.building.walls.length >= 2000) return;
    const id = crypto.randomUUID();
    change(p => p.building.walls.push({
      id,
      start,
      end,
      height_m: 2.6,
      thickness_m: 0.12,
      material_id: p.building.materials[0].id,
    }));
    selectWall(id);
    setTool('select');
  }

  function captureBase() {
    if (!project || !result || busy || loading || !checkEditorFields()) return;
    setComparisonBase(captureComparison(project, result));
    setNotice('Instalación base fijada. Mueve un equipo para comparar el impacto.');
  }

  function restoreBasePositions() {
    if (!project || !comparisonBase || busy || loading || !checkEditorFields()) return;
    if (!samePositionConfiguration(comparisonBase.project, project)) {
      setError('Las condiciones han cambiado respecto a la base. Deshaz esos cambios antes de restaurar sus posiciones.');
      return;
    }
    const positions = new Map(comparisonBase.project.devices.map(d => [d.id, d.position]));
    change(draft => {
      for (const item of draft.devices) item.position = { ...positions.get(item.id)! };
    });
    setNotice('Posiciones base restauradas.');
    focusProject();
  }

  if (recovery.pending) {
    const copy = recovery.inspection;
    return (
      <div className="application">
        <main className="recovery-start">
          <section className="panel recovery-card" aria-labelledby="recovery-title" aria-busy={loading}>
            <p className="eyebrow">PROYECTO LOCAL · RECUPERACIÓN</p>
            <h1 id="recovery-title">Retoma tu instalación.</h1>
            {copy.kind === 'available' ? (
              <>
                <p>
                  Hay una copia de tu proyecto en este navegador, guardada el{' '}
                  <time dateTime={copy.savedAt}>{new Date(copy.savedAt).toLocaleString()}</time>.
                </p>
                <p>Al restaurarla se comprobarán los datos y se recalcularán los enlaces.</p>
              </>
            ) : copy.kind === 'invalid' && (
              <p role="alert">{copy.message} Puedes descargarla para conservarla antes de descartarla.</p>
            )}
            {error && <p className="message error" role="alert">{error}</p>}
            {recovery.error && <p className="message error" role="alert">{recovery.error}</p>}
            <div className="recovery-actions">
              {copy.kind === 'available' && (
                <button className="primary" disabled={loading} onClick={() => void restoreProject()}>
                  {loading ? 'Comprobando copia…' : 'Restaurar proyecto'}
                </button>
              )}
              {(copy.kind === 'available' || copy.kind === 'invalid') && (
                <button disabled={loading} onClick={() => downloadRaw(copy.raw, 'copia-recuperacion.json')}>
                  Descargar copia local
                </button>
              )}
              <button disabled={loading} onClick={() => { setError(''); recovery.discard(); }}>
                Descartar copia y abrir demo
              </button>
            </div>
            <p className="helper">
              La copia pertenece a este navegador y esta dirección local. Guarda también un archivo JSON para conservar el proyecto fuera del navegador.
            </p>
          </section>
        </main>
      </div>
    );
  }

  const uncertainCount = project
    ? project.building.walls.filter(item => item.door === 'unknown').length
      + project.building.materials.filter(item => item.uncertainty != null).length
    : 0;

  const showOnboarding = Boolean(project && (project.devices.length < 2 || !project.links.length));

  const diagnosticsContent = (
    <section className={`results-panel dock-inner-panel ${updating ? 'is-updating' : ''}`}>
      <div className="results-heading">
        <div>
          <span className="eyebrow">
            DIAGNÓSTICO DE ENLACES
            {activeScenario !== 'nominal' && ` · ${activeScenario === 'best' ? 'MEJOR CASO' : 'PEOR CASO'}`}
          </span>
          <h2>Evaluación bidireccional</h2>
        </div>
        <div className="results-actions">
          {result && (
            <button type="button" onClick={() => download({ project, result }, 'diagnostico.json')}>
              Exportar JSON
            </button>
          )}
          <button
            type="button"
            disabled={!project?.links.length || loading}
            aria-disabled={quickReportPending || undefined}
            onClick={() => void downloadReport()}
          >
            {quickReportPending ? 'Preparando…' : 'Descargar informe'}
          </button>
        </div>
      </div>

      {result && project ? (
        <>
          <div className="result-meta">
            <span>{result.links.length} enlaces evaluados</span>
            <span>{result.elapsed_ms.toFixed(1)} ms</span>
            <span title={result.input_hash}>Escenario {result.input_hash.slice(0, 10)}</span>
            <span>Modelo {result.engine_version} · {result.classification?.calibrated ? 'calibrado' : 'sin calibrar'}</span>
            {result.classification && (
              <span>Reserva provisional {result.classification.design_reserve_db} dB</span>
            )}
          </div>

          <LinkHealthSummary
            project={project}
            result={result}
            selectedLinkId={selectedLinkId}
            onSelectLink={setSelectedLinkId}
            onHoverLink={setHoveredLinkId}
            onSelectWall={id => {
              selectWall(id);
              window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.properties-panel input')?.focus());
            }}
            onSelectDevice={id => {
              selectDevice(id);
              setRadioId('');
            }}
          />

          {result.access_points && <AccessPointDiagnostics project={project} paths={result.access_points} />}
          <details className="limitations">
            <summary>Alcance y límites de esta estimación</summary>
            <p>{result.scope}</p>
            <ul>{result.limitations.map(item => <li key={item}>{item}</li>)}</ul>
          </details>
        </>
      ) : (
        <div className="results-empty">
          <span>↗</span>
          <div>
            <strong>
              {project?.links.length
                ? (updating ? 'Calculando estimación de enlaces…' : 'Tu escenario está listo para explorar.')
                : 'Añade dispositivos y conecta los que quieras evaluar.'}
            </strong>
            <p>
              Ejecuta una estimación para ver señal y margen en ambos sentidos. La velocidad real y la latencia requieren simulación de tráfico.
            </p>
          </div>
        </div>
      )}
    </section>
  );

  return (
    <div className="application studio-shell">
      <input
        ref={fileInput}
        type="file"
        accept=".json,application/json"
        hidden
        onChange={event => void importFile(event)}
      />

      <WorkspaceHeader
        project={project}
        projectNameRef={projectName}
        loading={loading}
        busy={busy}
        updating={updating}
        liveMode={liveMode}
        onToggleLiveMode={() => setLiveMode(previous => !previous)}
        activeScenario={activeScenario}
        onScenarioChange={handleScenarioChange}
        onRenameProject={name => change(p => { p.name = name; })}
        onNewProject={() => {
          loadSequence.current += 1;
          adopt(newProject(project?.building.materials));
          setNotice('Proyecto nuevo. Dibuja las paredes y añade dispositivos.');
        }}
        onOpenProject={() => fileInput.current?.click()}
        onSaveProject={() => void saveProject()}
        onRunSimulation={() => void run()}
        result={result}
        engines={engines}
        recovery={{
          savedAt: recovery.savedAt,
          unsaved: recovery.unsaved,
          error: recovery.error,
          onRetry: recovery.retry,
        }}
      />

      <main id="workspace" className="studio-main">
        {project?.name === '' && (
          <p className="message error compact-alert" id="project-name-error" role="alert">
            Introduce un nombre para guardar el proyecto.
          </p>
        )}

        {error && (
          <div className="message error compact-alert" role="alert">
            <span>{error}</span>
            <button type="button" className="alert-dismiss" onClick={() => setError('')} aria-label="Cerrar aviso">✕</button>
          </div>
        )}

        {recovery.error && (
          <div className="message warning compact-alert" role="status">
            <span>{recovery.error}</span>
            <button type="button" onClick={recovery.retry}>Reintentar copia local</button>
          </div>
        )}

        {showOnboarding && project && (
          <details className="creation-path panel" open>
            <summary>
              Recorrido para describir tu vivienda · {creationSteps(project, !!result, savedRevision === revision.current).filter(step => step.done).length}/6
            </summary>
            <ol>
              {creationSteps(project, !!result, savedRevision === revision.current).map(step => (
                <li key={step.id} className={step.done ? 'done' : ''}>
                  <span aria-hidden="true">{step.done ? '✓' : '○'}</span>
                  <div>
                    <strong>{step.title}</strong>
                    <span className="sr-only">{step.done ? ' · hecho' : ' · pendiente'}</span>
                    <small>{step.detail}</small>
                  </div>
                  {!step.done && (
                    <button
                      type="button"
                      disabled={loading || (step.id === 'estimate' && (busy || !project.links.length))}
                      onClick={() => goToStep(step.id)}
                    >
                      {{ walls: 'Dibujar pared', devices: 'Añadir equipo', radios: 'Revisar radios', links: 'Elegir equipo', estimate: 'Ejecutar', save: 'Guardar JSON' }[step.id]}
                    </button>
                  )}
                </li>
              ))}
            </ol>
          </details>
        )}

        <section className="workspace-grid" aria-busy={loading} inert={loading || undefined}>
          <aside className="devices-panel panel" aria-label="Instalación y dispositivos">
            <div className="panel-heading">
              <span className="eyebrow">INSTALACIÓN</span>
              <span className="count">{project?.devices.length ?? 0}</span>
            </div>

            <label className="field example-field">
              <span>Ejemplo</span>
              <select
                value={exampleId}
                disabled={loading}
                onChange={event => {
                  if (event.target.value) void loadExample(event.target.value);
                }}
              >
                <option value="">Proyecto actual</option>
                <option value={DEMO_EXAMPLE_ID}>Piso demo 2.4 GHz</option>
                <option value="apartment">Apartamento inteligente</option>
                <option value="office">Oficina</option>
                <option value="warehouse">Almacén</option>
              </select>
            </label>

            <div className="sidebar-section-label">
              <span>Dispositivos</span>
              {result && <small className="sidebar-legend-hint">estado enlace</small>}
            </div>

            <div className="device-list">
              {project?.devices.map(d => {
                const glyph = deviceGlyph(d);
                const health = deviceLinkHealth(d.id, project, result);
                return (
                  <button
                    key={d.id}
                    type="button"
                    className={`device-item ${selected === d.id ? 'selected' : ''}`}
                    onClick={() => { selectDevice(d.id); setRadioId(''); }}
                  >
                    <span className={`device-icon ${glyph.isHub ? 'hub' : ''}`} aria-hidden="true">
                      {glyph.symbol}
                    </span>
                    <span className="device-item-meta">
                      <strong>{d.name}</strong>
                      <small>
                        {d.radios.length > 1 ? `${d.radios.length} radios · ` : ''}
                        {[...new Set(d.radios.map(r => r.protocol))]
                          .map(protocol => (protocol === 'unknown' ? 'Sin verificar' : protocol.toUpperCase()))
                          .join(' / ')}
                      </small>
                    </span>
                    {health && (
                      <span
                        className={`device-status-dot tone-${health.tone}`}
                        title={health.title}
                        aria-label={health.title}
                      />
                    )}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              className="add-button"
              disabled={!project || loading || project.devices.length >= 128}
              onClick={addDevice}
            >
              ＋ Añadir dispositivo
            </button>

            <details className="wall-list">
              <summary>Paredes · {project?.building.walls.length ?? 0}</summary>
              <div className="wall-list-items">
                {project?.building.walls.map((w, index) => {
                  const matName = project.building.materials.find(m => m.id === w.material_id)?.name ?? w.material_id;
                  return (
                    <div key={w.id} className={`wall-row ${selectedWallId === w.id ? 'selected' : ''}`}>
                      <button
                        type="button"
                        className="wall-select-btn"
                        onClick={() => selectWall(w.id)}
                      >
                        <span className="wall-row-title">Pared {index + 1}</span>
                        <small>{matName}</small>
                      </button>
                      {w.door && (
                        <button
                          type="button"
                          className={`wall-door-chip door-${w.door}`}
                          title={`${doorNames[w.door]} · clic para alternar estado`}
                          onClick={event => {
                            event.stopPropagation();
                            toggleDoor(w.id);
                          }}
                        >
                          {DOOR_SHORT_LABELS[w.door]}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </details>
          </aside>

          <section className="scene-panel panel" aria-label="Editor del entorno">
            <div className="canvas-toolbar-wrap" ref={popoverContainerRef}>
              <div className="canvas-toolbar" role="toolbar" aria-label="Herramientas del plano">
                <div className="toolbar-group">
                  <button
                    type="button"
                    disabled={!project || loading}
                    aria-pressed={tool === 'select'}
                    onClick={() => setTool('select')}
                  >
                    Seleccionar
                  </button>
                  <button
                    type="button"
                    disabled={!project || loading || project.building.walls.length >= 2000}
                    aria-pressed={tool === 'wall'}
                    onClick={() => { setView('2d'); setTool('wall'); setActivePopover(null); }}
                  >
                    Dibujar pared
                  </button>
                  <span className="toolbar-divider" aria-hidden="true" />
                  <button type="button" disabled={!canUndo} onClick={() => travelHistory('undo')} title="Deshacer (Ctrl/Cmd+Z)">
                    ↶ Deshacer
                  </button>
                  <button type="button" disabled={!canRedo} onClick={() => travelHistory('redo')} title="Rehacer (Ctrl/Cmd+Shift+Z)">
                    ↷ Rehacer
                  </button>
                </div>

                <div className="toolbar-group toolbar-group-right">
                  {project && (
                    <>
                      <button
                        type="button"
                        className={`toolbar-popover-trigger ${project.plan_reference ? 'has-indicator' : ''}`}
                        aria-expanded={activePopover === 'reference'}
                        disabled={loading}
                        onClick={() => setActivePopover(current => (current === 'reference' ? null : 'reference'))}
                      >
                        Plano de referencia
                      </button>
                      <button
                        type="button"
                        className="toolbar-popover-trigger"
                        aria-expanded={activePopover === 'wall-creator'}
                        disabled={loading || project.building.walls.length >= 2000}
                        onClick={() => setActivePopover(current => (current === 'wall-creator' ? null : 'wall-creator'))}
                      >
                        Pared por coordenadas
                      </button>
                    </>
                  )}
                  <span className="toolbar-divider" aria-hidden="true" />
                  <div className="segmented" role="group" aria-label="Modo de visualización">
                    <button type="button" aria-pressed={view === '2d'} onClick={() => setView('2d')}>Plano 2D</button>
                    <button type="button" aria-pressed={view === '3d'} onClick={() => { setHasOpened3D(true); setView('3d'); }}>Vista 3D</button>
                  </div>
                </div>
              </div>

              {project && (
                <div className="toolbar-popover" hidden={activePopover !== 'reference'}>
                  <div className="toolbar-popover-head">
                    <strong>Plano de referencia</strong>
                    <button type="button" className="icon-close-btn" onClick={() => setActivePopover(null)} aria-label="Cerrar plano de referencia">✕</button>
                  </div>
                  <PlanReference
                    key={`reference-${projectEpoch}`}
                    saved={project.plan_reference ?? null}
                    image={referenceImage}
                    view={referenceView}
                    disabled={loading}
                    onImage={setReferenceImage}
                    onSave={saveReference}
                    onView={setReferenceView}
                  />
                </div>
              )}

              {project && (
                <div className="toolbar-popover toolbar-popover-compact" hidden={activePopover !== 'wall-creator'}>
                  <div className="toolbar-popover-head">
                    <strong>Pared por coordenadas</strong>
                    <button type="button" className="icon-close-btn" onClick={() => setActivePopover(null)} aria-label="Cerrar creador de pared">✕</button>
                  </div>
                  <WallCreator
                    key={`wall-creator-${projectEpoch}`}
                    disabled={loading || project.building.walls.length >= 2000}
                    onCreate={addWall}
                  />
                </div>
              )}
            </div>

            <div className="scene-content">
              {project ? (
                <>
                  {view === '2d' && (
                    <Plan
                      project={project}
                      selected={selected}
                      onSelect={selectDevice}
                      result={result}
                      reference={reference}
                      coverageLayer={coverageLayer}
                      tool={tool}
                      selectedWallId={selectedWallId}
                      onSelectWall={selectWall}
                      onAddWall={addWall}
                      onEditWallEndpoints={editWallEndpoints}
                      onToggleDoor={toggleDoor}
                      highlightedLinkId={highlightedLinkId}
                      highlightedWallIds={highlightedWallIds}
                      placementPins={placementPins}
                      hoveredPinId={hoveredPinId}
                      onHoverPin={setHoveredPinId}
                      onSelectPin={id => {
                        setSelectedPinId(id);
                        setActiveDockTab('placement');
                        setDockCollapsed(false);
                      }}
                      roomLabels={activeRoomLabels}
                      smoothMap={smoothMap}
                      onGestureStart={beginGesture}
                      onGestureEnd={endGesture}
                      onMoveWall={(id, dx, dy) => change(p => {
                        const index = p.building.walls.findIndex(w => w.id === id);
                        if (index >= 0) {
                          try {
                            p.building.walls[index] = translateWall(p.building.walls[index], dx, dy);
                          } catch {
                            /* Outside supported coordinates. */
                          }
                        }
                      })}
                      onMove={(id, x, y) => change(p => {
                        const d = p.devices.find(item => item.id === id);
                        if (d) {
                          d.position.x = x;
                          d.position.y = y;
                        }
                      })}
                    />
                  )}
                  {hasOpened3D && (
                    <div className="scene3d-mount" hidden={view !== '3d'}>
                      <SceneBoundary>
                        <Suspense fallback={<p className="scene-error">Preparando vista 3D…</p>}>
                          <Scene3D
                            project={project}
                            selected={selected}
                            onSelect={selectDevice}
                            selectedWallId={selectedWallId}
                            onSelectWall={selectWall}
                            result={result}
                            coverageLayer={coverageLayer}
                            highlightedLinkId={highlightedLinkId}
                            placementPins={placementPins}
                            hoveredPinId={hoveredPinId}
                            onSelectPin={id => {
                              setSelectedPinId(id);
                              setActiveDockTab('placement');
                              setDockCollapsed(false);
                            }}
                          />
                        </Suspense>
                      </SceneBoundary>
                    </div>
                  )}
                </>
              ) : (
                <div className="scene-error">
                  <h2>{loading ? 'Abriendo el espacio…' : 'Elige tu punto de partida'}</h2>
                  <p>Abre un ejemplo, importa un archivo JSON o crea una instalación nueva.</p>
                  <button type="button" onClick={() => loadDemo(true)}>Abrir piso demo</button>
                </div>
              )}
            </div>

            <div className="scene-footer">
              <span className="scene-footer-status" role="status" aria-live="polite">
                {notice || (tool === 'wall'
                  ? 'Clic inicio y fin de pared · Escape cancela · Ajuste 0,1 m'
                  : view === '2d'
                    ? 'Arrastra equipos o paredes · Flechas mueven · Ctrl+rueda zoom'
                    : 'Arrastra para orbitar · Rueda para acercar')}
              </span>
              <span className="scene-footer-legend">
                <span>◉ Equipo</span>
                <span><span className="hub-dot">◈</span> Router / AP</span>
                {project?.building.walls.some(w => w.door) && (
                  <span>Puerta abierta: discontinua · inc.: violeta</span>
                )}
              </span>
            </div>
          </section>

          <aside key={`${selectedWallId ?? selected}-${radio?.id ?? ''}`} className="properties-panel panel" aria-label="Inspector de propiedades">
            {wall && project ? (
              <WallInspector
                key={wall.id}
                project={project}
                wall={wall}
                onGestureStart={beginGesture}
                onGestureEnd={endGesture}
                onEdit={next => change(p => {
                  const index = p.building.walls.findIndex(w => w.id === next.id);
                  if (index >= 0) p.building.walls[index] = next;
                })}
                onMaterialEdit={(id, patch) => {
                  const current = project.building.materials.find(material => material.id === id);
                  if (!current) return;
                  const validated = validatedMaterialPatch(current, patch);
                  change(p => {
                    const material = p.building.materials.find(m => m.id === id);
                    if (material) {
                      Object.assign(material, validated, {
                        evidence: 'Valor editado por el usuario; sin calibración experimental',
                      });
                    }
                  });
                }}
                onDelete={() => {
                  change(p => { p.building.walls = p.building.walls.filter(w => w.id !== wall.id); });
                  setSelectedWallId(null);
                  setNotice('Pared eliminada. Puedes deshacer el cambio.');
                  focusProject();
                }}
              />
            ) : (
              <>
                <span className="eyebrow">PROPIEDADES</span>
                <h2>{device ? device.name || 'Dispositivo' : 'Selecciona un objeto'}</h2>
                {device && radio ? (
                  <>
                    <label className="field">
                      <span>Nombre</span>
                      <input
                        ref={deviceName}
                        aria-label="Nombre"
                        value={device.name}
                        maxLength={160}
                        aria-invalid={device.name === '' || undefined}
                        aria-describedby={device.name === '' ? 'device-name-error' : undefined}
                        onChange={event => editDevice({ name: event.target.value })}
                      />
                      {device.name === '' && (
                        <small className="field-error" id="device-name-error" role="alert">
                          Introduce un nombre para el dispositivo.
                        </small>
                      )}
                    </label>

                    <label className="field">
                      <span>Función en la instalación</span>
                      <select value={device.role} onChange={event => editDevice({ role: event.target.value as Device['role'] })}>
                        <option value="endpoint">Dispositivo final</option>
                        <option value="controller">Controlador</option>
                        <option value="access-point">Punto de acceso</option>
                        <option value="router">Router de malla</option>
                        <option value="bridge">Puente</option>
                        <option value="unknown">Sin verificar</option>
                      </select>
                    </label>

                    <h3>Ubicación <small>metros</small></h3>
                    <div className="coordinate-fields">
                      {(['x', 'y', 'z'] as const).map(axis => (
                        <NumberField
                          key={axis}
                          label={axis === 'z' ? 'Altura' : axis.toUpperCase()}
                          value={device.position[axis]}
                          min={axis === 'z' ? -1000 : -10000}
                          max={axis === 'z' ? 1000 : 10000}
                          step={0.05}
                          onChange={n => n !== null && editDevice({ position: { ...device.position, [axis]: n } })}
                        />
                      ))}
                    </div>

                    <h3>Radio <small>datos configurados</small></h3>
                    <label className="field">
                      <span>Interfaz de radio · {device.radios.length}/{MAX_RADIOS}</span>
                      <select
                        ref={radioInput}
                        aria-label="Interfaz de radio"
                        value={radio.id}
                        onChange={event => {
                          setRadioId(event.target.value);
                          window.requestAnimationFrame(() => radioInput.current?.focus());
                        }}
                      >
                        {device.radios.map(r => (
                          <option key={r.id} value={r.id}>
                            {r.id} · {r.protocol === 'unknown' ? 'por verificar' : r.protocol.toUpperCase()} · {r.frequency_hz / 1e6} MHz
                          </option>
                        ))}
                      </select>
                    </label>

                    <div className="radio-actions">
                      <button type="button" disabled={device.radios.length >= MAX_RADIOS || loading} onClick={addRadio}>
                        Añadir radio
                      </button>
                      <button type="button" disabled={device.radios.length <= 1 || loading} onClick={removeRadio}>
                        Retirar ({linksUsingRadio(project!, device.id, radio.id).length})
                      </button>
                    </div>

                    <label className="field">
                      <span>Protocolo</span>
                      <select value={radio.protocol} onChange={event => editRadio({ protocol: event.target.value as Radio['protocol'] })}>
                        <option value="unknown">Sin verificar</option>
                        {['wifi', 'thread', 'zigbee', 'ble', 'zwave'].map(p => (
                          <option key={p} value={p}>{p.toUpperCase()}</option>
                        ))}
                      </select>
                    </label>

                    <div className="radio-fields">
                      <NumberField label="Frecuencia · GHz" value={radio.frequency_hz / 1e9} min={0.001} max={100} step={0.001} onChange={n => n !== null && editRadio({ frequency_hz: n * 1e9 })} />
                      <NumberField label="Canal" value={radio.channel} nullable integer min={0} max={1000} onChange={n => editRadio({ channel: n })} />
                      <NumberField label="Potencia TX · dBm" value={radio.tx_power_dbm} nullable min={-100} max={100} onChange={n => editRadio({ tx_power_dbm: n })} />
                      <NumberField label="Sensibilidad · dBm" value={radio.sensitivity_dbm} nullable min={-200} max={0} onChange={n => editRadio({ sensitivity_dbm: n })} />
                      <NumberField label="Ancho · MHz" value={radio.bandwidth_hz / 1e6} min={0.001} max={1000} onChange={n => n !== null && editRadio({ bandwidth_hz: n * 1e6 })} />
                      <NumberField label="Ganancia TX · dBi" value={radio.tx_gain_dbi} min={-100} max={100} onChange={n => n !== null && editRadio({ tx_gain_dbi: n })} />
                      <NumberField label="Ganancia RX · dBi" value={radio.rx_gain_dbi} min={-100} max={100} onChange={n => n !== null && editRadio({ rx_gain_dbi: n })} />
                      <NumberField label="Ruido RX · dB" value={radio.noise_figure_db} min={0} max={60} onChange={n => n !== null && editRadio({ noise_figure_db: n })} />
                    </div>

                    <p className="helper">
                      Configurar un protocolo no verifica las funciones del producto. Las tecnologías se evalúan por separado.
                    </p>
                    <RadioProvenanceEditor radio={radio} disabled={loading} onChange={provenance => editRadio({ provenance })} />
                    {project && (
                      <DataConnectionEditor
                        project={project}
                        device={device}
                        disabled={loading}
                        onChange={data_connection => editDevice({ data_connection })}
                      />
                    )}
                    {project && (
                      <ConnectionEditor
                        project={project}
                        device={device}
                        radio={radio}
                        disabled={loading}
                        onAdd={addConnection}
                        onRemove={removeConnection}
                      />
                    )}
                    <button
                      type="button"
                      className="danger-link"
                      onClick={() => {
                        change(p => {
                          p.devices = p.devices.filter(d => d.id !== device.id);
                          p.links = p.links.filter(l => l.source_device_id !== device.id && l.target_device_id !== device.id);
                          clearDanglingDataConnections(p);
                        });
                        setSelected('');
                        setNotice('Dispositivo y enlaces eliminados. Puedes deshacer el cambio.');
                        focusProject();
                      }}
                    >
                      Eliminar dispositivo y sus enlaces
                    </button>
                  </>
                ) : (
                  <p className="helper">Selecciona una pared o un dispositivo en el plano para editar sus propiedades.</p>
                )}
              </>
            )}
          </aside>
        </section>

        {project && (
          <AnalysisDock
            activeTab={activeDockTab}
            onTabChange={setActiveDockTab}
            collapsed={dockCollapsed}
            onToggleCollapsed={() => setDockCollapsed(previous => !previous)}
            result={result}
            linkCount={project.links.length}
            activeScenario={activeScenario}
            updating={updating}
            hasCoverageLayer={coverageLayer !== null}
            hasComparisonBase={comparisonBase !== null}
            uncertainCount={uncertainCount}
            diagnosticsContent={diagnosticsContent}
            coverageContent={
              <CoveragePanel
                key={`coverage-${projectEpoch}`}
                project={project}
                projectRevision={simRevision}
                onLayer={setCoverageLayer}
                onValidate={checkEditorFields}
                disabled={loading}
                autoCalculateOnReady={exampleId === DEMO_EXAMPLE_ID}
                liveRecalculate={liveMode}
                activeScenario={activeScenarioAssumptions}
                smoothMap={smoothMap}
                onSmoothMapChange={setSmoothMap}
              />
            }
            scenariosContent={
              <ScenarioPanel
                key={`scenarios-${projectEpoch}`}
                project={project}
                revision={simRevision}
                disabled={loading}
                onValidate={checkEditorFields}
                onInspect={id => {
                  selectWall(id);
                  window.requestAnimationFrame(() => document.querySelector<HTMLInputElement>('.properties-panel input')?.focus());
                }}
              />
            }
            placementContent={
              <PlacementSearch
                key={`placement-${projectEpoch}`}
                project={project}
                revision={simRevision}
                disabled={loading}
                onValidate={checkEditorFields}
                onPinsChange={setPlacementPins}
                hoveredPinId={hoveredPinId}
                onHoverPin={setHoveredPinId}
                selectedPinId={selectedPinId}
                onApply={(deviceId, position) => {
                  change(draft => {
                    const ap = draft.devices.find(item => item.id === deviceId);
                    if (ap) ap.position = { ...position };
                  });
                  selectDevice(deviceId);
                  setView('2d');
                  setNotice(liveModeRef.current
                    ? 'Posición del AP aplicada. Recalculando enlaces…'
                    : 'Posición del AP aplicada. Ejecuta una nueva estimación.');
                }}
              />
            }
            comparisonContent={
              <PositionComparison
                project={project}
                result={result}
                base={comparisonBase}
                disabled={busy || loading}
                onValidate={checkEditorFields}
                onCapture={captureBase}
                onClear={() => {
                  setComparisonBase(null);
                  setNotice('Comparación retirada; el proyecto actual se conserva.');
                  focusProject();
                }}
                onRestore={restoreBasePositions}
              />
            }
            reportContent={
              <ReportPanel
                key={`report-${projectEpoch}-${coverageLayer?.result.request_hash ?? ''}`}
                project={project}
                map={coverageLayer?.result ?? null}
                revision={simRevision}
                disabled={loading}
                onValidate={checkEditorFields}
                onDownload={downloadText}
              />
            }
          />
        )}

        {!!project?.migration_notes.length && (
          <details className="migration panel">
            <summary>Notas del proyecto · {project.migration_notes.length}</summary>
            <ul>{project.migration_notes.map(note => <li key={note}>{note}</li>)}</ul>
          </details>
        )}

        <footer className="app-footer">
          <span>Smart Environment · Studio</span>
          <span>Una estimación orienta el diseño; no es una recomendación de compra. Las mediciones permiten validarlo.</span>
        </footer>
      </main>
    </div>
  );
}
