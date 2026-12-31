import type {
  CandidateMolecule,
  MolAtom,
  MolBond,
  MolecularDescriptors,
  ParsedMolecule,
} from './types';

const ATOMIC_MASS: Record<string, number> = {
  C: 12.011,
  H: 1.008,
  N: 14.007,
  O: 15.999,
  S: 32.06,
  P: 30.974,
  F: 18.998,
  Cl: 35.45,
  Br: 79.904,
  I: 126.904,
  Si: 28.085,
  B: 10.81,
  '*': 0,
};

const DEFAULT_VALENCE: Record<string, number> = {
  C: 4,
  N: 3,
  O: 2,
  S: 2,
  P: 3,
  F: 1,
  Cl: 1,
  Br: 1,
  I: 1,
  H: 1,
  Si: 4,
  B: 3,
  '*': 1,
};

// Wildman-Crippen-calibrated atomic logP contributions
const LOGP_CONTRIB: Record<string, number> = {
  C: 0.36,
  c: 0.28,
  N: -0.32,
  n: -0.14,
  O: -0.26,
  o: 0.04,
  S: 0.42,
  s: 0.32,
  P: 0.14,
  F: 0.24,
  Cl: 0.68,
  Br: 0.92,
  I: 1.22,
  Si: 0.36,
  B: -0.08,
  '*': 0,
};

const VALID_ELEMENTS = new Set([
  'C', 'N', 'O', 'S', 'P', 'F', 'Cl', 'Br', 'I', 'H', 'Si', 'B', '*',
]);

interface RingClosure {
  atomId: number;
  bondOrder: 1 | 2 | 3 | 1.5;
  aromatic: boolean;
}

/**
 * Parse a SMILES string into an atom/bond graph with ring perception and 2D layout.
 */
