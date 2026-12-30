// Shown at the bottom of the page. Raise it with every change to the app.
const APP_VERSION = '3.4';

const SERVICE = '7a1e0001-5c1f-4b8e-9d7a-4c616e746572';
const SETTINGS = '7a1e0002-5c1f-4b8e-9d7a-4c616e746572';
const OTA_CONTROL = '7a1e0004-5c1f-4b8e-9d7a-4c616e746572';
const OTA_DATA = '7a1e0005-5c1f-4b8e-9d7a-4c616e746572';

// Two kinds of light use this app: Lanterns and the Raven Sign. Both have the settings up to Lamp;
// the sign has a few more after them.
// A lantern's settings are one list of bytes. The first ten are the everyday controls; the rest
// (firmware 2.0 and later) are the theme: each effect's colours and the numbers that shape it.
// Firmware 3.0 added the link settings and a block of 12 for each effect from Candle on.
// This list must match DEFAULTS in the firmware.
const DEFAULTS = [
  1, 100, 50, 60, 33, 22, 0, 0, 0, 0,
  60, 0, 140, 180, 0, 255, 255, 90, 255,       // fire colours
  255, 240, 198, 157, 195, 188, 10, 14, 20,    // fire rows
  27, 48, 64, 117, 158, 177, 190, 240, 255,    // ghost colours
  125, 30, 60, 15, 25,                         // ghost glow, breath depth, breath time, rise, spin
  15, 50, 19, 75, 20, 60,                      // ghost short fade, long dark, gap
  33, 33, 33, 30, 12, 20, 18, 45,              // ghost chances, ramp, shudder, wake lengths
  100, 70,                                     // rotate (100 is off), rotation depth
  1, 30, 50,                                   // link on, together, ghost pass
  255, 60, 0, 255, 120, 10, 255, 170, 50, 50, 6, 45,     // candle
  150, 10, 0, 255, 70, 0, 255, 200, 80, 90, 20, 4,       // embers
  20, 30, 140, 70, 90, 255, 255, 255, 255, 8, 90, 100,   // storm
  0, 255, 80, 0, 170, 220, 150, 40, 255, 50, 60, 55,     // aurora
  120, 0, 0, 255, 0, 10, 255, 70, 50, 56, 25, 65,        // heartbeat
  0, 20, 150, 0, 110, 220, 130, 255, 230, 50, 60, 15,    // underwater
  255, 200, 140, 0, 0, 0, 0, 0, 0, 0, 0, 0,              // lamp
  // Raven Sign only: right, bottom, left and top colours, flicker
  255, 170, 0, 170, 0, 255, 255, 170, 0, 255, 170, 0, 0,
  35, 8, 12, 35,                               // gentle wave: dip, seconds; rising: length, bottom at night
];
const THEMED = 56;            // a lantern with at least this many settings has the theme bytes (firmware 2.0)
const LANTERN_COUNT = 145;    // settings of a lantern with firmware 3.0
const COUNT = DEFAULTS.length;   // settings of a Raven Sign
const POWER = 0, CYCLE = 7, EFFECT = 8, LOWPOWER = 9, LINK = 58, TOGETHER = 59, PASS = 60;
const EFFECTS = ['Fire', 'Ghost', 'Candle', 'Embers', 'Storm', 'Aurora', 'Heartbeat', 'Underwater', 'Lamp', 'Sign',
  'Gentle wave', 'Rising'];
const SIGN = 9, WAVE = 10, RISING = 11, SIDES = 145;   // the sign's own effects, and the first of its settings
// The sign's defaults: as a lantern's, but showing its side colours, not paled. Must match DEFAULTS in its firmware.
const SIGN_DEFAULTS = DEFAULTS.map((v, i) => i === EFFECT ? SIGN : i === 5 ? 0 : v);
const defaultsOf = l => l.sign ? SIGN_DEFAULTS : DEFAULTS;
// The last effect a light has: Sign's followers came with firmware 1.1 of the sign.
const lastEffect = l => l.sign ? (l.count >= COUNT ? RISING : SIGN) : SIGN - 1;
const block = fx => 61 + (fx - 2) * 12;   // first setting of an effect's block, Candle (2) and later
const NOT_IN_THEME = [POWER, LOWPOWER, LINK, TOGETHER, PASS];   // a theme leaves these alone
const CHUNK = 500;            // bytes of firmware per Bluetooth write
const MAX_FIRMWARE = 3342336; // size of the lantern's firmware slot

