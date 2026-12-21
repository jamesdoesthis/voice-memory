// Voice Memory. Everything runs on this phone.
// The only possible outside request is the one-time speech-model download that you tap for.
import * as R from './rules.js';   // read as a bundle so that an old rules.js shows a clear message instead of a blank page
const { extract, buildShortcutPayload, buildShortcutURL, buildICS, fmtWhen, isoLocal, setBedtime, fixWords, parseWordList } = R;
const realAlarm = (...a) => (typeof R.realAlarm === 'function' ? R.realAlarm(...a) : false);   // an old rules.js has none: then nothing is an alarm
const joinPieces = R.joinPieces || ((p) => p.join(' '));
const APP_VERSION = 14;
const BUILD = '14d';   // shown in the technical log so we can tell exactly which files are on the phone

const $ = (s, r = document) => r.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const qs = new URLSearchParams(location.search);
const STUB = qs.get('stub') === '1'; // test mode used while developing: no real speech model
const STUB_SAY = (qs.get('say') || '').split('||').map((x) => x.trim()).filter(Boolean); // test mode only: what each fake piece "says"
const app = $('#app');

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
const hadBefore = lsGet('vm.boots', null) !== null || lsGet('vm.log', '') !== ''; // an older version of the app ran here before: skip the first-time setup

// ---------- messages: notices at the top, one dialog, one toast ----------
const noticesEl = $('#notices');
function clearNotice(id) { noticesEl.querySelectorAll('[data-id="' + id + '"]').forEach((n) => n.remove()); }
function notice(text, cls = 'warn', o = {}) {
  if (o.id) clearNotice(o.id);
  const d = el('div', 'notice ' + cls); d.setAttribute('role', cls === 'bad' ? 'alert' : 'status'); if (o.id) d.dataset.id = o.id;
  d.appendChild(el('span', '', text));
  const acts = o.actions && o.actions.length ? o.actions : [{ label: 'OK' }];
  for (const a of acts) { const b = el('button', '', a.label); b.onclick = () => { d.remove(); if (a.fn) a.fn(); }; d.appendChild(b); }
  noticesEl.appendChild(d); return d;
}
let dlgChain = Promise.resolve();
function choose(title, text, buttons) { // shows a dialog and answers with the number of the button that was tapped
  const p = dlgChain.then(() => new Promise((res) => {
    const dlg = $('#dlg'), box = $('#dlgBtns'); $('#dlgTitle').textContent = title; $('#dlgText').textContent = text; box.innerHTML = '';
    buttons.forEach((b, i) => { const x = el('button', i === 0 ? 'primary' : '', b); x.onclick = () => { dlg.hidden = true; res(i); }; box.appendChild(x); });
    dlg.hidden = false; box.firstChild.focus();
  }));
  dlgChain = p.catch(() => {}); return p;
}
const ask = async (title, text, ok = 'OK', no = 'Cancel') => (await choose(title, text, no ? [ok, no] : [ok])) === 0;
let toastT = null;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { t.hidden = true; }, 3200); }

// all three files must be from the same download
{
  const metaV = document.querySelector('meta[name="vm-version"]'); const stale = [];
  if (!metaV || metaV.content !== String(APP_VERSION)) stale.push('index.html');
  if (R.RULES_VERSION !== APP_VERSION) stale.push('rules.js');
  if (stale.length) notice('Some files on this phone are out of date (' + stale.join(' and ') + '). In GitHub, upload all the files from the newest download, wait a minute, then fully close and reopen the app.', 'bad', { id: 'ver' });
}

// ---------- log (the last 70 lines are also kept on the phone, so they survive a restart) ----------
const logEl = $('#log');
const t00 = performance.now();
const prevLog = lsGet('vm.log', ''); const ring = [];
const clock = () => new Date().toLocaleTimeString('en-AU', { hour12: false });
function log(...a) {
  const line = '[' + ((performance.now() - t00) / 1000).toFixed(1).padStart(6) + 's] ' + a.join(' ');
  logEl.textContent += line + '\n'; logEl.scrollTop = logEl.scrollHeight;
  ring.push(clock() + ' ' + line); if (ring.length > 70) ring.shift(); lsSet('vm.log', ring.join('\n'));
}
if (prevLog.trim()) { $('#prevLog').textContent = prevLog; $('#prevWrap').hidden = false; }
window.addEventListener('pagehide', () => { log('PAGE HIDDEN OR CLOSING (pagehide)'); try { saveSess(); } catch (e) {} });
window.addEventListener('pageshow', (e) => log('page shown', e.persisted ? '(restored from the phone\'s page cache)' : ''));
let errShown = false;
window.addEventListener('error', (e) => {
  log('PAGE ERROR:', e.message);
  if (!errShown && !/ResizeObserver/i.test(e.message || '')) { errShown = true; notice('Something went wrong inside the app (' + (e.message || 'unknown') + '). Your text is saved. If it keeps happening, close and reopen the app.', 'bad'); }
});
window.addEventListener('unhandledrejection', (e) => log('PROMISE ERROR:', (e.reason && e.reason.message) || e.reason));

const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
log('version', APP_VERSION, 'build', BUILD, '| UA:', navigator.userAgent);
log('standalone:', standalone, '| isolated:', self.crossOriginIsolated, '| cores:', navigator.hardwareConcurrency, '| memory(GB, rough):', navigator.deviceMemory ?? 'n/a', '| wake lock:', 'wakeLock' in navigator, '| worklet:', !!window.AudioWorklet);
if (!standalone && !STUB) notice('Tip: you are in a Safari tab. For the microphone to work best, open Voice Memory from its Home Screen icon.', 'warn', { id: 'tab' });
if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((e) => log('storage: used', Math.round(e.usage / 1e6) + ' MB of about', Math.round(e.quota / 1e6) + ' MB'));
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then((p) => log('persistent storage granted:', p)).catch(() => {});

// ---------- offline copy of the app ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').then(() => log('offline copy: registered')).catch((e) => log('offline copy failed:', e.message));
}

// ---------- which hosts were contacted (shown in Settings → Privacy) ----------
const hosts = new Map();
function noteHost(h, what) { if (!h) return; hosts.set(h, (hosts.get(h) || 0) + 1); renderHosts(); if (h !== location.host) log('NETWORK →', h, what || ''); }
function renderHosts() {
  const ul = $('#hosts'); ul.innerHTML = '';
  for (const [h] of hosts) { const li = el('li'); li.appendChild(el('b', '', h)); li.appendChild(document.createTextNode(h === location.host ? ' (this app\'s own site)' : ' (outside: only the speech download should appear here)')); ul.appendChild(li); }
  if (!hosts.size) ul.appendChild(el('li', '', 'None so far'));
}
const _fetch = window.fetch.bind(window);
window.fetch = (input, init) => { try { noteHost(new URL(typeof input === 'string' ? input : input.url, location.href).host, 'fetch'); } catch (e) {} return _fetch(input, init); };
try { new PerformanceObserver((l) => { for (const e of l.getEntries()) { try { noteHost(new URL(e.name).host); } catch (x) {} } }).observe({ type: 'resource', buffered: true }); } catch (e) {}
renderHosts();

