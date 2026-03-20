'use strict';

// ─── State ─────────────────────────────────────────────────────────────────
const state = {
  filePath:    null,
  fileName:    null,
  pageCount:   0,
  outputFolder: null,
  resumeData:  null,
  useResume:   false,
  processing:  false,
  results:     [],
  outputFiles: [],
  counts: { cover: 0, symbol: 0, unknown: 0 },
};

const $ = id => document.getElementById(id);

// ─── DOM refs ───────────────────────────────────────────────────────────────
const dropzone         = $('dropzone');
const fileInput        = $('fileInput');
const fileBar          = $('fileBar');
const fileBarName      = $('fileBarName');
const fileBarMeta      = $('fileBarMeta');
const fileBarRemove    = $('fileBarRemove');
const resumeBar        = $('resumeBar');
const resumeCount      = $('resumeCount');
const resumeTotal      = $('resumeTotal');
const btnResume        = $('btnResume');
const btnRestart       = $('btnRestart');

const modelSelect      = $('modelSelect');
const dpiRange         = $('dpiRange');
const dpiLabel         = $('dpiLabel');
const geminiKeyGroup   = $('geminiKeyGroup');
const claudeKeyGroup   = $('claudeKeyGroup');
const geminiApiKey     = $('geminiApiKey');
const anthropicApiKey  = $('anthropicApiKey');
const toggleGeminiKey  = $('toggleGeminiKey');
const toggleClaudeKey  = $('toggleClaudeKey');
const outputFolder     = $('outputFolder');
const outputFolderDisp = $('outputFolderDisplay');
const btnBrowseFolder  = $('btnBrowseFolder');

const btnRun           = $('btnRun');
const btnAbort         = $('btnAbort');
const statusBadge      = $('statusBadge');
const statusBadgeText  = $('statusBadgeText');

const estimateSection  = $('estimateSection');
const estimateText     = $('estimateText');
const progressPanel    = $('progressPanel');
const progressLabel    = $('progressLabel');
const progressFill     = $('progressFill');
const progressPct      = $('progressPct');
const progressDetail   = $('progressDetail');
const countdownBar     = $('countdownBar');
const chipsGrid        = $('chipsGrid');
const progressNotice   = $('progressNotice');

const viewDashboard    = $('viewDashboard');
const viewResult       = $('viewResult');
const navMain          = $('navMain');
const navResult        = $('navResult');

const resultSummary    = $('resultSummary');
const resultList       = $('resultList');
const btnZip           = $('btnZip');
const btnBackToDash    = $('btnBackToDash');

const badgeCover       = $('badgeCover');
const badgeSymbol      = $('badgeSymbol');
const badgeUnknown     = $('badgeUnknown');
const countCover       = $('countCover');
const countSymbol      = $('countSymbol');
const countUnknown     = $('countUnknown');

// ─── View switch ────────────────────────────────────────────────────────────
function showView(view) {
  viewDashboard.classList.toggle('hidden-view', view !== 'dashboard');
  viewResult.classList.toggle('hidden-view',    view !== 'result');
  navMain.classList.toggle('bg-white',      view === 'dashboard');
  navMain.classList.toggle('shadow-sm',     view === 'dashboard');
  navMain.classList.toggle('text-on-surface/60', view !== 'dashboard');
  navResult.classList.toggle('bg-white',    view === 'result');
  navResult.classList.toggle('shadow-sm',   view === 'result');
}

navMain.addEventListener('click',   () => showView('dashboard'));
navResult.addEventListener('click', () => showView('result'));
btnBackToDash.addEventListener('click', () => showView('dashboard'));

// ─── Estimate ───────────────────────────────────────────────────────────────
const INTERVALS = {
  'gemini-2.5-flash-lite':    8,
  'gemini-2.5-flash':         16,
  'gemini-2.5-pro':           16,
  'claude-sonnet-4-20250514': 2,
};

function updateEstimate() {
  if (!state.pageCount) {
    estimateSection.classList.add('hidden');
    return;
  }
  const sec = (INTERVALS[modelSelect.value] || 8) * state.pageCount;
  const fmt = sec < 60 ? `約 ${sec} 秒` : `約 ${Math.ceil(sec / 60)} 分`;
  estimateText.textContent = `Gemini 無料枠のため ${state.pageCount} ページは ${fmt} かかります`;
  estimateSection.classList.remove('hidden');
}

