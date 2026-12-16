const GLOBAL_KEY = 'pixelateGlobal';
const SITES_KEY = 'pixelateSites';

const DEFAULT_GLOBAL = {
  globalEnabled: false,
  maskingType: 'blur',
  blurIntensity: 8,
  solidColor: '#0F172A',
  smartScanEnabled: true,
  selectTargetMode: 'single',
  patterns: {
    email: true,
    phone: true,
    currency: true,
    number: true
  }
};

const DEFAULT_SITE = {
  enabled: false,
  excluded: false,
  manualBlurredSelectors: [],
  blurredAreas: []
};

// --- Element References ---
const themeToggle = document.getElementById('themeToggle');
const themeIcon = document.getElementById('themeIcon');
const logoImage = document.querySelector('.logo');
const heroCard = document.getElementById('heroCard');
const statusTitle = document.getElementById('statusTitle');
const statusSubtitle = document.getElementById('statusSubtitle');
const mainToggle = document.getElementById('mainToggle');
const scopeSwitch = document.querySelector('.scope-switch');
const scopeGlobalBtn = document.getElementById('scopeGlobalBtn');
const scopeSiteBtn = document.getElementById('scopeSiteBtn');
const excludeSiteBtn = document.getElementById('excludeSiteBtn');
const excludeIcon = document.getElementById('excludeIcon');
const excludeLabel = document.getElementById('excludeLabel');

const controlsWrapper = document.getElementById('controlsWrapper');
const smartScanBtn = document.getElementById('smart-scan-btn');
const selectElementBtn = document.getElementById('select-element-btn');
const selectTargetModeSelect = document.getElementById('selectTargetMode');
const areaBlurBtn = document.getElementById('area-blur-btn');
const clearBlurBtn = document.getElementById('clear-blur-btn');

const styleButtons = Array.from(document.querySelectorAll('.style-btn'));
const intensityGroup = document.getElementById('intensityGroup');
const colorGroup = document.getElementById('colorGroup');
const blurIntensitySlider = document.getElementById('blurIntensitySlider');
const intensityValue = document.getElementById('intensityValue');
const solidColorPicker = document.getElementById('solidColorPicker');
const colorHexValue = document.getElementById('colorHexValue');
const swatches = Array.from(document.querySelectorAll('.swatch'));

const smartScanToggle = document.getElementById('smartScanToggle');
const filterChipsContainer = document.getElementById('filterChips');
const filterChips = Array.from(document.querySelectorAll('.chip'));

const optionsLink = document.getElementById('options-link');
const rulesCountPill = document.getElementById('rulesCountPill');

let currentTab = null;
let hostname = '';
let isInjectable = false;
let currentScope = 'global'; // 'global' | 'site'
let globalSettings = structuredClone(DEFAULT_GLOBAL);
let sitesMap = {};

function checkInjectable(url) {
  if (typeof url !== 'string') return false;
  if (!url.startsWith('http://') && !url.startsWith('https://')) return false;
  if (
    url.startsWith('https://chrome.google.com/webstore') ||
    url.startsWith('https://chromewebstore.google.com')
  ) {
    return false;
  }
  return true;
}

// --- Initialization ---
document.addEventListener('DOMContentLoaded', async () => {
  loadTheme();

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTab = tab || null;
    isInjectable = checkInjectable(currentTab?.url);
    if (isInjectable) {
      hostname = new URL(currentTab.url).hostname;
    }
  } catch {
    currentTab = null;
    isInjectable = false;
  }

  await loadAllSettings();
  addEventListeners();
  renderUI();
});

// --- Theme Management ---
function applyTheme(theme) {
  const isLight = theme === 'light';
  document.body.classList.toggle('light-theme', isLight);
  themeIcon.textContent = isLight ? 'dark_mode' : 'light_mode';
  logoImage.src = isLight ? '../icons/iconb48.png' : '../icons/icon48.png';
}

function loadTheme() {
  chrome.storage.sync.get('theme', ({ theme }) => {
    applyTheme(theme || 'dark');
  });
}

