/**
 * Pixelate v0.7 - Background Service Worker
 * Handles global/cross-tab state synchronization, tab injection,
 * legacy storage migration, context menus, and toolbar badge status.
 */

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

function isInjectableUrl(url) {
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

function getHostname(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

async function getAllSettings() {
  const data = await chrome.storage.local.get([GLOBAL_KEY, SITES_KEY]);
  const globalSettings = {
    ...DEFAULT_GLOBAL,
    ...(data[GLOBAL_KEY] || {}),
    patterns: {
      ...DEFAULT_GLOBAL.patterns,
      ...((data[GLOBAL_KEY] && data[GLOBAL_KEY].patterns) || {})
    }
  };
  const sites = data[SITES_KEY] || {};
  return { globalSettings, sites };
}

function isTabProtectionActive(globalSettings, sites, url) {
  const hostname = getHostname(url);
  if (!hostname) return globalSettings.globalEnabled;
  const site = sites[hostname] || {};
  return globalSettings.globalEnabled ? !site.excluded : Boolean(site.enabled);
}

async function migrateStorageIfNeeded() {
  const all = await chrome.storage.local.get(null);
  const existingGlobal = all[GLOBAL_KEY] || null;
  const existingSites = all[SITES_KEY] ? { ...all[SITES_KEY] } : {};
  const legacyKeysToRemove = [];
  let migratedStyle = null;

  for (const [key, value] of Object.entries(all)) {
    if (key === GLOBAL_KEY || key === SITES_KEY) continue;
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      existingSites[key] = {
        enabled: Boolean(value.enabled),
        excluded: Boolean(value.excluded),
        manualBlurredSelectors: Array.isArray(value.manualBlurredSelectors)
          ? value.manualBlurredSelectors
          : [],
        blurredAreas: Array.isArray(value.blurredAreas) ? value.blurredAreas : []
      };
      if (!migratedStyle && (value.maskingType || value.blurIntensity || value.solidColor)) {
        migratedStyle = {
          maskingType: value.maskingType || DEFAULT_GLOBAL.maskingType,
          blurIntensity: Number(value.blurIntensity) || DEFAULT_GLOBAL.blurIntensity,
          solidColor: value.solidColor || DEFAULT_GLOBAL.solidColor
        };
      }
      legacyKeysToRemove.push(key);
    }
  }

  const nextGlobal = {
    ...DEFAULT_GLOBAL,
    ...(migratedStyle || {}),
    ...(existingGlobal || {}),
    patterns: {
      ...DEFAULT_GLOBAL.patterns,
      ...((existingGlobal && existingGlobal.patterns) || {})
    }
  };

  await chrome.storage.local.set({
    [GLOBAL_KEY]: nextGlobal,
    [SITES_KEY]: existingSites
  });

  if (legacyKeysToRemove.length > 0) {
    await chrome.storage.local.remove(legacyKeysToRemove);
  }
}

function setupContextMenus() {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: 'pixelate-element',
      title: 'Pixelate This Element',
      contexts: ['all']
    });

    chrome.contextMenus.create({
      id: 'pixelate-class',
      title: 'Pixelate All With Same Class',
      contexts: ['all']
    });

    chrome.contextMenus.create({
      id: 'pixelate-remove-element',
      title: 'Remove Blur on This Element',
      contexts: ['all']
    });
  });
}

async function ensureTabInjected(tabId, url) {
  if (!tabId || !isInjectableUrl(url)) return false;
  try {
    await chrome.tabs.sendMessage(tabId, { action: 'ping' });
    return true;
  } catch {
    try {
      await chrome.scripting.insertCSS({
        target: { tabId, allFrames: true },
        files: ['content/styles.css']
      });
      await chrome.scripting.executeScript({
        target: { tabId, allFrames: true },
        files: ['content/content.js']
      });
      return true;
    } catch {
      return false;
    }
  }
}

async function syncTab(tab) {
  if (!tab || !tab.id || !isInjectableUrl(tab.url)) return;
  const injected = await ensureTabInjected(tab.id, tab.url);
  if (!injected) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { action: 'syncState' });
  } catch {
    // Ignore tabs mid-navigation or closing
  }
}

async function syncAllTabs() {
  try {
    const tabs = await chrome.tabs.query({ url: ['http://*/*', 'https://*/*'] });
    await Promise.allSettled(tabs.map((tab) => syncTab(tab)));
  } catch {
    // Ignore query failures
  }
}

