import styles from "./Navbar.module.css";

export default function Navbar() {
  return (
    <nav className={styles.nav}>
      <div className={styles.container}>
        <a href="/" className={styles.logo}>
          <div className={styles.logoIcon}>
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M21 15v4a2 2 0 01-2 2H5a2 2 0 01-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" y1="15" x2="12" y2="3" />
            </svg>
          </div>
          <span className={styles.logoText}>Pinterest Bulk Saver</span>
        </a>

        <div className={styles.links}>
          <a href="#features" className={styles.link}>
            Features
          </a>
          <a href="#how-it-works" className={styles.link}>
            How It Works
          </a>
          <a href="/dashboard" className={styles.link}>
            Dashboard
          </a>
          <a href="#install" className={styles.ctaBtn}>
            Install Free
          </a>
        </div>
      </div>
    </nav>
  );
}