function handleThemeToggle() {
  const nextIsLight = !document.body.classList.contains('light-theme');
  const nextTheme = nextIsLight ? 'light' : 'dark';
  applyTheme(nextTheme);
  chrome.storage.sync.set({ theme: nextTheme });
}

// --- Storage Helpers ---
async function loadAllSettings() {
  const data = await chrome.storage.local.get([GLOBAL_KEY, SITES_KEY]);
  globalSettings = {
    ...DEFAULT_GLOBAL,
    ...(data[GLOBAL_KEY] || {}),
    patterns: {
      ...DEFAULT_GLOBAL.patterns,
      ...((data[GLOBAL_KEY] && data[GLOBAL_KEY].patterns) || {})
    }
  };
  sitesMap = data[SITES_KEY] || {};

  const site = getCurrentSite();
  if (globalSettings.globalEnabled) {
    currentScope = 'global';
  } else if (isInjectable && site.enabled) {
    currentScope = 'site';
  } else {
    currentScope = 'global';
  }
}

function getCurrentSite() {
  if (!hostname) return structuredClone(DEFAULT_SITE);
  return {
    ...DEFAULT_SITE,
    ...(sitesMap[hostname] || {}),
    manualBlurredSelectors: Array.isArray(sitesMap[hostname]?.manualBlurredSelectors)
      ? sitesMap[hostname].manualBlurredSelectors
      : [],
    blurredAreas: Array.isArray(sitesMap[hostname]?.blurredAreas)
      ? sitesMap[hostname].blurredAreas
      : []
  };
}

async function saveGlobalSettings() {
  await chrome.storage.local.set({ [GLOBAL_KEY]: globalSettings });
}

async function saveCurrentSiteSettings(nextSite) {
  if (!hostname) return;
  const data = await chrome.storage.local.get([SITES_KEY]);
  const latestSites = data[SITES_KEY] || {};
  latestSites[hostname] = {
    ...DEFAULT_SITE,
    ...nextSite
  };
  sitesMap = latestSites;
  await chrome.storage.local.set({ [SITES_KEY]: latestSites });
}

// --- UI Rendering ---
function updateSliderFill() {
  const min = Number(blurIntensitySlider.min);
  const max = Number(blurIntensitySlider.max);
  const val = Number(blurIntensitySlider.value);
  const pct = ((val - min) / (max - min)) * 100;
  blurIntensitySlider.style.background = `linear-gradient(to right, var(--primary-color) 0%, var(--primary-color) ${pct}%, var(--surface-container-color) ${pct}%, var(--surface-container-color) 100%)`;
}

