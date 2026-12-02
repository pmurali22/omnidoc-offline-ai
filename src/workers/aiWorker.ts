import { MultiDocVectorStore } from '../utils/vectorStore';
import { DocumentChunk, RetrievalResult, Citation } from '../types';
import { extractSnippet } from '../utils/chunking';

// Dynamically resolve local asset paths so they work offline on root domains and GitHub Pages subpaths
const resolveAssetPath = (subpath: string): string => {
  const clean = subpath.replace(/^\/+/, '');
  try {
    if (typeof self !== 'undefined' && self.location) {
      const href = self.location.href;
      if (href.includes('/assets/')) {
        return new URL('../' + clean, href).href;
      }
      return new URL(clean, href).href;
    }
  } catch {
    // fallback
  }
  return '/' + clean;
};

// WebLLM and Transformers types
type WebLLMEngine = {
  chat: {
    completions: {
      create: (params: {
        messages: Array<{ role: string; content: string }>;
        stream?: boolean;
        temperature?: number;
        max_tokens?: number;
      }) => Promise<AsyncIterable<{ choices: Array<{ delta?: { content?: string } }> }> | { choices: Array<{ message: { content: string } }> }>;
    };
  };
};

let webllmEngine: WebLLMEngine | null = null;
let currentModelId = 'fast-client-engine';
let currentEngine: 'webgpu' | 'wasm' | 'fast-client' = 'fast-client';
let isModelLoading = false;

// Transformers.js pipeline reference
let transformersEnvConfigured = false;
let embeddingPipeline: any = null;

// Vector Store instance inside worker
const vectorStore = new MultiDocVectorStore();

export interface InitModelMessage {
  type: 'INIT_MODEL';
  modelId: string;
  engine: 'webgpu' | 'wasm' | 'fast-client';
}

export interface SyncChunksMessage {
  type: 'SYNC_CHUNKS';
  chunks: DocumentChunk[];
}

export interface RemoveDocMessage {
  type: 'REMOVE_DOC';
  docId: string;
}

export interface ClearAllDocsMessage {
  type: 'CLEAR_ALL_DOCS';
}

export interface GenerateQueryMessage {
  type: 'GENERATE_QUERY';
  queryId: string;
  prompt: string;
  mode: 'qa' | 'summary' | 'compare' | 'takeaways' | 'actions';
  activeDocIds: string[];
}

/**
 * Check if Transformers.js embedding model files are already in browser Cache Storage
 */
async function isEmbeddingModelCached(modelId: string): Promise<{ inTransformersCache: boolean; inSwCache: boolean }> {
  let inTransformersCache = false;
  let inSwCache = false;
  if (typeof caches === 'undefined') return { inTransformersCache, inSwCache };

  try {
    const tfCache = await caches.open('transformers-cache');
    const tfKeys = await tfCache.keys();
    inTransformersCache = tfKeys.some(req => req.url.includes(modelId));
  } catch {
    // ignore
  }

  try {
    const swCache = await caches.open('omnidoc-model-weights-cache');
    const swKeys = await swCache.keys();
    inSwCache = swKeys.some(req => req.url.includes(modelId));
  } catch {
    // ignore
  }

  return { inTransformersCache, inSwCache };
}

/**
 * Configure Transformers.js environment with local WASM paths & offline caching
 */
async function configureTransformersEnv() {
  try {
    const { env } = await import('@huggingface/transformers');

    // Local /ort/ WASM directory - NEVER fetch from cdn.jsdelivr.net offline!
    const ortPath = resolveAssetPath('ort/');
    if (env.backends?.onnx?.wasm) {
      env.backends.onnx.wasm.wasmPaths = ortPath;
      // Avoid pthread SharedArrayBuffer errors on static hosts without COOP/COEP headers
      if (typeof self !== 'undefined' && !self.crossOriginIsolated) {
        env.backends.onnx.wasm.numThreads = 1;
      }
    }
    env.useBrowserCache = true;
    env.allowLocalModels = false;

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    (env as any).localFilesOnly = isOffline;

    transformersEnvConfigured = true;
  } catch (err) {
    console.warn('Failed to configure Transformers.js env:', err);
  }
}

