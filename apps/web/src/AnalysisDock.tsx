import { useRef } from 'react';
import type { KeyboardEvent, ReactNode } from 'react';
import type { SimulationResult } from './generated/simulation-result';
import type { QuickScenarioId } from './editor/demoProject';

export type AnalysisTabId = 'diagnostics' | 'coverage' | 'scenarios' | 'placement' | 'comparison' | 'report';

type TabDefinition = {
  id: AnalysisTabId;
  label: string;
};

const TABS: readonly TabDefinition[] = [
  { id: 'diagnostics', label: 'Diagnóstico' },
  { id: 'coverage', label: 'Mapa de cobertura' },
  { id: 'scenarios', label: 'Escenarios' },
  { id: 'placement', label: 'Optimizar AP' },
  { id: 'comparison', label: 'Comparar posiciones' },
  { id: 'report', label: 'Informe' },
];

export type AnalysisDockProps = {
  activeTab: AnalysisTabId;
  onTabChange: (tab: AnalysisTabId) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
  result: SimulationResult | null;
  linkCount: number;
  activeScenario: QuickScenarioId;
  updating: boolean;
  hasCoverageLayer: boolean;
  hasComparisonBase: boolean;
  uncertainCount: number;
  diagnosticsContent: ReactNode;
  coverageContent: ReactNode;
  scenariosContent: ReactNode;
  placementContent: ReactNode;
  comparisonContent: ReactNode;
  reportContent: ReactNode;
};

function summarizeDiagnosticsBadge(result: SimulationResult | null, linkCount: number): {
  text: string;
  tone: 'ok' | 'warn' | 'danger' | 'neutral';
  title: string;
} {
  if (!result) {
    return {
      text: String(linkCount),
      tone: 'neutral',
      title: `${linkCount} enlaces configurados`,
    };
  }
  let insufficient = 0;
  let marginal = 0;
  let favourable = 0;
  for (const link of result.links) {
    if (link.coverage_class === 'insufficient' || (!link.coverage_class && (link.status === 'below-threshold' || link.status === 'incompatible'))) {
      insufficient += 1;
    } else if (link.coverage_class === 'marginal') {
      marginal += 1;
    } else if (link.coverage_class === 'favourable' || (!link.coverage_class && link.status === 'above-threshold')) {
      favourable += 1;
    }
  }
  const total = result.links.length;
  if (insufficient > 0) {
    return {
      text: `${insufficient} / ${total}`,
      tone: 'danger',
      title: `${insufficient} enlace${insufficient === 1 ? '' : 's'} insuficiente${insufficient === 1 ? '' : 's'} de ${total}`,
    };
  }
  if (marginal > 0) {
    return {
      text: `${marginal} marg.`,
      tone: 'warn',
      title: `${marginal} enlace${marginal === 1 ? '' : 's'} marginal${marginal === 1 ? '' : 'es'} de ${total}`,
    };
  }
  if (favourable > 0) {
    return {
      text: `${favourable}/${total}`,
      tone: 'ok',
      title: `${favourable} de ${total} enlaces favorables`,
    };
  }
  return {
    text: String(total),
    tone: 'neutral',
    title: `${total} enlaces evaluados`,
  };
}

export default function AnalysisDock({
  activeTab,
  onTabChange,
  collapsed,
  onToggleCollapsed,
  result,
  linkCount,
  activeScenario,
  updating,
  hasCoverageLayer,
  hasComparisonBase,
  uncertainCount,
  diagnosticsContent,
  coverageContent,
  scenariosContent,
  placementContent,
  comparisonContent,
  reportContent,
}: AnalysisDockProps) {
  const tabRefs = useRef<Partial<Record<AnalysisTabId, HTMLButtonElement | null>>>({});
  const diagBadge = summarizeDiagnosticsBadge(result, linkCount);

  function selectTab(tab: AnalysisTabId) {
    onTabChange(tab);
    if (collapsed) onToggleCollapsed();
  }

  function handleTabKeyDown(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let nextIndex: number | null = null;
    if (event.key === 'ArrowRight') nextIndex = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') nextIndex = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') nextIndex = 0;
    else if (event.key === 'End') nextIndex = TABS.length - 1;
    if (nextIndex === null) return;
    event.preventDefault();
    const nextTab = TABS[nextIndex].id;
    selectTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  }

  const panels: Record<AnalysisTabId, ReactNode> = {
    diagnostics: diagnosticsContent,
    coverage: coverageContent,
    scenarios: scenariosContent,
    placement: placementContent,
    comparison: comparisonContent,
    report: reportContent,
  };

  const scenarioLabel = activeScenario === 'best' ? 'Mejor caso' : activeScenario === 'worst' ? 'Peor caso' : null;

  return (
    <section className={`analysis-dock panel ${collapsed ? 'is-collapsed' : ''}`} aria-label="Panel de análisis">
      <div className="dock-bar">
        <div className="dock-tabs" role="tablist" aria-label="Herramientas de análisis">
          {TABS.map((tab, index) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={element => { tabRefs.current[tab.id] = element; }}
                id={`dock-tab-${tab.id}`}
                type="button"
                role="tab"
                className={`dock-tab ${isSelected ? 'is-selected' : ''}`}
                aria-selected={isSelected}
                aria-controls={`dock-panel-${tab.id}`}
                tabIndex={isSelected ? 0 : -1}
                onClick={() => selectTab(tab.id)}
                onKeyDown={event => handleTabKeyDown(event, index)}
              >
                <span>{tab.label}</span>
                {tab.id === 'diagnostics' && (
                  <span className={`dock-badge tone-${diagBadge.tone}`} title={diagBadge.title}>
                    {diagBadge.text}
                  </span>
                )}
                {tab.id === 'coverage' && hasCoverageLayer && (
                  <span className="dock-dot tone-ok" title="Mapa de cobertura activo en el plano" aria-label="Mapa activo" />
                )}
                {tab.id === 'scenarios' && uncertainCount > 0 && (
                  <span className="dock-badge tone-neutral" title={`${uncertainCount} hipótesis inciertas declaradas`}>
                    {uncertainCount}
                  </span>
                )}
                {tab.id === 'comparison' && hasComparisonBase && (
                  <span className="dock-dot tone-accent" title="Base de comparación fijada" aria-label="Base fijada" />
                )}
              </button>
            );
          })}
        </div>

        <div className="dock-bar-meta">
          {scenarioLabel && (
            <span className={`dock-scenario-pill scenario-${activeScenario}`}>
              Escenario: {scenarioLabel}
            </span>
          )}
          {updating && <span className="dock-updating-pill">Actualizando…</span>}
          <button
            type="button"
            className="dock-collapse-btn"
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
            title={collapsed ? 'Expandir panel de análisis' : 'Contraer panel de análisis'}
          >
            {collapsed ? '▴ Expandir' : '▾ Contraer'}
          </button>
        </div>
      </div>

      <div className="dock-body" hidden={collapsed}>
        {TABS.map(tab => (
          <div
            key={tab.id}
            id={`dock-panel-${tab.id}`}
            role="tabpanel"
            aria-labelledby={`dock-tab-${tab.id}`}
            className="dock-tabpanel"
            hidden={activeTab !== tab.id}
          >
            {panels[tab.id]}
          </div>
        ))}
      </div>
    </section>
  );
}