// ─── Validation ─────────────────────────────────────────────────────────────
function validate() {
  const isClaude = modelSelect.value.startsWith('claude');
  const hasKey   = isClaude
    ? anthropicApiKey.value.trim().length > 0
    : geminiApiKey.value.trim().length > 0;
  btnRun.disabled = !(state.filePath && hasKey);
}

// ─── Settings persistence ───────────────────────────────────────────────────
async function loadSettings() {
  const [model, dpi, gemKey, antKey, folder] = await Promise.all([
    window.kengu.getStoreValue('model'),
    window.kengu.getStoreValue('dpi'),
    window.kengu.getStoreValue('geminiApiKey'),
    window.kengu.getStoreValue('anthropicApiKey'),
    window.kengu.getStoreValue('outputFolder'),
  ]);
  if (model)  modelSelect.value  = model;
  if (dpi)    { dpiRange.value = dpi; dpiLabel.textContent = `${dpi} DPI`; }
  if (gemKey) geminiApiKey.value  = gemKey;
  if (antKey) anthropicApiKey.value = antKey;
  if (folder) { state.outputFolder = folder; outputFolder.value = folder; outputFolderDisp.textContent = folder; }
  updateModelUI();
  validate();
}

function saveSettings() {
  window.kengu.setStoreValue('model',           modelSelect.value);
  window.kengu.setStoreValue('dpi',             dpiRange.value);
  window.kengu.setStoreValue('geminiApiKey',    geminiApiKey.value.trim());
  window.kengu.setStoreValue('anthropicApiKey', anthropicApiKey.value.trim());
  if (state.outputFolder) window.kengu.setStoreValue('outputFolder', state.outputFolder);
}

// ─── Model UI ───────────────────────────────────────────────────────────────
function updateModelUI() {
  const isClaude = modelSelect.value.startsWith('claude');
  geminiKeyGroup.classList.toggle('hidden', isClaude);
  claudeKeyGroup.classList.toggle('hidden', !isClaude);
  updateEstimate();
  validate();
}

// ─── DPI slider ─────────────────────────────────────────────────────────────
dpiRange.addEventListener('input', () => {
  dpiLabel.textContent = `${dpiRange.value} DPI`;
});

// ─── File handling ───────────────────────────────────────────────────────────
async function setFile(filePath) {
  try {
    const info = await window.kengu.getPdfInfo(filePath);
    state.filePath  = filePath;
    state.fileName  = filePath.split(/[\\/]/).pop();
    state.pageCount = info.pageCount;

    fileBarName.textContent = state.fileName;
    fileBarMeta.textContent = `${info.pageCount} ページ・${info.fileSize.toLocaleString()} KB`;
    fileBar.classList.remove('hidden');
    dropzone.style.display = 'none';

    if (!state.outputFolder) {
      const dir = filePath.substring(0, Math.max(filePath.lastIndexOf('/'), filePath.lastIndexOf('\\')));
      state.outputFolder = dir;
      outputFolder.value = dir;
      outputFolderDisp.textContent = dir;
    }

    updateEstimate();
    await checkResume();
    validate();
  } catch (e) {
    showNotice(progressNotice, 'error', `PDF の読み込みに失敗しました: ${e.message}`);
  }
}

function clearFile() {
  state.filePath   = null;
  state.fileName   = null;
  state.pageCount  = 0;
  state.resumeData = null;
  state.useResume  = false;
  fileBar.classList.add('hidden');
  resumeBar.classList.add('hidden');
  dropzone.style.display = '';
  estimateSection.classList.add('hidden');
  validate();
}

async function checkResume() {
  if (!state.filePath || !state.outputFolder) return;
  const saved = await window.kengu.checkProgressFile({ outputFolder: state.outputFolder, fileName: state.fileName });
  if (!saved || !saved.results || saved.results.length === 0) { resumeBar.classList.add('hidden'); return; }
  state.resumeData    = saved;
  state.useResume     = true;
  resumeCount.textContent = saved.results.length;
  resumeTotal.textContent = saved.pageCount;
  resumeBar.classList.remove('hidden');
}

