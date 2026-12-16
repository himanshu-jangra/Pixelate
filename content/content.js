/**
 * Pixelate v0.7 - High-Performance Global Content Script
 * Runs at document_start to prevent data flash, supports global cross-tab
 * protection, Shadow DOM, SPAs, form inputs, class-wide masking, and batched MutationObserver.
 */
(() => {
  if (window.__PIXELATE_INITIALIZED__) return;
  window.__PIXELATE_INITIALIZED__ = true;

  const GLOBAL_KEY = 'pixelateGlobal';
  const SITES_KEY = 'pixelateSites';
  const hostname = window.location.hostname || '';
  const isTopFrame = window === window.top;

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

  const PATTERN_DEFS = [
    {
      key: 'email',
      regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g
    },
    {
      key: 'phone',
      regex: /(?:\+\d{1,3}[-.\s]?)?(?:\(\d{2,4}\)[-.\s]?\d{3,4}[-.\s]?\d{3,4}|\b\d{3}[-.\s]\d{3,4}[-.\s]\d{4}\b|\+\d{1,3}[-.\s]?\d{2,5}[-.\s]?\d{3,5}(?:[-.\s]?\d{3,5})?)/g
    },
    {
      key: 'currency',
      regex: /(?:[$€£¥₹]|(?:USD|EUR|GBP|INR|CAD|AUD)\s?)\s?(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?\b|\b(?:\d{1,3}(?:,\d{2,3})+|\d+)(?:\.\d{1,2})?\s?(?:USD|EUR|GBP|INR|CAD|AUD)\b/g
    },
    {
      key: 'number',
      regex: /\b\d{4,}(?:[-.\s]\d{4,})*\b/g
    }
  ];

  const SKIP_TAGS = new Set([
    'SCRIPT',
    'STYLE',
    'NOSCRIPT',
    'TEMPLATE',
    'TEXTAREA',
    'INPUT',
    'SELECT',
    'OPTION',
    'SVG',
    'CANVAS',
    'VIDEO',
    'AUDIO',
    'IFRAME',
    'OBJECT',
    'EMBED'
  ]);

  const IGNORED_INPUT_TYPES = new Set([
    'hidden',
    'checkbox',
    'radio',
    'button',
    'submit',
    'reset',
    'file',
    'password',
    'range',
    'color'
  ]);

  const PIXELATE_CLASS_PREFIX = 'pixelate-';

  const SHADOW_CSS = `
    .pixelate-wrapper { display: inline !important; border-radius: 3px !important; }
    .pixelate-blurred { filter: blur(var(--pixelate-blur-intensity, 8px)) !important; transition: filter 0.16s cubic-bezier(0.2, 0, 0, 1) !important; }
    .pixelate-solid, .pixelate-solid * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }
    .pixelate-solid { background-color: var(--pixelate-solid-color, #0f172a) !important; border-radius: 4px !important; }
    .pixelate-solid img, .pixelate-solid svg, .pixelate-solid video, .pixelate-solid canvas { opacity: 0 !important; }
    .pixelate-hover-target { outline: 2px solid #22b4ff !important; outline-offset: 2px !important; cursor: pointer !important; box-shadow: 0 0 0 4px rgba(34, 180, 255, 0.25) !important; border-radius: 4px !important; }
    .pixelate-hover-group { outline: 2px dashed rgba(34, 180, 255, 0.8) !important; outline-offset: 1px !important; background-color: rgba(34, 180, 255, 0.08) !important; border-radius: 4px !important; }
  `;

  // --- State ---
  let globalSettings = structuredClone(DEFAULT_GLOBAL);
  let siteSettings = structuredClone(DEFAULT_SITE);
  let isEnabled = false;
  let isSelectModeActive = false;
  let isAreaBlurActive = false;
  let selectModeCount = 0;

  let lastRightClickedElement = null;
  let lastRightClickPoint = { x: 0, y: 0 };
  let currentHoverTarget = null;
  let currentHoverGroup = [];
  let hudElement = null;

  // --- Performance & Tracking ---
  const observers = [];
  const observedRoots = new WeakSet();
  const trackedShadowRoots = new Set();
  const maskedElements = new Set();
  const autoMaskedInputs = new Set();
  const originalTextMap = new WeakMap();

  let shadowSheet = null;
  let pendingScanRoots = new Set();
  let pendingTextNodes = new Set();
  let scanScheduled = false;
  let manualReapplyTimer = null;
  let scrollCatchupTimer = null;

  // --- Helpers ---
  function getShadowSheet() {
    if (shadowSheet) return shadowSheet;
    try {
      shadowSheet = new CSSStyleSheet();
      shadowSheet.replaceSync(SHADOW_CSS);
    } catch {
      shadowSheet = null;
    }
    return shadowSheet;
  }

  function injectShadowStyles(shadowRoot) {
    if (!shadowRoot || trackedShadowRoots.has(shadowRoot)) return;
    trackedShadowRoots.add(shadowRoot);
    const sheet = getShadowSheet();
    if (sheet && Array.isArray(shadowRoot.adoptedStyleSheets)) {
      if (!shadowRoot.adoptedStyleSheets.includes(sheet)) {
        shadowRoot.adoptedStyleSheets = [...shadowRoot.adoptedStyleSheets, sheet];
      }
    } else {
      const styleEl = document.createElement('style');
      styleEl.textContent = SHADOW_CSS;
      shadowRoot.appendChild(styleEl);
    }
  }

  function computeShouldBeActive() {
    return globalSettings.globalEnabled
      ? !siteSettings.excluded
      : Boolean(siteSettings.enabled);
  }

  function discardPendingObserverRecords() {
    for (const obs of observers) {
      obs.takeRecords();
    }
  }

  function isOwnUiElement(node) {
    if (!node || node.nodeType !== Node.ELEMENT_NODE) return false;
    return Boolean(
      node.id === 'pixelate-hud' ||
        node.id === 'pixelate-area-overlay' ||
        node.id === 'pixelate-selection-box' ||
        node.classList?.contains('pixelate-area-blur-box') ||
        node.closest?.('#pixelate-hud, #pixelate-area-overlay')
    );
  }

  function getActivePatterns() {
    const active = [];
    for (const def of PATTERN_DEFS) {
      if (globalSettings.patterns && globalSettings.patterns[def.key] !== false) {
        active.push(def);
      }
    }
    return active;
  }

  function findNonOverlappingMatches(text, activePatterns) {
    if (!text || text.length < 4 || activePatterns.length === 0) return [];
    const candidates = [];

    for (let pIndex = 0; pIndex < activePatterns.length; pIndex++) {
      const regex = activePatterns[pIndex].regex;
      regex.lastIndex = 0;
      let match;
      while ((match = regex.exec(text)) !== null) {
        const value = match[0];
        if (!value) {
          regex.lastIndex++;
          continue;
        }
        candidates.push({
          start: match.index,
          end: match.index + value.length,
          priority: pIndex
        });
      }
    }

    if (candidates.length === 0) return [];

    candidates.sort((a, b) => {
      if (a.start !== b.start) return a.start - b.start;
      if (a.priority !== b.priority) return a.priority - b.priority;
      return b.end - b.start - (a.end - a.start);
    });

    const accepted = [];
    let lastEnd = 0;
    for (const c of candidates) {
      if (c.start >= lastEnd) {
        accepted.push(c);
        lastEnd = c.end;
      }
    }
    return accepted;
  }

  // --- Masking Application & Removal ---
  function applyMaskingToElement(el) {
    if (!el || !el.isConnected) return;
    removeMaskingFromElement(el, false);
    maskedElements.add(el);

    const isFormControl = el.tagName === 'INPUT' || el.tagName === 'TEXTAREA';
    const effectiveType =
      isFormControl && globalSettings.maskingType === 'scramble'
        ? 'blur'
        : globalSettings.maskingType;

    switch (effectiveType) {
      case 'blur':
        el.classList.add('pixelate-blurred');
        el.style.setProperty('--pixelate-blur-intensity', `${globalSettings.blurIntensity}px`);
        break;
      case 'solid':
        el.classList.add('pixelate-solid');
        el.style.setProperty('--pixelate-solid-color', globalSettings.solidColor);
        break;
      case 'scramble':
        scrambleElementTextNodes(el);
        break;
    }
    discardPendingObserverRecords();
  }

  function scrambleElementTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      const val = node.nodeValue;
      if (!val || !/\S/.test(val)) continue;
      if (!originalTextMap.has(node)) {
        originalTextMap.set(node, val);
      }
      node.nodeValue = originalTextMap.get(node).replace(/[^\s]/g, '•');
    }
    discardPendingObserverRecords();
  }

  function restoreElementTextNodes(root) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (originalTextMap.has(node)) {
        node.nodeValue = originalTextMap.get(node);
        originalTextMap.delete(node);
      }
    }
    discardPendingObserverRecords();
  }

  function removeMaskingFromElement(el, removeFromSet = true) {
    if (!el) return;
    restoreElementTextNodes(el);
    el.classList?.remove('pixelate-blurred', 'pixelate-solid');
    el.style?.removeProperty('--pixelate-blur-intensity');
    el.style?.removeProperty('--pixelate-solid-color');
    if (removeFromSet) {
      maskedElements.delete(el);
      autoMaskedInputs.delete(el);
    }
    discardPendingObserverRecords();
  }

  function unwrapSmartWrappers(root = document) {
    const wrappers = [];
    if (root.querySelectorAll) {
      root.querySelectorAll('.pixelate-wrapper').forEach((w) => wrappers.push(w));
    }
    for (const shadowRoot of trackedShadowRoots) {
      if (shadowRoot.host?.isConnected) {
        shadowRoot.querySelectorAll('.pixelate-wrapper').forEach((w) => wrappers.push(w));
      }
    }

    for (const wrapper of wrappers) {
      removeMaskingFromElement(wrapper);
      const parent = wrapper.parentNode;
      if (parent) {
        const textNode = document.createTextNode(wrapper.textContent || '');
        parent.replaceChild(textNode, wrapper);
        parent.normalize();
      }
    }
    discardPendingObserverRecords();
  }

  // --- Smart Scan (Text Nodes + Form Inputs + Shadow DOM) ---
  function shouldSkipTextNode(textNode) {
    const parent = textNode.parentElement;
    if (!parent) return true;
    if (SKIP_TAGS.has(parent.tagName)) return true;
    if (parent.isContentEditable) return true;
    if (
      parent.closest(
        '.pixelate-wrapper, .pixelate-blurred, .pixelate-solid, #pixelate-hud, #pixelate-area-overlay, .pixelate-area-blur-box'
      )
    ) {
      return true;
    }
    return false;
  }

  function processTextNode(textNode, activePatterns) {
    if (!textNode.isConnected || shouldSkipTextNode(textNode)) return;
    const text = textNode.nodeValue;
    if (!text || text.length < 4 || !/\S/.test(text)) return;

    const matches = findNonOverlappingMatches(text, activePatterns);
    if (matches.length === 0) return;

    const parent = textNode.parentNode;
    if (!parent) return;

    const fragment = document.createDocumentFragment();
    const createdSpans = [];
    let cursor = 0;

    for (const match of matches) {
      if (match.start > cursor) {
        fragment.appendChild(document.createTextNode(text.slice(cursor, match.start)));
      }
      const span = document.createElement('span');
      span.className = 'pixelate-wrapper';
      span.textContent = text.slice(match.start, match.end);
      createdSpans.push(span);
      fragment.appendChild(span);
      cursor = match.end;
    }

    if (cursor < text.length) {
      fragment.appendChild(document.createTextNode(text.slice(cursor)));
    }

    parent.replaceChild(fragment, textNode);

    // Apply masking AFTER spans are connected in the DOM
    for (const span of createdSpans) {
      applyMaskingToElement(span);
    }
    discardPendingObserverRecords();
  }

  function scanFormInputElement(el, activePatterns) {
    if (!el || !el.isConnected || isOwnUiElement(el)) return;
    if (el.tagName === 'INPUT' && IGNORED_INPUT_TYPES.has((el.type || 'text').toLowerCase())) {
      return;
    }
    if (document.activeElement === el) return;

    const val = el.value || '';
    const isSensitiveType =
      (el.type === 'email' && globalSettings.patterns.email !== false) ||
      (el.type === 'tel' && globalSettings.patterns.phone !== false);
    const hasMatch =
      (isSensitiveType && val.trim().length > 0) ||
      findNonOverlappingMatches(val, activePatterns).length > 0;

    if (hasMatch) {
      if (!maskedElements.has(el)) {
        autoMaskedInputs.add(el);
        applyMaskingToElement(el);
      }
    } else if (autoMaskedInputs.has(el)) {
      removeMaskingFromElement(el);
    }
  }

  function scanFormInputs(rootNode, activePatterns) {
    if (!rootNode) return;
    if (rootNode.nodeType === Node.ELEMENT_NODE) {
      if (rootNode.tagName === 'INPUT' || rootNode.tagName === 'TEXTAREA') {
        scanFormInputElement(rootNode, activePatterns);
      }
    }
    if (rootNode.querySelectorAll) {
      rootNode.querySelectorAll('input, textarea').forEach((el) => {
        scanFormInputElement(el, activePatterns);
      });
    }
  }

  function doSmartScan(rootNode = document.body) {
    if (!isEnabled || !globalSettings.smartScanEnabled || !rootNode) return;
    const activePatterns = getActivePatterns();
    if (activePatterns.length === 0) return;

    if (rootNode.nodeType === Node.TEXT_NODE) {
      processTextNode(rootNode, activePatterns);
      return;
    }

    if (rootNode.nodeType === Node.ELEMENT_NODE) {
      if (isOwnUiElement(rootNode) || rootNode.isContentEditable) return;
      if (
        rootNode.closest?.(
          '.pixelate-wrapper, .pixelate-blurred, .pixelate-solid, #pixelate-hud, #pixelate-area-overlay, .pixelate-area-blur-box'
        )
      ) {
        return;
      }
    }

    const textNodes = [];
    const shadowRootsFound = [];

    const walker = document.createTreeWalker(rootNode, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (SKIP_TAGS.has(node.tagName) || isOwnUiElement(node) || node.isContentEditable) {
            return NodeFilter.FILTER_REJECT;
          }
          if (
            node.classList?.contains('pixelate-wrapper') ||
            node.classList?.contains('pixelate-blurred') ||
            node.classList?.contains('pixelate-solid')
          ) {
            return NodeFilter.FILTER_REJECT;
          }
          if (node.shadowRoot) {
            shadowRootsFound.push(node.shadowRoot);
          }
          return NodeFilter.FILTER_SKIP;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    let current;
    while ((current = walker.nextNode())) {
      textNodes.push(current);
    }

    if (rootNode.nodeType === Node.ELEMENT_NODE && rootNode.shadowRoot) {
      shadowRootsFound.push(rootNode.shadowRoot);
    }

    for (const textNode of textNodes) {
      processTextNode(textNode, activePatterns);
    }

    scanFormInputs(rootNode, activePatterns);

    for (const sr of shadowRootsFound) {
      injectShadowStyles(sr);
      observeRoot(sr);
      doSmartScan(sr);
    }
  }

  function discoverShadowRoots(root = document.body || document.documentElement) {
    if (!isEnabled || !root || !root.querySelectorAll) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.shadowRoot && !observedRoots.has(node.shadowRoot)) {
        injectShadowStyles(node.shadowRoot);
        observeRoot(node.shadowRoot);
        doSmartScan(node.shadowRoot);
      }
    }
  }

  // --- Area Blur Boxes ---
  function updateAreaBoxStyle(box) {
    box.classList.remove('type-blur', 'type-solid', 'type-scramble');
    box.style.removeProperty('--pixelate-blur-intensity');
    box.style.removeProperty('--pixelate-solid-color');

    const type = globalSettings.maskingType;
    if (type === 'solid') {
      box.classList.add('type-solid');
      box.style.setProperty('--pixelate-solid-color', globalSettings.solidColor);
    } else if (type === 'scramble') {
      box.classList.add('type-scramble');
      box.style.setProperty('--pixelate-blur-intensity', `${globalSettings.blurIntensity}px`);
    } else {
      box.classList.add('type-blur');
      box.style.setProperty('--pixelate-blur-intensity', `${globalSettings.blurIntensity}px`);
    }
  }

  function createBlurAreaBox(areaData) {
    if (!isTopFrame || !document.body) return;
    if (document.getElementById(areaData.id)) return;
    const box = document.createElement('div');
    box.id = areaData.id;
    box.className = 'pixelate-area-blur-box';
    Object.assign(box.style, {
      left: `${areaData.left}px`,
      top: `${areaData.top}px`,
      width: `${areaData.width}px`,
      height: `${areaData.height}px`
    });
    updateAreaBoxStyle(box);
    document.body.appendChild(box);
    discardPendingObserverRecords();
  }

  // --- Manual & Class Selectors ---
  function queryAllDeep(selector) {
    const results = [];
    if (!selector) return results;
    try {
      document.querySelectorAll(selector).forEach((el) => results.push(el));
      for (const sr of trackedShadowRoots) {
        if (sr.host?.isConnected) {
          sr.querySelectorAll(selector).forEach((el) => results.push(el));
        }
      }
    } catch {
      // Ignore invalid selector
    }
    return results;
  }

  function applyManualAndAreaBlurs() {
    if (!isEnabled) return;
    for (const selector of siteSettings.manualBlurredSelectors) {
      queryAllDeep(selector).forEach((el) => {
        if (!isOwnUiElement(el)) {
          applyMaskingToElement(el);
        }
      });
    }
    if (isTopFrame) {
      for (const area of siteSettings.blurredAreas) {
        createBlurAreaBox(area);
      }
    }
  }

  function scheduleManualReapply() {
    if (!isEnabled || siteSettings.manualBlurredSelectors.length === 0) return;
    if (manualReapplyTimer) return;
    manualReapplyTimer = setTimeout(() => {
      manualReapplyTimer = null;
      if (!isEnabled) return;
      for (const selector of siteSettings.manualBlurredSelectors) {
        queryAllDeep(selector).forEach((el) => {
          if (!isOwnUiElement(el) && !maskedElements.has(el)) {
            applyMaskingToElement(el);
          }
        });
      }
    }, 80);
  }

  // --- Live Style Updates ---
  function updateMaskingStylesInPlace() {
    for (const el of maskedElements) {
      if (!el.isConnected) {
        maskedElements.delete(el);
        continue;
      }
      applyMaskingToElement(el);
    }
    if (isTopFrame) {
      document.querySelectorAll('.pixelate-area-blur-box').forEach(updateAreaBoxStyle);
    }
  }

  function updateBlurIntensityInPlace() {
    const val = `${globalSettings.blurIntensity}px`;
    for (const el of maskedElements) {
      if (!el.isConnected) {
        maskedElements.delete(el);
        continue;
      }
      if (el.classList.contains('pixelate-blurred')) {
        el.style.setProperty('--pixelate-blur-intensity', val);
      }
    }
    if (isTopFrame) {
      document
        .querySelectorAll('.pixelate-area-blur-box.type-blur, .pixelate-area-blur-box.type-scramble')
        .forEach((box) => box.style.setProperty('--pixelate-blur-intensity', val));
    }
    discardPendingObserverRecords();
  }

  function updateSolidColorInPlace() {
    const val = globalSettings.solidColor;
    for (const el of maskedElements) {
      if (!el.isConnected) {
        maskedElements.delete(el);
        continue;
      }
      if (el.classList.contains('pixelate-solid')) {
        el.style.setProperty('--pixelate-solid-color', val);
      }
    }
    if (isTopFrame) {
      document
        .querySelectorAll('.pixelate-area-blur-box.type-solid')
        .forEach((box) => box.style.setProperty('--pixelate-solid-color', val));
    }
    discardPendingObserverRecords();
  }

  // --- Batched MutationObserver ---
  function flushPendingScans() {
    scanScheduled = false;
    if (!isEnabled || !globalSettings.smartScanEnabled) {
      pendingScanRoots.clear();
      pendingTextNodes.clear();
      return;
    }

    const activePatterns = getActivePatterns();
    if (activePatterns.length === 0) {
      pendingScanRoots.clear();
      pendingTextNodes.clear();
      return;
    }

    const roots = Array.from(pendingScanRoots);
    const texts = Array.from(pendingTextNodes);
    pendingScanRoots.clear();
    pendingTextNodes.clear();

    for (const root of roots) {
      if (root.isConnected) {
        doSmartScan(root);
      }
    }
    for (const textNode of texts) {
      if (textNode.isConnected) {
        processTextNode(textNode, activePatterns);
      }
    }
  }

  function scheduleScanFlush() {
    if (scanScheduled) return;
    scanScheduled = true;
    queueMicrotask(flushPendingScans);
  }

  function observeRoot(root) {
    if (!root || observedRoots.has(root)) return;
    observedRoots.add(root);

    const observer = new MutationObserver((mutationsList) => {
      if (!isEnabled) return;
      let sawDomStructureOrClassChange = false;

      for (const mutation of mutationsList) {
        if (mutation.type === 'childList') {
          for (const node of mutation.addedNodes) {
            if (node.nodeType === Node.ELEMENT_NODE) {
              if (!isOwnUiElement(node) && !node.classList?.contains('pixelate-wrapper')) {
                pendingScanRoots.add(node);
                sawDomStructureOrClassChange = true;
              }
            } else if (node.nodeType === Node.TEXT_NODE) {
              pendingTextNodes.add(node);
            }
          }
        } else if (mutation.type === 'characterData') {
          if (mutation.target.nodeType === Node.TEXT_NODE) {
            pendingTextNodes.add(mutation.target);
          }
        } else if (mutation.type === 'attributes') {
          const target = mutation.target;
          if (target.nodeType === Node.ELEMENT_NODE && !isOwnUiElement(target)) {
            sawDomStructureOrClassChange = true;
            if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') {
              pendingScanRoots.add(target);
            }
          }
        }
      }

      if (pendingScanRoots.size > 0 || pendingTextNodes.size > 0) {
        scheduleScanFlush();
      }
      if (sawDomStructureOrClassChange) {
        scheduleManualReapply();
      }
    });

    observer.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['class', 'value']
    });
    observers.push(observer);
  }

  function disconnectObservers() {
    while (observers.length > 0) {
      const obs = observers.pop();
      obs.disconnect();
    }
    pendingScanRoots.clear();
    pendingTextNodes.clear();
  }

  // --- Enable / Disable / Clear ---
  function clearAllActiveMasks(clearCustomSettings = false) {
    for (const el of maskedElements) {
      removeMaskingFromElement(el, false);
    }
    maskedElements.clear();
    autoMaskedInputs.clear();
    unwrapSmartWrappers(document);

    if (isTopFrame) {
      document.querySelectorAll('.pixelate-area-blur-box').forEach((box) => box.remove());
    }

    if (clearCustomSettings) {
      siteSettings.manualBlurredSelectors = [];
      siteSettings.blurredAreas = [];
      saveSiteSettings();
      if (isEnabled && globalSettings.smartScanEnabled) {
        doSmartScan(document.body || document.documentElement);
      }
    }
  }

  function enableProtection() {
    if (isEnabled) return;
    isEnabled = true;

    const root = document.body || document.documentElement;
    if (root) {
      applyManualAndAreaBlurs();
      if (globalSettings.smartScanEnabled) {
        doSmartScan(root);
      }
      observeRoot(document.documentElement || root);
      discoverShadowRoots(root);
    }
  }

  function disableProtection() {
    if (!isEnabled) return;
    isEnabled = false;
    disconnectObservers();
    if (manualReapplyTimer) {
      clearTimeout(manualReapplyTimer);
      manualReapplyTimer = null;
    }
    if (scrollCatchupTimer) {
      clearTimeout(scrollCatchupTimer);
      scrollCatchupTimer = null;
    }
    clearAllActiveMasks(false);
    exitAllModes();
  }

  // --- Storage Sync ---
  function saveGlobalSettings() {
    chrome.storage.local.set({ [GLOBAL_KEY]: globalSettings });
  }

  function saveSiteSettings() {
    if (!hostname) return;
    siteSettings.manualBlurredSelectors = [...new Set(siteSettings.manualBlurredSelectors)];
    chrome.storage.local.get([SITES_KEY], (data) => {
      const sites = data[SITES_KEY] || {};
      sites[hostname] = {
        ...DEFAULT_SITE,
        ...siteSettings
      };
      chrome.storage.local.set({ [SITES_KEY]: sites });
    });
  }

  function applyStateFromStorage(nextGlobal, nextSites) {
    const prevType = globalSettings.maskingType;
    const prevIntensity = globalSettings.blurIntensity;
    const prevColor = globalSettings.solidColor;
    const prevSmart = globalSettings.smartScanEnabled;
    const prevPatternsJson = JSON.stringify(globalSettings.patterns);

    globalSettings = {
      ...DEFAULT_GLOBAL,
      ...(nextGlobal || {}),
      patterns: {
        ...DEFAULT_GLOBAL.patterns,
        ...((nextGlobal && nextGlobal.patterns) || {})
      }
    };

    const rawSite = (nextSites && hostname && nextSites[hostname]) || {};
    const prevManualJson = JSON.stringify(siteSettings.manualBlurredSelectors);
    const prevAreasJson = JSON.stringify(siteSettings.blurredAreas);

    siteSettings = {
      ...DEFAULT_SITE,
      ...rawSite,
      manualBlurredSelectors: Array.isArray(rawSite.manualBlurredSelectors)
        ? [...rawSite.manualBlurredSelectors]
        : [],
      blurredAreas: Array.isArray(rawSite.blurredAreas) ? [...rawSite.blurredAreas] : []
    };

    if (isSelectModeActive) {
      refreshHudModeUi();
    }

    const shouldBeActive = computeShouldBeActive();

    if (shouldBeActive && !isEnabled) {
      enableProtection();
      return;
    }
    if (!shouldBeActive && isEnabled) {
      disableProtection();
      return;
    }

    if (!isEnabled) return;

    const patternsChanged = prevPatternsJson !== JSON.stringify(globalSettings.patterns);
    const smartChanged = prevSmart !== globalSettings.smartScanEnabled;
    const customChanged =
      prevManualJson !== JSON.stringify(siteSettings.manualBlurredSelectors) ||
      prevAreasJson !== JSON.stringify(siteSettings.blurredAreas);

    if (smartChanged || patternsChanged || customChanged) {
      clearAllActiveMasks(false);
      applyManualAndAreaBlurs();
      if (globalSettings.smartScanEnabled) {
        doSmartScan(document.body || document.documentElement);
      }
    } else if (prevType !== globalSettings.maskingType) {
      updateMaskingStylesInPlace();
    } else {
      if (globalSettings.maskingType === 'blur' && prevIntensity !== globalSettings.blurIntensity) {
        updateBlurIntensityInPlace();
      } else if (globalSettings.maskingType === 'solid' && prevColor !== globalSettings.solidColor) {
        updateSolidColorInPlace();
      }
    }
  }

  function loadAndSyncState() {
    chrome.storage.local.get([GLOBAL_KEY, SITES_KEY], (data) => {
      applyStateFromStorage(data[GLOBAL_KEY], data[SITES_KEY]);
    });
  }

  // --- Selectors ---
  function getCleanClasses(el) {
    if (!el || !el.classList) return [];
    return Array.from(el.classList).filter((c) => c && !c.startsWith(PIXELATE_CLASS_PREFIX));
  }

  function generateSelector(el) {
    if (!(el instanceof Element)) return '';
    const path = [];
    let current = el;
    while (current && current.nodeType === Node.ELEMENT_NODE) {
      let selector = current.nodeName.toLowerCase();
      if (current.id) {
        selector += `#${CSS.escape(current.id)}`;
        path.unshift(selector);
        break;
      } else {
        let sib = current;
        let nth = 1;
        while ((sib = sib.previousElementSibling)) {
          if (sib.nodeName.toLowerCase() === selector) nth++;
        }
        if (nth !== 1) selector += `:nth-of-type(${nth})`;
      }
      path.unshift(selector);
      current = current.parentNode;
    }
    return path.join(' > ');
  }

  function generateClassSelector(el) {
    if (!(el instanceof Element)) return '';
    const directClasses = getCleanClasses(el);
    if (directClasses.length > 0) {
      return `${el.nodeName.toLowerCase()}.${directClasses.map((c) => CSS.escape(c)).join('.')}`;
    }

    // Walk up up to 3 ancestors to find a classed container (e.g. .crm-cell > span)
    const chain = [el.nodeName.toLowerCase()];
    let parent = el.parentElement;
    let depth = 0;
    while (parent && depth < 3) {
      const parentClasses = getCleanClasses(parent);
      if (parentClasses.length > 0) {
        chain.unshift(`${parent.nodeName.toLowerCase()}.${parentClasses.map((c) => CSS.escape(c)).join('.')}`);
        return chain.join(' > ');
      }
      chain.unshift(parent.nodeName.toLowerCase());
      parent = parent.parentElement;
      depth++;
    }

    return generateSelector(el);
  }

  // --- Floating HUD ---
  function showHud(message, buttonLabel = 'Done', onDone = null, showModeToggle = false) {
    if (!isTopFrame || !document.body) return;
    hideHud();
    hudElement = document.createElement('div');
    hudElement.id = 'pixelate-hud';

    const dot = document.createElement('span');
    dot.className = 'pixelate-hud-dot';

    const text = document.createElement('span');
    text.className = 'pixelate-hud-text';
    text.textContent = message;

    hudElement.append(dot, text);

    if (showModeToggle) {
      const modeBtn = document.createElement('button');
      modeBtn.type = 'button';
      modeBtn.className = 'pixelate-hud-mode-btn';
      modeBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        globalSettings.selectTargetMode =
          globalSettings.selectTargetMode === 'class' ? 'single' : 'class';
        saveGlobalSettings();
        refreshHudModeUi();
      });
      hudElement.appendChild(modeBtn);
    }

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'pixelate-hud-btn';
    btn.textContent = buttonLabel;
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (onDone) onDone();
    });

    hudElement.appendChild(btn);
    document.body.appendChild(hudElement);
    refreshHudModeUi();
    discardPendingObserverRecords();
  }

  function refreshHudModeUi() {
    if (!hudElement) return;
    const modeBtn = hudElement.querySelector('.pixelate-hud-mode-btn');
    if (!modeBtn) return;
    const isClassMode = globalSettings.selectTargetMode === 'class';
    modeBtn.classList.toggle('active', isClassMode);
    modeBtn.textContent = isClassMode ? 'Mode: Same Class' : 'Mode: Single';
  }

  function updateHudText(message) {
    if (!hudElement) return;
    const textEl = hudElement.querySelector('.pixelate-hud-text');
    if (textEl) textEl.textContent = message;
  }

  function hideHud() {
    if (hudElement) {
      hudElement.remove();
      hudElement = null;
      discardPendingObserverRecords();
    }
  }

  // --- Hover Highlights ---
  function clearHoverHighlights() {
    if (currentHoverTarget) {
      currentHoverTarget.classList.remove('pixelate-hover-target', 'pixelate-hover-remove');
      currentHoverTarget = null;
    }
    for (const el of currentHoverGroup) {
      el.classList.remove('pixelate-hover-group');
    }
    currentHoverGroup = [];
  }

  // --- Select Element Mode (Single or Same Class + Toggle Remove + Esc) ---
  function enterSelectMode() {
    if (!isTopFrame || !document.body) return;
    exitAllModes();
    isSelectModeActive = true;
    selectModeCount = 0;
    document.body.classList.add('pixelate-select-mode-active');
    document.addEventListener('click', handleManualBlurClick, true);
    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('keydown', handleModeKeyDown, true);
    const label =
      globalSettings.selectTargetMode === 'class'
        ? 'Click any element to blur its entire class (Esc to finish)'
        : 'Click elements to blur (Esc to finish)';
    showHud(label, 'Done', exitSelectMode, true);
  }

  function exitSelectMode() {
    if (!isSelectModeActive) return;
    isSelectModeActive = false;
    document.body?.classList.remove('pixelate-select-mode-active');
    document.removeEventListener('click', handleManualBlurClick, true);
    document.removeEventListener('mouseover', handleMouseOver, true);
    document.removeEventListener('keydown', handleModeKeyDown, true);
    clearHoverHighlights();
    hideHud();
  }

  function handleMouseOver(e) {
    const target = e.composedPath ? e.composedPath()[0] : e.target;
    if (!target || target.nodeType !== Node.ELEMENT_NODE || isOwnUiElement(target)) return;

    clearHoverHighlights();
    currentHoverTarget = target;
    currentHoverTarget.classList.add('pixelate-hover-target');

    const isAlreadyMasked = Boolean(
      target.closest?.('.pixelate-blurred, .pixelate-solid') || maskedElements.has(target)
    );
    currentHoverTarget.classList.toggle('pixelate-hover-remove', isAlreadyMasked);

    if (!isAlreadyMasked && globalSettings.selectTargetMode === 'class') {
      const classSel = generateClassSelector(target);
      const matches = queryAllDeep(classSel).filter(
        (el) => el !== target && !isOwnUiElement(el)
      );
      for (const match of matches) {
        match.classList.add('pixelate-hover-group');
        currentHoverGroup.push(match);
      }
      updateHudText(
        `Same Class (${matches.length + 1} matching element${matches.length === 0 ? '' : 's'}) • Esc to finish`
      );
    } else if (isAlreadyMasked) {
      updateHudText('Click to remove blur • Esc to finish');
    }
  }

  function handleManualBlurClick(e) {
    const target = e.composedPath ? e.composedPath()[0] : e.target;
    if (!target || target.nodeType !== Node.ELEMENT_NODE || isOwnUiElement(target)) return;

    e.preventDefault();
    e.stopPropagation();

    const existingMasked = target.closest?.('.pixelate-blurred, .pixelate-solid')
      || (maskedElements.has(target) ? target : null);
    if (existingMasked) {
      clearHoverHighlights();
      removeBlurOnElement(existingMasked);
      updateHudText('Removed blur • Click more or Esc to finish');
      return;
    }

    const useClassMode = globalSettings.selectTargetMode === 'class';
    const selector = useClassMode ? generateClassSelector(target) : generateSelector(target);

    if (selector && !siteSettings.manualBlurredSelectors.includes(selector)) {
      clearHoverHighlights();
      siteSettings.manualBlurredSelectors.push(selector);
      const targets = useClassMode ? queryAllDeep(selector) : [target];
      let applied = 0;
      for (const el of targets) {
        if (!isOwnUiElement(el)) {
          applyMaskingToElement(el);
          applied++;
        }
      }
      saveSiteSettings();
      selectModeCount += applied;
      updateHudText(
        useClassMode
          ? `Class blurred (${applied} element${applied === 1 ? '' : 's'}) • Esc to finish`
          : `${selectModeCount} element${selectModeCount === 1 ? '' : 's'} blurred • Esc to finish`
      );
    }
  }

  // --- Area Blur Mode ---
  function startAreaBlur() {
    if (!isTopFrame || !document.body) return;
    if (document.getElementById('pixelate-area-overlay')) return;
    exitAllModes();
    isAreaBlurActive = true;

    const overlay = document.createElement('div');
    overlay.id = 'pixelate-area-overlay';
    document.body.appendChild(overlay);

    let isDrawing = false;
    let startX = 0;
    let startY = 0;
    const selectionBox = document.createElement('div');
    selectionBox.id = 'pixelate-selection-box';

    const cleanup = () => {
      isAreaBlurActive = false;
      overlay.remove();
      document.removeEventListener('keydown', handleModeKeyDown, true);
      hideHud();
      discardPendingObserverRecords();
    };

    showHud('Drag across an area to blur (Esc to cancel)', 'Cancel', cleanup, false);
    document.addEventListener('keydown', handleModeKeyDown, true);

    overlay.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      isDrawing = true;
      startX = e.clientX;
      startY = e.clientY;
      Object.assign(selectionBox.style, {
        left: `${startX}px`,
        top: `${startY}px`,
        width: '0px',
        height: '0px'
      });
      overlay.appendChild(selectionBox);
    });

    overlay.addEventListener('mousemove', (e) => {
      if (!isDrawing) return;
      const width = e.clientX - startX;
      const height = e.clientY - startY;
      Object.assign(selectionBox.style, {
        width: `${Math.abs(width)}px`,
        height: `${Math.abs(height)}px`,
        left: width > 0 ? `${startX}px` : `${e.clientX}px`,
        top: height > 0 ? `${startY}px` : `${e.clientY}px`
      });
    });

    overlay.addEventListener('mouseup', () => {
      if (!isDrawing) return;
      isDrawing = false;
      const finalRect = selectionBox.getBoundingClientRect();
      if (finalRect.width > 10 && finalRect.height > 10) {
        const areaData = {
          left: Math.round(finalRect.left + window.scrollX),
          top: Math.round(finalRect.top + window.scrollY),
          width: Math.round(finalRect.width),
          height: Math.round(finalRect.height),
          id: `pixelate-area-${Date.now()}`
        };
        siteSettings.blurredAreas.push(areaData);
        createBlurAreaBox(areaData);
        saveSiteSettings();
      }
      cleanup();
    });
  }

  function handleModeKeyDown(e) {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      exitAllModes();
    }
  }

  function exitAllModes() {
    exitSelectMode();
    if (isAreaBlurActive) {
      isAreaBlurActive = false;
      document.getElementById('pixelate-area-overlay')?.remove();
      document.removeEventListener('keydown', handleModeKeyDown, true);
      hideHud();
    }
  }

  // --- Context Menu Blur / Remove ---
  document.addEventListener(
    'mousedown',
    (event) => {
      if (event.button === 2) {
        lastRightClickedElement = event.composedPath ? event.composedPath()[0] : event.target;
        lastRightClickPoint = { x: event.clientX, y: event.clientY };
      }
    },
    true
  );

  function findAreaBoxAtPoint(x, y) {
    const boxes = Array.from(document.querySelectorAll('.pixelate-area-blur-box'));
    for (let i = boxes.length - 1; i >= 0; i--) {
      const rect = boxes[i].getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return boxes[i];
      }
    }
    return null;
  }

  function removeBlurOnElement(element) {
    if (!element) return;
    if (element.classList.contains('pixelate-area-blur-box')) {
      siteSettings.blurredAreas = siteSettings.blurredAreas.filter(
        (area) => area.id !== element.id
      );
      element.remove();
    } else if (element.classList.contains('pixelate-wrapper')) {
      removeMaskingFromElement(element);
      const parent = element.parentNode;
      if (parent) {
        const textNode = document.createTextNode(element.textContent || '');
        parent.replaceChild(textNode, element);
        parent.normalize();
      }
    } else {
      const exactSelector = generateSelector(element);
      const matchedSelectors = siteSettings.manualBlurredSelectors.filter((sel) => {
        if (sel === exactSelector) return true;
        try {
          return element.matches(sel);
        } catch {
          return false;
        }
      });

      if (matchedSelectors.length > 0) {
        siteSettings.manualBlurredSelectors = siteSettings.manualBlurredSelectors.filter(
          (sel) => !matchedSelectors.includes(sel)
        );
        for (const sel of matchedSelectors) {
          queryAllDeep(sel).forEach((el) => removeMaskingFromElement(el));
        }
      }
      removeMaskingFromElement(element);
    }
    saveSiteSettings();
    discardPendingObserverRecords();
  }

  function ensureActiveForManualAction() {
    if (isEnabled) return;
    if (globalSettings.globalEnabled) {
      siteSettings.excluded = false;
    } else {
      siteSettings.enabled = true;
    }
    enableProtection();
  }

  // --- Message Listener ---
  chrome.runtime.onMessage.addListener((request, _sender, sendResponse) => {
    switch (request.action) {
      case 'ping':
        sendResponse({ ok: true });
        return true;

      case 'syncState':
        loadAndSyncState();
        break;

      case 'contextMenuClick': {
        if (!lastRightClickedElement) break;
        ensureActiveForManualAction();
        const selector = generateSelector(lastRightClickedElement);
        if (selector && !siteSettings.manualBlurredSelectors.includes(selector)) {
          siteSettings.manualBlurredSelectors.push(selector);
          applyMaskingToElement(lastRightClickedElement);
          saveSiteSettings();
        }
        lastRightClickedElement = null;
        break;
      }

      case 'contextMenuClassClick': {
        if (!lastRightClickedElement) break;
        ensureActiveForManualAction();
        const classSelector = generateClassSelector(lastRightClickedElement);
        if (classSelector && !siteSettings.manualBlurredSelectors.includes(classSelector)) {
          siteSettings.manualBlurredSelectors.push(classSelector);
          queryAllDeep(classSelector).forEach((el) => {
            if (!isOwnUiElement(el)) applyMaskingToElement(el);
          });
          saveSiteSettings();
        }
        lastRightClickedElement = null;
        break;
      }

      case 'contextMenuRemoveClick': {
        const areaBox = isTopFrame
          ? findAreaBoxAtPoint(lastRightClickPoint.x, lastRightClickPoint.y)
          : null;
        if (areaBox) {
          removeBlurOnElement(areaBox);
        } else if (lastRightClickedElement) {
          const target = lastRightClickedElement.closest?.(
            '.pixelate-blurred, .pixelate-solid, .pixelate-wrapper'
          );
          if (target) {
            removeBlurOnElement(target);
          } else if (maskedElements.has(lastRightClickedElement)) {
            removeBlurOnElement(lastRightClickedElement);
          }
        }
        lastRightClickedElement = null;
        break;
      }

      case 'triggerSmartScan':
        if (isEnabled) {
          const prevSmart = globalSettings.smartScanEnabled;
          globalSettings.smartScanEnabled = true;
          const root = document.body || document.documentElement;
          doSmartScan(root);
          discoverShadowRoots(root);
          globalSettings.smartScanEnabled = prevSmart;
        }
        break;

      case 'toggleSelectMode':
        if (isEnabled && isTopFrame) {
          isSelectModeActive ? exitSelectMode() : enterSelectMode();
        }
        break;

      case 'startAreaBlur':
        if (isEnabled && isTopFrame) {
          startAreaBlur();
        }
        break;

      case 'clearAllBlurs':
        if (isEnabled) {
          clearAllActiveMasks(true);
        }
        break;
    }
  });

  // --- Storage & Lifecycle Sync ---
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local') return;
    if (changes[GLOBAL_KEY] || changes[SITES_KEY]) {
      loadAndSyncState();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      if (isEnabled) {
        const root = document.body || document.documentElement;
        applyManualAndAreaBlurs();
        if (globalSettings.smartScanEnabled && root) {
          doSmartScan(root);
          discoverShadowRoots(root);
        }
      }
    });
  }

  window.addEventListener('load', () => {
    if (isEnabled) {
      const root = document.body || document.documentElement;
      applyManualAndAreaBlurs();
      if (globalSettings.smartScanEnabled && root) {
        doSmartScan(root);
        discoverShadowRoots(root);
      }
    }
  });

  window.addEventListener(
    'scroll',
    () => {
      if (!isEnabled) return;
      if (scrollCatchupTimer) return;
      scrollCatchupTimer = setTimeout(() => {
        scrollCatchupTimer = null;
        if (!isEnabled) return;
        scheduleManualReapply();
        if (globalSettings.smartScanEnabled && document.body) {
          doSmartScan(document.body);
          discoverShadowRoots(document.body);
        }
      }, 220);
    },
    { passive: true, capture: true }
  );

  // Re-evaluate input masking when user finishes editing an input
  document.addEventListener(
    'blur',
    (e) => {
      if (!isEnabled || !globalSettings.smartScanEnabled) return;
      const target = e.target;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) {
        scanFormInputElement(target, getActivePatterns());
      }
    },
    true
  );

  window.addEventListener('pageshow', () => {
    loadAndSyncState();
  });

  window.addEventListener('popstate', () => {
    if (isEnabled) {
      scheduleManualReapply();
      if (globalSettings.smartScanEnabled && document.body) {
        doSmartScan(document.body);
      }
    }
  });

  window.addEventListener('hashchange', () => {
    if (isEnabled) {
      scheduleManualReapply();
      if (globalSettings.smartScanEnabled && document.body) {
        doSmartScan(document.body);
      }
    }
  });

  // Initialize immediately at document_start
  loadAndSyncState();
})();
