import Navbar from "./components/Navbar";
import Footer from "./components/Footer";
import styles from "./page.module.css";

const FEATURES = [
  {
    icon: "🖱️",
    title: "Visual Pin Selection",
    desc: "Click pins on Pinterest to select them. Overlay checkboxes appear on each pin — select one or hundreds.",
  },
  {
    icon: "⚡",
    title: "Bulk Download",
    desc: "Download multiple pins at once with configurable concurrency (1–8 parallel downloads).",
  },
  {
    icon: "🎨",
    title: "Best Quality",
    desc: "Automatically detects and downloads the highest resolution available — originals, not thumbnails.",
  },
  {
    icon: "🎬",
    title: "Video Support",
    desc: "Downloads video pins when the source is directly accessible. Shows clear errors for protected content.",
  },
  {
    icon: "📊",
    title: "Live Progress",
    desc: "Real-time progress bar with completed/failed/pending stats, download speed, and ETA.",
  },
  {
    icon: "🔄",
    title: "Smart Retry",
    desc: "Automatic retry with exponential backoff. Failed downloads are listed with reasons — retry with one click.",
  },
  {
    icon: "🚫",
    title: "Duplicate Detection",
    desc: "Skips already-downloaded pins automatically. No wasted bandwidth or duplicate files.",
  },
  {
    icon: "📁",
    title: "Organized Files",
    desc: "Clean filenames with configurable patterns. Files saved into organized subfolders.",
  },
  {
    icon: "🔒",
    title: "Privacy First",
    desc: "All data stays local. No server, no tracking, no analytics. Your data never leaves your browser.",
  },
];

const STEPS = [
  {
    num: "01",
    title: "Install Extension",
    desc: "Add Pinterest Bulk Saver to Chrome from the Web Store or load it as an unpacked extension.",
  },
  {
    num: "02",
    title: "Open Pinterest",
    desc: "Go to any Pinterest page — home feed, search results, boards, or profile.",
  },
  {
    num: "03",
    title: "Select Pins",
    desc: 'Click the extension icon to open the side panel. Hit "Start Selection" and click pins to select them.',
  },
  {
    num: "04",
    title: "Download",
    desc: 'Click "Start Download" — watch your pins download in best quality with live progress tracking.',
  },
];

export default function Home() {
  return (
    <>
      <Navbar />
      <main>
        {/* Hero */}
        <section className={styles.hero}>
          <div className={styles.heroContent}>
            <div className={styles.heroBadge}>Free Chrome Extension</div>
            <h1 className={styles.heroTitle}>
              Download Pinterest Pins
              <br />
              <span className={styles.heroAccent}>in Best Quality</span>
            </h1>
            <p className={styles.heroDesc}>
              Select multiple pins, download them all at once in the highest
              resolution available. Fast, free, and privacy-first.
            </p>
            <div className={styles.heroCtas}>
              <a href="#install" className={styles.heroBtn}>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" width="20" height="20"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Install Free — Chrome
              </a>
              <a href="/dashboard" className={styles.heroBtn2}>
                Open Dashboard →
              </a>
            </div>
            <p className={styles.heroNote}>
              Works with Chrome, Edge, Brave, and all Chromium browsers
            </p>
          </div>
          <div className={styles.heroVisual}>
            <div className={styles.mockupGrid}>
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className={styles.mockupPin} style={{ 
                  height: `${120 + (i % 3) * 40}px`,
                  animationDelay: `${i * 0.1}s`
                }}>
                  <div className={styles.mockupCheckbox}>
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3"><polyline points="20 6 9 17 4 12"/></svg>
                  </div>
                  <div className={styles.mockupBadge}>HD</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Features */}
        <section className={styles.features} id="features">
          <div className={styles.sectionContainer}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Everything You Need</h2>
              <p className={styles.sectionDesc}>
                Built for speed, quality, and simplicity. No unnecessary
                complexity.
              </p>
            </div>
            <div className={styles.featureGrid}>
              {FEATURES.map((f, i) => (
                <div key={i} className={styles.featureCard}>
                  <div className={styles.featureIcon}>{f.icon}</div>
                  <h3 className={styles.featureTitle}>{f.title}</h3>
                  <p className={styles.featureDesc}>{f.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section className={styles.howItWorks} id="how-it-works">
          <div className={styles.sectionContainer}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>How It Works</h2>
              <p className={styles.sectionDesc}>
                Four simple steps to save your favorite pins
              </p>
            </div>
            <div className={styles.stepsGrid}>
              {STEPS.map((s, i) => (
                <div key={i} className={styles.stepCard}>
                  <div className={styles.stepNum}>{s.num}</div>
                  <h3 className={styles.stepTitle}>{s.title}</h3>
                  <p className={styles.stepDesc}>{s.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Install CTA */}
        <section className={styles.installCta} id="install">
          <div className={styles.sectionContainer}>
            <div className={styles.ctaCard}>
              <h2 className={styles.ctaTitle}>Ready to Save Your Pins?</h2>
              <p className={styles.ctaDesc}>
                Install Pinterest Bulk Saver in 30 seconds. Free, open-source,
                and privacy-first.
              </p>
              <div className={styles.ctaSteps}>
                <div className={styles.ctaStep}>
                  <div className={styles.ctaStepNum}>1</div>
                  <div>
                    <strong>Download the extension</strong>
                    <p>Clone the repo or download the ZIP</p>
                  </div>
                </div>
                <div className={styles.ctaStep}>
                  <div className={styles.ctaStepNum}>2</div>
                  <div>
                    <strong>Open chrome://extensions</strong>
                    <p>Enable Developer Mode in top-right</p>
                  </div>
                </div>
                <div className={styles.ctaStep}>
                  <div className={styles.ctaStepNum}>3</div>
                  <div>
                    <strong>Load unpacked</strong>
                    <p>Select the <code>extension/</code> folder</p>
                  </div>
                </div>
              </div>
              <a href="https://github.com" className={styles.ctaBigBtn} target="_blank" rel="noopener">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" width="22" height="22"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
                Download Extension
              </a>
            </div>
          </div>
        </section>

        {/* Privacy */}
        <section className={styles.privacy}>
          <div className={styles.sectionContainer}>
            <div className={styles.privacyGrid}>
              <div className={styles.privacyItem}>
                <div className={styles.privacyIcon}>🔒</div>
                <h4>No Server</h4>
                <p>Everything runs locally in your browser. No data sent anywhere.</p>
              </div>
              <div className={styles.privacyItem}>
                <div className={styles.privacyIcon}>🚫</div>
                <h4>No Tracking</h4>
                <p>Zero analytics, zero telemetry. We don&apos;t know who you are.</p>
              </div>
              <div className={styles.privacyItem}>
                <div className={styles.privacyIcon}>🍪</div>
                <h4>No Cookie Harvesting</h4>
                <p>We never access your Pinterest credentials or cookies.</p>
              </div>
              <div className={styles.privacyItem}>
                <div className={styles.privacyIcon}>✅</div>
                <h4>Your Content Only</h4>
                <p>Downloads only what&apos;s visible in your logged-in session.</p>
              </div>
            </div>
          </div>
        </section>
      </main>
      <Footer />
    </>
  );
}
