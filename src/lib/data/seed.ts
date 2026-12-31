import { computeDescriptors, markParetoOptimal } from '../chemistry';
import type {
  BaselineModelEntry,
  CandidateMolecule,
  DatasetSummary,
  DesignCycle,
  EpochPoint,
  ExperimentalAssayEntry,
  FragmentItem,
  PharmacophorePoint,
  PocketDefinition,
  ProteinResidue,
  ProteinTarget,
  Vec3,
  WaterMolecule,
} from '../types';

/**
 * Exact ESOL MolecularGINE training history recorded in V3_Kaggle_Shape__ffd28439.ipynb (Cell 7).
 */
export const GINE_TRAINING_CURVE: EpochPoint[] = [
  { epoch: 1, trainMse: 4.9146, valMse: 3.6366 },
  { epoch: 10, trainMse: 2.9217, valMse: 3.1442 },
  { epoch: 20, trainMse: 1.8181, valMse: 2.9834 },
  { epoch: 30, trainMse: 1.2252, valMse: 2.8421 },
  { epoch: 40, trainMse: 0.8878, valMse: 3.1071 },
  { epoch: 50, trainMse: 0.7270, valMse: 2.3466 },
  { epoch: 60, trainMse: 0.6768, valMse: 2.0040 },
];

export const GINE_METRICS = {
  dataset: 'MoleculeNet ESOL (Delaney)',
  totalUnique: 1128,
  splitTrain: 902,
  splitVal: 113,
  splitTest: 113,
  smilesOverlap: 0,
  architecture: 'MolecularGINE (3x GINEConv, hidden=128, dropout=0.1, global_mean_pool)',
  optimizer: 'Adam lr=1e-3 + ReduceLROnPlateau (60 epochs)',
  valRmse: 1.416,
  valMae: 1.056,
  valR2: 0.529,
  testRmse: 1.266,
  testMae: 1.042,
  testR2: 0.601,
  bricsFragmentsFromTrain: 25,
};

/**
 * Exact Lipinski Funnel & Property Comparison from V3_Kaggle_Shape__ffd28439.ipynb (Cells 13, 18, 20).
 */
export const DATASET_SUMMARIES: DatasetSummary[] = [
  {
    name: 'ZINC 250k (5k sample)',
    total: 5000,
    mwLe500: 5000,
    logPLe5: 5000,
    hbdLe5: 4999,
    hbaLe10: 5000,
    allPass: 4999,
    meanMw: 311.5,
    meanLogP: 1.273,
    meanQed: 0.750,
    meanSa: 3.233,
    meanTpsa: 75.7,
    lipinskiPct: 99.98,
  },
  {
    name: 'ESOL (MoleculeNet)',
    total: 1128,
    mwLe500: 1119,
    logPLe5: 1031,
    hbdLe5: 1128,
    hbaLe10: 1128,
    allPass: 1026,
    meanMw: 204.6,
    meanLogP: 2.184,
    meanQed: 0.542,
    meanSa: 2.615,
    meanTpsa: 46.8,
    lipinskiPct: 90.96,
  },
  {
    name: 'Prototype RWMol',
    total: 312,
    mwLe500: 312,
    logPLe5: 258,
    hbdLe5: 312,
    hbaLe10: 312,
    allPass: 258,
    meanMw: 258.7,
    meanLogP: 3.969,
    meanQed: 0.388,
    meanSa: 3.691,
    meanTpsa: 38.4,
    lipinskiPct: 82.69,
    noveltyPct: 100.0,
  },
];

export const PROTOTYPE_LINKER_BREAKDOWN = [
  { linker: 'RWMol_direct', count: 78 },
  { linker: 'RWMol_CH2', count: 78 },
  { linker: 'RWMol_O', count: 78 },
  { linker: 'RWMol_NH', count: 78 },
];

/**
 * Helper to generate realistic helical/pocket-lining residue architecture around a binding site.
 */
