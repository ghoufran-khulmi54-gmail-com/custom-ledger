const TABLE_SELECTOR = 'table[data-mobile-cards]';

function columnLabels(table) {
  const headerRow = table.tHead?.rows[0];
  if (!headerRow) return [];

  return [...headerRow.cells].map((cell, index) => {
    const label = cell.textContent.replace(/\s+/g, ' ').trim();
    return label || `ستون ${index + 1}`;
  });
}

function applyMobileLabels(table) {
  const labels = columnLabels(table);
  if (!labels.length) return;

  table.classList.add('mobile-card-table');
  table.setAttribute('role', 'table');
  table.tHead?.setAttribute('role', 'rowgroup');
  table.tBodies[0]?.setAttribute('role', 'rowgroup');
  table.closest('.table-container')?.classList.add('has-mobile-cards');

  table.tHead?.rows[0]?.setAttribute('role', 'row');
  table.tHead?.querySelectorAll('th').forEach((header) => {
    header.setAttribute('role', 'columnheader');
  });

  for (const row of table.tBodies[0]?.rows || []) {
    row.setAttribute('role', 'row');
    [...row.cells].forEach((cell, index) => {
      cell.setAttribute('role', 'cell');
      cell.dataset.mobileLabel = labels[index] || `ستون ${index + 1}`;
      if (cell.colSpan > 1) cell.dataset.mobileSpan = 'true';
      if (index === 0) cell.dataset.mobilePrimary = 'true';
      if (/عملیات|اقدام/.test(cell.dataset.mobileLabel)) {
        cell.dataset.mobileAction = 'true';
      }
    });
  }
}

function initializeMobileCardTables() {
  document.querySelectorAll(TABLE_SELECTOR).forEach((table) => {
    applyMobileLabels(table);
    const body = table.tBodies[0];
    if (!body) return;

    new MutationObserver(() => applyMobileLabels(table)).observe(body, {
      childList: true,
      subtree: true,
    });
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeMobileCardTables, { once: true });
  } else {
    initializeMobileCardTables();
  }
}