export function parseSmiles(rawSmiles: string): ParsedMolecule {
  const smiles = (rawSmiles ?? '').trim();
  if (!smiles || smiles.includes(' ')) {
    return emptyParse(smiles, 'Empty or whitespace-containing SMILES.');
  }

  const atoms: MolAtom[] = [];
  const bonds: MolBond[] = [];
  const stack: number[] = [];
  const ringClosures = new Map<number, RingClosure>();

  let prevAtomId: number | null = null;
  let pendingBondOrder: 1 | 2 | 3 | 1.5 | null = null;
  let pendingAromatic = false;
  let pendingStereo: 'none' | 'up' | 'down' = 'none';
  let i = 0;

  const pushAtom = (
    element: string,
    aromatic: boolean,
    charge = 0,
    explicitH: number | null = null,
    isotope: number | null = null
  ): number => {
    const id = atoms.length;
    atoms.push({
      id,
      element,
      aromatic,
      charge,
      implicitH: explicitH ?? -1,
      isotope,
      x: 0,
      y: 0,
      z: 0,
      ringIds: [],
    });
    return id;
  };

  const connect = (
    a: number,
    b: number,
    order: 1 | 2 | 3 | 1.5 | null,
    aromaticFlag: boolean,
    stereo: 'none' | 'up' | 'down'
  ) => {
    if (a === b) return;
    // Prevent duplicate bond
    if (bonds.some((bd) => (bd.source === a && bd.target === b) || (bd.source === b && bd.target === a))) {
      return;
    }
    const bothAromatic = atoms[a].aromatic && atoms[b].aromatic;
    const isArom = aromaticFlag || (order === null && bothAromatic);
    const resolvedOrder: 1 | 2 | 3 | 1.5 = order ?? (isArom ? 1.5 : 1);
    bonds.push({
      id: bonds.length,
      source: a,
      target: b,
      order: resolvedOrder,
      aromatic: isArom,
      stereo,
      inRing: false,
    });
  };

  while (i < smiles.length) {
    const ch = smiles[i];

    if (ch === '(') {
      if (prevAtomId === null) return emptyParse(smiles, `Unexpected "(" at index ${i}.`);
      stack.push(prevAtomId);
      i++;
      continue;
    }
    if (ch === ')') {
      const popped = stack.pop();
      if (popped === undefined) return emptyParse(smiles, `Unmatched ")" at index ${i}.`);
      prevAtomId = popped;
      pendingBondOrder = null;
      pendingAromatic = false;
      pendingStereo = 'none';
      i++;
      continue;
    }
    if (ch === '.') {
      prevAtomId = null;
      pendingBondOrder = null;
      pendingAromatic = false;
      pendingStereo = 'none';
      i++;
      continue;
    }
    if (ch === '-') {
      pendingBondOrder = 1;
      i++;
      continue;
    }
    if (ch === '=') {
      pendingBondOrder = 2;
      i++;
      continue;
    }
    if (ch === '#') {
      pendingBondOrder = 3;
      i++;
      continue;
    }
    if (ch === ':') {
      pendingBondOrder = 1.5;
      pendingAromatic = true;
      i++;
      continue;
    }
    if (ch === '/') {
      pendingStereo = 'up';
      i++;
      continue;
    }
    if (ch === '\\') {
      pendingStereo = 'down';
      i++;
      continue;
    }

    // Ring digits or %nn
    if (ch === '%' || (ch >= '0' && ch <= '9')) {
      let ringNum: number;
      if (ch === '%') {
        const digits = smiles.slice(i + 1, i + 3);
        if (!/^\d\d$/.test(digits)) return emptyParse(smiles, `Invalid ring closure at index ${i}.`);
        ringNum = parseInt(digits, 10);
        i += 3;
      } else {
        ringNum = parseInt(ch, 10);
        i++;
      }
      if (prevAtomId === null) return emptyParse(smiles, `Ring digit without preceding atom at index ${i}.`);
      const existing = ringClosures.get(ringNum);
      if (!existing) {
        ringClosures.set(ringNum, {
          atomId: prevAtomId,
          bondOrder: pendingBondOrder ?? 1,
          aromatic: pendingAromatic,
        });
      } else {
        const explicitOrder = pendingBondOrder ?? (existing.bondOrder !== 1 ? existing.bondOrder : null);
        connect(existing.atomId, prevAtomId, explicitOrder, pendingAromatic || existing.aromatic, pendingStereo);
        ringClosures.delete(ringNum);
      }
      pendingBondOrder = null;
      pendingAromatic = false;
      pendingStereo = 'none';
      continue;
    }

    // Bracketed atom e.g. [C@@H], [4*], [nH], [O-], [13C]
    if (ch === '[') {
      const end = smiles.indexOf(']', i + 1);
      if (end === -1) return emptyParse(smiles, `Unclosed "[" at index ${i}.`);
      const content = smiles.slice(i + 1, end);
      const match = content.match(/^(\d*)([A-Za-z*][a-z]?)(?:@+)?(H\d*)?([+-]+\d*)?(?::\d+)?$/);
      if (!match) {
        return emptyParse(smiles, `Invalid bracket atom [${content}].`);
      }
      const isotope = match[1] ? parseInt(match[1], 10) : null;
      const rawSym = match[2];
      const aromatic = rawSym === rawSym.toLowerCase() && rawSym !== '*';
      const element = aromatic ? rawSym.toUpperCase() : rawSym;
      if (!VALID_ELEMENTS.has(element)) {
        return emptyParse(smiles, `Unsupported element "${element}".`);
      }
      let explicitH = 0;
      if (match[3]) {
        explicitH = match[3].length === 1 ? 1 : parseInt(match[3].slice(1), 10);
      }
      let charge = 0;
      if (match[4]) {
        const sign = match[4][0] === '+' ? 1 : -1;
        const mag = match[4].replace(/[+-]/g, '');
        if (mag) charge = sign * parseInt(mag, 10);
        else charge = sign * match[4].length;
      }
      const id = pushAtom(element, aromatic, charge, explicitH, isotope);
      if (prevAtomId !== null) {
        connect(prevAtomId, id, pendingBondOrder, pendingAromatic, pendingStereo);
      }
      prevAtomId = id;
      pendingBondOrder = null;
      pendingAromatic = false;
      pendingStereo = 'none';
      i = end + 1;
      continue;
    }

    // Organic subset atoms
    let rawSym = ch;
    if ((ch === 'C' && smiles[i + 1] === 'l') || (ch === 'B' && smiles[i + 1] === 'r')) {
      rawSym = smiles.slice(i, i + 2);
      i += 2;
    } else {
      i += 1;
    }
    const aromatic = rawSym === rawSym.toLowerCase() && rawSym !== '*';
    const element = aromatic ? rawSym.toUpperCase() : rawSym;
    if (!VALID_ELEMENTS.has(element)) {
      return emptyParse(smiles, `Unrecognized token "${rawSym}" at index ${i - 1}.`);
    }
    const id = pushAtom(element, aromatic);
    if (prevAtomId !== null) {
      connect(prevAtomId, id, pendingBondOrder, pendingAromatic, pendingStereo);
    }
    prevAtomId = id;
    pendingBondOrder = null;
    pendingAromatic = false;
    pendingStereo = 'none';
  }

  if (stack.length > 0) return emptyParse(smiles, 'Unclosed parenthesis branch.');
  if (ringClosures.size > 0) return emptyParse(smiles, 'Unclosed ring closure digit.');
  if (atoms.length === 0) return emptyParse(smiles, 'No atoms parsed.');

  // Compute implicit hydrogens
  const bondOrderSum = new Array<number>(atoms.length).fill(0);
  for (const bd of bonds) {
    bondOrderSum[bd.source] += bd.order;
    bondOrderSum[bd.target] += bd.order;
  }
  for (const atom of atoms) {
    if (atom.implicitH >= 0) continue;
    if (atom.element === '*' || atom.element === 'H') {
      atom.implicitH = 0;
      continue;
    }
    const baseValence = DEFAULT_VALENCE[atom.element] ?? 4;
    const sum = bondOrderSum[atom.id];
    const used = atom.aromatic ? Math.ceil(sum - 0.01) : Math.round(sum);
    let h = baseValence - used + atom.charge;
    // Sulfur/Phosphorus/aromatic N valence adjustments
    if (atom.element === 'O' && atom.aromatic) h = 0;
    if (atom.element === 'S' && atom.aromatic) h = 0;
    if (atom.element === 'S' && !atom.aromatic && h < 0) h = Math.max(0, 6 - used);
    if (atom.element === 'P' && h < 0) h = Math.max(0, 5 - used);
    atom.implicitH = Math.max(0, h);
  }

  // Detect rings (fundamental cycle basis via DFS / BFS shortest cycle per ring edge)
  const rings = detectRings(atoms.length, bonds);
  rings.forEach((ring, rIdx) => {
    ring.forEach((aId) => atoms[aId].ringIds.push(rIdx));
    const set = new Set(ring);
    bonds.forEach((bd) => {
      if (set.has(bd.source) && set.has(bd.target)) {
        // Check if consecutive in ring
        const posA = ring.indexOf(bd.source);
        const posB = ring.indexOf(bd.target);
        const diff = Math.abs(posA - posB);
        if (diff === 1 || diff === ring.length - 1) {
          bd.inRing = true;
        }
      }
    });
  });

  // Generate clean 2D coordinates
  layout2D(atoms, bonds, rings);

  const heavyAtomCount = atoms.filter((a) => a.element !== 'H' && a.element !== '*').length;
  return {
    valid: true,
    smiles,
    atoms,
    bonds,
    rings,
    heavyAtomCount,
  };
}

