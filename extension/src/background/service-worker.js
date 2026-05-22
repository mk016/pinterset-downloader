/**
 * Pinterest Bulk Saver — Service Worker (Background Script)
 * Self-contained background script that orchestrates downloading.
 * By inlining all core modules, we completely bypass Chrome's importScripts() hot-reload caching bugs!
 */

// ==========================================
// ─── CORE MODULE 1: LOGGER ───
// ==========================================
var Logger = (() => {
  let _devMode = false;

  if (typeof chrome !== 'undefined' && chrome.storage?.local) {
    chrome.storage.local.get('devMode', (result) => {
      _devMode = result && result.devMode === true;
    });
  }

  function setDevMode(enabled) {
    _devMode = enabled;
    if (typeof chrome !== 'undefined' && chrome.storage?.local) {
      chrome.storage.local.set({ devMode: enabled });
    }
  }

  function isDevMode() {
    return _devMode;
  }

  function info(...args) {
    if (_devMode) {
      console.log('[PBS:INFO]', ...args);
    }
  }

  function warn(...args) {
    if (_devMode) {
      console.warn('[PBS:WARN]', ...args);
    }
  }

  function error(...args) {
    console.error('[PBS:ERROR]', ...args);
  }

  function debug(...args) {
    if (_devMode) {
      console.debug('[PBS:DEBUG]', ...args);
    }
  }

  return { setDevMode, isDevMode, info, warn, error, debug };
})();

