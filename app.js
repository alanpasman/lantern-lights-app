const SERVICE = '7a1e0001-5c1f-4b8e-9d7a-4c616e746572';
const SETTINGS = '7a1e0002-5c1f-4b8e-9d7a-4c616e746572';
const DEFAULTS = [1, 100, 50, 60, 33, 22, 0];
const POWER = 0;

// One row per setting byte after power. text() turns the stored value into what is shown.
const ROWS = [
  { i: 1, name: 'Brightness', max: 255, text: v => Math.round(v / 2.55) + '%' },
  { i: 2, name: 'Speed', max: 100, text: v => '×' + Math.pow(2, (v - 50) / 25).toFixed(2) },
  { i: 3, name: 'Intensity', max: 100, text: v => v },
  { i: 4, name: 'Mist', max: 100, text: v => v },
  { i: 5, name: 'Paleness', max: 100, text: v => v },
  { i: 6, name: 'Colour', max: 255, cls: 'colour', text: v => v === 0 ? 'purple' : Math.round(v * 360 / 256) + '°' },
];

const demo = new URLSearchParams(location.search).has('demo');
const lanterns = [];   // { name, device, settings, values, connected, busy, dirty, el }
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
  if (!l.connected || demo) return;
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
    t.values.set(DEFAULTS.slice(1), 1);   // everything but power
    show(t);
    send(t);
  }
}

// ---- Page ----
// Put a lantern's values into its card.
function show(l) {
  if (!l.el) return;
  l.el.querySelector('.power').checked = l.values[POWER] === 1;
  for (const r of ROWS) {
    const input = l.el.querySelector('[data-i="' + r.i + '"]');
    if (document.activeElement !== input || +input.value !== l.values[r.i]) input.value = l.values[r.i];
    l.el.querySelector('[data-t="' + r.i + '"]').textContent = r.text(l.values[r.i]);
  }
}

function card(l) {
  const el = document.createElement('section');
  el.className = 'card';
  el.innerHTML =
    '<div class="card-head"><h2></h2><span class="status"></span>' +
    '<label class="switch"><input type="checkbox" class="power" aria-label="Power"><span></span></label></div>' +
    '<div class="rows">' +
    ROWS.map(r =>
      '<div class="row"><label for="r' + r.i + '">' + r.name + ' <b data-t="' + r.i + '"></b></label>' +
      '<input type="range" min="0" max="' + r.max + '" data-i="' + r.i + '" class="' + (r.cls || '') + '"></div>').join('') +
    '</div>' +
    '<div class="card-foot"><button class="reset">Reset to defaults</button>' +
    '<button class="reconnect primary">Reconnect</button><button class="remove">Remove</button></div>';
  el.querySelector('h2').textContent = l.name;
  el.querySelectorAll('.row').forEach((row, n) => {       // unique ids so each label names its slider
    const id = 's' + Math.random().toString(36).slice(2);
    row.querySelector('label').htmlFor = id;
    row.querySelector('input').id = id;
  });
  el.querySelector('.power').onchange = e => change(l, POWER, e.target.checked ? 1 : 0);
  el.querySelectorAll('input[type=range]').forEach(input => {
    input.oninput = () => change(l, +input.dataset.i, +input.value);
  });
  el.querySelector('.reset').onclick = () => reset(l);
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
    l.el.querySelector('.status').textContent = l.connected ? '' : 'Not connected';
    l.el.querySelector('.power').disabled = !l.connected;
    l.el.querySelector('.reset').hidden = !l.connected;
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
