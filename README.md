# Pinterest Bulk Saver

> **Select and download multiple Pinterest pins in the best available quality.**  
> Chrome Extension + Next.js Dashboard — fully client-side, privacy-first.

---

## ⚠️ Disclaimer

This tool is for downloading content you own or have permission to save.  
It does **not** bypass access controls, login requirements, DRM, or protected media.

---

## Project Structure

```
pinterset downloader/
├── extension/              ← Chrome Extension (Manifest V3)
│   ├── manifest.json
│   ├── icons/
│   ├── src/
│   │   ├── background/     Service worker & download orchestration
│   │   ├── content/        Pinterest page selection overlay
│   │   ├── core/           Extractor, queue, downloader, storage, logger
│   │   ├── ui/             Side panel, popup
│   │   └── styles/         Common, content, sidepanel CSS
│   └── tests/
│
├── website/                ← Next.js 15 App (deployable to Vercel)
│   ├── src/app/
│   │   ├── page.tsx        Landing page with hero & features
│   │   ├── dashboard/      Full dashboard with tabs
│   │   └── components/     Navbar, Footer
│   └── package.json
│
├── DESIGN.md               ← Pinterest design system (getdesign)
├── README.md
└── TESTING.md
```

---

## Features

- 🖱️ Visual pin selection with overlay checkboxes
- ⚡ Bulk download with configurable concurrency (1–8)
- 🎨 Automatic highest quality detection
- 🎬 Video pin support
- 📊 Live progress with stats & ETA
- 🔄 Smart retry with exponential backoff
- 🚫 Duplicate detection
- 📁 Organized files with customizable naming
- 📋 Export/Import pin selections as JSON
- 📜 Download history
- 🔒 100% local — no server, no tracking

---

## Quick Start

### Chrome Extension

1. Clone this repo
2. Go to `chrome://extensions/`
3. Enable **Developer Mode**
4. Click **Load Unpacked** → select the `extension/` folder
5. Pin the extension in your toolbar
6. Open Pinterest → click the extension icon

### Website (Dashboard)

```bash
cd website
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000)

### Deploy Website

```bash
cd website
npm run build  # Produces static output
# Deploy to Vercel:
npx vercel deploy
```

---

## How It Works

1. **Install** — Load the extension in Chrome
2. **Browse** — Go to any Pinterest page
3. **Select** — Click "Start Selection" in the side panel, then click pins
4. **Download** — Hit "Start Download" and watch the progress

Files save to: `Downloads/{Folder Name}/pinterest_PINID_001.jpg`

---

## Extension Permissions

| Permission | Why |
|---|---|
| `activeTab` | Inject selection overlay on Pinterest |
| `downloads` | Save files via Chrome's download manager |
| `storage` | Store settings, history, selections locally |
| `scripting` | Inject content script on Pinterest pages |
| `sidePanel` | Persistent side panel UI |
| `pinterest.com` | Read pin data from Pinterest |
| `pinimg.com` | Download from Pinterest CDN |

---

## Privacy

- 🔒 All data on your device — `chrome.storage.local`
- 🚫 No backend, no API calls
- 🚫 No analytics or telemetry
- 🚫 No credential harvesting
- ✅ Direct CDN downloads to local disk

---

## Tech Stack

| Component | Tech |
|---|---|
| Extension | Vanilla JS, Chrome Manifest V3 |
| Website | Next.js 15, TypeScript, CSS Modules |
| Design | Pinterest DESIGN.md (Inter font, warm cream palette) |
| Deployment | Vercel (website), Chrome Web Store (extension) |

---

## License

MIT — All original code. No third-party dependencies in the extension.
