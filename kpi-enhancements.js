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

  function getStore(key, fallback) {
    try {
      const raw = window.DB ? window.DB.getItem(key) : localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function todayIso() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function getRegionalMap() {
    const list = getStore('wp_regional_holidays', []);
    const map = {};
    if (Array.isArray(list)) {
      list.forEach((h) => {
        if (h && /^\d{4}-\d{2}-\d{2}$/.test(h.date) && String(h.name || '').trim()) {
          map[h.date] = String(h.name).trim();
        }
      });
    }
    return map;
  }

  function getHoliday(dateStr, regionalMap) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr || '')) return null;
    const mmdd = dateStr.slice(5, 10);
    if (NATIONAL_HOLIDAYS[mmdd]) return { title: NATIONAL_HOLIDAYS[mmdd], category: 'National Holiday' };
    if (regionalMap[dateStr]) return { title: regionalMap[dateStr], category: 'Regional Holiday' };
    return null;
  }

  function isSunday(dateStr) {
    const d = new Date(dateStr + 'T00:00:00');
    return d.getDay() === 0;
  }

  function enumerateDates(startStr, endStr) {
    const out = [];
    if (!startStr || !endStr || startStr > endStr) return out;
    const cur = new Date(startStr + 'T00:00:00');
    const end = new Date(endStr + 'T00:00:00');
    let guard = 0;
    while (cur <= end && guard < 400) {
      const y = cur.getFullYear();
      const m = String(cur.getMonth() + 1).padStart(2, '0');
      const d = String(cur.getDate()).padStart(2, '0');
      out.push(`${y}-${m}-${d}`);
      cur.setDate(cur.getDate() + 1);
      guard++;
    }
    return out;
  }

  function getMonthRange(ym) {
    const m = ym && /^\d{4}-\d{2}$/.test(ym) ? ym : todayIso().slice(0, 7);
    const [y, mo] = m.split('-').map(Number);
    const lastDay = new Date(y, mo, 0).getDate();
    return {
      start: `${m}-01`,
      end: `${m}-${String(lastDay).padStart(2, '0')}`,
      label: m
    };
  }

  function parseHours(val) {
    if (val == null || val === '' || val === '-') return 0;
    if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
    const s = String(val).trim();
    const hm = s.match(/(\d+)\s*h(?:\s*(\d+)\s*m)?/i);
    if (hm) {
      return Number(hm[1] || 0) + Number(hm[2] || 0) / 60;
    }
    const colon = s.match(/^(\d+):(\d{1,2})/);
    if (colon) {
      return Number(colon[1]) + Number(colon[2]) / 60;
    }
    const num = parseFloat(s.replace(/[^0-9.]/g, ''));
    return Number.isFinite(num) ? num : 0;
  }

  function getActiveEmployeeList() {
    if (typeof window.getEmployees === 'function') {
      const list = window.getEmployees();
      if (Array.isArray(list) && list.length) return list;
    }
    if (Array.isArray(window.__users)) {
      return window.__users
        .filter((u) => u && u.role === 'employee' && u.status === 'active' && u.name)
        .map((u) => u.name)
        .sort();
    }
    return [];
  }

  function computeEmployeeStats(empName, startStr, endStr, records, leaves, regionalMap) {
    const today = todayIso();
    const dates = enumerateDates(startStr, endStr);

    const empRecsByDate = {};
    records.forEach((r) => {
      if (!r || r.empName !== empName || !r.date) return;
      if (r.date < startStr || r.date > endStr) return;
      if (!empRecsByDate[r.date]) empRecsByDate[r.date] = [];
      empRecsByDate[r.date].push(r);
    });

    const empLeavesByDate = {};
    leaves.forEach((l) => {
      if (!l || l.empName !== empName || !l.date) return;
      if (l.date < startStr || l.date > endStr) return;
      if (l.status === 'approved') {
        empLeavesByDate[l.date] = l;
      }
    });

    let totalWorkingDays = 0;
    let tillTodayWorkingDays = 0;
    let fullDays = 0;
    let halfDays = 0;
    let approvedLeaves = 0;
    let absentDays = 0;
    let totalHours = 0;

    dates.forEach((d) => {
      const hol = getHoliday(d, regionalMap);
      const sun = isSunday(d);
      const dayRecs = empRecsByDate[d] || [];

      dayRecs.forEach((r) => {
        totalHours += parseHours(r.workingHours);
      });

      if (sun || hol) return;

      totalWorkingDays++;
      if (d <= today) tillTodayWorkingDays++;

      const hasFull = dayRecs.some((r) => r.status === 'Present' || r.status === 'Late In');
      const hasHalf = !hasFull && dayRecs.some((r) => String(r.status || '').includes('Half Day'));
      const hasExplicitAbsent = !hasFull && !hasHalf && dayRecs.some((r) => r.status === 'Absent');
      const leave = empLeavesByDate[d];

      if (hasFull) {
        fullDays++;
      } else if (hasHalf) {
        halfDays++;
        if (leave) approvedLeaves += 0.5;
        else if (d <= today) absentDays += 0.5;
      } else if (leave) {
        approvedLeaves += leave.type === 'half' ? 0.5 : 1;
        if (leave.type === 'half' && d <= today) absentDays += 0.5;
      } else if (hasExplicitAbsent || d <= today) {
        absentDays += 1;
      }
    });

    const workedEquivalent = fullDays + halfDays * 0.5;
    const attendancePct = tillTodayWorkingDays > 0
      ? Math.round((workedEquivalent / tillTodayWorkingDays) * 1000) / 10
      : 0;

    return {
      empName,
      totalWorkingDays,
      tillTodayWorkingDays,
      fullDays,
      halfDays,
      approvedLeaves,
      absentDays,
      workedEquivalent,
      totalHours: Math.round(totalHours * 100) / 100,
      attendancePct
    };
  }

  function enhanceLeaveSheetKpis() {
    const empSel = document.getElementById('sheetEmpSelect');
    const monthEl = document.getElementById('sheetMonth');
    const modeEl = document.getElementById('sheetYearlyToggle');
    if (!empSel || !monthEl) return;

    const empName = empSel.value || (typeof window.currentUser !== 'undefined' && window.currentUser ? window.currentUser.name : '');
    if (!empName) return;

    const ym = monthEl.value || todayIso().slice(0, 7);
    const mode = modeEl ? modeEl.value : 'month';
    const range = mode === 'year'
      ? { start: `${ym.slice(0, 4)}-01-01`, end: `${ym.slice(0, 4)}-12-31` }
      : getMonthRange(ym);

    const records = getStore('wp_records', []);
    const leaves = getStore('wp_leaves', []);
    const regionalMap = getRegionalMap();
    const st = computeEmployeeStats(empName, range.start, range.end, records, leaves, regionalMap);

    const elPres = document.getElementById('statPresentDays');
    const elTotal = document.getElementById('statTotalWorkDays');
    const elTill = document.getElementById('statTillTodayLabel');
    const elBar = document.getElementById('workProgressBar');
    const elHalfBig = document.getElementById('statHalfDaysBig');
    const elAbs = document.getElementById('statAbsentDays');
    const elAbsSub = document.getElementById('statAbsentSub');

    if (elPres) elPres.textContent = String(st.fullDays);
    if (elTotal) elTotal.textContent = String(st.totalWorkingDays);
    if (elTill) elTill.textContent = `Till Today: ${st.fullDays} / ${st.tillTodayWorkingDays} (${st.attendancePct}%)`;
    if (elBar) {
      const pct = st.totalWorkingDays > 0 ? Math.min(100, Math.round((st.workedEquivalent / st.totalWorkingDays) * 100)) : 0;
      elBar.style.width = `${pct}%`;
    }
    if (elHalfBig) elHalfBig.textContent = String(st.halfDays);
    if (elAbs) elAbs.textContent = String(st.absentDays);
    if (elAbsSub) {
      elAbsSub.innerHTML = st.absentDays > 0
        ? `<span class="text-rose-400">Missed working days till today</span>`
        : `<span class="text-emerald-400">No unexcused absences</span>`;
    }
  }

  function getDirectorFilterContext() {
    const empVal = document.getElementById('dirFilterEmp')?.value || 'ALL';
    const monthVal = document.getElementById('dirFilterMonth')?.value || '';
    const fromVal = document.getElementById('dirFilterFrom')?.value || '';
    const toVal = document.getElementById('dirFilterTo')?.value || '';
    const statusVal = document.getElementById('dirFilterStatus')?.value || 'ALL';
    const locVal = (document.getElementById('dirFilterLocation')?.value || '').trim().toLowerCase();

    let range;
    if (fromVal && toVal && fromVal <= toVal) {
      range = { start: fromVal, end: toVal, label: `${fromVal}_to_${toVal}` };
    } else if (monthVal) {
      range = getMonthRange(monthVal);
    } else {
      range = getMonthRange(todayIso().slice(0, 7));
    }

    return { empVal, monthVal, fromVal, toVal, statusVal, locVal, range };
  }

  function enhanceDirectorKpis() {
    const ctx = getDirectorFilterContext();
    const records = getStore('wp_records', []);
    const leaves = getStore('wp_leaves', []);
    const regionalMap = getRegionalMap();

    const emps = ctx.empVal === 'ALL' ? getActiveEmployeeList() : [ctx.empVal];
    let sumFull = 0;
    let sumHalf = 0;
    let sumLeaves = 0;
    let sumAbsent = 0;
    let sumWorkDays = 0;
    let sumTillToday = 0;

    emps.forEach((emp) => {
      const st = computeEmployeeStats(emp, ctx.range.start, ctx.range.end, records, leaves, regionalMap);
      sumFull += st.fullDays;
      sumHalf += st.halfDays;
      sumLeaves += st.approvedLeaves;
      sumAbsent += st.absentDays;
      sumWorkDays = st.totalWorkingDays;
      sumTillToday = st.tillTodayWorkingDays;
    });

    // Calculate total hours from filtered records
    let filteredRecs = records.filter((r) => r && r.date >= ctx.range.start && r.date <= ctx.range.end);
    if (ctx.empVal !== 'ALL') filteredRecs = filteredRecs.filter((r) => r.empName === ctx.empVal);
    if (ctx.statusVal !== 'ALL') filteredRecs = filteredRecs.filter((r) => r.status === ctx.statusVal);
    if (ctx.locVal) {
      filteredRecs = filteredRecs.filter((r) =>
        String(r.punchInLocationName || '').toLowerCase().includes(ctx.locVal) ||
        String(r.punchOutLocationName || '').toLowerCase().includes(ctx.locVal)
      );
    }
    const totalHrs = Math.round(filteredRecs.reduce((acc, r) => acc + parseHours(r.workingHours), 0) * 100) / 100;

    const elPres = document.getElementById('dirKpiPresent');
    const elRatio = document.getElementById('dirKpiWorkRatio');
    const elHalf = document.getElementById('dirKpiHalf');
    const elLeaves = document.getElementById('dirKpiLeaves');
    const elAbsent = document.getElementById('dirKpiAbsent');
    const elAbsentSub = document.getElementById('dirKpiAbsentSub');
    const elHrsSub = document.getElementById('dirKpiHoursSub');

    if (elPres) elPres.textContent = String(sumFull);
    if (elRatio) {
      elRatio.textContent = ctx.empVal === 'ALL'
        ? `${emps.length} Emps • ${sumWorkDays} Working Days`
        : `of ${sumWorkDays} Working (${sumTillToday} Till Today)`;
    }
    if (elHalf) elHalf.textContent = String(sumHalf);
    if (elLeaves) elLeaves.textContent = String(sumLeaves);
    if (elAbsent) elAbsent.textContent = String(sumAbsent);
    if (elAbsentSub) {
      elAbsentSub.textContent = ctx.empVal === 'ALL'
        ? `Across ${emps.length} active employees`
        : `Unexcused missed till today`;
    }
    if (elHrsSub) elHrsSub.textContent = `Total Hrs: ${totalHrs}h`;
  }

  async function ensureXlsx() {
    if (window.XLSX) return window.XLSX;
    if (typeof window.loadXlsx === 'function') {
      await window.loadXlsx();
      if (window.XLSX) return window.XLSX;
    }
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js';
      s.async = true;
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
    return window.XLSX;
  }

  function applySheetFormatting(XLSX, ws, colWidths) {
    if (ws['!ref']) {
      ws['!autofilter'] = { ref: ws['!ref'] };
    }
    if (Array.isArray(colWidths)) {
      ws['!cols'] = colWidths.map((w) => ({ wch: w }));
    }
  }

  async function exportKpiMultiSheetWorkbook(source) {
    try {
      const XLSX = await ensureXlsx();
      if (!XLSX) {
        alert('Excel library could not be loaded. Please check your internet connection.');
        return;
      }

      const records = getStore('wp_records', []);
      const leaves = getStore('wp_leaves', []);
      const regionalMap = getRegionalMap();

      let empList = [];
      let range;
      let scopeLabel = 'Filtered';

      if (source === 'director') {
        const ctx = getDirectorFilterContext();
        const exportScope = document.getElementById('dirExportScopeSelect')?.value || 'FILTERED';
        if (exportScope === 'WHOLE_MONTH') {
          empList = getActiveEmployeeList();
          range = getMonthRange(ctx.monthVal || todayIso().slice(0, 7));
          scopeLabel = 'Whole_Month';
        } else {
          empList = ctx.empVal === 'ALL' ? getActiveEmployeeList() : [ctx.empVal];
          range = ctx.range;
          scopeLabel = ctx.empVal === 'ALL' ? 'All_Employees' : ctx.empVal.replace(/\s+/g, '_');
        }
      } else {
        const empSel = document.getElementById('sheetEmpSelect');
        const monthEl = document.getElementById('sheetMonth');
        const modeEl = document.getElementById('sheetYearlyToggle');
        const ym = monthEl?.value || todayIso().slice(0, 7);
        const empVal = empSel?.value || (typeof window.currentUser !== 'undefined' && window.currentUser ? window.currentUser.name : '');
        empList = empVal ? [empVal] : getActiveEmployeeList();
        range = modeEl?.value === 'year'
          ? { start: `${ym.slice(0, 4)}-01-01`, end: `${ym.slice(0, 4)}-12-31`, label: ym.slice(0, 4) }
          : getMonthRange(ym);
        scopeLabel = empVal ? empVal.replace(/\s+/g, '_') : 'Attendance';
      }

      // 1. KPI Summary Sheet
      const kpiRows = empList.map((emp) => {
        const st = computeEmployeeStats(emp, range.start, range.end, records, leaves, regionalMap);
        return {
          'Employee': st.empName,
          'Period': `${range.start} to ${range.end}`,
          'Total Working Days': st.totalWorkingDays,
          'Working Days Till Today': st.tillTodayWorkingDays,
          'Full Days Present': st.fullDays,
          'Half Days': st.halfDays,
          'Approved Leaves': st.approvedLeaves,
          'Absent Days': st.absentDays,
          'Worked Equivalent (Days)': st.workedEquivalent,
          'Total Working Hours': st.totalHours,
          'Attendance %': st.attendancePct
        };
      });

      // 2. Daily Attendance Sheet (day-by-day for all selected employees & dates)
      const dates = enumerateDates(range.start, range.end);
      const dailyRows = [];
      const today = todayIso();

      empList.forEach((emp) => {
        const empRecMap = {};
        records.forEach((r) => {
          if (r && r.empName === emp && r.date >= range.start && r.date <= range.end) {
            if (!empRecMap[r.date]) empRecMap[r.date] = r;
          }
        });
        const empLeaveMap = {};
        leaves.forEach((l) => {
          if (l && l.empName === emp && l.date >= range.start && l.date <= range.end) {
            empLeaveMap[l.date] = l;
          }
        });

        dates.forEach((d) => {
          const hol = getHoliday(d, regionalMap);
          const sun = isSunday(d);
          const dayName = new Date(d + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'short' });
          const rec = empRecMap[d];
          const lv = empLeaveMap[d];

          let dayType = 'Working Day';
          if (hol) dayType = hol.category;
          else if (sun) dayType = 'Sunday';

          let status = '-';
          if (rec) status = rec.status || 'Present';
          else if (hol) status = hol.title;
          else if (sun) status = 'Weekly Off';
          else if (lv && lv.status === 'approved') status = lv.type === 'half' ? 'Approved Half Leave' : 'Approved Leave';
          else if (d <= today) status = 'Absent';
          else status = 'Upcoming';

          dailyRows.push({
            'Date': d,
            'Month': d.slice(0, 7),
            'Day': dayName,
            'Employee': emp,
            'Day Type': dayType,
            'Status': status,
            'Punch In': rec?.punchInTime || '-',
            'Punch Out': rec?.punchOutTime || '-',
            'Working Hours': rec?.workingHours || '0',
            'Punch In Location': rec?.punchInLocationName || '-',
            'Punch Out Location': rec?.punchOutLocationName || '-',
            'Notes': rec?.notes || lv?.reason || '-'
          });
        });
      });

      // 3. Leave Applications Sheet
      const leaveRows = leaves
        .filter((l) => l && empList.includes(l.empName) && l.date >= range.start && l.date <= range.end)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((l) => ({
          'Employee': l.empName,
          'Date': l.date,
          'Month': String(l.date).slice(0, 7),
          'Leave Type': l.type === 'half' ? 'Half Day (0.5)' : 'Full Day (1.0)',
          'Status': l.status || 'pending',
          'Paid / Unpaid': l.status === 'approved' ? 'Paid' : l.status === 'declined' ? 'Unpaid' : 'Pending',
          'Reason': l.reason || '-'
        }));

      // 4. Holidays Sheet
      const holidayRows = [];
      dates.forEach((d) => {
        const hol = getHoliday(d, regionalMap);
        if (hol) {
          const dayName = new Date(d + 'T00:00:00').toLocaleDateString('en-US', { weekday: 'long' });
          holidayRows.push({
            'Date': d,
            'Month': d.slice(0, 7),
            'Day': dayName,
            'Holiday Name': hol.title,
            'Category': hol.category
          });
        }
      });

      const wb = XLSX.utils.book_new();
      const wsKpi = XLSX.utils.json_to_sheet(kpiRows.length ? kpiRows : [{ Note: 'No employees found' }]);
      applySheetFormatting(XLSX, wsKpi, [24, 24, 18, 22, 18, 12, 16, 14, 22, 20, 14]);
      XLSX.utils.book_append_sheet(wb, wsKpi, 'KPI Summary');

      const wsDaily = XLSX.utils.json_to_sheet(dailyRows.length ? dailyRows : [{ Note: 'No records' }]);
      applySheetFormatting(XLSX, wsDaily, [12, 10, 8, 24, 18, 20, 12, 12, 15, 24, 24, 24]);
      XLSX.utils.book_append_sheet(wb, wsDaily, 'Daily Attendance');

      const wsLeaves = XLSX.utils.json_to_sheet(leaveRows.length ? leaveRows : [{ Note: 'No leave applications in this period' }]);
      applySheetFormatting(XLSX, wsLeaves, [24, 12, 10, 16, 12, 14, 30]);
      XLSX.utils.book_append_sheet(wb, wsLeaves, 'Leave Applications');

      const wsHol = XLSX.utils.json_to_sheet(holidayRows.length ? holidayRows : [{ Note: 'No holidays in this period' }]);
      applySheetFormatting(XLSX, wsHol, [12, 10, 14, 30, 18]);
      XLSX.utils.book_append_sheet(wb, wsHol, 'Holidays');

      const fileName = `SMA_HR_${scopeLabel}_${range.label}.xlsx`;
      XLSX.writeFile(wb, fileName);

      if (typeof window.showSaiToast === 'function') {
        window.showSaiToast('Excel Exported', `${fileName} downloaded with 4 sheets & AutoFilter.`, 'success', 'file-excel');
      }
    } catch (err) {
      console.error('[KPIExport] Error:', err);
      alert('Failed to export Excel: ' + (err && err.message ? err.message : err));
    }
  }

  function init() {
    if (typeof window.renderLeaveSheet === 'function' && !window.renderLeaveSheet.__kpiWrapped) {
      const orig = window.renderLeaveSheet;
      window.renderLeaveSheet = function (...args) {
        const res = orig.apply(this, args);
        enhanceLeaveSheetKpis();
        return res;
      };
      window.renderLeaveSheet.__kpiWrapped = true;
    }

    if (typeof window.renderDirectorTable === 'function' && !window.renderDirectorTable.__kpiWrapped) {
      const orig = window.renderDirectorTable;
      window.renderDirectorTable = function (...args) {
        const res = orig.apply(this, args);
        enhanceDirectorKpis();
        return res;
      };
      window.renderDirectorTable.__kpiWrapped = true;
    }

    document.getElementById('btnExportDirectorKpiWorkbook')?.addEventListener('click', () => exportKpiMultiSheetWorkbook('director'));
    document.getElementById('btnExportLeaveKpiWorkbook')?.addEventListener('click', () => exportKpiMultiSheetWorkbook('leaves'));

    setTimeout(() => {
      enhanceLeaveSheetKpis();
      enhanceDirectorKpis();
    }, 500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