// ---------- speech worker + model ----------
let modelReady = false, loadState = 'idle', loadPct = 0, loadMsg = '', loadRemote = false, homeMsg = '';
const worker = new Worker('./asr-worker.js', { type: 'module' });
const files = new Map();
function setLoad(state, msg) {
  loadState = state; loadMsg = msg || '';
  $('#modelStatus').textContent = msg || ''; $('#btnLoad').disabled = $('#btnDownload').disabled = $('#modelSel').disabled = state === 'loading';
  renderCapture(); renderSetup();
}
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'host') noteHost(m.host, m.path);
  else if (m.type === 'progress') onProgress(m.data);
  else if (m.type === 'ready') {
    modelReady = true; working(''); loadPct = 100; offerDownload = false;
    { const sr = strikeRec(); if (sr && sr.what === 'load') lsSet('vm.strikes', ''); }   // it loaded this time, so an earlier loading hiccup is forgotten
    if ($('#modelSel').value !== TINY) lsSet('vm.baseoff', ''); showBaseOff();
    setLoad('ready', 'Ready: ' + ($('#modelSel').value === TINY ? 'Tiny' : 'Base') + ' model (loaded in ' + (m.loadMs / 1000).toFixed(1) + ' s)' + (m.stub ? ' [test mode]' : '')); log('model ready in', (m.loadMs / 1000).toFixed(1), 's');
    clearNotice('speech');
  } else if (m.type === 'result') onResult(m);
  else if (m.type === 'error') {
    log('WORKER ERROR (' + m.where + '):', m.message);
    if (m.where === 'load') {
      working('');
      const notSaved = /not found locally|allowRemoteModels|local_files_only|Failed to fetch|404/i.test(m.message);
      setLoad(notSaved ? 'missing' : 'error', notSaved ? 'The speech file is not saved on this phone yet.' : 'Speech could not start: ' + m.message);
      if (notSaved && offerDownload) { offerDownload = false; downloadModel(); }
    } else if (m.where === 'transcribe') segError(m.id, m.message);
  }
};
worker.onerror = (e) => { working(''); log('WORKER CRASH:', e.message || e); setLoad('error', 'The speech engine crashed. Try the Tiny model in Settings.'); };
function onProgress(d) {
  if (d.file && d.total) files.set(d.file, { loaded: d.loaded || 0, total: d.total });
  let L = 0, T = 0; for (const v of files.values()) { L += v.loaded; T += v.total; }
  if (T) { loadPct = Math.min(99, (L / T) * 100); setLoad('loading', (loadRemote ? 'Downloading speech… ' : 'Getting ready… ') + (L / 1e6).toFixed(0) + ' of ' + (T / 1e6).toFixed(0) + ' MB'); }
  else setLoad('loading', loadRemote ? 'Downloading speech…' : 'Getting ready…');
}
function loadModel(remote) {
  working('load'); modelReady = false; files.clear(); loadRemote = remote; loadPct = 3;
  setLoad('loading', remote ? 'Downloading speech…' : 'Getting ready…');
  log('load model', $('#modelSel').value, 'remote allowed:', remote);
  worker.postMessage({ type: 'load', model: $('#modelSel').value, remote, stub: STUB });
}
async function downloadModel() {
  if (await ask('Download speech once?', 'This fetches a public speech file (about 40 to 80 MB) from huggingface.co. Nothing you say or write is sent. After this the app works offline.', 'Download', 'Not now')) loadModel(true);
}
$('#btnLoad').onclick = () => loadModel(false);
$('#btnDownload').onclick = downloadModel;
$('#btnFixSpeech').onclick = () => { if (loadState === 'missing') downloadModel(); else loadModel(false); };

// ---- crash guard: if the phone shuts the app down (usually because it ran out of memory), the next start must not walk into the same wall ----
const TINY = 'Xenova/whisper-tiny.en';
const BOOTS = (() => { const now = Date.now(); let a = []; try { a = JSON.parse(lsGet('vm.boots', '[]')).filter((t) => now - t < 180000); } catch (e) {} a.push(now); lsSet('vm.boots', JSON.stringify(a)); return a.length; })();
const died = (() => { try { const d = JSON.parse(lsGet('vm.working', 'null')); return d && d.w === 2 ? d : null; } catch (e) { return null; } })();   // w:2 = written by this version; a leftover marker from the older, broader version is ignored
let curWork = null;
function working(what) { curWork = what || null; lsSet('vm.working', what && document.visibilityState !== 'hidden' ? JSON.stringify({ what, model: $('#modelSel').value, t: Date.now(), w: 2 }) : ''); }
// switching to another app or locking the phone while speech loads is not a crash, so it must not count as one
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') lsSet('vm.working', ''); else if (curWork) working(curWork); });
try { const sv = localStorage.getItem('vm.model'); if (sv && [...$('#modelSel').options].some((o) => o.value === sv)) $('#modelSel').value = sv; } catch (e) {}
let offerDownload = false;   // after you pick a model by hand: if its file is not on this phone, offer the one-time download right away
$('#modelSel').onchange = () => { lsSet('vm.model', $('#modelSel').value); offerDownload = true; loadModel(false); };
let autoLoad = true;
if (died) log('THE LAST SESSION ENDED WITHOUT FINISHING, while:', died.what, '| model:', died.model, '| starts in 3 min:', BOOTS);
// two strikes: one odd restart can be anything (swiping the app away, locking the phone, an update). Only when the SAME bigger model dies twice in a row is it switched off.
const strikeRec = () => { try { return JSON.parse(lsGet('vm.strikes', 'null')); } catch (e) { return null; } };
let strikes = 0;
if (died && died.model && died.model !== TINY) {
  const prev = strikeRec();
  strikes = (prev && prev.model === died.model && Date.now() - prev.t < 3600000 ? prev.n : 0) + 1;
  lsSet('vm.strikes', JSON.stringify({ model: died.model, n: strikes, t: Date.now(), what: died.what }));
  log('strike', strikes, 'of 2 for', died.model, '| it was', died.what);
}
if (strikes >= 2) {
  $('#modelSel').value = TINY; lsSet('vm.model', TINY); lsSet('vm.baseoff', String(Date.now())); lsSet('vm.strikes', '');
  notice('The phone shut the app down twice in a row while it was using the bigger Base speech model, so I switched back to the smaller Tiny one. You can switch back in Settings, Speech, with one tap.', 'warn');
}
if (BOOTS >= 3 && died) { // opened 3 times in 3 minutes AND the last start died in the middle of loading or working: that is a crash loop (reopening 3 times in a row after an update is normal)
  autoLoad = false;
  notice('The app restarted ' + BOOTS + ' times in a few minutes, so speech is switched off for now. Your saved text is still here. Tap "Load speech" when you want to record. If it keeps restarting, open Settings, Help, Technical log and send me a screenshot.', 'warn');
}

const BASE = 'Xenova/whisper-base.en';
function showBaseOff() { $('#baseOffBox').hidden = !(lsGet('vm.baseoff', '') && $('#modelSel').value === TINY); }
$('#btnBaseAgain').onclick = () => { lsSet('vm.baseoff', ''); $('#modelSel').value = BASE; lsSet('vm.model', BASE); offerDownload = true; showBaseOff(); loadModel(false); };