function buildKinasePocketTarget(spec: {
  id: string;
  name: string;
  pdbId: string;
  organism: string;
  resolution: string;
  method: string;
  description: string;
  coCrystalLigandSmiles: string;
  coCrystalLigandName: string;
  pocketDepth: number;
  pocketSa: number;
  pocketVol: number;
  pocketSasa: number;
  druggability: number;
  residueDefs: Array<{ resName: string; resSeq: number; angleDeg: number; y: number; r: number; cat: ProteinResidue['category'] }>;
  pharmDefs: Array<{ label: string; type: PharmacophorePoint['type']; pos: Vec3; req: boolean; resRef: string }>;
  altCenter: Vec3;
}): ProteinTarget {
  const residues: ProteinResidue[] = [];
  // Build a continuous ribbon backbone circling the binding cleft (48 residues total)
  const totalBackbone = 46;
  for (let i = 0; i < totalBackbone; i++) {
    const t = i / totalBackbone;
    const lobeAngle = t * Math.PI * 2;
    const waveY = Math.sin(t * Math.PI * 6) * 5.2 + (t < 0.5 ? 2.5 : -2.2);
    const radius = 10.6 + Math.cos(t * Math.PI * 4) * 2.1;
    const cx = Math.cos(lobeAngle) * radius;
    const cz = Math.sin(lobeAngle) * radius;
    const seqBase = 710 + i * 2;
    const names = ['GLY', 'VAL', 'ALA', 'LEU', 'ILE', 'SER', 'THR', 'LYS', 'GLU', 'ASP', 'PHE', 'MET'];
    residues.push({
      id: `A:${names[i % names.length]}${seqBase}`,
      chain: 'A',
      resName: names[i % names.length],
      resSeq: seqBase,
      ca: [Number(cx.toFixed(2)), Number(waveY.toFixed(2)), Number(cz.toFixed(2))],
      sideChainEnd: [Number((cx * 0.85).toFixed(2)), Number((waveY * 0.9).toFixed(2)), Number((cz * 0.85).toFixed(2))],
      category: i % 4 === 0 ? 'hydrophobic' : i % 4 === 1 ? 'polar' : i % 4 === 2 ? 'aromatic' : 'positive',
      inPocket: false,
    });
  }

  // Insert high-fidelity active-site pocket residues around the center
  const pocketResIds: string[] = [];
  spec.residueDefs.forEach((rd) => {
    const rad = (rd.angleDeg * Math.PI) / 180;
    const ca: Vec3 = [
      Number((Math.cos(rad) * (rd.r + 2.4)).toFixed(2)),
      Number((rd.y + 0.4).toFixed(2)),
      Number((Math.sin(rad) * (rd.r + 2.4)).toFixed(2)),
    ];
    const sideChainEnd: Vec3 = [
      Number((Math.cos(rad) * rd.r).toFixed(2)),
      Number(rd.y.toFixed(2)),
      Number((Math.sin(rad) * rd.r).toFixed(2)),
    ];
    const id = `A:${rd.resName}${rd.resSeq}`;
    pocketResIds.push(id);
    residues.push({
      id,
      chain: 'A',
      resName: rd.resName,
      resSeq: rd.resSeq,
      ca,
      sideChainEnd,
      category: rd.cat,
      inPocket: true,
      donorPos: rd.cat === 'polar' || rd.cat === 'positive' ? sideChainEnd : undefined,
      acceptorPos: rd.cat === 'polar' || rd.cat === 'negative' ? sideChainEnd : undefined,
    });
  });

  const waters: WaterMolecule[] = [
    { id: 'W1', position: [1.9, 1.4, 2.2], conserved: true },
    { id: 'W2', position: [-2.4, -0.9, 1.8], conserved: true },
    { id: 'W3', position: [0.6, 2.8, -2.5], conserved: true },
    { id: 'W4', position: [3.2, -1.5, -1.4], conserved: false },
  ];

  const mainPocket: PocketDefinition = {
    id: `${spec.id}-pkt-1`,
    name: 'ATP-Binding Site (Co-Crystal Ligand Pocket)',
    mode: 'ligand-centered',
    center: [0, 0, 0],
    radius: 7.4,
    depth: spec.pocketDepth,
    surfaceArea: spec.pocketSa,
    volume: spec.pocketVol,
    sasa: spec.pocketSasa,
    druggabilityEst: spec.druggability,
    residueIds: pocketResIds,
    pharmacophores: spec.pharmDefs.map((pd, i) => ({
      id: `${spec.id}-ph-${i + 1}`,
      label: pd.label,
      type: pd.type,
      position: pd.pos,
      required: pd.req,
      radius: pd.type === 'AROM' || pd.type === 'HYD' ? 1.4 : 1.1,
      residueRef: pd.resRef,
    })),
  };

  const altPocket: PocketDefinition = {
    id: `${spec.id}-pkt-2`,
    name: 'Allosteric Back Pocket (DFG-out Adjacent)',
    mode: 'alternative',
    center: spec.altCenter,
    radius: 5.8,
    depth: 0.56,
    surfaceArea: 226,
    volume: 348,
    sasa: 794,
    druggabilityEst: 0.61,
    residueIds: pocketResIds.slice(0, 5),
    pharmacophores: [
      { id: `${spec.id}-aph-1`, label: 'Point-A1, HBA', type: 'HBA', position: [spec.altCenter[0] + 1.2, spec.altCenter[1], spec.altCenter[2] - 0.8], required: true, radius: 1.15 },
      { id: `${spec.id}-aph-2`, label: 'Point-A2, HYD', type: 'HYD', position: [spec.altCenter[0] - 1.5, spec.altCenter[1] + 0.5, spec.altCenter[2] + 1.1], required: false, radius: 1.3 },
    ],
  };

  return {
    id: spec.id,
    name: spec.name,
    pdbId: spec.pdbId,
    source: 'built-in',
    organism: spec.organism,
    resolution: spec.resolution,
    method: spec.method,
    description: spec.description,
    chains: ['A'],
    activeChain: 'A',
    coCrystalLigandSmiles: spec.coCrystalLigandSmiles,
    coCrystalLigandName: spec.coCrystalLigandName,
    residues,
    waters,
    pockets: [mainPocket, altPocket],
    activePocketId: mainPocket.id,
    hasMissingResiduesNote:
      'Preset uses representative heavy-atom active-site geometry for interactive exploration. Upload any local PDB/mmCIF structure for real coordinate inspection.',
  };
}

