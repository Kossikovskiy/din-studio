import { createPowerSupplyResearchGenerator } from './power-supply.ts';
import type { PowerSupplyDefinition } from './power-supply.ts';

const rails = {
  railProfiles: ['TS35/7.5', 'TS35/15'],
  datumMm: null,
  installedDepthMm: null,
} as const;

const tb1 = {
  id: 'TB1',
  pins: [
    { number: 1, role: 'fg', label: 'FG', anchorMm: null },
    { number: 2, role: 'input-n-or-minus', label: 'AC/N or DC −', anchorMm: null },
    { number: 3, role: 'input-l-or-plus', label: 'AC/L or DC +', anchorMm: null },
  ],
} as const;

function tb2(polarities: readonly ('minus' | 'plus')[]) {
  return { id: 'TB2', pins: polarities.map((polarity, index) => ({
    number: index + 1,
    role: 'output-' + polarity,
    label: polarity === 'plus' ? '+V' : '−V',
    anchorMm: null,
  })) };
}

export const meanWellNdrSpec = {
  manufacturer: { id: 'mean-well', name: 'Mean Well' },
  series: { id: 'mean-well-ndr', name: 'NDR' },
  profiles: [
    {
      id: '979C',
      bodyMm: { width: 63, height: 125.2, depth: 113.5 },
      dimensionalToleranceMm: 1, mount: rails,
      blocks: [tb1, tb2(['minus', 'minus', 'plus', 'plus'])],
      spec: { url: 'https://www.meanwell.com/Upload/PDF/NDR-240/NDR-240-SPEC.PDF',
        edition: '2026-11-30', sha256: 'a6300257810387315e337bf4be4ed96388abc91fa35532883ecb257cc6fecf0c' },
    },
    {
      id: '984D',
      bodyMm: { width: 85.5, height: 125.2, depth: 128.5 },
      dimensionalToleranceMm: 1, mount: rails,
      blocks: [tb1, tb2(['plus', 'plus', 'minus', 'minus'])],
      spec: { url: 'https://www.meanwell.com/Upload/PDF/NDR-480/NDR-480-SPEC.PDF',
        edition: '2026-11-30', sha256: 'b53b80aee076ec0792c4d8480781720240db00769e178aef6a1c992308cb90fd' },
    },
  ],
  variants: [
    { article: 'NDR-240-24', caseId: '979C', ratedOutput: { vdc: 24, amperes: 10, watts: 240 } },
    { article: 'NDR-240-48', caseId: '979C', ratedOutput: { vdc: 48, amperes: 5, watts: 240 } },
    { article: 'NDR-480-24', caseId: '984D', ratedOutput: { vdc: 24, amperes: 20, watts: 480 } },
    { article: 'NDR-480-48', caseId: '984D', ratedOutput: { vdc: 48, amperes: 10, watts: 480 } },
  ],
} as const satisfies PowerSupplyDefinition;

// Narrow, explicit entry point. No work occurs in the app unless a research tool imports this file.
export function createMeanWellNdrResearchGenerator(reservedIds: Iterable<string> = []) {
  return createPowerSupplyResearchGenerator(meanWellNdrSpec, reservedIds);
}