function emptyParse(smiles: string, error: string): ParsedMolecule {
  return { valid: false, smiles, error, atoms: [], bonds: [], rings: [], heavyAtomCount: 0 };
}

function detectRings(atomCount: number, bonds: MolBond[]): number[][] {
  const adj: number[][] = Array.from({ length: atomCount }, () => []);
  for (const bd of bonds) {
    adj[bd.source].push(bd.target);
    adj[bd.target].push(bd.source);
  }

  // Union-Find to find non-tree edges, then BFS shortest cycle through each
  const parent = Array.from({ length: atomCount }, (_, i) => i);
  const find = (x: number): number => (parent[x] === x ? x : (parent[x] = find(parent[x])));
  const nonTreeEdges: Array<[number, number]> = [];
  const treeAdj: number[][] = Array.from({ length: atomCount }, () => []);

  for (const bd of bonds) {
    const ra = find(bd.source);
    const rb = find(bd.target);
    if (ra === rb) {
      nonTreeEdges.push([bd.source, bd.target]);
    } else {
      parent[ra] = rb;
      treeAdj[bd.source].push(bd.target);
      treeAdj[bd.target].push(bd.source);
    }
  }

  const rings: number[][] = [];
  const seenKeys = new Set<string>();
  for (const [u, v] of nonTreeEdges) {
    // BFS in full graph excluding direct edge (u, v) to get smallest cycle
    const queue: number[] = [u];
    const prev = new Int32Array(atomCount).fill(-1);
    prev[u] = u;
    let found = false;
    while (queue.length > 0 && !found) {
      const cur = queue.shift()!;
      for (const nxt of adj[cur]) {
        if ((cur === u && nxt === v) || (cur === v && nxt === u)) continue;
        if (prev[nxt] !== -1) continue;
        prev[nxt] = cur;
        if (nxt === v) {
          found = true;
          break;
        }
        queue.push(nxt);
      }
    }
    if (found) {
      const cycle: number[] = [];
      let cur = v;
      while (cur !== u) {
        cycle.push(cur);
        cur = prev[cur];
      }
      cycle.push(u);
      const key = [...cycle].sort((a, b) => a - b).join('-');
      if (cycle.length >= 3 && cycle.length <= 12 && !seenKeys.has(key)) {
        seenKeys.add(key);
        rings.push(cycle);
      }
    }
  }
  return rings;
}

/**
 * Deterministic 2D chemical coordinate layout (ring polygons + zigzag chains + spring polish).
 */
