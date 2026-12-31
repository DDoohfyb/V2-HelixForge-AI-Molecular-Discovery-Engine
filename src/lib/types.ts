export type WorkspaceRoute =
  | 'overview'
  | 'target'
  | 'generator'
  | 'candidates'
  | 'viewer3d'
  | 'biointel'
  | 'feedback'
  | 'benchmarks';

export type Vec3 = [number, number, number];

export type ElementSymbol =
  | 'C'
  | 'N'
  | 'O'
  | 'S'
  | 'P'
  | 'F'
  | 'Cl'
  | 'Br'
  | 'I'
  | 'H'
  | 'Si'
  | 'B'
  | '*';

export interface MolAtom {
  id: number;
  element: string;
  aromatic: boolean;
  charge: number;
  implicitH: number;
  isotope: number | null;
  x: number;
  y: number;
  z: number;
  ringIds: number[];
}

export interface MolBond {
  id: number;
  source: number;
  target: number;
  order: 1 | 2 | 3 | 1.5; // 1.5 = aromatic
  aromatic: boolean;
  stereo: 'none' | 'up' | 'down';
  inRing: boolean;
}

export interface ParsedMolecule {
  valid: boolean;
  smiles: string;
  error?: string;
  atoms: MolAtom[];
  bonds: MolBond[];
  rings: number[][];
  heavyAtomCount: number;
}

export interface MolecularDescriptors {
  formula: string;
  mw: number;
  logP: number;
  hbd: number;
  hba: number;
  tpsa: number;
  qed: number;
  sa: number;
  rotatableBonds: number;
  heavyAtoms: number;
  aromaticRings: number;
  ringCount: number;
  fsp3: number;
  lipinskiPass: boolean;
  lipinskiViolations: number;
  lipinskiChecks: {
    mwOk: boolean;
    logPOk: boolean;
    hbdOk: boolean;
    hbaOk: boolean;
  };
  pkaBasicEst: number;
  cnsMpo: number;
  solubilityEstLogS: number; // Predicted ESOL-like log(mol/L)
  solubilityEstUncertainty: number; // +/- RMSE margin
  painsAlerts: string[];
  beiEst: number; // Binding efficiency index estimate (when affinity present)
  seiEst: number; // Surface efficiency index estimate
}

export type CandidateStatus = 'Idea' | 'Review' | 'Prioritized' | 'Synthesize' | 'Assayed' | 'Rejected';
export type CandidatePriority = 'Low' | 'Medium' | 'High';

export interface CandidateComment {
  id: string;
  author: string;
  timestamp: string;
  text: string;
}

export interface CandidateMolecule {
  id: string;
  name: string;
  smiles: string;
  source:
    | 'Prototype RWMol'
    | 'ZINC 250k Sample'
    | 'ESOL Reference'
    | 'Generated'
    | 'Custom';
  modelVersion: string;
  linker: string;
  parentA?: string;
  parentB?: string;
  generationMode?: 'linking' | 'growing' | 'merging' | 'reference';
  targetId?: string;
  pocketId?: string;
  createdAt: string;
  novelVsTrain: boolean;
  reward: number;
  predictedDockingScore: number; // kcal/mol (more negative = stronger predicted)
  predictedAffinityPkd: number; // predicted -log10(Kd)
  affinityUncertainty: number; // +/- kcal/mol model uncertainty
  confidence: 'Low' | 'Moderate' | 'High';
  descriptors: MolecularDescriptors;
  vote: -1 | 0 | 1;
  starred: boolean;
  status: CandidateStatus;
  priority: CandidatePriority;
  assignee: string;
  tags: string[];
  comments: CandidateComment[];
  paretoOptimal?: boolean;
  experimentalId?: string;
}

export interface PharmacophorePoint {
  id: string;
  label: string;
  type: 'HBD' | 'HBA' | 'AROM' | 'HYD' | 'POS' | 'NEG' | 'CYCL';
  position: Vec3;
  required: boolean;
  radius: number;
  residueRef?: string;
}

export interface ProteinResidue {
  id: string;
  chain: string;
  resName: string; // e.g., MET, ASP, PHE
  resSeq: number;
  ca: Vec3; // alpha carbon position
  sideChainEnd: Vec3;
  category: 'hydrophobic' | 'polar' | 'positive' | 'negative' | 'aromatic';
  inPocket: boolean;
  donorPos?: Vec3;
  acceptorPos?: Vec3;
}