// ---------- audio helpers ----------
class Resampler { // simple averaging down-sampler to 16 kHz
  constructor(inRate, outRate) { this.ratio = inRate / outRate; this.pos = 0; this.carry = new Float32Array(0); }
  push(chunk) {
    const buf = new Float32Array(this.carry.length + chunk.length); buf.set(this.carry); buf.set(chunk, this.carry.length);
    const out = []; let p = this.pos;
    while (p + this.ratio <= buf.length) {
      const a = Math.floor(p), b = Math.max(a + 1, Math.floor(p + this.ratio)); let s = 0;
      for (let i = a; i < b && i < buf.length; i++) s += buf[i];
      out.push(s / (b - a)); p += this.ratio;
    }
    const keep = Math.floor(p); this.carry = buf.slice(keep); this.pos = p - keep; return Float32Array.from(out);
  }
}
const FR = 320; // 20 ms at 16 kHz
class Segmenter { // cuts the stream at pauses so words are not chopped in half
  // v3: the "quiet level" of the room is measured all the time (the 10th-lowest of the last 5 seconds),
  // and speech is anything clearly above it. Works for a phone lying on a table as well as one held up close.
  constructor(onSeg) {
    this.onSeg = onSeg; this.rest = new Float32Array(0);
    this.hist = new Float32Array(250); this.hn = 0; this.hi = 0; this.tc = 0; this.minWarm = Infinity;
    this.floor = 0.002; this.thr = 0.005; this.lastLoud = -99; this.level = 0; this.hot = false;
    this.peak = 0; this.winPeak = 0; this.winSpeech = 0; this.speechTotal = 0;
    this.reset();
  }
  reset() { this.frames = []; this.speech = 0; this.silence = 0; this.had = false; }
  push(x) {
    const buf = new Float32Array(this.rest.length + x.length); buf.set(this.rest); buf.set(x, this.rest.length); let i = 0;
    while (i + FR <= buf.length) { this.frame(buf.slice(i, i + FR)); i += FR; }
    this.rest = buf.slice(i);
  }
  frame(fr) {
    let s = 0; for (let k = 0; k < FR; k++) s += fr[k] * fr[k]; const rms = Math.sqrt(s / FR); this.level = rms;
    if (rms > this.peak) this.peak = rms; if (rms > this.winPeak) this.winPeak = rms;
    this.hist[this.hi] = rms; this.hi = (this.hi + 1) % 250; if (this.hn < 250) this.hn++;
    this.tc++;
    if (this.tc <= 12) { // first quarter-second: just listen to the room, do not decide anything yet
      this.minWarm = Math.min(this.minWarm, rms); this.floor = Math.max(0.0005, this.minWarm); this.thr = Math.max(0.002, this.floor * 2.3);
    } else if (this.tc % 10 === 0 && this.hn >= 25) {
      const a = Array.from(this.hist.subarray(0, this.hn)).sort((p, q) => p - q);
      this.floor = Math.max(0.0005, a[Math.floor(a.length * 0.1)]);
      this.thr = Math.max(0.002, this.floor * 2.3);
    }
    // quiet word endings ("...minutes") count as speech for a moment after a loud frame, so they are not chopped off
    const loud = this.tc > 12 && rms > this.thr; if (loud) this.lastLoud = this.tc;
    const isSpeech = loud || (this.tc - this.lastLoud <= 12 && rms > this.thr * 0.5);
    this.hot = isSpeech;
    this.frames.push(fr);
    if (isSpeech) { this.speech++; this.speechTotal++; this.winSpeech++; this.silence = 0; this.had = true; } else this.silence++;
    if (!this.had && this.frames.length > 25) this.frames.shift(); // keep half a second before the first word
    const n = this.frames.length;
    // v4: cut where you really stopped talking, not at every small pause. A long pause (1.2 s) is enough after 10 s of speech;
    // only when a piece gets long do shorter pauses count. Whisper costs about the same for any length up to 30 s.
    const need = n >= 1250 ? 13 : n >= 900 ? 25 : n >= 500 ? 60 : Infinity;
    if (this.had && (this.silence >= need || n >= 1450)) this.flush();
  }
  flush() {
    if (this.had && this.speech >= 12) {
      let end = this.frames.length; if (this.silence > 30) end -= (this.silence - 30);
      const out = new Float32Array(end * FR); for (let k = 0; k < end; k++) out.set(this.frames[k], k * FR);
      this.onSeg(out, this.speech * 0.02);
    }
    this.reset();
  }
}

// ---------- recording: record, pause, resume, stop ----------
let ctx, stream, src, node, sink, resampler, segmenter, wake = null;
let recording = false, paused = false, starting = false, pauseNote = '';
let tRun = 0, elapsedBase = 0, captured = 0, segId = 0, inflight = 0, doneCount = 0, audioSecsDone = 0, computeMsDone = 0, failed = 0;
let wordList = [];
const transcript = []; const segAudioSecs = new Map(); const segSpeech = new Map();

const fmtT = (s) => { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const elapsed = () => elapsedBase + (recording && !paused ? (performance.now() - tRun) / 1000 : 0);
let tick = null, lastLvl = 0;
function levelLog(force) {
  if (!segmenter || (!recording && !force)) return;
  if (!force && performance.now() - lastLvl < 10000) return; lastLvl = performance.now();
  log('levels (x1000): loudest in last 10 s', Math.round(segmenter.winPeak * 1000), '| room quiet level', Math.round(segmenter.floor * 1000), '| speech trigger', Math.round(segmenter.thr * 1000), '| speech frames', segmenter.winSpeech);
  segmenter.winPeak = 0; segmenter.winSpeech = 0;
}
function tickUI() {
  if (recording && !paused) $('#timer').textContent = fmtT(elapsed());
  const lv = segmenter && recording && !paused ? segmenter.level : 0;
  app.style.setProperty('--lvl', (lv > 0 ? Math.max(0, Math.min(1, (20 * Math.log10(lv) + 60) / 50)) : 0).toFixed(2));
  levelLog();
}

const getMic = () => {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return Promise.reject(Object.assign(new Error('Recording is not available here'), { name: 'NotSupportedError' }));
  return navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
};
function hideMicError() { $('#micError').hidden = true; }
function showMicError(e) {
  const n = (e && e.name) || ''; let title = 'The microphone could not start', body = (e && e.message) || 'Something went wrong.';
  if (n === 'NotAllowedError' || n === 'SecurityError') { title = 'The microphone is switched off for this app'; body = 'Open the iPhone Settings app, tap Privacy & Security, then Microphone, and switch on Voice Memory (or Safari). Then come back and try again.'; }
  else if (n === 'NotFoundError' || n === 'OverconstrainedError') { title = 'No microphone found'; body = 'The phone did not report a microphone. Unplug any headset and try again.'; }
  else if (n === 'NotReadableError' || n === 'AbortError') { title = 'Another app is using the microphone'; body = 'Close the other app or end the call, then try again.'; }
  else if (n === 'NotSupportedError') { title = 'Recording is not available here'; body = 'Open Voice Memory from its Home Screen icon, not from inside another app.'; }
  log('Microphone problem:', n, (e && e.message) || '');
  const box = $('#micError'); box.innerHTML = '';
  box.appendChild(el('b', '', title)); box.appendChild(el('div', '', body + ' You can also tap "Type instead" below.'));
  box.hidden = false;
}
function hookTrack() {
  const tr = stream && stream.getAudioTracks()[0]; if (!tr) return;
  tr.onended = () => { log('MIC TRACK ENDED'); if (recording && !paused) pauseRec('The microphone was taken away (a call or another app). Tap play to carry on, or the square to use what I have.'); };
  tr.onmute = () => log('mic muted by iOS'); tr.onunmute = () => log('mic unmuted');
}
function stopTracks() { try { stream && stream.getTracks().forEach((t) => t.stop()); } catch (e) {} stream = null; }
async function getWake() { try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) { log('screen-awake lock refused:', e.name); } }
function releaseWake() { try { wake && wake.release(); } catch (e) {} wake = null; }