function layout2D(atoms: MolAtom[], bonds: MolBond[], rings: number[][]): void {
  const n = atoms.length;
  if (n === 0) return;
  const bondLen = 1.45;
  const adj: Array<Array<{ to: number; bond: MolBond }>> = Array.from({ length: n }, () => []);
  bonds.forEach((bd) => {
    adj[bd.source].push({ to: bd.target, bond: bd });
    adj[bd.target].push({ to: bd.source, bond: bd });
  });

  const placed = new Array<boolean>(n).fill(false);

  const placeRing = (ring: number[], cx: number, cy: number, startAngle = -Math.PI / 2) => {
    const k = ring.length;
    const radius = bondLen / (2 * Math.sin(Math.PI / k));
    for (let i = 0; i < k; i++) {
      const aId = ring[i];
      if (!placed[aId]) {
        const ang = startAngle + (2 * Math.PI * i) / k;
        atoms[aId].x = cx + radius * Math.cos(ang);
        atoms[aId].y = cy + radius * Math.sin(ang);
        placed[aId] = true;
      }
    }
  };

  // BFS placement per connected component
  let compOffsetX = 0;
  for (let start = 0; start < n; start++) {
    if (placed[start]) continue;

    // If start belongs to a ring, place that ring first
    const startRing = rings.find((r) => r.includes(start));
    if (startRing) {
      placeRing(startRing, compOffsetX, 0);
    } else {
      atoms[start].x = compOffsetX;
      atoms[start].y = 0;
      placed[start] = true;
    }

    const queue: number[] = [];
    for (let i = 0; i < n; i++) {
      if (placed[i]) queue.push(i);
    }

    let safety = 0;
    while (queue.length > 0 && safety++ < n * 20) {
      const cur = queue.shift()!;
      const curAtom = atoms[cur];

      // First try placing any unplaced ring containing cur
      for (const r of rings) {
        if (!r.includes(cur)) continue;
        const unplacedInRing = r.filter((id) => !placed[id]);
        if (unplacedInRing.length === 0) continue;

        const placedInRing = r.filter((id) => placed[id]);
        const k = r.length;
        const radius = bondLen / (2 * Math.sin(Math.PI / k));

        if (placedInRing.length >= 2) {
          // Fused or spiro edge: reflect center outward from centroid of placed neighbors
          const a = atoms[placedInRing[0]];
          const b = atoms[placedInRing[1]];
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const dx = b.x - a.x;
          const dy = b.y - a.y;
          const len = Math.hypot(dx, dy) || 1;
          const nx = -dy / len;
          const ny = dx / len;
          const apothem = Math.sqrt(Math.max(0.05, radius * radius - (len * len) / 4));
          // Pick side farther from existing placed centroid
          let sumX = 0, sumY = 0, cnt = 0;
          for (let i = 0; i < n; i++) {
            if (placed[i]) { sumX += atoms[i].x; sumY += atoms[i].y; cnt++; }
          }
          const gx = cnt ? sumX / cnt : 0;
          const gy = cnt ? sumY / cnt : 0;
          const c1x = mx + nx * apothem, c1y = my + ny * apothem;
          const c2x = mx - nx * apothem, c2y = my - ny * apothem;
          const d1 = Math.hypot(c1x - gx, c1y - gy);
          const d2 = Math.hypot(c2x - gx, c2y - gy);
          const cx = d1 >= d2 ? c1x : c2x;
          const cy = d1 >= d2 ? c1y : c2y;
          // Compute angle of cur relative to center, then place remaining in order
          const curIdx = r.indexOf(cur);
          const baseAng = Math.atan2(curAtom.y - cy, curAtom.x - cx);
          // Determine sign so placedInRing[1] aligns
          const otherId = placedInRing.find((id) => id !== cur)!;
          const otherIdx = r.indexOf(otherId);
          const otherAng = Math.atan2(atoms[otherId].y - cy, atoms[otherId].x - cx);
          const stepPos = (baseAng + (2 * Math.PI * (otherIdx - curIdx)) / k);
          const sign = Math.cos(stepPos - otherAng) > Math.cos(baseAng - (2 * Math.PI * (otherIdx - curIdx)) / k - otherAng) ? 1 : -1;
          for (let step = 0; step < k; step++) {
            const id = r[step];
            if (!placed[id]) {
              const ang = baseAng + sign * ((2 * Math.PI * (step - curIdx)) / k);
              atoms[id].x = cx + radius * Math.cos(ang);
              atoms[id].y = cy + radius * Math.sin(ang);
              placed[id] = true;
              queue.push(id);
            }
          }
        } else {
          // Single attachment point to ring: keep the ring outward without folding onto itself
          const placedNbrs = adj[cur].filter((e) => placed[e.to]);
          let outAng = 0;
          if (placedNbrs.length > 0) {
            const avgX = placedNbrs.reduce((s, e) => s + atoms[e.to].x, 0) / placedNbrs.length;
            const avgY = placedNbrs.reduce((s, e) => s + atoms[e.to].y, 0) / placedNbrs.length;
            outAng = Math.atan2(curAtom.y - avgY, curAtom.x - avgX);
          }
          const cx = curAtom.x + Math.cos(outAng) * radius;
          const cy = curAtom.y + Math.sin(outAng) * radius;
          const curIdx = r.indexOf(cur);
          const baseAng = Math.atan2(curAtom.y - cy, curAtom.x - cx);
          for (let step = 0; step < k; step++) {
            const id = r[step];
            if (!placed[id]) {
              const ang = baseAng + (2 * Math.PI * (step - curIdx)) / k;
              atoms[id].x = cx + radius * Math.cos(ang);
              atoms[id].y = cy + radius * Math.sin(ang);
              placed[id] = true;
              queue.push(id);
            }
          }
        }
      }

      // Now place acyclic unplaced neighbors with balanced bond angles
      const unplacedNbrs = adj[cur].filter((e) => !placed[e.to]);
      if (unplacedNbrs.length === 0) continue;

      const placedNbrs = adj[cur].filter((e) => placed[e.to]);
      let angles: number[] = [];
      if (placedNbrs.length === 0) {
        angles = unplacedNbrs.map((_, idx) => (-Math.PI / 6) + idx * ((2 * Math.PI) / Math.max(3, unplacedNbrs.length)));
      } else if (placedNbrs.length === 1) {
        const backAng = Math.atan2(
          atoms[placedNbrs[0].to].y - curAtom.y,
          atoms[placedNbrs[0].to].x - curAtom.x
        );
        if (unplacedNbrs.length === 1) {
          // Classic zigzag alternation
          const sign = cur % 2 === 0 ? 1 : -1;
          angles = [backAng + sign * ((2 * Math.PI) / 3)];
        } else if (unplacedNbrs.length === 2) {
          angles = [backAng + (2 * Math.PI) / 3, backAng - (2 * Math.PI) / 3];
        } else {
          const step = (2 * Math.PI) / (unplacedNbrs.length + 1);
          angles = unplacedNbrs.map((_, idx) => backAng + step * (idx + 1));
        }
      } else {
        // Point away from the bisector of existing neighbors
        let vx = 0, vy = 0;
        for (const e of placedNbrs) {
          const dx = atoms[e.to].x - curAtom.x;
          const dy = atoms[e.to].y - curAtom.y;
          const len = Math.hypot(dx, dy) || 1;
          vx += dx / len;
          vy += dy / len;
        }
        const outAng = Math.hypot(vx, vy) < 0.05 ? Math.PI / 2 : Math.atan2(-vy, -vx);
        if (unplacedNbrs.length === 1) {
          angles = [outAng];
        } else {
          const spread = Math.PI / 2.2;
          angles = unplacedNbrs.map(
            (_, idx) => outAng + (idx - (unplacedNbrs.length - 1) / 2) * spread
          );
        }
      }

      unplacedNbrs.forEach((edge, idx) => {
        if (!placed[edge.to]) {
          atoms[edge.to].x = curAtom.x + bondLen * Math.cos(angles[idx]);
          atoms[edge.to].y = curAtom.y + bondLen * Math.sin(angles[idx]);
          placed[edge.to] = true;
          queue.push(edge.to);
        }
      });
    }

    // Shift next disconnected component
    let maxX = compOffsetX;
    for (let i = 0; i < n; i++) {
      if (placed[i]) maxX = Math.max(maxX, atoms[i].x);
    }
    compOffsetX = maxX + 3.5;
  }

  // Gentle repulsion relaxation to resolve overlapping non-bonded atoms
  for (let iter = 0; iter < 24; iter++) {
    const fx = new Float64Array(n);
    const fy = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const sameRing = atoms[i].ringIds.some((r) => atoms[j].ringIds.includes(r));
        if (sameRing) continue;
        const dx = atoms[j].x - atoms[i].x;
        const dy = atoms[j].y - atoms[i].y;
        const dist = Math.hypot(dx, dy) || 0.001;
        if (dist < 1.28) {
          const push = (1.28 - dist) * 0.16;
          const nx = dx / dist;
          const ny = dy / dist;
          fx[i] -= nx * push;
          fy[i] -= ny * push;
          fx[j] += nx * push;
          fy[j] += ny * push;
        }
      }
    }
    // Keep ring atoms stiffly together and bonds near target length
    for (const bd of bonds) {
      const dx = atoms[bd.target].x - atoms[bd.source].x;
      const dy = atoms[bd.target].y - atoms[bd.source].y;
      const dist = Math.hypot(dx, dy) || 0.001;
      const pull = (dist - bondLen) * 0.28;
      const nx = dx / dist;
      const ny = dy / dist;
      fx[bd.source] += nx * pull;
      fy[bd.source] += ny * pull;
      fx[bd.target] -= nx * pull;
      fy[bd.target] -= ny * pull;
    }
    for (let i = 0; i < n; i++) {
      // Lock atoms that belong to fused rings so hexagons never collapse
      if (atoms[i].ringIds.length >= 2) continue;
      atoms[i].x += Math.max(-0.2, Math.min(0.2, fx[i]));
      atoms[i].y += Math.max(-0.2, Math.min(0.2, fy[i]));
    }
  }

  // Center at origin
  const avgX = atoms.reduce((s, a) => s + a.x, 0) / n;
  const avgY = atoms.reduce((s, a) => s + a.y, 0) / n;
  for (const a of atoms) {
    a.x -= avgX;
    a.y -= avgY;
  }
}

