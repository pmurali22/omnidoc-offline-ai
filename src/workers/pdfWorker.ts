import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { chunkPageText } from '../utils/chunking';
import { DocumentChunk } from '../types';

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

// Normalize workerSrc when Vite emits a root-relative './assets/...' path inside an '/assets/' worker
const resolveWorkerSrc = (rawUrl: string): string => {
  if (rawUrl.startsWith('./') && typeof self !== 'undefined' && self.location?.href.includes('/assets/')) {
    return resolveAssetPath(rawUrl.slice(2));
  }
  return rawUrl;
};

// Set workerSrc explicitly using Vite's ?url bundle asset
pdfjsLib.GlobalWorkerOptions.workerSrc = resolveWorkerSrc(pdfWorkerUrl);

export interface ParsePdfRequest {
  type: 'PARSE_PDF';
  docId: string;
  fileName: string;
  fileSize: number;
  arrayBuffer: ArrayBuffer;
}

export interface ParseProgressMessage {
  type: 'PARSE_PROGRESS';
  docId: string;
  fileName: string;
  currentPage: number;
  totalPages: number;
  percent: number;
}

export interface ParseCompleteMessage {
  type: 'PARSE_COMPLETE';
  docId: string;
  fileName: string;
  fileSize: number;
  pageCount: number;
  chunks: DocumentChunk[];
}

export interface ParseErrorMessage {
  type: 'PARSE_ERROR';
  docId: string;
  fileName: string;
  error: string;
}

self.onmessage = async (event: MessageEvent<ParsePdfRequest>) => {
  const { type, docId, fileName, fileSize, arrayBuffer } = event.data;

  if (type !== 'PARSE_PDF') return;

  let pdfDoc: pdfjsLib.PDFDocumentProxy | null = null;
  let loadingTask: pdfjsLib.PDFDocumentLoadingTask | null = null;

  try {
    const cMapUrl = resolveAssetPath('pdfjs/cmaps/');
    const standardFontDataUrl = resolveAssetPath('pdfjs/standard_fonts/');

    // useWorkerFetch: true & disableFontFace: true are essential inside a Web Worker
    // because pdf.mjs's DOM factories access `document.baseURI` and `document.fonts`
    loadingTask = pdfjsLib.getDocument({
      data: new Uint8Array(arrayBuffer),
      useWorkerFetch: true,
      disableFontFace: true,
      isEvalSupported: false,
      useSystemFonts: true,
      cMapUrl,
      cMapPacked: true,
      standardFontDataUrl
    });

    pdfDoc = await loadingTask.promise;
    const totalPages = pdfDoc.numPages;

    if (totalPages === 0) {
      throw new Error('PDF document has 0 pages or contains no renderable content.');
    }

    const allChunks: DocumentChunk[] = [];
    let chunkCounter = 0;
    let totalExtractedWords = 0;

    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      const page = await pdfDoc.getPage(pageNum);
      const textContent = await page.getTextContent();

      // Extract text items with proper spacing
      let lastY: number | null = null;
      let pageText = '';

      for (const item of textContent.items) {
        if ('str' in item) {
          const textItem = item as { str: string; transform: number[] };
          const currentY = textItem.transform[5];

          if (lastY !== null && Math.abs(currentY - lastY) > 8) {
            pageText += '\n'; // newline for vertical shift
          } else if (pageText.length > 0 && !pageText.endsWith(' ') && !pageText.endsWith('\n')) {
            pageText += ' ';
          }

          pageText += textItem.str;
          lastY = currentY;
        }
      }

      // Chunk the page text with word overlap
      const pageChunks = chunkPageText(
        pageText,
        pageNum,
        docId,
        fileName,
        chunkCounter,
        380, // target words
        50   // overlap words
      );

      for (const ch of pageChunks) {
        totalExtractedWords += ch.wordCount;
      }

      chunkCounter += pageChunks.length;
      allChunks.push(...pageChunks);

      // Report progress
      const progressMsg: ParseProgressMessage = {
        type: 'PARSE_PROGRESS',
        docId,
        fileName,
        currentPage: pageNum,
        totalPages,
        percent: Math.round((pageNum / totalPages) * 100)
      };
      self.postMessage(progressMsg);
    }

    // Scanned / empty PDF check
    if (allChunks.length === 0 || totalExtractedWords === 0) {
      throw new Error(
        `No extractable text found in "${fileName}". The document appears to be scanned or image-only without an OCR text layer.`
      );
    }

    const completeMsg: ParseCompleteMessage = {
      type: 'PARSE_COMPLETE',
      docId,
      fileName,
      fileSize,
      pageCount: totalPages,
      chunks: allChunks
    };
    self.postMessage(completeMsg);

  } catch (err: unknown) {
    let errMsg = 'Failed to parse PDF document';

    if (err && typeof err === 'object') {
      const errObj = err as { name?: string; message?: string };
      if (errObj.name === 'PasswordException') {
        errMsg = `"${fileName}" is password-protected or encrypted. Please decrypt or unlock the document before uploading.`;
      } else if (errObj.name === 'InvalidPDFException') {
        errMsg = `"${fileName}" is corrupted or is not a valid PDF file.`;
      } else if (errObj.message) {
        errMsg = errObj.message;
      }
    } else if (typeof err === 'string') {
      errMsg = err;
    }

    const errorMsg: ParseErrorMessage = {
      type: 'PARSE_ERROR',
      docId,
      fileName,
      error: errMsg
    };
    self.postMessage(errorMsg);
  } finally {
    if (pdfDoc) {
      try {
        await pdfDoc.destroy();
      } catch {
        // ignore cleanup error
      }
    } else if (loadingTask) {
      try {
        await loadingTask.destroy();
      } catch {
        // ignore cleanup error
      }
    }
  }
};