async function startRec() {
  if (recording || starting || !modelReady || app.dataset.phase !== 'home') return;
  starting = true; hideMicError(); homeMsg = ''; renderCapture();
  try { stream = await getMic(); } catch (e) { starting = false; showMicError(e); return; }
  try {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    ctx.onstatechange = () => { log('audio engine state →', ctx && ctx.state); if (ctx && ctx.state === 'interrupted' && recording && !paused) pauseRec('The phone interrupted the recording (a call or another app). Tap play to carry on.'); };
    await ctx.resume(); await ctx.audioWorklet.addModule('./recorder-worklet.js');
  } catch (e) { log('audio setup failed:', e.message); stopTracks(); try { ctx && ctx.close(); } catch (x) {} starting = false; showMicError({ name: 'AudioError', message: 'Audio setup failed: ' + e.message }); return; }
  log('mic sample rate:', ctx.sampleRate);
  src = ctx.createMediaStreamSource(stream);
  node = new AudioWorkletNode(ctx, 'rec-proc'); sink = ctx.createGain(); sink.gain.value = 0;
  src.connect(node); node.connect(sink); sink.connect(ctx.destination);
  resampler = new Resampler(ctx.sampleRate, 16000); segmenter = new Segmenter(submit);
  transcript.length = 0; segSpeech.clear(); segAudioSecs.clear(); doneCount = 0; audioSecsDone = 0; computeMsDone = 0; failed = 0; captured = 0;
  elapsedBase = 0; tRun = performance.now(); recording = true; paused = false; pauseNote = '';
  node.port.onmessage = (e) => { captured += e.data.length; segmenter.push(resampler.push(e.data)); };
  hookTrack(); await getWake();
  setPhase('recording'); renderLive();   // not marked as busy here: only the model turning speech into text can crash the app, not you talking
  tick = setInterval(tickUI, 120); lastLvl = performance.now(); starting = false; log('recording started');
}
async function pauseRec(why) {
  if (!recording || paused) return;
  paused = true; elapsedBase += (performance.now() - tRun) / 1000; pauseNote = why || '';
  try { segmenter.push(new Float32Array(0)); segmenter.flush(); } catch (e) {}   // whatever was said so far is turned into text while paused
  try { stream && stream.getAudioTracks().forEach((t) => { t.enabled = false; }); await ctx.suspend(); } catch (e) { log('pause:', e.message); }
  releaseWake(); setPhase('paused'); log('paused', why ? '(' + why + ')' : '');
}
async function reattachMic() { // the phone took the microphone away: ask for it again and plug it into the same recorder
  const s = await getMic(); stopTracks(); stream = s;
  try { src && src.disconnect(); } catch (e) {}
  src = ctx.createMediaStreamSource(stream); src.connect(node); hookTrack(); log('microphone re-attached');
}
async function resumeRec() {
  if (!recording || !paused) return; hideMicError();
  try {
    const tr = stream && stream.getAudioTracks()[0];
    if (!tr || tr.readyState !== 'live') await reattachMic(); else tr.enabled = true;
    await ctx.resume();
    if (ctx.state !== 'running') throw Object.assign(new Error('The audio engine did not restart'), { name: 'AudioError' });
  } catch (e) { showMicError(e); return; }   // stays paused: you can still tap the square to use what was recorded
  paused = false; pauseNote = ''; tRun = performance.now(); await getWake(); setPhase('recording'); log('resumed');
}
async function stopRec() {
  if (!recording) return;
  if (!paused) elapsedBase += (performance.now() - tRun) / 1000;
  recording = false; paused = false; clearInterval(tick); app.style.setProperty('--lvl', '0');
  try { segmenter.push(new Float32Array(0)); segmenter.flush(); } catch (e) {}
  levelLog(true); setPhase('processing');
  try { node.port.onmessage = null; node.disconnect(); } catch (e) {}
  stopTracks(); releaseWake(); try { await ctx.close(); } catch (e) {}
  log('recording stopped after', elapsedBase.toFixed(0), 's; mic delivered', (captured / (ctx ? ctx.sampleRate : 48000)).toFixed(0), 's of audio');
  if (inflight === 0) afterTranscribe();
}
$('#recBtn').onclick = () => { if (recording) stopRec(); else startRec(); };
$('#pauseBtn').onclick = () => { if (paused) resumeRec(); else pauseRec(''); };

