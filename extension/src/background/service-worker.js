/**
 * Pinterest Bulk Saver — Service Worker
 * Orchestrates downloads, manages state, routes messages.
 */

// ─── MODULE: LOGGER ───
var Logger = (() => {
  let _dev = false;
  chrome.storage.local.get('devMode', r => { _dev = r?.devMode === true; });
  return {
    setDev: (v) => { _dev = v; chrome.storage.local.set({ devMode: v }); },
    info:  (...a) => { if (_dev) console.log('[PBS]', ...a); },
    warn:  (...a) => { if (_dev) console.warn('[PBS]', ...a); },
    error: (...a) => console.error('[PBS]', ...a),
  };
})();

// ─── MODULE: FILENAME ───
var FilenameUtil = (() => {
  const INVALID = /[\/\\:*?"<>|#%&{}$!'@+`=\x00-\x1f]/g;

  function sanitize(name) {
    if (!name) return 'untitled';
    let s = String(name).replace(INVALID, '_').replace(/\s+/g, ' ').replace(/_+/g, '_').replace(/^[_.\s]+|[_.\s]+$/g, '').trim();
    return s.substring(0, 180) || 'untitled';
  }

  function ext(url) {
    if (!url) return 'jpg';
    if (url.includes('v.pinimg.com') || url.includes('v1.pinimg.com')) return 'mp4';
    try {
      const p = new URL(url).pathname;
      const e = p.substring(p.lastIndexOf('.') + 1).toLowerCase().split(/[?#]/)[0];
      return ['jpg','jpeg','png','gif','webp','mp4','webm','mov'].includes(e) ? e : 'jpg';
    } catch { return 'jpg'; }
  }

  function generate(pin, index, pattern = 'pinterest_{pinId}_{index}') {
    const e = ext(pin.downloadUrl || pin.imageUrl || '');
    let name = pattern
      .replace(/\{pinId\}/g, pin.pinId || 'unknown')
      .replace(/\{title\}/g, pin.title ? sanitize(pin.title).substring(0, 50) : '')
      .replace(/\{index\}/g, String(index + 1).padStart(3, '0'))
      .replace(/\{quality\}/g, pin.quality || 'hd');
    name = sanitize(name);
    return name.endsWith(`.${e}`) ? name : `${name}.${e}`;
  }

  function buildPath(folder, filename) {
    return `${sanitize(folder || 'Pinterest Downloads')}/${filename}`;
  }

  return { sanitize, ext, generate, buildPath };
})();

// ─── MODULE: STORAGE ───
var Storage = (() => {
  const K = {
    SETTINGS: 'pbs_settings',
    HISTORY:  'pbs_history',
    SELECTED: 'pbs_selected_pins',
    QUEUE:    'pbs_queue_state',
  };

  const DEFAULTS = {
    folderName: 'Pinterest Downloads',
    concurrency: 3,
    retryCount: 2,
    filenamePattern: 'pinterest_{pinId}_{index}',
    maxHistory: 500,
  };

  async function getSettings() {
    const r = await chrome.storage.local.get(K.SETTINGS);
    return { ...DEFAULTS, ...(r[K.SETTINGS] || {}) };
  }

  async function saveSettings(updates) {
    const cur = await getSettings();
    await chrome.storage.local.set({ [K.SETTINGS]: { ...cur, ...updates } });
  }

  async function getHistory() {
    const r = await chrome.storage.local.get(K.HISTORY);
    return r[K.HISTORY] || [];
  }

  async function addHistory(item) {
    const hist = await getHistory();
    const s = await getSettings();
    hist.unshift({ ...item, timestamp: Date.now() });
    if (hist.length > s.maxHistory) hist.length = s.maxHistory;
    await chrome.storage.local.set({ [K.HISTORY]: hist });
  }

  async function getSelected() {
    const r = await chrome.storage.local.get(K.SELECTED);
    return r[K.SELECTED] || [];
  }

  async function saveSelected(pins) {
    await chrome.storage.local.set({ [K.SELECTED]: pins });
  }

  async function saveQueueState(state) {
    await chrome.storage.local.set({ [K.QUEUE]: state });
  }

  async function clearQueueState() {
    await chrome.storage.local.remove(K.QUEUE);
  }

  return { DEFAULTS, getSettings, saveSettings, getHistory, addHistory, getSelected, saveSelected, saveQueueState, clearQueueState };
})();

// ─── MODULE: DOWNLOADER ───
var Downloader = (() => {
  function download(url, path) {
    return new Promise((resolve, reject) => {
      if (!url) return reject(new Error('No URL'));
      chrome.downloads.download({ url, filename: path, conflictAction: 'uniquify' }, (id) => {
        if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
        if (id === undefined) return reject(new Error('Download failed to start'));
        resolve(id);
      });
    });
  }
  return { download };
})();

// ─── MODULE: DOWNLOAD QUEUE ───
var DownloadQueue = (() => {
  function create(opts = {}) {
    const concurrency = Math.min(8, Math.max(1, opts.concurrency || 3));
    const maxRetries  = Math.min(5, Math.max(0, opts.retryCount || 2));
    const NO_RETRY    = [401, 403, 404, 410, 451];

    const onProgress      = opts.onProgress      || (() => {});
    const onItemComplete  = opts.onItemComplete   || (() => {});
    const onItemFailed    = opts.onItemFailed     || (() => {});
    const onQueueComplete = opts.onQueueComplete  || (() => {});
    const downloadFn      = opts.downloadFn;

    let items = [], active = 0, cancelled = false, paused = false, startTime = 0;
    const stats = { total: 0, completed: 0, failed: 0, skipped: 0, pending: 0 };

    function addItems(pins, doneIds = new Set()) {
      const seen = new Set(items.map(i => i.pin.pinId));
      for (const pin of pins) {
        if (doneIds.has(pin.pinId)) {
          items.push({ pin, status: 'skipped', reason: 'Already downloaded', retries: 0 });
          stats.skipped++;
        } else if (!seen.has(pin.pinId)) {
          items.push({ pin, status: 'pending', reason: '', retries: 0 });
          seen.add(pin.pinId);
        }
      }
      stats.total = items.length;
      stats.pending = items.filter(i => i.status === 'pending').length;
      emit();
    }

    function emit() {
      const elapsed = startTime ? (Date.now() - startTime) / 1000 : 0;
      const speed   = elapsed > 0 ? stats.completed / elapsed : 0;
      const eta     = speed > 0 ? stats.pending / speed : 0;
      onProgress({ ...stats, active, elapsed: Math.round(elapsed), speed: Math.round(speed * 100) / 100, eta: Math.round(eta) });
    }

    async function next() {
      if (cancelled || paused) return;
      const idx = items.findIndex(i => i.status === 'pending');
      if (idx === -1) {
        if (active === 0) onQueueComplete({ ...stats });
        return;
      }
      const item = items[idx];
      item.status = 'downloading';
      active++;
      stats.pending--;
      emit();

      try {
        await downloadFn(item.pin, idx);
        item.status = 'completed';
        stats.completed++;
        onItemComplete(item.pin, idx);
      } catch (err) {
        const code = err.statusCode || 0;
        if (!NO_RETRY.includes(code) && item.retries < maxRetries) {
          item.retries++;
          item.status = 'pending';
          stats.pending++;
          setTimeout(next, Math.pow(3, item.retries - 1) * 1000);
        } else {
          item.status = 'failed';
          item.reason = err.message || 'Unknown error';
          stats.failed++;
          onItemFailed(item.pin, item.reason, idx);
        }
      }

      active--;
      emit();
      next();
    }

    function start() {
      cancelled = false; paused = false; startTime = Date.now();
      const n = Math.min(concurrency, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < n; i++) next();
    }

    function cancel()  { cancelled = true; }
    function pause()   { paused = true; }
    function resume()  {
      paused = false;
      const n = Math.min(concurrency - active, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < n; i++) next();
    }
    function retryFailed() {
      for (const item of items) {
        if (item.status === 'failed') { item.status = 'pending'; item.reason = ''; item.retries = 0; stats.failed--; stats.pending++; }
      }
      emit(); start();
    }
    function getFailedItems() { return items.filter(i => i.status === 'failed'); }

    return { addItems, start, cancel, pause, resume, retryFailed, getFailedItems };
  }
  return { create };
})();

// ─── STATE ───
let currentQueue = null;
let activeDownloads = new Map();

// ─── SIDE PANEL SETUP ───
if (chrome.sidePanel?.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

// ─── MESSAGE ROUTER ───
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  try {
    switch (msg.type) {

      case 'GET_SETTINGS':
        Storage.getSettings().then(s => sendResponse({ ok: true, settings: s })).catch(e => sendResponse({ ok: false, error: e.message }));
        return true;

      case 'SAVE_SETTINGS':
        Storage.saveSettings(msg.settings).then(() => sendResponse({ ok: true })).catch(e => sendResponse({ ok: false, error: e.message }));
        return true;

      case 'GET_SELECTED_PINS':
        Storage.getSelected().then(pins => sendResponse({ ok: true, pins })).catch(e => sendResponse({ ok: false, error: e.message }));
        return true;

      case 'SELECTION_UPDATED':
        // Save to storage and forward to side panel
        Storage.saveSelected(msg.pins || []).catch(() => {});
        chrome.runtime.sendMessage({ type: 'SELECTION_UPDATED', pins: msg.pins || [], count: (msg.pins || []).length }).catch(() => {});
        sendResponse({ ok: true });
        break;

      case 'START_DOWNLOAD':
        Storage.getSettings().then(settings => {
          startBatchDownload(msg.pins, settings)
            .then(r => sendResponse(r))
            .catch(e => sendResponse({ ok: false, error: e.message }));
        }).catch(e => sendResponse({ ok: false, error: e.message }));
        return true;

      case 'CANCEL_DOWNLOAD':
        if (currentQueue) {
          currentQueue.cancel();
          activeDownloads.forEach((_, id) => chrome.downloads.cancel(id).catch(() => {}));
          activeDownloads.clear();
          Storage.clearQueueState().catch(() => {});
        }
        sendResponse({ ok: true });
        break;

      case 'PAUSE_DOWNLOAD':
        if (currentQueue) currentQueue.pause();
        sendResponse({ ok: true });
        break;

      case 'RESUME_DOWNLOAD':
        if (currentQueue) currentQueue.resume();
        sendResponse({ ok: true });
        break;

      case 'RETRY_FAILED':
        if (currentQueue) currentQueue.retryFailed();
        sendResponse({ ok: true });
        break;

      case 'START_SELECTION':
      case 'STOP_SELECTION':
      case 'SELECT_ALL_VISIBLE':
      case 'CLEAR_SELECTION':
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const tab = tabs?.[0];
          if (!tab?.id) return sendResponse({ ok: false, error: 'No active Pinterest tab found' });
          chrome.tabs.sendMessage(tab.id, msg, (resp) => {
            if (chrome.runtime.lastError) return sendResponse({ ok: false, error: chrome.runtime.lastError.message });
            sendResponse(resp || { ok: true });
          });
        });
        return true;

      default:
        sendResponse({ ok: false, error: `Unknown: ${msg.type}` });
    }
  } catch (e) {
    Logger.error('Router error:', e);
    sendResponse({ ok: false, error: e.message });
  }
  return true;
});

