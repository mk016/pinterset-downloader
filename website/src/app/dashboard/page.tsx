"use client";

import { useState } from "react";
import Navbar from "../components/Navbar";
import Footer from "../components/Footer";
import styles from "./dashboard.module.css";

interface PinItem {
  pinId: string;
  pinUrl: string;
  downloadUrl: string;
  title: string;
  type: string;
  quality: string;
}

export default function DashboardPage() {
  const [urlInput, setUrlInput] = useState("");
  const [pins, setPins] = useState<PinItem[]>([]);
  const [settings, setSettings] = useState({
    folderName: "Pinterest Downloads",
    concurrency: 3,
    retryCount: 2,
    filenamePattern: "pinterest_{pinId}_{index}",
    quality: "original",
  });
  const [activeTab, setActiveTab] = useState<"pins" | "settings" | "history">("pins");

  function extractPinId(url: string): string | null {
    const m = url.match(/\/pin\/(\d+)/);
    return m ? m[1] : null;
  }

  function addUrls() {
    if (!urlInput.trim()) return;
    const lines = urlInput.split("\n").map((l) => l.trim()).filter(Boolean);
    const newPins: PinItem[] = lines.map((url, i) => ({
      pinId: extractPinId(url) || `manual_${Date.now()}_${i}`,
      pinUrl: url,
      downloadUrl: url,
      title: "",
      type: "image",
      quality: "unknown",
    }));
    const existingIds = new Set(pins.map((p) => p.pinId));
    const unique = newPins.filter((p) => !existingIds.has(p.pinId));
    setPins([...pins, ...unique]);
    setUrlInput("");
  }

  function removePin(pinId: string) {
    setPins(pins.filter((p) => p.pinId !== pinId));
  }

  function clearPins() {
    setPins([]);
  }

  function exportPins() {
    const data = JSON.stringify(pins, null, 2);
    const blob = new Blob([data], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "pinterest_selection.json";
    a.click();
    URL.revokeObjectURL(url);
  }

  function importPins(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((text) => {
      try {
        const imported = JSON.parse(text);
        if (Array.isArray(imported)) {
          const existingIds = new Set(pins.map((p) => p.pinId));
          const unique = imported.filter((p: PinItem) => !existingIds.has(p.pinId));
          setPins([...pins, ...unique]);
        }
      } catch {
        alert("Invalid JSON file");
      }
    });
    e.target.value = "";
  }

  const filenamePreview = settings.filenamePattern
    .replace(/\{pinId\}/g, "839201743")
    .replace(/\{title\}/g, "sunset_photo")
    .replace(/\{board\}/g, "travel")
    .replace(/\{index\}/g, "001")
    .replace(/\{ext\}/g, "jpg")
    .replace(/\{quality\}/g, "original");

  return (
    <>
      <Navbar />
      <main className={styles.dash}>
        {/* Header */}
        <div className={styles.header}>
          <div>
            <h1 className={styles.title}>Dashboard</h1>
            <p className={styles.subtitle}>
              Manage your pins, settings, and download history
            </p>
          </div>
          <div className={styles.headerBadge}>
            <span className={styles.badgeCount}>{pins.length}</span> pins
          </div>
        </div>

        {/* Tabs */}
        <div className={styles.tabs}>
          {(["pins", "settings", "history"] as const).map((tab) => (
            <button
              key={tab}
              className={`${styles.tab} ${activeTab === tab ? styles.tabActive : ""}`}
              onClick={() => setActiveTab(tab)}
            >
              {tab === "pins" && "📌 Pins"}
              {tab === "settings" && "⚙️ Settings"}
              {tab === "history" && "📜 History"}
            </button>
          ))}
        </div>

        {/* Tab Content */}
        {activeTab === "pins" && (
          <div className={styles.tabContent}>
            {/* URL Input */}
            <div className={styles.card}>
              <h3 className={styles.cardTitle}>Add URLs Manually</h3>
              <textarea
                className={styles.textarea}
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={"Paste Pinterest URLs here (one per line)\nhttps://www.pinterest.com/pin/123456/"}
                rows={4}
              />
              <div className={styles.cardActions}>
                <button className={styles.btnPrimary} onClick={addUrls}>
                  Add to Selection
                </button>
                <button className={styles.btnSecondary} onClick={() => setUrlInput("")}>
                  Clear
                </button>
              </div>
            </div>

            {/* Selected Pins */}
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>
                  Selected Pins ({pins.length})
                </h3>
                <div className={styles.cardActions}>
                  <button className={styles.btnSecondary} onClick={exportPins}>
                    Export JSON
                  </button>
                  <label className={styles.btnSecondary} style={{ cursor: "pointer" }}>
                    Import
                    <input type="file" accept=".json" onChange={importPins} style={{ display: "none" }} />
                  </label>
                  <button className={styles.btnGhost} onClick={clearPins}>
                    Clear All
                  </button>
                </div>
              </div>

              {pins.length === 0 ? (
                <div className={styles.empty}>
                  <p>No pins selected yet.</p>
                  <p className={styles.emptyHint}>
                    Use the extension on Pinterest or paste URLs above.
                  </p>
                </div>
              ) : (
                <div className={styles.pinList}>
                  {pins.map((pin) => (
                    <div key={pin.pinId} className={styles.pinItem}>
                      <div className={styles.pinInfo}>
                        <span className={styles.pinId}>{pin.pinId}</span>
                        <span className={styles.pinType}>{pin.type}</span>
                        <span className={styles.pinQuality}>{pin.quality}</span>
                      </div>
                      <span className={styles.pinUrl}>{pin.pinUrl}</span>
                      <button
                        className={styles.pinRemove}
                        onClick={() => removePin(pin.pinId)}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {activeTab === "settings" && (
          <div className={styles.tabContent}>
            <div className={styles.card}>
              <h3 className={styles.cardTitle}>Download Settings</h3>
              <div className={styles.settingsGrid}>
                <div className={styles.settingItem}>
                  <label className={styles.label}>Save Folder Name</label>
                  <input
                    className={styles.input}
                    value={settings.folderName}
                    onChange={(e) => setSettings({ ...settings, folderName: e.target.value })}
                    placeholder="Pinterest Downloads"
                  />
                </div>

                <div className={styles.settingItem}>
                  <label className={styles.label}>
                    Concurrent Downloads: <strong>{settings.concurrency}</strong>
                  </label>
                  <input
                    type="range"
                    className={styles.range}
                    min={1}
                    max={8}
                    value={settings.concurrency}
                    onChange={(e) => setSettings({ ...settings, concurrency: Number(e.target.value) })}
                  />
                </div>

                <div className={styles.settingItem}>
                  <label className={styles.label}>
                    Max Retries: <strong>{settings.retryCount}</strong>
                  </label>
                  <input
                    type="range"
                    className={styles.range}
                    min={0}
                    max={5}
                    value={settings.retryCount}
                    onChange={(e) => setSettings({ ...settings, retryCount: Number(e.target.value) })}
                  />
                </div>

                <div className={styles.settingItem}>
                  <label className={styles.label}>Filename Pattern</label>
                  <input
                    className={styles.input}
                    value={settings.filenamePattern}
                    onChange={(e) => setSettings({ ...settings, filenamePattern: e.target.value })}
                    placeholder="pinterest_{pinId}_{index}"
                  />
                  <div className={styles.preview}>
                    Preview: {filenamePreview}.jpg
                  </div>
                </div>

                <div className={styles.settingItem}>
                  <label className={styles.label}>Quality Preference</label>
                  <select
                    className={styles.input}
                    value={settings.quality}
                    onChange={(e) => setSettings({ ...settings, quality: e.target.value })}
                  >
                    <option value="original">Original (Best)</option>
                    <option value="high">High</option>
                    <option value="medium">Medium</option>
                  </select>
                </div>
              </div>

              <div className={styles.cardActions} style={{ marginTop: 24 }}>
                <button className={styles.btnPrimary}>Save Settings</button>
              </div>

              <p className={styles.settingsNote}>
                💡 Settings are saved to your browser&apos;s local storage via the extension.
                Changes here apply when the extension is installed.
              </p>
            </div>
          </div>
        )}

        {activeTab === "history" && (
          <div className={styles.tabContent}>
            <div className={styles.card}>
              <div className={styles.cardHeader}>
                <h3 className={styles.cardTitle}>Download History</h3>
                <button className={styles.btnGhost}>Clear History</button>
              </div>
              <div className={styles.empty}>
                <p>No download history available.</p>
                <p className={styles.emptyHint}>
                  Download history is stored locally via the Chrome extension.
                  Install the extension and start downloading to see history here.
                </p>
              </div>
            </div>
          </div>
        )}
      </main>
      <Footer />
    </>
  );
}