const whole = v => v;
const aMinute = v => v === 0 ? 'none' : v + ' a minute';
const pct = v => v + '%';
const secs = unit => v => (v * unit).toFixed(1) + ' s';

// The everyday sliders. text() turns the stored value into what is shown; its second argument
// is all of the lantern's values.
const ROWS = [
  { i: 1, name: 'Brightness', max: 255, text: v => Math.round(v / 2.55) + '%' },
  { i: 2, name: 'Speed', max: 100, text: v => '×' + Math.pow(2, (v - 50) / 25).toFixed(2) },
  { i: 3, name: 'Intensity', max: 100, text: whole },
  { i: 4, name: 'Mist', max: 100, text: whole },
  { i: 5, name: 'Paleness', max: 100, text: whole },
  { i: 6, name: 'Colour', max: 255, cls: 'colour', text: (v, all) => all[CYCLE] ? 'cycling' : v === 0 ? 'as set' : Math.round(v * 360 / 256) + '°' },
  { i: 7, name: 'Colour cycle', max: 100, text: v => v === 0 ? 'off' : v },
  // The middle of the slider is off; it snaps there. Either side turns the light one way.
  { i: 56, name: 'Rotate', max: 200, snap: 100, text: v => v === 100 ? 'off' : (v > 100 ? '\u21bb ' : '\u21ba ') + Math.abs(v - 100) },
];

