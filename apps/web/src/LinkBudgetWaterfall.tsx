import { useMemo, useState } from 'react';
import './diagnostics-viz.css';
import {
  buildBudgetWaterfall,
  formatDbm,
  formatSignedDb,
} from './editor/diagnosticsViz';
import type { BudgetWaterfall, WaterfallStep } from './editor/diagnosticsViz';
import type { Link, Project } from './generated/project';
import type { LinkResult } from './generated/simulation-result';

export type LinkBudgetWaterfallProps = {
  project: Project;
  configured: Link;
  result: LinkResult;
  onSelectWall?: (wallId: string) => void;
  initialDirection?: 'forward' | 'reverse';
};

function defaultDirection(result: LinkResult, preferred?: 'forward' | 'reverse'): 'forward' | 'reverse' {
  if (preferred) return preferred;
  const fwd = result.forward?.margin_db;
  const rev = result.reverse?.margin_db;
  if (result.forward && result.reverse) {
    if (rev != null && (fwd == null || rev < fwd)) return 'reverse';
    return 'forward';
  }
  return result.forward ? 'forward' : 'reverse';
}

function stepFillColor(step: WaterfallStep, waterfall: BudgetWaterfall): string {
  switch (step.kind) {
    case 'tx':
      return '#2563eb';
    case 'gain':
      return '#2ea06b';
    case 'path-loss':
      return '#5c7fa3';
    case 'wall':
      return step.isLargestWall ? '#d94844' : '#d98a1e';
    case 'other-loss':
      return '#7d6ba1';
    case 'received': {
      if (waterfall.marginDb == null) return '#64748b';
      if (waterfall.marginDb < 0) return '#c83e3b';
      if (waterfall.marginDb < 10) return '#c98612';
      return '#1f8a58';
    }
  }
}

function truncateLabel(text: string, maxChars: number): string {
  return text.length <= maxChars ? text : `${text.slice(0, maxChars - 1)}…`;
}

