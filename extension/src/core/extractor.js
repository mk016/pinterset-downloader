/**
 * Pinterest Bulk Saver — Extractor Module
 * Parses Pinterest DOM to extract pin data, images, videos.
 * Uses multiple fallback selectors for resilience.
 */

const Extractor = (() => {
  // Pinterest CDN size segments ordered by quality (best first)
  const QUALITY_SIZES = ['originals', '1200x', '736x', '564x', '474x', '236x', '170x', '75x75_d'];
  
  // Known Pinterest CDN patterns
  const PINIMG_PATTERN = /https?:\/\/i\.pinimg\.com\/([^\/]+)\//;

  /**
   * Parse an srcset string into sorted array of {url, width}
   * @param {string} srcset - srcset attribute value
   * @returns {Array<{url: string, width: number}>} Sorted by width descending
   */
  function parseSrcset(srcset) {
    if (!srcset || typeof srcset !== 'string') return [];
    
    return srcset
      .split(',')
      .map(entry => {
        const parts = entry.trim().split(/\s+/);
        if (parts.length < 2) return null;
        const url = parts[0];
        const descriptor = parts[1];
        const width = parseInt(descriptor.replace('w', ''), 10);
        if (!url || isNaN(width)) return null;
        return { url, width };
      })
      .filter(Boolean)
      .sort((a, b) => b.width - a.width);
  }

  /**
   * Upgrade a Pinterest CDN URL to the best available quality
   * Replaces the size segment in the URL path
   * @param {string} url - Original pinimg URL
   * @param {string} targetSize - Target size segment (default: 'originals')
   * @returns {string} Upgraded URL
   */
  function upgradeToOriginal(url, targetSize = 'originals') {
    if (!url || typeof url !== 'string') return url;
    const match = url.match(PINIMG_PATTERN);
    if (!match) return url;
    return url.replace(PINIMG_PATTERN, `https://i.pinimg.com/${targetSize}/`);
  }

  /**
   * Get the best image URL from an img element
   * @param {HTMLImageElement} img - Image element
   * @returns {{url: string, quality: string}} Best URL and quality label
   */
  function getBestImageUrl(img) {
    if (!img) return { url: '', quality: 'unknown' };

    // Strategy 1: Parse srcset for highest resolution
    const srcsetEntries = parseSrcset(img.getAttribute('srcset'));
    if (srcsetEntries.length > 0) {
      const bestSrcset = srcsetEntries[0].url;
      const upgraded = upgradeToOriginal(bestSrcset);
      return { url: upgraded, quality: detectQuality(upgraded) };
    }

    // Strategy 2: Use src and try to upgrade
    const src = img.src || img.getAttribute('src') || '';
    if (src && src.includes('pinimg.com')) {
      const upgraded = upgradeToOriginal(src);
      return { url: upgraded, quality: detectQuality(upgraded) };
    }

    // Strategy 3: Check data attributes
    const dataSrc = img.getAttribute('data-src') || img.getAttribute('data-pin-media') || '';
    if (dataSrc) {
      const upgraded = upgradeToOriginal(dataSrc);
      return { url: upgraded, quality: detectQuality(upgraded) };
    }

    // Fallback
    return { url: src, quality: 'unknown' };
  }

  /**
   * Detect quality level from a Pinterest CDN URL
   * @param {string} url - pinimg URL
   * @returns {string} Quality label
   */
  function detectQuality(url) {
    if (!url) return 'unknown';
    const match = url.match(PINIMG_PATTERN);
    if (!match) return 'unknown';
    
    const size = match[1];
    if (size === 'originals') return 'original';
    if (['1200x', '736x'].includes(size)) return 'high';
    if (['564x', '474x'].includes(size)) return 'medium';
    if (['236x', '170x', '75x75_d'].includes(size)) return 'thumbnail';
    return 'unknown';
  }

  /**
   * Extract pin ID from a Pinterest URL
   * @param {string} url - Pinterest URL containing /pin/12345/
   * @returns {string|null} Pin ID or null
   */
  function extractPinId(url) {
    if (!url || typeof url !== 'string') return null;
    const m = url.match(/\/pin\/([^\/\?#]+)/);
    if (!m) return null;
    const segment = m[1];
    const digits = segment.match(/(\d+)(?:\D*)$/);
    return digits ? digits[1] : null;
  }

  /**
   * Get video sources from a video element
   * @param {HTMLVideoElement} video - Video element
   * @returns {{url: string, quality: string, type: string}|null}
   */
  function getVideoSource(video) {
    if (!video) return null;

    // Check currentSrc first (what's actually playing)
    const currentSrc = video.currentSrc;
    if (currentSrc && !currentSrc.startsWith('blob:')) {
      return { url: currentSrc, quality: 'high', type: 'video' };
    }

    // Check src attribute
    const src = video.src || video.getAttribute('src');
    if (src && !src.startsWith('blob:')) {
      return { url: src, quality: 'high', type: 'video' };
    }

    // Check <source> child elements
    const sources = video.querySelectorAll('source');
    let bestSource = null;
    for (const source of sources) {
      const srcUrl = source.src || source.getAttribute('src');
      if (srcUrl && !srcUrl.startsWith('blob:')) {
        // Prefer mp4 over webm
        const type = source.getAttribute('type') || '';
        if (!bestSource || type.includes('mp4')) {
          bestSource = { url: srcUrl, quality: 'high', type: 'video' };
        }
      }
    }

    if (bestSource) return bestSource;

    // Only blob URLs available — cannot download
    if (currentSrc?.startsWith('blob:') || src?.startsWith('blob:')) {
      return { url: '', quality: 'unknown', type: 'video', error: 'Protected video — blob URL only' };
    }

    return null;
  }

  /**
   * Find pin containers in the current page using multiple strategies
   * @returns {NodeList|Array<Element>} Array of pin container elements
   */
  function findPinContainers() {
    const set = new Set();
    
    // Add selectors
    const selectors = [
      '[data-test-id="CloseupMainPin"]',
      '[data-test-id="pinWrapper"]',
      '[data-test-id="pin"]',
      '[data-test-id="pinGrid"] [role="listitem"]'
    ];
    for (const sel of selectors) {
      const els = document.querySelectorAll(sel);
      for (const el of els) {
        set.add(el);
      }
    }

    // Structural fallback: only run if no specific selectors matched, to prevent picking up huge layout wrappers
    if (set.size === 0) {
      // Structural fallback: find links to /pin/ and walk up
      const pinLinks = document.querySelectorAll('a[href*="/pin/"]');
      for (const link of pinLinks) {
        let container = link.parentElement;
        for (let i = 0; i < 3 && container; i++) {
          if (container.querySelector('img')) {
            set.add(container);
            break;
          }
          container = container.parentElement;
        }
      }

      // Find all images from pinimg.com CDN
      const pinImages = document.querySelectorAll('img[src*="pinimg.com"]');
      for (const img of pinImages) {
        let container = img.parentElement;
        for (let i = 0; i < 4 && container; i++) {
          const link = container.querySelector('a[href*="/pin/"]');
          if (link) {
            set.add(container);
            break;
          }
          container = container.parentElement;
        }
      }
    }

    // Deduplicate and filter out nested containers to prevent overlap
    const arr = Array.from(set);
    return arr.filter(el => {
      let p = el.parentElement;
      while (p && p !== document.body) {
        if (set.has(p)) return false;
        p = p.parentElement;
      }
      return true;
    });
  }

  /**
   * Extract all data from a single pin container element
   * @param {Element} container - Pin container DOM element
   * @returns {object|null} Pin data object
   */
  function extractPinData(container) {
    if (!container) return null;

    try {
      // Check if we already assigned a stable ID to this container to avoid changing IDs on scroll/re-render
      let pinId = container.getAttribute('data-pbs-pin-id');
      
      const pinLink = container.querySelector('a[href*="/pin/"]');
      let pinUrl = pinLink ? pinLink.href : '';

      if (!pinId) {
        pinId = extractPinId(pinUrl);
        if (!pinId && typeof window !== 'undefined' && window.location.pathname.includes('/pin/')) {
          pinUrl = window.location.href;
          pinId = extractPinId(pinUrl);
        }
        if (!pinId) {
          pinId = `unknown_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`;
        }
        container.setAttribute('data-pbs-pin-id', pinId);
      }

      if (!pinUrl && typeof window !== 'undefined' && window.location.pathname.includes('/pin/') && pinId === extractPinId(window.location.href)) {
        pinUrl = window.location.href;
      }

      // Find the image
      const img = container.querySelector('img[src*="pinimg.com"]') ||
                  container.querySelector('img[srcset*="pinimg.com"]') ||
                  container.querySelector('img');

      // Get best image URL
      const imageData = getBestImageUrl(img);

      // Try to get title/alt text
      const title = img?.alt || 
                    img?.getAttribute('aria-label') || 
                    container.querySelector('[title]')?.title ||
                    '';

      // Check for video
      const video = container.querySelector('video');
      const videoData = getVideoSource(video);

      // Get thumbnail (the currently displayed smaller image)
      const thumbnailUrl = img?.src || '';

      // Determine if this is a video pin
      const isVideo = !!video || !!container.querySelector('[data-test-id="pinWithVideoIndicator"]') ||
                      !!container.querySelector('svg[aria-label*="video"]');

      if (!pinId && !imageData.url && !videoData?.url) {
        return null; // Not enough data
      }

      return {
        pinId: pinId || `unknown_${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
        pinUrl: pinUrl || '',
        title: title.substring(0, 200),
        imageUrl: imageData.url,
        imageQuality: imageData.quality,
        videoUrl: videoData?.url || '',
        videoError: videoData?.error || '',
        isVideo: isVideo,
        thumbnailUrl: thumbnailUrl,
        downloadUrl: videoData?.url || imageData.url,
        quality: videoData ? (videoData.error ? 'unavailable' : videoData.quality) : imageData.quality,
        type: isVideo ? 'video' : 'image',
        board: '', // Will be populated if available
        extractedAt: Date.now()
      };
    } catch (err) {
      console.error('[PBS] Error extracting pin data:', err);
      return null;
    }
  }

  /**
   * Extract all visible pins from the current page
   * @returns {Array<object>} Array of pin data objects
   */
  function extractAllVisiblePins() {
    const containers = findPinContainers();
    const pins = [];
    const seenIds = new Set();

    for (const container of containers) {
      const pin = extractPinData(container);
      if (pin && !seenIds.has(pin.pinId)) {
        seenIds.add(pin.pinId);
        pins.push(pin);
      }
    }

    return pins;
  }

  return {
    parseSrcset,
    upgradeToOriginal,
    getBestImageUrl,
    detectQuality,
    extractPinId,
    getVideoSource,
    findPinContainers,
    extractPinData,
    extractAllVisiblePins
  };
})();

if (typeof globalThis !== 'undefined') {
  globalThis.PBSExtractor = Extractor;
}
