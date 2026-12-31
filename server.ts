import 'dotenv/config';
import { GoogleGenAI } from '@google/genai';
import express, { type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Shared Gemini client (server-only, never exposed to client)
const geminiApiKey = process.env.GEMINI_API_KEY?.trim() || '';
const ai = geminiApiKey
  ? new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    })
  : null;

const UNIPROT_ACCESSION_RE = /^[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9]([A-Z][A-Z0-9]{2}[0-9]){1,2}$/i;
const GO_ID_RE = /^GO:\d{7}$/;

interface UniProtCrossRef {
  database?: string;
  id?: string;
  properties?: Array<{ key?: string; value?: string }>;
}

interface UniProtComment {
  commentType?: string;
  texts?: Array<{ value?: string }>;
}

interface UniProtJson {
  primaryAccession?: string;
  proteinDescription?: {
    recommendedName?: { fullName?: { value?: string } };
    submissionNames?: Array<{ fullName?: { value?: string } }>;
  };
  genes?: Array<{ geneName?: { value?: string } }>;
  organism?: { scientificName?: string; taxonId?: number };
  sequence?: { length?: number; value?: string };
  comments?: UniProtComment[];
  uniProtKBCrossReferences?: UniProtCrossRef[];
}

function mapUniProtEntry(entry: UniProtJson) {
  const retrievedAt = new Date().toISOString().slice(0, 10);
  const accession = String(entry.primaryAccession ?? '');
  const proteinName =
    entry.proteinDescription?.recommendedName?.fullName?.value ??
    entry.proteinDescription?.submissionNames?.[0]?.fullName?.value ??
    accession;
  const geneSymbol = entry.genes?.[0]?.geneName?.value ?? '';
  const organism = entry.organism?.scientificName ?? 'Unknown';
  const taxonId = typeof entry.organism?.taxonId === 'number' ? entry.organism.taxonId : null;
  const sequence = String(entry.sequence?.value ?? '').toUpperCase();
  const length = Number(entry.sequence?.length ?? sequence.length) || 0;

  const funcComment =
    entry.comments
      ?.find((c) => c.commentType === 'FUNCTION')
      ?.texts?.map((t) => t.value ?? '')
      .filter(Boolean)
      .join(' ') ?? '';

  const refs = Array.isArray(entry.uniProtKBCrossReferences) ? entry.uniProtKBCrossReferences : [];
  const pdbIds = refs
    .filter((r) => r.database === 'PDB' && typeof r.id === 'string')
    .map((r) => String(r.id))
    .slice(0, 12);

  const goAnnotations = refs
    .filter((r) => r.database === 'GO' && typeof r.id === 'string' && GO_ID_RE.test(r.id))
    .map((r) => {
      const goTermProp = r.properties?.find((p) => p.key === 'GoTerm')?.value ?? '';
      const evProp = r.properties?.find((p) => p.key === 'GoEvidenceType')?.value ?? '';
      const prefix = goTermProp.slice(0, 2);
      const aspect: 'BP' | 'MF' | 'CC' | undefined =
        prefix === 'P:' ? 'BP' : prefix === 'F:' ? 'MF' : prefix === 'C:' ? 'CC' : undefined;
      const label = goTermProp.includes(':') ? goTermProp.slice(goTermProp.indexOf(':') + 1) : r.id!;
      const evCode = evProp.includes(':') ? evProp.slice(0, evProp.indexOf(':')) : evProp || undefined;
      const isExperimental = ['EXP', 'IDA', 'IPI', 'IMP', 'IGI', 'IEP'].includes(evCode ?? '');
      return {
        source: 'UniProt' as const,
        id: r.id!,
        label,
        aspect,
        evidenceCode: evCode,
        evidenceType: isExperimental ? ('experimental' as const) : ('database_annotation' as const),
        retrievedAt,
      };
    })
    .slice(0, 48);

  return {
    accession,
    proteinName,
    geneSymbol,
    organism,
    taxonId,
    length,
    sequence,
    functionComment: funcComment,
    pdbIds,
    goAnnotations,
    retrievedAt,
  };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 12000): Promise<globalThis.Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: 'application/json', 'User-Agent': 'HelixForge-BioIntel/1.0' },
    });
  } finally {
    clearTimeout(timer);
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '512kb' }));

  app.get('/api/biointel/health', (_req: Request, res: Response) => {
    res.json({
      ok: true,
      hasGemini: Boolean(ai),
      model: 'gemini-helium',
      esm2CheckpointMode: 'artifact-import',
      qwenIntegrated: false,
    });
  });

  // Live UniProtKB proxy (strictly allowlisted to rest.uniprot.org)
  app.get('/api/biointel/uniprot', async (req: Request, res: Response) => {
    const rawQuery = String(req.query.q ?? '').trim();
    if (!rawQuery || rawQuery.length > 80) {
      res.status(400).json({ error: 'Provide a valid UniProt accession or gene name (1–80 characters).' });
      return;
    }

    try {
      let entry: UniProtJson | null = null;
      if (UNIPROT_ACCESSION_RE.test(rawQuery)) {
        const url = `https://rest.uniprot.org/uniprotkb/${encodeURIComponent(rawQuery.toUpperCase())}.json`;
        const upstream = await fetchJsonWithTimeout(url);
        if (upstream.status === 404) {
          res.status(404).json({ error: `UniProt accession "${rawQuery}" was not found.` });
          return;
        }
        if (!upstream.ok) {
          res.status(502).json({ error: `UniProtKB returned HTTP ${upstream.status}.` });
          return;
        }
        entry = (await upstream.json()) as UniProtJson;
      } else {
        const sanitized = rawQuery.replace(/[^a-zA-Z0-9_\-\s]/g, '').trim();
        if (!sanitized) {
          res.status(400).json({ error: 'Search query contains unsupported characters.' });
          return;
        }
        const searchQuery = `(${sanitized}) AND organism_id:9606 AND reviewed:true`;
        const url = `https://rest.uniprot.org/uniprotkb/search?query=${encodeURIComponent(searchQuery)}&format=json&size=1`;
        const upstream = await fetchJsonWithTimeout(url);
        if (!upstream.ok) {
          res.status(502).json({ error: `UniProtKB search returned HTTP ${upstream.status}.` });
          return;
        }
        const data = (await upstream.json()) as { results?: UniProtJson[] };
        entry = data.results?.[0] ?? null;
        if (!entry) {
          res.status(404).json({ error: `No reviewed human UniProtKB entry matched "${sanitized}".` });
          return;
        }
      }

      res.json({ protein: mapUniProtEntry(entry) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error reaching UniProtKB.';
      res.status(502).json({ error: `UniProtKB lookup failed: ${msg}` });
    }
  });

  // Live EBI QuickGO ontology definition lookup (strictly allowlisted to www.ebi.ac.uk)
  app.get('/api/biointel/go-terms', async (req: Request, res: Response) => {
    const rawIds = String(req.query.ids ?? '').trim();
    const ids = rawIds
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter((s) => GO_ID_RE.test(s))
      .slice(0, 15);

    if (ids.length === 0) {
      res.status(400).json({ error: 'Provide up to 15 valid GO identifiers (e.g. GO:0004713).' });
      return;
    }

    try {
      const url = `https://www.ebi.ac.uk/QuickGO/services/ontology/go/terms/${encodeURIComponent(ids.join(','))}`;
      const upstream = await fetchJsonWithTimeout(url);
      if (!upstream.ok) {
        res.status(502).json({ error: `QuickGO returned HTTP ${upstream.status}.` });
        return;
      }
      const data = (await upstream.json()) as {
        results?: Array<{
          id?: string;
          name?: string;
          aspect?: string;
          definition?: { text?: string };
          isObsolete?: boolean;
        }>;
      };
      const terms = (data.results ?? []).map((t) => ({
        id: String(t.id ?? ''),
        name: String(t.name ?? ''),
        aspect:
          t.aspect === 'biological_process'
            ? 'BP'
            : t.aspect === 'molecular_function'
            ? 'MF'
            : t.aspect === 'cellular_component'
            ? 'CC'
            : undefined,
        definition: String(t.definition?.text ?? ''),
        isObsolete: Boolean(t.isObsolete),
      }));
      res.json({ terms, retrievedAt: new Date().toISOString().slice(0, 10) });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Network error reaching QuickGO.';
      res.status(502).json({ error: `QuickGO lookup failed: ${msg}` });
    }
  });

  // Section 17 Evidence-Grounded BioIntelligence Assistant (server-side Gemini API)
  app.post('/api/biointel/interpret', async (req: Request, res: Response) => {
    if (!ai) {
      res.status(503).json({
        error: 'Server GEMINI_API_KEY is not configured. Configure it in Settings > Secrets to enable the Evidence-Grounded BioIntelligence Assistant.',
      });
      return;
    }

    const body = req.body as {
      question?: unknown;
      protein?: unknown;
      target?: unknown;
      candidates?: unknown;
      esmPredictions?: unknown;
      assays?: unknown;
    };

    const question = typeof body?.question === 'string' ? body.question.trim() : '';
    if (!question || question.length > 1500) {
      res.status(400).json({ error: 'Provide a research question (1–1500 characters).' });
      return;
    }

    const contextJson = JSON.stringify({
      protein: body.protein ?? null,
      target: body.target ?? null,
      topCandidates: Array.isArray(body.candidates) ? body.candidates.slice(0, 8) : [],
      importedEsmPredictions: Array.isArray(body.esmPredictions) ? body.esmPredictions.slice(0, 12) : [],
      assayHistory: Array.isArray(body.assays) ? body.assays.slice(0, 8) : [],
    }).slice(0, 18000);

    const systemInstruction = [
      'You are the BioIntelligence evidence-grounded scientific assistant inside HelixForge.',
      'Follow the scientific protocol from BioIntelligence_QwenBio_Research_Notebook_v0_2 strictly:',
      '1. ALWAYS distinguish between (a) UniProt/GO database annotations, (b) ESM-2 model predictions (if provided), (c) experimental assay evidence, and (d) your generated scientific interpretation.',
      '2. NEVER invent ESM-2 probabilities, docking kcal/mol values, IC50 measurements, or GO term definitions that are not in the supplied context.',
      '3. When recommending molecules, ONLY reference candidateId and candidateName values that appear in topCandidates.',
      '4. Explicitly state that the notebook v0.2 checkpoint has qwen_integrated: false (ESM-2 baseline only) and predictions are computational hypotheses requiring wet-lab validation.',
      '5. Keep responses crisp, technical, concise, and useful for medicinal chemists and structural biologists.',
    ].join('\n');

    try {
      const interaction = await ai.interactions.create({
        model: 'gemini-helium',
        system_instruction: systemInstruction,
        input: `WORKSPACE CONTEXT (JSON):\n${contextJson}\n\nUSER QUESTION:\n${question}`,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              interpretation: {
                type: 'string',
                description: 'Concise generated scientific interpretation answering the question grounded in supplied context.',
              },
              databaseSummary: {
                type: 'string',
                description: 'Summary of retrieved UniProt/GO database annotations and experimental assay logs present in context.',
              },
              modelPredictionNote: {
                type: 'string',
                description: 'Explicit note on whether ESM-2 notebook predictions were supplied, and current scoring caveats.',
              },
              candidateRecommendations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    candidateId: { type: 'string' },
                    candidateName: { type: 'string' },
                    rationale: { type: 'string' },
                  },
                  required: ['candidateId', 'candidateName', 'rationale'],
                },
                description: 'Up to 3 relevant candidates taken strictly from topCandidates.',
              },
              evidenceGaps: {
                type: 'array',
                items: { type: 'string' },
                description: 'Concrete missing evidence or validation experiments needed next.',
              },
              limitations: {
                type: 'array',
                items: { type: 'string' },
                description: 'Scientific honesty disclaimers.',
              },
            },
            required: [
              'interpretation',
              'databaseSummary',
              'modelPredictionNote',
              'candidateRecommendations',
              'evidenceGaps',
              'limitations',
            ],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        res.status(502).json({ error: 'Model returned an empty response.' });
        return;
      }

      const parsed = JSON.parse(raw);
      res.json({ result: parsed });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gemini request failed.';
      res.status(502).json({ error: `Evidence assistant error: ${msg}` });
    }
  });

  if (IS_PROD) {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get(/^(?!\/api\/).*/, (_req: Request, res: Response) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build output not found. Run npm run build first.');
      }
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`HelixForge server running on http://localhost:${PORT} (Gemini assistant: ${ai ? 'enabled' : 'missing key'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start HelixForge server:', err);
  process.exit(1);
});
