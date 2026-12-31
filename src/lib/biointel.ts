import type {
  BioAspectMetricRow,
  BioBootstrapSummary,
  BioCalibrationSummary,
  BioEvidenceItem,
  BioPredictionReport,
  BioReleaseManifest,
  BioTestMetrics,
  CandidateMolecule,
  GoAspect,
  GoPredictionRecord,
  ProteinTarget,
} from './types';

export const MIN_SEQUENCE_LENGTH = 30;
export const MAX_SEQUENCE_LENGTH = 1500;
export const ESM2_MAX_RESIDUES = 1000;
export const VALID_AA_ALPHABET = 'ACDEFGHIKLMNPQRSTVWY';
const VALID_AA_SET = new Set(VALID_AA_ALPHABET.split(''));

// Average residue molecular weights (Da) minus H2O; add 18.015 Da for termini.
const AA_MASS: Record<string, number> = {
  A: 71.0788, R: 156.1875, N: 114.1038, D: 115.0886, C: 103.1388,
  E: 129.1155, Q: 128.1307, G: 57.0519, H: 137.1411, I: 113.1594,
  L: 113.1594, K: 128.1741, M: 131.1926, F: 147.1766, P: 97.1167,
  S: 87.0782, T: 101.1051, W: 186.2132, Y: 163.176, V: 99.1326,
};

// Kyte-Doolittle hydropathy scale
const AA_HYDROPATHY: Record<string, number> = {
  I: 4.5, V: 4.2, L: 3.8, F: 2.8, C: 2.5, M: 1.9, A: 1.8,
  G: -0.4, T: -0.7, S: -0.8, W: -0.9, Y: -1.3, P: -1.6,
  H: -3.2, E: -3.5, Q: -3.5, D: -3.5, N: -3.5, K: -3.9, R: -4.5,
};

const AROMATIC_AA = new Set(['F', 'W', 'Y']);

export interface SequenceValidationResult {
  valid: boolean;
  sequence: string;
  error?: string;
  invalidSymbols?: string[];
  truncatedForEsm2: boolean;
}

/**
 * Exact TypeScript port of validate_protein_sequence() from Section 22
 * of BioIntelligence_QwenBio_Research_Notebook_v0_2_7c6954bb.ipynb.
 */
export function validateProteinSequence(input: string): SequenceValidationResult {
  const cleaned = String(input ?? '')
    .replace(/^>[^\r\n]*[\r\n]+/gm, '')
    .replace(/\s+/g, '')
    .toUpperCase();

  if (!cleaned) {
    return {
      valid: false,
      sequence: '',
      error: 'Enter an amino-acid sequence or FASTA record.',
      truncatedForEsm2: false,
    };
  }

  const invalidSet = new Set<string>();
  for (const ch of cleaned) {
    if (!VALID_AA_SET.has(ch)) invalidSet.add(ch);
  }
  if (invalidSet.size > 0) {
    const invalidSymbols = Array.from(invalidSet).sort();
    return {
      valid: false,
      sequence: cleaned,
      invalidSymbols,
      error: `Unsupported amino-acid symbols: ${invalidSymbols.join(', ')}. Expected standard 20 AA alphabet.`,
      truncatedForEsm2: cleaned.length > ESM2_MAX_RESIDUES,
    };
  }

  if (cleaned.length < MIN_SEQUENCE_LENGTH || cleaned.length > MAX_SEQUENCE_LENGTH) {
    return {
      valid: false,
      sequence: cleaned,
      error: `Sequence length (${cleaned.length} aa) must be between ${MIN_SEQUENCE_LENGTH} and ${MAX_SEQUENCE_LENGTH} aa (notebook cohort filter).`,
      truncatedForEsm2: cleaned.length > ESM2_MAX_RESIDUES,
    };
  }

  return {
    valid: true,
    sequence: cleaned,
    truncatedForEsm2: cleaned.length > ESM2_MAX_RESIDUES,
  };
}

export interface FastaRecord {
  id: string;
  description: string;
  sequence: string;
}

