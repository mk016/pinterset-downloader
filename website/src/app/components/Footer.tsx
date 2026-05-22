import styles from "./Footer.module.css";

export default function Footer() {
  return (
    <footer className={styles.footer}>
      <div className={styles.container}>
        <div className={styles.grid}>
          <div className={styles.col}>
            <h4 className={styles.colTitle}>Product</h4>
            <a href="#features" className={styles.colLink}>Features</a>
            <a href="#how-it-works" className={styles.colLink}>How It Works</a>
            <a href="/dashboard" className={styles.colLink}>Dashboard</a>
            <a href="#install" className={styles.colLink}>Install</a>
          </div>
          <div className={styles.col}>
            <h4 className={styles.colTitle}>Support</h4>
            <a href="#faq" className={styles.colLink}>FAQ</a>
            <a href="https://github.com" className={styles.colLink} target="_blank" rel="noopener">GitHub</a>
            <a href="#" className={styles.colLink}>Report Bug</a>
          </div>
          <div className={styles.col}>
            <h4 className={styles.colTitle}>Legal</h4>
            <a href="#" className={styles.colLink}>Privacy Policy</a>
            <a href="#" className={styles.colLink}>Terms of Use</a>
          </div>
          <div className={styles.col}>
            <h4 className={styles.colTitle}>Privacy</h4>
            <p className={styles.colText}>All data stays local on your device. No server, no tracking, no cookies harvested.</p>
          </div>
        </div>
        <div className={styles.bottom}>
          <div className={styles.brand}>
            <div className={styles.brandIcon}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            </div>
            <span>Pinterest Bulk Saver</span>
          </div>
          <p className={styles.copy}>© 2026 Pinterest Bulk Saver. This tool is for downloading content you own or have permission to save.</p>
        </div>
      </div>
    </footer>
  );
}
