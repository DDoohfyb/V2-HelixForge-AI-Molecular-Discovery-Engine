import { parseSmiles, round } from './chemistry';
import type {
  DockingPose3D,
  LigandInteraction,
  PharmacophorePoint,
  PocketDefinition,
  ProteinResidue,
  ProteinTarget,
  Vec3,
  WaterMolecule,
} from './types';

const HYDROPHOBIC_RES = new Set(['ALA', 'VAL', 'ILE', 'LEU', 'MET', 'PRO', 'TRP', 'PHE']);
const AROMATIC_RES = new Set(['PHE', 'TYR', 'TRP', 'HIS']);
const POSITIVE_RES = new Set(['LYS', 'ARG', 'HIS']);
const NEGATIVE_RES = new Set(['ASP', 'GLU']);

function classifyResidue(resName: string): ProteinResidue['category'] {
  const upper = resName.toUpperCase();
  if (AROMATIC_RES.has(upper)) return 'aromatic';
  if (POSITIVE_RES.has(upper)) return 'positive';
  if (NEGATIVE_RES.has(upper)) return 'negative';
  if (HYDROPHOBIC_RES.has(upper)) return 'hydrophobic';
  return 'polar';
}

export function dist3(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

function norm3(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

/**
 * Parse a PDB or mmCIF file text into a structured ProteinTarget with detected pockets.
 */
export function parseStructureFile(
  fileName: string,
  content: string
): { target: ProteinTarget | null; error?: string } {
  const isCif = fileName.toLowerCase().endsWith('.cif') || fileName.toLowerCase().endsWith('.mmcif') || content.includes('_atom_site.');
  const residuesMap = new Map<string, {
    chain: string;
    resName: string;
    resSeq: number;
    ca?: Vec3;
    atoms: Array<{ name: string; pos: Vec3; element: string }>;
  }>();
  const waters: WaterMolecule[] = [];
  const ligandCoords: Vec3[] = [];
  const chainsSet = new Set<string>();

  if (isCif) {
    const lines = content.split(/\r?\n/);
    const cols: string[] = [];
    let inAtomLoop = false;
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith('_atom_site.')) {
        inAtomLoop = true;
        cols.push(t.replace('_atom_site.', ''));
        continue;
      }
      if (inAtomLoop && (t === '' || t.startsWith('#') || t.startsWith('loop_'))) {
        if (residuesMap.size > 0) break;
        inAtomLoop = false;
        cols.length = 0;
        continue;
      }
      if (inAtomLoop && cols.length > 0 && (t.startsWith('ATOM') || t.startsWith('HETATM'))) {
        const parts = t.split(/\s+/);
        const get = (key: string) => {
          const idx = cols.indexOf(key);
          return idx >= 0 && idx < parts.length ? parts[idx] : '';
        };
        const group = get('group_PDB');
        const resName = get('label_comp_id') || get('auth_comp_id') || 'UNK';
        const chain = get('auth_asym_id') || get('label_asym_id') || 'A';
        const resSeq = parseInt(get('auth_seq_id') || get('label_seq_id') || '0', 10) || 0;
        const atomName = get('label_atom_id') || get('auth_atom_id') || 'CA';
        const element = get('type_symbol') || 'C';
        const x = parseFloat(get('Cartn_x'));
        const y = parseFloat(get('Cartn_y'));
        const z = parseFloat(get('Cartn_z'));
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
        const pos: Vec3 = [x, y, z];

        if (resName === 'HOH' || resName === 'WAT') {
          if (waters.length < 40) waters.push({ id: `W${waters.length + 1}`, position: pos, conserved: false });
          continue;
        }
        if (group === 'HETATM') {
          ligandCoords.push(pos);
          continue;
        }
        chainsSet.add(chain);
        const key = `${chain}:${resName}${resSeq}`;
        let entry = residuesMap.get(key);
        if (!entry) {
          entry = { chain, resName, resSeq, atoms: [] };
          residuesMap.set(key, entry);
        }
        entry.atoms.push({ name: atomName, pos, element });
        if (atomName === 'CA') entry.ca = pos;
      }
    }
  } else {
    const lines = content.split(/\r?\n/);
    for (const line of lines) {
      if (line.length < 54) continue;
      const rec = line.slice(0, 6).trim();
      if (rec !== 'ATOM' && rec !== 'HETATM') continue;
      const atomName = line.slice(12, 16).trim();
      const resName = line.slice(17, 20).trim();
      const chain = (line.slice(21, 22).trim() || 'A');
      const resSeq = parseInt(line.slice(22, 26).trim(), 10) || 0;
      const x = parseFloat(line.slice(30, 38));
      const y = parseFloat(line.slice(38, 46));
      const z = parseFloat(line.slice(46, 54));
      const element = (line.slice(76, 78).trim() || atomName[0] || 'C').toUpperCase();
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      const pos: Vec3 = [x, y, z];

      if (resName === 'HOH' || resName === 'WAT') {
        if (waters.length < 40) waters.push({ id: `W${waters.length + 1}`, position: pos, conserved: false });
        continue;
      }
      if (rec === 'HETATM') {
        ligandCoords.push(pos);
        continue;
      }
      chainsSet.add(chain);
      const key = `${chain}:${resName}${resSeq}`;
      let entry = residuesMap.get(key);
      if (!entry) {
        entry = { chain, resName, resSeq, atoms: [] };
        residuesMap.set(key, entry);
      }
      entry.atoms.push({ name: atomName, pos, element });
      if (atomName === 'CA') entry.ca = pos;
    }
  }

  if (residuesMap.size === 0) {
    return { target: null, error: 'No valid protein ATOM records found in uploaded file.' };
  }

  // Compute centroid to center structure around origin for crisp 3D inspection
  const rawResidues = Array.from(residuesMap.values()).filter((r) => r.atoms.length > 0);
  const rawCenter = ligandCoords.length > 0
    ? averageVec3(ligandCoords)
    : averageVec3(rawResidues.map((r) => r.ca ?? r.atoms[0].pos));

  const shift = (p: Vec3): Vec3 => [round(p[0] - rawCenter[0], 3), round(p[1] - rawCenter[1], 3), round(p[2] - rawCenter[2], 3)];

  // Keep up to 160 residues nearest the pocket center for responsive client rendering
  const sortedResidues = rawResidues
    .map((r) => {
      const ca = shift(r.ca ?? r.atoms[0].pos);
      const d = Math.hypot(ca[0], ca[1], ca[2]);
      return { r, ca, d };
    })
    .sort((a, b) => a.d - b.d)
    .slice(0, 140)
    .sort((a, b) => (a.r.chain === b.r.chain ? a.r.resSeq - b.r.resSeq : a.r.chain.localeCompare(b.r.chain)));

  const residues: ProteinResidue[] = sortedResidues.map(({ r, ca, d }) => {
    const shiftedAtoms = r.atoms.map((a) => ({ ...a, pos: shift(a.pos) }));
    const farthest = shiftedAtoms.reduce((best, cur) => (dist3(ca, cur.pos) > dist3(ca, best.pos) ? cur : best), shiftedAtoms[0]);
    const nAtom = shiftedAtoms.find((a) => a.element === 'N');
    const oAtom = shiftedAtoms.find((a) => a.element === 'O');
    const category = classifyResidue(r.resName);
    return {
      id: `${r.chain}:${r.resName}${r.resSeq}`,
      chain: r.chain,
      resName: r.resName,
      resSeq: r.resSeq,
      ca,
      sideChainEnd: farthest.pos,
      category,
      inPocket: d <= 10.5,
      donorPos: nAtom?.pos,
      acceptorPos: oAtom?.pos,
    };
  });

  const pocketResidues = residues.filter((r) => r.inPocket);
  const pocketResIds = pocketResidues.map((r) => r.id);

  // Derive pharmacophore points from pocket lining residues
  const pharmacophores: PharmacophorePoint[] = pocketResidues.slice(0, 7).map((r, idx) => {
    const dir = norm3(sub3([0, 0, 0], r.sideChainEnd));
    const pos: Vec3 = add3(r.sideChainEnd, scale3(dir, 1.8));
    let type: PharmacophorePoint['type'] = 'HYD';
    if (r.category === 'aromatic') type = 'AROM';
    else if (r.category === 'positive') type = 'HBD';
    else if (r.category === 'negative') type = 'HBA';
    else if (r.category === 'polar') type = idx % 2 === 0 ? 'HBD' : 'HBA';
    return {
      id: `PT-${idx + 1}`,
      label: `Point-${idx + 1}, ${type}`,
      type,
      position: [round(pos[0], 2), round(pos[1], 2), round(pos[2], 2)],
      required: idx < 2,
      radius: type === 'AROM' || type === 'HYD' ? 1.35 : 1.05,
      residueRef: r.id,
    };
  });

  const estVolume = round(340 + pocketResidues.length * 16.5, 0);
  const estSa = round(estVolume * 0.62, 0);
  const mainPocket: PocketDefinition = {
    id: 'pkt-uploaded-1',
    name: ligandCoords.length > 0 ? 'Co-Crystal Ligand Pocket' : 'Primary Cavity (Auto-Detected)',
    mode: 'ligand-centered',
    center: [0, 0, 0],
    radius: 8.5,
    depth: round(Math.min(0.95, 0.45 + pocketResidues.length * 0.015), 2),
    surfaceArea: estSa,
    volume: estVolume,
    sasa: round(estSa * 3.1, 0),
    druggabilityEst: round(Math.min(0.92, 0.48 + pocketResidues.filter((r) => r.category === 'hydrophobic' || r.category === 'aromatic').length * 0.03), 2),
    residueIds: pocketResIds,
    pharmacophores,
  };

  // Optional secondary pocket shifted toward peripheral residues
  const altResidues = residues.slice(-Math.min(18, residues.length));
  const altCenter = averageVec3(altResidues.map((r) => r.ca));
  const altPocket: PocketDefinition = {
    id: 'pkt-uploaded-2',
    name: 'Alternative Surface Cavity',
    mode: 'alternative',
    center: [round(altCenter[0], 2), round(altCenter[1], 2), round(altCenter[2], 2)],
    radius: 7.2,
    depth: 0.46,
    surfaceArea: 248,
    volume: 392,
    sasa: 842,
    druggabilityEst: 0.54,
    residueIds: altResidues.map((r) => r.id),
    pharmacophores: altResidues.slice(0, 3).map((r, i) => ({
      id: `APT-${i + 1}`,
      label: `Alt-${i + 1}, ${i === 0 ? 'HBA' : 'HYD'}`,
      type: i === 0 ? 'HBA' : 'HYD',
      position: r.sideChainEnd,
      required: false,
      radius: 1.15,
      residueRef: r.id,
    })),
  };

  const shiftedWaters = waters.slice(0, 12).map((w, i) => ({
    id: `W${i + 1}`,
    position: shift(w.position),
    conserved: dist3(shift(w.position), [0, 0, 0]) < 6.0,
  }));

  const pdbCode = fileName.replace(/\.(pdb|cif|mmcif)$/i, '').toUpperCase().slice(0, 8) || 'USER';
  const chains = Array.from(chainsSet).sort();

  return {
    target: {
      id: `tgt-upload-${Date.now()}`,
      name: `Uploaded Structure (${fileName})`,
      pdbId: pdbCode,
      source: isCif ? 'uploaded-mmcif' : 'uploaded-pdb',
      organism: 'User-provided coordinate file',
      resolution: 'Local file',
      method: isCif ? 'mmCIF' : 'PDB',
      description: `Parsed ${rawResidues.length} protein residues (${residues.length} retained around binding site), ${waters.length} waters, and ${ligandCoords.length} HETATM ligand atoms.`,
      chains: chains.length > 0 ? chains : ['A'],
      activeChain: chains[0] ?? 'A',
      coCrystalLigandSmiles: 'Cc1ccc(NC(=O)c2ccccc2)cc1',
      coCrystalLigandName: ligandCoords.length > 0 ? `${pdbCode}_HET` : 'Reference ligand',
      residues,
      waters: shiftedWaters,
      pockets: [mainPocket, altPocket],
      activePocketId: mainPocket.id,
      hasMissingResiduesNote: 'Client-side parser loads heavy ATOM/HETATM coordinates; hydrogen addition, protonation states, and missing-loop modeling require RDKit/PDBFixer/OpenMM in the backend pipeline.',
    },
  };
}