// ==========================================
// ─── CORE MODULE 2: FILENAME UTIL ───
// ==========================================
var FilenameUtil = (() => {
  const INVALID_CHARS = /[\/\\:*?"<>|#%&{}$!'@+`=\x00-\x1f]/g;
  const WHITESPACE_COLLAPSE = /\s+/g;
  const MAX_FILENAME_LENGTH = 200;

  function sanitize(name) {
    if (!name || typeof name !== 'string') return 'untitled';
    
    let clean = name
      .replace(INVALID_CHARS, '_')
      .replace(WHITESPACE_COLLAPSE, ' ')
      .replace(/^\.+/, '')
      .replace(/\.+$/, '')
      .replace(/_+/g, '_')
      .replace(/^_+|_+$/g, '')
      .trim();

    if (!clean) return 'untitled';

    if (clean.length > MAX_FILENAME_LENGTH) {
      clean = clean.substring(0, MAX_FILENAME_LENGTH);
    }

    return clean;
  }

  function getExtensionFromUrl(url) {
    if (!url) return 'jpg';
    try {
      // Video CDN URLs — treat as mp4 regardless of path structure
      if (url.includes('v.pinimg.com') || url.includes('v1.pinimg.com')) return 'mp4';
      const pathname = new URL(url).pathname;
      const lastDot = pathname.lastIndexOf('.');
      if (lastDot !== -1) {
        const ext = pathname.substring(lastDot + 1).toLowerCase().split(/[?#]/)[0];
        const allowed = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'svg', 'mp4', 'webm', 'mov'];
        if (allowed.includes(ext)) return ext;
      }
      return 'jpg';
    } catch {
      return 'jpg';
    }
  }

  function generate(pin, index, pattern = 'pinterest_{pinId}_{index}') {
    const ext = getExtensionFromUrl(pin.downloadUrl || pin.imageUrl || '');
    const pinId = pin.pinId || 'unknown';
    const title = pin.title ? sanitize(pin.title).substring(0, 50) : '';
    const board = pin.board ? sanitize(pin.board).substring(0, 30) : '';
    const quality = pin.quality || 'unknown';

    let filename = pattern
      .replace(/\{pinId\}/g, pinId)
      .replace(/\{title\}/g, title)
      .replace(/\{board\}/g, board)
      .replace(/\{index\}/g, String(index).padStart(3, '0'))
      .replace(/\{ext\}/g, ext)
      .replace(/\{quality\}/g, quality);

    filename = sanitize(filename);

    if (!filename.endsWith(`.${ext}`)) {
      filename = `${filename}.${ext}`;
    }

    return filename;
  }

  function buildPath(folder, filename) {
    const cleanFolder = sanitize(folder || 'Pinterest Downloads');
    return `${cleanFolder}/${filename}`;
  }

  return { sanitize, getExtensionFromUrl, generate, buildPath };
})();

// ==========================================
// ─── CORE MODULE 3: STORAGE ───
// ==========================================
var Storage = (() => {
  const KEYS = {
    SETTINGS: 'pbs_settings',
    HISTORY: 'pbs_history',
    SELECTED_PINS: 'pbs_selected_pins',
    QUEUE_STATE: 'pbs_queue_state'
  };

  const DEFAULT_SETTINGS = {
    folderName: 'Pinterest Downloads',
    concurrency: 3,
    retryCount: 2,
    filenamePattern: 'pinterest_{pinId}_{index}',
    qualityPreference: 'original',
    downloadStrategy: 'auto',
    devMode: false,
    maxHistoryItems: 500
  };

  async function getSettings() {
    try {
      const result = await chrome.storage.local.get(KEYS.SETTINGS);
      return { ...DEFAULT_SETTINGS, ...(result[KEYS.SETTINGS] || {}) };
    } catch { return { ...DEFAULT_SETTINGS }; }
  }

  async function saveSettings(updates) {
    const current = await getSettings();
    await chrome.storage.local.set({ [KEYS.SETTINGS]: { ...current, ...updates } });
  }

  async function getHistory() {
    try {
      const result = await chrome.storage.local.get(KEYS.HISTORY);
      return result[KEYS.HISTORY] || [];
    } catch { return []; }
  }

  async function addToHistory(item) {
    const history = await getHistory();
    const settings = await getSettings();
    history.unshift({ ...item, timestamp: item.timestamp || Date.now() });
    if (history.length > settings.maxHistoryItems) history.length = settings.maxHistoryItems;
    await chrome.storage.local.set({ [KEYS.HISTORY]: history });
  }

  async function clearHistory() {
    await chrome.storage.local.set({ [KEYS.HISTORY]: [] });
  }

  async function getSelectedPins() {
    try {
      const result = await chrome.storage.local.get(KEYS.SELECTED_PINS);
      return result[KEYS.SELECTED_PINS] || [];
    } catch { return []; }
  }

  async function saveSelectedPins(pins) {
    await chrome.storage.local.set({ [KEYS.SELECTED_PINS]: pins });
  }

  async function clearSelectedPins() {
    await chrome.storage.local.set({ [KEYS.SELECTED_PINS]: [] });
  }

  async function saveQueueState(state) {
    await chrome.storage.local.set({ [KEYS.QUEUE_STATE]: state });
  }

  async function getQueueState() {
    try {
      const result = await chrome.storage.local.get(KEYS.QUEUE_STATE);
      return result[KEYS.QUEUE_STATE] || null;
    } catch { return null; }
  }

  async function clearQueueState() {
    await chrome.storage.local.remove(KEYS.QUEUE_STATE);
  }

  return {
    KEYS, DEFAULT_SETTINGS, getSettings, saveSettings,
    getHistory, addToHistory, clearHistory,
    getSelectedPins, saveSelectedPins, clearSelectedPins,
    saveQueueState, getQueueState, clearQueueState
  };
})();

// ==========================================
// ─── CORE MODULE 4: DOWNLOADER ───
// ==========================================
var Downloader = (() => {
  function downloadViaChrome(url, relativePath, opts = {}) {
    return new Promise((resolve, reject) => {
      if (!url) return reject(new Error('No URL provided'));

      chrome.downloads.download({
        url: url,
        filename: relativePath,
        conflictAction: opts.conflictAction || 'uniquify',
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError) {
          reject(new Error(chrome.runtime.lastError.message));
        } else if (downloadId === undefined) {
          reject(new Error('Download failed to start'));
        } else {
          resolve(downloadId);
        }
      });
    });
  }

  return { downloadViaChrome };
})();

// ==========================================
// ─── CORE MODULE 5: DOWNLOAD QUEUE ───
// ==========================================
var DownloadQueue = (() => {
  function create(options = {}) {
    const concurrency = Math.min(8, Math.max(1, options.concurrency || 3));
    const maxRetries = Math.min(5, Math.max(0, options.retryCount || 2));
    const onProgress = options.onProgress || (() => {});
    const onItemComplete = options.onItemComplete || (() => {});
    const onItemFailed = options.onItemFailed || (() => {});
    const onQueueComplete = options.onQueueComplete || (() => {});
    const downloadFn = options.downloadFn;

    const NO_RETRY_CODES = [401, 403, 404, 410, 451];

    let items = [];
    let activeCount = 0;
    let cancelled = false;
    let paused = false;
    let startTime = 0;

    const stats = { total: 0, completed: 0, failed: 0, skipped: 0, pending: 0 };

    function addItems(pins, existingIds = new Set()) {
      const seenInQueue = new Set(items.map(i => i.pin.pinId));

      for (const pin of pins) {
        if (existingIds.has(pin.pinId)) {
          items.push({ pin, status: 'skipped', reason: 'Duplicate — already downloaded', retries: 0 });
          stats.skipped++;
        } else if (seenInQueue.has(pin.pinId)) {
          continue;
        } else {
          items.push({ pin, status: 'pending', reason: '', retries: 0 });
          seenInQueue.add(pin.pinId);
        }
      }

      stats.total = items.length;
      stats.pending = items.filter(i => i.status === 'pending').length;
      emitProgress();
    }

    function emitProgress() {
      const elapsed = startTime ? (Date.now() - startTime) / 1000 : 0;
      const speed = elapsed > 0 ? stats.completed / elapsed : 0;
      const remaining = speed > 0 ? (stats.pending / speed) : 0;

      onProgress({
        ...stats,
        activeCount,
        elapsed: Math.round(elapsed),
        speed: Math.round(speed * 100) / 100,
        estimatedRemaining: Math.round(remaining),
        items: items.map(i => ({ pinId: i.pin.pinId, status: i.status, reason: i.reason }))
      });
    }

    async function processNext() {
      if (cancelled || paused) return;

      const nextIdx = items.findIndex(i => i.status === 'pending');
      if (nextIdx === -1) {
        if (activeCount === 0) {
          onQueueComplete({ ...stats });
        }
        return;
      }

      const item = items[nextIdx];
      item.status = 'downloading';
      activeCount++;
      stats.pending--;
      emitProgress();

      try {
        if (!downloadFn) throw new Error('No download function provided');
        await downloadFn(item.pin, nextIdx);
        item.status = 'completed';
        stats.completed++;
        onItemComplete(item.pin, nextIdx);
      } catch (err) {
        const statusCode = err.statusCode || 0;
        const canRetry = !NO_RETRY_CODES.includes(statusCode) && item.retries < maxRetries;

        if (canRetry) {
          item.retries++;
          item.status = 'pending';
          stats.pending++;
          const delay = Math.pow(3, item.retries - 1) * 1000;
          setTimeout(() => processNext(), delay);
        } else {
          item.status = 'failed';
          item.reason = err.message || 'Unknown error';
          stats.failed++;
          onItemFailed(item.pin, item.reason, nextIdx);
        }
      }

      activeCount--;
      emitProgress();
      processNext();
    }

    function start() {
      cancelled = false;
      paused = false;
      startTime = Date.now();
      const toStart = Math.min(concurrency, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < toStart; i++) {
        processNext();
      }
    }

    function cancel() {
      cancelled = true;
    }

    function pause() {
      paused = true;
    }

    function resume() {
      paused = false;
      const toStart = Math.min(concurrency - activeCount, items.filter(i => i.status === 'pending').length);
      for (let i = 0; i < toStart; i++) processNext();
    }

    function retryFailed() {
      for (const item of items) {
        if (item.status === 'failed') {
          item.status = 'pending';
          item.reason = '';
          item.retries = 0;
          stats.failed--;
          stats.pending++;
        }
      }
      emitProgress();
      start();
    }

    function getItems() { return [...items]; }
    function getStats() { return { ...stats }; }
    function getFailedItems() { return items.filter(i => i.status === 'failed'); }

    return {
      addItems, start, cancel, pause, resume, retryFailed,
      getItems, getStats, getFailedItems
    };
  }

  return { create };
})();

// ==========================================
// ─── STATE & SERVICE WORKER CORE ───
// ==========================================
let currentQueue = null;
let activeDownloads = new Map(); // downloadId -> pinId

// ─── Side Panel Setup ───
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
    .catch(err => console.error('Failed to set panel behavior:', err));
}

