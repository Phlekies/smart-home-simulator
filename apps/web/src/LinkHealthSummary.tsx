import { useMemo, useState } from 'react';
import './diagnostics-viz.css';
import LinkDiagnostics from './LinkDiagnostics';
import {
  coverageClassMeta,
  formatSignedDb,
  MARGIN_BAR_MAX_DB,
  MARGIN_BAR_MIN_DB,
  marginBarMetrics,
  summarizeInstallation,
} from './editor/diagnosticsViz';
import type { CoverageClassValue, LinkHealthItem } from './editor/diagnosticsViz';
import type { Project } from './generated/project';
import type { SimulationResult } from './generated/simulation-result';

export type LinkHealthSummaryProps = {
  project: Project;
  result: SimulationResult;
  selectedLinkId?: string | null;
  onSelectLink?: (id: string | null) => void;
  onHoverLink?: (id: string | null) => void;
  onSelectWall: (id: string) => void;
  onSelectDevice?: (id: string) => void;
};

type QuickFilter = 'all' | 'problems' | 'favourable' | CoverageClassValue;

function DirectionBar({
  label,
  sublabel,
  marginDb,
  reserveDb,
}: {
  label: string;
  sublabel: string;
  marginDb: number | null;
  reserveDb: number;
}) {
  const m = marginBarMetrics(marginDb, reserveDb);
  return (
    <div className="dv-bar-row">
      <div className="dv-bar-label" title={`${label} (${sublabel})`}>
        {label} <small>{sublabel}</small>
      </div>
      <div
        className="dv-bar-track"
        role="img"
        aria-label={`${label}: ${m.formatted} sobre sensibilidad`}
      >
        <div className="dv-bar-zone-neg" style={{ width: `${m.zeroPct}%` }} />
        <div
          className="dv-bar-zone-marginal"
          style={{ left: `${m.zeroPct}%`, width: `${Math.max(0, m.reservePct - m.zeroPct)}%` }}
        />
        <div className="dv-bar-zone-fav" style={{ left: `${m.reservePct}%` }} />

        {m.fillWidthPct !== null && (
          <div
            className={`dv-bar-fill zone-${m.zone}`}
            style={{ width: `${Math.max(1.5, m.fillWidthPct)}%` }}
          />
        )}

        <span
          className="dv-bar-marker zero-line"
          style={{ left: `${m.zeroPct}%` }}
          title="0 dB · Umbral mínimo de sensibilidad"
        />
        <span
          className="dv-bar-marker reserve-line"
          style={{ left: `${m.reservePct}%` }}
          title={`+${m.reserveDb} dB · Reserva provisional de diseño`}
        />

        {m.valuePct !== null && (
          <span
            className={`dv-bar-dot zone-${m.zone}`}
            style={{ left: `${m.valuePct}%` }}
          />
        )}
      </div>
      <div className={`dv-bar-value zone-${m.zone}`}>
        {m.formatted}
      </div>
    </div>
  );
}