// The Advanced section. fx says which effect a group belongs to (-1: both). A colour is three bytes from i.
const ROW_NAMES = ['Bottom row', 'Middle row', 'Top row'];
const ADVANCED = [
  { name: 'Lanterns together', fx: -1, items: [
    { i: TOGETHER, name: 'In step', max: 100, text: v => v === 0 ? 'never' : v + '% of the time' },
    { i: PASS, name: 'Ghost moves to another lantern', max: 100, text: v => v === 0 ? 'never' : v + ' in 100 fades' },
  ] },
  { name: 'Rotation', fx: -1, items: [
    { i: 57, name: 'How dark the far side gets', max: 100, text: pct },
  ] },
  { name: 'Fire colours', fx: 0, items: [
    { i: 10, colour: true, name: 'Dim' },
    { i: 13, colour: true, name: 'Middle' },
    { i: 16, colour: true, name: 'Brightest' },
  ] },
  { name: 'Fire rows', fx: 0, items: [
    ...ROW_NAMES.map((n, k) => ({ i: 19 + k, name: n + ': brightest', max: 255, text: whole })),
    ...ROW_NAMES.map((n, k) => ({ i: 22 + k, name: n + ': dip', max: 255, text: whole })),
    ...ROW_NAMES.map((n, k) => ({ i: 25 + k, name: n + ': quickness', min: 1, max: 60, text: whole })),
  ] },
  { name: 'Ghost colours', fx: 1, items: [
    { i: 28, colour: true, name: 'Dim' },
    { i: 31, colour: true, name: 'Middle' },
    { i: 34, colour: true, name: 'Brightest' },
  ] },
  { name: 'Ghost glow and wisp', fx: 1, items: [
    { i: 37, name: 'Glow level', max: 255, text: whole },
    { i: 38, name: 'Breathing depth', max: 120, text: whole },
    { i: 39, name: 'One breath', min: 5, max: 255, text: secs(0.1) },
    { i: 40, name: 'Wisp rise', max: 100, text: v => v ? (100 / v).toFixed(1) + ' s per LED' : 'still' },
    { i: 41, name: 'Wisp sideways drift', max: 100, text: whole },
  ] },
  { name: 'Ghost fades and darks', fx: 1, items: [
    { i: 46, name: 'Time between fades: shortest', min: 1, max: 255, text: secs(0.5) },
    { i: 47, name: 'Time between fades: longest', min: 1, max: 255, text: secs(0.5) },
    { i: 42, name: 'Short fade: shortest', min: 1, max: 255, text: secs(0.1) },
    { i: 43, name: 'Short fade: longest', min: 1, max: 255, text: secs(0.1) },
    { i: 48, name: 'Long darks', max: 100, text: v => v + ' in 100 fades' },
    { i: 44, name: 'Long dark: shortest', min: 1, max: 255, text: secs(0.2) },
    { i: 45, name: 'Long dark: longest', min: 1, max: 255, text: secs(0.2) },
  ] },
  { name: 'Ghost wakes and shudders', fx: 1, items: [
    { i: 49, name: 'Wakes that flicker on', max: 100, text: pct },
    { i: 50, name: 'Wakes that build from the bottom', max: 100, text: pct },
    { i: 54, name: 'Flicker wake length', min: 3, max: 100, text: secs(0.1) },
    { i: 55, name: 'Build-up wake length', min: 5, max: 150, text: secs(0.1) },
    { i: 51, name: 'Ramp (higher is sharper)', min: 3, max: 100, text: whole },
    { i: 52, name: 'Shudders', max: 60, text: v => v === 0 ? 'none' : v },
    { i: 53, name: 'Shudder depth (lower is deeper)', max: 100, text: pct },
  ] },
  // Firmware 3.0 effects: three colours, then three numbers.
  ...[
    [2, 'Candle', ['Dim', 'Middle', 'Brightest'], [
      { name: 'Flicker', max: 100, text: whole },
      { name: 'Draughts', max: 60, text: aMinute },
      { name: 'Top row dimmer by', max: 100, text: pct }]],
    [3, 'Embers', ['Dim', 'Middle', 'Sparks'], [
      { name: 'Glow level', max: 170, text: whole },
      { name: 'Sparks', max: 120, text: aMinute },
      { name: 'Gusts of wind', max: 30, text: aMinute }]],
    [4, 'Storm', ['Clouds', 'Middle', 'Lightning'], [
      { name: 'Lightning', max: 60, text: aMinute },
      { name: 'Cloud glow', max: 180, text: whole },
      { name: 'Flash brightness', max: 100, text: pct }]],
    [5, 'Aurora', ['First', 'Second', 'Third'], [
      { name: 'Drift speed', max: 200, text: whole },
      { name: 'Colour spread', max: 100, text: pct },
      { name: 'Dark gaps', max: 100, text: pct }]],
    [6, 'Heartbeat', ['Dim', 'Middle', 'Brightest'], [
      { name: 'Beats', min: 20, max: 180, text: aMinute },
      { name: 'Resting glow', max: 100, text: pct },
      { name: 'Second beat', max: 100, text: pct }]],
    [7, 'Underwater', ['Deep', 'Middle', 'Glints'], [
      { name: 'Ripple speed', max: 200, text: whole },
      { name: 'Ripple depth', max: 100, text: pct },
      { name: 'Glints', max: 120, text: aMinute }]],
    [8, 'Lamp', ['Colour'], []],
  ].map(([fx, name, colours, numbers]) => ({ name, fx, items: [
    ...colours.map((c, k) => ({ i: block(fx) + k * 3, colour: true, name: c })),
    ...numbers.map((n, k) => ({ i: block(fx) + 9 + k, ...n })),
  ] })),
];
// The sign's own settings, shown right under the effect. fx may be a list of effects.
const SIGN_GROUPS = [{ name: 'Side colours', fx: [SIGN, WAVE, RISING], items: [
  { i: SIDES + 9, colour: true, name: 'Top' },
  { i: SIDES, colour: true, name: 'Right side' },
  { i: SIDES + 3, colour: true, name: 'Bottom' },
  { i: SIDES + 6, colour: true, name: 'Left side' },
] }, { name: 'Movement', fx: SIGN, items: [
  { i: SIDES + 12, name: 'Flicker', max: 100, text: v => v === 0 ? 'steady' : v },
] }, { name: 'Wave', fx: WAVE, items: [
  { i: SIDES + 13, name: 'Depth', max: 100, text: pct },
  { i: SIDES + 14, name: 'One wave', min: 2, max: 60, text: v => v + ' s' },
] }, { name: 'Sunrise and sunset', fx: RISING, items: [
  { i: SIDES + 15, name: 'One rise and set', min: 2, max: 240, text: v => v < 12 ? v * 5 + ' s' : (v / 12).toFixed(1) + ' min' },
  { i: SIDES + 16, name: 'Bottom at night', max: 100, text: pct },
] }];
const GROUPS = ADVANCED.concat(SIGN_GROUPS);
const SLIDERS = ROWS.concat(...GROUPS.map(g => g.items.filter(it => !it.colour)));
const COLOURS = [].concat(...GROUPS.map(g => g.items.filter(it => it.colour)));

