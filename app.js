const SERVICE = '7a1e0001-5c1f-4b8e-9d7a-4c616e746572';
const SETTINGS = '7a1e0002-5c1f-4b8e-9d7a-4c616e746572';
const OTA_CONTROL = '7a1e0004-5c1f-4b8e-9d7a-4c616e746572';
const OTA_DATA = '7a1e0005-5c1f-4b8e-9d7a-4c616e746572';
const DEFAULTS = [1, 100, 50, 60, 33, 22, 0, 0, 0, 0];
const CYCLE = 7;
const EFFECT = 8;             // 0 fire, 1 ghost
const EFFECTS = ['Fire', 'Ghost'];
const LOWPOWER = 9;           // 0 off, 1 on
const CHUNK = 500;            // bytes of firmware per Bluetooth write
const MAX_FIRMWARE = 3342336; // size of the lantern's firmware slot
const POWER = 0;

// One row per setting byte after power. text() turns the stored value into what is shown;
// its second argument is all of the lantern's values.
const ROWS = [
  { i: 1, name: 'Brightness', max: 255, text: v => Math.round(v / 2.55) + '%' },
  { i: 2, name: 'Speed', max: 100, text: v => '×' + Math.pow(2, (v - 50) / 25).toFixed(2) },
  { i: 3, name: 'Intensity', max: 100, text: v => v },
  { i: 4, name: 'Mist', max: 100, text: v => v },
  { i: 5, name: 'Paleness', max: 100, text: v => v },
  { i: 6, name: 'Colour', max: 255, cls: 'colour', text: (v, all) => all[CYCLE] ? 'cycling' : v === 0 ? 'purple' : Math.round(v * 360 / 256) + '°' },
  { i: 7, name: 'Colour cycle', max: 100, text: v => v === 0 ? 'off' : v },
];

const demo = new URLSearchParams(location.search).has('demo');
const lanterns = [];   // { name, device, settings, otaControl, otaData, version, values, connected, busy, dirty, updating, el }
const $ = id => document.getElementById(id);
const say = (text, warn) => { $('msg').textContent = text || ''; $('msg').className = warn ? 'note warn' : 'note'; };

// ---- Bluetooth ----
// The first read is what brings up Android's pairing prompt (code on first use only).
// If it fails, pairing was cancelled, the code was wrong, or one side forgot the other.
async function connect(l) {
  say('Connecting to ' + l.name + '...');
  const server = await l.device.gatt.connect();
  const svc = await server.getPrimaryService(SERVICE);
  l.settings = await svc.getCharacteristic(SETTINGS);
  let v;
  try {
    v = await l.settings.readValue();
  } catch (e) {
    if (l.device.gatt.connected) l.device.gatt.disconnect();
    throw new Error(l.name + ' did not pair. Try again and enter the pairing code. If it keeps failing, ' +
      'remove the lantern in the phone\'s Bluetooth settings (Forget) and add it again.');
  }
  for (let i = 0; i < l.values.length && i < v.byteLength; i++) l.values[i] = v.getUint8(i);
  l.count = v.byteLength;   // older firmware has fewer settings
  // Version and firmware update. A lantern with older firmware has neither.
  l.otaControl = l.otaData = null;
  l.version = '';
  try {
    l.otaControl = await svc.getCharacteristic(OTA_CONTROL);
    l.otaData = await svc.getCharacteristic(OTA_DATA);
    const st = await l.otaControl.readValue();
    l.version = 'v' + st.getUint8(0) + '.' + st.getUint8(1);
  } catch (e) {
    l.otaControl = l.otaData = null;
  }
  l.connected = true;
  say('');
  render();
}

async function addLantern() {
  if (demo) { addDemo(); return; }
  try {
    const device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SERVICE] }] });
    let l = lanterns.find(x => x.device === device || x.device.id === device.id);
    if (!l) {
      l = { name: device.name || 'Lantern', device, values: Uint8Array.from(DEFAULTS), connected: false };
      lanterns.push(l);
      device.addEventListener('gattserverdisconnected', () => { l.connected = false; render(); });
    }
    await connect(l);
  } catch (e) {
    if (e.name !== 'NotFoundError') say(e.message, true);   // NotFoundError: the chooser was closed
    render();
  }
}

