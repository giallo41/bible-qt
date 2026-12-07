'use strict';

(() => {
  const API_URL = 'api/index.php';
  const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];
  const KINDS = {
    meditation: { label: '묵상', placeholder: '오늘 말씀을 통해 받은 은혜와 깨달음을 적어 보세요.' },
    thanks: { label: '감사', placeholder: '오늘 감사한 일을 적어 보세요.' },
  };
  const NOTE_MAX = 2000;

  const state = {
    user: null,
    today: '',
    selected: '',
    viewYM: '',
    month: null, // { ym, qt:Set, checked:Set, completed, streak }
    day: null, // { date, qt, notes, checked } | { error }
    daySeq: 0,
    monthSeq: 0,
    kind: 'meditation',
    draft: '',
    editingId: null,
    busy: false,
    scrollToDay: false,
  };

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
  };
  function icon(name) {
    const span = document.createElement('span');
    span.innerHTML = `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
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

  // ---------- date helpers (all calendar math in UTC to avoid DST/timezone drift) ----------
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
    return `${m}월 ${d}일 (${WEEKDAYS[weekday(s)]})`;
  }
  function formatStamp(stamp) {
    // "YYYY-MM-DD HH:MM:SS" (KST, from server)
    const [date, time = ''] = stamp.split(' ');
    const [, m, d] = parts(date);
    return `${m}.${d} ${time.slice(0, 5)}`;
  }

  // ---------- API ----------
  async function api(route, { params, body } = {}) {
    const url = new URL(API_URL, location.href);
    url.searchParams.set('r', route);
    if (params) for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    const opts = { method: body ? 'POST' : 'GET', credentials: 'same-origin', headers: { 'X-Requested-With': 'fetch' } };
    if (body) {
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

  function refreshMonth() {
    loadMonth(state.viewYM);
  }

  // ---------- routing ----------
  function route() {
    let date = decodeURIComponent(location.hash.slice(1));
    if (!isValidDate(date)) date = state.today;
    if (date === state.selected) return;
    state.selected = date;
    state.editingId = null;
    state.draft = '';
    if (state.viewYM !== ymOf(date)) loadMonth(ymOf(date));
    else renderCalendar();
    loadDay(date);
    if (state.scrollToDay && window.matchMedia('(max-width: 959px)').matches) {
      const top = $('#day').getBoundingClientRect().top + window.scrollY - 64;
      window.scrollTo({ top, behavior: 'smooth' });
    }
    state.scrollToDay = false;
  }

  function go(date, { scroll = false } = {}) {
    state.scrollToDay = scroll;
    if (date === state.selected) {
      if (state.viewYM !== ymOf(date)) loadMonth(ymOf(date));
      return;
    }
    location.hash = date;
  }

  // ---------- account ----------
  function renderAccount() {
    const el = $('#account');
    if (!state.user) {
      el.replaceChildren(h('button', { class: 'btn btn-primary btn-sm', type: 'button', onclick: () => openAuth('login') }, '로그인'));
      return;
    }
    el.replaceChildren(
      h('span', { class: 'account-name' }, h('strong', null, state.user.name), '님'),
      state.user.is_admin ? h('span', { class: 'badge' }, '관리자') : null,
      h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: logout }, '로그아웃'),
    );
  }

  async function logout() {
    try {
      await api('logout', { body: {} });
    } catch { /* ignore */ }
    state.user = null;
    renderAccount();
    refreshMonth();
    loadDay(state.selected);
    toast('로그아웃했어요.');
  }

  function afterSignIn(user, message) {
    state.user = user;
    renderAccount();
    refreshMonth();
    loadDay(state.selected);
    toast(message);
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
      const cls = ['cal-cell',
        wd === 0 && 'sun', wd === 6 && 'sat',
        date === state.today && 'today',
        date > state.today && 'future',
        checked && 'checked',
        date === state.selected && 'selected',
      ].filter(Boolean).join(' ');
      let label = `${m}월 ${d}일 ${WEEKDAYS[wd]}요일`;
      if (date === state.today) label += ', 오늘';
      if (checked) label += ', QT 완료';
      else if (hasQt) label += ', 말씀 있음';
      grid.append(h('button', {
        class: cls,
        type: 'button',
        'aria-label': label,
        'aria-current': date === state.selected ? 'date' : null,
        onclick: () => go(date, { scroll: true }),
      },
      h('span', { class: 'cal-num' }, d),
      checked ? h('span', { class: 'cal-check' }, icon('check')) : hasQt ? h('span', { class: 'cal-dot' }) : null));
    }

    let foot;
    if (state.user && month) {
      foot = h('div', { class: 'cal-stats' },
        h('div', { class: 'stat' }, h('strong', null, month.completed), '일 완료'),
        h('div', { class: 'stat' }, h('strong', null, month.streak), '일 연속'));
    } else if (!state.user) {
      foot = h('p', { class: 'cal-hint' }, '로그인하면 날짜별 QT 완료를 기록할 수 있어요.');
    }

    $('#calendar').replaceChildren(
      h('div', { class: 'cal-head' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': '이전 달', onclick: () => loadMonth(addMonths(ym, -1)) }, icon('left')),
        h('h2', { class: 'cal-title', 'aria-live': 'polite' }, `${y}년 ${m}월`),
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': '다음 달', onclick: () => loadMonth(addMonths(ym, 1)) }, icon('right'))),
      grid,
      h('div', { class: 'cal-legend', 'aria-hidden': 'true' },
        h('span', null, h('i', { class: 'cal-dot' }), '말씀 있음'),
        state.user ? h('span', null, h('i', { class: 'legend-check' }), 'QT 완료') : null),
      h('div', { class: 'cal-foot' },
        foot,
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => go(state.today) }, '오늘')),
    );
  }

  // ---------- day view ----------
  function renderDay() {
    const date = state.selected;
    const day = state.day;
    const root = $('#day');
    const isFuture = date > state.today;

    const head = h('div', { class: 'day-head' },
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '이전 날', onclick: () => go(addDays(date, -1)) }, icon('left')),
      h('div', { class: 'day-title' },
        h('h1', null, formatDay(date)),
        date === state.today ? h('span', { class: 'badge' }, '오늘') : null),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': '다음 날', onclick: () => go(addDays(date, 1)) }, icon('right')),
      h('div', { class: 'day-actions' }, checkButton(day, isFuture)));

    if (!day) {
      root.replaceChildren(head, h('section', { class: 'card', 'aria-busy': 'true' },
        h('div', { class: 'skeleton lg' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton' }), h('div', { class: 'skeleton short' })));
      return;
    }
    if (day.error) {
      root.replaceChildren(head, h('section', { class: 'card empty-state' },
        h('p', null, day.error),
        h('button', { class: 'btn', type: 'button', onclick: () => loadDay(date) }, '다시 시도')));
      return;
    }

    root.replaceChildren(...[
      head,
      state.user?.is_admin ? h('div', { class: 'admin-bar' },
        h('button', { class: 'btn btn-sm', type: 'button', onclick: () => openQtEditor(day) }, day.qt ? '말씀·해설 편집' : '말씀·해설 등록')) : null,
      ...qtCards(day.qt),
      notesCard(day, isFuture),
    ].filter(Boolean));
  }

  function checkButton(day, isFuture) {
    const checked = !!day?.checked;
    if (!state.user) {
      return h('button', { class: 'check-btn', type: 'button', 'aria-pressed': 'false', onclick: () => openAuth('login') },
        h('span', { class: 'box' }, icon('check')), 'QT 완료 체크');
    }
    return h('button', {
      class: 'check-btn',
      type: 'button',
      'aria-pressed': String(checked),
      disabled: isFuture || !day || !!day.error || state.busy,
      title: isFuture ? '아직 오지 않은 날짜예요' : null,
      onclick: () => toggleCheck(!checked),
    }, h('span', { class: 'box' }, icon('check')), checked ? 'QT 완료' : 'QT 완료 체크');
  }

  function qtCards(qt) {
    if (!qt) {
      return [h('section', { class: 'card empty-state' },
        h('p', null, '이 날의 말씀이 아직 등록되지 않았어요.'))];
    }
    const cards = [];
    if (qt.title || qt.reference || qt.passage) {
      cards.push(h('section', { class: 'card', 'aria-label': '말씀 본문' },
        h('div', { class: 'card-label' }, '말씀'),
        qt.title ? h('h2', { class: 'qt-title' }, qt.title) : null,
        qt.reference ? h('p', { class: 'qt-ref' }, qt.reference) : null,
        qt.passage ? h('div', { class: 'passage' }, qt.passage.split('\n').filter((l) => l.trim()).map(verseLine)) : null));
    }
    if (qt.commentary) {
      cards.push(h('section', { class: 'card commentary', 'aria-label': '본문 해설' },
        h('div', { class: 'card-label' }, '본문 해설'),
        qt.commentary.split(/\n\s*\n/).map((p) => h('p', null, p.trim()))));
    }
    return cards;
  }

  function verseLine(line) {
    const m = line.trim().match(/^(\d{1,3})\s+(.+)$/);
    return m ? h('p', null, h('span', { class: 'verse-num' }, m[1]), m[2]) : h('p', null, line.trim());
  }

  function notesCard(day, isFuture) {
    const card = h('section', { class: 'card', 'aria-label': '나의 묵상과 감사' },
      h('div', { class: 'card-head' }, h('h2', { class: 'card-title' }, '나의 묵상 · 감사')));

    if (!state.user) {
      card.append(h('div', { class: 'locked' },
        h('p', null, '로그인하면 이 날의 묵상과 감사를 기록하고, QT 완료를 체크할 수 있어요.'),
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => openAuth('login') }, '로그인 / 회원가입')));
      return card;
    }

    if (isFuture) {
      card.append(h('p', { class: 'muted' }, '아직 오지 않은 날짜에는 기록할 수 없어요.'));
    } else {
      card.append(noteForm(day));
    }

    if (day.notes.length) {
      card.append(h('ul', { class: 'note-list' }, day.notes.map(noteItem)));
    } else if (!isFuture) {
      card.append(h('p', { class: 'muted', style: 'margin-top:14px;font-size:.9rem' }, '기록을 남기면 이 날짜가 자동으로 QT 완료로 체크돼요.'));
    }
    return card;
  }

  function counterText(len) { return `${len.toLocaleString()} / ${NOTE_MAX.toLocaleString()}`; }

  function noteForm(day) {
    const ta = h('textarea', {
      id: 'note-input',
      'aria-label': `${KINDS[state.kind].label} 내용`,
      placeholder: KINDS[state.kind].placeholder,
      maxlength: NOTE_MAX,
      rows: 4,
      value: state.draft,
    });
    const counter = h('span', { class: 'counter' }, counterText(state.draft.length));
    const submit = h('button', { class: 'btn btn-primary', type: 'submit', disabled: !state.draft.trim() || state.busy }, '기록하기');
    ta.addEventListener('input', () => {
      state.draft = ta.value;
      counter.textContent = counterText(ta.value.length);
      submit.disabled = !ta.value.trim() || state.busy;
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit(); }
    });

    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': '기록 종류' },
      Object.entries(KINDS).map(([k, v]) => h('button', {
        type: 'button',
        'aria-pressed': String(state.kind === k),
        onclick: () => { state.kind = k; renderDay(); $('#note-input')?.focus(); },
      }, v.label)));

    const form = h('form', {
      class: 'note-form',
      onsubmit: async (e) => {
        e.preventDefault();
        const body = ta.value.trim();
        if (!body || state.busy) return;
        await saveNote({ date: day.date, kind: state.kind, body }, () => { state.draft = ''; });
      },
    }, seg, ta, h('div', { class: 'form-row' }, counter, submit));
    return form;
  }

  function noteItem(note) {
    const meta = h('div', { class: 'note-meta' },
      h('span', { class: `kind kind-${note.kind}` }, KINDS[note.kind]?.label ?? note.kind),
      h('time', { datetime: note.created_at.replace(' ', 'T') }, formatStamp(note.created_at)),
      note.updated_at !== note.created_at ? h('span', null, '(수정됨)') : null);

    if (state.editingId === note.id) {
      const ta = h('textarea', { 'aria-label': '기록 수정', maxlength: NOTE_MAX, rows: 4, value: note.body });
      const save = h('button', { class: 'btn btn-primary btn-sm', type: 'submit' }, '저장');
      ta.addEventListener('input', () => { save.disabled = !ta.value.trim(); });
      const form = h('form', {
        class: 'note-edit',
        onsubmit: async (e) => {
          e.preventDefault();
          const body = ta.value.trim();
          if (!body || state.busy) return;
          await saveNote({ id: note.id, kind: note.kind, body }, () => { state.editingId = null; });
        },
      }, ta, h('div', { class: 'form-row' },
        h('button', { class: 'btn btn-ghost btn-sm', type: 'button', onclick: () => { state.editingId = null; renderDay(); } }, '취소'),
        save));
      requestAnimationFrame(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); });
      return h('li', { class: 'note-item' }, meta, form);
    }

    meta.append(h('span', { class: 'note-actions' },
      h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => { state.editingId = note.id; renderDay(); } }, '수정'),
      h('button', { class: 'btn btn-ghost btn-danger', type: 'button', onclick: () => deleteNote(note) }, '삭제')));
    return h('li', { class: 'note-item' }, meta, h('p', { class: 'note-body' }, note.body));
  }

  // ---------- mutations ----------
  async function withBusy(fn) {
    if (state.busy) return;
    state.busy = true;
    try {
      await fn();
    } catch (e) {
      toast(e.message);
      if (e.status === 401) { loadDay(state.selected); refreshMonth(); }
    } finally {
      state.busy = false;
    }
  }

  function saveNote(payload, onSuccess) {
    return withBusy(async () => {
      const data = await api('note_save', { body: payload });
      onSuccess();
      if (data.date === state.selected) state.day = data;
      renderDay();
      refreshMonth();
      toast(data.newly_checked ? '기록했어요. QT 완료로 체크되었어요.' : payload.id ? '수정했어요.' : '기록했어요.');
    });
  }

  function deleteNote(note) {
    if (!confirm('이 기록을 삭제할까요?')) return;
    return withBusy(async () => {
      const data = await api('note_delete', { body: { id: note.id } });
      if (data.date === state.selected) state.day = data;
      renderDay();
      toast('삭제했어요.');
    });
  }

  function toggleCheck(checked) {
    const date = state.selected;
    return withBusy(async () => {
      const data = await api('check', { body: { date, checked } });
      if (state.day && state.day.date === data.date) state.day.checked = data.checked;
      renderDay();
      refreshMonth();
      toast(data.checked ? 'QT 완료로 체크했어요.' : '체크를 해제했어요.');
    });
  }

  // ---------- dialogs ----------
  function setupDialog(dlg) {
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
  }

  function field(label, input, hint) {
    const id = `f-${input.name}`;
    input.id = id;
    return h('div', { class: 'field' }, h('label', { for: id }, label), input, hint ? h('span', { class: 'hint' }, hint) : null);
  }

  function closeButton(dlg) {
    return h('button', { class: 'icon-btn', type: 'button', 'aria-label': '닫기', onclick: () => dlg.close() }, icon('close'));
  }

  function openAuth(mode) {
    const dlg = $('#auth-dialog');
    const render = () => {
      const isLogin = mode === 'login';
      const err = h('p', { class: 'form-error', role: 'alert' });
      const submit = h('button', { class: 'btn btn-primary btn-block', type: 'submit' }, isLogin ? '로그인' : '가입하기');
      const form = h('form', {
        class: 'form',
        onsubmit: async (e) => {
          e.preventDefault();
          err.textContent = '';
          submit.disabled = true;
          try {
            const data = await api(mode, { body: Object.fromEntries(new FormData(form)) });
            dlg.close();
            afterSignIn(data.user, isLogin ? `${data.user.name}님, 환영해요.` : `가입을 환영해요, ${data.user.name}님!`);
          } catch (ex) {
            err.textContent = ex.message;
          } finally {
            submit.disabled = false;
          }
        },
      },
      isLogin ? null : field('이름', h('input', { type: 'text', name: 'name', autocomplete: 'nickname', maxlength: 30, required: true })),
      field('이메일', h('input', { type: 'email', name: 'email', autocomplete: 'email', inputmode: 'email', required: true })),
      field('비밀번호', h('input', {
        type: 'password',
        name: 'password',
        autocomplete: isLogin ? 'current-password' : 'new-password',
        minlength: isLogin ? null : 8,
        required: true,
      }), isLogin ? null : '8자 이상'),
      err,
      submit);

      const tab = (m, label) => h('button', {
        type: 'button',
        role: 'tab',
        'aria-selected': String(mode === m),
        onclick: () => { mode = m; render(); },
      }, label);

      dlg.setAttribute('aria-label', isLogin ? '로그인' : '회원가입');
      dlg.replaceChildren(h('div', { class: 'dialog-body' },
        h('div', { class: 'dialog-head' },
          h('div', { class: 'tabs', role: 'tablist' }, tab('login', '로그인'), tab('register', '회원가입')),
          closeButton(dlg)),
        form));
      requestAnimationFrame(() => form.querySelector('input')?.focus());
    };
    render();
    if (!dlg.open) dlg.showModal();
  }

  function openQtEditor(day) {
    const dlg = $('#qt-dialog');
    const qt = day.qt || {};
    const err = h('p', { class: 'form-error', role: 'alert' });
    const form = h('form', { class: 'form' },
      field('제목', h('input', { type: 'text', name: 'title', maxlength: 100, value: qt.title || '' })),
      field('본문 범위', h('input', { type: 'text', name: 'reference', maxlength: 100, value: qt.reference || '', placeholder: '예: 시편 23:1-6 (개역한글)' })),
      field('말씀 본문', h('textarea', { name: 'passage', class: 'tall', value: qt.passage || '' }), '한 줄에 한 절씩, 절 번호로 시작해 주세요. 예: 1 여호와는 나의 목자시니…'),
      field('본문 해설', h('textarea', { name: 'commentary', class: 'tall', value: qt.commentary || '' }), '빈 줄로 문단을 나눕니다.'),
      err);

    const save = h('button', { class: 'btn btn-primary', type: 'submit' }, '저장');
    form.append(h('div', { class: 'form-actions' },
      day.qt ? h('button', {
        class: 'btn btn-danger',
        type: 'button',
        onclick: () => {
          if (!confirm(`${formatDay(day.date)}의 말씀과 해설을 삭제할까요?`)) return;
          submitQt('qt_delete', { date: day.date });
        },
      }, '삭제') : null,
      h('span', { class: 'spacer' }),
      h('button', { class: 'btn', type: 'button', onclick: () => dlg.close() }, '취소'),
      save));

    async function submitQt(route, body) {
      err.textContent = '';
      save.disabled = true;
      try {
        const data = await api(route, { body });
        if (state.day && state.day.date === day.date) state.day.qt = data.qt;
        dlg.close();
        renderDay();
        refreshMonth();
        toast(route === 'qt_delete' ? '삭제했어요.' : '저장했어요.');
      } catch (ex) {
        err.textContent = ex.message;
      } finally {
        save.disabled = false;
      }
    }

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      submitQt('qt_save', { date: day.date, ...Object.fromEntries(new FormData(form)) });
    });

    dlg.replaceChildren(h('div', { class: 'dialog-body' },
      h('div', { class: 'dialog-head' }, h('h2', null, `${formatDay(day.date)} 말씀·해설`), closeButton(dlg)),
      form));
    dlg.showModal();
  }

  // ---------- boot ----------
  async function init() {
    setupDialog($('#auth-dialog'));
    setupDialog($('#qt-dialog'));
    try {
      const me = await api('me');
      state.user = me.user;
      state.today = me.today;
    } catch {
      const now = new Date();
      state.today = ymd(now.getFullYear(), now.getMonth() + 1, now.getDate());
    }
    renderAccount();
    window.addEventListener('hashchange', route);
    route();
  }

  init();
})();
