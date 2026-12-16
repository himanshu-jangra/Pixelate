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

// --- Element References (Options & Changelog safe) ---
const themeToggle = document.getElementById('themeToggle');
const themeIcon = document.getElementById('themeIcon');
const optionsLogo = document.getElementById('optionsLogo');

const globalEnabledToggle = document.getElementById('globalEnabledToggle');
const maskingTypeSelect = document.getElementById('maskingTypeSelect');
const intensityField = document.getElementById('intensityField');
const colorField = document.getElementById('colorField');
const blurIntensitySlider = document.getElementById('blurIntensitySlider');
const intensityValue = document.getElementById('intensityValue');
const solidColorPicker = document.getElementById('solidColorPicker');
const colorValue = document.getElementById('colorValue');
const smartScanToggle = document.getElementById('smartScanToggle');
const patternChipsContainer = document.getElementById('patternChips');
const patternChips = Array.from(document.querySelectorAll('#patternChips .chip'));

const sitesList = document.getElementById('sites-list');
const noSitesMessage = document.getElementById('no-sites-message');
const clearAllSitesBtn = document.getElementById('clearAllSitesBtn');

let globalSettings = structuredClone(DEFAULT_GLOBAL);
let sitesMap = {};

// --- Theme Management ---
function applyTheme(theme) {
  const isLight = theme === 'light';
  document.body.classList.toggle('light-theme', isLight);
  if (themeIcon) themeIcon.textContent = isLight ? 'dark_mode' : 'light_mode';
  if (optionsLogo) optionsLogo.src = isLight ? '../icons/iconb48.png' : '../icons/icon48.png';
}

function loadTheme() {
  chrome.storage.sync.get('theme', ({ theme }) => {
    applyTheme(theme || 'dark');
  });
}

function toggleTheme() {
  const nextTheme = document.body.classList.contains('light-theme') ? 'dark' : 'light';
  applyTheme(nextTheme);
  chrome.storage.sync.set({ theme: nextTheme });
}

// --- Global Settings ---
async function loadSettings() {
  if (!globalEnabledToggle) return;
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
  renderGlobalSettings();
  renderSites();
}

function renderGlobalSettings() {
  globalEnabledToggle.checked = Boolean(globalSettings.globalEnabled);
  maskingTypeSelect.value = globalSettings.maskingType;
  blurIntensitySlider.value = globalSettings.blurIntensity;
  intensityValue.textContent = `${globalSettings.blurIntensity}px`;
  solidColorPicker.value = globalSettings.solidColor;
  colorValue.textContent = globalSettings.solidColor.toUpperCase();

  intensityField.style.display = globalSettings.maskingType === 'blur' ? 'flex' : 'none';
  colorField.style.display = globalSettings.maskingType === 'solid' ? 'flex' : 'none';

  smartScanToggle.checked = Boolean(globalSettings.smartScanEnabled);
  patternChipsContainer.classList.toggle('disabled', !globalSettings.smartScanEnabled);
  patternChips.forEach((chip) => {
    chip.classList.toggle('active', globalSettings.patterns[chip.dataset.pattern] !== false);
  });
}

async function saveGlobalSettings() {
  await chrome.storage.local.set({ [GLOBAL_KEY]: globalSettings });
}