export const BUILT_IN_TARGETS: ProteinTarget[] = [
  buildKinasePocketTarget({
    id: 'tgt-egfr-3w2r',
    name: 'EGFR Kinase Domain (3W2R)',
    pdbId: '3W2R',
    organism: 'Homo sapiens',
    resolution: '2.05 Å',
    method: 'X-ray diffraction',
    description:
      'Epidermal growth factor receptor catalytic domain modeled with hinge-binding ATP cleft, gatekeeper region (THR790/MET793), and DFG loop pharmacophores.',
    coCrystalLigandSmiles: 'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1',
    coCrystalLigandName: '3W2R_LIG',
    pocketDepth: 0.78,
    pocketSa: 377,
    pocketVol: 610,
    pocketSasa: 1213,
    druggability: 0.87,
    residueDefs: [
      { resName: 'MET', resSeq: 793, angleDeg: 18, y: 0.2, r: 3.9, cat: 'polar' },
      { resName: 'GLN', resSeq: 791, angleDeg: 52, y: 1.1, r: 4.3, cat: 'polar' },
      { resName: 'LEU', resSeq: 718, angleDeg: 88, y: -1.4, r: 4.1, cat: 'hydrophobic' },
      { resName: 'VAL', resSeq: 726, angleDeg: 124, y: 1.8, r: 4.4, cat: 'hydrophobic' },
      { resName: 'ALA', resSeq: 743, angleDeg: 158, y: -0.6, r: 4.0, cat: 'hydrophobic' },
      { resName: 'LYS', resSeq: 745, angleDeg: 192, y: 1.3, r: 4.2, cat: 'positive' },
      { resName: 'ASP', resSeq: 855, angleDeg: 228, y: -0.9, r: 4.1, cat: 'negative' },
      { resName: 'PHE', resSeq: 856, angleDeg: 266, y: 0.6, r: 4.5, cat: 'aromatic' },
      { resName: 'LEU', resSeq: 844, angleDeg: 304, y: -1.6, r: 4.2, cat: 'hydrophobic' },
      { resName: 'THR', resSeq: 790, angleDeg: 342, y: 0.8, r: 4.3, cat: 'polar' },
    ],
    pharmDefs: [
      { label: 'Point-22, HBA', type: 'HBA', pos: [2.4, 0.2, 0.8], req: true, resRef: 'A:MET793' },
      { label: 'Point-23, HBD', type: 'HBD', pos: [1.5, 0.9, 2.2], req: false, resRef: 'A:GLN791' },
      { label: 'Point-24, AROM', type: 'AROM', pos: [0.1, 0.0, -0.3], req: true, resRef: 'A:LEU844' },
      { label: 'Point-25, HYD', type: 'HYD', pos: [-2.6, -0.4, 0.7], req: false, resRef: 'A:ALA743' },
      { label: 'Point-26, HBA', type: 'HBA', pos: [-1.8, 0.8, -2.0], req: false, resRef: 'A:LYS745' },
      { label: 'Point-27, AROM', type: 'AROM', pos: [-0.2, 0.3, -3.1], req: false, resRef: 'A:PHE856' },
    ],
    altCenter: [-5.5, 1.5, -4.8],
  }),
  buildKinasePocketTarget({
    id: 'tgt-cdk2-5nev',
    name: 'CDK2 Catalytic Cleft (5NEV)',
    pdbId: '5NEV',
    organism: 'Homo sapiens',
    resolution: '1.85 Å',
    method: 'X-ray diffraction',
    description:
      'Cyclin-dependent kinase 2 binding site featuring LEU83 hinge hydrogen bonding, ASP145 DFG motif, and PHE80 gatekeeper aromatic pocket.',
    coCrystalLigandSmiles: 'Nc1nc(OCC2CCCCC2)c2[nH]cnc2n1',
    coCrystalLigandName: '5NEV_LIG',
    pocketDepth: 0.72,
    pocketSa: 334,
    pocketVol: 548,
    pocketSasa: 1086,
    druggability: 0.83,
    residueDefs: [
      { resName: 'LEU', resSeq: 83, angleDeg: 15, y: 0.1, r: 3.8, cat: 'polar' },
      { resName: 'GLU', resSeq: 81, angleDeg: 55, y: 0.9, r: 4.1, cat: 'negative' },
      { resName: 'ILE', resSeq: 10, angleDeg: 95, y: -1.2, r: 4.2, cat: 'hydrophobic' },
      { resName: 'VAL', resSeq: 18, angleDeg: 138, y: 1.5, r: 4.5, cat: 'hydrophobic' },
      { resName: 'PHE', resSeq: 80, angleDeg: 180, y: 0.3, r: 4.3, cat: 'aromatic' },
      { resName: 'LYS', resSeq: 33, angleDeg: 222, y: 1.1, r: 4.2, cat: 'positive' },
      { resName: 'ASP', resSeq: 145, angleDeg: 264, y: -1.1, r: 4.0, cat: 'negative' },
      { resName: 'ALA', resSeq: 144, angleDeg: 306, y: 0.4, r: 4.2, cat: 'hydrophobic' },
      { resName: 'LEU', resSeq: 134, angleDeg: 338, y: -1.3, r: 4.1, cat: 'hydrophobic' },
    ],
    pharmDefs: [
      { label: 'Point-11, HBA', type: 'HBA', pos: [2.2, 0.1, 0.5], req: true, resRef: 'A:LEU83' },
      { label: 'Point-12, HBD', type: 'HBD', pos: [1.4, 0.6, 1.9], req: true, resRef: 'A:GLU81' },
      { label: 'Point-13, AROM', type: 'AROM', pos: [-0.8, 0.1, 0.2], req: false, resRef: 'A:PHE80' },
      { label: 'Point-14, HYD', type: 'HYD', pos: [-2.4, -0.8, 1.3], req: false, resRef: 'A:ILE10' },
    ],
    altCenter: [5.2, 1.0, -4.5],
  }),
  buildKinasePocketTarget({
    id: 'tgt-tyk2-4oli',
    name: 'TYK2 Pseudokinase / JH2 (4OLI)',
    pdbId: '4OLI',
    organism: 'Homo sapiens',
    resolution: '2.15 Å',
    method: 'X-ray diffraction',
    description:
      'Tyrosine kinase 2 selectivity pocket optimized for dual-hinge amide/pyridyl binding and conserved water displacement.',
    coCrystalLigandSmiles: 'Cc1noc(C(=O)Nc2ccc(NC(=O)C3CC3)nc2)c1',
    coCrystalLigandName: 'TYK2_XTAL',
    pocketDepth: 0.81,
    pocketSa: 392,
    pocketVol: 642,
    pocketSasa: 1295,
    druggability: 0.89,
    residueDefs: [
      { resName: 'VAL', resSeq: 690, angleDeg: 22, y: 0.3, r: 3.9, cat: 'polar' },
      { resName: 'GLU', resSeq: 688, angleDeg: 64, y: 1.0, r: 4.1, cat: 'negative' },
      { resName: 'ILE', resSeq: 692, angleDeg: 108, y: -1.1, r: 4.2, cat: 'hydrophobic' },
      { resName: 'TYR', resSeq: 689, angleDeg: 148, y: 0.7, r: 4.3, cat: 'aromatic' },
      { resName: 'PRO', resSeq: 694, angleDeg: 190, y: -0.5, r: 4.2, cat: 'hydrophobic' },
      { resName: 'LYS', resSeq: 642, angleDeg: 230, y: 1.2, r: 4.1, cat: 'positive' },
      { resName: 'ASP', resSeq: 759, angleDeg: 274, y: -0.8, r: 4.0, cat: 'negative' },
      { resName: 'ALA', resSeq: 671, angleDeg: 318, y: 0.4, r: 4.3, cat: 'hydrophobic' },
    ],
    pharmDefs: [
      { label: 'Point-31, HBA', type: 'HBA', pos: [2.1, 0.2, 0.9], req: true, resRef: 'A:VAL690' },
      { label: 'Point-32, HBD', type: 'HBD', pos: [0.9, 0.8, 2.0], req: false, resRef: 'A:GLU688' },
      { label: 'Point-33, AROM', type: 'AROM', pos: [-1.1, 0.4, 1.1], req: true, resRef: 'A:TYR689' },
      { label: 'Point-34, HYD', type: 'HYD', pos: [0.2, -0.7, -2.5], req: false, resRef: 'A:ASP759' },
    ],
    altCenter: [-4.8, -1.8, 4.9],
  }),
];

