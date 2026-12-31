import {
  compositeReward,
  computeDescriptors,
  markParetoOptimal,
  parseSmiles,
  round,
} from './chemistry';
import { buildDockedPose } from './protein';
import type {
  CandidateMolecule,
  FragmentItem,
  GenerationConfig,
  LinkerType,
  ProteinTarget,
} from './types';

const LINKER_SMILES_MAP: Record<LinkerType, string> = {
  RWMol_direct: '',
  RWMol_CH2: 'C',
  RWMol_O: 'O',
  RWMol_NH: 'N',
  RWMol_CO: 'C(=O)',
  RWMol_CH2CH2: 'CC',
  RWMol_amide: 'C(=O)N',
};

const GROW_R_GROUPS = [
  { label: 'Methyl', smi: 'C' },
  { label: 'Methoxy', smi: 'OC' },
  { label: 'Fluoro', smi: 'F' },
  { label: 'Chloro', smi: 'Cl' },
  { label: 'Hydroxyl', smi: 'O' },
  { label: 'Morpholine', smi: 'N1CCOCC1' },
  { label: 'Cyclopropyl', smi: 'C1CC1' },
  { label: 'Acetamide', smi: 'NC(=O)C' },
  { label: 'Cyano', smi: 'C#N' },
  { label: 'Trifluoromethyl', smi: 'C(F)(F)F' },
  { label: 'Pyrimidine', smi: 'c1nccnc1' },
  { label: 'Sulfonamide', smi: 'S(=O)(=O)N' },
];

const MERGE_CORES = [
  { label: 'Amide bridge', bridge: 'NC(=O)' },
  { label: 'Urea bridge', bridge: 'NC(=O)N' },
  { label: 'Ether bridge', bridge: 'CO' },
  { label: 'Piperazine bridge', bridge: 'N1CCN(CC1)' },
  { label: 'Methylene amine', bridge: 'CN' },
];

/**
 * Strip dummy attachment atoms like [7*], [4*], [1*] while keeping a clean valence-safe SMILES endpoint.
 */
export function cleanAttachmentSmiles(raw: string): string {
  return raw
    .replace(/\[\d+\*\]/g, '')
    .replace(/\*\d*/g, '')
    .replace(/\(\)/g, '')
    .replace(/^\-|\-$/g, '');
}

/**
 * Check if candidate SMILES parses cleanly with no syntax errors.
 */
export function isValidSmiles(smiles: string): boolean {
  return parseSmiles(smiles).valid;
}

/**
 * Generate a new batch of linked / grown / merged candidate molecules using deterministic
 * RWMol-style string graph assembly, scored by the composite reward function and pocket geometry.
 */