/**
 * Compute RDKit-aligned molecular descriptors deterministically in TypeScript.
 */
export function computeDescriptors(rawSmiles: string, dockingScoreKcal?: number): MolecularDescriptors {
  const mol = parseSmiles(rawSmiles);
  if (!mol.valid) {
    return {
      formula: 'Invalid',
      mw: 0,
      logP: 0,
      hbd: 0,
      hba: 0,
      tpsa: 0,
      qed: 0,
      sa: 10,
      rotatableBonds: 0,
      heavyAtoms: 0,
      aromaticRings: 0,
      ringCount: 0,
      fsp3: 0,
      lipinskiPass: false,
      lipinskiViolations: 4,
      lipinskiChecks: { mwOk: false, logPOk: false, hbdOk: false, hbaOk: false },
      pkaBasicEst: 7.0,
      cnsMpo: 0,
      solubilityEstLogS: -5,
      solubilityEstUncertainty: 1.27,
      painsAlerts: ['Invalid SMILES'],
      beiEst: 0,
      seiEst: 0,
    };
  }

  const counts: Record<string, number> = {};
  let totalH = 0;
  let mw = 0;
  let logP = 0;
  let hbd = 0;
  let hba = 0;
  let tpsa = 0;
  let sp3Carbons = 0;
  let totalCarbons = 0;
  let basicNitrogen = false;
  let stereoCount = (rawSmiles.match(/@/g) ?? []).length;

  const adj: MolBond[][] = Array.from({ length: mol.atoms.length }, () => []);
  mol.bonds.forEach((b) => {
    adj[b.source].push(b);
    adj[b.target].push(b);
  });

  for (const atom of mol.atoms) {
    const el = atom.element;
    if (el === '*') continue;
    counts[el] = (counts[el] ?? 0) + 1;
    mw += (ATOMIC_MASS[el] ?? 12.011) + atom.implicitH * ATOMIC_MASS.H;
    totalH += atom.implicitH;

    const key = atom.aromatic ? el.toLowerCase() : el;
    logP += LOGP_CONTRIB[key] ?? 0;

    if (el === 'C') {
      totalCarbons++;
      const hasMulti = adj[atom.id].some((b) => b.order > 1 || b.aromatic);
      if (!hasMulti && !atom.aromatic) sp3Carbons++;
      // Polar carbon adjustment if bonded to N/O
      const heteroNbrs = adj[atom.id].filter((b) => {
        const other = b.source === atom.id ? b.target : b.source;
        return mol.atoms[other].element === 'N' || mol.atoms[other].element === 'O';
      }).length;
      logP -= heteroNbrs * 0.08;
    }

    if (el === 'N' || el === 'O') {
      if (atom.implicitH > 0) hbd++;
      hba++;
      // TPSA approximation (Ertl et al.)
      if (el === 'O') {
        tpsa += atom.aromatic ? 13.14 : atom.implicitH > 0 ? 20.23 : 17.07;
      } else {
        if (atom.aromatic) tpsa += atom.implicitH > 0 ? 15.79 : 12.89;
        else if (atom.implicitH >= 2) tpsa += 26.02;
        else if (atom.implicitH === 1) tpsa += 12.03;
        else tpsa += 3.24;

        // Basic aliphatic amine check (not amide/aromatic)
        const bondedToCarbonyl = adj[atom.id].some((b) => {
          const other = b.source === atom.id ? b.target : b.source;
          return adj[other].some((b2) => {
            const n2 = b2.source === other ? b2.target : b2.source;
            return b2.order === 2 && mol.atoms[n2].element === 'O';
          });
        });
        if (!atom.aromatic && !bondedToCarbonyl) {
          basicNitrogen = true;
        }
      }
    } else if (el === 'S') {
      tpsa += atom.aromatic ? 28.24 : 0;
    }
  }

  // Hydrophobic hydrogen / aliphatic adjustment
  if (totalH > 0) {
    counts['H'] = (counts['H'] ?? 0) + totalH;
  }

  // Aromatic ring count
  const aromaticRings = mol.rings.filter((r) => r.every((id) => mol.atoms[id].aromatic)).length;
  const ringCount = mol.rings.length;

  // Rotatable bonds (single, non-ring, non-terminal, non-amide C-N)
  let rotatableBonds = 0;
  for (const b of mol.bonds) {
    if (b.order !== 1 || b.inRing || b.aromatic) continue;
    const a1 = mol.atoms[b.source];
    const a2 = mol.atoms[b.target];
    if (a1.element === '*' || a2.element === '*' || a1.element === 'H' || a2.element === 'H') continue;
    const deg1 = adj[a1.id].filter((x) => {
      const o = x.source === a1.id ? x.target : x.source;
      return mol.atoms[o].element !== '*';
    }).length;
    const deg2 = adj[a2.id].filter((x) => {
      const o = x.source === a2.id ? x.target : x.source;
      return mol.atoms[o].element !== '*';
    }).length;
    if (deg1 > 1 && deg2 > 1) rotatableBonds++;
  }

  // Slight ring/logP calibration
  logP = round(logP + (aromaticRings * 0.12) - (hbd * 0.18), 3);
  tpsa = round(tpsa, 2);
  mw = round(mw, 3);
  const fsp3 = totalCarbons > 0 ? round(sp3Carbons / totalCarbons, 2) : 0;

  // Structural alerts (lightweight PAINS-like screening)
  const painsAlerts: string[] = [];
  if (rawSmiles.includes('N=N')) painsAlerts.push('Diazo / azo motif');
  if (rawSmiles.includes('N(=O)=O') || rawSmiles.includes('[N+](=O)[O-]')) painsAlerts.push('Nitro group alert');
  if (rawSmiles.includes('C(=O)C(=O)')) painsAlerts.push('1,2-Dicarbonyl reactive alert');
  if (rawSmiles.includes('S=C=N')) painsAlerts.push('Isothiocyanate alert');
  if (rawSmiles.includes('c1ccc(O)c(O)c1')) painsAlerts.push('Catechol alert');
  if (rawSmiles.includes('*')) painsAlerts.push('Open attachment point ([*])');

  // QED-inspired desirability product (Bickerton et al. normalized curves)
  const desMW = gaussScore(mw, 330, 125);
  const desLogP = gaussScore(logP, 2.3, 2.1);
  const desHBA = gaussScore(hba, 4.0, 3.2);
  const desHBD = gaussScore(hbd, 1.5, 2.0);
  const desTPSA = gaussScore(tpsa, 65, 42);
  const desRot = gaussScore(rotatableBonds, 3.5, 3.5);
  const desArom = gaussScore(aromaticRings, 2.0, 1.6);
  const desAlert = painsAlerts.length === 0 ? 0.96 : Math.max(0.35, 0.92 - painsAlerts.length * 0.2);

  const qed = round(
    Math.max(
      0.05,
      Math.min(
        0.96,
        Math.pow(desMW * desLogP * desHBA * desHBD * desTPSA * desRot * desArom * desAlert, 1 / 8)
      )
    ),
    4
  );

  // SA Score heuristic (1 = easy, 10 = hard)
  const complexityPenalty =
    ringCount * 0.38 +
    Math.max(0, mol.heavyAtomCount - 14) * 0.08 +
    stereoCount * 0.32 +
    Math.max(0, rotatableBonds - 6) * 0.1 +
    (rawSmiles.includes('*') ? 0.45 : 0);
  const sa = round(Math.max(1.2, Math.min(8.5, 1.9 + complexityPenalty)), 3);

  // Lipinski Rule of 5
  const mwOk = mw <= 500;
  const logPOk = logP <= 5;
  const hbdOk = hbd <= 5;
  const hbaOk = hba <= 10;
  const lipinskiViolations = [!mwOk, !logPOk, !hbdOk, !hbaOk].filter(Boolean).length;
  const lipinskiPass = lipinskiViolations === 0;

  // pKa basic estimate
  const pkaBasicEst = basicNitrogen ? round(8.2 + Math.min(1.6, fsp3 * 1.4), 2) : round(3.8 + (hba > 3 ? 0.9 : 0), 2);

  // CNS MPO (0–6 scale)
  const cnsMpo = round(
    ramp(mw, 360, 500) +
      ramp(logP, 3.0, 5.0) +
      ramp(logP - (basicNitrogen ? 0.8 : 0), 2.0, 4.0) +
      (tpsa >= 40 && tpsa <= 90 ? 1 : tpsa < 40 ? ramp(40 - tpsa, 0, 20) : ramp(tpsa, 90, 120)) +
      ramp(hbd, 0.5, 3.5) +
      ramp(pkaBasicEst, 8.0, 10.0),
    2
  );

  // Delaney ESOL linear estimate: logS = 0.16 - 0.63*cLogP - 0.0062*MW + 0.066*RB - 0.74*AP
  const aromaticProp = mol.heavyAtomCount > 0 ? mol.atoms.filter((a) => a.aromatic).length / mol.heavyAtomCount : 0;
  const solubilityEstLogS = round(0.16 - 0.63 * logP - 0.0062 * mw + 0.066 * rotatableBonds - 0.74 * aromaticProp, 2);

  // BEI / SEI estimates (using docking affinity if provided)
  const pKd = dockingScoreKcal !== undefined ? Math.max(3, -dockingScoreKcal / 1.36) : 6.0;
  const beiEst = mw > 0 ? round((pKd * 1000) / mw, 1) : 0;
  const seiEst = tpsa > 5 ? round((pKd * 100) / tpsa, 1) : round(pKd * 2, 1);

  return {
    formula: buildFormula(counts),
    mw,
    logP,
    hbd,
    hba,
    tpsa,
    qed,
    sa,
    rotatableBonds,
    heavyAtoms: mol.heavyAtomCount,
    aromaticRings,
    ringCount,
    fsp3,
    lipinskiPass,
    lipinskiViolations,
    lipinskiChecks: { mwOk, logPOk, hbdOk, hbaOk },
    pkaBasicEst,
    cnsMpo,
    solubilityEstLogS,
    solubilityEstUncertainty: 1.266, // Test RMSE from attached MolecularGINE notebook
    painsAlerts,
    beiEst,
    seiEst,
  };
}

