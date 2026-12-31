import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEvidenceAwareReport,
  computeAspectCounts,
  computeSequenceStats,
  parseFasta,
  parseNotebookArtifact,
  rankCandidatesForTarget,
  validateProteinSequence,
} from './biointel';
import { BUILT_IN_TARGETS, SEED_CANDIDATES } from './data/seed';

test('validateProteinSequence enforces notebook AA alphabet and length bounds', () => {
  const validSeq = 'MKTLLLTLVVVTIVCLDLGYTGSKIVVIGGGGS';
  const ok = validateProteinSequence(validSeq);
  assert.equal(ok.valid, true);
  assert.equal(ok.sequence.length, validSeq.length);
  assert.equal(ok.truncatedForEsm2, false);

  const fastaWrapped = `>sp|TEST|DEMO\n${validSeq}\n`;
  assert.equal(validateProteinSequence(fastaWrapped).valid, true);

  const badChars = validateProteinSequence('MKTLLLTLVVVTIVCLDLGYT123XYZGGGGG');
  assert.equal(badChars.valid, false);
  assert.ok(badChars.invalidSymbols?.includes('X'));
  assert.ok(badChars.invalidSymbols?.includes('1'));

  const tooShort = validateProteinSequence('ACDEFGHIK');
  assert.equal(tooShort.valid, false);

  const tooLong = validateProteinSequence('A'.repeat(1501));
  assert.equal(tooLong.valid, false);
  assert.equal(tooLong.truncatedForEsm2, true);

  const needsTrunc = validateProteinSequence('A'.repeat(1210));
  assert.equal(needsTrunc.valid, true);
  assert.equal(needsTrunc.truncatedForEsm2, true);
});

test('parseFasta parses multi-record FASTA and plain sequences', () => {
  const multi = parseFasta(
    '>P00533 EGFR_HUMAN\nMRPSGTAGAALLALLAA\nLCPASRALEEKKVC\n>P24941 CDK2_HUMAN\nMENFQKVEKIGEGTYGVVY'
  );
  assert.equal(multi.length, 2);
  assert.equal(multi[0].id, 'P00533');
  assert.equal(multi[0].description, 'EGFR_HUMAN');
  assert.equal(multi[0].sequence, 'MRPSGTAGAALLALLAALCPASRALEEKKVC');
  assert.equal(multi[1].id, 'P24941');

  const raw = parseFasta('acdefghiklmnpqrstvwy'.repeat(2));
  assert.equal(raw.length, 1);
  assert.equal(raw[0].id, 'QUERY_SEQ');
});

test('computeSequenceStats calculates realistic biophysical properties and ESM-2 truncation', () => {
  const stats = computeSequenceStats('A'.repeat(1100));
  assert.equal(stats.length, 1100);
  assert.equal(stats.effectiveEsm2Length, 1000);
  assert.equal(stats.truncatedResidues, 100);
  assert.ok(stats.molecularWeightKDa > 75 && stats.molecularWeightKDa < 82);
  assert.equal(stats.gravy, 1.8);
});

