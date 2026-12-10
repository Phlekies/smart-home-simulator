import './diagnostics-viz.css';
import { api } from './api';
import {
  analyzeScenarioLink,
  coverageClassMeta,
  DEFAULT_RESERVE_DB,
  formatSignedDb,
  MARGIN_BAR_MAX_DB,
  MARGIN_BAR_MIN_DB,
  marginBarMetrics,
  outcomeLimitingMargin,
} from './editor/diagnosticsViz';
import type { Project } from './generated/project';
import type { ScenarioResult } from './generated/scenario-result';
import { marginSignNames, scenarioNames, validateScenarios } from './editor/scenarios';
import type { ScenarioRequest } from './editor/scenarios';
import { useAnalysis } from './useAnalysis';

const value = (number: number | null | undefined) => (number == null ? 'Sin datos' : number.toFixed(2));
const range = (values: number[] | null) => (values ? `${value(values[0])} a ${value(values[1])} dBm` : 'Sin datos');

export default function ScenarioPanel({
  project,
  revision,
  disabled,
  onValidate,
  onInspect,
}: {
  project: Project;
  revision: number;
  disabled: boolean;
  onValidate: () => boolean;
  onInspect: (wallId: string) => void;
}) {
  const analysis = useAnalysis<ScenarioResult>(revision);
  const result = analysis.result;
  const unknownDoors = project.building.walls.filter(wall => wall.door === 'unknown');
  const materials = project.building.materials.filter(material => material.uncertainty);
  const wallName = (id: string) => `Pared ${project.building.walls.findIndex(wall => wall.id === id) + 1}`;
  const reserveDb = result?.classification?.design_reserve_db ?? DEFAULT_RESERVE_DB;

  function run() {
    if (disabled || !onValidate()) return;
    const request: ScenarioRequest = { project, scenarios: [], engine: 'quick-estimate' };
    analysis.run(
      request,
      (input, signal) => api<ScenarioResult>('/scenario-simulations', input, signal),
      validateScenarios,
    );
  }

  const linkAnalyses = result ? result.links.map(link => ({ link, info: analyzeScenarioLink(link) })) : [];
  const sensitiveCount = linkAnalyses.filter(entry => entry.info.sensitiveToHypotheses).length;

  return (
    <section
      className="panel results-panel analysis-panel"
      aria-labelledby="scenarios-title"
      aria-busy={analysis.pending}
    >
      <span className="eyebrow">RIESGO E HIPÓTESIS · TRAYECTO DIRECTO</span>
      <h2 id="scenarios-title">Compara puertas y materiales inciertos.</h2>
      <p className="helper">
        {unknownDoors.length} puertas de estado desconocido · {materials.length} materiales con rango. Nominal:
        desconocidas cerradas y pérdidas nominales. Mejor: desconocidas abiertas y pérdidas mínimas. Peor: desconocidas
        cerradas y pérdidas máximas. Las puertas declaradas abiertas/cerradas permanecen fijas.
      </p>
      {!unknownDoors.length && !materials.length && (
        <p className="helper">
          No hay hipótesis inciertas declaradas. Los tres escenarios pueden coincidir. Edita una pared y su material
          para indicar lo desconocido.
        </p>
      )}
      <div className="analysis-actions">
        <button
          type="button"
          className="primary"
          onClick={run}
          disabled={disabled || analysis.pending || !project.links.length}
        >
          Comparar escenarios
        </button>
        {analysis.pending && (
          <button type="button" onClick={analysis.clear}>
            Descartar respuesta de escenarios
          </button>
        )}
      </div>
      {analysis.error && (
        <p role="alert" className="message error">
          {analysis.error}
        </p>
      )}
      <p role="status">
        {analysis.pending
          ? 'Evaluando hipótesis…'
          : result
            ? 'Escenarios disponibles para esta instalación.'
            : 'Sin escenarios vigentes.'}
      </p>

      {result && (
        <>
          <div className="result-meta">
            <span>
              {result.links.length} enlaces · {result.elapsed_ms.toFixed(1)} ms
            </span>
            <span title={result.input_hash}>Instalación {result.input_hash.slice(0, 10)}</span>
          </div>

          {result.classification && (
            <aside className="lhs-policy-banner" aria-label="Política de clasificación en escenarios">
              <div className="lhs-policy-header">
                <span className="lhs-policy-tag">
                  Reserva provisional: +{result.classification.design_reserve_db} dB ·{' '}
                  {result.classification.calibrated ? 'Calibrada' : 'Sin calibrar'}
                </span>
                <span>
                  Un enlace solo es <strong>Favorable</strong> si conserva la reserva tanto en nominal como en el peor
                  caso declarado.
                </span>
              </div>
            </aside>
          )}

          <div className="sp-summary-strip">
            <span className="sp-summary-pill">
              Escenarios evaluados: {result.scenarios.map(s => scenarioNames[s.id] ?? s.name).join(' · ')}
            </span>
            <span className={`sp-summary-pill ${sensitiveCount > 0 ? 'is-alert' : ''}`}>
              {sensitiveCount > 0
                ? `▲ ${sensitiveCount} ${sensitiveCount === 1 ? 'enlace cambia' : 'enlaces cambian'} de clase o signo según hipótesis`
                : '✓ Ningún enlace cambia de clase ni de signo entre escenarios'}
            </span>
          </div>

          <details className="limitations">
            <summary>Hipótesis de cada escenario</summary>
            <ul>
              {result.scenarios.map(scenario => (
                <li key={scenario.id}>
                  <strong>{scenarioNames[scenario.id] ?? scenario.name}</strong>: {scenario.name}
                  <ul>
                    {Object.entries(scenario.doors).map(([id, state]) => (
                      <li key={id}>
                        {wallName(id)}: {state === 'open' ? 'abierta' : 'cerrada'}
                      </li>
                    ))}
                    {Object.entries(scenario.materials).map(([id, bound]) => (
                      <li key={id}>
                        {project.building.materials.find(material => material.id === id)?.name}:{' '}
                        {bound === 'low'
                          ? 'pérdida mínima'
                          : bound === 'high'
                            ? 'pérdida máxima'
                            : 'pérdida nominal'}
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          </details>

          <div className="scenario-links">
            {linkAnalyses.map(({ link, info }) => {
              const configured = project.links.find(item => item.id === link.id)!;
              const source = project.devices.find(device => device.id === configured.source_device_id)!;
              const target = project.devices.find(device => device.id === configured.target_device_id)!;
              const overallMeta = coverageClassMeta(info.overallClass);

              const minM = marginBarMetrics(info.minLimitingMarginDb, reserveDb);
              const maxM = marginBarMetrics(info.maxLimitingMarginDb, reserveDb);
              const nominalM = marginBarMetrics(info.nominalLimitingMarginDb, reserveDb);
              const bestM = marginBarMetrics(info.bestLimitingMarginDb, reserveDb);
              const worstM = marginBarMetrics(info.worstLimitingMarginDb, reserveDb);

              return (
                <article
                  className={`scenario-link ${info.sensitiveToHypotheses ? 'is-sensitive' : ''}`}
                  key={link.id}
                >
                  <div className="sp-link-header">
                    <h3>
                      {source.name} ({configured.source_radio_id}) ↔ {target.name} ({configured.target_radio_id})
                    </h3>
                    <div className="sp-header-badges">
                      {info.sensitiveToHypotheses && (
                        <span className="sp-change-pill">
                          ▲{' '}
                          {info.signChangesAcrossScenarios && info.classChangesAcrossScenarios
                            ? 'Cambia de clase y signo'
                            : info.signChangesAcrossScenarios
                              ? 'Cambia de signo (cruza 0 dB)'
                              : 'Cambia de clase entre escenarios'}
                        </span>
                      )}
                      <span
                        className={`dv-badge ${overallMeta.cssClass}`}
                        title={overallMeta.description}
                      >
                        <span className="dv-badge-icon" aria-hidden="true">
                          {overallMeta.icon}
                        </span>
                        Global: {overallMeta.label}
                      </span>
                    </div>
                  </div>

                  {/* Per-scenario badges */}
                  {link.outcomes.length > 0 && (
                    <div className="sp-outcome-pills">
                      {link.outcomes.map(outcome => {
                        const outMeta = coverageClassMeta(outcome.coverage_class);
                        const lim = outcomeLimitingMargin(outcome);
                        return (
                          <div key={outcome.scenario_id} className="sp-outcome-card">
                            <div className="sp-outcome-card-top">
                              <span>{scenarioNames[outcome.scenario_id] ?? outcome.scenario_id}</span>
                              <span className={`dv-badge ${outMeta.cssClass}`} title={outMeta.description}>
                                <span className="dv-badge-icon" aria-hidden="true">
                                  {outMeta.icon}
                                </span>
                                {outMeta.label}
                              </span>
                            </div>
                            <span className="sp-outcome-margin">
                              Margen limitante: <strong>{formatSignedDb(lim, 1)}</strong>
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Visual margin range bar */}
                  {minM.valuePct !== null && maxM.valuePct !== null && (
                    <div className="sp-range-bar-box">
                      <div className="sp-range-bar-title">
                        <span>Rango del margen limitante entre escenarios</span>
                        <span>
                          Peor {formatSignedDb(info.worstLimitingMarginDb ?? info.minLimitingMarginDb, 1)} → Mejor{' '}
                          {formatSignedDb(info.bestLimitingMarginDb ?? info.maxLimitingMarginDb, 1)}
                        </span>
                      </div>
                      <div
                        className="dv-bar-track"
                        role="img"
                        aria-label={`Rango de margen limitante desde ${formatSignedDb(info.minLimitingMarginDb, 1)} hasta ${formatSignedDb(info.maxLimitingMarginDb, 1)}`}
                      >
                        <div className="dv-bar-zone-neg" style={{ width: `${minM.zeroPct}%` }} />
                        <div
                          className="dv-bar-zone-marginal"
                          style={{
                            left: `${minM.zeroPct}%`,
                            width: `${Math.max(0, minM.reservePct - minM.zeroPct)}%`,
                          }}
                        />
                        <div className="dv-bar-zone-fav" style={{ left: `${minM.reservePct}%` }} />

                        <div
                          className={`sp-range-span ${info.sensitiveToHypotheses ? '' : 'is-consistent'}`}
                          style={{
                            left: `${minM.valuePct}%`,
                            width: `${Math.max(1.5, maxM.valuePct - minM.valuePct)}%`,
                          }}
                        />

                        <span
                          className="dv-bar-marker zero-line"
                          style={{ left: `${minM.zeroPct}%` }}
                          title="0 dB · Umbral mínimo"
                        />
                        <span
                          className="dv-bar-marker reserve-line"
                          style={{ left: `${minM.reservePct}%` }}
                          title={`+${reserveDb} dB · Reserva provisional`}
                        />

                        {worstM.valuePct !== null && (
                          <span
                            className="sp-range-point pt-worst"
                            style={{ left: `${worstM.valuePct}%` }}
                            title={`Peor caso: ${worstM.formatted}`}
                          />
                        )}
                        {nominalM.valuePct !== null && (
                          <span
                            className="sp-range-point pt-nominal"
                            style={{ left: `${nominalM.valuePct}%` }}
                            title={`Nominal: ${nominalM.formatted}`}
                          />
                        )}
                        {bestM.valuePct !== null && (
                          <span
                            className="sp-range-point pt-best"
                            style={{ left: `${bestM.valuePct}%` }}
                            title={`Mejor caso: ${bestM.formatted}`}
                          />
                        )}
                      </div>
                      <div className="dv-bar-scale-track" aria-hidden="true" style={{ marginTop: 4 }}>
                        <span className="dv-bar-scale-mark mark-left">{MARGIN_BAR_MIN_DB} dB</span>
                        <span
                          className="dv-bar-scale-mark mark-zero"
                          style={{ left: `${minM.zeroPct}%` }}
                        >
                          0 dB
                        </span>
                        <span
                          className="dv-bar-scale-mark mark-reserve"
                          style={{ left: `${minM.reservePct}%` }}
                        >
                          +{reserveDb} dB
                        </span>
                        <span className="dv-bar-scale-mark mark-right">+{MARGIN_BAR_MAX_DB} dB</span>
                      </div>
                    </div>
                  )}

                  <p>
                    Ida: {range(link.forward_range_dbm)} · Vuelta: {range(link.reverse_range_dbm)}. Radio:{' '}
                    {link.compatibility === 'unverified'
                      ? 'sin verificar'
                      : link.compatibility === 'incompatible'
                        ? 'incompatible'
                        : 'compatible bajo los parámetros declarados'}
                    .
                  </p>
                  <p className="scenario-sign">
                    {marginSignNames[link.margin_sign]} No es una clasificación de fiabilidad calibrada.
                  </p>

                  <div className="table-scroll">
                    <table>
                      <caption>
                        Ida {source.name}→{target.name}; vuelta {target.name}→{source.name}
                      </caption>
                      <thead>
                        <tr>
                          <th>Escenario</th>
                          <th>Clase</th>
                          <th>Señal ida / vuelta · dBm</th>
                          <th>Margen ida / vuelta · dB</th>
                        </tr>
                      </thead>
                      <tbody>
                        {link.outcomes.map(outcome => {
                          const outMeta = coverageClassMeta(outcome.coverage_class);
                          return (
                            <tr key={outcome.scenario_id}>
                              <td>{scenarioNames[outcome.scenario_id] ?? outcome.scenario_id}</td>
                              <td>
                                <span className={`dv-badge ${outMeta.cssClass}`} title={outMeta.description}>
                                  <span className="dv-badge-icon" aria-hidden="true">
                                    {outMeta.icon}
                                  </span>
                                  {outMeta.label}
                                </span>
                              </td>
                              <td>
                                {value(outcome.forward?.received_power_dbm)} /{' '}
                                {value(outcome.reverse?.received_power_dbm)}
                              </td>
                              <td>
                                {value(outcome.forward?.margin_db)} / {value(outcome.reverse?.margin_db)}
                              </td>
                            </tr>
                          );
                        })}
                        {!link.outcomes.length && (
                          <tr>
                            <td colSpan={4}>
                              Sin resultados para este enlace; revisa sus radios y los motivos.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  <p className="helper">Hipótesis señaladas por el motor en este trayecto:</p>
                  <ul>
                    {link.hypotheses.map(id => {
                      const wall = project.building.walls.find(item => item.id === id)!;
                      const material = project.building.materials.find(item => item.id === wall.material_id)!;
                      return (
                        <li key={id}>
                          <button type="button" onClick={() => onInspect(id)}>
                            {wallName(id)}
                          </button>{' '}
                          · {wall.door === 'unknown' ? 'puerta desconocida · ' : ''}
                          {material.name}
                          {material.uncertainty ? ` · ${material.uncertainty.source}` : ''}
                        </li>
                      );
                    })}
                    {!link.hypotheses.length && <li>Sin paredes inciertas señaladas en el trayecto directo.</li>}
                  </ul>
                  {link.reasons.length > 0 && (
                    <ul className="helper">
                      {link.reasons.map((reason, index) => (
                        <li key={index}>{reason}</li>
                      ))}
                    </ul>
                  )}
                </article>
              );
            })}
          </div>
          <details className="limitations">
            <summary>Alcance y límites del cálculo</summary>
            <p>{result.scope}</p>
            <ul>
              {result.limitations.map((limit, index) => (
                <li key={index}>{limit}</li>
              ))}
            </ul>
          </details>
        </>
      )}
      <p className="comparison-limit">
        Los rangos son límites de escenarios declarados, sin probabilidad asociada. No hay calibración experimental. No
        se varían orientación, ruido o interferencias; una puerta abierta omite su segmento, sin difracción. Resultados
        de sesión, sin exportación persistente de escenarios.
      </p>
    </section>
  );
}