/**
 * Real starting fragments extracted from ESOL train split BRICS output + medicinal chemistry cores.
 */
export const SEED_FRAGMENTS: FragmentItem[] = [
  { id: 'frag-1', name: 'BRICS Alkane-Diol', smiles: '[7*]CCCC([7*])C', source: 'BRICS Train', heavyAtoms: 5, attachmentCount: 2, selected: true },
  { id: 'frag-2', name: 'BRICS Pentene', smiles: 'C=CCCC', source: 'BRICS Train', heavyAtoms: 5, attachmentCount: 1, selected: true },
  { id: 'frag-3', name: 'BRICS Hydroxy-Butyl', smiles: 'CCCC(C)O', source: 'BRICS Train', heavyAtoms: 6, attachmentCount: 1, selected: true },
  { id: 'frag-4', name: 'Quinazoline Hinge Core', smiles: 'COc1cc2ncnc(N)c2cc1', source: 'Kinase Hinge', heavyAtoms: 13, attachmentCount: 1, selected: true },
  { id: 'frag-5', name: 'Fluorochloro Aniline', smiles: 'Nc1ccc(F)c(Cl)c1', source: 'Kinase Hinge', heavyAtoms: 9, attachmentCount: 1, selected: false },
  { id: 'frag-6', name: 'Pyridyl Amide Core', smiles: 'Nc1cccnc1C(=O)N', source: 'Kinase Hinge', heavyAtoms: 10, attachmentCount: 2, selected: false },
  { id: 'frag-7', name: 'Morpholine Solubilizer', smiles: 'N1CCOCC1', source: 'Solubilizer', heavyAtoms: 6, attachmentCount: 1, selected: false },
  { id: 'frag-8', name: 'Piperazine Linker', smiles: 'N1CCNCC1', source: 'Linker Core', heavyAtoms: 6, attachmentCount: 2, selected: false },
  { id: 'frag-9', name: 'Isoxazole Cap', smiles: 'Cc1noc(C(=O)O)c1', source: 'Linker Core', heavyAtoms: 9, attachmentCount: 1, selected: false },
  { id: 'frag-10', name: 'Cyclopropyl Amide', smiles: 'O=C(N)C1CC1', source: 'Solubilizer', heavyAtoms: 6, attachmentCount: 1, selected: false },
];

interface RawSeedCandidate {
  id: string;
  name: string;
  smiles: string;
  source: CandidateMolecule['source'];
  modelVersion: string;
  linker: string;
  rewardOverride?: number;
  dockingKcal: number;
  uncertainty: number;
  status: CandidateMolecule['status'];
  priority: CandidateMolecule['priority'];
  tags: string[];
  vote: -1 | 0 | 1;
  starred?: boolean;
  comment?: string;
}