// ─── Drag & Drop ────────────────────────────────────────────────────────────
dropzone.addEventListener('dragover',  e => { e.preventDefault(); dropzone.classList.add('border-primary/60'); });
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('border-primary/60'));
dropzone.addEventListener('drop', async e => {
  e.preventDefault();
  dropzone.classList.remove('border-primary/60');
  const f = e.dataTransfer.files[0];
  if (f && f.name.toLowerCase().endsWith('.pdf')) await setFile(f.path);
});
dropzone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', async () => {
  const f = fileInput.files[0];
  if (f) await setFile(f.path);
  fileInput.value = '';
});
fileBarRemove.addEventListener('click', clearFile);

// ─── Output folder ──────────────────────────────────────────────────────────
btnBrowseFolder.addEventListener('click', async () => {
  const folder = await window.kengu.selectOutputFolder(state.outputFolder);
  if (!folder) return;
  state.outputFolder = folder;
  outputFolder.value = folder;
  outputFolderDisp.textContent = folder;
  window.kengu.setStoreValue('outputFolder', folder);
  await checkResume();
});

// ─── Model / key events ─────────────────────────────────────────────────────
modelSelect.addEventListener('change', updateModelUI);
geminiApiKey.addEventListener('input', validate);
anthropicApiKey.addEventListener('input', validate);

function makeToggle(input, btn) {
  btn.addEventListener('click', () => {
    const show = input.type === 'password';
    input.type  = show ? 'text' : 'password';
    btn.querySelector('.material-symbols-outlined').textContent = show ? 'visibility_off' : 'visibility';
  });
}
makeToggle(geminiApiKey,    toggleGeminiKey);
makeToggle(anthropicApiKey, toggleClaudeKey);

// ─── Resume buttons ─────────────────────────────────────────────────────────
btnResume.addEventListener('click',  () => { state.useResume = true;  resumeBar.classList.add('hidden'); });
btnRestart.addEventListener('click', () => { state.useResume = false; state.resumeData = null; resumeBar.classList.add('hidden'); });

// ─── Page chips ──────────────────────────────────────────────────────────────
function buildChips(n) {
  chipsGrid.innerHTML = '';
  for (let i = 0; i < n; i++) {
    const chip = document.createElement('span');
    chip.id        = `chip-${i}`;
    chip.className = 'chip-loading text-xs font-bold px-2 py-0.5 rounded-full';
    chip.textContent = `p.${i + 1}`;
    chipsGrid.appendChild(chip);
  }
}

function updateChip(idx, result, isRetry) {
  const chip = $(`chip-${idx}`);
  if (!chip) return;
  if (isRetry) { chip.className = 'chip-retry text-xs font-bold px-2 py-0.5 rounded-full'; return; }
  if (!result) return;
  const cls = { cover: 'chip-cover', symbol: 'chip-symbol', unknown: 'chip-unknown' }[result.category] || 'chip-unknown';
  chip.className = `${cls} text-xs font-bold px-2 py-0.5 rounded-full`;
  if (result.category === 'symbol') chip.textContent = `p.${idx + 1} ${result.label || ''}`;
  chip.title = result.label || result.category;
}

function preloadChips(saved) {
  for (const r of saved) { if (r && r.pageIndex != null) updateChip(r.pageIndex, r, false); }
}

// ─── Notice ──────────────────────────────────────────────────────────────────
function showNotice(container, type, msg) {
  const colors = { error: 'bg-error-container text-error', success: 'bg-green-50 text-green-800 border border-green-200', info: 'bg-surface-container text-primary' };
  container.innerHTML = `<div class="mt-3 px-4 py-3 rounded-xl text-sm font-medium ${colors[type] || colors.info}">${msg}</div>`;
}

// ─── Run ─────────────────────────────────────────────────────────────────────
btnRun.addEventListener('click', startProcessing);