function renderUI() {
  const site = getCurrentSite();
  const isGlobal = currentScope === 'global';
  const isEffectiveActive = globalSettings.globalEnabled
    ? !site.excluded
    : Boolean(isInjectable && site.enabled);

  // Scope segmented switch
  scopeSwitch.classList.toggle('site-mode', !isGlobal);
  scopeGlobalBtn.classList.toggle('active', isGlobal);
  scopeSiteBtn.classList.toggle('active', !isGlobal);
  scopeSiteBtn.disabled = !isInjectable;

  // Main toggle
  mainToggle.disabled = !isGlobal && !isInjectable;
  mainToggle.checked = isGlobal ? globalSettings.globalEnabled : Boolean(isInjectable && site.enabled);

  // Hero card status
  heroCard.classList.remove('active', 'paused');
  if (globalSettings.globalEnabled) {
    if (isInjectable && site.excluded) {
      heroCard.classList.add('paused');
      statusTitle.textContent = 'Paused on This Site';
      statusSubtitle.textContent = `Global active on other tabs (${hostname})`;
    } else {
      heroCard.classList.add('active');
      statusTitle.textContent = 'Global Protection Active';
      statusSubtitle.textContent = isInjectable
        ? `Masking all tabs • ${hostname}`
        : 'Masking all web tabs & new pages';
    }
  } else if (isInjectable && site.enabled) {
    heroCard.classList.add('active');
    statusTitle.textContent = 'Site Protection Active';
    statusSubtitle.textContent = `Only active on ${hostname}`;
  } else {
    statusTitle.textContent = 'Protection Off';
    statusSubtitle.textContent = isGlobal
      ? 'Protect all tabs & newly loaded pages'
      : isInjectable
        ? `Ready for ${hostname}`
        : 'Switch to a webpage or enable Global';
  }

  // Exclude / Pause current site button (only shown when Global is ON and on an http/https tab)
  if (globalSettings.globalEnabled && isInjectable) {
    excludeSiteBtn.style.display = 'flex';
    excludeSiteBtn.classList.toggle('is-excluded', Boolean(site.excluded));
    excludeIcon.textContent = site.excluded ? 'play_circle' : 'pause_circle';
    excludeLabel.textContent = site.excluded
      ? `Resume protection on ${hostname}`
      : `Pause on ${hostname}`;
  } else {
    excludeSiteBtn.style.display = 'none';
  }

  // Controls availability
  const controlsActive = isGlobal ? globalSettings.globalEnabled : isEffectiveActive;
  controlsWrapper.classList.toggle('disabled', !controlsActive);

  // Page action buttons disabled if current tab is restricted or paused
  const pageActionsDisabled = !isInjectable || !isEffectiveActive;
  smartScanBtn.disabled = pageActionsDisabled;
  selectElementBtn.disabled = pageActionsDisabled;
  selectTargetModeSelect.disabled = pageActionsDisabled;
  selectTargetModeSelect.value = globalSettings.selectTargetMode || 'single';
  areaBlurBtn.disabled = pageActionsDisabled;
  clearBlurBtn.disabled = !isInjectable || !isEffectiveActive;

  // Masking style buttons
  styleButtons.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.type === globalSettings.maskingType);
  });

  intensityGroup.style.display = globalSettings.maskingType === 'blur' ? 'flex' : 'none';
  colorGroup.style.display = globalSettings.maskingType === 'solid' ? 'flex' : 'none';

  blurIntensitySlider.value = globalSettings.blurIntensity;
  intensityValue.textContent = `${globalSettings.blurIntensity}px`;
  updateSliderFill();

  const normalizedColor = (globalSettings.solidColor || '#0F172A').toUpperCase();
  solidColorPicker.value = normalizedColor;
  colorHexValue.textContent = normalizedColor;
  swatches.forEach((swatch) => {
    swatch.classList.toggle('active', swatch.dataset.color.toUpperCase() === normalizedColor);
  });

  // Smart Scan filters
  smartScanToggle.checked = Boolean(globalSettings.smartScanEnabled);
  filterChipsContainer.classList.toggle('disabled', !globalSettings.smartScanEnabled);
  filterChips.forEach((chip) => {
    const key = chip.dataset.pattern;
    chip.classList.toggle('active', globalSettings.patterns[key] !== false);
  });

  // Site rule count badge
  const rulesCount = site.manualBlurredSelectors.length + site.blurredAreas.length;
  if (isInjectable && rulesCount > 0) {
    rulesCountPill.style.display = 'inline-block';
    rulesCountPill.textContent = `${rulesCount}`;
  } else {
    rulesCountPill.style.display = 'none';
  }
}