export function parseFasta(text: string): FastaRecord[] {
  const trimmed = String(text ?? '').trim();
  if (!trimmed) return [];

  if (!trimmed.startsWith('>')) {
    return [
      {
        id: 'QUERY_SEQ',
        description: 'Direct amino-acid input',
        sequence: trimmed.replace(/\s+/g, '').toUpperCase(),
      },
    ];
  }

  const records: FastaRecord[] = [];
  const blocks = trimmed.split(/^>/m).filter((b) => b.trim().length > 0);
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const header = (lines[0] ?? '').trim();
    const spaceIdx = header.indexOf(' ');
    const id = spaceIdx === -1 ? header : header.slice(0, spaceIdx);
    const description = spaceIdx === -1 ? '' : header.slice(spaceIdx + 1).trim();
    const seq = lines.slice(1).join('').replace(/\s+/g, '').toUpperCase();
    if (id && seq) {
      records.push({ id, description, sequence: seq });
    }
  }
  return records;
}

export interface SequenceStats {
  length: number;
  molecularWeightKDa: number;
  gravy: number;
  aromaticity: number;
  netChargePh74: number;
  polarFraction: number;
  hydrophobicFraction: number;
  chargedFraction: number;
  truncatedResidues: number;
  effectiveEsm2Length: number;
}

function hendersonPositive(pH: number, pKa: number): number {
  return 1 / (1 + Math.pow(10, pH - pKa));
}

function hendersonNegative(pH: number, pKa: number): number {
  return -1 / (1 + Math.pow(10, pKa - pH));
}

export function computeSequenceStats(rawSequence: string): SequenceStats {
  const seq = rawSequence.replace(/\s+/g, '').toUpperCase();
  const len = seq.length;
  if (len === 0) {
    return {
      length: 0,
      molecularWeightKDa: 0,
      gravy: 0,
      aromaticity: 0,
      netChargePh74: 0,
      polarFraction: 0,
      hydrophobicFraction: 0,
      chargedFraction: 0,
      truncatedResidues: 0,
      effectiveEsm2Length: 0,
    };
  }

  let mass = 18.01528;
  let hydro = 0;
  let aromaticCount = 0;
  let polarCount = 0;
  let hydrophobicCount = 0;
  let chargedCount = 0;
  const counts: Record<string, number> = {};

  for (const aa of seq) {
    counts[aa] = (counts[aa] ?? 0) + 1;
    mass += AA_MASS[aa] ?? 110;
    hydro += AA_HYDROPATHY[aa] ?? 0;
    if (AROMATIC_AA.has(aa)) aromaticCount++;
    if ('STNQCY'.includes(aa)) polarCount++;
    if ('AILMFWVGP'.includes(aa)) hydrophobicCount++;
    if ('DEKRH'.includes(aa)) chargedCount++;
  }

  const pH = 7.4;
  const netCharge =
    hendersonPositive(pH, 8.0) +
    hendersonNegative(pH, 3.1) +
    (counts.K ?? 0) * hendersonPositive(pH, 10.5) +
    (counts.R ?? 0) * hendersonPositive(pH, 12.5) +
    (counts.H ?? 0) * hendersonPositive(pH, 6.0) +
    (counts.D ?? 0) * hendersonNegative(pH, 3.9) +
    (counts.E ?? 0) * hendersonNegative(pH, 4.1) +
    (counts.C ?? 0) * hendersonNegative(pH, 8.3) +
    (counts.Y ?? 0) * hendersonNegative(pH, 10.1);

  return {
    length: len,
    molecularWeightKDa: Number((mass / 1000).toFixed(2)),
    gravy: Number((hydro / len).toFixed(3)),
    aromaticity: Number((aromaticCount / len).toFixed(3)),
    netChargePh74: Number(netCharge.toFixed(1)),
    polarFraction: Number((polarCount / len).toFixed(3)),
    hydrophobicFraction: Number((hydrophobicCount / len).toFixed(3)),
    chargedFraction: Number((chargedCount / len).toFixed(3)),
    truncatedResidues: Math.max(0, len - ESM2_MAX_RESIDUES),
    effectiveEsm2Length: Math.min(len, ESM2_MAX_RESIDUES),
  };
}

/**
 * Exact TypeScript port of build_prediction_report() from Section 23.
 * Keeps model predictions strictly separated from database annotations & experimental evidence.
 */
