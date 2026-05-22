/**
 * Pinterest Bulk Saver — Content Script
 * Injected into Pinterest pages to enable pin selection.
 * Handles overlay checkboxes, selection tracking, and pin data extraction.
 */

(() => {
  'use strict';

  try {

  // ─── Guard against double injection ───
  if (window.__PBS_INJECTED__) return;
  window.__PBS_INJECTED__ = true;

  // ─── State ───
  let selectionActive = false;
  const selectedPins = new Map(); // pinId -> pinData
  let observer = null;
  let floatingBadge = null;

  // ─── Pinterest CDN pattern ───
  const PINIMG_RE = /https?:\/\/i\.pinimg\.com\/([^/]+)\//;

  // Cache for video URL API calls — avoids repeated network requests for the same pin
  const videoUrlCache = new Map();

  // Helper to verify a URL is a direct MP4 file and not an HLS playlist (.m3u8) or stream segment (.ts)
  function isDirectMp4Url(url) {
    if (!url || typeof url !== 'string') return false;
    const lower = url.toLowerCase();
    if (lower.includes('.m3u8') || lower.includes('.m3u') || lower.includes('.ts')) {
      return false;
    }
    // Strip query params and hash for extension check
    const pathOnly = lower.split('?')[0].split('#')[0];
    return pathOnly.endsWith('.mp4') || (lower.includes('v.pinimg.com') && !lower.includes('/hls/') && !lower.includes('/dash/'));
  }

  // Try to convert a Pinterest HLS (.m3u8) CDN URL to a progressive (.mp4) URL.
  // Pinterest sometimes serves progressive MP4 at /mc/{quality}/ paths alongside HLS at /mc/hls/.
  // Always returns a URL string (never null) so pins always have a downloadUrl.
  function convertHlsToProgressiveMp4(url) {
    if (!url || typeof url !== 'string') return url;
    // If it's already a direct media URL, return as-is
    if (isDirectMp4Url(url)) return url;
    // If it's NOT an HLS URL and not from pinimg.com video CDN, return unchanged
    if (!url.includes('v.pinimg.com')) return url;
    if (!url.includes('.m3u8') && !url.includes('.m3u') && !url.includes('/hls/')) return url;

    // Try multiple quality variants — some work, some don't. Download will fall back on failure.
    const qualities = ['mc/720p', 'mc/480p', 'mc/360p', '720p', '480p', '360p'];
    for (const quality of qualities) {
      let mp4Url = url
        .replace(/\/mc\/hls\//, `/${quality}/`)
        .replace(/\/hls\//, `/${quality}/`)
        .replace(/\/dash\//, `/${quality}/`)
        .replace('.m3u8', '.mp4')
        .replace('.m3u', '.mp4');
      if (mp4Url !== url && isDirectMp4Url(mp4Url)) {
        return mp4Url;
      }
    }
    // No viable progressive MP4 conversion — return original URL.
    // Chrome will try to download it; if it's an unsupported HLS playlist, download fails
    // and the service worker falls back to image automatically.
    return url;
  }

  // ─── Selectors (multi-fallback, covers old + modern Pinterest) ───
  const PIN_SELECTORS = [
    '[data-test-id="CloseupMainPin"]',
    '[data-test-id="pin"]',
    '[data-test-id="pinWrapper"]',
    '[data-test-id="pinGrid"] [role="listitem"]',
    '[data-test-id="pinrep-image"]',
    '[data-grid-item="true"]',
    'div[data-test-id*="pin"]',
    '[role="listitem"] a[href*="/pin/"]',
    '[data-test-id="story-pin-image"]',
    '[data-test-id="video-display"]',
  ];

  // ─── Extraction helpers ───
  function parseSrcset(srcset) {
    if (!srcset) return [];
    return srcset.split(',').map(e => {
      const p = e.trim().split(/\s+/);
      if (p.length < 2) return null;
      const w = parseInt(p[1].replace('w', ''), 10);
      return (!p[0] || isNaN(w)) ? null : { url: p[0], width: w };
    }).filter(Boolean).sort((a, b) => b.width - a.width);
  }

  function upgradeUrl(url, size = 'originals') {
    if (!url) return url;
    return url.replace(PINIMG_RE, `https://i.pinimg.com/${size}/`);
  }

  function detectQuality(url) {
    if (!url) return 'unknown';
    const m = url.match(PINIMG_RE);
    if (!m) return 'unknown';
    const s = m[1];
    if (s === 'originals') return 'original';
    if (['1200x', '736x'].includes(s)) return 'high';
    if (['564x', '474x'].includes(s)) return 'medium';
    if (['236x', '170x', '75x75_d'].includes(s)) return 'thumbnail';
    return 'unknown';
  }

  function extractPinId(url) {
    if (!url || typeof url !== 'string') return null;
    const m = url.match(/\/pin\/([^\/\?#]+)/);
    if (!m) return null;
    const segment = m[1];
    const digits = segment.match(/(\d+)(?:\D*)$/);
    return digits ? digits[1] : null;
  }

  // ─── Find pin containers ───
  function findContainers() {
    const set = new Set();

    // Strategy 1: CSS selectors (both old and modern Pinterest)
    for (const sel of PIN_SELECTORS) {
      try {
        const els = document.querySelectorAll(sel);
        for (const el of els) {
          if (el.querySelector('img') || el.querySelector('video') || el.closest('a[href*="/pin/"]')) {
            set.add(el);
          }
        }
      } catch { /* invalid selector */ }
    }

    // Strategy 2: Structural fallback via pin links — ALWAYS run for broader coverage
    const pinLinks = document.querySelectorAll('a[href*="/pin/"]');
    for (const link of pinLinks) {
      // Skip utility links (profile pins, avatar links, etc.)
      const href = link.getAttribute('href') || '';
      if (!/\/pin\/\d+/.test(href)) continue;
      if (link.querySelector('img')) continue; // already handled by selectors above

      // Walk up to find the card/container that wraps both image + link
      let c = link.closest('[role="listitem"]') ||
              link.closest('[data-grid-item]') ||
              link.closest('[data-test-id*="pin"]') ||
              link.parentElement;

      for (let i = 0; i < 8 && c && c !== document.body; i++) {
        const hasImg = c.querySelector('img');
        const hasVid = c.querySelector('video');
        if (hasImg || hasVid) {
          // Only add if this is a reasonable container (not the entire page)
          const tag = c.tagName.toLowerCase();
          if (tag !== 'body' && tag !== 'html' && tag !== 'main' && c !== document.body.parentElement) {
            set.add(c);
          }
          break;
        }
        c = c.parentElement;
      }
    }

    // Deduplicate and filter out nested containers (keep only outermost to prevent overlap)
    const arr = Array.from(set);
    return arr.filter(el => {
      let p = el.parentElement;
      while (p && p !== document.body && p !== document.documentElement) {
        if (set.has(p)) return false;
        p = p.parentElement;
      }
      return true;
    });
  }

  // ─── Extract pin data from a container ───
  function extractPin(container) {
    try {
      // Check if we already assigned a stable ID to this container to avoid changing IDs on scroll/re-render
      let pinId = container.getAttribute('data-pbs-pin-id');
      
      const link = container.querySelector('a[href*="/pin/"]');
      let pinUrl = link ? link.href : '';
      
      if (!pinId) {
        pinId = extractPinId(pinUrl);
        // Fall back to window location if on detailed page and it's the main closeup pin
        if (!pinId && window.location.pathname.includes('/pin/')) {
          pinUrl = window.location.href;
          pinId = extractPinId(pinUrl);
        }
        if (!pinId) {
          pinId = `unknown_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        }
        // Save it on the container so it's perfectly stable!
        container.setAttribute('data-pbs-pin-id', pinId);
      }

      if (!pinUrl && window.location.pathname.includes('/pin/') && pinId === extractPinId(window.location.href)) {
        pinUrl = window.location.href;
      }

      const img = container.querySelector('img[src*="pinimg.com"]') ||
                  container.querySelector('img[srcset*="pinimg.com"]') ||
                  container.querySelector('img[data-src*="pinimg.com"]') ||
                  container.querySelector('img:not([aria-hidden="true"])') ||
                  container.querySelector('img');

      let imageUrl = '', quality = 'unknown', thumbnailUrl = '';
      if (img) {
        thumbnailUrl = img.src || img.getAttribute('data-src') || '';
        const srcset = img.getAttribute('srcset');
        const srcsetEntries = parseSrcset(srcset);
        if (srcsetEntries.length > 0) {
          imageUrl = upgradeUrl(srcsetEntries[0].url);
        } else {
          const candidate = img.src || img.getAttribute('data-src') || '';
          imageUrl = upgradeUrl(candidate);
        }
        quality = detectQuality(imageUrl);
      }

      const title = img?.alt || img?.getAttribute('aria-label') || '';
      const video = container.querySelector('video');
      let videoUrl = '', videoError = '';
      if (video) {
        const cs = video.currentSrc || video.src || '';
        const src = video.querySelector('source');
        const srcUrl = src?.src || '';
        const possibleUrls = [cs, srcUrl].filter(u => u && !u.startsWith('blob:'));
        
        const resolvedUrl = possibleUrls.map(u => convertHlsToProgressiveMp4(u)).find(u => isDirectMp4Url(u));
        if (resolvedUrl) {
          videoUrl = resolvedUrl;
        } else if (cs.startsWith('blob:') || possibleUrls.some(u => u.includes('.m3u8') || u.includes('.m3u'))) {
          videoError = 'Protected video — playlist/blob only';
        }
      }

      // Strategy: Try to extract video URL from Pinterest's embedded JSON state in the page
      if (!videoUrl && pinId) {
        const extracted = extractVideoFromPageState(pinId);
        if (extracted) {
          const converted = convertHlsToProgressiveMp4(extracted);
          if (isDirectMp4Url(converted)) {
            videoUrl = converted;
            videoError = '';
          }
        }
      }

      // If we are on this Pin's detailed page, try the video-snippet schema tag
      if (!videoUrl && pinId && window.location.pathname.includes(`/pin/${pinId}`)) {
        const videoSnippet = document.querySelector('script[data-test-id="video-snippet"]');
        if (videoSnippet) {
          try {
            const snippetData = JSON.parse(videoSnippet.textContent.trim());
            if (snippetData && snippetData.contentUrl) {
              const converted = convertHlsToProgressiveMp4(snippetData.contentUrl);
              if (isDirectMp4Url(converted)) {
                videoUrl = converted;
                videoError = '';
              }
            }
          } catch (e) { /* ignore */ }
        }
      }

      const isVideo = !!video || 
                      !!container.querySelector('[data-test-id="pinWithVideoIndicator"]') ||
                      !!container.querySelector('[data-test-id="video-duration"]') ||
                      !!container.querySelector('svg[aria-label*="video"]') ||
                      !!container.querySelector('svg[aria-label*="Video"]') ||
                      !!container.querySelector('.video-duration');

      if (!pinId && !imageUrl && !videoUrl) return null;

      // Always set downloadUrl to whatever is available.
      // If videoUrl exists (direct MP4) → downloads as video (fast).
      // If only imageUrl exists → downloads as image (fast).
      // Service worker will try to find a better video URL on download failure.
      const downloadUrl = videoUrl || imageUrl;

      if (isVideo) {
        console.log(`[PBS] 📌 Extracted VIDEO pin ${pinId}: videoUrl=${videoUrl ? videoUrl.substring(0,70)+'...' : 'NONE'}, downloadUrl=${downloadUrl.substring(0,70)}...`);
      }

      return {
        pinId: pinId || `unknown_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        pinUrl, title: title.substring(0, 200), imageUrl, imageQuality: quality,
        videoUrl, videoError, isVideo, thumbnailUrl,
        downloadUrl,
        quality: isVideo ? 'high' : quality,
        type: isVideo ? 'video' : 'image', board: '', extractedAt: Date.now()
      };
    } catch (e) {
      console.error('[PBS] Error extracting pin data:', e, container);
      return null;
    }
  }

  /**
   * Try to extract a direct MP4 video URL from Pinterest's embedded page state JSON.
   * Pinterest embeds __INITIAL_STATE__ or __PWS_DATA__ in <script> tags on many pages,
   * containing video_list objects with direct MP4 URLs.
   * @param {string} pinId - The pin ID to look for
   * @returns {string|null} Direct MP4 URL or null
   */
  function extractVideoFromPageState(pinId) {
    try {
      // Strategy 1: Look for __PWS_DATA__ (newer Pinterest SPA state)
      const pwsScripts = document.querySelectorAll('script[id="__PWS_DATA__"], script[type="application/json"]');
      for (const script of pwsScripts) {
        try {
          const data = JSON.parse(script.textContent);
          const url = findVideoUrlInJson(data, pinId);
          if (url) return url;
        } catch { /* continue */ }
      }

      // Strategy 2: Look for INITIAL_STATE
      const stateScript = document.querySelector('script#___INITIAL_STATE___');
      if (stateScript) {
        try {
          const data = JSON.parse(stateScript.textContent);
          const url = findVideoUrlInJson(data, pinId);
          if (url) return url;
        } catch { /* continue */ }
      }

      // Strategy 3: Regex scan ALL script tags for v.pinimg.com video URLs
      // ONLY safe on detailed pin page (where only one pin's video is present)
      if (window.location.pathname.includes(`/pin/${pinId}`)) {
        const allScripts = document.querySelectorAll('script');
        for (const script of allScripts) {
          const text = script.textContent || '';
          if (!text.includes(pinId)) continue;
          // Look for direct MP4 URLs in the vicinity
          const mp4Matches = text.match(/https?:\/\/v\.pinimg\.com\/videos\/[a-zA-Z0-9_\-\/]+\.mp4/gi);
          if (mp4Matches && mp4Matches.length > 0) {
            // Prefer highest quality
            const sorted = [...new Set(mp4Matches)].sort((a, b) => {
              const score = (u) => {
                if (u.includes('720p') || u.includes('v720P')) return 10;
                if (u.includes('mc/hls') || u.includes('h264')) return 5;
                return 1;
              };
              return score(b) - score(a);
            });
            return sorted[0];
          }
          // Also check escaped URLs
          const escapedMatches = text.match(/https?:\\\/\\\/v\.pinimg\.com\\\/videos\\\/[a-zA-Z0-9_\-\/]+\.mp4/gi);
          if (escapedMatches && escapedMatches.length > 0) {
            return escapedMatches[0].replace(/\\/g, '');
          }
        }
      }
    } catch (e) {
      console.error('[PBS] Error extracting video from page state:', e);
    }
    return null;
  }

  /**
   * Recursively search a JSON object for video_list entries containing MP4 URLs,
   * strictly matching the requested pinId.
   * @param {object} obj - JSON object to search
   * @param {string} pinId - Pin ID for context matching
   * @param {boolean} isTarget - True if we are inside the target pin object
   * @returns {string|null}
   */
  function findVideoUrlInJson(obj, pinId, isTarget = false) {
    if (!obj || typeof obj !== 'object') return null;

    // Check if this object itself represents the target pin
    const matchesId = obj.id === pinId || obj.pinId === pinId || obj.pin_id === pinId;
    const currentIsTarget = isTarget || matchesId;

    // If we are inside the target pin's data, extract its video
    if (currentIsTarget && obj.video_list && typeof obj.video_list === 'object') {
      const mp4Urls = [];
      for (const key of Object.keys(obj.video_list)) {
        const item = obj.video_list[key];
        if (item?.url) {
          const convertedUrl = convertHlsToProgressiveMp4(item.url);
          if (isDirectMp4Url(convertedUrl)) {
            mp4Urls.push({ url: convertedUrl, width: item.width || 0 });
          }
        }
      }
      if (mp4Urls.length > 0) {
        mp4Urls.sort((a, b) => b.width - a.width);
        return mp4Urls[0].url;
      }
    }

    // Recurse into child objects/arrays
    for (const key of Object.keys(obj)) {
      if (typeof obj[key] === 'object') {
        const nextIsTarget = currentIsTarget || (key === pinId);
        const result = findVideoUrlInJson(obj[key], pinId, nextIsTarget);
        if (result) return result;
      }
    }
    return null;
  }

  // ─── CORE FIX: Block all navigation clicks/mousedown/pointerdown during selection ───
  function blockNavigationEvents(e) {
    if (!selectionActive) return;

    // Find if this is inside a pin container
    const container = findParentPinContainer(e.target);
    if (!container) return;

    // If clicking on the PBS checkbox itself, let it through (handled separately)
    if (e.target.closest('.pbs-checkbox')) return;

    // BLOCK the navigation entirely
    e.preventDefault();
    e.stopPropagation();
    e.stopImmediatePropagation();

    // Toggle selection ONLY on completed 'click' event to prevent multiple triggers
    if (e.type === 'click') {
      const checkbox = container.querySelector('.pbs-checkbox');
      if (checkbox) {
        togglePin(container, checkbox);
      }
    }
  }

  function findParentPinContainer(el) {
    // Walk up from the clicked element to find the pin container
    let current = el;
    for (let i = 0; i < 20 && current && current !== document.body && current !== document.documentElement; i++) {
      // Our own marker — most reliable
      if (current.getAttribute && current.getAttribute('data-pbs-pin-id')) return current;
      if (current.classList && current.classList.contains('pbs-selectable')) return current;
      // Pinterest's own markers
      if (current.getAttribute) {
        const tid = current.getAttribute('data-test-id');
        if (tid === 'pin' || tid === 'pinWrapper' || tid === 'CloseupMainPin') return current;
      }
      if (current.getAttribute && current.getAttribute('data-grid-item') === 'true') return current;
      // Role-based containers
      if (current.getAttribute && current.getAttribute('role') === 'listitem' && current.querySelector('a[href*="/pin/"]')) return current;
      current = current.parentElement;
    }
    return null;
  }

  // ─── Overlay Management ───
  function injectOverlay(container) {
    if (container.querySelector('.pbs-checkbox')) return;

    // Only set position: relative if the container doesn't already have a positioned ancestor
    // that our absolute checkbox can anchor to. Avoids breaking Pinterest's grid layout.
    const pos = getComputedStyle(container).position;
    if (pos !== 'relative' && pos !== 'absolute' && pos !== 'fixed' && pos !== 'sticky') {
      // Check if any ancestor is positioned (if so, we're fine)
      let ancestor = container.parentElement;
      let hasPositionedAncestor = false;
      for (let i = 0; i < 5 && ancestor && ancestor !== document.body; i++) {
        const ap = getComputedStyle(ancestor).position;
        if (ap === 'relative' || ap === 'absolute' || ap === 'fixed' || ap === 'sticky') {
          hasPositionedAncestor = true;
          break;
        }
        ancestor = ancestor.parentElement;
      }
      if (!hasPositionedAncestor) {
        container.style.position = 'relative';
      }
    }

    // Create checkbox
    const checkbox = document.createElement('div');
    checkbox.className = 'pbs-checkbox';
    checkbox.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      togglePin(container, checkbox);
    }, true);

    container.appendChild(checkbox);
    container.classList.add('pbs-selectable');

    // Add quality badge
    const pin = extractPin(container);
    if (pin) {
      const badge = document.createElement('div');
      badge.className = 'pbs-quality-badge';
      badge.textContent = pin.type === 'video' ? '🎬 Video' : (pin.quality || 'HD');
      container.appendChild(badge);

      // Restore selected state if this pin was previously selected
      if (selectedPins.has(pin.pinId)) {
        container.classList.add('pbs-selected');
        checkbox.classList.add('pbs-checkbox--checked');
      }
    } else {
      // Fallback: container has media but extraction failed — still show checkbox + generic badge
      const hasImg = container.querySelector('img');
      const hasVid = container.querySelector('video');
      if (hasImg || hasVid) {
        const badge = document.createElement('div');
        badge.className = 'pbs-quality-badge';
        badge.textContent = hasVid ? 'Media' : 'Pin';
        container.appendChild(badge);

        // Try to restore selected state using a link-based ID
        const link = container.querySelector('a[href*="/pin/"]');
        const fid = link ? extractPinId(link.href) : null;
        if (fid && selectedPins.has(fid)) {
          container.classList.add('pbs-selected');
          checkbox.classList.add('pbs-checkbox--checked');
        }
      }
    }
  }

  function togglePin(container, checkbox) {
    const pin = extractPin(container);

    if (!pin) {
      // Fallback: try to create a minimal pin entry from the container's anchor link + image
      const link = container.querySelector('a[href*="/pin/"]');
      const img = container.querySelector('img');
      if (!link && !img) return;

      const fallbackId = link ? extractPinId(link.href) : `fallback_${Date.now()}`;
      const fallbackPin = {
        pinId: fallbackId || `unknown_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        pinUrl: link ? link.href : window.location.href,
        title: img?.alt || '',
        imageUrl: img ? upgradeUrl(img.src || img.getAttribute('data-src') || '') : '',
        imageQuality: img ? detectQuality(img.src) : 'unknown',
        thumbnailUrl: img?.src || '',
        videoUrl: '', videoError: '', isVideo: false,
        downloadUrl: img ? upgradeUrl(img.src || img.getAttribute('data-src') || '') : '',
        quality: 'unknown', type: 'image', board: '', extractedAt: Date.now()
      };

      togglePinWithData(container, checkbox, fallbackPin);
      return;
    }

    togglePinWithData(container, checkbox, pin);
  }

  function togglePinWithData(container, checkbox, pin) {
    if (selectedPins.has(pin.pinId)) {
      selectedPins.delete(pin.pinId);
      container.classList.remove('pbs-selected');
      checkbox.classList.remove('pbs-checkbox--checked');
    } else {
      selectedPins.set(pin.pinId, pin);
      container.classList.add('pbs-selected');
      checkbox.classList.add('pbs-checkbox--checked');
    }

    updateFloatingBadge();
    notifySelectionUpdate();
  }

  function notifySelectionUpdate() {
    if (!chrome.runtime || !chrome.runtime.id) {
      stopSelection();
      return;
    }
    const pins = Array.from(selectedPins.values());
    try {
      chrome.runtime.sendMessage({
        type: 'SELECTION_UPDATED',
        count: pins.length,
        pins: pins
      });
    } catch (err) {
      // Suppress connection lost logs during extension updates
    }
  }

  function processContainers() {
    const containers = findContainers();
    for (const c of containers) injectOverlay(c);
  }

  // ─── Floating Badge ───
  function createFloatingBadge() {
    if (floatingBadge) return;
    floatingBadge = document.createElement('div');
    floatingBadge.className = 'pbs-float-count';
    floatingBadge.textContent = '0 selected';
    document.body.appendChild(floatingBadge);
  }

  function updateFloatingBadge() {
    if (!floatingBadge) return;
    const count = selectedPins.size;
    floatingBadge.textContent = count === 0 ? 'Select pins' : `${count} selected`;
    floatingBadge.style.background = count > 0 ? '#e60023' : '#262622';
  }

  function removeFloatingBadge() {
    if (floatingBadge) {
      floatingBadge.remove();
      floatingBadge = null;
    }
  }

  // ─── Selection Mode Controls ───
  const BLOCKED_EVENTS = ['click', 'mousedown', 'mouseup', 'pointerdown', 'pointerup'];

  function startSelection() {
    if (selectionActive) return;
    selectionActive = true;
    document.body.classList.add('pbs-selection-mode');

    // Inject overlays on existing pins
    processContainers();

    // Create floating selection counter
    createFloatingBadge();
    updateFloatingBadge();

    // CRITICAL: Add capturing event handlers to block all possible pin navigation events
    BLOCKED_EVENTS.forEach(evt => {
      document.addEventListener(evt, blockNavigationEvents, true);
    });

    // Watch for new pins loaded via infinite scroll
    observer = new MutationObserver(() => {
      if (selectionActive) processContainers();
    });
    observer.observe(document.body, { childList: true, subtree: true });

    // Re-scan after delays to catch lazy-loaded pins (modern Pinterest SPA)
    [500, 1500, 3000].forEach(delay => {
      setTimeout(() => {
        if (selectionActive) processContainers();
      }, delay);
    });

    console.log('[PBS] Selection mode STARTED — click pins to select');
  }

  function stopSelection() {
    selectionActive = false;
    document.body.classList.remove('pbs-selection-mode');

    // Remove event blockers
    BLOCKED_EVENTS.forEach(evt => {
      document.removeEventListener(evt, blockNavigationEvents, true);
    });

    if (observer) { observer.disconnect(); observer = null; }

    // Remove all overlays
    document.querySelectorAll('.pbs-checkbox').forEach(el => el.remove());
    document.querySelectorAll('.pbs-quality-badge').forEach(el => el.remove());
    document.querySelectorAll('.pbs-selectable').forEach(el => {
      el.classList.remove('pbs-selectable', 'pbs-selected');
    });

    removeFloatingBadge();
    console.log('[PBS] Selection mode STOPPED');
  }

  function selectAllVisible() {
    const containers = findContainers();
    for (const c of containers) {
      if (!c.querySelector('.pbs-checkbox')) injectOverlay(c);
      const pin = extractPin(c);
      if (pin && !selectedPins.has(pin.pinId)) {
        selectedPins.set(pin.pinId, pin);
        c.classList.add('pbs-selected');
        const cb = c.querySelector('.pbs-checkbox');
        if (cb) cb.classList.add('pbs-checkbox--checked');
      } else if (!pin) {
        // Fallback for containers where full extraction failed
        const link = c.querySelector('a[href*="/pin/"]');
        const img = c.querySelector('img');
        if (link && img) {
          const fallbackId = extractPinId(link.href);
          if (fallbackId && !selectedPins.has(fallbackId)) {
            const fallbackPin = {
              pinId: fallbackId,
              pinUrl: link.href,
              title: img.alt || '',
              imageUrl: upgradeUrl(img.src || img.getAttribute('data-src') || ''),
              imageQuality: detectQuality(img.src),
              thumbnailUrl: img.src || '',
              videoUrl: '', videoError: '', isVideo: false,
              downloadUrl: upgradeUrl(img.src || img.getAttribute('data-src') || ''),
              quality: 'unknown', type: 'image', board: '', extractedAt: Date.now()
            };
            selectedPins.set(fallbackId, fallbackPin);
            c.classList.add('pbs-selected');
            const cb = c.querySelector('.pbs-checkbox');
            if (cb) cb.classList.add('pbs-checkbox--checked');
          }
        }
      }
    }
    updateFloatingBadge();
    notifySelectionUpdate();
  }

  function clearSelection() {
    selectedPins.clear();
    document.querySelectorAll('.pbs-selected').forEach(el => el.classList.remove('pbs-selected'));
    document.querySelectorAll('.pbs-checkbox--checked').forEach(el => el.classList.remove('pbs-checkbox--checked'));
    updateFloatingBadge();
    notifySelectionUpdate();
  }

  // ─── Message Listener ───
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    try {
      switch (msg.type) {
        case 'START_SELECTION':
          startSelection();
          sendResponse({ ok: true });
          break;
        case 'STOP_SELECTION':
          stopSelection();
          sendResponse({ ok: true });
          break;
        case 'SELECT_ALL_VISIBLE':
          selectAllVisible();
          sendResponse({ ok: true, count: selectedPins.size });
          break;
        case 'CLEAR_SELECTION':
          clearSelection();
          sendResponse({ ok: true });
          break;
        case 'GET_SELECTION':
          sendResponse({ ok: true, count: selectedPins.size, pins: Array.from(selectedPins.values()) });
          break;
        case 'PING':
          sendResponse({ ok: true, active: selectionActive, count: selectedPins.size });
          break;
        case 'FETCH_VIDEO_URL':
          // Service worker asks us to fetch video URL using Pinterest's internal API
          // We have cookies/session, so this actually works!
          fetchVideoUrlFromPinterestAPI(msg.pinId)
            .then(result => sendResponse({ ok: true, ...result }))
            .catch(err => sendResponse({ ok: false, error: err.message }));
          return true; // Keep channel open for async
        default:
          sendResponse({ ok: false, error: 'Unknown message type' });
      }
    } catch (err) {
      console.error('[PBS] Message handler error:', err);
      sendResponse({ ok: false, error: err.message });
    }
    return true;
  });

  /**
   * Helper to perform fetch with a timeout
   * @param {string} url 
   * @param {object} options 
   * @param {number} timeoutMs 
   * @returns {Promise<Response>}
   */
  async function fetchWithTimeout(url, options = {}, timeoutMs = 2000) {
    const controller = new AbortController();
    const { signal } = controller;
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...options, signal });
      clearTimeout(timeoutId);
      return response;
    } catch (err) {
      clearTimeout(timeoutId);
      throw err;
    }
  }

  /**
   * Call Pinterest's internal PinResource API to get direct video MP4 URLs.
   * This runs in the content script context which has the user's Pinterest cookies,
   * making it far more reliable than fetching from the service worker.
   * @param {string} pinId - Pinterest pin ID
   * @returns {Promise<{videoUrl: string|null, imageUrl: string|null}>}
   */
  async function fetchVideoUrlFromPinterestAPI(pinId) {
    // Return cached result if available (avoids repeated API calls for same pin)
    if (videoUrlCache.has(pinId)) {
      console.log(`[PBS] Returning cached video URL for pin ${pinId}`);
      return videoUrlCache.get(pinId);
    }

    console.log(`[PBS] Fetching video URL via Pinterest API for pin ${pinId}`);
    let videoUrl = null;
    let imageUrl = null;

    // ─── Strategy 1: Pinterest's internal PinResource API (BEST — has cookies!) ───
    try {
      console.log(`[PBS] 📡 Strategy 1: Calling PinResource API for pin ${pinId}...`);
      const apiData = encodeURIComponent(JSON.stringify({
        options: {
          id: pinId,
          field_set_key: 'detailed',
          fetch_visual_search_objects: false
        }
      }));
      const apiUrl = `${window.location.origin}/resource/PinResource/get/?source_url=/pin/${pinId}/&data=${apiData}`;
      
      const resp = await fetchWithTimeout(apiUrl, {
        credentials: 'include', // Send cookies!
        headers: {
          'Accept': 'application/json, text/javascript, */*; q=0.01',
          'X-Requested-With': 'XMLHttpRequest',
          'X-APP-VERSION': 'unknown'
        }
      }, 4000);

      if (resp.ok) {
        const json = await resp.json();
        console.log(`[PBS] ✅ PinResource API responded for pin ${pinId}`);
        const pinData = json?.resource_response?.data;
        
        if (pinData) {
          // Extract video URLs from videos.video_list
          if (pinData.videos && pinData.videos.video_list) {
            const vList = pinData.videos.video_list;
            const mp4Urls = [];
            for (const key of Object.keys(vList)) {
              const v = vList[key];
              if (v && v.url) {
                const convertedUrl = convertHlsToProgressiveMp4(v.url);
                if (isDirectMp4Url(convertedUrl)) {
                  mp4Urls.push({ url: convertedUrl, width: v.width || 0, height: v.height || 0 });
                }
              }
            }
            if (mp4Urls.length > 0) {
              mp4Urls.sort((a, b) => (b.width * b.height) - (a.width * a.height));
              videoUrl = mp4Urls[0].url;
              console.log(`[PBS] PinResource API found video: ${videoUrl} (${mp4Urls[0].width}x${mp4Urls[0].height})`);
            }
          }

          // Also try rich_summary for video
          if (!videoUrl && pinData.rich_summary && pinData.rich_summary.url) {
            const richUrl = pinData.rich_summary.url;
            const converted = convertHlsToProgressiveMp4(richUrl);
            if (isDirectMp4Url(converted)) {
              videoUrl = converted;
            }
          }

          // Also try story_pin_data for Idea Pins with video
          if (!videoUrl && pinData.story_pin_data) {
            const pages = pinData.story_pin_data.pages || [];
            for (const page of pages) {
              if (page.blocks) {
                for (const block of page.blocks) {
                  if (block.video && block.video.video_list) {
                    const vList = block.video.video_list;
                    const mp4Urls = [];
                    for (const key of Object.keys(vList)) {
                      const v = vList[key];
                      if (v && v.url) {
                        const convertedUrl = convertHlsToProgressiveMp4(v.url);
                        if (isDirectMp4Url(convertedUrl)) {
                          mp4Urls.push({ url: convertedUrl, width: v.width || 0, height: v.height || 0 });
                        }
                      }
                    }
                    if (mp4Urls.length > 0) {
                      mp4Urls.sort((a, b) => (b.width * b.height) - (a.width * a.height));
                      videoUrl = mp4Urls[0].url;
                      console.log(`[PBS] Story pin video found: ${videoUrl}`);
                    }
                  }
                }
              }
            }
          }

          // Extract best image
          if (pinData.images) {
            const imgs = pinData.images;
            imageUrl = imgs?.originals?.url || imgs?.['736x']?.url || imgs?.['564x']?.url || imgs?.['474x']?.url;
          }
          if (!imageUrl && pinData.image_large_url) {
            imageUrl = pinData.image_large_url;
          }
        }
      }
    } catch (err) {
      console.warn('[PBS] PinResource API failed:', err.message);
    }

    // ─── Strategy 2: Fetch pin detail page HTML (with cookies) and parse ───
    if (!videoUrl) {
      try {
        console.log(`[PBS] 📡 Strategy 2: Fetching pin page HTML for pin ${pinId}...`);
        const resp = await fetchWithTimeout(`${window.location.origin}/pin/${pinId}/`, {
          credentials: 'include',
          headers: { 'Accept': 'text/html' }
        }, 4000);
        if (resp.ok) {
          const html = await resp.text();
          
          // Try video-snippet schema
          const snippetMatch = html.match(/<script[^>]*data-test-id="video-snippet"[^>]*>([\s\S]*?)<\/script>/i);
          if (snippetMatch) {
            try {
              const data = JSON.parse(snippetMatch[1].trim());
              if (data?.contentUrl) {
                const converted = convertHlsToProgressiveMp4(data.contentUrl);
                if (isDirectMp4Url(converted)) {
                  videoUrl = converted;
                  console.log(`[PBS] video-snippet schema found: ${videoUrl}`);
                }
              }
            } catch {}
          }
          
          // Try OG video meta tag
          if (!videoUrl) {
            const ogMatch = html.match(/<meta[^>]+property="og:video(?::secure_url)?"[^>]+content="([^"]+)"/i);
            if (ogMatch && ogMatch[1]) {
              const cleanedUrl = ogMatch[1].replace(/&amp;/g, '&');
              const converted = convertHlsToProgressiveMp4(cleanedUrl);
              if (isDirectMp4Url(converted)) {
                videoUrl = converted;
              }
            }
          }

          // Regex scan for MP4 or HLS URLs
          if (!videoUrl) {
            const mediaRegex = /https?:\/\/v[0-9]?\.pinimg\.com\/videos\/[a-zA-Z0-9_\-\/%.]+\.(?:mp4|m3u8)/gi;
            let mediaMatches = html.match(mediaRegex);
            if (!mediaMatches) {
              // Try escaped URLs
              const escapedRegex = /https?:\\\/\\\/v[0-9]?\.pinimg\.com\\\/videos\\\/[a-zA-Z0-9_\-\/%.]+\.(?:mp4|m3u8)/gi;
              const escaped = html.match(escapedRegex);
              if (escaped) mediaMatches = escaped.map(m => m.replace(/\\\//g, '/'));
            }
            if (mediaMatches && mediaMatches.length > 0) {
              const converted = [...new Set(mediaMatches)]
                .map(u => ({ original: u, converted: convertHlsToProgressiveMp4(u) }))
                .filter(item => item.converted && isDirectMp4Url(item.converted));
              const sorted = converted.sort((a, b) => {
                const score = (u) => {
                  if (u.includes('720p') || u.includes('720w')) return 10;
                  if (u.includes('h264') || u.includes('h264')) return 7;
                  if (u.includes('480p') || u.includes('480w')) return 5;
                  return 1;
                };
                return score(b.converted) - score(a.converted);
              });
              if (sorted.length > 0) {
                videoUrl = sorted[0].converted;
                console.log(`[PBS] Regex found media URL: ${videoUrl}`);
              }
            }
          }

          // Get image from OG if missing
          if (!imageUrl) {
            const ogImg = html.match(/<meta[^>]+property="og:image"[^>]+content="([^"]+)"/i);
            if (ogImg) imageUrl = ogImg[1].replace(/&amp;/g, '&');
          }
        }
      } catch (err) {
        console.warn('[PBS] HTML fetch strategy failed:', err.message);
      }
    }

    const result = { videoUrl, imageUrl };
    // Cache the result (even if null) to avoid repeated API calls for the same pin
    videoUrlCache.set(pinId, result);
    console.log(`[PBS] Final result for pin ${pinId}: video=${videoUrl}, image=${imageUrl}`);
    return result;
  }

  console.log('[PBS] Content script loaded on', window.location.href);

  } catch (initErr) {
    console.error('[PBS] ❌ Content script crashed during init:', initErr);
  }
})();

