import { initializeApp, deleteApp, getApps } from './vendor/firebase/firebase-app.js';
import { getAuth, signInWithEmailAndPassword, updatePassword, signOut } from './vendor/firebase/firebase-auth.js';
import { doc, setDoc, updateDoc, deleteDoc } from './vendor/firebase/firebase-firestore.js';

(function () {
  'use strict';

  const PWD_FN_STORAGE_KEY = 'sma_director_pwd_fn_url';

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

  function getUsersList() {
    if (Array.isArray(window.__users)) return window.__users;
    return getStore('__users', []);
  }

  function setUsersList(users) {
    window.__users = users;
    try {
      if (window.DB && window.DB.cache && '__users' in window.DB.cache) {
        window.DB.cache.__users = users;
      }
    } catch (_) {}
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

  function toast(title, msg, type = 'success', icon = 'circle-check') {
    if (typeof window.showSaiToast === 'function') {
      window.showSaiToast(title, msg, type, icon);
    } else {
      alert(title + ': ' + msg);
    }
  }

  function cleanName(n) {
    return String(n || '').trim().replace(/\s+/g, ' ');
  }

  function findUserByName(users, name) {
    const target = cleanName(name).toLowerCase();
    return users.find((u) => cleanName(u.name).toLowerCase() === target) || null;
  }

  function extractRowName(tr) {
    const firstTd = tr.querySelector('td');
    if (!firstTd) return '';
    const clone = firstTd.cloneNode(true);
    clone.querySelectorAll('.dir-emp-salary-hint').forEach((el) => el.remove());
    const primary = clone.querySelector('.font-bold, .font-semibold, strong, div');
    const raw = primary ? primary.textContent : clone.textContent;
    return cleanName((raw || '').split('\n')[0]);
  }

  function enhanceEmployeesTable() {
    if (!isDirector()) return;
    const tbody = document.getElementById('employeesTableBody');
    if (!tbody) return;

    const users = getUsersList();
    const profiles = getStore('wp_profiles', {});

    tbody.querySelectorAll('tr').forEach((tr) => {
      const tds = tr.querySelectorAll('td');
      if (tds.length < 3) return;
      const actionTd = tds[tds.length - 1];
      if (actionTd.querySelector('.dir-edit-emp-btn')) return;

      const rowName = extractRowName(tr);
      if (!rowName) return;

      const matchedUser = findUserByName(users, rowName);
      // Skip editing director self-row if it's the director account, or allow if employee
      if (matchedUser && matchedUser.role === 'director') return;

      // Show salary badge subtly under name if not already shown
      const firstTd = tds[0];
      const prof = profiles[rowName] || profiles[matchedUser?.name] || null;
      if (prof && !firstTd.querySelector('.dir-emp-salary-hint')) {
        const sal = Number(prof.currentSalary ?? prof.joiningSalary ?? 0);
        const hint = document.createElement('div');
        hint.className = 'dir-emp-salary-hint text-[11px] text-slate-500 dark:text-slate-400 font-medium mt-0.5';
        hint.textContent = (prof.designation ? prof.designation + ' • ' : '') + sal.toLocaleString() + ' LAK';
        firstTd.appendChild(hint);
      }

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'dir-edit-emp-btn inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-500/15 hover:bg-sky-500/25 text-sky-600 dark:text-sky-400 font-bold text-[11px] transition mr-1.5';
      btn.innerHTML = '<i class="fa-solid fa-pen-to-square"></i><span>Edit</span>';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        openEditModal(matchedUser ? matchedUser.name : rowName, matchedUser);
      });

      actionTd.insertBefore(btn, actionTd.firstChild);
    });
  }

  function ensureModal() {
    let modal = document.getElementById('directorEditEmpModal');
    if (modal) return modal;

    modal = document.createElement('div');
    modal.id = 'directorEditEmpModal';
    modal.className = 'fixed inset-0 z-[9999] hidden items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4 overflow-y-auto';
    modal.innerHTML = `
      <div class="w-full max-w-lg rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-5 sm:p-6 space-y-4 my-auto">
        <div class="flex items-center justify-between">
          <h3 class="text-lg font-black text-slate-800 dark:text-white flex items-center gap-2">
            <i class="fa-solid fa-user-pen text-sky-500"></i>
            <span>Edit Employee Details</span>
          </h3>
          <button type="button" id="dirEditCloseBtn" class="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-800 dark:hover:text-white flex items-center justify-center">
            <i class="fa-solid fa-xmark"></i>
          </button>
        </div>

        <form id="dirEditEmpForm" class="space-y-3.5 text-xs">
          <input type="hidden" id="dirEditOrigName">
          <input type="hidden" id="dirEditUid">
          <input type="hidden" id="dirEditAuthEmail">

          <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div class="sm:col-span-2">
              <label class="block font-bold text-slate-600 dark:text-slate-300 mb-1">Full Name (Spelling)</label>
              <input type="text" id="dirEditEmpName" required class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
            </div>

            <div>
              <label class="block font-bold text-slate-600 dark:text-slate-300 mb-1">Monthly Salary (LAK)</label>
              <input type="number" id="dirEditEmpSalary" required min="0" step="1" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
            </div>

            <div>
              <label class="block font-bold text-slate-600 dark:text-slate-300 mb-1">Designation</label>
              <input type="text" id="dirEditEmpDesignation" placeholder="e.g. Teacher, Admin" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
            </div>

            <div class="sm:col-span-2">
              <label class="block font-bold text-slate-600 dark:text-slate-300 mb-1">Joining Date</label>
              <input type="date" id="dirEditEmpJoining" class="w-full p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
            </div>
          </div>

          <div id="dirEditEmailBox" class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-1">
            <div class="flex items-center justify-between gap-2">
              <span class="font-bold text-slate-600 dark:text-slate-300">Firebase Login Email:</span>
              <button type="button" id="dirEditCopyEmailBtn" class="text-[11px] font-bold text-sky-600 dark:text-sky-400 hover:underline">
                <i class="fa-regular fa-copy mr-1"></i>Copy
              </button>
            </div>
            <div id="dirEditEmailText" class="font-mono text-[11px] text-slate-700 dark:text-slate-200 break-all"></div>
            <p class="text-[11px] text-slate-500 dark:text-slate-400">
              If you change the name spelling, all attendance, leave, and salary records update to the new name. The employee can log in using this Login Email if needed.
            </p>
          </div>

          <div class="p-3.5 rounded-2xl bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/80 dark:border-amber-800/50 space-y-2.5">
            <div class="font-bold text-amber-800 dark:text-amber-300 flex items-center gap-1.5">
              <i class="fa-solid fa-key"></i>
              <span>Password Update (Optional)</span>
            </div>

            <label class="flex items-center gap-2 cursor-pointer select-none">
              <input type="checkbox" id="dirEditMustChangePwd" class="rounded border-slate-300 text-sky-600">
              <span class="font-semibold text-slate-700 dark:text-slate-200">Ask employee to set a new password on next login</span>
            </label>

            <div class="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
              <div>
                <label class="block font-semibold text-slate-600 dark:text-slate-300 mb-1">Current Password</label>
                <input type="text" id="dirEditCurrPwd" autocomplete="off" placeholder="Needed for direct change" class="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
              </div>
              <div>
                <label class="block font-semibold text-slate-600 dark:text-slate-300 mb-1">New Password (min 6)</label>
                <input type="text" id="dirEditNewPwd" minlength="6" autocomplete="off" placeholder="Leave blank to keep" class="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-semibold text-slate-800 dark:text-white">
              </div>
            </div>

            <details class="text-[11px] text-slate-500 dark:text-slate-400">
              <summary class="cursor-pointer font-semibold text-slate-600 dark:text-slate-300">Advanced: Reset without Current Password (Cloud Function URL)</summary>
              <div class="mt-2 space-y-1.5">
                <input type="url" id="dirEditPwdFnUrl" placeholder="https://us-central1-sma-hr.cloudfunctions.net/directorResetPassword" class="w-full p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-[11px] text-slate-800 dark:text-white">
                <p>Firebase security blocks changing another user's password directly from browser JS unless you enter their Current Password above or deploy the optional Admin Cloud Function.</p>
              </div>
            </details>
          </div>

          <div class="flex items-center justify-end gap-2 pt-2">
            <button type="button" id="dirEditCancelBtn" class="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 font-bold">Cancel</button>
            <button type="submit" id="dirEditSaveBtn" class="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold shadow-md">Save Changes</button>
          </div>
        </form>
      </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
    };

    modal.querySelector('#dirEditCloseBtn').addEventListener('click', closeModal);
    modal.querySelector('#dirEditCancelBtn').addEventListener('click', closeModal);
    modal.addEventListener('click', (e) => {
      if (e.target === modal) closeModal();
    });

    modal.querySelector('#dirEditCopyEmailBtn').addEventListener('click', () => {
      const email = modal.querySelector('#dirEditEmailText').textContent.trim();
      if (!email) return;
      navigator.clipboard?.writeText(email).then(
        () => toast('Copied', 'Login email copied to clipboard.', 'info', 'copy'),
        () => alert('Login Email: ' + email)
      );
    });

    modal.querySelector('#dirEditEmpForm').addEventListener('submit', handleSaveEdit);
    return modal;
  }

  function openEditModal(empName, userObj) {
    const modal = ensureModal();
    const profiles = getStore('wp_profiles', {});
    const prof = profiles[empName] || {};

    modal.querySelector('#dirEditOrigName').value = empName;
    modal.querySelector('#dirEditUid').value = userObj?.uid || '';
    modal.querySelector('#dirEditAuthEmail').value = userObj?.email || '';

    modal.querySelector('#dirEditEmpName').value = empName;
    modal.querySelector('#dirEditEmpSalary').value = Number(prof.currentSalary ?? prof.joiningSalary ?? 0);
    modal.querySelector('#dirEditEmpDesignation').value = prof.designation || '';
    modal.querySelector('#dirEditEmpJoining').value = prof.joiningDate || '';

    const emailText = userObj?.email || '(Not available)';
    modal.querySelector('#dirEditEmailText').textContent = emailText;
    modal.querySelector('#dirEditMustChangePwd').checked = Boolean(userObj?.mustChangePassword);
    modal.querySelector('#dirEditCurrPwd').value = '';
    modal.querySelector('#dirEditNewPwd').value = '';
    modal.querySelector('#dirEditPwdFnUrl').value = localStorage.getItem(PWD_FN_STORAGE_KEY) || '';

    modal.classList.remove('hidden');
    modal.classList.add('flex');
  }

  async function updateRecordsNameInStore(oldName, newName) {
    const fdb = window.FB && window.FB.fdb;

    // 1. Attendance records (wp_records + Firestore 'records')
    const records = getStore('wp_records', []);
    let recChanged = false;
    const changedRecords = [];
    for (const r of records) {
      if (r && (r.empName === oldName || r.name === oldName)) {
        if (r.empName === oldName) r.empName = newName;
        if (r.name === oldName) r.name = newName;
        recChanged = true;
        if (r.id) changedRecords.push(r);
      }
    }
    if (recChanged) {
      setStore('wp_records', records);
      if (fdb) {
        for (const r of changedRecords) {
          try {
            await updateDoc(doc(fdb, 'records', String(r.id)), {
              ...(r.empName ? { empName: newName } : {}),
              ...(r.name ? { name: newName } : {})
            });
          } catch (_) {}
        }
      }
    }

    // 2. Leave records (wp_leaves)
    const leaves = getStore('wp_leaves', []);
    let leaveChanged = false;
    for (const l of leaves) {
      if (l && (l.empName === oldName || l.name === oldName)) {
        if (l.empName === oldName) l.empName = newName;
        if (l.name === oldName) l.name = newName;
        leaveChanged = true;
        if (fdb && l.id) {
          try {
            await updateDoc(doc(fdb, 'leaves', String(l.id)), {
              ...(l.empName ? { empName: newName } : {}),
              ...(l.name ? { name: newName } : {})
            });
          } catch (_) {}
        }
      }
    }
    if (leaveChanged) setStore('wp_leaves', leaves);

    // 3. Payouts (wp_payouts + Firestore 'payouts')
    const payouts = getStore('wp_payouts', []);
    if (Array.isArray(payouts)) {
      let payChanged = false;
      for (const p of payouts) {
        if (p && (p.empName === oldName || p.name === oldName)) {
          if (p.empName === oldName) p.empName = newName;
          if (p.name === oldName) p.name = newName;
          payChanged = true;
          if (fdb && p.id) {
            try {
              await updateDoc(doc(fdb, 'payouts', String(p.id)), {
                ...(p.empName ? { empName: newName } : {}),
                ...(p.name ? { name: newName } : {})
              });
            } catch (_) {}
          }
        }
      }
      if (payChanged) setStore('wp_payouts', payouts);
    } else if (payouts && typeof payouts === 'object' && payouts[oldName]) {
      payouts[newName] = payouts[oldName];
      delete payouts[oldName];
      setStore('wp_payouts', payouts);
    }

    // 4. Chat messages (wp_chat_messages + Firestore 'chat')
    const chats = getStore('wp_chat_messages', []);
    if (Array.isArray(chats)) {
      let chatChanged = false;
      for (const c of chats) {
        if (c && (c.employee === oldName || c.empName === oldName || c.name === oldName)) {
          if (c.employee === oldName) c.employee = newName;
          if (c.empName === oldName) c.empName = newName;
          if (c.name === oldName) c.name = newName;
          chatChanged = true;
          if (fdb && c.id) {
            try {
              await updateDoc(doc(fdb, 'chat', String(c.id)), {
                ...(c.employee ? { employee: newName } : {}),
                ...(c.empName ? { empName: newName } : {}),
                ...(c.name ? { name: newName } : {})
              });
            } catch (_) {}
          }
        }
      }
      if (chatChanged) setStore('wp_chat_messages', chats);
    }
  }

  async function updateEmployeePasswordViaSecondaryApp(authEmail, currentPassword, newPassword) {
    const apps = getApps();
    if (!apps.length) throw new Error('Firebase app is not initialized.');
    const secApp = initializeApp(apps[0].options, 'dirPwdEdit-' + Date.now());
    try {
      const secAuth = getAuth(secApp);
      const cred = await signInWithEmailAndPassword(secAuth, authEmail, currentPassword);
      await updatePassword(cred.user, newPassword);
      await signOut(secAuth);
    } finally {
      await deleteApp(secApp);
    }
  }

  async function updateEmployeePasswordViaCloudFunction(fnUrl, uid, newPassword) {
    const apps = getApps();
    if (!apps.length) throw new Error('Firebase app is not initialized.');
    const mainAuth = getAuth(apps[0]);
    const currentUser = mainAuth.currentUser;
    if (!currentUser) throw new Error('Director session not found.');
    const token = await currentUser.getIdToken();

    const res = await fetch(fnUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + token
      },
      body: JSON.stringify({ uid, newPassword })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Cloud Function failed (' + res.status + ')');
  }

  async function handleSaveEdit(e) {
    e.preventDefault();
    if (!isDirector()) {
      alert('Only the Director can edit employee details.');
      return;
    }

    const modal = document.getElementById('directorEditEmpModal');
    const saveBtn = modal.querySelector('#dirEditSaveBtn');
    const origName = modal.querySelector('#dirEditOrigName').value;
    const uid = modal.querySelector('#dirEditUid').value;
    const authEmail = modal.querySelector('#dirEditAuthEmail').value;

    const newName = cleanName(modal.querySelector('#dirEditEmpName').value);
    const newSalary = Number(modal.querySelector('#dirEditEmpSalary').value);
    const newDesignation = cleanName(modal.querySelector('#dirEditEmpDesignation').value);
    const newJoining = modal.querySelector('#dirEditEmpJoining').value;
    const mustChangePwd = modal.querySelector('#dirEditMustChangePwd').checked;
    const currPwd = modal.querySelector('#dirEditCurrPwd').value;
    const newPwd = modal.querySelector('#dirEditNewPwd').value;
    const fnUrl = modal.querySelector('#dirEditPwdFnUrl').value.trim();

    if (fnUrl) localStorage.setItem(PWD_FN_STORAGE_KEY, fnUrl);
    else localStorage.removeItem(PWD_FN_STORAGE_KEY);

    if (!newName || newName.includes('/')) {
      alert('Please enter a valid employee name (without "/").');
      return;
    }
    if (!Number.isFinite(newSalary) || newSalary < 0) {
      alert('Please enter a valid monthly salary (0 or more).');
      return;
    }
    if (newPwd && newPwd.length < 6) {
      alert('New password must be at least 6 characters.');
      return;
    }

    const users = getUsersList();
    const renamed = newName !== origName;
    if (renamed) {
      const collision = users.find((u) => u.uid !== uid && cleanName(u.name).toLowerCase() === newName.toLowerCase());
      if (collision) {
        alert('Another employee with the name "' + newName + '" already exists.');
        return;
      }
    }

    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      const fdb = window.FB && window.FB.fdb;

      // 1. Update Profile (Salary, Designation, Joining Date, Name)
      const profiles = getStore('wp_profiles', {});
      const baseProfile = profiles[origName] || {
        fullName: origName,
        designation: '',
        joiningDate: newJoining || new Date().toISOString().slice(0, 10),
        joiningSalary: newSalary,
        currentSalary: newSalary,
        bankDetails: '',
        photo: ''
      };

      const updatedProfile = {
        ...baseProfile,
        fullName: newName,
        designation: newDesignation,
        joiningDate: newJoining || baseProfile.joiningDate || '',
        currentSalary: newSalary
      };
      if (!updatedProfile.joiningSalary && updatedProfile.joiningSalary !== 0) {
        updatedProfile.joiningSalary = newSalary;
      }

      if (renamed) delete profiles[origName];
      profiles[newName] = updatedProfile;
      setStore('wp_profiles', profiles);

      if (fdb) {
        await setDoc(doc(fdb, 'profiles', newName), updatedProfile, { merge: true });
        if (renamed) {
          try { await deleteDoc(doc(fdb, 'profiles', origName)); } catch (_) {}
        }
      }

      // 2. Update User record in Firestore & window.__users (Name + mustChangePassword)
      if (uid) {
        const userPatch = {
          name: newName,
          mustChangePassword: mustChangePwd
        };
        if (fdb) {
          await updateDoc(doc(fdb, 'users', uid), userPatch);
        }
        const uIdx = users.findIndex((u) => u.uid === uid);
        if (uIdx !== -1) {
          users[uIdx] = { ...users[uIdx], ...userPatch };
          setUsersList(users);
        }
      } else if (renamed) {
        const uIdx = users.findIndex((u) => cleanName(u.name).toLowerCase() === origName.toLowerCase());
        if (uIdx !== -1) {
          users[uIdx] = { ...users[uIdx], name: newName, mustChangePassword: mustChangePwd };
          setUsersList(users);
          if (fdb && users[uIdx].uid) {
            await updateDoc(doc(fdb, 'users', users[uIdx].uid), { name: newName, mustChangePassword: mustChangePwd });
          }
        }
      }

      // 3. Migrate historical records if renamed
      if (renamed) {
        await updateRecordsNameInStore(origName, newName);
      }

      // 4. Password change if requested
      let pwdNote = '';
      if (newPwd) {
        if (fnUrl && !currPwd) {
          await updateEmployeePasswordViaCloudFunction(fnUrl, uid, newPwd);
          pwdNote = ' Password updated via Admin Cloud Function.';
        } else if (currPwd && authEmail) {
          await updateEmployeePasswordViaSecondaryApp(authEmail, currPwd, newPwd);
          pwdNote = ' Password updated successfully.';
        } else {
          pwdNote = ' Note: Password was NOT changed because Current Password (or Cloud Function URL) was not provided.';
        }
      }

      modal.classList.add('hidden');
      modal.classList.remove('flex');

      // Refresh dropdowns and all UI views
      const selectIds = ['sheetEmpSelect', 'profileDirectorSelect', 'payoutEmp', 'dirFilterEmp', 'chatEmployeePicker', 'empSalarySelect', 'dirSalEmpSelect'];
      const wasSelectedOld = {};
      if (renamed) {
        selectIds.forEach((id) => {
          const sel = document.getElementById(id);
          if (sel && sel.value === origName) wasSelectedOld[id] = true;
        });
      }
      if (typeof window.fillEmployeeSelects === 'function') window.fillEmployeeSelects();
      if (renamed) {
        selectIds.forEach((id) => {
          if (!wasSelectedOld[id]) return;
          const sel = document.getElementById(id);
          if (sel && [...sel.options].some((o) => o.value === newName)) {
            sel.value = newName;
          }
        });
      }
      if (typeof window.syncShortNamesFromProfiles === 'function') window.syncShortNamesFromProfiles();

      if (typeof window.renderEmployeesTab === 'function') window.renderEmployeesTab();
      if (typeof window.renderDirectorTable === 'function') window.renderDirectorTable();
      if (typeof window.renderDirectorSalary === 'function') window.renderDirectorSalary();
      if (typeof window.renderEmployeeSalaryTab === 'function') window.renderEmployeeSalaryTab();
      if (typeof window.renderSalaryTab === 'function') window.renderSalaryTab();
      if (typeof window.renderProfileTab === 'function') window.renderProfileTab();
      if (typeof window.renderLeaveSheet === 'function') window.renderLeaveSheet();
      if (typeof window.renderPendingLeaves === 'function') window.renderPendingLeaves();
      if (typeof window.renderLeaveActivity === 'function') window.renderLeaveActivity();
      if (typeof window.renderEmployeeData === 'function') window.renderEmployeeData();
      if (typeof window.renderChat === 'function') window.renderChat();

      setTimeout(enhanceEmployeesTable, 50);

      toast(
        'Employee Updated',
        `${newName} (${newSalary.toLocaleString()} LAK) saved.${pwdNote}`,
        pwdNote.includes('NOT changed') ? 'warning' : 'success',
        'user-check'
      );
    } catch (err) {
      console.error('[DirectorEditEmp] Error:', err);
      alert('Failed to update employee: ' + (err && err.message ? err.message : err));
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Changes';
    }
  }

  function initObserver() {
    const tbody = document.getElementById('employeesTableBody');
    if (tbody) {
      const obs = new MutationObserver(() => {
        enhanceEmployeesTable();
      });
      obs.observe(tbody, { childList: true, subtree: true });
      enhanceEmployeesTable();
    }

    const empTab = document.getElementById('tabEmployeesView');
    if (empTab) {
      const tabObs = new MutationObserver(() => {
        if (!empTab.classList.contains('hidden')) enhanceEmployeesTable();
      });
      tabObs.observe(empTab, { attributes: true, attributeFilter: ['class'] });
    }

    const badge = document.getElementById('userBadge');
    if (badge) {
      const badgeObs = new MutationObserver(() => enhanceEmployeesTable());
      badgeObs.observe(badge, { childList: true, characterData: true, subtree: true });
    }

    if (typeof window.renderEmployeesTab === 'function' && !window.renderEmployeesTab.__dirEditWrapped) {
      const orig = window.renderEmployeesTab;
      window.renderEmployeesTab = function (...args) {
        const res = orig.apply(this, args);
        setTimeout(enhanceEmployeesTable, 20);
        return res;
      };
      window.renderEmployeesTab.__dirEditWrapped = true;
    }

    // Safety fallback for async Firestore hydration
    setInterval(enhanceEmployeesTable, 1500);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initObserver);
  } else {
    initObserver();
  }
})();