export interface WaterMolecule {
  id: string;
  position: Vec3;
  conserved: boolean;
}

export interface PocketDefinition {
  id: string;
  name: string;
  mode: 'ligand-centered' | 'alternative';
  center: Vec3;
  radius: number;
  depth: number; // 0-1 normalized depth score
  surfaceArea: number; // A^2
  volume: number; // A^3
  sasa: number; // A^2
  druggabilityEst: number; // 0-1 computational estimate
  residueIds: string[];
  pharmacophores: PharmacophorePoint[];
}

export interface ProteinTarget {
  id: string;
  name: string;
  pdbId: string;
  source: 'built-in' | 'uploaded-pdb' | 'uploaded-mmcif';
  organism: string;
  resolution: string;
  method: string;
  description: string;
  chains: string[];
  activeChain: string;
  coCrystalLigandSmiles: string;
  coCrystalLigandName: string;
  residues: ProteinResidue[];
  waters: WaterMolecule[];
  pockets: PocketDefinition[];
  activePocketId: string;
  hasMissingResiduesNote: string;
}

export type InteractionType =
  | 'H-Bond'
  | 'Hydrophobic'
  | 'Pi-Stacking'
  | 'Salt Bridge'
  | 'Water Bridge'
  | 'Steric Clash';

export interface LigandInteraction {
  id: string;
  type: InteractionType;
  ligandAtomIndex: number;
  ligandElement: string;
  ligandPos: Vec3;
  residueId: string;
  residueLabel: string;
  residuePos: Vec3;
  distance: number; // Angstroms
  isBackbone: boolean;
}

export interface DockingPose3D {
  candidateId: string;
  pocketId: string;
  atoms: Array<{
    id: number;
    element: string;
    position: Vec3;
    aromatic: boolean;
    charge: number;
  }>;
  bonds: Array<{
    source: number;
    target: number;
    order: 1 | 2 | 3 | 1.5;
  }>;
  interactions: LigandInteraction[];
  scoreKcalMol: number;
  uncertaintyKcalMol: number;
  pharmacophoreFit: number; // 0-1
  clashCount: number;
}

export interface FragmentItem {
  id: string;
  name: string;
  smiles: string;
  source: 'BRICS Train' | 'Kinase Hinge' | 'Linker Core' | 'Solubilizer' | 'Custom';
  heavyAtoms: number;
  attachmentCount: number;
  selected?: boolean;
}

export type LinkerType =
  | 'RWMol_direct'
  | 'RWMol_CH2'
  | 'RWMol_O'
  | 'RWMol_NH'
  | 'RWMol_CO'
  | 'RWMol_CH2CH2'
  | 'RWMol_amide';

export interface GenerationConfig {
  mode: 'linking' | 'growing' | 'merging';
  linkers: LinkerType[];
  targetWeight: number;
  qedWeight: number;
  saWeight: number;
  maxMw: number;
  maxLogP: number;
  minHeavyAtoms: number;
  maxHeavyAtoms: number;
  maxCandidates: number;
  enforceLipinski: boolean;
  pocketConditioned: boolean;
  deduplicateNovel: boolean;
  seedOffset: number;
}

export interface ExperimentalAssayEntry {
  id: string;
  candidateId: string;
  candidateName: string;
  smiles: string;
  metric: 'IC50' | 'EC50' | 'Kd' | 'Ki' | 'LogS' | 'Cytotoxicity';
  value: number;
  unit: 'nM' | 'µM' | 'mM' | 'log(mol/L)';
  predictedValue: number;
  predictedModel: string;
  assayConditions: string;
  dataSource: string;
  measuredDate: string;
  cycle: number;
  notes: string;
}

export interface DesignCycle {
  cycle: number;
  label: string;
  date: string;
  targetId: string;
  candidatesGenerated: number;
  lipinskiPassRate: number;
  topReward: number;
  assayedCount: number;
  summary: string;
}

export interface BaselineModelEntry {
  id: string;
  name: string;
  category:
    | 'Fragment Linking'
    | 'Pocket-Conditioned'
    | 'Docking / Pose'
    | 'Scoring / ADMET'
    | 'Physics / Growth'
    | 'Chemistry Engine';
  priority: 'Immediate' | 'High' | 'Medium' | 'Future';
  status: 'Active in App' | 'Prototype Executed' | 'Reference / Separate Env';
  paperRef: string;
  year: number;
  repoUrl: string;
  license: string;
  hardwareEnv: string;
  knownLimitations: string;
  integrationNote: string;
}