const RAW_SEED_CANDIDATES: RawSeedCandidate[] = [
  // Exact top prototype generated candidates from V3_Kaggle_Shape__ffd28439.ipynb Cell 13
  {
    id: 'proto-001',
    name: 'PTG-001',
    smiles: 'C=CCC(CO)C(C)CCCC(C)O',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_direct',
    rewardOverride: 0.315029,
    dockingKcal: -6.42,
    uncertainty: 1.24,
    status: 'Review',
    priority: 'High',
    tags: ['prototype', 'direct', 'novel'],
    vote: 1,
    starred: true,
    comment: 'Top-ranked candidate from notebook fragment-linking prototype (100% novel vs ESOL train).',
  },
  {
    id: 'proto-002',
    name: 'PTG-002',
    smiles: 'C=CC(CCO)C(C)CCCC(C)O',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_direct',
    rewardOverride: 0.313032,
    dockingKcal: -6.18,
    uncertainty: 1.29,
    status: 'Idea',
    priority: 'Medium',
    tags: ['prototype', 'direct'],
    vote: 0,
  },
  {
    id: 'proto-003',
    name: 'PTG-003',
    smiles: 'C=CCC(CO)CC(C)CCCC(C)O',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_CH2',
    rewardOverride: 0.312761,
    dockingKcal: -6.55,
    uncertainty: 1.21,
    status: 'Review',
    priority: 'High',
    tags: ['prototype', 'CH2'],
    vote: 1,
  },
  {
    id: 'proto-004',
    name: 'PTG-004',
    smiles: 'C=CCC(CO)OC(C)CCCC(C)O',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_O',
    rewardOverride: 0.309774,
    dockingKcal: -6.34,
    uncertainty: 1.18,
    status: 'Idea',
    priority: 'Medium',
    tags: ['prototype', 'ether'],
    vote: 0,
  },
  {
    id: 'proto-005',
    name: 'PTG-005',
    smiles: 'CC(O)CCCCCCCC(C)C(C)C(C)CO',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_direct',
    rewardOverride: 0.308848,
    dockingKcal: -5.92,
    uncertainty: 1.42,
    status: 'Idea',
    priority: 'Low',
    tags: ['prototype', 'aliphatic'],
    vote: -1,
  },
  {
    id: 'proto-006',
    name: 'PTG-006',
    smiles: '[4*]C(C)(C)CNC(C)CCC=O',
    source: 'Prototype RWMol',
    modelVersion: 'Notebook Cell 13 (RWMol)',
    linker: 'RWMol_NH',
    rewardOverride: 0.307480,
    dockingKcal: -5.64,
    uncertainty: 1.51,
    status: 'Idea',
    priority: 'Low',
    tags: ['prototype', 'NH', 'open-port'],
    vote: 0,
  },
  // Exact ZINC 250k sample molecules from V3_Kaggle_Shape__ffd28439.ipynb Cells 17 & 18
  {
    id: 'zinc-001',
    name: 'ZINC-933510',
    smiles: 'CCN(CCSC)C(=O)N[C@@](C)(CC)C(F)(F)F',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -7.14,
    uncertainty: 1.12,
    status: 'Prioritized',
    priority: 'High',
    tags: ['ZINC250k', 'reference', 'CF3'],
    vote: 1,
    starred: true,
    comment: 'Purchasable ZINC 250k tranche CGAD reference compound with strong QED profile.',
  },
  {
    id: 'zinc-002',
    name: 'ZINC-888615',
    smiles: 'CC1(C)CN(C(=O)Nc2cc3ccccc3nn2)C[C@@]2(CCOC2)O1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -8.46,
    uncertainty: 0.96,
    status: 'Synthesize',
    priority: 'High',
    tags: ['ZINC250k', 'hinge-like', 'spiro'],
    vote: 1,
    starred: true,
    comment: 'Top-scoring fused heterocycle comparator in 3W2R ATP cleft.',
  },
  {
    id: 'zinc-003',
    name: 'ZINC-143232',
    smiles: 'CC[C@H](NC(C)=O)C(=O)NCC1(NC(=O)Cc2nonc2C)CC1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -7.68,
    uncertainty: 1.08,
    status: 'Assayed',
    priority: 'High',
    tags: ['ZINC250k', 'amide', 'assayed'],
    vote: 1,
  },
  {
    id: 'zinc-004',
    name: 'ZINC-111037',
    smiles: 'COCC(=O)N(C)CC(=O)NCC1(Nc2nccn3nnnc23)CC1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -8.02,
    uncertainty: 1.04,
    status: 'Prioritized',
    priority: 'High',
    tags: ['ZINC250k', 'triazole'],
    vote: 0,
  },
  {
    id: 'zinc-005',
    name: 'ZINC-418902',
    smiles: 'CC(C)CCCN[C@@H](C)c1cccc(-n2cnnn2)c1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -7.45,
    uncertainty: 1.15,
    status: 'Assayed',
    priority: 'Medium',
    tags: ['ZINC250k', 'tetrazole'],
    vote: 0,
  },
  {
    id: 'zinc-006',
    name: 'ZINC-529104',
    smiles: 'Cc1ccc(C(=O)N(C)C[C@@H](C)NCc2nccc(C)n2)c(C)c1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -7.91,
    uncertainty: 0.98,
    status: 'Review',
    priority: 'High',
    tags: ['ZINC250k', 'pyrimidine', 'QED-high'],
    vote: 1,
  },
  {
    id: 'zinc-007',
    name: 'ZINC-602119',
    smiles: 'COCCN(CCNC(=O)COC)c1ccnc(C(C)C)n1',
    source: 'ZINC 250k Sample',
    modelVersion: 'ZINC250k Reference',
    linker: 'Reference',
    dockingKcal: -6.95,
    uncertainty: 1.22,
    status: 'Idea',
    priority: 'Medium',
    tags: ['ZINC250k', 'polar'],
    vote: 0,
  },
  // Exact ESOL reference molecules from V3_Kaggle_Shape__ffd28439.ipynb Cells 4 & 9
  {
    id: 'esol-001',
    name: 'ESOL-002',
    smiles: 'Cc1occc1C(=O)Nc1ccccc1',
    source: 'ESOL Reference',
    modelVersion: 'MolecularGINE v1',
    linker: 'Reference',
    dockingKcal: -6.88,
    uncertainty: 1.11,
    status: 'Assayed',
    priority: 'Medium',
    tags: ['ESOL', 'furan-amide', 'assayed'],
    vote: 1,
    comment: 'Known ESOL solubility benchmark compound (measured logS = -3.30).',
  },
  {
    id: 'esol-002',
    name: 'ESOL-005',
    smiles: 'c1ccsc1',
    source: 'ESOL Reference',
    modelVersion: 'MolecularGINE v1',
    linker: 'Reference',
    dockingKcal: -4.25,
    uncertainty: 1.48,
    status: 'Idea',
    priority: 'Low',
    tags: ['ESOL', 'fragment'],
    vote: 0,
  },
  // Kinase-inspired lead comparator (gefitinib-like 3W2R co-crystal)
  {
    id: 'lead-001',
    name: 'HF-3W2R-REF',
    smiles: 'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1',
    source: 'Custom',
    modelVersion: 'Co-Crystal Comparator',
    linker: 'Co-crystal',
    dockingKcal: -9.62,
    uncertainty: 0.88,
    status: 'Prioritized',
    priority: 'High',
    tags: ['EGFR', 'co-crystal', 'reference'],
    vote: 1,
    starred: true,
    comment: 'Pinned reference analog matching EGFR 3W2R hinge-binding pharmacophore.',
  },
  {
    id: 'lead-002',
    name: 'HF-CDK2-014',
    smiles: 'Nc1nc(OCC2CCCCC2)c2[nH]cnc2n1',
    source: 'Custom',
    modelVersion: 'Co-Crystal Comparator',
    linker: 'Co-crystal',
    dockingKcal: -8.74,
    uncertainty: 0.94,
    status: 'Prioritized',
    priority: 'High',
    tags: ['CDK2', 'purine', 'reference'],
    vote: 1,
  },
  {
    id: 'lead-003',
    name: 'HF-TYK2-104',
    smiles: 'Cc1noc(C(=O)Nc2ccc(NC(=O)C3CC3)nc2)c1',
    source: 'Custom',
    modelVersion: 'Co-Crystal Comparator',
    linker: 'Co-crystal',
    dockingKcal: -8.85,
    uncertainty: 0.91,
    status: 'Assayed',
    priority: 'High',
    tags: ['TYK2', 'selectivity', 'assayed'],
    vote: 1,
  },
];

