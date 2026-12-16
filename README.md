# Pixelate (v0.7)

> **Instantly mask sensitive elements on web pages to protect your data during screen shares, live demos, and recordings.**

Pixelate is a lightweight Manifest V3 Chrome extension built for live presentations, CRM walkthroughs, customer support calls, and screen recordings. Enable protection globally across all tabs or per website, automatically redact sensitive patterns as dynamic data loads, or target entire UI classes and custom screen regions in one click.

---

## Key Features

### Global Cross-Tab Protection
- **All Tabs Mode:** Enable protection once to automatically mask open tabs, tab switches, embedded iframes (`all_frames`, `about:blank`), and newly loaded pages.
- **This Site Mode:** Restrict masking strictly to the active hostname when you only need protection on a single app.
- **Per-Site Pause Exceptions:** Quickly pause protection on a non-sensitive tab (such as presentation slides) while keeping all other tabs masked.
- **Toolbar Status Badge:** At-a-glance indicator on the extension icon (`ON` for Global, `SITE` for single-site, `OFF` when paused).

### Dynamic CRM & SPA Support
- **Early Injection (`document_start`):** Begins observing and masking before full page render to minimize data flash during navigation and tab switching.
- **Real-Time Mutation Engine:** Batched `MutationObserver` watches DOM additions, text updates (`characterData`), class/value attribute changes, open Shadow DOM roots, and scroll updates in virtualized tables.
- **Form Input Protection:** Detects and masks sensitive values inside unfocused `<input>` and `<textarea>` fields without disrupting active typing.

### Smart Scan & Custom Masking Tools
- **Smart Scan Filters:** Automatically detects and masks dynamic data with individually toggleable filters:
  - **Emails**
  - **Phone Numbers** (US & international formats)
  - **Currency / Deals** (`$`, `€`, `£`, `¥`, `₹`, `USD`, `EUR`, `GBP`, `INR`, `CAD`, `AUD`)
  - **IDs / Numbers** (4+ digit numbers & grouped sequences)
- **Same-Class Bulk Selection:** Choose **All With Same Class** in the popup **Select Target** dropdown, toggle it on the floating HUD, or right-click → **Pixelate All With Same Class** to blur every element (and future dynamically loaded rows) sharing that class.
- **Multi-Select On-Page HUD:** Click multiple elements continuously with live hover previews and press `Esc` (or click **Done**) when finished.
- **Blur Area Tool:** Click and drag to draw persistent redaction regions anywhere on a page.
- **Context Menu Actions:**
  - `Pixelate This Element`
  - `Pixelate All With Same Class`
  - `Remove Blur on This Element` (supports single elements, class rules, Smart Scan spans, and drawn area boxes)

### Masking Styles & UI
- **Gaussian Blur:** Adjustable intensity from `2px` to `30px`.
- **Solid Color:** Custom hex color picker with quick preset swatches.
- **Scramble Text:** Non-destructive `WeakMap`-backed text-node masking (`•`) that preserves child elements and page listeners.
- **Dark & Light Themes:** Material 3-inspired popup, settings page, and changelog with theme preference synced via `chrome.storage.sync`.

---

## Installation (Load Unpacked)

1. Clone or download this repository:
   ```bash
   git clone <your-repo-url>
   ```
2. Open Chrome and navigate to `chrome://extensions`.
3. Enable **Developer mode** (toggle in the top-right corner).
4. Click **Load unpacked** and select the project root folder (the folder containing `manifest.json`).
5. Pin **Pixelate** to your Chrome toolbar for quick access during screen shares.

---

## Permissions Explained

All masking runs **100% locally** in your browser—no page content is sent to any external server.

| Permission | Purpose |
| :--- | :--- |
| `storage` | Saves global settings, per-site rules, and theme preferences locally/synced in Chrome. |
| `contextMenus` | Adds right-click menu options to blur single elements, same-class groups, or remove blurs. |
| `tabs` | Syncs global protection state and toolbar badges when switching, opening, or updating tabs. |
| `scripting` | Injects masking scripts/styles into already-open tabs when protection is enabled without requiring manual page reloads. |
| `<all_urls>` | Allows protection to run consistently across any website or web app you showcase. |

---

## Project Structure

```text
.
├── index.html             # GitHub Pages landing page
├── landing/
│   ├── styles.css         # Responsive & accessible landing page styles
│   └── script.js          # Interactive CRM demo, theme toggle, FAQ & animations
├── manifest.json          # Extension manifest (MV3, v0.7)
├── background.js          # Service worker: cross-tab sync, storage migration, badges, context menus
├── content/
│   ├── content.js         # High-performance scanner, MutationObserver, HUD, class & area masking
│   └── styles.css         # Masking classes, overlays, and isolated HUD styles
├── popup/
│   ├── popup.html         # Toolbar popup UI
│   ├── popup.css          # Dark/Light M3 popup styles & animations
│   └── popup.js           # Scope/style/filter controls and tab communication
├── options/
│   ├── options.html       # Full settings & saved sites manager
│   ├── options.css        # Options page styles
│   └── options.js         # Global config & site rule management
├── changelog/
│   ├── changelog.html     # Version history (v0.0.1 – v0.7)
│   └── changelog.css      # Changelog styles
└── icons/                 # Light and dark extension icons (16, 48, 128px)
```

---

## Hosting the Landing Page on GitHub Pages

1. Push this repository to GitHub.
2. Open your repository **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select your branch (`main`), and choose **`/ (root)`** as the folder.
4. Click **Save** — GitHub Pages will publish `index.html` at `https://<username>.github.io/<repo-name>/`.

---

## Version History

See [changelog/changelog.html](changelog/changelog.html) for the full release history from `v0.0.1` to `v0.7`.

## Feedback & Issues

- Feature requests and bug reports can be submitted via the links in the extension's **Manage All Sites** (`options/options.html`) page or via GitHub Issues once published.