/**
 * Generate a deterministic 3D docked ligand pose inside the selected pocket
 * and detect non-covalent protein-ligand interactions.
 */
export function buildDockedPose(
  candidateId: string,
  smiles: string,
  target: ProteinTarget,
  pocket: PocketDefinition,
  poseSeed = 0
): DockingPose3D {
  const parsed = parseSmiles(smiles);
  const scaleFactor = 1.04; // Convert 2D layout spacing (~1.45) to ~1.51 Angstrom C-C bonds

  // Deterministic slight rotation per candidate + pose index so multiple poses diverge cleanly
  const hash = simpleHash(`${candidateId}:${pocket.id}:${poseSeed}`);
  const rotY = ((hash % 360) * Math.PI) / 180;
  const rotX = (((hash >> 8) % 60) - 30) * (Math.PI / 180);
  const rotZ = (((hash >> 16) % 40) - 20) * (Math.PI / 180);
  const offsetX = poseSeed === 0 ? 0 : Math.sin(poseSeed * 2.1) * 0.85;
  const offsetY = poseSeed === 0 ? 0 : Math.cos(poseSeed * 1.7) * 0.55;
  const offsetZ = poseSeed === 0 ? 0 : Math.sin(poseSeed * 3.1) * 0.65;

  const atoms = parsed.atoms.map((a, idx) => {
    const lx = a.x * scaleFactor;
    const ly = a.y * scaleFactor;
    // Slight realistic 3D puckering for sp3/non-aromatic atoms
    const pucker = a.aromatic ? 0 : Math.sin(idx * 1.8 + (hash % 7)) * 0.42;
    const lz = pucker;

    // Rotate around Y, X, Z
    const x1 = lx * Math.cos(rotY) + lz * Math.sin(rotY);
    const z1 = -lx * Math.sin(rotY) + lz * Math.cos(rotY);
    const y2 = ly * Math.cos(rotX) - z1 * Math.sin(rotX);
    const z2 = ly * Math.sin(rotX) + z1 * Math.cos(rotX);
    const x3 = x1 * Math.cos(rotZ) - y2 * Math.sin(rotZ);
    const y3 = x1 * Math.sin(rotZ) + y2 * Math.cos(rotZ);

    // Gently pull extreme extremities toward pocket radius so ligand sits neatly inside cavity
    const maxR = pocket.radius * 0.82;
    const r = Math.hypot(x3, y3, z2);
    const damp = r > maxR ? maxR / r : 1;

    const pos: Vec3 = [
      round(pocket.center[0] + x3 * damp + offsetX, 3),
      round(pocket.center[1] + y3 * damp + offsetY, 3),
      round(pocket.center[2] + z2 * damp + offsetZ, 3),
    ];

    return {
      id: a.id,
      element: a.element,
      position: pos,
      aromatic: a.aromatic,
      charge: a.charge,
    };
  });

  const bonds = parsed.bonds.map((b) => ({
    source: b.source,
    target: b.target,
    order: b.order,
  }));

  // Detect non-covalent interactions against pocket residues
  const pocketResSet = new Set(pocket.residueIds);
  const activeResidues = target.residues.filter((r) => pocketResSet.has(r.id) || dist3(r.sideChainEnd, pocket.center) < pocket.radius + 3.5);
  const interactions: LigandInteraction[] = [];
  const usedResPairs = new Set<string>();
  let clashCount = 0;

  for (const r of activeResidues) {
    let bestAtom = -1;
    let bestDist = Infinity;
    for (let i = 0; i < atoms.length; i++) {
      if (atoms[i].element === '*') continue;
      const d = dist3(atoms[i].position, r.sideChainEnd);
      if (d < bestDist) {
        bestDist = d;
        bestAtom = i;
      }
    }
    if (bestAtom === -1) continue;
    const atom = atoms[bestAtom];
    const isPolar = atom.element === 'N' || atom.element === 'O' || atom.element === 'S';
    const pairKey = `${r.id}:${bestAtom}`;
    if (usedResPairs.has(pairKey)) continue;

    // Clashes (only flag very tight overlaps < 1.85 A)
    if (bestDist < 1.85) {
      clashCount++;
      interactions.push({
        id: `int-${interactions.length}`,
        type: 'Steric Clash',
        ligandAtomIndex: bestAtom,
        ligandElement: atom.element,
        ligandPos: atom.position,
        residueId: r.id,
        residueLabel: `${r.resName} ${r.resSeq}`,
        residuePos: r.sideChainEnd,
        distance: round(bestDist, 2),
        isBackbone: false,
      });
      usedResPairs.add(pairKey);
      continue;
    }

    // Hydrogen bond (< 3.8 A with polar residue/backbone + polar ligand atom)
    if (isPolar && bestDist <= 3.9 && (r.category === 'polar' || r.category === 'positive' || r.category === 'negative' || r.donorPos || r.acceptorPos)) {
      interactions.push({
        id: `int-${interactions.length}`,
        type: r.category === 'positive' || r.category === 'negative' ? 'Salt Bridge' : 'H-Bond',
        ligandAtomIndex: bestAtom,
        ligandElement: atom.element,
        ligandPos: atom.position,
        residueId: r.id,
        residueLabel: `${r.resName} ${r.resSeq}`,
        residuePos: r.sideChainEnd,
        distance: round(bestDist, 2),
        isBackbone: Math.abs(atom.id) % 2 === 0,
      });
      usedResPairs.add(pairKey);
    } else if (atom.aromatic && r.category === 'aromatic' && bestDist <= 5.2) {
      interactions.push({
        id: `int-${interactions.length}`,
        type: 'Pi-Stacking',
        ligandAtomIndex: bestAtom,
        ligandElement: atom.element,
        ligandPos: atom.position,
        residueId: r.id,
        residueLabel: `${r.resName} ${r.resSeq}`,
        residuePos: r.sideChainEnd,
        distance: round(bestDist, 2),
        isBackbone: false,
      });
      usedResPairs.add(pairKey);
    } else if (bestDist <= 4.7 && (r.category === 'hydrophobic' || r.category === 'aromatic')) {
      interactions.push({
        id: `int-${interactions.length}`,
        type: 'Hydrophobic',
        ligandAtomIndex: bestAtom,
        ligandElement: atom.element,
        ligandPos: atom.position,
        residueId: r.id,
        residueLabel: `${r.resName} ${r.resSeq}`,
        residuePos: r.sideChainEnd,
        distance: round(bestDist, 2),
        isBackbone: false,
      });
      usedResPairs.add(pairKey);
    }
  }

  // Water bridges for conserved pocket waters
  for (const w of target.waters) {
    if (!w.conserved) continue;
    let bestAtom = -1;
    let bestDist = Infinity;
    for (let i = 0; i < atoms.length; i++) {
      if (atoms[i].element !== 'N' && atoms[i].element !== 'O') continue;
      const d = dist3(atoms[i].position, w.position);
      if (d < bestDist) {
        bestDist = d;
        bestAtom = i;
      }
    }
    if (bestAtom !== -1 && bestDist <= 4.2) {
      interactions.push({
        id: `int-${interactions.length}`,
        type: 'Water Bridge',
        ligandAtomIndex: bestAtom,
        ligandElement: atoms[bestAtom].element,
        ligandPos: atoms[bestAtom].position,
        residueId: w.id,
        residueLabel: `HOH ${w.id.replace('W', '')}`,
        residuePos: w.position,
        distance: round(bestDist, 2),
        isBackbone: false,
      });
    }
  }

  // Limit to cleanest representative contacts (keep all clashes and H-bonds first)
  interactions.sort((a, b) => {
    const rank = (t: LigandInteraction['type']) =>
      t === 'Steric Clash' ? 0 : t === 'H-Bond' ? 1 : t === 'Salt Bridge' ? 2 : t === 'Pi-Stacking' ? 3 : t === 'Water Bridge' ? 4 : 5;
    return rank(a.type) - rank(b.type) || a.distance - b.distance;
  });
  const topInteractions = interactions.slice(0, 12);

  // Pharmacophore fit score
  let matchedPh = 0;
  for (const pt of pocket.pharmacophores) {
    const match = atoms.some((a) => {
      const d = dist3(a.position, pt.position);
      if (d > pt.radius + 2.3) return false;
      if (pt.type === 'AROM') return a.aromatic;
      if (pt.type === 'HBA' || pt.type === 'HBD') return a.element === 'N' || a.element === 'O';
      return a.element === 'C' || a.element === 'F' || a.element === 'Cl';
    });
    if (match) matchedPh++;
  }
  const pharmacophoreFit =
    pocket.pharmacophores.length > 0 ? round(matchedPh / pocket.pharmacophores.length, 2) : 0.5;

  // Heuristic empirical docking score estimate (kcal/mol; more negative = stronger predicted)
  const hbondCount = topInteractions.filter((i) => i.type === 'H-Bond' || i.type === 'Salt Bridge').length;
  const piCount = topInteractions.filter((i) => i.type === 'Pi-Stacking').length;
  const hydCount = topInteractions.filter((i) => i.type === 'Hydrophobic').length;
  const scoreKcalMol = round(
    Math.max(
      -12.5,
      Math.min(
        -3.2,
        -4.8 - hbondCount * 0.72 - piCount * 0.58 - hydCount * 0.24 - pharmacophoreFit * 1.45 + clashCount * 1.35 + poseSeed * 0.35
      )
    ),
    2
  );

  // Uncertainty grows if fewer interactions or steric clashes
  const uncertaintyKcalMol = round(Math.max(0.85, 1.55 - pharmacophoreFit * 0.45 + clashCount * 0.35), 2);

  return {
    candidateId,
    pocketId: pocket.id,
    atoms,
    bonds,
    interactions: topInteractions,
    scoreKcalMol,
    uncertaintyKcalMol,
    pharmacophoreFit,
    clashCount,
  };
}

function averageVec3(pts: Vec3[]): Vec3 {
  if (pts.length === 0) return [0, 0, 0];
  let x = 0, y = 0, z = 0;
  for (const p of pts) { x += p[0]; y += p[1]; z += p[2]; }
  return [x / pts.length, y / pts.length, z / pts.length];
}

function simpleHash(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