// --- Event Listeners ---
function addEventListeners() {
  themeToggle.addEventListener('click', handleThemeToggle);

  mainToggle.addEventListener('change', async () => {
    if (currentScope === 'global') {
      globalSettings.globalEnabled = mainToggle.checked;
      await saveGlobalSettings();
      if (globalSettings.globalEnabled) {
        chrome.runtime.sendMessage({ action: 'syncAllTabs' }).catch(() => {});
      }
    } else if (isInjectable) {
      const site = getCurrentSite();
      site.enabled = mainToggle.checked;
      if (site.enabled) site.excluded = false;
      await saveCurrentSiteSettings(site);
      if (site.enabled && currentTab?.id) {
        await sendMessageToCurrentTab('syncState');
      }
    }
    renderUI();
  });

  scopeGlobalBtn.addEventListener('click', async () => {
    if (currentScope === 'global') return;
    const site = getCurrentSite();
    currentScope = 'global';
    if (!globalSettings.globalEnabled && isInjectable && site.enabled) {
      globalSettings.globalEnabled = true;
      await saveGlobalSettings();
      chrome.runtime.sendMessage({ action: 'syncAllTabs' }).catch(() => {});
    }
    renderUI();
  });

  scopeSiteBtn.addEventListener('click', async () => {
    if (!isInjectable || currentScope === 'site') return;
    currentScope = 'site';
    if (globalSettings.globalEnabled) {
      const site = getCurrentSite();
      site.enabled = !site.excluded;
      site.excluded = false;
      globalSettings.globalEnabled = false;
      await saveCurrentSiteSettings(site);
      await saveGlobalSettings();
    }
    renderUI();
  });

  excludeSiteBtn.addEventListener('click', async () => {
    if (!isInjectable) return;
    const site = getCurrentSite();
    site.excluded = !site.excluded;
    await saveCurrentSiteSettings(site);
    renderUI();
  });

  styleButtons.forEach((btn) => {
    btn.addEventListener('click', async () => {
      globalSettings.maskingType = btn.dataset.type;
      await saveGlobalSettings();
      renderUI();
    });
  });

  blurIntensitySlider.addEventListener('input', async () => {
    globalSettings.blurIntensity = Number(blurIntensitySlider.value);
    intensityValue.textContent = `${globalSettings.blurIntensity}px`;
    updateSliderFill();
    await saveGlobalSettings();
  });

  solidColorPicker.addEventListener('input', async () => {
    globalSettings.solidColor = solidColorPicker.value.toUpperCase();
    colorHexValue.textContent = globalSettings.solidColor;
    swatches.forEach((s) =>
      s.classList.toggle('active', s.dataset.color.toUpperCase() === globalSettings.solidColor)
    );
    await saveGlobalSettings();
  });

  swatches.forEach((swatch) => {
    swatch.addEventListener('click', async () => {
      globalSettings.solidColor = swatch.dataset.color.toUpperCase();
      await saveGlobalSettings();
      renderUI();
    });
  });

  smartScanToggle.addEventListener('change', async () => {
    globalSettings.smartScanEnabled = smartScanToggle.checked;
    await saveGlobalSettings();
    renderUI();
  });

  filterChips.forEach((chip) => {
    chip.addEventListener('click', async () => {
      const key = chip.dataset.pattern;
      globalSettings.patterns[key] = !globalSettings.patterns[key];
      await saveGlobalSettings();
      renderUI();
    });
  });

  smartScanBtn.addEventListener('click', () => sendMessageAndClose('triggerSmartScan'));
  selectElementBtn.addEventListener('click', () => sendMessageAndClose('toggleSelectMode'));
  selectTargetModeSelect.addEventListener('change', async () => {
    globalSettings.selectTargetMode = selectTargetModeSelect.value;
    await saveGlobalSettings();
  });
  areaBlurBtn.addEventListener('click', () => sendMessageAndClose('startAreaBlur'));
  clearBlurBtn.addEventListener('click', async () => {
    await sendMessageToCurrentTab('clearAllBlurs');
    const site = getCurrentSite();
    site.manualBlurredSelectors = [];
    site.blurredAreas = [];
    sitesMap[hostname] = site;
    renderUI();
  });

  optionsLink.addEventListener('click', (e) => {
    e.preventDefault();
    chrome.runtime.openOptionsPage();
  });
}

// --- Communication ---
async function sendMessageToCurrentTab(action, payload = {}) {
  if (!currentTab?.id || !isInjectable) return;
  try {
    await chrome.runtime.sendMessage({ action: 'ensureTabInjected', tabId: currentTab.id });
    await chrome.tabs.sendMessage(currentTab.id, { action, ...payload });
  } catch {
    // Ignore restricted/closing tabs
  }
}

async function sendMessageAndClose(action, payload = {}) {
  await sendMessageToCurrentTab(action, payload);
  window.close();
}