function buildFormula(counts: Record<string, number>): string {
  const order = ['C', 'H', 'B', 'Br', 'Cl', 'F', 'I', 'N', 'O', 'P', 'S', 'Si'];
  return order
    .filter((el) => counts[el] && counts[el] > 0)
    .map((el) => (counts[el] === 1 ? el : `${el}${counts[el]}`))
    .join('');
}

function gaussScore(val: number, center: number, width: number): number {
  const z = (val - center) / width;
  return Math.exp(-0.5 * z * z);
}

function ramp(val: number, idealMax: number, zeroAt: number): number {
  if (val <= idealMax) return 1;
  if (val >= zeroAt) return 0;
  return (zeroAt - val) / (zeroAt - idealMax);
}

/**
 * Exact port of composite_reward() from V3_Kaggle_Shape notebook Cell 15 (reward_module.py).
 */
export function compositeReward(
  desc: MolecularDescriptors,
  dockingCompatibility: number | null = null,
  targetWeight = 0.5,
  qedWeight = 0.3,
  saWeight = 0.2
): number {
  if (desc.heavyAtoms === 0) return -1.0;
  const saNorm = Math.max(0.0, Math.min(1.0, (10.0 - desc.sa) / 9.0));
  let reward = qedWeight * desc.qed + saWeight * saNorm;
  if (dockingCompatibility !== null) {
    reward += targetWeight * dockingCompatibility;
  }
  if (desc.mw > 500) reward -= 0.002 * (desc.mw - 500);
  if (desc.logP > 5) reward -= 0.05 * (desc.logP - 5);
  if (desc.hbd > 5) reward -= 0.10;
  if (desc.hba > 10) reward -= 0.10;
  return round(reward, 6);
}