// ---------- transcription queue ----------
function submit(audio, speechSecs) {
  const id = ++segId; inflight++; working('work');   // from now until the text comes back: if the phone kills the app in here, that is the model's doing
  segAudioSecs.set(id, audio.length / 16000); segSpeech.set(id, speechSecs);
  renderLive(); renderCapture(); worker.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]); log('piece', id, 'sent:', (audio.length / 16000).toFixed(1), 's of audio');
}
function renderLive() { // one running paragraph, however the recorder cut the audio
  const box = $('#live'); const txt = joinPieces(transcript);
  box.hidden = !((txt || inflight > 0) && app.dataset.view === 'capture');
  if (box.hidden) return;
  box.textContent = ''; if (txt) box.appendChild(document.createTextNode(txt));
  if (inflight > 0) box.appendChild(el('span', 'tail', (txt ? ' ' : '') + '…'));
  box.scrollTop = box.scrollHeight;
}
const NOISE = /^\s*[\[(].*[\])]\s*$/;
const JUNK = /^\W*(?:thank you(?: so much| very much)?|thanks(?: for watching)?|you|bye(?:-bye)?|so|oh|uh|um|hmm+|mm+|yeah|yes|okay|ok)\W*$/i; // what Whisper makes up from a cough or a clunk
function onResult(m) {
  lsSet('vm.strikes', '');   // speech worked: forget any earlier strike
  inflight = Math.max(0, inflight - 1); if (inflight === 0) working(''); const secs = segAudioSecs.get(m.id) || 0; doneCount++; audioSecsDone += secs; computeMsDone += m.ms;
  if (STUB && STUB_SAY.length) m = { ...m, text: STUB_SAY[(m.id - 1) % STUB_SAY.length] };
  let text = (m.text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (NOISE.test(m.text || '') || !text) text = '';
  if (text) { const fw = fixWords(text, wordList); if (fw.text !== text) { log('my words:', fw.changes.join('; ')); text = fw.text; } }
  if (text && (segSpeech.get(m.id) || 0) < 2 && JUNK.test(text)) { log('piece', m.id, 'dropped (a short sound that was not speech):', JSON.stringify(text)); text = ''; }
  if (text) { transcript.push(text); saveSessSoon(); }
  log('piece', m.id, 'done:', (m.ms / 1000).toFixed(1), 's for', secs.toFixed(1), 's audio →', JSON.stringify(text.slice(0, 80)));
  renderLive(); renderCapture(); if (!recording && inflight === 0 && app.dataset.phase === 'processing') afterTranscribe();
}
function segError(id, msg) { inflight = Math.max(0, inflight - 1); if (inflight === 0) working(''); failed++; log('piece', id, 'FAILED:', msg); renderLive(); renderCapture(); if (!recording && inflight === 0 && app.dataset.phase === 'processing') afterTranscribe(); }
function afterTranscribe() { // everything said has been turned into text: go straight to the review screen
  working('');
  const txt = joinPieces(transcript).trim();
  log('ALL DONE. Overall speed', audioSecsDone ? (computeMsDone / 1000 / audioSecsDone).toFixed(2) + '× real time' : 'n/a');
  if (!txt) {
    homeMsg = failed ? 'Part of the recording could not be turned into text. Please try again.' : 'I did not hear any words. Check that the microphone is not blocked, hold the phone a little closer, and try again.';
    elapsedBase = 0; setPhase('home'); return;
  }
  if (failed) notice(failed + (failed === 1 ? ' part' : ' parts') + ' of the recording could not be turned into text. Check the words below and add anything that is missing.', 'warn');
  setPhase('home'); openReview(txt);
}

function setPhase(p) { app.dataset.phase = p; renderCapture(); }
function renderCapture() {
  const ph = app.dataset.phase, active = ph === 'recording' || ph === 'paused';
  const rb = $('#recBtn'), bar = $('#loadBar'), fix = $('#btnFixSpeech');
  $('#pauseBtn').hidden = !active; $('#ctrlSpacer').hidden = !active; $('#micPill').hidden = !active;
  $('#micPill').classList.toggle('paused', ph === 'paused'); $('#micPillText').textContent = ph === 'paused' ? 'Paused' : 'Microphone on';
  $('#pauseBtn').setAttribute('aria-label', ph === 'paused' ? 'Resume recording' : 'Pause recording');
  rb.setAttribute('aria-label', active ? 'Stop recording' : 'Start recording');
  $('#btnSettings').disabled = ph !== 'home';
  rb.disabled = ph === 'processing' || (ph === 'home' && !modelReady);
  fix.hidden = true; bar.hidden = true; bar.classList.remove('busy');
  let msg;
  if (ph === 'recording') msg = 'Listening. Tap the square when you are done.';
  else if (ph === 'paused') msg = pauseNote || 'Paused. Tap play to carry on, or the square to finish.';
  else if (ph === 'processing') { msg = 'Turning your voice into text…' + (inflight > 1 ? ' (' + inflight + ' parts left)' : ''); bar.hidden = false; bar.classList.add('busy'); }
  else if (loadState === 'ready') msg = homeMsg || 'Tap the button and start talking.';
  else if (loadState === 'loading') { msg = loadMsg || 'Getting ready…'; bar.hidden = false; bar.firstElementChild.style.width = loadPct.toFixed(0) + '%'; }
  else if (loadState === 'missing') { msg = 'The speech file is not saved on this phone yet.'; fix.hidden = false; fix.textContent = 'Download speech (one time)'; }
  else if (loadState === 'safe') { msg = 'Speech is switched off because the app restarted a few times.'; fix.hidden = false; fix.textContent = 'Load speech'; }
  else if (loadState === 'error') { msg = loadMsg || 'Speech could not start.'; fix.hidden = false; fix.textContent = 'Try again'; }
  else msg = 'Getting ready…';
  $('#statusLine').textContent = msg;
  if (!(recording && !paused)) $('#timer').textContent = fmtT(elapsed());
}

// ---------- my settings (saved only on this phone) ----------
const DEFAULT_WORDS = 'Path of Exile = path of exhale, pass of exile\nDota = dota 2, dotah\nNana = nanna';
const untimedOn = () => lsGet('vm.untimed', '0') === '1';
const scName = () => (lsGet('vm.scname', '') || 'Voice Memory Add').trim() || 'Voice Memory Add';
function applyBedtime() { const [h, m] = ($('#bedtime').value || '23:00').split(':').map(Number); setBedtime(h, m); }
$('#bedtime').value = lsGet('vm.bedtime', '23:00'); applyBedtime();
$('#bedtime').onchange = () => { lsSet('vm.bedtime', $('#bedtime').value); applyBedtime(); log('bedtime set to', $('#bedtime').value); if (app.dataset.view === 'review' && $('#say').value.trim() && !manualEdits()) analyse($('#say').value, { force: true }); };
$('#words').value = lsGet('vm.words', DEFAULT_WORDS); wordList = parseWordList($('#words').value);
$('#btnSaveWords').onclick = () => { lsSet('vm.words', $('#words').value); wordList = parseWordList($('#words').value); $('#wordsNote').textContent = 'Saved (' + wordList.length + ' words)'; log('my words saved:', wordList.length); };
$('#untimed').checked = untimedOn();
$('#untimed').onchange = () => { lsSet('vm.untimed', $('#untimed').checked ? '1' : '0'); renderCards(); };
$('#scName').value = scName();
$('#scName').onchange = () => { lsSet('vm.scname', $('#scName').value.trim()); $('#scName').value = scName(); };

// ---------- what was already sent (so a second tap never makes duplicates) ----------
const normT = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function loadSent() { try { const cut = Date.now() - 3 * 86400000; return JSON.parse(lsGet('vm.sent', '[]')).filter((x) => x && x.t > cut); } catch (e) { return []; } }
function wasSent(i, sent) { const al = i.alarmAt ? i.alarmAt.getTime() : 0; return sent.some((x) => x.k === normT(i.title) && (al === 0 ? x.a === 0 : x.a !== 0 && Math.abs(x.a - al) <= 20 * 60000)); }

// ---------- review: the words, editable, and the reminders found in them ----------
let cards = [], chatBits = [], analysedText = '';
const visible = () => cards.filter((c) => !c.removed);
const manualEdits = () => cards.some((c) => c.removed || c.edited || c.added);
const toInput = (d) => isoLocal(d).replace(' ', 'T');
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const fit = (t) => { if (!t.scrollHeight) return; t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
const fitAll = () => { fit($('#say')); for (const c of visible()) c.fit && c.fit(); };

// what state is a reminder in?  title/past/check stop the send, none/sent are skipped (and said so), ok/none-ok go out
function stateOf(c, sent, now) {
  if (c.title.trim().length < 2) return { k: 'title', msg: 'Type what to remember.' };
  if (wasSent(c, sent)) return { k: 'sent', msg: 'Already sent, so it will be skipped.' };
  if (!c.alarmAt && c.isAlarm) return { k: 'alarmtime', msg: 'Pick the time for this alarm.' + ((c.reasons || [])[0] ? ' ' + cap(c.reasons[0]) + '.' : '') };
  if (!c.alarmAt) return untimedOn() ? { k: 'none-ok', msg: 'No time. It goes into your list without an alert.' } : { k: 'none', msg: 'No time yet, so this one will be skipped. Pick a time to get a reminder.' };
  if (c.alarmAt.getTime() <= now) return { k: 'past', msg: 'That time has already passed. Pick a new time.' };
  if ((c.needsConfirm || c.needsTime) && !c.timeSet && !c.confirmed) { const why = (c.reasons || [])[0] || 'I was not sure about it.'; return { k: 'check', msg: (/action word/.test(why) ? 'Check this one. ' : 'Check the time. ') + cap(why) }; }
  if (c.isAlarm) return realAlarm(c, now) ? { k: 'ok', msg: 'Alarm in the Clock app: ' + fmtWhen(c.alarmAt) } : { k: 'ok', msg: 'That is more than a day away, and Clock alarms cannot be set that far ahead. It goes in as a reminder with an alert: ' + fmtWhen(c.alarmAt) };
  const lead = c.when && c.alarmAt && !c.timeSet ? Math.round((c.when.getTime() - c.alarmAt.getTime()) / 60000) : 0;   // say it out loud when the alert comes a little early
  const early = lead > 0 && !(c.reasons || []).some((r) => /^before bed/.test(r)) ? ' (' + lead + ' min before ' + c.when.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, ' ').toLowerCase() + ')' : '';
  return { k: 'ok', msg: 'Alert: ' + fmtWhen(c.alarmAt) + early + ((c.reasons || []).length && !c.timeSet ? ' · ' + c.reasons[0] : '') };
}
const BLOCKS = ['title', 'past', 'check', 'alarmtime'];
function quickTimes() {
  const now = new Date(); const out = [];
  const h1 = new Date(now.getTime() + 3600000); h1.setSeconds(0, 0); out.push(['In 1 hour', h1]);
  const eve = new Date(now); eve.setHours(18, 0, 0, 0); if (eve.getTime() - now.getTime() > 30 * 60000) out.push(['This evening, 6 pm', eve]);
  const tom = new Date(now); tom.setDate(tom.getDate() + 1); tom.setHours(9, 0, 0, 0); out.push(['Tomorrow, 9 am', tom]);
  return out;
}
const blankCard = (title, source) => ({ title: title || '', notifText: title || '', category: 'Tasks', kind: 'task', context: '', source: source || '', when: null, alarmAt: null, precision: 'none', confidence: 'high', reasons: [], needsTime: false, needsConfirm: false, edited: true, added: true, removed: false });

async function analyse(text, o = {}) {
  if (!o.force && manualEdits() && !(await ask('Replace your changes?', 'Updating the reminders from the text will replace the changes you made to them below.', 'Replace them', 'Keep my changes'))) return false;
  analysedText = text;
  const r = text.trim() ? extract(text, new Date()) : { items: [], chat: [] };
  cards = r.items.map((i) => ({ ...i, edited: false, removed: false, confirmed: false })); chatBits = r.chat.slice();
  renderCards(); updateRescan(); saveSessSoon();
  log('found', r.items.length, 'reminder(s),', r.items.filter((i) => i.alarmAt).length, 'with a time');
  return true;
}
function updateRescan() {
  const dirty = $('#say').value.trim() !== analysedText.trim();
  $('#rescan').hidden = !dirty; $('#rescan').textContent = visible().length ? 'Update the reminders from this text' : 'Find reminders in this text';
}
function renderCards() {
  const out = $('#brainOut'); out.innerHTML = ''; const vis = visible();
  if (!vis.length) out.appendChild(el('div', 'empty', analysedText.trim() ? 'No reminders found in this text. Change the words above, or add one yourself.' : 'Nothing here yet. Type or paste text above, or add a reminder yourself.'));
  for (const c of vis) out.appendChild(buildCard(c));
  fitAll(); renderLeft(); refreshAll();
}
function buildCard(c) {
  const d = el('div', 'rcard'); c.el = d;
  const t = el('textarea', 'ed-title'); t.rows = 1; t.value = c.title; t.placeholder = 'What to remember'; t.setAttribute('aria-label', 'What to remember'); t.enterKeyHint = 'done'; d.appendChild(t);
  c.fit = () => fit(t);
  const row = el('div', 'whenrow'); const lab = el('label', '', c.isAlarm ? 'Alarm at' : 'Alert at'); row.appendChild(lab);
  const tm = el('input', 'ed-time'); tm.type = 'datetime-local'; tm.setAttribute('aria-label', 'When to alert you'); if (c.alarmAt) tm.value = toInput(c.alarmAt); row.appendChild(tm);
  if (untimedOn()) { const nb = el('button', 'notime', 'No time'); nb.onclick = () => { tm.value = ''; setTime(null); }; row.appendChild(nb); }
  d.appendChild(row);
  const quick = el('div', 'quick'); c.quickEl = quick;
  for (const [label, dt] of quickTimes()) { const b = el('button', '', label); b.onclick = () => { tm.value = toInput(dt); setTime(dt); }; quick.appendChild(b); }
  d.appendChild(quick);
  const note = el('p', 'hint ok note'); c.noteEl = note; d.appendChild(note);
  const hint = el('p', 'hint'); c.hintEl = hint; d.appendChild(hint);
  const foot = el('div', 'foot'); const okb = el('button', 'okb', 'Looks right'); c.okEl = okb; const del = el('button', 'danger', 'Remove'); foot.appendChild(okb); foot.appendChild(del); d.appendChild(foot);
  const setTime = (v) => { c.edited = true; c.confirmed = true; if (!v) { c.alarmAt = null; c.when = null; c.timeSet = true; } else { c.alarmAt = v; c.when = v; c.timeSet = true; c.needsTime = false; c.needsConfirm = false; c.precision = 'exact'; } refreshAll(); };
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
  t.addEventListener('input', () => { t.value = t.value.replace(/\n/g, ' '); c.fit(); c.title = t.value; c.notifText = t.value.trim(); c.context = ''; c.edited = true; refreshAll(); });
  tm.addEventListener('change', () => { if (!tm.value) { setTime(null); return; } const v = new Date(tm.value); if (!isNaN(v)) setTime(v); });
  okb.onclick = () => { c.confirmed = true; refreshAll(); };
  del.onclick = () => { c.removed = true; d.remove(); log('removed reminder:', c.title); renderCards(); };
  return d;
}
function renderLeft() {
  const box = $('#leftList'); box.innerHTML = ''; const bits = chatBits.filter(Boolean);
  $('#leftOut').hidden = !bits.length; $('#leftCount').textContent = bits.length ? '(' + bits.length + ')' : '';
  bits.forEach((b, i) => {
    const row = el('div', 'bit'); row.appendChild(el('span', '', b));
    if (!/^\(you said|\(dropped\)$/.test(b)) { const a = el('button', '', 'Add as reminder'); a.onclick = () => { chatBits.splice(i, 1); const c = blankCard(cap(b.replace(/[.!?]+$/, '').trim()), b); cards.push(c); renderCards(); c.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); }; row.appendChild(a); }
    box.appendChild(row);
  });
}
function refreshAll() {
  saveSessSoon();
  const sent = loadSent(), now = Date.now(); const vis = visible();
  let ready = 0, block = 0, skipNone = 0, already = 0;
  for (const c of vis) {
    if (!c.hintEl) continue;
    const st = stateOf(c, sent, now); c.state = st.k;
    c.hintEl.textContent = st.msg; c.hintEl.className = 'hint st ' + (st.k === 'none-ok' ? 'ok' : st.k);
    c.okEl.hidden = st.k !== 'check'; c.quickEl.hidden = !!c.alarmAt;
    c.noteEl.textContent = c.context && !c.edited ? 'Will say: ' + c.notifText : ''; c.noteEl.hidden = !c.noteEl.textContent;
    if (BLOCKS.includes(st.k)) block++; else if (st.k === 'sent') already++; else if (st.k === 'none') skipNone++; else ready++;
  }
  $('#cardCount').textContent = vis.length ? '(' + vis.length + ')' : '';
  const send = $('#btnSend'), note = $('#barNote');
  send.disabled = !(ready || block);
  send.textContent = !ready && !block && already ? 'All sent' : 'Send to Shortcuts';
  let msg = '', warn = false;
  if (!vis.length) msg = 'Add a reminder to continue.';
  else if (block) { msg = block === 1 ? '1 reminder needs a quick look first' : block + ' reminders need a quick look first'; warn = true; }
  else { const bits = []; if (ready) bits.push(ready + (ready === 1 ? ' reminder' : ' reminders') + ' ready'); if (skipNone) bits.push(skipNone + ' with no time will be skipped'); if (already) bits.push(already + ' already sent'); msg = bits.join(' · '); warn = !ready; }
  note.textContent = msg; note.classList.toggle('warn', warn);
  const fresh = freshList(sent); $('#previewText').textContent = fresh.length ? buildShortcutPayload(fresh, { untimed: untimedOn(), now: Date.now() }) : '(nothing to send yet)'; $('#previewCount').textContent = fresh.length ? '(' + fresh.length + ')' : '';
  $('#btnICS').disabled = !vis.some((c) => c.alarmAt && c.title.trim());
}
function freshList(sent) { // what would go out right now: ready, not already sent, no twins in the same batch
  const now = Date.now(), seen = new Set(), out = [];
  for (const c of visible()) {
    const st = stateOf(c, sent, now); if (st.k !== 'ok' && st.k !== 'none-ok') continue;
    const key = normT(c.title) + '|' + (c.alarmAt ? Math.round(c.alarmAt.getTime() / 1200000) : 0); if (seen.has(key)) continue; seen.add(key); out.push(c);
  }
  return out;
}
function guide(c) { // take the person to the first reminder that needs a decision
  c.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.el.classList.remove('flash'); void c.el.offsetWidth; c.el.classList.add('flash');
  toast(c.state === 'title' ? 'Type what to remember, or remove it.' : c.state === 'alarmtime' ? 'Pick the time for this alarm, or remove it.' : c.state === 'past' ? 'Pick a new time, or remove it.' : 'Check the time, then tap "Looks right".');
}

// the words box
let sayT = null; // while you type or fix words, the reminders follow along after a short pause (unless you changed a reminder by hand)
$('#say').addEventListener('input', () => {
  fit($('#say')); updateRescan(); saveSessSoon(); clearTimeout(sayT);
  sayT = setTimeout(() => { if ($('#say').value.trim() !== analysedText.trim() && !manualEdits()) analyse($('#say').value, { force: true }); }, 800);
});
$('#say').addEventListener('focusout', () => { if ($('#say').value.trim() !== analysedText.trim() && !manualEdits()) analyse($('#say').value, { force: true }); });
$('#rescan').onclick = () => analyse($('#say').value);
$('#btnAddCard').onclick = () => { const c = blankCard(''); cards.push(c); renderCards(); c.el.scrollIntoView({ block: 'center', behavior: 'smooth' }); c.el.querySelector('.ed-title').focus(); };
function openReview(txt) {
  $('#say').value = txt; elapsedBase = 0; $('#timer').textContent = '0:00';
  analyse(txt, { force: true }); setView('review');
}
const hasWork = () => $('#say').value.trim() || visible().length;
function resetAll() {
  transcript.length = 0; cards = []; chatBits = []; analysedText = ''; $('#say').value = ''; elapsedBase = 0; homeMsg = ''; failed = 0;
  lsSet('vm.sess', ''); hideMicError(); renderLive(); renderCards(); updateRescan(); setPhase('home');
}
$('#btnAgain').onclick = async () => {
  if (hasWork() && !(await ask('Record again?', 'This clears the words and reminders on this screen.', 'Clear and record again', 'Keep working'))) return;
  resetAll(); setView('capture');
};
$('#btnType').onclick = () => { if (app.dataset.phase !== 'home') return; resetAll(); setView('review'); $('#say').focus(); };

// ---------- views ----------
function setView(v) {
  app.dataset.view = v; document.body.classList.remove('editing'); $('#toast').hidden = true;
  if (v === 'review') fitAll();
  renderLive(); window.scrollTo(0, 0);
  const h = v === 'review' ? $('#rvTitle') : null; if (h) h.focus({ preventScroll: true });
  saveSessSoon();
}
document.addEventListener('focusin', (e) => { if (e.target.closest && e.target.closest('#vReview') && e.target.matches('textarea,input')) { document.body.classList.add('editing'); $('#btnDoneSay').hidden = e.target.id !== 'say'; } });
$('#btnDoneSay').onclick = () => { const a = document.activeElement; if (a && a.blur) a.blur(); };
// iPhone keeps the keyboard open when you tap empty space; here a tap (or the start of a scroll) outside any field closes it, so the Send bar always comes back
document.addEventListener('pointerdown', (e) => { const a = document.activeElement; if (a && a.matches && a.matches('textarea,input') && !e.target.closest('textarea,input,button,label,select,summary,a')) a.blur(); });
document.addEventListener('focusout', () => setTimeout(() => { const a = document.activeElement; if (!(a && a.matches && a.matches('textarea,input') && a.closest('#vReview'))) { document.body.classList.remove('editing'); $('#btnDoneSay').hidden = true; } }, 80));

// ---------- your work survives a restart (text only, kept on this phone, removed once you confirm) ----------
const CARD_KEYS = ['title', 'notifText', 'category', 'kind', 'context', 'source', 'precision', 'confidence', 'reasons', 'needsTime', 'needsConfirm', 'edited', 'added', 'timeSet', 'confirmed', 'isAlarm'];
let sessT = null; const saveSessSoon = () => { clearTimeout(sessT); sessT = setTimeout(saveSess, 300); };
function saveSess() {
  try {
    clearTimeout(sessT);
    const v = app.dataset.view, ph = app.dataset.phase, midRec = v === 'capture' && ph !== 'home';
    if (v === 'capture' && !midRec) { lsSet('vm.sess', ''); return; }
    if (midRec && !transcript.length) return;
    if (v === 'review' && !$('#say').value.trim() && !visible().length) { lsSet('vm.sess', ''); return; }
    const o = { t: Date.now(), v, pieces: transcript.slice(), say: $('#say').value, analysed: analysedText, chat: chatBits,
      cards: visible().map((c) => { const x = {}; for (const k of CARD_KEYS) x[k] = c[k]; x.when = c.when ? c.when.getTime() : null; x.alarmAt = c.alarmAt ? c.alarmAt.getTime() : null; return x; }) };
    lsSet('vm.sess', JSON.stringify(o));
  } catch (e) {}
}
function restoreSess() {
  let o = null; try { o = JSON.parse(lsGet('vm.sess', 'null')); } catch (e) {}
  if (!o || Date.now() - o.t > 6 * 3600000) return false;
  const mins = Math.max(1, Math.round((Date.now() - o.t) / 60000)), ago = mins < 90 ? mins + ' min' : Math.round(mins / 60) + ' h';
  if (o.v === 'capture') { // the app was closed in the middle of a recording
    if (!(o.pieces || []).length) return false;
    transcript.push(...o.pieces); openReview(joinPieces(o.pieces));
    notice('The app closed while you were recording. This is the part I had already turned into text.', 'warn'); return true;
  }
  if (o.v !== 'review') return false;   // an older version could leave a 'sent' screen behind: there is none any more, so start clean
  $('#say').value = o.say || ''; analysedText = o.analysed || ''; chatBits = o.chat || [];
  cards = (o.cards || []).map((x) => ({ ...x, when: x.when ? new Date(x.when) : null, alarmAt: x.alarmAt ? new Date(x.alarmAt) : null, removed: false }));
  if (!$('#say').value.trim() && !cards.length) return false;
  renderCards(); updateRescan();
  { setView('review'); notice('Your unsent work from ' + ago + ' ago is back.', 'good', { id: 'restored', actions: [{ label: 'Keep it' }, { label: 'Clear it', fn: () => { resetAll(); setView('capture'); } }] }); }
  log('restored the last session:', cards.length, 'reminder(s), screen:', o.v);
  return true;
}

// ---------- send to Shortcuts (no question afterwards: Reminders opening is the proof) ----------
let sendLock = false;
function launchShortcut(items, opts) { // iOS gives a web page no answer from Shortcuts, so this only hands the text over
  const url = buildShortcutURL(items, scName(), opts || {});
  log('opening the shortcut "' + scName() + '" with', items.length, 'item(s)');
  const a = el('a'); a.href = url; a.style.cssText = 'position:fixed;left:-9999px;top:0;width:1px;height:1px'; document.body.appendChild(a); a.click(); setTimeout(() => a.remove(), 1500);
}
function onSend() {
  if (sendLock) return;
  const sent = loadSent(), now = Date.now();
  const bad = visible().find((c) => BLOCKS.includes(stateOf(c, sent, now).k)); if (bad) { bad.state = stateOf(bad, sent, now).k; guide(bad); return; }
  const fresh = freshList(sent); if (!fresh.length) { toast('Everything here was already sent.'); return; }
  sendLock = true; setTimeout(() => { sendLock = false; }, 6000); $('#btnSend').disabled = true;
  const stamp = Date.now();
  for (const c of fresh) sent.push({ k: normT(c.title), a: c.alarmAt ? c.alarmAt.getTime() : 0, t: stamp });
  lsSet('vm.sent', JSON.stringify(sent));
  const items = fresh.map((c) => ({ title: c.title.trim(), notifText: (c.notifText || c.title).trim(), alarmAt: c.alarmAt, isAlarm: !!c.isAlarm }));
  lsSet('vm.last', JSON.stringify({ t: stamp, items: items.map((i) => ({ title: i.title, notifText: i.notifText, at: i.alarmAt ? i.alarmAt.getTime() : null, isAlarm: !!i.isAlarm })) }));
  resetAll(); setView('capture');      // straight back to a clean screen that is ready to record: Reminders opening is the proof it worked
  launchShortcut(items, { untimed: untimedOn(), now: stamp });
}
// the only safety net: Settings can send the last batch once more (for when something went wrong, never asked by default)
const lastBatch = () => { try { return JSON.parse(lsGet('vm.last', 'null')); } catch (e) { return null; } };
function showLast() {
  const b = lastBatch(), box = $('#lastSend'), btn = $('#btnResend');
  if (!b || !b.items || !b.items.length) { box.textContent = 'Nothing sent yet.'; btn.disabled = true; return; }
  const n = b.items.length, at = new Date(b.t).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, ' ').toLowerCase();
  box.textContent = 'Last send, ' + at + ': ' + b.items.map((i) => i.title).join('; '); btn.disabled = false; btn.textContent = n === 1 ? 'Send it again' : 'Send these ' + n + ' again';
}
$('#btnResend').onclick = async () => {
  const b = lastBatch(); if (!b || !b.items || !b.items.length) return; const n = b.items.length;
  if (!(await ask(n === 1 ? 'Send it again?' : 'Send these ' + n + ' again?', 'Only do this if they did not reach Reminders or Clock. If they are already there you will get doubles.', 'Send again', 'Cancel'))) return;
  const items = b.items.map((i) => ({ title: i.title, notifText: i.notifText || i.title, alarmAt: i.at ? new Date(i.at) : null, isAlarm: !!i.isAlarm }));
  closeSettings(); resetAll(); setView('capture'); launchShortcut(items, { untimed: untimedOn(), now: Date.now() });
};
$('#btnOpenRem').onclick = () => { log('trying to open Reminders directly'); location.href = 'x-apple-reminderkit://'; };
$('#btnSend').onclick = onSend;
// ---------- settings sheet ----------
function openSettings(which) {
  $('#settings').hidden = false; document.body.style.overflow = 'hidden'; renderHosts(); showLast(); showBaseOff(); $('#ver').textContent = APP_VERSION + ' build ' + BUILD + (STUB ? ' (test mode)' : '');
  $('#settings').scrollTop = 0;
  if (which) { const d = $('#' + which); if (d) { d.open = true; d.scrollIntoView({ block: 'start' }); } }
}
function closeSettings() { $('#settings').hidden = true; document.body.style.overflow = ''; }
$('#btnSettings').onclick = () => openSettings();
$('#btnCloseSettings').onclick = closeSettings;
$('#btnClearText').onclick = async () => { if (await ask('Delete the saved text?', 'This removes the words and reminders on the screen and the saved copy on this phone. Reminders already in Apple Reminders are not touched.', 'Delete', 'Cancel')) { resetAll(); setView('capture'); closeSettings(); toast('Deleted.'); } };
$('#btnCopyLog').onclick = async () => { try { await navigator.clipboard.writeText(logEl.textContent); toast('Log copied'); } catch (e) { toast('Could not copy'); } };
$('#btnICS').onclick = () => {
  const blob = new Blob([buildICS(visible().filter((c) => c.alarmAt && c.title.trim()))], { type: 'text/calendar' }); const url = URL.createObjectURL(blob);
  const a = el('a', '', 'Open calendar file'); a.href = url; a.click();
};