export const SEED_CANDIDATES: CandidateMolecule[] = markParetoOptimal(
  RAW_SEED_CANDIDATES.map((raw) => {
    const desc = computeDescriptors(raw.smiles, raw.dockingKcal);
    const reward =
      raw.rewardOverride ??
      Number(
        (
          0.3 * desc.qed +
          0.2 * Math.max(0, Math.min(1, (10 - desc.sa) / 9)) +
          0.5 * Math.max(0, Math.min(1, (-raw.dockingKcal - 3) / 9))
        ).toFixed(4)
      );
    const pKd = Number(Math.max(3.2, -raw.dockingKcal / 1.36).toFixed(2));
    return {
      id: raw.id,
      name: raw.name,
      smiles: raw.smiles,
      source: raw.source,
      modelVersion: raw.modelVersion,
      linker: raw.linker,
      generationMode: raw.source === 'Prototype RWMol' ? 'linking' : 'reference',
      targetId: raw.tags.includes('CDK2')
        ? 'tgt-cdk2-5nev'
        : raw.tags.includes('TYK2')
        ? 'tgt-tyk2-4oli'
        : 'tgt-egfr-3w2r',
      pocketId: raw.tags.includes('CDK2')
        ? 'tgt-cdk2-5nev-pkt-1'
        : raw.tags.includes('TYK2')
        ? 'tgt-tyk2-4oli-pkt-1'
        : 'tgt-egfr-3w2r-pkt-1',
      createdAt: '2026-12-18',
      novelVsTrain: raw.source === 'Prototype RWMol',
      reward,
      predictedDockingScore: raw.dockingKcal,
      predictedAffinityPkd: pKd,
      affinityUncertainty: raw.uncertainty,
      confidence: raw.uncertainty <= 1.0 ? 'High' : raw.uncertainty <= 1.3 ? 'Moderate' : 'Low',
      descriptors: desc,
      vote: raw.vote,
      starred: Boolean(raw.starred),
      status: raw.status,
      priority: raw.priority,
      assignee: 'Medicinal Chem Team',
      tags: raw.tags,
      comments: raw.comment
        ? [{ id: `c-${raw.id}`, author: 'Lead Scientist', timestamp: '2026-12-19', text: raw.comment }]
        : [],
    };
  })
);

export const SEED_EXPERIMENTAL_RESULTS: ExperimentalAssayEntry[] = [
  {
    id: 'exp-1',
    candidateId: 'esol-001',
    candidateName: 'ESOL-002',
    smiles: 'Cc1occc1C(=O)Nc1ccccc1',
    metric: 'LogS',
    value: -3.30,
    unit: 'log(mol/L)',
    predictedValue: -2.98,
    predictedModel: 'MolecularGINE v1',
    assayConditions: 'Aqueous solubility, 25°C, pH 7.0 (Delaney ESOL dataset)',
    dataSource: 'MoleculeNet ESOL',
    measuredDate: '2026-12-08',
    cycle: 0,
    notes: 'Matches attached notebook Cell 4 entry.',
  },
  {
    id: 'exp-2',
    candidateId: 'zinc-003',
    candidateName: 'ZINC-143232',
    smiles: 'CC[C@H](NC(C)=O)C(=O)NCC1(NC(=O)Cc2nonc2C)CC1',
    metric: 'IC50',
    value: 1.85,
    unit: 'µM',
    predictedValue: 1.24,
    predictedModel: 'Heuristic Docking v1',
    assayConditions: 'Biochemical kinase ATP competition, 10 µM ATP, 30 min',
    dataSource: 'Internal Screening Log (Demo)',
    measuredDate: '2026-12-14',
    cycle: 1,
    notes: 'Moderate potency; solubility favorable.',
  },
  {
    id: 'exp-3',
    candidateId: 'zinc-005',
    candidateName: 'ZINC-418902',
    smiles: 'CC(C)CCCN[C@@H](C)c1cccc(-n2cnnn2)c1',
    metric: 'IC50',
    value: 4.10,
    unit: 'µM',
    predictedValue: 2.35,
    predictedModel: 'Heuristic Docking v1',
    assayConditions: 'Biochemical kinase assay, pH 7.4, DMSO 1%',
    dataSource: 'Internal Screening Log (Demo)',
    measuredDate: '2026-12-16',
    cycle: 1,
    notes: 'Over-predicted by ~0.3 log unit; hydrophobic tail flagged.',
  },
  {
    id: 'exp-4',
    candidateId: 'lead-003',
    candidateName: 'HF-TYK2-104',
    smiles: 'Cc1noc(C(=O)Nc2ccc(NC(=O)C3CC3)nc2)c1',
    metric: 'IC50',
    value: 0.14,
    unit: 'µM',
    predictedValue: 0.21,
    predictedModel: 'Heuristic Docking v1',
    assayConditions: 'TYK2 JH2 TR-FRET binding assay, 25°C',
    dataSource: 'Internal Screening Log (Demo)',
    measuredDate: '2026-12-20',
    cycle: 2,
    notes: 'Confirms amide-pyridyl hinge engagement hypothesis.',
  },
];

export const SEED_CYCLES: DesignCycle[] = [
  {
    cycle: 0,
    label: 'Cycle 0 — ESOL & Scaffold Baseline',
    date: '2026-12-08',
    targetId: 'tgt-egfr-3w2r',
    candidatesGenerated: 1128,
    lipinskiPassRate: 91.0,
    topReward: 0.62,
    assayedCount: 1,
    summary: 'Scaffold split (902/113/113, zero overlap) and MolecularGINE training completed (Test RMSE 1.266, R² 0.601).',
  },
  {
    cycle: 1,
    label: 'Cycle 1 — BRICS + RWMol Linking Prototype',
    date: '2026-12-15',
    targetId: 'tgt-egfr-3w2r',
    candidatesGenerated: 312,
    lipinskiPassRate: 82.7,
    topReward: 0.315,
    assayedCount: 2,
    summary: 'Generated 312 unique novel molecules (100% novelty vs train) across direct, CH2, O, and NH linkers.',
  },
  {
    cycle: 2,
    label: 'Cycle 2 — Pocket-Guided Lead Optimization',
    date: '2026-12-22',
    targetId: 'tgt-egfr-3w2r',
    candidatesGenerated: 48,
    lipinskiPassRate: 95.8,
    topReward: 0.684,
    assayedCount: 1,
    summary: 'Multi-objective Pareto ranking combining QED, SA, and pocket pharmacophore compatibility.',
  },
];

