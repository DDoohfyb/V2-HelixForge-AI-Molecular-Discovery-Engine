import { ChevronDown, Download, Hexagon, RotateCcw } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { BenchmarksView } from './components/views/BenchmarksView';
import { BioIntelligenceView } from './components/views/BioIntelligenceView';
import { CandidatesView } from './components/views/CandidatesView';
import { FeedbackView } from './components/views/FeedbackView';
import { GeneratorView } from './components/views/GeneratorView';
import { OverviewView } from './components/views/OverviewView';
import { TargetPocketView } from './components/views/TargetPocketView';
import { Workspace3DView } from './components/views/Workspace3DView';
import { markParetoOptimal } from './lib/chemistry';
import { TARGET_UNIPROT_MAP } from './lib/data/biointel';
import {
  BUILT_IN_TARGETS,
  SEED_CANDIDATES,
  SEED_CYCLES,
  SEED_EXPERIMENTAL_RESULTS,
  SEED_FRAGMENTS,
} from './lib/data/seed';
import {
  exportBioIntelReportJson,
  exportCandidatesCsv,
  exportProvenanceJson,
  exportSdf,
  exportSmilesList,
} from './lib/export';
import { clearPersistedState, loadPersistedState, savePersistedState } from './lib/storage';
import type {
  BioIntelState,
  CandidateMolecule,
  ExperimentalAssayEntry,
  FragmentItem,
  ProteinTarget,
  WorkspaceRoute,
} from './lib/types';

const DEFAULT_BIOINTEL_STATE: BioIntelState = {
  activeAccession: TARGET_UNIPROT_MAP['tgt-egfr-3w2r'].accession,
  humanMetrics: null,
  mouseMetrics: null,
  aspectMetrics: [],
  calibration: null,
  bootstrap: null,
  releaseManifest: null,
  predictionReports: [],
  assistantHistory: [],
  lastImportedFile: null,
};

const NAV_ITEMS: Array<{ id: WorkspaceRoute; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'target', label: 'Target & Pocket' },
  { id: 'generator', label: 'Generator' },
  { id: 'candidates', label: 'Candidates' },
  { id: 'viewer3d', label: '3D Workspace' },
  { id: 'biointel', label: 'BioIntelligence' },
  { id: 'feedback', label: 'Feedback' },
  { id: 'benchmarks', label: 'Benchmarks' },
];