// Send the lantern's values. If a send is in flight, the newest values go out when it ends.
async function send(l) {
  if (!l.connected || demo || l.updating) return;
  if (l.busy) { l.dirty = true; return; }
  l.busy = true;
  try {
    do {
      l.dirty = false;
      await l.settings.writeValueWithoutResponse(l.values.slice());
    } while (l.dirty);
  } catch (e) {
    say(l.name + ': ' + e.message, true);
  }
  l.busy = false;
}

// Change one value on a lantern, or on every connected lantern when linked.
function change(l, i, value) {
  const all = $('link').checked && !$('linkRow').hidden;
  for (const t of all ? lanterns.filter(x => x.connected) : [l]) {
    t.values[i] = value;
    show(t);
    send(t);
  }
}

function reset(l) {
  const all = $('link').checked && !$('linkRow').hidden;
  for (const t of all ? lanterns.filter(x => x.connected) : [l]) {
    t.values.set(DEFAULTS.slice(1, EFFECT), 1);   // everything but power and the effect
    show(t);
    send(t);
  }
}

// ---- Firmware update ----
function findBytes(hay, text) {
  const needle = new TextEncoder().encode(text);
  outer: for (let i = 0; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return true;
  }
  return false;
}

// Send a firmware file to one lantern. Each piece is confirmed by the lantern before the next goes.
async function update(l, file) {
  const line = l.el.querySelector('.progress');
  const tell = (text, warn) => { line.textContent = text; line.className = 'progress note' + (warn ? ' warn' : ''); };
  if (!l.otaControl) {
    tell('This lantern cannot be updated from the app. If its firmware is 1.1 or later, forget the lantern ' +
      'in the phone\'s Bluetooth settings, add it again, and retry. Otherwise update it by USB once.', true);
    return;
  }
  const data = new Uint8Array(await file.arrayBuffer());
  // 0xE9 starts every ESP32 firmware; the service id is only in lantern firmware.
  if (data.length < 1024 || data.length > MAX_FIRMWARE || data[0] !== 0xE9 || !findBytes(data, SERVICE)) {
    tell(file.name + ' is not lantern firmware. Pick firmware.bin from the build folder.', true);
    return;
  }
  if (!confirm('Update ' + l.name + ' with ' + file.name + ' (' + Math.round(data.length / 1024) + ' KB)?')) return;

  l.updating = true;
  render();
  let lock = null;
  try { lock = await navigator.wakeLock.request('screen'); } catch (e) { /* the screen may sleep */ }
  const state = async () => (await l.otaControl.readValue()).getUint8(2);
  try {
    const begin = new Uint8Array(5);
    begin[0] = 1;
    new DataView(begin.buffer).setUint32(1, data.length, true);
    await l.otaControl.writeValueWithResponse(begin);
    if (await state() !== 1) throw new Error('the lantern refused the file');
    const started = Date.now();
    for (let at = 0; at < data.length; at += CHUNK) {
      await l.otaData.writeValueWithResponse(data.subarray(at, Math.min(at + CHUNK, data.length)));
      if (at % (CHUNK * 20) === 0) {
        const left = at ? Math.round((Date.now() - started) / at * (data.length - at) / 1000) : 0;
        tell('Updating: ' + Math.round(at * 100 / data.length) + '%' + (at ? ', about ' + left + ' s left' : ''));
      }
    }
    await l.otaControl.writeValueWithResponse(Uint8Array.of(2));
    if (await state() !== 2) throw new Error('the lantern did not accept the file');
    tell('Sent. The lantern is restarting; tap Reconnect in about 10 seconds and check the version.');
  } catch (e) {
    tell('Update failed: ' + e.message + '. The lantern keeps its current firmware.', true);
    try { await l.otaControl.writeValueWithResponse(Uint8Array.of(3)); } catch (e2) { /* not connected */ }
  }
  if (lock) lock.release();
  l.updating = false;
  render();
}

// ---- Page ----
// Put a lantern's values into its card.
function show(l) {
  if (!l.el) return;
  l.el.querySelector('.power').checked = l.values[POWER] === 1;
  l.el.querySelector('.effect').value = l.values[EFFECT];
  l.el.querySelector('.lowpower').checked = l.values[LOWPOWER] === 1;
  for (const r of ROWS) {
    const input = l.el.querySelector('[data-i="' + r.i + '"]');
    if (document.activeElement !== input || +input.value !== l.values[r.i]) input.value = l.values[r.i];
    l.el.querySelector('[data-t="' + r.i + '"]').textContent = r.text(l.values[r.i], l.values);
  }
}