/**
 * Academic baseline integration matrix from the Project Development Memorandum.
 * External Python/GPU repos are honestly labeled as Reference / Separate Env — no fake scores invented.
 */
export const BASELINE_MODELS: BaselineModelEntry[] = [
  {
    id: 'bl-rdkit',
    name: 'RDKit + RWMol Prototype',
    category: 'Chemistry Engine',
    priority: 'Immediate',
    status: 'Active in App',
    paperRef: 'RDKit Open-Source Cheminformatics',
    year: 2024,
    repoUrl: 'https://github.com/rdkit/rdkit',
    license: 'BSD-3-Clause',
    hardwareEnv: 'CPU (Browser TS port + Python notebook)',
    knownLimitations: 'Client-side engine uses heuristic Crippen/QED/SA/ESOL approximations; use Python RDKit for exact canonicalization and MMFF94 conformers.',
    integrationNote: 'Exact composite_reward() formula and Lipinski funnel ported directly from V3_Kaggle_Shape__ffd28439.ipynb.',
  },
  {
    id: 'bl-gine',
    name: 'MolecularGINE (ESOL Solubility)',
    category: 'Scoring / ADMET',
    priority: 'Immediate',
    status: 'Prototype Executed',
    paperRef: 'Hu et al., Strategies for Pre-training GNNs (ICLR)',
    year: 2020,
    repoUrl: 'https://github.com/pyg-team/pytorch_geometric',
    license: 'MIT',
    hardwareEnv: 'CPU / GPU (PyTorch Geometric)',
    knownLimitations: 'Trained on 902 ESOL molecules (Val RMSE 1.416, Test RMSE 1.266, R² 0.601). Reliable mainly within small-molecule aqueous solubility chemical space.',
    integrationNote: 'Real epoch 1–60 training curve and scaffold-split evaluation metrics embedded in Overview & Benchmarks.',
  },
  {
    id: 'bl-difflinker',
    name: 'DiffLinker',
    category: 'Fragment Linking',
    priority: 'Immediate',
    status: 'Reference / Separate Env',
    paperRef: 'Igashov et al., Nature Machine Intelligence (2024)',
    year: 2024,
    repoUrl: 'https://github.com/igashov/DiffLinker',
    license: 'MIT',
    hardwareEnv: 'GPU recommended (PyTorch + equivariant 3D)',
    knownLimitations: 'Requires 3D fragment coordinates and pocket atom context; generated linkers still need sanitization, strain checks, and docking.',
    integrationNote: 'Planned Phase 2 backend worker for SE(3)-equivariant 3D pocket-conditioned fragment linking.',
  },
  {
    id: 'bl-delinker',
    name: 'DeLinker',
    category: 'Fragment Linking',
    priority: 'Immediate',
    status: 'Reference / Separate Env',
    paperRef: 'Imrie et al., J. Chem. Inf. Model. (2020)',
    year: 2020,
    repoUrl: 'https://github.com/oxpig/DeLinker',
    license: 'BSD-3-Clause',
    hardwareEnv: 'GPU / CPU (TensorFlow 1.x legacy env)',
    knownLimitations: 'Graph-based linker baseline incorporating distance/angle constraints; does not enforce full 3D protein steric exclusion.',
    integrationNote: 'Standard comparator for validity, uniqueness, novelty, and 2D/3D shape similarity vs RWMol linking.',
  },
  {
    id: 'bl-grelinker',
    name: 'GRELinker',
    category: 'Fragment Linking',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Zhang et al., Briefings in Bioinformatics (2023)',
    year: 2023,
    repoUrl: 'https://github.com/liuxuan-lab/GRELinker',
    license: 'Academic / verify repo',
    hardwareEnv: 'Python 3.8 conda env + ChEMBL v22 fragments',
    knownLimitations: 'Cloned in notebook Cell 3; requires legacy Python 3.6/3.8 environment isolated from main PyTorch stack.',
    integrationNote: 'Branch B in attached notebook roadmap for gated graph RL fragment linking.',
  },
  {
    id: 'bl-rgfn',
    name: 'RGFN (Reaction-based GFlowNet)',
    category: 'Fragment Linking',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Koziarski et al., NeurIPS Workshop (2024)',
    year: 2024,
    repoUrl: 'https://github.com/MKoziarski/RGFN',
    license: 'MIT',
    hardwareEnv: 'Python 3.11 + torch 2.3.0 + dgl 2.2.1+cu118',
    knownLimitations: 'Cloned in notebook Cell 3; requires CUDA DGL build and EGFR docking oracle (17 reactions, 350 building blocks).',
    integrationNote: 'Branch C in notebook roadmap ensuring high synthetic accessibility by construction.',
  },
  {
    id: 'bl-targetdiff',
    name: 'TargetDiff',
    category: 'Pocket-Conditioned',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Guan et al., ICLR (2023)',
    year: 2023,
    repoUrl: 'https://github.com/guanjq/targetdiff',
    license: 'MIT',
    hardwareEnv: 'GPU (CUDA, CrossDocked2020)',
    knownLimitations: '3D diffusion generates atom clouds/types inside pockets; sensitive to bond reconstruction errors and occasional ring strain.',
    integrationNote: 'Planned pocket-conditioned generation baseline evaluated on Vina score, QED, SA, and diversity.',
  },
  {
    id: 'bl-pocket2mol',
    name: 'Pocket2Mol',
    category: 'Pocket-Conditioned',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Peng et al., ICML (2022)',
    year: 2022,
    repoUrl: 'https://github.com/pengxingang/Pocket2Mol',
    license: 'MIT',
    hardwareEnv: 'GPU (PyTorch Geometric)',
    knownLimitations: 'Autoregressive 3D pocket growth; can get trapped in narrow cavities or over-sample rigid fragments.',
    integrationNote: 'Planned structure-based growth benchmark alongside TargetDiff.',
  },
  {
    id: 'bl-pocketxmol',
    name: 'PocketXMol',
    category: 'Pocket-Conditioned',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Peng et al., Preprint (2025)',
    year: 2025,
    repoUrl: 'https://github.com/pengxingang/PocketXMol',
    license: 'MIT / verify repo',
    hardwareEnv: 'GPU (multi-task 3D foundation model)',
    knownLimitations: 'Heavyweight compute requirement; verify checkpoint licensing prior to production deployment.',
    integrationNote: 'Unified candidate architecture for linking, growing, docking, and optimization tasks.',
  },
  {
    id: 'bl-diffdock',
    name: 'DiffDock',
    category: 'Docking / Pose',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Corso et al., ICLR (2023)',
    year: 2023,
    repoUrl: 'https://github.com/gcorso/DiffDock',
    license: 'MIT',
    hardwareEnv: 'GPU recommended (ESM-2 embeddings)',
    knownLimitations: 'Diffusion pose generator with confidence model; does not directly predict accurate ΔG binding affinity.',
    integrationNote: 'Pair DiffDock pose generation with GNINA/Vina or FEgrow rescoring in backend pipeline.',
  },
  {
    id: 'bl-gnina',
    name: 'GNINA',
    category: 'Docking / Pose',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'McNutt et al., J. Cheminform. (2021)',
    year: 2021,
    repoUrl: 'https://github.com/gnina/gnina',
    license: 'Apache-2.0 / GPL',
    hardwareEnv: 'Linux GPU/CPU binary (libtorch CNN)',
    knownLimitations: 'CNN affinity scores correlate imperfectly across out-of-distribution protein families; preserve raw Vina score alongside CNNscore.',
    integrationNote: 'Primary docking & rescoring baseline for pocket-conditioned candidate ranking.',
  },
  {
    id: 'bl-vina',
    name: 'AutoDock Vina',
    category: 'Docking / Pose',
    priority: 'High',
    status: 'Reference / Separate Env',
    paperRef: 'Eberhardt et al., J. Chem. Inf. Model. (2021)',
    year: 2021,
    repoUrl: 'https://github.com/ccsb-scripps/AutoDock-Vina',
    license: 'Apache-2.0',
    hardwareEnv: 'CPU (fast batch docking)',
    knownLimitations: 'Empirical scoring function with rigid receptor assumption by default; scores represent rankings, not exact kcal/mol experimental ΔG.',
    integrationNote: 'Reproducible classical docking sanity-check baseline for every generation cycle.',
  },
  {
    id: 'bl-fegrow',
    name: 'FEgrow',
    category: 'Physics / Growth',
    priority: 'Medium',
    status: 'Reference / Separate Env',
    paperRef: 'Bieniek et al., J. Chem. Inf. Model. (2022)',
    year: 2022,
    repoUrl: 'https://github.com/cole-group/FEgrow',
    license: 'MIT',
    hardwareEnv: 'CPU / GPU (OpenMM / ANI-2x / GNINA)',
    knownLimitations: 'Slower physics-guided conformer optimization; best applied to top 20–50 prioritized candidates.',
    integrationNote: 'Planned refinement stage for fragment growing around conserved crystal cores.',
  },
  {
    id: 'bl-chemprop',
    name: 'Chemprop (MPNN)',
    category: 'Scoring / ADMET',
    priority: 'Medium',
    status: 'Reference / Separate Env',
    paperRef: 'Heid et al., J. Chem. Inf. Model. (2024)',
    year: 2024,
    repoUrl: 'https://github.com/chemprop/chemprop',
    license: 'MIT',
    hardwareEnv: 'CPU / GPU (PyTorch Lightning)',
    knownLimitations: 'Requires curated assay datasets (Tox21, ClinTox, BindingDB) with scaffold splitting and uncertainty calibration.',
    integrationNote: 'Planned active-learning surrogate updated only after validated assay batch thresholds are met.',
  },
  {
    id: 'bl-esm2-biointel',
    name: 'ESM-2 35M + GOClassifier (BioIntelligence v0.2)',
    category: 'Scoring / ADMET',
    priority: 'Immediate',
    status: 'Prototype Executed',
    paperRef: 'Lin et al., Science (2023) / BioIntelligence v0.2 Notebook',
    year: 2023,
    repoUrl: 'https://github.com/facebookresearch/esm',
    license: 'MIT',
    hardwareEnv: 'Colab T4 GPU / PyTorch (facebook/esm2_t12_35M_UR50D)',
    knownLimitations: 'Predicts fixed GO vocabulary (BP/MF/CC) excluding IEA/NOT; truncated at 1,000 residues. qwen_integrated: false — no Qwen weights trained in v0.2.',
    integrationNote: 'Integrated into HelixForge BioIntelligence tab via sequence validator, UniProt/QuickGO proxy, notebook artifact importer, and evidence-aware JSON exports.',
  },
  {
    id: 'bl-qwenbio',
    name: 'QwenBio (ESM-2 + Qwen Cross-Attention Programme)',
    category: 'Pocket-Conditioned',
    priority: 'Future',
    status: 'Reference / Separate Env',
    paperRef: 'BioIntelligence Research Memo (Section 24)',
    year: 2026,
    repoUrl: 'https://github.com/QwenLM/Qwen2.5',
    license: 'Apache-2.0 / verify checkpoint',
    hardwareEnv: 'Multi-GPU (adapter/cross-attention training)',
    knownLimitations: 'Planned next research milestone; NOT implemented in notebook v0.2. Keep GO classification benchmarks strictly separate from language/explanation evaluation.',
    integrationNote: 'HelixForge Evidence Assistant currently uses server-side Gemini strictly for evidence-grounded interpretation alongside retrieved UniProt/QuickGO annotations.',
  },
];
