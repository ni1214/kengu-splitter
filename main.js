'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const fs   = require('fs');

// -------------------------------------------------------------------
// electron-store (v7 - CommonJS compatible)
// -------------------------------------------------------------------
const Store = require('electron-store');
const store = new Store({ name: 'config', encryptionKey: 'kengu-splitter-v1' });

// -------------------------------------------------------------------
// Window
// -------------------------------------------------------------------
let mainWindow;

function createWindow() {
  mainWindow = new BrowserWindow({
    width:    860,
    height:   980,
    minWidth: 720,
    minHeight: 600,
    webPreferences: {
      preload:          path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration:  false,
    },
    backgroundColor: '#f5f4f0',
    icon: path.join(__dirname, 'renderer', 'icon.png'),
    show: false,
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  mainWindow.once('ready-to-show', () => mainWindow.show());
  // mainWindow.webContents.openDevTools();
}

app.whenReady().then(createWindow);
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });

// -------------------------------------------------------------------
// IPC – Store
// -------------------------------------------------------------------
ipcMain.handle('get-store-value', (_, key)          => store.get(key));
ipcMain.handle('set-store-value', (_, { key, value }) => store.set(key, value));

// -------------------------------------------------------------------
// IPC – Dialogs
// -------------------------------------------------------------------
ipcMain.handle('select-pdf-file', async () => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: 'PDFファイルを選択',
    filters: [{ name: 'PDF Files', extensions: ['pdf'] }],
    properties: ['openFile'],
  });
  if (r.canceled || !r.filePaths[0]) return null;

  const filePath = r.filePaths[0];
  const { getPdfPageCount } = require('./src/pdfProcessor');
  const pageCount = await getPdfPageCount(filePath);
  return {
    filePath,
    fileName: path.basename(filePath),
    fileSize: Math.round(fs.statSync(filePath).size / 1024),
    pageCount,
  };
});

ipcMain.handle('get-pdf-info', async (_, filePath) => {
  const { getPdfPageCount } = require('./src/pdfProcessor');
  return {
    pageCount: await getPdfPageCount(filePath),
    fileSize:  Math.round(fs.statSync(filePath).size / 1024),
  };
});

