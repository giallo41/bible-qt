'use strict';

(() => {
  const API_URL = 'api/index.php';
  // The browser's time zone goes with every request: QT days open at 00:00 local time.
  const VIEWER_TZ = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } })();
  const tzHeader = () => (VIEWER_TZ ? { 'X-Timezone': VIEWER_TZ } : {});
  // ---------- language ----------
  // Menus, buttons and dates in Korean, English or German (assets/i18n.js). The Korean text itself is
  // the key: what has no translation, and everything written in the database, stays Korean.
  const LANGS = { ko: '한국어', en: 'English', de: 'Deutsch' };
  const LANG_KEY = 'bqt_lang';
  const LANG = (() => { try { const v = localStorage.getItem(LANG_KEY); return v in LANGS ? v : 'ko'; } catch { return 'ko'; } })();
  const DICT = (LANG !== 'ko' && window.BQT_I18N?.[LANG]) || null;
  /** The Korean text in the chosen language. "묵상#n" names another sense of 묵상, translated apart. */
  const tx = (ko) => DICT?.words[ko] ?? ko.split('#')[0];
  /** Counters and endings (장, 개, 님 …) that only the Korean wording needs. */
  const koOnly = (s) => (DICT ? '' : s);
  document.documentElement.lang = LANG;

  const WEEKDAYS = DICT?.weekdays || ['일', '월', '화', '수', '목', '금', '토'];
  const KINDS = {
    meditation: { label: tx('묵상'), placeholder: '오늘 말씀을 통해 받은 은혜와 깨달음을 적어 보세요.' },
    thanks: { label: tx('감사'), placeholder: '오늘 감사한 일을 적어 보세요.' },
  };
  const NOTE_MAX = 2000;
  const PASSAGE_PREVIEW_LINES = 4;
  const COMMENTARY_PREVIEW_LINES = 5;
  const MAX_QUESTIONS = 2;
  const SHARED_PREVIEW = 5;
  const SHARE_PREF_KEY = 'bqt_share_default';

  /** One group's 기도제목 as shown: loaded list, filter, text not sent yet, the long ones opened in full, and the order an admin is setting. */
  function newPrayers(gid) {
    return { gid, name: '', list: null, more: false, counts: null, filter: '', draft: '', edit: null, full: new Set(), arrange: null };
  }

  const state = {
    user: null,
    push: null, // this device's notifications: 'on' | 'off' | 'denied' | 'unsupported'
    today: '',
    view: 'day', // 'day' | 'guide' | 'plan' | 'bible' | 'me' | 'admin'
    selected: '',
    viewYM: '',
    month: null, // { ym, qt:Set, checked:Set, completed, streak }
    day: null, // day payload | { error }
    daySeq: 0,
    monthSeq: 0,
    kind: 'meditation',
    draft: '',
    draftFor: '', // which note form the draft was typed in: "day:<date>" or "plan:<date>"
    drafts: {}, // drafts of the other note forms, kept while the member is elsewhere
    edits: {}, // note id -> { body, share } of a saved note being changed, until saved or cancelled
    draftOwner: 0, // the member all of these belong to

    share: readSharePref(),
    editingId: null,
    busy: false,
    scrollToDay: false,
    expanded: new Set(), // `p:<date>` passage / `c:<date>` commentary fully shown
    sharedAll: false,
    playing: '', // date whose YouTube player is open
    liking: new Set(), // like keys (see NOTE_LIKES / KB_LIKES) with a like request in flight
    commentsOpen: new Set(), // note ids whose comments are shown
    commentDrafts: {}, // note id -> comment being typed
    commenting: false, // a comment request in flight
    newComments: 0, // comments by others on my notes since I last opened 내 기록 > 받은 댓글
    newLikes: 0, // hearts on my notes since I last opened 내 기록 > 묵상·감사 기록 (who gave them isn't shown)
    newReports: 0, // messages (weekly reports, 공지) in 내 기록 > 메시지 수신함 not opened yet
    newPrayers: [], // ids of my groups whose 기도 방 has a prayer I haven't seen
    me: { tab: 'stats', reacted: [], comments: null, commentsMore: false, books: null, bookSel: 0, stats: null, notes: null, notesKind: '', notesMore: false, highlights: null, hlMore: false, awards: null, prayers: newPrayers(0), error: '' },
    admin: { tab: 'overview', stats: null, visits: null, youtube: null, members: null, groups: null, hosting: null, error: '', sort: { key: 'last_seen_at', dir: -1 },
      period: { key: '30', from: '', to: '' }, periodLoading: false, customOpen: false, // 사용자별 활동 기간
      visitPeriod: { key: '365', from: '', to: '' }, visitLoading: false, visitCustomOpen: false }, // 접속 통계 기간
    kb: { list: null, listTried: false, recentBooks: new Set(), planBooks: new Set(), book: 0, post: 0, items: {}, query: '', error: '' }, // 성경 지식
    guide: { list: null, id: 0, posts: {}, error: '' }, // 이용 안내
    plan: { book: 0, date: '', query: '', days: null, books: null, done: {}, checked: {}, item: {}, taken: {}, error: '' }, // 권별 QT
    earlier: {}, // date -> its day payload, for 지난 공개의 나눔 opened under a passage's later date
    guestDays: 7, // days a visitor who isn't signed in can read (server says how many)
    mustChangePassword: false, // signed in with a temporary password (emailed or from an admin)
  };

  function readSharePref() {
    try { return localStorage.getItem(SHARE_PREF_KEY) === '1'; } catch { return false; }
  }
  function writeSharePref(v) {
    try { localStorage.setItem(SHARE_PREF_KEY, v ? '1' : '0'); } catch { /* private mode */ }
  }

  // ---------- anonymous analytics ----------
  // A random per-browser id (no personal data) so visits can be counted without storing IPs.
  function visitorId() {
    const KEY = 'bqt_vid';
    try {
      let id = localStorage.getItem(KEY);
      if (!id || !/^[A-Za-z0-9-]{16,64}$/.test(id)) {
        id = crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 14)}`;
        localStorage.setItem(KEY, id);
      }
      return id;
    } catch {
      return `tmp-${Math.random().toString(36).slice(2, 18)}`;
    }
  }

  function deviceType() {
    const ua = navigator.userAgent;
    if (/iPad|Tablet/i.test(ua) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) return 'tablet';
    if (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'tablet'; // iPadOS
    if (/Mobi|iPhone|iPod|Android/i.test(ua)) return 'mobile';
    return 'desktop';
  }

  function track(route, payload) {
    // Fire-and-forget; keepalive lets it finish even when the user leaves for YouTube.
    fetch(new URL(`${API_URL}?r=${route}`, location.href), {
      method: 'POST',
      credentials: 'same-origin',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch', ...tzHeader() },
      body: JSON.stringify({ visitor: visitorId(), ...payload }),
    }).catch(() => {});
  }

  const trackVisit = () => track('visit', { device: deviceType() });

  // ---------- traffic estimate (관리 > 호스팅) ----------
  // The host has no way to read its traffic counter, so browsers add up what they actually
  // downloaded from this site (cached files count as ~0, other sites like YouTube not at all)
  // and report it now and then. Bots and link previews aren't counted: it's an estimate.
  (() => {
    let total = 0;
    let sent = 0;
    const own = (e) => e.name.startsWith(location.origin) && !e.name.includes('r=traffic');
    const size = (e) => (typeof e.transferSize === 'number' ? e.transferSize : 0);
    const flush = () => {
      const bytes = Math.round(total - sent);
      if (bytes <= 0) return;
      sent += bytes;
      track('traffic', { bytes });
    };
    try {
      const nav = performance.getEntriesByType('navigation')[0];
      if (nav) total += size(nav);
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) if (own(e)) total += size(e);
      }).observe({ type: 'resource', buffered: true });
      document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
      window.addEventListener('pagehide', flush);
      setInterval(flush, 5 * 60 * 1000);
      setTimeout(flush, 15 * 1000); // the first page load, soon after it settles
    } catch { /* an old browser: no estimate from it */ }
  })();
  const trackYouTube = (date, action) => track('track_youtube', { date, action });

  // ---------- DOM helpers ----------
  const $ = (sel) => document.querySelector(sel);

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    if (attrs) {
      for (const [k, v] of Object.entries(attrs)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'value') el.value = v;
        else if (k === 'checked') el.checked = true;
        else el.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const c of children.flat(Infinity)) {
      if (c == null || c === false) continue;
      el.append(c instanceof Node ? c : String(c));
    }
    return el;
  }

  const ICONS = {
    left: '<path d="M15 6l-6 6 6 6"/>',
    right: '<path d="M9 6l6 6-6 6"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    close: '<path d="M6 6l12 12M18 6L6 18"/>',
    play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 018 0v3"/>',
    users: '<circle cx="9" cy="8" r="3.2"/><path d="M3.5 19a5.5 5.5 0 0111 0M16 5.2a3 3 0 010 5.6M18 19a5 5 0 00-2.2-4.2"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    up: '<path d="M6 15l6-6 6 6"/>',
    marker: '<path d="M4 20h7M14.5 4.5l5 5L10 19H5v-5z"/>',
    user: '<circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20a7.5 7.5 0 0115 0"/>',
    download: '<path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/>',
    copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 012-2h9"/>',
    book: '<path d="M12 6.5C10 5 7 4.6 3.5 5v13c3.5-.4 6.5.1 8.5 1.5 2-1.4 5-1.9 8.5-1.5V5C17 4.6 14 5 12 6.5zM12 6.5v13"/>',
    comment: '<path d="M20 11.5a7.5 7 0 01-10.6 6.4L4.5 19.5l1.4-3.9A7 7 0 014.5 11.5a7.5 7 0 0115.5 0z"/>',
    mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="M4 7l8 6 8-6"/>',
    bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 004 0"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0112 7.2a4.3 4.3 0 017.5 2.6C19.5 15.4 12 20 12 20z"/>',
  };
  function icon(name) {
    const span = document.createElement('span');
    span.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
    return span.firstChild;
  }

  let toastTimer;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2600);
  }

  // ---------- date helpers (UTC math avoids DST/timezone drift) ----------
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
  const parts = (s) => s.split('-').map(Number);
  const toUTC = (s) => { const [y, m, d] = parts(s); return new Date(Date.UTC(y, m - 1, d)); };
  const fromUTC = (dt) => ymd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());

  function isValidDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
    return fromUTC(toUTC(s)) === s;
  }
  const addDays = (s, n) => { const dt = toUTC(s); dt.setUTCDate(dt.getUTCDate() + n); return fromUTC(dt); };
  const weekday = (s) => toUTC(s).getUTCDay();
  const ymOf = (s) => s.slice(0, 7);
  function addMonths(ym, n) {
    const [y, m] = parts(ym);
    const dt = new Date(Date.UTC(y, m - 1 + n, 1));
    return `${dt.getUTCFullYear()}-${pad(dt.getUTCMonth() + 1)}`;
  }
  const daysInMonth = (ym) => { const [y, m] = parts(ym); return new Date(Date.UTC(y, m, 0)).getUTCDate(); };
  function formatDay(s) {
    const [, m, d] = parts(s);
    return DICT ? DICT.day(WEEKDAYS[weekday(s)], d, m) : `${m}월 ${d}일 (${WEEKDAYS[weekday(s)]})`;
  }
  /** "2026년 12월" */
  const formatMonth = (y, m) => (DICT ? `${DICT.months[m - 1]} ${y}` : `${y}년 ${m}월`);
  /** "3일": how many days. */
  const dayCount = (n) => (DICT ? `${n.toLocaleString()} ${DICT.days[n === 1 ? 0 : 1]}` : `${n.toLocaleString()}일`);
  /** A chart's number with its Korean counter. */
  const withUnit = (n, unit) => (unit === '일' ? dayCount(n) : `${n.toLocaleString()}${unit === '개' || unit === '편' ? koOnly(unit) : unit}`);
  function formatFullDay(s) {
    const [y, m, d] = parts(s);
    return DICT ? DICT.fullDay(WEEKDAYS[weekday(s)], d, m, y) : `${y}. ${m}. ${d}. (${WEEKDAYS[weekday(s)]})`;
  }
  /** Server timestamps are "YYYY-MM-DD HH:MM:SS" in KST: turn one into this browser's local time. */
  function localParts(stamp) {
    const t = new Date(`${stamp.replace(' ', 'T')}+09:00`);
    if (Number.isNaN(t.getTime())) {
      const [date, time = ''] = stamp.split(' ');
      const [y, m, d] = parts(date);
      return { y, m, d, hm: time.slice(0, 5) };
    }
    return { y: t.getFullYear(), m: t.getMonth() + 1, d: t.getDate(), hm: `${pad(t.getHours())}:${pad(t.getMinutes())}` };
  }
  /** The day a server timestamp fell on here, as "YYYY-MM-DD". */
  function localDate(stamp) {
    const { y, m, d } = localParts(stamp);
    return `${y}-${pad(m)}-${pad(d)}`;
  }
  /** "12월 28일 (월) QT" beside a note written on another day than its passage's; else nothing. */
  const otherDayQt = (date, writtenAt) => (date !== localDate(writtenAt) ? h('span', { class: 'muted small' }, `${formatDay(date)} QT`) : null);
  function formatStamp(stamp) {
    if (!stamp) return '-';
    const { m, d, hm } = localParts(stamp);
    return DICT ? `${DICT.stampDay(d, m)} ${hm}` : `${m}.${d} ${hm}`;
  }
  /** "26.12.12" — a plain date as is, a server timestamp in local time. */
  function formatDateShort(stamp) {
    if (!stamp) return '-';
    const { y, m, d } = stamp.length > 10 ? localParts(stamp) : (([yy, mm, dd]) => ({ y: yy, m: mm, d: dd }))(parts(stamp));
    return DICT ? DICT.date(d, m, y) : `${String(y).slice(2)}.${pad(m)}.${pad(d)}`;
  }
  /** The newest date already open somewhere on Earth (UTC+14), as the server reckons it. */
  const releaseFrontier = () => new Date(Date.now() + 14 * 3600e3).toISOString().slice(0, 10);

  // ---------- API ----------
  async function api(route, { params, body } = {}) {
    const url = new URL(API_URL, location.href);
    url.searchParams.set('r', route);
    if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const opts = { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch', ...tzHeader() } };
    if (body instanceof FormData) {
      opts.body = body; // multipart upload; the browser sets the boundary
    } else if (body) {
      opts.headers['Content-Type'] = 'application/json';
      opts.body = JSON.stringify(body);
    }
    let res;
    try {
      res = await fetch(url, opts);
    } catch {
      throw new Error('네트워크 연결을 확인해 주세요.');
    }
    let data = {};
    try { data = await res.json(); } catch { /* non-JSON error page */ }
    if (!res.ok) {
      if (res.status === 401 && state.user && route !== 'login') {
        state.user = null; // session expired
        renderAccount();
      }
      const err = new Error(data.error || '요청을 처리하지 못했습니다.');
      err.status = res.status;
      throw err;
    }
    return data;
  }

  // ---------- data loading ----------
  async function loadMonth(ym) {
    const seq = ++state.monthSeq;
    state.viewYM = ym;
    renderCalendar();
    try {
      const data = await api('month', { params: { ym } });
      if (seq !== state.monthSeq) return;
      state.month = {
        ym,
        qt: new Set(data.qt_dates),
        checked: new Set(data.checked),
        completed: data.completed,
        streak: data.streak,
      };
    } catch (e) {
      if (seq === state.monthSeq) toast(e.message);
    }
    if (seq === state.monthSeq) renderCalendar();
  }

  async function loadDay(date) {
    const seq = ++state.daySeq;
    state.day = null;
    renderDay();
    try {
      const data = await api('day', { params: { date } });
      if (seq !== state.daySeq) return;
      state.day = data;
    } catch (e) {
      if (seq !== state.daySeq) return;
      state.day = { error: e.message };
    }
    renderDay();
  }

  /** Not loaded yet when the visit began on another page (권별 QT, 내 기록): opening 오늘 QT loads it. */
  const refreshMonth = () => (state.viewYM ? loadMonth(state.viewYM) : null);

  // ---------- routing ----------
  // #YYYY-MM-DD  -> day view
  // #me, #me/notes, #me/highlights -> personal records; #me/prayers/<group id> -> a group's 기도제목
  // #admin -> admin statistics
  // #plan -> 권별 QT: where the member left off (else the book list); #plan/list -> the book list;
  // #plan/<1-66>[/<date>] -> a book's chapters / one reading
  // #bible, #bible/<1-66>[/<post id>] -> 성경 지식 (book list / a book's newest or given post)
  function route() {
    const hash = decodeURIComponent(location.hash.slice(1));
    if (hash === 'guide' || hash.startsWith('guide/')) {
      const [, id = ''] = hash.split('/');
      showPage('guide');
      openGuide(/^\d{1,9}$/.test(id) ? Number(id) : 0);
      return;
    }
    if (hash === 'plan' || hash.startsWith('plan/')) {
      const [, b = '', d = ''] = hash.split('/');
      const n = /^\d{1,2}$/.test(b) && Number(b) >= 1 && Number(b) <= 66 ? Number(b) : 0;
      showPage('plan');
      openPlan(n, n && isValidDate(d) ? d : '', { resume: hash === 'plan' });
      return;
    }
    if (hash === 'bible' || hash.startsWith('bible/')) {
      const [, b = '', p = ''] = hash.split('/');
      const n = /^\d{1,2}$/.test(b) && Number(b) >= 1 && Number(b) <= 66 ? Number(b) : 0;
      showPage('bible');
      openBible(n, n && /^\d{1,9}$/.test(p) ? Number(p) : 0);
      return;
    }
    if (hash.startsWith('me/inbox')) {
      const [, , w = ''] = hash.split('/');
      showPage('me');
      state.me.report = isValidDate(w) || /^[no]\d{1,9}$/.test(w) ? w : ''; // a week, n<id> for a 공지 or o<id> for an 오버레이 공지
      openMe('inbox');
      return;
    }
    if (/^me\/prayers\/\d{1,9}$/.test(hash)) {
      const gid = Number(hash.split('/')[2]);
      showPage('me');
      if (state.me.prayers.gid !== gid) state.me.prayers = newPrayers(gid);
      openMe('prayers');
      return;
    }
    if (hash === 'me' || hash.startsWith('me/')) {
      const tab = { 'me/notes': 'notes', 'me/comments': 'comments', 'me/highlights': 'highlights', 'me/awards': 'awards', 'me/books': 'books' }[hash] || 'stats';
      showPage('me');
      openMe(tab);
      return;
    }
    if (hash === 'admin' || hash.startsWith('admin/')) {
      showPage('admin');
      openAdmin({ 'admin/visits': 'visits', 'admin/youtube': 'youtube', 'admin/members': 'members', 'admin/groups': 'groups', 'admin/hosting': 'hosting', 'admin/report': 'report', 'admin/notice': 'notice', 'admin/overlay': 'overlay' }[hash] || 'overview');
      return;
    }
    let date = isValidDate(hash) ? hash : state.today;
    if (!canView(date)) {
      // Days after today aren't published yet: stay on today instead.
      date = state.today;
      history.replaceState(null, '', `#${date}`);
    }
    const wasPage = state.view !== 'day';
    showPage('day');
    if (date === state.selected && !wasPage) return;
    if (date !== state.selected) {
      state.selected = date;
      state.editingId = null;
      state.sharedAll = false;
      state.playing = '';
    }
    if (state.viewYM !== ymOf(date) || wasPage) loadMonth(ymOf(date));
    else renderCalendar();
    loadDay(date);
    if (state.scrollToDay && window.matchMedia('(max-width: 959px)').matches) {
      const top = $('#day').getBoundingClientRect().top + window.scrollY - ($('.topbar')?.offsetHeight ?? 56) - 8;
      window.scrollTo({ top, behavior: 'smooth' });
    }
    state.scrollToDay = false;
  }

  function showPage(view) {
    const changed = state.view !== view;
    state.view = view;
    document.body.dataset.view = view;
    renderAccount();
    if (changed) {
      // The view being left is only hidden, not cleared: stop its video so it doesn't play unseen.
      state.playing = '';
      for (const el of document.querySelectorAll('.yt-player')) el.remove();
      window.scrollTo(0, 0);
    }
  }

  /** Without signing in only the last few days (today included) can be read. */
  const guestFrom = () => addDays(state.today, -(state.guestDays - 1));
  const guestLocked = (date) => !state.user && date < guestFrom();

  /** Days after today are hidden until they arrive; admins can open them to prepare content. */
  function canView(date) {
    return date <= state.today || !!state.user?.is_admin;
  }

  function go(date, { scroll = false } = {}) {
    if (!canView(date)) return;
    state.scrollToDay = scroll;
    if (date === state.selected && state.view === 'day') {
      if (state.viewYM !== ymOf(date)) loadMonth(ymOf(date));
      return;
    }
    location.hash = date;
  }

  function reloadCurrent() {
    if (state.view === 'me') { resetUserCaches(); openMe(state.me.tab); }
    else if (state.view === 'bible') { resetUserCaches(); openBible(state.kb.book, state.kb.post); }
    else if (state.view === 'guide') openGuide(state.guide.id);
    else if (state.view === 'plan') { resetUserCaches(); openPlan(state.plan.book, state.plan.date); }
    else if (state.view === 'admin') { resetUserCaches(); openAdmin(state.admin.tab); }
    else if (!canView(state.selected)) go(state.today);
    else { refreshMonth(); loadDay(state.selected); }
  }

  // ---------- account / navigation ----------
  /** Keep the language on this device; false when it is already in use or can't be kept. */
  function storeLang(lang) {
    if (!(lang in LANGS) || lang === LANG) return false;
    try { localStorage.setItem(LANG_KEY, lang); return localStorage.getItem(LANG_KEY) === lang; } catch { return false; }
  }

  /** A member's own choice wins over what this device last used. True: the page is reloading in it. */
  function followUserLang(user) {
    if (!user?.lang || !storeLang(user.lang)) return false;
    location.reload();
    return true;
  }

  async function changeLang(lang) {
    if (lang === LANG) return;
    const unsaved = Object.values(state.drafts).some((d) => d.trim()) || Object.keys(state.edits).length > 0 || [...document.querySelectorAll('textarea')].some((ta) => ta.value.trim());
    if (unsaved && !confirm(tx('저장하지 않은 글은 사라져요. 언어를 바꿀까요?'))) return;
    try {
      if (state.user) await api('account_lang', { body: { lang } });
    } catch (e) { toast(e.message); return; }
    if (storeLang(lang)) location.reload();
  }

  /** The three languages, each in its own name. */
  const langButtons = () => Object.entries(LANGS).map(([k, name]) => h('button', {
    class: 'lang-btn', type: 'button', lang: k, 'aria-pressed': String(k === LANG), onclick: () => changeLang(k),
  }, name));

  function renderAccount() {
    const el = $('#account');
    // Members choose the language in 계정 관리; everyone else right under the menu.
    $('#lang-line').replaceChildren(...(state.user ? [] : langButtons()));
    const navLink = (href, label, view, fresh = false, count = 0) => h('a', {
      class: `nav-link${state.view === view ? ' active' : ''}`,
      href,
      'aria-current': state.view === view ? 'page' : null,
    }, label, fresh ? newMark(count ? 'nav-new nav-new-left' : 'nav-new') : null, // with the bell on the right, NEW sits on the left
    count ? h('span', { class: 'nav-bell', 'aria-label': `새 알림 ${count}개` }, icon('bell'),
      h('span', { class: 'nav-bell-count' }, count > 99 ? '99+' : String(count))) : null);
    if (!state.user) {
      el.replaceChildren(
        h('nav', { class: 'nav', 'aria-label': '메뉴' },
          navLink(`#${state.today}`, tx('오늘 QT'), 'day'),
          navLink('#guide', tx('이용 안내'), 'guide', guideNewCount() > 0),
          navLink('#plan', tx('권별 QT'), 'plan'),
          navLink('#bible', tx('성경 지식'), 'bible')),
        h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => openAuth('login') }, tx('로그인')));
      return;
    }
    el.replaceChildren(
      h('nav', { class: 'nav', 'aria-label': '메뉴' },
        navLink(`#${state.today}`, tx('오늘 QT'), 'day'),
        navLink('#guide', tx('이용 안내'), 'guide', guideNewCount() > 0),
        navLink('#plan', tx('권별 QT'), 'plan'),
        navLink('#bible', tx('성경 지식'), 'bible', kbNewBooks().length > 0),
        navLink(state.newLikes ? '#me/notes' : state.newComments ? '#me/comments' : state.newReports ? '#me/inbox' : '#me', tx('내 기록'), 'me',
          state.newReports > 0 || state.newPrayers.length > 0, state.newLikes + state.newComments),
        state.user.is_admin ? navLink('#admin', tx('관리'), 'admin') : null),
      h('button', {
        class: `account-btn${state.mustChangePassword ? ' needs-attention' : ''}`,
        type: 'button',
        'aria-label': `내 계정: ${state.user.name}`,
        title: tx('내 계정'),
        onclick: () => openAccount(),
      }, icon('user'), h('span', { class: 'account-name' }, h('strong', null, state.user.name), koOnly('님'))),
      h('button', { class: 'btn btn-ghost btn-sm logout-btn', type: 'button', onclick: logout }, tx('로그아웃')),
    );
  }

  // ---------- push notifications & app icon badge ----------
  // On by default: a signed-in member's first tap asks the phone for permission once; after
  // that this device is kept subscribed unless the member turns it off in 계정 관리.
  const PUSH_OK = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const STANDALONE = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const PUSH_PREF_KEY = 'bibleqt.push';      // 'off' once the member turned it off here
  const PUSH_ASKED_KEY = 'bibleqt.pushAsked'; // the one automatic permission prompt was shown
  let swReady = null;
  let pushRedraw = null; // the open 계정 관리 notification section, if any

  const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
  const pushWanted = () => lsGet(PUSH_PREF_KEY) !== 'off';

  /** The number on the app icon (installed app only; ignored elsewhere). */
  function setIconBadge(n) {
    if (!('setAppBadge' in navigator)) return;
    (n > 0 ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {});
  }

  function setupPush() {
    if (!('serviceWorker' in navigator)) return;
    swReady = navigator.serviceWorker.register('sw.js').then(() => navigator.serviceWorker.ready).catch(() => null);
    // A tapped notification, with the app already open: go where it points.
    navigator.serviceWorker.addEventListener('message', (e) => {
      if (e.data?.type === 'open' && typeof e.data.hash === 'string' && e.data.hash.startsWith('#')) location.hash = e.data.hash;
    });
    if (state.user) setIconBadge(state.newLikes + state.newComments + state.newReports);
    refreshPushState(true);
    // The permission prompt needs a tap: ask on the member's first one, once per device.
    document.addEventListener('pointerup', autoPushOnTap, true);
  }

  function autoPushOnTap() {
    if (!PUSH_OK || !state.user || !pushWanted() || lsGet(PUSH_ASKED_KEY)) return;
    if (Notification.permission !== 'default') return;
    document.removeEventListener('pointerup', autoPushOnTap, true);
    lsSet(PUSH_ASKED_KEY, '1');
    pushEnable({ quiet: true });
  }

  async function currentSub() {
    const reg = PUSH_OK && swReady ? await swReady : null;
    return reg ? reg.pushManager.getSubscription() : null;
  }

  /**
   * Learn whether this device gets notifications. With sync (app start, sign-in): re-send the
   * subscription (the signed-in member may have changed), or subscribe again quietly when the
   * member wants it and the phone already allows it (e.g. after signing out and back in).
   */
  async function refreshPushState(sync = false) {
    if (!PUSH_OK) { state.push = 'unsupported'; pushRedraw?.(); return; }
    try {
      const sub = await currentSub();
      state.push = Notification.permission === 'denied' ? 'denied' : sub ? 'on' : 'off';
      if (sync && state.user) {
        if (sub) api('push_subscribe', { body: sub.toJSON() }).catch(() => {});
        else if (pushWanted() && Notification.permission === 'granted') pushEnable({ quiet: true });
      }
    } catch { state.push = 'off'; }
    pushRedraw?.();
  }

  const b64uBytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  /** Ask (if needed) and subscribe this device. quiet: no toasts (automatic). */
  async function pushEnable({ quiet = false } = {}) {
    try {
      const perm = await Notification.requestPermission(); // first: it must run inside the tap
      if (perm !== 'granted') {
        state.push = perm === 'denied' ? 'denied' : 'off';
        if (!quiet) toast(perm === 'denied' ? '알림이 차단되어 있어요. 휴대폰(브라우저) 설정에서 허용해 주세요.' : '알림이 허용되지 않았어요.');
        return false;
      }
      const reg = await swReady;
      if (!reg) throw new Error('이 브라우저에서는 알림을 켤 수 없어요.');
      const { key } = await api('push_key');
      let sub = await reg.pushManager.getSubscription();
      const want = b64uBytes(key);
      const have = sub?.options?.applicationServerKey ? new Uint8Array(sub.options.applicationServerKey) : null;
      if (sub && have && (have.length !== want.length || have.some((b, i) => b !== want[i]))) { await sub.unsubscribe(); sub = null; }
      sub ||= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: want });
      await api('push_subscribe', { body: sub.toJSON() });
      lsSet(PUSH_PREF_KEY, 'on');
      state.push = 'on';
      if (!quiet) toast('알림을 켰어요.');
      return true;
    } catch (e) {
      if (!quiet) toast(e.message || '알림을 켜지 못했어요.');
      return false;
    } finally {
      pushRedraw?.();
    }
  }

  /** This device stops getting the account's notifications (sign-out keeps the member's choice). */
  async function pushOffHere() {
    try {
      const sub = await currentSub();
      if (!sub) return;
      await api('push_unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
      await sub.unsubscribe();
    } catch { /* nothing to undo */ }
  }

  async function pushDisable() {
    lsSet(PUSH_PREF_KEY, 'off');
    await pushOffHere();
    state.push = 'off';
    toast('이 기기의 알림을 껐어요.');
    pushRedraw?.();
  }

  async function pushTest(btn) {
    btn.disabled = true;
    try {
      const r = await api('push_test', { body: {} });
      toast(r.sent ? '테스트 알림을 보냈어요. 잠시 후 도착해요.' : '알림을 보낼 기기가 없어요. 알림을 껐다가 다시 켜 주세요.');
      if (!r.sent) refreshPushState(false);
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  }

  /** 계정 관리 > 알림: a toggle for this device, or how to get notifications here. */
  function pushSection() {
    const box = h('section', { class: 'account-section push-section' });
    const draw = () => {
      const st = state.push;
      const kids = [h('h3', { class: 'section-title' }, tx('알림'))];
      if (st === 'unsupported' || st === null) {
        kids.push(h('p', { class: 'hint' }, IS_IOS && !STANDALONE
          ? ['아이폰은 Safari 공유 버튼 → ', h('strong', null, '홈 화면에 추가'), '로 앱을 설치한 뒤, 그 앱의 계정 관리에서 알림을 켤 수 있어요.']
          : '이 브라우저에서는 알림을 받을 수 없어요.'));
      } else {
        const on = st === 'on';
        const input = h('input', {
          type: 'checkbox', class: 'switch-input', checked: on, disabled: st === 'denied',
          onchange: async (e) => {
            e.target.disabled = true;
            if (e.target.checked) await pushEnable(); else await pushDisable();
            draw();
          },
        });
        kids.push(h('div', { class: 'push-row' },
          h('label', { class: 'switch' }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
            h('span', { class: 'switch-label' }, '하트·댓글·기도제목·주간 리포트 알림')),
          on ? h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => pushTest(e.currentTarget) }, tx('테스트 알림')) : null));
        kids.push(h('p', { class: 'hint' },
          st === 'denied' ? '휴대폰(브라우저) 설정에서 BibleQT 알림이 차단되어 있어요. 설정에서 허용한 뒤 다시 켜 주세요.'
            : on ? '이 기기에서 휴대폰 알림과 앱 아이콘 숫자로 알려 드려요. 기기마다 따로 설정돼요.'
              : '꺼져 있어요. 켜면 이 기기로 알림을 보내 드려요.'));
      }
      box.replaceChildren(...kids);
    };
    pushRedraw = draw;
    draw();
    return box;
  }

  async function logout() {
    await pushOffHere(); // this device should not keep getting the account's notifications
    try {
      await api('logout', { body: {} });
    } catch { /* ignore */ }
    state.user = null;
    setIconBadge(0);
    resetUserCaches();
    forgetDrafts();
    toast('로그아웃했어요.');
    if (state.view !== 'day') location.hash = state.selected || state.today;
    else { renderAccount(); reloadCurrent(); }
  }

  /** Unsent words are private: gone on signing out, or when someone else signs in after a session ended. */
  function forgetDrafts() {
    Object.assign(state, { draft: '', draftFor: '', drafts: {}, edits: {}, editingId: null, commentDrafts: {} });
  }

  function resetUserCaches() {
    state.me = { ...state.me, comments: null, commentsMore: false, stats: null, notes: null, highlights: null, awards: null, books: null, bookSel: 0, prayers: newPrayers(state.me.prayers.gid), error: '' };
    state.admin = { ...state.admin, stats: null, visits: null, youtube: null, members: null, groups: null, hosting: null, error: '' };
    state.kb = { ...state.kb, list: null, listTried: false, recentBooks: new Set(), planBooks: new Set(), items: {}, error: '' };
    state.plan = { ...state.plan, days: null, books: null, done: {}, checked: {}, item: {}, error: '' };
    state.earlier = {};
  }

  function afterSignIn(user, message) {
    if (followUserLang(user)) return;
    resetUserCaches();
    if (state.draftOwner !== user.id) forgetDrafts();
    state.draftOwner = user.id;
    state.user = user;
    renderAccount();
    reloadCurrent();
    refreshKbNew();
    refreshAlerts();
    refreshPushState(true); // a device already getting notifications now gets this member's
    trackVisit(); // attaches this visit to the account
    toast(message);
    maybeWelcome();
  }

  // ---------- calendar ----------
  function renderCalendar() {
    const ym = state.viewYM;
    if (!ym) return;
    const [y, m] = parts(ym);
    const month = state.month && state.month.ym === ym ? state.month : null;
    const first = weekday(`${ym}-01`);
    const n = daysInMonth(ym);

    const grid = h('div', { class: 'cal-grid' },
      WEEKDAYS.map((w, i) => h('div', { class: `cal-wd${i === 0 ? ' sun' : ''}${i === 6 ? ' sat' : ''}`, 'aria-hidden': 'true' }, w)));
    for (let i = 0; i < first; i++) grid.append(h('div', { class: 'cal-cell empty', 'aria-hidden': 'true' }));
    for (let d = 1; d <= n; d++) {
      const date = ymd(y, m, d);
      const wd = (first + d - 1) % 7;
      const hasQt = month?.qt.has(date);
      const checked = month?.checked.has(date);
      const viewable = canView(date);
      const cls = ['cal-cell',
        wd === 0 && 'sun', wd === 6 && 'sat',
        date === state.today && 'today',
        date > state.today && 'future',
        !viewable && 'unreleased',
        guestLocked(date) && 'guest-locked',
        checked && 'checked',
        date === state.selected && 'selected',
      ].filter(Boolean).join(' ');
      let label = DICT ? formatDay(date) : `${m}월 ${d}일 ${WEEKDAYS[wd]}요일`;
      if (date === state.today) label += `, ${tx('오늘')}`;
      if (checked) label += `, ${tx('QT 완료')}`;
      else if (hasQt) label += `, ${tx('말씀 있음')}`;
      if (!viewable) label += ', 아직 공개 전';
      else if (guestLocked(date)) label += ', 로그인 후 볼 수 있음';
      grid.append(h('button', {
        class: cls,
        type: 'button',
        'aria-label': label,
        'aria-current': date === state.selected ? 'date' : null,
        disabled: !viewable,
        onclick: viewable ? () => go(date, { scroll: true }) : null,
      },
      h('span', { class: 'cal-num' }, d),
      checked ? h('span', { class: 'cal-check' }, icon('check')) : hasQt ? h('span', { class: 'cal-dot' }) : null));
    }

    let foot;
    if (state.user && month) {
      foot = h('div', { class: 'cal-stats' },
        h('div', { class: 'stat' }, h('strong', null, month.completed), tx(month.completed === 1 ? '일 완료#1' : '일 완료')),
        h('div', { class: 'stat' }, h('strong', null, month.streak), tx(month.streak === 1 ? '일 연속#1' : '일 연속')));
    } else if (!state.user) {
      foot = h('p', { class: 'cal-hint' }, `로그인 전에는 최근 ${state.guestDays}일의 말씀만 볼 수 있어요. 로그인하면 지난 QT 전체를 보고 QT 완료도 기록할 수 있어요.`);
    }

    $('#calendar').replaceChildren(
      h('div', { class: 'cal-head' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('이전 달'), onclick: () => loadMonth(addMonths(ym, -1)) }, icon('left')),
        h('h2', { class: 'cal-title', 'aria-live': 'polite' }, formatMonth(y, m)),
        h('button', {
          class: 'icon-btn',
          type: 'button',
          'aria-label': tx('다음 달'),
          disabled: !canView(`${addMonths(ym, 1)}-01`),
          onclick: () => loadMonth(addMonths(ym, 1)),
        }, icon('right'))),
      grid,
      h('div', { class: 'cal-legend', 'aria-hidden': 'true' },
        h('span', null, h('i', { class: 'cal-dot' }), tx('말씀 있음')),
        state.user ? h('span', null, h('i', { class: 'legend-check' }), tx('QT 완료')) : null),
      h('div', { class: 'cal-foot' },
        foot,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => go(state.today) }, tx('오늘'))),
    );
  }

  // Re-render whatever view is active. Shared content cards (passage, commentary,
  // YouTube) live in both 오늘 QT and 권별 QT, so their toggles call this, not renderDay.
  function rerenderView() {
    if (state.view === 'day') renderDay();
    else if (state.view === 'plan') renderPlan();
    else if (state.view === 'bible') renderBible();
    else if (state.view === 'guide') renderGuide();
    else if (state.view === 'me') renderMe();
    else if (state.view === 'admin') renderAdmin();
  }

  // ---------- day view ----------
  function renderDay() {
    if (state.view !== 'day') return;
    const date = state.selected;
    const day = state.day;
    const root = $('#day');
    const isFuture = date > state.today;

    const head = h('div', { class: 'day-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('이전 날'), onclick: () => go(addDays(date, -1)) }, icon('left')),
      h('div', { class: 'day-title' },
        h('h1', null, formatDay(date)),
        date === state.today ? h('span', { class: 'badge' }, tx('오늘')) : null),
      h('button', {
        class: 'icon-btn',
        type: 'button',
        'aria-label': tx('다음 날'),
        disabled: !canView(addDays(date, 1)),
        onclick: () => go(addDays(date, 1)),
      }, icon('right')),
      h('div', { class: 'day-actions' }, checkButton(day, isFuture)));

    if (!day) {
      root.replaceChildren(head, h('section', { class: 'card', 'aria-busy': 'true' },
        h('div', { class: 'skeleton lg' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton short' })));
      return;
    }
    if (day.error) {
      root.replaceChildren(head, h('section', { class: 'card empty-state' },
        h('p', null, day.error),
        h('button', { class: 'btn', type: 'button', onclick: () => loadDay(date) }, tx('다시 시도'))));
      return;
    }

    if (day.locked) {
      const [, fm, fd] = parts(day.guest_from || guestFrom());
      root.replaceChildren(head, h('section', { class: 'card locked guest-lock' },
        icon('lock'),
        h('h2', null, '지난 QT는 회원에게 공개돼요'),
        h('p', null, `로그인하지 않으면 최근 ${state.guestDays}일(${fm}월 ${fd}일부터 오늘까지)의 말씀만 볼 수 있어요. `
          + '로그인하면 지난 말씀과 해설, 함께 나눈 묵상을 모두 볼 수 있어요.'),
        h('div', { class: 'form-row guest-lock-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuth('login') }, tx('로그인')),
          h('button', { class: 'btn', type: 'button', onclick: () => openAuth('register') }, tx('회원가입')),
          h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => go(state.today) }, tx('오늘 말씀 보기')))));
      return;
    }

    replaceKeepingPlayer(root, [
      head,
      state.user?.is_admin ? h('div', { class: 'admin-bar' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtEditor(day) }, day.qt ? '말씀·해설 편집' : '말씀·해설 등록'),
        isFuture ? h('span', { class: 'admin-note' }, icon('lock'), `회원에게는 ${formatDay(date)} 현지 시간 00:00에 공개돼요`) : null) : null,
      christmasBanner(date),
      ...qtCards(day),
      notesCard(day, isFuture),
      sharedCard(day),
      earlierCard(day),
    ].filter(Boolean));
  }

  // ---------- 성탄 묵상 (12/24 마태복음 1장, 12/25 2장) ----------
  // On those local dates, 오늘 QT opens with an overlay inviting everyone to that chapter in
  // 권별 QT (once per visit), and keeps a small banner above the QT for later.
  const XMAS_TREE = 'assets/christmas-tree.svg';
  const christmasHref = (x) => `#plan/40/${x.plan_date}`;

  function christmasBanner(date) {
    const x = state.christmas;
    if (!x || date !== x.date) return null;
    if (!sessionStorage.getItem(`bibleqt.xmas.${x.date}`)) {
      sessionStorage.setItem(`bibleqt.xmas.${x.date}`, '1');
      setTimeout(() => whenNoDialog(openChristmas), 300);
    }
    return h('a', { class: 'card xmas-banner', href: christmasHref(x) },
      h('img', { src: XMAS_TREE, alt: '', width: 44, height: 52 }),
      h('span', { class: 'xmas-banner-text' },
        h('strong', null, `성탄 묵상 · ${x.reference}`),
        h('span', { class: 'muted small' }, '오늘 QT와 함께 권별 QT에서 묵상할 수 있어요')),
      icon('right'));
  }

  function openChristmas() {
    const x = state.christmas;
    const dlg = $('#xmas-dialog');
    if (!x || !dlg || dlg.open || state.view !== 'day') return;
    const [, m, d] = parts(x.date);
    dlg.replaceChildren(h('div', { class: 'dialog-body xmas-body' },
      h('div', { class: 'xmas-close' }, closeButton(dlg)),
      h('p', { class: 'xmas-logo', 'aria-label': 'Merry Christmas' }, h('span', null, 'Merry'), h('span', null, 'Christmas')),
      h('img', { class: 'xmas-tree', src: XMAS_TREE, alt: '크리스마스 트리', width: 176, height: 208 }),
      h('p', { class: 'xmas-date' }, `${m}월 ${d}일 ${x.chapter === 1 ? '성탄 전야' : '성탄절'}`),
      h('h2', { class: 'xmas-title' }, `오늘은 ${x.reference}도 함께 묵상해요`),
      x.title ? h('p', { class: 'xmas-sub' }, `“${x.title}”`) : null,
      h('p', { class: 'muted small' }, '오늘 QT와 별개로, 권별 QT에서 예수 그리스도의 탄생 말씀을 묵상할 수 있어요.'),
      h('div', { class: 'xmas-actions' },
        h('a', { class: 'btn btn-primary', href: christmasHref(x), onclick: () => dlg.close() }, `${x.reference} QT 하러 가기`),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => dlg.close() }, '오늘 QT 먼저 할게요'))));
    dlg.showModal();
  }

  function checkButton(day, isFuture) {
    const checked = !!day?.checked;
    // Nothing to complete on a day without a passage (one marked before can still be unmarked).
    if (day && !day.error && !day.locked && !day.qt && !checked) return null;
    if (!state.user) {
      return h('button', { class: 'check-btn', type: 'button', 'aria-pressed': 'false', onclick: () => openAuth('login') },
        h('span', { class: 'box' }, icon('check')), tx('QT 완료 체크'));
    }
    return h('button', {
      class: 'check-btn',
      type: 'button',
      'aria-pressed': String(checked),
      disabled: isFuture || !day || !!day.error || state.busy,
      title: isFuture ? '아직 오지 않은 날짜예요' : null,
      onclick: () => toggleCheck(!checked),
    }, h('span', { class: 'box' }, icon('check')), checked ? tx('QT 완료') : tx('QT 완료 체크'));
  }

  /** Non-empty passage lines; indexes match the server's highlight `line`. */
  function passageLines(passage) {
    return passage.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
      // Verse number with or without a separator: "1 본문", "1.본문", "1본문".
      const m = l.match(/^(\d{1,3})(?:[.:)]\s*|\s+|(?=[^\d\s]))(.+)$/);
      return m ? { verse: m[1], text: m[2] } : { verse: '', text: l };
    });
  }

  /** plan: 권별 QT's reading; planBook is the book it was opened from (its 성경 지식 gets the chip). */
  function qtCards(day, { plan = false, planBook = 0 } = {}) {
    const qt = day.qt;
    if (!qt) {
      return [h('section', { class: 'card empty-state' },
        h('p', null, '이 날의 말씀이 아직 등록되지 않았어요.'))];
    }
    const cards = [];
    if (qt.title || qt.reference || qt.passage || qt.youtube_url) {
      cards.push(h('section', { class: 'card', 'aria-label': '말씀 본문' },
        h('div', { class: 'card-label' }, tx('말씀')),
        qt.title ? h('h2', { class: 'qt-title' }, qt.title) : null,
        qt.reference ? h('p', { class: 'qt-ref' }, qt.reference) : null,
        kbChip(planBook || bookFromReference(qt.reference)),
        qt.youtube_url ? youtubeBlock(qt.youtube_url, day.date) : null,
        qt.passage ? passageBlock(day, { plan }) : null));
    }
    if (qt.commentary) cards.push(commentaryCard(day));
    if (qt.questions?.length) {
      cards.push(h('section', { class: 'card questions', 'aria-label': tx('묵상 질문') },
        h('div', { class: 'card-label' }, tx('묵상 질문')),
        h('ol', { class: 'question-list' }, qt.questions.map((q, i) => h('li', null, questionItem(day, q, i, plan))))));
    }
    return cards;
  }

  // ---------- Markdown (commentary) ----------
  // A small, safe subset. Everything becomes DOM nodes built with h(); no HTML is
  // ever parsed, so a commentary can't inject markup. Supported:
  //   # 큰 제목  ## 제목  ### 작은 제목   **굵게**  *기울임*  ==형광펜==  ~~취소선~~
  //   - 목록   1. 번호 목록   > 인용   --- 구분선   [글자](https://…)   \* 기호 그대로
  //   ![설명](https://…/그림.jpg) 또는 올린 이미지(uploads/…), 한 줄에 이미지 주소만 붙여도 이미지
  const MD_INLINE = /\\([\\*=~_[\]()#>`!-])|!\[([^\]\n]*)\]\(([^\s)]+)\)|\*\*(.+?)\*\*|==(.+?)==|~~(.+?)~~|\*(?=\S)(.+?)\*|\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g;
  const MD_UPLOAD = /^uploads\/\d{4}\/\d{2}\/[a-f0-9]{16,40}\.(?:jpg|png|gif|webp)$/;
  const MD_IMAGE_URL = /^https:\/\/[^\s<>"']+\.(?:jpe?g|png|gif|webp|avif|bmp)(?:[?#][^\s<>"']*)?$/i;
  const MD_IMAGE_LINE = /^\s*(?:!\[([^\]\n]*)\]\(([^\s)]+)\)|(https:\/\/\S+))\s*$/;

  /** Only our own uploads and https images; anything else stays text. */
  function mdImageSrc(url) {
    if (MD_UPLOAD.test(url)) return url;
    try {
      const u = new URL(url);
      return u.protocol === 'https:' ? u.href : null;
    } catch { return null; }
  }

  function mdImage(src, alt) {
    const img = h('img', { src, alt: alt || '해설 이미지', decoding: 'async', referrerpolicy: 'no-referrer' });
    const link = h('a', { href: src, target: '_blank', rel: 'noopener noreferrer', class: 'md-img-link', title: tx('원본 보기') }, img);
    img.addEventListener('error', () => {
      link.replaceWith(h('a', { href: src, target: '_blank', rel: 'noopener noreferrer', class: 'md-img-broken' }, '이미지를 불러올 수 없어요 (링크 열기)'));
    }, { once: true });
    return link;
  }

  function mdInline(text) {
    const out = [];
    let last = 0;
    for (const m of text.matchAll(MD_INLINE)) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const [, esc, imgAlt, imgUrl, bold, mark, strike, em, linkText, href] = m;
      const imgSrc = imgUrl !== undefined ? mdImageSrc(imgUrl) : null;
      if (esc !== undefined) out.push(esc);
      else if (imgUrl !== undefined) out.push(imgSrc ? mdImage(imgSrc, imgAlt) : m[0]);
      else if (bold !== undefined) out.push(h('strong', null, mdInline(bold)));
      else if (mark !== undefined) out.push(h('mark', null, mdInline(mark)));
      else if (strike !== undefined) out.push(h('s', null, mdInline(strike)));
      else if (em !== undefined) out.push(h('em', null, mdInline(em)));
      else out.push(h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, mdInline(linkText)));
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  }

  /** Lines of one paragraph, joined with line breaks (single newlines are kept, as before Markdown). */
  function mdLines(lines) {
    return lines.flatMap((line, i) => (i ? [h('br'), ...mdInline(line)] : mdInline(line)));
  }

  function renderMarkdown(src) {
    const lines = String(src || '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let para = [];
    let list = null; // { tag, items, start }
    const flushPara = () => { if (para.length) out.push(h('p', null, mdLines(para))); para = []; };
    const flushList = () => {
      if (list) out.push(h(list.tag, list.tag === 'ol' && list.start !== 1 ? { start: list.start } : null, list.items.map((t) => h('li', null, mdInline(t)))));
      list = null;
    };
    const flush = () => { flushPara(); flushList(); };
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      let m;
      if (!line.trim()) { flush(); continue; }
      if ((m = line.match(MD_IMAGE_LINE))) {
        const [, alt, url, bare] = m;
        const src = bare ? (MD_IMAGE_URL.test(bare) ? bare : null) : mdImageSrc(url);
        if (src) {
          flush();
          out.push(h('figure', { class: 'md-figure' }, mdImage(src, alt), alt ? h('figcaption', null, alt) : null));
          continue;
        }
      }
      if ((m = line.match(/^(#{1,3})\s+(.+?)\s*#*\s*$/))) {
        flush();
        out.push(h(`h${m[1].length + 2}`, { class: `md-h${m[1].length}` }, mdInline(m[2])));
      } else if (/^\s*(?:-\s*){3,}$|^\s*(?:\*\s*){3,}$/.test(line)) {
        flush();
        out.push(h('hr'));
      } else if ((m = line.match(/^\s*>\s?(.*)$/))) {
        flush();
        const quoted = [m[1]];
        while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1])) quoted.push(lines[++i].replace(/^\s*>\s?/, ''));
        out.push(h('blockquote', null, renderMarkdown(quoted.join('\n'))));
      } else if ((m = line.match(/^\s*[-*+]\s+(.+)$/))) {
        flushPara();
        if (list?.tag !== 'ul') { flushList(); list = { tag: 'ul', items: [] }; }
        list.items.push(m[1]);
      } else if ((m = line.match(/^\s*(\d{1,3})[.)]\s+(.+)$/))) {
        flushPara();
        if (list?.tag !== 'ol') { flushList(); list = { tag: 'ol', items: [], start: Number(m[1]) }; }
        list.items.push(m[2]);
      } else {
        flushList();
        para.push(line.trim());
      }
    }
    flush();
    return out;
  }

  /** Commentary shows about five lines until "더보기"; the button appears only if it overflows. */
  function commentaryCard(day) {
    const key = `c:${day.date}`;
    const expanded = state.expanded.has(key);
    const id = `commentary-${day.date}`;
    const body = h('div', { class: `commentary-body md${expanded ? '' : ' collapsed'}`, id },
      renderMarkdown(day.qt.commentary));
    const toggle = h('button', {
      class: 'more-btn',
      type: 'button',
      hidden: !expanded,
      'aria-expanded': String(expanded),
      'aria-controls': id,
      onclick: () => {
        if (expanded) state.expanded.delete(key); else state.expanded.add(key);
        rerenderView();
      },
    }, expanded ? tx('접기') : tx('더보기'), icon(expanded ? 'up' : 'down'));
    if (!expanded) {
      const measure = () => {
        if (!body.isConnected) return;
        if (body.scrollHeight > body.clientHeight + 2) toggle.hidden = false;
        else body.classList.remove('collapsed');
      };
      requestAnimationFrame(() => {
        // Images change the height once loaded: decide after they settle (or fail).
        const pending = [...body.querySelectorAll('img')].filter((i) => !i.complete);
        if (!pending.length || body.scrollHeight > body.clientHeight + 2) { measure(); return; }
        Promise.all(pending.map((i) => new Promise((r) => {
          i.addEventListener('load', r, { once: true });
          i.addEventListener('error', r, { once: true });
        }))).then(() => requestAnimationFrame(measure));
      });
    }
    return h('section', { class: 'card commentary', 'aria-label': tx('본문 해설') },
      h('div', { class: 'card-label' }, tx('본문 해설')), body, toggle);
  }

  function parseYouTube(url) {
    try {
      const u = new URL(url);
      const id = u.searchParams.get('v');
      if (!id || !/^[A-Za-z0-9_-]{11}$/.test(id)) return null;
      const start = parseInt(u.searchParams.get('t') || '0', 10) || 0;
      return { id, start };
    } catch {
      return null;
    }
  }

  const YT_EMBED = 'https://www.youtube-nocookie.com';

  /**
   * Calls onState(playerState, send) as an embed reports it (1 playing, 0 ended, …).
   * The site's CSP doesn't allow YouTube's API script, so this speaks the embed's postMessage
   * protocol directly: say we're listening, then watch what comes back.
   * Wired on the iframe's load: copies made by a re-render never load, so they never listen.
   */
  function watchPlayer(iframe, onState) {
    let heard = false;
    const send = (msg) => iframe.contentWindow?.postMessage(JSON.stringify({ id: 'bqt', channel: 'widget', ...msg }), YT_EMBED);
    const onMessage = (e) => {
      if (e.origin !== YT_EMBED || e.source !== iframe.contentWindow) return;
      if (!iframe.isConnected) { window.removeEventListener('message', onMessage); return; }
      let d;
      try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch { return; }
      heard = true;
      const ps = d?.event === 'onStateChange' ? d.info : d?.event === 'infoDelivery' ? d.info?.playerState : undefined;
      if (ps !== undefined) onState(ps, send);
    };
    iframe.addEventListener('load', () => {
      window.removeEventListener('message', onMessage);
      window.addEventListener('message', onMessage);
      heard = false;
      let tries = 0;
      const ping = () => {
        if (heard || tries++ > 20 || !iframe.isConnected) return;
        send({ event: 'listening' });
        send({ event: 'command', func: 'addEventListener', args: ['onStateChange'] });
        setTimeout(ping, 500);
      };
      ping();
    });
  }

  /** When the 말씀 video ends, play the meditation music (admin › YouTube) in the same player. */
  function followWithMusic(iframe, music, caption) {
    let switched = false;
    watchPlayer(iframe, (ps, send) => {
      if (ps !== 0 || switched) return;
      switched = true;
      send({ event: 'command', func: 'loadVideoById', args: [{ videoId: music.id, startSeconds: music.start || 0 }] });
      if (caption) {
        caption.replaceChildren(icon('play'), '묵상 음악이 이어서 재생되고 있어요');
        caption.classList.add('on');
      }
    });
  }

  /** The src may ask for playerState reports (enablejsapi), see watchPlayer. */
  const ytFrame = (src, title) => h('iframe', {
    src,
    title,
    allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen',
    allowfullscreen: true,
    referrerpolicy: 'strict-origin-when-cross-origin',
  });

  function youtubeBlock(url, date) {
    const yt = parseYouTube(url);
    if (!yt) return null;
    if (state.playing === date) {
      const music = parseYouTube(state.musicUrl || '');
      // enablejsapi: the player reports its state by postMessage, so the music can follow.
      const src = `${YT_EMBED}/embed/${yt.id}?autoplay=1&rel=0&playsinline=1${yt.start ? `&start=${yt.start}` : ''}`
        + (music ? `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` : '');
      const iframe = ytFrame(src, '말씀 듣기 (YouTube)');
      const caption = music ? h('p', { class: 'yt-next', 'aria-live': 'polite' }, icon('play'), '말씀이 끝나면 묵상 음악이 이어서 재생돼요') : null;
      if (music) followWithMusic(iframe, music, caption);
      return h('div', { class: 'yt-player', 'data-key': `${date}:${yt.id}` }, h('div', { class: 'yt-frame' }, iframe), caption);
    }
    return h('div', { class: 'yt-row' },
      h('button', {
        class: 'yt-launch',
        type: 'button',
        onclick: () => { state.playing = date; trackYouTube(date, 'play'); rerenderView(); },
      },
      h('span', { class: 'yt-thumb' },
        h('img', { src: `https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg`, alt: '', loading: 'lazy' }),
        h('span', { class: 'yt-play' }, icon('play'))),
      h('span', { class: 'yt-text' }, h('strong', null, tx('말씀 듣기')), h('span', null, 'YouTube 영상으로 들어요'))),
      h('a', { class: 'yt-ext', href: url, target: '_blank', rel: 'noopener', onclick: () => trackYouTube(date, 'open') }, tx('YouTube에서 열기')));
  }

  /**
   * root.replaceChildren(...children), except a playing YouTube iframe stays where it is.
   * Browsers reload an iframe whenever it leaves the document, so re-rendering the QT (더보기,
   * 좋아요, 하이라이트…) used to restart the video. When the new tree has a player with the
   * same key, the live one is kept attached and everything around it is swapped in instead.
   * The player's ancestors are reused (attributes synced), so they must not carry handlers.
   */
  function replaceKeepingPlayer(root, children) {
    const live = root.querySelector('.yt-player[data-key]');
    const holder = h('div', null, children);
    const fresh = live && [...holder.querySelectorAll('.yt-player[data-key]')].find((el) => el.dataset.key === live.dataset.key);
    if (!fresh || !graftAround(root, holder, live, fresh)) root.replaceChildren(...holder.childNodes);
  }

  /** Make oldEl's subtree match newEl's, keeping `live` attached in place of `fresh`. */
  function graftAround(oldEl, newEl, live, fresh) {
    const newChild = [...newEl.children].find((c) => c === fresh || c.contains(fresh));
    const oldChild = [...oldEl.children].find((c) => c === live || c.contains(live));
    if (!newChild || !oldChild || (newChild === fresh) !== (oldChild === live) || newChild.tagName !== oldChild.tagName) return false;
    if (newChild !== fresh) {
      if (!graftAround(oldChild, newChild, live, fresh)) return false;
      for (const a of [...oldChild.attributes]) if (!newChild.hasAttribute(a.name)) oldChild.removeAttribute(a.name);
      for (const a of [...newChild.attributes]) oldChild.setAttribute(a.name, a.value);
    }
    const nodes = [...newEl.childNodes];
    const at = nodes.indexOf(newChild);
    for (const n of [...oldEl.childNodes]) if (n !== oldChild) n.remove();
    oldChild.before(...nodes.slice(0, at));
    oldChild.after(...nodes.slice(at + 1));
    return true;
  }

  function passageBlock(day, { plan = false } = {}) {
    const lines = passageLines(day.qt.passage);
    const marked = new Map((day.highlights || []).map((hl) => [hl.line, hl.text]));
    const collapsible = lines.length > PASSAGE_PREVIEW_LINES;
    const expanded = !collapsible || state.expanded.has(`p:${day.date}`);
    const visible = expanded ? lines : lines.slice(0, PASSAGE_PREVIEW_LINES);
    const canMark = !!state.user;

    const verseEl = (ln, i) => {
      const on = marked.get(i) === ln.text;
      const content = [ln.verse ? h('span', { class: 'verse-num' }, `${ln.verse}.`) : null, h('span', { class: 'verse-text' }, ln.text)];
      if (!canMark) return h('p', { class: 'verse' }, content);
      return h('p', {
        class: `verse markable${on ? ' marked' : ''}`,
        role: 'button',
        tabindex: '0',
        'aria-pressed': String(on),
        'aria-label': `${ln.verse ? `${ln.verse}절 ` : ''}${on ? tx('하이라이트 해제') : tx('하이라이트')}`,
        onclick: () => toggleHighlight(day.date, i, plan),
        onkeydown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleHighlight(day.date, i, plan); } },
      }, content);
    };

    return h('div', { class: 'passage-wrap' },
      h('div', { class: `passage${expanded ? '' : ' collapsed'}`, id: `passage-${day.date}` }, visible.map(verseEl)),
      collapsible ? h('button', {
        class: 'more-btn',
        type: 'button',
        'aria-expanded': String(expanded),
        'aria-controls': `passage-${day.date}`,
        onclick: () => {
          if (expanded) state.expanded.delete(`p:${day.date}`); else state.expanded.add(`p:${day.date}`);
          rerenderView();
        },
      }, expanded ? tx('접기') : `${tx('더보기')} (${lines.length - PASSAGE_PREVIEW_LINES}${koOnly('절 더')})`, icon(expanded ? 'up' : 'down')) : null,
      h('p', { class: 'passage-hint' }, icon('marker'),
        canMark ? '마음에 닿는 구절을 누르면 하이라이트로 모아 두고, 묵상·감사 글에 인용할 수 있어요.' : '로그인하면 구절을 하이라이트해 모아 볼 수 있어요.'));
  }

  /** ctx.plan: the 권별 QT page — notes may be written ahead and count as 권별 QT 완료. */
  function notesCard(day, isFuture, ctx = {}) {
    const card = h('section', { class: 'card', 'aria-label': '나의 묵상과 감사' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, tx('나의 묵상 · 감사'))));

    if (!state.user) {
      card.append(h('div', { class: 'locked' },
        h('p', null, '로그인하면 이 날의 묵상과 감사를 기록하고, QT 완료를 체크할 수 있어요.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuth('login') }, tx('로그인 / 회원가입'))));
      return card;
    }

    if (isFuture) {
      card.append(h('p', { class: 'muted' }, '아직 오지 않은 날짜에는 기록할 수 없어요.'));
    } else {
      card.append(noteForm(day, ctx));
    }

    if (day.notes.length) {
      card.append(h('ul', { class: 'note-list' }, day.notes.map((n) => noteItem(n, day.date, ctx))));
    } else if (!isFuture) {
      card.append(h('p', { class: 'muted small-gap' }, !day.qt
        ? '이 날은 말씀이 없어서, 기록을 남겨도 QT 완료로 체크되지 않아요.'
        : ctx.plan ? '기록을 남기면 권별 QT 완료로 체크돼요.'
        : '기록을 남기면 이 날짜가 자동으로 QT 완료로 체크돼요.'));
    }
    return card;
  }

  // ---------- answering a 묵상 질문 ----------
  /** How a question reads inside a note: one line, "Q1. …". */
  const questionLine = (q, i) => `Q${i + 1}. ${q.replace(/\s+/g, ' ').trim()}`;

  /** Is there anything in the text besides the day's questions themselves? */
  function hasAnswer(text, day) {
    return !!(day.qt?.questions || []).reduce((t, q, i) => t.replace(questionLine(q, i), ''), text).trim();
  }

  /** A question: press it to answer in the note box below. Plain text on a day that takes no notes yet. */
  function questionItem(day, q, i, plan) {
    const num = h('span', { class: 'question-num', 'aria-hidden': 'true' }, `Q${i + 1}`);
    if (!plan && day.date > state.today) return h('div', { class: 'question' }, num, h('span', { class: 'question-text' }, q));
    return h('button', { class: 'question', type: 'button', onclick: () => answerQuestion(day, q, i, plan) },
      num, h('span', { class: 'question-body' },
        h('span', { class: 'question-text' }, q),
        h('span', { class: 'question-go' }, icon('marker'), tx('이 질문으로 묵상 쓰기'))));
  }

  /** Put the question in the note box (once; typed text stays) with the cursor where its answer goes. */
  function answerQuestion(day, q, i, plan) {
    if (!state.user) { openAuth('login'); return; }
    if (state.busy) return;
    if (state.kind !== 'meditation') {
      state.kind = 'meditation';
      rerenderView();
    }
    const ta = $(plan ? '#plan-note-input' : '#note-input');
    if (!ta) return;
    const line = questionLine(q, i);
    let at = ta.value.indexOf(line);
    if (at < 0) {
      const text = ta.value.trimEnd();
      const next = `${text}${text ? '\n\n' : ''}${line}\n`;
      if (next.length > NOTE_MAX) {
        toast(`${NOTE_MAX.toLocaleString()}자를 넘어서 질문을 넣을 수 없어요.`);
      } else {
        ta.value = next;
        ta.dispatchEvent(new Event('input')); // keeps the draft, counter and buttons in step
      }
      at = ta.value.length;
    } else {
      // Already there: go to the end of its answer (up to the next question, if one follows).
      const start = at + line.length;
      const others = day.qt.questions.map((o, k) => ta.value.indexOf(questionLine(o, k), start)).filter((p) => p >= 0);
      const stop = others.length ? Math.min(...others) : ta.value.length;
      const answer = ta.value.slice(start, stop);
      at = start + (answer.trim() ? answer.trimEnd().length : Math.min(1, answer.length));
    }
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(at, at);
    if (at === ta.value.length) ta.scrollTop = ta.scrollHeight;
    const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    ta.form.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' });
  }

  const counterText = (len) => `${len.toLocaleString()} / ${NOTE_MAX.toLocaleString()}`;

  // Sharing is on or off per note. Where a shared note goes (my 공동체 or everyone) is one
  // setting in 계정 관리.
  const myGroups = () => state.user?.groups || [];
  const groupNames = (list = myGroups().map((g) => g.name)) => list.join(', ');
  const shareScope = () => (state.user?.share_default === 'all' ? 'all' : 'group');
  // 공동체 공유 is the default, so someone who just signed up has nowhere to share until an admin puts them in a group.
  const cantShare = () => shareScope() === 'group' && !myGroups().length;
  const CANT_SHARE_HINT = '아직 속한 공동체가 없어 나만 볼 수 있게 저장돼요. 공동체는 관리자가 지정해요. 모두와 나누려면 계정 관리에서 "전체 공유"를 골라 주세요.';
  const shareLevel = (on) => (on ? shareScope() : 'none');

  function shareSwitch(checked, onChange, disabled = false) {
    const input = h('input', { type: 'checkbox', class: 'switch-input', checked, disabled, onchange: (e) => onChange(e.target.checked) });
    return h('label', { class: `switch${disabled ? ' is-off' : ''}` }, input, h('span', { class: 'switch-track', 'aria-hidden': 'true' }),
      h('span', { class: 'switch-label' }, tx('다른 사람과 공유')));
  }

  /** What sharing does: shown with my name right away, also on 권별 QT passages not yet open as 오늘 QT. */
  function shareHintText(level, names = groupNames()) {
    if (level === 'group') {
      return names ? `${names} 회원에게만 이름과 함께 보여요.`
        : '속한 공동체가 없어 공유할 수 없어요. 계정 관리에서 공유 범위를 바꿔 주세요.';
    }
    return level === 'all' ? '이 본문을 보는 모든 사람에게 이름과 함께 바로 보여요.' : '나만 볼 수 있어요.';
  }

  function noteForm(day, ctx = {}) {
    const draftKey = `${ctx.plan ? 'plan' : 'day'}:${day.date}`;
    if (state.draftFor !== draftKey) {
      // Park the other form's unsent text and pick this one's back up.
      if (state.draftFor) state.drafts[state.draftFor] = state.draft;
      state.draft = state.drafts[draftKey] || '';
      delete state.drafts[draftKey];
      state.draftFor = draftKey;
    }
    // The other view stays in the DOM (hidden), so each page's note box needs its own id.
    const inputId = ctx.plan ? 'plan-note-input' : 'note-input';
    const ta = h('textarea', {
      id: inputId,
      'aria-label': `${KINDS[state.kind].label} 내용`,
      placeholder: KINDS[state.kind].placeholder,
      maxlength: NOTE_MAX,
      rows: 4,
      value: state.draft,
    });
    const counter = h('span', { class: 'counter' }, counterText(state.draft.length));
    const submit = h('button', { class: 'btn btn-primary', type: 'submit', disabled: !hasAnswer(state.draft, day) || state.busy }, tx('기록하기'));
    const form = h('form', {
      class: 'note-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const body = ta.value.trim();
        if (!hasAnswer(body, day) || state.busy) return; // a question alone isn't a note yet
        await saveNote({ date: day.date, kind: state.kind, body, share: shareLevel(state.share && !cantShare()), ...(ctx.plan ? { source: 'plan' } : {}) },
          () => { if (state.draftFor === draftKey) state.draft = ''; else delete state.drafts[draftKey]; });
      },
    });
    ta.addEventListener('input', () => {
      state.draft = ta.value;
      counter.textContent = counterText(ta.value.length);
      submit.disabled = !hasAnswer(ta.value, day) || state.busy;
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
    });

    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '기록 종류' },
      Object.entries(KINDS).map(([k, v]) => h('button', {
        type: 'button',
        'aria-pressed': String(state.kind === k),
        onclick: () => { state.kind = k; rerenderView(); $(`#${inputId}`)?.focus(); },
      }, v.label)));

    const shareHint = h('span', { class: 'share-hint' }, cantShare() ? CANT_SHARE_HINT : shareHintText(shareLevel(state.share)));
    form.append(...[seg, quoteBar(day, ta, { hint: true }), ta,
      h('div', { class: 'form-row' },
        h('div', { class: 'share-row' },
          shareSwitch(state.share && !cantShare(), (v) => {
            state.share = v;
            writeSharePref(v);
            shareHint.textContent = shareHintText(shareLevel(v));
          }, cantShare()),
          shareHint),
        h('div', { class: 'submit-row' }, counter, submit))].filter(Boolean));
    return form;
  }

  // ---------- quoting highlighted verses into a note ----------
  /** The loaded day payload for a date (오늘 QT or 권별 QT), for its passage and highlights. */
  const dayFor = (date) => (state.day?.date === date ? state.day : state.plan.item[date]) || null;

  /** "시편 23:1" when the passage is one chapter, else "레위기 1, 2장 3절"; just the range if no verse number. */
  function verseLabel(reference, verse) {
    const ref = String(reference || '').trim();
    if (!verse) return ref;
    const ranges = parseReference(ref);
    const one = ranges.length === 1 && ranges[0].from > 0 && ranges[0].from === ranges[0].to;
    if (one) return `${bookName(ranges[0].book)} ${ranges[0].from}:${verse}`;
    return ref ? `${ref} ${verse}절` : `${verse}절`;
  }

  /** The day's highlighted verses (still matching the passage), in passage order. */
  function highlightQuotes(day) {
    if (!day?.qt || !day.highlights?.length) return [];
    const lines = passageLines(day.qt.passage);
    return [...day.highlights]
      .filter((hl) => lines[hl.line]?.text === hl.text)
      .sort((a, b) => a.line - b.line)
      .map((hl) => {
        const { verse, text } = lines[hl.line];
        return { verse, text, quote: `"${text}" (${verseLabel(day.qt.reference, verse)})` };
      });
  }

  /** Insert a line at the cursor, on a line of its own, and leave the cursor after it. */
  function insertQuote(ta, quote) {
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? start;
    const before = ta.value.slice(0, start);
    const after = ta.value.slice(end);
    const lead = before && !before.endsWith('\n') ? '\n' : '';
    const tail = after.startsWith('\n') ? '' : '\n';
    const piece = `${lead}${quote}${tail}`;
    if (ta.value.length - (end - start) + piece.length > NOTE_MAX) {
      toast(`${NOTE_MAX.toLocaleString()}자를 넘어서 인용할 수 없어요.`);
      return;
    }
    ta.value = before + piece + after;
    const caret = before.length + piece.length;
    ta.focus();
    ta.setSelectionRange(caret, caret);
    ta.dispatchEvent(new Event('input')); // keeps the draft, counter and buttons in step
  }

  /** Chips above a note box: press one to quote that highlighted verse. */
  function quoteBar(day, ta, { hint = false } = {}) {
    const quotes = highlightQuotes(day);
    if (!quotes.length) {
      return hint && day?.qt?.passage
        ? h('p', { class: 'quote-hint' }, icon('marker'), '본문에서 구절을 하이라이트하면 여기서 바로 인용할 수 있어요.')
        : null;
    }
    const chips = quotes.map((q) => h('button', {
      class: 'quote-chip',
      type: 'button',
      title: q.quote,
      'aria-label': `${q.verse ? `${q.verse}절 ` : ''}인용하기: ${q.text}`,
      onclick: () => insertQuote(ta, q.quote),
    }, q.verse ? h('span', { class: 'quote-verse' }, `${q.verse}절`) : null, h('span', { class: 'quote-text' }, q.text)));
    const mark = () => quotes.forEach((q, i) => chips[i].classList.toggle('used', ta.value.includes(q.text)));
    ta.addEventListener('input', mark);
    mark();
    return h('div', { class: 'quote-bar', role: 'group', 'aria-label': '하이라이트한 구절 인용' },
      h('span', { class: 'quote-label' }, icon('marker'), '하이라이트 인용'),
      h('div', { class: 'quote-chips' }, chips));
  }

  function visibilityBadge(note) {
    if (note.share === 'group') return groupBadge(note);
    if (!note.is_public) return h('span', { class: 'vis' }, icon('lock'), tx('나만 보기'));
    return h('span', { class: 'vis vis-public' }, icon('users'), tx('전체 공유'));
  }

  /** Which 공동체 a note went to (on others' notes: the ones I am in too). */
  function groupBadge(note) {
    return h('span', { class: 'vis vis-group', title: '이 공동체에만 보여요' }, icon('users'), groupNames(note.groups) || '공동체');
  }

  function noteItem(note, date, ctx = {}) {
    const meta = h('div', { class: 'note-meta' },
      h('span', { class: `kind kind-${note.kind}` }, KINDS[note.kind]?.label ?? note.kind),
      // An admin's share menu says it already, all but the groups' names.
      state.user?.is_admin && note.share !== 'group' && state.editingId !== note.id ? null : visibilityBadge(note),
      h('time', { datetime: note.created_at.replace(' ', 'T') }, formatStamp(note.created_at)),
      note.updated_at !== note.created_at ? h('span', null, '(수정됨)') : null,
      likeCount(note));

    if (state.editingId === note.id) {
      // Text being changed outlives a redraw (QT 완료, a highlight, another date).
      const kept = state.edits[note.id];
      let share = kept?.share ?? (note.share || (note.is_public ? 'all' : 'none'));
      // Left on, a shared note stays where it was shared; switched on, it goes where 계정 관리 says.
      const hintFor = (v) => shareHintText(v, note.share === 'group' ? groupNames(note.groups) : groupNames());
      // With nowhere to share now, a note already shared can be turned off and back on, but a private one stays so.
      const shared = note.is_public ? note.share || 'all' : 'none';
      const stuck = cantShare() && shared === 'none';
      const shareHint = h('span', { class: 'share-hint' }, stuck ? CANT_SHARE_HINT : hintFor(share));
      const ta = h('textarea', { 'aria-label': '기록 수정', maxlength: NOTE_MAX, rows: 4, value: kept?.body ?? note.body });
      const keep = () => { state.edits[note.id] = { body: ta.value, share }; };
      const save = h('button', { class: 'btn btn-primary btn-sm', type: 'submit', disabled: !ta.value.trim() }, tx('저장'));
      ta.addEventListener('input', () => { save.disabled = !ta.value.trim(); keep(); });
      ta.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); ta.form?.requestSubmit(); }
      });
      const form = h('form', {
        class: 'note-edit',
        onsubmit: async (e) => {
          e.preventDefault();
          const body = ta.value.trim();
          if (!body || state.busy) return;
          await saveNote({ id: note.id, kind: note.kind, body, share, ...(ctx.plan ? { source: 'plan' } : {}) },
            () => { state.editingId = null; delete state.edits[note.id]; });
        },
      }, quoteBar(dayFor(date), ta), ta, h('div', { class: 'form-row' },
        h('div', { class: 'share-row' }, shareSwitch(share !== 'none', (on) => { share = on && cantShare() ? shared : shareLevel(on); shareHint.textContent = hintFor(share); keep(); }, stuck), shareHint),
        h('div', { class: 'submit-row' },
          h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { state.editingId = null; delete state.edits[note.id]; rerenderView(); } }, tx('취소')),
          save)));
      requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
      return h('li', { class: 'note-item' }, meta, form);
    }

    meta.append(h('span', { class: 'note-actions' },
      state.user?.is_admin ? shareSelect(note, true) : null,
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { state.editingId = note.id; rerenderView(); } }, tx('수정')),
      h('button', { class: 'btn btn-ghost btn-danger', type: 'button', onclick: () => deleteNote(note) }, tx('삭제'))));
    return h('li', { class: 'note-item' }, meta, h('p', { class: 'note-body' }, note.body),
      note.is_public ? h('div', { class: 'note-foot' }, commentToggle(note)) : null,
      note.is_public ? commentBlock(note) : null);
  }

  function sharedCard(day) {
    const shared = day.shared || [];
    const card = h('section', { class: 'card', 'aria-label': '함께 나누는 묵상과 감사' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, tx('함께 나누는 묵상 · 감사')),
        shared.length ? h('span', { class: 'count-pill' }, `${shared.length}${koOnly('개')}`) : null));
    if (!shared.length) {
      card.append(h('p', { class: 'muted' },
        day.shared_hidden ? '내가 볼 수 있는 나눔은 아직 없어요.'
          : state.user ? '아직 공유된 나눔이 없어요. 기록할 때 "다른 사람과 공유"를 켜면 이곳에 보여요.' : '아직 공유된 나눔이 없어요.'),
      otherGroupNotes(day) ?? '');
      return card;
    }
    const list = state.sharedAll ? shared : shared.slice(0, SHARED_PREVIEW);
    card.append(h('ul', { class: 'note-list shared-list' }, list.map((n) => h('li', { class: 'note-item' },
      h('div', { class: 'note-meta' },
        h('span', { class: 'author' }, n.author),
        h('span', { class: `kind kind-${n.kind}` }, KINDS[n.kind]?.label ?? n.kind),
        n.share === 'group' ? groupBadge(n) : null,
        h('time', { datetime: n.created_at.replace(' ', 'T') }, formatStamp(n.created_at)),
        state.user?.is_admin ? h('span', { class: 'note-actions' }, shareSelect(n, false)) : null),
      h('p', { class: 'note-body' }, n.body),
      h('div', { class: 'note-foot' }, likeButton(n), commentToggle(n)),
      commentBlock(n)))));
    if (shared.length > SHARED_PREVIEW) {
      card.append(h('button', {
        class: 'more-btn',
        type: 'button',
        onclick: () => { state.sharedAll = !state.sharedAll; rerenderView(); },
      }, state.sharedAll ? tx('접기') : (DICT ? `${tx('더 보기')} (${shared.length - SHARED_PREVIEW})` : `나눔 ${shared.length - SHARED_PREVIEW}개 더 보기`), icon(state.sharedAll ? 'up' : 'down')));
    }
    card.append(otherGroupNotes(day) ?? '');
    return card;
  }

  /** How many more were shared only with 공동체 this reader isn't in. */
  function otherGroupNotes(day) {
    if (!day.shared_hidden) return null;
    return h('div', { class: 'other-notes' },
      h('span', { class: 'other-notes-icon' }, icon('users')),
      h('div', null,
        h('p', { class: 'other-notes-count' }, '다른 공동체의 나눔이 ', h('b', null, `${day.shared_hidden}개`), ' 더 있어요'),
        h('p', { class: 'other-notes-hint' }, state.user
          ? '(현재 소속된 공동체가 없으면 관리자에게 문의해주세요)'
          : '로그인하면 내 공동체의 나눔을 볼 수 있어요')));
  }

  /**
   * A passage opened again (다시 공개) starts with an empty page; what was shared on its earlier dates,
   * and the member's own notes from then, stay folded here. Hearts and comments work as on their own day.
   */
  function earlierCard(day) {
    if (!day.earlier?.length) return null;
    return h('section', { class: 'card earlier-card', 'aria-label': '지난 공개의 나눔' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '지난 공개의 나눔')),
      day.earlier.map(({ date, notes }) => {
        const got = state.earlier[date];
        return h('div', { class: 'earlier-round' },
          h('button', { class: 'more-btn', type: 'button', 'aria-expanded': String(!!got), onclick: () => toggleEarlier(date) },
            got ? `${formatDateShort(date)} 나눔 접기` : `${formatDateShort(date)}에 나눈 묵상 · 감사 ${notes}개 보기`, icon(got ? 'up' : 'down')),
          !got ? null : got.loading ? h('p', { class: 'muted' }, '불러오는 중…') : [
            h('ul', { class: 'note-list shared-list' }, [...got.notes.map((n) => [n, true]), ...got.shared.map((n) => [n, false])].map(([n, mine]) => h('li', { class: 'note-item' },
              h('div', { class: 'note-meta' },
                h('span', { class: 'author' }, mine ? '내 기록' : n.author),
                h('span', { class: `kind kind-${n.kind}` }, KINDS[n.kind]?.label ?? n.kind),
                mine ? visibilityBadge(n) : n.share === 'group' ? groupBadge(n) : null,
                h('time', { datetime: n.created_at.replace(' ', 'T') }, formatStamp(n.created_at)),
                mine ? likeCount(n) : null),
              h('p', { class: 'note-body' }, n.body),
              mine && !n.is_public ? null : h('div', { class: 'note-foot' }, mine ? null : likeButton(n), commentToggle(n)),
              mine && !n.is_public ? null : commentBlock(n)))),
            h('a', { class: 'earlier-link', href: `#${date}` }, `${formatDateShort(date)} 화면으로 가기`, icon('right'))]);
      }));
  }

  async function toggleEarlier(date) {
    if (state.earlier[date]) { delete state.earlier[date]; rerenderView(); return; }
    const mark = { loading: true };
    state.earlier[date] = mark;
    rerenderView();
    try {
      const data = await api('day', { params: { date, plan: 1 } });
      if (state.earlier[date] === mark) state.earlier[date] = data;
    } catch (e) {
      if (state.earlier[date] === mark) delete state.earlier[date];
      toast(e.message);
    }
    rerenderView();
  }

  /** Hearts received on one of my shared notes (read-only). */
  function likeCount(note) {
    if (!note.is_public || !note.like_count) return null;
    return h('span', { class: 'like-static', 'aria-label': `좋아요 ${note.like_count}개` }, icon('heart'), note.like_count);
  }

  // What a heart button is on: its API route, a key for requests in flight, its name for
  // screen readers, and how the screen catches up after the count changes.
  const NOTE_LIKES = { route: 'note_like', key: (n) => `note:${n.id}`, what: (n) => `${n.author}님의 나눔`, refresh: () => rerenderView() };
  const KB_LIKES = { route: 'knowledge_like', key: (p) => `kb:${p.id}`, what: (p) => `"${p.title}" 글`, refresh: refreshKbLike };

  function likeButton(note, on = NOTE_LIKES) {
    const count = note.like_count || 0;
    const admin = !!state.user?.is_admin;
    return h('button', {
      class: 'like-btn',
      type: 'button',
      'data-like': on.key(note),
      'aria-pressed': String(!!note.liked),
      'aria-label': admin
        ? `${on.what(note)}에 하트 하나 더 보내기, 현재 ${count}개`
        : `${on.what(note)}에 좋아요${note.liked ? ' 취소' : ''}, 현재 ${count}개`,
      title: admin ? '누를 때마다 하트가 하나씩 더해져요' : null,
      onclick: (e) => {
        if (!state.user) { openAuth('login'); return; }
        if (admin) addAdminLike(note, e.currentTarget, on); else toggleLike(note, on);
      },
    }, icon('heart'), h('span', { class: 'like-num' }, count > 0 ? count : tx('좋아요')));
  }

  /** Admin: every tap is one more heart (no undo). Taps may overlap; the count settles once the last one answers. */
  const likePending = new Map();
  async function addAdminLike(note, btn, on = NOTE_LIKES) {
    const key = on.key(note);
    note.liked = true;
    note.like_count = (note.like_count || 0) + 1;
    likePending.set(key, (likePending.get(key) || 0) + 1);
    // Bump the number in place: a full redraw would restart the pop on every tap.
    const num = btn?.querySelector('.like-num');
    if (num) num.textContent = note.like_count;
    btn?.setAttribute('aria-pressed', 'true');
    btn?.classList.remove('like-bump');
    void btn?.offsetWidth;
    btn?.classList.add('like-bump');
    let data = null;
    try {
      data = await api(on.route, { body: { id: note.id, liked: true } });
    } catch (e) {
      note.like_count = Math.max(0, note.like_count - 1);
      toast(e.message);
    }
    const left = likePending.get(key) - 1;
    if (left > 0) { likePending.set(key, left); return; }
    likePending.delete(key);
    if (data) { note.like_count = data.like_count; note.liked = data.liked; }
    on.refresh(note);
  }

  /** Optimistic: flip the heart at once, then settle on the server's count. */
  async function toggleLike(note, on = NOTE_LIKES) {
    const key = on.key(note);
    if (state.liking.has(key)) return;
    const before = { liked: note.liked, like_count: note.like_count };
    note.liked = !note.liked;
    note.like_count = Math.max(0, (note.like_count || 0) + (note.liked ? 1 : -1));
    state.liking.add(key);
    on.refresh(note);
    try {
      const data = await api(on.route, { body: { id: note.id, liked: note.liked } });
      note.liked = data.liked;
      note.like_count = data.like_count;
    } catch (e) {
      Object.assign(note, before);
      toast(e.message);
    } finally {
      state.liking.delete(key);
      on.refresh(note);
    }
  }

  /** Swap only the heart button: redrawing a long 성경 지식 article (images) could move the page. */
  function refreshKbLike(post) {
    // The newest post is cached both as "the book" and under its own number.
    for (const { post: p } of Object.values(state.kb.items)) {
      if (p?.id === post.id) Object.assign(p, { liked: post.liked, like_count: post.like_count });
    }
    const btn = state.view === 'bible' ? document.querySelector(`[data-like="${KB_LIKES.key(post)}"]`) : null;
    if (!btn) return;
    const focused = document.activeElement === btn;
    const fresh = likeButton(post, KB_LIKES);
    btn.replaceWith(fresh);
    if (focused) fresh.focus({ preventScroll: true });
  }

  // ---------- comments on shared notes ----------
  const COMMENT_MAX = 500;
  // What the comments are on (see PRAYER_COMMENTS for 기도제목): its key among open threads and
  // drafts, its name for screen readers, and how a comment is saved and removed.
  const NOTE_COMMENTS = {
    key: (n) => n.id,
    what: (n) => (n.author ? `${n.author}님의 나눔에` : '내 나눔에'),
    placeholder: '따뜻한 마음을 나눠 주세요.',
    add: async (n, body) => { const d = await api('comment_save', { body: { note_id: n.id, body } }); storeComments(d.note_id, d.comments); },
    remove: async (n, c) => { const d = await api('comment_delete', { body: { id: c.id } }); storeComments(d.note_id, d.comments); },
    likes: true,
  };

  /** "💬 댓글 3": opens or closes the comments under a shared note. */
  function commentToggle(note, on = NOTE_COMMENTS) {
    const key = on.key(note);
    const count = note.comments?.length || 0;
    const open = state.commentsOpen.has(key);
    return h('button', {
      class: 'comment-btn',
      type: 'button',
      'aria-expanded': String(open),
      'aria-label': `댓글 ${count}개 ${open ? tx('접기') : '보기'}`,
      onclick: () => {
        if (open) state.commentsOpen.delete(key); else state.commentsOpen.add(key);
        rerenderView();
        if (!open && state.user) {
          requestAnimationFrame(() => {
            const input = $(`#comment-input-${key}`);
            input?.focus({ preventScroll: true });
            input?.closest('.prayer-card')?.scrollIntoView({ block: 'nearest' }); // it may have moved to a row of its own
          });
        }
      },
    }, icon('comment'), h('span', null, count > 0 ? `${tx('댓글')} ${count}` : tx('댓글')));
  }

  function commentBlock(note, on = NOTE_COMMENTS) {
    const key = on.key(note);
    if (!state.commentsOpen.has(key)) return null;
    const comments = note.comments || [];
    const list = comments.length ? h('ul', { class: 'comment-list' }, comments.map((c) => h('li', { class: 'comment' },
      h('div', { class: 'comment-meta' },
        h('strong', { class: 'comment-author' }, c.author),
        c.by_author ? h('span', { class: 'comment-writer' }, tx('작성자')) : null,
        h('time', { datetime: c.created_at.replace(' ', 'T') }, formatStamp(c.created_at)),
        c.can_delete ? h('button', {
          class: 'btn btn-ghost btn-danger comment-del', type: 'button',
          onclick: () => deleteComment(note, c, on),
        }, tx('삭제')) : null),
      h('p', { class: 'comment-body' }, c.body),
      on.likes ? commentLike(c) : null))) : null;

    if (!state.user) {
      return h('div', { class: 'comments' }, list,
        h('button', { class: 'btn btn-sm comment-login', type: 'button', onclick: () => openAuth('login') }, tx('로그인하고 댓글 쓰기')));
    }
    const draft = state.commentDrafts[key] || '';
    const ta = h('textarea', {
      id: `comment-input-${key}`,
      class: 'comment-input',
      'aria-label': `${on.what(note)} 댓글`,
      placeholder: on.placeholder,
      maxlength: COMMENT_MAX,
      rows: 1,
      value: draft,
    });
    const send = h('button', { class: 'btn btn-primary btn-sm', type: 'submit', disabled: !draft.trim() }, tx('등록'));
    const form = h('form', {
      class: 'comment-form',
      onsubmit: (e) => {
        e.preventDefault();
        const body = ta.value.trim();
        if (body) addComment(note, body, on);
      },
    }, ta, send);
    const grow = () => { ta.style.height = 'auto'; ta.style.height = `${ta.scrollHeight}px`; };
    ta.addEventListener('input', () => {
      state.commentDrafts[key] = ta.value;
      send.disabled = !ta.value.trim();
      grow();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
    });
    if (draft) requestAnimationFrame(grow);
    return h('div', { class: 'comments' }, list, form);
  }

  /** A small heart under a comment: a button on others' comments, a count on my own. */
  function commentLike(c) {
    const count = c.like_count || 0;
    if (c.mine) {
      return count ? h('span', { class: 'comment-like static', 'aria-label': `좋아요 ${count}개` }, icon('heart'), count) : null;
    }
    return h('button', {
      class: 'comment-like',
      type: 'button',
      'aria-pressed': String(!!c.liked),
      'aria-label': `${c.author}님의 댓글에 좋아요${c.liked ? ' 취소' : ''}, 현재 ${count}개`,
      onclick: () => (state.user ? toggleCommentLike(c) : openAuth('login')),
    }, icon('heart'), count > 0 ? h('span', null, count) : null);
  }

  /** Optimistic, like the hearts on notes. */
  async function toggleCommentLike(c) {
    const key = `c${c.id}`;
    if (state.liking.has(key)) return;
    const before = { liked: c.liked, like_count: c.like_count };
    c.liked = !c.liked;
    c.like_count = Math.max(0, (c.like_count || 0) + (c.liked ? 1 : -1));
    state.liking.add(key);
    rerenderView();
    try {
      const data = await api('comment_like', { body: { id: c.id, liked: c.liked } });
      c.liked = data.liked;
      c.like_count = data.like_count;
    } catch (e) {
      Object.assign(c, before);
      toast(e.message);
    } finally {
      state.liking.delete(key);
      rerenderView();
    }
  }

  /** Put a note's fresh comment list on every loaded copy of it (오늘 QT and 권별 QT). */
  function storeComments(noteId, comments) {
    for (const d of [state.day, ...Object.values(state.plan.item), ...Object.values(state.earlier)]) {
      for (const n of [...(d?.shared || []), ...(d?.notes || [])]) if (n.id === noteId) n.comments = comments;
    }
  }

  async function addComment(note, body, on = NOTE_COMMENTS) {
    if (state.commenting) return;
    state.commenting = true;
    try {
      await on.add(note, body);
      delete state.commentDrafts[on.key(note)];
      rerenderView();
      requestAnimationFrame(() => $(`#comment-input-${on.key(note)}`)?.focus({ preventScroll: true }));
    } catch (e) {
      toast(e.message);
      if (e.status === 401) reloadCurrent();
    } finally {
      state.commenting = false;
    }
  }

  async function deleteComment(note, c, on = NOTE_COMMENTS) {
    if (!confirm(c.mine ? '내 댓글을 삭제할까요?' : `${c.author}님의 댓글을 삭제할까요?`)) return;
    try {
      await on.remove(note, c);
      rerenderView();
      toast('댓글을 삭제했어요.');
    } catch (e) {
      toast(e.message);
    }
  }

  // ---------- mutations ----------
  /** Personal stats/awards depend on notes and checks; drop them after any change. */
  function invalidateMe() {
    state.me.stats = null;
    state.me.notes = null;
    state.me.awards = null;
    state.me.books = null;
  }

  const AWARD_NAMES = {
    streak: (v) => `${v}일 연속 QT`,
    month: (v) => { const [y, m] = parts(v); return `${y}년 ${m}월 개근`; },
    year: (v) => `${v}년 개근`,
  };

  /** Returns true when a badge toast was shown; badges worth a celebration get that instead. */
  function announceAwards(list) {
    if (!list?.length || topAward(list)) return false;
    const names = list.map((a) => AWARD_NAMES[a.type]?.(a.value) ?? a.value);
    toast(`축하해요! '${names.join("', '")}' 배지를 받았어요.`);
    return true;
  }

  async function withBusy(fn) {
    if (state.busy) return;
    state.busy = true;
    try {
      await fn();
    } catch (e) {
      toast(e.message);
      if (e.status === 401) reloadCurrent();
    } finally {
      state.busy = false;
    }
  }

  /** A fresh day payload replaces the 오늘 QT and 권별 QT copies of that day, whichever are loaded. */
  function storeDay(data) {
    if (data.date === state.selected) state.day = data;
    if (state.plan.item[data.date]) state.plan.item[data.date] = data;
    state.plan.checked = { ...state.plan.checked, [data.date]: data.checked };
  }

  function saveNote(payload, onSuccess) {
    return withBusy(async () => {
      const data = await api('note_save', { body: payload });
      onSuccess();
      invalidateMe();
      storeDay(data);
      if (data.plan_done_at) state.plan.done = { ...state.plan.done, [data.date]: data.plan_done_at };
      rerenderView();
      refreshMonth();
      if (!announceAwards(data.new_awards)) {
        toast(data.newly_plan_done ? '기록했어요. 권별 QT 완료로 체크되었어요.'
          : data.newly_checked ? '기록했어요. QT 완료로 체크되었어요.' : payload.id ? '수정했어요.' : '기록했어요.');
      }
      if (data.share_cheer) openShareCheer(data.share_cheer);
      if (data.qt_cheer) whenNoDialog(() => openQtCheer(data.qt_cheer));
      celebrateAwards(data.new_awards);
      celebrateBooks(data.date, { counted: data.book_day, plan: data.newly_plan_done });
    });
  }

  function deleteNote(note) {
    if (!confirm('이 기록을 삭제할까요?')) return;
    return withBusy(async () => {
      const data = await api('note_delete', { body: { id: note.id } });
      invalidateMe();
      storeDay(data);
      rerenderView();
      toast('삭제했어요.');
    });
  }

  const SHARE_LABELS = { all: '전체 공유', group: '공동체 공유', none: '개인 (나만 보기)' };

  /** Admin: where one note is shared, on others' shared notes and on my own. */
  function shareSelect(note, own) {
    const groups = own ? myGroups().map((g) => g.name) : note.author_groups || [];
    const now = note.share || 'none';
    return h('select', {
      class: 'share-select',
      'aria-label': own ? '이 글의 공유 범위' : `${note.author}님 글의 공유 범위`,
      onchange: (e) => {
        const to = e.target.value;
        e.target.value = now; // until it is saved
        setNoteShare(note, to, own, groups);
      },
    }, Object.entries(SHARE_LABELS).map(([k, label]) => h('option', {
      value: k, selected: k === now, disabled: k === 'group' && now !== 'group' && !groups.length,
    }, k === 'group' && !groups.length && now !== 'group' ? `${label} (소속 없음)` : label)));
  }

  function setNoteShare(note, to, own, groups) {
    if (!own) {
      const mine = myGroups().some((g) => groups.includes(g.name));
      const effect = {
        all: '공동체에만 보이던 글과 댓글이 로그인하지 않은 사람을 포함해 누구에게나 보여요.',
        group: `${groupNames(groups)} 회원에게만 보여요.${mine ? '' : ' 이 공동체에 속하지 않은 관리자에게는 보이지 않아 다시 바꿀 수 없어요.'}`,
        none: '작성자만 볼 수 있고, 다시 공유하는 것은 작성자만 할 수 있어요.',
      }[to];
      if (!confirm(`${note.author}님의 글을 "${SHARE_LABELS[to]}"로 바꿀까요?\n${effect}`)) return;
    }
    return withBusy(async () => {
      const data = await api('admin_note_share', { body: { id: note.id, share: to } });
      storeDay(data);
      if (own) invalidateMe();
      rerenderView();
      toast(`"${SHARE_LABELS[to]}"로 바꿨어요.`);
      if (data.share_cheer) openShareCheer(data.share_cheer);
    });
  }

  function toggleCheck(checked) {
    const date = state.selected;
    return withBusy(async () => {
      const data = await api('check', { body: { date, checked } });
      invalidateMe();
      if (state.day && state.day.date === data.date) state.day.checked = data.checked;
      state.plan.checked = { ...state.plan.checked, [data.date]: data.checked };
      renderDay();
      refreshMonth();
      if (!announceAwards(data.new_awards)) toast(data.checked ? 'QT 완료로 체크했어요.' : '체크를 해제했어요.');
      if (data.qt_cheer) whenNoDialog(() => openQtCheer(data.qt_cheer));
      celebrateAwards(data.new_awards);
      celebrateBooks(data.date, { counted: data.book_day });
    });
  }

  /** plan: marked on the 권별 QT page, which may be ahead of the date's release. */
  function toggleHighlight(date, line, plan = false) {
    return withBusy(async () => {
      const data = await api('highlight_toggle', { body: plan ? { date, line, plan: 1 } : { date, line } });
      if (state.day && state.day.date === data.date) state.day.highlights = data.highlights;
      if (state.plan.item[data.date]) state.plan.item[data.date].highlights = data.highlights;
      state.me.highlights = null; // invalidate collection
      state.me.stats = null;
      rerenderView();
      toast(data.added ? '하이라이트에 담았어요.' : '하이라이트를 해제했어요.');
    });
  }

  // ---------- charts ----------
  // Single-series column chart: thin columns with rounded data-ends on a shared
  // baseline, recessive grid, hover/focus tooltip, and a table view.
  function niceMax(v) {
    if (v <= 4) return 4;
    const p = 10 ** Math.floor(Math.log10(v));
    // Even multiples keep the midpoint gridline a whole number (counts are integers).
    for (const f of [1, 2, 4, 6, 8, 10]) if (f * p >= v) return f * p;
    return 10 * p;
  }

  function barChart({ title, unit, data, labelEvery = 1, anchorStart = false }) {
    const max = niceMax(Math.max(0, ...data.map((d) => d.value)));
    const ticks = [max, max / 2, 0];
    const tip = h('div', { class: 'chart-tip', role: 'status' });
    const plot = h('div', { class: 'chart-plot' },
      ticks.map((t) => h('div', { class: 'chart-grid', style: `bottom:${(t / max) * 100}%` }, h('span', null, t.toLocaleString()))));
    const cols = h('div', { class: 'chart-cols' });
    const last = data.length - 1;
    const peak = data.reduce((best, d, i) => (d.value > data[best].value ? i : best), 0);
    data.forEach((d, i) => {
      const showTip = () => {
        tip.replaceChildren(h('strong', null, d.full), ` ${withUnit(d.value, unit)}`);
        tip.style.left = `${((i + 0.5) / data.length) * 100}%`;
        tip.classList.add('show');
      };
      const col = h('div', {
        class: 'chart-col',
        tabindex: '0',
        'aria-label': `${d.full} ${withUnit(d.value, unit)}`,
        onmouseenter: showTip,
        onfocus: showTip,
        onmouseleave: () => tip.classList.remove('show'),
        onblur: () => tip.classList.remove('show'),
      },
      // Direct label only on the latest and peak values.
      (i === last || i === peak) && d.value > 0 ? h('span', { class: 'chart-val', style: `bottom:calc(${(d.value / max) * 100}% + 4px)` }, d.value) : null,
      h('div', { class: `chart-bar${d.value === 0 ? ' zero' : ''}`, style: `height:${(d.value / max) * 100}%` }));
      cols.append(col);
    });
    plot.append(cols, tip);
    const axis = h('div', { class: 'chart-axis', 'aria-hidden': 'true' },
      // Anchor ticks on the latest point so the last label never collides.
      data.map((d, i) => h('span', null, ((anchorStart ? i : last - i) % labelEvery === 0) ? d.label : '')));
    const table = h('details', { class: 'chart-table' },
      h('summary', null, tx('표로 보기')),
      h('div', { class: 'table-scroll' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, '기간'), h('th', null, title))),
        h('tbody', null, data.map((d) => h('tr', null, h('td', null, d.full), h('td', null, withUnit(d.value, unit))))))));
    return h('figure', { class: 'chart' },
      h('figcaption', { class: 'chart-title' }, title),
      plot, axis, table);
  }

  function statTiles(items) {
    return h('div', { class: 'tiles' }, items.map(([label, value, sub]) => h('div', { class: 'tile' },
      h('span', { class: 'tile-label' }, label),
      h('strong', { class: 'tile-value' }, typeof value === 'number' ? value.toLocaleString() : value),
      sub ? h('span', { class: 'tile-sub' }, sub) : null)));
  }

  /**
   * 내 기록 > 통계, and 회원 상세 (admin, with the member's id): the days a QT was actually done
   * (오늘 QT or 권별 QT), and what was completed on the chosen day.
   */
  function doneCalendar(uid = 0) {
    const card = h('section', { class: 'card done-cal' });
    const thisMonth = state.today.slice(0, 7);
    let ym = thisMonth;
    let days = null;
    let picked = '';
    let error = '';
    let seq = 0;
    const load = async (to) => {
      const n = ++seq;
      ym = to; days = null; picked = ''; error = '';
      draw();
      try {
        const data = await (uid ? api('admin_done_log', { params: { ym, id: uid } }) : api('my_done_log', { params: { ym } }));
        if (n !== seq) return;
        days = data.days;
        picked = Object.keys(days).sort().pop() || '';
      } catch (e) {
        if (n !== seq) return;
        error = e.message;
      }
      draw();
    };
    const item = (r) => h('li', null,
      h('strong', null, r.reference || `${formatDateShort(r.date)} 본문`),
      h('span', { class: 'badge' }, r.source === 'plan' ? tx('권별 QT') : tx('오늘 QT')));
    const draw = () => {
      const [y, m] = parts(ym);
      const first = weekday(`${ym}-01`);
      const grid = h('div', { class: 'cal-grid' },
        WEEKDAYS.map((w, i) => h('div', { class: `cal-wd${i === 0 ? ' sun' : ''}${i === 6 ? ' sat' : ''}`, 'aria-hidden': 'true' }, w)));
      for (let i = 0; i < first; i++) grid.append(h('div', { class: 'cal-cell empty', 'aria-hidden': 'true' }));
      for (let d = 1; d <= daysInMonth(ym); d++) {
        const date = ymd(y, m, d);
        const wd = (first + d - 1) % 7;
        const done = days?.[date];
        grid.append(h('button', {
          class: ['cal-cell', wd === 0 && 'sun', wd === 6 && 'sat', date === state.today && 'today', date > state.today && 'future',
            done && 'checked', done && date === picked && 'selected'].filter(Boolean).join(' '),
          type: 'button',
          disabled: !done,
          'aria-label': `${formatDay(date)}${done ? `, ${tx('QT 완료')} ${done.length}` : ''}`,
          'aria-pressed': done ? String(date === picked) : null,
          onclick: done ? () => { picked = date; draw(); card.querySelector('.cal-cell.selected')?.focus(); } : null,
        }, h('span', { class: 'cal-num' }, d), done ? h('span', { class: 'cal-check' }, icon('check')) : null));
      }
      const count = days ? Object.keys(days).length : 0;
      card.replaceChildren(
        h('div', { class: 'card-head' },
          h('h2', { class: 'card-title' }, tx('QT를 완료한 날')),
          days ? h('span', { class: 'count-pill' }, dayCount(count)) : null),
        h('p', { class: 'muted small' }, '오늘 QT와 권별 QT 중 어느 본문이든, 실제로 완료한 날에 표시돼요.'),
        h('div', { class: 'cal-head' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('이전 달'), onclick: () => load(addMonths(ym, -1)) }, icon('left')),
          h('h3', { class: 'cal-title', 'aria-live': 'polite' }, formatMonth(y, m)),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('다음 달'), disabled: ym >= thisMonth, onclick: () => load(addMonths(ym, 1)) }, icon('right'))),
        grid,
        error ? h('p', { class: 'form-error' }, error)
          : picked ? h('div', { class: 'done-day', 'aria-live': 'polite' },
            h('h3', null, formatFullDay(picked)), h('ul', { class: 'recent-done' }, days[picked].map(item)))
            : h('p', { class: 'muted small done-day' }, days ? '이 달에 완료한 QT가 없어요.' : '불러오는 중…'));
    };
    load(ym);
    return card;
  }

  /** The time frame of both activity charts, kept while the page is open. */
  let chartFrame = 'daily';
  const CHART_FRAMES = [['daily', tx('일별'), '최근 30일'], ['weekly', tx('주별'), '최근 20주 (일요일부터 토요일까지)'], ['monthly', tx('월별'), '최근 12개월']];

  /** QT 완료 and 묵상·감사 side by side, always over the same frame: 30 days, 20 weeks or 12 months. */
  function activityCharts(s) {
    const box = h('section', { class: 'activity-charts' });
    const shortDay = (date) => { const [, m, d] = parts(date); return LANG === 'de' ? `${d}.${m}.` : `${m}/${d}`; };
    const point = {
      daily: (r) => ({ label: shortDay(r.date), full: formatDay(r.date) }),
      weekly: (r) => ({ label: shortDay(r.from), full: `${formatDay(r.from)} ~ ${formatDay(addDays(r.from, 6))}` }),
      monthly: (r) => { const [y, m] = parts(r.ym); return { label: DICT ? DICT.monthsShort[m - 1] : `${m}월`, full: formatMonth(y, m) }; },
    };
    const draw = () => {
      const [, frame, range] = CHART_FRAMES.find(([k]) => k === chartFrame);
      const titled = (what) => (DICT ? tx(what) : `${frame} ${what}`); // "Täglich Notizen" reads wrong
      const data = (key) => s[chartFrame].map((r) => ({ ...point[chartFrame](r), value: r[key] }));
      const labelEvery = { daily: 7, weekly: 4, monthly: 1 }[chartFrame];
      // A single day is either done or not, so by day the bars show how many passages were completed.
      const done = chartFrame === 'daily'
        ? { title: titled('QT 완료'), unit: '편', data: data('qts') }
        : { title: titled('QT 완료일'), unit: '일', data: data('checked') };
      box.replaceChildren(
        h('div', { class: 'chart-frame' },
          h('div', { class: 'seg', role: 'group', 'aria-label': '그래프 기간' }, CHART_FRAMES.map(([k, label]) => h('button', {
            type: 'button', 'aria-pressed': String(chartFrame === k),
            onclick: () => { chartFrame = k; draw(); box.querySelector('[aria-pressed="true"]').focus(); },
          }, label))),
          h('span', { class: 'muted small', 'aria-live': 'polite' }, range)),
        h('div', { class: 'chart-grid-2' },
          h('div', { class: 'card' }, barChart({ ...done, labelEvery })),
          h('div', { class: 'card' }, barChart({ title: titled('묵상·감사 기록'), unit: '개', data: data('notes'), labelEvery }))));
    };
    draw();
    return box;
  }

  // ---------- 성경 지식 (Bible knowledge) ----------
  // One article per book. Members who are signed in can read; admins write.
  // [이름, 약어] in canonical order: index + 1 is the book number the server stores.
  const BOOKS = [
    ['창세기', '창'], ['출애굽기', '출'], ['레위기', '레'], ['민수기', '민'], ['신명기', '신'],
    ['여호수아', '수'], ['사사기', '삿'], ['룻기', '룻'], ['사무엘상', '삼상'], ['사무엘하', '삼하'],
    ['열왕기상', '왕상'], ['열왕기하', '왕하'], ['역대상', '대상'], ['역대하', '대하'], ['에스라', '스'],
    ['느헤미야', '느'], ['에스더', '에'], ['욥기', '욥'], ['시편', '시'], ['잠언', '잠'],
    ['전도서', '전'], ['아가', '아'], ['이사야', '사'], ['예레미야', '렘'], ['예레미야애가', '애'],
    ['에스겔', '겔'], ['다니엘', '단'], ['호세아', '호'], ['요엘', '욜'], ['아모스', '암'],
    ['오바댜', '옵'], ['요나', '욘'], ['미가', '미'], ['나훔', '나'], ['하박국', '합'],
    ['스바냐', '습'], ['학개', '학'], ['스가랴', '슥'], ['말라기', '말'],
    ['마태복음', '마'], ['마가복음', '막'], ['누가복음', '눅'], ['요한복음', '요'], ['사도행전', '행'],
    ['로마서', '롬'], ['고린도전서', '고전'], ['고린도후서', '고후'], ['갈라디아서', '갈'], ['에베소서', '엡'],
    ['빌립보서', '빌'], ['골로새서', '골'], ['데살로니가전서', '살전'], ['데살로니가후서', '살후'], ['디모데전서', '딤전'],
    ['디모데후서', '딤후'], ['디도서', '딛'], ['빌레몬서', '몬'], ['히브리서', '히'], ['야고보서', '약'],
    ['베드로전서', '벧전'], ['베드로후서', '벧후'], ['요한일서', '요일'], ['요한이서', '요이'], ['요한삼서', '요삼'],
    ['유다서', '유'], ['요한계시록', '계'],
  ];
  const TESTAMENTS = [
    { label: tx('구약'), groups: [[tx('모세오경'), 1, 5], [tx('역사서'), 6, 17], [tx('시가서'), 18, 22], [tx('대선지서'), 23, 27], [tx('소선지서'), 28, 39]] },
    { label: tx('신약'), groups: [[tx('복음서'), 40, 43], [tx('역사서'), 44, 44], [tx('바울서신'), 45, 57], [tx('일반서신'), 58, 65], [tx('예언서'), 66, 66]] },
  ];
  const KB_DRAFT_PREFIX = 'bibleqt:kb-draft:';
  const KB_FIELDS = ['title', 'content'];

  const bookName = (n) => BOOKS[n - 1][0]; // Korean, as in the passages' references
  /** A book's name and short name in the chosen language, for headings, lists and badges. */
  const bookLabel = (n) => (DICT ? DICT.books[n - 1][0] : BOOKS[n - 1][0]);
  const bookAbbr = (n) => (DICT ? DICT.books[n - 1][1] : BOOKS[n - 1][1]);
  /** What finds a book in the search box: its Korean and its shown names, without spaces. */
  const bookSearch = (n) => [...BOOKS[n - 1], bookLabel(n), bookAbbr(n)].map((w) => w.replace(/\s+/g, '').toLowerCase()).join(' ');
  function bookPlace(n) {
    for (const t of TESTAMENTS) {
      for (const [label, from, to] of t.groups) if (n >= from && n <= to) return `${t.label} · ${label}`;
    }
    return '';
  }

  /** "시편 23:1-6", "시 23", "요한복음3:16" → book number (0 if none). The longest name wins. */
  function bookFromReference(ref) {
    const s = String(ref || '').trim();
    let best = 0;
    let len = 0;
    BOOKS.forEach(([name, abbr], i) => {
      for (const [cand, needVerse] of [[name, false], [abbr, true]]) {
        if (cand.length <= len || !s.startsWith(cand)) continue;
        const rest = s.slice(cand.length);
        if (needVerse ? /^\s*\d/.test(rest) : !/^[가-힣]/.test(rest)) { best = i + 1; len = cand.length; }
      }
    });
    return best;
  }

  async function loadKbList() {
    state.kb.listTried = true;
    const data = await api('knowledge_list');
    state.kb.list = new Map(data.books.map((b) => [b.book, b]));
    state.kb.recentBooks = new Set((data.recent_refs || []).flatMap((ref) => parseReference(ref).map((r) => r.book)));
  }

  // Each post this member hasn't opened shows NEW in 성경 지식 (on its book and in the post list).
  // The 성경 지식 tab and the chip on a reading only say NEW for a book being read lately (오늘 QT,
  // or this member's 권별 QT: finished there in the last days, or opened since the app started)
  // that has such a post from the last 3 days, so old unread posts don't keep them lit.
  const kbIsNew = (n) => !!state.kb.list?.get(n)?.fresh && (state.kb.recentBooks.has(n) || state.kb.planBooks.has(n));
  const kbUnread = (n) => state.kb.list?.get(n)?.unread || 0;
  const kbNewBooks = () => (state.user && state.kb.list ? [...state.kb.list.keys()].filter(kbIsNew) : []);
  const newMark = (cls) => h('span', { class: `new-mark ${cls}`, 'aria-label': '새 글' }, 'NEW');

  /** Refetch the list so the tab's NEW mark is current (sign-in, start-up, a new day). */
  async function refreshKbNew() {
    if (!state.user) return;
    const before = state.kb.list ? kbNewBooks().join() : null;
    try { await loadKbList(); } catch { return; }
    if (kbNewBooks().join() === before) return; // nothing to redraw (don't disturb a note being typed)
    renderAccount();
    if (['day', 'plan', 'bible'].includes(state.view)) rerenderView();
  }

  /** "📖 시편 성경 지식" under the QT reference (오늘 QT and 권별 QT), when book n has an article. */
  function kbChip(n) {
    if (!state.user || !n) return null;
    if (!state.kb.list) {
      if (!state.kb.listTried) loadKbList().then(() => { renderAccount(); if (['day', 'plan'].includes(state.view)) rerenderView(); }, () => {});
      return null;
    }
    if (!state.kb.list.has(n)) return null;
    return h('a', { class: 'kb-chip', href: `#bible/${n}` }, icon('book'), `${bookName(n)} 성경 지식`, kbIsNew(n) ? newMark('chip-new') : null);
  }

  /** Cache key for one screen: a book's newest post ("19") or a given post ("19/7"). */
  const kbKey = (book, post) => (post ? `${book}/${post}` : String(book));

  async function openBible(book, post = 0) {
    const moved = state.kb.book !== book || state.kb.post !== post;
    state.kb.book = book;
    state.kb.post = post;
    if (!state.user) {
      requireLoginPage(tx('성경 지식'), '로그인하면 성경 66권의 배경과 핵심 내용을 정리한 성경 지식을 볼 수 있어요.');
      return;
    }
    if (!book) state.kb.query = '';
    if (moved && state.view === 'bible') window.scrollTo(0, 0);
    renderBible();
    const key = kbKey(book, post);
    try {
      // Always refetch (cached data shows meanwhile) so edits by other admins appear.
      const [, one] = await Promise.all([
        loadKbList(),
        book ? api('knowledge_book', { params: post ? { book, post } : { book } }) : null,
      ]);
      if (book) {
        state.kb.items[key] = one;
        // The server marked the post read; the list may have been fetched just before that.
        const entry = state.kb.list?.get(book);
        if (entry && one.book && (entry.unread !== one.book.unread || entry.fresh !== one.book.fresh)) {
          Object.assign(entry, one.book);
          renderAccount();
        }
      }
      state.kb.error = '';
    } catch (e) {
      state.kb.error = e.message;
      if (book) delete state.kb.items[key];
    }
    if (state.view === 'bible' && kbKey(state.kb.book, state.kb.post) === key && state.user) renderBible();
  }

  function renderBible() {
    if (state.view !== 'bible' || !state.user) return;
    const { book, post, error } = state.kb;
    const ready = book ? kbKey(book, post) in state.kb.items : !!state.kb.list;
    if (error && !ready) {
      pageShell(book ? bookLabel(book) : tx('성경 지식'), null,
        book ? h('div', { class: 'kb-nav' }, h('a', { class: 'kb-back', href: post ? `#bible/${book}` : '#bible' }, icon('left'), post ? tx('최신 글') : tx('66권 목록'))) : null,
        h('section', { class: 'card empty-state' }, h('p', null, error),
          h('button', { class: 'btn', type: 'button', onclick: () => openBible(book, post) }, tx('다시 시도'))));
      return;
    }
    if (book) renderBibleBook(book, post); else renderBibleIndex();
  }

  function renderBibleIndex() {
    const list = state.kb.list;
    const admin = !!state.user.is_admin;
    if (!list) { pageShell(tx('성경 지식'), '성경 66권의 배경과 핵심 내용', loadingCard()); return; }

    const tiles = [];
    const tile = (n) => {
      const k = list.get(n);
      const sub = k ? k.latest_title : (admin ? '작성하기' : tx('준비 중'));
      const kids = [
        h('span', { class: 'kb-book-name' }, bookLabel(n), k?.count > 1 ? h('span', { class: 'kb-book-count', 'aria-label': `글 ${k.count}개` }, String(k.count)) : null,
          kbUnread(n) ? newMark('tile-new') : null),
        h('span', { class: 'kb-book-sub' }, sub)];
      const el = k || admin
        ? h('a', { class: `kb-book${k ? ' ready' : ' empty'}`, href: `#bible/${n}`, title: k ? `최신 글: ${k.latest_title}` : null }, kids)
        : h('div', { class: 'kb-book empty', 'aria-disabled': 'true' }, kids);
      el.dataset.search = bookSearch(n);
      tiles.push(el);
      return el;
    };
    const sections = TESTAMENTS.map((t) => {
      const first = t.groups[0][1];
      const last = t.groups[t.groups.length - 1][2];
      const done = [...list.keys()].filter((n) => n >= first && n <= last).length;
      return h('section', { class: 'card kb-testament' },
        h('div', { class: 'kb-testament-head' },
          h('h2', null, `${t.label}${DICT ? ' ·' : ''} ${last - first + 1}${koOnly('권')}`),
          h('span', { class: 'muted small' }, `${done}권 준비됨`)),
        t.groups.map(([label, from, to]) => h('div', { class: 'kb-group' },
          h('h3', null, label),
          h('div', { class: 'kb-grid' }, Array.from({ length: to - from + 1 }, (_, i) => tile(from + i))))));
    });

    const noMatch = h('p', { class: 'muted empty-pad', hidden: true }, '찾는 책이 없어요.');
    const filter = (q) => {
      const term = q.replace(/\s+/g, '').toLowerCase();
      let shown = 0;
      for (const el of tiles) {
        const hit = !term || el.dataset.search.split(' ').some((w) => w.includes(term));
        el.hidden = !hit;
        if (hit) shown++;
      }
      for (const g of document.querySelectorAll('#page .kb-group')) g.hidden = ![...g.querySelectorAll('.kb-book')].some((b) => !b.hidden);
      for (const s of document.querySelectorAll('#page .kb-testament')) s.hidden = ![...s.querySelectorAll('.kb-group')].some((g) => !g.hidden);
      noMatch.hidden = shown > 0;
    };
    const search = h('input', {
      type: 'search', class: 'kb-search', value: state.kb.query, 'aria-label': tx('성경 책 찾기'),
      placeholder: '책 이름으로 찾기 (예: 시편, 롬)', enterkeyhint: 'search',
      oninput: (e) => { state.kb.query = e.target.value; filter(e.target.value); },
    });
    const count = list.size;
    const postCount = [...list.values()].reduce((sum, b) => sum + b.count, 0);
    const subtitle = admin ? `성경 66권 중 ${count}권 · 글 ${postCount}개 · 책을 눌러 새 글을 쓰거나 고칠 수 있어요`
      : (count ? `성경 66권의 배경과 핵심 내용 · ${count}권 · 글 ${postCount}개` : '성경 66권의 배경과 핵심 내용');
    pageShell(tx('성경 지식'), subtitle, search, ...sections, noMatch);
    if (state.kb.query) filter(state.kb.query);
  }

  function renderBibleBook(n, postId) {
    const name = bookName(n);
    const admin = !!state.user.is_admin;
    const data = state.kb.items[kbKey(n, postId)];
    // Previous / next book that can be opened (members: only books with posts).
    const list = state.kb.list;
    const openable = (i) => admin || !!list?.has(i);
    let prev = n - 1; while (prev >= 1 && !openable(prev)) prev--;
    let next = n + 1; while (next <= 66 && !openable(next)) next++;
    const nav = h('div', { class: 'kb-nav' },
      h('a', { class: 'kb-back', href: '#bible' }, icon('left'), tx('66권 목록')),
      h('span', { class: 'spacer' }),
      prev >= 1 ? h('a', { class: 'kb-step', href: `#bible/${prev}`, 'aria-label': `이전 책: ${bookName(prev)}` }, icon('left'), bookLabel(prev)) : null,
      next <= 66 ? h('a', { class: 'kb-step', href: `#bible/${next}`, 'aria-label': `다음 책: ${bookName(next)}` }, bookLabel(next), icon('right')) : null);

    const bar = admin && data ? h('div', { class: 'admin-bar' },
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => openKbEditor(n, null) }, '새 글 쓰기')) : null;
    const subtitle = data?.posts.length ? `${bookPlace(n)}${DICT ? '' : ` · 글 ${data.posts.length}개`}` : bookPlace(n);

    if (!data) { pageShell(bookLabel(n), bookPlace(n), nav, loadingCard()); return; }
    const { posts, post } = data;
    if (!post) {
      pageShell(bookLabel(n), subtitle, nav, bar, h('section', { class: 'card empty-state' },
        h('p', null, `${name}의 성경 지식은 아직 준비 중이에요.`),
        admin ? h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openKbEditor(n, null) }, '첫 글 쓰기') : null));
      return;
    }
    const latest = posts[0]?.id === post.id;
    pageShell(bookLabel(n), subtitle, nav, bar, kbArticle(n, post, latest, admin), kbPostList(n, posts, post.id, latest));
  }

  function kbArticle(n, post, latest, admin) {
    const nodes = renderMarkdown(post.content);
    const heads = nodes.filter((el) => el.matches?.('h3.md-h1, h4.md-h2'));
    // Table of contents: "# 큰 제목" numbered, "## 소제목" nested under the one before it.
    const jump = (hd) => h('button', { type: 'button', onclick: () => hd.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, hd.textContent);
    const tocItems = [];
    for (const hd of heads) {
      const last = tocItems[tocItems.length - 1];
      if (hd.tagName === 'H4' && last) last.subs.push(hd); else tocItems.push({ hd, subs: [] });
    }
    const toc = heads.length >= 3 ? h('nav', { class: 'kb-toc', 'aria-label': '목차' },
      h('div', { class: 'kb-toc-title' }, '목차'),
      h('ol', null, tocItems.map(({ hd, subs }) => h('li', null, jump(hd),
        subs.length ? h('ul', null, subs.map((sub) => h('li', null, jump(sub)))) : null)))) : null;
    const edited = post.updated_at.slice(0, 10) !== post.created_at.slice(0, 10);
    return h('article', { class: 'card kb-article', 'aria-labelledby': `kb-post-${post.id}` },
      h('div', { class: 'kb-post-head' },
        h('div', { class: 'card-label' }, latest ? tx('최신 글') : tx('이전 글')),
        admin ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openKbEditor(n, post) }, '편집') : null),
      h('h2', { class: 'kb-post-title', id: `kb-post-${post.id}` }, post.title),
      h('p', { class: 'muted small kb-post-date' },
        formatLongDate(post.created_at), edited ? ` · ${formatDateShort(post.updated_at)} 수정` : null),
      toc,
      h('div', { class: 'kb-content commentary md' }, nodes),
      h('div', { class: 'note-foot kb-foot' }, likeButton(post, KB_LIKES)));
  }

  /** Date + title rows. Under the newest post: the earlier ones; under an older post: all, current marked. */
  function kbPostList(n, posts, currentId, latest) {
    const rows = latest ? posts.slice(1) : posts;
    if (!rows.length) return null;
    return h('section', { class: 'card kb-list', 'aria-label': latest ? tx('이전 글') : tx('전체 글') },
      h('div', { class: 'card-label' }, latest ? `이전 글 ${rows.length}개` : `전체 글 ${rows.length}개`),
      h('ul', null, rows.map((p, i) => {
        const current = p.id === currentId;
        const newest = p.id === posts[0].id;
        return h('li', null, h('a', {
          class: `kb-row${current ? ' current' : ''}`,
          href: newest ? `#bible/${n}` : `#bible/${n}/${p.id}`,
          'aria-current': current ? 'page' : null,
        },
        h('span', { class: 'kb-row-date' }, formatDateShort(p.created_at)),
        h('span', { class: 'kb-row-title' }, p.title, p.unread ? newMark('row-new') : null),
        newest && !latest ? h('span', { class: 'badge' }, '최신') : null,
        current ? h('span', { class: 'kb-row-now' }, '보는 중') : null));
      })));
  }

  /** "YYYY-MM-DD HH:MM:SS" → "2026년 12월 10일" */
  function formatLongDate(stamp) {
    const [y, m, d] = parts(stamp.slice(0, 10));
    return DICT ? DICT.date(d, m, y) : `${y}년 ${m}월 ${d}일`;
  }

  function openKbEditor(n, post) {
    const dlg = $('#kb-dialog');
    const name = bookName(n);
    const key = KB_DRAFT_PREFIX + (post ? `post:${post.id}` : `new:${n}`);
    const err = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', { class: 'form' },
      field('제목', h('input', {
        type: 'text', name: 'title', maxlength: 120, value: post?.title || '', required: true,
        placeholder: '예: 창세기의 저자와 기록 배경',
      })),
      commentaryField(post?.content || '', {
        name: 'content', id: 'f-kb-content', label: '내용', tall: 'tall kb-tall',
        hint: `${COMMENTARY_HINT} 큰 제목·소제목이 3개 이상이면 목차가 자동으로 만들어져요.`,
      }),
      err);

    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, post ? '저장' : '올리기');
    const cancelBtn = h('button', { class: 'btn', type: 'button' }, '취소');
    form.append(h('div', { class: 'form-actions' },
      post ? h('button', {
        class: 'btn btn-danger', type: 'button',
        onclick: () => { if (confirm(`"${post.title}" 글을 삭제할까요?`)) submit('knowledge_delete', { id: post.id }); },
      }, '삭제') : null,
      h('span', { class: 'spacer' }),
      cancelBtn,
      save));

    async function submit(route, body) {
      err.textContent = '';
      save.disabled = true;
      try {
        await api(route, { body });
        clearDraft(key);
        dlg.close();
        // Drop this book's cached screens; a new post or a deletion lands on the newest post.
        for (const k of Object.keys(state.kb.items)) if (k === String(n) || k.startsWith(`${n}/`)) delete state.kb.items[k];
        toast(route === 'knowledge_delete' ? '삭제했어요.' : (post ? '저장했어요.' : '글을 올렸어요.'));
        const stay = route === 'knowledge_save' && post;
        const target = stay ? location.hash.slice(1) : `bible/${n}`;
        if (location.hash.slice(1) === target) openBible(state.kb.book, state.kb.post);
        else location.hash = target;
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        save.disabled = false;
      }
    }
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submit('knowledge_save', { book: n, id: post?.id ?? null, ...collectKbForm(form) });
    });

    // Unsaved typing is kept in this browser (per post, or per book for a new post), like the QT editor.
    const original = { title: post?.title || '', content: post?.content || '' };
    const same = (a, b) => KB_FIELDS.every((f) => (a?.[f] ?? '').trim() === (b?.[f] ?? '').trim());
    const fill = (values) => {
      for (const f of KB_FIELDS) form.elements[f].value = values[f] ?? '';
      form.dispatchEvent(new Event('md-refresh'));
    };
    const notice = h('div', { class: 'draft-notice', role: 'status', hidden: true });
    const draft = readDraft(key);
    if (draft && !same(draft.values, original)) {
      fill(draft.values);
      const changedSince = draft.base && !same(draft.base, original);
      notice.append(
        h('span', null, h('strong', null, '저장하지 않은 작성 내용을 불러왔어요.'),
          ` (${formatStamp(stampOf(draft.at))})`,
          changedSince ? h('span', { class: 'draft-warn' }, ' 그 사이 저장된 내용이 바뀌었으니 확인 후 저장해 주세요.') : null),
        h('button', {
          class: 'btn btn-sm', type: 'button',
          onclick: () => {
            if (!confirm(post ? '불러온 작성 내용을 지우고 저장된 내용으로 되돌릴까요?' : '불러온 작성 내용을 지울까요?')) return;
            fill(original);
            clearDraft(key);
            notice.hidden = true;
          },
        }, post ? '저장된 내용으로 되돌리기' : '지우고 새로 쓰기'));
      notice.hidden = false;
    }
    form.addEventListener('input', () => {
      const values = collectKbForm(form);
      if (same(values, original)) clearDraft(key);
      else writeDraft(key, { values, base: original, at: Date.now() });
    });
    cancelBtn.onclick = () => {
      if (readDraft(key) && !confirm('작성 중인 내용을 버리고 닫을까요?')) return;
      clearDraft(key);
      dlg.close();
    };
    dlg.onclose = () => {
      if (readDraft(key)) toast('작성 중인 내용은 임시 저장했어요. 다시 열면 이어서 쓸 수 있어요.');
      dlg.onclose = null;
    };

    dlg.setAttribute('data-sticky', '');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, post ? `${name} · 글 편집` : `${name} · 새 글`), closeButton(dlg)),
      notice, form));
    dlg.showModal();
  }

  const collectKbForm = (form) => Object.fromEntries(KB_FIELDS.map((f) => [f, form.elements[f].value]));

  // ---------- 이용 안내 (board) + 문의 ----------
  // Anyone can read; admins write. NEW: a post from the last GUIDE_NEW_DAYS days not yet
  // opened in this browser (visitors who aren't signed in read it too, so it's kept here).
  const GUIDE_NEW_DAYS = 7;
  const GUIDE_READ_KEY = 'bqt_guide_read';
  const GUIDE_DRAFT_PREFIX = 'bibleqt:guide-draft:';
  const GUIDE_FIELDS = ['title', 'content'];
  const CONTACT_EMAIL = 'noah@bibleqt.org';

  function guideRead() {
    try { return new Set(JSON.parse(localStorage.getItem(GUIDE_READ_KEY) || '[]')); } catch { return new Set(); }
  }
  function markGuideRead(id) {
    const read = guideRead();
    if (read.has(id)) return;
    read.add(id);
    try { localStorage.setItem(GUIDE_READ_KEY, JSON.stringify([...read].slice(-300))); } catch { /* private mode */ }
    renderAccount();
  }
  /** A post counts as new for GUIDE_NEW_DAYS days (by the viewer's clock, from its KST stamp). */
  const guideFresh = (p) => Date.now() - Date.parse(`${p.created_at.replace(' ', 'T')}+09:00`) < GUIDE_NEW_DAYS * 86400000;
  function guideIsNew(p, read = guideRead()) { return guideFresh(p) && !read.has(p.id); }
  function guideNewCount() {
    if (!state.guide.list) return 0;
    const read = guideRead();
    return state.guide.list.filter((p) => guideIsNew(p, read)).length;
  }

  async function loadGuideList() {
    const data = await api('guide_list');
    state.guide.list = data.posts;
  }
  /** Start-up and return visits: the tab's NEW mark. */
  async function refreshGuideNew() {
    try { await loadGuideList(); } catch { return; }
    renderAccount();
    if (state.view === 'guide') renderGuide();
  }

  async function openGuide(id = 0) {
    const moved = state.guide.id !== id;
    state.guide.id = id;
    if (moved && state.view === 'guide') window.scrollTo(0, 0);
    renderGuide();
    try {
      const [, one] = await Promise.all([loadGuideList(), id ? api('guide_post', { params: { id } }) : null]);
      if (id) {
        state.guide.posts[id] = one.post;
        markGuideRead(id);
      }
      state.guide.error = '';
    } catch (e) {
      state.guide.error = e.message;
      if (id) delete state.guide.posts[id];
    }
    renderAccount();
    if (state.view === 'guide' && state.guide.id === id) renderGuide();
  }

  function renderGuide() {
    if (state.view !== 'guide') return;
    const { id, list, error } = state.guide;
    const admin = !!state.user?.is_admin;
    const back = h('div', { class: 'kb-nav' }, h('a', { class: 'kb-back', href: '#guide' }, icon('left'), '목록'));
    if (id) {
      const post = state.guide.posts[id];
      if (!post) {
        pageShell(tx('이용 안내'), null, back, error
          ? h('section', { class: 'card empty-state' }, h('p', null, error),
            h('button', { class: 'btn', type: 'button', onclick: () => openGuide(id) }, tx('다시 시도')))
          : loadingCard(), contactCard());
        return;
      }
      const edited = post.updated_at.slice(0, 10) !== post.created_at.slice(0, 10);
      pageShell(tx('이용 안내'), null, back,
        h('article', { class: 'card kb-article guide-article', 'aria-labelledby': `guide-post-${post.id}` },
          h('div', { class: 'kb-post-head' },
            h('div', { class: 'card-label' }, post.pinned ? '고정 글' : '안내'),
            admin ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openGuideEditor(post) }, '편집') : null),
          h('h2', { class: 'kb-post-title', id: `guide-post-${post.id}` }, post.title),
          h('p', { class: 'muted small kb-post-date' }, formatLongDate(post.created_at), edited ? ` · ${formatDateShort(post.updated_at)} 수정` : null),
          h('div', { class: 'kb-content commentary md' }, renderMarkdown(post.content))),
        guideListCard(list, id),
        contactCard());
      return;
    }
    const bar = admin ? h('div', { class: 'admin-bar' },
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => openGuideEditor(null) }, '새 글 쓰기')) : null;
    let body;
    if (list) body = guideListCard(list, 0);
    else if (error) {
      body = h('section', { class: 'card empty-state' }, h('p', null, error),
        h('button', { class: 'btn', type: 'button', onclick: () => openGuide(0) }, tx('다시 시도')));
    } else body = loadingCard();
    pageShell(tx('이용 안내'), 'BibleQT 사용법과 소식', bar, body, contactCard());
  }

  /** The board: pinned first, then newest. Under a post, the others with the open one marked. */
  function guideListCard(list, currentId) {
    if (!list) return null;
    const read = guideRead();
    if (!list.length) {
      return h('section', { class: 'card empty-state' }, h('p', null, '아직 올라온 안내가 없어요.'));
    }
    return h('section', { class: 'card kb-list guide-list', 'aria-label': '이용 안내 글 목록' },
      currentId ? h('div', { class: 'card-label' }, `전체 글 ${list.length}개`) : null,
      h('ul', null, list.map((p) => {
        const current = p.id === currentId;
        return h('li', null, h('a', {
          class: `kb-row${current ? ' current' : ''}`,
          href: `#guide/${p.id}`,
          'aria-current': current ? 'page' : null,
        },
        p.pinned ? h('span', { class: 'guide-pin' }, '고정') : null,
        h('span', { class: 'kb-row-title' }, p.title),
        guideIsNew(p, read) ? newMark('row-new') : null,
        h('span', { class: 'kb-row-date' }, formatDateShort(p.created_at))));
      })));
  }

  function openGuideEditor(post) {
    const dlg = $('#guide-dialog');
    const key = GUIDE_DRAFT_PREFIX + (post ? `post:${post.id}` : 'new');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const pin = h('input', { type: 'checkbox', name: 'pinned', checked: !!post?.pinned });
    const form = h('form', { class: 'form' },
      field('제목', h('input', { type: 'text', name: 'title', maxlength: 120, value: post?.title || '', required: true, placeholder: '예: 처음 오신 분을 위한 BibleQT 사용법' })),
      commentaryField(post?.content || '', { name: 'content', id: 'f-guide-content', label: '내용', tall: 'tall kb-tall', hint: COMMENTARY_HINT }),
      h('label', { class: 'check-row' }, pin, ' 목록 맨 위에 고정'),
      err);
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, post ? '저장' : '올리기');
    const cancelBtn = h('button', { class: 'btn', type: 'button' }, '취소');
    form.append(h('div', { class: 'form-actions' },
      post ? h('button', {
        class: 'btn btn-danger', type: 'button',
        onclick: () => { if (confirm(`"${post.title}" 글을 삭제할까요?`)) submit('guide_delete', { id: post.id }); },
      }, '삭제') : null,
      h('span', { class: 'spacer' }), cancelBtn, save));
    const collect = () => ({ ...Object.fromEntries(GUIDE_FIELDS.map((f) => [f, form.elements[f].value])), pinned: pin.checked });

    async function submit(route, body) {
      err.textContent = '';
      save.disabled = true;
      try {
        const data = await api(route, { body });
        clearDraft(key);
        dlg.close();
        toast(route === 'guide_delete' ? '삭제했어요.' : (post ? '저장했어요.' : '글을 올렸어요.'));
        if (route === 'guide_delete') { delete state.guide.posts[post.id]; location.hash = 'guide'; return; }
        state.guide.posts[data.post.id] = data.post;
        if (location.hash.slice(1) === `guide/${data.post.id}`) openGuide(data.post.id);
        else location.hash = `guide/${data.post.id}`;
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        save.disabled = false;
      }
    }
    form.addEventListener('submit', (e) => { e.preventDefault(); submit('guide_save', { id: post?.id ?? null, ...collect() }); });

    // Unsaved typing is kept in this browser, like the other editors.
    const original = { title: post?.title || '', content: post?.content || '' };
    const same = (a, b) => GUIDE_FIELDS.every((f) => (a?.[f] ?? '').trim() === (b?.[f] ?? '').trim());
    const draft = readDraft(key);
    const notice = h('div', { class: 'draft-notice', role: 'status', hidden: true });
    if (draft && !same(draft.values, original)) {
      for (const f of GUIDE_FIELDS) form.elements[f].value = draft.values[f] ?? '';
      form.dispatchEvent(new Event('md-refresh'));
      notice.append(h('span', null, h('strong', null, '저장하지 않은 작성 내용을 불러왔어요.'), ` (${formatStamp(stampOf(draft.at))})`),
        h('button', {
          class: 'btn btn-sm', type: 'button',
          onclick: () => {
            if (!confirm('불러온 작성 내용을 지울까요?')) return;
            for (const f of GUIDE_FIELDS) form.elements[f].value = original[f];
            form.dispatchEvent(new Event('md-refresh'));
            clearDraft(key);
            notice.hidden = true;
          },
        }, post ? '저장된 내용으로 되돌리기' : '지우고 새로 쓰기'));
      notice.hidden = false;
    }
    form.addEventListener('input', () => {
      const values = collect();
      if (same(values, original)) clearDraft(key); else writeDraft(key, { values, base: original, at: Date.now() });
    });
    cancelBtn.onclick = () => {
      if (readDraft(key) && !confirm('작성 중인 내용을 버리고 닫을까요?')) return;
      clearDraft(key);
      dlg.close();
    };
    dlg.onclose = () => {
      if (readDraft(key)) toast('작성 중인 내용은 임시 저장했어요. 다시 열면 이어서 쓸 수 있어요.');
      dlg.onclose = null;
    };
    dlg.setAttribute('data-sticky', '');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, post ? '이용 안내 · 글 편집' : '이용 안내 · 새 글'), closeButton(dlg)),
      notice, form));
    dlg.showModal();
  }

  /** 문의하기: sent to CONTACT_EMAIL from the site; a reply goes back to the email given here. */
  function contactCard() {
    const err = h('p', { class: 'form-error', role: 'alert' });
    const done = h('p', { class: 'contact-done', role: 'status', hidden: true });
    const msg = h('textarea', { name: 'message', id: 'f-contact-message', rows: 5, maxlength: 3000, required: true, placeholder: '궁금한 점이나 불편한 점, 제안을 자유롭게 적어 주세요.' });
    const send = h('button', { class: 'btn btn-primary', type: 'submit' }, tx('문의 보내기'));
    const form = h('form', { class: 'form contact-form' },
      h('div', { class: 'contact-row' },
        field('이름 (선택)', h('input', { type: 'text', name: 'name', id: 'f-contact-name', maxlength: 30, value: state.user?.name || '', autocomplete: 'name' })),
        field('답장 받을 이메일', h('input', { type: 'email', name: 'email', id: 'f-contact-email', maxlength: 254, required: true, value: state.user?.email || '', autocomplete: 'email' }))),
      field('제목 (선택)', h('input', { type: 'text', name: 'subject', id: 'f-contact-subject', maxlength: 100 })),
      field('문의 내용', msg),
      // Hidden from people (and screen readers); bots that fill every field get skipped.
      h('div', { class: 'hp-field', 'aria-hidden': 'true' },
        h('label', null, '웹사이트', h('input', { type: 'text', name: 'website', tabindex: '-1', autocomplete: 'off' }))),
      err,
      h('div', { class: 'form-actions' },
        h('a', { class: 'muted small', href: `mailto:${CONTACT_EMAIL}?subject=${encodeURIComponent('[BibleQT 문의] ')}` }, `메일 앱으로 직접 보내기: ${CONTACT_EMAIL}`),
        h('span', { class: 'spacer' }), send));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      send.disabled = true;
      const f = form.elements;
      try {
        await api('contact', { body: { name: f.name.value, email: f.email.value, subject: f.subject.value, message: f.message.value, website: f.website.value } });
        form.hidden = true;
        done.replaceChildren(h('strong', null, '문의를 보냈어요. 감사합니다!'), ` 답장은 ${f.email.value}(으)로 드릴게요.`);
        done.hidden = false;
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        send.disabled = false;
      }
    });
    return h('section', { class: 'card contact-card', id: 'contact', 'aria-labelledby': 'contact-title' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title', id: 'contact-title' }, icon('mail'), tx('문의하기'))),
      h('p', { class: 'muted small' }, `보내 주신 문의는 ${CONTACT_EMAIL}(으)로 전달돼요.`),
      form, done);
  }

  // ---------- 권별 QT (QT by book, at the member's own pace) ----------
  // Reuses the daily QT entries (qt_days), grouped by the book their reference names.
  // A member reads a book's chapters whenever they like and marks each done; those
  // completions are separate from 오늘 QT (no streak badges) but feed 내 기록 > 성경 읽기.

  /** Chapters a reference covers in one book → a short label: "1장", "1-2장", "1, 3장". */
  function chapterLabel(ranges) {
    const chapters = ranges.filter((r) => r.from > 0);
    if (!chapters.length) return '';
    const parts = chapters.map((r) => (r.from === r.to ? `${r.from}` : `${r.from}-${r.to}`));
    return `${parts.join(', ')}${koOnly('장')}`;
  }

  /**
   * Group published QT days by book: each book gets its entries sorted by first chapter. A passage
   * opened again (다시 공개) is still one entry: `dates` holds all its dates, the original's first, and
   * `date` is where it is read now — the last one already open, so 오늘 QT and 권별 QT share a round.
   */
  function planByBook(days) {
    const books = BOOKS.map((_, i) => ({ n: i + 1, entries: [] }));
    const again = {};
    for (const d of days) if (d.source_date) (again[d.source_date] ||= []).push(d.date);
    for (const d of days) {
      if (d.source_date) continue;
      const dates = [d.date, ...(again[d.date] || [])];
      const byBook = new Map();
      for (const r of parseReference(d.reference)) {
        if (!byBook.has(r.book)) byBook.set(r.book, []);
        byBook.get(r.book).push(r);
      }
      for (const [book, ranges] of byBook) {
        const chs = ranges.filter((r) => r.from > 0).map((r) => r.from);
        books[book - 1].entries.push({
          date: dates.filter((x) => x <= state.today).pop() || d.date, dates, title: d.title, reference: d.reference,
          label: chapterLabel(ranges), sortCh: chs.length ? Math.min(...chs) : 999,
        });
      }
    }
    for (const b of books) b.entries.sort((a, c) => a.sortCh - c.sortCh || (a.date < c.date ? -1 : 1));
    return books;
  }

  /** When this entry was last marked done in 권별 QT, on any of its dates; '' if never. */
  const entryDone = (e) => e.dates.reduce((at, d) => (state.plan.done[d] > at ? state.plan.done[d] : at), '');
  /** How many of these dates of a passage the member has completed, as 오늘 QT or 권별 QT. */
  const readsOn = (dates) => dates.filter((d) => state.plan.done[d] || state.plan.checked[d]).length;

  async function loadPlan() {
    const data = await api('plan');
    state.plan.days = data.days;
    state.plan.done = data.done;
    state.plan.checked = Object.fromEntries((data.checked || []).map((d) => [d, true]));
    state.plan.taken = data.taken || {}; // admins only: every date that already has a QT
    state.plan.books = planByBook(data.days);
  }

  /**
   * Where a member who has finished 권별 QT before goes on: the first not-yet-done reading after
   * the one finished most recently, in Bible order (into the next book when one ends).
   * null when they never finished one, or nothing undone comes after it.
   */
  function planResumeTarget() {
    const order = [];
    for (const b of state.plan.books || []) for (const e of b.entries) order.push({ n: b.n, e });
    let last = -1;
    let lastAt = '';
    order.forEach((x, i) => {
      const at = entryDone(x.e);
      if (at && at >= lastAt) { last = i; lastAt = at; }
    });
    if (last < 0) return null;
    return order.slice(last + 1).find((x) => !entryDone(x.e)) || null;
  }

  /** On #plan: jump to where the member left off, if anywhere. True when it did. */
  function planResume() {
    if (state.view !== 'plan' || location.hash !== '#plan') return false;
    const next = planResumeTarget();
    if (!next) return false;
    // Replace, so Back doesn't land on #plan and bounce here again.
    location.replace(`#plan/${next.n}/${next.e.date}`);
    toast(`이어서 읽기: ${bookName(next.n)} ${next.e.label || ''}`.trim());
    return true;
  }

  async function openPlan(book, date, { resume = false } = {}) {
    const moved = state.plan.book !== book || state.plan.date !== date;
    state.plan.book = book;
    state.plan.date = date;
    if (!state.user) {
      requireLoginPage(tx('권별 QT'), '로그인하면 성경 각 권을 내 속도에 맞춰 QT하고, 완료를 기록할 수 있어요.');
      return;
    }
    if (!book) state.plan.query = '';
    if (book && date && !state.kb.planBooks.has(book)) {
      state.kb.planBooks.add(book); // being read now: the 성경 지식 tab says NEW for it too
      renderAccount();
    }
    if (resume && state.plan.books && planResume()) return; // already loaded: go on without showing the list first
    if (moved && state.view === 'plan') window.scrollTo(0, 0);
    renderPlan();
    try {
      const jobs = [state.plan.books ? null : loadPlan()];
      if (date && !state.plan.item[date]) jobs.push(api('day', { params: { date, plan: 1 } }).then((d) => { state.plan.item[date] = d; }));
      await Promise.all(jobs);
      state.plan.error = '';
    } catch (e) {
      state.plan.error = e.message;
    }
    if (resume && !state.plan.error && planResume()) return;
    if (state.view === 'plan' && state.plan.book === book && state.plan.date === date && state.user) renderPlan();
  }

  /** After a completion toggle elsewhere, numbers here are stale: drop the cache and refetch. */
  function invalidatePlan() {
    state.plan.books = null;
    state.plan.done = {};
  }

  function renderPlan() {
    if (state.view !== 'plan' || !state.user) return;
    const { book, date, error } = state.plan;
    const ready = state.plan.books && (!date || state.plan.item[date]);
    if (error && !ready) {
      pageShell(book ? bookLabel(book) : tx('권별 QT'), null,
        h('div', { class: 'kb-nav' }, h('a', { class: 'kb-back', href: book ? `#plan/${book}` : '#plan/list' }, icon('left'), book ? tx('목록으로') : tx('66권 목록'))),
        h('section', { class: 'card empty-state' }, h('p', null, error),
          h('button', { class: 'btn', type: 'button', onclick: () => openPlan(book, date) }, tx('다시 시도'))));
      return;
    }
    if (!state.plan.books) { pageShell(book ? bookLabel(book) : tx('권별 QT'), book ? null : '성경 각 권을 내 속도에 맞춰', loadingCard()); return; }
    if (date) renderPlanRead(book, date);
    else if (book) renderPlanBook(book);
    else renderPlanIndex();
  }

  function renderPlanIndex() {
    if (!state.plan.books) { pageShell(tx('권별 QT'), '성경 각 권을 내 속도에 맞춰', loadingCard()); return; }
    const books = state.plan.books;
    const admin = !!state.user.is_admin;
    const entryTotal = books.reduce((n, b) => n + b.entries.length, 0);
    const doneTotal = books.reduce((n, b) => n + b.entries.filter(entryDone).length, 0);

    const tiles = [];
    const tile = (n) => {
      const b = books[n - 1];
      const total = b.entries.length;
      const doneHere = b.entries.filter(entryDone).length;
      const sub = total ? (doneHere ? `${doneHere}/${total}${koOnly(' 완료')}` : `${total}${koOnly('개')} QT`) : tx('준비 중');
      const kids = [
        h('span', { class: 'kb-book-name' }, bookLabel(n), doneHere ? h('span', { class: 'plan-book-done', 'aria-label': `${doneHere}개 완료` }, String(doneHere)) : null),
        h('span', { class: 'kb-book-sub' }, sub)];
      const el = total || admin
        ? h('a', { class: `kb-book ${total ? 'ready' : 'empty'}${doneHere && doneHere === total ? ' plan-complete' : ''}`, href: `#plan/${n}` }, kids)
        : h('div', { class: 'kb-book empty', 'aria-disabled': 'true' }, kids);
      el.dataset.search = bookSearch(n);
      tiles.push(el);
      return el;
    };
    const sections = TESTAMENTS.map((t) => {
      const first = t.groups[0][1];
      const last = t.groups[t.groups.length - 1][2];
      const withQt = books.slice(first - 1, last).filter((b) => b.entries.length).length;
      return h('section', { class: 'card kb-testament' },
        h('div', { class: 'kb-testament-head' },
          h('h2', null, `${t.label}${DICT ? ' ·' : ''} ${last - first + 1}${koOnly('권')}`),
          h('span', { class: 'muted small' }, `${withQt}권 진행 가능`)),
        t.groups.map(([label, from, to]) => h('div', { class: 'kb-group' },
          h('h3', null, label),
          h('div', { class: 'kb-grid' }, Array.from({ length: to - from + 1 }, (_, i) => tile(from + i))))));
    });

    const noMatch = h('p', { class: 'muted empty-pad', hidden: true }, '찾는 책이 없어요.');
    const filter = (q) => {
      const term = q.replace(/\s+/g, '').toLowerCase();
      let shown = 0;
      for (const el of tiles) {
        const hit = !term || el.dataset.search.split(' ').some((w) => w.includes(term));
        el.hidden = !hit;
        if (hit) shown++;
      }
      for (const g of document.querySelectorAll('#page .kb-group')) g.hidden = ![...g.querySelectorAll('.kb-book')].some((b) => !b.hidden);
      for (const s of document.querySelectorAll('#page .kb-testament')) s.hidden = ![...s.querySelectorAll('.kb-group')].some((g) => !g.hidden);
      noMatch.hidden = shown > 0;
    };
    const search = h('input', {
      type: 'search', class: 'kb-search', value: state.plan.query, 'aria-label': tx('성경 책 찾기'),
      placeholder: '책 이름으로 찾기 (예: 창세기, 시)', enterkeyhint: 'search',
      oninput: (e) => { state.plan.query = e.target.value; filter(e.target.value); },
    });
    const subtitle = entryTotal
      ? `올라온 QT ${entryTotal}개 · 완료 ${doneTotal}개 · 책을 눌러 내 속도로 QT하세요`
      : '아직 올라온 QT가 없어요. 오늘 QT에 등록되면 여기 책별로 모여요.';
    pageShell(tx('권별 QT'), subtitle, search, ...sections, noMatch);
    if (state.plan.query) filter(state.plan.query);
  }

  function renderPlanBook(n) {
    const name = bookName(n);
    const b = state.plan.books[n - 1];
    // Previous / next book that has QT entries.
    const has = (i) => state.plan.books[i - 1]?.entries.length;
    let prev = n - 1; while (prev >= 1 && !has(prev)) prev--;
    let next = n + 1; while (next <= 66 && !has(next)) next++;
    const nav = h('div', { class: 'kb-nav' },
      h('a', { class: 'kb-back', href: '#plan/list' }, icon('left'), tx('66권 목록')),
      h('span', { class: 'spacer' }),
      prev >= 1 ? h('a', { class: 'kb-step', href: `#plan/${prev}`, 'aria-label': `이전 책: ${bookName(prev)}` }, icon('left'), bookLabel(prev)) : null,
      next <= 66 ? h('a', { class: 'kb-step', href: `#plan/${next}`, 'aria-label': `다음 책: ${bookName(next)}` }, bookLabel(next), icon('right')) : null);

    const doneHere = b.entries.filter(entryDone).length;
    const subtitle = b.entries.length ? `${bookPlace(n)} · ${doneHere}/${b.entries.length}${koOnly(' 완료')}` : bookPlace(n);

    const admin = !!state.user.is_admin;
    const adminBar = admin ? h('div', { class: 'admin-bar' },
      h('span', { class: 'admin-note' }, '등록할 때 오늘 QT 공개일을 함께 정해요'),
      b.entries.length
        ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtSchedule(n, b.entries) }, '공개일 일괄 등록') : null,
      h('button', { class: 'btn btn-sm btn-primary', type: 'button', onclick: () => openQtEditor({ date: '', qt: null }, { planBook: n }) }, `＋ ${name} QT 등록`)) : null;

    let body;
    if (!b.entries.length) {
      body = h('section', { class: 'card empty-state' }, h('p', null,
        admin ? `${name}에 등록된 QT가 없어요. ＋ 버튼으로 등록해 보세요.` : `${name}의 QT는 아직 준비 중이에요.`));
    } else {
      body = h('section', { class: 'card plan-list', 'aria-label': `${name} QT 목록` },
        h('ul', null, b.entries.map((e) => {
          const doneAt = entryDone(e);
          const reads = readsOn(e.dates);
          const next = e.dates.find((d) => d > state.today);
          return h('li', null, h('a', { class: `plan-row${doneAt ? ' done' : ''}`, href: `#plan/${n}/${e.date}` },
            h('span', { class: 'plan-row-check', 'aria-hidden': 'true' }, doneAt ? icon('check') : null),
            h('span', { class: 'plan-row-ch' }, e.label || '—'),
            h('span', { class: 'plan-row-title' }, e.title || '(제목 없음)'),
            admin ? h('span', { class: `plan-row-open${next ? ' upcoming' : ''}` },
              next ? `${formatDateShort(next)} ${next === e.dates[0] ? '공개 예정' : '다시 공개 예정'}` : `${formatDateShort(e.date)} 공개`) : null,
            reads > 1 ? h('span', { class: 'plan-row-reads', 'aria-label': `${reads}회 읽음` }, timesRead(reads)) : null,
            doneAt ? h('span', { class: 'plan-row-done' }, `${koOnly('완료 ')}${formatDateShort(doneAt)}`) : null));
        })));
    }
    pageShell(bookLabel(n), subtitle, nav, adminBar, body);
  }

  function renderPlanRead(n, date) {
    const name = bookName(n);
    const b = state.plan.books[n - 1];
    const idx = b.entries.findIndex((e) => e.dates.includes(date));
    const entry = b.entries[idx];
    const day = state.plan.item[date];
    const prev = idx > 0 ? b.entries[idx - 1] : null;
    const next = idx >= 0 && idx < b.entries.length - 1 ? b.entries[idx + 1] : null;
    const nav = h('div', { class: 'kb-nav' },
      h('a', { class: 'kb-back', href: `#plan/${n}` }, icon('left'), `${bookLabel(n)}${koOnly(' 목록')}`),
      h('span', { class: 'spacer' }),
      prev ? h('a', { class: 'kb-step', href: `#plan/${n}/${prev.date}`, 'aria-label': `이전: ${prev.label}` }, icon('left'), prev.label || tx('이전')) : null,
      next ? h('a', { class: 'kb-step', href: `#plan/${n}/${next.date}`, 'aria-label': `다음: ${next.label}` }, next.label || tx('다음'), icon('right')) : null);

    if (!day) { pageShell(entry?.label ? `${bookLabel(n)} ${entry.label}` : bookLabel(n), bookPlace(n), nav, loadingCard()); return; }
    const isDone = !!state.plan.done[date];
    const reads = readsOn(entry?.dates || [date]);
    const before = readsOn((entry?.dates || []).filter((d) => d !== date));
    const completeBar = h('section', { class: `card plan-complete-bar${isDone ? ' is-done' : ''}` },
      h('div', { class: 'plan-complete-text' },
        isDone ? icon('check') : null,
        h('span', null, isDone ? `${formatDateShort(state.plan.done[date])}에 완료했어요${reads > 1 ? ` · ${reads}회 읽음` : ''}`
          : before ? `${before}회 읽은 말씀이에요. 다시 다 읽으셨나요?` : '이 QT를 다 읽으셨나요?')),
      h('button', {
        class: `btn ${isDone ? '' : 'btn-primary'}`, type: 'button',
        onclick: () => togglePlanCheck(n, date, !isDone),
      }, isDone ? tx('완료 취소') : before ? '다시 완료' : tx('권별 QT 완료')));

    const upcoming = date > state.today;
    // Opening rolls around the world from UTC+14: once it has begun anywhere, the date is fixed.
    const movable = date > releaseFrontier();
    const adminBar = state.user.is_admin && day.qt ? h('div', { class: 'admin-bar' },
      h('span', { class: 'admin-note' }, upcoming ? icon('lock') : null,
        !upcoming ? `오늘 QT ${formatDay(date)} 공개됨`
          : movable ? `오늘 QT로 ${formatDay(date)} 현지 시간 00:00에 공개돼요`
            : `${formatDay(date)} 공개가 일부 나라에서 이미 시작됐어요 (날짜 변경 불가)`),
      movable ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtMove(n, date) }, '공개일 변경') : null,
      entry
        ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtReopen(n, entry, `${name} ${entry.label}`.trim()) }, '공개 일정 · 다시 공개') : null,
      h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtEditor(day) }, '말씀·해설 편집')) : null;

    pageShell(entry?.label ? `${bookLabel(n)} ${entry.label}` : bookLabel(n), bookPlace(n), nav, adminBar, ...qtCards(day, { plan: true, planBook: n }),
      completeBar, notesCard(day, false, { plan: true }), sharedCard(day), earlierCard(day));
  }

  function togglePlanCheck(n, date, done) {
    return withBusy(async () => {
      const data = await api('plan_check', { body: { date, done } });
      state.plan.done = { ...state.plan.done };
      if (data.done) state.plan.done[data.date] = data.done_at; else delete state.plan.done[data.date];
      invalidateMe();
      rerenderView();
      refreshMonth();
      if (!announceAwards(data.new_awards)) toast(data.done ? '권별 QT 완료로 기록했어요.' : '완료를 취소했어요.');
      if (data.qt_cheer) whenNoDialog(() => openQtCheer(data.qt_cheer));
      celebrateAwards(data.new_awards);
      celebrateBooks(data.date, { counted: data.book_day, plan: data.done });
    });
  }

  /** Where a note in 내 기록 links: its 오늘 QT day, or the 권별 QT entry before that day opens. */
  function noteHref(n) {
    if (n.date <= state.today) return `#${n.date}`;
    const b = bookFromReference(n.reference || '');
    return b ? `#plan/${b}/${n.date}` : '#plan';
  }

  // ---------- "내 기록" page ----------
  /**
   * Tabs that may not fit (내 기록, 관리 on a phone): ‹ › buttons show when more tabs are hidden on
   * that side, and the chosen tab is scrolled to the middle so it's always in view.
   */
  function scrollTabs(nav) {
    const old = document.querySelector(`.page-tabs[aria-label="${nav.getAttribute('aria-label')}"]`);
    const from = old ? old.scrollLeft : 0;
    const arrow = (dir) => h('button', {
      class: `tabs-arrow tabs-${dir}`, type: 'button', tabindex: '-1', 'aria-hidden': 'true', hidden: true,
      onclick: () => nav.scrollBy({ left: (dir === 'left' ? -1 : 1) * nav.clientWidth * 0.7, behavior: 'smooth' }),
    }, icon(dir));
    const left = arrow('left');
    const right = arrow('right');
    const update = () => {
      const max = nav.scrollWidth - nav.clientWidth;
      left.hidden = nav.scrollLeft <= 2;
      right.hidden = nav.scrollLeft >= max - 2;
    };
    nav.addEventListener('scroll', update, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(update).observe(nav);
    requestAnimationFrame(() => {
      if (!nav.isConnected) return;
      nav.scrollLeft = from; // start where the tabs were, then glide to the chosen one
      const a = nav.querySelector('a.active');
      if (a) {
        const to = Math.max(0, Math.min(nav.scrollWidth - nav.clientWidth, a.offsetLeft - (nav.clientWidth - a.offsetWidth) / 2));
        if (Math.abs(to - nav.scrollLeft) > 1) nav.scrollTo({ left: to, behavior: old ? 'smooth' : 'auto' });
      }
      update();
    });
    return h('div', { class: 'tabs-scroll' }, nav, left, right);
  }

  function pageShell(title, subtitle, ...content) {
    replaceKeepingPlayer($('#page'), [h('div', { class: 'page-head' },
      h('h1', null, title), subtitle ? h('p', { class: 'muted' }, subtitle) : null), ...content.filter(Boolean)]);
  }

  function requireLoginPage(title, message = '로그인하면 나의 QT 기록과 하이라이트를 모아 볼 수 있어요.') {
    pageShell(title, null, h('section', { class: 'card locked' },
      h('p', null, message),
      h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuth('login') }, tx('로그인 / 회원가입'))));
  }

  async function openMe(tab) {
    state.me.tab = tab;
    if (!state.user) { requireLoginPage(tx('내 기록')); return; }
    renderMe();
    try {
      if (tab === 'stats' && !state.me.stats) state.me.stats = await api('my_stats');
      if (tab === 'notes') await loadMyNotes(true); // always: shows what's new, then marks hearts seen
      if (tab === 'comments') await loadMyComments(true); // always: opening it marks them seen
      if (tab === 'inbox') await loadInbox();
      if (tab === 'prayers') await loadPrayers();
      if (tab === 'highlights' && !state.me.highlights) await loadMyHighlights(true);
      if (tab === 'awards' && !state.me.awards) state.me.awards = await api('my_awards');
      if (tab === 'books' && !state.me.books) state.me.books = await api('my_books');
      state.me.error = '';
    } catch (e) {
      state.me.error = e.message;
    }
    if (state.view === 'me' && state.me.tab === tab) renderMe();
  }

  /**
   * 묵상·감사 기록: on the web one page of cards at a time (`page`, numbered 1, 2, 3 …);
   * on a phone the cards keep coming as you scroll (`reset` starts over, otherwise the next 20).
   */
  async function loadMyNotes(reset, keepReacted = false, page = 0) {
    const size = state.me.notesPageSize || 20;
    const offset = page ? (page - 1) * size : reset ? 0 : state.me.notes.length;
    const params = { offset };
    if (state.me.notesKind) params.kind = state.me.notesKind;
    const data = await api('my_notes', { params });
    state.me.notes = reset || page ? data.notes : [...state.me.notes, ...data.notes];
    state.me.notesMore = data.has_more;
    state.me.notesTotal = data.total ?? state.me.notes.length;
    state.me.notesPageSize = data.page_size || size;
    if (reset || page) state.me.notesPage = page || 1;
    if (offset === 0 && !keepReacted) state.me.reacted = data.reacted || [];
    if (offset === 0) setAlerts({ likes: 0 });
  }

  const PHONE = window.matchMedia('(max-width: 639px)');
  // Crossing between phone and web layouts: start the list over in the new way.
  PHONE.addEventListener?.('change', async () => {
    if (state.view !== 'me' || state.me.tab !== 'notes' || !state.me.notes) return;
    try { await loadMyNotes(true, true); } catch { /* keep what is shown */ }
    renderMe();
  });
  let notesObserver = null;

  async function loadMyComments(reset) {
    const offset = reset ? 0 : state.me.comments.length;
    const data = await api('my_comments', { params: { offset } });
    state.me.comments = reset ? data.comments : [...state.me.comments, ...data.comments];
    state.me.commentsMore = data.has_more;
    if (reset) setAlerts({ comments: 0 });
  }

  /** New hearts / comments on my notes: the bell on 내 기록 and the counts on its tabs. */
  function setAlerts({ likes = state.newLikes, comments = state.newComments, reports = state.newReports, prayers = state.newPrayers } = {}) {
    likes = likes || 0;
    comments = comments || 0;
    reports = reports || 0;
    prayers = prayers || [];
    if (likes === state.newLikes && comments === state.newComments && reports === state.newReports
      && prayers.join() === state.newPrayers.join()) return;
    state.newLikes = likes;
    state.newComments = comments;
    state.newReports = reports;
    state.newPrayers = prayers;
    setIconBadge(likes + comments + reports);
    renderAccount();
    if (state.view === 'me') renderMe();
  }
  const alertsFrom = (me) => ({ likes: me.new_likes, comments: me.new_comments, reports: me.new_reports, prayers: me.new_prayers });

  async function refreshAlerts() {
    if (!state.user) return;
    try {
      const me = await api('me');
      setAlerts(alertsFrom(me));
      maybeOverlay(me);
    } catch { /* next time */ }
  }

  async function loadMyHighlights(reset) {
    const offset = reset ? 0 : state.me.highlights.length;
    const data = await api('my_highlights', { params: { offset } });
    state.me.highlights = reset ? data.highlights : [...state.me.highlights, ...data.highlights];
    state.me.hlMore = data.has_more;
    state.me.hlTotal = data.total ?? state.me.highlights.length;
  }

  function renderMe() {
    if (state.view !== 'me' || !state.user) return;
    const tab = state.me.tab;
    const tabs = h('nav', { class: 'page-tabs', 'aria-label': '내 기록 메뉴' },
      [['stats', tx('통계'), '#me'], ['awards', tx('Awards'), '#me/awards'], ['books', tx('성경 읽기'), '#me/books'], ['notes', tx('묵상·감사 기록'), '#me/notes'], ['comments', tx('받은 댓글'), '#me/comments'], ['highlights', tx('하이라이트#n'), '#me/highlights'], ['inbox', tx('메시지 수신함'), '#me/inbox']]
        .map(([k, label, href]) => h('a', { href, class: tab === k ? 'active' : null, 'aria-current': tab === k ? 'page' : null }, label,
          k === 'comments' && state.newComments ? h('span', { class: 'new-mark tab-count', 'aria-label': `새 댓글 ${state.newComments}개` }, String(state.newComments)) : null,
          k === 'notes' && state.newLikes ? h('span', { class: 'new-mark tab-count', 'aria-label': `새 하트 ${state.newLikes}개` }, String(state.newLikes)) : null,
          k === 'inbox' && state.newReports ? h('span', { class: 'new-mark tab-count', 'aria-label': `새 메시지 ${state.newReports}개` }, 'NEW') : null)));

    let body;
    if (state.me.error) {
      body = h('section', { class: 'card empty-state' }, h('p', null, state.me.error),
        h('button', { class: 'btn', type: 'button', onclick: () => openMe(tab) }, tx('다시 시도')));
    } else if (tab === 'stats') {
      body = state.me.stats ? meStats(state.me.stats) : loadingCard();
    } else if (tab === 'awards') {
      body = state.me.awards ? meAwards(state.me.awards) : loadingCard();
    } else if (tab === 'books') {
      body = state.me.books ? meBooks(state.me.books) : loadingCard();
    } else if (tab === 'notes') {
      body = state.me.notes ? meNotes() : loadingCard();
    } else if (tab === 'comments') {
      body = state.me.comments ? meComments() : loadingCard();
    } else if (tab === 'inbox') {
      body = meInbox();
    } else if (tab === 'prayers') {
      body = state.me.prayers.list ? mePrayers() : loadingCard();
    } else {
      body = state.me.highlights ? meHighlights() : loadingCard();
    }
    const account = h('div', { class: 'me-account' },
      h('div', { class: 'who' }, icon('user'), h('span', null, h('strong', null, state.user.name), koOnly('님'), h('span', { class: 'email' }, ` · ${state.user.email}`))),
      h('button', {
        class: `btn btn-sm${state.mustChangePassword ? ' needs-attention' : ''}`, type: 'button',
        // Name, email or password may change in the dialog: redraw this header when it closes.
        onclick: () => { openAccount(); $('#account-dialog').addEventListener('close', () => renderMe(), { once: true }); },
      }, state.mustChangePassword ? tx('비밀번호 바꾸기') : tx('계정 관리')),
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: logout }, tx('로그아웃')));
    const groups = myGroupsCard();
    pageShell(tx('내 기록'), `${state.user.name}님의 QT 여정`, account,
      h('div', { class: `me-layout${groups ? ' has-groups' : ''}` }, groups, h('div', { class: 'me-main' }, scrollTabs(tabs),
        tab === 'prayers' && !state.me.error ? prayerMusicCard() : null, body)));
  }

  /** My groups, beside 내 기록 (above the tabs on a phone): each opens its 기도제목. Nothing to show without a group. */
  function myGroupsCard() {
    const groups = myGroups();
    if (!groups.length) return null;
    return h('aside', { class: 'card my-groups', 'aria-labelledby': 'my-groups-title' },
      h('h2', { id: 'my-groups-title' }, tx('내 공동체 기도 방')),
      h('ul', null, groups.map((g) => {
        const on = state.me.tab === 'prayers' && state.me.prayers.gid === g.id;
        const fresh = state.newPrayers.includes(g.id);
        return h('li', null, h('a', {
          href: `#me/prayers/${g.id}`, class: on ? 'active' : null, 'aria-current': on ? 'page' : null,
          onclick: () => { if (on && fresh) openMe('prayers'); }, // already open: show what came in since
        }, icon('users'), h('span', { class: 'my-group-name' }, g.name, fresh ? newMark('row-new') : null), icon('right')));
      })));
  }

  // ---------- 내 기록 > 공동체 기도제목 ----------
  const PRAYER_FILTERS = [['', tx('전체'), 'all'], ['open', tx('기도 중'), 'open'], ['answered', tx('응답됨'), 'answered']];
  const PRAYER_LIKES = { route: 'prayer_like', key: (p) => `prayer:${p.id}`, what: (p) => `${p.author}님의 기도제목`, refresh: () => rerenderView() };
  const PRAYER_COMMENTS = {
    key: (p) => `prayer-${p.id}`,
    what: (p) => (p.mine ? '내 기도제목에' : `${p.author}님의 기도제목에`),
    placeholder: '함께 기도하는 마음을 나눠 주세요.',
    add: async (p, body) => { p.comments = (await api('prayer_comment_save', { body: { id: p.id, body } })).comments; },
    remove: async (p, c) => { p.comments = (await api('prayer_comment_delete', { body: { id: c.id } })).comments; },
    likes: false,
  };

  async function loadPrayers(more = false) {
    const p = state.me.prayers;
    const filter = p.filter;
    const params = { group_id: p.gid };
    if (filter) params.filter = filter;
    if (more) params.before = p.list[p.list.length - 1].place;
    const data = await api('prayers', { params });
    if (p.filter !== filter) return; // another filter was chosen meanwhile
    p.list = more ? [...p.list, ...data.prayers.filter((x) => !p.list.some((y) => y.id === x.id))] : data.prayers;
    p.more = data.has_more;
    p.counts = data.counts;
    p.name = data.group.name;
    if (!more) state.prayerMusic = data.music_url || '';
    setAlerts({ prayers: data.new_prayers });
  }

  /**
   * The 찬양 of the 기도 방 (admin › YouTube): starts by itself on entering, over and over, and goes on
   * while the list is read, filtered or written to. Turning it off is remembered on this device.
   */
  const PRAYER_MUSIC_KEY = 'bqt_prayer_music';
  function prayerMusicCard() {
    const yt = parseYouTube(state.prayerMusic || '');
    if (!yt) return null;
    const off = lsGet(PRAYER_MUSIC_KEY) === 'off';
    const toggle = h('button', {
      class: `btn btn-sm${off ? '' : ' btn-ghost'}`, type: 'button',
      onclick: () => { lsSet(PRAYER_MUSIC_KEY, off ? 'on' : 'off'); rerenderView(); },
    }, off ? [icon('play'), '찬양 듣기'] : '찬양 끄기');
    let player = null;
    if (!off) {
      // loop needs the video named again as its own playlist.
      const iframe = ytFrame(`${YT_EMBED}/embed/${yt.id}?autoplay=1&loop=1&playlist=${yt.id}&rel=0&playsinline=1${yt.start ? `&start=${yt.start}` : ''}`
        + `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`, '기도 찬양 (YouTube)');
      const caption = h('p', { class: 'yt-next', 'aria-live': 'polite' }, icon('play'), '찬양이 저절로 시작되지 않으면 영상의 재생 버튼을 눌러 주세요');
      watchPlayer(iframe, (ps) => {
        if (ps !== 1 || caption.classList.contains('on')) return;
        caption.replaceChildren(icon('play'), '찬양과 함께 기도해요');
        caption.classList.add('on');
      });
      player = h('div', { class: 'yt-player', 'data-key': `prayer:${yt.id}` }, h('div', { class: 'yt-frame' }, iframe), caption);
    }
    return h('section', { class: 'card prayer-music', 'aria-label': '기도 찬양' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '기도 찬양'), toggle), player);
  }

  /** Put a changed prayer back in the list, or drop it when it no longer fits the filter shown. */
  function storePrayer(p, prayer, counts) {
    const fits = !p.filter || (p.filter === 'answered') === !!prayer.answered_at;
    p.list = p.list.flatMap((x) => (x.id !== prayer.id ? [x] : fits ? [prayer] : []));
    p.counts = counts;
  }

  /**
   * 카드 배치 (admin): the whole board as short rows, moved by the grip or the buttons. Nothing changes for
   * anyone until 저장; then every member sees this order, with later prayers above it.
   */
  function arrangePrayers(p) {
    const list = h('ul', { class: 'arrange-list' });
    const said = h('p', { class: 'visually-hidden', role: 'status' });
    const rows = () => [...list.children];
    const number = () => rows().forEach((li, i) => { li.querySelector('.arrange-no').textContent = i + 1; });
    /** Take the order from the rows, so a redraw keeps it. */
    const settle = () => {
      const at = new Map(p.arrange.map((x) => [String(x.id), x]));
      p.arrange = rows().map((li) => at.get(li.dataset.id));
      number();
      rows().forEach((li, i, all) => {
        li.querySelector('.arrange-top').disabled = i === 0;
        li.querySelector('.arrange-up').disabled = i === 0;
        li.querySelector('.arrange-down').disabled = i === all.length - 1;
      });
    };
    const moved = (li, btn) => {
      settle();
      // A button at the end of its way is disabled and would drop the focus.
      (btn.disabled ? li.querySelector('button:not(:disabled)') : btn)?.focus({ preventScroll: true });
      li.scrollIntoView({ block: 'nearest' });
      said.textContent = `${rows().indexOf(li) + 1}번째로 옮겼어요.`;
    };
    /** Neighbours step over the row held, which itself never leaves the page (that would end the touch). */
    const drag = (e, li) => {
      if (e.button) return;
      e.preventDefault();
      let y = e.clientY;
      let on = true;
      li.classList.add('dragging');
      const place = () => {
        for (let n = li.nextElementSibling; n && y > n.getBoundingClientRect().top + n.offsetHeight / 2; n = li.nextElementSibling) li.before(n);
        for (let n = li.previousElementSibling; n && y < n.getBoundingClientRect().top + n.offsetHeight / 2; n = li.previousElementSibling) li.after(n);
        number();
      };
      const move = (ev) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
      const end = (ev) => {
        if (ev && ev.pointerId !== e.pointerId) return;
        on = false;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        li.classList.remove('dragging');
        if (li.isConnected && p.arrange) settle();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      const scroll = () => { // held near an edge: bring on the rows beyond it
        if (!on) return;
        if (!li.isConnected) { end(); return; }
        const step = y < 110 ? -10 : y > window.innerHeight - 70 ? 10 : 0;
        if (step) { window.scrollBy(0, step); place(); }
        requestAnimationFrame(scroll);
      };
      requestAnimationFrame(scroll);
    };
    list.append(...p.arrange.map((x) => {
      const button = (cls, label, content, go) => h('button', {
        class: `arrange-btn ${cls}`, type: 'button', 'aria-label': `${x.author}님의 기도제목 ${label}`,
        onclick: (e) => { go(li); moved(li, e.currentTarget); },
      }, content);
      const grip = h('span', { class: 'arrange-grip', 'aria-hidden': 'true', onpointerdown: (e) => drag(e, li) });
      const li = h('li', { 'data-id': String(x.id), class: x.answered_at ? 'is-answered' : null }, grip, h('span', { class: 'arrange-no' }),
        h('span', { class: 'arrange-text' }, h('span', null, x.body),
          h('span', { class: 'muted small' }, `${x.author} · ${x.answered_at ? '응답됨' : '기도 중'}`)),
        button('arrange-top', '맨 위로', '맨 위', (el) => list.prepend(el)),
        button('arrange-up', '위로', icon('up'), (el) => el.after(el.previousElementSibling)),
        button('arrange-down', '아래로', icon('down'), (el) => el.before(el.nextElementSibling)));
      return li;
    }));
    settle();
    const close = () => { p.arrange = null; rerenderView(); };
    return h('div', { class: 'arrange' },
      h('p', { class: 'muted small' }, '저장하면 이 공동체의 모든 회원에게 같은 순서로 보여요. 그 뒤에 올라온 새 기도제목은 맨 위에 놓여요.'),
      list, said,
      h('div', { class: 'arrange-actions' },
        h('button', { class: 'btn', type: 'button', onclick: close }, '취소'),
        h('button', {
          class: 'btn btn-primary', type: 'button',
          onclick: () => withBusy(async () => {
            await api('prayer_arrange', { body: { group_id: p.gid, ids: p.arrange.map((x) => x.id) } });
            p.arrange = null;
            await loadPrayers();
            rerenderView();
            toast('카드 순서를 저장했어요. 모든 회원에게 이 순서로 보여요.');
          }),
        }, '순서 저장')));
  }

  function mePrayers() {
    const p = state.me.prayers;
    const title = h('h2', { class: 'card-title', id: 'prayers-title' }, `${p.name} 기도제목`);
    if (p.arrange) {
      return h('section', { class: 'card prayers', 'aria-labelledby': 'prayers-title' }, h('div', { class: 'card-head' }, title), arrangePrayers(p));
    }
    const count = h('span', { class: 'counter' }, counterText(p.draft.length));
    const send = h('button', { class: 'btn btn-primary', type: 'submit', disabled: !p.draft.trim() }, DICT ? tx('등록') : '올리기');
    const ta = h('textarea', {
      id: 'prayer-input', rows: 3, maxlength: NOTE_MAX, value: p.draft,
      'aria-label': `${p.name} 기도제목`, placeholder: '함께 기도할 제목을 적어 주세요.',
      oninput: () => { p.draft = ta.value; send.disabled = !ta.value.trim(); count.textContent = counterText(ta.value.length); },
    });
    const form = h('form', {
      class: 'note-form',
      onsubmit: (e) => {
        e.preventDefault();
        const body = ta.value.trim();
        if (!body) return;
        withBusy(async () => {
          const data = await api('prayer_save', { body: { group_id: p.gid, body } });
          p.draft = '';
          p.counts = data.counts;
          if (p.filter === 'answered') { p.filter = ''; await loadPrayers(); } else p.list = [data.prayer, ...p.list];
          rerenderView();
          toast('기도제목을 올렸어요.');
        });
      },
    }, ta, h('div', { class: 'form-row' }, h('span', { class: 'muted small' }, `${p.name} 회원에게만 보여요.`),
      h('div', { class: 'submit-row' }, count, send)));
    const filters = h('div', { class: 'seg', role: 'group', 'aria-label': '응답 여부로 골라 보기' }, PRAYER_FILTERS.map(([key, label, n]) => h('button', {
      type: 'button', 'aria-pressed': String(p.filter === key),
      onclick: async () => {
        if (p.filter === key) return;
        const before = p.filter;
        p.filter = key;
        try { await loadPrayers(); } catch (e) { p.filter = before; toast(e.message); }
        rerenderView();
      },
    }, `${label} ${p.counts[n]}`)));
    const empty = p.filter === 'answered' ? '아직 응답된 기도제목이 없어요.' : p.filter === 'open' ? '기도 중인 제목이 없어요.' : '아직 기도제목이 없어요. 첫 기도제목을 나눠 보세요.';
    return h('section', { class: 'card prayers', 'aria-labelledby': 'prayers-title' },
      h('div', { class: 'card-head' }, title),
      form,
      h('div', { class: 'prayer-filters' }, filters,
        state.user.is_admin && p.counts.all > 1 ? h('button', {
          class: 'btn btn-sm', type: 'button',
          onclick: () => withBusy(async () => {
            p.arrange = (await api('prayers', { params: { group_id: p.gid, all: 1 } })).prayers;
            p.filter = '';
            p.edit = null;
            await loadPrayers();
            rerenderView();
          }),
        }, '카드 배치') : null),
      p.list.length ? h('ul', { class: 'note-cards' }, p.list.map(prayerItem)) : h('p', { class: 'muted' }, empty),
      p.more ? h('button', {
        class: 'more-btn', type: 'button',
        onclick: () => withBusy(async () => { await loadPrayers(true); rerenderView(); }),
      }, tx('더 보기'), icon('down')) : null);
  }

  /** One prayer as a card: its words first, then who wrote it and when. */
  function prayerItem(prayer) {
    const p = state.me.prayers;
    const change = (route, body, message) => withBusy(async () => {
      const data = await api(route, { body: { id: prayer.id, ...body } });
      p.edit = null;
      storePrayer(p, data.prayer, data.counts);
      rerenderView();
      toast(message);
    });
    const head = h('div', { class: 'note-card-head' },
      prayer.answered_at ? h('span', { class: 'prayer-state answered' }, icon('check'), `${tx('응답됨')} ${formatStamp(prayer.answered_at).replace(/,? \d\d:\d\d$/, '')}`)
        : h('span', { class: 'prayer-state' }, tx('기도 중')));
    const writer = h('div', { class: 'prayer-writer' },
      h('span', { class: 'prayer-initial', 'aria-hidden': 'true' }, [...prayer.author][0] || ''),
      h('span', null, h('strong', { class: 'author' }, prayer.author),
        h('time', { datetime: prayer.created_at.replace(' ', 'T'), title: formatStamp(prayer.created_at) },
          formatFullDay(localDate(prayer.created_at)), prayer.edited ? ' (수정됨)' : null)));
    // Writing in a card (a comment, a change) needs room: it takes the whole row on a wide screen.
    const card = (wide, ...content) => h('li', {
      class: `note-card prayer-card${prayer.answered_at ? ' is-answered' : ''}${wide ? ' is-wide' : ''}`,
    }, head, ...content);

    if (p.edit?.id === prayer.id) {
      const save = h('button', { class: 'btn btn-primary btn-sm', type: 'submit', disabled: !p.edit.body.trim() }, tx('저장'));
      const ta = h('textarea', {
        'aria-label': '기도제목 수정', maxlength: NOTE_MAX, rows: 4, value: p.edit.body,
        oninput: () => { p.edit.body = ta.value; save.disabled = !ta.value.trim(); },
      });
      requestAnimationFrame(() => ta.focus());
      return card(true, h('form', {
        class: 'note-edit',
        onsubmit: (e) => { e.preventDefault(); if (ta.value.trim()) change('prayer_save', { body: ta.value.trim() }, '수정했어요.'); },
      }, ta, h('div', { class: 'form-row' }, h('div', { class: 'submit-row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { p.edit = null; rerenderView(); } }, tx('취소')), save))), writer);
    }

    if (prayer.can_delete) {
      head.append(h('span', { class: 'note-actions' },
        prayer.mine ? h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { p.edit = { id: prayer.id, body: prayer.body }; rerenderView(); } }, tx('수정')) : null,
        h('button', {
          class: 'btn btn-ghost btn-danger', type: 'button',
          onclick: () => {
            if (!confirm(`${prayer.mine ? '이' : `${prayer.author}님의`} 기도제목을 삭제할까요? 하트와 댓글도 함께 지워져요.`)) return;
            withBusy(async () => {
              const data = await api('prayer_delete', { body: { id: prayer.id } });
              p.list = p.list.filter((x) => x.id !== prayer.id);
              p.counts = data.counts;
              rerenderView();
              toast('삭제했어요.');
            });
          },
        }, tx('삭제'))));
    }
    const hearts = !prayer.mine ? likeButton(prayer, PRAYER_LIKES)
      : prayer.like_count ? h('span', { class: 'like-static', 'aria-label': `하트 ${prayer.like_count}개` }, icon('heart'), prayer.like_count) : null;
    const full = p.full.has(prayer.id);
    const body = h('p', { class: `note-body note-card-body${full ? '' : ' clamped'}` }, prayer.body);
    const more = h('button', {
      class: 'note-card-more', type: 'button', hidden: !full,
      onclick: () => { if (full) p.full.delete(prayer.id); else p.full.add(prayer.id); rerenderView(); },
    }, full ? tx('접기') : tx('더 보기'));
    if (!full) requestAnimationFrame(() => { if (body.scrollHeight > body.clientHeight + 2) more.hidden = false; });
    return card(state.commentsOpen.has(PRAYER_COMMENTS.key(prayer)), body, more, writer,
      h('div', { class: 'note-foot' }, hearts, commentToggle(prayer, PRAYER_COMMENTS),
        prayer.mine ? h('button', {
          class: 'comment-btn prayer-answer', type: 'button',
          onclick: () => change('prayer_answered', { answered: !prayer.answered_at }, prayer.answered_at ? '기도 중으로 바꿨어요.' : '기도가 응답되었어요. 감사해요!'),
        }, prayer.answered_at ? null : icon('check'), prayer.answered_at ? tx('기도 중으로 되돌리기') : tx('응답받았어요')) : null),
      commentBlock(prayer, PRAYER_COMMENTS));
  }

  const loadingCard = () => h('section', { class: 'card', 'aria-busy': 'true' },
    h('div', { class: 'skeleton lg' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton short' }));

  function meStats(s) {
    const t = s.totals;
    return h('div', { class: 'stack' },
      statTiles([
        [tx('QT 완료'), dayCount(t.checked_days), `말씀 ${t.checked_qts.toLocaleString()}편`],
        [tx('현재 연속'), dayCount(s.streak), s.streak ? '오늘도 이어가요' : null],
        [tx('최장 연속'), dayCount(s.longest_streak)],
        [tx('묵상#n'), t.meditation],
        [tx('감사'), t.thanks],
        [tx('공유한 나눔'), t.shared],
        [tx('하이라이트#n'), t.highlights],
      ]),
      s.calendar ??= doneCalendar(), // kept with these stats: drawing the page again keeps the month
      activityCharts(s));
  }

  // ---------- awards ----------
  // ---------- 내 기록 > 성경 읽기 (QT progress per book) ----------
  // Chapters per book, same order as BOOKS (1,189 in all).
  const BOOK_CHAPTERS = [
    50, 40, 27, 36, 34, 24, 21, 4, 31, 24, 22, 25, 29, 36, 10, 13, 10, 42, 150, 31,
    12, 8, 66, 52, 5, 48, 12, 14, 3, 9, 1, 4, 7, 3, 3, 3, 2, 14, 4,
    28, 16, 24, 21, 28, 16, 16, 13, 6, 6, 4, 4, 5, 3, 6, 4, 3, 1, 13, 5,
    5, 3, 5, 1, 1, 1, 22,
  ];
  const TOTAL_CHAPTERS = BOOK_CHAPTERS.reduce((a, b) => a + b, 0);

  const REF_RANGE = /^\s*(\d{1,3})\s*(장|편)?\s*(?::\s*(\d{1,3}))?(?:\s*절)?(?:\s*[-~–]\s*(\d{1,3})\s*(?:장|편)?(?:\s*:\s*(\d{1,3}))?)?/;

  /**
   * A QT reference → the chapter ranges it covers, as [{ book, from, to }]; [] if no book is named.
   *   "시편 23:1-6" → 시편 23 · "창세기 1:1-2:3" → 창세기 1–2 · "사도행전 2-3장" → 2–3
   *   "레위기 1, 2장" / "시편 1, 2, 3편" / "창세기 1장과 2장" → each chapter
   *   "레위기 27장, 민수기 1장" → both books · "시편 23:1, 5" → 23 only (5 is a verse)
   *   "유다서 1:3-4", "유 3-4" (one-chapter book) → 1. from = 0 when the chapter can't be read.
   */
  function parseReference(ref) {
    const parts = String(ref || '').trim()
      .replace(/([\d장편절])\s*(?:과|와|및)\s+/g, '$1,')
      .split(/\s*[,，;·/]\s*/);
    const out = [];
    let book = 0;
    let verseMode = false; // the last range named a verse ("23:1"), so a bare "5" next is a verse too
    for (const part of parts) {
      let rest = part;
      const named = bookFromReference(part);
      if (named) {
        if (book && !out.some((r) => r.book === book)) out.push({ book, from: 0, to: 0 });
        book = named;
        verseMode = false;
        rest = part.slice([BOOKS[named - 1][0], BOOKS[named - 1][1]].find((c) => part.startsWith(c)).length);
      }
      if (!book) continue;
      const max = BOOK_CHAPTERS[book - 1];
      if (max === 1) {
        if (!out.some((r) => r.book === book)) out.push({ book, from: 1, to: 1 });
        continue;
      }
      const m = rest.match(REF_RANGE);
      if (!m) continue;
      if (!named && verseMode && !m[2] && !m[3]) continue;
      const from = Number(m[1]);
      // "C:V-X" keeps X as a verse of chapter C; "C-X" and "C:V-X:W" end at chapter X.
      const to = m[4] && (!m[3] || m[5]) ? Number(m[4]) : from;
      verseMode = !!(m[3] || m[5]); // "23:1", "23:1-6", "1:1-2:3" all end on a verse
      if (from < 1 || from > max) continue;
      out.push({ book, from, to: Math.min(Math.max(to, from), max) });
    }
    if (book && !out.some((r) => r.book === book)) out.push({ book, from: 0, to: 0 });
    return out;
  }

  /** Completed QT days → per book: QT days, how often each chapter was covered, full reads. */
  function bookProgress(days) {
    const books = BOOKS.map((_, i) => ({ n: i + 1, days: [], counts: new Array(BOOK_CHAPTERS[i] + 1).fill(0) }));
    for (const d of days) {
      // One day can cover several chapters, or even books; count each chapter once per day.
      const seen = new Set();
      for (const r of parseReference(d.reference)) {
        const b = books[r.book - 1];
        if (!seen.has(r.book)) { b.days.push(d); seen.add(r.book); }
        for (let c = r.from; c >= 1 && c <= r.to; c++) {
          if (!seen.has(`${r.book}:${c}`)) { b.counts[c]++; seen.add(`${r.book}:${c}`); }
        }
      }
    }
    for (const b of books) {
      const chapters = b.counts.slice(1);
      b.total = chapters.length;
      b.reads = Math.min(...chapters); // every chapter covered this many times = full reads
      b.reached = chapters.filter((c) => c > 0).length; // chapters ever covered
      b.round = chapters.filter((c) => c > b.reads).length; // progress toward the next full read
    }
    return books;
  }

  const READ_TIERS = ['', 'gold', 'jade', 'royal']; // 1st, 2nd, 3rd+ full read

  // ---------- 완독 축하 ----------
  /**
   * After `date` is completed, celebrate each book it finished: the 완독 count went up (counted:
   * the day is new to 성경 읽기), or it was the book's last open 권별 QT entry (plan) — which may
   * not raise the count, when that day was already done as 오늘 QT.
   */
  async function celebrateBooks(date, { counted = false, plan = false } = {}) {
    const planDone = new Set(!plan ? [] : (state.plan.books || [])
      // Read again while its earlier round was done already: that didn't finish the book just now.
      .filter((b) => b.entries.some((e) => e.dates.includes(date) && e.dates.every((d) => d === date || !state.plan.done[d])) && b.entries.every(entryDone))
      .map((b) => b.n));
    if (!counted && !planDone.size) return;
    let days;
    try { ({ days } = await api('my_books')); } catch { return; } // the completion itself is saved
    const before = bookProgress(counted ? days.filter((d) => d.date !== date) : days);
    // reads > 0: a book whose chapters aren't all entered yet isn't finished.
    const finished = bookProgress(days).filter((b, i) => b.reads > before[i].reads || (planDone.has(b.n) && b.reads > 0));
    if (finished.length) whenNoDialog(() => openBookDone(finished)); // after 나눔·QT 완료 축하, if one is open
  }

  function openBookDone(books) {
    const dlg = $('#done-dialog');
    if (dlg.open) dlg.close();
    dlg.setAttribute('aria-label', '성경 완독 축하');
    const canvas = h('canvas', { class: 'done-confetti', 'aria-hidden': 'true' });
    dlg.replaceChildren(
      h('div', { class: 'done-card' },
        h('p', { class: 'done-kicker' }, '축하해요!'),
        books.map((b) => {
          const [name, abbr] = BOOKS[b.n - 1];
          return h('div', { class: 'done-book' },
            medal(READ_TIERS[Math.min(b.reads, 3)], abbr, b.reads > 1 ? `×${b.reads}` : '완독', { size: 'xl' }),
            h('h2', null, `${name} ${b.reads}회 완독`),
            h('p', { class: 'muted' }, b.total > 1 ? `전체 ${b.total}장을 모두 QT했어요.` : '한 장을 모두 QT했어요.'));
        }),
        h('div', { class: 'done-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => dlg.close() }, tx('확인')),
          h('a', { class: 'btn btn-ghost', href: '#me/books', onclick: () => dlg.close() }, '성경 읽기 기록 보기'))),
      canvas);
    dlg.showModal();
    fireConfetti(canvas);
  }

  // ---------- 나눔 축하 ----------
  // The 1st, 5th and 10th note a member shares, then by tens to 50 and by hundreds to 500 (the server says which,
  // once each): 새싹 → 꽃 → 열매. From 20 on, the 10th's picture and words with the new number.
  const SHARE_CHEERS = {
    1: {
      kicker: '축하해요!', title: '첫 번째 나눔', bursts: 4,
      lines: (name) => [`${name}님, 마음을 나눠 주셔서 고마워요.`, '이 작은 나눔이 누군가에게 힘이 될 거예요.'],
      verse: '두세 사람이 내 이름으로 모인 곳에는 나도 그들 중에 있느니라', ref: '마태복음 18:20',
    },
    5: {
      kicker: '벌써 이만큼 왔어요!', title: '다섯 번째 나눔', bursts: 7,
      lines: (name) => [`${name}님의 꾸준한 나눔이 꽃처럼 피어나고 있어요.`, '함께 읽는 이들에게도 따뜻한 격려가 돼요.'],
      verse: '그러므로 피차 권면하고 서로 덕을 세우기를 너희가 하는 것 같이 하라', ref: '데살로니가전서 5:11',
    },
    10: {
      kicker: '정말 대단해요!', title: '열 번째 나눔', bursts: 11,
      lines: (name) => [`${name}님, 말씀 안에 머문 시간이 열매를 맺었어요.`, '앞으로도 함께 나누며 걸어가요.'],
      verse: '그가 내 안에, 내가 그 안에 거하면 사람이 열매를 많이 맺나니', ref: '요한복음 15:5',
    },
  };

  const shareArt = (step) => `share-${Math.min(step, 10)}`;

  function openShareCheer(step) {
    if (!state.user) return;
    const c = step > 10 ? { ...SHARE_CHEERS[10], title: `${step}번째 나눔` } : SHARE_CHEERS[step];
    if (c) openCheer({ ...c, art: shareArt(step), link: ['#me/notes', '내 나눔 보기'] });
  }

  // ---------- QT 완료 축하 ----------
  // Completions so far, 오늘 QT and 권별 QT together (the server says which step, once each).
  // The picture and words change at 5, 20, 100 and 500; in between only the number does.
  const QT_CHEERS = [
    {
      from: 500, art: 'qt-crown', kicker: '최고예요!', bursts: 16,
      lines: (name) => [`${name}님, 오백 번이나 말씀 앞에 머물렀어요.`, '그 성실한 걸음에 큰 박수를 보내요.'],
      verse: '사람이 떡으로만 살 것이 아니요 하나님의 입으로부터 나오는 모든 말씀으로 살 것이라', ref: '마태복음 4:4',
    },
    {
      from: 100, art: 'qt-summit', kicker: '놀라워요!', bursts: 11,
      lines: (name) => [`${name}님, 말씀과 함께 높은 곳까지 올랐어요.`, '여기까지 온 걸음걸음이 정말 귀해요.'],
      verse: '푯대를 향하여 그리스도 예수 안에서 하나님이 위에서 부르신 부름의 상을 위하여 달려가노라', ref: '빌립보서 3:14',
    },
    {
      from: 20, art: 'qt-bible', kicker: '꾸준함이 빛나요!', bursts: 7,
      lines: (name) => [`${name}님, 말씀이 일상이 되어 가고 있어요.`, '오늘도 말씀을 펼친 마음을 응원해요.'],
      verse: '우리가 선을 행하되 낙심하지 말지니 포기하지 아니하면 때가 이르매 거두리라', ref: '갈라디아서 6:9',
    },
    {
      from: 5, art: 'qt-lamp', kicker: '잘하고 있어요!', bursts: 4,
      lines: (name) => [`${name}님, 말씀의 등불이 환하게 켜졌어요.`, '하루하루 말씀과 걷는 걸음을 응원해요.'],
      verse: '오늘 내가 네게 명하는 이 말씀을 너는 마음에 새기고', ref: '신명기 6:6',
    },
  ];

  const qtCheer = (step) => QT_CHEERS.find((x) => step >= x.from);

  function openQtCheer(step) {
    const c = qtCheer(step);
    if (c && state.user) openCheer({ ...c, title: `QT ${step}번 완료`, link: ['#me', '내 기록 보기'] });
  }

  // ---------- 연속 QT·개근 축하 ----------
  const STREAK_CHEERS = {
    3: {
      kicker: '좋은 출발이에요!', bursts: 4,
      lines: (name) => [`${name}님, 사흘을 이어서 말씀 앞에 머물렀어요.`, '작은 걸음이 습관이 되고 있어요.'],
      verse: '세 겹 줄은 쉽게 끊어지지 아니하느니라', ref: '전도서 4:12',
    },
    7: {
      kicker: '일주일을 채웠어요!', bursts: 7,
      lines: (name) => [`${name}님, 한 주를 온전히 말씀과 함께했어요.`, '새로운 한 주도 함께 걸어가요.'],
      verse: '오직 여호와의 율법을 즐거워하여 그의 율법을 주야로 묵상하는도다', ref: '시편 1:2',
    },
    30: {
      kicker: '정말 대단해요!', bursts: 9,
      lines: (name) => [`${name}님, 한 달 내내 말씀을 펼쳤어요.`, '말씀이 매일의 길을 비춰 주기를 바라요.'],
      verse: '주의 말씀은 내 발에 등이요 내 길에 빛이니이다', ref: '시편 119:105',
    },
    90: {
      kicker: '놀라워요!', bursts: 12,
      lines: (name) => [`${name}님, 한 계절을 말씀 곁에서 보냈어요.`, '깊이 내린 뿌리가 열매를 맺을 거예요.'],
      verse: '그는 시냇가에 심은 나무가 철을 따라 열매를 맺으며', ref: '시편 1:3',
    },
    365: {
      kicker: '최고예요!', bursts: 16,
      lines: (name) => [`${name}님, 일 년을 하루같이 말씀과 함께했어요.`, '그 성실한 걸음에 큰 박수를 보내요.'],
      verse: '너희 안에서 착한 일을 시작하신 이가 그리스도 예수의 날까지 이루실 줄을 우리는 확신하노라', ref: '빌립보서 1:6',
    },
  };
  const MONTH_CHEER = {
    kicker: '한 달을 가득 채웠어요!', bursts: 9,
    lines: (name) => [`${name}님, 이달의 모든 날을 말씀과 함께했어요.`, '새로운 달도 함께 시작해요.'],
    verse: '이것들이 아침마다 새로우니 주의 성실하심이 크시도소이다', ref: '예레미야애가 3:23',
  };
  const YEAR_CHEER = {
    kicker: '한 해를 가득 채웠어요!', bursts: 16,
    lines: (name) => [`${name}님, 한 해의 모든 날을 말씀과 함께했어요.`, '그 걸음 하나하나가 정말 귀해요.'],
    verse: '주의 은택으로 한 해를 관 씌우시니', ref: '시편 65:11',
  };

  /** The biggest of the badges just earned, or null: the 3-day one, back every 3 days, only its first time. */
  function topAward(list) {
    const size = (a) => (a.type === 'year' ? 1000 : a.type === 'month' ? 31 : Number(a.value));
    return (list || []).filter((a) => a.type !== 'streak' || a.value !== '3' || a.count === 1)
      .sort((a, b) => size(b) - size(a))[0] || null;
  }

  function celebrateAwards(list) {
    const top = topAward(list);
    if (top) whenNoDialog(() => openAwardCheer(top, list));
  }

  /** a: the badge to celebrate; list: all earned with it. */
  function openAwardCheer(a, list = []) {
    if (!state.user) return;
    const [y, m] = parts(a.value);
    const [c, badge] = a.type === 'year' ? [YEAR_CHEER, medal('year', a.value, '개근', { size: 'xl' })]
      : a.type === 'month' ? [MONTH_CHEER, medal('month', `${m}월`, String(y), { size: 'xl' })]
        : [STREAK_CHEERS[a.value], medal(STREAK_TIERS[a.value], a.value, '일', { size: 'xl' })];
    const also = list.filter((x) => x !== a).map((x) => AWARD_NAMES[x.type](x.value));
    openCheer({
      ...c, badge, title: AWARD_NAMES[a.type](a.value), link: ['#me/awards', '내 배지 보기'],
      note: [a.count > 1 ? `${a.count}번째 달성` : '', also.length ? `함께 받은 배지: ${also.join(', ')}` : ''].filter(Boolean),
    });
  }

  /** The card these celebrations share, with fireworks over it. */
  function openCheer(c) {
    const dlg = $('#done-dialog');
    if (dlg.open) dlg.close();
    dlg.setAttribute('aria-label', `${c.title} 축하`);
    const canvas = h('canvas', { class: 'done-confetti', 'aria-hidden': 'true' });
    dlg.replaceChildren(
      h('div', { class: 'done-card share-cheer' },
        h('p', { class: 'done-kicker' }, c.kicker),
        c.badge || h('img', { class: 'share-cheer-art', src: `assets/${c.art}.svg`, alt: '', width: 176, height: 176 }),
        h('h2', null, c.title),
        (c.note || []).map((line) => h('p', { class: 'share-cheer-note' }, line)),
        c.lines(state.user.name).map((line) => h('p', { class: 'share-cheer-line' }, line)),
        h('p', { class: 'share-cheer-verse' }, c.verse, h('small', null, c.ref)),
        h('div', { class: 'done-actions' },
          h('button', { class: 'btn btn-primary', type: 'button', onclick: () => dlg.close() }, tx('확인')),
          // Opened again from Awards, 내 배지 보기 would lead nowhere.
          c.link[0] === location.hash ? null : h('a', { class: 'btn btn-ghost', href: c.link[0], onclick: () => dlg.close() }, c.link[1]))),
      canvas);
    dlg.showModal();
    fireworks(canvas, c.bursts);
  }

  /** Shells rise from below and burst near the top, one after another; none with reduced motion. */
  function fireworks(canvas, count) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { canvas.remove(); return; }
    const GAP = 0.32; // seconds between shells
    const RISE = 0.55;
    const LIFE = 1.5;
    const W = innerWidth;
    const H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const g = canvas.getContext('2d');
    const colors = ['#f4c542', '#ff6b7f', '#5fd08f', '#6fb7e8', '#b9a2f0', '#ffffff'];
    const radius = Math.min(W, H) * 0.34;
    const shells = Array.from({ length: count }, (_, i) => ({
      x: W * (i % 2 ? 0.62 + Math.random() * 0.3 : 0.08 + Math.random() * 0.3), // left and right of the card in turn
      y: H * (0.1 + Math.random() * 0.24),
      at: i * GAP,
      colors: [colors[(i + 2) % 6], colors[i % 5]],
      sparks: Array.from({ length: 46 }, (__, k) => {
        const angle = (k / 46) * 2 * Math.PI + Math.random() * 0.1;
        const reach = radius * (k % 2 ? 1 : 0.6) * (0.9 + Math.random() * 0.2); // two rings
        return { dx: Math.cos(angle) * reach, dy: Math.sin(angle) * reach };
      }),
    }));
    const end = (count - 1) * GAP + RISE + LIFE;
    const spread = (s) => 1 - Math.exp(-3.2 * s);
    const line = (x0, y0, x1, y1) => { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
    const t0 = performance.now();
    const frame = (now) => {
      const t = (now - t0) / 1000;
      if (!canvas.isConnected || t > end) { canvas.remove(); return; }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      g.lineCap = 'round';
      for (const b of shells) {
        const s = t - b.at;
        if (s < 0 || s > RISE + LIFE) continue;
        if (s < RISE) {
          const left = (1 - s / RISE) ** 2;
          const y = b.y + (H - b.y) * left;
          g.globalAlpha = 0.9;
          g.strokeStyle = b.colors[1];
          g.lineWidth = 3;
          line(b.x, y + 34 * left + 6, b.x, y);
          continue;
        }
        const q = s - RISE;
        const head = spread(q);
        const tail = spread(Math.max(0, q - 0.09));
        const fall = 42 * q * q;
        g.globalAlpha = Math.max(0, 1 - (q / LIFE) ** 2);
        g.lineWidth = 2.6;
        b.sparks.forEach((p, k) => {
          g.strokeStyle = b.colors[k % 2];
          line(b.x + p.dx * tail, b.y + p.dy * tail + fall * 0.85, b.x + p.dx * head, b.y + p.dy * head + fall);
        });
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  /** A short burst from both lower corners; none for people who prefer reduced motion. */
  function fireConfetti(canvas) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) { canvas.remove(); return; }
    const LIFE = 2800;
    const W = innerWidth;
    const H = innerHeight;
    const dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const g = canvas.getContext('2d');
    const colors = ['#f4c542', '#e0475b', '#4fae7b', '#6fb7e8', '#b9a2f0', '#ffffff'];
    const bits = Array.from({ length: 140 }, (_, i) => {
      const left = i % 2 === 0;
      const angle = (50 + Math.random() * 35) * (Math.PI / 180);
      const speed = H * (0.9 + Math.random() * 0.75); // px/s, so it fills any screen height
      return {
        x: left ? 0 : W, y: H * 0.8,
        vx: Math.cos(angle) * speed * (left ? 1 : -1) * Math.min(1, W / H + 0.15), vy: -Math.sin(angle) * speed,
        w: 6 + Math.random() * 6, h: 4 + Math.random() * 5, spin: Math.random() * 12 - 6,
        delay: Math.floor(i / 2) % 2 ? 350 : 0, color: colors[i % colors.length],
      };
    });
    const t0 = performance.now();
    const frame = (now) => {
      const t = now - t0;
      if (!canvas.isConnected || t > LIFE + 350) { canvas.remove(); return; }
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, W, H);
      for (const b of bits) {
        const s = (t - b.delay) / 1000;
        if (s < 0) continue;
        const drag = (1 - Math.exp(-1.6 * s)) / 1.6;
        g.save();
        g.globalAlpha = Math.max(0, Math.min(1, (LIFE / 1000 - s) / 0.7));
        g.translate(b.x + b.vx * drag, b.y + b.vy * drag + 0.28 * H * s * s);
        g.rotate(b.spin * s);
        g.scale(1, Math.cos(b.spin * s * 1.7)); // flutter
        g.fillStyle = b.color;
        g.fillRect(-b.w / 2, -b.h / 2, b.w, b.h);
        g.restore();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  function progressRing(value, max, label) {
    const r = 22;
    const c = 2 * Math.PI * r;
    const pct = max ? value / max : 0;
    const span = document.createElement('span');
    span.className = 'ring';
    span.innerHTML = `<svg viewBox="0 0 56 56" aria-hidden="true"><circle class="ring-track" cx="28" cy="28" r="${r}"/>`
      + (pct > 0 ? `<circle class="ring-value" cx="28" cy="28" r="${r}" stroke-dasharray="${(c * pct).toFixed(2)} ${c.toFixed(2)}" transform="rotate(-90 28 28)"/>` : '')
      + '</svg>';
    span.append(h('span', { class: 'ring-label' }, label));
    return span;
  }

  const timesRead = (n) => (DICT ? `${n}×` : `${n}회`);

  function meBooks(data) {
    const books = bookProgress(data.days);
    const sel = state.me.bookSel;
    const doneBooks = books.filter((b) => b.reads > 0).length;
    const touched = books.filter((b) => b.days.length).length;
    const reached = books.reduce((n, b) => n + b.reached, 0);
    const counted = books.reduce((n, b) => n + b.days.length, 0);

    const badge = (b) => {
      const name = bookLabel(b.n);
      const abbr = bookAbbr(b.n);
      const status = b.reads
        ? `${tx('완독')} ${timesRead(b.reads)}${b.round ? ` · ${b.round}/${b.total}${koOnly('장')}` : ''}`
        : (b.reached ? `${b.reached}/${b.total}${koOnly('장')}` : koOnly('아직 없음') || '–');
      const art = b.reads
        ? h('span', { class: 'book-medal-wrap' }, medal(READ_TIERS[Math.min(b.reads, 3)], abbr, b.reads > 1 ? `×${b.reads}` : tx('완독#m'), { size: 'sm' }),
          b.round ? progressRing(b.round, b.total, '') : null)
        : progressRing(b.reached, b.total, abbr);
      return h('li', null, h('button', {
        class: `book-badge${b.reads ? ' done' : ''}${b.days.length ? '' : ' untouched'}${sel === b.n ? ' selected' : ''}`,
        type: 'button',
        'aria-pressed': String(sel === b.n),
        'aria-label': `${name}: ${b.reads ? `완독 ${b.reads}회, ` : ''}${b.reached}/${b.total}장 도달, QT ${b.days.length}일`,
        onclick: () => { state.me.bookSel = sel === b.n ? 0 : b.n; renderMe(); if (state.me.bookSel) $('#book-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); },
      }, art, h('span', { class: 'book-badge-name' }, name), h('span', { class: 'book-badge-sub' }, status)));
    };

    const sections = TESTAMENTS.map((t) => {
      const first = t.groups[0][1];
      const last = t.groups[t.groups.length - 1][2];
      const part = books.slice(first - 1, last);
      return h('section', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { class: 'card-title' }, `${t.label}${DICT ? ' ·' : ''} ${part.length}${koOnly('권')}`),
          h('span', { class: 'count-pill' }, `${tx('완독')} ${part.filter((b) => b.reads).length}${koOnly('권')}`)),
        t.groups.map(([label, from, to]) => h('div', { class: 'kb-group' },
          h('h3', null, label),
          h('ul', { class: 'book-badges' }, books.slice(from - 1, to).map(badge)))));
    });

    const unmatched = data.days.filter((d) => !parseReference(d.reference).length).length;
    return h('div', { class: 'stack' },
      statTiles([
        ['완독한 책', `${doneBooks}권`, '모든 장을 QT로 완료'],
        ['도달한 장', `${reached.toLocaleString()}장`, `성경 ${TOTAL_CHAPTERS.toLocaleString()}장 중 ${Math.floor((reached / TOTAL_CHAPTERS) * 1000) / 10}%`],
        ['QT한 책', `${touched}권`, '66권 중'],
        [tx('권별 QT'), dayCount(counted), '본문 범위가 있는 완료일'],
      ]),
      sel ? bookDetail(books[sel - 1]) : null,
      h('p', { class: 'muted small books-help' },
        'QT 완료한 날의 본문 범위로 책과 장을 계산해요. 책의 모든 장을 한 번씩 QT하면 완독 배지가 완성되고, 다시 모든 장을 채우면 2회, 3회로 늘어나요. 배지를 누르면 장별 기록을 볼 수 있어요.'
        + (unmatched ? ` (책을 알 수 없는 본문 범위 ${unmatched}일은 제외)` : '')),
      ...sections);
  }

  function bookDetail(b) {
    const name = bookLabel(b.n);
    const level = (c) => (c === 0 ? 0 : Math.min(3, c)); // 0 none · 1 once · 2 twice · 3 three+ times
    const recent = b.days.slice(-5).reverse();
    return h('section', { class: 'card book-detail', id: 'book-detail', 'aria-label': `${name} 장별 기록` },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, name),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('닫기'), onclick: () => { state.me.bookSel = 0; renderMe(); } }, icon('close'))),
      statTiles([
        [tx('완독'), timesRead(b.reads)],
        ['도달한 장', `${b.reached}/${b.total}장`],
        [b.reads ? `${b.reads + 1}회차 진행` : '1회차 진행', `${b.round}/${b.total}장`],
        ['QT', dayCount(b.days.length)],
      ]),
      h('div', { class: 'chapter-grid', role: 'list', 'aria-label': '장별 QT 횟수' },
        b.counts.slice(1).map((c, i) => h('span', {
          class: `chapter l${level(c)}`, role: 'listitem',
          title: `${i + 1}장: ${c ? `${c}회` : '아직 없음'}`,
          'aria-label': `${i + 1}장 ${c ? `${c}회` : '아직 없음'}`,
        }, String(i + 1)))),
      h('div', { class: 'chapter-legend', 'aria-hidden': 'true' },
        h('span', null, h('i', { class: 'chapter l0' }), '아직 없음'),
        h('span', null, h('i', { class: 'chapter l1' }), '1회'),
        h('span', null, h('i', { class: 'chapter l2' }), '2회'),
        h('span', null, h('i', { class: 'chapter l3' }), '3회 이상')),
      recent.length ? h('div', { class: 'book-recent' },
        h('h3', null, '최근 QT'),
        h('ul', null, recent.map((d) => h('li', null,
          h('a', { href: `#${d.date}` }, h('span', { class: 'muted' }, formatFullDay(d.date)), ' ', d.reference))))) : null);
  }

  const STREAK_TIERS = { 3: 'bronze', 7: 'silver', 30: 'gold', 90: 'jade', 365: 'royal' };

  function medal(tier, main, sub, { size = '' } = {}) {
    return h('span', { class: `medal medal-${tier}${size ? ` medal-${size}` : ''}`, 'aria-hidden': 'true' },
      h('span', { class: 'medal-main' }, main), sub ? h('span', { class: 'medal-sub' }, sub) : null);
  }

  function progressBar(value, max, label) {
    const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
    return h('div', { class: 'award-progress' },
      h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': max, 'aria-valuenow': value, 'aria-label': label },
        h('span', { style: `width:${pct}%` })),
      h('span', { class: 'award-progress-text' }, label));
  }

  /** A badge in Awards: tapping it shows its celebration again. */
  function badgeButton(name, open, ...children) {
    return h('button', { class: 'badge-open', type: 'button', 'aria-label': `${name} 축하 화면 다시 보기`, onclick: open }, ...children);
  }

  /** 나눔·QT 완료 badges: the steps reached, each with its celebration's picture. */
  function stepBadges(title, b, art, name, open) {
    const next = b.steps.find((s) => !b.earned.includes(s));
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, title), h('span', { class: 'count-pill' }, `${b.earned.length}개`)),
      next ? progressBar(b.count, next, `${next}번 배지까지 ${next - b.count}번 (지금 ${b.count}번)`)
        : h('p', { class: 'muted small' }, `모든 배지를 받았어요! (지금 ${b.count.toLocaleString()}번)`),
      b.earned.length ? h('ul', { class: 'step-badges' }, b.earned.map((s) => h('li', { class: 'step-badge' }, badgeButton(name(s), () => open(s),
        h('img', { src: `assets/${art(s)}.svg`, alt: '', width: 64, height: 64 }),
        h('b', null, String(s)))))) : h('p', { class: 'muted small' }, '아직 받은 배지가 없어요.'));
  }

  function meAwards(a) {
    const again = (type, value, count, badge) => badgeButton(AWARD_NAMES[type](value), () => openAwardCheer({ type, value, count }), badge);
    const streakCards = a.streak_badges.filter((b) => b.count > 0).map((b) => h('li', { class: 'award' },
      again('streak', String(b.days), b.count, medal(STREAK_TIERS[b.days], b.days, '일')),
      h('div', { class: 'award-body' },
        h('strong', { class: 'award-name' }, `${b.days}일 연속 QT`),
        h('span', { class: 'award-count' }, `× ${b.count.toLocaleString()}회 달성`),
        h('span', { class: 'award-meta' }, `최근 ${formatFullDay(b.last_at)}`),
        progressBar(b.progress, b.days, a.streak.current ? `다음 달성까지 ${b.days - b.progress}일` : `${b.days}일 연속하면 달성`))));
    const nextStreak = a.streak_badges.find((b) => !b.count); // the smallest badge not earned yet

    const mp = a.month_progress;
    const [mpY, mpM] = parts(mp.ym);
    const yp = a.year_progress;
    const monthChips = a.months.length
      ? h('ul', { class: 'chip-medals' }, a.months.map((ym) => {
        const [y, m] = parts(ym);
        return h('li', null, again('month', ym, 1, medal('month', `${m}월`, String(y), { size: 'sm' })), h('span', null, `${y}년 ${m}월`));
      }))
      : h('p', { class: 'muted small' }, '아직 개근한 달이 없어요. 한 달 동안 매일 QT를 완료하면 받을 수 있어요.');
    const yearChips = a.years.length
      ? h('ul', { class: 'chip-medals' }, a.years.map((y) => h('li', null, again('year', y, 1, medal('year', y, '개근', { size: 'sm' })), h('span', null, `${y}년`))))
      : h('p', { class: 'muted small' }, '1년 365일 모두 QT를 완료하면 받을 수 있어요.');

    const earnedTotal = a.streak_badges.reduce((n, b) => n + b.count, 0) + a.months.length + a.years.length
      + a.share_badges.earned.length + a.qt_badges.earned.length;
    return h('div', { class: 'stack' },
      statTiles([
        [tx('받은 배지'), `${earnedTotal.toLocaleString()}${koOnly('개')}`],
        [tx('현재 연속'), dayCount(a.streak.current)],
        [tx('최장 연속'), dayCount(a.streak.longest)],
        ['개근한 달', `${a.months.length}개월`],
      ]),
      earnedTotal ? h('p', { class: 'muted small' }, '배지를 누르면 축하 화면을 다시 볼 수 있어요.') : null,
      stepBadges('나눔 배지', a.share_badges, shareArt, (s) => `${s}번째 나눔`, openShareCheer),
      stepBadges('QT 완료 배지', a.qt_badges, (s) => qtCheer(s).art, (s) => `QT ${s}번 완료`, openQtCheer),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { class: 'card-title' }, '연속 QT 배지'),
          h('span', { class: 'muted small' }, '실제로 QT를 완료한 날 기준이에요. 연속한 날수만큼 반복해서 받아요. 예: 9일 연속이면 3일 배지 3회')),
        nextStreak ? progressBar(nextStreak.progress, nextStreak.days, `${nextStreak.days}일 연속 배지까지 ${nextStreak.days - nextStreak.progress}일 (지금 ${a.streak.current}일 연속)`) : null,
        streakCards.length ? h('ul', { class: 'award-grid' }, streakCards) : h('p', { class: 'muted small' }, '아직 받은 배지가 없어요.')),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '월 개근 배지'), h('span', { class: 'count-pill' }, `${a.months.length}개`)),
        progressBar(mp.checked, mp.days, `${mpY}년 ${mpM}월 진행 ${mp.checked} / ${mp.days}일`),
        monthChips),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '연 개근 배지'), h('span', { class: 'count-pill' }, `${a.years.length}개`)),
        progressBar(yp.checked, yp.days, `${yp.year}년 진행 ${yp.checked} / ${yp.days}일`),
        yearChips));
  }

  function meNotes() {
    const filter = h('div', { class: 'seg', role: 'group', 'aria-label': '종류 필터' },
      [['', tx('전체')], ['meditation', tx('묵상')], ['thanks', tx('감사')]].map(([k, label]) => h('button', {
        type: 'button',
        'aria-pressed': String(state.me.notesKind === k),
        onclick: async () => {
          state.me.notesKind = k;
          state.me.notes = null;
          renderMe();
          try { await loadMyNotes(true, true); } catch (e) { toast(e.message); state.me.notes = []; }
          renderMe();
        },
      }, label)));
    const notes = state.me.notes;
    const phone = PHONE.matches;
    notesObserver?.disconnect();
    notesObserver = null;
    const cards = notes.length
      ? h('ul', { class: `note-cards${phone ? ' is-feed' : ''}` }, notes.map((n) => noteCard(n, !phone)))
      : h('p', { class: 'muted empty-pad' }, '아직 작성한 기록이 없어요. 오늘의 말씀을 읽고 첫 묵상을 남겨 보세요.');
    const kindLabel = { meditation: '묵상', thanks: '감사' }[state.me.notesKind] || '묵상·감사';
    const exportBar = notes.length ? h('div', { class: 'export-bar' },
      h('span', { class: 'muted small' }, `${kindLabel} 기록 전체를 파일로 받기`),
      h('div', { class: 'export-actions' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => downloadNotes('xlsx', e.currentTarget) }, icon('download'), tx('엑셀 (.xlsx)')),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: (e) => downloadNotes('docx', e.currentTarget) }, icon('download'), tx('워드 (.docx)')))) : null;

    let footer = null;
    if (notes.length && phone) {
      // Phone: the next cards load by themselves as the end comes near.
      const loadMore = async () => {
        state.me.notesLoading = true;
        try { await loadMyNotes(false); state.me.notesError = ''; } catch (e) { state.me.notesError = e.message; } finally { state.me.notesLoading = false; }
        renderMe();
      };
      if (state.me.notesMore && state.me.notesError) {
        // Don't keep retrying on its own after a failure: let the member try again.
        footer = h('div', { class: 'note-feed-end' }, h('p', { class: 'muted small' }, state.me.notesError),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: loadMore }, '다시 불러오기'));
      } else if (state.me.notesMore) {
        footer = h('p', { class: 'muted small note-feed-end', 'aria-live': 'polite' }, '기록을 더 불러오는 중…');
        notesObserver = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting) && !state.me.notesLoading) loadMore();
        }, { rootMargin: '800px 0px' });
        requestAnimationFrame(() => { if (footer.isConnected) notesObserver?.observe(footer); });
      } else if (notes.length > 3) {
        footer = h('p', { class: 'muted small note-feed-end' }, `기록 ${notes.length.toLocaleString()}개를 모두 봤어요`);
      }
    } else if (notes.length) {
      footer = pager(state.me.notesPage || 1, Math.ceil((state.me.notesTotal || notes.length) / (state.me.notesPageSize || 20)), async (p) => {
        try { await loadMyNotes(false, true, p); } catch (e) { toast(e.message); return; }
        renderMe();
        $('#notes-card')?.scrollIntoView({ block: 'start' });
        window.scrollBy(0, -70);
      });
    }
    const total = state.me.notesTotal;
    return h('div', { class: 'stack' }, reactedCard(), h('section', { class: 'card', id: 'notes-card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, tx('묵상·감사 기록'), total ? h('span', { class: 'muted small notes-total' }, `${total.toLocaleString()}${koOnly('개')}`) : null),
        filter),
      exportBar,
      cards,
      footer));
  }

  /** One 묵상·감사 as a card. In the web grid a long one is cut short, with 더 보기. */
  function noteCard(n, clamp) {
    const body = h('p', { class: `note-body note-card-body${clamp ? ' clamped' : ''}` }, n.body);
    const more = clamp ? h('button', { class: 'note-card-more', type: 'button', hidden: true }, tx('더 보기')) : null;
    if (more) {
      more.addEventListener('click', () => {
        const open = body.classList.toggle('clamped');
        more.textContent = open ? tx('더 보기') : tx('접기');
      });
      requestAnimationFrame(() => { if (body.scrollHeight > body.clientHeight + 2) more.hidden = false; });
    }
    // Title: the passage and the day it was written ("레위기 1, 2장 - 2026. 12. 17. (목)").
    const day = h('span', { class: 'nowrap' }, formatFullDay(localDate(n.created_at))); // the date never splits over two lines
    return h('li', { class: `note-card kind-card-${n.kind}` },
      h('a', { class: 'note-card-title', href: noteHref(n) }, n.reference ? `${n.reference} - ` : null, day),
      h('div', { class: 'note-card-head' },
        h('span', { class: `kind kind-${n.kind}` }, KINDS[n.kind]?.label ?? n.kind),
        // The QT it belongs to, when that isn't the day it was written.
        otherDayQt(n.date, n.created_at),
        reactionMarks(n)),
      body,
      more,
      h('div', { class: 'note-meta note-card-foot' },
        visibilityBadge(n),
        likeCount(n),
        n.is_public && n.comment_count ? h('span', { class: 'comment-static', 'aria-label': `댓글 ${n.comment_count}개` }, icon('comment'), n.comment_count) : null,
        h('time', { class: 'note-card-time' }, formatStamp(n.created_at))));
  }

  /** ‹ 1 2 3 … 9 › — the first, last and nearby pages, with … for the gaps. */
  function pager(page, pages, go) {
    if (pages <= 1) return null;
    const nums = [...new Set([1, pages, page - 2, page - 1, page, page + 1, page + 2])].filter((p) => p >= 1 && p <= pages).sort((a, b) => a - b);
    const items = [];
    nums.forEach((p, i) => {
      if (i && p - nums[i - 1] > 1) items.push(h('span', { class: 'pager-gap', 'aria-hidden': 'true' }, '…'));
      items.push(h('button', {
        type: 'button', class: `pager-num${p === page ? ' active' : ''}`, 'aria-current': p === page ? 'page' : null,
        'aria-label': `${p}쪽`, onclick: () => p !== page && go(p),
      }, String(p)));
    });
    return h('nav', { class: 'pager', 'aria-label': '쪽 이동' },
      h('button', { type: 'button', class: 'pager-step', 'aria-label': '이전 쪽', disabled: page <= 1, onclick: () => go(page - 1) }, icon('left')),
      items,
      h('button', { type: 'button', class: 'pager-step', 'aria-label': '다음 쪽', disabled: page >= pages, onclick: () => go(page + 1) }, icon('right')));
  }

  /** "♥ +3" (new hearts, givers not shown) and "댓글 +1" (see 받은 댓글) on a note of mine. */
  function reactionMarks(n) {
    if (!n.new_likes && !n.new_comments) return null;
    return h('span', { class: 'react-marks' },
      n.new_likes ? h('span', { class: 'react-new react-heart', 'aria-label': `새 하트 ${n.new_likes}개` }, icon('heart'), `+${n.new_likes}`) : null,
      n.new_comments ? h('a', { class: 'react-new react-comment', href: '#me/comments', 'aria-label': `새 댓글 ${n.new_comments}개, 받은 댓글 보기` }, icon('comment'), `+${n.new_comments}`) : null);
  }

  /** Notes with new hearts or comments since I last looked, latest reaction first. */
  function reactedCard() {
    const rows = state.me.reacted || [];
    if (!rows.length) return null;
    const hearts = rows.reduce((t, n) => t + n.new_likes, 0);
    const comments = rows.reduce((t, n) => t + n.new_comments, 0);
    const summary = [hearts ? `새 하트 ${hearts}개` : '', comments ? `새 댓글 ${comments}개` : ''].filter(Boolean).join(' · ');
    return h('section', { class: 'card reacted', 'aria-label': '새 반응이 있는 나눔' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, icon('bell'), '새 반응'),
        h('span', { class: 'muted small' }, summary)),
      h('ul', { class: 'history' }, rows.map((n) => h('li', { class: 'history-item' },
        h('div', { class: 'history-head' },
          h('a', { class: 'history-date', href: noteHref(n) }, formatFullDay(localDate(n.created_at))),
          n.reference ? h('span', { class: 'muted' }, n.reference) : null,
          otherDayQt(n.date, n.created_at)),
        h('div', { class: 'note-meta' },
          h('span', { class: `kind kind-${n.kind}` }, KINDS[n.kind]?.label ?? n.kind),
          reactionMarks(n)),
        h('p', { class: 'note-body reacted-body' }, n.body)))));
  }

  /** 내 기록 > 받은 댓글: others' comments on my shared notes, newest first; new ones marked. */
  // ---------- 내 기록 > 메시지 수신함 (weekly reports, 공지 and 오버레이 공지) ----------
  async function loadInbox() {
    const week = state.me.report;
    if (!week) {
      const data = await api('my_reports');
      // One list, newest first; a 공지 goes by the key n<id>, an 오버레이 공지 by o<id>, where a report has its week.
      state.me.reports = [...data.reports, ...(data.notices || []).map((n) => ({ ...n, notice: true, week: `n${n.id}` })),
        ...(data.overlays || []).map((o) => ({ ...o, notice: true, week: `o${o.id}` }))]
        .sort((a, b) => (a.at < b.at ? 1 : -1));
      state.me.reportView = null;
      return;
    }
    if (state.me.reportView?.week === week) return;
    state.me.reportView = null;
    if (week[0] === 'o') { // already shown over the app, so never "new"
      state.me.reportView = { ...await api('my_overlay', { params: { id: week.slice(1) } }), notice: true, week };
      return;
    }
    const r = week[0] === 'n'
      ? { ...await api('my_notice', { params: { id: week.slice(1) } }), notice: true, week }
      : await api('my_report', { params: { week } });
    state.me.reportView = r;
    const row = state.me.reports?.find((x) => x.week === week);
    if (row) row.is_new = false;
    setAlerts({ reports: r.new_reports });
  }

  const reportRange = (from, to) => `${Number(from.slice(5, 7))}월 ${Number(from.slice(8))}일 ~ ${Number(to.slice(5, 7))}월 ${Number(to.slice(8))}일`;

  function noticeView(n) {
    const body = h('div', { class: 'md notice-body' }, renderMarkdown(n.body));
    // Links into this app stay in this window (the installed app would open a browser).
    for (const a of body.querySelectorAll('a[href]')) if (a.origin === location.origin && a.hash) a.removeAttribute('target');
    const inApp = n.link?.startsWith('#');
    return h('section', { class: 'card inbox-view' },
      h('div', { class: 'inbox-view-head' },
        h('a', { class: 'btn btn-ghost btn-sm', href: '#me/inbox' }, '← 목록'),
        h('div', null,
          h('h2', { class: 'card-title' }, n.title),
          h('p', { class: 'muted small' }, `공지 · ${formatStamp(n.at)}`))),
      n.image ? h('img', { class: 'notice-art', src: n.image, alt: '' }) : null,
      body,
      n.link ? h('a', { class: 'btn btn-primary btn-block notice-go', href: n.link === '#' ? `#${state.today}` : n.link, target: inApp ? null : '_blank', rel: inApp ? null : 'noopener noreferrer' }, n.link_label || '바로 가기') : null);
  }

  function meInbox() {
    const r = state.me.reportView;
    if (state.me.report) {
      if (!r) return loadingCard();
      if (r.notice) return noticeView(r);
      const frame = h('iframe', { class: 'report-frame inbox-frame', title: r.title, sandbox: 'allow-same-origin' }); // no scripts; same origin only so its height can be read
      frame.addEventListener('load', () => {
        try { frame.style.height = `${frame.contentDocument.documentElement.scrollHeight + 4}px`; } catch { /* keep the default height */ }
      });
      frame.srcdoc = r.html;
      return h('section', { class: 'card inbox-view' },
        h('div', { class: 'inbox-view-head' },
          h('a', { class: 'btn btn-ghost btn-sm', href: '#me/inbox' }, '← 목록'),
          h('div', null,
            h('h2', { class: 'card-title' }, r.title),
            h('p', { class: 'muted small' }, `${reportRange(r.week, r.to)} · ${formatStamp(r.at)} 도착`))),
        frame);
    }
    const rows = state.me.reports;
    if (!rows) return loadingCard();
    const list = rows.length ? h('ul', { class: 'inbox-list' }, rows.map((m) => h('li', null,
      h('a', { class: `inbox-item${m.is_new ? ' is-new' : ''}`, href: `#me/inbox/${m.week}` },
        m.image ? h('img', { class: 'inbox-pic', src: m.image, alt: '', loading: 'lazy' })
          : h('span', { class: 'inbox-icon', 'aria-hidden': 'true' }, icon(m.notice ? 'bell' : 'mail')),
        h('span', { class: 'inbox-main' },
          h('span', { class: 'inbox-title' }, m.title, m.is_new ? newMark('row-new') : null),
          h('span', { class: 'muted small' }, m.notice ? '공지' : `주간 묵상 리포트 · ${reportRange(m.week, m.to)}`)),
        h('time', { class: 'muted small inbox-time', datetime: m.at.replace(' ', 'T') }, formatStamp(m.at))))))
      : h('p', { class: 'muted empty-pad' }, '아직 받은 메시지가 없어요. 공지와 주간 묵상 리포트가 이곳에 차곡차곡 쌓여요.');
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, tx('메시지 수신함'))),
      h('p', { class: 'muted small received-intro' }, '공지와 매주 일요일 아침에 받은 주간 묵상 리포트예요. 누르면 전체 내용을 볼 수 있어요.'),
      list);
  }

  function meComments() {
    const rows = state.me.comments;
    const open = (c) => { state.commentsOpen.add(c.note_id); };
    const list = rows.length ? h('ul', { class: 'history' }, rows.map((c) => h('li', { class: `history-item received${c.is_new ? ' is-new' : ''}` },
      h('div', { class: 'history-head' },
        h('a', { class: 'history-date', href: noteHref(c), onclick: () => open(c) }, formatFullDay(localDate(c.note_created_at))),
        c.reference ? h('span', { class: 'muted' }, c.reference) : null,
        otherDayQt(c.date, c.note_created_at)),
      h('a', { class: 'received-note', href: noteHref(c), onclick: () => open(c) },
        h('span', { class: `kind kind-${c.kind}` }, KINDS[c.kind]?.label ?? c.kind),
        h('span', { class: 'received-note-text' }, c.note_body)),
      h('div', { class: 'comment-meta' },
        h('strong', { class: 'comment-author' }, c.author),
        h('time', { datetime: c.created_at.replace(' ', 'T') }, formatStamp(c.created_at)),
        c.is_new ? newMark('row-new') : null),
      h('p', { class: 'comment-body' }, c.body))))
      : h('p', { class: 'muted empty-pad' }, '아직 받은 댓글이 없어요. 묵상·감사를 "공유"로 남기면 다른 회원들이 댓글로 마음을 나눌 수 있어요.');
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, tx('받은 댓글'))),
      h('p', { class: 'muted small received-intro' }, '내가 공유한 나눔에 달린 댓글이에요. 누르면 그 나눔으로 가서 답글을 달 수 있어요.'),
      list,
      state.me.commentsMore ? moreButton(async () => { await loadMyComments(false); renderMe(); }) : null);
  }

  /** Download all my notes (current kind filter) as an Excel or Word file. */
  function downloadNotes(format, btn) {
    const params = { format };
    if (state.me.notesKind) params.kind = state.me.notesKind;
    return downloadFile('export_notes', params, btn, `BibleQT_기록.${format}`);
  }

  /** Fetch an export route and save the response as a file (errors come back as JSON). */
  async function downloadFile(route, extra, btn, fallbackName) {
    btn.disabled = true;
    try {
      const params = new URLSearchParams({ r: route, ...extra });
      const res = await fetch(`${API_URL}?${params}`, { credentials: 'same-origin', headers: tzHeader() });
      if (!res.ok) {
        let message = '파일을 만들지 못했어요.';
        try { message = (await res.json()).error || message; } catch { /* not JSON */ }
        throw new Error(message);
      }
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = disposition.match(/filename\*=UTF-8''([^;]+)/);
      const name = match ? decodeURIComponent(match[1]) : fallbackName;
      const url = URL.createObjectURL(await res.blob());
      const a = h('a', { href: url, download: name, hidden: true });
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      toast('파일을 내려받았어요.');
    } catch (e) {
      toast(e.message);
    } finally {
      btn.disabled = false;
    }
  }

  let hlObserver = null;

  /** 내 기록 > 하이라이트: cards, newest first; the next 20 load as the end comes near. */
  function meHighlights() {
    const hls = state.me.highlights;
    hlObserver?.disconnect();
    hlObserver = null;
    const cards = hls.length
      ? h('ul', { class: 'hl-cards' }, hls.map(hlCard))
      : h('p', { class: 'muted empty-pad' }, '아직 하이라이트가 없어요. 말씀 본문에서 마음에 닿는 구절을 눌러 보세요.');
    const exportBar = hls.length ? h('div', { class: 'export-bar' },
      h('span', { class: 'muted small' }, '하이라이트한 구절 전체를 파일로 받기'),
      h('div', { class: 'export-actions' },
        [['xlsx', tx('엑셀 (.xlsx)')], ['docx', tx('워드 (.docx)')]].map(([format, label]) => h('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: (e) => downloadFile('export_highlights', { format }, e.currentTarget, `BibleQT_하이라이트.${format}`),
        }, icon('download'), label)))) : null;

    let footer = null;
    if (hls.length) {
      const loadMore = async () => {
        state.me.hlLoading = true;
        try { await loadMyHighlights(false); state.me.hlError = ''; } catch (e) { state.me.hlError = e.message; } finally { state.me.hlLoading = false; }
        renderMe();
      };
      if (state.me.hlMore && state.me.hlError) {
        footer = h('div', { class: 'note-feed-end' }, h('p', { class: 'muted small' }, state.me.hlError),
          h('button', { class: 'btn btn-sm', type: 'button', onclick: loadMore }, '다시 불러오기'));
      } else if (state.me.hlMore) {
        footer = h('p', { class: 'muted small note-feed-end', 'aria-live': 'polite' }, '하이라이트를 더 불러오는 중…');
        hlObserver = new IntersectionObserver((entries) => {
          if (entries.some((e) => e.isIntersecting) && !state.me.hlLoading) loadMore();
        }, { rootMargin: '800px 0px' });
        requestAnimationFrame(() => { if (footer.isConnected) hlObserver?.observe(footer); });
      } else if (hls.length > 6) {
        footer = h('p', { class: 'muted small note-feed-end' }, `하이라이트 ${hls.length.toLocaleString()}개를 모두 봤어요`);
      }
    }
    const total = state.me.hlTotal;
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, DICT ? tx('하이라이트#n') : '내 하이라이트', total ? h('span', { class: 'muted small notes-total' }, `${total.toLocaleString()}${koOnly('개')}`) : null)),
      exportBar,
      cards,
      footer);
  }

  /** One highlighted verse as a card: where it is, the verse in marker, the QT it came from. */
  function hlCard(hl) {
    const href = noteHref(hl);
    return h('li', { class: 'hl-card' },
      h('div', { class: 'hl-card-head' },
        h('a', { class: 'hl-card-ref', href }, icon('marker'), verseLabel(hl.reference, hl.verse) || formatDay(hl.date)),
        h('button', {
          class: 'hl-card-del', type: 'button', title: tx('삭제'), 'aria-label': `${verseLabel(hl.reference, hl.verse)} 하이라이트 삭제`,
          onclick: () => deleteHighlight(hl),
        }, icon('close'))),
      h('blockquote', { class: 'hl-card-text' }, h('span', { class: 'hl-mark' }, hl.text)),
      h('div', { class: 'hl-card-foot' },
        h('a', { class: 'hl-card-qt', href }, `${formatDay(hl.date)} QT`, hl.title ? h('span', { class: 'muted' }, ` · ${hl.title}`) : null),
        h('time', { class: 'hl-card-time', datetime: hl.created_at.replace(' ', 'T') }, formatStamp(hl.created_at))));
  }

  function moreButton(load) {
    const btn = h('button', {
      class: 'btn btn-block more-list',
      type: 'button',
      onclick: async () => {
        btn.disabled = true;
        try { await load(); } catch (e) { toast(e.message); btn.disabled = false; }
      },
    }, tx('더 보기'));
    return btn;
  }

  function deleteHighlight(hl) {
    if (!confirm('이 하이라이트를 삭제할까요?')) return;
    return withBusy(async () => {
      await api('highlight_delete', { body: { id: hl.id } });
      state.me.highlights = state.me.highlights.filter((x) => x.id !== hl.id);
      if (state.me.hlTotal) state.me.hlTotal--;
      if (state.day?.date === hl.date) state.day.highlights = state.day.highlights.filter((x) => x.line !== hl.line);
      renderMe();
      toast('삭제했어요.');
    });
  }

  // ---------- admin page ----------
  const ADMIN_TABS = [
    ['overview', '개요', '#admin'],
    ['visits', '접속 통계', '#admin/visits'],
    ['youtube', 'YouTube', '#admin/youtube'],
    ['members', '회원 관리', '#admin/members'],
    ['groups', '공동체', '#admin/groups'],
    ['notice', '공지 보내기', '#admin/notice'],
    ['overlay', '오버레이 공지', '#admin/overlay'],
    ['report', '주간 리포트', '#admin/report'],
    ['hosting', '호스팅', '#admin/hosting'],
  ];
  const ADMIN_SOURCES = {
    overview: ['stats', 'admin_stats'],
    visits: ['visits', 'admin_visits'],
    youtube: ['youtube', 'admin_youtube'],
    members: ['members', 'admin_members'],
    groups: ['groups', 'admin_groups'],
    hosting: ['hosting', 'admin_hosting'],
    report: ['report', 'admin_report'],
    notice: ['notice', 'admin_notices'],
    overlay: ['overlay', 'admin_overlays'],
  };

  async function openAdmin(tab = state.admin.tab) {
    state.admin.tab = tab;
    if (!state.user) { requireLoginPage('관리'); return; }
    if (!state.user.is_admin) {
      pageShell('관리', null, h('section', { class: 'card empty-state' }, h('p', null, '관리자만 볼 수 있는 페이지예요.')));
      return;
    }
    const [key, route] = ADMIN_SOURCES[tab];
    state.admin.error = '';
    renderAdmin();
    try {
      // Always refetch so numbers are current when switching tabs.
      state.admin[key] = await api(route, tab === 'overview' ? { params: periodParams() }
        : tab === 'visits' ? { params: periodParams(state.admin.visitPeriod) } : {});
    } catch (e) {
      state.admin.error = e.message;
    }
    if (state.view === 'admin' && state.admin.tab === tab) renderAdmin();
  }

  function adminShell(...content) {
    const tabs = h('nav', { class: 'page-tabs', 'aria-label': '관리 메뉴' },
      ADMIN_TABS.map(([k, label, href]) => h('a', { href, class: state.admin.tab === k ? 'active' : null, 'aria-current': state.admin.tab === k ? 'page' : null }, label)));
    const subtitle = { members: '회원 계정 관리', groups: '나눔을 함께 보는 공동체와 소속 회원', hosting: 'Cafe24 호스팅 용량과 트래픽', report: '선택한 회원에게 매주 보내는 묵상 리포트 메일', notice: '모든 회원에게 보내는 앱 알림과 메시지', overlay: '앱을 열면 회원마다 한 번 보이는 공지' }[state.admin.tab] || '회원 활동 통계 (관리자 계정 제외)';
    pageShell('관리', subtitle, scrollTabs(tabs), ...content);
  }

  // Counts (num) are for the chosen period; the dates are always as they are.
  const USER_COLUMNS = [
    { key: 'name', label: '이름' },
    { key: 'push_on', label: '알림', flag: true },
    { key: 'created_at', label: '가입일', fmt: formatDateShort },
    { key: 'last_seen_at', label: '최근 접속', fmt: formatDateShort },
    { key: 'last_active_at', label: '최근 활동', fmt: formatDateShort },
    { key: 'visit_days', label: '접속일', num: true },
    { key: 'done_days', label: '완료한 날', num: true },
    { key: 'checked', label: '오늘 QT', num: true },
    { key: 'plan_done', label: '권별 QT', num: true },
    { key: 'meditation', label: '묵상', num: true },
    { key: 'thanks', label: '감사', num: true },
    { key: 'shared', label: '공유', num: true },
    { key: 'highlights', label: '하이라이트', num: true },
    { key: 'comments', label: '댓글', num: true },
    { key: 'likes_received', label: '받은 좋아요', num: true },
    { key: 'likes_given', label: '누른 좋아요', num: true },
  ];
  const ACTIVITY_COLUMNS = USER_COLUMNS.filter((c) => c.num && c.key !== 'visit_days' && c.key !== 'likes_received');

  // ---------- 사용자별 활동: period ----------
  const PERIODS = [['today', '오늘'], ['7', '최근 7일'], ['30', '최근 30일'], ['all', '전체'], ['custom', '기간 지정']];

  function periodParams(p = state.admin.period) {
    if (p.key === 'custom') return { from: p.from, to: p.to };
    return { period: p.key };
  }

  async function loadUserActivity(period) {
    const before = state.admin.period;
    state.admin.period = period;
    state.admin.periodLoading = true;
    renderAdmin();
    try {
      const data = await api('admin_user_activity', { params: periodParams(period) });
      if (state.admin.stats) Object.assign(state.admin.stats, { users: data.users, period: data.period });
    } catch (e) {
      state.admin.period = before;
      toast(e.message);
    } finally {
      state.admin.periodLoading = false;
      renderAdmin();
    }
  }

  /** "12.8 ~ 12.14 (7일)", "12.14 하루", "전체 기간" */
  function periodText(p) {
    if (!p?.from) return '전체 기간';
    if (p.from === p.to) return `${formatDateShort(p.from)} 하루`;
    const days = Math.round((Date.parse(p.to) - Date.parse(p.from)) / 86400000) + 1;
    return `${formatDateShort(p.from)} ~ ${formatDateShort(p.to)} (${days}일)`;
  }

  const VISIT_PERIODS = [['today', '오늘'], ['7', '최근 7일'], ['30', '최근 30일'], ['90', '최근 90일'], ['365', '최근 365일'], ['custom', '기간 지정']];

  async function loadVisits(period) {
    const before = state.admin.visitPeriod;
    state.admin.visitPeriod = period;
    state.admin.visitLoading = true;
    renderAdmin();
    try {
      state.admin.visits = await api('admin_visits', { params: periodParams(period) });
    } catch (e) {
      state.admin.visitPeriod = before;
      toast(e.message);
    } finally {
      state.admin.visitLoading = false;
      renderAdmin();
    }
  }

  // What a period bar sets: its choices, where its state is kept, and how to load another period.
  const ACTIVITY_PERIOD = { label: '활동 기간', periods: PERIODS, cur: 'period', busy: 'periodLoading', open: 'customOpen', load: loadUserActivity };
  const VISITS_PERIOD = { label: '접속 통계 기간', periods: VISIT_PERIODS, cur: 'visitPeriod', busy: 'visitLoading', open: 'visitCustomOpen', load: loadVisits };

  function periodBar(served, of = ACTIVITY_PERIOD) {
    const cur = state.admin[of.cur];
    const busy = state.admin[of.busy];
    const seg = h('div', { class: 'seg period-seg', role: 'group', 'aria-label': of.label },
      of.periods.map(([k, label]) => h('button', {
        type: 'button',
        disabled: busy,
        'aria-pressed': String(k === 'custom' ? cur.key === 'custom' || state.admin[of.open] : cur.key === k && !state.admin[of.open]),
        onclick: () => {
          if (k === 'custom') { state.admin[of.open] = true; renderAdmin(); return; }
          state.admin[of.open] = false;
          if (k !== cur.key) of.load({ key: k, from: '', to: '' }); else renderAdmin();
        },
      }, label)));
    let custom = null;
    if (state.admin[of.open] || cur.key === 'custom') {
      const today = served?.to && served.key !== 'all' ? served.to : state.today;
      const from = h('input', { type: 'date', class: 'period-date', 'aria-label': '시작일', max: today, value: cur.from || served?.from || addDays(today, -29) });
      const to = h('input', { type: 'date', class: 'period-date', 'aria-label': '종료일', max: today, value: cur.to || served?.to || today });
      custom = h('form', {
        class: 'period-custom',
        onsubmit: (e) => {
          e.preventDefault();
          if (!from.value || !to.value) { toast('시작일과 종료일을 골라 주세요.'); return; }
          const [a, b] = from.value <= to.value ? [from.value, to.value] : [to.value, from.value];
          state.admin[of.open] = false;
          of.load({ key: 'custom', from: a, to: b });
        },
      }, from, h('span', { class: 'muted' }, '~'), to,
      h('button', { class: 'btn btn-sm btn-primary', type: 'submit', disabled: busy }, '조회'));
    }
    return h('div', { class: 'period-bar' }, seg, custom);
  }

  function renderAdmin() {
    if (state.view !== 'admin' || !state.user?.is_admin) return;
    const tab = state.admin.tab;
    if (state.admin.error) {
      adminShell(h('section', { class: 'card empty-state' }, h('p', null, state.admin.error),
        h('button', { class: 'btn', type: 'button', onclick: () => openAdmin(tab) }, '다시 시도')));
      return;
    }
    const data = state.admin[ADMIN_SOURCES[tab][0]];
    if (!data) { adminShell(loadingCard()); return; }
    if (tab === 'visits') { adminShell(...adminVisits(data)); return; }
    if (tab === 'youtube') { adminShell(...adminYouTube(data)); return; }
    if (tab === 'members') { adminShell(adminMembers(data.members)); return; }
    if (tab === 'groups') { adminShell(...adminGroups(data)); return; }
    if (tab === 'hosting') { adminShell(...adminHosting(data)); return; }
    if (tab === 'report') { adminShell(...adminReport(data)); return; }
    if (tab === 'notice') { adminShell(...adminNotice(data)); return; }
    if (tab === 'overlay') { adminShell(...adminOverlay(data)); return; }
    const s = data;
    const t = s.totals;
    const daily = (key) => s.daily.map((d) => {
      const [, m, dd] = parts(d.date);
      return { label: `${m}/${dd}`, full: formatDay(d.date), value: d[key] };
    });
    adminShell(
      statTiles([
        ['가입자', `${t.users.toLocaleString()}명`, t.admins ? `관리자 ${t.admins}명 제외` : null],
        ['최근 7일 활동', `${t.active_7.toLocaleString()}명`],
        ['최근 30일 활동', `${t.active_30.toLocaleString()}명`],
        ['묵상·감사 기록', t.notes, `공유 ${t.shared.toLocaleString()}`],
        ['QT 완료 체크', t.checks],
        ['하이라이트', t.highlights],
        ['좋아요', t.likes, `성경 지식 ${t.likes_kb.toLocaleString()} · 최근 7일 ${t.likes_7.toLocaleString()}`],
      ]),
      h('div', { class: 'chart-grid-2' },
        h('div', { class: 'card' }, barChart({ title: '일별 활동 사용자 (최근 30일)', unit: '명', data: daily('active_users'), labelEvery: 7 })),
        h('div', { class: 'card' }, barChart({ title: '일별 작성된 기록 (최근 30일)', unit: '개', data: daily('notes'), labelEvery: 7 }))),
      topLikedCard(s.top_liked || []),
      usersTable(s.users));
  }

  function topLikedCard(notes) {
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, '좋아요를 많이 받은 나눔'),
        h('span', { class: 'muted small' }, '회원이 누른 좋아요만, 공유 중인 글만 집계해요.')),
      notes.length === 0
        ? h('p', { class: 'muted' }, '아직 좋아요를 받은 나눔이 없어요.')
        : h('ol', { class: 'top-liked' }, notes.map((n) => h('li', null,
          h('span', { class: 'like-static top-liked-count', 'aria-label': `좋아요 ${n.likes}개` }, icon('heart'), n.likes),
          h('div', { class: 'top-liked-body' },
            h('div', { class: 'note-meta' },
              h('span', { class: 'author' }, n.author),
              h('span', { class: `kind kind-${n.kind}` }, KINDS[n.kind]?.label ?? n.kind),
              h('a', { href: `#${n.date}` }, formatFullDay(localDate(n.created_at))),
              otherDayQt(n.date, n.created_at)),
            h('p', { class: 'top-liked-text' }, n.body))))));
  }

  const dailySeries = (daily, key) => daily.map((d) => {
    const [, m, dd] = parts(d.date);
    return { label: `${m}/${dd}`, full: formatDay(d.date), value: d[key] };
  });

  /** "2026.12.8": with the year, for periods that can span two. */
  const formatDateYear = (date) => parts(date).join('.');

  /** Bars of 접속 통계, each a day, a week or a month (the first and last may be cut by the period). */
  const visitSeries = (v, key) => v.series.map((d) => {
    const [y, m, dd] = parts(d.date);
    return {
      label: v.unit === 'month' ? `${String(y).slice(2)}.${m}` : `${m}/${dd}`,
      full: d.date === d.to ? formatDay(d.date) : `${formatDateYear(d.date)} ~ ${formatDateYear(d.to)}`,
      value: d[key],
    };
  });

  /** Share of a whole, as labelled single-hue bars (identity is carried by the text label). */
  function shareBars(title, rows) {
    const total = rows.reduce((n, r) => n + r.value, 0);
    return h('figure', { class: 'chart' },
      h('figcaption', { class: 'chart-title' }, title),
      h('ul', { class: 'share-bars' }, rows.map((r) => {
        const pct = total ? Math.round((r.value / total) * 100) : 0;
        return h('li', null,
          h('span', { class: 'share-label' }, r.label),
          h('span', { class: 'share-track' }, h('span', { style: `width:${pct}%` })),
          h('span', { class: 'share-value' }, `${pct}%`, h('small', null, ` ${r.value.toLocaleString()}회`)));
      })),
      total ? null : h('p', { class: 'muted small' }, '아직 데이터가 없어요.'));
  }

  function adminVisits(v) {
    const t = v.totals;
    const p = v.period;
    const days = Math.round((Date.parse(p.to) - Date.parse(p.start)) / 86400000) + 1;
    const by = { day: '일별', week: '주별', month: '월별' }[v.unit];
    const bars = v.series.length;
    const labelEvery = bars <= 8 ? 1 : v.unit === 'day' && bars <= 35 ? 7 : Math.ceil(bars / 5);
    const osTotal = Object.values(v.oses).reduce((n, x) => n + x, 0);
    return [
      h('section', { class: 'card visit-period' },
        periodBar(p, VISITS_PERIOD),
        h('p', { class: 'muted small', 'aria-live': 'polite' }, state.admin.visitLoading ? '불러오는 중…'
          : `${formatDateYear(p.start)} ~ ${formatDateYear(p.to)} (${days.toLocaleString()}일)`
            + (p.start > p.from ? ' · 방문 기록을 시작한 날부터 보여요' : ''))),
      statTiles([
        ['오늘 방문자', `${t.today_visitors.toLocaleString()}명`, `방문 ${t.today_visits.toLocaleString()}회`],
        ['최근 7일 방문자', `${t.visitors_7.toLocaleString()}명`],
        ['선택한 기간 방문자', `${t.visitors.toLocaleString()}명`, `방문 ${t.visits.toLocaleString()}회`],
        ['기간 중 로그인 접속', `${t.members.toLocaleString()}명`, '회원 중 접속한 사람'],
      ]),
      h('div', { class: 'chart-grid-2' },
        h('div', { class: 'card' }, barChart({ title: `${by} 방문자`, unit: '명', data: visitSeries(v, 'visitors'), labelEvery })),
        h('div', { class: 'card' }, barChart({ title: `${by} 로그인 회원 접속`, unit: '명', data: visitSeries(v, 'members'), labelEvery }))),
      h('div', { class: 'card' }, barChart({
        title: '시간대별 방문',
        unit: '회',
        data: v.hours.map((n, hr) => ({ label: `${hr}시`, full: `${hr}시~${hr + 1}시`, value: n })),
        labelEvery: 6,
        anchorStart: true,
      })),
      h('div', { class: 'chart-grid-2' },
        h('div', { class: 'card' }, shareBars('기기별 방문', [
          { label: '스마트폰', value: v.devices.mobile },
          { label: '태블릿', value: v.devices.tablet },
          { label: 'PC', value: v.devices.desktop },
        ])),
        h('div', { class: 'card' }, shareBars('OS별 방문', [
          { label: 'iOS', value: v.oses.ios },
          { label: 'Android', value: v.oses.android },
          { label: 'Windows', value: v.oses.windows },
          { label: 'Mac', value: v.oses.mac },
          { label: '기타', value: v.oses.other },
        ]),
        v.os_unknown ? h('p', { class: 'muted small os-note' },
          `OS를 기록하기 전의 방문 ${v.os_unknown.toLocaleString()}회는 빠져 있어요.`
          + (osTotal && v.os_since ? ` (${formatDateYear(v.os_since)}부터 기록)` : '')) : null)),
      v.anonymous ? countryCard(v.anonymous, p) : null,
      h('p', { class: 'muted small' }, '방문은 브라우저당 30분에 한 번만 셉니다. IP 주소는 저장하지 않고(국가만 기록), OS는 이름만 기록해요(iPad는 iOS). 검색엔진 봇과 관리자 계정(관리자가 로그인했던 브라우저 포함)의 방문은 제외합니다. 국가 정보: IP Geolocation by DB-IP (db-ip.com, CC BY 4.0).'),
    ];
  }

  const regionNames = (() => {
    try { return new Intl.DisplayNames(['ko'], { type: 'region' }); } catch { return null; }
  })();

  function countryName(code) {
    if (!code || code === 'ZZ') return '알 수 없음';
    try { return regionNames?.of(code) || code; } catch { return code; }
  }

  function countryFlag(code) {
    if (!/^[A-Z]{2}$/.test(code || '') || code === 'ZZ') return '🌐';
    return String.fromCodePoint(...[...code].map((c) => 0x1F1E6 + c.charCodeAt(0) - 65));
  }

  /** Not-signed-in visitors by country in the chosen period. */
  function countryCard(a, period) {
    const total = a.countries.reduce((n, r) => n + r.visitors, 0);
    const known = a.countries.filter((r) => r.country !== 'ZZ').length;
    const since = a.since && a.since > period.start ? ` (${formatDateYear(a.since)}부터 집계)` : '';
    const body = a.countries.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'data-table country-table' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, '국가'),
          h('th', { scope: 'col', class: 'num' }, '방문자'),
          h('th', { scope: 'col' }, '비율'),
          h('th', { scope: 'col', class: 'num' }, '방문'))),
        h('tbody', null, a.countries.map((r) => {
          const pct = total ? (r.visitors / total) * 100 : 0;
          return h('tr', null,
            h('td', null, h('span', { class: 'country-cell' },
              h('span', { class: 'country-flag', 'aria-hidden': 'true' }, countryFlag(r.country)),
              h('span', null, countryName(r.country)),
              r.country !== 'ZZ' ? h('span', { class: 'muted small' }, r.country) : null)),
            h('td', { class: 'num' }, h('strong', null, r.visitors.toLocaleString())),
            h('td', null, h('span', { class: 'country-share' },
              h('span', { class: 'share-track' }, h('span', { style: `width:${Math.max(pct, 1).toFixed(1)}%` })),
              h('span', { class: 'muted small' }, `${pct < 1 && pct > 0 ? '<1' : Math.round(pct)}%`))),
            h('td', { class: 'num' }, r.visits.toLocaleString()));
        }))))
      : h('p', { class: 'muted empty-pad' }, '이 기간에는 비로그인 방문 기록이 없어요.');
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, `비로그인 방문자 국가별${since}`),
        h('span', { class: 'muted small' },
          `${a.visitors.toLocaleString()}명(방문 ${a.visits.toLocaleString()}회) · ${known}개 국가`)),
      body);
  }

  // ---------- 관리 > 호스팅 ----------
  /** 1,234,567 bytes → "1.2MB"; KB under 1MB; MB all the way up, as the Cafe24 plan says (1,400MB). */
  function formatBytes(n) {
    const mb = n / 1048576;
    if (mb >= 100) return `${Math.round(mb).toLocaleString()}MB`;
    if (mb >= 1) return `${mb.toFixed(1)}MB`;
    return `${Math.round(n / 1024).toLocaleString()}KB`;
  }

  /** Used / limit as a bar: amber from 80%, red from 95%. */
  function usageMeter(label, used, limit, note) {
    const pct = limit ? (used / limit) * 100 : 0;
    const level = pct >= 95 ? ' is-danger' : pct >= 80 ? ' is-warn' : '';
    const shown = pct > 0 && pct < 0.1 ? '<0.1' : pct < 10 ? pct.toFixed(1) : Math.round(pct);
    return h('div', { class: `usage${level}` },
      h('div', { class: 'usage-head' },
        h('span', { class: 'usage-label' }, label),
        h('span', { class: 'usage-pct' }, `${shown}%`)),
      h('div', {
        class: 'usage-track', role: 'meter', 'aria-label': label,
        'aria-valuemin': '0', 'aria-valuemax': String(limit), 'aria-valuenow': String(Math.min(used, limit)),
        'aria-valuetext': `${formatBytes(used)} / ${formatBytes(limit)}`,
      }, h('span', { style: `width:${Math.min(100, Math.max(pct, used > 0 ? 0.6 : 0)).toFixed(2)}%` })),
      h('div', { class: 'usage-foot' },
        h('span', null, h('strong', null, formatBytes(used)), ` / ${formatBytes(limit)}`),
        h('span', { class: 'muted' }, `남은 용량 ${formatBytes(Math.max(0, limit - used))}`)),
      note ? h('p', { class: 'muted small usage-note' }, note) : null);
  }

  function adminHosting(d) {
    const { disk, traffic } = d;
    const today = traffic.today;
    const pieces = [...disk.parts].filter((p) => p.bytes > 0).sort((a, b) => b.bytes - a.bytes);
    const avg7 = traffic.daily.slice(-8, -1).reduce((t, x) => t + x.bytes, 0) / 7;
    const peak = traffic.daily.reduce((m, x) => (x.bytes > m.bytes ? x : m), traffic.daily[0]);
    const mb = (b) => Math.round((b / 1048576) * 10) / 10;
    const since = traffic.since && traffic.since > traffic.daily[0].date ? `${formatDateShort(traffic.since)}부터 측정` : null;
    return [
      d.instance === 'staging' ? h('p', { class: 'card muted small' }, '스테이징 화면이에요. 용량은 호스팅 계정 전체, 트래픽은 스테이징에서 측정한 것만 보여요.') : null,
      h('div', { class: 'chart-grid-2' },
        h('section', { class: 'card' },
          h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '하드 용량')),
          usageMeter('사용 중 / 제공 용량', disk.used, disk.limit),
          h('ul', { class: 'usage-parts' }, pieces.map((p) => h('li', null,
            h('span', null, p.label),
            h('span', { class: 'usage-part-bar' }, h('span', { style: `width:${disk.used ? Math.max(1, (p.bytes / disk.used) * 100).toFixed(1) : 0}%` })),
            h('strong', null, formatBytes(p.bytes))))),
          h('p', { class: 'muted small' }, '서버에서 직접 잰 값이에요 (홈 폴더 전체). 제공 용량 1,400MB는 요금제 기준이에요.')),
        h('section', { class: 'card' },
          h('div', { class: 'card-head' },
            h('h2', { class: 'card-title' }, '오늘 트래픽'),
            h('span', { class: 'badge badge-muted' }, '추정치')),
          usageMeter(`오늘(${formatDateShort(today.date)}) 사용 / 하루 제공량`, today.bytes, traffic.limit),
          statTiles([
            ['최근 7일 평균', formatBytes(avg7), '오늘 제외'],
            ['30일 중 최대', formatBytes(peak.bytes), peak.bytes ? formatDateShort(peak.date) : null],
            ['오늘 보고 수', today.reports, '브라우저가 보낸 측정'],
          ]),
          h('p', { class: 'muted small' },
            '방문자 브라우저가 이 사이트에서 실제로 받은 양을 더한 추정치예요. 캐시된 파일은 거의 0으로, YouTube 등 다른 사이트는 세지 않아요. ',
            '검색엔진 봇·링크 미리보기는 빠지므로 Cafe24 실제 수치보다 조금 작을 수 있어요. 하루 제공량 4,000MB는 요금제 기준이며 매일 0시(KST)에 초기화돼요.'))),
      h('div', { class: 'card' }, barChart({
        title: `일별 트래픽 추정 (최근 30일${since ? `, ${since}` : ''})`,
        unit: 'MB',
        data: traffic.daily.map((x) => {
          const [, m, dd] = parts(x.date);
          return { label: `${m}/${dd}`, full: formatDay(x.date), value: mb(x.bytes) };
        }),
        labelEvery: 7,
      })),
      h('p', { class: 'muted small' }, '정확한 수치는 ', h('a', { href: 'https://hosting.cafe24.com/', target: '_blank', rel: 'noopener' }, 'Cafe24 호스팅 관리'), '에서 확인할 수 있어요.'),
    ];
  }

  // ---------- 관리 > 공지 보내기 ----------
  const NOTICE_DRAFT = 'bibleqt:notice-draft';
  const NOTICE_FIELDS = ['title', 'body', 'link', 'link_label'];

  /** A server stamp or Date → the value a datetime-local input takes, in this device's time. */
  function localInputValue(d) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function adminNotice(data) {
    const a = data.audience;
    const waiting = data.notices.filter((n) => n.scheduled_at);
    const sent = data.notices.filter((n) => !n.scheduled_at);
    // values.id: a waiting notice being changed (gone from the list = sent or called off meanwhile).
    const draft = readDraft(NOTICE_DRAFT)?.values || {};
    const editing = waiting.find((n) => n.id === draft.id) || null;
    const err = h('p', { class: 'form-error', role: 'alert' });
    const when = h('input', { type: 'datetime-local', name: 'when', id: 'f-notice-when', 'aria-label': '보낼 날짜와 시간', value: draft.when || '', min: localInputValue(new Date()) });
    const later = h('input', { type: 'radio', name: 'timing', value: 'later', checked: !!draft.when });
    const nowRadio = h('input', { type: 'radio', name: 'timing', value: 'now', checked: !draft.when });
    const whenRow = h('div', { class: 'notice-when' }, when, h('span', { class: 'hint' }, '이 기기의 시간 기준이에요. 몇 분 늦게 도착할 수 있어요.'));
    const form = h('form', { class: 'form' },
      editing ? h('div', { class: 'draft-notice', role: 'status' }, h('span', null, h('strong', null, '예약한 공지를 수정하고 있어요.'), ` (${formatStamp(editing.scheduled_at)} 예약)`),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { clearDraft(NOTICE_DRAFT); renderAdmin(); } }, '수정 그만하기')) : null,
      field('제목', h('input', { type: 'text', name: 'title', id: 'f-notice-title', maxlength: 60, required: true, value: draft.title || '', placeholder: '예: 성탄절, 마태복음 1장을 함께 묵상해요' }), '알림에 굵게 보이는 글이에요. 짧을수록 잘 보여요.'),
      commentaryField(draft.body || '', { name: 'body', id: 'f-notice-body', label: '내용', tall: 'tall', hint: `알림에는 앞부분만 서식 없이 보이고, 누르면 서식이 적용된 전체 내용이 열려요. ${COMMENTARY_HINT}` }),
      field('버튼 링크 (선택)', h('input', { type: 'text', name: 'link', id: 'f-notice-link', maxlength: 500, inputmode: 'url', autocomplete: 'off', value: draft.link || '', placeholder: 'https://bibleqt.org/#plan/40/2028-05-20' }), '보여 주고 싶은 BibleQT 화면을 열고 주소를 복사해 붙여 넣으세요. 내용 아래에 큰 버튼으로 보여요.'),
      field('버튼 이름 (선택)', h('input', { type: 'text', name: 'link_label', id: 'f-notice-label', maxlength: 30, value: draft.link_label || '', placeholder: '바로 가기' })),
      h('fieldset', { class: 'notice-timing' },
        h('legend', null, '보내는 시간'),
        h('label', { class: 'check-row' }, nowRadio, ' 지금 보내기'),
        h('label', { class: 'check-row' }, later, ' 예약하기'),
        whenRow),
      err);
    const collect = () => Object.fromEntries(NOTICE_FIELDS.map((f) => [f, form.elements[f].value.trim()]));
    const testBtn = h('button', { class: 'btn', type: 'button' }, '내 기기로 테스트');
    const sendBtn = h('button', { class: 'btn btn-primary', type: 'submit' });
    const sync = () => {
      whenRow.hidden = !later.checked;
      when.required = later.checked;
      sendBtn.textContent = later.checked ? (editing ? '예약 수정하기' : '예약하기') : '모든 회원에게 보내기';
    };
    sync();
    form.addEventListener('input', () => {
      if (later.checked && !when.value) { // start from the next full hour
        const d = new Date(Date.now() + 3600e3);
        d.setMinutes(0);
        when.value = localInputValue(d);
      }
      sync();
      const values = { ...collect(), ...(later.checked ? { when: when.value } : {}), ...(editing ? { id: editing.id } : {}) };
      if (editing || NOTICE_FIELDS.some((f) => values[f])) writeDraft(NOTICE_DRAFT, { values, at: Date.now() }); else clearDraft(NOTICE_DRAFT);
    });
    const submit = async (test) => {
      if (test) when.required = false; // a test goes out now, whatever the time says
      const valid = form.reportValidity();
      sync();
      if (!valid) return;
      const at = !test && later.checked ? new Date(when.value) : null;
      if (at && !(at > new Date())) { err.textContent = '예약 시간은 지금보다 뒤로 정해 주세요.'; return; }
      const who = `회원 ${a.members}명의 메시지 수신함으로 보내고, 알림을 켠 ${a.push_members}명에게는 바로 알림이 가요.`;
      if (at && !confirm(`${at.toLocaleString('ko-KR', { dateStyle: 'full', timeStyle: 'short' })}에 보내도록 예약할까요?\n보내기 전까지 수정하거나 취소할 수 있어요.`)) return;
      if (!test && !at && !confirm(`${who}\n보낸 알림은 취소할 수 없어요. 보낼까요?`)) return;
      err.textContent = '';
      testBtn.disabled = sendBtn.disabled = true;
      try {
        const r = await api('admin_notice_send', { body: { ...collect(), test, ...(test ? {} : { id: editing?.id ?? null, send_at: at ? Math.floor(at / 1000) : null }) } });
        if (test) {
          toast(r.sent ? `내 기기 ${r.sent}대로 테스트 알림을 보냈어요.` : '테스트 알림을 보내지 못했어요. 알림을 껐다가 다시 켜 주세요.');
          return;
        }
        clearDraft(NOTICE_DRAFT);
        if (at) {
          toast(`${formatStamp(r.scheduled_at)}에 보내도록 예약했어요.`);
        } else {
          toast(`공지를 보냈어요. (알림 전송 ${r.sent}/${r.devices}대)`);
          setAlerts({ reports: r.new_reports });
        }
        openAdmin('notice');
      } catch (e) {
        err.textContent = e.message;
      } finally {
        testBtn.disabled = sendBtn.disabled = false;
      }
    };
    testBtn.onclick = () => submit(true);
    form.addEventListener('submit', (e) => { e.preventDefault(); submit(false); });
    form.append(h('div', { class: 'form-actions' }, testBtn, h('span', { class: 'spacer' }), sendBtn));

    const remove = async (n) => {
      if (!confirm(n.scheduled_at ? `"${n.title}" 공지의 예약을 취소하고 지울까요?`
        : `"${n.title}" 공지를 모든 회원의 메시지 수신함에서 지울까요?\n이미 도착한 알림은 회수되지 않아요.`)) return;
      try {
        const r = await api('admin_notice_delete', { body: { id: n.id } });
        if (editing?.id === n.id) clearDraft(NOTICE_DRAFT);
        toast(n.scheduled_at ? '예약을 취소했어요.' : '공지를 지웠어요.');
        setAlerts({ reports: r.new_reports });
        openAdmin('notice');
      } catch (e) { toast(e.message); }
    };
    const edit = (n) => {
      const d = readDraft(NOTICE_DRAFT)?.values;
      if (d && d.id !== n.id && !confirm('쓰고 있던 공지를 지우고 이 예약을 수정할까요?')) return;
      const { y, m, d: day, hm } = localParts(n.scheduled_at);
      writeDraft(NOTICE_DRAFT, { values: { ...Object.fromEntries(NOTICE_FIELDS.map((f) => [f, n[f]])), id: n.id, when: `${y}-${pad(m)}-${pad(day)}T${hm}` }, at: Date.now() });
      renderAdmin();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const list = (rows, meta) => h('ul', { class: 'notice-sent' }, rows.map((n) => h('li', null,
      h('details', null,
        h('summary', null, h('strong', null, n.title), h('span', { class: 'muted small' }, meta(n))),
        h('div', { class: 'md notice-body' }, renderMarkdown(n.body)),
        n.link ? h('p', { class: 'muted small' }, `버튼: ${n.link_label || '바로 가기'} → ${n.link}`) : null,
        h('div', { class: 'notice-actions' },
          n.scheduled_at ? h('button', { class: 'btn btn-sm', type: 'button', onclick: () => edit(n) }, '수정') : null,
          h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => remove(n) }, n.scheduled_at ? '예약 취소' : '삭제'))))));
    return [
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, editing ? '예약한 공지 수정' : '새 공지')),
        h('p', { class: 'muted small notice-audience' }, `회원 ${a.members}명 모두의 내 기록 > 메시지 수신함에 남고, 알림을 켠 ${a.push_members}명(기기 ${a.devices}대)에게는 바로 알림이 가요.`),
        form),
      waiting.length ? h('section', { class: 'card notice-waiting' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '예약한 공지'), h('span', { class: 'count-pill' }, `${waiting.length}개`)),
        list(waiting, (n) => `${formatStamp(n.scheduled_at)}에 보낼 예정`)) : null,
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '보낸 공지')),
        sent.length ? list(sent, (n) => `${formatStamp(n.created_at)} · 읽음 ${n.reads}/${n.members}명 · 알림 전송 ${n.delivered}/${n.devices}대`)
          : h('p', { class: 'muted empty-pad' }, '아직 보낸 공지가 없어요.')),
    ].filter(Boolean);
  }

  // ---------- 관리 > 오버레이 공지 ----------
  const OVERLAY_DRAFT = 'bibleqt:overlay-draft';
  const OVERLAY_BUTTON = '오늘 QT 하러 가기'; // goes to '#': whichever day is today when it is tapped

  function adminOverlay(data) {
    const saved = readDraft(OVERLAY_DRAFT)?.values;
    const editing = data.overlays.find((o) => o.id === saved?.id) || null;
    const start = new Date(Date.now() + 86400e3);
    start.setHours(6, 0);
    const end = new Date(start.getTime() + 7 * 86400e3);
    const v = { title: '', body: '', image: '', button: 'today', link: '', link_label: '', starts_at: localInputValue(start), ends_at: localInputValue(end), ...saved };
    let image = v.image;
    const err = h('p', { class: 'form-error', role: 'alert' });

    const picker = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp', id: 'f-overlay-image', class: 'overlay-file' });
    const pic = h('div', { class: 'overlay-pic' });
    const drawPic = () => pic.replaceChildren(...[
      image ? h('img', { src: image, alt: '올린 그림' }) : null,
      picker,
      image ? h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => { image = ''; drawPic(); keep(); } }, '그림 빼기') : null].filter(Boolean));
    picker.addEventListener('change', async () => {
      const file = picker.files[0];
      picker.value = '';
      if (!file) return;
      err.textContent = '';
      picker.disabled = saveBtn.disabled = true;
      const fd = new FormData();
      fd.append('image', file);
      try {
        image = (await api('qt_image_upload', { body: fd })).url;
        drawPic();
        keep();
      } catch (ex) { err.textContent = ex.message; } finally { picker.disabled = saveBtn.disabled = false; }
    });
    drawPic();

    const kind = h('select', { name: 'button', id: 'f-overlay-button' },
      [['today', OVERLAY_BUTTON], ['custom', '다른 화면이나 링크로'], ['none', '버튼 없이 닫기만']]
        .map(([k, label]) => h('option', { value: k, selected: v.button === k }, label)));
    const custom = h('div', { class: 'form' },
      field('버튼 이름', h('input', { type: 'text', name: 'link_label', id: 'f-overlay-label', maxlength: 30, value: v.link_label, placeholder: '바로 가기' })),
      field('버튼 링크', h('input', { type: 'text', name: 'link', id: 'f-overlay-link', maxlength: 500, inputmode: 'url', autocomplete: 'off', value: v.link, placeholder: 'https://bibleqt.org/#plan/40/2028-05-20' }), '보여 주고 싶은 BibleQT 화면을 열고 주소를 복사해 붙여 넣으세요.'));
    const when = (name, label, hint) => field(label, h('input', { type: 'datetime-local', name, id: `f-overlay-${name}`, required: true, value: v[name] }), hint);
    const saveBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, editing ? '수정하기' : '등록하기');
    const form = h('form', { class: 'form' },
      editing ? h('div', { class: 'draft-notice', role: 'status' }, h('span', null, h('strong', null, '등록한 공지를 수정하고 있어요.'), ' 이미 본 회원에게는 다시 보이지 않아요.'),
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => { clearDraft(OVERLAY_DRAFT); renderAdmin(); } }, '수정 그만하기')) : null,
      field('제목', h('input', { type: 'text', name: 'title', id: 'f-overlay-title', maxlength: 60, required: true, value: v.title })),
      commentaryField(v.body, { name: 'body', id: 'f-overlay-body', label: '내용', tall: 'tall', hint: `한 화면에 들어오도록 짧게 쓰는 것이 좋아요. ${COMMENTARY_HINT}` }),
      h('div', { class: 'field' }, h('label', { for: 'f-overlay-image' }, '그림 (선택)'), pic, h('span', { class: 'hint' }, '카드 맨 위에 보여요. 가로로 넓은 그림(1200×660 정도)이 잘 맞아요. JPG, PNG, GIF, WebP.')),
      field('버튼', kind), custom,
      h('div', { class: 'overlay-times' }, when('starts_at', '시작 시각'), when('ends_at', '종료 시각')),
      h('p', { class: 'hint' }, '회원이 있는 곳의 시간 기준이에요. 오전 6시로 정하면 한국 회원도 독일 회원도 자기 시간 오전 6시부터 보여요. 이 사이에 로그인한 상태로 앱을 열면 회원마다 한 번만 보여요.'),
      err);
    const sync = () => { custom.hidden = kind.value !== 'custom'; form.elements.link.required = kind.value === 'custom'; };
    sync();
    const values = () => ({ ...Object.fromEntries(['title', 'body', 'button', 'link', 'link_label', 'starts_at', 'ends_at'].map((f) => [f, form.elements[f].value.trim()])), image });
    function keep() {
      const now = values();
      if (editing || now.title || now.body || now.image) writeDraft(OVERLAY_DRAFT, { values: { ...now, ...(editing ? { id: editing.id } : {}) }, at: Date.now() });
      else clearDraft(OVERLAY_DRAFT);
    }
    form.addEventListener('input', () => { sync(); keep(); });
    form.addEventListener('change', () => { sync(); keep(); });
    /** What is stored and shown: the choice of button as its link and name. */
    const collect = () => {
      const { button, ...x } = values();
      return { ...x, ...(button === 'today' ? { link: '#', link_label: OVERLAY_BUTTON } : button === 'none' ? { link: '', link_label: '' } : {}) };
    };
    form.append(h('div', { class: 'form-actions' },
      h('button', { class: 'btn', type: 'button', onclick: () => {
        const o = collect();
        if (!o.title || !o.body) { err.textContent = '제목과 내용을 입력해 주세요.'; return; }
        err.textContent = '';
        openOverlay(o);
      } }, '오버레이 미리보기'),
      h('span', { class: 'spacer' }), saveBtn));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      saveBtn.disabled = true;
      try {
        await api('admin_overlay_save', { body: { ...collect(), id: editing?.id ?? null } });
        clearDraft(OVERLAY_DRAFT);
        toast(editing ? '공지를 수정했어요.' : '공지를 등록했어요.');
        openAdmin('overlay');
      } catch (ex) {
        err.textContent = ex.message;
        saveBtn.disabled = false;
      }
    });

    const edit = (o) => {
      const d = readDraft(OVERLAY_DRAFT)?.values;
      if (d && d.id !== o.id && !confirm('쓰고 있던 공지를 지우고 이 공지를 수정할까요?')) return;
      const button = !o.link ? 'none' : o.link === '#' && o.link_label === OVERLAY_BUTTON ? 'today' : 'custom';
      writeDraft(OVERLAY_DRAFT, { values: { id: o.id, title: o.title, body: o.body, image: o.image, button,
        link: button === 'custom' ? o.link : '', link_label: button === 'custom' ? o.link_label : '',
        starts_at: o.starts_at.replace(' ', 'T'), ends_at: o.ends_at.replace(' ', 'T') }, at: Date.now() });
      renderAdmin();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    };
    const remove = async (o) => {
      if (!confirm(`"${o.title}" 공지를 지울까요? 아직 못 본 회원에게는 보이지 않고, 모든 회원의 메시지 수신함에서도 사라져요.`)) return;
      try {
        await api('admin_overlay_delete', { body: { id: o.id } });
        if (editing?.id === o.id) clearDraft(OVERLAY_DRAFT);
        toast('공지를 지웠어요.');
        openAdmin('overlay');
      } catch (ex) { toast(ex.message); }
    };
    const stamp = (t) => `${formatDateShort(t.slice(0, 10))} ${t.slice(11)}`;
    const status = (o) => (data.now < o.starts_at ? '예정' : data.now < o.ends_at ? '보여 주는 중' : '끝남');
    return [
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, editing ? '오버레이 공지 수정' : '새 오버레이 공지')),
        h('p', { class: 'muted small notice-audience' }, '메일이나 앱 알림은 보내지 않아요. 시작 시각부터 회원의 메시지 수신함에도 그림과 함께 남아요.'),
        form),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '등록한 공지')),
        data.overlays.length ? h('ul', { class: 'notice-sent' }, data.overlays.map((o) => h('li', null,
          h('details', null,
            h('summary', null, h('strong', null, o.title), h('span', { class: 'muted small' }, `${status(o)} · ${stamp(o.starts_at)} ~ ${stamp(o.ends_at)} · 본 회원 ${o.views}/${data.members}명`)),
            h('div', { class: 'notice-actions' },
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openOverlay(o) }, '미리보기'),
              h('button', { class: 'btn btn-sm', type: 'button', onclick: () => edit(o) }, '수정'),
              h('button', { class: 'btn btn-sm btn-danger', type: 'button', onclick: () => remove(o) }, '삭제'))))))
          : h('p', { class: 'muted empty-pad' }, '아직 등록한 공지가 없어요.')),
    ];
  }

  /** 관리 › YouTube: the music that follows every 말씀 video, and the 기도 방's (change them any time). */
  const MUSIC_CARDS = {
    qt: {
      key: 'music_url', name: '묵상 음악', title: '말씀 후 이어지는 묵상 음악',
      about: '말씀 영상이 끝나면 같은 플레이어에서 이 영상이 이어서 재생돼요.',
      none: '지금은 꺼져 있어요. 말씀 영상이 끝나도 아무것도 이어서 재생되지 않아요.',
      saved: '묵상 음악을 바꿨어요. 다음 재생부터 적용돼요.', off: '묵상 음악을 껐어요.', confirm: '묵상 음악을 끌까요?',
    },
    prayer: {
      key: 'prayer_music_url', name: '기도 방 찬양', title: '기도 방 찬양',
      about: '회원이 공동체 기도 방에 들어가면 이 영상이 바로 재생되고, 끝나면 처음부터 반복돼요. 모든 공동체에 같이 적용돼요.',
      none: '아직 등록된 찬양이 없어요. 다른 사이트에서 재생(퍼가기)이 허용된 유튜브 영상 링크를 넣어 주세요.',
      saved: '기도 방 찬양을 등록했어요. 기도 방에 들어가면 재생돼요.', off: '기도 방 찬양을 껐어요.', confirm: '기도 방 찬양을 끌까요?',
    },
  };
  function musicCard(y, kind) {
    const m = MUSIC_CARDS[kind];
    const current = y[m.key] || '';
    const yt = parseYouTube(current);
    const input = h('input', { type: 'text', autocomplete: 'off', spellcheck: false, maxlength: 500, value: current, placeholder: 'https://www.youtube.com/watch?v=...', inputmode: 'url', 'aria-label': `${m.name} 유튜브 링크` });
    const save = async (url, btn) => {
      btn.disabled = true;
      try {
        const r = await api('admin_music_set', { body: { url, for: kind } });
        y[m.key] = r[m.key];
        state.musicUrl = r.music_url;
        state.prayerMusic = r.prayer_music_url;
        toast(r[m.key] ? m.saved : m.off);
        renderAdmin();
      } catch (e) {
        toast(e.message);
        btn.disabled = false;
      }
    };
    return h('section', { class: 'card music-card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, m.title),
        h('span', { class: 'muted small' }, m.about)),
      yt ? h('a', { class: 'music-now', href: current, target: '_blank', rel: 'noopener' },
        h('img', { src: `https://i.ytimg.com/vi/${yt.id}/mqdefault.jpg`, alt: '', loading: 'lazy' }),
        h('span', null, h('strong', null, '지금 설정된 영상'), h('span', { class: 'muted small' }, current)))
        : h('p', { class: 'muted' }, m.none),
      h('form', {
        class: 'music-form',
        onsubmit: (e) => { e.preventDefault(); save(input.value.trim(), e.submitter || e.target.querySelector('button[type=submit]')); },
      },
      input,
      h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, '저장'),
      current ? h('button', {
        class: 'btn btn-ghost btn-sm', type: 'button',
        onclick: (e) => { if (confirm(m.confirm)) save('', e.currentTarget); },
      }, '끄기') : null));
  }

  function adminYouTube(y) {
    const t = y.totals;
    const rows = y.videos.length
      ? h('div', { class: 'table-scroll' }, h('table', { class: 'data-table' },
        h('thead', null, h('tr', null,
          h('th', { scope: 'col' }, '날짜'), h('th', { scope: 'col' }, '말씀'),
          h('th', { scope: 'col', class: 'num' }, '재생'), h('th', { scope: 'col', class: 'num' }, 'YouTube 열기'),
          h('th', { scope: 'col', class: 'num' }, '방문자'), h('th', { scope: 'col' }, '최근 클릭'))),
        h('tbody', null, y.videos.map((r) => h('tr', null,
          h('td', null, h('a', { href: `#${r.qt_date}`, class: 'history-date' }, formatDateShort(r.qt_date))),
          h('td', null, h('div', { class: 'user-cell' },
            h('strong', null, r.title || '(제목 없음)'),
            h('span', { class: 'muted small' }, r.reference || ''),
            r.youtube_url ? null : h('span', { class: 'muted small' }, '현재 링크 없음'))),
          h('td', { class: 'num' }, r.plays.toLocaleString()),
          h('td', { class: 'num' }, r.opens.toLocaleString()),
          h('td', { class: 'num' }, r.visitors.toLocaleString()),
          h('td', null, formatStamp(r.last_at)))))))
      : h('p', { class: 'muted empty-pad' }, '아직 YouTube 클릭 기록이 없어요.');
    return [
      statTiles([
        ['전체 클릭', `${t.clicks.toLocaleString()}회`, `재생 ${t.plays.toLocaleString()} · 열기 ${t.opens.toLocaleString()}`],
        ['최근 30일 클릭', `${t.clicks_30.toLocaleString()}회`],
        ['최근 30일 클릭한 사람', `${t.visitors_30.toLocaleString()}명`],
        ['링크가 있는 말씀', `${t.videos.toLocaleString()}개`],
      ]),
      musicCard(y, 'prayer'),
      musicCard(y, 'qt'),
      h('div', { class: 'card' }, barChart({ title: '일별 YouTube 클릭 (최근 30일)', unit: '회', data: dailySeries(y.daily, 'clicks'), labelEvery: 7 })),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { class: 'card-title' }, '말씀별 클릭'),
          h('span', { class: 'muted small' }, '"재생"은 페이지 안 재생, "YouTube 열기"는 유튜브로 이동한 횟수예요. 관리자 클릭은 제외돼요.')),
        rows),
    ];
  }

  function usersTable(users) {
    const { key, dir } = state.admin.sort;
    const col = USER_COLUMNS.find((c) => c.key === key);
    const sorted = [...users].sort((a, b) => {
      const av = a[key] ?? '';
      const bv = b[key] ?? '';
      const cmp = col?.num ? av - bv : String(av).localeCompare(String(bv), 'ko');
      return cmp * dir;
    });
    const th = (c) => h('th', {
      scope: 'col',
      class: c.num ? 'num' : null,
      'aria-sort': c.key === key ? (dir > 0 ? 'ascending' : 'descending') : null,
    }, h('button', {
      type: 'button',
      class: 'sort-btn',
      onclick: () => {
        state.admin.sort = { key: c.key, dir: c.key === key ? -dir : (c.num || c.flag ? -1 : 1) };
        renderAdmin();
      },
    }, c.label, c.key === key ? icon(dir > 0 ? 'up' : 'down') : null));
    const served = state.admin.stats?.period;
    const active = users.filter((u) => ACTIVITY_COLUMNS.some((c) => u[c.key] > 0)).length;
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, '사용자별 활동'),
        h('span', { class: 'muted small' }, '관리자 계정은 제외돼요. 행을 누르면 월별 활동을 볼 수 있어요. 비공개 기록 내용은 표시되지 않아요.')),
      periodBar(served),
      h('p', { class: 'period-summary', 'aria-live': 'polite' },
        state.admin.periodLoading ? '불러오는 중…' : [
          h('strong', null, periodText(served)),
          ` · 이 기간에 활동한 회원 ${active.toLocaleString()}명 / ${users.length.toLocaleString()}명`,
          h('span', { class: 'muted small' }, ' (숫자는 이 기간에 한 활동, 서버 시간 KST 기준)')]),
      h('p', { class: 'muted small' }, `지금 알림을 켠 회원 ${users.filter((u) => u.push_on).length.toLocaleString()}명 / ${users.length.toLocaleString()}명 (한 기기라도 켜져 있으면 On)`),
      users.length === 0 ? h('p', { class: 'muted empty-pad' }, '아직 가입한 회원이 없어요.') : h('div', { class: `table-scroll${state.admin.periodLoading ? ' is-loading' : ''}` }, h('table', { class: 'data-table' },
        h('thead', null, h('tr', null, USER_COLUMNS.map(th))),
        h('tbody', null, sorted.map((u) => h('tr', {
          tabindex: '0',
          class: 'row-link',
          onclick: () => openUserDetail(u),
          onkeydown: (e) => { if (e.key === 'Enter') openUserDetail(u); },
        }, USER_COLUMNS.map((c) => {
          if (c.key === 'name') {
            return h('td', null, h('div', { class: 'user-cell' },
              h('strong', null, u.name, u.is_admin ? h('span', { class: 'badge' }, '관리자') : null),
              h('span', { class: 'muted small' }, u.email)));
          }
          const v = u[c.key];
          if (c.flag) return h('td', null, h('span', { class: `badge${v ? '' : ' badge-muted'}` }, v ? 'On' : 'Off'));
          return h('td', { class: c.num ? 'num' : null }, c.fmt ? c.fmt(v) : (v ?? 0).toLocaleString());
        })))))));
  }

  /** 회원 상세: the last 3 passages they completed — when, and which passage. */
  function recentDoneCard(rows) {
    return h('section', { class: 'card' },
      h('h3', { class: 'card-title' }, '최근 완료한 묵상 본문'),
      rows.length === 0 ? h('p', { class: 'muted' }, '아직 완료한 묵상이 없어요.')
        : h('ul', { class: 'recent-done' }, rows.map((r) => h('li', null,
          h('span', { class: 'muted small' }, `${formatStamp(r.done_at)} 완료`),
          h('strong', null, r.reference || `${formatDateShort(r.date)} 본문`),
          h('span', { class: 'badge' }, r.source === 'plan' ? '권별 QT' : '오늘 QT')))));
  }

  async function openUserDetail(u) {
    const dlg = $('#user-dialog');
    const body = h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, `${u.name}님의 활동`), closeButton(dlg)),
      loadingCard());
    dlg.replaceChildren(body);
    if (!dlg.open) dlg.showModal();
    try {
      const s = await api('admin_user', { params: { id: u.id } });
      const t = s.totals;
      body.replaceChildren(
        h('div', { class: 'dialog-head' },
          h('div', null, h('h2', null, `${s.user.name}님의 활동`), h('p', { class: 'muted small' }, s.user.email)),
          closeButton(dlg)),
        h('p', { class: 'muted small detail-dates' },
          `가입 ${formatStamp(s.user.created_at)} · 최근 로그인 ${formatStamp(s.user.last_login_at)} · 최근 접속 ${formatStamp(s.user.last_seen_at)}`),
        h('div', { class: 'stack' },
          statTiles([
            ['QT 완료', `${t.checked_days}일`, `말씀 ${t.checked_qts}편`],
            ['현재 연속', `${s.streak}일`],
            ['최장 연속', `${s.longest_streak}일`],
            ['묵상', t.meditation],
            ['감사', t.thanks],
            ['공유', t.shared],
            ['하이라이트', t.highlights],
          ]),
          recentDoneCard(s.recent_done || []),
          doneCalendar(u.id),
          h('div', { class: 'card' }, barChart({
            title: '월별 접속일',
            unit: '일',
            data: s.visit_months.map((m) => { const [y, mo] = parts(m.ym); return { label: DICT ? DICT.monthsShort[mo - 1] : `${mo}월`, full: formatMonth(y, mo), value: m.days }; }),
          })),
          activityCharts(s)));
    } catch (e) {
      body.append(h('p', { class: 'form-error' }, e.message));
    }
  }

  // ---------- dialogs ----------
  function setupDialog(dlg) {
    dlg.addEventListener('click', (e) => { if (e.target === dlg && !dlg.hasAttribute('data-sticky')) dlg.close(); });
  }

  function field(label, input, hint) {
    const id = input.id || `f-${input.name}`;
    input.id = id;
    return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
  }

  function closeButton(dlg) {
    return h('button', { class: 'icon-btn', type: 'button', 'aria-label': tx('닫기'), onclick: () => dlg.close() }, icon('close'));
  }

  function openAuth(mode, prefillEmail = '') {
    const dlg = $('#auth-dialog');
    const render = () => {
      if (mode === 'forgot') { renderForgot(); return; }
      const isLogin = mode === 'login';
      const err = h('p', { class: 'form-error', role: 'alert' });
      const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, isLogin ? tx('로그인') : tx('가입하기'));
      const form = h('form', {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          err.textContent = '';
          submit.disabled = true;
          try {
            const data = await api(mode, { body: Object.fromEntries(new FormData(form)) });
            dlg.close();
            state.mustChangePassword = !!data.must_change_password;
            afterSignIn(data.user, isLogin ? `${data.user.name}님, 환영해요.` : `가입을 환영해요, ${data.user.name}님!`);
            if (state.mustChangePassword) {
              openAccount();
              toast('임시 비밀번호로 로그인했어요. 새 비밀번호로 바꿔 주세요.');
            }
          } catch (ex) {
            err.textContent = ex.message;
          } finally {
            submit.disabled = false;
          }
        },
      },
      isLogin ? null : field(tx('이름'), h('input', { type: 'text', name: 'name', autocomplete: 'nickname', maxlength: 30, required: true }),
        '나눔을 공유하면 이 이름이 함께 보여요.'),
      field(tx('이메일'), h('input', { type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email', required: true, value: prefillEmail || null })),
      field(tx('비밀번호'), h('input', {
        type: 'password',
        name: 'password',
        autocomplete: isLogin ? 'current-password' : 'new-password',
        minlength: isLogin ? null : 8,
        required: true,
      }), isLogin ? null : '8자 이상'),
      err,
      submit,
      isLogin ? h('p', { class: 'small form-foot' }, h('button', {
        class: 'link-btn',
        type: 'button',
        onclick: () => { prefillEmail = form.elements.email.value.trim(); mode = 'forgot'; render(); },
      }, tx('비밀번호를 잊으셨나요?'))) : null);

      const tab = (m, label) => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(mode === m),
        onclick: () => { mode = m; render(); },
      }, label);

      dlg.setAttribute('aria-label', isLogin ? tx('로그인') : tx('회원가입'));
      dlg.replaceChildren(h('div', { class: 'dialog-body' },
        h('div', { class: 'dialog-head' },
          h('div', { class: 'tabs', role: 'tablist' }, tab('login', tx('로그인')), tab('register', tx('회원가입'))),
          closeButton(dlg)),
        form));
      requestAnimationFrame(() => (prefillEmail && isLogin ? form.elements.password : form.querySelector('input'))?.focus());
    };

    // Forgot password: a temporary password is emailed to the sign-up address.
    const renderForgot = () => {
      const err = h('p', { class: 'form-error', role: 'alert' });
      const emailInput = h('input', { type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email', required: true, value: prefillEmail || null });
      const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, tx('임시 비밀번호 받기'));
      const back = h('p', { class: 'small form-foot' }, h('button', {
        class: 'link-btn', type: 'button', onclick: () => { mode = 'login'; render(); },
      }, tx('로그인으로 돌아가기')));
      const body = h('div', { class: 'dialog-body' });
      const form = h('form', {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          err.textContent = '';
          submit.disabled = true;
          try {
            const data = await api('password_forgot', { body: { email: emailInput.value } });
            prefillEmail = emailInput.value.trim();
            body.replaceChildren(
              h('div', { class: 'dialog-head' }, h('h2', null, '메일을 확인해 주세요'), closeButton(dlg)),
              h('div', { class: 'sent-box', role: 'status' },
                h('p', null, h('strong', null, prefillEmail), '(으)로 가입된 계정이 있으면 임시 비밀번호를 보냈어요.'),
                h('p', { class: 'spam-hint' }, h('strong', null, '메일이 오지 않으면 스팸함을 확인해 주세요.'), h('br'), '보내는 사람: admin@bibleqt.org'),
                h('ul', null,
                  h('li', null, `임시 비밀번호는 ${data.ttl_minutes}분 동안 쓸 수 있어요. 로그인하면 바로 새 비밀번호로 바꾸도록 안내해 드려요.`),
                  h('li', null, '기존 비밀번호가 생각나면 그대로 로그인해도 돼요.'))),
              h('button', { class: 'btn btn-primary btn-block', type: 'button', onclick: () => { mode = 'login'; render(); } }, '로그인하기'));
          } catch (ex) {
            err.textContent = ex.message;
            submit.disabled = false;
          }
        },
      },
      h('p', { class: 'muted small' }, '가입할 때 입력한 이메일을 적어 주세요. 그 주소로 임시 비밀번호를 보내 드려요. 메일이 오지 않으면 스팸함을 확인해 주세요.'),
      field(tx('이메일'), emailInput),
      err, submit, back);
      body.append(
        h('div', { class: 'dialog-head' }, h('h2', null, '비밀번호 찾기'), closeButton(dlg)),
        form);
      dlg.setAttribute('aria-label', '비밀번호 찾기');
      dlg.replaceChildren(body);
      requestAnimationFrame(() => emailInput.focus());
    };

    render();
    if (!dlg.open) dlg.showModal();
  }

  // ---------- 처음 오신 분 안내 ----------
  // New members see it each time they sign in or open the site until they tick "더 이상 보지 않기",
  // which is kept with the account so it holds on their other devices too.
  const WELCOME_STEPS = [
    ['book', '말씀 읽기', '오늘 QT에서 본문과 해설을 읽고 묵상 질문에 답해 보세요.'],
    ['marker', '묵상·감사 쓰기', '한 줄이면 충분해요. 쓰면 QT 완료로 체크돼요.'],
    ['users', '함께 나누기', '"다른 사람과 공유"를 켜면 하트와 댓글을 주고받을 수 있어요.'],
    ['check', '돌아보기', '내 기록에 연속 QT와 지난 묵상이 차곡차곡 쌓여요.'],
  ];

  /** Runs fn now, or once the dialog that is open closes: two pop-ups never stack. */
  function whenNoDialog(fn) {
    const open = document.querySelector('dialog[open]');
    if (open) open.addEventListener('close', () => whenNoDialog(fn), { once: true });
    else fn();
  }

  function maybeWelcome() {
    if (!state.user?.show_welcome || state.mustChangePassword) return;
    const uid = state.user.id;
    whenNoDialog(() => { if (state.user?.id === uid) openWelcome(); });
  }

  // ---------- 오버레이 공지 ----------
  // The server picks what this member hasn't seen, by their own clock, and says it with `me`.
  const overlaysShown = new Set(); // in this tab: not again even if telling the server failed

  function maybeOverlay(me) {
    const o = me?.overlay;
    const uid = me?.user?.id;
    if (!o || !uid || state.mustChangePassword) return;
    whenNoDialog(() => {
      if (state.user?.id !== uid || overlaysShown.has(`${uid}:${o.id}`)) return;
      // Someone back in the app may be in the middle of a sentence: next time, then.
      if (document.activeElement?.matches('textarea, input')) return;
      overlaysShown.add(`${uid}:${o.id}`);
      openOverlay(o);
      api('overlay_seen', { body: { id: o.id } }).catch(() => { /* it shows once more on the next visit */ });
    });
  }

  function openOverlay(o) {
    const dlg = $('#overlay-dialog');
    const inApp = o.link.startsWith('#');
    dlg.replaceChildren(
      h('button', { class: 'overlay-x', type: 'button', 'aria-label': tx('닫기'), onclick: () => dlg.close() }, icon('close')),
      o.image ? h('img', { class: 'overlay-art', src: o.image, alt: '' }) : '',
      h('div', { class: `overlay-body${o.image ? '' : ' no-art'}` },
        h('h2', { id: 'overlay-title', tabindex: '-1' }, o.title),
        h('div', { class: 'md overlay-text' }, renderMarkdown(o.body)),
        h('div', { class: 'overlay-actions' },
          o.link ? h('a', {
            class: 'btn btn-primary btn-block', href: o.link === '#' ? `#${state.today}` : o.link,
            target: inApp ? null : '_blank', rel: inApp ? null : 'noopener noreferrer', onclick: () => dlg.close(),
          }, o.link_label || '바로 가기') : null,
          h('button', { class: `btn btn-block ${o.link ? 'btn-ghost' : 'btn-primary'}`, type: 'button', onclick: () => dlg.close() }, tx('닫기')))));
    dlg.showModal();
    dlg.scrollTop = 0;
    $('#overlay-title').focus({ preventScroll: true });
  }

  /** The full guide: the pinned "처음 오신 분…" post on 이용 안내, or the board if there is none. */
  async function openWelcomeGuide() {
    if (!state.guide.list) { try { await loadGuideList(); } catch { /* the board shows the error */ } }
    const post = (state.guide.list || []).find((p) => p.pinned && p.title.includes('처음 오신'));
    location.hash = post ? `#guide/${post.id}` : '#guide';
  }

  function openWelcome() {
    const dlg = $('#welcome-dialog');
    const never = h('input', {
      type: 'checkbox',
      onchange: async () => {
        never.disabled = true;
        try {
          const data = await api('account_welcome', { body: { show: !never.checked } });
          if (state.user?.id === data.user.id) state.user = data.user;
        } catch (ex) {
          never.checked = !never.checked;
          toast(ex.message);
        } finally {
          never.disabled = false;
        }
      },
    });
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', { id: 'welcome-title' }, 'BibleQT에 오신 것을 환영해요'), closeButton(dlg)),
      h('p', { class: 'muted' }, '하루 10~15분, 이렇게 시작해 보세요.'),
      h('ol', { class: 'welcome-steps' }, WELCOME_STEPS.map(([ic, title, text]) => h('li', null, icon(ic),
        h('div', null, h('strong', null, title), h('p', { class: 'muted small' }, text))))),
      h('div', { class: 'welcome-actions' },
        h('a', { class: 'btn btn-primary btn-block', href: '#guide', onclick: (e) => { e.preventDefault(); dlg.close(); openWelcomeGuide(); } }, '활용법 자세히 보기'),
        h('button', { class: 'btn btn-block', type: 'button', onclick: () => dlg.close() }, '바로 시작하기')),
      h('label', { class: 'welcome-never' }, never, h('span', null, '더 이상 보지 않기'))));
    dlg.showModal();
  }

  // ---------- my account ----------
  /** 계정 관리 > 공동체와 공유 설정: my groups (only an admin changes them) and where the notes I share go. */
  function shareSection() {
    const groups = myGroups();
    const err = h('p', { class: 'form-error', role: 'alert' });
    const hint = h('p', { class: 'muted small' });
    let level = shareScope();
    const showHint = () => {
      hint.textContent = `${level === 'group' && !groups.length ? '아직 속한 공동체가 없어 지금은 공유할 수 없어요. 공동체가 정해지면 그 회원에게만 공유돼요.'
        : `글을 쓸 때 "다른 사람과 공유"를 켜면 ${level === 'group' ? `${groupNames()} 회원에게만` : '모든 사람에게'} 보여요.`} 이미 쓴 글의 공유 범위는 바뀌지 않아요.`;
    };
    const radios = Object.entries({ group: tx('공동체 공유'), all: tx('전체 공유') }).map(([k, label]) => {
      const input = h('input', {
        type: 'radio', name: 'share_default', value: k, checked: k === level,
        onchange: async () => {
          const before = level;
          err.textContent = '';
          try {
            const data = await api('account_share', { body: { share_default: k } });
            state.user = data.user;
            level = k;
            showHint();
            if (state.view === 'day' || state.view === 'plan') rerenderView();
            toast(`공유 범위를 "${label}"로 바꿨어요.`);
          } catch (ex) {
            for (const r of radios) { const i = r.querySelector('input'); i.checked = i.value === before; }
            err.textContent = ex.message;
          }
        },
      });
      return h('label', { class: 'share-option' }, input, h('span', null, label));
    });
    showHint();
    return h('section', { class: 'account-section share-section' },
      h('h3', { class: 'section-title' }, tx('공동체와 공유 설정')),
      h('div', { class: 'share-groups' }, h('span', { class: 'muted small' }, tx('소속 공동체')),
        groups.length ? groups.map((g) => h('span', { class: 'group-chip' }, icon('users'), g.name))
          : h('span', { class: 'small' }, '아직 없어요')),
      h('p', { class: 'muted small' }, '공동체는 관리자가 지정해요.'),
      h('p', { class: 'share-title' }, tx('공유 범위')),
      h('div', { class: 'share-options', role: 'radiogroup', 'aria-label': tx('공유 범위') }, radios),
      hint, err);
  }

  function openAccount() {
    if (!state.user) return;
    const dlg = $('#account-dialog');

    const nameErr = h('p', { class: 'form-error', role: 'alert' });
    const nameInput = h('input', { type: 'text', name: 'name', maxlength: 30, required: true, autocomplete: 'nickname', value: state.user.name });
    const nameSave = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, tx('이름 저장'));
    const nameForm = h('form', {
      class: 'form account-section',
      onsubmit: async (e) => {
        e.preventDefault();
        nameErr.textContent = '';
        nameSave.disabled = true;
        try {
          const data = await api('account_update', { body: { name: nameInput.value } });
          state.user = data.user;
          nameInput.value = data.user.name;
          renderAccount();
          if (state.view === 'day') loadDay(state.selected); // shared-note author names
          toast('이름을 바꿨어요.');
        } catch (ex) {
          nameErr.textContent = ex.message;
        } finally {
          nameSave.disabled = false;
        }
      },
    },
    h('h3', { class: 'section-title' }, tx('이름')),
    field(tx('표시 이름'), nameInput, '나눔을 공유하면 이 이름이 함께 보여요.'),
    nameErr,
    h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }), nameSave));

    const emailErr = h('p', { class: 'form-error', role: 'alert' });
    const emailInput = h('input', { type: 'email', name: 'email', id: 'acc-email', required: true, autocomplete: 'email', inputmode: 'email', maxlength: 254 });
    const emailPw = h('input', { type: 'password', name: 'current_password', id: 'acc-email-pw', required: true, autocomplete: 'current-password' });
    const emailSave = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, tx('이메일 변경'));
    const emailLabel = h('p', { class: 'muted small' }, `지금 로그인 이메일: ${state.user.email}`);
    const emailForm = h('form', {
      class: 'form account-section',
      onsubmit: async (e) => {
        e.preventDefault();
        emailErr.textContent = '';
        emailSave.disabled = true;
        try {
          const data = await api('account_email', { body: { email: emailInput.value, current_password: emailPw.value } });
          state.user = data.user;
          emailForm.reset();
          emailLabel.textContent = `지금 로그인 이메일: ${data.user.email}`;
          headEmail.textContent = data.user.email;
          toast('이메일을 바꿨어요. 다음 로그인부터 새 이메일을 쓰세요.');
        } catch (ex) {
          emailErr.textContent = ex.message;
        } finally {
          emailSave.disabled = false;
        }
      },
    },
    h('h3', { class: 'section-title' }, '로그인 이메일'),
    emailLabel,
    field('새 이메일', emailInput),
    field(tx('현재 비밀번호'), emailPw, '본인 확인을 위해 입력해 주세요.'),
    emailErr,
    h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }), emailSave));
    const headEmail = h('p', { class: 'muted small' }, state.user.email);

    const pwErr = h('p', { class: 'form-error', role: 'alert' });
    const pwSave = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, tx('비밀번호 변경'));
    const pwInput = (name, autocomplete) => h('input', { type: 'password', name, id: `acc-${name}`, required: true, autocomplete, minlength: name === 'current_password' ? null : 8 });
    const pwForm = h('form', {
      class: 'form account-section',
      onsubmit: async (e) => {
        e.preventDefault();
        pwErr.textContent = '';
        const fd = Object.fromEntries(new FormData(pwForm));
        if (fd.new_password !== fd.confirm_password) { pwErr.textContent = '새 비밀번호가 서로 달라요.'; return; }
        pwSave.disabled = true;
        try {
          await api('account_password', { body: { current_password: fd.current_password, new_password: fd.new_password } });
          state.mustChangePassword = false;
          pwForm.reset();
          renderAccount();
          dlg.close();
          toast('비밀번호를 바꿨어요. 다른 기기에서는 로그아웃돼요.');
        } catch (ex) {
          pwErr.textContent = ex.message;
        } finally {
          pwSave.disabled = false;
        }
      },
    },
    h('h3', { class: 'section-title' }, tx('비밀번호 변경')),
    field(state.mustChangePassword ? '임시 비밀번호' : tx('현재 비밀번호'), pwInput('current_password', 'current-password')),
    field(tx('새 비밀번호'), pwInput('new_password', 'new-password'), '8자 이상'),
    field(tx('새 비밀번호 확인'), pwInput('confirm_password', 'new-password')),
    pwErr,
    h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }), pwSave));

    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' },
        h('div', null, h('h2', null, tx('내 계정')), headEmail),
        closeButton(dlg)),
      state.mustChangePassword ? h('div', { class: 'notice', role: 'status' },
        h('strong', null, '임시 비밀번호로 로그인했어요.'), ' 계정을 안전하게 지키려면 지금 새 비밀번호로 바꿔 주세요. 아래 "임시 비밀번호" 칸에는 방금 로그인할 때 쓴 비밀번호를 넣으면 돼요.') : null,
      h('div', { class: 'account-section' },
        h('h3', { class: 'section-title' }, tx('언어')),
        h('div', { class: 'lang-row', role: 'group', 'aria-label': tx('언어') }, langButtons())),
      state.mustChangePassword ? null : nameForm,
      state.mustChangePassword ? null : shareSection(),
      state.mustChangePassword ? null : pushSection(),
      state.mustChangePassword ? null : emailForm,
      pwForm,
      h('div', { class: 'account-foot' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { dlg.close(); logout(); } }, tx('로그아웃')))));
    if (!dlg.open) dlg.showModal();
    requestAnimationFrame(() => (state.mustChangePassword ? $('#acc-current_password') : nameInput).focus());
  }

  // ---------- member management (admin) ----------
  // ---------- 관리 > 주간 리포트 ----------
  // Who gets the Sunday mail (checkbox per member, saved at once), and a preview / test send
  // of any member's report. The preview is the mail's own HTML in a sandboxed frame.
  function adminReport(data) {
    const st = state.admin;
    st.reportQuery ??= '';
    st.reportUser ??= state.user.id;
    st.reportWeek ??= 'last';
    const members = data.members;
    const chosen = members.filter((m) => m.weekly_report);

    const toggle = async (m, box) => {
      box.disabled = true;
      try {
        await api('admin_report_set', { body: { id: m.id, on: box.checked } });
        m.weekly_report = box.checked;
        toast(box.checked ? `${m.name}님에게 주간 리포트를 보내요.` : `${m.name}님은 주간 리포트를 받지 않아요.`);
        renderAdmin();
      } catch (ex) {
        box.checked = !box.checked;
        toast(ex.message);
      } finally {
        box.disabled = false;
      }
    };
    // As written, not turned into this browser's time: "12월 27일 (일) 13:00".
    const plainStamp = (s) => `${formatDay(s.slice(0, 10))} ${s.slice(11, 16)}`;
    const status = (m) => {
      if (!m.last_week) return h('span', { class: 'muted' }, '—');
      const label = `${formatDateShort(m.last_week)} 주`;
      if (m.last_status !== 'sent' && m.last_status !== 'failed') return h('span', { class: 'muted' }, `${label} · 보내는 중`);
      return h('div', { class: 'user-cell' },
        m.last_status === 'sent' ? h('span', null, label, h('span', { class: 'muted' }, ' · 보냄'))
          : h('span', { class: 'status-temp' }, `${label} · 실패`),
        h('span', { class: 'small' }, `${plainStamp(m.last_at)} KST`),
        m.last_local ? h('span', { class: 'muted small' }, `현지 ${plainStamp(m.last_local)} (${m.timezone})`) : null);
    };
    const search = h('input', {
      type: 'search', class: 'report-search', placeholder: '이름·이메일로 찾기', value: st.reportQuery,
      oninput: (e) => { st.reportQuery = e.target.value; renderReportRows(); },
    });
    const tbody = h('tbody');
    function renderReportRows() {
      const qq = st.reportQuery.trim().toLowerCase();
      const list = qq ? members.filter((m) => `${m.name} ${m.email}`.toLowerCase().includes(qq)) : members;
      tbody.replaceChildren(...list.map((m) => {
        const box = h('input', { type: 'checkbox', checked: m.weekly_report, 'aria-label': `${m.name}님에게 주간 리포트 보내기` });
        box.addEventListener('change', () => toggle(m, box));
        return h('tr', null,
          h('td', { class: 'check-cell' }, box),
          h('td', null, h('div', { class: 'user-cell' },
            h('strong', null, m.name, m.is_admin ? h('span', { class: 'badge' }, '관리자') : null),
            h('span', { class: 'muted small' }, m.email))),
          h('td', null, status(m)),
          h('td', null, h('button', {
            class: 'btn btn-sm', type: 'button',
            onclick: () => { st.reportUser = m.id; renderAdmin(); $('#report-preview-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); },
          }, '미리보기')));
      }));
      if (!list.length) tbody.append(h('tr', null, h('td', { colspan: 4, class: 'muted' }, '찾는 회원이 없어요.')));
    }
    renderReportRows();

    // Select / clear everyone in the current search at once.
    const bulk = async (on) => {
      const qq = st.reportQuery.trim().toLowerCase();
      const list = (qq ? members.filter((m) => `${m.name} ${m.email}`.toLowerCase().includes(qq)) : members).filter((m) => m.weekly_report !== on);
      if (!list.length) return;
      if (!confirm(on ? `${list.length}명을 받는 회원으로 추가할까요?` : `${list.length}명을 받는 회원에서 뺄까요?`)) return;
      try {
        await api('admin_report_set', { body: { ids: list.map((m) => m.id), on } });
        list.forEach((m) => { m.weekly_report = on; });
        toast(on ? `${list.length}명을 추가했어요.` : `${list.length}명을 뺐어요.`);
        renderAdmin();
      } catch (ex) { toast(ex.message); }
    };

    // The admin's title and greeting, shown at the top of every chosen member's mail.
    const msg = data.message;
    const titleIn = h('input', { type: 'text', maxlength: msg.max_title, value: st.reportTitle ?? msg.title, placeholder: '예: {이름}님, 이번 주도 말씀과 함께해 주셔서 감사해요' });
    const greetIn = h('textarea', { rows: 4, maxlength: msg.max_greeting, placeholder: '예: 한 주 동안 수고 많으셨어요. 다음 주에는 레위기를 마무리하고 민수기로 넘어갑니다. 함께 기도하며 걸어가요.' });
    greetIn.value = st.reportGreeting ?? msg.greeting;
    const counter = h('span', { class: 'counter' });
    const count = () => { counter.textContent = `${greetIn.value.length}/${msg.max_greeting}`; };
    count();
    titleIn.addEventListener('input', () => { st.reportTitle = titleIn.value; });
    greetIn.addEventListener('input', () => { st.reportGreeting = greetIn.value; count(); });
    const saveMsg = h('button', { class: 'btn btn-primary btn-sm', type: 'button' }, '저장');
    saveMsg.addEventListener('click', async () => {
      saveMsg.disabled = true;
      try {
        const r = await api('admin_report_message', { body: { title: titleIn.value, greeting: greetIn.value } });
        data.message = r.message;
        st.reportTitle = st.reportGreeting = undefined;
        toast('제목과 인사말을 저장했어요. 미리보기에 반영했어요.');
        renderAdmin();
      } catch (ex) { toast(ex.message); } finally { saveMsg.disabled = false; }
    });
    const dirty = (st.reportTitle !== undefined && st.reportTitle !== msg.title) || (st.reportGreeting !== undefined && st.reportGreeting !== msg.greeting);

    // preview + test
    const userSel = h('select', { 'aria-label': '리포트 회원' },
      members.map((m) => h('option', { value: m.id, selected: m.id === st.reportUser }, `${m.name} (${m.email})`)));
    userSel.addEventListener('change', () => { st.reportUser = Number(userSel.value); loadPreview(); });
    const weekSel = h('select', { 'aria-label': '기간' },
      h('option', { value: 'last', selected: st.reportWeek === 'last' }, `지난주 (${formatDateShort(data.last_week.from)} ~ ${formatDateShort(data.last_week.to)})`),
      h('option', { value: 'this', selected: st.reportWeek === 'this' }, '이번 주 (일요일부터 오늘까지)'));
    weekSel.addEventListener('change', () => { st.reportWeek = weekSel.value; loadPreview(); });
    const frame = h('iframe', { class: 'report-frame', title: '주간 리포트 미리보기', sandbox: 'allow-same-origin' }); // no scripts; same origin only so its height can be read
    const subject = h('p', { class: 'muted small report-subject' });
    async function loadPreview() {
      subject.textContent = '불러오는 중…';
      try {
        const d = await api('admin_report_preview', { params: { id: st.reportUser, week: st.reportWeek } });
        subject.textContent = `제목: ${d.subject}`;
        frame.srcdoc = d.html;
      } catch (ex) {
        subject.textContent = ex.message;
      }
    }
    frame.addEventListener('load', () => {
      try { frame.style.height = `${frame.contentDocument.documentElement.scrollHeight + 4}px`; } catch { /* keep the default height */ }
    });
    loadPreview();

    const toInput = h('input', { type: 'email', value: st.reportTo ?? state.user.email, 'aria-label': '테스트 메일 받을 주소', oninput: (e) => { st.reportTo = e.target.value; } });
    const sendBtn = h('button', { class: 'btn btn-primary', type: 'button' }, '테스트 메일 보내기');
    sendBtn.addEventListener('click', async () => {
      sendBtn.disabled = true;
      try {
        const r = await api('admin_report_test', { body: { id: st.reportUser, week: st.reportWeek, to: toInput.value } });
        toast(r.inbox ? `${r.to}(으)로 테스트 메일을 보냈고, ${r.name}님의 메시지 수신함에도 넣었어요.`
          : `${r.to}(으)로 테스트 메일을 보냈어요. ${r.name}님의 수신함에는 이미 그 주 리포트가 있어요.`);
        if (r.inbox && Number(st.reportUser) === state.user.id) refreshAlerts();
      } catch (ex) {
        toast(ex.message);
      } finally {
        sendBtn.disabled = false;
      }
    });

    return [
      statTiles([
        ['받는 회원', `${chosen.length.toLocaleString()}명`, `전체 ${members.length.toLocaleString()}명 중`],
        ['다음 발송', (([, m, d]) => `${m}월 ${d}일 (일)`)(parts(data.next_send)), `오전 ${data.send_hour}시 (회원마다 현지 시간)`],
        ['담기는 기간', '지난 한 주', '일요일 ~ 토요일'],
      ]),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '메일 제목과 인사말')),
        h('div', { class: 'form' },
          field('제목', titleIn),
          field('인사말', greetIn),
          h('div', { class: 'form-row' },
            h('span', { class: 'muted small' }, `{이름}은 받는 분 이름으로 바뀌어요. 비워 두면 기본 문구로 보내요. 저장하면 ${(([, m, d]) => `${m}월 ${d}일`)(parts(data.next_send))} 발송부터 적용돼요.`),
            h('span', { class: 'report-msg-actions' }, counter, dirty ? h('span', { class: 'status-temp small' }, '저장 안 됨') : null, saveMsg)))),
      h('section', { class: 'card' },
        h('div', { class: 'card-head' },
          h('h2', { class: 'card-title' }, '받는 회원'),
          h('div', { class: 'report-bulk' },
            search,
            h('button', { class: 'btn btn-sm', type: 'button', onclick: () => bulk(true) }, '모두 선택'),
            h('button', { class: 'btn btn-sm btn-ghost', type: 'button', onclick: () => bulk(false) }, '모두 해제'))),
        h('p', { class: 'muted small' }, '체크하면 바로 저장돼요. 검색한 상태에서 "모두 선택/해제"를 누르면 검색된 회원에게만 적용돼요. 리포트에는 QT 완료, 묵상한 본문, 감사·댓글·하트 수, 하이라이트한 구절이 담기고, 묵상·감사 글의 내용은 담기지 않아요.'),
        h('div', { class: 'table-scroll' }, h('table', { class: 'data-table report-table' },
          h('thead', null, h('tr', null, ['받기', '회원', '최근 발송 (한국 시간)', ''].map((t) => h('th', { scope: 'col' }, t)))),
          tbody))),
      h('section', { class: 'card', id: 'report-preview-card' },
        h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '미리보기 · 테스트 발송')),
        h('div', { class: 'report-controls' }, userSel, weekSel),
        subject,
        frame,
        h('div', { class: 'report-test' },
          h('label', { class: 'muted small' }, '테스트 메일 받을 주소'),
          h('div', { class: 'report-test-row' }, toInput, sendBtn)),
        h('p', { class: 'muted small' }, '테스트 메일은 제목에 [테스트]가 붙고, 고른 회원의 메시지 수신함에도 [테스트]로 들어가요. 실제 발송 기록에는 남지 않고, 그 주의 실제 리포트가 나가면 그것으로 바뀌어요.')),
    ];
  }

  // ---------- 관리 > 공동체 ----------
  // Groups of members who can share notes with each other only. Only admins make them and
  // choose who belongs; a member can be in several.
  function adminGroups(data) {
    const st = state.admin;
    st.groupQuery ??= '';
    const open = data.groups.find((g) => g.id === st.groupOpen) || null;
    const store = (d) => { state.admin.groups = d; state.admin.members = null; };
    /** After a change: redraw, and learn my own 공동체 again in case they changed. */
    const settled = async (d) => {
      store(d);
      renderAdmin();
      try {
        const me = await api('me');
        if (state.user && me.user?.id === state.user.id) state.user = me.user;
      } catch { /* next refresh */ }
    };

    const newErr = h('p', { class: 'form-error', role: 'alert' });
    const newName = h('input', { type: 'text', maxlength: data.name_max, required: true, placeholder: '예: 은혜교회, 청년부', 'aria-label': '새 공동체 이름' });
    const addBtn = h('button', { class: 'btn btn-primary', type: 'submit' }, '만들기');
    const listCard = h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, `공동체 ${data.groups.length}개`),
        h('span', { class: 'muted small' }, '공동체를 누르면 회원을 지정할 수 있어요.')),
      h('form', {
        class: 'group-new',
        onsubmit: async (e) => {
          e.preventDefault();
          newErr.textContent = '';
          addBtn.disabled = true;
          try {
            const d = await api('admin_group_save', { body: { name: newName.value } });
            st.groupOpen = d.id;
            st.groupQuery = '';
            await settled(d);
            toast('공동체를 만들었어요. 아래에서 회원을 지정해 주세요.');
          } catch (ex) { newErr.textContent = ex.message; } finally { addBtn.disabled = false; }
        },
      }, newName, addBtn),
      newErr,
      data.groups.length ? h('div', { class: 'group-list' }, data.groups.map((g) => h('button', {
        type: 'button', class: 'group-pick', 'aria-pressed': String(g === open),
        onclick: () => { st.groupOpen = g === open ? 0 : g.id; st.groupQuery = ''; renderAdmin(); },
      }, h('strong', null, g.name), h('span', { class: 'muted small' }, `${g.members.length}명`))))
        : h('p', { class: 'muted' }, '아직 공동체가 없어요. 이름을 적고 만들어 보세요.'));
    if (!open) return [listCard];

    const err = h('p', { class: 'form-error', role: 'alert' });
    const nameIn = h('input', { type: 'text', maxlength: data.name_max, required: true, value: open.name, 'aria-label': '공동체 이름' });
    const saveBtn = h('button', { class: 'btn', type: 'submit' }, '이름 저장');
    const remove = h('button', {
      class: 'btn btn-ghost btn-danger', type: 'button',
      onclick: async () => {
        const notes = open.notes ? ` 이 공동체에만 공유한 나눔은 '나만 보기'로 바뀌고, 글은 지워지지 않아요. (공유된 글 ${open.notes}개)` : '';
        const prayers = open.prayers ? ` 이 공동체의 기도제목 ${open.prayers}개는 댓글과 함께 완전히 지워지고, 되돌릴 수 없어요.` : '';
        if (!confirm(`"${open.name}" 공동체를 삭제할까요?${prayers}${notes}`)) return;
        try {
          const d = await api('admin_group_delete', { body: { id: open.id } });
          st.groupOpen = 0;
          await settled(d);
          toast('공동체를 삭제했어요.');
        } catch (ex) { err.textContent = ex.message; }
      },
    }, '공동체 삭제');
    const count = h('span', { class: 'count-pill' });
    const tbody = h('tbody');
    const inGroup = new Set(open.members);
    const rows = () => {
      count.textContent = `${inGroup.size}명`;
      const qq = st.groupQuery.trim().toLowerCase();
      const list = data.members.filter((m) => !qq || `${m.name} ${m.email}`.toLowerCase().includes(qq))
        .sort((a, b) => open.members.includes(b.id) - open.members.includes(a.id)); // members first, as when it was opened
      tbody.replaceChildren(...list.map((m) => {
        const box = h('input', { type: 'checkbox', id: `group-m-${m.id}`, checked: inGroup.has(m.id) });
        const others = data.groups.filter((g) => g !== open && g.members.includes(m.id)).map((g) => g.name);
        box.addEventListener('change', async () => {
          const on = box.checked;
          box.disabled = true;
          err.textContent = '';
          try {
            store(await api('admin_group_member', { body: { group_id: open.id, user_id: m.id, on } }));
            if (on) inGroup.add(m.id); else inGroup.delete(m.id);
            count.textContent = `${inGroup.size}명`;
            // The list above shows the new count without moving the rows being ticked.
            const pick = document.querySelector('.group-pick[aria-pressed="true"] .muted');
            if (pick) pick.textContent = `${inGroup.size}명`;
            if (m.id === state.user.id) api('me').then((me) => { if (me.user) state.user = me.user; }, () => {});
            toast(on ? `${m.name}님을 ${open.name}에 넣었어요.` : `${m.name}님을 ${open.name}에서 뺐어요.`);
          } catch (ex) {
            box.checked = !on;
            err.textContent = ex.message;
          } finally { box.disabled = false; }
        });
        return h('tr', null, h('td', { class: 'check-cell' }, box),
          h('td', null, h('label', { class: 'user-cell', for: box.id },
            h('strong', null, m.name, m.is_admin ? h('span', { class: 'badge' }, '관리자') : null),
            h('span', { class: 'muted small' }, m.email))),
          h('td', { class: 'muted small' }, others.join(', ')));
      }));
      if (!list.length) tbody.append(h('tr', null, h('td', { colspan: 3, class: 'muted' }, '찾는 회원이 없어요.')));
    };
    rows();
    const search = h('input', {
      type: 'search', class: 'report-search', placeholder: '이름·이메일로 찾기', value: st.groupQuery, 'aria-label': '회원 찾기',
      oninput: (e) => { st.groupQuery = e.target.value; rows(); },
    });
    return [listCard, h('section', { class: 'card' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, open.name), count),
      h('form', {
        class: 'group-new',
        onsubmit: async (e) => {
          e.preventDefault();
          err.textContent = '';
          saveBtn.disabled = true;
          try {
            await settled(await api('admin_group_save', { body: { id: open.id, name: nameIn.value } }));
            toast('공동체 이름을 바꿨어요.');
          } catch (ex) { err.textContent = ex.message; } finally { saveBtn.disabled = false; }
        },
      }, nameIn, saveBtn, remove),
      err,
      h('p', { class: 'muted small group-note' }, '체크하면 바로 저장돼요. 새로 들어온 회원은 이 공동체에 이미 공유된 나눔도 볼 수 있고, 빠진 회원은 바로 볼 수 없게 돼요. 관리자도 이 공동체에 들어 있어야 공동체 나눔을 볼 수 있어요.'),
      search,
      h('div', { class: 'table-scroll' }, h('table', { class: 'data-table report-table' },
        h('thead', null, h('tr', null, ['', '회원', '다른 공동체'].map((t) => h('th', { scope: 'col' }, t)))), tbody)))];
  }

  function adminMembers(members) {
    const me = state.user.id;
    const row = (m) => h('tr', { class: 'row-link', tabindex: '0',
      onclick: () => openMember(m),
      onkeydown: (e) => { if (e.key === 'Enter') openMember(m); } },
    h('td', null, h('div', { class: 'user-cell' },
      h('strong', null, m.name,
        m.is_admin ? h('span', { class: 'badge' }, '관리자') : null,
        m.id === me ? h('span', { class: 'badge badge-muted' }, '나') : null),
      h('span', { class: 'muted small' }, m.email),
      m.groups ? h('span', { class: 'small member-groups' }, m.groups) : null)),
    h('td', null, formatDateShort(m.created_at)),
    h('td', null, formatDateShort(m.last_login_at)),
    h('td', null, formatDateShort(m.last_seen_at)),
    h('td', { class: 'num' }, m.notes.toLocaleString()),
    h('td', null, m.must_change_password ? h('span', { class: 'status-temp' }, '임시 비밀번호') : h('span', { class: 'muted' }, '정상')));
    return h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', { class: 'card-title' }, `회원 ${members.length.toLocaleString()}명`),
        h('span', { class: 'muted small' }, '행을 누르면 이름·이메일 변경, 비밀번호 초기화, 권한 변경, 계정 삭제를 할 수 있어요.')),
      h('div', { class: 'table-scroll' }, h('table', { class: 'data-table members-table' },
        h('thead', null, h('tr', null, ['이름', '가입일', '최근 로그인', '최근 접속', '기록', '상태'].map((t, i) => h('th', { class: i === 4 ? 'num' : null, scope: 'col' }, t)))),
        h('tbody', null, members.map(row)))));
  }

  function openMember(m) {
    const dlg = $('#member-dialog');
    if (m.id === state.user.id) { openAccount(); return; }
    const after = (message) => {
      state.admin.stats = null;
      openAdmin('members');
      if (message) toast(message);
    };
    const err = h('p', { class: 'form-error', role: 'alert' });
    const run = async (btn, fn) => {
      err.textContent = '';
      btn.disabled = true;
      try { await fn(); } catch (ex) { err.textContent = ex.message; } finally { btn.disabled = false; }
    };

    // name & email
    const nameInput = h('input', { type: 'text', name: 'name', id: 'member-name', maxlength: 30, required: true, value: m.name });
    const emailInput = h('input', { type: 'email', name: 'email', id: 'member-email', maxlength: 254, required: true, inputmode: 'email', autocomplete: 'off', value: m.email });
    const nameSave = h('button', { class: 'btn btn-sm', type: 'submit' }, '저장');
    const nameForm = h('form', {
      class: 'form account-section',
      onsubmit: (e) => {
        e.preventDefault();
        const email = emailInput.value.trim().toLowerCase();
        const emailChanged = email !== m.email.toLowerCase();
        if (emailChanged && !confirm(`${m.name}님의 로그인 이메일을 ${email}(으)로 바꿀까요? 다음 로그인부터 새 이메일을 써야 해요.`)) return;
        run(nameSave, async () => {
          await api('admin_member_update', { body: { id: m.id, name: nameInput.value, email } });
          m.name = nameInput.value.trim().replace(/\s+/g, ' ');
          m.email = email;
          after(emailChanged ? '이름과 이메일을 저장했어요.' : '이름을 저장했어요.');
          openMember(m);
        });
      },
    }, h('h3', { class: 'section-title' }, '이름 · 이메일'), field('표시 이름', nameInput),
    field('로그인 이메일', emailInput, '바꾸면 회원에게 새 이메일로 로그인하도록 알려 주세요.'),
    h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }), nameSave));

    // password reset
    const resetOut = h('div');
    const resetBtn = h('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => {
        if (!confirm(`${m.name}님의 비밀번호를 초기화할까요? 지금 쓰는 비밀번호로는 더 이상 로그인할 수 없고, 로그인된 기기에서도 로그아웃돼요.`)) return;
        run(resetBtn, async () => {
          const data = await api('admin_member_reset_password', { body: { id: m.id } });
          m.must_change_password = true;
          const code = h('code', { class: 'temp-pw' }, data.temp_password);
          resetOut.replaceChildren(h('div', { class: 'notice' },
            h('p', null, h('strong', null, '임시 비밀번호'), ' — 이 창을 닫으면 다시 볼 수 없어요.'),
            h('div', { class: 'temp-pw-row' }, code,
              h('button', {
                class: 'btn btn-sm',
                type: 'button',
                onclick: async () => {
                  try { await navigator.clipboard.writeText(data.temp_password); toast('복사했어요.'); } catch { getSelection().selectAllChildren(code); }
                },
              }, icon('copy'), '복사')),
            h('p', { class: 'muted small' }, `${data.email} 로 로그인한 뒤 새 비밀번호로 바꾸도록 안내돼요.`)));
          state.admin.stats = null;
          openAdmin('members');
        });
      },
    }, '임시 비밀번호 발급');
    const resetSection = h('div', { class: 'account-section' },
      h('h3', { class: 'section-title' }, '비밀번호 초기화'),
      h('p', { class: 'muted small' }, '여기서 발급한 임시 비밀번호는 메일로 가지 않으니 회원에게 직접 전달해 주세요. (회원이 로그인 창의 "비밀번호를 잊으셨나요?"로 직접 메일을 받을 수도 있어요.)'),
      h('div', { class: 'form-actions' }, resetBtn),
      resetOut);

    // role
    const roleBtn = h('button', {
      class: 'btn btn-sm',
      type: 'button',
      onclick: () => {
        const make = !m.is_admin;
        if (!confirm(make ? `${m.name}님을 관리자로 지정할까요? 말씀 편집과 회원 관리를 모두 할 수 있게 돼요.` : `${m.name}님의 관리자 권한을 해제할까요?`)) return;
        run(roleBtn, async () => {
          await api('admin_member_update', { body: { id: m.id, is_admin: make } });
          m.is_admin = make;
          after(make ? '관리자로 지정했어요.' : '관리자 권한을 해제했어요.');
          openMember(m);
        });
      },
    }, m.is_admin ? '관리자 권한 해제' : '관리자로 지정');
    const roleSection = h('div', { class: 'account-section' },
      h('h3', { class: 'section-title' }, '권한'),
      h('p', { class: 'muted small' }, m.is_admin ? '현재 관리자예요.' : '현재 일반 회원이에요.'),
      h('div', { class: 'form-actions' }, roleBtn));

    // delete
    const confirmInput = h('input', { type: 'email', id: 'member-delete-confirm', autocomplete: 'off', placeholder: m.email });
    const delBtn = h('button', { class: 'btn btn-sm btn-danger', type: 'button', disabled: true }, '계정 삭제');
    confirmInput.addEventListener('input', () => { delBtn.disabled = confirmInput.value.trim() !== m.email; });
    delBtn.addEventListener('click', () => run(delBtn, async () => {
      await api('admin_member_delete', { body: { id: m.id, confirm: confirmInput.value.trim() } });
      dlg.close();
      after(`${m.name}님의 계정을 삭제했어요.`);
    }));
    const delSection = h('div', { class: 'account-section danger-zone' },
      h('h3', { class: 'section-title' }, '계정 삭제'),
      h('p', { class: 'muted small' }, `묵상·감사 기록 ${m.notes}개, QT 체크, 하이라이트, 좋아요가 모두 삭제되고 되돌릴 수 없어요. 확인을 위해 이메일을 입력해 주세요.`),
      field('이메일 확인', confirmInput),
      h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }), delBtn));

    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' },
        h('div', null, h('h2', null, `${m.name}님`), h('p', { class: 'muted small' }, m.email)),
        closeButton(dlg)),
      h('p', { class: 'muted small detail-dates' },
        `가입 ${formatStamp(m.created_at)} · 최근 로그인 ${formatStamp(m.last_login_at)} · 최근 접속 ${formatStamp(m.last_seen_at)}`),
      err, nameForm, resetSection, roleSection, delSection));
    if (!dlg.open) dlg.showModal();
  }

  /**
   * The QT editor. From 오늘 QT it edits the selected day. From 권별 QT (planBook) it registers
   * a new entry for that book, picking the date it opens as 오늘 QT (never an occupied one).
   */
  function openQtEditor(day, { planBook = 0 } = {}) {
    const dlg = $('#qt-dialog');
    const planNew = planBook > 0;
    const qt = planNew ? { reference: `${bookName(planBook)} ` } : day.qt || {};
    const draftKey = planNew ? `plan-new-${planBook}` : day.date;
    const err = h('p', { class: 'form-error', role: 'alert' });
    // Members' records on this day (completions, highlights, notes): shown up top, and used to
    // ask before an edit that would move them. A failed lookup just skips the warnings.
    const usageNote = h('div', { class: 'usage-notice', role: 'status', hidden: true });
    const usage = !planNew && day.qt
      ? api('qt_usage', { params: { date: day.date } }).catch(() => null)
      : Promise.resolve(null);
    usage.then((u) => {
      const summary = usageSummary(u);
      const again = u?.dates.length > 1 ? h('span', null, `${u.dates.map(formatDateShort).join(', ')}에 공개하는 본문이에요. 고치면 모든 날짜에 함께 바뀌어요.`) : null;
      if (!summary && !again) return;
      usageNote.hidden = false;
      if (!summary) { usageNote.replaceChildren(again); return; }
      usageNote.replaceChildren(
        h('strong', null, `회원 기록이 있는 글이에요 · ${summary}`),
        again || '',
        h('span', null, '글자를 고치는 건 괜찮아요. 본문 범위의 책·장을 바꾸거나 하이라이트한 구절이 바뀌는 수정이면 저장 전에 한 번 더 여쭤볼게요.'));
    });
    let dateField = null;
    if (planNew) {
      const input = h('input', { type: 'date', name: 'date', id: 'f-open-date', required: true, value: suggestOpenDate() });
      const hint = h('span', { class: 'hint' });
      const update = () => {
        hint.textContent = openDateHint(input.value);
        hint.classList.toggle('hint-warn', state.plan.taken[input.value] !== undefined);
      };
      input.addEventListener('input', update);
      update();
      dateField = h('div', { class: 'field' }, h('label', { for: 'f-open-date' }, '오늘 QT 공개일'), input, hint);
    }
    const form = h('form', { class: 'form' },
      dateField,
      field('제목', h('input', { type: 'text', name: 'title', maxlength: 100, value: qt.title || '' })),
      field('본문 범위', h('input', { type: 'text', name: 'reference', maxlength: 100, value: qt.reference || '', placeholder: planNew ? `예: ${bookName(planBook)} 3장 · ${bookName(planBook)} 1, 2장` : '예: 시편 23:1-6 (개역한글)' }),
        planNew ? `${bookName(planBook)}의 장을 적어 주세요. 이 범위로 권별 QT 목록에 자리 잡아요.` : null),
      field('유튜브 링크 (선택)', h('input', { type: 'url', name: 'youtube_url', maxlength: 500, value: qt.youtube_url || '', placeholder: 'https://youtu.be/...', inputmode: 'url' }),
        '말씀 낭독·찬양 영상 링크를 넣으면 본문 위에 "말씀 듣기"가 표시돼요.'),
      field('말씀 본문', h('textarea', { name: 'passage', class: 'tall', value: qt.passage || '' }),
        `한 줄에 한 절씩, 절 번호로 시작해 주세요. 예: 1 여호와는 나의 목자시니… (${PASSAGE_PREVIEW_LINES}절이 넘으면 '더보기'로 접혀요)`),
      commentaryField(qt.commentary || ''),
      Array.from({ length: MAX_QUESTIONS }, (_, i) => field(`묵상 질문 ${i + 1} (선택)`,
        h('textarea', { name: 'question', id: `f-question${i + 1}`, class: 'short', maxlength: 500, value: qt.questions?.[i] || '' }),
        i === 0 ? `최대 ${MAX_QUESTIONS}개까지 등록할 수 있어요. 해설 아래에 따로 보여요.` : null)),
      err);

    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, '저장');
    const cancelBtn = h('button', { class: 'btn', type: 'button' }, '취소');
    form.append(h('div', { class: 'form-actions' },
      day.qt && !day.qt.source_date ? h('button', {
        class: 'btn btn-danger',
        type: 'button',
        onclick: () => {
          usage.then((u) => {
            const summary = usageSummary(u);
            const more = summary ? `\n\n이 글에는 ${summary} 기록이 있어요. 삭제하면 완료 기록이 성경 읽기 집계에서 빠지고, 묵상·하이라이트는 본문 없이 남아요.` : '';
            if (!confirm(`${formatDay(day.date)}의 말씀과 해설을 삭제할까요?${more}`)) return;
            submitQt('qt_delete', { date: day.date });
          });
        },
      }, '삭제') : null,
      h('span', { class: 'spacer' }),
      cancelBtn,
      save));

    async function submitQt(route, body) {
      err.textContent = '';
      save.disabled = true;
      try {
        const data = await api(route, { body });
        // The passage may be on screen under another of its dates (다시 공개).
        const of = (q, d) => q?.source_date || d;
        if (state.day && state.day.date === body.date) state.day.qt = data.qt;
        else if (state.day?.qt && data.qt && of(state.day.qt, state.day.date) === of(data.qt, body.date)) {
          state.day.qt = { ...data.qt, date: state.day.date, source_date: state.day.qt.source_date };
        }
        state.playing = '';
        clearQtDraft(draftKey);
        dlg.close();
        if (planNew) {
          // Show the new entry under the book its reference names (normally this one).
          const books = parseReference(body.reference).map((r) => r.book);
          const b = books.includes(planBook) ? planBook : books[0] || planBook;
          afterQtChange({ reopen: false });
          location.hash = `#plan/${b}/${body.date}`;
        } else if (route === 'qt_delete' && state.view === 'plan') {
          afterQtChange({ reopen: false });
          location.hash = `#plan/${state.plan.book}`;
        } else {
          afterQtChange();
        }
        toast(route === 'qt_delete' ? '삭제했어요.' : planNew ? `등록했어요. ${formatDay(body.date)}에 오늘 QT로 공개돼요.` : '저장했어요.');
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        save.disabled = false;
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const questions = fd.getAll('question').map((q) => String(q).trim()).filter(Boolean);
      fd.delete('question');
      const body = { date: day.date, ...Object.fromEntries(fd), questions };
      if (planNew) {
        if (!isValidDate(body.date)) { err.textContent = '오늘 QT 공개일을 골라 주세요.'; return; }
        const name = bookName(planBook);
        if (!parseReference(body.reference).some((r) => r.book === planBook)
          && !confirm(`본문 범위에 ${name}이(가) 없어서 권별 QT의 ${name} 목록에는 나오지 않아요. 그래도 저장할까요?`)) return;
        body.create_only = 1;
        submitQt('qt_save', body);
        return;
      }
      usage.then((u) => {
        const warn = editWarnings(u, qt, body);
        if (warn.length && !confirm(`${warn.join('\n\n')}\n\n그래도 저장할까요?`)) return;
        submitQt('qt_save', body);
      });
    });

    // Unsaved typing is kept per date in this browser, so closing the editor (or
    // reloading the page) never loses it. Saving or deleting clears the draft.
    const original = qtFormValues(qt);
    const notice = h('div', { class: 'draft-notice', role: 'status', hidden: true });
    const draft = readQtDraft(draftKey);
    if (draft && !sameQtValues(draft.values, original)) {
      fillQtForm(form, draft.values);
      const changedSince = draft.base && !sameQtValues(draft.base, original);
      notice.append(
        h('span', null, h('strong', null, '저장하지 않은 작성 내용을 불러왔어요.'),
          ` (${formatStamp(stampOf(draft.at))})`,
          changedSince ? h('span', { class: 'draft-warn' }, ' 그 사이 저장된 내용이 바뀌었으니 확인 후 저장해 주세요.') : null),
        h('button', {
          class: 'btn btn-sm',
          type: 'button',
          onclick: () => {
            if (!confirm('불러온 작성 내용을 지우고 저장된 내용으로 되돌릴까요?')) return;
            fillQtForm(form, original);
            clearQtDraft(draftKey);
            notice.hidden = true;
          },
        }, '저장된 내용으로 되돌리기'));
      notice.hidden = false;
    }
    form.addEventListener('input', () => {
      const values = collectQtForm(form);
      if (sameQtValues(values, original)) clearQtDraft(draftKey);
      else writeQtDraft(draftKey, { values, base: original, at: Date.now() });
    });
    cancelBtn.onclick = () => {
      if (readQtDraft(draftKey) && !confirm('작성 중인 내용을 버리고 닫을까요?')) return;
      clearQtDraft(draftKey);
      dlg.close();
    };
    dlg.onclose = () => {
      if (readQtDraft(draftKey)) toast('작성 중인 내용은 임시 저장했어요. 다시 열면 이어서 쓸 수 있어요.');
      dlg.onclose = null;
    };

    dlg.setAttribute('data-sticky', '');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, planNew ? `${bookName(planBook)} · 권별 QT 등록` : `${formatDay(day.date)} 말씀·해설`), closeButton(dlg)),
      usageNote, notice, form));
    dlg.showModal();
  }
  /** "오늘 QT 완료 3명 · 권별 QT 완료 2명 · 하이라이트 1명 · 묵상 4개", or '' when nobody has a record. */
  function usageSummary(u) {
    if (!u) return '';
    return [
      u.checks ? `오늘 QT 완료 ${u.checks}명` : '',
      u.plan_checks ? `권별 QT 완료 ${u.plan_checks}명` : '',
      u.highlighters ? `하이라이트 ${u.highlighters}명` : '',
      u.notes ? `묵상·감사 ${u.notes}개` : '',
    ].filter(Boolean).join(' · ');
  }

  /**
   * What this edit would disturb: completions follow the reference's book/chapters (성경 읽기),
   * and highlights point at a line position in the passage, so only changes to those matter.
   */
  function editWarnings(u, before, after) {
    if (!u) return [];
    const warn = [];
    const done = u.checks + u.plan_checks;
    const chapters = (ref) => JSON.stringify(parseReference(ref || ''));
    if (done && chapters(before.reference) !== chapters(after.reference)) {
      warn.push(`본문 범위의 책·장이 바뀌어요 ("${before.reference}" → "${after.reference}"). `
        + `이 글을 완료한 ${done}명의 기록이 새 범위로 다시 계산돼 성경 읽기 배지가 바뀔 수 있어요.`);
    }
    if (u.highlight_lines.length) {
      const old = passageLines(before.passage || '');
      const now = passageLines(after.passage || '');
      const moved = u.highlight_lines.filter((i) => old[i]?.text !== now[i]?.text || old[i]?.verse !== now[i]?.verse).length;
      if (moved) {
        warn.push(`회원이 하이라이트한 구절 ${moved}곳의 위치나 내용이 바뀌어요. `
          + '오늘 QT 화면의 표시가 다른 구절로 옮겨지거나 사라질 수 있어요. (내 기록 › 하이라이트 목록에는 원래 구절이 그대로 남아요)');
      }
    }
    return warn;
  }

  /** After a QT is saved, moved or deleted: drop cached copies and redraw what is on screen. */
  function afterQtChange({ reopen = true } = {}) {
    invalidatePlan();
    state.plan.item = {};
    state.earlier = {};
    refreshMonth();
    if (!reopen) return;
    if (state.view === 'plan') openPlan(state.plan.book, state.plan.date);
    else renderDay();
  }

  /** 권별 QT registration: the first free day after the last scheduled QT (or after today). */
  function suggestOpenDate() {
    const taken = state.plan.taken;
    let d = state.today;
    for (const t of Object.keys(taken)) if (t > d) d = t;
    do d = addDays(d, 1); while (taken[d] !== undefined);
    return d;
  }

  function openDateHint(date) {
    if (!isValidDate(date)) return '오늘 QT로 공개될 날짜를 골라 주세요.';
    const t = state.plan.taken[date];
    if (t !== undefined) return `이 날짜에는 이미 QT가 있어요${t ? ` (${t})` : ''}. 다른 날짜를 골라 주세요.`;
    if (date <= state.today) return `${formatDay(date)}: 오늘이거나 지난 날짜라 저장하면 오늘 QT에 바로 보여요.`;
    return `${formatDay(date)} 00:00(회원마다 현지 시간)에 오늘 QT로 공개돼요. 권별 QT에서는 회원에게 바로 보여요.`;
  }

  /** Change the date a not-yet-released QT opens as 오늘 QT (members' 권별 QT records move with it). */
  function openQtMove(n, date) {
    const dlg = $('#qt-dialog');
    const qt = state.plan.item[date]?.qt || state.plan.books[n - 1].entries.find((e) => e.dates.includes(date)) || {};
    const stay = state.plan.date !== date; // opened from 공개 일정, on another date of the passage
    const input = h('input', { type: 'date', id: 'f-move-date', required: true, min: state.today, value: date });
    const hint = h('span', { class: 'hint' });
    const update = () => {
      hint.textContent = input.value === date ? '지금 공개일이에요.' : openDateHint(input.value);
      hint.classList.toggle('hint-warn', input.value !== date && state.plan.taken[input.value] !== undefined);
    };
    input.addEventListener('input', update);
    update();
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, '공개일 변경');
    const form = h('form', { class: 'form' },
      h('p', { class: 'muted' }, [qt.reference, qt.title].filter(Boolean).join(' · ')),
      h('div', { class: 'field' }, h('label', { for: 'f-move-date' }, '오늘 QT 공개일'), input, hint),
      h('p', { class: 'hint' }, '회원이 미리 남긴 묵상·감사, 하이라이트, 권별 QT 완료 기록도 함께 옮겨져요. 공개된 뒤에는 날짜를 바꿀 수 없어요.'),
      err,
      h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, '취소'), save));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      err.textContent = '';
      const to = input.value;
      if (!isValidDate(to)) { err.textContent = '날짜를 골라 주세요.'; return; }
      if (to === date) { dlg.close(); return; }
      save.disabled = true;
      try {
        await api('qt_move', { body: { from: date, to } });
        const draft = readQtDraft(date); // an unsaved edit follows the entry
        if (draft) { writeQtDraft(to, draft); clearQtDraft(date); }
        if (state.day && (state.day.date === date || state.day.date === to)) state.day = null;
        dlg.close();
        afterQtChange({ reopen: stay });
        if (!stay) location.hash = `#plan/${n}/${to}`;
        toast(`${formatDay(to)} 공개로 옮겼어요.`);
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        save.disabled = false;
      }
    });
    dlg.onclose = null;
    dlg.removeAttribute('data-sticky');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, '오늘 QT 공개일 변경'), closeButton(dlg)), form));
    if (!dlg.open) dlg.showModal();
  }

  /** The first `days` free days in a row, after `after`. */
  function freeRun(days, after = state.today) {
    let start = addDays(after, 1);
    for (let d = start, n = 0; n < days; d = addDays(d, 1)) {
      if (state.plan.taken[d] !== undefined) { n = 0; start = addDays(d, 1); } else n++;
    }
    return start;
  }

  /** After dates were taken back: leave a passage page that was on one of them, and redraw. */
  function afterReopenCancel(n, dates) {
    if (state.day && state.day.date > state.today) state.day = null;
    const gone = dates.includes(state.plan.date);
    afterQtChange({ reopen: !gone });
    if (gone) location.hash = `#plan/${n}`; // falls back to where the passage is read now
    toast('다시 공개를 취소했어요.');
  }

  const confirmReopenCancel = (label) => confirm(`${label} 다시 공개를 취소할까요? 본문과 이미 공개된 날짜의 기록은 그대로 남아요.`);

  /**
   * 다시 공개 (admin): the dates one passage opens on, and one more of them. The passage isn't copied;
   * every date keeps its own notes and completions.
   */
  function openQtReopen(n, entry, what) {
    const dlg = $('#qt-dialog');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, '다시 공개');
    const run = async (route, body, done) => {
      err.textContent = '';
      save.disabled = true;
      try {
        await api(route, { body });
        dlg.close();
        done();
      } catch (ex) {
        err.textContent = ex.message;
        save.disabled = false;
      }
    };
    const cancel = (d) => {
      if (confirmReopenCancel(formatDay(d))) run('qt_reopen_cancel', { dates: [d] }, () => afterReopenCancel(n, [d]));
    };

    const small = (label, onclick, cls = '') => h('button', { class: `btn btn-sm ${cls}`, type: 'button', onclick }, label);
    const schedule = h('ul', { class: 'open-dates' }, entry.dates.map((d, i) => h('li', null,
      h('strong', null, formatDateShort(d)),
      h('span', { class: 'muted small' }, `${i === 0 ? '첫 공개' : `${i + 1}번째 공개`}${d > state.today ? ' 예정' : ''}`),
      h('span', { class: 'spacer' }),
      i > 0 && d > releaseFrontier() ? [small('변경', () => openQtMove(n, d)), small('취소', () => cancel(d), 'btn-danger')] : null)));

    const first = entry.dates[0];
    const input = h('input', {
      type: 'date', id: 'f-reopen-date', required: true, min: state.today, value: freeRun(1, first > state.today ? first : state.today),
    });
    const hint = h('span', { class: 'hint' });
    const update = () => {
      const d = input.value;
      const ok = isValidDate(d);
      const taken = ok && state.plan.taken[d] !== undefined;
      const early = ok && d <= first;
      hint.textContent = !ok ? '날짜를 골라 주세요.'
        : taken ? `이미 QT가 있는 날짜예요 (${formatDateShort(d)}). 다른 날짜를 골라 주세요.`
          : early ? `첫 공개일(${formatDateShort(first)})보다 뒤의 날짜를 골라 주세요.`
            : d > state.today ? `${formatDay(d)} 00:00(회원마다 현지 시간)에 오늘 QT로 다시 공개돼요. 권별 QT에서도 그날부터 다시 완료할 수 있어요.`
              : '오늘로 저장하면 바로 오늘 QT에 보이고, 되돌릴 수 없어요.';
      hint.classList.toggle('hint-warn', taken || early);
      save.disabled = !ok || taken || early || d < state.today;
    };
    input.addEventListener('input', update);
    update();
    const form = h('form', { class: 'form' }, schedule,
      h('div', { class: 'field' }, h('label', { for: 'f-reopen-date' }, '다시 공개할 날짜'), input, hint),
      h('p', { class: 'hint' }, '같은 본문을 새 날짜에 한 번 더 공개해요. 지난 공개의 묵상·감사, 하트, 완료 기록은 그대로 남고, 새 날짜에 완료하면 한 번 더 읽은 것으로 세어요.'),
      err,
      h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, '닫기'), save));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const start = input.value;
      run('qt_reopen', { dates: [first], start }, () => {
        if (state.day?.date === start) state.day = null;
        afterQtChange();
        toast(`${formatDay(start)}에 다시 공개돼요.`);
      });
    });
    dlg.onclose = null;
    dlg.removeAttribute('data-sticky');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, `${what} · 공개 일정`), closeButton(dlg)), form));
    if (!dlg.open) dlg.showModal();
  }

  /**
   * 공개일 일괄 등록 (admin): give a run of a book's passages their dates in one go, a day each from the
   * chosen date. By round: the 1st opening, the 2nd (다시 공개), … A passage that already has a date for
   * that round moves unless it has begun to open; one that has only the rounds before it gets a new one.
   */
  function openQtSchedule(n, entries) {
    const dlg = $('#qt-dialog');
    const frontier = releaseFrontier();
    const roundName = (k) => (k === 1 ? '첫 공개' : `${k}번째 공개`);
    /** What this round can do with a passage: 'move', 'add', 'fixed' (already open), or 'none' (no earlier round yet). */
    const kind = (e, k) => {
      const now = e.dates[k - 1];
      if (now) return now > frontier ? 'move' : 'fixed';
      return e.dates.length === k - 1 ? 'add' : 'none';
    };
    const rounds = Array.from({ length: Math.max(...entries.map((e) => e.dates.length)) + 1 }, (_, i) => i + 1);
    const round = h('select', { id: 'f-sch-round' }, rounds.map((k) => {
      const c = { move: 0, add: 0, fixed: 0 };
      for (const e of entries) c[kind(e, k)]++;
      const what = [c.fixed && `공개됨 ${c.fixed}`, c.move && `예정 ${c.move}`, k > 1 && c.add && `미등록 ${c.add}`].filter(Boolean).join(' · ');
      return h('option', { value: k }, `${roundName(k)} (${what})`);
    }));
    round.value = rounds.find((k) => entries.some((e) => ['move', 'add'].includes(kind(e, k))));
    const options = () => entries.map((e, i) => h('option', { value: i }, e.label || e.title || formatDateShort(e.date)));
    const from = h('select', { id: 'f-sch-from', 'aria-label': '시작 장' }, options());
    const to = h('select', { id: 'f-sch-to', 'aria-label': '끝 장' }, options());
    const start = h('input', { type: 'date', id: 'f-sch-start', required: true, min: state.today });
    const skip = h('input', { type: 'checkbox', id: 'f-sch-skip' });
    const hint = h('p', { class: 'hint', role: 'status' });
    const list = h('ul', { class: 'open-preview', tabindex: '0', 'aria-label': '공개 날짜 미리보기' });
    const cancelBox = h('div');
    const err = h('p', { class: 'form-error', role: 'alert' });
    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, '공개일 저장');
    const k = () => Number(round.value);
    const chosen = () => entries.slice(Number(from.value), Number(to.value) + 1);
    const targets = () => chosen().filter((e) => ['move', 'add'].includes(kind(e, k())));
    let rows = [];

    /** A new round or range: start from its present first date, or the first free run long enough. */
    const suggest = () => {
      const t = targets();
      const dates = t.map((e) => e.dates[k() - 1]).filter(Boolean).sort();
      const after = t.reduce((d, e) => (e.dates[k() - 2] > d ? e.dates[k() - 2] : d), state.today);
      start.value = dates[0] || freeRun(Math.max(t.length, 1), after);
    };
    const update = () => {
      err.textContent = '';
      const t = targets();
      const fixed = chosen().filter((e) => kind(e, k()) === 'fixed').length;
      const none = chosen().length - t.length - fixed;
      const leaving = new Set(t.map((e) => e.dates[k() - 1]).filter(Boolean));
      const busy = (d) => state.plan.taken[d] !== undefined && !leaving.has(d);
      const ok = isValidDate(start.value) && start.value >= state.today;
      let d = start.value;
      rows = !ok ? [] : t.map((e) => {
        if (skip.checked) while (busy(d)) d = addDays(d, 1);
        const row = { e, was: e.dates[k() - 1], to: d, taken: busy(d), order: d <= e.dates[k() - 2] || d >= e.dates[k()] };
        d = addDays(d, 1);
        return row;
      });
      const taken = rows.filter((x) => x.taken);
      const order = rows.filter((x) => x.order);
      const changed = rows.filter((x) => x.to !== x.was);
      const used = new Set(rows.map((x) => x.to));
      const empty = [...leaving].filter((x) => !used.has(x)).length;
      list.replaceChildren(...rows.map((x) => h('li', { class: x.taken || x.order ? 'bad' : null },
        h('strong', null, x.e.label || x.e.title || '—'),
        h('span', null, formatDateShort(x.to)),
        h('span', { class: 'muted small' }, x.taken ? `이미 있음: ${state.plan.taken[x.to] || 'QT'}`
          : x.order ? '앞뒤 회차와 순서가 맞지 않음'
            : !x.was ? '새로 등록' : x.was === x.to ? '그대로' : `지금 ${formatDateShort(x.was)}`))));
      list.hidden = !rows.length;
      const bad = taken.length || order.length;
      hint.textContent = !t.length ? '고른 범위에 이 회차의 날짜를 정할 수 있는 본문이 없어요.'
        : !ok ? '오늘 이후의 시작일을 골라 주세요.'
          : taken.length ? `이미 QT가 있는 날짜가 ${taken.length}일 있어요. 시작일을 바꾸거나 "이미 QT가 있는 날은 건너뛰기"를 켜 주세요.`
            : order.length ? `${order.length}편이 앞뒤 회차의 공개일과 순서가 맞지 않아요. 시작일을 바꿔 주세요.`
              : !changed.length ? '지금 공개일과 같아요. 시작일을 바꿔 주세요.'
                : [`${formatDateShort(rows[0].to)}부터 ${formatDateShort(rows[rows.length - 1].to)}까지 하루에 하나씩, ${rows.length}편을 장 순서대로 공개해요.`,
                  fixed && `이미 공개된 ${fixed}편은 바뀌지 않아요.`,
                  none && `앞 회차가 없는 ${none}편은 빠져요.`,
                  empty && `원래 날짜 중 ${empty}일은 오늘 QT가 비게 돼요.`,
                  rows[0].to <= frontier && '곧바로 공개가 시작되는 날짜는 저장한 뒤 바꿀 수 없어요.'].filter(Boolean).join(' ');
      hint.classList.toggle('hint-warn', !!bad);
      save.disabled = !ok || !!bad || !changed.length;
      const planned = k() > 1 ? [...leaving] : [];
      cancelBox.hidden = !planned.length;
      cancelBox.replaceChildren(...(planned.length ? [h('button', {
        class: 'btn btn-sm btn-danger', type: 'button',
        onclick: async () => {
          if (!confirmReopenCancel(`고른 범위에 예정된 ${roundName(k())} ${planned.length}편의`)) return;
          try {
            await api('qt_reopen_cancel', { body: { dates: planned } });
            dlg.close();
            afterReopenCancel(n, planned);
          } catch (ex) { err.textContent = ex.message; }
        },
      }, `예정된 ${planned.length}편 취소`)] : []));
    };
    round.addEventListener('change', () => { suggest(); update(); });
    from.addEventListener('change', () => { if (Number(to.value) < Number(from.value)) to.value = from.value; suggest(); update(); });
    to.addEventListener('change', () => { if (Number(to.value) < Number(from.value)) from.value = to.value; suggest(); update(); });
    start.addEventListener('input', update);
    skip.addEventListener('change', update);
    to.value = entries.length - 1;
    suggest();
    update();

    const form = h('form', { class: 'form' },
      h('div', { class: 'field' }, h('label', { for: 'f-sch-round' }, '공개 회차'), round),
      h('div', { class: 'field' }, h('label', { for: 'f-sch-from' }, '본문 범위'), h('div', { class: 'range-row' }, from, h('span', null, '~'), to)),
      h('div', { class: 'field' }, h('label', { for: 'f-sch-start' }, '공개 시작일'), start),
      h('label', { class: 'check-row' }, skip, '이미 QT가 있는 날은 건너뛰기'),
      hint, list, cancelBox,
      h('p', { class: 'hint' }, '회원이 권별 QT에서 미리 남긴 묵상·감사, 하이라이트, 완료 기록은 바뀐 날짜로 함께 옮겨져요. 두 번째 공개부터는 지난 공개의 기록이 그대로 남고 새 날짜에 다시 완료할 수 있어요.'),
      err,
      h('div', { class: 'form-actions' }, h('span', { class: 'spacer' }),
        h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, '닫기'), save));
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const changed = rows.filter((x) => x.to !== x.was);
      const moves = changed.filter((x) => x.was).map((x) => ({ from: x.was, to: x.to }));
      const adds = changed.filter((x) => !x.was).map((x) => ({ date: x.e.dates[0], to: x.to }));
      const last = rows[rows.length - 1].to;
      err.textContent = '';
      save.disabled = true;
      try {
        await api('qt_schedule', { body: { moves, adds } });
        // Unsaved edits follow their entries; read them all first, as dates may swap.
        const drafts = moves.map((m) => [m, readQtDraft(m.from)]).filter(([, draft]) => draft);
        for (const [m] of drafts) clearQtDraft(m.from);
        for (const [m, draft] of drafts) writeQtDraft(m.to, draft);
        if (state.day && [...moves, ...adds].some((m) => m.from === state.day.date || m.to === state.day.date)) state.day = null;
        dlg.close();
        afterQtChange();
        toast(`${changed.length}편의 공개일을 저장했어요. (${formatDateShort(rows[0].to)} ~ ${formatDateShort(last)})`);
      } catch (ex) {
        err.textContent = ex.message;
        save.disabled = false;
      }
    });
    dlg.onclose = null;
    dlg.removeAttribute('data-sticky');
    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, `${bookName(n)} · 공개일 일괄 등록`), closeButton(dlg)), form));
    if (!dlg.open) dlg.showModal();
  }

  // ---------- QT editor drafts (localStorage, this browser only) ----------
  const QT_DRAFT_PREFIX = 'bibleqt:qt-draft:';
  const QT_FIELDS = ['title', 'reference', 'youtube_url', 'passage', 'commentary'];

  function qtFormValues(qt) {
    const v = Object.fromEntries(QT_FIELDS.map((k) => [k, qt[k] || '']));
    v.questions = Array.from({ length: MAX_QUESTIONS }, (_, i) => qt.questions?.[i] || '');
    return v;
  }

  function collectQtForm(form) {
    const v = Object.fromEntries(QT_FIELDS.map((k) => [k, form.elements[k].value]));
    v.questions = [...form.querySelectorAll('[name="question"]')].map((el) => el.value);
    return v;
  }

  function fillQtForm(form, values) {
    for (const k of QT_FIELDS) form.elements[k].value = values[k] ?? '';
    form.querySelectorAll('[name="question"]').forEach((el, i) => { el.value = values.questions?.[i] ?? ''; });
    form.dispatchEvent(new Event('md-refresh'));
  }

  function sameQtValues(a, b) {
    const norm = (v) => JSON.stringify([...QT_FIELDS.map((k) => (v?.[k] ?? '').trim()), ...(v?.questions || []).map((q) => (q ?? '').trim())]);
    return norm(a) === norm(b);
  }

  const readQtDraft = (date) => readDraft(QT_DRAFT_PREFIX + date);
  const writeQtDraft = (date, draft) => writeDraft(QT_DRAFT_PREFIX + date, draft);
  const clearQtDraft = (date) => clearDraft(QT_DRAFT_PREFIX + date);

  function readDraft(key) {
    try {
      const d = JSON.parse(localStorage.getItem(key) || 'null');
      return d && typeof d.values === 'object' ? d : null;
    } catch { return null; }
  }

  function writeDraft(key, draft) {
    try { localStorage.setItem(key, JSON.stringify(draft)); } catch { /* storage full or blocked */ }
  }

  function clearDraft(key) {
    try { localStorage.removeItem(key); } catch { /* ignore */ }
  }

  /** Epoch ms → "YYYY-MM-DD HH:MM:SS" in local time, the stamp format formatStamp() reads. */
  function stampOf(ms) {
    const d = new Date(ms);
    return `${ymd(d.getFullYear(), d.getMonth() + 1, d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`;
  }

  // ---------- commentary field: Markdown toolbar + preview ----------
  const MD_TOOLS = [
    { label: '큰 제목', title: '큰 제목 (# )', line: '# ' },
    { label: '소제목', title: '소제목 (## )', line: '## ' },
    { label: '굵게', title: '굵게 (**글자**)', wrap: '**', cls: 'md-tool-b' },
    { label: '형광펜', title: '형광펜 (==글자==)', wrap: '==', cls: 'md-tool-mark' },
    { label: '기울임', title: '기울임 (*글자*)', wrap: '*', cls: 'md-tool-i' },
    { label: '목록', title: '목록 (- )', line: '- ' },
    { label: '번호', title: '번호 목록 (1. )', line: 'n' },
    { label: '인용', title: '인용 (> )', line: '> ' },
    { label: '이미지', title: '이미지 올리기 (붙여넣기·끌어다 놓기도 돼요)', image: true, cls: 'md-tool-img' },
  ];

  const COMMENTARY_HINT = `빈 줄로 문단을 나눕니다. 마크다운 사용 가능: # 큰 제목, ## 소제목, **굵게**, ==형광펜==, *기울임*, - 목록, 1. 번호, > 인용. `
    + `이미지는 [이미지] 버튼·붙여넣기·끌어다 놓기로 올리거나, 이미지 주소(https://…jpg 등)를 한 줄에 붙여 넣으세요.`;

  function commentaryField(value, {
    name = 'commentary', id = 'f-commentary', label = '본문 해설',
    hint = `${COMMENTARY_HINT} ${COMMENTARY_PREVIEW_LINES}줄이 넘으면 '더보기'로 접혀요.`, tall = 'tall',
  } = {}) {
    const ta = h('textarea', { name, id, class: tall, value });
    const preview = h('div', { class: 'md-preview commentary md', hidden: true, 'aria-live': 'polite' });
    const previewBtn = h('button', { class: 'md-tool md-preview-btn', type: 'button', 'aria-pressed': 'false' }, '미리보기');
    const showPreview = (on) => {
      previewBtn.setAttribute('aria-pressed', String(on));
      previewBtn.textContent = on ? '편집하기' : '미리보기';
      if (on) preview.replaceChildren(...(ta.value.trim() ? renderMarkdown(ta.value) : [h('p', { class: 'muted' }, '내용이 없어요.')]));
      preview.hidden = !on;
      ta.hidden = on;
      toolbar.querySelectorAll('.md-tool:not(.md-preview-btn)').forEach((b) => { b.disabled = on; });
    };
    previewBtn.onclick = () => showPreview(preview.hidden);

    // Images: pick, paste or drop -> upload -> "![](uploads/…)" on its own line at the cursor.
    const status = h('span', { class: 'md-status', role: 'status' });
    const picker = h('input', { type: 'file', accept: 'image/jpeg,image/png,image/gif,image/webp', multiple: true, hidden: true });
    const insertBlock = (text) => {
      const { selectionStart: a, selectionEnd: b, value: v } = ta;
      const before = a > 0 && v[a - 1] !== '\n' ? '\n' : '';
      const after = v[b] === '\n' ? '' : '\n';
      ta.setRangeText(before + text + after, a, b, 'end');
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const uploadImages = async (files) => {
      const images = [...files].filter((f) => /^image\/(jpeg|png|gif|webp)$/.test(f.type));
      if (!images.length) { toast('JPG, PNG, GIF, WebP 이미지만 올릴 수 있어요.'); return; }
      for (const [i, file] of images.entries()) {
        if (file.size > 15 * 1024 * 1024) { toast(`${file.name}: 15MB 이하로 올려 주세요.`); continue; }
        status.textContent = `이미지 올리는 중… ${images.length > 1 ? `(${i + 1}/${images.length})` : ''}`;
        const fd = new FormData();
        fd.append('image', file);
        try {
          const data = await api('qt_image_upload', { body: fd });
          insertBlock(`![](${data.url})`);
        } catch (ex) {
          toast(ex.message);
        }
      }
      status.textContent = '';
    };
    picker.addEventListener('change', () => { if (picker.files.length) uploadImages(picker.files); picker.value = ''; });
    ta.addEventListener('paste', (e) => {
      const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
      if (files.length) { e.preventDefault(); uploadImages(files); }
    });
    ta.addEventListener('dragover', (e) => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); ta.classList.add('drop-target'); } });
    ta.addEventListener('dragleave', () => ta.classList.remove('drop-target'));
    ta.addEventListener('drop', (e) => {
      ta.classList.remove('drop-target');
      if (!e.dataTransfer.files.length) return;
      e.preventDefault();
      ta.focus();
      uploadImages(e.dataTransfer.files);
    });

    const apply = (tool) => {
      if (tool.image) { picker.click(); return; }
      const { selectionStart: a, selectionEnd: b, value: v } = ta;
      ta.focus();
      if (tool.wrap) {
        const w = tool.wrap;
        const sel = v.slice(a, b) || '글자';
        ta.setRangeText(w + sel + w, a, b, 'end');
        ta.setSelectionRange(a + w.length, a + w.length + sel.length);
      } else {
        // Prefix every selected line; toggle off when all already have it.
        const start = v.lastIndexOf('\n', a - 1) + 1;
        const endNl = v.indexOf('\n', b > a && v[b - 1] === '\n' ? b - 1 : b);
        const end = endNl === -1 ? v.length : endNl;
        const lines = v.slice(start, end).split('\n');
        const re = tool.line === 'n' ? /^\d{1,3}[.)]\s+/ : new RegExp('^' + tool.line.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
        const all = lines.every((l) => re.test(l));
        const strip = (l) => l.replace(/^(#{1,3}\s+|[-*+]\s+|\d{1,3}[.)]\s+|>\s?)/, '');
        const out = lines.map((l, i) => (all ? l.replace(re, '') : (tool.line === 'n' ? `${i + 1}. ` : tool.line) + strip(l)));
        const text = out.join('\n');
        ta.setRangeText(text, start, end, 'select');
      }
      ta.dispatchEvent(new Event('input', { bubbles: true }));
    };

    const toolbar = h('div', { class: 'md-toolbar', role: 'toolbar', 'aria-label': `${label} 서식` },
      MD_TOOLS.map((t) => h('button', {
        class: `md-tool ${t.cls || ''}`, type: 'button', title: t.title,
        onmousedown: (e) => e.preventDefault(), // keep the textarea selection
        onclick: () => apply(t),
      }, t.cls === 'md-tool-mark' ? h('span', null, t.label) : t.label)),
      picker,
      h('span', { class: 'spacer' }),
      status,
      previewBtn);

    const wrap = h('div', { class: 'field' },
      h('label', { for: id }, label),
      h('div', { class: 'md-editor' }, toolbar, ta, preview),
      h('span', { class: 'hint' }, hint));
    // Draft restore / revert refills the textarea: return to edit mode.
    queueMicrotask(() => ta.form?.addEventListener('md-refresh', () => showPreview(false)));
    return wrap;
  }

  // ---------- day rollover ----------
  // A new day is released at 00:00 in the visitor's own time zone. An open tab learns the
  // new date from the server at that moment (and whenever it comes back to the foreground).
  async function refreshToday() {
    try {
      const me = await api('me');
      setAlerts(alertsFrom(me));
      // An admin may have changed my 공동체 meanwhile.
      if (state.user && me.user?.id === state.user.id) state.user = me.user;
      maybeOverlay(me);
      refreshKbNew();
      if (me.today === state.today) return;
      state.today = me.today;
      if (state.plan.days) state.plan.books = planByBook(state.plan.days); // a passage's new round may open today
      renderAccount();
      renderCalendar();
      renderDay();
      refreshMonth();
    } catch { /* offline: try again on the next wake-up */ }
  }

  function scheduleMidnight() {
    // Local midnight (daylight saving included): the next day opens for this visitor.
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    setTimeout(() => { refreshToday(); scheduleMidnight(); }, next - now + 1500);
  }

  // ---------- boot ----------
  async function init() {
    let first = null;
    ['#auth-dialog', '#qt-dialog', '#kb-dialog', '#guide-dialog', '#user-dialog', '#account-dialog', '#member-dialog', '#xmas-dialog', '#welcome-dialog', '#overlay-dialog', '#done-dialog'].forEach((s) => setupDialog($(s)));
    try {
      const me = await api('me');
      if (followUserLang(me.user)) return;
      first = me;
      state.user = me.user;
      state.draftOwner = me.user?.id || 0;
      state.today = me.today;
      state.guestDays = me.guest_days || state.guestDays;
      state.mustChangePassword = !!me.must_change_password;
      state.newComments = me.new_comments || 0;
      state.newLikes = me.new_likes || 0;
      state.newReports = me.new_reports || 0;
      state.newPrayers = me.new_prayers || [];
      state.musicUrl = me.music_url || '';
      state.prayerMusic = me.prayer_music_url || '';
      state.christmas = me.christmas || null;
    } catch {
      const now = new Date();
      state.today = ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
    }
    renderAccount();
    setupPush();
    window.addEventListener('hashchange', route);
    route();
    refreshGuideNew();
    refreshKbNew();
    trackVisit();
    scheduleMidnight();
    if (state.mustChangePassword) openAccount();
    maybeWelcome();
    maybeOverlay(first);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshToday(); });
  }

  init();
})();