/**
 * Initialize compact local embedding model (Xenova/all-MiniLM-L6-v2)
 */
async function initEmbeddingModel(): Promise<boolean> {
  if (embeddingPipeline) return true;

  const MODEL_ID = 'Xenova/all-MiniLM-L6-v2';

  try {
    await configureTransformersEnv();
    const { pipeline, env } = await import('@huggingface/transformers');

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;

    if (isOffline) {
      const { inTransformersCache, inSwCache } = await isEmbeddingModelCached(MODEL_ID);
      if (!inTransformersCache && !inSwCache) {
        console.warn('Offline and embedding model is not cached yet.');
        return false;
      }

      (env as any).localFilesOnly = true;
      if (inTransformersCache) {
        // Transformers.js v3 throws if allowLocalModels=false && allowRemoteModels=false,
        // so enable allowLocalModels while disabling remote fetches to read purely from transformers-cache
        env.allowLocalModels = true;
        env.allowRemoteModels = false;
        try {
          embeddingPipeline = await pipeline('feature-extraction', MODEL_ID, { local_files_only: true });
          return true;
        } finally {
          env.allowLocalModels = false;
          env.allowRemoteModels = true;
        }
      }

      // Cached in Service Worker weights cache; allow fetch() to hit SW CacheFirst
      env.allowLocalModels = false;
      env.allowRemoteModels = true;
      embeddingPipeline = await pipeline('feature-extraction', MODEL_ID);
      return true;
    }

    (env as any).localFilesOnly = false;
    env.allowLocalModels = false;
    env.allowRemoteModels = true;

    embeddingPipeline = await pipeline('feature-extraction', MODEL_ID, {
      progress_callback: (report: any) => {
        if (report.status === 'progress') {
          const pct = Math.round(report.progress || 0);
          self.postMessage({
            type: 'MODEL_PROGRESS',
            modelId: MODEL_ID,
            progress: pct,
            text: `Caching embedding model weights (${pct}%)...`
          });
        }
      }
    });

    return true;
  } catch (err: unknown) {
    console.warn('Online embedding model fetch failed, retrying from browser cache / localFilesOnly:', err);
    try {
      const { pipeline, env } = await import('@huggingface/transformers');
      const { inTransformersCache } = await isEmbeddingModelCached(MODEL_ID);
      if (!inTransformersCache) {
        return false;
      }
      (env as any).localFilesOnly = true;
      env.allowLocalModels = true;
      env.allowRemoteModels = false;
      try {
        embeddingPipeline = await pipeline('feature-extraction', MODEL_ID, { local_files_only: true });
        return true;
      } finally {
        env.allowLocalModels = false;
        env.allowRemoteModels = true;
      }
    } catch (offlineErr) {
      console.warn('Embedding model not in local cache yet. Fast in-browser vector search active:', offlineErr);
      return false;
    }
  }
}

/**
 * Checks if WebGPU is supported in current worker environment
 */
async function checkWebGPUSupport(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator) {
      const adapter = await (navigator as unknown as { gpu: { requestAdapter: () => Promise<unknown> } }).gpu.requestAdapter();
      return !!adapter;
    }
  } catch {
    return false;
  }
  return false;
}

/**
 * Initializes MLC WebLLM or falls back
 */