export function buildEvidenceAwareReport(params: {
  proteinId: string;
  sequence: string;
  predictions: GoPredictionRecord[];
  evidence?: BioEvidenceItem[];
  organism?: string;
  modelVersion?: string;
}): BioPredictionReport {
  return {
    protein_id: String(params.proteinId),
    organism: params.organism ?? 'Homo sapiens',
    sequence_length: params.sequence.length,
    model: 'ESM-2 embedding + GO classifier',
    model_version: params.modelVersion ?? 'esm2-baseline-0.2.0',
    predictions: params.predictions.map((p) => ({
      ...p,
      evidence_status: 'model_prediction_not_experimental_confirmation',
    })),
    evidence: params.evidence ?? [],
    evidence_note:
      'No retrieved evidence is implied by model scores. Separately sourced UniProt/GO/InterPro/PubMed records retain source identifiers and access dates.',
    status: 'completed',
    limitations: [
      'Predictions are restricted to the training GO vocabulary.',
      'GO annotations are incomplete and evidence-biased.',
      'Prediction scores are not experimental confirmation.',
      `Sequences are truncated to ${ESM2_MAX_RESIDUES} residues for ESM-2 embedding.`,
    ],
  };
}

export type ParsedArtifactKind =
  | 'human_metrics'
  | 'mouse_metrics'
  | 'calibration'
  | 'bootstrap'
  | 'release_manifest'
  | 'prediction_report'
  | 'aspect_metrics_csv'
  | 'unknown';