ipcMain.handle('select-output-folder', async (_, defaultPath) => {
  const r = await dialog.showOpenDialog(mainWindow, {
    title: '出力先フォルダを選択',
    defaultPath: defaultPath || app.getPath('documents'),
    properties: ['openDirectory', 'createDirectory'],
  });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('check-progress-file', async (_, { outputFolder, fileName }) => {
  const pf = path.join(outputFolder, '_kengu_progress.json');
  if (!fs.existsSync(pf)) return null;
  try {
    const saved = JSON.parse(fs.readFileSync(pf, 'utf8'));
    return saved.sourceFile === fileName ? saved : null;
  } catch { return null; }
});

// -------------------------------------------------------------------
// IPC – Shell
// -------------------------------------------------------------------
ipcMain.handle('open-folder', (_, p) => shell.openPath(p));
ipcMain.handle('open-file',   (_, p) => shell.openPath(p));

// -------------------------------------------------------------------
// Processing state
// -------------------------------------------------------------------
let processingAborted   = false;
let currentClassifier   = null;

ipcMain.handle('abort-processing', () => {
  processingAborted = true;
  if (currentClassifier) currentClassifier.abort();
});

// -------------------------------------------------------------------
// IPC – Main processing
// -------------------------------------------------------------------
ipcMain.handle('start-processing', async (_, params) => {
  const {
    filePath, outputFolder,
    model, geminiApiKey, anthropicApiKey,
    dpi, resumeFromProgress,
  } = params;

  processingAborted = false;

  const {
    renderPageCropped, renderPageFull,
    getPdfPageCount, splitAndSavePdf, sanitizeFilename,
  } = require('./src/pdfProcessor');
  const { AIClassifier } = require('./src/aiClassifier');

  const apiKey = model.startsWith('claude') ? anthropicApiKey : geminiApiKey;
  const classifier = new AIClassifier(model, apiKey);
  currentClassifier = classifier;

  const progressFile = path.join(outputFolder, '_kengu_progress.json');

  const send = (data) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('processing-progress', data);
    }
  };

  try {
    if (!fs.existsSync(outputFolder)) fs.mkdirSync(outputFolder, { recursive: true });

    const pageCount = await getPdfPageCount(filePath);
    const results   = new Array(pageCount).fill(null);

    // --- Resume from saved progress ---
    if (resumeFromProgress && fs.existsSync(progressFile)) {
      try {
        const saved = JSON.parse(fs.readFileSync(progressFile, 'utf8'));
        if (saved.sourceFile === path.basename(filePath) && saved.pageCount === pageCount) {
          for (const r of (saved.results || [])) {
            if (r && typeof r.pageIndex === 'number') results[r.pageIndex] = r;
          }
        }
      } catch (e) { console.warn('進捗ファイルの読み込み失敗:', e.message); }
    }

    const saveProgress = () => {
      fs.writeFileSync(progressFile, JSON.stringify({
        sourceFile: path.basename(filePath),
        pageCount,
        results: results.filter(Boolean),
        savedAt: new Date().toISOString(),
      }));
    };

    // --- Per-page loop ---
    for (let i = 0; i < pageCount; i++) {
      if (processingAborted) { send({ type: 'aborted' }); return; }

      if (results[i] !== null) {
        send({ type: 'page-complete', pageIndex: i, pageCount, result: results[i], skipped: true });
        continue;
      }

      send({ type: 'page-start', pageIndex: i, pageCount });

      try {
        // Step 1: cropped image (right 40%, bottom 28%)
        const cropped = await renderPageCropped(filePath, i, dpi);
        let result = await classifier.classify(
          cropped.base64, cropped.mimeType,
          (sec) => send({ type: 'countdown', seconds: sec }),
        );

        // Step 2: full page retry when unknown
        if (result.category === 'unknown') {
          if (processingAborted) { send({ type: 'aborted' }); return; }
          send({ type: 'retry', pageIndex: i });
          const full = await renderPageFull(filePath, i, 150);
          result = await classifier.classify(
            full.base64, full.mimeType,
            (sec) => send({ type: 'countdown', seconds: sec }),
          );
        }

        results[i] = { pageIndex: i, ...result };
        saveProgress();

        send({ type: 'page-complete', pageIndex: i, pageCount, result: results[i] });

      } catch (err) {
        if (processingAborted || err.message === 'ABORTED') {
          send({ type: 'aborted' }); return;
        }
        if (err.message === 'QUOTA_EXCEEDED') {
          send({ type: 'error', message: '本日のクォータ上限に達しました。明日また試してください。', fatal: true });
          return;
        }
        console.error(`p.${i + 1} エラー:`, err);
        results[i] = { pageIndex: i, category: 'unknown', label: null, type: null, error: err.message };
        saveProgress();
        send({ type: 'page-complete', pageIndex: i, pageCount, result: results[i], error: err.message });
      }
    }

    if (processingAborted) { send({ type: 'aborted' }); return; }

    // --- Generate output files ---
    send({ type: 'saving' });
    const outputFiles = await generateOutputFiles(filePath, results, outputFolder, splitAndSavePdf, sanitizeFilename);

    try { fs.unlinkSync(progressFile); } catch {}

    send({ type: 'complete', results, outputFiles, outputFolder });

  } catch (err) {
    console.error('処理エラー:', err);
    send({ type: 'error', message: err.message, fatal: true });
  }
});

// -------------------------------------------------------------------
// Generate PDFs + ZIP
// -------------------------------------------------------------------
async function generateOutputFiles(filePath, results, outputFolder, splitAndSavePdf, sanitizeFilename) {
  const JSZip  = require('jszip');
  const zip    = new JSZip();
  const output = [];

  const covers  = {};   // label → [pageIndex]
  const symbols = {};   // label → { pages, types }
  const unknowns = [];

  for (const r of results) {
    if (!r) continue;
    if (r.category === 'cover') {
      const lbl = r.label || '表紙';
      (covers[lbl] = covers[lbl] || []).push(r.pageIndex);
    } else if (r.category === 'symbol') {
      const lbl = r.label || '不明符号';
      if (!symbols[lbl]) symbols[lbl] = { pages: [], types: [] };
      symbols[lbl].pages.push(r.pageIndex);
      if (r.type) symbols[lbl].types.push(r.type);
    } else {
      unknowns.push(r.pageIndex);
    }
  }

  const save = async (filename, pages, type, label, extraTypes) => {
    const p = path.join(outputFolder, filename);
    await splitAndSavePdf(filePath, pages, p);
    zip.file(filename, require('fs').readFileSync(p));
    output.push({ type, label, filename, outPath: p, pages, types: extraTypes || [] });
  };

  for (const [lbl, pages] of Object.entries(covers)) {
    await save(`00_${sanitizeFilename(lbl)}.pdf`, pages, 'cover', lbl);
  }
  for (const [lbl, { pages, types }] of Object.entries(symbols)) {
    await save(`${sanitizeFilename(lbl)}.pdf`, pages, 'symbol', lbl, types);
  }
  if (unknowns.length > 0) {
    await save('99_不明.pdf', unknowns, 'unknown', '不明');
  }

  const zipName = '建具符号別_分割.zip';
  const zipPath = path.join(outputFolder, zipName);
  require('fs').writeFileSync(zipPath, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
  output.push({ type: 'zip', label: 'ZIP', filename: zipName, outPath: zipPath, pages: [] });

  return output;
}
