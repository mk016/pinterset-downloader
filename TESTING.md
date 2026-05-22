# Pinterest Bulk Saver — Testing Guide

## Automated Tests

### Unit Tests (In-Browser)
Open `tests/test-utils.html` in Chrome to run the unit test suite.

**Covered modules:**
- `FilenameUtil` — sanitization, extension extraction, pattern generation, path building
- `Extractor` — srcset parsing, URL upgrade to originals, pin ID extraction, quality detection

**Expected result:** All tests should show ✅ green with 0 failures.

---

## Manual Test Checklist

### Pre-requisites
- [ ] Extension loaded as unpacked in Chrome
- [ ] Logged into Pinterest
- [ ] On a Pinterest page (home feed, search results, or a board)

---

### 1. Basic Selection (Single Pin)
- [ ] Click extension icon → Side panel opens
- [ ] Click "Start Selection" → Checkboxes appear on pins
- [ ] Click one pin → Checkbox turns red, pin glows
- [ ] Side panel shows "1 pins selected"
- [ ] Thumbnail appears in the preview grid
- [ ] Click the pin again → Deselected, count returns to 0

### 2. Multi-Select (20 pins)
- [ ] Start selection mode
- [ ] Click "Select Visible" → All visible pins selected
- [ ] Count shows correct number
- [ ] Scroll down to load more pins
- [ ] New pins also get checkboxes (MutationObserver working)
- [ ] Select additional pins
- [ ] Verify count updates correctly

### 3. Clear Selection
- [ ] Select some pins
- [ ] Click "Clear All"
- [ ] Count goes to 0
- [ ] All checkboxes unchecked
- [ ] Thumbnail grid empty

### 4. Download — Single Image
- [ ] Select 1 image pin
- [ ] Click "Start Download"
- [ ] Progress section appears
- [ ] Progress bar fills to 100%
- [ ] "Done: 1" shown in stats
- [ ] File appears in Downloads/Pinterest Downloads/
- [ ] File has correct extension (.jpg, .png, etc.)
- [ ] File is NOT a thumbnail (check resolution)

### 5. Download — Batch (10+ pins)
- [ ] Select 10–20 pins
- [ ] Set concurrency to 3
- [ ] Click "Start Download"
- [ ] Progress updates live
- [ ] Multiple downloads happen simultaneously (check Downloads tab)
- [ ] All complete successfully
- [ ] Files have clean names: pinterest_PINID_001.jpg etc.

### 6. Download — Mixed Image/Video
- [ ] Find a page with both image and video pins
- [ ] Select a mix of both
- [ ] Start download
- [ ] Image pins download as .jpg/.png
- [ ] Video pins download as .mp4 (if source is accessible)
- [ ] Videos with blob URLs show "Cannot download" error

### 7. Cancel Download
- [ ] Select 20+ pins
- [ ] Start download
- [ ] Click "Cancel" while in progress
- [ ] Queue stops
- [ ] Already-completed files remain
- [ ] "Start Download" button re-enables

### 8. Failed Downloads
- [ ] Include pins that might fail (private boards, deleted pins)
- [ ] Start download
- [ ] Failed items appear in "Failed Downloads" section
- [ ] Each failure shows a reason
- [ ] Click "Retry Failed" → retries only failed items
- [ ] Click "Copy Report" → copies error report to clipboard

### 9. Duplicate Detection
- [ ] Download a set of pins
- [ ] Select the same pins again
- [ ] Start download
- [ ] Duplicates should be marked as "skipped"

### 10. Settings Persistence
- [ ] Change folder name to "My Pins"
- [ ] Change concurrency to 5
- [ ] Close and reopen the side panel
- [ ] Settings should persist
- [ ] Open Dashboard → same settings shown
- [ ] Save settings in Dashboard → reflected in side panel

### 11. Export/Import URLs
- [ ] Select some pins
- [ ] Click "Export JSON" → JSON file downloads
- [ ] Clear selection
- [ ] Click "Import URLs" → select the JSON file
- [ ] Pins restored from file
- [ ] Count matches

### 12. Dashboard Functions
- [ ] Open Dashboard from side panel
- [ ] Paste Pinterest URLs in text area → click "Add to Selection"
- [ ] Verify pins added
- [ ] Change filename pattern → preview updates
- [ ] View download history
- [ ] Clear history → table empties

### 13. Non-Pinterest Page
- [ ] Navigate to google.com
- [ ] Open extension → warning banner shows "Open Pinterest to start"
- [ ] Selection buttons should still be present but won't work

### 14. Slow Network Simulation
- [ ] Open Chrome DevTools → Network → Throttle to "Slow 3G"
- [ ] Select 5 pins
- [ ] Start download
- [ ] Progress should update, speed should be slow
- [ ] No crashes or hangs
- [ ] Cancel works during slow download

### 15. Error Recovery
- [ ] Start download of 10 pins
- [ ] Quickly toggle airplane mode or disable network
- [ ] Some downloads should fail with network error
- [ ] Re-enable network
- [ ] Click "Retry Failed"
- [ ] Failed items should retry and complete

---

## Edge Cases

### Filename Edge Cases
- [ ] Pin with very long title (200+ chars) → filename truncated
- [ ] Pin with special characters in title (emoji, unicode) → sanitized
- [ ] Pin with no title → uses pinId only

### DOM Edge Cases
- [ ] Pinterest redesign / different layout → fallback selectors work
- [ ] Board page → pins detected
- [ ] Search results page → pins detected
- [ ] Individual pin page → at least the main pin detected
- [ ] User profile page → pins detected

### Video Edge Cases
- [ ] Story pins → may not have downloadable video source
- [ ] Video pin with multiple quality sources → best quality selected
- [ ] GIF pins → downloaded correctly

---

## Performance Targets

| Scenario | Expected |
|---|---|
| Select 20 pins | < 1 second |
| Start download of 20 images | Queue starts immediately |
| UI responsiveness during download | No freezing, smooth progress |
| Memory usage | Stable, no leaks |

---

## Known Test Limitations

1. **Pinterest DOM changes** — If Pinterest updates their DOM structure, selectors may need updating. Check the browser console for errors.
2. **Rate limiting** — Pinterest may throttle requests during batch downloads. Lower concurrency if needed.
3. **Video availability** — Not all video pins have directly downloadable sources.
