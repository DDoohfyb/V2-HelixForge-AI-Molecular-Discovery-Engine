import { Layers, Pin, Search, Star, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from 'recharts';
import { computeCLogDCurve, morganFingerprint, tanimotoSimilarity } from '../../lib/chemistry';
import type {
  CandidateMolecule,
  CandidatePriority,
  CandidateStatus,
  WorkspaceRoute,
} from '../../lib/types';
import { Molecule2DSvg } from '../Molecule2DSvg';

interface CandidatesViewProps {
  candidates: CandidateMolecule[];
  activeCandidateId: string;
  pinnedReferenceId: string;
  onSelectCandidate: (id: string) => void;
  onOpen3D: (id: string, route?: WorkspaceRoute) => void;
  onPinReference: (id: string) => void;
  onUpdateCandidate: (id: string, patch: Partial<CandidateMolecule>) => void;
  onAddComment: (id: string, text: string) => void;
  onAskBioIntel?: (candidate: CandidateMolecule) => void;
}

const COMPARE_COLORS = ['#0f766e', '#2563eb', '#d97706'];
const STATUS_OPTIONS: CandidateStatus[] = ['Idea', 'Review', 'Prioritized', 'Synthesize', 'Assayed', 'Rejected'];
const PRIORITY_OPTIONS: CandidatePriority[] = ['High', 'Medium', 'Low'];

export function CandidatesView({
  candidates,
  activeCandidateId,
  pinnedReferenceId,
  onSelectCandidate,
  onOpen3D,
  onPinReference,
  onUpdateCandidate,
  onAddComment,
  onAskBioIntel,
}: CandidatesViewProps) {
  const [subView, setSubView] = useState<'table' | 'detail'>('table');
  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('All');
  const [lipinskiOnly, setLipinskiOnly] = useState(false);
  const [paretoOnly, setParetoOnly] = useState(false);
  const [sortBy, setSortBy] = useState<'reward' | 'dock' | 'qed' | 'sa' | 'mw' | 'logP'>('reward');
  const [scatterPreset, setScatterPreset] = useState<'logp-tpsa' | 'bei-sei' | 'mw-logp'>('logp-tpsa');
  const [compareIds, setCompareIds] = useState<string[]>(() =>
    candidates.slice(0, 3).map((c) => c.id)
  );
  const [commentText, setCommentText] = useState('');

  const activeCandidate =
    candidates.find((c) => c.id === activeCandidateId) ?? candidates[0];
  const pinnedRef =
    candidates.find((c) => c.id === pinnedReferenceId) ?? candidates[0];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return candidates
      .filter((c) => {
        if (sourceFilter !== 'All' && c.source !== sourceFilter) return false;
        if (lipinskiOnly && !c.descriptors.lipinskiPass) return false;
        if (paretoOnly && !c.paretoOptimal) return false;
        if (q && !`${c.name} ${c.smiles} ${c.tags.join(' ')} ${c.linker}`.toLowerCase().includes(q)) return false;
        return true;
      })
      .sort((a, b) => {
        switch (sortBy) {
          case 'dock': return a.predictedDockingScore - b.predictedDockingScore;
          case 'qed': return b.descriptors.qed - a.descriptors.qed;
          case 'sa': return a.descriptors.sa - b.descriptors.sa;
          case 'mw': return a.descriptors.mw - b.descriptors.mw;
          case 'logP': return a.descriptors.logP - b.descriptors.logP;
          default: return b.reward - a.reward;
        }
      });
  }, [candidates, search, sourceFilter, lipinskiOnly, paretoOnly, sortBy]);

  const comparedCandidates = useMemo(() => {
    const found = compareIds
      .map((id) => candidates.find((c) => c.id === id))
      .filter((c): c is CandidateMolecule => Boolean(c));
    return found.length > 0 ? found.slice(0, 3) : activeCandidate ? [activeCandidate] : [];
  }, [compareIds, candidates, activeCandidate]);

  const toggleCompare = (id: string) => {
    setCompareIds((prev) => {
      if (prev.includes(id)) return prev.length > 1 ? prev.filter((x) => x !== id) : prev;
      if (prev.length >= 3) return [...prev.slice(1), id];
      return [...prev, id];
    });
  };

  // Radar plot data (CNS MPO + drug-likeness axes normalized 0-1)
  const radarData = useMemo(() => {
    const axes = [
      { metric: 'MW score', fn: (c: CandidateMolecule) => Math.max(0.1, Math.min(1, 1 - Math.max(0, c.descriptors.mw - 300) / 250)) },
      { metric: 'cLogP', fn: (c: CandidateMolecule) => Math.max(0.1, Math.min(1, 1 - Math.abs(c.descriptors.logP - 2.3) / 4)) },
      { metric: 'TPSA', fn: (c: CandidateMolecule) => Math.max(0.1, Math.min(1, 1 - Math.abs(c.descriptors.tpsa - 68) / 90)) },
      { metric: 'HBD', fn: (c: CandidateMolecule) => Math.max(0.1, Math.min(1, 1 - c.descriptors.hbd / 6)) },
      { metric: 'QED', fn: (c: CandidateMolecule) => c.descriptors.qed },
      { metric: 'SA norm', fn: (c: CandidateMolecule) => Math.max(0.1, Math.min(1, (10 - c.descriptors.sa) / 9)) },
    ];
    return axes.map((ax) => {
      const row: Record<string, string | number> = { metric: ax.metric };
      comparedCandidates.forEach((c, idx) => {
        row[`c${idx}`] = Number(ax.fn(c).toFixed(2));
      });
      return row;
    });
  }, [comparedCandidates]);

  // cLogD vs pH curve
  const cLogDData = useMemo(() => {
    const base = computeCLogDCurve(comparedCandidates[0]?.descriptors.logP ?? 2.5, comparedCandidates[0]?.descriptors.pkaBasicEst ?? 8);
    return base.map((pt, idx) => {
      const row: Record<string, number> = { pH: pt.pH };
      comparedCandidates.forEach((c, ci) => {
        const series = computeCLogDCurve(c.descriptors.logP, c.descriptors.pkaBasicEst);
        row[`c${ci}`] = series[idx]?.cLogD ?? 0;
      });
      return row;
    });
  }, [comparedCandidates]);

  // Scatter data
  const scatterData = useMemo(
    () =>
      filtered.map((c) => ({
        name: c.name,
        x:
          scatterPreset === 'bei-sei'
            ? c.descriptors.seiEst
            : scatterPreset === 'mw-logp'
            ? c.descriptors.logP
            : c.descriptors.tpsa,
        y:
          scatterPreset === 'bei-sei'
            ? c.descriptors.beiEst
            : scatterPreset === 'mw-logp'
            ? c.descriptors.mw
            : c.descriptors.logP,
        z: Math.max(20, c.reward * 100),
        id: c.id,
      })),
    [filtered, scatterPreset]
  );

  // Nearest similar compounds to active candidate
  const similarList = useMemo(() => {
    if (!activeCandidate) return [];
    const targetFp = morganFingerprint(activeCandidate.smiles);
    return candidates
      .filter((c) => c.id !== activeCandidate.id)
      .map((c) => ({ c, sim: tanimotoSimilarity(targetFp, morganFingerprint(c.smiles)) }))
      .sort((a, b) => b.sim - a.sim)
      .slice(0, 4);
  }, [activeCandidate, candidates]);

  const sources = useMemo(() => ['All', ...Array.from(new Set(candidates.map((c) => c.source)))], [candidates]);

  const heatBg = (val: number, goodLow: number, goodHigh: number, invert = false) => {
    const t = Math.max(0, Math.min(1, (val - goodLow) / Math.max(0.01, goodHigh - goodLow)));
    const s = invert ? 1 - t : t;
    if (s >= 0.72) return 'bg-teal-600/20 text-teal-950';
    if (s >= 0.45) return 'bg-amber-400/20 text-amber-950';
    return 'bg-rose-500/20 text-rose-950';
  };

  if (!activeCandidate) return null;

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-4">
      {/* Header & View Switcher */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">Candidate Explorer &amp; SAR Analytics</h1>
          <p className="text-xs text-slate-600">
            Showing {filtered.length} of {candidates.length} compounds · Select up to 3 rows to compare MPO Radar, cLogD curves, and scatter correlations.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex border border-slate-300 rounded overflow-hidden text-xs font-medium">
            <button
              type="button"
              onClick={() => setSubView('table')}
              className={`px-3 py-1.5 cursor-pointer ${
                subView === 'table' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              SAR Table &amp; Plots
            </button>
            <button
              type="button"
              onClick={() => setSubView('detail')}
              className={`px-3 py-1.5 border-l border-slate-300 cursor-pointer ${
                subView === 'detail' ? 'bg-slate-900 text-white' : 'bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              Compound Detail Card
            </button>
          </div>
          {onAskBioIntel && (
            <button
              type="button"
              onClick={() => onAskBioIntel(activeCandidate)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
            >
              Ask BioIntel
            </button>
          )}
          <button
            type="button"
            onClick={() => onOpen3D(activeCandidate.id, 'viewer3d')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            Inspect {activeCandidate.name} in 3D
          </button>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-wrap items-center gap-2 bg-white border border-slate-200 rounded p-2.5 text-xs">
        <div className="relative flex-1 min-w-[180px] max-w-xs">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name, SMILES, linker, tag…"
            className="w-full pl-8 pr-2.5 py-1 rounded border border-slate-300 text-xs text-slate-900"
          />
        </div>

        <select
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
        >
          {sources.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
          className="rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-700"
        >
          <option value="reward">Sort: Reward (high → low)</option>
          <option value="dock">Sort: Dock est. (best → worst)</option>
          <option value="qed">Sort: QED (high → low)</option>
          <option value="sa">Sort: SA (easy → hard)</option>
          <option value="mw">Sort: MW (low → high)</option>
          <option value="logP">Sort: LogP (low → high)</option>
        </select>

        <label className="inline-flex items-center gap-1.5 px-2 text-slate-700 cursor-pointer">
          <input type="checkbox" checked={lipinskiOnly} onChange={(e) => setLipinskiOnly(e.target.checked)} className="rounded border-slate-300 text-teal-700" />
          Lipinski pass
        </label>
        <label className="inline-flex items-center gap-1.5 px-2 text-slate-700 cursor-pointer">
          <input type="checkbox" checked={paretoOnly} onChange={(e) => setParetoOnly(e.target.checked)} className="rounded border-slate-300 text-teal-700" />
          Pareto frontier
        </label>
      </div>

      {subView === 'table' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left Heatmap Table (inspired by screenshots #3 and #6) */}
          <div className="xl:col-span-7 bg-white border border-slate-200 rounded overflow-hidden">
            <div className="overflow-x-auto max-h-[600px] overflow-y-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0 z-10">
                  <tr>
                    <th className="px-2 py-2 text-center w-8">Cmp</th>
                    <th className="px-2 py-2 text-left">Compound</th>
                    <th className="px-2 py-2 text-center w-[92px]">Structure</th>
                    <th className="px-2 py-2 text-right">Reward</th>
                    <th className="px-2 py-2 text-right">Dock*</th>
                    <th className="px-2 py-2 text-right">QED</th>
                    <th className="px-2 py-2 text-right">SA</th>
                    <th className="px-2 py-2 text-right">MW</th>
                    <th className="px-2 py-2 text-right">cLogP</th>
                    <th className="px-2 py-2 text-right">MPO</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                  {filtered.map((c) => {
                    const isSel = c.id === activeCandidate.id;
                    const cmpIdx = comparedCandidates.findIndex((x) => x.id === c.id);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => onSelectCandidate(c.id)}
                        className={`cursor-pointer ${isSel ? 'bg-teal-50/70' : 'hover:bg-slate-50'}`}
                      >
                        <td className="px-2 py-1.5 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={cmpIdx !== -1}
                            onChange={() => toggleCompare(c.id)}
                            className="rounded border-slate-300 text-teal-700"
                            title="Compare in right-hand analytics"
                          />
                        </td>
                        <td className="px-2 py-1.5 font-sans">
                          <div className="flex items-center gap-1">
                            <span className="font-mono font-semibold text-slate-900">{c.name}</span>
                            {c.starred && <Star className="w-3 h-3 fill-amber-400 text-amber-500" />}
                          </div>
                          <div className="text-[10px] text-slate-500">
                            {c.status} · {c.paretoOptimal ? 'Pareto' : c.linker}
                          </div>
                        </td>
                        <td className="px-1 py-1">
                          <div className="w-[84px] h-[44px] mx-auto bg-white rounded border border-slate-100">
                            <Molecule2DSvg smiles={c.smiles} className="w-full h-full p-0.5" />
                          </div>
                        </td>
                        <td className={`px-2 py-1.5 text-right font-semibold ${heatBg(c.reward, 0.2, 0.72)}`}>
                          {c.reward.toFixed(3)}
                        </td>
                        <td className={`px-2 py-1.5 text-right ${heatBg(c.predictedDockingScore, -9.5, -5.0, true)}`}>
                          {c.predictedDockingScore.toFixed(2)}
                        </td>
                        <td className={`px-2 py-1.5 text-right ${heatBg(c.descriptors.qed, 0.3, 0.85)}`}>
                          {c.descriptors.qed.toFixed(2)}
                        </td>
                        <td className={`px-2 py-1.5 text-right ${heatBg(c.descriptors.sa, 2.0, 5.2, true)}`}>
                          {c.descriptors.sa.toFixed(2)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-700">
                          {c.descriptors.mw.toFixed(0)}
                        </td>
                        <td className={`px-2 py-1.5 text-right ${heatBg(c.descriptors.logP, 0.5, 5.2, true)}`}>
                          {c.descriptors.logP.toFixed(2)}
                        </td>
                        <td className="px-2 py-1.5 text-right text-slate-800">
                          {c.descriptors.cnsMpo.toFixed(1)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 text-[10px] text-slate-500 flex items-center justify-between">
              <span>* Dock est. = computational heuristic score (kcal/mol), not experimental ΔG.</span>
              <button
                type="button"
                onClick={() => setSubView('detail')}
                className="font-medium text-teal-700 hover:underline cursor-pointer"
              >
                Open detail card for {activeCandidate.name} →
              </button>
            </div>
          </div>

          {/* Right Analytics Column */}
          <div className="xl:col-span-5 space-y-4">
            {/* Radar Plot */}
            <div className="bg-white border border-slate-200 rounded p-3.5">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  CNS MPO &amp; Drug-Likeness Radar
                </h2>
                <span className="text-[10px] font-mono text-slate-500">
                  {comparedCandidates.map((c) => c.name).join(' vs ')}
                </span>
              </div>
              <div className="h-[222px]">
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData} outerRadius="66%" margin={{ top: 8, right: 16, bottom: 12, left: 16 }}>
                    <PolarGrid stroke="#e2e8f0" />
                    <PolarAngleAxis dataKey="metric" tick={{ fontSize: 10, fill: '#475569' }} />
                    <PolarRadiusAxis domain={[0, 1]} tick={false} axisLine={false} />
                    {comparedCandidates.map((c, idx) => (
                      <Radar
                        key={c.id}
                        name={c.name}
                        dataKey={`c${idx}`}
                        stroke={COMPARE_COLORS[idx]}
                        fill={COMPARE_COLORS[idx]}
                        fillOpacity={0.18}
                        strokeWidth={2}
                      />
                    ))}
                    <Legend wrapperStyle={{ fontSize: 11, paddingTop: 6 }} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* cLogD vs pH curve */}
            <div className="bg-white border border-slate-200 rounded p-3.5">
              <h2 className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-1">
                Estimated cLogD vs pH Profile
              </h2>
              <div className="h-[168px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={cLogDData} margin={{ top: 6, right: 12, left: -16, bottom: 0 }}>
                    <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                    <XAxis dataKey="pH" tick={{ fontSize: 10, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip contentStyle={{ fontSize: 11, borderRadius: 4, borderColor: '#cbd5e1' }} />
                    {comparedCandidates.map((c, idx) => (
                      <Line
                        key={c.id}
                        type="monotone"
                        dataKey={`c${idx}`}
                        name={c.name}
                        stroke={COMPARE_COLORS[idx]}
                        strokeWidth={2}
                        dot={false}
                      />
                    ))}
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Property Scatter Plot */}
            <div className="bg-white border border-slate-200 rounded p-3.5">
              <div className="flex items-center justify-between mb-1">
                <h2 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  Property Space Scatter
                </h2>
                <select
                  value={scatterPreset}
                  onChange={(e) => setScatterPreset(e.target.value as typeof scatterPreset)}
                  className="text-[11px] rounded border border-slate-300 px-1.5 py-0.5 bg-white text-slate-700"
                >
                  <option value="logp-tpsa">cLogP vs TPSA</option>
                  <option value="bei-sei">BEI vs SEI</option>
                  <option value="mw-logp">MW vs cLogP (Sweet Spot)</option>
                </select>
              </div>
              <div className="h-[175px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ScatterChart margin={{ top: 8, right: 14, left: -12, bottom: 0 }}>
                    <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                    <XAxis
                      type="number"
                      dataKey="x"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      name={scatterPreset === 'bei-sei' ? 'SEI' : scatterPreset === 'mw-logp' ? 'cLogP' : 'TPSA'}
                    />
                    <YAxis
                      type="number"
                      dataKey="y"
                      tick={{ fontSize: 10, fill: '#64748b' }}
                      name={scatterPreset === 'bei-sei' ? 'BEI' : scatterPreset === 'mw-logp' ? 'MW' : 'cLogP'}
                    />
                    <ZAxis type="number" dataKey="z" range={[35, 110]} />
                    <Tooltip
                      cursor={{ strokeDasharray: '3 3' }}
                      contentStyle={{ fontSize: 11, borderRadius: 4, borderColor: '#cbd5e1' }}
                      formatter={(val, name) => [Number(val).toFixed(2), String(name)]}
                      labelFormatter={(_, payload) => payload?.[0]?.payload?.name ?? ''}
                    />
                    <Scatter
                      data={scatterData}
                      fill="#0f766e"
                      onClick={(d) => {
                        const id = (d as unknown as { payload?: { id?: string }; id?: string })?.payload?.id ?? (d as unknown as { id?: string })?.id;
                        if (id) onSelectCandidate(id);
                      }}
                    />
                  </ScatterChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* Compound Detail Card Mode (inspired by screenshot #1) */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left miniature card list */}
          <div className="xl:col-span-3 bg-white border border-slate-200 rounded divide-y divide-slate-200 max-h-[650px] overflow-y-auto">
            {filtered.map((c) => {
              const isSel = c.id === activeCandidate.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCandidate(c.id)}
                  className={`w-full text-left p-2.5 cursor-pointer transition-colors ${
                    isSel ? 'bg-blue-50/70 ring-1 ring-inset ring-blue-500' : 'hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-mono font-semibold text-slate-900">{c.name}</span>
                    <span className="text-slate-500">{c.status}</span>
                  </div>
                  <div className="h-[68px] my-1.5 bg-white rounded border border-slate-100">
                    <Molecule2DSvg smiles={c.smiles} className="w-full h-full p-1" />
                  </div>
                  <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                    <span>R:{c.reward.toFixed(3)}</span>
                    <span>MW:{c.descriptors.mw.toFixed(0)}</span>
                    <span>QED:{c.descriptors.qed.toFixed(2)}</span>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Center Structure + Metadata + Comments */}
          <div className="xl:col-span-5 bg-white border border-slate-200 rounded p-4 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onUpdateCandidate(activeCandidate.id, { starred: !activeCandidate.starred })}
                  className="p-1 rounded hover:bg-slate-100 cursor-pointer"
                  title="Star compound"
                >
                  <Star className={`w-4 h-4 ${activeCandidate.starred ? 'fill-amber-400 text-amber-500' : 'text-slate-400'}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCandidate(activeCandidate.id, { vote: activeCandidate.vote === 1 ? 0 : 1 })}
                  className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${activeCandidate.vote === 1 ? 'text-emerald-600' : 'text-slate-400'}`}
                  title="Upvote"
                >
                  <ThumbsUp className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateCandidate(activeCandidate.id, { vote: activeCandidate.vote === -1 ? 0 : -1 })}
                  className={`p-1 rounded hover:bg-slate-100 cursor-pointer ${activeCandidate.vote === -1 ? 'text-rose-600' : 'text-slate-400'}`}
                  title="Downvote"
                >
                  <ThumbsDown className="w-4 h-4" />
                </button>
                <span className="text-sm font-mono font-semibold text-slate-900 ml-1">
                  {activeCandidate.name}
                </span>
              </div>
              <button
                type="button"
                onClick={() => onPinReference(activeCandidate.id)}
                className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 text-[11px] font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                <Pin className="w-3 h-3" />
                {pinnedReferenceId === activeCandidate.id ? 'Pinned Ref' : 'Pin as Ref'}
              </button>
            </div>

            <div className="h-[240px] border border-slate-200 rounded bg-white p-3">
              <Molecule2DSvg smiles={activeCandidate.smiles} className="w-full h-full" />
            </div>

            <div className="text-[11px] font-mono bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 break-all text-slate-700">
              {activeCandidate.smiles}
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs border-t border-slate-100 pt-3">
              <label className="text-slate-600">
                <span className="block mb-1 font-medium">Priority</span>
                <select
                  value={activeCandidate.priority}
                  onChange={(e) => onUpdateCandidate(activeCandidate.id, { priority: e.target.value as CandidatePriority })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  {PRIORITY_OPTIONS.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
              </label>
              <label className="text-slate-600">
                <span className="block mb-1 font-medium">Status</span>
                <select
                  value={activeCandidate.status}
                  onChange={(e) => onUpdateCandidate(activeCandidate.id, { status: e.target.value as CandidateStatus })}
                  className="w-full rounded border border-slate-300 bg-white px-2 py-1 text-xs text-slate-900"
                >
                  {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </label>
              <div className="text-slate-600">
                <span className="block text-[11px] text-slate-400">Model Provenance</span>
                <span className="font-mono text-slate-800">{activeCandidate.modelVersion}</span>
              </div>
              <div className="text-slate-600">
                <span className="block text-[11px] text-slate-400">Predicted Dock ± Unc.</span>
                <span className="font-mono text-slate-800">
                  {activeCandidate.predictedDockingScore.toFixed(2)} ± {activeCandidate.affinityUncertainty.toFixed(2)} kcal/mol
                </span>
              </div>
            </div>

            {/* Comments */}
            <div className="border-t border-slate-100 pt-3 space-y-2">
              <h3 className="text-xs font-semibold text-slate-800">Scientist Notes &amp; Comments</h3>
              <div className="space-y-1.5 max-h-[120px] overflow-y-auto">
                {activeCandidate.comments.length === 0 ? (
                  <p className="text-xs text-slate-400">No review notes yet.</p>
                ) : (
                  activeCandidate.comments.map((cm) => (
                    <div key={cm.id} className="bg-slate-50 border border-slate-200 rounded px-2.5 py-1.5 text-xs">
                      <div className="flex justify-between text-[10px] text-slate-500">
                        <span className="font-semibold text-slate-700">{cm.author}</span>
                        <span>{cm.timestamp}</span>
                      </div>
                      <p className="text-slate-700 mt-0.5">{cm.text}</p>
                    </div>
                  ))
                )}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Add synthesis or SAR review comment…"
                  className="flex-1 rounded border border-slate-300 px-2.5 py-1 text-xs"
                />
                <button
                  type="button"
                  onClick={() => {
                    if (!commentText.trim()) return;
                    onAddComment(activeCandidate.id, commentText.trim());
                    setCommentText('');
                  }}
                  className="px-3 py-1 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
                >
                  Post
                </button>
              </div>
            </div>
          </div>

          {/* Right Calculated Properties vs Pinned + PAINS + Similar Analogs */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded p-4">
              <div className="flex items-center justify-between mb-2">
                <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
                  Calculated Properties
                </h3>
                <span className="text-[10px] font-mono text-slate-500">vs {pinnedRef?.name}</span>
              </div>
              <table className="w-full text-xs font-mono tabular-nums">
                <thead className="border-b border-slate-200 text-slate-500 font-sans text-[11px]">
                  <tr>
                    <th className="text-left py-1">Descriptor</th>
                    <th className="text-right py-1">Current</th>
                    <th className="text-right py-1">Pinned</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {[
                    ['Formula', activeCandidate.descriptors.formula, pinnedRef.descriptors.formula],
                    ['MW (Da)', activeCandidate.descriptors.mw.toFixed(1), pinnedRef.descriptors.mw.toFixed(1)],
                    ['cLogP', activeCandidate.descriptors.logP.toFixed(2), pinnedRef.descriptors.logP.toFixed(2)],
                    ['TPSA (Å²)', activeCandidate.descriptors.tpsa.toFixed(1), pinnedRef.descriptors.tpsa.toFixed(1)],
                    ['Fsp³', activeCandidate.descriptors.fsp3.toFixed(2), pinnedRef.descriptors.fsp3.toFixed(2)],
                    ['QED', activeCandidate.descriptors.qed.toFixed(3), pinnedRef.descriptors.qed.toFixed(3)],
                    ['SA Score', activeCandidate.descriptors.sa.toFixed(2), pinnedRef.descriptors.sa.toFixed(2)],
                    ['Pred. LogS', `${activeCandidate.descriptors.solubilityEstLogS} ± 1.27`, `${pinnedRef.descriptors.solubilityEstLogS}`],
                    ['HBD / HBA', `${activeCandidate.descriptors.hbd} / ${activeCandidate.descriptors.hba}`, `${pinnedRef.descriptors.hbd} / ${pinnedRef.descriptors.hba}`],
                    ['CNS MPO', activeCandidate.descriptors.cnsMpo.toFixed(2), pinnedRef.descriptors.cnsMpo.toFixed(2)],
                    ['Lipinski', activeCandidate.descriptors.lipinskiPass ? 'PASS' : `${activeCandidate.descriptors.lipinskiViolations} viol.`, pinnedRef.descriptors.lipinskiPass ? 'PASS' : `${pinnedRef.descriptors.lipinskiViolations} viol.`],
                  ].map(([label, cur, ref]) => (
                    <tr key={label}>
                      <td className="font-sans text-slate-600 py-1">{label}</td>
                      <td className="text-right font-medium text-slate-900 py-1">{cur}</td>
                      <td className="text-right text-slate-500 py-1">{ref}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="bg-white border border-slate-200 rounded p-4">
              <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-1.5">
                Structural / PAINS Alerts
              </h3>
              {activeCandidate.descriptors.painsAlerts.length === 0 ? (
                <p className="text-xs text-emerald-700 font-medium">No structural reactivity alerts detected.</p>
              ) : (
                <ul className="space-y-1 text-xs text-amber-800">
                  {activeCandidate.descriptors.painsAlerts.map((a) => (
                    <li key={a}>• {a}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded p-4">
              <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide mb-2">
                Nearest Analogs (Morgan Tanimoto)
              </h3>
              <div className="grid grid-cols-2 gap-2">
                {similarList.map(({ c, sim }) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onSelectCandidate(c.id)}
                    className="text-left border border-slate-200 hover:border-teal-500 rounded p-2 cursor-pointer"
                  >
                    <div className="h-[58px]">
                      <Molecule2DSvg smiles={c.smiles} className="w-full h-full" />
                    </div>
                    <div className="text-[10px] font-mono text-slate-700 mt-1 flex justify-between">
                      <span className="truncate">{c.name}</span>
                      <span className="text-teal-700 font-semibold">{sim.toFixed(2)}</span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