// ─── BATCH DOWNLOAD ───
async function startBatchDownload(pins, settings) {
  if (currentQueue) currentQueue.cancel();
  activeDownloads.clear();

  currentQueue = DownloadQueue.create({
    concurrency: settings.concurrency || 3,
    retryCount:  settings.retryCount  || 2,

    downloadFn: async (pin, idx) => {
      await downloadPin(pin, idx, settings);
    },

    onProgress: (progress) => {
      chrome.runtime.sendMessage({ type: 'DOWNLOAD_PROGRESS', progress }).catch(() => {});
      Storage.saveQueueState(progress).catch(() => {});
    },

    onItemComplete: async (pin) => {
      await Storage.addHistory({ pinId: pin.pinId, title: pin.title, url: pin.pinUrl, filename: pin._filename || '', type: pin.type || 'image', status: 'success' });
      chrome.runtime.sendMessage({ type: 'ITEM_COMPLETE', pin }).catch(() => {});
    },

    onItemFailed: async (pin, reason) => {
      await Storage.addHistory({ pinId: pin.pinId, title: pin.title, url: pin.pinUrl, filename: '', type: pin.type || 'image', status: 'failed', error: reason });
      chrome.runtime.sendMessage({ type: 'ITEM_FAILED', pin, reason }).catch(() => {});
    },

    onQueueComplete: (stats) => {
      chrome.runtime.sendMessage({ type: 'QUEUE_COMPLETE', stats }).catch(() => {});
      Storage.clearQueueState().catch(() => {});
    },
  });

  const history = await Storage.getHistory();
  const doneIds = new Set(history.filter(h => h.status === 'success').map(h => h.pinId));

  currentQueue.addItems(pins, doneIds);
  currentQueue.start();
  return { ok: true, total: pins.length };
}

