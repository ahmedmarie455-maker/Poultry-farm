(function (root) {
  'use strict';
  const ERP = root.Mar3yERP;
  const U = ERP.Utils;
  const UI = (root.Mar3yUI = root.Mar3yUI || {});

  const activeCharts = {};
  const tableStates = {};

  function destroyCharts(prefix = '') {
    Object.keys(activeCharts).forEach(k => {
      if (!prefix || k.startsWith(prefix)) {
        try { activeCharts[k].destroy(); } catch (_) {}
        delete activeCharts[k];
      }
    });
  }

  function renderChart(canvasId, config) {
    const el = document.getElementById(canvasId);
    if (!el || typeof Chart === 'undefined') return null;
    if (activeCharts[canvasId]) {
      try { activeCharts[canvasId].destroy(); } catch (_) {}
    }
    const isDark = document.documentElement.classList.contains('dark');
    const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,28,22,0.07)';
    const textColor = isDark ? '#b1bdb6' : '#4a574f';
    const opts = Object.assign({
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { labels: { color: textColor, font: { family: 'IBM Plex Sans Arabic', size: 11 } } },
        tooltip: { rtl: true, titleFont: { family: 'IBM Plex Sans Arabic' }, bodyFont: { family: 'Inter' } }
      },
      scales: config.type === 'doughnut' || config.type === 'pie' ? undefined : {
        x: { grid: { display: false }, ticks: { color: textColor, font: { size: 10.5 } } },
        y: { grid: { color: gridColor }, ticks: { color: textColor, font: { size: 10.5 } } }
      }
    }, config.options || {});
    activeCharts[canvasId] = new Chart(el, { type: config.type, data: config.data, options: opts });
    return activeCharts[canvasId];
  }

  function showToast(msg, type = 'success') {
    const c = document.getElementById('toast-container');
    if (!c) return;
    const styles = {
      success: 'background:#0f4c3a;color:#fff;border-color:#10b981;',
      error: 'background:#991b1b;color:#fff;border-color:#f87171;',
      warning: 'background:#92400e;color:#fff;border-color:#fbbf24;',
      info: 'background:#1e293b;color:#fff;border-color:#64748b;'
    };
    const el = document.createElement('div');
    el.className = 'px-4 py-2.5 rounded-xl border shadow-xl text-xs font-semibold flex items-center gap-2';
    el.style.cssText = styles[type] || styles.info;
    el.innerHTML = `<i data-lucide="${type === 'error' ? 'alert-circle' : (type === 'warning' ? 'alert-triangle' : 'check-circle')}" class="w-4 h-4 flex-shrink-0"></i><span>${U.esc(msg)}</span>`;
    c.appendChild(el);
    if (root.lucide) root.lucide.createIcons();
    setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 3400);
  }

  let modalDirty = false;
  function openModal(title, bodyHtml, maxWidth = 'max-w-2xl') {
    modalDirty = false;
    const box = document.getElementById('modal-box');
    box.className = `erp-card-flush w-full ${maxWidth} max-h-[90vh] flex flex-col shadow-2xl`;
    document.getElementById('modal-title').textContent = title;
    const body = document.getElementById('modal-body');
    body.innerHTML = bodyHtml;
    body.querySelectorAll('input,select,textarea').forEach(inp => {
      inp.addEventListener('change', () => { modalDirty = true; }, { once: true });
    });
    // Prevent accidental double submission on forms inside modal
    body.querySelectorAll('form').forEach(frm => {
      frm.addEventListener('submit', () => {
        const sub = frm.querySelector('button[type="submit"], button:not([type])');
        if (sub && !sub.disabled) {
          sub.disabled = true;
          setTimeout(() => { sub.disabled = false; }, 900);
        }
      });
    });
    document.getElementById('modal-overlay').classList.remove('hidden');
    if (root.lucide) root.lucide.createIcons();
  }

  function closeModal(force = false) {
    if (!force && modalDirty) {
      if (!confirm('توجد تعديلات غير محفوظة. هل تريد إغلاق النافذة؟')) return;
    }
    modalDirty = false;
    document.getElementById('modal-overlay').classList.add('hidden');
  }

  function openDrawer(title, bodyHtml) {
    document.getElementById('drawer-title').textContent = title;
    document.getElementById('drawer-body').innerHTML = bodyHtml;
    document.getElementById('drawer-overlay').classList.remove('hidden');
    if (root.lucide) root.lucide.createIcons();
  }

  function closeDrawer() {
    document.getElementById('drawer-overlay').classList.add('hidden');
  }

  function kpiCard({ label, value, sub = '', icon = 'activity', tone = 'neutral', onClick = '' }) {
    const toneStyles = {
      brand: 'background:var(--brand-soft);color:var(--brand-soft-text);',
      success: 'background:var(--status-success-bg);color:var(--status-success);',
      warn: 'background:var(--status-warn-bg);color:var(--status-warn);',
      danger: 'background:var(--status-danger-bg);color:var(--status-danger);',
      info: 'background:var(--status-info-bg);color:var(--status-info);',
      neutral: 'background:var(--bg-subtle);color:var(--text-secondary);'
    };
    const tag = onClick ? 'button' : 'div';
    return `<${tag} ${onClick ? `onclick="${onClick}"` : ''} class="erp-card text-right flex items-start justify-between gap-3 w-full ${onClick ? 'hover:border-emerald-600/60 cursor-pointer transition' : ''}">
      <div class="min-w-0 flex-1">
        <div class="text-[11.5px] font-semibold truncate" style="color:var(--text-muted);">${U.esc(label)}</div>
        <div class="text-lg sm:text-xl font-bold mt-1 num truncate">${U.esc(value)}</div>
        ${sub ? `<div class="text-[11px] mt-1 truncate" style="color:var(--text-secondary);">${sub}</div>` : ''}
      </div>
      <div class="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style="${toneStyles[tone] || toneStyles.neutral}">
        <i data-lucide="${icon}" class="w-4 h-4"></i>
      </div>
    </${tag}>`;
  }

  function emptyState(icon, title, subtitle, actionHtml = '') {
    return `<div class="p-10 text-center space-y-2">
      <div class="w-11 h-11 rounded-xl mx-auto flex items-center justify-center" style="background:var(--bg-subtle);color:var(--text-muted);"><i data-lucide="${icon}" class="w-5 h-5"></i></div>
      <div class="font-bold text-sm">${U.esc(title)}</div>
      <div class="text-xs max-w-md mx-auto" style="color:var(--text-muted);">${U.esc(subtitle)}</div>
      ${actionHtml ? `<div class="pt-2">${actionHtml}</div>` : ''}
    </div>`;
  }

  // Reusable DataTable with Search, Sorting, Pagination & CSV Export
  function renderDataTable(tableId, { columns, rows, emptyText = 'لا توجد سجلات مطابقة', pageSize = 15, exportName = '', actionsHtml = '' }) {
    const st = (tableStates[tableId] = tableStates[tableId] || { q: '', sortKey: '', sortDir: 'desc', page: 1 });
    const term = (st.q || '').trim().toLowerCase();
    let filtered = rows.filter(r => {
      if (!term) return true;
      return columns.some(col => {
        const val = typeof col.raw === 'function' ? col.raw(r) : r[col.key];
        return String(val ?? '').toLowerCase().includes(term);
      });
    });

    if (st.sortKey) {
      const col = columns.find(c => c.key === st.sortKey);
      filtered = filtered.slice().sort((a, b) => {
        const va = col && typeof col.raw === 'function' ? col.raw(a) : a[st.sortKey];
        const vb = col && typeof col.raw === 'function' ? col.raw(b) : b[st.sortKey];
        const na = Number(va), nb = Number(vb);
        let cmp = (!isNaN(na) && !isNaN(nb) && va !== '' && vb !== '') ? (na - nb) : String(va ?? '').localeCompare(String(vb ?? ''), 'ar');
        return st.sortDir === 'asc' ? cmp : -cmp;
      });
    }

    const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
    if (st.page > totalPages) st.page = totalPages;
    const paged = filtered.slice((st.page - 1) * pageSize, st.page * pageSize);

    // Cache export payload
    UI.__tableExports = UI.__tableExports || {};
    UI.__tableExports[tableId] = {
      name: exportName || tableId,
      headers: columns.filter(c => !c.noExport).map(c => c.label),
      rows: filtered.map(r => columns.filter(c => !c.noExport).map(c => typeof c.raw === 'function' ? c.raw(r) : (r[c.key] ?? '')))
    };

    return `
      <div class="erp-card-flush">
        <div class="p-3 border-b flex flex-wrap items-center justify-between gap-2 no-print" style="border-color:var(--border-subtle);">
          <div class="flex items-center gap-2 flex-1 min-w-[200px] max-w-sm">
            <input type="text" value="${U.esc(st.q)}" oninput="Mar3yUI.tableSearch('${tableId}', this.value)" placeholder="بحث وتصفية في الجدول (${filtered.length} سجل)..." class="erp-input py-1.5 text-xs" />
          </div>
          <div class="flex flex-wrap items-center gap-1.5">
            ${actionsHtml}
            ${exportName ? `<button onclick="Mar3yUI.exportTable('${tableId}')" class="btn btn-secondary btn-sm"><i data-lucide="download" class="w-3.5 h-3.5"></i><span>تصدير CSV</span></button>` : ''}
          </div>
        </div>
        <div class="erp-table-wrap">
          <table class="erp-table">
            <thead>
              <tr>
                ${columns.map(col => `<th class="${col.className || ''}">
                  ${col.sortable === false ? U.esc(col.label) : `<button onclick="Mar3yUI.tableSort('${tableId}','${col.key}')" class="inline-flex items-center gap-1 hover:underline font-bold">${U.esc(col.label)}${st.sortKey === col.key ? (st.sortDir === 'asc' ? ' ▲' : ' ▼') : ''}</button>`}
                </th>`).join('')}
              </tr>
            </thead>
            <tbody>
              ${!paged.length ? `<tr><td colspan="${columns.length}" class="p-8 text-center" style="color:var(--text-muted);">${U.esc(emptyText)}</td></tr>` :
                paged.map(r => `<tr class="${r.voided ? 'row-voided' : ''}">
                  ${columns.map(col => `<td class="${col.tdClass || ''}">${typeof col.render === 'function' ? col.render(r) : U.esc(r[col.key] ?? '-')}</td>`).join('')}
                </tr>`).join('')}
            </tbody>
          </table>
        </div>
        ${totalPages > 1 ? `
          <div class="px-3.5 py-2 border-t flex items-center justify-between text-xs no-print" style="border-color:var(--border-subtle);background:var(--bg-subtle);">
            <span style="color:var(--text-muted);">صفحة <strong class="num">${st.page}</strong> من <strong class="num">${totalPages}</strong> (إجمالي <span class="num">${filtered.length}</span>)</span>
            <div class="flex gap-1.5">
              <button ${st.page <= 1 ? 'disabled' : ''} onclick="Mar3yUI.tablePage('${tableId}', ${st.page - 1})" class="btn btn-secondary btn-sm">السابق</button>
              <button ${st.page >= totalPages ? 'disabled' : ''} onclick="Mar3yUI.tablePage('${tableId}', ${st.page + 1})" class="btn btn-secondary btn-sm">التالي</button>
            </div>
          </div>` : ''}
      </div>`;
  }

  UI.tableSearch = (id, q) => { tableStates[id] = Object.assign(tableStates[id] || {}, { q, page: 1 }); UI.renderCurrentSection(); };
  UI.tableSort = (id, key) => {
    const st = (tableStates[id] = tableStates[id] || { q: '', sortKey: '', sortDir: 'desc', page: 1 });
    st.sortDir = (st.sortKey === key && st.sortDir === 'desc') ? 'asc' : 'desc';
    st.sortKey = key;
    UI.renderCurrentSection();
  };
  UI.tablePage = (id, p) => { tableStates[id] = Object.assign(tableStates[id] || {}, { page: p }); UI.renderCurrentSection(); };
  UI.exportTable = (id) => {
    const exp = UI.__tableExports?.[id];
    if (exp) { U.exportCSV(exp.name, exp.headers, exp.rows); showToast('تم تصدير ملف CSV بنجاح'); }
  };

  Object.assign(UI, { destroyCharts, renderChart, showToast, openModal, closeModal, openDrawer, closeDrawer, kpiCard, emptyState, renderDataTable });
})(window);
