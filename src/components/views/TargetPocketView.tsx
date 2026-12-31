import { Check, Upload } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import { TARGET_UNIPROT_MAP } from '../../lib/data/biointel';
import { buildDockedPose, parseStructureFile } from '../../lib/protein';
import type { ProteinTarget, WorkspaceRoute } from '../../lib/types';
import { ProteinViewer3D, type Viewer3DLayers } from '../ProteinViewer3D';

interface TargetPocketViewProps {
  targets: ProteinTarget[];
  activeTarget: ProteinTarget;
  onSelectTarget: (targetId: string) => void;
  onAddCustomTarget: (target: ProteinTarget) => void;
  onSelectPocket: (pocketId: string) => void;
  onToggleRequiredPharmacophore: (pocketId: string, phId: string) => void;
  onNavigate: (route: WorkspaceRoute) => void;
}

const LEGEND_ATOMS = [
  { label: 'H', color: '#e2e8f0' },
  { label: 'C', color: '#38bdf8' },
  { label: 'N', color: '#3b82f6' },
  { label: 'O', color: '#ef4444' },
  { label: 'F', color: '#22c55e' },
  { label: 'P', color: '#f97316' },
  { label: 'S', color: '#facc15' },
  { label: 'Cl', color: '#16a34a' },
  { label: 'Br', color: '#991b1b' },
];

const LEGEND_PHARM = [
  { label: 'AROM', color: '#f97316' },
  { label: 'HACC', color: '#ef4444' },
  { label: 'HDON', color: '#06b6d4' },
  { label: 'HYD', color: '#22c55e' },
  { label: 'CYCL', color: '#6366f1' },
];