export default function LinkBudgetWaterfall({
  project,
  configured,
  result,
  onSelectWall,
  initialDirection,
}: LinkBudgetWaterfallProps) {
  const [direction, setDirection] = useState<'forward' | 'reverse'>(() =>
    defaultDirection(result, initialDirection),
  );

  const activeDirResult = direction === 'forward' ? result.forward : result.reverse;
  const fallbackDirection: 'forward' | 'reverse' =
    activeDirResult ? direction : result.forward ? 'forward' : 'reverse';
  const effectiveDirResult = fallbackDirection === 'forward' ? result.forward : result.reverse;

  const waterfall = useMemo(() => {
    if (!effectiveDirResult) return null;
    return buildBudgetWaterfall(project, configured, fallbackDirection, effectiveDirResult);
  }, [project, configured, fallbackDirection, effectiveDirResult]);

  if (!waterfall) {
    return null;
  }

  const sourceDevice = project.devices.find(device => device.id === configured.source_device_id);
  const targetDevice = project.devices.find(device => device.id === configured.target_device_id);
  const sourceName = sourceDevice?.name ?? configured.source_device_id;
  const targetName = targetDevice?.name ?? configured.target_device_id;

  const fwdMargin = result.forward?.margin_db;
  const revMargin = result.reverse?.margin_db;
  const revIsLimiting = revMargin != null && (fwdMargin == null || revMargin < fwdMargin);
  const fwdIsLimiting = fwdMargin != null && (revMargin == null || fwdMargin < revMargin);

  // Compute SVG domain in dBm
  const values: number[] = [waterfall.txPowerDbm, waterfall.receivedPowerDbm];
  for (const step of waterfall.steps) {
    values.push(step.startDbm, step.endDbm);
  }
  if (waterfall.sensitivityDbm !== null) values.push(waterfall.sensitivityDbm);

  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  const minDbm = Math.floor((rawMin - 10) / 10) * 10;
  const maxDbm = Math.max(minDbm + 40, Math.ceil((rawMax + 10) / 10) * 10);
  const spanDbm = maxDbm - minDbm;

  const svgWidth = 650;
  const labelWidth = 178;
  const plotLeft = 186;
  const plotRight = 548;
  const plotWidth = plotRight - plotLeft;
  const topPad = 30;
  const rowHeight = 32;
  const barHeight = 16;
  const bottomPad = 24;
  const svgHeight = topPad + waterfall.steps.length * rowHeight + bottomPad;

  const xOf = (dbm: number) => plotLeft + ((dbm - minDbm) / spanDbm) * plotWidth;

  const tickStep = spanDbm > 120 ? 30 : spanDbm > 70 ? 20 : 10;
  const ticks: number[] = [];
  for (let value = Math.ceil(minDbm / tickStep) * tickStep; value <= maxDbm; value += tickStep) {
    ticks.push(value);
  }

  const sensitivityX = waterfall.sensitivityDbm !== null ? xOf(waterfall.sensitivityDbm) : null;
  const receivedX = xOf(waterfall.receivedPowerDbm);

  const ariaSummary = `Cascada de presupuesto de enlace (${fallbackDirection === 'forward' ? 'Ida' : 'Vuelta'}: ${waterfall.txName} a ${waterfall.rxName}). Potencia TX ${formatDbm(waterfall.txPowerDbm)}, señal recibida ${formatDbm(waterfall.receivedPowerDbm)}${waterfall.sensitivityDbm !== null ? `, sensibilidad ${formatDbm(waterfall.sensitivityDbm)}, margen ${formatSignedDb(waterfall.marginDb)}` : ''}.`;

  return (
    <div className="dv-waterfall">
      <div className="dv-waterfall-head">
        <h4 className="dv-waterfall-title">
          Cascada del presupuesto de señal · {waterfall.txName} → {waterfall.rxName}
        </h4>
        <div className="dv-waterfall-tabs" role="group" aria-label="Sentido de la cascada">
          <button
            type="button"
            className="dv-waterfall-tab"
            aria-pressed={fallbackDirection === 'forward'}
            disabled={!result.forward}
            onClick={() => setDirection('forward')}
            title={`Ida: ${sourceName} → ${targetName}`}
          >
            Ida
            {fwdMargin != null && (
              <span className={`dv-waterfall-tab-margin ${fwdMargin < 0 ? 'is-neg' : 'is-pos'}`}>
                {formatSignedDb(fwdMargin)}
                {fwdIsLimiting && result.reverse ? ' · lim.' : ''}
              </span>
            )}
          </button>
          <button
            type="button"
            className="dv-waterfall-tab"
            aria-pressed={fallbackDirection === 'reverse'}
            disabled={!result.reverse}
            onClick={() => setDirection('reverse')}
            title={`Vuelta: ${targetName} → ${sourceName}`}
          >
            Vuelta
            {revMargin != null && (
              <span className={`dv-waterfall-tab-margin ${revMargin < 0 ? 'is-neg' : 'is-pos'}`}>
                {formatSignedDb(revMargin)}
                {revIsLimiting && result.forward ? ' · lim.' : ''}
              </span>
            )}
          </button>
        </div>
      </div>

      <div className="dv-waterfall-svg-wrap">
        <svg
          className="dv-waterfall-svg"
          viewBox={`0 0 ${svgWidth} ${svgHeight}`}
          role="img"
          aria-label={ariaSummary}
        >
          <title>{ariaSummary}</title>
          <desc>
            Desglose paso a paso en dBm desde la potencia de transmisión hasta la señal recibida comparada con la sensibilidad del receptor.
          </desc>

          {/* Background plot area */}
          <rect
            x={plotLeft}
            y={topPad - 6}
            width={plotWidth}
            height={waterfall.steps.length * rowHeight + 8}
            rx={6}
            fill="#f8faf7"
            stroke="#e3e9df"
          />

          {/* Vertical gridlines & dBm axis ticks */}
          {ticks.map(tick => {
            const tx = xOf(tick);
            return (
              <g key={tick}>
                <line
                  x1={tx}
                  y1={topPad - 6}
                  x2={tx}
                  y2={topPad + waterfall.steps.length * rowHeight + 2}
                  stroke="#e4eae1"
                  strokeDasharray="2 3"
                />
                <text
                  x={tx}
                  y={topPad - 12}
                  textAnchor="middle"
                  fontSize="9.5"
                  fill="#687a68"
                >
                  {tick} dBm
                </text>
              </g>
            );
          })}

          {/* Sensitivity threshold line */}
          {sensitivityX !== null && waterfall.sensitivityDbm !== null && (
            <g>
              <line
                x1={sensitivityX}
                y1={topPad - 8}
                x2={sensitivityX}
                y2={topPad + waterfall.steps.length * rowHeight + 6}
                stroke="#b83230"
                strokeWidth="1.6"
                strokeDasharray="4 3"
              />
              <text
                x={Math.min(Math.max(sensitivityX, plotLeft + 52), plotRight - 52)}
                y={svgHeight - 6}
                textAnchor="middle"
                fontSize="9.5"
                fontWeight="700"
                fill="#a32a29"
              >
                Sensibilidad ({formatDbm(waterfall.sensitivityDbm)})
              </text>
            </g>
          )}

          {/* Waterfall steps */}
          {waterfall.steps.map((step, index) => {
            const rowY = topPad + index * rowHeight;
            const barY = rowY + (rowHeight - barHeight) / 2;
            const fill = stepFillColor(step, waterfall);
            const isLevelBar = step.kind === 'tx' || step.kind === 'received';

            const x1 = isLevelBar ? plotLeft : xOf(Math.min(step.startDbm, step.endDbm));
            const x2 = isLevelBar ? xOf(step.endDbm) : xOf(Math.max(step.startDbm, step.endDbm));
            const width = Math.max(3, x2 - x1);

            const nextStep = waterfall.steps[index + 1];
            const connectorX = xOf(step.endDbm);
            const isInteractiveWall = step.kind === 'wall' && !!step.wallId && !!onSelectWall;

            const valueText = isLevelBar
              ? formatDbm(step.endDbm)
              : formatSignedDb(step.deltaDb);

            return (
              <g
                key={step.id}
                className={isInteractiveWall ? 'dv-waterfall-wall-row' : undefined}
                onClick={isInteractiveWall ? () => onSelectWall(step.wallId!) : undefined}
                role={isInteractiveWall ? 'button' : undefined}
                tabIndex={isInteractiveWall ? 0 : undefined}
                onKeyDown={
                  isInteractiveWall
                    ? event => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onSelectWall(step.wallId!);
                        }
                      }
                    : undefined
                }
              >
                <title>
                  {step.label}: {valueText} ({step.detail}) · Nivel acumulado {formatDbm(step.endDbm)}
                </title>

                {/* Row zebra tint for received or largest wall */}
                {step.isLargestWall && (
                  <rect
                    x={2}
                    y={rowY + 1}
                    width={svgWidth - 4}
                    height={rowHeight - 2}
                    rx={5}
                    fill="#fef2f1"
                    opacity={0.75}
                  />
                )}
                {step.kind === 'received' && (
                  <rect
                    x={2}
                    y={rowY + 1}
                    width={svgWidth - 4}
                    height={rowHeight - 2}
                    rx={5}
                    fill="#f0f5ef"
                    opacity={0.7}
                  />
                )}

                {/* Left label */}
                <text
                  x={labelWidth}
                  y={rowY + 14}
                  textAnchor="end"
                  fontSize="10.5"
                  fontWeight={isLevelBar || step.isLargestWall ? '700' : '600'}
                  fill={step.isLargestWall ? '#9f2320' : '#243c32'}
                >
                  {truncateLabel(step.label, 25)}
                </text>
                <text
                  x={labelWidth}
                  y={rowY + 25}
                  textAnchor="end"
                  fontSize="8.8"
                  fill="#6c7d6c"
                >
                  {truncateLabel(step.detail, 28)}
                </text>

                {/* Connector line to next step */}
                {nextStep && nextStep.kind !== 'received' && (
                  <line
                    x1={connectorX}
                    y1={barY + barHeight}
                    x2={connectorX}
                    y2={rowY + rowHeight + (rowHeight - barHeight) / 2}
                    stroke="#98a89a"
                    strokeWidth="1"
                    strokeDasharray="2 2"
                  />
                )}

                {/* Bar */}
                <rect
                  className="wf-bar"
                  x={x1}
                  y={barY}
                  width={width}
                  height={barHeight}
                  rx={3.5}
                  fill={fill}
                  opacity={step.kind === 'tx' ? 0.85 : 0.92}
                />

                {/* Margin highlight segment on received row */}
                {step.kind === 'received' && sensitivityX !== null && waterfall.marginDb !== null && (
                  <g>
                    <line
                      x1={sensitivityX}
                      y1={barY + barHeight / 2}
                      x2={receivedX}
                      y2={barY + barHeight / 2}
                      stroke={waterfall.marginDb < 0 ? '#a32a29' : '#166534'}
                      strokeWidth="2.5"
                    />
                    <circle
                      cx={receivedX}
                      cy={barY + barHeight / 2}
                      r={4}
                      fill={waterfall.marginDb < 0 ? '#a32a29' : '#166534'}
                      stroke="#ffffff"
                      strokeWidth="1.5"
                    />
                  </g>
                )}

                {/* Right numeric readout */}
                <text
                  x={plotRight + 10}
                  y={rowY + 15}
                  textAnchor="start"
                  fontSize="10.5"
                  fontWeight="700"
                  fill={
                    step.kind === 'received'
                      ? waterfall.marginDb != null && waterfall.marginDb < 0
                        ? '#a32a29'
                        : '#1b6d46'
                      : step.isLargestWall
                        ? '#a32a29'
                        : step.deltaDb > 0 && !isLevelBar
                          ? '#1b6d46'
                          : '#334d40'
                  }
                >
                  {valueText}
                </text>
                {!isLevelBar && (
                  <text
                    x={plotRight + 10}
                    y={rowY + 25}
                    textAnchor="start"
                    fontSize="8.8"
                    fill="#6e7f6f"
                  >
                    → {formatDbm(step.endDbm)}
                  </text>
                )}
                {step.kind === 'received' && waterfall.marginDb !== null && (
                  <text
                    x={plotRight + 10}
                    y={rowY + 25}
                    textAnchor="start"
                    fontSize="8.8"
                    fontWeight="600"
                    fill={waterfall.marginDb < 0 ? '#a32a29' : '#1b6d46'}
                  >
                    Margen {formatSignedDb(waterfall.marginDb)}
                  </text>
                )}
              </g>
            );
          })}
        </svg>
      </div>

      {waterfall.largestWallLabel && waterfall.largestWallLossDb !== null && (
        <div className="dv-waterfall-callout">
          <span>
            <strong>Mayor caída por pared:</strong> {waterfall.largestWallLabel} (
            -{waterfall.largestWallLossDb.toFixed(1)} dB)
          </span>
          {waterfall.largestWallId && onSelectWall && (
            <button type="button" onClick={() => onSelectWall(waterfall.largestWallId!)}>
              Inspeccionar pared
            </button>
          )}
        </div>
      )}

      <div className="dv-waterfall-legend">
        <span className="dv-waterfall-legend-item">
          <span className="dv-swatch" style={{ background: '#2563eb' }} /> Potencia TX
        </span>
        <span className="dv-waterfall-legend-item">
          <span className="dv-swatch" style={{ background: '#2ea06b' }} /> Ganancias
        </span>
        <span className="dv-waterfall-legend-item">
          <span className="dv-swatch" style={{ background: '#5c7fa3' }} /> Distancia
        </span>
        <span className="dv-waterfall-legend-item">
          <span className="dv-swatch" style={{ background: '#d98a1e' }} /> Paredes
        </span>
        <span className="dv-waterfall-legend-item">
          <span className="dv-swatch" style={{ background: '#d94844' }} /> Pared más atenuante
        </span>
      </div>

      {!waterfall.reconciled && (
        <p className="helper">
          Nota: el desglose muestra un ajuste de {formatSignedDb(waterfall.residualDb)} respecto a la señal calculada porque algún parámetro del proyecto difiere del momento de la simulación.
        </p>
      )}
    </div>
  );
}
