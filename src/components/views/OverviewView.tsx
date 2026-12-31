import { ArrowRight, FlaskConical, Layers, ShieldAlert, Sparkles } from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  BASELINE_MODELS,
  DATASET_SUMMARIES,
  GINE_METRICS,
  GINE_TRAINING_CURVE,
  PROTOTYPE_LINKER_BREAKDOWN,
} from '../../lib/data/seed';
import type {
  CandidateMolecule,
  DesignCycle,
  ExperimentalAssayEntry,
  ProteinTarget,
  WorkspaceRoute,
} from '../../lib/types';
import { Molecule2DSvg } from '../Molecule2DSvg';

interface OverviewViewProps {
  activeTarget: ProteinTarget;
  candidates: CandidateMolecule[];
  cycles: DesignCycle[];
  experimentalResults: ExperimentalAssayEntry[];
  onNavigate: (route: WorkspaceRoute) => void;
  onSelectCandidate: (id: string, route?: WorkspaceRoute) => void;
}

export function OverviewView({
  activeTarget,
  candidates,
  cycles,
  experimentalResults,
  onNavigate,
  onSelectCandidate,
}: OverviewViewProps) {
  const topCandidates = [...candidates].sort((a, b) => b.reward - a.reward).slice(0, 4);
  const lipinskiPassCount = candidates.filter((c) => c.descriptors.lipinskiPass).length;
  const paretoCount = candidates.filter((c) => c.paretoOptimal).length;

  const lipinskiChartData = [
    {
      rule: 'Total',
      'ZINC 250k': 100,
      ESOL: 100,
      'Prototype RWMol': 100,
    },
    {
      rule: 'MW ≤ 500',
      'ZINC 250k': 100,
      ESOL: Number(((DATASET_SUMMARIES[1].mwLe500 / DATASET_SUMMARIES[1].total) * 100).toFixed(1)),
      'Prototype RWMol': 100,
    },
    {
      rule: 'LogP ≤ 5',
      'ZINC 250k': 100,
      ESOL: Number(((DATASET_SUMMARIES[1].logPLe5 / DATASET_SUMMARIES[1].total) * 100).toFixed(1)),
      'Prototype RWMol': Number(((DATASET_SUMMARIES[2].logPLe5 / DATASET_SUMMARIES[2].total) * 100).toFixed(1)),
    },
    {
      rule: 'HBD ≤ 5',
      'ZINC 250k': Number(((DATASET_SUMMARIES[0].hbdLe5 / DATASET_SUMMARIES[0].total) * 100).toFixed(2)),
      ESOL: 100,
      'Prototype RWMol': 100,
    },
    {
      rule: 'All Pass',
      'ZINC 250k': DATASET_SUMMARIES[0].lipinskiPct,
      ESOL: DATASET_SUMMARIES[1].lipinskiPct,
      'Prototype RWMol': DATASET_SUMMARIES[2].lipinskiPct,
    },
  ];

  return (
    <div className="space-y-5 p-5 max-w-[1600px] mx-auto">
      {/* Header strip + concise actions */}
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-3 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            AI Molecular Discovery Workspace
          </h1>
          <p className="text-sm text-slate-600 mt-0.5">
            Active target <span className="font-medium text-slate-800">{activeTarget.name}</span> · Scaffold-split prototype metrics grounded in attached ESOL &amp; ZINC 250k runs.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('generator')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Generate Fragments
          </button>
          <button
            type="button"
            onClick={() => onNavigate('biointel')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            BioIntelligence
          </button>
          <button
            type="button"
            onClick={() => onNavigate('viewer3d')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Layers className="w-3.5 h-3.5" />
            Open 3D Workspace
          </button>
        </div>
      </div>

      {/* Key Empirical Metrics Row (flat hairline grid, tabular figures) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            ESOL GINE Test RMSE
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
              {GINE_METRICS.testRmse.toFixed(3)}
            </span>
            <span className="text-[11px] font-mono text-slate-500">log(mol/L)</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-600">
            MAE {GINE_METRICS.testMae.toFixed(3)} · R² {GINE_METRICS.testR2.toFixed(3)} (n=113)
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Prototype RWMol Set
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">312</span>
            <span className="text-[11px] font-mono text-slate-500">unique molecules</span>
          </div>
          <div className="mt-1 text-xs font-mono text-emerald-700">
            100.0% novel vs train · 82.7% Lipinski
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Active Library Candidates
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
              {candidates.length}
            </span>
            <span className="text-[11px] font-mono text-slate-500">tracked</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-600">
            {lipinskiPassCount} Lipinski pass · {paretoCount} Pareto optimal
          </div>
        </div>

        <div className="bg-white p-4">
          <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
            Assay Feedback Entries
          </div>
          <div className="mt-1 flex items-baseline gap-1.5">
            <span className="text-2xl font-mono font-semibold tabular-nums text-slate-900">
              {experimentalResults.length}
            </span>
            <span className="text-[11px] font-mono text-slate-500">logged</span>
          </div>
          <div className="mt-1 text-xs font-mono text-slate-600">
            {cycles.length} design cycles · 0 train/test overlap
          </div>
        </div>
      </div>

      {/* Main Charts Row */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        {/* Training Curve */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded p-4">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                MolecularGINE Solubility Training (ESOL)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Murcko scaffold split: 902 train / 113 val / 113 test · Val RMSE {GINE_METRICS.valRmse} · R² {GINE_METRICS.valR2}
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500 shrink-0">60 epochs</span>
          </div>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={GINE_TRAINING_CURVE} margin={{ top: 8, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis dataKey="epoch" tick={{ fontSize: 11, fill: '#64748b' }} label={{ value: 'Epoch', position: 'insideBottomRight', offset: -2, fontSize: 10, fill: '#64748b' }} />
                <YAxis tick={{ fontSize: 11, fill: '#64748b' }} domain={[0, 5.2]} />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderColor: '#cbd5e1', borderRadius: 4 }}
                  formatter={(v) => [Number(v).toFixed(4), 'MSE']}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Line type="monotone" dataKey="trainMse" name="Train MSE" stroke="#0f766e" strokeWidth={2} dot={{ r: 3 }} />
                <Line type="monotone" dataKey="valMse" name="Val MSE" stroke="#2563eb" strokeWidth={2} strokeDasharray="5 3" dot={{ r: 3 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Lipinski Funnel Comparison */}
        <div className="xl:col-span-6 bg-white border border-slate-200 rounded p-4">
          <div className="flex items-start justify-between mb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Lipinski Rule of 5 Compliance Funnel (%)
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                ZINC 250k (5,000 sampled) vs ESOL (1,128) vs Prototype RWMol (312 generated)
              </p>
            </div>
            <span className="text-[11px] font-mono text-slate-500 shrink-0">Notebook Cell 20</span>
          </div>
          <div className="h-[230px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={lipinskiChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="rule" tick={{ fontSize: 11, fill: '#64748b' }} />
                <YAxis domain={[70, 102]} tick={{ fontSize: 11, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{ fontSize: 12, borderColor: '#cbd5e1', borderRadius: 4 }}
                  formatter={(v) => [`${v}%`, 'Pass rate']}
                />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="ZINC 250k" fill="#0f766e" radius={[2, 2, 0, 0]} />
                <Bar dataKey="ESOL" fill="#2563eb" radius={[2, 2, 0, 0]} />
                <Bar dataKey="Prototype RWMol" fill="#d97706" radius={[2, 2, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Dataset Comparison Table + Top Candidates */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">
              Dataset Property Summary (Notebook Benchmark)
            </h2>
            <span className="text-[11px] font-mono text-slate-500">
              {PROTOTYPE_LINKER_BREAKDOWN.map((l) => `${l.linker.replace('RWMol_', '')}:${l.count}`).join(' · ')}
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="text-left font-semibold px-4 py-2">Dataset</th>
                  <th className="text-right font-semibold px-3 py-2">Total</th>
                  <th className="text-right font-semibold px-3 py-2">Mean MW</th>
                  <th className="text-right font-semibold px-3 py-2">Mean LogP</th>
                  <th className="text-right font-semibold px-3 py-2">Mean QED</th>
                  <th className="text-right font-semibold px-3 py-2">Mean SA</th>
                  <th className="text-right font-semibold px-4 py-2">Lipinski</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                {DATASET_SUMMARIES.map((row) => (
                  <tr key={row.name} className="hover:bg-slate-50">
                    <td className="font-sans font-medium text-slate-900 px-4 py-2.5">{row.name}</td>
                    <td className="text-right px-3 py-2.5 text-slate-700">{row.total.toLocaleString()}</td>
                    <td className="text-right px-3 py-2.5 text-slate-700">{row.meanMw.toFixed(1)}</td>
                    <td className="text-right px-3 py-2.5 text-slate-700">{row.meanLogP.toFixed(3)}</td>
                    <td className="text-right px-3 py-2.5 text-slate-700">{row.meanQed.toFixed(3)}</td>
                    <td className="text-right px-3 py-2.5 text-slate-700">{row.meanSa.toFixed(3)}</td>
                    <td className="text-right px-4 py-2.5 font-semibold text-emerald-700">{row.lipinskiPct.toFixed(1)}%</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="px-4 py-2.5 border-t border-slate-200 bg-slate-50 flex items-center gap-2 text-[11px] text-slate-600">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>
              Scientific note: Predicted docking, affinity, solubility, and SA values are computational estimates with uncertainty bounds — never experimental binding proof.
            </span>
          </div>
        </div>

        {/* Design Cycles */}
        <div className="xl:col-span-5 bg-white border border-slate-200 rounded p-4">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-slate-900">Recent Design Cycles</h2>
            <button
              type="button"
              onClick={() => onNavigate('feedback')}
              className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer"
            >
              Assay log <ArrowRight className="w-3 h-3" />
            </button>
          </div>
          <div className="divide-y divide-slate-100">
            {cycles.map((cy) => (
              <div key={cy.cycle} className="py-2.5 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-900">{cy.label}</span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500">{cy.date}</span>
                </div>
                <p className="text-xs text-slate-600 mt-0.5 leading-relaxed">{cy.summary}</p>
                <div className="mt-1 flex items-center gap-3 text-[11px] font-mono text-slate-500 tabular-nums">
                  <span>{cy.candidatesGenerated} mols</span>
                  <span>Lipinski {cy.lipinskiPassRate.toFixed(1)}%</span>
                  <span>Assayed: {cy.assayedCount}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Top Ranked Candidates Gallery */}
      <div className="bg-white border border-slate-200 rounded p-4">
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Top-Ranked Library Candidates</h2>
            <p className="text-xs text-slate-500">
              Sorted by composite reward (QED + SA + pocket compatibility estimate)
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('candidates')}
            className="text-xs font-medium text-teal-700 hover:text-teal-800 inline-flex items-center gap-1 cursor-pointer"
          >
            View all {candidates.length} <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {topCandidates.map((cand) => (
            <button
              key={cand.id}
              type="button"
              onClick={() => onSelectCandidate(cand.id, 'viewer3d')}
              className="text-left border border-slate-200 hover:border-teal-500 rounded p-3 transition-colors bg-white cursor-pointer flex flex-col"
            >
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-xs font-semibold font-mono text-slate-900">{cand.name}</span>
                <span className="text-[11px] font-mono text-slate-500">{cand.linker}</span>
              </div>
              <div className="h-[104px] w-full flex items-center justify-center bg-slate-50 rounded border border-slate-100 mb-2">
                <Molecule2DSvg smiles={cand.smiles} className="w-full h-full p-1" />
              </div>
              <div className="grid grid-cols-3 gap-1 text-[11px] font-mono tabular-nums mt-auto">
                <div>
                  <span className="text-slate-400 block text-[10px]">Reward</span>
                  <span className="text-teal-700 font-semibold">{cand.reward.toFixed(3)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">Dock est.</span>
                  <span className="text-slate-800">{cand.predictedDockingScore.toFixed(2)}</span>
                </div>
                <div>
                  <span className="text-slate-400 block text-[10px]">QED</span>
                  <span className="text-slate-800">{cand.descriptors.qed.toFixed(2)}</span>
                </div>
              </div>
            </button>
          ))}
        </div>

        <div className="mt-3 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1.5">
            <FlaskConical className="w-3.5 h-3.5 text-slate-400" />
            Click any molecule to inspect predicted pose &amp; non-covalent interactions in 3D.
          </span>
          <button
            type="button"
            onClick={() => onNavigate('benchmarks')}
            className="text-slate-700 hover:text-teal-700 font-medium cursor-pointer"
          >
            Inspect {BASELINE_MODELS.length}-model baseline matrix →
          </button>
        </div>
      </div>
    </div>
  );
}
