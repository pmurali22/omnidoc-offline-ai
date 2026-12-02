import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

// 1. Copy pdfjs cmaps & standard_fonts to public/pdfjs/
const pdfjsDir = path.join(root, 'public', 'pdfjs');
fs.mkdirSync(path.join(pdfjsDir, 'cmaps'), { recursive: true });
fs.mkdirSync(path.join(pdfjsDir, 'standard_fonts'), { recursive: true });

fs.cpSync(
  path.join(root, 'node_modules', 'pdfjs-dist', 'cmaps'),
  path.join(pdfjsDir, 'cmaps'),
  { recursive: true }
);

fs.cpSync(
  path.join(root, 'node_modules', 'pdfjs-dist', 'standard_fonts'),
  path.join(pdfjsDir, 'standard_fonts'),
  { recursive: true }
);

// 2. Copy ort-wasm files to public/ort/
const ortDir = path.join(root, 'public', 'ort');
fs.mkdirSync(ortDir, { recursive: true });

const onnxDist = path.join(root, 'node_modules', 'onnxruntime-web', 'dist');
if (fs.existsSync(onnxDist)) {
  const files = fs.readdirSync(onnxDist);
  for (const f of files) {
    if (f.startsWith('ort-wasm')) {
      fs.copyFileSync(path.join(onnxDist, f), path.join(ortDir, f));
      console.log(`Copied ${f} to public/ort/`);
    }
  }
}

console.log('Successfully copied offline PDF.js and ONNX assets to public/');