// --- Sites List ---
function renderSites() {
  if (!sitesList) return;
  sitesList.innerHTML = '';

  const hostnames = Object.keys(sitesMap).sort();
  if (hostnames.length === 0) {
    noSitesMessage.style.display = 'block';
    clearAllSitesBtn.style.display = 'none';
    return;
  }

  noSitesMessage.style.display = 'none';
  clearAllSitesBtn.style.display = 'inline-block';

  hostnames.forEach((hostname) => {
    const site = sitesMap[hostname] || {};
    const selectorsCount = Array.isArray(site.manualBlurredSelectors)
      ? site.manualBlurredSelectors.length
      : 0;
    const areasCount = Array.isArray(site.blurredAreas) ? site.blurredAreas.length : 0;

    const li = document.createElement('li');
    li.className = 'site-entry';

    const info = document.createElement('div');
    info.className = 'site-info';

    const nameSpan = document.createElement('span');
    nameSpan.className = 'site-hostname';
    nameSpan.textContent = hostname;

    const meta = document.createElement('div');
    meta.className = 'site-meta';

    if (site.excluded) {
      const badge = document.createElement('span');
      badge.className = 'site-badge excluded';
      badge.textContent = 'Paused in Global';
      meta.appendChild(badge);
    } else if (site.enabled) {
      const badge = document.createElement('span');
      badge.className = 'site-badge enabled';
      badge.textContent = 'Site Enabled';
      meta.appendChild(badge);
    }

    const rulesText = document.createElement('span');
    rulesText.textContent = `${selectorsCount} element${selectorsCount === 1 ? '' : 's'} • ${areasCount} area${areasCount === 1 ? '' : 's'}`;
    meta.appendChild(rulesText);

    info.append(nameSpan, meta);

    const actions = document.createElement('div');
    actions.className = 'site-actions';

    if (site.excluded) {
      const resumeBtn = document.createElement('button');
      resumeBtn.type = 'button';
      resumeBtn.className = 'site-action-btn';
      resumeBtn.textContent = 'Resume';
      resumeBtn.addEventListener('click', async () => {
        sitesMap[hostname].excluded = false;
        await chrome.storage.local.set({ [SITES_KEY]: sitesMap });
        renderSites();
      });
      actions.appendChild(resumeBtn);
    }

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'delete-btn';
    deleteBtn.textContent = 'Remove';
    let confirmTimer = null;

    deleteBtn.addEventListener('click', async () => {
      if (!deleteBtn.classList.contains('confirming')) {
        deleteBtn.classList.add('confirming');
        deleteBtn.textContent = 'Confirm?';
        confirmTimer = setTimeout(() => {
          deleteBtn.classList.remove('confirming');
          deleteBtn.textContent = 'Remove';
        }, 3000);
        return;
      }
      clearTimeout(confirmTimer);
      delete sitesMap[hostname];
      await chrome.storage.local.set({ [SITES_KEY]: sitesMap });
      renderSites();
    });

    actions.appendChild(deleteBtn);
    li.append(info, actions);
    sitesList.appendChild(li);
  });
}

// --- Event Listeners ---
function bindListeners() {
  if (themeToggle) {
    themeToggle.addEventListener('click', toggleTheme);
  }

  if (!globalEnabledToggle) return;

  globalEnabledToggle.addEventListener('change', async () => {
    globalSettings.globalEnabled = globalEnabledToggle.checked;
    await saveGlobalSettings();
    if (globalSettings.globalEnabled) {
      chrome.runtime.sendMessage({ action: 'syncAllTabs' }).catch(() => {});
    }
  });

  maskingTypeSelect.addEventListener('change', async () => {
    globalSettings.maskingType = maskingTypeSelect.value;
    renderGlobalSettings();
    await saveGlobalSettings();
  });

  blurIntensitySlider.addEventListener('input', async () => {
    globalSettings.blurIntensity = Number(blurIntensitySlider.value);
    intensityValue.textContent = `${globalSettings.blurIntensity}px`;
    await saveGlobalSettings();
  });

  solidColorPicker.addEventListener('input', async () => {
    globalSettings.solidColor = solidColorPicker.value.toUpperCase();
    colorValue.textContent = globalSettings.solidColor;
    await saveGlobalSettings();
  });

  smartScanToggle.addEventListener('change', async () => {
    globalSettings.smartScanEnabled = smartScanToggle.checked;
    renderGlobalSettings();
    await saveGlobalSettings();
  });

  patternChips.forEach((chip) => {
    chip.addEventListener('click', async () => {
      const key = chip.dataset.pattern;
      globalSettings.patterns[key] = !globalSettings.patterns[key];
      renderGlobalSettings();
      await saveGlobalSettings();
    });
  });

  if (clearAllSitesBtn) {
    let clearConfirmTimer = null;
    clearAllSitesBtn.addEventListener('click', async () => {
      if (!clearAllSitesBtn.dataset.confirming) {
        clearAllSitesBtn.dataset.confirming = '1';
        clearAllSitesBtn.textContent = 'Click again to confirm';
        clearConfirmTimer = setTimeout(() => {
          delete clearAllSitesBtn.dataset.confirming;
          clearAllSitesBtn.textContent = 'Clear All Sites';
        }, 3000);
        return;
      }
      clearTimeout(clearConfirmTimer);
      delete clearAllSitesBtn.dataset.confirming;
      clearAllSitesBtn.textContent = 'Clear All Sites';
      sitesMap = {};
      await chrome.storage.local.set({ [SITES_KEY]: {} });
      renderSites();
    });
  }

  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'sync' && changes.theme) {
      applyTheme(changes.theme.newValue || 'dark');
    }
    if (areaName === 'local' && (changes[GLOBAL_KEY] || changes[SITES_KEY])) {
      loadSettings();
    }
  });
}

document.addEventListener('DOMContentLoaded', () => {
  loadTheme();
  bindListeners();
  loadSettings();
});