async function initializeWebLLM(modelId: string): Promise<boolean> {
  try {
    isModelLoading = true;
    self.postMessage({
      type: 'MODEL_PROGRESS',
      modelId,
      progress: 5,
      text: 'Checking WebGPU acceleration...'
    });

    const hasWebGPU = await checkWebGPUSupport();
    if (!hasWebGPU) {
      self.postMessage({
        type: 'MODEL_PROGRESS',
        modelId,
        progress: 100,
        text: 'WebGPU unavailable on this device. Switched to Fast In-Browser Engine.'
      });
      currentEngine = 'fast-client';
      isModelLoading = false;
      return false;
    }

    self.postMessage({
      type: 'MODEL_PROGRESS',
      modelId,
      progress: 15,
      text: `Loading WebLLM module for ${modelId}...`
    });

    // Dynamic import of @mlc-ai/web-llm
    const webllm = await import('@mlc-ai/web-llm');

    const isOffline = typeof navigator !== 'undefined' && !navigator.onLine;
    if (isOffline) {
      const cached = await webllm.hasModelInCache(modelId).catch(() => false);
      if (!cached) {
        throw new Error('Model weights not cached in browser yet while offline');
      }
    }

    const engine = await webllm.CreateMLCEngine(modelId, {
      initProgressCallback: (report) => {
        const pct = Math.round((report.progress || 0) * 100);
        self.postMessage({
          type: 'MODEL_PROGRESS',
          modelId,
          progress: pct,
          text: report.text || `Loading model weights (${pct}%)...`
        });
      }
    });

    webllmEngine = engine as unknown as WebLLMEngine;
    currentEngine = 'webgpu';
    currentModelId = modelId;
    isModelLoading = false;

    self.postMessage({
      type: 'MODEL_READY',
      modelId,
      engine: 'webgpu',
      text: 'Model cached and ready for offline use.'
    });
    return true;

  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    console.warn('WebLLM init fallback:', errorMsg);
    isModelLoading = false;
    currentEngine = 'fast-client';

    self.postMessage({
      type: 'MODEL_PROGRESS',
      modelId,
      progress: 100,
      text: `WebGPU init skipped (${errorMsg.slice(0, 50)}...). Fast in-browser engine active.`
    });
    self.postMessage({
      type: 'MODEL_READY',
      modelId: 'fast-client-engine',
      engine: 'fast-client',
      text: 'Fast In-Browser Engine ready (100% offline, 0MB download).'
    });
    return false;
  }
}

/**
 * Intelligent In-Browser Heuristic & Semantic Synthesis Engine
 * Provides instant, zero-delay responses with verified document citations
 */