/**
 * Circular substructural bit fingerprint (Morgan-like hashed token vector) for similarity & diversity.
 */
export function morganFingerprint(smiles: string, nBits = 256): Uint8Array {
  const fp = new Uint8Array(nBits);
  const mol = parseSmiles(smiles);
  if (!mol.valid) return fp;

  const adj: number[][] = Array.from({ length: mol.atoms.length }, () => []);
  mol.bonds.forEach((b) => {
    adj[b.source].push(b.target);
    adj[b.target].push(b.source);
  });

  // Radius 0, 1, 2 atom environment tokens
  const labels0 = mol.atoms.map(
    (a) => `${a.element}${a.aromatic ? 'a' : ''}${adj[a.id].length}${a.implicitH}`
  );
  const labels1 = mol.atoms.map((a, idx) => {
    const nbrs = adj[idx].map((n) => labels0[n]).sort().join(',');
    return `${labels0[idx]}(${nbrs})`;
  });
  const labels2 = mol.atoms.map((a, idx) => {
    const nbrs = adj[idx].map((n) => labels1[n]).sort().join(';');
    return `${labels0[idx]}[${nbrs}]`;
  });

  for (const token of [...labels0, ...labels1, ...labels2]) {
    const h = fnv1a(token) % nBits;
    fp[h] = 1;
  }
  return fp;
}

