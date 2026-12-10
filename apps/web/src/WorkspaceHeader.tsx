import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { Project } from './generated/project';
import type { SimulationResult } from './generated/simulation-result';
import type { QuickScenarioId } from './editor/demoProject';

export type EngineInfo = {
  id: string;
  name: string;
  available: boolean;
  description: string;
};

type RecoverySummary = {
  savedAt?: string;
  unsaved: boolean;
  error: string;
  onRetry: () => void;
};

export type WorkspaceHeaderProps = {
  project: Project | null;
  projectNameRef: RefObject<HTMLInputElement | null>;
  loading: boolean;
  busy: boolean;
  updating: boolean;
  liveMode: boolean;
  onToggleLiveMode: () => void;
  activeScenario: QuickScenarioId;
  onScenarioChange: (scenario: QuickScenarioId) => void;
  onRenameProject: (name: string) => void;
  onNewProject: () => void;
  onOpenProject: () => void;
  onSaveProject: () => void;
  onRunSimulation: () => void;
  result: SimulationResult | null;
  engines: EngineInfo[];
  recovery: RecoverySummary;
};

const SCENARIO_OPTIONS: readonly { id: QuickScenarioId; label: string; title: string }[] = [
  { id: 'nominal', label: 'Nominal', title: 'Puertas desconocidas cerradas y pérdidas nominales' },
  { id: 'best', label: 'Mejor caso', title: 'Puertas desconocidas abiertas y pérdidas mínimas declaradas' },
  { id: 'worst', label: 'Peor caso', title: 'Puertas desconocidas cerradas y pérdidas máximas declaradas' },
];