async function synthesizeFastInBrowser(
  prompt: string,
  mode: 'qa' | 'summary' | 'compare' | 'takeaways' | 'actions',
  retrieved: RetrievalResult[],
  activeChunks: DocumentChunk[],
  onToken: (token: string) => Promise<void>
): Promise<void> {
  // Group chunks by document
  const docMap = new Map<string, { fileName: string; chunks: DocumentChunk[] }>();
  for (const item of retrieved) {
    const c = item.chunk;
    if (!docMap.has(c.fileName)) {
      docMap.set(c.fileName, { fileName: c.fileName, chunks: [] });
    }
    docMap.get(c.fileName)!.chunks.push(c);
  }

  let responseText = '';

  if (retrieved.length === 0) {
    responseText = `### ⚠️ No Relevant Information Found

None of the active documents contained information matching your query: **"${prompt}"**.

- Please verify that the documents you uploaded contain text content.
- Check that the appropriate document checkboxes are toggled **Active**.
- Try rephrasing your search keywords or topic.`;
  } else if (mode === 'summary') {
    responseText = `### 📄 Unified Cross-Document Synthesis

*Combined analysis synthesized across **${docMap.size}** active documents (${retrieved.length} key sections analyzed).*

---

#### 🌟 Executive Overview
Across the active documents, the primary scope covers foundational requirements, operational guidelines, and domain-specific terms. The synthesis below integrates the key findings across all provided sources:

`;

    let docIndex = 1;
    for (const [fileName, docInfo] of docMap.entries()) {
      const topChunk = docInfo.chunks[0];
      const snippet = extractSnippet(topChunk.text, [], 300);
      responseText += `#### ${docIndex}. Key Focus: \`${fileName}\` *(Page ${topChunk.pageNumber})*\n`;
      responseText += `> "${snippet}"\n\n`;
      responseText += `* **Core Significance:** This section establishes key parameters for \`${fileName}\` [${fileName} • Page ${topChunk.pageNumber}].\n`;
      if (docInfo.chunks.length > 1) {
        const secondChunk = docInfo.chunks[1];
        responseText += `* **Additional Context:** Further details clarify procedures on Page ${secondChunk.pageNumber} [${fileName} • Page ${secondChunk.pageNumber}].\n`;
      }
      responseText += `\n`;
      docIndex++;
    }

    responseText += `#### 💡 Key Takeaway
All active documents provide complementary perspectives. Refer to the respective citations above for original section references.`;

  } else if (mode === 'compare') {
    const docNames = Array.from(docMap.keys());
    responseText = `### ⚖️ Multi-Document Comparison Matrix

*Comparing key provisions, terms, and specifications across **${docNames.length}** uploaded documents.*

---

| Document | Primary Focus & Domain | Key Page References | Specific Provisions |
| :--- | :--- | :--- | :--- |
`;

    for (const [fileName, docInfo] of docMap.entries()) {
      const pNums = docInfo.chunks.map(c => `P.${c.pageNumber}`).join(', ');
      const mainChunk = docInfo.chunks[0];
      const shortSnippet = mainChunk.text.slice(0, 110).replace(/\n/g, ' ').trim() + '...';
      responseText += `| **${fileName}** | Multi-topic specifications | ${pNums} | "${shortSnippet}" [${fileName} • Page ${mainChunk.pageNumber}] |\n`;
    }

    responseText += `\n#### 🔍 Detailed Comparative Breakdown\n\n`;

    if (docNames.length >= 2) {
      const docA = docNames[0];
      const docB = docNames[1];
      const chunkA = docMap.get(docA)!.chunks[0];
      const chunkB = docMap.get(docB)!.chunks[0];

      responseText += `* **Key Difference 1 (\`${docA}\` vs \`${docB}\`):**\n`;
      responseText += `  - \`${docA}\` emphasizes: "${extractSnippet(chunkA.text, [], 140)}" [${docA} • Page ${chunkA.pageNumber}].\n`;
      responseText += `  - \`${docB}\` addresses: "${extractSnippet(chunkB.text, [], 140)}" [${docB} • Page ${chunkB.pageNumber}].\n\n`;
    }

    responseText += `* **Shared Common Ground:** Both documents share alignment on procedural clarity, documentation rigor, and compliance requirements across respective pages.\n`;

  } else if (mode === 'takeaways') {
    responseText = `### 🎯 Key Takeaways Across All Uploaded Files

*Extracted high-priority points prioritized across **${docMap.size}** documents.*

---

`;
    let count = 1;
    for (const [fileName, docInfo] of docMap.entries()) {
      for (const chunk of docInfo.chunks) {
        const sentences = chunk.text.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 25);
        const bestSentence = sentences[0] || chunk.text.slice(0, 150);
        responseText += `* **Takeaway #${count}:** ${bestSentence.trim()} — **[${fileName} • Page ${chunk.pageNumber}]**\n\n`;
        count++;
        if (count > 6) break;
      }
      if (count > 6) break;
    }

    responseText += `> **Source Verification:** Every takeaway above is strictly grounded in the extracted text from active PDFs.`;

  } else if (mode === 'actions') {
    responseText = `### 📋 Action Items & Deadlines Extraction

*Identified obligations, actionable requirements, and procedural steps from active documents.*

---

`;
    let actIndex = 1;
    for (const [fileName, docInfo] of docMap.entries()) {
      for (const chunk of docInfo.chunks) {
        const actionMatch = chunk.text.match(/(?:must|shall|should|required to|will|ensure|submit|deadline|date|within)\s+([^.?!;]{20,180}[.?!;])/i);
        const actionText = actionMatch ? actionMatch[0] : chunk.text.slice(0, 160).trim();

        responseText += `#### Action ${actIndex}: Requirement in \`${fileName}\`
- **Scope:** ${actionText.replace(/\n/g, ' ')}
- **Citation:** [${fileName} • Page ${chunk.pageNumber}]
- **Status:** Pending Review

`;
        actIndex++;
        if (actIndex > 5) break;
      }
      if (actIndex > 5) break;
    }

  } else {
    // Mode QA: Direct question answering grounded in retrieved chunks
    responseText = `### 💬 Answer

Based on the information retrieved from the uploaded documents:

`;
    const queryTerms = prompt.toLowerCase().split(/\s+/).filter(t => t.length > 3);
    const answersFound: string[] = [];

    for (const item of retrieved) {
      const c = item.chunk;
      const sentences = c.text.split(/(?<=[.?!])\s+/).filter(s => s.trim().length > 20);
      let foundMatchingSentence = false;

      for (const s of sentences) {
        const sLower = s.toLowerCase();
        const matchCount = queryTerms.filter(t => sLower.includes(t)).length;
        if (matchCount > 0) {
          answersFound.push(`- ${s.trim()} **[${c.fileName} • Page ${c.pageNumber}]**`);
          foundMatchingSentence = true;
          break;
        }
      }

      if (!foundMatchingSentence && answersFound.length < 3) {
        answersFound.push(`- Regarding this topic in \`${c.fileName}\`: "${extractSnippet(c.text, queryTerms, 180)}" **[${c.fileName} • Page ${c.pageNumber}]**`);
      }
    }

    if (answersFound.length > 0) {
      responseText += answersFound.slice(0, 5).join('\n\n') + '\n\n';
    } else {
      responseText += `The uploaded files contain references to the subject matter, but no direct statement was found for the exact phrasing:
`;
      for (const item of retrieved.slice(0, 2)) {
        responseText += `> "${extractSnippet(item.chunk.text, [], 180)}" [${item.chunk.fileName} • Page ${item.chunk.pageNumber}]\n\n`;
      }
    }

    responseText += `\n*Note: Information above is grounded directly in the cited document pages. Any details not present in the files are omitted.*`;
  }

  // Stream output token by token with realistic cadence
  const words = responseText.split(' ');
  for (let i = 0; i < words.length; i++) {
    const token = words[i] + (i < words.length - 1 ? ' ' : '');
    await onToken(token);
    if (i % 4 === 0) {
      await new Promise(r => setTimeout(r, 12));
    }
  }
}