async function startProcessing() {
  if (!state.filePath) return;
  saveSettings();

  const model  = modelSelect.value;
  const dpi    = parseInt(dpiRange.value);
  const gemKey = geminiApiKey.value.trim();
  const antKey = anthropicApiKey.value.trim();

  if (model.startsWith('claude') && !antKey) { showNotice(progressNotice, 'error', 'Anthropic API キーを入力してください。'); return; }
  if (model.startsWith('gemini') && !gemKey) { showNotice(progressNotice, 'error', 'Gemini API キーを入力してください。'); return; }

  state.processing = true;
  state.results    = [];
  state.counts     = { cover: 0, symbol: 0, unknown: 0 };
  progressNotice.innerHTML = '';

  btnRun.disabled = true;
  btnAbort.classList.remove('hidden');
  statusBadge.classList.remove('hidden');
  statusBadge.classList.add('flex');
  progressPanel.classList.remove('hidden');
  badgeCover.classList.add('hidden');
  badgeSymbol.classList.add('hidden');
  badgeUnknown.classList.add('hidden');

  buildChips(state.pageCount);
  if (state.useResume && state.resumeData) preloadChips(state.resumeData.results);

  window.kengu.removeProgressListeners();
  window.kengu.onProgress(handleProgress);

  await window.kengu.startProcessing({
    filePath:           state.filePath,
    outputFolder:       state.outputFolder,
    model,
    geminiApiKey:       gemKey,
    anthropicApiKey:    antKey,
    dpi,
    resumeFromProgress: state.useResume,
  });
}

// ─── Abort ───────────────────────────────────────────────────────────────────
btnAbort.addEventListener('click', async () => {
  await window.kengu.abortProcessing();
  btnAbort.classList.add('hidden');
});

// ─── Progress handler ────────────────────────────────────────────────────────
function handleProgress(data) {
  switch (data.type) {

    case 'page-start':
      statusBadgeText.textContent = `p.${data.pageIndex + 1}/${data.pageCount} 解析中`;
      progressLabel.textContent   = `ページ ${data.pageIndex + 1} / ${data.pageCount} を解析中...`;
      progressDetail.textContent  = '';
      countdownBar.textContent    = '';
      setProgress(data.pageIndex, data.pageCount);
      break;

    case 'retry':
      updateChip(data.pageIndex, null, true);
      countdownBar.textContent = `p.${data.pageIndex + 1}: 全体画像で再判定中...`;
      break;

    case 'countdown':
      countdownBar.textContent = `次のリクエストまで ${data.seconds} 秒待機中...`;
      break;

    case 'page-complete': {
      state.results[data.pageIndex] = data.result;
      updateChip(data.pageIndex, data.result, false);
      if (data.result) {
        const cat = data.result.category;
        if (cat in state.counts) {
          state.counts[cat]++;
          updateCountBadge(cat);
        }
      }
      const done = state.results.filter(Boolean).length;
      setProgress(done, data.pageCount);
      progressDetail.textContent = data.skipped
        ? `p.${data.pageIndex + 1} スキップ（前回結果）`
        : `p.${data.pageIndex + 1}: ${fmtResult(data.result)}`;
      break;
    }

    case 'saving':
      progressLabel.textContent   = '📦 PDF ファイルを生成中...';
      statusBadgeText.textContent = '保存中';
      countdownBar.textContent    = '';
      break;

    case 'complete':
      state.outputFiles = data.outputFiles;
      finishProcessing(data.outputFiles, data.outputFolder);
      break;

    case 'error':
      showNotice(progressNotice, 'error', `エラー: ${data.message}`);
      if (data.fatal) resetButtons();
      break;

    case 'aborted':
      showNotice(progressNotice, 'info', '処理を中断しました。');
      resetButtons();
      break;
  }
}

function setProgress(done, total) {
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  progressFill.style.width    = `${pct}%`;
  progressPct.textContent     = `${pct}%`;
}

function updateCountBadge(cat) {
  const badge = { cover: badgeCover, symbol: badgeSymbol, unknown: badgeUnknown }[cat];
  const counter = { cover: countCover, symbol: countSymbol, unknown: countUnknown }[cat];
  if (!badge) return;
  badge.classList.remove('hidden');
  counter.textContent = state.counts[cat];
}

function fmtResult(r) {
  if (!r) return '?';
  if (r.category === 'cover')  return `表紙類「${r.label}」`;
  if (r.category === 'symbol') return `符号「${r.label}」 ${r.type || ''}`;
  return '不明';
}