export function TargetPocketView({
  targets,
  activeTarget,
  onSelectTarget,
  onAddCustomTarget,
  onSelectPocket,
  onToggleRequiredPharmacophore,
  onNavigate,
}: TargetPocketViewProps) {
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [uploadMsg, setUploadMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [pocketTab, setPocketTab] = useState<'ligand-centered' | 'alternative'>('ligand-centered');
  const [renderMode, setRenderMode] = useState<'lines' | 'sticks'>('sticks');
  const [siteScale, setSiteScale] = useState(1.0);
  const [layers, setLayers] = useState<Viewer3DLayers>({
    proteinRibbon: true,
    residues: true,
    pocketMesh: false,
    ligand: true,
    comparePose: false,
    pharmacophore: true,
    interactions: true,
    waters: true,
  });

  const activePocket =
    activeTarget.pockets.find((p) => p.id === activeTarget.activePocketId) ?? activeTarget.pockets[0];

  const displayedPockets = activeTarget.pockets.filter((p) => p.mode === pocketTab);
  const pocketResidues = useMemo(() => {
    const idSet = new Set(activePocket.residueIds);
    return activeTarget.residues.filter((r) => idSet.has(r.id));
  }, [activeTarget, activePocket]);

  const refPose = useMemo(
    () =>
      buildDockedPose(
        activeTarget.coCrystalLigandName,
        activeTarget.coCrystalLigandSmiles,
        activeTarget,
        activePocket,
        0
      ),
    [activeTarget, activePocket]
  );

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    const text = await file.text();
    const { target, error } = parseStructureFile(file.name, text);
    if (error || !target) {
      setUploadMsg({ kind: 'err', text: error ?? 'Failed to parse PDB/mmCIF file.' });
      return;
    }
    onAddCustomTarget(target);
    setPocketTab('ligand-centered');
    setUploadMsg({
      kind: 'ok',
      text: `Loaded ${file.name} (${target.residues.length} residues, ${target.pockets.length} detected pockets).`,
    });
  };

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-4">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Structure-Based Target &amp; Pocket Setup</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Select a built-in crystal structure or upload a local PDB/mmCIF file to define binding site geometry and required pharmacophore points.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('biointel')}
            className="px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Protein Function &amp; GO →
          </button>
          <button
            type="button"
            onClick={() => onNavigate('generator')}
            className="px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            Condition Generator on {activeTarget.pdbId} →
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left Setup Column (inspired by screenshot #8) */}
        <div className="xl:col-span-5 space-y-4">
          {/* Target Structure Card */}
          <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">Target Structure</h2>
                <p className="text-xs text-slate-500">
                  Protein target for pocket-conditioned generation and interaction analysis
                </p>
              </div>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload PDB / mmCIF
              </button>
              <input
                ref={fileRef}
                type="file"
                accept=".pdb,.cif,.mmcif,.ent"
                className="hidden"
                onChange={(e) => handleUpload(e.target.files?.[0])}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <label className="text-xs text-slate-600">
                <span className="block mb-1 font-medium">Active Target</span>
                <select
                  value={activeTarget.id}
                  onChange={(e) => onSelectTarget(e.target.value)}
                  className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
                >
                  {targets.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.pdbId} — {t.name.split('(')[0].trim()}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-xs text-slate-600">
                <span className="block mb-1 font-medium">Chain / Resolution / UniProt</span>
                <div className="rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-mono text-slate-700">
                  Chain {activeTarget.activeChain} · {activeTarget.resolution} · {TARGET_UNIPROT_MAP[activeTarget.id]?.accession ?? activeTarget.method}
                </div>
              </label>
            </div>

            {uploadMsg && (
              <div
                className={`text-xs px-2.5 py-1.5 rounded border ${
                  uploadMsg.kind === 'ok'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-rose-50 border-rose-200 text-rose-800'
                }`}
              >
                {uploadMsg.text}
              </div>
            )}

            <p className="text-[11px] text-slate-500 leading-relaxed border-t border-slate-100 pt-2">
              {activeTarget.hasMissingResiduesNote}
            </p>
          </div>

          {/* Pocket Selector & Pharmacophore Points */}
          <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Pocket &amp; Binding Points</h2>
              <p className="text-xs text-slate-500">
                Select a binding cavity and toggle required pharmacophore constraints
              </p>
            </div>

            <div className="grid grid-cols-2 border border-slate-300 rounded overflow-hidden text-[11px] font-semibold">
              <button
                type="button"
                onClick={() => {
                  setPocketTab('ligand-centered');
                  const first = activeTarget.pockets.find((p) => p.mode === 'ligand-centered');
                  if (first) onSelectPocket(first.id);
                }}
                className={`py-2 px-2 uppercase tracking-wide whitespace-nowrap cursor-pointer ${
                  pocketTab === 'ligand-centered'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Pocket Around Ligand
              </button>
              <button
                type="button"
                onClick={() => {
                  setPocketTab('alternative');
                  const alt = activeTarget.pockets.find((p) => p.mode === 'alternative');
                  if (alt) onSelectPocket(alt.id);
                }}
                className={`py-2 px-2 uppercase tracking-wide whitespace-nowrap cursor-pointer border-l border-slate-300 ${
                  pocketTab === 'alternative'
                    ? 'bg-blue-600 text-white'
                    : 'bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                Alternative Pockets
              </button>
            </div>

            {/* Pocket list & geometry metrics */}
            <div className="space-y-2">
              {displayedPockets.map((pkt) => {
                const isActive = pkt.id === activePocket.id;
                return (
                  <button
                    key={pkt.id}
                    type="button"
                    onClick={() => onSelectPocket(pkt.id)}
                    className={`w-full text-left rounded border px-3 py-2.5 cursor-pointer transition-colors ${
                      isActive ? 'border-blue-600 bg-blue-50/40' : 'border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-slate-900">{pkt.name}</span>
                      <span className="text-[11px] font-mono tabular-nums text-teal-700">
                        Druggability {(pkt.druggabilityEst * 100).toFixed(0)}%
                      </span>
                    </div>
                    <div className="grid grid-cols-4 gap-2 mt-2 text-[11px] font-mono tabular-nums text-slate-600">
                      <div>
                        <span className="text-slate-400 block text-[10px]">Depth</span>
                        {pkt.depth.toFixed(2)}
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Surf. Area</span>
                        {pkt.surfaceArea} Å²
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">Volume</span>
                        {pkt.volume} Å³
                      </div>
                      <div>
                        <span className="text-slate-400 block text-[10px]">SASA</span>
                        {pkt.sasa} Å²
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Pharmacophore Points */}
            <div className="border border-slate-200 rounded divide-y divide-slate-100 max-h-[210px] overflow-y-auto">
              {activePocket.pharmacophores.map((pt) => (
                <button
                  key={pt.id}
                  type="button"
                  onClick={() => onToggleRequiredPharmacophore(activePocket.id, pt.id)}
                  className="w-full flex items-center justify-between px-3 py-2 text-xs hover:bg-slate-50 cursor-pointer"
                >
                  <span className="flex items-center gap-2">
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center ${
                        pt.required
                          ? 'border-blue-600 bg-blue-600 text-white'
                          : 'border-slate-300 bg-white'
                      }`}
                    >
                      {pt.required && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <span className="font-mono text-slate-800">{pt.label}</span>
                  </span>
                  <span className="text-[11px] font-mono text-slate-500">
                    {pt.residueRef ?? 'pocket'} {pt.required ? '· required' : ''}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Right 3D Pocket Viewer + Surrounding Residues */}
        <div className="xl:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
            {/* Layer controls + Lines/Sticks toggle matching screenshot #8 */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-700">
                {(
                  [
                    ['proteinRibbon', 'Protein'],
                    ['pocketMesh', 'Pocket'],
                    ['ligand', 'Ligand'],
                    ['pharmacophore', 'Pharmacophore'],
                    ['interactions', 'Contacts'],
                  ] as Array<[keyof Viewer3DLayers, string]>
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={layers[key]}
                      onChange={(e) => setLayers((prev) => ({ ...prev, [key]: e.target.checked }))}
                      className="rounded border-slate-300 text-blue-600"
                    />
                    <span>{label}</span>
                  </label>
                ))}
              </div>

              <div className="inline-flex border border-slate-300 rounded overflow-hidden text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setRenderMode('lines')}
                  className={`px-2.5 py-1 uppercase cursor-pointer ${
                    renderMode === 'lines' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Lines
                </button>
                <button
                  type="button"
                  onClick={() => setRenderMode('sticks')}
                  className={`px-2.5 py-1 uppercase border-l border-slate-300 cursor-pointer ${
                    renderMode === 'sticks' ? 'bg-blue-600 text-white' : 'bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  Sticks
                </button>
              </div>
            </div>

            <div className="h-[400px]">
              <ProteinViewer3D
                target={activeTarget}
                pocket={activePocket}
                pose={refPose}
                renderMode={renderMode}
                layers={layers}
                siteScale={siteScale}
                theme="light"
                heightClass="h-[400px]"
              />
            </div>

            {/* Binding site scale slider + element/pharmacophore color legend */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center gap-3 text-xs text-slate-600">
                <span className="font-medium shrink-0">Binding site scale</span>
                <input
                  type="range"
                  min={0.65}
                  max={1.45}
                  step={0.05}
                  value={siteScale}
                  onChange={(e) => setSiteScale(parseFloat(e.target.value))}
                  className="flex-1 accent-blue-600"
                />
                <span className="font-mono tabular-nums w-10 text-right">{siteScale.toFixed(2)}×</span>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-600 pt-1 border-t border-slate-100">
                {LEGEND_ATOMS.map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs border border-slate-300" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                ))}
                <span className="text-slate-300">|</span>
                {LEGEND_PHARM.map((item) => (
                  <span key={item.label} className="inline-flex items-center gap-1">
                    <span className="w-2.5 h-2.5 rounded-xs" style={{ backgroundColor: item.color }} />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* Surrounding Pocket Residues Table */}
          <div className="bg-white border border-slate-200 rounded overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                Pocket Lining Residues ({pocketResidues.length})
              </h3>
              <span className="text-[11px] font-mono text-slate-500">
                Ref ligand: {activeTarget.coCrystalLigandName}
              </span>
            </div>
            <div className="overflow-x-auto max-h-[190px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 sticky top-0">
                  <tr>
                    <th className="text-left font-semibold px-4 py-1.5">Residue</th>
                    <th className="text-left font-semibold px-3 py-1.5">Chain</th>
                    <th className="text-left font-semibold px-3 py-1.5">Property</th>
                    <th className="text-right font-semibold px-4 py-1.5">Cα (x, y, z) Å</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {pocketResidues.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50">
                      <td className="px-4 py-1.5 font-medium text-slate-900">{r.resName} {r.resSeq}</td>
                      <td className="px-3 py-1.5 text-slate-600">{r.chain}</td>
                      <td className="px-3 py-1.5 font-sans text-slate-700 capitalize">{r.category}</td>
                      <td className="px-4 py-1.5 text-right text-slate-500">
                        {r.ca.map((v) => v.toFixed(1)).join(', ')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