const demo = new URLSearchParams(location.search).has('demo');
const lanterns = [];   // { name, sign, device, settings, otaControl, otaData, version, count, values, connected, busy, dirty, updating, el }
const $ = id => document.getElementById(id);
const say = (text, warn) => { $('msg').textContent = text || ''; $('msg').className = warn ? 'note warn' : 'note'; };
const hex = (v, i) => '#' + [0, 1, 2].map(k => v[i + k].toString(16).padStart(2, '0')).join('');
const linked = () => $('link').checked && !$('linkRow').hidden;
// Changing all together stays within one kind: lanterns with lanterns, signs with signs.
const targets = l => linked() ? lanterns.filter(x => x === l || (x.connected && !!x.sign === !!l.sign)) : [l];

// ---- Themes ----
// A theme is a full list of setting values with a name. The built-in ones are the firmware's
// defaults, one for each effect; the rest are kept on this device and can be exported to a file.
// A lantern's themes leave the sign's side colours alone.
const BUILT_IN = EFFECTS.map((name, fx) => (fx >= SIGN
  ? { name: fx === SIGN ? 'Raven sign' : name, values: SIGN_DEFAULTS.map((v, i) => i === EFFECT ? fx : v) }
  : { name: fx ? name : 'Purple fire', values: DEFAULTS.slice(0, LANTERN_COUNT).map((v, i) => i === EFFECT ? fx : v) }));
const fits = (t, l) => t.values[EFFECT] <= lastEffect(l);   // a lantern has none of the sign's effects
function validTheme(t) {
  return !!t && typeof t.name === 'string' && t.name.length > 0 && t.name.length <= 40 &&
    Array.isArray(t.values) && t.values.length >= 10 && t.values.length <= 255 &&
    t.values.every(v => Number.isInteger(v) && v >= 0 && v <= 255);
}
let saved = [];
try { saved = JSON.parse(localStorage.getItem('lantern-themes') || '[]').filter(validTheme); } catch (e) { saved = []; }
const themes = () => BUILT_IN.concat(saved);
const storeThemes = () => localStorage.setItem('lantern-themes', JSON.stringify(saved));

function applyTheme(l, name) {
  const t = themes().find(x => x.name === name);
  if (!t || !fits(t, l)) return;
  for (const x of targets(l)) {
    for (let i = 0; i < COUNT && i < t.values.length; i++) if (!NOT_IN_THEME.includes(i)) x.values[i] = t.values[i];
    show(x);
    send(x);
  }
}

function saveTheme(l) {
  const name = (prompt('Name for this theme:') || '').trim().slice(0, 40);
  if (!name) return;
  if (BUILT_IN.some(t => t.name === name)) { say('"' + name + '" is a built-in theme. Pick another name.', true); return; }
  saved = saved.filter(t => t.name !== name).concat({ name, values: Array.from(l.values.slice(0, l.count)) });
  storeThemes();
  renderThemes(name);
  say('Saved theme "' + name + '".');
}

function deleteTheme(name) {
  if (!saved.some(t => t.name === name)) { say('Built-in themes cannot be deleted.', true); return; }
  if (!confirm('Delete theme "' + name + '"?')) return;
  saved = saved.filter(t => t.name !== name);
  storeThemes();
  renderThemes();
}

function exportThemes() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(saved, null, 1)], { type: 'application/json' }));
  a.download = 'lantern-themes.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}

