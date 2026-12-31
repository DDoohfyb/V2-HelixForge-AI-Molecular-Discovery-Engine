import {
  AlertTriangle,
  ArrowRight,
  Check,
  Download,
  ExternalLink,
  FileJson,
  FlaskConical,
  Layers,
  Loader2,
  MessageSquarePlus,
  Search,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  buildEvidenceAwareReport,
  computeAspectCounts,
  computeSequenceStats,
  ESM2_MAX_RESIDUES,
  parseFasta,
  parseNotebookArtifact,
  rankCandidatesForTarget,
  validateProteinSequence,
} from '../../lib/biointel';
import {
  BIOINTEL_MODEL_SPEC,
  BIOINTEL_NOTEBOOK_ASSET_PATH,
  NOTEBOOK_ABLATIONS,
  NOTEBOOK_EXPECTED_ARTIFACTS,
  PUBLICATION_CHECKLIST,
  TARGET_UNIPROT_MAP,
} from '../../lib/data/biointel';
import { exportBioIntelReportJson } from '../../lib/export';
import type {
  BioAssistantMessage,
  BioEvidenceItem,
  BioIntelState,
  BioInterpretResponse,
  CandidateMolecule,
  ExperimentalAssayEntry,
  GoAspect,
  ProteinRecord,
  ProteinTarget,
  WorkspaceRoute,
} from '../../lib/types';
import { Molecule2DSvg } from '../Molecule2DSvg';

type BioTab = 'lookup' | 'artifacts' | 'assistant' | 'pipeline';

interface BioIntelligenceViewProps {
  activeTarget: ProteinTarget;
  targets: ProteinTarget[];
  candidates: CandidateMolecule[];
  experimentalResults: ExperimentalAssayEntry[];
  bioIntel: BioIntelState;
  initialSubTab?: BioTab;
  initialQuestion?: string | null;
  onClearInitialQuestion?: () => void;
  onUpdateBioIntel: (updater: (prev: BioIntelState) => BioIntelState) => void;
  onSelectTarget: (targetId: string) => void;
  onSelectCandidate: (candidateId: string, nextRoute?: WorkspaceRoute) => void;
  onAddCandidateComment: (candidateId: string, text: string) => void;
  onNavigate: (route: WorkspaceRoute) => void;
}

