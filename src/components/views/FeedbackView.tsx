import { Plus, ShieldCheck } from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type {
  CandidateMolecule,
  DesignCycle,
  ExperimentalAssayEntry,
} from '../../lib/types';

interface FeedbackViewProps {
  candidates: CandidateMolecule[];
  experimentalResults: ExperimentalAssayEntry[];
  cycles: DesignCycle[];
  onAddExperimentalResult: (entry: ExperimentalAssayEntry) => void;
}

export function FeedbackView({
  candidates,
  experimentalResults,
  cycles,
  onAddExperimentalResult,
}: FeedbackViewProps) {
  const [candidateId, setCandidateId] = useState(candidates[0]?.id ?? '');
  const [metric, setMetric] = useState<ExperimentalAssayEntry['metric']>('IC50');
  const [value, setValue] = useState('0.85');
  const [unit, setUnit] = useState<ExperimentalAssayEntry['unit']>('µM');
  const [conditions, setConditions] = useState('Biochemical kinase assay, pH 7.4, 25°C');
  const [dataSource, setDataSource] = useState('Internal Lab Entry');
  const [notes, setNotes] = useState('');
  const [savedNotice, setSavedNotice] = useState<string | null>(null);

  const errorMetrics = useMemo(() => {
    const ic50Entries = experimentalResults.filter(
      (e) => e.metric !== 'LogS' && e.value > 0 && e.predictedValue > 0
    );
    if (ic50Entries.length === 0) return { rmse: 0, mae: 0, r2: 0, n: 0, points: [] };

    const pts = ic50Entries.map((e) => {
      const expP = e.unit === 'nM' ? -Math.log10(e.value * 1e-9) : e.unit === 'mM' ? -Math.log10(e.value * 1e-3) : -Math.log10(e.value * 1e-6);
      const predP = e.unit === 'nM' ? -Math.log10(e.predictedValue * 1e-9) : e.unit === 'mM' ? -Math.log10(e.predictedValue * 1e-3) : -Math.log10(e.predictedValue * 1e-6);
      return {
        name: e.candidateName,
        exp: Number(expP.toFixed(2)),
        pred: Number(predP.toFixed(2)),
      };
    });

    const n = pts.length;
    const sqErr = pts.reduce((s, p) => s + Math.pow(p.pred - p.exp, 2), 0);
    const absErr = pts.reduce((s, p) => s + Math.abs(p.pred - p.exp), 0);
    const meanExp = pts.reduce((s, p) => s + p.exp, 0) / n;
    const ssTot = pts.reduce((s, p) => s + Math.pow(p.exp - meanExp, 2), 0);
    return {
      rmse: Math.sqrt(sqErr / n),
      mae: absErr / n,
      r2: ssTot > 0 ? 1 - sqErr / ssTot : 0,
      n,
      points: pts,
    };
  }, [experimentalResults]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cand = candidates.find((c) => c.id === candidateId);
    const numVal = parseFloat(value);
    if (!cand || !Number.isFinite(numVal)) return;

    const predictedVal =
      metric === 'LogS'
        ? cand.descriptors.solubilityEstLogS
        : Number(Math.pow(10, -(cand.predictedAffinityPkd - 6)).toFixed(2));

    const entry: ExperimentalAssayEntry = {
      id: `exp-${Date.now()}`,
      candidateId: cand.id,
      candidateName: cand.name,
      smiles: cand.smiles,
      metric,
      value: numVal,
      unit: metric === 'LogS' ? 'log(mol/L)' : unit,
      predictedValue: predictedVal,
      predictedModel: metric === 'LogS' ? 'MolecularGINE / ESOL Est.' : 'Heuristic Docking v1',
      assayConditions: conditions.trim() || 'Unspecified conditions',
      dataSource: dataSource.trim() || 'Manual entry',
      measuredDate: new Date().toISOString().slice(0, 10),
      cycle: cycles.length - 1,
      notes: notes.trim(),
    };
    onAddExperimentalResult(entry);
    setNotes('');
    setSavedNotice(
      `Recorded ${metric} = ${numVal} ${entry.unit} for ${cand.name}. Validation threshold requires ≥10 matched assays before model retraining.`
    );
  };

  const retrainReady = experimentalResults.length >= 10;

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-5">
      <div className="flex flex-col md:flex-row md:items-end md:justify-between gap-2 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            Experimental Feedback &amp; Active Learning (DMTL)
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Attach real wet-lab measurements to candidates, track predicted-vs-experimental residuals, and gate model updates behind validation thresholds.
          </p>
        </div>
        <div className="inline-flex items-center gap-1.5 text-xs font-mono px-2.5 py-1 rounded border border-slate-300 bg-white text-slate-700">
          <ShieldCheck className={`w-3.5 h-3.5 ${retrainReady ? 'text-emerald-600' : 'text-amber-600'}`} />
          Retrain gate: {experimentalResults.length} / 10 assays
        </div>
      </div>

      {savedNotice && (
        <div className="px-3.5 py-2 rounded border border-emerald-200 bg-emerald-50 text-emerald-900 text-xs">
          {savedNotice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* Add Assay Form */}
        <form
          onSubmit={handleSubmit}
          className="xl:col-span-5 bg-white border border-slate-200 rounded p-4 space-y-3"
        >
          <h2 className="text-sm font-semibold text-slate-900">Log Experimental Assay Result</h2>

          <label className="block text-xs text-slate-600">
            <span className="block mb-1 font-medium">Candidate Molecule</span>
            <select
              value={candidateId}
              onChange={(e) => setCandidateId(e.target.value)}
              className="w-full rounded border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900"
            >
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.smiles.slice(0, 26)}…
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2">
            <label className="text-xs text-slate-600">
              <span className="block mb-1 font-medium">Metric</span>
              <select
                value={metric}
                onChange={(e) => {
                  const m = e.target.value as ExperimentalAssayEntry['metric'];
                  setMetric(m);
                  if (m === 'LogS') setUnit('log(mol/L)');
                  else if (unit === 'log(mol/L)') setUnit('µM');
                }}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs text-slate-900"
              >
                <option value="IC50">IC50</option>
                <option value="EC50">EC50</option>
                <option value="Kd">Kd</option>
                <option value="Ki">Ki</option>
                <option value="LogS">Solubility (LogS)</option>
                <option value="Cytotoxicity">Cytotoxicity</option>
              </select>
            </label>
            <label className="text-xs text-slate-600">
              <span className="block mb-1 font-medium">Value</span>
              <input
                type="number"
                step="any"
                value={value}
                onChange={(e) => setValue(e.target.value)}
                required
                className="w-full rounded border border-slate-300 px-2 py-1.5 text-xs font-mono tabular-nums text-slate-900"
              />
            </label>
            <label className="text-xs text-slate-600">
              <span className="block mb-1 font-medium">Unit</span>
              <select
                value={unit}
                disabled={metric === 'LogS'}
                onChange={(e) => setUnit(e.target.value as ExperimentalAssayEntry['unit'])}
                className="w-full rounded border border-slate-300 bg-white px-2 py-1.5 text-xs font-mono text-slate-900 disabled:bg-slate-100"
              >
                {metric === 'LogS' ? (
                  <option value="log(mol/L)">log(mol/L)</option>
                ) : (
                  <>
                    <option value="nM">nM</option>
                    <option value="µM">µM</option>
                    <option value="mM">mM</option>
                  </>
                )}
              </select>
            </label>
          </div>

          <label className="block text-xs text-slate-600">
            <span className="block mb-1 font-medium">Assay Conditions &amp; Protocol</span>
            <input
              type="text"
              value={conditions}
              onChange={(e) => setConditions(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
            />
          </label>

          <label className="block text-xs text-slate-600">
            <span className="block mb-1 font-medium">Provenance / Data Source</span>
            <input
              type="text"
              value={dataSource}
              onChange={(e) => setDataSource(e.target.value)}
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
            />
          </label>

          <label className="block text-xs text-slate-600">
            <span className="block mb-1 font-medium">Notes (optional)</span>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Observations, solubility precipitation, counter-screen notes…"
              className="w-full rounded border border-slate-300 px-2.5 py-1.5 text-xs text-slate-900"
            />
          </label>

          <button
            type="submit"
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Save Experimental Measurement
          </button>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            Safety rule: Single measurements are stored for residual tracking and never trigger automatic model retraining without a validated scaffold-split batch.
          </p>
        </form>

        {/* Predicted vs Experimental Calibration Chart */}
        <div className="xl:col-span-7 bg-white border border-slate-200 rounded p-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Predicted vs. Experimental Potency (pIC₅₀ / pKd scale)
              </h2>
              <p className="text-xs text-slate-500">
                Live calibration error on logged potency measurements (n={errorMetrics.n})
              </p>
            </div>
            <div className="flex items-center gap-3 font-mono tabular-nums text-xs">
              <span>RMSE: <strong>{errorMetrics.rmse.toFixed(2)}</strong></span>
              <span>MAE: <strong>{errorMetrics.mae.toFixed(2)}</strong></span>
              <span>R²: <strong>{errorMetrics.r2.toFixed(2)}</strong></span>
            </div>
          </div>

          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <ScatterChart margin={{ top: 10, right: 18, left: -12, bottom: 10 }}>
                <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="exp"
                  domain={[4, 8]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  label={{ value: 'Experimental (−log₁₀ M)', position: 'insideBottom', offset: -6, fontSize: 11, fill: '#475569' }}
                />
                <YAxis
                  type="number"
                  dataKey="pred"
                  domain={[4, 8]}
                  tick={{ fontSize: 11, fill: '#64748b' }}
                  label={{ value: 'Predicted', angle: -90, position: 'insideLeft', offset: 18, fontSize: 11, fill: '#475569' }}
                />
                <Tooltip
                  contentStyle={{ fontSize: 11, borderRadius: 4, borderColor: '#cbd5e1' }}
                  formatter={(v, name) => [Number(v).toFixed(2), name === 'exp' ? 'Experimental' : 'Predicted']}
                  labelFormatter={(_, p) => p?.[0]?.payload?.name ?? ''}
                />
                <ReferenceLine segment={[{ x: 4, y: 4 }, { x: 8, y: 8 }]} stroke="#94a3b8" strokeDasharray="4 4" />
                <Scatter data={errorMetrics.points} fill="#0f766e" />
              </ScatterChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Logged Assay Table */}
      <div className="bg-white border border-slate-200 rounded overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-200">
          <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">
            Experimental Assay Registry ({experimentalResults.length})
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="text-left font-semibold px-4 py-2">Compound</th>
                <th className="text-left font-semibold px-3 py-2">Metric</th>
                <th className="text-right font-semibold px-3 py-2">Experimental</th>
                <th className="text-right font-semibold px-3 py-2">Predicted</th>
                <th className="text-left font-semibold px-3 py-2">Source Model</th>
                <th className="text-left font-semibold px-3 py-2">Conditions</th>
                <th className="text-left font-semibold px-4 py-2">Date</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {experimentalResults.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2 font-mono font-semibold text-slate-900">{row.candidateName}</td>
                  <td className="px-3 py-2 text-slate-700">{row.metric}</td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums font-semibold text-teal-800">
                    {row.value} {row.unit}
                  </td>
                  <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-600">
                    {row.predictedValue} {row.unit}
                  </td>
                  <td className="px-3 py-2 text-slate-600">{row.predictedModel}</td>
                  <td className="px-3 py-2 text-slate-600 max-w-xs truncate">{row.assayConditions}</td>
                  <td className="px-4 py-2 font-mono tabular-nums text-slate-500">{row.measuredDate}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
