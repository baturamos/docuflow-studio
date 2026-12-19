import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const pdfjsRoot = path.join(projectRoot, 'node_modules', 'pdfjs-dist');
const targetRoot = path.join(projectRoot, 'public', 'pdfjs');

function copyDir(src, dest) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(srcPath, destPath);
    } else {
      fs.copyFileSync(srcPath, destPath);
    }
  }
}

if (!fs.existsSync(pdfjsRoot)) {
  console.log('[copy-pdf-assets] pdfjs-dist not installed yet, skipping.');
  process.exit(0);
}

fs.mkdirSync(targetRoot, { recursive: true });

copyDir(path.join(pdfjsRoot, 'cmaps'), path.join(targetRoot, 'cmaps'));
copyDir(path.join(pdfjsRoot, 'standard_fonts'), path.join(targetRoot, 'standard_fonts'));

const workerSrc = path.join(pdfjsRoot, 'build', 'pdf.worker.min.mjs');
if (fs.existsSync(workerSrc)) {
  fs.copyFileSync(workerSrc, path.join(targetRoot, 'pdf.worker.min.mjs'));
}

console.log('[copy-pdf-assets] Copied PDF.js cmaps, standard_fonts, and worker to public/pdfjs/');