async function importThemes(file) {
  try {
    const list = JSON.parse(await file.text());
    const good = (Array.isArray(list) ? list : []).filter(t => validTheme(t) && !BUILT_IN.some(b => b.name === t.name));
    if (!good.length) throw new Error('no themes in it');
    for (const t of good) saved = saved.filter(x => x.name !== t.name).concat({ name: t.name, values: t.values });
    storeThemes();
    renderThemes();
    say('Imported ' + good.length + ' theme' + (good.length === 1 ? '' : 's') + '.');
  } catch (e) {
    say('Could not read ' + file.name + ': ' + e.message, true);
  }
}

// Fill every card's theme list. keep = the name to leave selected.
function renderThemes(keep) {
  for (const l of lanterns) {
    if (!l.el) continue;
    const sel = l.el.querySelector('.theme');
    const was = keep || sel.value;
    sel.textContent = '';
    const list = themes().filter(t => fits(t, l));
    for (const t of list) sel.append(new Option(t.name, t.name));
    if (list.some(t => t.name === was)) sel.value = was;
  }
  $('themeTools').hidden = lanterns.length === 0;
  $('export').disabled = saved.length === 0;
}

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
  l.count = Math.min(v.byteLength, COUNT);   // older firmware has fewer settings
  // Version and firmware update. A lantern with older firmware has neither.
  l.otaControl = l.otaData = null;
  l.version = '';
  l.sign = false;
  try {
    l.otaControl = await svc.getCharacteristic(OTA_CONTROL);
    l.otaData = await svc.getCharacteristic(OTA_DATA);
    const st = await l.otaControl.readValue();
    l.version = 'v' + st.getUint8(0) + '.' + st.getUint8(1);
    l.sign = st.byteLength > 8 && st.getUint8(8) === 1;   // only the sign sends its model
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
      l = { name: device.name || 'Lantern', device, values: Uint8Array.from(DEFAULTS), count: COUNT, connected: false };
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
// A short list fits one unconfirmed packet. The full list may not on every phone, so it is
// sent as a confirmed write, which Bluetooth splits up when it has to.
// A write can fail now and then on a busy radio, so it is tried a few times before giving up.
const SEND_TRIES = 4;
async function send(l) {
  if (!l.connected || demo || l.updating) return;
  if (l.busy) { l.dirty = true; return; }
  l.busy = true;
  let failed = 0;
  do {
    l.dirty = false;
    try {
      const data = l.values.slice(0, l.count);
      if (data.length <= 20) await l.settings.writeValueWithoutResponse(data);
      else await l.settings.writeValueWithResponse(data);
      failed = 0;
      if (l.warned) { l.warned = false; say(''); }
    } catch (e) {
      if (l.connected && ++failed < SEND_TRIES) {
        await new Promise(done => setTimeout(done, 200 * failed));
        l.dirty = true;
      } else {
        l.warned = true;
        l.dirty = false;
        say(l.connected
          ? l.name + ' did not take the change (' + e.message + '). Try it again, or close and reopen the app.'
          : l.name + ' disconnected before the change arrived. Tap Reconnect and try it again.', true);
      }
    }
  } while (l.dirty && l.connected && !l.updating);
  l.busy = false;
}

// Change values on a lantern, or on every connected lantern when linked. pairs: [[index, value], ...]
function change(l, pairs) {
  for (const t of targets(l)) {
    for (const [i, value] of pairs) t.values[i] = value;
    show(t);
    send(t);
  }
}

// Back to the built-in look, keeping power, the chosen effect, low power and the link settings.
function reset(l) {
  change(l, defaultsOf(l).map((v, i) => [i, v]).filter(([i]) => i !== EFFECT && !NOT_IN_THEME.includes(i)));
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
  // 0xE9 starts every ESP32 firmware; the service id is only in lantern and sign firmware.
  if (data.length < 1024 || data.length > MAX_FIRMWARE || data[0] !== 0xE9 || !findBytes(data, SERVICE)) {
    tell(file.name + ' is not lantern or sign firmware. Pick firmware.bin from the build folder.', true);
    return;
  }
  // The sign's firmware has its Bluetooth name in it. The wrong kind would run, but not work.
  const forSign = findBytes(data, 'RavenSign-');
  if (forSign !== !!l.sign) {
    tell(file.name + ' is firmware for a ' + (forSign ? 'Raven Sign' : 'Lantern') + ', and ' + l.name + ' is not one.', true);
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
  const q = s => l.el.querySelector(s);
  q('.power').checked = l.values[POWER] === 1;
  q('.effect').value = l.values[EFFECT];
  q('.lowpower').checked = l.values[LOWPOWER] === 1;
  q('.talk').checked = l.values[LINK] === 1;
  for (const r of SLIDERS) {
    const input = q('input[data-i="' + r.i + '"]');
    if (+input.value !== l.values[r.i]) input.value = l.values[r.i];
    q('[data-t="' + r.i + '"]').textContent = r.text(l.values[r.i], l.values);
  }
  for (const c of COLOURS) {
    const input = q('input[data-c="' + c.i + '"]');
    const value = hex(l.values, c.i);
    if (input.value !== value) input.value = value;
  }
  // Only the chosen effect's groups are shown in Advanced.
  l.el.querySelectorAll('.group').forEach(g => { g.hidden = g.dataset.fx !== '-1' && !g.dataset.fx.split(',').includes(String(l.values[EFFECT])); });
}

function sliderRow(r) {
  return '<div class="row"><label>' + r.name + ' <b data-t="' + r.i + '"></b></label>' +
    '<input type="range" min="' + (r.min || 0) + '" max="' + r.max + '" data-i="' + r.i + '" class="' + (r.cls || '') + '"></div>';
}

function groupHtml(g) {
  return '<div class="group" data-fx="' + g.fx + '"><h3>' + g.name + '</h3>' +
    g.items.map(it => it.colour
      ? '<div class="row swatch"><label>' + it.name + '</label><input type="color" data-c="' + it.i + '"></div>'
      : sliderRow(it)).join('') +
    '</div>';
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
    SIGN_GROUPS.map(groupHtml).join('') +
    ROWS.map(sliderRow).join('') +
    '<label class="check"><input type="checkbox" class="talk"><span>Link with other lanterns</span></label>' +
    '<label class="check"><input type="checkbox" class="lowpower"><span>Low power</span></label>' +
    '<details class="fold"><summary>Themes</summary>' +
    '<div class="row"><label>Pick a theme</label><div class="pick"><select class="theme"></select>' +
    '<button class="apply">Apply</button></div>' +
    '<div class="pick"><button class="save">Save as theme</button><button class="delete">Delete theme</button></div></div>' +
    '</details>' +
    '<details class="fold advanced"><summary>Advanced</summary>' +
    ADVANCED.map(groupHtml).join('') +
    '</details>' +
    '</div>' +
    '<div class="card-foot"><button class="reset">Reset to defaults</button>' +
    '<button class="update">Update firmware</button>' +
    '<button class="reconnect primary">Reconnect</button><button class="remove">Remove</button></div>' +
    '<input type="file" class="file" accept=".bin,application/octet-stream" hidden>' +
    '<div class="progress note"></div>';
  const q = s => el.querySelector(s);
  q('h2').textContent = l.name;
  el.querySelectorAll('.row').forEach(row => {       // unique ids so each label names its control
    const control = row.querySelector('input, select');
    if (!control) return;
    control.id = 's' + Math.random().toString(36).slice(2);
    row.querySelector('label').htmlFor = control.id;
  });
  q('.power').onchange = e => change(l, [[POWER, e.target.checked ? 1 : 0]]);
  q('.effect').onchange = e => change(l, [[EFFECT, +e.target.value]]);
  q('.lowpower').onchange = e => change(l, [[LOWPOWER, e.target.checked ? 1 : 0]]);
  q('.talk').onchange = e => change(l, [[LINK, e.target.checked ? 1 : 0]]);
  el.querySelectorAll('input[type=range]').forEach(input => {
    const row = SLIDERS.find(r => r.i === +input.dataset.i);
    input.oninput = () => {
      if (row.snap !== undefined && Math.abs(+input.value - row.snap) <= 4) input.value = row.snap;
      change(l, [[row.i, +input.value]]);
    };
  });
  el.querySelectorAll('input[type=color]').forEach(input => {
    input.oninput = () => {
      const i = +input.dataset.c, n = parseInt(input.value.slice(1), 16);
      change(l, [[i, n >> 16], [i + 1, n >> 8 & 255], [i + 2, n & 255]]);
    };
  });
  q('.apply').onclick = () => applyTheme(l, q('.theme').value);
  q('.save').onclick = () => saveTheme(l);
  q('.delete').onclick = () => deleteTheme(q('.theme').value);
  q('.reset').onclick = () => reset(l);
  const file = q('.file');
  q('.update').onclick = () => { file.value = ''; file.click(); };
  file.onchange = () => { if (file.files[0]) update(l, file.files[0]); };
  q('.reconnect').onclick = () => connect(l).catch(e => say(e.message, true));
  q('.remove').onclick = () => {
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
    const q = s => l.el.querySelector(s);
    const busy = !!l.updating;
    const themed = l.count >= THEMED;   // firmware 2.0 or later: has the theme bytes
    l.el.classList.toggle('off-line', !l.connected);
    q('.status').textContent = l.connected ? (l.version || '') : 'Not connected';
    q('.power').disabled = !l.connected || busy;
    l.el.querySelectorAll('.rows input, .rows select, .rows button').forEach(c => { c.disabled = busy; });
    // A setting the lantern's firmware does not have yet is greyed out.
    l.el.querySelectorAll('input[data-i], input[data-c]').forEach(c => { if (+(c.dataset.i || c.dataset.c) >= l.count) c.disabled = true; });
    // Effects after Ghost need firmware 3.0; Sign and later are only on the Raven Sign.
    q('.effect').querySelectorAll('option').forEach(o => {
      o.disabled = +o.value > lastEffect(l) || (+o.value >= 2 && l.count < LANTERN_COUNT);
      o.hidden = +o.value >= SIGN && !l.sign;
    });
    if (l.count <= LINK) q('.talk').disabled = true;
    if (l.count <= EFFECT) q('.effect').disabled = true;       // needs firmware 1.2
    if (l.count <= LOWPOWER) q('.lowpower').disabled = true;   // needs firmware 1.6
    q('.advanced').hidden = !themed;
    q('.save').disabled = busy || !themed;
    q('.reset').hidden = !l.connected;
    q('.reset').disabled = busy;
    q('.update').hidden = !l.connected || demo;
    q('.update').disabled = busy;
    q('.remove').disabled = busy;
    q('.reconnect').hidden = l.connected;
    show(l);
  }
  $('empty').hidden = lanterns.length > 0;
  const signs = lanterns.filter(l => l.connected && l.sign).length;
  const others = lanterns.filter(l => l.connected && !l.sign).length;
  $('linkRow').hidden = signs < 2 && others < 2;
  renderThemes();
}

function addDemo(sign) {
  if (sign) {
    lanterns.push({ name: 'RavenSign-DEMO', sign, values: Uint8Array.from(SIGN_DEFAULTS), count: COUNT, version: 'v1.1', connected: true });
    render();
    return;
  }
  const n = lanterns.length + 1;
  lanterns.push({ name: 'Lantern-DEM' + n, values: Uint8Array.from(DEFAULTS), count: LANTERN_COUNT, version: 'v3.0', connected: n !== 4 });
  render();
}

$('appVersion').textContent = 'App v' + APP_VERSION;
$('add').onclick = addLantern;
$('export').onclick = exportThemes;
$('import').onclick = () => { $('importFile').value = ''; $('importFile').click(); };
$('importFile').onchange = () => { if ($('importFile').files[0]) importThemes($('importFile').files[0]); };
if (demo) { addDemo(true); addDemo(); addDemo(); say('Demo: no Bluetooth, the controls change nothing.'); }
else if (!navigator.bluetooth) {
  $('add').disabled = true;
  say('This browser has no Web Bluetooth. Open the page in Chrome on Android, or Chrome on a computer.', true);
}
if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js');
