(function () {
  'use strict';

  var FIRST_DAY = '2027-01-01';
  var DAYS_PER_LOAD = 30;
  var ROWS_PER_PAGE = 1000;
  var CHOICES = [
    {
      type: 'exercise',
      label: 'Exercise',
      options: [
        'Practice w Orhan',
        '30 min exercise',
        '60 min exercise',
        '90 min exercise',
        'Rest',
      ],
      // The section is already called Exercise.
      shorten: function (value) {
        return value.replace(/ min exercise$/i, ' min');
      },
    },
    {
      type: 'j',
      label: 'J',
      options: ['P', 'NP', 'Gozde'],
      shorten: function (value) {
        return value;
      },
    },
  ];

  var config = window.TIMELINE_CONFIG;
  var daysEl = document.getElementById('timeline-days');
  var moreEl = document.getElementById('timeline-more');
  var statusEl = document.getElementById('timeline-status');
  var gateEl = document.getElementById('timeline-gate');
  var gateText = document.getElementById('timeline-gate-text');
  var gateButton = document.getElementById('timeline-gate-button');
  var signOutButton = document.getElementById('timeline-sign-out');
  var statusTimer;

  var days = {};
  var newest = null;
  var oldest = null;
  var loading = false;
  var saving = 0;
  var changes = 0;

  // ---------- dates ----------

  function toKey(date) {
    var month = String(date.getMonth() + 1).padStart(2, '0');
    var day = String(date.getDate()).padStart(2, '0');
    return date.getFullYear() + '-' + month + '-' + day;
  }

  function toDate(key) {
    var parts = key.split('-');
    return new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  }

  function shift(key, count) {
    var date = toDate(key);
    date.setDate(date.getDate() + count);
    return toKey(date);
  }

  function today() {
    return toKey(new Date());
  }

  function renderDate(day) {
    var key = day.key;
    var date = toDate(key);
    var text = date.toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: date.getFullYear() === new Date().getFullYear() ? undefined : 'numeric',
    });
    var name = key === today() ? 'Today' : key === shift(today(), -1) ? 'Yesterday' : '';
    day.date.textContent = name || text;
    day.subdate.textContent = name ? text : '';
  }

  // ---------- helpers ----------

  function make(tag, className, text) {
    var el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function makeButton(className, text, label) {
    var button = make('button', className, text);
    button.type = 'button';
    if (label) button.setAttribute('aria-label', label);
    return button;
  }

  function showError(text) {
    statusEl.textContent = text;
    statusEl.hidden = false;
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () {
      statusEl.hidden = true;
    }, 5000);
  }

  async function save(query) {
    saving += 1;
    changes += 1;
    var error;
    try {
      error = (await query).error;
    } catch (err) {
      error = err;
    }
    saving -= 1;
    changes += 1;
    if (error) {
      console.error(error);
      showError('Not saved. Check your connection and try again.');
    }
    return !error;
  }

  // ---------- entries ----------

  function renderEntries(day) {
    renderSummary(day);
    if (!day.editor) return;
    renderLines(day);
    CHOICES.forEach(function (choice) {
      renderOptions(day, choice);
    });
  }

  function countText(count) {
    return count > 1 ? ' ×' + count : '';
  }

  function groupEntries(entries, options) {
    var groups = new Map();
    options.forEach(function (option) {
      groups.set(option.toLowerCase(), { value: option, entries: [] });
    });
    entries.forEach(function (entry) {
      var key = entry.value.toLowerCase();
      if (!groups.has(key)) groups.set(key, { value: entry.value, entries: [] });
      groups.get(key).entries.push(entry);
    });
    return Array.from(groups.values());
  }

  // What a closed day shows.
  function renderSummary(day) {
    var highlights = ofType(day, 'highlight');
    day.summary.textContent = '';
    if (highlights.length) {
      var list = make('ul', 'timeline-summary-lines');
      highlights.forEach(function (entry) {
        list.append(make('li', '', entry.value));
      });
      day.summary.append(list);
    }
    CHOICES.forEach(function (choice) {
      var groups = groupEntries(ofType(day, choice.type), []);
      if (!groups.length) return;
      var row = make('p', 'timeline-summary-row');
      var values = groups.map(function (group) {
        return choice.shorten(group.value) + countText(group.entries.length);
      });
      row.append(make('span', 'timeline-summary-label', choice.label), values.join(', '));
      day.summary.append(row);
    });
    day.summaryWeight.textContent = day.weight == null ? '' : day.weight + ' kg';
    day.empty = !day.entries.length && day.weight == null;
    renderOpen(day);
  }

  function ofType(day, type) {
    return day.entries.filter(function (entry) {
      return entry.type === type;
    });
  }

  async function addEntry(day, type, value) {
    var entry = { id: crypto.randomUUID(), day: day.key, type: type, value: value, pending: true };
    day.entries.push(entry);
    renderEntries(day);
    var ok = await save(
      client.from('timeline_entries').insert({ id: entry.id, day: day.key, type: type, value: value })
    );
    entry.pending = false;
    if (!ok) day.entries.splice(day.entries.indexOf(entry), 1);
    renderEntries(day);
    return ok;
  }

  async function removeEntry(day, entry) {
    var index = day.entries.indexOf(entry);
    if (index === -1) return;
    day.entries.splice(index, 1);
    renderEntries(day);
    var ok = await save(client.from('timeline_entries').delete().eq('id', entry.id));
    if (!ok) {
      day.entries.splice(index, 0, entry);
      renderEntries(day);
    }
  }

  async function editEntry(day, entry, value) {
    var before = entry.value;
    entry.value = value;
    entry.pending = true;
    renderEntries(day);
    var ok = await save(
      client.from('timeline_entries').update({ value: value }).eq('id', entry.id)
    );
    entry.pending = false;
    if (!ok) entry.value = before;
    renderEntries(day);
  }

  function keepFocus(button) {
    // Keeps the phone keyboard open, so the next line can be typed right away.
    button.addEventListener('pointerdown', function (event) {
      event.preventDefault();
    });
  }

  function addForm(day, placeholder, maxLength, onAdd) {
    var form = make('form', 'timeline-add');
    var input = make('input', 'timeline-input');
    input.type = 'text';
    input.placeholder = placeholder;
    input.maxLength = maxLength;
    input.autocomplete = 'off';
    input.enterKeyHint = 'send';
    input.setAttribute('aria-label', placeholder);
    var send = make('button', 'timeline-send', 'Add');
    send.type = 'submit';
    send.disabled = true;
    keepFocus(send);
    form.append(input, send);

    function setText(text) {
      input.value = text;
      send.disabled = !text.trim();
    }

    input.addEventListener('input', function () {
      send.disabled = !input.value.trim();
    });
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var value = input.value.trim();
      if (!value) return;
      setText('');
      var ok = await onAdd(value);
      if (ok) return;
      if (!input.value) setText(value);
      form.hidden = false;
      setOpen(day, true);
    });
    return form;
  }

  // ---------- highlights ----------

  function renderLines(day) {
    if (day.editing) return;
    day.lines.textContent = '';
    ofType(day, 'highlight').forEach(function (entry) {
      var item = make('li', 'timeline-line');
      var text = makeButton('timeline-line-text', entry.value);
      var remove = makeButton('timeline-remove', '×', 'Remove: ' + entry.value);
      text.disabled = remove.disabled = !!entry.pending;
      text.addEventListener('click', function () {
        startEdit(day, entry, item);
      });
      remove.addEventListener('click', function () {
        removeEntry(day, entry);
      });
      item.append(text, remove);
      day.lines.append(item);
    });
  }

  function startEdit(day, entry, item) {
    var box = make('textarea', 'timeline-input timeline-edit');
    box.value = entry.value;
    box.rows = 1;
    box.maxLength = 1000;
    box.enterKeyHint = 'done';
    box.setAttribute('aria-label', 'Edit highlight');
    var done = makeButton('timeline-send', 'Save');
    keepFocus(done);
    day.editing = true;
    item.textContent = '';
    item.classList.add('is-editing');
    item.append(box, done);

    function fit() {
      box.style.height = 'auto';
      box.style.height = box.scrollHeight + 2 + 'px';
    }

    function finish(keep) {
      if (!day.editing) return;
      day.editing = false;
      var value = box.value.replace(/\s*\n\s*/g, ' ').trim();
      if (keep && value && value !== entry.value) editEntry(day, entry, value);
      else renderLines(day);
    }

    done.addEventListener('click', function () {
      finish(true);
    });
    box.addEventListener('input', fit);
    box.addEventListener('blur', function () {
      finish(true);
    });
    box.addEventListener('keydown', function (event) {
      if (event.isComposing) return;
      if (event.key === 'Enter') {
        event.preventDefault();
        finish(true);
      } else if (event.key === 'Escape') {
        finish(false);
      }
    });
    fit();
    box.focus();
    box.setSelectionRange(box.value.length, box.value.length);
  }

  // ---------- exercise and J ----------

  function renderOptions(day, choice) {
    var list = day.options[choice.type];
    while (list.firstChild !== list.lastChild) list.firstChild.remove();
    groupEntries(ofType(day, choice.type), choice.options).forEach(function (group) {
      var count = group.entries.length;
      var label = choice.shorten(group.value);
      var option = make('div', 'timeline-option' + (count ? ' is-on' : ''));
      if (label.length > 9) option.classList.add('is-wide');
      var add = makeButton(
        'timeline-option-add',
        label + countText(count),
        count ? 'Add another ' + label + ', now ' + count : 'Add ' + label
      );
      add.addEventListener('click', function () {
        addEntry(day, choice.type, group.value);
      });
      option.append(add);
      if (count) {
        var last = group.entries[count - 1];
        var remove = makeButton('timeline-option-remove', '−', 'Remove one ' + label);
        remove.disabled = !!last.pending;
        remove.addEventListener('click', function () {
          removeEntry(day, last);
        });
        option.append(remove);
      }
      list.insertBefore(option, list.lastChild);
    });
  }

  function choiceField(day, choice) {
    var el = field(choice.label);
    var list = make('div', 'timeline-options');
    var other = makeButton('timeline-option timeline-other', 'Other…');
    var form = addForm(day, 'Other ' + choice.label, 60, function (value) {
      form.hidden = true;
      return addEntry(day, choice.type, value);
    });
    form.hidden = true;
    other.addEventListener('click', function () {
      form.hidden = !form.hidden;
      if (!form.hidden) form.querySelector('input').focus();
    });
    list.append(other);
    day.options[choice.type] = list;
    el.append(list, form);
    return el;
  }

  // ---------- weight ----------

  function showWeight(day) {
    if (!day.weightInput) return;
    day.weightInput.value = day.weight == null ? '' : String(Number(day.weight));
  }

  function weightField(day) {
    var wrap = make('div', 'timeline-weight');
    var input = make('input', 'timeline-input');
    var note = make('span', 'timeline-note', 'kg');
    var timer;
    var queue = Promise.resolve();
    input.type = 'text';
    input.inputMode = 'decimal';
    input.placeholder = '–';
    input.maxLength = 6;
    input.autocomplete = 'off';
    input.enterKeyHint = 'done';
    input.setAttribute('aria-label', 'Weight in kg');
    day.weightInput = input;

    function parse() {
      var text = input.value.trim().replace(',', '.');
      if (!text) return null;
      var number = /^\d{1,3}(\.\d*)?$/.test(text) ? Math.round(Number(text) * 10) / 10 : 0;
      return number > 0 ? number : undefined;
    }

    function store(value) {
      var before = day.weight;
      if (value === before) return;
      day.weight = value;
      renderSummary(day);
      queue = queue.then(async function () {
        var table = client.from('timeline_weights');
        var ok = await save(
          value == null ? table.delete().eq('day', day.key) : table.upsert({ day: day.key, kg: value })
        );
        if (!ok) {
          if (day.weight === value) day.weight = before;
          renderSummary(day);
          return;
        }
        note.textContent = 'kg · saved';
        setTimeout(function () {
          note.textContent = 'kg';
        }, 1500);
      });
    }

    input.addEventListener('input', function () {
      clearTimeout(timer);
      timer = setTimeout(function () {
        var value = parse();
        if (value) store(value);
      }, 800);
    });
    input.addEventListener('blur', function () {
      clearTimeout(timer);
      var value = parse();
      if (value === undefined) showError('Weight must be a number, like 81.5.');
      else store(value);
      showWeight(day);
    });
    input.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') input.blur();
    });

    wrap.append(input, note);
    return wrap;
  }

  // ---------- days ----------

  function renderOpen(day) {
    day.el.classList.toggle('is-open', day.open);
    day.toggle.setAttribute('aria-expanded', String(day.open));
    day.action.textContent = day.open ? 'Done' : day.empty ? 'Add' : 'Edit';
    day.summary.hidden = day.open || !day.summary.firstChild;
    day.summaryWeight.hidden = day.open;
  }

  function setOpen(day, open) {
    if (day.open === open) return;
    day.open = open;
    if (open && !day.editor) buildEditor(day);
    if (day.editor) day.editor.hidden = !open;
    renderOpen(day);
  }

  function toggleDay(day) {
    if (!day.open) {
      setOpen(day, true);
      return;
    }
    // Done also keeps what was typed but not added yet.
    if (day.editor.contains(document.activeElement)) document.activeElement.blur();
    day.editor.querySelectorAll('form').forEach(function (form) {
      if (form.querySelector('input').value.trim()) form.requestSubmit();
    });
    setOpen(day, false);
    day.el.scrollIntoView({ block: 'nearest' });
  }

  function field(label, className) {
    var el = make('div', 'timeline-field' + (className ? ' ' + className : ''));
    el.append(make('h3', 'timeline-label', label));
    return el;
  }

  function buildDay(key) {
    var day = {
      key: key,
      weight: null,
      entries: [],
      options: {},
      editing: false,
      open: false,
      empty: true,
    };
    day.el = make('section', 'timeline-day');
    day.toggle = makeButton('timeline-toggle');
    day.date = make('span', 'timeline-date');
    day.subdate = make('span', 'timeline-subdate');
    day.summaryWeight = make('span', 'timeline-summary-weight');
    day.action = make('span', 'timeline-action');
    day.toggle.append(day.date, day.subdate, day.summaryWeight, day.action);
    day.summary = make('div', 'timeline-summary');

    function toggle() {
      toggleDay(day);
    }
    day.toggle.addEventListener('click', toggle);
    day.summary.addEventListener('click', function () {
      // Selecting text to copy must not open the day.
      if (!String(window.getSelection())) toggle();
    });

    var heading = make('h2', 'timeline-heading');
    heading.append(day.toggle);
    day.el.append(heading, day.summary);
    renderDate(day);
    days[key] = day;
    return day;
  }

  function buildEditor(day) {
    day.editor = make('div', 'timeline-editor');
    var weight = field('Weight', 'timeline-field--inline');
    weight.append(weightField(day));

    var highlights = field('Highlights');
    day.lines = make('ul', 'timeline-lines');
    highlights.append(
      day.lines,
      addForm(day, 'Add a highlight', 1000, function (value) {
        return addEntry(day, 'highlight', value);
      })
    );

    day.editor.append(weight, highlights);
    CHOICES.forEach(function (choice) {
      day.editor.append(choiceField(day, choice));
    });
    day.el.append(day.editor);
    showWeight(day);
    renderEntries(day);
  }

  async function fetchRange(from, to) {
    var weights = {};
    var entries = {};
    for (var start = 0; ; start += ROWS_PER_PAGE) {
      var page = await client
        .from('timeline_entries')
        .select('id, day, type, value')
        .gte('day', from)
        .lte('day', to)
        .order('created_at')
        .order('id')
        .range(start, start + ROWS_PER_PAGE - 1);
      if (page.error) throw page.error;
      page.data.forEach(function (entry) {
        (entries[entry.day] = entries[entry.day] || []).push(entry);
      });
      if (page.data.length < ROWS_PER_PAGE) break;
    }
    var result = await client
      .from('timeline_weights')
      .select('day, kg')
      .gte('day', from)
      .lte('day', to)
      .limit(ROWS_PER_PAGE);
    if (result.error) throw result.error;
    result.data.forEach(function (row) {
      weights[row.day] = Number(row.kg);
    });
    return { weights: weights, entries: entries };
  }

  function fill(day, data) {
    day.entries = data.entries[day.key] || [];
    day.weight = data.weights[day.key] == null ? null : data.weights[day.key];
    showWeight(day);
    renderEntries(day);
  }

  async function loadOlder() {
    if (loading || oldest === FIRST_DAY) return;
    var to = oldest ? shift(oldest, -1) : today();
    if (to < FIRST_DAY) {
      moreEl.textContent = 'The timeline starts on January 1, 2027.';
      return;
    }
    var from = shift(to, 1 - DAYS_PER_LOAD);
    if (from < FIRST_DAY) from = FIRST_DAY;

    loading = true;
    moreEl.textContent = 'Loading…';
    try {
      var data = await fetchRange(from, to);
      for (var key = to; key >= from; key = shift(key, -1)) {
        var day = buildDay(key);
        fill(day, data);
        if (key === today()) setOpen(day, true);
        daysEl.append(day.el);
      }
      newest = newest || to;
      oldest = from;
      moreEl.textContent = '';
    } catch (err) {
      console.error(err);
      moreEl.textContent = 'Could not load. ';
      var retry = makeButton('timeline-send', 'Try again');
      retry.addEventListener('click', loadOlder);
      moreEl.append(retry);
      return;
    } finally {
      loading = false;
    }

    if (oldest === FIRST_DAY) {
      observer.disconnect();
      return;
    }
    // Observing again reports the current position, so a short page keeps loading.
    observer.unobserve(moreEl);
    observer.observe(moreEl);
  }

  function addNewDays() {
    if (!newest || newest >= today()) return;
    while (newest < today()) {
      newest = shift(newest, 1);
      var day = buildDay(newest);
      renderEntries(day);
      if (newest === today()) setOpen(day, true);
      daysEl.prepend(day.el);
    }
    Object.keys(days).forEach(function (key) {
      renderDate(days[key]);
    });
  }

  async function refresh() {
    if (!newest) return;
    addNewDays();
    var seen = changes;
    var from = oldest;
    var to = newest;
    var data;
    try {
      data = await fetchRange(from, to);
    } catch (err) {
      console.error(err);
      return;
    }
    // A save that started meanwhile is newer than this answer.
    if (saving || seen !== changes) return;
    for (var key = from; key <= to; key = shift(key, 1)) {
      var day = days[key];
      if (!day.editing && (!day.weightInput || document.activeElement !== day.weightInput)) fill(day, data);
    }
  }

  // ---------- passkeys ----------

  // Supabase can do these steps alone, but it trusts credential.toJSON(), and
  // Dashlane's version of that loses the data. So the page encodes it here.

  function toBase64Url(buffer) {
    var text = '';
    new Uint8Array(buffer).forEach(function (byte) {
      text += String.fromCharCode(byte);
    });
    return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(text) {
    return Uint8Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), function (char) {
      return char.charCodeAt(0);
    });
  }

  function decodeIds(list) {
    return (list || []).map(function (item) {
      return Object.assign({}, item, { id: fromBase64Url(item.id) });
    });
  }

  function encodeCredential(credential, fields) {
    var response = {};
    fields.forEach(function (name) {
      if (credential.response[name]) response[name] = toBase64Url(credential.response[name]);
    });
    return {
      id: credential.id,
      rawId: toBase64Url(credential.rawId),
      type: 'public-key',
      response: response,
      clientExtensionResults: credential.getClientExtensionResults(),
      authenticatorAttachment: credential.authenticatorAttachment || undefined,
    };
  }

  async function registerPasskey() {
    try {
      var begin = await client.auth.passkey.startRegistration();
      if (begin.error) return begin;
      var options = begin.data.options;
      var credential = await navigator.credentials.create({
        publicKey: Object.assign({}, options, {
          challenge: fromBase64Url(options.challenge),
          // The account's email is random. Password managers show this name instead.
          user: { id: fromBase64Url(options.user.id), name: 'Demi', displayName: 'Demi' },
          excludeCredentials: decodeIds(options.excludeCredentials),
        }),
      });
      return await client.auth.passkey.verifyRegistration({
        challengeId: begin.data.challenge_id,
        credential: encodeCredential(credential, ['clientDataJSON', 'attestationObject']),
      });
    } catch (error) {
      return { data: null, error: error };
    }
  }

  async function signInWithPasskey() {
    try {
      var begin = await client.auth.passkey.startAuthentication();
      if (begin.error) return begin;
      var options = begin.data.options;
      var credential = await navigator.credentials.get({
        publicKey: Object.assign({}, options, {
          challenge: fromBase64Url(options.challenge),
          allowCredentials: decodeIds(options.allowCredentials),
        }),
      });
      return await client.auth.passkey.verifyAuthentication({
        challengeId: begin.data.challenge_id,
        credential: encodeCredential(credential, [
          'clientDataJSON',
          'authenticatorData',
          'signature',
          'userHandle',
        ]),
      });
    } catch (error) {
      return { data: null, error: error };
    }
  }

  // ---------- access ----------

  function showGate(text, label, action) {
    gateText.textContent = text;
    gateButton.textContent = label;
    gateButton.disabled = false;
    gateButton.onclick = async function () {
      gateButton.disabled = true;
      await action();
    };
    gateEl.hidden = false;
    moreEl.textContent = '';
  }

  function askToSignIn(text) {
    showGate(text, 'Sign in', async function () {
      var result = await signInWithPasskey();
      if (!result.error) {
        openTimeline();
        return;
      }
      console.error(result.error);
      askToSignIn('That did not work. Use a device that has your passkey, and try again.');
    });
  }

  // The link Demi opens once: it signs in and saves the passkey.
  function askToSetUp(token) {
    showGate('Set up your passkey. You need it to open your timeline.', 'Create passkey', async function () {
      var result = await client.auth.verifyOtp({ token_hash: token, type: 'magiclink' });
      if (result.error) {
        console.error(result.error);
        history.replaceState(null, '', location.pathname);
        askToSignIn('This setup link was already used or is too old.');
        return;
      }
      history.replaceState(null, '', location.pathname);
      await createPasskey();
    });
  }

  async function createPasskey() {
    var result = await registerPasskey();
    // This device already holds the passkey, so there is nothing left to set up.
    var exists =
      result.error &&
      (result.error.code === 'webauthn_credential_exists' || result.error.name === 'InvalidStateError');
    if (!result.error || exists) {
      openTimeline();
      return;
    }
    console.error(result.error);
    showGate('The passkey was not saved. Try again before you leave this page.', 'Create passkey', createPasskey);
  }

  function openTimeline() {
    gateEl.hidden = true;
    signOutButton.hidden = false;
    signOutButton.addEventListener('click', async function () {
      // Other devices stay signed in.
      var result = await client.auth.signOut({ scope: 'local' });
      if (result.error) showError('Not signed out. Check your connection and try again.');
    });
    client.auth.onAuthStateChange(function (event) {
      if (event === 'SIGNED_OUT') location.reload();
    });

    loadOlder();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refresh();
    });
    setInterval(addNewDays, 60000);
  }

  async function start() {
    var setup = location.hash.match(/^#setup=([\w-]+)$/);
    if (setup) {
      askToSetUp(setup[1]);
      return;
    }
    var result = await client.auth.getSession();
    if (result.data.session) openTimeline();
    else if (result.error && result.error.name === 'AuthRetryableFetchError') {
      showGate('Could not connect.', 'Try again', start);
    } else askToSignIn('This timeline is private.');
  }

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    moreEl.textContent = 'Could not load Supabase.';
    return;
  }

  var client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: { detectSessionInUrl: false, experimental: { passkey: true } },
  });
  var observer = new IntersectionObserver(
    function (items) {
      if (items[items.length - 1].isIntersecting) loadOlder();
    },
    { rootMargin: '600px' }
  );
  window.addEventListener('hashchange', function () {
    if (/^#setup=/.test(location.hash)) location.reload();
  });
  start();
})();
