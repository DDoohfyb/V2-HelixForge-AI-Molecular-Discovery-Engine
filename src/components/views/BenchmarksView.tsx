import { ExternalLink, ShieldAlert } from 'lucide-react';
import { useMemo, useState } from 'react';
import { BASELINE_MODELS, GINE_METRICS } from '../../lib/data/seed';
import type { BaselineModelEntry } from '../../lib/types';

export function BenchmarksView() {
  const [categoryFilter, setCategoryFilter] = useState<'All' | BaselineModelEntry['category']>('All');

  const categories = useMemo(
    () => ['All', ...Array.from(new Set(BASELINE_MODELS.map((m) => m.category)))] as Array<'All' | BaselineModelEntry['category']>,
    []
  );

  const visible = useMemo(
    () =>
      categoryFilter === 'All'
        ? BASELINE_MODELS
        : BASELINE_MODELS.filter((m) => m.category === categoryFilter),
    [categoryFilter]
  );

  const statusStyle = (status: BaselineModelEntry['status']) => {
    if (status === 'Active in App') return 'text-emerald-700 font-semibold';
    if (status === 'Prototype Executed') return 'text-blue-700 font-semibold';
    return 'text-slate-600';
  };

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-5">
      <div className="border-b border-slate-200 pb-3">
        <h1 className="text-lg font-semibold text-slate-900">
          Reproducible Benchmarks &amp; Academic Baseline Matrix
        </h1>
        <p className="text-xs text-slate-600 mt-0.5">
          Transparent integration register tracking active in-browser modules, executed notebook baselines, and external Python/GPU repositories required for Phase 2 benchmarking.
        </p>
      </div>

      {/* Model Honesty & Provenance Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Active Browser Engine
          </div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            RDKit-Aligned TS + RWMol Heuristic
          </div>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Runs deterministic SMILES parsing, 2D layout, composite reward scoring, Morgan Tanimoto diversity, PDB/mmCIF parsing, and pocket interaction heuristics directly in browser.
          </p>
        </div>

        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Executed ML Prototype (Notebook)
          </div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            MolecularGINE on ESOL (n={GINE_METRICS.totalUnique})
          </div>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed font-mono tabular-nums">
            Val RMSE {GINE_METRICS.valRmse} · Test RMSE {GINE_METRICS.testRmse} · Test R² {GINE_METRICS.testR2} · Overlap: {GINE_METRICS.smilesOverlap}
          </p>
        </div>

        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            External GPU / Conda Baselines
          </div>
          <div className="text-sm font-semibold text-slate-900 mt-1">
            {BASELINE_MODELS.filter((m) => m.status === 'Reference / Separate Env').length} Repositories Registered
          </div>
          <p className="text-xs text-slate-600 mt-1 leading-relaxed">
            Marked honestly as Reference / Separate Env. No unexecuted benchmark scores are fabricated or substituted for live repo evaluations.
          </p>
        </div>
      </div>

      {/* Category Filter */}
      <div className="flex flex-wrap items-center gap-1.5">
        {categories.map((cat) => (
          <button
            key={cat}
            type="button"
            onClick={() => setCategoryFilter(cat)}
            className={`px-2.5 py-1 rounded text-xs font-medium border cursor-pointer ${
              categoryFilter === cat
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Baseline Matrix Table */}
      <div className="bg-white border border-slate-200 rounded overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left font-semibold px-4 py-2.5">Method / Tool</th>
                <th className="text-left font-semibold px-3 py-2.5">Task Category</th>
                <th className="text-left font-semibold px-3 py-2.5">Priority</th>
                <th className="text-left font-semibold px-3 py-2.5">Status</th>
                <th className="text-left font-semibold px-3 py-2.5">Environment / Hardware</th>
                <th className="text-left font-semibold px-3 py-2.5">Known Limitations</th>
                <th className="text-left font-semibold px-4 py-2.5">Repo / Ref</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visible.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50 align-top">
                  <td className="px-4 py-3">
                    <div className="font-semibold text-slate-900">{m.name}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{m.license} · {m.year}</div>
                  </td>
                  <td className="px-3 py-3 text-slate-700 whitespace-nowrap">{m.category}</td>
                  <td className="px-3 py-3 text-slate-700 whitespace-nowrap">{m.priority}</td>
                  <td className={`px-3 py-3 whitespace-nowrap ${statusStyle(m.status)}`}>{m.status}</td>
                  <td className="px-3 py-3 text-slate-600 font-mono text-[11px] max-w-[190px]">{m.hardwareEnv}</td>
                  <td className="px-3 py-3 text-slate-600 max-w-[300px] leading-relaxed">{m.knownLimitations}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    <a
                      href={m.repoUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-teal-700 hover:underline font-medium"
                    >
                      GitHub <ExternalLink className="w-3 h-3" />
                    </a>
                    <div className="text-[10px] text-slate-500 max-w-[140px] truncate mt-0.5">{m.paperRef}</div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Scientific Honesty & Evaluation Protocol Footer */}
      <div className="bg-amber-50 border border-amber-200 rounded p-4 flex items-start gap-3">
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div className="text-xs text-amber-950 space-y-1">
          <p className="font-semibold">Scientific Integrity &amp; Model Limitations Card</p>
          <p className="leading-relaxed">
            Predicted docking scores, estimated ΔG / pKd affinities, solubility (ESOL/MolecularGINE), and synthetic accessibility values are computational prioritization estimates — never experimental confirmation of binding, potency, safety, or clinical efficacy. Before wet-lab nomination, re-score shortlisted molecules with external validated tools (DiffDock + GNINA/AutoDock Vina + FEgrow/MM-GBSA) on prepared protonated crystal structures and check PAINS, metabolic stability, and off-target selectivity.
          </p>
        </div>
      </div>
    </div>
  );
}