export interface ParsedNotebookArtifact {
  kind: ParsedArtifactKind;
  summary: string;
  humanMetrics?: BioTestMetrics;
  mouseMetrics?: BioTestMetrics;
  calibration?: BioCalibrationSummary;
  bootstrap?: BioBootstrapSummary;
  releaseManifest?: BioReleaseManifest;
  predictionReport?: BioPredictionReport;
  aspectMetrics?: BioAspectMetricRow[];
  error?: string;
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

export function parseAspectMetricsCsv(csvText: string): BioAspectMetricRow[] {
  const lines = csvText.trim().split(/\r?\n/).filter(Boolean);
  if (lines.length < 2) return [];
  const headers = lines[0].split(',').map((h) => h.trim().replace(/^"|"$/g, ''));
  const col = (name: string) => headers.indexOf(name);
  const rows: BioAspectMetricRow[] = [];

  for (let i = 1; i < lines.length; i++) {
    const parts = lines[i].split(',').map((p) => p.trim().replace(/^"|"$/g, ''));
    const aspect = parts[col('aspect')] as GoAspect;
    if (aspect !== 'BP' && aspect !== 'MF' && aspect !== 'CC') continue;
    rows.push({
      aspect,
      n_terms: Number(parts[col('n_terms')]) || 0,
      threshold_from_validation: Number(parts[col('threshold_from_validation')]) || 0.5,
      micro_precision: Number(parts[col('micro_precision')]) || 0,
      micro_recall: Number(parts[col('micro_recall')]) || 0,
      micro_f1: Number(parts[col('micro_f1')]) || 0,
      macro_f1: Number(parts[col('macro_f1')]) || 0,
      micro_aupr: Number(parts[col('micro_aupr')]) || 0,
      macro_aupr: Number(parts[col('macro_aupr')]) || 0,
      fmax: Number(parts[col('fmax')]) || 0,
    });
  }
  return rows;
}

/**
 * Safely parses real JSON or CSV outputs exported from BioIntelligence_QwenBio_Research_Notebook_v0_2.ipynb.
 */
export function parseNotebookArtifact(filename: string, rawText: string): ParsedNotebookArtifact {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.csv') || (!rawText.trim().startsWith('{') && rawText.includes('aspect,'))) {
    const rows = parseAspectMetricsCsv(rawText);
    if (rows.length > 0) {
      return {
        kind: 'aspect_metrics_csv',
        aspectMetrics: rows,
        summary: `Imported ${rows.length} GO aspect evaluation row${rows.length === 1 ? '' : 's'} (${rows.map((r) => r.aspect).join(', ')}).`,
      };
    }
    return {
      kind: 'unknown',
      summary: '',
      error: 'CSV did not match expected human_test_metrics_by_aspect.csv schema (aspect,n_terms,micro_f1,fmax...).',
    };
  }

  let data: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawText);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { kind: 'unknown', summary: '', error: 'JSON root must be an object matching a notebook artifact.' };
    }
    data = parsed as Record<string, unknown>;
  } catch {
    return { kind: 'unknown', summary: '', error: 'Invalid JSON syntax.' };
  }

  // Prediction report schema (Section 23)
  if (typeof data.protein_id === 'string' && Array.isArray(data.predictions)) {
    const validPreds: GoPredictionRecord[] = [];
    for (const item of data.predictions) {
      if (!item || typeof item !== 'object') continue;
      const p = item as Record<string, unknown>;
      if (typeof p.go_id !== 'string' || !/^GO:\d{7}$/.test(p.go_id)) continue;
      const asp = p.aspect === 'BP' || p.aspect === 'MF' || p.aspect === 'CC' ? p.aspect : 'MF';
      validPreds.push({
        go_id: p.go_id,
        aspect: asp,
        term: typeof p.term === 'string' ? p.term : 'Unknown GO term',
        score: isFiniteNum(p.score) ? Math.max(0, Math.min(1, p.score)) : 0,
        definition: typeof p.definition === 'string' ? p.definition : '',
        evidence_status: 'model_prediction_not_experimental_confirmation',
      });
    }
    const evidence: BioEvidenceItem[] = Array.isArray(data.evidence)
      ? (data.evidence as Array<Record<string, unknown>>)
          .filter((e) => e && typeof e.source === 'string' && typeof e.id === 'string')
          .map((e) => ({
            source: e.source as BioEvidenceItem['source'],
            id: String(e.id),
            label: typeof e.label === 'string' ? e.label : String(e.id),
            aspect: e.aspect === 'BP' || e.aspect === 'MF' || e.aspect === 'CC' ? e.aspect : undefined,
            evidenceCode: typeof e.evidenceCode === 'string' ? e.evidenceCode : undefined,
            evidenceType:
              e.evidenceType === 'experimental' || e.evidenceType === 'database_annotation'
                ? e.evidenceType
                : 'database_annotation',
            retrievedAt: typeof e.retrievedAt === 'string' ? e.retrievedAt : new Date().toISOString().slice(0, 10),
            detail: typeof e.detail === 'string' ? e.detail : undefined,
          }))
      : [];

    const report: BioPredictionReport = {
      protein_id: data.protein_id,
      organism: typeof data.organism === 'string' ? data.organism : 'Homo sapiens',
      sequence_length: isFiniteNum(data.sequence_length) ? data.sequence_length : 0,
      model: typeof data.model === 'string' ? data.model : 'ESM-2 embedding + GO classifier',
      model_version: typeof data.model_version === 'string' ? data.model_version : 'esm2-baseline-0.2.0',
      predictions: validPreds,
      evidence,
      evidence_note: typeof data.evidence_note === 'string' ? data.evidence_note : '',
      status: 'completed',
      limitations: Array.isArray(data.limitations)
        ? data.limitations.filter((x): x is string => typeof x === 'string')
        : [],
    };
    return {
      kind: 'prediction_report',
      predictionReport: report,
      summary: `Imported prediction report for ${report.protein_id} (${validPreds.length} GO prediction${validPreds.length === 1 ? '' : 's'}).`,
    };
  }

  // Calibration summary (Section 20)
  if (isFiniteNum(data.expected_calibration_error) && isFiniteNum(data.brier_score)) {
    const calibration: BioCalibrationSummary = {
      expected_calibration_error: data.expected_calibration_error,
      brier_score: data.brier_score,
    };
    return {
      kind: 'calibration',
      calibration,
      summary: `Imported calibration summary (ECE ${calibration.expected_calibration_error.toFixed(4)}, Brier ${calibration.brier_score.toFixed(4)}).`,
    };
  }

  // Bootstrap CI (Section 21)
  if (isFiniteNum(data.mean) && isFiniteNum(data.ci_2_5) && isFiniteNum(data.ci_97_5)) {
    const bootstrap: BioBootstrapSummary = {
      mean: data.mean,
      ci_2_5: data.ci_2_5,
      ci_97_5: data.ci_97_5,
      n_bootstrap: isFiniteNum(data.n_bootstrap) ? data.n_bootstrap : 500,
    };
    return {
      kind: 'bootstrap',
      bootstrap,
      summary: `Imported bootstrap micro-F1 (mean ${bootstrap.mean.toFixed(3)}, 95% CI [${bootstrap.ci_2_5.toFixed(3)}, ${bootstrap.ci_97_5.toFixed(3)}]).`,
    };
  }

  // Release manifest (Section 25)
  if (typeof data.checkpoint_type === 'string' && Array.isArray(data.artifacts)) {
    const releaseManifest: BioReleaseManifest = {
      project: typeof data.project === 'string' ? data.project : 'BioIntelligence',
      model_name: typeof data.model_name === 'string' ? data.model_name : 'ESM-2 baseline',
      checkpoint_type: data.checkpoint_type,
      qwen_integrated: Boolean(data.qwen_integrated),
      organism_training: typeof data.organism_training === 'string' ? data.organism_training : 'Homo sapiens',
      external_species_protocol: typeof data.external_species_protocol === 'string' ? data.external_species_protocol : '',
      artifacts: data.artifacts.filter((x): x is string => typeof x === 'string'),
      scientific_warning: typeof data.scientific_warning === 'string' ? data.scientific_warning : '',
    };
    return {
      kind: 'release_manifest',
      releaseManifest,
      summary: `Imported release manifest (qwen_integrated: ${String(releaseManifest.qwen_integrated)}).`,
    };
  }

  // Human or Mouse evaluation metrics (Sections 10 & 18)
  if (isFiniteNum(data.micro_f1) && isFiniteNum(data.fmax)) {
    const isMouse =
      (typeof data.species === 'string' && data.species.toLowerCase().includes('mus')) ||
      data.taxon_id === 10090 ||
      lower.includes('mouse');
    const metrics: BioTestMetrics = {
      organism: typeof data.organism === 'string' ? data.organism : typeof data.species === 'string' ? data.species : isMouse ? 'Mus musculus' : 'Homo sapiens',
      n_proteins: isFiniteNum(data.n_test_proteins)
        ? data.n_test_proteins
        : isFiniteNum(data.n_proteins)
        ? data.n_proteins
        : 0,
      n_go_labels: isFiniteNum(data.n_go_labels)
        ? data.n_go_labels
        : isFiniteNum(data.human_label_vocabulary_size)
        ? data.human_label_vocabulary_size
        : 0,
      threshold: isFiniteNum(data.threshold_selected_on_validation)
        ? data.threshold_selected_on_validation
        : isFiniteNum(data.threshold_from_human_validation)
        ? data.threshold_from_human_validation
        : 0.5,
      micro_precision: isFiniteNum(data.micro_precision) ? data.micro_precision : 0,
      micro_recall: isFiniteNum(data.micro_recall) ? data.micro_recall : 0,
      micro_f1: data.micro_f1,
      macro_f1: isFiniteNum(data.macro_f1) ? data.macro_f1 : 0,
      micro_aupr: isFiniteNum(data.micro_aupr) ? data.micro_aupr : 0,
      macro_aupr: isFiniteNum(data.macro_aupr) ? data.macro_aupr : 0,
      fmax: data.fmax,
      homology_exclusion_enabled:
        typeof data.homology_exclusion_enabled === 'boolean' ? data.homology_exclusion_enabled : undefined,
    };
    return isMouse
      ? {
          kind: 'mouse_metrics',
          mouseMetrics: metrics,
          summary: `Imported Mus musculus cross-species metrics (Fmax ${metrics.fmax.toFixed(3)}, micro-F1 ${metrics.micro_f1.toFixed(3)}).`,
        }
      : {
          kind: 'human_metrics',
          humanMetrics: metrics,
          summary: `Imported Homo sapiens test metrics (Fmax ${metrics.fmax.toFixed(3)}, micro-F1 ${metrics.micro_f1.toFixed(3)}).`,
        };
  }

  return {
    kind: 'unknown',
    summary: '',
    error: 'Unrecognized notebook artifact schema. Expected metrics, calibration, bootstrap, manifest, or prediction report JSON/CSV.',
  };
}

export function computeAspectCounts(items: Array<{ aspect?: GoAspect }>): Record<GoAspect, number> {
  const counts: Record<GoAspect, number> = { BP: 0, MF: 0, CC: 0 };
  for (const item of items) {
    if (item.aspect === 'BP' || item.aspect === 'MF' || item.aspect === 'CC') {
      counts[item.aspect] += 1;
    }
  }
  return counts;
}

/**
 * Links existing HelixForge candidates to the active protein target and pocket context.
 */
export function rankCandidatesForTarget(
  target: ProteinTarget,
  candidates: CandidateMolecule[]
): CandidateMolecule[] {
  const pocketMatched = candidates.filter((c) => c.targetId === target.id);
  const pool = pocketMatched.length >= 3 ? pocketMatched : candidates;
  return [...pool]
    .sort((a, b) => {
      const aMatch = a.targetId === target.id ? 0.08 : 0;
      const bMatch = b.targetId === target.id ? 0.08 : 0;
      return b.reward + bMatch - (a.reward + aMatch);
    })
    .slice(0, 6);
}