export default function App() {
  const initial = useMemo(() => loadPersistedState(), []);

  const [route, setRoute] = useState<WorkspaceRoute>('overview');
  const [customTargets, setCustomTargets] = useState<ProteinTarget[]>(
    initial?.customTargets ?? []
  );
  const [activeTargetId, setActiveTargetId] = useState<string>(
    initial?.activeTargetId ?? BUILT_IN_TARGETS[0].id
  );
  const [candidates, setCandidates] = useState<CandidateMolecule[]>(
    initial?.candidates?.length ? initial.candidates : SEED_CANDIDATES
  );
  const [fragments, setFragments] = useState<FragmentItem[]>(
    initial?.fragments?.length ? initial.fragments : SEED_FRAGMENTS
  );
  const [experimentalResults, setExperimentalResults] = useState<ExperimentalAssayEntry[]>(
    initial?.experimentalResults?.length ? initial.experimentalResults : SEED_EXPERIMENTAL_RESULTS
  );
  const [bioIntel, setBioIntel] = useState<BioIntelState>(
    initial?.bioIntel ?? DEFAULT_BIOINTEL_STATE
  );
  const [bioIntelQuestion, setBioIntelQuestion] = useState<string | null>(null);
  const [pinnedReferenceId, setPinnedReferenceId] = useState<string>(
    initial?.pinnedReferenceId ?? 'lead-001'
  );
  const [activeCandidateId, setActiveCandidateId] = useState<string>(
    (initial?.candidates?.length ? initial.candidates : SEED_CANDIDATES)[0]?.id ?? 'proto-001'
  );
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  const allTargets = useMemo(() => [...BUILT_IN_TARGETS, ...customTargets], [customTargets]);
  const activeTarget = useMemo(
    () => allTargets.find((t) => t.id === activeTargetId) ?? allTargets[0],
    [allTargets, activeTargetId]
  );

  // Persist workspace mutations to localStorage
  useEffect(() => {
    savePersistedState({
      activeTargetId,
      activeCycle: SEED_CYCLES.length - 1,
      pinnedReferenceId,
      candidates,
      customTargets,
      fragments,
      experimentalResults,
      bioIntel,
    });
  }, [activeTargetId, pinnedReferenceId, candidates, customTargets, fragments, experimentalResults, bioIntel]);

  // Close export menu on outside click
  useEffect(() => {
    if (!exportOpen) return;
    const onDown = (e: MouseEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    return () => window.removeEventListener('mousedown', onDown);
  }, [exportOpen]);

  const handleSelectCandidate = (id: string, nextRoute?: WorkspaceRoute) => {
    setActiveCandidateId(id);
    if (nextRoute) setRoute(nextRoute);
  };

  const handleUpdateCandidate = (id: string, patch: Partial<CandidateMolecule>) => {
    setCandidates((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleAddComment = (id: string, text: string) => {
    const newComment = {
      id: `cm-${Date.now()}`,
      author: 'Lead Scientist',
      timestamp: new Date().toISOString().slice(0, 10),
      text,
    };
    setCandidates((prev) =>
      prev.map((c) => (c.id === id ? { ...c, comments: [...c.comments, newComment] } : c))
    );
  };

  const handleAppendGenerated = (newMols: CandidateMolecule[]) => {
    setCandidates((prev) => markParetoOptimal([...newMols, ...prev]));
    if (newMols[0]) setActiveCandidateId(newMols[0].id);
  };

  const handleAddCustomTarget = (target: ProteinTarget) => {
    setCustomTargets((prev) => [...prev, target]);
    setActiveTargetId(target.id);
  };

  const handleSelectPocket = (pocketId: string) => {
    if (customTargets.some((t) => t.id === activeTarget.id)) {
      setCustomTargets((prev) =>
        prev.map((t) => (t.id === activeTarget.id ? { ...t, activePocketId: pocketId } : t))
      );
    } else {
      // Create lightweight override for built-in target selection via localStorage clone
      const cloned: ProteinTarget = { ...activeTarget, activePocketId: pocketId };
      const idx = BUILT_IN_TARGETS.findIndex((t) => t.id === activeTarget.id);
      if (idx !== -1) BUILT_IN_TARGETS[idx] = cloned;
      setActiveTargetId(cloned.id);
      setCustomTargets((prev) => [...prev]);
    }
  };

  const handleToggleRequiredPharmacophore = (pocketId: string, phId: string) => {
    const updater = (t: ProteinTarget): ProteinTarget => {
      if (t.id !== activeTarget.id) return t;
      return {
        ...t,
        pockets: t.pockets.map((p) =>
          p.id !== pocketId
            ? p
            : {
                ...p,
                pharmacophores: p.pharmacophores.map((ph) =>
                  ph.id === phId ? { ...ph, required: !ph.required } : ph
                ),
              }
        ),
      };
    };
    if (customTargets.some((t) => t.id === activeTarget.id)) {
      setCustomTargets((prev) => prev.map(updater));
    } else {
      const idx = BUILT_IN_TARGETS.findIndex((t) => t.id === activeTarget.id);
      if (idx !== -1) BUILT_IN_TARGETS[idx] = updater(BUILT_IN_TARGETS[idx]);
      setCustomTargets((prev) => [...prev]);
    }
  };

  const handleResetDemo = () => {
    clearPersistedState();
    setCustomTargets([]);
    setActiveTargetId(BUILT_IN_TARGETS[0].id);
    setCandidates(SEED_CANDIDATES);
    setFragments(SEED_FRAGMENTS);
    setExperimentalResults(SEED_EXPERIMENTAL_RESULTS);
    setBioIntel(DEFAULT_BIOINTEL_STATE);
    setBioIntelQuestion(null);
    setPinnedReferenceId('lead-001');
    setActiveCandidateId(SEED_CANDIDATES[0].id);
    setExportOpen(false);
  };

  const handleAskBioIntelForCandidate = (cand: CandidateMolecule, extraNote?: string) => {
    setBioIntelQuestion(
      `Evaluate candidate ${cand.name} (${cand.smiles}, dock est. ${cand.predictedDockingScore.toFixed(2)} ± ${cand.affinityUncertainty.toFixed(2)} kcal/mol, QED ${cand.descriptors.qed.toFixed(2)}, SA ${cand.descriptors.sa.toFixed(2)}, Lipinski ${cand.descriptors.lipinskiPass ? 'PASS' : 'FAIL'}${extraNote ? `, ${extraNote}` : ''}) against ${activeTarget.pdbId}'s GO molecular functions and binding pocket pharmacophores.`
    );
    setRoute('biointel');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f8fafc] text-slate-900">
      {/* 3-Zone Precision Top Header */}
      <header className="sticky top-0 z-30 h-[52px] bg-white border-b border-slate-200 px-3 sm:px-4 flex items-center justify-between gap-3">
        {/* Zone 1: Brand + Active Target */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setRoute('overview')}
            className="flex items-center gap-2 cursor-pointer"
          >
            <span className="w-7 h-7 rounded bg-teal-700 text-white flex items-center justify-center shrink-0">
              <Hexagon className="w-4 h-4 stroke-[2.2]" />
            </span>
            <span className="leading-tight text-left hidden sm:block">
              <span className="block font-display text-sm font-bold text-slate-900 tracking-tight whitespace-nowrap">
                HelixForge
              </span>
              <span className="block text-[10px] text-slate-500 font-mono whitespace-nowrap">
                {activeTarget.pdbId} · Cycle {SEED_CYCLES.length - 1}
              </span>
            </span>
          </button>
        </div>

        {/* Zone 2: Primary Navigation Tabs */}
        <nav
          aria-label="Workspace navigation"
          className="flex items-center gap-1 overflow-x-auto no-scrollbar min-w-0"
        >
          {NAV_ITEMS.map((item) => {
            const active = route === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setRoute(item.id)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Export Dropdown Action */}
        <div ref={exportMenuRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setExportOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-xs font-medium text-slate-800 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Export</span>
            <ChevronDown className="w-3 h-3 text-slate-500" />
          </button>

          {exportOpen && (
            <div className="absolute right-0 mt-1.5 w-52 bg-white border border-slate-200 rounded shadow-lg py-1 z-40 text-xs">
              <button
                type="button"
                onClick={() => {
                  exportCandidatesCsv(candidates);
                  setExportOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Export Candidates CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  exportSmilesList(candidates);
                  setExportOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Export SMILES (.smi)
              </button>
              <button
                type="button"
                onClick={() => {
                  exportSdf(candidates);
                  setExportOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Export Structures SDF (V2000)
              </button>
              <button
                type="button"
                onClick={() => {
                  exportProvenanceJson({
                    projectName: 'HelixForge Discovery Workspace',
                    target: activeTarget,
                    candidates,
                    experimentalResults,
                    exportDate: new Date().toISOString(),
                  });
                  setExportOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Export Provenance JSON
              </button>
              <button
                type="button"
                onClick={() => {
                  exportBioIntelReportJson({
                    schema: 'biointelligence.workspace.export/v0.2',
                    activeTargetId: activeTarget.id,
                    pdbId: activeTarget.pdbId,
                    bioIntel,
                    exportDate: new Date().toISOString(),
                  });
                  setExportOpen(false);
                }}
                className="w-full text-left px-3 py-1.5 hover:bg-slate-50 text-slate-700 cursor-pointer"
              >
                Export BioIntel Report JSON
              </button>
              <div className="my-1 border-t border-slate-100" />
              <button
                type="button"
                onClick={handleResetDemo}
                className="w-full text-left px-3 py-1.5 hover:bg-rose-50 text-rose-700 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Workspace Data
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 min-h-0">
        {route === 'overview' && (
          <OverviewView
            activeTarget={activeTarget}
            candidates={candidates}
            cycles={SEED_CYCLES}
            experimentalResults={experimentalResults}
            onNavigate={setRoute}
            onSelectCandidate={handleSelectCandidate}
          />
        )}

        {route === 'target' && (
          <TargetPocketView
            targets={allTargets}
            activeTarget={activeTarget}
            onSelectTarget={setActiveTargetId}
            onAddCustomTarget={handleAddCustomTarget}
            onSelectPocket={handleSelectPocket}
            onToggleRequiredPharmacophore={handleToggleRequiredPharmacophore}
            onNavigate={setRoute}
          />
        )}

        {route === 'generator' && (
          <GeneratorView
            activeTarget={activeTarget}
            fragments={fragments}
            existingCandidates={candidates}
            onAddFragment={(f) => setFragments((prev) => [f, ...prev])}
            onRemoveFragment={(id) => setFragments((prev) => prev.filter((f) => f.id !== id))}
            onToggleFragment={(id) =>
              setFragments((prev) => prev.map((f) => (f.id === id ? { ...f, selected: !f.selected } : f)))
            }
            onAppendGenerated={handleAppendGenerated}
            onSelectCandidate={handleSelectCandidate}
          />
        )}

        {route === 'candidates' && (
          <CandidatesView
            candidates={candidates}
            activeCandidateId={activeCandidateId}
            pinnedReferenceId={pinnedReferenceId}
            onSelectCandidate={(id) => setActiveCandidateId(id)}
            onOpen3D={handleSelectCandidate}
            onPinReference={setPinnedReferenceId}
            onUpdateCandidate={handleUpdateCandidate}
            onAddComment={handleAddComment}
            onAskBioIntel={(cand) => handleAskBioIntelForCandidate(cand)}
          />
        )}

        {route === 'viewer3d' && (
          <Workspace3DView
            targets={allTargets}
            activeTarget={activeTarget}
            candidates={candidates}
            activeCandidateId={activeCandidateId}
            onSelectTarget={setActiveTargetId}
            onSelectCandidate={setActiveCandidateId}
            onUpdateCandidate={handleUpdateCandidate}
            onAskBioIntel={(cand, contactCount) =>
              handleAskBioIntelForCandidate(cand, `${contactCount} predicted 3D pocket contacts`)
            }
          />
        )}

        {route === 'biointel' && (
          <BioIntelligenceView
            activeTarget={activeTarget}
            targets={allTargets}
            candidates={candidates}
            experimentalResults={experimentalResults}
            bioIntel={bioIntel}
            initialQuestion={bioIntelQuestion}
            onClearInitialQuestion={() => setBioIntelQuestion(null)}
            onUpdateBioIntel={setBioIntel}
            onSelectTarget={setActiveTargetId}
            onSelectCandidate={handleSelectCandidate}
            onAddCandidateComment={handleAddComment}
            onNavigate={setRoute}
          />
        )}

        {route === 'feedback' && (
          <FeedbackView
            candidates={candidates}
            experimentalResults={experimentalResults}
            cycles={SEED_CYCLES}
            onAddExperimentalResult={(entry) =>
              setExperimentalResults((prev) => [entry, ...prev])
            }
          />
        )}

        {route === 'benchmarks' && <BenchmarksView />}
      </main>
    </div>
  );
}