// ─── Finish ──────────────────────────────────────────────────────────────────
function finishProcessing(files, outFolder) {
  resetButtons();
  setProgress(state.pageCount, state.pageCount);
  progressLabel.textContent   = '✅ 完了';
  countdownBar.textContent    = '';
  showNotice(progressNotice, 'success', '分割が完了しました！結果タブで確認できます。');
  navResult.classList.remove('hidden-view');
  renderResults(files, outFolder);
  setTimeout(() => showView('result'), 800);
}

function resetButtons() {
  state.processing = false;
  btnRun.disabled  = false;
  btnAbort.classList.add('hidden');
  statusBadge.classList.add('hidden');
  statusBadge.classList.remove('flex');
  validate();
}

// ─── Results ─────────────────────────────────────────────────────────────────
function renderResults(files, outFolder) {
  const covers   = files.filter(f => f.type === 'cover');
  const symbols  = files.filter(f => f.type === 'symbol');
  const unknowns = files.filter(f => f.type === 'unknown');
  const zipFile  = files.find(f =>  f.type === 'zip');

  // Summary cards
  const statItems = [
    { n: state.pageCount,   label: '合計ページ', icon: 'description' },
    { n: covers.length,     label: '表紙類',     icon: 'article' },
    { n: symbols.length,    label: '建具符号',   icon: 'grid_view' },
    { n: unknowns.length > 0 ? unknowns[0].pages.length : 0, label: '不明ページ', icon: 'help' },
  ];
  resultSummary.innerHTML = statItems.map(s => `
    <div class="bg-surface-container-lowest rounded-xl p-5 flex items-center gap-4 shadow-sm">
      <div class="w-10 h-10 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
        <span class="material-symbols-outlined">${s.icon}</span>
      </div>
      <div>
        <div class="text-2xl font-extrabold text-primary font-headline">${s.n}</div>
        <div class="text-xs text-secondary font-medium">${s.label}</div>
      </div>
    </div>
  `).join('');

  // ZIP button
  if (zipFile) {
    btnZip.onclick = () => window.kengu.openFolder(outFolder);
  }

  // File list
  resultList.innerHTML = '';
  const allItems = [
    ...covers.map(f  => ({ ...f, icon: 'article',     catLabel: '表紙類',   dotColor: 'bg-blue-500' })),
    ...symbols.map(f => ({ ...f, icon: 'picture_as_pdf', catLabel: '建具図面', dotColor: 'bg-green-500' })),
    ...unknowns.map(f => ({ ...f, icon: 'warning',    catLabel: '不明',     dotColor: 'bg-error' })),
  ];

  for (const f of allItems) {
    const pagesStr = (f.pages || []).map((p, i) => {
      const t = f.types && f.types[i] ? ` ${f.types[i]}` : '';
      return `p.${p + 1}${t}`;
    }).join('  ');

    const row = document.createElement('div');
    row.className = 'grid grid-cols-12 items-center px-6 py-4 hover:bg-surface-container-low/40 transition-colors';
    row.innerHTML = `
      <div class="col-span-5 flex items-center gap-3">
        <div class="w-9 h-9 rounded-lg bg-surface-container-low flex items-center justify-center text-primary flex-shrink-0">
          <span class="material-symbols-outlined text-lg">${f.icon}</span>
        </div>
        <div class="min-w-0">
          <div class="font-bold text-sm text-on-surface truncate">${esc(f.label)}</div>
          <div class="text-xs text-secondary/60 truncate">${esc(f.filename)}</div>
        </div>
      </div>
      <div class="col-span-3 flex justify-center">
        <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-xs font-medium text-primary">
          <span class="w-1.5 h-1.5 rounded-full ${f.dotColor} inline-block"></span>
          ${esc(f.catLabel)}
        </span>
      </div>
      <div class="col-span-2 text-center text-sm font-medium text-secondary">${(f.pages || []).length} ページ</div>
      <div class="col-span-2 flex justify-end">
        <button class="btn-dl p-2 rounded-lg hover:bg-surface-container-high transition-colors text-primary" title="PDF を開く">
          <span class="material-symbols-outlined">download</span>
        </button>
      </div>
    `;
    row.querySelector('.btn-dl').addEventListener('click', () => window.kengu.openFile(f.outPath));
    resultList.appendChild(row);
  }
}

function esc(str) {
  return (str || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

// ─── Init ─────────────────────────────────────────────────────────────────────
loadSettings();
