import type { CoverageClassValue } from './editor/diagnosticsViz';
import type { LinkResult } from './generated/simulation-result';

export const linkStatusNames: Record<LinkResult['status'], string> = {
  'above-threshold': 'Ambos márgenes de 0 dB o más',
  'below-threshold': 'Margen negativo en algún sentido',
  incompatible: 'Radios incompatibles',
  unverified: 'Sin verificar',
  unsupported: 'Fuera de alcance',
};

export const coverageClassNames: Record<CoverageClassValue, string> = {
  favourable: 'Favorable',
  marginal: 'Marginal',
  insufficient: 'Insuficiente',
  'no-data': 'Sin datos',
};