function card(l) {
  const el = document.createElement('section');
  el.className = 'card';
  el.innerHTML =
    '<div class="card-head"><h2></h2><span class="status"></span>' +
    '<label class="switch"><input type="checkbox" class="power" aria-label="Power"><span></span></label></div>' +
    '<div class="rows">' +
    '<div class="row"><label>Effect</label><select class="effect">' +
    EFFECTS.map((name, n) => '<option value="' + n + '">' + name + '</option>').join('') + '</select></div>' +
    ROWS.map(r =>
      '<div class="row"><label for="r' + r.i + '">' + r.name + ' <b data-t="' + r.i + '"></b></label>' +
      '<input type="range" min="0" max="' + r.max + '" data-i="' + r.i + '" class="' + (r.cls || '') + '"></div>').join('') +
    '<label class="check"><input type="checkbox" class="lowpower"><span>Low power</span></label>' +
    '</div>' +
    '<div class="card-foot"><button class="reset">Reset to defaults</button>' +
    '<button class="update">Update firmware</button>' +
    '<button class="reconnect primary">Reconnect</button><button class="remove">Remove</button></div>' +
    '<input type="file" class="file" accept=".bin,application/octet-stream" hidden>' +
    '<div class="progress note"></div>';
  el.querySelector('h2').textContent = l.name;
  el.querySelectorAll('.row').forEach((row, n) => {       // unique ids so each label names its slider
    const id = 's' + Math.random().toString(36).slice(2);
    row.querySelector('label').htmlFor = id;
    row.querySelector('input, select').id = id;
  });
  el.querySelector('.power').onchange = e => change(l, POWER, e.target.checked ? 1 : 0);
  el.querySelector('.effect').onchange = e => change(l, EFFECT, +e.target.value);
  el.querySelector('.lowpower').onchange = e => change(l, LOWPOWER, e.target.checked ? 1 : 0);
  el.querySelectorAll('input[type=range]').forEach(input => {
    input.oninput = () => change(l, +input.dataset.i, +input.value);
  });
  el.querySelector('.reset').onclick = () => reset(l);
  const file = el.querySelector('.file');
  el.querySelector('.update').onclick = () => { file.value = ''; file.click(); };
  file.onchange = () => { if (file.files[0]) update(l, file.files[0]); };
  el.querySelector('.reconnect').onclick = () => connect(l).catch(e => say(e.message, true));
  el.querySelector('.remove').onclick = () => {
    if (l.device && l.device.gatt.connected) l.device.gatt.disconnect();
    lanterns.splice(lanterns.indexOf(l), 1);
    el.remove();
    render();
  };
  return el;
}

function render() {
  for (const l of lanterns) {
    if (!l.el) { l.el = card(l); $('list').append(l.el); }
    l.el.classList.toggle('off-line', !l.connected);
    l.el.querySelector('.status').textContent = l.connected ? (l.version || '') : 'Not connected';
    l.el.querySelector('.power').disabled = !l.connected || !!l.updating;
    l.el.querySelectorAll('input[type=range]').forEach(input => { input.disabled = !!l.updating; });
    l.el.querySelector('.effect').disabled = !!l.updating || (l.count || 10) <= EFFECT;   // needs firmware 1.2
    l.el.querySelector('.lowpower').disabled = !!l.updating || (l.count || 10) <= LOWPOWER;   // needs firmware 1.6
    l.el.querySelector('.reset').hidden = !l.connected;
    l.el.querySelector('.reset').disabled = !!l.updating;
    l.el.querySelector('.update').hidden = !l.connected || demo;
    l.el.querySelector('.update').disabled = !!l.updating;
    l.el.querySelector('.remove').disabled = !!l.updating;
    l.el.querySelector('.reconnect').hidden = l.connected;
    show(l);
  }
  $('empty').hidden = lanterns.length > 0;
  $('linkRow').hidden = lanterns.filter(l => l.connected).length < 2;
}

function addDemo() {
  const n = lanterns.length + 1;
  lanterns.push({ name: 'Lantern-DEM' + n, values: Uint8Array.from(DEFAULTS), connected: n !== 3 });
  render();
}

$('add').onclick = addLantern;
if (demo) { addDemo(); addDemo(); say('Demo: no Bluetooth, the sliders change nothing.'); }
else if (!navigator.bluetooth) {
  $('add').disabled = true;
  say('This browser has no Web Bluetooth. Open the page in Chrome on Android, or Chrome on a computer.', true);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
