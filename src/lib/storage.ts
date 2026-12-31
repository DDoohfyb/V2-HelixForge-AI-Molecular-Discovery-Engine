import type {
  BioIntelState,
  CandidateMolecule,
  ExperimentalAssayEntry,
  FragmentItem,
  ProteinTarget,
} from './types';

const STORAGE_KEY = 'helixforge_state_v1';

export interface PersistedState {
  activeTargetId: string;
  activeCycle: number;
  pinnedReferenceId: string;
  candidates: CandidateMolecule[];
  customTargets: ProteinTarget[];
  fragments: FragmentItem[];
  experimentalResults: ExperimentalAssayEntry[];
  bioIntel?: BioIntelState;
}

export function loadPersistedState(): PersistedState | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedState;
    if (!parsed || !Array.isArray(parsed.candidates)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function savePersistedState(state: PersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function clearPersistedState(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}
