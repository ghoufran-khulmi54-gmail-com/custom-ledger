const FINANCE_VIEWS = new Set([
  'border',
  'customers',
  'daily',
  'ghofran',
  'partners',
  'remittances',
  'saraf',
  'settlements',
  'training',
]);

const PAGE_VIEWS = {
  'partners.html': 'partners',
  'remittances.html': 'remittances',
  'saraf.html': 'saraf',
};

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

let settingsReturnFocus = null;
let settingsWasOpen = false;
let openingFromMobileNavigation = false;

export function getMobileTabForRoute(href) {
  const url = new URL(href, 'https://gomrok.local');
  const page = url.pathname.split('/').pop();
  const view = url.searchParams.get('view') || PAGE_VIEWS[page] || 'dashboard';

  if (view === 'dashboard' && url.hash === '#searchInput') return 'vehicles';
  if (view === 'tracking') return 'tracking';
  if (view === 'daily' && url.hash === '#remittanceCashPeriodReports') return 'reports';
  if (FINANCE_VIEWS.has(view)) return 'finance';
  if (view === 'history') return 'reports';
  if (view === 'guide') return 'settings';
  return 'dashboard';
}

function refreshMobileNavigation() {
  const url = new URL(window.location.href);
  const settingsModal = document.getElementById('settingsModal');
  const settingsOpen = settingsModal?.classList.contains('open');
  const activeTab = settingsOpen ? 'settings' : getMobileTabForRoute(url.href);

  document.querySelectorAll('.mobile-navigation [data-mobile-tab]').forEach((tab) => {
    const isActive = tab.dataset.mobileTab === activeTab;
    if (tab instanceof HTMLButtonElement) {
      tab.setAttribute('aria-expanded', String(settingsOpen));
    } else if (isActive) {
      tab.setAttribute('aria-current', 'page');
    } else {
      tab.removeAttribute('aria-current');
    }
  });
  document.querySelectorAll('[aria-controls="settingsModal"]').forEach((trigger) => {
    trigger.setAttribute('aria-expanded', String(settingsOpen));
  });

  if (settingsOpen && !settingsWasOpen) {
    settingsModal.querySelector('[role="dialog"]')?.focus();
  } else if (!settingsOpen && settingsWasOpen && settingsReturnFocus?.isConnected) {
    settingsReturnFocus.focus();
    settingsReturnFocus = null;
  }
  settingsWasOpen = Boolean(settingsOpen);

  if (url.searchParams.get('view') === 'daily' && url.hash === '#remittanceCashPeriodReports') {
    window.requestAnimationFrame(() => {
      document.getElementById('remittanceCashPeriodReports')?.scrollIntoView({ block: 'start' });
    });
  }
}

function visibleFocusableElements(container) {
  return [...container.querySelectorAll(FOCUSABLE_SELECTOR)].filter((element) => (
    !element.hidden
    && element.getAttribute('aria-hidden') !== 'true'
    && element.getClientRects().length > 0
  ));
}

function handleSettingsKeyboard(event) {
  const settingsModal = document.getElementById('settingsModal');
  if (!settingsModal?.classList.contains('open')) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    document.getElementById('btnCloseSettingsModal')?.click();
    return;
  }
  if (event.key !== 'Tab') return;

  const dialog = settingsModal.querySelector('[role="dialog"]');
  const focusable = visibleFocusableElements(dialog);
  if (focusable.length === 0) {
    event.preventDefault();
    dialog?.focus();
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (
    document.activeElement === first
    || document.activeElement === dialog
    || !dialog.contains(document.activeElement)
  )) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && (
    document.activeElement === last
    || document.activeElement === dialog
    || !dialog.contains(document.activeElement)
  )) {
    event.preventDefault();
    first.focus();
  }
}

function initializeMobileNavigation() {
  const mobileTrigger = document.getElementById('btnOpenSettingsMobile');
  const headerTrigger = document.getElementById('btnOpenSettings');
  const settingsModal = document.getElementById('settingsModal');

  mobileTrigger?.addEventListener('click', () => {
    settingsReturnFocus = mobileTrigger;
    openingFromMobileNavigation = true;
    document.getElementById('btnOpenSettings')?.click();
    openingFromMobileNavigation = false;
  });
  headerTrigger?.addEventListener('click', () => {
    if (!openingFromMobileNavigation) settingsReturnFocus = headerTrigger;
  }, true);

  refreshMobileNavigation();
  if (settingsModal) {
    new MutationObserver(refreshMobileNavigation).observe(settingsModal, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
  document.addEventListener('keydown', handleSettingsKeyboard, true);
  window.addEventListener('popstate', refreshMobileNavigation);
  window.addEventListener('hashchange', refreshMobileNavigation);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeMobileNavigation, { once: true });
  } else {
    initializeMobileNavigation();
  }
}