export function BioIntelligenceView({
  activeTarget,
  targets,
  candidates,
  experimentalResults,
  bioIntel,
  initialSubTab,
  initialQuestion,
  onClearInitialQuestion,
  onUpdateBioIntel,
  onSelectTarget,
  onSelectCandidate,
  onAddCandidateComment,
  onNavigate,
}: BioIntelligenceViewProps) {
  const [subTab, setSubTab] = useState<BioTab>(initialSubTab ?? 'lookup');

  // UniProt + QuickGO live state
  const targetUniProt = TARGET_UNIPROT_MAP[activeTarget.id];
  const [queryInput, setQueryInput] = useState(
    bioIntel.activeAccession || targetUniProt?.accession || 'P00533'
  );
  const [protein, setProtein] = useState<ProteinRecord | null>(null);
  const [isLoadingProtein, setIsLoadingProtein] = useState(false);
  const [proteinError, setProteinError] = useState<string | null>(null);
  const [excludeIea, setExcludeIea] = useState(true);
  const [aspectFilter, setAspectFilter] = useState<'ALL' | GoAspect>('ALL');
  const [goDefs, setGoDefs] = useState<Record<string, { definition: string; aspect?: string; name?: string }>>({});
  const [isLoadingGoDefs, setIsLoadingGoDefs] = useState(false);
  const [goDefsNote, setGoDefsNote] = useState<string | null>(null);
  const [expandFunction, setExpandFunction] = useState(false);

  // Sequence validator state
  const [seqInput, setSeqInput] = useState('');
  const [selectedFastaIdx, setSelectedFastaIdx] = useState(0);

  // Artifact importer state
  const artifactFileRef = useRef<HTMLInputElement | null>(null);
  const [importMsg, setImportMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  // Assistant state
  const [question, setQuestion] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const [assistantHealth, setAssistantHealth] = useState<{ hasGemini: boolean } | null>(null);
  const [savedCommentKey, setSavedCommentKey] = useState<string | null>(null);

  // Checklist state (pipeline tab)
  const [checkedItems, setCheckedItems] = useState<Record<number, boolean>>({});

  // Sync incoming deep-link tab or pre-filled question
  useEffect(() => {
    if (initialSubTab) setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (initialQuestion) {
      setSubTab('assistant');
      setQuestion(initialQuestion);
      onClearInitialQuestion?.();
    }
  }, [initialQuestion, onClearInitialQuestion]);

  // Check backend health once
  useEffect(() => {
    let active = true;
    fetch('/api/biointel/health')
      .then((r) => r.json())
      .then((d) => {
        if (active && typeof d?.hasGemini === 'boolean') {
          setAssistantHealth({ hasGemini: d.hasGemini });
        }
      })
      .catch(() => {
        if (active) setAssistantHealth({ hasGemini: false });
      });
    return () => {
      active = false;
    };
  }, []);

  const fetchProtein = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) {
      setProteinError('Enter a UniProt accession (e.g. P00533) or gene name (e.g. EGFR).');
      return;
    }
    setIsLoadingProtein(true);
    setProteinError(null);
    setGoDefsNote(null);
    try {
      const res = await fetch(`/api/biointel/uniprot?q=${encodeURIComponent(trimmed)}`);
      const data = (await res.json()) as { protein?: ProteinRecord; error?: string };
      if (!res.ok || !data.protein) {
        setProteinError(data.error ?? `UniProtKB lookup failed (HTTP ${res.status}).`);
        return;
      }
      setProtein(data.protein);
      setQueryInput(data.protein.accession);
      onUpdateBioIntel((prev) => ({ ...prev, activeAccession: data.protein!.accession }));
    } catch (err) {
      setProteinError(err instanceof Error ? err.message : 'Network error calling UniProtKB proxy.');
    } finally {
      setIsLoadingProtein(false);
    }
  };

  // Load linked target protein automatically when target changes or on first mount
  const loadedForRef = useRef<string | null>(null);
  useEffect(() => {
    const desired = targetUniProt?.accession ?? bioIntel.activeAccession;
    if (desired && loadedForRef.current !== desired) {
      loadedForRef.current = desired;
      setQueryInput(desired);
      void fetchProtein(desired);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTarget.id]);

  const handleEnrichQuickGo = async () => {
    const goIds = filteredGoAnnotations.map((g) => g.id).slice(0, 12);
    if (goIds.length === 0) return;
    setIsLoadingGoDefs(true);
    setGoDefsNote(null);
    try {
      const res = await fetch(`/api/biointel/go-terms?ids=${encodeURIComponent(goIds.join(','))}`);
      const data = (await res.json()) as {
        terms?: Array<{ id: string; name: string; aspect?: string; definition: string }>;
        retrievedAt?: string;
        error?: string;
      };
      if (!res.ok || !data.terms) {
        setGoDefsNote(data.error ?? 'QuickGO definition lookup failed.');
        return;
      }
      const next: Record<string, { definition: string; aspect?: string; name?: string }> = { ...goDefs };
      for (const t of data.terms) {
        next[t.id] = { definition: t.definition, aspect: t.aspect, name: t.name };
      }
      setGoDefs(next);
      setGoDefsNote(`Fetched ${data.terms.length} ontology definition${data.terms.length === 1 ? '' : 's'} from QuickGO (${data.retrievedAt}).`);
    } catch (err) {
      setGoDefsNote(err instanceof Error ? err.message : 'Failed to reach QuickGO.');
    } finally {
      setIsLoadingGoDefs(false);
    }
  };

  const filteredGoAnnotations = useMemo(() => {
    const base = protein?.goAnnotations ?? [];
    return base.filter((g) => {
      if (excludeIea && g.evidenceCode === 'IEA') return false;
      if (aspectFilter !== 'ALL' && g.aspect !== aspectFilter) return false;
      return true;
    });
  }, [protein, excludeIea, aspectFilter]);

  const aspectCounts = useMemo(
    () =>
      computeAspectCounts(
        (protein?.goAnnotations ?? []).filter((g) => !excludeIea || g.evidenceCode !== 'IEA')
      ),
    [protein, excludeIea]
  );

  // Sequence validation & stats
  const fastaRecords = useMemo(() => parseFasta(seqInput), [seqInput]);
  const activeFastaRecord = fastaRecords[selectedFastaIdx] ?? fastaRecords[0] ?? null;
  const seqValidation = useMemo(
    () => (activeFastaRecord ? validateProteinSequence(activeFastaRecord.sequence) : null),
    [activeFastaRecord]
  );
  const seqStats = useMemo(
    () => (seqValidation?.sequence ? computeSequenceStats(seqValidation.sequence) : null),
    [seqValidation]
  );

  const linkedCandidates = useMemo(
    () => rankCandidatesForTarget(activeTarget, candidates),
    [activeTarget, candidates]
  );

  const activePocket = useMemo(
    () => activeTarget.pockets.find((p) => p.id === activeTarget.activePocketId) ?? activeTarget.pockets[0],
    [activeTarget]
  );

  const matchingReports = useMemo(() => {
    if (!protein) return bioIntel.predictionReports;
    const hit = bioIntel.predictionReports.filter(
      (r) => r.protein_id.toUpperCase() === protein.accession.toUpperCase()
    );
    return hit.length > 0 ? hit : bioIntel.predictionReports;
  }, [bioIntel.predictionReports, protein]);

  const latestPredictions = matchingReports[0]?.predictions ?? [];

  const handleImportFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const msgs: string[] = [];
    let hadError = false;

    for (const file of Array.from(files)) {
      const text = await file.text();
      const parsed = parseNotebookArtifact(file.name, text);
      if (parsed.error) {
        hadError = true;
        msgs.push(`${file.name}: ${parsed.error}`);
        continue;
      }
      msgs.push(`${file.name}: ${parsed.summary}`);
      onUpdateBioIntel((prev) => ({
        ...prev,
        lastImportedFile: file.name,
        humanMetrics: parsed.humanMetrics ?? prev.humanMetrics,
        mouseMetrics: parsed.mouseMetrics ?? prev.mouseMetrics,
        calibration: parsed.calibration ?? prev.calibration,
        bootstrap: parsed.bootstrap ?? prev.bootstrap,
        releaseManifest: parsed.releaseManifest ?? prev.releaseManifest,
        aspectMetrics: parsed.aspectMetrics ?? prev.aspectMetrics,
        predictionReports: parsed.predictionReport
          ? [parsed.predictionReport, ...prev.predictionReports].slice(0, 12)
          : prev.predictionReports,
      }));
    }

    setImportMsg({ kind: hadError ? 'err' : 'ok', text: msgs.join(' · ') });
    if (artifactFileRef.current) artifactFileRef.current.value = '';
  };

  const handleExportEvidenceReport = () => {
    const seq = seqValidation?.valid ? seqValidation.sequence : protein?.sequence ?? '';
    const evidence: BioEvidenceItem[] = (protein?.goAnnotations ?? [])
      .filter((g) => !excludeIea || g.evidenceCode !== 'IEA')
      .map((g) => ({
        ...g,
        detail: goDefs[g.id]?.definition || g.detail,
      }));
    const report = buildEvidenceAwareReport({
      proteinId: protein?.accession ?? activeTarget.pdbId,
      organism: protein?.organism ?? activeTarget.organism,
      sequence: seq,
      predictions: latestPredictions,
      evidence,
    });
    exportBioIntelReportJson(
      {
        ...report,
        helixforge_context: {
          targetId: activeTarget.id,
          pdbId: activeTarget.pdbId,
          pocketName: activePocket?.name,
          requiredPharmacophores: activePocket?.pharmacophores.filter((p) => p.required).map((p) => p.label) ?? [],
          linkedCandidateNames: linkedCandidates.map((c) => c.name),
          qwen_integrated: false,
        },
      },
      `biointel_${(protein?.accession ?? activeTarget.pdbId).toLowerCase()}_report.json`
    );
  };

  const handleAskAssistant = async (promptOverride?: string) => {
    const q = (promptOverride ?? question).trim();
    if (!q || isAsking) return;

    const userMsg: BioAssistantMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      timestamp: new Date().toISOString().slice(11, 19),
      question: q,
      targetPdbId: activeTarget.pdbId,
      proteinAccession: protein?.accession,
    };

    onUpdateBioIntel((prev) => ({
      ...prev,
      assistantHistory: [...prev.assistantHistory, userMsg],
    }));
    setQuestion('');
    setIsAsking(true);

    try {
      const payload = {
        question: q,
        protein: protein
          ? {
              accession: protein.accession,
              geneSymbol: protein.geneSymbol,
              proteinName: protein.proteinName,
              organism: protein.organism,
              length: protein.length,
              functionComment: protein.functionComment.slice(0, 600),
              goAnnotations: filteredGoAnnotations.slice(0, 14).map((g) => ({
                id: g.id,
                aspect: g.aspect,
                label: g.label,
                evidenceCode: g.evidenceCode,
                evidenceType: g.evidenceType,
              })),
            }
          : { accession: targetUniProt?.accession ?? null, note: 'No UniProt record loaded yet' },
        target: {
          id: activeTarget.id,
          pdbId: activeTarget.pdbId,
          name: activeTarget.name,
          resolution: activeTarget.resolution,
          pocketName: activePocket?.name,
          druggabilityEst: activePocket?.druggabilityEst,
          requiredPharmacophores:
            activePocket?.pharmacophores.filter((p) => p.required).map((p) => p.label) ?? [],
        },
        candidates: linkedCandidates.map((c) => ({
          candidateId: c.id,
          candidateName: c.name,
          source: c.source,
          smiles: c.smiles,
          reward: c.reward,
          predictedDockingScore: c.predictedDockingScore,
          affinityUncertainty: c.affinityUncertainty,
          qed: c.descriptors.qed,
          sa: c.descriptors.sa,
          lipinskiPass: c.descriptors.lipinskiPass,
          paretoOptimal: Boolean(c.paretoOptimal),
          status: c.status,
        })),
        esmPredictions: latestPredictions.slice(0, 10).map((p) => ({
          go_id: p.go_id,
          aspect: p.aspect,
          term: p.term,
          score: p.score,
          evidence_status: p.evidence_status,
        })),
        assays: experimentalResults.slice(0, 6).map((a) => ({
          candidateName: a.candidateName,
          metric: a.metric,
          value: a.value,
          unit: a.unit,
          predictedValue: a.predictedValue,
        })),
      };

      const res = await fetch('/api/biointel/interpret', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as { result?: BioInterpretResponse; error?: string };

      const botMsg: BioAssistantMessage =
        res.ok && data.result
          ? {
              id: `a-${Date.now()}`,
              role: 'assistant',
              timestamp: new Date().toISOString().slice(11, 19),
              targetPdbId: activeTarget.pdbId,
              proteinAccession: protein?.accession,
              response: data.result,
            }
          : {
              id: `a-${Date.now()}`,
              role: 'assistant',
              timestamp: new Date().toISOString().slice(11, 19),
              targetPdbId: activeTarget.pdbId,
              proteinAccession: protein?.accession,
              error: data.error ?? `Assistant request failed (HTTP ${res.status}).`,
            };

      onUpdateBioIntel((prev) => ({
        ...prev,
        assistantHistory: [...prev.assistantHistory, botMsg],
      }));
    } catch (err) {
      const botMsg: BioAssistantMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        timestamp: new Date().toISOString().slice(11, 19),
        error: err instanceof Error ? err.message : 'Network error reaching assistant endpoint.',
      };
      onUpdateBioIntel((prev) => ({
        ...prev,
        assistantHistory: [...prev.assistantHistory, botMsg],
      }));
    } finally {
      setIsAsking(false);
    }
  };

  const aspectChartData = useMemo(() => {
    if (bioIntel.aspectMetrics.length === 0) return [];
    return bioIntel.aspectMetrics.map((r) => ({
      aspect: r.aspect,
      'Micro-F1': Number(r.micro_f1.toFixed(3)),
      Fmax: Number(r.fmax.toFixed(3)),
      'Micro-AUPR': Number(r.micro_aupr.toFixed(3)),
    }));
  }, [bioIntel.aspectMetrics]);

  const speciesChartData = useMemo(() => {
    if (!bioIntel.humanMetrics && !bioIntel.mouseMetrics) return [];
    return [
      {
        metric: 'Micro-F1',
        Human: bioIntel.humanMetrics ? Number(bioIntel.humanMetrics.micro_f1.toFixed(3)) : 0,
        Mouse: bioIntel.mouseMetrics ? Number(bioIntel.mouseMetrics.micro_f1.toFixed(3)) : 0,
      },
      {
        metric: 'Fmax',
        Human: bioIntel.humanMetrics ? Number(bioIntel.humanMetrics.fmax.toFixed(3)) : 0,
        Mouse: bioIntel.mouseMetrics ? Number(bioIntel.mouseMetrics.fmax.toFixed(3)) : 0,
      },
      {
        metric: 'Micro-AUPR',
        Human: bioIntel.humanMetrics ? Number(bioIntel.humanMetrics.micro_aupr.toFixed(3)) : 0,
        Mouse: bioIntel.mouseMetrics ? Number(bioIntel.mouseMetrics.micro_aupr.toFixed(3)) : 0,
      },
    ];
  }, [bioIntel.humanMetrics, bioIntel.mouseMetrics]);

  const completedArtifactSet = useMemo(() => {
    const s = new Set<string>();
    if (bioIntel.humanMetrics) s.add('human_test_metrics.json');
    if (bioIntel.mouseMetrics) s.add('mouse_cross_species_metrics.json');
    if (bioIntel.aspectMetrics.length > 0) s.add('human_test_metrics_by_aspect.csv');
    if (bioIntel.calibration) s.add('calibration_summary.json');
    if (bioIntel.bootstrap) s.add('bootstrap_micro_f1.json');
    if (bioIntel.releaseManifest) s.add('release_manifest.json');
    return s;
  }, [bioIntel]);

  return (
    <div className="p-5 max-w-[1600px] mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-3 border-b border-slate-200 pb-3">
        <div>
          <h1 className="text-lg font-semibold text-slate-900">
            BioIntelligence — Protein Function &amp; Evidence Engine
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Integrates <span className="font-mono">{BIOINTEL_MODEL_SPEC.backboneModel}</span> GO prediction artifacts, live UniProtKB / QuickGO retrieval, and evidence-grounded interpretation with active target{' '}
            <span className="font-mono font-semibold text-slate-800">{activeTarget.pdbId}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportEvidenceReport}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap cursor-pointer"
          >
            <FileJson className="w-3.5 h-3.5" />
            Export Report JSON
          </button>
          <a
            href={BIOINTEL_NOTEBOOK_ASSET_PATH}
            download="BioIntelligence_QwenBio_Research_Notebook_v0_2.ipynb"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Notebook (.ipynb)
          </a>
        </div>
      </div>

      {/* Sub-navigation + Target Link Bar */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div role="tablist" aria-label="BioIntelligence sections" className="inline-flex border border-slate-300 rounded overflow-hidden bg-white text-xs font-medium w-fit">
          {(
            [
              ['lookup', 'Protein & GO Lookup'],
              ['artifacts', 'Notebook Artifacts'],
              ['assistant', 'Evidence Assistant'],
              ['pipeline', 'Pipeline & Ablations'],
            ] as Array<[BioTab, string]>
          ).map(([id, label], idx) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={subTab === id}
              onClick={() => setSubTab(id)}
              className={`px-3 py-1.5 whitespace-nowrap cursor-pointer ${
                idx > 0 ? 'border-l border-slate-300' : ''
              } ${
                subTab === id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <label className="inline-flex items-center gap-1.5 text-slate-600">
            <span>Linked target:</span>
            <select
              aria-label="Select linked HelixForge target"
              value={activeTarget.id}
              onChange={(e) => {
                loadedForRef.current = null;
                onSelectTarget(e.target.value);
              }}
              className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs text-slate-900"
            >
              {targets.map((t) => {
                const map = TARGET_UNIPROT_MAP[t.id];
                return (
                  <option key={t.id} value={t.id}>
                    {t.pdbId} {map ? `→ ${map.accession}` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <button
            type="button"
            onClick={() => onNavigate('target')}
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-teal-700 font-medium cursor-pointer"
          >
            Pocket Setup
          </button>
          <button
            type="button"
            onClick={() => onNavigate('generator')}
            className="px-2 py-1 rounded border border-slate-200 bg-white hover:bg-slate-50 text-teal-700 font-medium cursor-pointer"
          >
            Generator
          </button>
        </div>
      </div>

      {/* TAB 1: PROTEIN & GO LOOKUP */}
      {subTab === 'lookup' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Left: UniProtKB Record + GO Annotations */}
          <div className="xl:col-span-8 space-y-4">
            <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <form
                  className="flex-1 flex gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void fetchProtein(queryInput);
                  }}
                >
                  <div className="relative flex-1">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      aria-label="Search UniProt accession or human gene symbol"
                      value={queryInput}
                      onChange={(e) => setQueryInput(e.target.value)}
                      placeholder="UniProt accession (P00533) or human gene (EGFR, CDK2, TYK2)"
                      className="w-full pl-8 pr-2.5 py-1.5 rounded border border-slate-300 text-xs font-mono text-slate-900"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={isLoadingProtein}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 disabled:bg-slate-400 text-white text-xs font-medium whitespace-nowrap cursor-pointer"
                  >
                    {isLoadingProtein && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    Fetch UniProtKB
                  </button>
                </form>

                <div className="flex items-center gap-1 text-[11px] font-mono">
                  {(['P00533', 'P24941', 'P29597'] as const).map((acc) => (
                    <button
                      key={acc}
                      type="button"
                      onClick={() => void fetchProtein(acc)}
                      className={`px-2 py-1 rounded border cursor-pointer ${
                        protein?.accession === acc
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {acc}
                    </button>
                  ))}
                </div>
              </div>

              {proteinError && (
                <div className="text-xs px-3 py-2 rounded border border-rose-200 bg-rose-50 text-rose-800 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{proteinError}</span>
                </div>
              )}

              {protein && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 md:grid-cols-12 gap-3 border-t border-slate-100 pt-3 items-start">
                    <div className="md:col-span-8">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <h2 className="text-sm font-semibold text-slate-900">{protein.proteinName}</h2>
                        {protein.geneSymbol && (
                          <span className="text-xs font-mono text-teal-700 font-semibold">{protein.geneSymbol}</span>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-slate-500 mt-0.5">
                        UniProt {protein.accession} · {protein.organism}
                        {protein.taxonId ? ` (taxon:${protein.taxonId})` : ''} · {protein.length} aa · retrieved {protein.retrievedAt}
                      </p>
                      {protein.functionComment && (() => {
                        const cleanSummary = protein.functionComment
                          .replace(/\s*\(PubMed:[^)]+\)/g, '')
                          .replace(/\s*\(By similarity\)/g, '')
                          .replace(/\s+/g, ' ')
                          .trim();
                        const isLong = cleanSummary.length > 280;
                        return (
                          <div className="mt-2">
                            <p className={`text-xs text-slate-700 leading-relaxed ${!expandFunction && isLong ? 'line-clamp-3' : ''}`}>
                              {expandFunction ? protein.functionComment : cleanSummary}
                            </p>
                            {isLong && (
                              <button
                                type="button"
                                onClick={() => setExpandFunction((v) => !v)}
                                className="mt-1 text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                              >
                                {expandFunction ? 'Show concise summary' : 'Show full annotation with PubMed citations'}
                              </button>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                    <div className="md:col-span-4 bg-slate-50 border border-slate-200 rounded p-2.5 text-[11px] space-y-1.5 self-start">
                      <div className="font-semibold text-slate-700 uppercase tracking-wide text-[10px]">
                        GO Aspect Counts ({excludeIea ? 'IEA excluded' : 'All evidence'})
                      </div>
                      <div className="grid grid-cols-3 gap-1 font-mono tabular-nums text-center">
                        {(['BP', 'MF', 'CC'] as const).map((asp) => (
                          <div key={asp} className="bg-white border border-slate-200 rounded py-1">
                            <span className="block text-[10px] text-slate-500">{asp}</span>
                            <span className="font-semibold text-slate-900">{aspectCounts[asp]}</span>
                          </div>
                        ))}
                      </div>
                      <div className="flex items-center justify-between pt-1">
                        <a
                          href={`https://www.uniprot.org/uniprotkb/${protein.accession}`}
                          target="_blank"
                          rel="noreferrer"
                          className="text-teal-700 hover:underline inline-flex items-center gap-1"
                        >
                          UniProt <ExternalLink className="w-3 h-3" />
                        </a>
                        <button
                          type="button"
                          onClick={() => {
                            setSeqInput(`>${protein.accession} ${protein.geneSymbol}\n${protein.sequence}`);
                            setSelectedFastaIdx(0);
                          }}
                          className="text-slate-700 hover:text-teal-700 font-medium cursor-pointer"
                        >
                          Load sequence ↓
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* GO Annotation Table Controls */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex border border-slate-300 rounded overflow-hidden text-[11px]">
                        {(['ALL', 'MF', 'BP', 'CC'] as const).map((asp, i) => (
                          <button
                            key={asp}
                            type="button"
                            onClick={() => setAspectFilter(asp)}
                            className={`px-2 py-1 cursor-pointer ${i > 0 ? 'border-l border-slate-300' : ''} ${
                              aspectFilter === asp
                                ? 'bg-slate-900 text-white'
                                : 'bg-white text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            {asp}
                          </button>
                        ))}
                      </div>
                      <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={excludeIea}
                          onChange={(e) => setExcludeIea(e.target.checked)}
                          className="rounded border-slate-300 text-teal-700"
                        />
                        <span>Exclude IEA (notebook policy)</span>
                      </label>
                    </div>

                    <button
                      type="button"
                      disabled={isLoadingGoDefs || filteredGoAnnotations.length === 0}
                      onClick={() => void handleEnrichQuickGo()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 disabled:opacity-50 text-[11px] font-medium text-slate-800 cursor-pointer"
                    >
                      {isLoadingGoDefs && <Loader2 className="w-3 h-3 animate-spin" />}
                      Fetch QuickGO Definitions
                    </button>
                  </div>

                  {goDefsNote && (
                    <div className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1">
                      {goDefsNote}
                    </div>
                  )}

                  {/* GO Annotations Table */}
                  <div className="border border-slate-200 rounded overflow-hidden">
                    <div className="max-h-[260px] overflow-y-auto">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 sticky top-0">
                          <tr>
                            <th className="text-left font-semibold px-3 py-1.5">GO ID</th>
                            <th className="text-left font-semibold px-2 py-1.5">Aspect</th>
                            <th className="text-left font-semibold px-2 py-1.5">Term &amp; Definition</th>
                            <th className="text-left font-semibold px-2 py-1.5">Evidence</th>
                            <th className="text-left font-semibold px-3 py-1.5">Source Type</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {filteredGoAnnotations.length === 0 ? (
                            <tr>
                              <td colSpan={5} className="px-3 py-4 text-center text-slate-500">
                                No GO annotations match the active aspect/evidence filters.
                              </td>
                            </tr>
                          ) : (
                            filteredGoAnnotations.map((g) => (
                              <tr key={`${g.id}-${g.evidenceCode ?? ''}`} className="hover:bg-slate-50 align-top">
                                <td className="px-3 py-2 font-mono text-[11px] text-teal-700 whitespace-nowrap">
                                  {g.id}
                                </td>
                                <td className="px-2 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                  {g.aspect ?? '—'}
                                </td>
                                <td className="px-2 py-2">
                                  <div className="font-medium text-slate-900">{goDefs[g.id]?.name || g.label}</div>
                                  {goDefs[g.id]?.definition && (
                                    <div className="text-[11px] text-slate-500 mt-0.5 leading-snug">
                                      {goDefs[g.id].definition}
                                    </div>
                                  )}
                                </td>
                                <td className="px-2 py-2 font-mono text-[11px] text-slate-700 whitespace-nowrap">
                                  {g.evidenceCode ?? '—'}
                                </td>
                                <td className="px-3 py-2 text-[11px] whitespace-nowrap">
                                  <span
                                    className={
                                      g.evidenceType === 'experimental'
                                        ? 'text-emerald-700 font-semibold'
                                        : 'text-slate-600'
                                    }
                                  >
                                    {g.evidenceType === 'experimental' ? 'Experimental' : 'Database'}
                                  </span>
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              )}

              {!protein && !isLoadingProtein && !proteinError && (
                <div className="py-8 text-center text-xs text-slate-500 border-t border-slate-100">
                  Query any reviewed human UniProt accession or gene symbol to retrieve real sequences and GO annotations.
                </div>
              )}
            </div>

            {/* Section 22 Sequence Validator & Biophysical Diagnostics */}
            <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    Sequence Validator &amp; ESM-2 Preprocessing Check
                  </h2>
                  <p className="text-xs text-slate-500">
                    Exact notebook Section 22 rules: canonical 20 AA alphabet, 30–1,500 aa cohort filter, truncation at {ESM2_MAX_RESIDUES} aa.
                  </p>
                </div>
                {protein && (
                  <button
                    type="button"
                    onClick={() => {
                      setSeqInput(`>${protein.accession} ${protein.geneSymbol}\n${protein.sequence}`);
                      setSelectedFastaIdx(0);
                    }}
                    className="px-2.5 py-1 rounded border border-slate-300 bg-slate-50 hover:bg-slate-100 text-[11px] font-medium text-slate-800 cursor-pointer"
                  >
                    Use {protein.accession} sequence
                  </button>
                )}
              </div>

              <textarea
                aria-label="Protein amino-acid sequence or FASTA input"
                rows={4}
                value={seqInput}
                onChange={(e) => {
                  setSeqInput(e.target.value);
                  setSelectedFastaIdx(0);
                }}
                placeholder="Paste raw amino-acid sequence or multi-record FASTA (>ID description\nMKTLLLTLVVV...)"
                className="w-full rounded border border-slate-300 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:border-teal-600"
              />

              {fastaRecords.length > 1 && (
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-slate-600">FASTA record:</span>
                  <select
                    value={selectedFastaIdx}
                    onChange={(e) => setSelectedFastaIdx(Number(e.target.value))}
                    className="rounded border border-slate-300 bg-white px-2 py-1 font-mono text-xs"
                  >
                    {fastaRecords.map((rec, i) => (
                      <option key={`${rec.id}-${i}`} value={i}>
                        {rec.id} ({rec.sequence.length} aa)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {seqValidation && (
                <div
                  className={`rounded border px-3 py-2 text-xs ${
                    seqValidation.valid
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {seqValidation.valid ? (
                    <span>
                      Valid sequence ({seqValidation.sequence.length} aa) ready for ESM-2 preprocessing.
                      {seqValidation.truncatedForEsm2 && (
                        <strong className="ml-1 text-amber-800">
                          Note: {seqValidation.sequence.length - ESM2_MAX_RESIDUES} C-terminal residues will be truncated at MAX_RESIDUES={ESM2_MAX_RESIDUES}.
                        </strong>
                      )}
                    </span>
                  ) : (
                    <span>{seqValidation.error}</span>
                  )}
                </div>
              )}

              {seqStats && seqStats.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden text-xs font-mono tabular-nums">
                  {[
                    ['Length', `${seqStats.length} aa`],
                    ['ESM-2 input', `${seqStats.effectiveEsm2Length} aa`],
                    ['Est. MW', `${seqStats.molecularWeightKDa} kDa`],
                    ['GRAVY', seqStats.gravy.toFixed(3)],
                    ['Aromaticity', `${(seqStats.aromaticity * 100).toFixed(1)}%`],
                    ['Charge (pH 7.4)', `${seqStats.netChargePh74 > 0 ? '+' : ''}${seqStats.netChargePh74}`],
                  ].map(([k, v]) => (
                    <div key={k} className="bg-slate-50 px-2.5 py-2">
                      <span className="block font-sans text-[10px] text-slate-500">{k}</span>
                      <span className="font-semibold text-slate-900">{v}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Linked HelixForge Context & Top Candidates */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Active Target &amp; Pocket</h2>
                <span className="font-mono text-xs text-teal-700 font-semibold">{activeTarget.pdbId}</span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{activeTarget.description}</p>
              <div className="grid grid-cols-3 gap-2 text-[11px] font-mono tabular-nums pt-1 border-t border-slate-100">
                <div>
                  <span className="block text-[10px] font-sans text-slate-400">Druggability</span>
                  <span className="font-semibold text-slate-900">
                    {((activePocket?.druggabilityEst ?? 0) * 100).toFixed(0)}%
                  </span>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-400">Volume</span>
                  <span className="text-slate-800">{activePocket?.volume ?? 0} Å³</span>
                </div>
                <div>
                  <span className="block text-[10px] font-sans text-slate-400">Req. Pharm.</span>
                  <span className="text-slate-800">
                    {activePocket?.pharmacophores.filter((p) => p.required).length ?? 0}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSubTab('assistant');
                  void handleAskAssistant(
                    `How do ${protein?.geneSymbol || activeTarget.pdbId}'s retrieved GO molecular functions connect to our active binding pocket (${activePocket?.name}) and top candidates?`
                  );
                }}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Interpret Target &amp; Candidates
              </button>
            </div>

            <div className="bg-white border border-slate-200 rounded p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Linked HelixForge Candidates</h2>
                <button
                  type="button"
                  onClick={() => onNavigate('candidates')}
                  className="text-[11px] font-medium text-teal-700 hover:underline cursor-pointer"
                >
                  All {candidates.length} →
                </button>
              </div>
              <div className="space-y-2">
                {linkedCandidates.map((cand) => (
                  <div
                    key={cand.id}
                    className="border border-slate-200 rounded p-2.5 flex items-center gap-2.5 hover:border-slate-300"
                  >
                    <div className="w-[62px] h-[44px] bg-slate-50 rounded border border-slate-100 shrink-0">
                      <Molecule2DSvg smiles={cand.smiles} className="w-full h-full p-0.5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-mono font-semibold text-slate-900 truncate">
                          {cand.name}
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-teal-700 shrink-0">
                          {cand.predictedDockingScore.toFixed(2)}
                        </span>
                      </div>
                      <div className="text-[10px] font-mono text-slate-500">
                        R {cand.reward.toFixed(3)} · QED {cand.descriptors.qed.toFixed(2)} · {cand.status}
                      </div>
                      <div className="flex items-center gap-2 mt-1 text-[11px]">
                        <button
                          type="button"
                          onClick={() => onSelectCandidate(cand.id, 'viewer3d')}
                          className="text-teal-700 hover:underline inline-flex items-center gap-0.5 font-medium cursor-pointer"
                        >
                          <Layers className="w-3 h-3" />
                          3D
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setSubTab('assistant');
                            setQuestion(
                              `Evaluate candidate ${cand.name} (${cand.smiles}, dock est. ${cand.predictedDockingScore.toFixed(2)} kcal/mol, QED ${cand.descriptors.qed.toFixed(2)}, SA ${cand.descriptors.sa.toFixed(2)}) against ${protein?.geneSymbol || activeTarget.pdbId}'s GO functions and pocket pharmacophores.`
                            );
                          }}
                          className="text-slate-600 hover:text-slate-900 font-medium cursor-pointer"
                        >
                          Ask BioIntel
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: NOTEBOOK ARTIFACTS & METRICS */}
      {subTab === 'artifacts' && (
        <div className="space-y-4">
          <div className="bg-white border border-slate-200 rounded p-4 flex flex-col md:flex-row md:items-center md:justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Import Real ESM-2 Notebook Artifacts (.json / .csv)
              </h2>
              <p className="text-xs text-slate-600 mt-0.5">
                Load outputs from your Colab run: <span className="font-mono">human_test_metrics.json</span>,{' '}
                <span className="font-mono">mouse_cross_species_metrics.json</span>,{' '}
                <span className="font-mono">human_test_metrics_by_aspect.csv</span>,{' '}
                <span className="font-mono">calibration_summary.json</span>,{' '}
                <span className="font-mono">bootstrap_micro_f1.json</span>,{' '}
                <span className="font-mono">release_manifest.json</span>, or Section 23 prediction reports.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <input
                ref={artifactFileRef}
                type="file"
                accept=".json,.csv"
                multiple
                className="hidden"
                onChange={(e) => void handleImportFiles(e.target.files)}
              />
              <button
                type="button"
                onClick={() => artifactFileRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload Artifact(s)
              </button>
              {completedArtifactSet.size > 0 || bioIntel.predictionReports.length > 0 ? (
                <button
                  type="button"
                  onClick={() => {
                    onUpdateBioIntel((prev) => ({
                      ...prev,
                      humanMetrics: null,
                      mouseMetrics: null,
                      aspectMetrics: [],
                      calibration: null,
                      bootstrap: null,
                      releaseManifest: null,
                      predictionReports: [],
                      lastImportedFile: null,
                    }));
                    setImportMsg({ kind: 'ok', text: 'Cleared imported notebook artifacts.' });
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-rose-50 text-xs text-rose-700 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              ) : null}
            </div>
          </div>

          {importMsg && (
            <div
              className={`px-3 py-2 rounded border text-xs ${
                importMsg.kind === 'ok'
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                  : 'border-rose-200 bg-rose-50 text-rose-800'
              }`}
            >
              {importMsg.text}
            </div>
          )}

          {/* Metric Strip (honest awaiting state when unexecuted) */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-px bg-slate-200 border border-slate-200 rounded overflow-hidden">
            <div className="bg-white p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Human Held-Out Fmax
              </div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {bioIntel.humanMetrics ? bioIntel.humanMetrics.fmax.toFixed(3) : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-1">
                {bioIntel.humanMetrics
                  ? `micro-F1 ${bioIntel.humanMetrics.micro_f1.toFixed(3)} · n=${bioIntel.humanMetrics.n_proteins}`
                  : 'Awaiting human_test_metrics.json'}
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Mouse Zero-Shot Fmax
              </div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {bioIntel.mouseMetrics ? bioIntel.mouseMetrics.fmax.toFixed(3) : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-1">
                {bioIntel.mouseMetrics
                  ? `micro-F1 ${bioIntel.mouseMetrics.micro_f1.toFixed(3)} · excl=${String(bioIntel.mouseMetrics.homology_exclusion_enabled)}`
                  : 'Awaiting mouse_cross_species_metrics.json'}
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Calibration (ECE / Brier)
              </div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {bioIntel.calibration ? bioIntel.calibration.expected_calibration_error.toFixed(3) : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-1">
                {bioIntel.calibration
                  ? `Brier ${bioIntel.calibration.brier_score.toFixed(4)}`
                  : 'Awaiting calibration_summary.json'}
              </div>
            </div>

            <div className="bg-white p-4">
              <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Bootstrap Micro-F1 (95% CI)
              </div>
              <div className="mt-1 text-2xl font-mono font-semibold tabular-nums text-slate-900">
                {bioIntel.bootstrap ? bioIntel.bootstrap.mean.toFixed(3) : '—'}
              </div>
              <div className="text-[11px] font-mono text-slate-500 mt-1">
                {bioIntel.bootstrap
                  ? `[${bioIntel.bootstrap.ci_2_5.toFixed(3)}, ${bioIntel.bootstrap.ci_97_5.toFixed(3)}] (B=${bioIntel.bootstrap.n_bootstrap})`
                  : 'Awaiting bootstrap_micro_f1.json'}
              </div>
            </div>
          </div>

          {/* Charts (shown only when real artifacts imported) */}
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                Per-Aspect Evaluation (BP / MF / CC)
              </h3>
              {aspectChartData.length > 0 ? (
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={aspectChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="aspect" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip contentStyle={{ fontSize: 12, borderColor: '#cbd5e1' }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Micro-F1" fill="#0f766e" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="Fmax" fill="#2563eb" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="Micro-AUPR" fill="#d97706" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No per-aspect CSV imported yet. Upload <span className="font-mono">human_test_metrics_by_aspect.csv</span> from your executed notebook to render BP/MF/CC metrics.
                </p>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded p-4">
              <h3 className="text-sm font-semibold text-slate-900 mb-2">
                Human vs Mus musculus Zero-Shot Comparison
              </h3>
              {speciesChartData.length > 0 ? (
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={speciesChartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                      <CartesianGrid stroke="#e2e8f0" strokeDasharray="3 3" vertical={false} />
                      <XAxis dataKey="metric" tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis domain={[0, 1]} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <Tooltip contentStyle={{ fontSize: 12, borderColor: '#cbd5e1' }} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                      <Bar dataKey="Human" fill="#0f766e" radius={[2, 2, 0, 0]} />
                      <Bar dataKey="Mouse" fill="#475569" radius={[2, 2, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="text-xs text-slate-500 py-10 text-center">
                  No human/mouse test JSON imported yet. No unexecuted evaluation scores are fabricated.
                </p>
              )}
            </div>
          </div>

          {/* Imported Prediction Reports (Section 23 schema) */}
          <div className="bg-white border border-slate-200 rounded overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">
                  Imported ESM-2 Prediction Reports ({bioIntel.predictionReports.length})
                </h3>
                <p className="text-[11px] text-slate-500">
                  Preserves Section 23 separation: model scores are tagged <span className="font-mono">model_prediction_not_experimental_confirmation</span>.
                </p>
              </div>
            </div>
            {bioIntel.predictionReports.length === 0 ? (
              <div className="px-4 py-8 text-center text-xs text-slate-500">
                No prediction reports imported yet. Run Section 23 in Colab to generate <span className="font-mono">sample_prediction_report.json</span> and upload it above.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {bioIntel.predictionReports.map((rep, idx) => (
                  <div key={`${rep.protein_id}-${idx}`} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="font-mono font-semibold text-xs text-slate-900">{rep.protein_id}</span>
                        <span className="text-xs text-slate-500 ml-2">
                          {rep.organism} · {rep.model_version} · {rep.predictions.length} predicted GO terms
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => void fetchProtein(rep.protein_id).then(() => setSubTab('lookup'))}
                        className="text-xs text-teal-700 hover:underline font-medium cursor-pointer"
                      >
                        Cross-check in UniProt →
                      </button>
                    </div>
                    <div className="overflow-x-auto border border-slate-200 rounded">
                      <table className="w-full text-xs">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                          <tr>
                            <th className="text-left px-3 py-1.5 font-semibold">GO ID</th>
                            <th className="text-left px-2 py-1.5 font-semibold">Aspect</th>
                            <th className="text-left px-2 py-1.5 font-semibold">Predicted Term</th>
                            <th className="text-right px-3 py-1.5 font-semibold">Score</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 font-mono tabular-nums">
                          {rep.predictions.slice(0, 8).map((p) => (
                            <tr key={p.go_id}>
                              <td className="px-3 py-1.5 text-teal-700">{p.go_id}</td>
                              <td className="px-2 py-1.5 text-slate-600">{p.aspect}</td>
                              <td className="px-2 py-1.5 font-sans text-slate-800">{p.term}</td>
                              <td className="px-3 py-1.5 text-right font-semibold text-slate-900">{p.score.toFixed(3)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: EVIDENCE-GROUNDED ASSISTANT (Section 17) */}
      {subTab === 'assistant' && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-8 bg-white border border-slate-200 rounded flex flex-col min-h-[540px]">
            <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900">
                  Evidence-Grounded BioIntelligence Assistant
                </h2>
                <p className="text-[11px] text-slate-500">
                  Separates retrieved database annotations, ESM-2 predictions, assay logs, and generated synthesis (Section 17).
                </p>
              </div>
              {assistantHealth && !assistantHealth.hasGemini && (
                <span className="text-[11px] font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5">
                  Configure GEMINI_API_KEY in Secrets
                </span>
              )}
            </div>

            {/* Conversation history */}
            <div className="flex-1 p-4 space-y-4 overflow-y-auto max-h-[460px]">
              {bioIntel.assistantHistory.length === 0 && (
                <div className="space-y-3 py-4">
                  <p className="text-xs text-slate-600">
                    Ask a question linking the active protein&apos;s GO annotations ({protein?.accession ?? targetUniProt?.accession ?? 'unloaded'}), target pocket (<span className="font-mono">{activeTarget.pdbId}</span>), and HelixForge candidate library:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[
                      `How do ${protein?.geneSymbol || activeTarget.pdbId}'s GO molecular functions align with our ${activeTarget.pdbId} pocket pharmacophores?`,
                      `Which of our top linked candidates should we prioritize for next-cycle assay testing given docking uncertainty and QED/SA?`,
                      `What experimental evidence is missing before we can validate binding or claim QwenBio readiness?`,
                      `Compare our assayed compounds against predicted docking estimates and suggest SAR follow-up hypotheses.`,
                    ].map((starter) => (
                      <button
                        key={starter}
                        type="button"
                        onClick={() => void handleAskAssistant(starter)}
                        className="text-left text-xs p-2.5 rounded border border-slate-200 hover:border-teal-500 hover:bg-teal-50/30 text-slate-700 cursor-pointer transition-colors"
                      >
                        {starter}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {bioIntel.assistantHistory.map((msg) => (
                <div
                  key={msg.id}
                  className={msg.role === 'user' ? 'flex justify-end' : 'flex justify-start'}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] bg-slate-900 text-white rounded px-3.5 py-2 text-xs leading-relaxed">
                      <div className="text-[10px] font-mono text-slate-400 mb-0.5">
                        {msg.targetPdbId ?? ''}{msg.proteinAccession ? ` · ${msg.proteinAccession}` : ''} · {msg.timestamp}
                      </div>
                      {msg.question}
                    </div>
                  ) : msg.error ? (
                    <div className="max-w-[92%] bg-rose-50 border border-rose-200 text-rose-800 rounded p-3 text-xs flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>{msg.error}</span>
                    </div>
                  ) : msg.response ? (
                    <div className="w-full bg-slate-50 border border-slate-200 rounded p-3.5 space-y-3 text-xs">
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-500">
                        <span>GENERATED INTERPRETATION · {msg.targetPdbId ?? ''} {msg.proteinAccession ? `· ${msg.proteinAccession}` : ''}</span>
                        <span>{msg.timestamp}</span>
                      </div>

                      <p className="text-slate-900 leading-relaxed">{msg.response.interpretation}</p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-2 border-t border-slate-200">
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                            Database Annotations &amp; Assays
                          </div>
                          <p className="text-[11px] text-slate-700 leading-relaxed">{msg.response.databaseSummary}</p>
                        </div>
                        <div className="bg-white border border-slate-200 rounded p-2.5">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                            Model Prediction Status
                          </div>
                          <p className="text-[11px] text-slate-700 leading-relaxed">{msg.response.modelPredictionNote}</p>
                        </div>
                      </div>

                      {msg.response.candidateRecommendations.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                            Referenced HelixForge Candidates
                          </div>
                          <div className="space-y-1.5">
                            {msg.response.candidateRecommendations.map((rec) => {
                              const exists = candidates.some((c) => c.id === rec.candidateId);
                              const saveKey = `${msg.id}-${rec.candidateId}`;
                              return (
                                <div
                                  key={saveKey}
                                  className="bg-white border border-slate-200 rounded px-2.5 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                                >
                                  <div>
                                    <span className="font-mono font-semibold text-teal-700">{rec.candidateName}</span>
                                    <p className="text-[11px] text-slate-700 mt-0.5">{rec.rationale}</p>
                                  </div>
                                  {exists && (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => onSelectCandidate(rec.candidateId, 'viewer3d')}
                                        className="px-2 py-1 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] font-medium text-slate-800 inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        <Layers className="w-3 h-3" />
                                        3D
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          onAddCandidateComment(
                                            rec.candidateId,
                                            `[BioIntel ${activeTarget.pdbId}/${protein?.accession ?? 'context'}] ${rec.rationale}`
                                          );
                                          setSavedCommentKey(saveKey);
                                        }}
                                        className="px-2 py-1 rounded border border-teal-300 bg-teal-50 hover:bg-teal-100 text-[11px] font-medium text-teal-800 inline-flex items-center gap-1 cursor-pointer"
                                      >
                                        {savedCommentKey === saveKey ? (
                                          <>
                                            <Check className="w-3 h-3" />
                                            Saved
                                          </>
                                        ) : (
                                          <>
                                            <MessageSquarePlus className="w-3 h-3" />
                                            Save Note
                                          </>
                                        )}
                                      </button>
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}

                      {msg.response.evidenceGaps.length > 0 && (
                        <div className="pt-1">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 mb-1">
                            Evidence Gaps &amp; Next Checks
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5 text-[11px] text-slate-700">
                            {msg.response.evidenceGaps.map((g, idx) => (
                              <li key={idx}>{g}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  ) : null}
                </div>
              ))}

              {isAsking && (
                <div className="flex items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-teal-700" />
                  Synthesizing evidence-grounded response…
                </div>
              )}
            </div>

            {/* Prompt composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleAskAssistant();
              }}
              className="border-t border-slate-200 p-3 flex gap-2"
            >
              <input
                type="text"
                aria-label="Ask the BioIntelligence Evidence Assistant"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder={`Ask about ${protein?.geneSymbol || activeTarget.pdbId}, GO terms, binding pocket, or candidates…`}
                className="flex-1 rounded border border-slate-300 px-3 py-1.5 text-xs text-slate-900"
              />
              <button
                type="submit"
                disabled={isAsking || !question.trim()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-teal-700 hover:bg-teal-800 disabled:bg-slate-400 text-white text-xs font-medium cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Ask
              </button>
            </form>
          </div>

          {/* Right Context Snapshot */}
          <div className="xl:col-span-4 space-y-4">
            <div className="bg-white border border-slate-200 rounded p-4 space-y-2.5 text-xs">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-900">
                Attached Workspace Context
              </h3>
              <dl className="divide-y divide-slate-100">
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">UniProt record</dt>
                  <dd className="font-mono font-semibold text-slate-900">{protein?.accession ?? 'None loaded'}</dd>
                </div>
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">GO terms attached</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{filteredGoAnnotations.slice(0, 14).length}</dd>
                </div>
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">Active PDB target</dt>
                  <dd className="font-mono font-semibold text-teal-700">{activeTarget.pdbId}</dd>
                </div>
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">Linked candidates</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{linkedCandidates.length}</dd>
                </div>
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">Imported ESM-2 preds</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{latestPredictions.length}</dd>
                </div>
                <div className="py-1.5 flex justify-between">
                  <dt className="text-slate-500">Assay feedback rows</dt>
                  <dd className="font-mono tabular-nums text-slate-900">{experimentalResults.length}</dd>
                </div>
              </dl>
              {bioIntel.assistantHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => onUpdateBioIntel((prev) => ({ ...prev, assistantHistory: [] }))}
                  className="w-full py-1.5 rounded border border-slate-300 text-slate-700 hover:bg-slate-50 text-[11px] font-medium cursor-pointer"
                >
                  Clear Conversation
                </button>
              )}
            </div>

            <div className="bg-amber-50 border border-amber-200 rounded p-3.5 text-xs text-amber-950 flex items-start gap-2.5">
              <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                <strong>Honesty boundary:</strong> {BIOINTEL_MODEL_SPEC.scientificWarning}
              </p>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: PIPELINE & ABLATIONS */}
      {subTab === 'pipeline' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="bg-white border border-slate-200 rounded p-4 space-y-2.5 text-xs">
              <h2 className="text-sm font-semibold text-slate-900">
                Notebook Model Specification (v0.2.0)
              </h2>
              <dl className="divide-y divide-slate-100">
                {[
                  ['Programme', BIOINTEL_MODEL_SPEC.programme],
                  ['Backbone', BIOINTEL_MODEL_SPEC.backboneModel],
                  ['Head', BIOINTEL_MODEL_SPEC.classifierHead],
                  ['Loss', BIOINTEL_MODEL_SPEC.lossFunction],
                  ['Training Cohort', BIOINTEL_MODEL_SPEC.trainingOrganism],
                  ['External Test', BIOINTEL_MODEL_SPEC.externalSpecies],
                  ['Homology Split', BIOINTEL_MODEL_SPEC.homologySplit],
                  ['Evidence Policy', BIOINTEL_MODEL_SPEC.evidencePolicy],
                  ['Qwen Integrated', String(BIOINTEL_MODEL_SPEC.qwenIntegrated)],
                ].map(([k, v]) => (
                  <div key={k} className="py-1.5 grid grid-cols-12 gap-2">
                    <dt className="col-span-4 text-slate-500">{k}</dt>
                    <dd className="col-span-8 font-mono text-[11px] text-slate-900 break-words">{v}</dd>
                  </div>
                ))}
              </dl>
            </div>

            <div className="bg-white border border-slate-200 rounded p-4 space-y-2.5 text-xs">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Release Manifest Checklist</h2>
                <button
                  type="button"
                  onClick={() => setSubTab('artifacts')}
                  className="text-teal-700 hover:underline font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  Import files <ArrowRight className="w-3 h-3" />
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 font-mono text-[11px]">
                {NOTEBOOK_EXPECTED_ARTIFACTS.map((file) => {
                  const done = completedArtifactSet.has(file);
                  return (
                    <div
                      key={file}
                      className={`px-2.5 py-1.5 rounded border flex items-center gap-2 ${
                        done
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-600'
                      }`}
                    >
                      <span
                        className={`w-3.5 h-3.5 rounded-full flex items-center justify-center shrink-0 ${
                          done ? 'bg-emerald-600 text-white' : 'border border-slate-300 bg-white'
                        }`}
                      >
                        {done && <Check className="w-2.5 h-2.5" />}
                      </span>
                      <span className="truncate">{file}</span>
                    </div>
                  );
                })}
              </div>
              <div className="pt-2 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-600">
                <FlaskConical className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span>
                  Download the attached notebook to train the PyTorch checkpoint on a Colab T4 GPU and upload the resulting JSON/CSV files.
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-6 bg-white border border-slate-200 rounded overflow-hidden">
              <div className="px-4 py-2.5 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-900">Required Ablation Studies (A1–A7)</h2>
              </div>
              <table className="w-full text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="text-left px-3 py-2 font-semibold w-12">ID</th>
                    <th className="text-left px-3 py-2 font-semibold">Change</th>
                    <th className="text-left px-3 py-2 font-semibold">What It Tests</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {NOTEBOOK_ABLATIONS.map((a) => (
                    <tr key={a.id} className="hover:bg-slate-50">
                      <td className="px-3 py-2 font-mono font-semibold text-teal-700">{a.id}</td>
                      <td className="px-3 py-2 text-slate-900">{a.change}</td>
                      <td className="px-3 py-2 text-slate-600">{a.tests}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="lg:col-span-6 bg-white border border-slate-200 rounded p-4 space-y-2">
              <h2 className="text-sm font-semibold text-slate-900">Publication Checklist (Section 15)</h2>
              <div className="divide-y divide-slate-100">
                {PUBLICATION_CHECKLIST.map((item, idx) => (
                  <label
                    key={item}
                    className="flex items-start gap-2.5 py-2 text-xs text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(checkedItems[idx])}
                      onChange={(e) => setCheckedItems((prev) => ({ ...prev, [idx]: e.target.checked }))}
                      className="rounded border-slate-300 text-teal-700 mt-0.5"
                    />
                    <span className={checkedItems[idx] ? 'line-through text-slate-400' : ''}>{item}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