// ─── Message Router ───
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  try {
    switch (msg.type) {
      case 'GET_SETTINGS':
        Storage.getSettings()
          .then(settings => sendResponse({ ok: true, settings }))
          .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;

      case 'SAVE_SETTINGS':
        Storage.saveSettings(msg.settings)
          .then(() => sendResponse({ ok: true }))
          .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;

      case 'GET_SELECTED_PINS':
        Storage.getSelectedPins()
          .then(pins => sendResponse({ ok: true, pins }))
          .catch(err => sendResponse({ ok: false, error: err.message }));
        return true;

      case 'SELECTION_UPDATED':
        Storage.saveSelectedPins(msg.pins || []).catch(() => {});
        // Forward message to sidepanel / other pages
        chrome.runtime.sendMessage(msg).catch(() => {});
        sendResponse({ ok: true });
        break;

      case 'START_DOWNLOAD':
        Storage.getSettings().then(settings => {
          handleStartBatchDownload(msg.pins, settings)
            .then(res => sendResponse(res))
            .catch(err => sendResponse({ ok: false, error: err.message }));
        }).catch(err => sendResponse({ ok: false, error: err.message }));
        return true;

      case 'CANCEL_DOWNLOAD':
        if (currentQueue) {
          currentQueue.cancel();
          activeDownloads.forEach((pinId, downloadId) => {
            chrome.downloads.cancel(downloadId).catch(() => {});
          });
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

      case 'GET_QUEUE_STATE':
        Storage.getQueueState().then(state => sendResponse({ ok: true, state }));
        return true;

      case 'START_SELECTION':
      case 'STOP_SELECTION':
      case 'SELECT_ALL_VISIBLE':
      case 'CLEAR_SELECTION':
        // Query the active tab and proxy message to content script
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          const activeTab = tabs?.[0];
          if (activeTab?.id) {
            chrome.tabs.sendMessage(activeTab.id, msg, (response) => {
              if (chrome.runtime.lastError) {
                sendResponse({ ok: false, error: chrome.runtime.lastError.message });
              } else {
                sendResponse(response || { ok: true });
              }
            });
          } else {
            sendResponse({ ok: false, error: 'Please select Pinterest tab first!' });
          }
        });
        return true;

      default:
        sendResponse({ ok: false, error: `Unknown message type: ${msg.type}` });
    }
  } catch (err) {
    Logger.error('Message routing error:', err);
    sendResponse({ ok: false, error: err.message });
  }

  return true; // Keep message channel open
});