export interface DiscoveryProject {
  id: string;
  name: string;
  description: string;
  activeTargetId: string;
  activeCycle: number;
  pinnedReferenceId: string;
  cycles: DesignCycle[];
  createdAt: string;
}

export interface EpochPoint {
  epoch: number;
  trainMse: number;
  valMse: number;
}

export interface DatasetSummary {
  name: string;
  total: number;
  mwLe500: number;
  logPLe5: number;
  hbdLe5: number;
  hbaLe10: number;
  allPass: number;
  meanMw: number;
  meanLogP: number;
  meanQed: number;
  meanSa: number;
  meanTpsa?: number;
  lipinskiPct: number;
  noveltyPct?: number;
}

export type GoAspect = 'BP' | 'MF' | 'CC';

export interface GoPredictionRecord {
  go_id: string;
  aspect: GoAspect;
  term: string;
  score: number;
  definition: string;
  evidence_status: 'model_prediction_not_experimental_confirmation';
}

export interface BioEvidenceItem {
  source: 'UniProt' | 'QuickGO' | 'GOA' | 'InterPro' | 'PubMed' | 'HelixForge';
  id: string;
  label: string;
  aspect?: GoAspect;
  evidenceCode?: string;
  evidenceType: 'database_annotation' | 'experimental';
  retrievedAt: string;
  detail?: string;
}

export interface BioPredictionReport {
  protein_id: string;
  organism: string;
  sequence_length: number;
  model: string;
  model_version: string;
  predictions: GoPredictionRecord[];
  evidence: BioEvidenceItem[];
  evidence_note: string;
  status: 'completed';
  limitations: string[];
}

export interface BioTestMetrics {
  organism: string;
  n_proteins: number;
  n_go_labels: number;
  threshold: number;
  micro_precision: number;
  micro_recall: number;
  micro_f1: number;
  macro_f1: number;
  micro_aupr: number;
  macro_aupr: number;
  fmax: number;
  homology_exclusion_enabled?: boolean;
}

export interface BioAspectMetricRow {
  aspect: GoAspect;
  n_terms: number;
  threshold_from_validation: number;
  micro_precision: number;
  micro_recall: number;
  micro_f1: number;
  macro_f1: number;
  micro_aupr: number;
  macro_aupr: number;
  fmax: number;
}

export interface BioCalibrationSummary {
  expected_calibration_error: number;
  brier_score: number;
}

export interface BioBootstrapSummary {
  mean: number;
  ci_2_5: number;
  ci_97_5: number;
  n_bootstrap: number;
}

export interface BioReleaseManifest {
  project: string;
  model_name: string;
  checkpoint_type: string;
  qwen_integrated: boolean;
  organism_training: string;
  external_species_protocol: string;
  artifacts: string[];
  scientific_warning: string;
}

export interface BioAblationEntry {
  id: string;
  change: string;
  tests: string;
}

export interface ProteinRecord {
  accession: string;
  proteinName: string;
  geneSymbol: string;
  organism: string;
  taxonId: number | null;
  length: number;
  sequence: string;
  functionComment: string;
  pdbIds: string[];
  goAnnotations: BioEvidenceItem[];
  retrievedAt: string;
}

export interface BioAssistantRecommendation {
  candidateId: string;
  candidateName: string;
  rationale: string;
}

export interface BioInterpretResponse {
  interpretation: string;
  databaseSummary: string;
  modelPredictionNote: string;
  candidateRecommendations: BioAssistantRecommendation[];
  evidenceGaps: string[];
  limitations: string[];
}

export interface BioAssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  timestamp: string;
  question?: string;
  targetPdbId?: string;
  proteinAccession?: string;
  response?: BioInterpretResponse;
  error?: string;
}

export interface BioIntelState {
  activeAccession: string;
  humanMetrics: BioTestMetrics | null;
  mouseMetrics: BioTestMetrics | null;
  aspectMetrics: BioAspectMetricRow[];
  calibration: BioCalibrationSummary | null;
  bootstrap: BioBootstrapSummary | null;
  releaseManifest: BioReleaseManifest | null;
  predictionReports: BioPredictionReport[];
  assistantHistory: BioAssistantMessage[];
  lastImportedFile: string | null;
}