test('parseNotebookArtifact handles metrics, calibration, bootstrap, manifest, CSV, and prediction report', () => {
  const human = parseNotebookArtifact(
    'human_test_metrics.json',
    JSON.stringify({
      organism: 'Homo sapiens',
      n_test_proteins: 2104,
      n_go_labels: 1420,
      threshold_selected_on_validation: 0.42,
      micro_precision: 0.61,
      micro_recall: 0.58,
      micro_f1: 0.594,
      macro_f1: 0.31,
      micro_aupr: 0.64,
      macro_aupr: 0.28,
      fmax: 0.612,
    })
  );
  assert.equal(human.kind, 'human_metrics');
  assert.equal(human.humanMetrics?.n_proteins, 2104);
  assert.equal(human.humanMetrics?.fmax, 0.612);

  const mouse = parseNotebookArtifact(
    'mouse_cross_species_metrics.json',
    JSON.stringify({
      species: 'Mus musculus',
      taxon_id: 10090,
      n_proteins: 950,
      human_label_vocabulary_size: 1420,
      homology_exclusion_enabled: true,
      threshold_from_human_validation: 0.42,
      micro_f1: 0.44,
      fmax: 0.48,
    })
  );
  assert.equal(mouse.kind, 'mouse_metrics');
  assert.equal(mouse.mouseMetrics?.homology_exclusion_enabled, true);

  const cal = parseNotebookArtifact(
    'calibration_summary.json',
    JSON.stringify({ expected_calibration_error: 0.041, brier_score: 0.019 })
  );
  assert.equal(cal.kind, 'calibration');
  assert.equal(cal.calibration?.brier_score, 0.019);

  const boot = parseNotebookArtifact(
    'bootstrap_micro_f1.json',
    JSON.stringify({ mean: 0.592, ci_2_5: 0.571, ci_97_5: 0.614, n_bootstrap: 500 })
  );
  assert.equal(boot.kind, 'bootstrap');
  assert.equal(boot.bootstrap?.n_bootstrap, 500);

  const manifest = parseNotebookArtifact(
    'release_manifest.json',
    JSON.stringify({
      project: 'BioIntelligence',
      model_name: 'QwenBio research programme / ESM-2 baseline',
      checkpoint_type: 'ESM-2 frozen embeddings + supervised multi-label GO head',
      qwen_integrated: false,
      artifacts: ['model_metadata.json'],
    })
  );
  assert.equal(manifest.kind, 'release_manifest');
  assert.equal(manifest.releaseManifest?.qwen_integrated, false);

  const csv = parseNotebookArtifact(
    'human_test_metrics_by_aspect.csv',
    'aspect,n_terms,threshold_from_validation,micro_precision,micro_recall,micro_f1,macro_f1,micro_aupr,macro_aupr,fmax\nMF,320,0.44,0.65,0.60,0.624,0.34,0.68,0.31,0.641\nBP,910,0.40,0.57,0.54,0.554,0.28,0.60,0.25,0.575'
  );
  assert.equal(csv.kind, 'aspect_metrics_csv');
  assert.equal(csv.aspectMetrics?.length, 2);
  assert.equal(csv.aspectMetrics?.[0].aspect, 'MF');

  const rep = buildEvidenceAwareReport({
    proteinId: 'P00533',
    sequence: 'A'.repeat(100),
    predictions: [
      {
        go_id: 'GO:0004713',
        aspect: 'MF',
        term: 'protein tyrosine kinase activity',
        score: 0.91,
        definition: 'Catalysis of phosphorylation.',
        evidence_status: 'model_prediction_not_experimental_confirmation',
      },
    ],
  });
  const parsedRep = parseNotebookArtifact('sample_prediction_report.json', JSON.stringify(rep));
  assert.equal(parsedRep.kind, 'prediction_report');
  assert.equal(parsedRep.predictionReport?.predictions[0].evidence_status, 'model_prediction_not_experimental_confirmation');

  const invalid = parseNotebookArtifact('bad.json', '{not valid');
  assert.ok(invalid.error);
});

test('computeAspectCounts and rankCandidatesForTarget link notebook data to HelixForge', () => {
  const counts = computeAspectCounts([
    { aspect: 'MF' },
    { aspect: 'MF' },
    { aspect: 'BP' },
    { aspect: 'CC' },
  ]);
  assert.deepEqual(counts, { BP: 1, MF: 2, CC: 1 });

  const ranked = rankCandidatesForTarget(BUILT_IN_TARGETS[0], SEED_CANDIDATES);
  assert.ok(ranked.length > 0 && ranked.length <= 6);
  assert.equal(ranked[0].name, 'HF-3W2R-REF');
  assert.equal(ranked.some((c) => c.name === 'HF-CDK2-014'), false);
  assert.equal(ranked.some((c) => c.name === 'HF-TYK2-104'), false);
});
