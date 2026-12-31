import type { BioAblationEntry } from '../types';

export const BIOINTEL_NOTEBOOK_ASSET_PATH =
  '/assets/aistudio/BioIntelligence_QwenBio_Research_Notebook_v0_2_7c6954bb.ipynb';

export const BIOINTEL_MODEL_SPEC = {
  project: 'BioIntelligence — ESM-2 Human Protein Function Baseline',
  programme: 'QwenBio research programme (ESM-2 baseline v0.2.0)',
  backboneModel: 'facebook/esm2_t12_35M_UR50D',
  classifierHead: 'GOClassifier MLP: Linear(480 → 512) → ReLU → Dropout(0.25) → Linear(512 → |GO|)',
  lossFunction: 'BCEWithLogitsLoss (pos_weight clipped [1.0, 20.0])',
  trainingOrganism: 'Homo sapiens (taxon:9606, Swiss-Prot reviewed)',
  externalSpecies: 'Mus musculus (taxon:10090, zero-shot external evaluation)',
  goAspects: ['BP', 'MF', 'CC'] as const,
  evidencePolicy: 'Exclude IEA electronic annotations and NOT qualifiers; retain GOA GAF 2.x provenance',
  homologySplit: 'MMseqs2 easy-cluster (--min-seq-id 0.30, -c 0.80, --cov-mode 0) · 70/15/15 split',
  minTrainPositives: 20,
  sequenceLengthRange: [30, 1500] as const,
  maxResiduesEmbedded: 1000,
  seed: 42,
  qwenIntegrated: false,
  scientificWarning:
    'Current notebook checkpoint is an ESM-2 frozen-embedding baseline (qwen_integrated: false). The in-app Evidence Assistant uses Gemini strictly for evidence-grounded interpretation—separate from GO classification metrics.',
};

/**
 * Verified UniProtKB accessions corresponding to HelixForge built-in crystal targets.
 */
export const TARGET_UNIPROT_MAP: Record<string, { accession: string; gene: string; uniprotLabel: string }> = {
  'tgt-egfr-3w2r': {
    accession: 'P00533',
    gene: 'EGFR',
    uniprotLabel: 'Epidermal growth factor receptor (Homo sapiens)',
  },
  'tgt-cdk2-5nev': {
    accession: 'P24941',
    gene: 'CDK2',
    uniprotLabel: 'Cyclin-dependent kinase 2 (Homo sapiens)',
  },
  'tgt-tyk2-4oli': {
    accession: 'P29597',
    gene: 'TYK2',
    uniprotLabel: 'Non-receptor tyrosine-protein kinase TYK2 (Homo sapiens)',
  },
};

export const NOTEBOOK_EXPECTED_ARTIFACTS = [
  'protein_function_classifier.pt',
  'model_metadata.json',
  'label_vocabulary.json',
  'human_test_metrics.json',
  'human_test_metrics_by_aspect.csv',
  'calibration_summary.json',
  'bootstrap_micro_f1.json',
  'mouse_cross_species_metrics.json',
  'protein_split_manifest.csv',
  'source_manifest.json',
  'release_manifest.json',
] as const;

export const NOTEBOOK_ABLATIONS: BioAblationEntry[] = [
  { id: 'A1', change: 'ESM-2 35M vs 150M', tests: 'Effect of representation model scale' },
  { id: 'A2', change: 'Unweighted BCE vs positive-weighted BCE', tests: 'Effect of class imbalance handling' },
  { id: 'A3', change: 'BP only vs MF only vs BP+MF (+CC)', tests: 'Ontology aspect contribution' },
  { id: 'A4', change: 'Random split vs homology-aware split', tests: 'Sequence-leakage sensitivity' },
  { id: 'A5', change: 'Different sequence identity thresholds', tests: 'Generalization under homology control' },
  { id: 'A6', change: 'Frozen embeddings vs partial ESM fine-tuning', tests: 'Value of task adaptation' },
  { id: 'A7', change: 'Experimental evidence only vs broader evidence', tests: 'Sensitivity to annotation provenance' },
];

export const PUBLICATION_CHECKLIST: string[] = [
  'Verify UniProt, GOA, and go-basic.obo download versions and SHA-256 checksums.',
  'Confirm GOA GAF 2.x column parsing (qualifier, GO ID, evidence, aspect, taxon).',
  'Check ontology propagation rules and whether part_of edges are included.',
  'Confirm zero cluster overlap across train/validation/test partitions (MMseqs2 30%).',
  'Report label coverage and per-term positive counts in the training vocabulary.',
  'Compare against a sequence-similarity or BLAST/MMseqs nearest-neighbour baseline.',
  'Report protein-level bootstrap confidence intervals (500 resamples).',
  'Report BP, MF, and CC metrics independently with validation-only thresholds.',
  'Evaluate external Mus musculus zero-shot test without tuning on mouse labels.',
  'Separate GO prediction metrics from evidence-grounded LLM explanation evaluation.',
];

export const SAMPLE_REPORT_TEMPLATE_NOTE =
  'Exported by notebook Sections 10, 18, 19, 20, 21, 23, and 25. Drop any JSON or CSV artifact here to populate live metrics in HelixForge.';