export default function WorkspaceHeader({
  project,
  projectNameRef,
  loading,
  busy,
  updating,
  liveMode,
  onToggleLiveMode,
  activeScenario,
  onScenarioChange,
  onRenameProject,
  onNewProject,
  onOpenProject,
  onSaveProject,
  onRunSimulation,
  result,
  engines,
  recovery,
}: WorkspaceHeaderProps) {
  const [infoOpen, setInfoOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (infoOpen && !dialog.open) {
      dialog.showModal();
    } else if (!infoOpen && dialog.open) {
      dialog.close();
    }
  }, [infoOpen]);

  const modelVersion = result?.engine_version ?? '0.2.0';
  const calibrated = result?.classification?.calibrated ?? false;
  const hasLinks = (project?.links.length ?? 0) > 0;
  const pendingEngines = engines.filter(engine => !engine.available);

  return (
    <>
      <header className="studio-header">
        <div className="header-left">
          <a className="brand" href="#workspace" aria-label="Smart Environment · Inicio del espacio de trabajo">
            <span className="brand-mark" aria-hidden="true">S<span>∿</span></span>
            <span className="brand-name">Smart Environment</span>
          </a>

          <span className="header-divider" aria-hidden="true" />

          <div className="header-project-field">
            <input
              ref={projectNameRef}
              className="project-name"
              aria-label="Nombre del proyecto"
              placeholder="Nombre del proyecto"
              value={project?.name ?? ''}
              disabled={!project || loading}
              maxLength={160}
              aria-invalid={project?.name === '' || undefined}
              aria-describedby={project?.name === '' ? 'project-name-error' : undefined}
              onChange={event => onRenameProject(event.target.value)}
            />
          </div>

          <div className="header-file-actions" role="group" aria-label="Acciones de archivo">
            <button type="button" className="header-btn" disabled={loading} onClick={onNewProject} title="Crear proyecto nuevo">
              Nuevo
            </button>
            <button type="button" className="header-btn" disabled={loading} onClick={onOpenProject} title="Abrir archivo .shsim.json">
              Abrir
            </button>
            <button type="button" className="header-btn" disabled={!project || loading} onClick={onSaveProject} title="Validar y guardar como JSON">
              Guardar
            </button>
          </div>
        </div>

        <div className="header-right">
          <div className="scenario-switch" role="group" aria-label="Escenario rápido de cálculo">
            {SCENARIO_OPTIONS.map(option => (
              <button
                key={option.id}
                type="button"
                className={`scenario-btn scenario-${option.id}`}
                aria-pressed={activeScenario === option.id}
                disabled={!project || loading || !hasLinks}
                title={option.title}
                onClick={() => onScenarioChange(option.id)}
              >
                {option.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`live-toggle ${liveMode ? 'is-active' : ''} ${updating ? 'is-updating' : ''}`}
            role="switch"
            aria-checked={liveMode}
            onClick={onToggleLiveMode}
            title={liveMode ? 'Recálculo automático activado al editar' : 'Activar recálculo automático al editar'}
          >
            <span className="live-dot" aria-hidden="true" />
            <span>{updating ? 'Actualizando…' : 'En vivo'}</span>
          </button>

          <button
            type="button"
            className="primary header-run-btn"
            disabled={!project || busy || loading || !hasLinks}
            onClick={onRunSimulation}
          >
            {busy ? 'Calculando…' : '▷ Ejecutar estimación'}
          </button>

          <button
            type="button"
            className={`model-pill ${recovery.error ? 'has-warning' : ''}`}
            onClick={() => setInfoOpen(true)}
            aria-haspopup="dialog"
            title="Información del modelo, limitaciones, motores futuros y copia local"
          >
            <span>Modelo {modelVersion} · {calibrated ? 'Calibrado' : 'Sin calibrar'}</span>
            <span className="info-icon" aria-hidden="true">ⓘ</span>
          </button>
        </div>
      </header>

      <dialog
        ref={dialogRef}
        className="model-info-dialog"
        aria-labelledby="model-info-title"
        onClose={() => setInfoOpen(false)}
        onClick={event => {
          if (event.target === dialogRef.current) setInfoOpen(false);
        }}
      >
        <div className="model-dialog-surface">
          <div className="model-dialog-header">
            <div>
              <span className="eyebrow">MOTOR DE ESTIMACIÓN Y TRANSPARENCIA</span>
              <h2 id="model-info-title">Modelo {modelVersion} · {calibrated ? 'Calibrado' : 'Sin calibrar'}</h2>
            </div>
            <button type="button" className="icon-close-btn" onClick={() => setInfoOpen(false)} aria-label="Cerrar información del modelo">
              ✕
            </button>
          </div>

          <div className="model-dialog-body">
            <section className="model-dialog-section">
              <h3>Alcance del estimador activo</h3>
              <p>
                {result?.scope ?? 'Estimador rápido de trayecto directo con pérdidas por distancia y obstáculos en una sola planta. Sin calibración experimental.'}
              </p>
              {result?.classification && (
                <div className="model-policy-box">
                  <strong>Política de clasificación ({result.classification.id})</strong>
                  <p>
                    Reserva de diseño provisional: <strong>{result.classification.design_reserve_db} dB</strong> ({result.classification.calibrated ? 'calibrada' : 'sin calibrar'}).
                    {' '}{result.classification.rule}
                  </p>
                </div>
              )}
              {result?.limitations?.length ? (
                <ul className="model-limitations-list">
                  {result.limitations.map(item => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : (
                <ul className="model-limitations-list">
                  <li>Sin calibración experimental: orienta el diseño, no garantiza conexión ni velocidad real.</li>
                  <li>Trayecto directo en una planta: no calcula difracción, reflexiones multicamino ni tráfico de red.</li>
                </ul>
              )}
            </section>

            <section className="model-dialog-section">
              <h3>Motores de simulación</h3>
              <div className="engine-status-list">
                <div className="engine-status-row is-ready">
                  <div>
                    <strong>Estimación rápida (trayecto directo)</strong>
                    <small>Presupuesto de enlace en ambos sentidos, mapas 2D y escenarios de hipótesis.</small>
                  </div>
                  <span className="status-chip ok">Disponible</span>
                </div>
                {pendingEngines.length > 0 ? pendingEngines.map(engine => (
                  <div className="engine-status-row" key={engine.id}>
                    <div>
                      <strong>{engine.name}</strong>
                      <small>{engine.description}</small>
                    </div>
                    <span className="status-chip muted">Pendiente</span>
                  </div>
                )) : (
                  <>
                    <div className="engine-status-row">
                      <div>
                        <strong>Sionna RT</strong>
                        <small>Trazado de rayos físico y propagación multicamino (integración futura).</small>
                      </div>
                      <span className="status-chip muted">Pendiente</span>
                    </div>
                    <div className="engine-status-row">
                      <div>
                        <strong>ns-3</strong>
                        <small>Simulación de tráfico, colisiones y latencia a nivel de red (integración futura).</small>
                      </div>
                      <span className="status-chip muted">Pendiente</span>
                    </div>
                  </>
                )}
              </div>
            </section>

            <section className="model-dialog-section model-local-section">
              <div className="local-badge-row">
                <span className="local-dot" aria-hidden="true" />
                <strong>Proyecto local · Datos en tu equipo</strong>
              </div>
              <p className="helper">
                {recovery.error ? (
                  <>
                    {recovery.error}{' '}
                    <button type="button" className="inline-retry-btn" onClick={recovery.onRetry}>
                      Reintentar copia local
                    </button>
                  </>
                ) : recovery.unsaved ? (
                  'Actualizando copia local en este navegador…'
                ) : recovery.savedAt ? (
                  <>
                    Copia local actualizada a las <time dateTime={recovery.savedAt}>{new Date(recovery.savedAt).toLocaleTimeString()}</time>. Guarda un archivo JSON para conservarlo fuera del navegador.
                  </>
                ) : (
                  'Recuperación local activa: se guardará una copia automática de cada proyecto válido.'
                )}
              </p>
            </section>
          </div>
        </div>
      </dialog>
    </>
  );
}