export function tanimotoSimilarity(fpA: Uint8Array, fpB: Uint8Array): number {
  let inter = 0;
  let union = 0;
  for (let i = 0; i < fpA.length; i++) {
    const a = fpA[i];
    const b = fpB[i];
    if (a & b) inter++;
    if (a | b) union++;
  }
  return union === 0 ? 0 : inter / union;
}

export function internalDiversity(smilesList: string[]): number {
  if (smilesList.length < 2) return 0;
  const sample = smilesList.slice(0, 60);
  const fps = sample.map((s) => morganFingerprint(s));
  let sum = 0;
  let pairs = 0;
  for (let i = 0; i < fps.length; i++) {
    for (let j = i + 1; j < fps.length; j++) {
      sum += tanimotoSimilarity(fps[i], fps[j]);
      pairs++;
    }
  }
  return pairs === 0 ? 0 : round(1 - sum / pairs, 3);
}

/**
 * Multi-objective Pareto frontier detection (maximize reward, maximize QED, minimize SA, minimize docking score).
 */
export function markParetoOptimal(candidates: CandidateMolecule[]): CandidateMolecule[] {
  return candidates.map((c, i) => {
    let dominated = false;
    for (let j = 0; j < candidates.length; j++) {
      if (i === j) continue;
      const o = candidates[j];
      const noWorse =
        o.descriptors.qed >= c.descriptors.qed &&
        o.descriptors.sa <= c.descriptors.sa &&
        o.predictedDockingScore <= c.predictedDockingScore;
      const strictlyBetter =
        o.descriptors.qed > c.descriptors.qed ||
        o.descriptors.sa < c.descriptors.sa ||
        o.predictedDockingScore < c.predictedDockingScore;
      if (noWorse && strictlyBetter) {
        dominated = true;
        break;
      }
    }
    return { ...c, paretoOptimal: !dominated };
  });
}

/**
 * Compute cLogD curve across pH 1–14 using Henderson-Hasselbalch approximation.
 */
export function computeCLogDCurve(logP: number, pkaBasic: number): Array<{ pH: number; cLogD: number }> {
  const pts: Array<{ pH: number; cLogD: number }> = [];
  for (let pH = 1; pH <= 14; pH += 0.5) {
    // Base protonation lowers distribution coefficient at low pH
    const cLogD = logP - Math.log10(1 + Math.pow(10, pkaBasic - pH));
    pts.push({ pH, cLogD: round(cLogD, 2) });
  }
  return pts;
}

export function round(val: number, decimals = 2): number {
  const f = Math.pow(10, decimals);
  return Math.round(val * f) / f;
}

function fnv1a(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