// ─── Batch Downloader ───
async function handleStartBatchDownload(pins, settings) {
  if (currentQueue) {
    currentQueue.cancel();
  }

  console.log(`[PBS] 🚀 STARTING BATCH DOWNLOAD: ${pins.length} pins (concurrency:${settings.concurrency || 3})`);
  activeDownloads.clear();

  // Create new queue
  currentQueue = DownloadQueue.create({
    concurrency: settings.concurrency || 3,
    retryCount: settings.retryCount || 2,
    downloadFn: async (pin, idx) => {
      await downloadSinglePin(pin, idx, settings);
    },
    onProgress: (progress) => {
      console.log(`[PBS] 📊 Progress: ${progress.completed}/${progress.total} done, ${progress.failed} failed, ${progress.pending} pending (${progress.speed} items/s)`);
      // Broadcast progress to side panel & dashboard
      chrome.runtime.sendMessage({ type: 'DOWNLOAD_PROGRESS', progress }).catch(() => {});
      // Persist state
      Storage.saveQueueState(progress).catch(() => {});
    },
    onItemComplete: async (pin) => {
      console.log(`[PBS] ✅ ITEM COMPLETE: pin ${pin.pinId} → ${pin._savedFilename || ''}`);
      await Storage.addToHistory({
        pinId: pin.pinId,
        title: pin.title,
        url: pin.pinUrl,
        filename: pin._savedFilename || '',
        type: pin.type || 'image',
        status: 'success'
      });
    },
    onItemFailed: async (pin, reason) => {
      console.error(`[PBS] ❌ ITEM FAILED: pin ${pin.pinId} → ${reason}`);
      await Storage.addToHistory({
        pinId: pin.pinId,
        title: pin.title,
        url: pin.pinUrl,
        filename: '',
        type: pin.type || 'image',
        status: 'failed',
        error: reason
      });
    },
    onQueueComplete: (stats) => {
      console.log(`[PBS] 🎉 QUEUE COMPLETE: ${stats.completed} done, ${stats.failed} failed`);
      chrome.runtime.sendMessage({ type: 'DOWNLOAD_COMPLETE', stats }).catch(() => {});
      Storage.clearQueueState().catch(() => {});
    }
  });

  // Resolve previously downloaded IDs to skip duplicates
  const history = await Storage.getHistory();
  const completedIds = new Set(history.filter(h => h.status === 'success').map(h => h.pinId));

  // Add items and start queue
  currentQueue.addItems(pins, completedIds);
  currentQueue.start();

  return { ok: true, total: pins.length };
}