// ---------- testing the shortcut ----------
function runTest() {
  const d = new Date(Date.now() + 2 * 60000); d.setSeconds(0, 0);
  const items = [{ title: 'Voice Memory test', notifText: 'Voice Memory test', alarmAt: d }];
  if (untimedOn()) items.push({ title: 'Voice Memory test (no time)', notifText: 'Voice Memory test (no time)', alarmAt: null });
  lsSet('vm.test', JSON.stringify({ t: Date.now() })); log('shortcut test started');
  launchShortcut(items, { untimed: untimedOn() });
}
let askingTest = false;
async function checkTest() { // after the shortcut ran, the person comes back and tells us what they saw
  let o = null; try { o = JSON.parse(lsGet('vm.test', 'null')); } catch (e) {}
  if (!o || askingTest) return; if (Date.now() - o.t > 20 * 60000) { lsSet('vm.test', ''); return; }
  if (Date.now() - o.t < 1500) return;
  askingTest = true;
  const a = await choose('Did the test work?', 'Look in Reminders: is there a reminder called "Voice Memory test" for about 2 minutes from when you tapped?', ['Yes, and Reminders opened by itself', 'Yes, but Reminders did not open', 'No, nothing appeared']);
  askingTest = false; lsSet('vm.test', '');
  if (a === 0 || a === 1) { lsSet('vm.scok', '1'); renderSetup(); }
  if (a === 0) toast('Connected. You are all set.');
  else if (a === 1) { toast('Reminders work. Add change 1 to open Reminders automatically.'); openSettings('accShortcut'); }
  else { toast('Check the shortcut name and steps below.'); openSettings('accShortcut'); }
}
$('#btnTest').onclick = () => { closeSettings(); runTest(); };

