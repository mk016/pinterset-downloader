/**
 * Pinterest Bulk Saver — Storage Module
 * Wraps chrome.storage.local for settings, history, and pin state.
 */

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

if (typeof globalThis !== 'undefined') globalThis.PBSStorage = Storage;