async function downloadSinglePin(pin, index, settings) {
  console.log(`[PBS] ── Processing pin ${pin.pinId} (${pin.type}, idx:${index}) ──`);
  let url = pin.downloadUrl;

  // Self-healing is now REACTIVE (triggered on download failure) instead of PREEMPTIVE.
  if (!url) {
    console.log(`[PBS] ⚡ Pin ${pin.pinId}: No URL. Self-healing via content script...`);
    chrome.runtime.sendMessage({ type: 'ITEM_STATUS', pinId: pin.pinId, status: 'self-healing', detail: 'No URL, asking content script...' }).catch(() => {});
    const extracted = await fetchVideoUrlViaContentScript(pin.pinId);
    if (extracted) {
      if (extracted.videoUrl) {
        url = extracted.videoUrl;
        pin.downloadUrl = url;
        pin.videoUrl = url;
        pin.type = 'video';
        pin.isVideo = true;
        console.log(`[PBS] ✅ Pin ${pin.pinId}: Self-heal found VIDEO → ${url.substring(0,80)}...`);
      } else if (extracted.imageUrl) {
        url = upgradeToOriginal(extracted.imageUrl);
        pin.downloadUrl = url;
        pin.type = 'image';
        pin.isVideo = false;
        console.log(`[PBS] ✅ Pin ${pin.pinId}: Self-heal found IMAGE → ${url.substring(0,80)}...`);
      }
    } else {
      console.warn(`[PBS] ⚠️ Pin ${pin.pinId}: Self-heal returned nothing`);
    }
  }

  // Validate: make sure URL is a real media file
  if (url) {
    const lowerUrl = url.toLowerCase();
    if (lowerUrl.includes('.xml') || lowerUrl.includes('.html') || lowerUrl.includes('.htm') || 
        lowerUrl.includes('.m3u8') || lowerUrl.includes('.m3u') || lowerUrl.includes('.ts')) {
      console.warn(`[PBS] 🗑️ Pin ${pin.pinId}: Rejected invalid URL → ${url.substring(0,80)}...`);
      url = '';
    }
  }

  if (!url) {
    // For video pins, try self-healing one more time before giving up
    if (pin.isVideo && pin.type === 'video') {
      console.log(`[PBS] 🔄 Pin ${pin.pinId}: Video URL rejected, trying self-heal...`);
      const extracted = await fetchVideoUrlViaContentScript(pin.pinId);
      if (extracted && extracted.videoUrl) {
        url = extracted.videoUrl;
        pin.downloadUrl = url;
        pin.videoUrl = url;
        console.log(`[PBS] ✅ Pin ${pin.pinId}: Self-heal 2nd attempt found → ${url.substring(0,80)}...`);
      }
    }
    // Last resort: use the image URL as fallback
    if (!url && pin.imageUrl) {
      url = upgradeToOriginal(pin.imageUrl);
      pin.downloadUrl = url;
      pin.type = 'image';
      pin.isVideo = false;
      console.warn(`[PBS] 📸 Pin ${pin.pinId}: No video URL. Falling back to IMAGE.`);
    } else if (!url) {
      console.error(`[PBS] ❌ Pin ${pin.pinId}: No URL available at all!`);
      throw new Error('No download URL available for this pin.');
    }
  }

  const filename = FilenameUtil.generate(pin, index, settings.filenamePattern);
  const relativePath = FilenameUtil.buildPath(settings.folderName, filename);

  pin._savedFilename = filename;

  try {
    console.log(`[PBS] ⬇️ Pin ${pin.pinId}: Downloading ${pin.type} → ${filename} (from: ${url.substring(0,80)}...)`);
    chrome.runtime.sendMessage({ type: 'ITEM_STATUS', pinId: pin.pinId, status: 'downloading', detail: `Downloading as ${filename}` }).catch(() => {});
    
    const downloadId = await Downloader.downloadViaChrome(url, relativePath);
    activeDownloads.set(downloadId, pin.pinId);
    console.log(`[PBS] ⏳ Pin ${pin.pinId}: Download started (id:${downloadId}), waiting...`);
    await waitForDownload(downloadId);
    console.log(`[PBS] ✅ Pin ${pin.pinId}: Download COMPLETE! → ${filename}`);
    chrome.runtime.sendMessage({ type: 'ITEM_STATUS', pinId: pin.pinId, status: 'done', detail: filename }).catch(() => {});
  } catch (err) {
    console.error(`[PBS] ❌ Pin ${pin.pinId}: Download FAILED → ${err.message}`);
    // For video pins, try self-healing to find the real video URL on first failure
    if (pin.isVideo && pin.type === 'video') {
      console.log(`[PBS] 🔄 Pin ${pin.pinId}: Video download failed. Trying self-healing...`);
      chrome.runtime.sendMessage({ type: 'ITEM_STATUS', pinId: pin.pinId, status: 'self-healing', detail: `Download failed, trying API...` }).catch(() => {});
      const extracted = await fetchVideoUrlViaContentScript(pin.pinId);
      if (extracted && extracted.videoUrl) {
        const videoUrl = extracted.videoUrl;
        console.log(`[PBS] ✅ Pin ${pin.pinId}: Self-heal found → ${videoUrl.substring(0,80)}...`);
        try {
          pin.downloadUrl = videoUrl;
          pin.videoUrl = videoUrl;
          const vidFilename = FilenameUtil.generate(pin, index, settings.filenamePattern);
          const vidPath = FilenameUtil.buildPath(settings.folderName, vidFilename);
          pin._savedFilename = vidFilename;
          console.log(`[PBS] ⬇️ Pin ${pin.pinId}: Retrying with video URL → ${vidFilename}`);
          const downloadId = await Downloader.downloadViaChrome(videoUrl, vidPath);
          activeDownloads.set(downloadId, pin.pinId);
          await waitForDownload(downloadId);
          console.log(`[PBS] ✅ Pin ${pin.pinId}: Self-heal download COMPLETE!`);
          return;
        } catch (videoErr) {
          console.error(`[PBS] ❌ Pin ${pin.pinId}: Self-heal download ALSO failed → ${videoErr.message}`);
        }
      } else {
        console.warn(`[PBS] ⚠️ Pin ${pin.pinId}: Self-heal returned no video URL`);
      }
    }

    // Fallback: try image URL if the original download failed
    const fallbackUrl = pin.imageUrl || pin.thumbnailUrl;
    if (fallbackUrl && fallbackUrl !== url) {
      console.log(`[PBS] 📸 Pin ${pin.pinId}: Trying image fallback...`);
      try {
        const fbPath = FilenameUtil.buildPath(settings.folderName, 
          FilenameUtil.generate({ ...pin, type: 'image', isVideo: false }, index, settings.filenamePattern));
        const downloadId = await Downloader.downloadViaChrome(fallbackUrl, fbPath);
        activeDownloads.set(downloadId, pin.pinId);
        await waitForDownload(downloadId);
        console.log(`[PBS] ✅ Pin ${pin.pinId}: Image fallback complete!`);
      } catch (fallbackErr) {
        console.error(`[PBS] ❌ Pin ${pin.pinId}: Image fallback ALSO failed → ${fallbackErr.message}`);
        throw new Error(`Download failed: ${fallbackErr.message}`);
      }
    } else {
      throw new Error(`Download failed: ${err.message}`);
    }
  }
}