// ---------- first-time setup (only for a brand-new install) ----------
const stepDone = (sel, done) => $(sel).classList.toggle('done', done), tickMark = (sel, done) => { $(sel + ' .dot').textContent = done ? '✓' : ''; };
function renderSetup() {
  if ($('#setup').hidden) return;
  const model = modelReady, mic = lsGet('vm.mic', '') === '1', sc = lsGet('vm.scok', '') === '1';
  for (const [sel, d] of [['#stModel', model], ['#stMic', mic], ['#stSc', sc]]) { stepDone(sel, d); tickMark(sel, d); }
  $('#stModelText').textContent = model ? 'Done. Speech works offline now.' : loadState === 'loading' ? loadMsg : 'Downloads a speech file once (about 40 MB). Needs internet this one time. Nothing you say is ever sent.';
  $('#btnSetupModel').hidden = model; $('#btnSetupModel').disabled = loadState === 'loading';
  $('#btnSetupMic').hidden = mic; $('#stMic .txt p').textContent = mic ? 'Allowed.' : 'Allow it when the phone asks.';
  $('#stSc .row2').hidden = sc; $('#btnSetupHow').hidden = sc; $('#stSc .txt p').textContent = sc ? 'Connected.' : 'Voice Memory hands your reminders to an Apple Shortcut. Test it, or tell me it is already set up.';
  $('#btnSetupFinish').disabled = !(model && mic && sc);
}
function finishSetup() { lsSet('vm.setup', '1'); $('#setup').hidden = true; document.body.style.overflow = ''; log('setup closed'); }
$('#btnSetupModel').onclick = downloadModel;
$('#btnSetupMic').onclick = async () => { try { const s = await getMic(); s.getTracks().forEach((t) => t.stop()); lsSet('vm.mic', '1'); renderSetup(); } catch (e) { await ask('The microphone is off', 'Open iPhone Settings, Privacy & Security, Microphone, and switch on Voice Memory (or Safari). Then come back and tap the button again.', 'OK', null); } };
$('#btnSetupSc').onclick = runTest;
$('#btnSetupScDone').onclick = () => { lsSet('vm.scok', '1'); renderSetup(); };
$('#btnSetupHow').onclick = () => openSettings('accShortcut');
$('#btnSetupFinish').onclick = finishSetup; $('#btnSetupSkip').onclick = finishSetup;

// ---------- app switching ----------
document.addEventListener('visibilitychange', () => {
  log('page is now', document.visibilityState, recording ? '(recording)' : '');
  if (document.hidden) { if (recording && !paused) pauseRec('You left the app, so I paused the recording. Tap play to carry on.'); saveSess(); }
  else { if (recording && !paused) getWake(); checkTest(); }
});

// ---------- go ----------
function boot() {
  if (!restoreSess()) { renderCards(); updateRescan(); setView('capture'); }
  if (!lsGet('vm.setup', '')) { if (hadBefore) lsSet('vm.setup', '1'); else { $('#setup').hidden = false; document.body.style.overflow = 'hidden'; } }
  if (autoLoad) loadModel(false); else setLoad('safe', 'Speech is switched off after restarts.');
  renderCapture(); renderSetup(); checkTest();
}
boot();
window.__vm = { extract, analyse, get ready() { return modelReady; }, get transcript() { return transcript; }, get inflight() { return inflight; }, get items() { return visible(); }, get view() { return app.dataset.view; }, get phase() { return app.dataset.phase; }, get last() { return lastBatch(); }, endTrack() { const t = stream && stream.getAudioTracks()[0]; if (t && t.onended) t.onended(); } };
