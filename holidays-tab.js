import { doc, deleteDoc } from './vendor/firebase/firebase-firestore.js';

(function () {
  'use strict';

  const NATIONAL_HOLIDAYS = {
    '01-01': "New Year's Day",
    '03-08': "International Women's Day",
    '04-14': 'Pi Mai Lao (Day 1)',
    '04-15': 'Pi Mai Lao (Day 2)',
    '04-16': 'Pi Mai Lao (Day 3)',
    '05-01': 'International Labour Day',
    '06-01': "International Children's Day",
    '07-20': "Lao Women's Union Day",
    '10-06': 'Vientiane Boat Racing Festival',
    '10-07': "National Teacher's Day",
    '11-24': 'That Luang Festival',
    '12-02': 'Lao National Day'
  };

  const ACTIVE_TAB_CLS =
    'px-4 sm:px-5 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition bg-slate-900 text-white shadow-md shadow-indigo-600/20 whitespace-nowrap flex items-center space-x-2';
  const INACTIVE_TAB_CLS =
    'px-4 sm:px-5 py-2.5 rounded-xl font-semibold text-xs sm:text-sm transition bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50 whitespace-nowrap flex items-center space-x-2';

  function esc(str) {
    return String(str == null ? '' : str).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    }[c]));
  }

  function getStore(key, fallback) {
    try {
      const raw = window.DB ? window.DB.getItem(key) : localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function setStore(key, val) {
    const str = JSON.stringify(val);
    if (window.DB) window.DB.setItem(key, str);
    else localStorage.setItem(key, str);
  }

  function isDirector() {
    try {
      if (window.FB && window.FB.me && window.FB.me.role === 'director') return true;
      if (typeof window.currentUser !== 'undefined' && window.currentUser && window.currentUser.role === 'director') return true;
      const badge = document.getElementById('userBadge');
      if (badge && /\(director\)/i.test(badge.textContent || '')) return true;
      const empTabBtn = document.getElementById('tabBtnEmployees');
      if (empTabBtn && !empTabBtn.classList.contains('hidden')) return true;
    } catch (_) {}
    return false;
  }

  function toast(title, msg, type = 'success', icon = 'calendar-check') {
    if (typeof window.showSaiToast === 'function') {
      window.showSaiToast(title, msg, type, icon);
    } else {
      alert(title + ': ' + msg);
    }
  }

  function getRegionalHolidays() {
    const list = getStore('wp_regional_holidays', []);
    if (!Array.isArray(list)) return [];
    return list.filter((h) => h && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && String(h.name || '').trim());
  }

  function getNationalHolidaysForYear(year) {
    const y = String(year);
    return Object.entries(NATIONAL_HOLIDAYS).map(([mmdd, name]) => ({
      id: 'nat-' + y + '-' + mmdd,
      date: y + '-' + mmdd,
      name,
      category: 'NATIONAL',
      recurring: true
    }));
  }

  function populateYearSelect() {
    const sel = document.getElementById('holidayYearSelect');
    if (!sel) return;
    const nowYear = new Date().getFullYear();
    const years = new Set();
    for (let y = nowYear - 2; y <= nowYear + 2; y++) years.add(y);
    getRegionalHolidays().forEach((h) => {
      const y = parseInt(h.date.slice(0, 4), 10);
      if (Number.isFinite(y)) years.add(y);
    });
    const prev = sel.value ? parseInt(sel.value, 10) : nowYear;
    const sorted = [...years].sort((a, b) => a - b);
    sel.innerHTML = sorted.map((y) => `<option value="${y}">${y}</option>`).join('');
    sel.value = sorted.includes(prev) ? String(prev) : String(nowYear);
  }

  function syncPeriodControls() {
    const mode = document.getElementById('holidayPeriodMode')?.value || 'YEARLY';
    const qWrap = document.getElementById('holidayQuarterWrap');
    const mWrap = document.getElementById('holidayMonthWrap');
    if (qWrap) qWrap.classList.toggle('hidden', mode !== 'QUARTERLY');
    if (mWrap) mWrap.classList.toggle('hidden', mode !== 'MONTHLY');
  }

  function getFilteredHolidays() {
    const category = document.getElementById('holidayCategoryFilter')?.value || 'ALL';
    const mode = document.getElementById('holidayPeriodMode')?.value || 'YEARLY';
    const year = parseInt(document.getElementById('holidayYearSelect')?.value || new Date().getFullYear(), 10);
    const quarter = parseInt(document.getElementById('holidayQuarterSelect')?.value || '1', 10);
    const month = parseInt(document.getElementById('holidayMonthSelect')?.value || String(new Date().getMonth() + 1), 10);

    const national = getNationalHolidaysForYear(year);
    const regional = getRegionalHolidays()
      .filter((h) => parseInt(h.date.slice(0, 4), 10) === year)
      .map((h) => ({
        id: h.id,
        date: h.date,
        name: String(h.name || '').trim(),
        category: 'REGIONAL',
        recurring: false
      }));

    const matchesPeriod = (item) => {
      const m = parseInt(item.date.slice(5, 7), 10);
      if (mode === 'MONTHLY') return m === month;
      if (mode === 'QUARTERLY') return Math.ceil(m / 3) === quarter;
      return true;
    };

    const periodNational = national.filter(matchesPeriod);
    const periodRegional = regional.filter(matchesPeriod);

    let combined = [];
    if (category === 'NATIONAL') combined = periodNational;
    else if (category === 'REGIONAL') combined = periodRegional;
    else combined = [...periodNational, ...periodRegional];

    combined.sort((a, b) => a.date.localeCompare(b.date) || a.category.localeCompare(b.category));

    return {
      items: combined,
      nationalCount: periodNational.length,
      regionalCount: periodRegional.length,
      totalCount: combined.length,
      category,
      mode,
      year,
      quarter,
      month
    };
  }

  function formatWeekday(dateStr) {
    try {
      return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long' });
    } catch (_) {
      return '';
    }
  }

  function renderHolidaysTab() {
    populateYearSelect();
    syncPeriodControls();

    const director = isDirector();
    const addCard = document.getElementById('holidaysDirectorAddCard');
    const actionHdr = document.getElementById('holidayActionColHeader');
    if (addCard) addCard.classList.toggle('hidden', !director);
    if (actionHdr) actionHdr.classList.toggle('hidden', !director);

    const data = getFilteredHolidays();

    const elTotal = document.getElementById('holidayCountTotal');
    const elNat = document.getElementById('holidayCountNational');
    const elReg = document.getElementById('holidayCountRegional');
    if (elTotal) elTotal.textContent = String(data.totalCount);
    if (elNat) elNat.textContent = String(data.nationalCount);
    if (elReg) elReg.textContent = String(data.regionalCount);

    const tbody = document.getElementById('holidaysTableBody');
    if (!tbody) return;

    if (!data.items.length) {
      const cols = director ? 6 : 5;
      tbody.innerHTML = `<tr><td colspan="${cols}" class="p-6 text-center text-slate-500">No holidays found for the selected filter.</td></tr>`;
    } else {
      tbody.innerHTML = data.items
        .map((h) => {
          const isNat = h.category === 'NATIONAL';
          const catBadge = isNat
            ? '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-indigo-500/15 text-indigo-400 border border-indigo-500/30">National Holiday</span>'
            : '<span class="px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">Regional Holiday</span>';
          const scopeText = isNat ? 'Every Year (Fixed)' : 'Year-Specific (Director)';
          const actionCell = director
            ? `<td class="py-3 px-4">${
                isNat
                  ? '<span class="text-[11px] text-slate-400 font-medium">Fixed</span>'
                  : `<button type="button" data-del-holiday-id="${esc(h.id)}" class="holiday-del-btn text-rose-500 hover:text-rose-400 font-bold text-xs inline-flex items-center gap-1"><i class="fa-solid fa-trash-can"></i><span>Delete</span></button>`
              }</td>`
            : '';

          return `
            <tr class="hover:bg-slate-50/50 dark:hover:bg-slate-800/40 transition">
              <td class="py-3 px-4 font-mono font-bold text-slate-800 dark:text-slate-100">${esc(h.date)}</td>
              <td class="py-3 px-4 text-slate-600 dark:text-slate-300">${esc(formatWeekday(h.date))}</td>
              <td class="py-3 px-4 font-bold text-slate-900 dark:text-white">${esc(h.name)}</td>
              <td class="py-3 px-4">${catBadge}</td>
              <td class="py-3 px-4 text-slate-500 dark:text-slate-400">${scopeText}</td>
              ${actionCell}
            </tr>
          `;
        })
        .join('');

      if (director) {
        tbody.querySelectorAll('.holiday-del-btn').forEach((btn) => {
          btn.addEventListener('click', () => {
            deleteHolidayById(btn.getAttribute('data-del-holiday-id'));
          });
        });
      }
    }

    const footer = document.getElementById('holidaySummaryFooter');
    if (footer) {
      const periodLabel =
        data.mode === 'MONTHLY'
          ? `${data.year} - ${new Date(data.year, data.month - 1, 1).toLocaleString('en-US', { month: 'long' })}`
          : data.mode === 'QUARTERLY'
          ? `${data.year} - Q${data.quarter}`
          : `${data.year} (Full Year)`;
      footer.innerHTML = `<span>Period: <b class="text-slate-200">${esc(periodLabel)}</b></span><span>Showing <b class="text-slate-200">${data.totalCount}</b> holiday(s) &bull; ${data.nationalCount} National, ${data.regionalCount} Regional</span>`;
    }
  }

  async function handleAddHolidayFromTab(e) {
    e.preventDefault();
    if (!isDirector()) {
      alert('Only the Director can add regional holidays.');
      return;
    }
    const dateInput = document.getElementById('holidayTabAddDate');
    const nameInput = document.getElementById('holidayTabAddName');
    const dateVal = dateInput ? dateInput.value : '';
    const nameVal = nameInput ? nameInput.value.trim() : '';

    if (!dateVal || !nameVal) {
      alert('Please enter both a holiday date and name.');
      return;
    }
    const mmdd = dateVal.slice(5, 10);
    if (NATIONAL_HOLIDAYS[mmdd]) {
      alert(`${dateVal} is already a National Holiday (${NATIONAL_HOLIDAYS[mmdd]}).`);
      return;
    }

    const list = getRegionalHolidays();
    if (list.some((h) => h.date === dateVal)) {
      alert(`A regional holiday already exists on ${dateVal}.`);
      return;
    }

    list.push({
      id: String(Date.now()),
      date: dateVal,
      name: nameVal,
      createdAt: new Date().toISOString()
    });
    list.sort((a, b) => a.date.localeCompare(b.date));
    setStore('wp_regional_holidays', list);

    if (dateInput) dateInput.value = '';
    if (nameInput) nameInput.value = '';

    const yearSel = document.getElementById('holidayYearSelect');
    populateYearSelect();
    if (yearSel) yearSel.value = dateVal.slice(0, 4);

    renderHolidaysTab();
    if (typeof window.renderRegionalHolidayAdmin === 'function') window.renderRegionalHolidayAdmin();
    if (typeof window.renderLeaveSheet === 'function') window.renderLeaveSheet();

    toast('Regional Holiday Added', `${nameVal} (${dateVal}) saved and counted.`, 'success', 'calendar-plus');
  }

  async function deleteHolidayById(id) {
    if (!isDirector()) {
      alert('Only the Director can manage regional holidays.');
      return;
    }
    if (!confirm('Delete this regional holiday?')) return;

    const next = getRegionalHolidays().filter((h) => String(h.id) !== String(id));
    setStore('wp_regional_holidays', next);

    try {
      const fdb = window.FB && window.FB.fdb;
      if (fdb && id) {
        await deleteDoc(doc(fdb, 'holidays', String(id)));
      }
    } catch (_) {}

    renderHolidaysTab();
    if (typeof window.renderRegionalHolidayAdmin === 'function') window.renderRegionalHolidayAdmin();
    if (typeof window.renderLeaveSheet === 'function') window.renderLeaveSheet();

    toast('Regional Holiday Removed', 'Holiday list updated.', 'info', 'calendar-minus');
  }

  function exportHolidaysCsv() {
    const data = getFilteredHolidays();
    const rows = [['Date', 'Day', 'Holiday Name', 'Category', 'Schedule']];
    data.items.forEach((h) => {
      rows.push([
        h.date,
        formatWeekday(h.date),
        h.name,
        h.category === 'NATIONAL' ? 'National Holiday' : 'Regional Holiday',
        h.recurring ? 'Every Year' : 'Year-Specific'
      ]);
    });
    const csv = rows
      .map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `SMA-Holidays-${data.year}-${data.mode.toLowerCase()}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function showHolidaysViewOnly() {
    const tabViews = [
      'tabPunchView',
      'tabLeavesView',
      'tabProfileView',
      'tabSalaryView',
      'tabDirectorView',
      'tabEmployeesView',
      'tabChatView'
    ];
    const tabBtns = [
      'tabBtnPunch',
      'tabBtnLeaves',
      'tabBtnProfile',
      'tabBtnSalary',
      'tabBtnDirector',
      'tabBtnEmployees',
      'tabBtnChat'
    ];
    tabViews.forEach((id) => document.getElementById(id)?.classList.add('hidden'));
    tabBtns.forEach((id) => {
      const btn = document.getElementById(id);
      if (btn) btn.className = INACTIVE_TAB_CLS + (btn.classList.contains('hidden') ? ' hidden' : '');
    });

    const view = document.getElementById('tabHolidaysView');
    const btn = document.getElementById('tabBtnHolidays');
    if (view) view.classList.remove('hidden');
    if (btn) btn.className = ACTIVE_TAB_CLS;
    window.__tab = 'holidays';
    renderHolidaysTab();
  }

  function initHolidaysTab() {
    const now = new Date();
    const mSel = document.getElementById('holidayMonthSelect');
    const qSel = document.getElementById('holidayQuarterSelect');
    if (mSel) mSel.value = String(now.getMonth() + 1);
    if (qSel) qSel.value = String(Math.ceil((now.getMonth() + 1) / 3));

    populateYearSelect();

    ['holidayCategoryFilter', 'holidayPeriodMode', 'holidayYearSelect', 'holidayQuarterSelect', 'holidayMonthSelect'].forEach((id) => {
      document.getElementById(id)?.addEventListener('change', renderHolidaysTab);
    });

    document.getElementById('holidayTabAddForm')?.addEventListener('submit', handleAddHolidayFromTab);
    document.getElementById('holidayExportCsvBtn')?.addEventListener('click', exportHolidaysCsv);

    if (typeof window.switchTab === 'function' && !window.switchTab.__holidaysWrapped) {
      const origSwitchTab = window.switchTab;
      window.switchTab = function (tab, ...rest) {
        if (tab === 'holidays') {
          showHolidaysViewOnly();
          return;
        }
        document.getElementById('tabHolidaysView')?.classList.add('hidden');
        const hBtn = document.getElementById('tabBtnHolidays');
        if (hBtn) hBtn.className = INACTIVE_TAB_CLS;
        return origSwitchTab.call(this, tab, ...rest);
      };
      window.switchTab.__holidaysWrapped = true;
    }

    if (typeof window.onDataChanged === 'function' && !window.onDataChanged.__holidaysWrapped) {
      const origOnDataChanged = window.onDataChanged;
      window.onDataChanged = function (...args) {
        const res = origOnDataChanged.apply(this, args);
        const view = document.getElementById('tabHolidaysView');
        if (view && !view.classList.contains('hidden')) {
          renderHolidaysTab();
        }
        return res;
      };
      window.onDataChanged.__holidaysWrapped = true;
    }

    window.renderHolidaysTab = renderHolidaysTab;
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initHolidaysTab);
  } else {
    initHolidaysTab();
  }
})();
