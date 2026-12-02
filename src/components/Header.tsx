import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Wifi, WifiOff, Cpu, Zap, Trash2, DownloadCloud, CheckCircle2, AlertTriangle, X, Activity, RefreshCw } from 'lucide-react';
import { EngineType } from '../types';

interface HeaderProps {
  engineType: EngineType;
  modelName: string;
  isModelReady: boolean;
  loadProgress: number;
  totalDocs: number;
  activeDocs: number;
  onClearAll: () => void;
  onOpenModelSetup: () => void;
}

interface PreflightState {
  checking: boolean;
  swActive: boolean;
  swPrecacheCount: number;
  localWasmReady: boolean;
  localPdfAssetsReady: boolean;
  embeddingModelCached: boolean;
  llmModelCached: boolean;
  idbSupported: boolean;
}

const resolvePublicUrl = (subpath: string): string => {
  try {
    return new URL(subpath.replace(/^\/+/, ''), window.location.href).href;
  } catch {
    return subpath;
  }
};

export const Header: React.FC<HeaderProps> = ({
  engineType,
  modelName,
  isModelReady,
  loadProgress,
  totalDocs,
  onClearAll,
  onOpenModelSetup
}) => {
  const [isOnline, setIsOnline] = useState<boolean>(typeof navigator !== 'undefined' ? navigator.onLine : true);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [showDiagnostics, setShowDiagnostics] = useState<boolean>(false);
  const [preflight, setPreflight] = useState<PreflightState>({
    checking: true,
    swActive: false,
    swPrecacheCount: 0,
    localWasmReady: false,
    localPdfAssetsReady: false,
    embeddingModelCached: false,
    llmModelCached: false,
    idbSupported: typeof indexedDB !== 'undefined'
  });

  const runPreflightCheck = useCallback(async () => {
    setPreflight(prev => ({ ...prev, checking: true }));

    let swActive = false;
    let swPrecacheCount = 0;
    let localWasmReady = false;
    let localPdfAssetsReady = false;
    let embeddingModelCached = false;
    let llmModelCached = false;
    const idbSupported = typeof indexedDB !== 'undefined';

    // 1. Check Service Worker activation & Workbox precache
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        swActive = !!(navigator.serviceWorker.controller || reg?.active);
      } catch {
        swActive = !!navigator.serviceWorker.controller;
      }
    }

    // 2. Check Cache Storage for Workbox precache, local WASM, PDF.js assets, Embedding model, and WebLLM
    if (typeof caches !== 'undefined') {
      try {
        const cacheNames = await caches.keys();
        for (const name of cacheNames) {
          const cache = await caches.open(name);
          const keys = await cache.keys();

          if (name.includes('workbox-precache') || name.includes('omnidoc-app-cache')) {
            swPrecacheCount += keys.length;
            if (keys.some(k => k.url.includes('ort-wasm'))) localWasmReady = true;
            if (keys.some(k => k.url.includes('/pdfjs/') || k.url.includes('pdf.worker'))) localPdfAssetsReady = true;
          }

          if (name === 'transformers-cache' || name === 'omnidoc-model-weights-cache') {
            if (keys.some(k => k.url.includes('all-MiniLM-L6-v2'))) {
              embeddingModelCached = true;
            }
          }

          if (name.startsWith('webllm/') && keys.length > 0) {
            if (keys.some(k => k.url.includes('Llama') || k.url.includes('Qwen') || k.url.includes('.wasm') || k.url.includes('ndarray-cache'))) {
              llmModelCached = true;
            }
          }
        }
      } catch {
        // Cache Storage inaccessible
      }
    }

    // 3. Fallback local HEAD probe for /ort/ and /pdfjs/ if not yet inspected in Cache Storage
    if (!localWasmReady && typeof WebAssembly !== 'undefined') {
      try {
        const res = await fetch(resolvePublicUrl('ort/ort-wasm-simd-threaded.wasm'), { method: 'HEAD' });
        localWasmReady = res.ok;
      } catch {
        localWasmReady = false;
      }
    }

    if (!localPdfAssetsReady) {
      try {
        const res = await fetch(resolvePublicUrl('pdfjs/standard_fonts/LiberationSans-Regular.ttf'), { method: 'HEAD' });
        localPdfAssetsReady = res.ok;
      } catch {
        localPdfAssetsReady = false;
      }
    }

    setPreflight({
      checking: false,
      swActive,
      swPrecacheCount,
      localWasmReady,
      localPdfAssetsReady,
      embeddingModelCached,
      llmModelCached,
      idbSupported
    });
  }, []);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);

    runPreflightCheck();

    let onControllerChange: (() => void) | null = null;
    if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
      onControllerChange = () => {
        runPreflightCheck();
      };
      navigator.serviceWorker.addEventListener('controllerchange', onControllerChange);
      navigator.serviceWorker.ready.then(() => runPreflightCheck()).catch(() => {});
    }

    const handleBeforeInstall = (e: any) => {
      e.preventDefault();
      setInstallPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
      if (onControllerChange && 'serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange);
      }
    };
  }, [runPreflightCheck]);

  // Re-run preflight checks whenever model readiness changes or modal opens
  useEffect(() => {
    if (showDiagnostics || isModelReady) {
      runPreflightCheck();
    }
  }, [showDiagnostics, isModelReady, engineType, runPreflightCheck]);

  const handleInstallClick = async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    const { outcome } = await installPrompt.userChoice;
    if (outcome === 'accepted') {
      setInstallPrompt(null);
    }
  };

  const wasmSupported = typeof WebAssembly !== 'undefined';
  const localAssetsVerified = preflight.localWasmReady && preflight.localPdfAssetsReady;
  const anyNeuralModelCached = preflight.embeddingModelCached || preflight.llmModelCached;
  const activeEngineNeedsCaching =
    (engineType === 'wasm' && !preflight.embeddingModelCached) ||
    (engineType === 'webgpu' && !preflight.llmModelCached);
  const fullyOfflineReady =
    isModelReady &&
    loadProgress === 100 &&
    preflight.swActive &&
    localAssetsVerified &&
    !activeEngineNeedsCaching;

  return (
    <>
      <header className="sticky top-0 z-30 bg-slate-900/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          
          {/* App Title & Identity */}
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-indigo-600 via-indigo-500 to-purple-600 flex items-center justify-center shadow-lg shadow-indigo-500/20">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="flex items-center space-x-2">
                <h1 className="text-lg font-bold text-white tracking-tight">OmniDoc AI</h1>
                <span className="px-2 py-0.5 text-[10px] font-semibold bg-indigo-500/10 text-indigo-400 border border-indigo-500/20 rounded-full">
                  PWA v1.0
                </span>
              </div>
              <p className="text-xs text-slate-400 hidden sm:block">100% In-Browser Multi-PDF Intelligence • Zero Server Calls</p>
            </div>
          </div>

          {/* Status Badges & Controls */}
          <div className="flex items-center space-x-2 sm:space-x-3">
            
            {/* Online/Offline Status Badge with Pre-Flight Self-Check Trigger */}
            <button
              onClick={() => setShowDiagnostics(true)}
              className={`flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium border transition-all cursor-pointer ${
                !isOnline
                  ? 'bg-emerald-950/70 text-emerald-300 border-emerald-700/80 hover:bg-emerald-900/70'
                  : !isModelReady || loadProgress < 100
                  ? 'bg-amber-950/60 text-amber-300 border-amber-700/70 hover:bg-amber-900/60'
                  : fullyOfflineReady && anyNeuralModelCached
                  ? 'bg-slate-800/90 text-slate-200 border-slate-700 hover:border-slate-600'
                  : 'bg-amber-950/50 text-amber-200 border-amber-700/60 hover:bg-amber-900/50'
              }`}
              title="Click to run Offline Pre-Flight Self-Check"
            >
              {!isOnline ? (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-emerald-400 animate-pulse" />
                  <span className="hidden md:inline">Offline Mode Active</span>
                  <span className="md:hidden">Offline</span>
                </>
              ) : !isModelReady || loadProgress < 100 ? (
                <>
                  <Activity className="w-3.5 h-3.5 text-amber-400 animate-spin" />
                  <span className="hidden md:inline">Caching Models ({loadProgress}%)</span>
                  <span className="md:hidden">Caching...</span>
                </>
              ) : fullyOfflineReady && anyNeuralModelCached ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="hidden md:inline">Offline Ready • Cached</span>
                  <span className="md:hidden">Offline Ready</span>
                </>
              ) : fullyOfflineReady ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden md:inline">Offline Core Ready • Neural Uncached</span>
                  <span className="md:hidden">Core Ready</span>
                </>
              ) : (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                  <span className="hidden md:inline">Pre-Flight Check Incomplete</span>
                  <span className="md:hidden">Check Offline</span>
                </>
              )}
            </button>

            {/* Engine & Hardware Acceleration Pill */}
            <button
              onClick={onOpenModelSetup}
              className="flex items-center space-x-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-slate-800 hover:bg-slate-750 text-indigo-300 border border-indigo-500/30 hover:border-indigo-500/50 transition-all cursor-pointer"
              title="Click to configure AI Engine & Models"
            >
              {engineType === 'webgpu' ? (
                <Zap className="w-3.5 h-3.5 text-amber-400" />
              ) : (
                <Cpu className="w-3.5 h-3.5 text-indigo-400" />
              )}
              <span className="hidden lg:inline">{modelName}</span>
              <span className="lg:hidden">{engineType === 'webgpu' ? 'WebGPU' : 'Fast AI'}</span>
            </button>

            {/* Install PWA Button if prompt available */}
            {installPrompt && (
              <button
                onClick={handleInstallClick}
                className="flex items-center space-x-1 px-3 py-1 bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white rounded-lg text-xs font-semibold shadow-md transition-all cursor-pointer"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                <span>Install App</span>
              </button>
            )}

            {/* Clear All Docs Button */}
            {totalDocs > 0 && (
              <button
                onClick={onClearAll}
                className="p-1.5 text-slate-400 hover:text-rose-400 hover:bg-slate-800/60 rounded-lg transition-colors cursor-pointer"
                title="Clear all uploaded documents"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}

          </div>
        </div>
      </header>

      {/* Offline Pre-Flight Self-Check Modal */}
      {showDiagnostics && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center space-x-2">
                <Activity className="w-5 h-5 text-indigo-400" />
                <h3 className="text-sm font-bold text-white">Offline Pre-Flight Self-Check</h3>
              </div>
              <div className="flex items-center space-x-1">
                <button
                  onClick={runPreflightCheck}
                  disabled={preflight.checking}
                  className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                  title="Re-run diagnostics"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${preflight.checking ? 'animate-spin' : ''}`} />
                </button>
                <button
                  onClick={() => setShowDiagnostics(false)}
                  className="p-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Checklist items */}
            <div className="space-y-2.5 text-xs">
              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-200">1. Service Worker & Workbox Precache</div>
                  <div className="text-[11px] text-slate-400">
                    {preflight.swPrecacheCount > 0
                      ? `${preflight.swPrecacheCount} app & PDF assets cached`
                      : 'Controls offline navigation & worker assets'}
                  </div>
                </div>
                {preflight.swActive ? (
                  <span className="flex items-center space-x-1 text-emerald-400 text-[11px] font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Active</span>
                  </span>
                ) : (
                  <span className="flex items-center space-x-1 text-amber-400 text-[11px] font-semibold">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Inactive</span>
                  </span>
                )}
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-200">2. Local WASM & PDF.js Assets</div>
                  <div className="text-[11px] text-slate-400">ONNX /ort/ WASM & /pdfjs/ CMaps/fonts</div>
                </div>
                {wasmSupported && localAssetsVerified ? (
                  <span className="flex items-center space-x-1 text-emerald-400 text-[11px] font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Verified</span>
                  </span>
                ) : (
                  <span className="flex items-center space-x-1 text-amber-400 text-[11px] font-semibold">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Incomplete</span>
                  </span>
                )}
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-200">3. Cached Embedding Model</div>
                  <div className="text-[11px] text-slate-400">Xenova/all-MiniLM-L6-v2 (Transformers.js)</div>
                </div>
                {preflight.embeddingModelCached ? (
                  <span className="flex items-center space-x-1 text-emerald-400 text-[11px] font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Cached</span>
                  </span>
                ) : (
                  <span className="flex items-center space-x-1 text-amber-400 text-[11px] font-semibold">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Not Cached</span>
                  </span>
                )}
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-200">4. Cached Generative LLM (WebGPU)</div>
                  <div className="text-[11px] text-slate-400">WebLLM weights in Cache Storage</div>
                </div>
                {preflight.llmModelCached ? (
                  <span className="flex items-center space-x-1 text-emerald-400 text-[11px] font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Cached</span>
                  </span>
                ) : (
                  <span className="flex items-center space-x-1 text-slate-400 text-[11px] font-semibold">
                    <AlertTriangle className="w-4 h-4 text-amber-400" />
                    <span>Not Cached</span>
                  </span>
                )}
              </div>

              <div className="p-2.5 bg-slate-950 rounded-xl border border-slate-800 flex items-center justify-between">
                <div>
                  <div className="font-semibold text-slate-200">5. IndexedDB Document Store</div>
                  <div className="text-[11px] text-slate-400">Persists PDFs, chunks & embeddings</div>
                </div>
                {preflight.idbSupported ? (
                  <span className="flex items-center space-x-1 text-emerald-400 text-[11px] font-semibold">
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Persistent</span>
                  </span>
                ) : (
                  <span className="flex items-center space-x-1 text-amber-400 text-[11px] font-semibold">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Session Only</span>
                  </span>
                )}
              </div>
            </div>

            {/* Diagnostic advice */}
            <div className={`p-3 rounded-xl border text-xs leading-relaxed ${
              !isModelReady || loadProgress < 100 || !preflight.swActive || !localAssetsVerified
                ? 'bg-amber-950/40 border-amber-500/40 text-amber-300'
                : !anyNeuralModelCached
                ? 'bg-amber-950/30 border-amber-500/30 text-amber-200'
                : !isOnline
                ? 'bg-emerald-950/40 border-emerald-500/40 text-emerald-300'
                : 'bg-indigo-950/40 border-indigo-500/40 text-indigo-300'
            }`}>
              {!isModelReady || loadProgress < 100 ? (
                <span>⚠️ <strong>Downloading ({loadProgress}%):</strong> Initial model weights are still caching. Keep your connection active until caching reaches 100% before going offline.</span>
              ) : !preflight.swActive || !localAssetsVerified ? (
                <span>⚠️ <strong>Warning:</strong> Service Worker or local WASM/PDF.js assets are not fully active yet. Reload once while online so Workbox finishes precaching all offline files.</span>
              ) : !anyNeuralModelCached ? (
                <span>⚠️ <strong>Initial Neural Model Caching Not Completed:</strong> Core PDF parsing and Fast In-Browser RAG work 100% offline right now, but neither the WASM Embedding model nor a WebGPU LLM has been cached yet. Open <strong>Engines &amp; Weights</strong> while online to pre-cache neural models.</span>
              ) : !isOnline ? (
                <span>✅ <strong>Offline Mode Active:</strong> You are disconnected from the internet. All PDF parsing, vector search, and cached AI models are executing 100% locally.</span>
              ) : (
                <span>✅ <strong>100% Offline Ready:</strong> Service Worker, local WASM/PDF.js runtimes, and cached neural model weights are verified. You can disconnect from the network anytime.</span>
              )}
            </div>

            <div className="flex justify-between items-center pt-1">
              {!anyNeuralModelCached && (
                <button
                  onClick={() => {
                    setShowDiagnostics(false);
                    onOpenModelSetup();
                  }}
                  className="px-3 py-1.5 bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg text-xs font-semibold cursor-pointer"
                >
                  Open Engines &amp; Weights
                </button>
              )}
              <button
                onClick={() => setShowDiagnostics(false)}
                className="ml-auto px-4 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
