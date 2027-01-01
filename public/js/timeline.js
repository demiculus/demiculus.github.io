(function () {
  'use strict';

  var FIRST_DAY = '2027-01-01';
  var DAYS_PER_LOAD = 14;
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
    },
    { type: 'j', label: 'J', options: ['P', 'NP', 'Gozde'] },
  ];

  var config = window.TIMELINE_CONFIG;
  var daysEl = document.getElementById('timeline-days');
  var moreEl = document.getElementById('timeline-more');
  var statusEl = document.getElementById('timeline-status');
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

  function dayLabel(key) {
    var text = toDate(key).toLocaleDateString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    if (key === today()) return 'Today · ' + text;
    if (key === shift(today(), -1)) return 'Yesterday · ' + text;
    return text;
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
    renderLines(day);
    CHOICES.forEach(function (choice) {
      renderChips(day, choice);
    });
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

  function addForm(placeholder, maxLength, onAdd) {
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
    // Keeps the phone keyboard open, so the next line can be typed right away.
    send.addEventListener('pointerdown', function (event) {
      event.preventDefault();
    });
    form.append(input, send);
    form.addEventListener('submit', async function (event) {
      event.preventDefault();
      var value = input.value.trim();
      if (!value) return;
      input.value = '';
      var ok = await onAdd(value);
      if (!ok && !input.value) input.value = value;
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
    day.editing = true;
    item.textContent = '';
    item.append(box);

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

  function renderChips(day, choice) {
    var groups = new Map();
    choice.options.forEach(function (option) {
      groups.set(option.toLowerCase(), { label: option, entries: [] });
    });
    ofType(day, choice.type).forEach(function (entry) {
      var key = entry.value.toLowerCase();
      if (!groups.has(key)) groups.set(key, { label: entry.value, entries: [] });
      groups.get(key).entries.push(entry);
    });

    var list = day.chips[choice.type];
    list.textContent = '';
    groups.forEach(function (group) {
      var count = group.entries.length;
      var chip = make('div', 'timeline-chip' + (count ? ' is-on' : ''));
      var add = makeButton(
        'timeline-chip-add',
        group.label + (count > 1 ? ' ×' + count : ''),
        'Add ' + group.label + (count ? ', now ' + count : '')
      );
      add.addEventListener('click', function () {
        addEntry(day, choice.type, group.label);
      });
      chip.append(add);
      if (count) {
        var last = group.entries[count - 1];
        var remove = makeButton('timeline-remove', '×', 'Remove one ' + group.label);
        remove.disabled = !!last.pending;
        remove.addEventListener('click', function () {
          removeEntry(day, last);
        });
        chip.append(remove);
      }
      list.append(chip);
    });
  }

  // ---------- weight ----------

  function showWeight(day) {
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
      queue = queue.then(async function () {
        var table = client.from('timeline_weights');
        var ok = await save(
          value == null ? table.delete().eq('day', day.key) : table.upsert({ day: day.key, kg: value })
        );
        if (!ok) {
          if (day.weight === value) day.weight = before;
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

  function field(label, className) {
    var el = make('div', 'timeline-field' + (className ? ' ' + className : ''));
    el.append(make('h3', 'timeline-label', label));
    return el;
  }

  function buildDay(key) {
    var day = { key: key, weight: null, entries: [], chips: {}, editing: false };
    day.el = make('section', 'timeline-day');
    day.heading = make('h2', 'timeline-date', dayLabel(key));

    var weight = field('Weight', 'timeline-field--inline');
    weight.append(weightField(day));

    var highlights = field('Highlights');
    day.lines = make('ul', 'timeline-lines');
    highlights.append(
      day.lines,
      addForm('Add a highlight', 1000, function (value) {
        return addEntry(day, 'highlight', value);
      })
    );

    day.el.append(day.heading, weight, highlights);
    CHOICES.forEach(function (choice) {
      var el = field(choice.label);
      var chips = make('div', 'timeline-chips');
      day.chips[choice.type] = chips;
      el.append(
        chips,
        addForm('Other', 60, function (value) {
          return addEntry(day, choice.type, value);
        })
      );
      day.el.append(el);
    });

    days[key] = day;
    return day;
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
    if (document.activeElement !== day.weightInput) showWeight(day);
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
      daysEl.prepend(day.el);
    }
    Object.keys(days).forEach(function (key) {
      days[key].heading.textContent = dayLabel(key);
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
      if (!day.editing && document.activeElement !== day.weightInput) fill(day, data);
    }
  }

  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    moreEl.textContent = 'Could not load Supabase.';
    return;
  }

  var client = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey);
  var observer = new IntersectionObserver(
    function (items) {
      if (items[items.length - 1].isIntersecting) loadOlder();
    },
    { rootMargin: '600px' }
  );
  loadOlder();

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });
  setInterval(addNewDays, 60000);
})();
