import { doc, setDoc, updateDoc, deleteDoc } from './vendor/firebase/firebase-firestore.js';

(function () {
  'use strict';

  const TARGET_DIRECTOR_NAME = 'Roopesh GOVINDAPPA';
  let directorRenameAttempted = false;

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

  function toast(title, msg, type = 'success', icon = 'bullhorn') {
    if (typeof window.showSaiToast === 'function') {
      window.showSaiToast(title, msg, type, icon);
    } else {
      alert(title + ': ' + msg);
    }
  }

  async function syncDirectorName() {
    if (!isDirector()) return;

    const badge = document.getElementById('userBadge');
    if (badge && /gundappa/i.test(badge.textContent || '')) {
      badge.textContent = `${TARGET_DIRECTOR_NAME} (director)`;
    }

    try {
      if (typeof window.currentUser !== 'undefined' && window.currentUser && window.currentUser.role === 'director') {
        if (/gundappa/i.test(window.currentUser.name || '')) {
          window.currentUser.name = TARGET_DIRECTOR_NAME;
        }
      }
      if (window.FB && window.FB.me && window.FB.me.role === 'director') {
        if (/gundappa/i.test(window.FB.me.name || '')) {
          window.FB.me.name = TARGET_DIRECTOR_NAME;
        }
      }
      if (Array.isArray(window.__users)) {
        window.__users.forEach((u) => {
          if (u && u.role === 'director' && /gundappa/i.test(u.name || '')) {
            u.name = TARGET_DIRECTOR_NAME;
          }
        });
      }
    } catch (_) {}

    if (!directorRenameAttempted) {
      const fdb = window.FB && window.FB.fdb;
      const uid = window.FB && window.FB.me && window.FB.me.uid;
      if (fdb && uid) {
        directorRenameAttempted = true;
        try {
          await updateDoc(doc(fdb, 'users', uid), { name: TARGET_DIRECTOR_NAME });
        } catch (_) {}
      }
    }
  }

  function getActiveEmployeeNames() {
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

  function formatNoticeTime(iso) {
    try {
      if (!iso) return '';
      return new Date(iso).toLocaleString([], {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit'
      });
    } catch (_) {
      return '';
    }
  }

  function renderNoticeUI() {
    const director = isDirector();
    const bar = document.getElementById('directorNoticeBar');
    if (bar) {
      bar.classList.toggle('hidden', !director);
      const countEl = document.getElementById('directorNoticeRecipientCount');
      if (countEl && director) {
        const emps = getActiveEmployeeNames();
        countEl.textContent = `Recipients: ${emps.length} active employee(s)`;
      }
    }

    const wrap = document.getElementById('pinnedNoticesWrap');
    const listEl = document.getElementById('pinnedNoticesList');
    if (!wrap || !listEl) return;

    const allMsgs = getStore('wp_chat_messages', []);
    let notices = (Array.isArray(allMsgs) ? allMsgs : []).filter((m) => m && m.isNotice);

    if (director) {
      const seen = new Set();
      notices = notices.filter((m) => {
        const key = m.noticeId || m.createdAt + '|' + m.text;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    } else {
      const myName =
        (typeof window.currentUser !== 'undefined' && window.currentUser && window.currentUser.name) ||
        (window.FB && window.FB.me && window.FB.me.name) ||
        '';
      notices = notices.filter((m) => m.employee === myName);
    }

    notices.sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')));

    if (!notices.length) {
      wrap.classList.add('hidden');
      listEl.innerHTML = '';
      return;
    }

    wrap.classList.remove('hidden');
    listEl.innerHTML = notices
      .map((n) => {
        const key = n.noticeId || n.id || '';
        const delBtn = director && key
          ? `<button type="button" data-del-notice="${esc(key)}" class="dir-del-notice-btn text-rose-400 hover:text-rose-300 text-[11px] font-bold ml-2"><i class="fa-solid fa-trash-can mr-1"></i>Delete</button>`
          : '';
        return `
          <div class="p-3 rounded-xl bg-slate-900/70 border border-amber-500/30 text-xs space-y-1">
            <div class="flex items-center justify-between gap-2">
              <div class="font-black text-amber-300 flex items-center gap-1.5">
                <i class="fa-solid fa-bullhorn"></i>
                <span>${esc(n.noticeTitle || 'Important Notice')}</span>
              </div>
              <div class="flex items-center gap-2 text-[10px] text-slate-400">
                <span>${esc(formatNoticeTime(n.createdAt))}</span>
                ${delBtn}
              </div>
            </div>
            <div class="text-slate-100 whitespace-pre-wrap leading-relaxed">${esc(n.text)}</div>
            <div class="text-[10px] text-slate-400">From: ${esc(n.sender || TARGET_DIRECTOR_NAME)}</div>
          </div>
        `;
      })
      .join('');

    if (director) {
      listEl.querySelectorAll('.dir-del-notice-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
          deleteNoticeByKey(btn.getAttribute('data-del-notice'));
        });
      });
    }
  }

  async function deleteNoticeByKey(key) {
    if (!isDirector() || !key) return;
    if (!confirm('Delete this important notice for all employees?')) return;

    const allMsgs = getStore('wp_chat_messages', []);
    const toDelete = allMsgs.filter((m) => m && (m.noticeId === key || String(m.id) === String(key)));
    const remaining = allMsgs.filter((m) => !(m && (m.noticeId === key || String(m.id) === String(key))));
    setStore('wp_chat_messages', remaining);

    const fdb = window.FB && window.FB.fdb;
    if (fdb) {
      for (const m of toDelete) {
        if (m.id) {
          try {
            await deleteDoc(doc(fdb, 'chat', String(m.id)));
          } catch (_) {}
        }
      }
    }

    renderNoticeUI();
    if (typeof window.renderChat === 'function') window.renderChat();
    toast('Notice Deleted', 'Important notice removed for all employees.', 'info', 'trash');
  }

  async function handleSendNoticeToAll(e) {
    e.preventDefault();
    if (!isDirector()) {
      alert('Only the Director can send notices to all employees.');
      return;
    }

    const titleEl = document.getElementById('directorNoticeTitle');
    const inputEl = document.getElementById('directorNoticeInput');
    const sendBtn = document.getElementById('directorNoticeSendBtn');

    const title = (titleEl ? titleEl.value.trim() : '') || 'Important Notice';
    const text = inputEl ? inputEl.value.trim() : '';
    if (!text) return;

    const employees = getActiveEmployeeNames();
    if (!employees.length) {
      alert('No active employees found to send this notice to.');
      return;
    }

    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i>Sending...';
    }

    try {
      const noticeId = 'N-' + Date.now();
      const createdAt = new Date().toISOString();
      const senderName =
        (typeof window.currentUser !== 'undefined' && window.currentUser && window.currentUser.name) ||
        TARGET_DIRECTOR_NAME;

      const allMsgs = getStore('wp_chat_messages', []);
      const fdb = window.FB && window.FB.fdb;
      const writes = [];

      employees.forEach((empName, idx) => {
        const id = `notice-${noticeId}-${idx}`;
        const msgObj = {
          id,
          employee: empName,
          sender: `${senderName} (${title})`,
          senderRole: 'director',
          text,
          isNotice: true,
          noticeId,
          noticeTitle: title,
          createdAt
        };
        allMsgs.push(msgObj);
        if (fdb) {
          writes.push(setDoc(doc(fdb, 'chat', id), msgObj));
        }
      });

      setStore('wp_chat_messages', allMsgs);
      if (writes.length) await Promise.all(writes);

      if (titleEl) titleEl.value = '';
      if (inputEl) inputEl.value = '';

      renderNoticeUI();
      if (typeof window.renderChat === 'function') window.renderChat();

      toast('Important Notice Sent', `Delivered to all ${employees.length} active employee(s).`, 'success', 'bullhorn');
    } catch (err) {
      console.error('[DirectorNotices] Error:', err);
      alert('Failed to send notice: ' + (err && err.message ? err.message : err));
    } finally {
      if (sendBtn) {
        sendBtn.disabled = false;
        sendBtn.innerHTML = '<i class="fa-solid fa-bullhorn mr-1.5"></i>Send to All';
      }
    }
  }

  function init() {
    syncDirectorName();
    renderNoticeUI();

    const badge = document.getElementById('userBadge');
    if (badge) {
      const obs = new MutationObserver(() => {
        syncDirectorName();
        renderNoticeUI();
      });
      obs.observe(badge, { childList: true, characterData: true, subtree: true });
    }

    document.getElementById('directorNoticeForm')?.addEventListener('submit', handleSendNoticeToAll);

    if (typeof window.renderChat === 'function' && !window.renderChat.__noticesWrapped) {
      const origRenderChat = window.renderChat;
      window.renderChat = function (...args) {
        const res = origRenderChat.apply(this, args);
        renderNoticeUI();
        return res;
      };
      window.renderChat.__noticesWrapped = true;
    }

    if (typeof window.onDataChanged === 'function' && !window.onDataChanged.__noticesWrapped) {
      const origOnData = window.onDataChanged;
      window.onDataChanged = function (...args) {
        const res = origOnData.apply(this, args);
        syncDirectorName();
        renderNoticeUI();
        return res;
      };
      window.onDataChanged.__noticesWrapped = true;
    }

    setInterval(syncDirectorName, 2000);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
