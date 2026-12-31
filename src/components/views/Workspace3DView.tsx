import { Download, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import { exportComplexPdb } from '../../lib/export';
import { buildDockedPose } from '../../lib/protein';
import type { CandidateMolecule, ProteinTarget } from '../../lib/types';
import { Interaction2DSvg } from '../Interaction2DSvg';
import { Molecule2DSvg } from '../Molecule2DSvg';
import {
  ProteinViewer3D,
  type Viewer3DLayers,
  type Viewer3DSelection,
} from '../ProteinViewer3D';

interface Workspace3DViewProps {
  targets: ProteinTarget[];
  activeTarget: ProteinTarget;
  candidates: CandidateMolecule[];
  activeCandidateId: string;
  onSelectTarget: (id: string) => void;
  onSelectCandidate: (id: string) => void;
  onUpdateCandidate: (id: string, patch: Partial<CandidateMolecule>) => void;
  onAskBioIntel?: (candidate: CandidateMolecule, contactCount: number) => void;
}

export function Workspace3DView({
  targets,
  activeTarget,
  candidates,
  activeCandidateId,
  onSelectTarget,
  onSelectCandidate,
  onUpdateCandidate,
  onAskBioIntel,
}: Workspace3DViewProps) {
  const [rightMode, setRightMode] = useState<'3d-only' | 'split-2d'>('split-2d');
  const [renderMode, setRenderMode] = useState<'sticks' | 'lines'>('sticks');
  const [compareId, setCompareId] = useState<string>('');
  const [poseIndex, setPoseIndex] = useState(0);
  const [selection, setSelection] = useState<Viewer3DSelection | null>(null);
  const [layers, setLayers] = useState<Viewer3DLayers>({
    proteinRibbon: true,
    residues: true,
    pocketMesh: true,
    ligand: true,
    comparePose: true,
    pharmacophore: false,
    interactions: true,
    waters: true,
  });

  const activeCandidate =
    candidates.find((c) => c.id === activeCandidateId) ?? candidates[0];
  const compareCandidate = compareId
    ? candidates.find((c) => c.id === compareId) ?? null
    : null;
  const activePocket =
    activeTarget.pockets.find((p) => p.id === activeTarget.activePocketId) ??
    activeTarget.pockets[0];

  const primaryPose = useMemo(
    () =>
      buildDockedPose(
        activeCandidate.id,
        activeCandidate.smiles,
        activeTarget,
        activePocket,
        poseIndex
      ),
    [activeCandidate, activeTarget, activePocket, poseIndex]
  );

  const comparePose = useMemo(
    () =>
      compareCandidate
        ? buildDockedPose(
            compareCandidate.id,
            compareCandidate.smiles,
            activeTarget,
            activePocket,
            0
          )
        : null,
    [compareCandidate, activeTarget, activePocket]
  );

  const selectedResidueId = selection?.kind === 'residue' ? selection.id : null;

  return (
    <div className="flex flex-col h-[calc(100vh-52px)] min-h-[620px] bg-slate-950 text-slate-100">
      {/* Compact Top Viewer Control Ribbon */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 bg-slate-900 border-b border-slate-800 text-xs">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={activeTarget.id}
            onChange={(e) => onSelectTarget(e.target.value)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-mono text-slate-100"
          >
            {targets.map((t) => (
              <option key={t.id} value={t.id}>
                {t.pdbId} — {t.name.split('(')[0].trim()}
              </option>
            ))}
          </select>

          <select
            value={poseIndex}
            onChange={(e) => setPoseIndex(Number(e.target.value))}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-mono text-slate-200"
          >
            <option value={0}>Pose 1 (top ranked)</option>
            <option value={1}>Pose 2 (alt orientation)</option>
            <option value={2}>Pose 3 (alt orientation)</option>
          </select>

          <select
            value={compareId}
            onChange={(e) => setCompareId(e.target.value)}
            className="rounded border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-mono text-slate-200"
          >
            <option value="">Overlay compare: None</option>
            {candidates
              .filter((c) => c.id !== activeCandidate.id)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  Overlay: {c.name}
                </option>
              ))}
          </select>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex border border-slate-700 rounded overflow-hidden text-[11px]">
            <button
              type="button"
              onClick={() => setRenderMode('sticks')}
              className={`px-2 py-1 cursor-pointer ${
                renderMode === 'sticks' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Sticks
            </button>
            <button
              type="button"
              onClick={() => setRenderMode('lines')}
              className={`px-2 py-1 border-l border-slate-700 cursor-pointer ${
                renderMode === 'lines' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Lines
            </button>
          </div>

          <div className="inline-flex border border-slate-700 rounded overflow-hidden text-[11px]">
            <button
              type="button"
              onClick={() => setRightMode('split-2d')}
              className={`px-2.5 py-1 cursor-pointer ${
                rightMode === 'split-2d' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              3D + 2D Map
            </button>
            <button
              type="button"
              onClick={() => setRightMode('3d-only')}
              className={`px-2.5 py-1 border-l border-slate-700 cursor-pointer ${
                rightMode === '3d-only' ? 'bg-teal-600 text-white' : 'bg-slate-800 text-slate-300'
              }`}
            >
              Full 3D
            </button>
          </div>

          <button
            type="button"
            onClick={() => exportComplexPdb(activeTarget, primaryPose, activeCandidate.name)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3 h-3" />
            PDB
          </button>
        </div>
      </div>

      {/* Main Split Body */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Candidate & Score Rail (inspired by TYK2 screenshot #7) */}
        <aside className="lg:col-span-3 xl:col-span-2 bg-slate-900 border-r border-slate-800 flex flex-col min-h-0">
          <div className="p-3 border-b border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-mono font-semibold text-teal-300">{activeCandidate.name}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onUpdateCandidate(activeCandidate.id, { vote: activeCandidate.vote === 1 ? 0 : 1 })}
                  className={`p-1 rounded hover:bg-slate-800 cursor-pointer ${activeCandidate.vote === 1 ? 'text-emerald-400' : 'text-slate-500'}`}
                >
                  <ThumbsUp className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCandidate(activeCandidate.id, { vote: activeCandidate.vote === -1 ? 0 : -1 })}
                  className={`p-1 rounded hover:bg-slate-800 cursor-pointer ${activeCandidate.vote === -1 ? 'text-rose-400' : 'text-slate-500'}`}
                >
                  <ThumbsDown className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="h-[104px] bg-[#070a10] rounded border border-slate-800 p-1">
              <Molecule2DSvg smiles={activeCandidate.smiles} dark className="w-full h-full" />
            </div>

            <div className="space-y-1 text-[11px] font-mono tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-400">Dock est.</span>
                <span className="text-slate-100 font-semibold">
                  {primaryPose.scoreKcalMol.toFixed(2)} ± {primaryPose.uncertaintyKcalMol.toFixed(2)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Pharm. fit</span>
                <span className="text-teal-300">{(primaryPose.pharmacophoreFit * 100).toFixed(0)}%</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Steric clash</span>
                <span className={primaryPose.clashCount > 0 ? 'text-rose-400' : 'text-emerald-400'}>
                  {primaryPose.clashCount}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">MW / LogP</span>
                <span className="text-slate-200">
                  {activeCandidate.descriptors.mw.toFixed(0)} / {activeCandidate.descriptors.logP.toFixed(2)}
                </span>
              </div>
            </div>
            <p className="text-[10px] text-slate-400 leading-snug">
              Predicted pose estimate — not experimental X-ray binding proof.
            </p>
            {onAskBioIntel && (
              <button
                type="button"
                onClick={() => onAskBioIntel(activeCandidate, primaryPose.interactions.length)}
                className="w-full py-1.5 px-2 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-[11px] font-medium text-teal-300 cursor-pointer"
              >
                Explain w/ BioIntelligence →
              </button>
            )}
          </div>

          {/* Layer Visibility Controls */}
          <div className="p-3 border-b border-slate-800">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Visible Layers
            </div>
            <div className="grid grid-cols-2 gap-1 text-[11px] text-slate-300">
              {(
                [
                  ['proteinRibbon', 'Ribbon'],
                  ['residues', 'Residues'],
                  ['pocketMesh', 'Pocket Mesh'],
                  ['ligand', 'Ligand'],
                  ['pharmacophore', 'Pharm.'],
                  ['interactions', 'Contacts'],
                  ['waters', 'Waters'],
                  ['comparePose', 'Overlay'],
                ] as Array<[keyof Viewer3DLayers, string]>
              ).map(([key, label]) => (
                <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={layers[key]}
                    onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                    className="rounded border-slate-600 bg-slate-800 text-teal-500"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </div>

          {/* Scrollable Candidate Switcher */}
          <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
            {candidates.map((c) => {
              const active = c.id === activeCandidate.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => {
                    onSelectCandidate(c.id);
                    setPoseIndex(0);
                    setSelection(null);
                  }}
                  className={`w-full text-left px-2 py-1.5 rounded border cursor-pointer flex items-center justify-between text-[11px] ${
                    active
                      ? 'border-teal-500 bg-teal-950/50 text-teal-200'
                      : 'border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <span className="font-mono font-medium truncate">{c.name}</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {c.predictedDockingScore.toFixed(1)}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center 3D WebGL Canvas + Optional Inspector Strip */}
        <div
          className={`${
            rightMode === 'split-2d' ? 'lg:col-span-5 xl:col-span-5' : 'lg:col-span-9 xl:col-span-10'
          } flex flex-col min-h-[380px] p-3 gap-2`}
        >
          <div className="flex-1 min-h-0">
            <ProteinViewer3D
              target={activeTarget}
              pocket={activePocket}
              pose={primaryPose}
              comparePose={comparePose}
              renderMode={renderMode}
              layers={layers}
              theme="dark"
              heightClass="h-full min-h-[340px]"
              onSelect={setSelection}
              selectedResidueId={selectedResidueId}
            />
          </div>

          {/* Click Selection Inspector Bar (below canvas, never overlaid) */}
          <div className="bg-slate-900 border border-slate-800 rounded px-3 py-2 flex items-center justify-between text-xs">
            {selection ? (
              <div>
                <span className="font-mono font-semibold text-teal-300">{selection.label}</span>
                <span className="text-slate-400 ml-2">{selection.detail}</span>
              </div>
            ) : (
              <span className="text-slate-400">
                Click any ligand atom, pocket residue, pharmacophore sphere, or water molecule in 3D to inspect. Drag to orbit, scroll to zoom.
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-400 shrink-0 ml-2">
              {primaryPose.interactions.length} contacts
            </span>
          </div>
        </div>

        {/* Right Split 2D Interaction Designer Diagram */}
        {rightMode === 'split-2d' && (
          <div className="lg:col-span-4 xl:col-span-5 p-3 pl-0 flex flex-col min-h-[340px]">
            <Interaction2DSvg
              smiles={activeCandidate.smiles}
              pose={primaryPose}
              targetPdbId={activeTarget.pdbId}
              selectedResidueId={selectedResidueId}
              onSelectResidue={(resId) => {
                const res = activeTarget.residues.find((r) => r.id === resId);
                if (!res) return;
                setSelection({
                  kind: 'residue',
                  id: res.id,
                  label: `${res.resName} ${res.resSeq}`,
                  detail: `Category: ${res.category} · Highlighted from 2D interaction map`,
                  position: res.sideChainEnd,
                });
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