// ─── SINGLE PIN DOWNLOAD ───
async function downloadPin(pin, index, settings) {
  let url = pin.downloadUrl || pin.imageUrl || '';

  // Always try to upgrade image URLs to originals quality
  if (url && !pin.isVideo && url.includes('pinimg.com') && !url.includes('/originals/')) {
    url = upgradeToOriginal(url);
  }

  // Validate URL — reject playlists and non-media
  if (url) {
    const low = url.toLowerCase();
    if (low.includes('.m3u8') || low.includes('.m3u') || low.includes('.xml') || low.includes('.html')) {
      url = '';
    }
  }

  // If no valid URL, try self-healing via content script
  if (!url) {
    const healed = await fetchVideoViaContentScript(pin.pinId);
    if (healed?.videoUrl) { url = healed.videoUrl; pin.type = 'video'; pin.isVideo = true; }
    else if (healed?.imageUrl) { url = upgradeToOriginal(healed.imageUrl); pin.type = 'image'; pin.isVideo = false; }
  }

  // Final fallback to imageUrl
  if (!url && pin.imageUrl) {
    url = upgradeToOriginal(pin.imageUrl);
    pin.type = 'image';
    pin.isVideo = false;
  }

  if (!url) throw new Error('No download URL available');

  pin.downloadUrl = url;
  const filename = FilenameUtil.generate(pin, index, settings.filenamePattern);
  const path     = FilenameUtil.buildPath(settings.folderName, filename);
  pin._filename  = filename;

  try {
    const dlId = await Downloader.download(url, path);
    activeDownloads.set(dlId, pin.pinId);
    await waitForDownload(dlId);
  } catch (err) {
    // For video pins: try self-healing on failure
    if (pin.isVideo) {
      const healed = await fetchVideoViaContentScript(pin.pinId);
      if (healed?.videoUrl && healed.videoUrl !== url) {
        pin.downloadUrl = healed.videoUrl;
        const fn2  = FilenameUtil.generate(pin, index, settings.filenamePattern);
        const p2   = FilenameUtil.buildPath(settings.folderName, fn2);
        pin._filename = fn2;
        const dlId2 = await Downloader.download(healed.videoUrl, p2);
        activeDownloads.set(dlId2, pin.pinId);
        await waitForDownload(dlId2);
        return;
      }
    }
    // Fallback to image
    if (pin.imageUrl && pin.imageUrl !== url) {
      const imgUrl = upgradeToOriginal(pin.imageUrl);
      pin.downloadUrl = imgUrl; pin.type = 'image'; pin.isVideo = false;
      const fn3  = FilenameUtil.generate(pin, index, settings.filenamePattern);
      const p3   = FilenameUtil.buildPath(settings.folderName, fn3);
      pin._filename = fn3;
      const dlId3 = await Downloader.download(imgUrl, p3);
      activeDownloads.set(dlId3, pin.pinId);
      await waitForDownload(dlId3);
      return;
    }
    throw err;
  }
}

