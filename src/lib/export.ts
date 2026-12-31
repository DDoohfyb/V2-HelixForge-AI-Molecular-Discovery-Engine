import { parseSmiles } from './chemistry';
import type { CandidateMolecule, DockingPose3D, ExperimentalAssayEntry, ProteinTarget } from './types';

function triggerDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function csvEscape(val: unknown): string {
  const s = String(val ?? '');
  if (s.includes(',') || s.includes('"') || s.includes('\n')) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function exportCandidatesCsv(candidates: CandidateMolecule[], filename = 'helixforge_candidates.csv'): void {
  const headers = [
    'ID', 'Name', 'SMILES', 'Source', 'Model_Version', 'Linker', 'Status', 'Priority',
    'Reward', 'Pred_Docking_kcal_mol', 'Affinity_Uncertainty_kcal_mol', 'Pred_pKd',
    'Confidence', 'MW', 'LogP', 'TPSA', 'HBD', 'HBA', 'QED', 'SA', 'Rotatable_Bonds',
    'Fsp3', 'CNS_MPO', 'Pred_LogS', 'Lipinski_Pass', 'Pareto_Optimal', 'Novel_vs_Train',
    'PAINS_Alerts',
  ];
  const rows = candidates.map((c) => [
    c.id, c.name, c.smiles, c.source, c.modelVersion, c.linker, c.status, c.priority,
    c.reward, c.predictedDockingScore, c.affinityUncertainty, c.predictedAffinityPkd,
    c.confidence, c.descriptors.mw, c.descriptors.logP, c.descriptors.tpsa,
    c.descriptors.hbd, c.descriptors.hba, c.descriptors.qed, c.descriptors.sa,
    c.descriptors.rotatableBonds, c.descriptors.fsp3, c.descriptors.cnsMpo,
    c.descriptors.solubilityEstLogS, c.descriptors.lipinskiPass, Boolean(c.paretoOptimal),
    c.novelVsTrain, c.descriptors.painsAlerts.join('; '),
  ].map(csvEscape).join(','));

  triggerDownload(filename, [headers.join(','), ...rows].join('\n'), 'text/csv;charset=utf-8');
}

export function exportSmilesList(candidates: CandidateMolecule[], filename = 'helixforge_candidates.smi'): void {
  const content = candidates.map((c) => `${c.smiles}\t${c.name}`).join('\n');
  triggerDownload(filename, content);
}

export function exportSdf(candidates: CandidateMolecule[], filename = 'helixforge_candidates.sdf'): void {
  const blocks: string[] = [];
  for (const c of candidates.slice(0, 60)) {
    const parsed = parseSmiles(c.smiles);
    if (!parsed.valid) continue;
    const nAtoms = parsed.atoms.length;
    const nBonds = parsed.bonds.length;
    const lines = [
      c.name,
      `  HelixForge 2D/V2000 (${c.modelVersion})`,
      '  Predicted computational structure - not experimentally validated',
      `${String(nAtoms).padStart(3)}${String(nBonds).padStart(3)}  0  0  0  0  0  0  0  0999 V2000`,
    ];
    for (const a of parsed.atoms) {
      const sym = a.element === '*' ? 'R' : a.element;
      lines.push(
        `${a.x.toFixed(4).padStart(10)}${a.y.toFixed(4).padStart(10)}${(0).toFixed(4).padStart(10)} ${sym.padEnd(3)} 0  0  0  0  0  0  0  0  0  0  0  0`
      );
    }
    for (const b of parsed.bonds) {
      const orderCode = b.order === 1.5 ? 4 : Math.round(b.order);
      lines.push(
        `${String(b.source + 1).padStart(3)}${String(b.target + 1).padStart(3)}${String(orderCode).padStart(3)}  0  0  0  0`
      );
    }
    lines.push('M  END');
    lines.push(`> <SMILES>\n${c.smiles}\n`);
    lines.push(`> <COMPOSITE_REWARD>\n${c.reward}\n`);
    lines.push(`> <PRED_DOCKING_KCAL_MOL>\n${c.predictedDockingScore} +/- ${c.affinityUncertainty}\n`);
    lines.push(`> <PRED_QED>\n${c.descriptors.qed}\n`);
    lines.push('$$$$');
    blocks.push(lines.join('\n'));
  }
  triggerDownload(filename, blocks.join('\n'), 'chemical/x-mdl-sdfile');
}

export function exportComplexPdb(
  target: ProteinTarget,
  pose: DockingPose3D,
  candidateName: string,
  filename?: string
): void {
  const lines = [
    `HEADER    PROTEIN-LIGAND COMPLEX                  ${new Date().toISOString().slice(0, 10)}   ${target.pdbId}`,
    `TITLE     HELIXFORGE COMPUTATIONAL POSE ESTIMATE: ${candidateName}`,
    `REMARK   1 PREDICTED DOCKING SCORE: ${pose.scoreKcalMol} +/- ${pose.uncertaintyKcalMol} KCAL/MOL`,
    `REMARK   2 COMPUTATIONAL ESTIMATE ONLY - NOT EXPERIMENTAL BINDING PROOF`,
  ];
  let serial = 1;
  for (const r of target.residues) {
    lines.push(
      `ATOM  ${String(serial++).padStart(5)}  CA  ${r.resName.padEnd(3)} ${r.chain}${String(r.resSeq).padStart(4)}    ${r.ca[0].toFixed(3).padStart(8)}${r.ca[1].toFixed(3).padStart(8)}${r.ca[2].toFixed(3).padStart(8)}  1.00 20.00           C`
    );
  }
  lines.push('TER');
  for (let i = 0; i < pose.atoms.length; i++) {
    const a = pose.atoms[i];
    const el = a.element === '*' ? 'C' : a.element.toUpperCase();
    lines.push(
      `HETATM${String(serial++).padStart(5)} ${(el + (i + 1)).padEnd(4)} LIG Z   1    ${a.position[0].toFixed(3).padStart(8)}${a.position[1].toFixed(3).padStart(8)}${a.position[2].toFixed(3).padStart(8)}  1.00 30.00          ${el.padStart(2)}`
    );
  }
  lines.push('END');
  triggerDownload(filename ?? `${target.pdbId}_${candidateName}_pose.pdb`, lines.join('\n'), 'chemical/x-pdb');
}

export function exportProvenanceJson(payload: {
  projectName: string;
  target: ProteinTarget;
  candidates: CandidateMolecule[];
  experimentalResults: ExperimentalAssayEntry[];
  exportDate: string;
}): void {
  const bundle = {
    schema: 'helixforge.discovery.bundle/v1',
    scientificDisclaimer:
      'All docking scores, affinity estimates, solubility predictions, and synthetic accessibility values are computational estimates with explicit model uncertainty — not experimentally confirmed binding.',
    ...payload,
  };
  triggerDownload(
    `helixforge_report_${payload.target.pdbId.toLowerCase()}.json`,
    JSON.stringify(bundle, null, 2),
    'application/json'
  );
}

export function exportBioIntelReportJson(
  payload: Record<string, unknown>,
  filename = 'biointelligence_evidence_report.json'
): void {
  triggerDownload(filename, JSON.stringify(payload, null, 2), 'application/json');
}