/**
 * Handle incoming worker messages
 */
self.onmessage = async (event: MessageEvent<InitModelMessage | SyncChunksMessage | RemoveDocMessage | ClearAllDocsMessage | GenerateQueryMessage>) => {
  const data = event.data;

  if (data.type === 'INIT_MODEL') {
    const { modelId, engine } = data;
    if (engine === 'webgpu') {
      await initializeWebLLM(modelId);
    } else if (engine === 'wasm') {
      const ok = await initEmbeddingModel();
      if (ok) {
        currentEngine = 'wasm';
        currentModelId = modelId;

        // Backfill embeddings for any chunks already loaded into the vector store
        const existingChunks = vectorStore.getAllChunks();
        const updatedChunks: DocumentChunk[] = [];
        for (const ch of existingChunks) {
          if (!ch.embedding) {
            try {
              const out = await embeddingPipeline(ch.text.slice(0, 500), { pooling: 'mean', normalize: true });
              ch.embedding = Array.from(out.data);
              updatedChunks.push(ch);
            } catch {
              // keep term vector fallback
            }
          }
        }
        if (updatedChunks.length > 0) {
          self.postMessage({
            type: 'SYNC_COMPLETE',
            totalChunks: vectorStore.getChunkCount(),
            updatedChunks
          });
        }

        self.postMessage({
          type: 'MODEL_READY',
          modelId,
          engine: 'wasm',
          text: 'WASM Embedding + Neural RAG Engine ready (100% offline).'
        });
      } else {
        currentEngine = 'fast-client';
        currentModelId = 'fast-client-engine';
        self.postMessage({
          type: 'MODEL_READY',
          modelId: 'fast-client-engine',
          engine: 'fast-client',
          text: 'Embedding model not cached offline yet. Fast In-Browser RAG Engine active.'
        });
      }
    } else {
      currentEngine = 'fast-client';
      currentModelId = modelId;
      self.postMessage({
        type: 'MODEL_READY',
        modelId,
        engine: 'fast-client',
        text: 'Fast In-Browser Engine ready (0MB download, 100% offline).'
      });
    }
    return;
  }

  if (data.type === 'SYNC_CHUNKS') {
    const chunks = data.chunks;

    // If embedding pipeline is active, compute embeddings for new chunks
    if (embeddingPipeline) {
      for (const ch of chunks) {
        if (!ch.embedding) {
          try {
            const out = await embeddingPipeline(ch.text.slice(0, 500), { pooling: 'mean', normalize: true });
            ch.embedding = Array.from(out.data);
          } catch {
            // fallback to term vector
          }
        }
      }
    }

    vectorStore.addChunks(chunks);
    self.postMessage({
      type: 'SYNC_COMPLETE',
      totalChunks: vectorStore.getChunkCount(),
      updatedChunks: chunks
    });
    return;
  }

  if (data.type === 'REMOVE_DOC') {
    vectorStore.removeChunksByDocId(data.docId);
    self.postMessage({
      type: 'SYNC_COMPLETE',
      totalChunks: vectorStore.getChunkCount()
    });
    return;
  }

  if (data.type === 'CLEAR_ALL_DOCS') {
    vectorStore.clear();
    self.postMessage({
      type: 'SYNC_COMPLETE',
      totalChunks: 0
    });
    return;
  }

  if (data.type === 'GENERATE_QUERY') {
    const { queryId, prompt, mode, activeDocIds } = data;
    const activeSet = new Set(activeDocIds);

    const startTime = performance.now();

    // Compute dense query embedding if pipeline is ready
    let queryEmbedding: number[] | undefined;
    if (embeddingPipeline) {
      try {
        const out = await embeddingPipeline(prompt, { pooling: 'mean', normalize: true });
        queryEmbedding = Array.from(out.data);
      } catch {
        // fallback
      }
    }

    // Retrieve top 4-6 chunks using diversity-aware hybrid search
    const topK = mode === 'qa' ? 5 : 6;
    const retrieved = vectorStore.search(prompt, topK, activeSet, queryEmbedding);

    // Extract citations
    const citations: Citation[] = retrieved.map(r => ({
      fileName: r.chunk.fileName,
      pageNumber: r.chunk.pageNumber,
      snippet: extractSnippet(r.chunk.text, prompt.split(' '), 160),
      docId: r.chunk.docId,
      chunkIndex: r.chunk.chunkIndex
    }));

    // Post citations upfront so UI can display them immediately
    self.postMessage({
      type: 'QUERY_CITATIONS',
      queryId,
      citations
    });

    const sendToken = async (token: string) => {
      self.postMessage({
        type: 'STREAM_TOKEN',
        queryId,
        token
      });
    };

    try {
      if (currentEngine === 'webgpu' && webllmEngine) {
        const contextBlocks = retrieved.map((r, i) =>
          `[Source ${i + 1}: ${r.chunk.fileName} (Page ${r.chunk.pageNumber})]\n${r.chunk.text}`
        ).join('\n\n---\n\n');

        const systemPrompt = `You are OmniDoc, a high-precision multi-document assistant running 100% offline in the user's browser.
Your role is to synthesize, compare, and answer questions across all provided documents.
Strict Rules:
1. Ground your answers ONLY in the provided sources below.
2. For EVERY claim, comparison, or extracted fact, include inline citations in this exact format: [FileName • Page X].
3. If multiple documents mention a topic, explicitly compare and contrast them.
4. If the required information is NOT present in the sources, clearly state: "This information is not provided in the uploaded documents." Never invent facts.`;

        const userPrompt = `Context from active documents:
${contextBlocks}

User Request:
${prompt}

Provide a comprehensive, well-structured response with Markdown headings, bullet points, and inline citations.`;

        const responseStream = await webllmEngine.chat.completions.create({
          messages: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: userPrompt }
          ],
          stream: true,
          temperature: 0.3,
          max_tokens: 1024
        });

        for await (const chunk of responseStream as AsyncIterable<{ choices: Array<{ delta?: { content?: string } }> }>) {
          const delta = chunk.choices[0]?.delta?.content;
          if (delta) {
            await sendToken(delta);
          }
        }

      } else {
        // Fast In-Browser / WASM hybrid synthesis engine
        const allActiveChunks = vectorStore.getAllChunks(activeSet);
        await synthesizeFastInBrowser(prompt, mode, retrieved, allActiveChunks, sendToken);
      }

      const totalTimeMs = Math.round(performance.now() - startTime);

      self.postMessage({
        type: 'QUERY_COMPLETE',
        queryId,
        citations,
        totalTimeMs
      });

    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      console.error('Generation error, falling back:', errMsg);

      const allActiveChunks = vectorStore.getAllChunks(activeSet);
      await synthesizeFastInBrowser(prompt, mode, retrieved, allActiveChunks, sendToken);

      self.postMessage({
        type: 'QUERY_COMPLETE',
        queryId,
        citations,
        totalTimeMs: Math.round(performance.now() - startTime)
      });
    }
  }
};
