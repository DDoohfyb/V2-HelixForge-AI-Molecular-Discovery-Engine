import { Plus, Sparkles, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { internalDiversity, parseSmiles } from '../../lib/chemistry';
import { generateCandidates } from '../../lib/generator';
import type {
  CandidateMolecule,
  FragmentItem,
  GenerationConfig,
  LinkerType,
  ProteinTarget,
  WorkspaceRoute,
} from '../../lib/types';
import { Molecule2DSvg } from '../Molecule2DSvg';

interface GeneratorViewProps {
  activeTarget: ProteinTarget;
  fragments: FragmentItem[];
  existingCandidates: CandidateMolecule[];
  onAddFragment: (frag: FragmentItem) => void;
  onRemoveFragment: (id: string) => void;
  onToggleFragment: (id: string) => void;
  onAppendGenerated: (newMols: CandidateMolecule[]) => void;
  onSelectCandidate: (id: string, route?: WorkspaceRoute) => void;
}

const ALL_LINKERS: Array<{ id: LinkerType; label: string }> = [
  { id: 'RWMol_direct', label: 'Direct bond' },
  { id: 'RWMol_CH2', label: '-CH2-' },
  { id: 'RWMol_O', label: '-O- (ether)' },
  { id: 'RWMol_NH', label: '-NH-' },
  { id: 'RWMol_CO', label: '-C(=O)-' },
  { id: 'RWMol_CH2CH2', label: '-CH2CH2-' },
  { id: 'RWMol_amide', label: '-C(=O)NH-' },
];

export function GeneratorView({
  activeTarget,
  fragments,
  existingCandidates,
  onAddFragment,
  onRemoveFragment,
  onToggleFragment,
  onAppendGenerated,
  onSelectCandidate,
}: GeneratorViewProps) {
  const [config, setConfig] = useState<GenerationConfig>({
    mode: 'linking',
    linkers: ['RWMol_direct', 'RWMol_CH2', 'RWMol_O', 'RWMol_NH'],
    targetWeight: 0.5,
    qedWeight: 0.3,
    saWeight: 0.2,
    maxMw: 500,
    maxLogP: 5.0,
    minHeavyAtoms: 6,
    maxHeavyAtoms: 38,
    maxCandidates: 16,
    enforceLipinski: true,
    pocketConditioned: true,
    deduplicateNovel: true,
    seedOffset: 0,
  });

  const [newName, setNewName] = useState('');
  const [newSmiles, setNewSmiles] = useState('');
  const [addError, setAddError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [lastBatch, setLastBatch] = useState<CandidateMolecule[]>([]);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const selectedFragments = useMemo(() => fragments.filter((f) => f.selected), [fragments]);
  const lastBatchStats = useMemo(() => {
    if (lastBatch.length === 0) return null;
    const avgMw = lastBatch.reduce((s, c) => s + c.descriptors.mw, 0) / lastBatch.length;
    const avgLogP = lastBatch.reduce((s, c) => s + c.descriptors.logP, 0) / lastBatch.length;
    const avgDock = lastBatch.reduce((s, c) => s + c.predictedDockingScore, 0) / lastBatch.length;
    const diversity = internalDiversity(lastBatch.map((c) => c.smiles));
    return { avgMw, avgLogP, avgDock, diversity };
  }, [lastBatch]);

  const handleAddFragment = () => {
    const trimmed = newSmiles.trim();
    const parsed = parseSmiles(trimmed);
    if (!parsed.valid) {
      setAddError(parsed.error ?? 'Invalid SMILES string.');
      return;
    }
    setAddError(null);
    onAddFragment({
      id: `frag-custom-${Date.now()}`,
      name: newName.trim() || `Custom-${fragments.length + 1}`,
      smiles: trimmed,
      source: 'Custom',
      heavyAtoms: parsed.heavyAtomCount,
      attachmentCount: Math.max(1, (trimmed.match(/\*/g) ?? []).length),
      selected: true,
    });
    setNewName('');
    setNewSmiles('');
  };

  const toggleLinker = (id: LinkerType) => {
    setConfig((prev) => {
      const has = prev.linkers.includes(id);
      const next = has ? prev.linkers.filter((l) => l !== id) : [...prev.linkers, id];
      return { ...prev, linkers: next.length > 0 ? next : [id] };
    });
  };

  const handleRunGeneration = () => {
    if (selectedFragments.length === 0) {
      setStatusMessage('Select at least one starting fragment to run generation.');
      return;
    }
    setIsRunning(true);
    setStatusMessage(null);
    // Run asynchronously so UI paints running state cleanly
    window.setTimeout(() => {
      const existingSet = new Set(existingCandidates.map((c) => c.smiles));
      const results = generateCandidates(selectedFragments, config, existingSet, activeTarget);
      setLastBatch(results);
      if (results.length > 0) {
        onAppendGenerated(results);
        setConfig((prev) => ({ ...prev, seedOffset: prev.seedOffset + 1 }));
        setStatusMessage(
          `Generated ${results.length} novel valid candidate${results.length === 1 ? '' : 's'} using ${config.mode} mode and saved to library.`
        );
      } else {
        setStatusMessage(
          'No new unique candidates passed your current MW/LogP/Lipinski filters. Relax constraints or select more fragments.'
        );
      }
      setIsRunning(false);
    }, 120);
  };

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-4">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Fragment Designer &amp; Generator</h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Assemble novel candidates via RWMol-style linking, growing, or merging, scored by the notebook&apos;s composite reward formula against <span className="font-mono font-medium">{activeTarget.pdbId}</span>.
          </p>
        </div>
        <button
          type="button"
          disabled={isRunning}
          onClick={handleRunGeneration}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-teal-700 hover:bg-teal-800 disabled:bg-slate-400 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {isRunning ? 'Generating…' : `Run ${config.mode.charAt(0).toUpperCase() + config.mode.slice(1)} Batch`}
        </button>
      </div>

      {statusMessage && (
        <div className="px-3.5 py-2 rounded border border-teal-200 bg-teal-50 text-teal-900 text-xs">
          {statusMessage}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Left: Fragment Library + Add Custom SMILES */}
        <div className="xl:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Starting Fragment Library ({selectedFragments.length} selected)
                </h2>
                <p className="text-xs text-slate-500">
                  Includes real BRICS fragments extracted from ESOL train split plus kinase hinge cores
                </p>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
              {fragments.map((frag) => (
                <div
                  key={frag.id}
                  onClick={() => onToggleFragment(frag.id)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') onToggleFragment(frag.id); }}
                  className={`relative border rounded p-2 transition-colors cursor-pointer ${
                    frag.selected
                      ? 'border-teal-600 bg-teal-50/40'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 mb-1">
                    <input
                      type="checkbox"
                      checked={Boolean(frag.selected)}
                      onChange={() => onToggleFragment(frag.id)}
                      onClick={(e) => e.stopPropagation()}
                      className="rounded border-slate-300 text-teal-700"
                    />
                    {frag.source === 'Custom' && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRemoveFragment(frag.id);
                        }}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Remove custom fragment"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                  <div className="h-[68px] flex items-center justify-center">
                    <Molecule2DSvg smiles={frag.smiles} className="w-full h-full" />
                  </div>
                  <div className="mt-1">
                    <div className="text-[11px] font-semibold text-slate-800 truncate">{frag.name}</div>
                    <div className="text-[10px] font-mono text-slate-500 truncate">{frag.smiles}</div>
                  </div>
                </div>
              ))}
            </div>

            {/* Add custom SMILES input */}
            <div className="border-t border-slate-200 pt-3">
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                <label className="sm:col-span-3 text-xs text-slate-600">
                  <span className="block mb-1 font-medium">Fragment Name</span>
                  <input
                    type="text"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="e.g. Indole Core"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
                  />
                </label>
                <label className="sm:col-span-7 text-xs text-slate-600">
                  <span className="block mb-1 font-medium">Custom SMILES (optional [n*] attachment)</span>
                  <input
                    type="text"
                    value={newSmiles}
                    onChange={(e) => setNewSmiles(e.target.value)}
                    placeholder="e.g. c1ccc2[nH]ccc2c1"
                    className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs font-mono text-slate-900"
                  />
                </label>
                <div className="sm:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddFragment}
                    className="w-full inline-flex items-center justify-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
              </div>
              {addError && <p className="text-xs text-rose-600 mt-1">{addError}</p>}
            </div>
          </div>
        </div>

        {/* Right: Generation Controls */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded p-4 space-y-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Generation &amp; Optimization Controls</h2>
            <p className="text-xs text-slate-500">
              Exact reward: <span className="font-mono">w_t·Dock + w_q·QED + w_s·SA_norm − Lipinski_penalties</span>
            </p>
          </div>

          {/* Mode */}
          <div className="grid grid-cols-3 border border-slate-300 rounded overflow-hidden text-xs font-medium">
            {(['linking', 'growing', 'merging'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setConfig((prev) => ({ ...prev, mode: m }))}
                className={`py-1.5 capitalize cursor-pointer border-r last:border-r-0 border-slate-300 ${
                  config.mode === m ? 'bg-teal-700 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {m}
              </button>
            ))}
          </div>

          {/* Linker Selection (for linking mode) */}
          {config.mode === 'linking' && (
            <div>
              <span className="text-xs font-medium text-slate-700 block mb-1.5">Linker Motifs</span>
              <div className="flex flex-wrap gap-1.5">
                {ALL_LINKERS.map((lk) => {
                  const active = config.linkers.includes(lk.id);
                  return (
                    <button
                      key={lk.id}
                      type="button"
                      onClick={() => toggleLinker(lk.id)}
                      className={`px-2 py-1 rounded text-[11px] font-mono border cursor-pointer ${
                        active
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {lk.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Objective Weights */}
          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <span className="text-xs font-medium text-slate-700 block">Composite Reward Weights</span>
            {(
              [
                ['targetWeight', 'Pocket / Docking Weight', 0, 1],
                ['qedWeight', 'QED Drug-Likeness Weight', 0, 1],
                ['saWeight', 'Synthetic Accessibility Weight', 0, 1],
              ] as const
            ).map(([key, label, min, max]) => (
              <div key={key} className="grid grid-cols-12 items-center gap-2 text-xs">
                <span className="col-span-6 text-slate-600">{label}</span>
                <input
                  type="range"
                  min={min}
                  max={max}
                  step={0.05}
                  value={config[key]}
                  onChange={(e) => setConfig((prev) => ({ ...prev, [key]: parseFloat(e.target.value) }))}
                  className="col-span-4 accent-teal-700"
                />
                <span className="col-span-2 text-right font-mono tabular-nums text-slate-800">
                  {config[key].toFixed(2)}
                </span>
              </div>
            ))}
          </div>

          {/* Chemical Constraints */}
          <div className="grid grid-cols-2 gap-3 border-t border-slate-100 pt-3 text-xs">
            <label className="text-slate-600">
              <span className="block mb-1">Max MW (Da)</span>
              <input
                type="number"
                value={config.maxMw}
                min={150}
                max={750}
                onChange={(e) => setConfig((prev) => ({ ...prev, maxMw: Number(e.target.value) || 500 }))}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-900"
              />
            </label>
            <label className="text-slate-600">
              <span className="block mb-1">Max LogP</span>
              <input
                type="number"
                step={0.5}
                value={config.maxLogP}
                min={1}
                max={8}
                onChange={(e) => setConfig((prev) => ({ ...prev, maxLogP: Number(e.target.value) || 5 }))}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-900"
              />
            </label>
            <label className="text-slate-600">
              <span className="block mb-1">Batch Limit</span>
              <input
                type="number"
                value={config.maxCandidates}
                min={4}
                max={40}
                onChange={(e) => setConfig((prev) => ({ ...prev, maxCandidates: Math.min(40, Math.max(4, Number(e.target.value) || 12)) }))}
                className="w-full rounded border border-slate-300 px-2 py-1 font-mono tabular-nums text-slate-900"
              />
            </label>
            <div className="flex flex-col justify-end space-y-1">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enforceLipinski}
                  onChange={(e) => setConfig((prev) => ({ ...prev, enforceLipinski: e.target.checked }))}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Strict Lipinski filter</span>
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.pocketConditioned}
                  onChange={(e) => setConfig((prev) => ({ ...prev, pocketConditioned: e.target.checked }))}
                  className="rounded border-slate-300 text-teal-700"
                />
                <span>Score inside {activeTarget.pdbId} pocket</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Generated Carousel Tray (inspired by Qgen screenshot #5, adapted cleanly to scientific workbench) */}
      {lastBatch.length > 0 && lastBatchStats && (
        <div className="bg-[#0b1120] border border-slate-800 rounded p-4 text-slate-100 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b border-slate-800 pb-3">
            <div className="flex items-baseline gap-4 flex-wrap">
              <div>
                <span className="text-2xl font-mono font-semibold tabular-nums text-teal-400">
                  {lastBatch.length}
                </span>
                <span className="text-xs text-slate-400 ml-1.5">generated candidates</span>
              </div>
              <div className="text-xs font-mono tabular-nums text-slate-300">
                AVG MW {lastBatchStats.avgMw.toFixed(1)} Da · AVG LogP {lastBatchStats.avgLogP.toFixed(2)} · AVG Dock {lastBatchStats.avgDock.toFixed(2)} kcal/mol · Diversity {lastBatchStats.diversity.toFixed(3)}
              </div>
            </div>
            <span className="text-[11px] font-mono text-slate-400">
              Computational estimates · Saved to Candidates
            </span>
          </div>

          <div className="flex gap-3 overflow-x-auto pb-2">
            {lastBatch.map((cand) => (
              <button
                key={cand.id}
                type="button"
                onClick={() => onSelectCandidate(cand.id, 'viewer3d')}
                className="w-[210px] shrink-0 text-left bg-slate-900 border border-slate-700 hover:border-teal-400 rounded p-2.5 cursor-pointer transition-colors"
              >
                <div className="flex items-center justify-between mb-1">
                  <span className="text-xs font-mono font-semibold text-teal-300">{cand.name}</span>
                  <span className="text-[10px] font-mono text-slate-400">{cand.linker.replace('RWMol_', '')}</span>
                </div>
                <div className="h-[88px] flex items-center justify-center bg-[#070a10] rounded mb-2">
                  <Molecule2DSvg smiles={cand.smiles} dark className="w-full h-full p-1" highlightColor="#5eead4" />
                </div>
                <div className="space-y-0.5 text-[11px] font-mono tabular-nums">
                  <div className="flex justify-between text-slate-400">
                    <span>Formula</span>
                    <span className="text-slate-200">{cand.descriptors.formula}</span>
                  </div>
                  <div className="flex justify-between text-slate-400">
                    <span>MW / LogP</span>
                    <span className="text-slate-200">{cand.descriptors.mw.toFixed(0)} / {cand.descriptors.logP.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-400 pt-1 border-t border-slate-800">
                    <span>Dock est.</span>
                    <span className="text-teal-300 font-semibold">{cand.predictedDockingScore.toFixed(2)}</span>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
