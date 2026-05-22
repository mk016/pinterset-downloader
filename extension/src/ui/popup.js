/**
 * Pinterest Bulk Saver — Popup Logic
 * Minimal popup that acts as a launcher for the side panel and dashboard.
 */

(() => {
  'use strict';

  const btnOpenPanel = document.getElementById('btnOpenPanel');
  const btnDashboard = document.getElementById('btnDashboard');
  const pinCount = document.getElementById('pinCount');

  // Load current selection count
  chrome.runtime.sendMessage({ type: 'GET_SELECTED_PINS' }, (resp) => {
    if (resp?.ok) {
      pinCount.textContent = resp.pins?.length || 0;
    }
  });

  // Open side panel
  btnOpenPanel.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      }
    } catch (err) {
      console.error('Could not open side panel:', err);
    }
    window.close();
  });

  // Open side panel (dashboard button also opens side panel)
  btnDashboard.addEventListener('click', async () => {
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab) {
        await chrome.sidePanel.open({ windowId: tab.windowId });
      }
    } catch (err) {
      console.error('Could not open side panel:', err);
    }
    window.close();
  });
})();
