(() => {
  const THEME_STORAGE_KEY = 'pixelate_landing_theme';

  // --- Theme Management ---
  const themeToggle = document.getElementById('themeToggle');
  const brandLogo = document.getElementById('brandLogo');
  const footerLogo = document.getElementById('footerLogo');

  function applyTheme(theme) {
    const isLight = theme === 'light';
    document.body.classList.toggle('light-theme', isLight);
    if (themeToggle) {
      themeToggle.setAttribute('aria-pressed', String(isLight));
      themeToggle.setAttribute(
        'aria-label',
        isLight ? 'Switch to dark theme' : 'Switch to light theme'
      );
    }
    if (brandLogo) brandLogo.src = isLight ? 'icons/iconb128.png' : 'icons/icon128.png';
    if (footerLogo) footerLogo.src = isLight ? 'icons/iconb48.png' : 'icons/icon48.png';
  }

  function initTheme() {
    let saved = null;
    try {
      saved = localStorage.getItem(THEME_STORAGE_KEY);
    } catch {
      saved = null;
    }
    if (saved === 'light' || saved === 'dark') {
      applyTheme(saved);
    } else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) {
      applyTheme('light');
    } else {
      applyTheme('dark');
    }

    themeToggle?.addEventListener('click', () => {
      const next = document.body.classList.contains('light-theme') ? 'dark' : 'light';
      applyTheme(next);
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage errors
      }
    });
  }

  // --- Mobile Navigation Drawer ---
  function initMobileMenu() {
    const btn = document.getElementById('mobileMenuBtn');
    const drawer = document.getElementById('mobileDrawer');
    if (!btn || !drawer) return;

    const closeDrawer = () => {
      btn.setAttribute('aria-expanded', 'false');
      btn.setAttribute('aria-label', 'Open navigation menu');
      drawer.hidden = true;
    };

    btn.addEventListener('click', () => {
      const expanded = btn.getAttribute('aria-expanded') === 'true';
      if (expanded) {
        closeDrawer();
      } else {
        btn.setAttribute('aria-expanded', 'true');
        btn.setAttribute('aria-label', 'Close navigation menu');
        drawer.hidden = false;
      }
    });

    drawer.querySelectorAll('a').forEach((link) => {
      link.addEventListener('click', closeDrawer);
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && btn.getAttribute('aria-expanded') === 'true') {
        closeDrawer();
        btn.focus();
      }
    });
  }

  // --- Scroll Reveal Animations ---
  function initScrollReveal() {
    const items = document.querySelectorAll('[data-reveal]');
    if (items.length === 0) return;

    const reducedMotion =
      window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reducedMotion || !('IntersectionObserver' in window)) {
      items.forEach((el) => el.classList.add('is-visible'));
      return;
    }

    const observer = new IntersectionObserver(
      (entries, obs) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          const delay = Number(entry.target.dataset.delay || 0);
          if (delay > 0) {
            entry.target.style.transitionDelay = `${delay}ms`;
          }
          entry.target.classList.add('is-visible');
          obs.unobserve(entry.target);
        });
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );

    items.forEach((el) => observer.observe(el));
  }

  // --- Interactive Live Demo ---
  function initLiveDemo() {
    const powerBtn = document.getElementById('demoPowerBtn');
    const powerText = document.getElementById('demoPowerText');
    const classBtn = document.getElementById('demoClassBtn');
    const stylePills = Array.from(document.querySelectorAll('.demo-pill'));
    const blurRange = document.getElementById('demoBlurRange');
    const pxValue = document.getElementById('demoPxValue');
    const tabs = Array.from(document.querySelectorAll('.browser-tab'));
    const panels = {
      crm: document.getElementById('panel-crm'),
      inbox: document.getElementById('panel-inbox'),
      slides: document.getElementById('panel-slides')
    };
    const badgeCrm = document.getElementById('demoTabBadgeCrm');
    const badgeInbox = document.getElementById('demoTabBadgeInbox');
    const addRowBtn = document.getElementById('demoAddRowBtn');
    const crmBody = document.getElementById('demoCrmBody');

    if (!powerBtn || !crmBody) return;

    const state = {
      enabled: true,
      classMode: false,
      style: 'blur',
      intensity: 8,
      activeTab: 'crm',
      extraIndex: 0
    };

    const sampleRows = [
      { name: 'Elena Rostova', email: 'elena@orbital.dev', phone: '+1 (206) 555-0183', deal: '$64,800' },
      { name: 'Liam O’Connor', email: 'liam@emeraldcloud.io', phone: '+353 1 555 0192', deal: '$112,000' },
      { name: 'Amina Patel', email: 'amina@kinetix.ai', phone: '+1 (512) 555-0134', deal: '$87,500' }
    ];

    function applyMaskToSpan(el, active) {
      const raw = el.dataset.raw || el.textContent;
      el.dataset.raw = raw;
      el.classList.remove('mask-blur', 'mask-solid');

      if (!active) {
        el.textContent = raw;
        return;
      }

      if (state.style === 'blur') {
        el.textContent = raw;
        el.classList.add('mask-blur');
      } else if (state.style === 'solid') {
        el.textContent = raw;
        el.classList.add('mask-solid');
      } else {
        el.textContent = raw.replace(/[^\s]/g, '•');
      }
    }

    function applyMaskToInputs(active) {
      document.querySelectorAll('.mask-input-target').forEach((input) => {
        input.classList.remove('mask-blur', 'mask-solid');
        if (!active) return;
        if (state.style === 'solid') {
          input.classList.add('mask-solid');
        } else {
          input.classList.add('mask-blur');
        }
      });
    }

    function renderDemo() {
      document.documentElement.style.setProperty('--demo-blur', `${state.intensity}px`);
      if (pxValue) pxValue.textContent = `${state.intensity}px`;

      powerBtn.classList.toggle('active', state.enabled);
      powerBtn.setAttribute('aria-pressed', String(state.enabled));
      if (powerText) powerText.textContent = state.enabled ? 'Global ON' : 'Global OFF';

      classBtn.classList.toggle('active', state.classMode);
      classBtn.setAttribute('aria-pressed', String(state.classMode));

      if (badgeCrm) {
        badgeCrm.textContent = state.enabled ? 'ON' : 'OFF';
        badgeCrm.className = `tab-badge ${state.enabled ? 'on' : 'paused'}`;
      }
      if (badgeInbox) {
        badgeInbox.textContent = state.enabled ? 'ON' : 'OFF';
        badgeInbox.className = `tab-badge ${state.enabled ? 'on' : 'paused'}`;
      }

      stylePills.forEach((pill) => {
        const isCurrent = pill.dataset.style === state.style;
        pill.classList.toggle('active', isCurrent);
        pill.setAttribute('aria-pressed', String(isCurrent));
      });

      if (blurRange) {
        blurRange.disabled = state.style !== 'blur' || !state.enabled;
      }

      document.querySelectorAll('.mask-target').forEach((el) => {
        applyMaskToSpan(el, state.enabled);
      });

      document.querySelectorAll('.class-target').forEach((el) => {
        applyMaskToSpan(el, state.enabled && state.classMode);
      });

      applyMaskToInputs(state.enabled);
    }

    powerBtn.addEventListener('click', () => {
      state.enabled = !state.enabled;
      renderDemo();
    });

    classBtn.addEventListener('click', () => {
      state.classMode = !state.classMode;
      if (state.classMode && !state.enabled) {
        state.enabled = true;
      }
      renderDemo();
    });

    stylePills.forEach((pill) => {
      pill.addEventListener('click', () => {
        state.style = pill.dataset.style;
        renderDemo();
      });
    });

    blurRange?.addEventListener('input', () => {
      state.intensity = Number(blurRange.value);
      renderDemo();
    });

    tabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const key = tab.dataset.tab;
        state.activeTab = key;
        tabs.forEach((t) => {
          const active = t === tab;
          t.classList.toggle('active', active);
          t.setAttribute('aria-selected', String(active));
        });
        Object.entries(panels).forEach(([panelKey, panelEl]) => {
          if (!panelEl) return;
          const isMatch = panelKey === key;
          panelEl.classList.toggle('active', isMatch);
          panelEl.hidden = !isMatch;
        });
      });
    });

    addRowBtn?.addEventListener('click', () => {
      const sample = sampleRows[state.extraIndex % sampleRows.length];
      state.extraIndex += 1;

      const tr = document.createElement('tr');
      const cells = [
        { cls: 'class-target', text: sample.name },
        { cls: 'mask-target', text: sample.email },
        { cls: 'mask-target', text: sample.phone },
        { cls: 'mask-target', text: sample.deal }
      ];

      cells.forEach((cell) => {
        const td = document.createElement('td');
        const span = document.createElement('span');
        span.className = cell.cls;
        span.dataset.raw = cell.text;
        span.textContent = cell.text;
        td.appendChild(span);
        tr.appendChild(td);
      });

      crmBody.appendChild(tr);
      renderDemo();
    });

    renderDemo();
  }

  // --- Copy Clone Command ---
  function initCopyButton() {
    const btn = document.getElementById('copyCloneBtn');
    if (!btn) return;
    btn.addEventListener('click', async () => {
      const text = 'git clone <https://github.com/himanshu-jangra/Pixelate.git>';
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Copied!';
        setTimeout(() => {
          btn.textContent = 'Copy';
        }, 1800);
      } catch {
        btn.textContent = 'Copy';
      }
    });
  }

  // --- Accessible FAQ Accordion ---
  function initFaqAccordion() {
    const triggers = Array.from(document.querySelectorAll('.faq-trigger'));
    triggers.forEach((trigger) => {
      trigger.addEventListener('click', () => {
        const expanded = trigger.getAttribute('aria-expanded') === 'true';
        const panelId = trigger.getAttribute('aria-controls');
        const panel = panelId ? document.getElementById(panelId) : null;
        if (!panel) return;

        trigger.setAttribute('aria-expanded', String(!expanded));
        panel.hidden = expanded;
      });
    });
  }

  document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initMobileMenu();
    initScrollReveal();
    initLiveDemo();
    initCopyButton();
    initFaqAccordion();
  });
})();