export function generateCandidates(
  fragments: FragmentItem[],
  config: GenerationConfig,
  existingSmiles: Set<string>,
  target: ProteinTarget
): CandidateMolecule[] {
  const pocket =
    target.pockets.find((p) => p.id === target.activePocketId) ?? target.pockets[0];
  const validFrags = fragments.filter((f) => isValidSmiles(f.smiles));
  if (validFrags.length === 0) return [];

  const generatedRaw: Array<{
    smiles: string;
    linker: string;
    parentA: string;
    parentB?: string;
    mode: 'linking' | 'growing' | 'merging';
  }> = [];

  const seen = new Set<string>(config.deduplicateNovel ? existingSmiles : []);

  const tryPush = (
    smiles: string,
    linker: string,
    parentA: string,
    parentB: string | undefined,
    mode: 'linking' | 'growing' | 'merging'
  ) => {
    const cleaned = smiles.trim();
    if (!cleaned || seen.has(cleaned)) return;
    if (!isValidSmiles(cleaned)) return;
    seen.add(cleaned);
    generatedRaw.push({ smiles: cleaned, linker, parentA, parentB, mode });
  };

  if (config.mode === 'linking') {
    const pool = validFrags.length >= 2 ? validFrags : [...validFrags, ...validFrags];
    const linkers = config.linkers.length > 0 ? config.linkers : (['RWMol_direct', 'RWMol_CH2', 'RWMol_O', 'RWMol_NH'] as LinkerType[]);

    for (let i = 0; i < pool.length; i++) {
      for (let j = i + 1; j < pool.length; j++) {
        const aRaw = cleanAttachmentSmiles(pool[i].smiles);
        const bRaw = cleanAttachmentSmiles(pool[j].smiles);
        if (!aRaw || !bRaw) continue;
        for (const lk of linkers) {
          const bridge = LINKER_SMILES_MAP[lk];
          const aEnd = aRaw[aRaw.length - 1];
          const bStart = bRaw[0];
          // Avoid generating chemically unstable peroxides (O-O), hydroxylamines (O-N), or hydrazines (N-N)
          if (bridge === '' && (aEnd === 'O' || aEnd === 'N') && (bStart === 'O' || bStart === 'N')) continue;
          if ((bridge === 'O' || bridge === 'N') && (aEnd === 'O' || aEnd === 'N' || bStart === 'O' || bStart === 'N')) continue;
          // Avoid ring-digit collisions by bumping digits in fragment B
          const bShifted = shiftRingDigits(bRaw, 3);
          const smiA = `${aRaw}${bridge}${bShifted}`;
          tryPush(smiA, lk, pool[i].smiles, pool[j].smiles, 'linking');
          const smiB = `${aRaw}(${bridge}${bShifted})`;
          if (smiB !== smiA && config.seedOffset % 2 === 1) {
            tryPush(smiB, lk, pool[i].smiles, pool[j].smiles, 'linking');
          }
        }
      }
    }
  } else if (config.mode === 'growing') {
    for (const frag of validFrags) {
      const core = cleanAttachmentSmiles(frag.smiles);
      if (!core) continue;
      for (let rIdx = 0; rIdx < GROW_R_GROUPS.length; rIdx++) {
        const rg = GROW_R_GROUPS[(rIdx + config.seedOffset) % GROW_R_GROUPS.length];
        const shifted = shiftRingDigits(rg.smi, 4);
        // Append at tail
        tryPush(`${core}${shifted}`, `Grow_${rg.label}`, frag.smiles, rg.smi, 'growing');
        // Branch variant
        if (core.length > 3 && !core.endsWith(')')) {
          tryPush(`${core}(${shifted})`, `Grow_${rg.label}`, frag.smiles, rg.smi, 'growing');
        }
      }
    }
  } else {
    // Merging mode: combine fragment scaffolds with medicinal-chemistry bridges
    const pool = validFrags.length >= 2 ? validFrags : [...validFrags, ...validFrags];
    for (let i = 0; i < pool.length; i++) {
      for (let j = i; j < pool.length; j++) {
        const aRaw = cleanAttachmentSmiles(pool[i].smiles);
        const bRaw = shiftRingDigits(cleanAttachmentSmiles(pool[j].smiles), 4);
        if (!aRaw || !bRaw) continue;
        for (const mc of MERGE_CORES) {
          tryPush(`${aRaw}${mc.bridge}${bRaw}`, `Merge_${mc.label.split(' ')[0]}`, pool[i].smiles, pool[j].smiles, 'merging');
        }
      }
    }
  }

  // Score, filter, and assemble CandidateMolecule records
  const nowStr = new Date().toISOString().slice(0, 10);
  const candidates: CandidateMolecule[] = [];

  for (let idx = 0; idx < generatedRaw.length; idx++) {
    const item = generatedRaw[idx];
    const baseDesc = computeDescriptors(item.smiles);

    // Constraint filters
    if (baseDesc.mw > config.maxMw) continue;
    if (baseDesc.logP > config.maxLogP) continue;
    if (baseDesc.heavyAtoms < config.minHeavyAtoms || baseDesc.heavyAtoms > config.maxHeavyAtoms) continue;
    if (config.enforceLipinski && !baseDesc.lipinskiPass) continue;

    // Docking & pocket compatibility heuristic
    const tempId = `GEN-${config.seedOffset + 1}-${idx + 1}`;
    const pose = buildDockedPose(tempId, item.smiles, target, pocket, 0);
    const dockingKcal = config.pocketConditioned ? pose.scoreKcalMol : round(-5.2 - baseDesc.qed * 2.1, 2);
    const dockingNorm = Math.max(0, Math.min(1, (-dockingKcal - 3) / 9));

    const finalDesc = computeDescriptors(item.smiles, dockingKcal);
    const reward = compositeReward(
      finalDesc,
      config.pocketConditioned ? dockingNorm : null,
      config.targetWeight,
      config.qedWeight,
      config.saWeight
    );

    const pKd = round(Math.max(3.5, -dockingKcal / 1.36), 2);
    const conf: CandidateMolecule['confidence'] =
      pose.clashCount > 0 ? 'Low' : pose.pharmacophoreFit >= 0.55 ? 'High' : 'Moderate';

    candidates.push({
      id: `hf-gen-${Date.now()}-${idx}`,
      name: `HFG-${String(100 + config.seedOffset * 20 + idx + 1)}`,
      smiles: item.smiles,
      source: 'Generated',
      modelVersion:
        config.mode === 'linking'
          ? 'RWMol Linker v1.2 (Heuristic)'
          : config.mode === 'growing'
          ? 'RWMol Pocket Grower v1.2'
          : 'RWMol Scaffold Merger v1.2',
      linker: item.linker,
      parentA: item.parentA,
      parentB: item.parentB,
      generationMode: item.mode,
      targetId: target.id,
      pocketId: pocket.id,
      createdAt: nowStr,
      novelVsTrain: !existingSmiles.has(item.smiles),
      reward,
      predictedDockingScore: dockingKcal,
      predictedAffinityPkd: pKd,
      affinityUncertainty: pose.uncertaintyKcalMol,
      confidence: conf,
      descriptors: finalDesc,
      vote: 0,
      starred: false,
      status: 'Idea',
      priority: reward >= 0.52 ? 'High' : reward >= 0.36 ? 'Medium' : 'Low',
      assignee: 'Discovery Team',
      tags: [config.mode, item.linker.replace('RWMol_', ''), target.pdbId],
      comments: [],
    });
  }

  candidates.sort((a, b) => b.reward - a.reward);
  return markParetoOptimal(candidates.slice(0, config.maxCandidates));
}

function shiftRingDigits(smiles: string, offset: number): string {
  // Shift single ring closure digits 1-5 by offset to avoid collisions when joining two ring systems
  let inBracket = false;
  let out = '';
  for (let i = 0; i < smiles.length; i++) {
    const ch = smiles[i];
    if (ch === '[') inBracket = true;
    else if (ch === ']') inBracket = false;
    if (!inBracket && ch >= '1' && ch <= '5') {
      const next = parseInt(ch, 10) + offset;
      out += next <= 9 ? String(next) : `%${next}`;
    } else {
      out += ch;
    }
  }
  return out;
}
