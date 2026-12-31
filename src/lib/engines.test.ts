import assert from 'node:assert/strict';
import test from 'node:test';
import {
  compositeReward,
  computeCLogDCurve,
  computeDescriptors,
  internalDiversity,
  markParetoOptimal,
  morganFingerprint,
  parseSmiles,
  tanimotoSimilarity,
} from './chemistry.ts';
import { BUILT_IN_TARGETS, SEED_CANDIDATES, SEED_FRAGMENTS } from './data/seed.ts';
import { generateCandidates } from './generator.ts';
import { buildDockedPose, parseStructureFile } from './protein.ts';

test('parseSmiles validates real molecules and rejects broken syntax', () => {
  const aspirin = parseSmiles('CC(=O)Oc1ccccc1C(=O)O');
  assert.equal(aspirin.valid, true);
  assert.equal(aspirin.rings.length, 1);
  assert.equal(aspirin.heavyAtomCount, 13);

  const bracket = parseSmiles('[4*]C(C)(C)CNC(C)CCC=O');
  assert.equal(bracket.valid, true);
  assert.ok(bracket.atoms.some((a) => a.element === '*'));

  assert.equal(parseSmiles('CC(CC').valid, false);
  assert.equal(parseSmiles('c1ccccc').valid, false);
  assert.equal(parseSmiles('').valid, false);
});

test('computeDescriptors produces sensible properties and Lipinski checks', () => {
  const desc = computeDescriptors('Cc1occc1C(=O)Nc1ccccc1', -6.88);
  assert.ok(desc.mw > 195 && desc.mw < 210, `Unexpected MW: ${desc.mw}`);
  assert.equal(desc.hbd, 1);
  assert.ok(desc.hba >= 2);
  assert.equal(desc.lipinskiPass, true);
  assert.ok(desc.qed > 0.3 && desc.qed <= 0.96);
  assert.ok(desc.sa >= 1.2 && desc.sa <= 8.5);
  assert.equal(desc.painsAlerts.length, 0);

  // Large lipophilic molecule fails Lipinski
  const big = computeDescriptors('CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC(=O)O');
  assert.equal(big.lipinskiChecks.mwOk, false);
  assert.equal(big.lipinskiChecks.logPOk, false);
  assert.equal(big.lipinskiPass, false);
});

test('compositeReward follows notebook reward_module.py formula', () => {
  const desc = computeDescriptors('C=CCC(CO)C(C)CCCC(C)O');
  const rNoDock = compositeReward(desc, null, 0.5, 0.3, 0.2);
  const expectedNoDock = Number(
    (0.3 * desc.qed + 0.2 * Math.max(0, Math.min(1, (10 - desc.sa) / 9))).toFixed(6)
  );
  assert.equal(rNoDock, expectedNoDock);

  const rWithDock = compositeReward(desc, 0.8, 0.5, 0.3, 0.2);
  assert.ok(rWithDock > rNoDock);
});

test('fingerprints, Tanimoto similarity, diversity, and cLogD curve work', () => {
  const fpA = morganFingerprint('c1ccccc1O');
  const fpB = morganFingerprint('c1ccccc1O');
  const fpC = morganFingerprint('CCCCCCCCO');
  assert.equal(tanimotoSimilarity(fpA, fpB), 1);
  assert.ok(tanimotoSimilarity(fpA, fpC) < 0.5);

  const div = internalDiversity([
    'c1ccccc1O',
    'CCCCCCCCO',
    'COc1cc2ncnc(N)c2cc1',
  ]);
  assert.ok(div > 0.3 && div <= 1);

  const curve = computeCLogDCurve(3.0, 8.5);
  assert.ok(curve[0].cLogD < curve[curve.length - 1].cLogD);
});

test('markParetoOptimal marks non-dominated candidates', () => {
  const ranked = markParetoOptimal(SEED_CANDIDATES);
  assert.ok(ranked.some((c) => c.paretoOptimal === true));
  assert.ok(ranked.some((c) => c.paretoOptimal === false));
});

test('generateCandidates generates valid novel linked/grown/merged candidates', () => {
  const target = BUILT_IN_TARGETS[0];
  const existing = new Set(SEED_CANDIDATES.map((c) => c.smiles));
  const frags = SEED_FRAGMENTS.slice(0, 4);

  const linked = generateCandidates(
    frags,
    {
      mode: 'linking',
      linkers: ['RWMol_direct', 'RWMol_CH2', 'RWMol_O'],
      targetWeight: 0.5,
      qedWeight: 0.3,
      saWeight: 0.2,
      maxMw: 550,
      maxLogP: 6,
      minHeavyAtoms: 6,
      maxHeavyAtoms: 40,
      maxCandidates: 20,
      enforceLipinski: false,
      pocketConditioned: true,
      deduplicateNovel: true,
      seedOffset: 0,
    },
    existing,
    target
  );
  assert.ok(linked.length > 0, 'Expected linked candidates to be generated');
  for (const c of linked) {
    assert.equal(parseSmiles(c.smiles).valid, true);
    assert.equal(existing.has(c.smiles), false);
  }

  const grown = generateCandidates(
    frags.slice(0, 2),
    {
      mode: 'growing',
      linkers: ['RWMol_direct'],
      targetWeight: 0.5,
      qedWeight: 0.3,
      saWeight: 0.2,
      maxMw: 500,
      maxLogP: 5,
      minHeavyAtoms: 5,
      maxHeavyAtoms: 35,
      maxCandidates: 15,
      enforceLipinski: true,
      pocketConditioned: true,
      deduplicateNovel: true,
      seedOffset: 1,
    },
    existing,
    target
  );
  assert.ok(grown.length > 0, 'Expected grown candidates to be generated');
  assert.ok(grown.every((c) => c.descriptors.lipinskiPass));
});

test('PDB parser and buildDockedPose detect pocket residues and interactions', () => {
  const samplePdb = [
    'ATOM      1  CA  MET A 793      10.000  10.000  10.000  1.00 20.00           C',
    'ATOM      2  N   MET A 793      10.800  10.400  10.200  1.00 20.00           N',
    'ATOM      3  CA  ALA A 743      14.500  12.000   9.000  1.00 20.00           C',
    'ATOM      4  CA  PHE A 856       7.200   8.500  12.800  1.00 20.00           C',
    'ATOM      5  CA  ASP A 855      11.500   6.500  11.000  1.00 20.00           C',
    'ATOM      6  O   ASP A 855      11.200   7.300  10.800  1.00 20.00           O',
    'HETATM    7  C1  LIG Z   1      10.500  10.100  10.500  1.00 25.00           C',
    'HETATM    8  O1  HOH W   1      11.800  11.400  11.200  1.00 30.00           O',
  ].join('\n');

  const parsed = parseStructureFile('mini_test.pdb', samplePdb);
  assert.equal(parsed.error, undefined);
  assert.ok(parsed.target);
  assert.equal(parsed.target.residues.length, 4);
  assert.equal(parsed.target.waters.length, 1);

  const pose = buildDockedPose(
    'lead-001',
    'COc1cc2ncnc(Nc3ccc(F)c(Cl)c3)c2cc1OCCCN1CCOCC1',
    BUILT_IN_TARGETS[0],
    BUILT_IN_TARGETS[0].pockets[0],
    0
  );
  assert.ok(pose.atoms.length > 20);
  assert.ok(pose.interactions.length > 0);
  assert.ok(pose.scoreKcalMol < -3 && pose.scoreKcalMol >= -12.5);
  assert.ok(pose.uncertaintyKcalMol >= 0.85);
});
