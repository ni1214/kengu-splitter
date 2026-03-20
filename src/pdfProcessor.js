'use strict';

const path = require('path');
const fs   = require('fs');

// ------------------------------------------------------------------
// pdfjs-dist Node.js setup
// ------------------------------------------------------------------
let _pdfjsLib = null;
function getPdfjs() {
  if (!_pdfjsLib) {
    _pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
    // Disable worker thread in Node.js environment
    _pdfjsLib.GlobalWorkerOptions.workerSrc = '';
  }
  return _pdfjsLib;
}

function getCMapUrl() {
  // Support both development (node_modules relative) and packaged (asarUnpack) paths
  const candidates = [
    path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'cmaps'),
    path.join(process.resourcesPath || '', 'app.asar.unpacked', 'node_modules', 'pdfjs-dist', 'cmaps'),
    path.join(__dirname, '..', '..', 'node_modules', 'pdfjs-dist', 'cmaps'),
  ];
  for (const p of candidates) {
    if (fs.existsSync(p)) return p + path.sep;
  }
  return null;
}

// ------------------------------------------------------------------
// Canvas factory for pdfjs-dist  (@napi-rs/canvas — no native build needed)
// ------------------------------------------------------------------
class NodeCanvasFactory {
  create(width, height) {
    const { createCanvas } = require('@napi-rs/canvas');
    const canvas = createCanvas(width, height);
    return { canvas, context: canvas.getContext('2d') };
  }
  reset(cc, width, height) {
    cc.canvas.width  = width;
    cc.canvas.height = height;
  }
  destroy(cc) {
    cc.canvas.width  = 0;
    cc.canvas.height = 0;
    cc.canvas  = null;
    cc.context = null;
  }
}

// ------------------------------------------------------------------
// Load PDF document helper
// ------------------------------------------------------------------
async function loadDoc(filePath) {
  const pdfjs = getPdfjs();
  const data = new Uint8Array(fs.readFileSync(filePath));
  const opts = {
    data,
    useWorkerFetch:   false,
    isEvalSupported:  false,
  };
  const cMapUrl = getCMapUrl();
  if (cMapUrl) {
    opts.cMapUrl    = cMapUrl;
    opts.cMapPacked = true;
  }
  return pdfjs.getDocument(opts).promise;
}

// ------------------------------------------------------------------
// Public API
// ------------------------------------------------------------------

async function getPdfPageCount(filePath) {
  const doc = await loadDoc(filePath);
  const n = doc.numPages;
  await doc.destroy();
  return n;
}

/**
 * Render a single page and return { base64, mimeType }.
 * @param {string} filePath
 * @param {number} pageIndex  0-based
 * @param {number} dpi
 * @param {{cropRight:number, cropBottom:number}|null} crop
 *   cropRight / cropBottom: fraction to keep (e.g. 0.4 / 0.28 → right 40%, bottom 28%)
 */
async function renderPage(filePath, pageIndex, dpi, crop) {
  const doc = await loadDoc(filePath);
  try {
    const page     = await doc.getPage(pageIndex + 1);  // pdfjs is 1-indexed
    const scale    = dpi / 72;
    const viewport = page.getViewport({ scale });
    const W = Math.ceil(viewport.width);
    const H = Math.ceil(viewport.height);

    const factory = new NodeCanvasFactory();
    const cc      = factory.create(W, H);

    await page.render({
      canvasContext: cc.context,
      viewport,
      canvasFactory: factory,
    }).promise;

    let outCanvas = cc.canvas;

    if (crop) {
      const { createCanvas } = require('@napi-rs/canvas');
      const cropX = Math.floor(W * (1 - crop.cropRight));
      const cropY = Math.floor(H * (1 - crop.cropBottom));
      const cropW = W - cropX;
      const cropH = H - cropY;

      const cCanvas = createCanvas(cropW, cropH);
      cCanvas.getContext('2d').drawImage(cc.canvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);
      outCanvas = cCanvas;
    }

    // @napi-rs/canvas uses async encode()
    const buffer = await outCanvas.encode('jpeg', 88);
    factory.destroy(cc);
    page.cleanup();

    return { base64: buffer.toString('base64'), mimeType: 'image/jpeg' };
  } finally {
    await doc.destroy();
  }
}

/** Crop: right 40%, bottom 28% — for the 図番欄 area */
function renderPageCropped(filePath, pageIndex, dpi) {
  return renderPage(filePath, pageIndex, dpi, { cropRight: 0.40, cropBottom: 0.28 });
}

/** Full page at given DPI */
function renderPageFull(filePath, pageIndex, dpi) {
  return renderPage(filePath, pageIndex, dpi, null);
}

/** Merge selected pages of sourcePdf into a new PDF at outputPath */
async function splitAndSavePdf(sourcePath, pageIndices, outputPath) {
  const { PDFDocument } = require('pdf-lib');
  const src    = await PDFDocument.load(fs.readFileSync(sourcePath));
  const out    = await PDFDocument.create();
  const copied = await out.copyPages(src, pageIndices);
  for (const p of copied) out.addPage(p);
  fs.writeFileSync(outputPath, await out.save());
}

/** Remove characters illegal in Windows file names */
function sanitizeFilename(name) {
  return (name || 'unknown').replace(/[\\/:*?"<>|]/g, '_').trim() || 'unknown';
}

module.exports = {
  getPdfPageCount,
  renderPageCropped,
  renderPageFull,
  splitAndSavePdf,
  sanitizeFilename,
};