function waitForDownload(id) {
  return new Promise((resolve, reject) => {
    // Check current state first (download may already be complete)
    chrome.downloads.search({ id }, (results) => {
      if (results && results[0]) {
        const dl = results[0];
        if (dl.state === 'complete') { activeDownloads.delete(id); return resolve(); }
        if (dl.state === 'interrupted') { activeDownloads.delete(id); return reject(new Error(dl.error || 'Download interrupted')); }
      }

      const timer = setTimeout(() => {
        chrome.downloads.onChanged.removeListener(listener);
        activeDownloads.delete(id);
        reject(new Error('Download timed out'));
      }, 90000);

      function listener(delta) {
        if (delta.id !== id) return;
        if (delta.state?.current === 'complete') {
          clearTimeout(timer);
          chrome.downloads.onChanged.removeListener(listener);
          activeDownloads.delete(id);
          resolve();
        } else if (delta.state?.current === 'interrupted') {
          clearTimeout(timer);
          chrome.downloads.onChanged.removeListener(listener);
          activeDownloads.delete(id);
          reject(new Error(delta.error?.current || 'Download interrupted'));
        }
      }
      chrome.downloads.onChanged.addListener(listener);
    });
  });
}

async function fetchVideoViaContentScript(pinId) {
  try {
    const tabs = await chrome.tabs.query({ url: ['https://*.pinterest.com/*'] });
    if (!tabs?.length) return null;
    const tab = tabs.find(t => t.active) || tabs[0];
    return new Promise((resolve) => {
      const timer = setTimeout(() => resolve(null), 5000);
      chrome.tabs.sendMessage(tab.id, { type: 'FETCH_VIDEO_URL', pinId }, (resp) => {
        clearTimeout(timer);
        if (chrome.runtime.lastError || !resp?.ok) return resolve(null);
        resolve({ videoUrl: resp.videoUrl || null, imageUrl: resp.imageUrl || null });
      });
    });
  } catch { return null; }
}

function upgradeToOriginal(url) {
  if (!url) return url;
  return url.replace(/https?:\/\/i\.pinimg\.com\/([^/]+)\//, 'https://i.pinimg.com/originals/');
}

// ─── INSTALL ───
chrome.runtime.onInstalled.addListener(async (details) => {
  if (details.reason === 'install') await Storage.saveSettings(Storage.DEFAULTS);
  if (chrome.sidePanel?.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
  }
});