export default function LinkHealthSummary({
  project,
  result,
  selectedLinkId,
  onSelectLink,
  onHoverLink,
  onSelectWall,
  onSelectDevice,
}: LinkHealthSummaryProps) {
  const [filter, setFilter] = useState<QuickFilter>('all');
  const [internalSelected, setInternalSelected] = useState<string | null>(null);

  const activeSelectedId = selectedLinkId !== undefined ? selectedLinkId : internalSelected;
  const summary = useMemo(() => summarizeInstallation(project, result), [project, result]);
  const { counts, reserveDb, items } = summary;
  const scaleRef = useMemo(() => marginBarMetrics(0, reserveDb), [reserveDb]);

  const problemCount = counts.insufficient + counts.marginal + counts.noData;

  const visibleItems = useMemo(() => {
    if (filter === 'all') return items;
    if (filter === 'problems') return items.filter(item => item.coverageClass !== 'favourable');
    return items.filter(item => item.coverageClass === filter);
  }, [items, filter]);

  function toggleLink(linkId: string) {
    const next = activeSelectedId === linkId ? null : linkId;
    if (selectedLinkId === undefined) setInternalSelected(next);
    onSelectLink?.(next);
  }

  function toggleKpi(cls: CoverageClassValue) {
    setFilter(prev => (prev === cls ? 'all' : cls));
  }

  const kpiCards: Array<{
    cls: CoverageClassValue;
    title: string;
    count: number;
    sub: string;
  }> = [
    {
      cls: 'favourable',
      title: 'Favorables',
      count: counts.favourable,
      sub: `≥ +${reserveDb} dB`,
    },
    {
      cls: 'marginal',
      title: 'Marginales',
      count: counts.marginal,
      sub: `0 a +${reserveDb} dB / hipótesis`,
    },
    {
      cls: 'insufficient',
      title: 'Insuficientes',
      count: counts.insufficient,
      sub: '< 0 dB en algún sentido',
    },
    {
      cls: 'no-data',
      title: 'Sin datos',
      count: counts.noData,
      sub: 'Faltan datos o verificación',
    },
  ];

  const policy = result.classification;

  return (
    <div className="link-health-summary" aria-label="Resumen de salud de los enlaces">
      {/* KPI Header */}
      <div className="lhs-kpi-grid" role="group" aria-label="Resumen por clase de cobertura">
        {kpiCards.map(card => {
          const meta = coverageClassMeta(card.cls);
          const isActive = filter === card.cls;
          return (
            <button
              key={card.cls}
              type="button"
              className={`lhs-kpi-card kpi-${card.cls} ${isActive ? 'is-active' : ''}`}
              aria-pressed={isActive}
              onClick={() => toggleKpi(card.cls)}
              title={`${meta.label}: ${meta.description}`}
            >
              <span className="lhs-kpi-top">
                <span>{card.title}</span>
                <span aria-hidden="true">{meta.icon}</span>
              </span>
              <strong className="lhs-kpi-count">{card.count}</strong>
              <span className="lhs-kpi-sub">{card.sub}</span>
            </button>
          );
        })}
      </div>

      {/* Quick filter pills */}
      <div className="lhs-toolbar">
        <div className="lhs-filters" role="group" aria-label="Filtro rápido de enlaces">
          <button
            type="button"
            className="lhs-filter-pill"
            aria-pressed={filter === 'all'}
            onClick={() => setFilter('all')}
          >
            Todos ({counts.total})
          </button>
          <button
            type="button"
            className="lhs-filter-pill"
            aria-pressed={filter === 'problems'}
            onClick={() => setFilter('problems')}
          >
            Problemas y dudas ({problemCount})
          </button>
          <button
            type="button"
            className="lhs-filter-pill"
            aria-pressed={filter === 'favourable'}
            onClick={() => setFilter('favourable')}
          >
            Favorables ({counts.favourable})
          </button>
        </div>
        <span className="helper">
          Ordenados por criticidad · haz clic en un enlace para ver la cascada del presupuesto
        </span>
      </div>

      {/* Classification policy banner */}
      {policy && (
        <aside className="lhs-policy-banner" aria-label="Política de clasificación de cobertura">
          <div className="lhs-policy-header">
            <span className="lhs-policy-tag">
              Reserva provisional: +{policy.design_reserve_db} dB ·{' '}
              {policy.calibrated ? 'Calibrada' : 'Sin calibrar'}
            </span>
            <span>
              Lectura prudente del estimador directo; <strong>no es una garantía</strong> de conexión real.
            </span>
          </div>
          <details className="lhs-policy-details">
            <summary>Ver regla y criterio de fallo provisional ({policy.id})</summary>
            <p>
              <strong>Regla:</strong> {policy.rule}
            </p>
            <p>
              <strong>Criterio de fallo:</strong> {policy.failure_criterion}
            </p>
          </details>
        </aside>
      )}

      {/* Link cards */}
      {!counts.total ? (
        <p className="helper">Esta instalación todavía no tiene enlaces evaluados.</p>
      ) : !visibleItems.length ? (
        <div className="lhs-policy-banner">
          <span>No hay enlaces en el filtro seleccionado.</span>
          <div>
            <button type="button" className="lhs-expand-btn" onClick={() => setFilter('all')}>
              Mostrar todos ({counts.total})
            </button>
          </div>
        </div>
      ) : (
        <div className="lhs-list">
          {visibleItems.map((item: LinkHealthItem) => {
            const isSelected = activeSelectedId === item.linkId;
            return (
              <article
                key={item.linkId}
                className={`lhs-card ${item.meta.cssClass} ${isSelected ? 'is-selected' : ''}`}
                onMouseEnter={() => onHoverLink?.(item.linkId)}
                onMouseLeave={() => onHoverLink?.(null)}
              >
                <div
                  className="lhs-card-main"
                  onClick={() => toggleLink(item.linkId)}
                >
                  <div className="lhs-card-header">
                    <div className="lhs-endpoints">
                      <div className="lhs-title-row">
                        {onSelectDevice && item.sourceDeviceId ? (
                          <button
                            type="button"
                            className="lhs-device-link"
                            onClick={event => {
                              event.stopPropagation();
                              onSelectDevice(item.sourceDeviceId!);
                            }}
                          >
                            {item.sourceName}
                          </button>
                        ) : (
                          <span>{item.sourceName}</span>
                        )}
                        <span aria-hidden="true">↔</span>
                        {onSelectDevice && item.targetDeviceId ? (
                          <button
                            type="button"
                            className="lhs-device-link"
                            onClick={event => {
                              event.stopPropagation();
                              onSelectDevice(item.targetDeviceId!);
                            }}
                          >
                            {item.targetName}
                          </button>
                        ) : (
                          <span>{item.targetName}</span>
                        )}
                      </div>
                      {item.configured && (
                        <span className="lhs-radio-meta">
                          {item.sourceRadioId} ↔ {item.targetRadioId}
                          {item.crossedWallIds.length > 0
                            ? ` · ${item.crossedWallIds.length} ${item.crossedWallIds.length === 1 ? 'pared cruzada' : 'paredes cruzadas'}`
                            : ' · sin cruces de pared detectados'}
                        </span>
                      )}
                    </div>

                    <div className="lhs-header-badges">
                      {item.limitingMarginDb !== null && (
                        <span className="lhs-margin-chip" title="Menor margen entre ida y vuelta">
                          Limitante {formatSignedDb(item.limitingMarginDb)}
                        </span>
                      )}
                      {item.dependsOnHypotheses && item.worstCaseLimitingMarginDb !== null && (
                        <span
                          className="lhs-margin-chip is-worst"
                          title="Peor caso con puertas desconocidas cerradas y materiales al máximo"
                        >
                          Peor caso {formatSignedDb(item.worstCaseLimitingMarginDb)}
                        </span>
                      )}
                      <span
                        className={`dv-badge ${item.meta.cssClass}`}
                        title={item.meta.description}
                      >
                        <span className="dv-badge-icon" aria-hidden="true">
                          {item.meta.icon}
                        </span>
                        {item.meta.label}
                      </span>
                    </div>
                  </div>

                  <p className="lhs-plain-summary">{item.summary}</p>

                  {/* Comparative Ida vs Vuelta bars */}
                  <div className="dv-dual-bars">
                    <DirectionBar
                      label="Ida"
                      sublabel={`${item.sourceName} → ${item.targetName}`}
                      marginDb={item.forwardMarginDb}
                      reserveDb={reserveDb}
                    />
                    <DirectionBar
                      label="Vuelta"
                      sublabel={`${item.targetName} → ${item.sourceName}`}
                      marginDb={item.reverseMarginDb}
                      reserveDb={reserveDb}
                    />
                    <div className="dv-bar-scale" aria-hidden="true">
                      <span />
                      <div className="dv-bar-scale-track">
                        <span className="dv-bar-scale-mark mark-left">{MARGIN_BAR_MIN_DB} dB</span>
                        <span
                          className="dv-bar-scale-mark mark-zero"
                          style={{ left: `${scaleRef.zeroPct}%` }}
                        >
                          0 dB
                        </span>
                        <span
                          className="dv-bar-scale-mark mark-reserve"
                          style={{ left: `${scaleRef.reservePct}%` }}
                        >
                          +{reserveDb} dB
                        </span>
                        <span className="dv-bar-scale-mark mark-right">+{MARGIN_BAR_MAX_DB} dB</span>
                      </div>
                      <span />
                    </div>
                  </div>

                  <div className="lhs-card-footer">
                    <span>
                      {item.asymmetryDb !== null && item.asymmetryDb >= 6
                        ? `Asimetría ida/vuelta: ${item.asymmetryDb.toFixed(1)} dB`
                        : 'Sentidos equilibrados'}
                    </span>
                    <button
                      type="button"
                      className="lhs-expand-btn"
                      aria-expanded={isSelected}
                      onClick={event => {
                        event.stopPropagation();
                        toggleLink(item.linkId);
                      }}
                    >
                      {isSelected ? 'Ocultar detalle y cascada ▲' : 'Ver cascada y diagnóstico ▼'}
                    </button>
                  </div>
                </div>

                {isSelected && (
                  <div className="lhs-card-expanded">
                    {item.configured ? (
                      <LinkDiagnostics
                        project={project}
                        configured={item.configured}
                        result={item.result}
                        onSelectWall={onSelectWall}
                      />
                    ) : (
                      <p className="helper">
                        No se encuentra la configuración de este enlace. Vuelve a ejecutar la estimación.
                      </p>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