function waitForDownload(downloadId) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      activeDownloads.delete(downloadId);
      reject(new Error('Download timed out after 60s'));
    }, 60000);

    function listener(delta) {
      if (delta.id !== downloadId) return;

      if (delta.state) {
        if (delta.state.current === 'complete') {
          clearTimeout(timeout);
          chrome.downloads.onChanged.removeListener(listener);
          activeDownloads.delete(downloadId);
          resolve();
        } else if (delta.state.current === 'interrupted') {
          clearTimeout(timeout);
          chrome.downloads.onChanged.removeListener(listener);
          activeDownloads.delete(downloadId);
          const err = new Error(delta.error?.current || 'Download interrupted');
          err.statusCode = 0;
          reject(err);
        }
      }
    }

    chrome.downloads.onChanged.addListener(listener);
  });
}

/**
 * Ask the content script on the active Pinterest tab to fetch video URL
 * using Pinterest's internal PinResource API (with cookies).
 * This is the most reliable method because the content script has the user's session.
 * @param {string} pinId - The Pinterest pin ID
 * @returns {Promise<{videoUrl: string|null, imageUrl: string|null}|null>}
 */
async function fetchVideoUrlViaContentScript(pinId) {
  try {
    const tabs = await chrome.tabs.query({ url: ['https://*.pinterest.com/*'] });
    
    if (!tabs || tabs.length === 0) {
      console.warn(`[PBS] ⚠️ No Pinterest tab found for self-healing pin ${pinId}`);
      return null;
    }

    const targetTab = tabs.find(t => t.active) || tabs[0];
    console.log(`[PBS] 📡 Sending FETCH_VIDEO_URL to tab ${targetTab.id} for pin ${pinId}...`);

    return new Promise((resolve) => {
      const timeoutId = setTimeout(() => {
        console.warn(`[PBS] ⏰ Content script TIMEOUT for pin ${pinId}`);
        resolve(null);
      }, 3000);

      chrome.tabs.sendMessage(targetTab.id, { type: 'FETCH_VIDEO_URL', pinId }, (response) => {
        clearTimeout(timeoutId);
        if (chrome.runtime.lastError) {
          console.warn(`[PBS] ⚠️ Tab message error: ${chrome.runtime.lastError.message}`);
          resolve(null);
        } else if (response && response.ok) {
          console.log(`[PBS] ✅ Content script returned: video=${response.videoUrl ? 'YES' : 'NO'}, image=${response.imageUrl ? 'YES' : 'NO'}`);
          resolve({ videoUrl: response.videoUrl || null, imageUrl: response.imageUrl || null });
        } else {
          console.warn(`[PBS] ⚠️ Content script error: ${response?.error}`);
          resolve(null);
        }
      });
    });
  } catch (err) {
    console.error(`[PBS] ❌ fetchVideoUrlViaContentScript error:`, err);
    return null;
  }
}

function upgradeToOriginal(url) {
  if (!url) return url;
  const PINIMG_RE = /https?:\/\/i\.pinimg\.com\/([^/]+)\//;
  return url.replace(PINIMG_RE, 'https://i.pinimg.com/originals/');
}

// ─── Install / Startup ───
chrome.runtime.onInstalled.addListener(async (details) => {
  Logger.info('Extension installed:', details.reason);
  if (details.reason === 'install') {
    await Storage.saveSettings(Storage.DEFAULT_SETTINGS);
  }
  
  if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
    chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true })
      .catch(err => Logger.error('Failed to set panel behavior during install:', err));
  }
});

Logger.info('Pinterest Bulk Saver self-contained service worker loaded');