async function updateBadgeForTab(tab) {
  try {
    const { globalSettings, sites } = await getAllSettings();
    const url = tab && tab.url ? tab.url : '';
    const hostname = getHostname(url);
    const site = hostname ? sites[hostname] || {} : {};

    if (globalSettings.globalEnabled) {
      if (hostname && site.excluded) {
        await chrome.action.setBadgeText({ text: 'OFF', tabId: tab.id });
        await chrome.action.setBadgeBackgroundColor({ color: '#64748B', tabId: tab.id });
      } else {
        await chrome.action.setBadgeText({ text: 'ON', tabId: tab?.id });
        await chrome.action.setBadgeBackgroundColor({ color: '#0EA5E9', tabId: tab?.id });
      }
    } else if (hostname && site.enabled) {
      await chrome.action.setBadgeText({ text: 'SITE', tabId: tab.id });
      await chrome.action.setBadgeBackgroundColor({ color: '#10B981', tabId: tab.id });
    } else {
      await chrome.action.setBadgeText({ text: '', tabId: tab?.id });
    }
  } catch {
    // Tab may have closed
  }
}

async function updateBadgeForActiveTabs() {
  try {
    const tabs = await chrome.tabs.query({ active: true });
    await Promise.allSettled(tabs.map((tab) => updateBadgeForTab(tab)));
  } catch {
    // Ignore
  }
}

// --- Lifecycle Listeners ---
chrome.runtime.onInstalled.addListener(async () => {
  await migrateStorageIfNeeded();
  setupContextMenus();
  await updateBadgeForActiveTabs();
  const { globalSettings } = await getAllSettings();
  if (globalSettings.globalEnabled) {
    await syncAllTabs();
  }
});

chrome.runtime.onStartup.addListener(async () => {
  await migrateStorageIfNeeded();
  setupContextMenus();
  await updateBadgeForActiveTabs();
});

// --- Tab & Navigation Sync ---
chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    await updateBadgeForTab(tab);
    const { globalSettings, sites } = await getAllSettings();
    if (isTabProtectionActive(globalSettings, sites, tab.url)) {
      await syncTab(tab);
    }
  } catch {
    // Tab unavailable
  }
});

chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  if (changeInfo.status === 'loading' || changeInfo.status === 'complete' || changeInfo.url) {
    if (tab.active) {
      await updateBadgeForTab(tab);
    }
  }
  if ((changeInfo.status === 'complete' || changeInfo.url) && isInjectableUrl(tab.url)) {
    const { globalSettings, sites } = await getAllSettings();
    if (isTabProtectionActive(globalSettings, sites, tab.url)) {
      await syncTab(tab);
    }
  }
});

// --- Storage Sync Across Tabs ---
chrome.storage.onChanged.addListener(async (changes, areaName) => {
  if (areaName !== 'local') return;
  if (changes[GLOBAL_KEY] || changes[SITES_KEY]) {
    await updateBadgeForActiveTabs();
    const globalChange = changes[GLOBAL_KEY];
    const becameGloballyEnabled =
      globalChange &&
      globalChange.newValue?.globalEnabled &&
      !globalChange.oldValue?.globalEnabled;
    if (becameGloballyEnabled) {
      // Ensure any tabs that were open before install/update receive the content script
      await syncAllTabs();
    }
  }
});

// --- Context Menu Actions ---
chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (!tab || !tab.id) return;
  const injected = await ensureTabInjected(tab.id, tab.url);
  if (!injected) return;

  const targetOptions = typeof info.frameId === 'number' ? { frameId: info.frameId } : undefined;
  const action =
    info.menuItemId === 'pixelate-element'
      ? 'contextMenuClick'
      : info.menuItemId === 'pixelate-class'
        ? 'contextMenuClassClick'
        : info.menuItemId === 'pixelate-remove-element'
          ? 'contextMenuRemoveClick'
          : null;

  if (!action) return;

  try {
    await chrome.tabs.sendMessage(tab.id, { action }, targetOptions);
  } catch {
    // Fallback without frameId if frame closed
    try {
      await chrome.tabs.sendMessage(tab.id, { action });
    } catch {
      // Ignore
    }
  }
});

// --- Message Handler (from Popup / Options) ---
chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
  if (request.action === 'ensureTabInjected' && request.tabId) {
    chrome.tabs
      .get(request.tabId)
      .then((tab) => ensureTabInjected(tab.id, tab.url))
      .then((ok) => sendResponse({ ok }))
      .catch(() => sendResponse({ ok: false }));
    return true;
  }
  if (request.action === 'syncAllTabs') {
    syncAllTabs().then(() => sendResponse({ ok: true }));
    return true;
  }
});
