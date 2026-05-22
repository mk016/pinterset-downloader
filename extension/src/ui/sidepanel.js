/**
 * Pinterest Bulk Saver — Side Panel Logic
 * Controls selection mode, download initiation, progress display, and settings.
 */

(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);

  const els = {
    warningBanner: $('#warningBanner'),
    btnToggleSelection: $('#btnToggleSelection'),
    btnSelectAll: $('#btnSelectAll'),
    btnClearSelection: $('#btnClearSelection'),
    selectedCount: $('#selectedCount'),
    sectionThumbnails: $('#sectionThumbnails'),
    thumbGrid: $('#thumbGrid'),
    inputFolder: $('#inputFolder'),
    inputConcurrency: $('#inputConcurrency'),
    concurrencyValue: $('#concurrencyValue'),
    btnStartDownload: $('#btnStartDownload'),
    btnExportUrls: $('#btnExportUrls'),
    btnImportUrls: $('#btnImportUrls'),
    fileImport: $('#fileImport'),
    sectionProgress: $('#sectionProgress'),
    progressBar: $('#progressBar'),
    statCompleted: $('#statCompleted'),
    statFailed: $('#statFailed'),
    statPending: $('#statPending'),
    progressSpeed: $('#progressSpeed'),
    progressEta: $('#progressEta'),
    btnCancelDownload: $('#btnCancelDownload'),
    sectionLog: $('#sectionLog'),
    logContainer: $('#logContainer'),
    sectionFailed: $('#sectionFailed'),
    failedList: $('#failedList'),
    btnRetryFailed: $('#btnRetryFailed'),
    btnCopyReport: $('#btnCopyReport'),
    btnDashboard: $('#btnDashboard'),
    linkDashboard: $('#linkDashboard'),
  };

  let selectionActive = false;
  let selectedPins = [];
  let failedItems = [];
  let isDownloading = false;

  async function init() {
    loadSettings();
    setupListeners();
    checkPinterestTab();
    loadSavedSelection();
  }

  async function loadSettings() {
    const resp = await sendMessage({ type: 'GET_SETTINGS' });
    if (resp?.ok) {
      const s = resp.settings;
      els.inputFolder.value = s.folderName || 'Pinterest Downloads';
      els.inputConcurrency.value = s.concurrency || 3;
      els.concurrencyValue.textContent = s.concurrency || 3;
    }
  }

  async function loadSavedSelection() {
    const resp = await sendMessage({ type: 'GET_SELECTED_PINS' });
    if (resp?.ok && resp.pins?.length > 0) {
      selectedPins = resp.pins;
      updateUI();
    }
  }

  async function checkPinterestTab() {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      const isPinterest = tab?.url?.includes('pinterest.com') === true;
      if (!isPinterest) {
        els.warningBanner.classList.remove('hidden');
        // Auto-turn off selection mode if we switch away from Pinterest
        if (selectionActive) {
          selectionActive = false;
          els.btnToggleSelection.classList.remove('btn-active');
          els.btnToggleSelection.innerHTML = `
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>
            </svg>
            Start Selection`;
        }
      } else {
        els.warningBanner.classList.add('hidden');
      }
    } catch { /* ignore */ }
  }

  function setupListeners() {
    els.btnToggleSelection.addEventListener('click', toggleSelection);
    els.btnSelectAll.addEventListener('click', selectAllVisible);
    els.btnClearSelection.addEventListener('click', clearSelection);
    els.btnStartDownload.addEventListener('click', startDownload);
    els.btnCancelDownload.addEventListener('click', cancelDownload);
    els.btnExportUrls.addEventListener('click', exportUrls);
    els.btnImportUrls.addEventListener('click', () => els.fileImport.click());
    els.fileImport.addEventListener('change', importUrls);
    els.btnRetryFailed.addEventListener('click', retryFailed);
    els.btnCopyReport.addEventListener('click', copyFailedReport);
    els.btnDashboard.addEventListener('click', openDashboard);
    els.linkDashboard.addEventListener('click', (e) => { e.preventDefault(); openDashboard(); });

    els.inputConcurrency.addEventListener('input', (e) => {
      els.concurrencyValue.textContent = e.target.value;
      saveSettings();
    });
    els.inputFolder.addEventListener('change', saveSettings);

    const activeBlobUrls = new Set();

    chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
      if (msg.type === 'CREATE_BLOB_URL') {
        fetch(msg.url)
          .then(resp => {
            if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
            return resp.blob();
          })
          .then(blob => {
            const blobUrl = URL.createObjectURL(blob);
            activeBlobUrls.add(blobUrl);
            sendResponse({ ok: true, blobUrl: blobUrl });
          })
          .catch(err => {
            sendResponse({ ok: false, error: err.message });
          });
        return true;
      }

      if (msg.type === 'REVOKE_BLOB_URL') {
        if (activeBlobUrls.has(msg.blobUrl)) {
          URL.revokeObjectURL(msg.blobUrl);
          activeBlobUrls.delete(msg.blobUrl);
          sendResponse({ ok: true });
        } else {
          sendResponse({ ok: false, error: 'Blob URL not found' });
        }
        return false;
      }

      // Log important messages for debugging
      if (['SELECTION_UPDATED', 'START_SELECTION', 'STOP_SELECTION'].includes(msg.type)) {
        console.log(`[PBS Sidepanel] Received: ${msg.type}`, msg);
      }
      handleBackgroundMessage(msg);
      return false;
    });
    
    // Watch for tab activation/switching or navigation updates
    chrome.tabs.onActivated.addListener(checkPinterestTab);
    chrome.tabs.onUpdated.addListener((tabId, changeInfo) => {
      if (changeInfo.url) checkPinterestTab();
    });
  }

  function handleBackgroundMessage(msg) {
    switch (msg.type) {
      case 'SELECTION_UPDATED':
        selectedPins = msg.pins || [];
        updateUI();
        break;
      case 'DOWNLOAD_PROGRESS':
        updateProgress(msg.progress);
        break;
      case 'ITEM_STATUS':
        addLogEntry({ pinId: msg.pinId, title: '' }, msg.status === 'done' ? 'done' : (msg.status === 'downloading' ? 'dl' : 'skip'), msg.detail || msg.status);
        break;
      case 'ITEM_COMPLETE':
        addLogEntry(msg.pin, 'done');
        break;
      case 'ITEM_FAILED':
        addLogEntry(msg.pin, 'fail', msg.reason);
        addFailedItem(msg.pin, msg.reason);
        break;
      case 'QUEUE_COMPLETE':
        onQueueComplete(msg.stats);
        break;
    }
  }

  async function toggleSelection() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.includes('pinterest.com')) {
      alert('Please open a Pinterest page first to select pins!');
      return;
    }

    selectionActive = !selectionActive;
    const resp = await sendMessage({ type: selectionActive ? 'START_SELECTION' : 'STOP_SELECTION' });
    if (!resp || resp.ok === false) {
      alert(resp?.error || 'Failed to start selection mode. Please refresh the page and try again!');
      selectionActive = !selectionActive;
      return;
    }

    els.btnToggleSelection.classList.toggle('btn-active', selectionActive);
    els.btnToggleSelection.innerHTML = `
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
        ${selectionActive
          ? '<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="9" x2="15" y2="15"/><line x1="15" y1="9" x2="9" y2="15"/>'
          : '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>'}
      </svg>
      ${selectionActive ? 'Stop Selection' : 'Start Selection'}`;
  }

  async function selectAllVisible() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.url?.includes('pinterest.com')) return;
    await sendMessage({ type: 'SELECT_ALL_VISIBLE' });
  }

  async function clearSelection() {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.url?.includes('pinterest.com')) {
      await sendMessage({ type: 'CLEAR_SELECTION' });
    }
    selectedPins = [];
    updateUI();
  }

  async function startDownload() {
    if (selectedPins.length === 0 || isDownloading) return;
    isDownloading = true;
    failedItems = [];
    els.failedList.innerHTML = '';
    els.logContainer.innerHTML = '';
    els.sectionProgress.classList.remove('hidden');
    els.sectionLog.classList.remove('hidden');
    els.sectionFailed.classList.add('hidden');
    els.btnStartDownload.disabled = true;
    els.btnStartDownload.textContent = 'Downloading...';
    addLogEntry({ pinId: 'START' }, 'dl', `Starting batch of ${selectedPins.length} pins...`);
    await sendMessage({ type: 'START_DOWNLOAD', pins: selectedPins });
  }

  async function cancelDownload() {
    await sendMessage({ type: 'CANCEL_DOWNLOAD' });
    isDownloading = false;
    els.btnStartDownload.disabled = false;
  }

  async function retryFailed() {
    failedItems = [];
    els.failedList.innerHTML = '';
    els.sectionFailed.classList.add('hidden');
    await sendMessage({ type: 'RETRY_FAILED' });
  }

  function openDashboard() {
    chrome.tabs.create({ url: 'http://localhost:3000/dashboard' });
  }

  async function saveSettings() {
    await sendMessage({
      type: 'SAVE_SETTINGS',
      settings: {
        folderName: els.inputFolder.value || 'Pinterest Downloads',
        concurrency: parseInt(els.inputConcurrency.value, 10) || 3
      }
    });
  }

  function exportUrls() {
    if (selectedPins.length === 0) return;
    const data = JSON.stringify(selectedPins.map(p => ({
      pinId: p.pinId, pinUrl: p.pinUrl, downloadUrl: p.downloadUrl,
      title: p.title, type: p.type, quality: p.quality
    })), null, 2);
    const blob = new Blob([data], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'pinterest_selection.json'; a.click();
    URL.revokeObjectURL(url);
  }

  async function importUrls(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      let imported;
      if (file.name.endsWith('.json')) {
        imported = JSON.parse(text);
      } else {
        imported = text.split('\n').filter(l => l.trim()).map((url, i) => ({
          pinId: url.trim().match(/\/pin\/(\d+)/)?.[1] || `imported_${i}`,
          pinUrl: url.trim(), downloadUrl: url.trim(), title: '', type: 'image',
          quality: 'unknown', thumbnailUrl: '', isVideo: false
        }));
      }
      if (Array.isArray(imported) && imported.length > 0) {
        selectedPins = [...selectedPins, ...imported];
        updateUI();
        chrome.storage.local.set({ pbs_selected_pins: selectedPins });
      }
    } catch (err) { console.error('Import error:', err); }
    e.target.value = '';
  }

  function updateUI() {
    const count = selectedPins.length;
    els.selectedCount.textContent = count;
    els.btnStartDownload.disabled = count === 0 || isDownloading;

    if (count > 0) {
      els.sectionThumbnails.classList.remove('hidden');
      renderThumbnails();
    } else {
      els.sectionThumbnails.classList.add('hidden');
    }
  }

  function renderThumbnails() {
    els.thumbGrid.innerHTML = '';
    const displayPins = selectedPins.slice(0, 32);

    for (const pin of displayPins) {
      const div = document.createElement('div');
      div.className = 'thumb-item';
      const thumb = pin.thumbnailUrl || pin.imageUrl || '';
      div.innerHTML = `
        <img src="${esc(thumb)}" alt="${esc(pin.title || pin.pinId)}" loading="lazy">
        <span class="thumb-badge">${pin.type === 'video' ? '🎬' : ''}${pin.quality || ''}</span>
        <button class="thumb-remove" data-pin-id="${esc(pin.pinId)}">✕</button>
      `;
      els.thumbGrid.appendChild(div);
    }

    els.thumbGrid.querySelectorAll('.thumb-remove').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        selectedPins = selectedPins.filter(p => p.pinId !== btn.dataset.pinId);
        chrome.storage.local.set({ pbs_selected_pins: selectedPins });
        updateUI();
      });
    });

    if (selectedPins.length > 32) {
      const more = document.createElement('div');
      more.className = 'thumb-item';
      more.style.cssText = 'display:flex;align-items:center;justify-content:center;font-size:12px;color:var(--pin-ash);';
      more.textContent = `+${selectedPins.length - 32}`;
      els.thumbGrid.appendChild(more);
    }
  }

  function updateProgress(progress) {
    const { total, completed, failed, pending, speed, estimatedRemaining } = progress;
    const pct = total > 0 ? Math.round((completed / total) * 100) : 0;
    els.progressBar.style.width = `${pct}%`;
    els.statCompleted.textContent = completed;
    els.statFailed.textContent = failed;
    els.statPending.textContent = pending;
    els.progressSpeed.textContent = speed > 0 ? `${speed} items/sec` : '—';
    els.progressEta.textContent = estimatedRemaining > 0 ? `~${estimatedRemaining}s left` : '—';
  }

  function addLogEntry(pin, status, reason = '') {
    els.sectionLog.classList.remove('hidden');
    const entry = document.createElement('div');
    const statusMap = { done: 'log-entry--done', fail: 'log-entry--fail', dl: 'log-entry--dl', skip: 'log-entry--skip' };
    entry.className = `log-entry ${statusMap[status] || 'log-entry--dl'}`;
    const icons = { done: '✓', fail: '✗', dl: '↓', skip: '…' };
    const id = (pin.pinId || '').length > 15 ? pin.pinId.substring(0, 15) + '…' : (pin.pinId || '');
    const time = new Date().toLocaleTimeString();
    entry.innerHTML = `<span class="log-icon">${icons[status] || '•'}</span><span class="log-text"><b>${time}</b> ${esc(id)}${reason ? ': ' + esc(reason) : ''}</span>`;
    els.logContainer.prepend(entry);
    while (els.logContainer.children.length > 200) els.logContainer.removeChild(els.logContainer.lastChild);
  }

  function addFailedItem(pin, reason) {
    failedItems.push({ pin, reason });
    els.sectionFailed.classList.remove('hidden');
    const item = document.createElement('div');
    item.className = 'failed-item';
    item.innerHTML = `<span class="failed-id">${esc(pin.pinId)}</span><span class="failed-reason">${esc(reason)}</span>`;
    els.failedList.appendChild(item);
  }

  function onQueueComplete() {
    isDownloading = false;
    els.btnStartDownload.disabled = false;
    els.btnStartDownload.textContent = 'Start Download';
    addLogEntry({ pinId: 'DONE' }, 'done', 'Batch download finished!');
  }

  function copyFailedReport() {
    if (failedItems.length === 0) return;
    const report = failedItems.map(f => `Pin: ${f.pin.pinId}\nURL: ${f.pin.downloadUrl}\nError: ${f.reason}\n`).join('\n---\n');
    navigator.clipboard.writeText(report).then(() => {
      els.btnCopyReport.textContent = 'Copied!';
      setTimeout(() => { els.btnCopyReport.textContent = 'Copy Report'; }, 2000);
    });
  }

  function sendMessage(msg) {
    return new Promise((resolve) => {
      chrome.runtime.sendMessage(msg, (response) => {
        resolve(chrome.runtime.lastError ? { ok: false, error: chrome.runtime.lastError.message } : (response || { ok: false }));
      });
    });
  }

  function esc(str) {
    if (!str) return '';
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  init();
})();
