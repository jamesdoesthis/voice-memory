// Voice Memory · Step 0 test page.
// Everything runs on this phone. The only possible outside request is the one-time model download (you tap for it).
import * as R from './rules.js';   // read as a bundle so that an old rules.js shows a clear message instead of a blank page
const { extract, buildShortcutURL, buildICS, fmtWhen, isoLocal, setBedtime, fixWords, parseWordList } = R;
const joinPieces = R.joinPieces || ((p) => p.join(' '));
const APP_VERSION = 11;

const $ = (s) => document.querySelector(s);
const qs = new URLSearchParams(location.search);
const STUB = qs.get('stub') === '1'; // test mode used while developing: no real speech model

const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
function banner(text, cls) { // a clear message at the top of the page
  try {
    const d = document.createElement('div'); d.className = 'status ' + (cls || 'bad'); d.setAttribute('role', 'alert');
    d.style.cssText = 'margin:10px 0;padding:12px 14px;border:1px solid currentColor;border-radius:12px;font-size:15px;line-height:1.45';
    d.textContent = text; const a = $('#chips'); if (a && a.parentNode) a.parentNode.insertBefore(d, a.nextSibling); else document.body.prepend(d); return d;
  } catch (e) {}
}
// all three files must be from the same download
{
  const metaV = document.querySelector('meta[name="vm-version"]'); const stale = [];
  if (!metaV || metaV.content !== String(APP_VERSION)) stale.push('index.html');
  if (R.RULES_VERSION !== APP_VERSION) stale.push('rules.js');
  if (stale.length) banner('These files on the phone are out of date: ' + stale.join(' and ') + '. In GitHub, upload all 3 files (app.js, rules.js, index.html) from the newest download, wait a minute, then fully close and reopen the app.');
}

// ---------- log (the last 70 lines are also kept on the phone, so they survive a restart) ----------
const logEl = $('#log');
const t00 = performance.now();
const prevLog = lsGet('vm.log', ''); const ring = [];
const clock = () => new Date().toLocaleTimeString('en-AU', { hour12: false });
function log(...a) {
  const line = '[' + ((performance.now() - t00) / 1000).toFixed(1).padStart(6) + 's] ' + a.join(' ');
  logEl.textContent += line + '\n'; logEl.scrollTop = logEl.scrollHeight; console.log(line);
  ring.push(clock() + ' ' + line); if (ring.length > 70) ring.shift(); lsSet('vm.log', ring.join('\n'));
}
if (prevLog.trim()) { // what happened right before the app last closed
  try { const dt = document.createElement('details'); dt.id = 'prevLogBox'; dt.innerHTML = '<summary>Log from before the app last closed or restarted (send me a screenshot if it keeps restarting)</summary><pre style="white-space:pre-wrap;font-size:11px;max-height:260px;overflow:auto"></pre>'; dt.lastChild.textContent = prevLog; const host = logEl.closest('details'); host.parentNode.insertBefore(dt, host); } catch (e) {}
}
window.addEventListener('pagehide', () => log('PAGE HIDDEN OR CLOSING (pagehide)'));
window.addEventListener('pageshow', (e) => log('page shown', e.persisted ? '(restored from the phone\'s page cache)' : ''));
window.addEventListener('error', (e) => log('PAGE ERROR:', e.message));
window.addEventListener('unhandledrejection', (e) => log('PROMISE ERROR:', (e.reason && e.reason.message) || e.reason));

// ---------- status chips ----------
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
function chip(text, cls = '') { const c = document.createElement('span'); c.className = 'chip ' + cls; c.textContent = text; $('#chips').appendChild(c); return c; }
chip(standalone ? 'Home Screen app' : 'Safari tab', standalone ? 'good' : 'warn');
const chipNet = chip('', '');
function netChip() { chipNet.textContent = navigator.onLine ? 'Online' : 'Offline (Airplane Mode?)'; chipNet.className = 'chip ' + (navigator.onLine ? '' : 'good'); }
netChip(); addEventListener('online', netChip); addEventListener('offline', netChip);
chip('wake lock: ' + ('wakeLock' in navigator ? 'yes' : 'no'), 'wakeLock' in navigator ? 'good' : 'warn');
chip('worklet: ' + (window.AudioWorklet ? 'yes' : 'no'), window.AudioWorklet ? 'good' : 'warn');
chip('update 12', 'good'); // if this chip is missing at the top of the page, the phone is still running an older app.js
if (STUB) chip('TEST MODE', 'warn');

log('UA:', navigator.userAgent);
log('standalone:', standalone, '| isolated:', self.crossOriginIsolated, '| cores:', navigator.hardwareConcurrency, '| memory(GB, rough):', navigator.deviceMemory ?? 'n/a');
if (navigator.storage && navigator.storage.estimate) navigator.storage.estimate().then((e) => log('storage: used', Math.round(e.usage / 1e6) + ' MB of about', Math.round(e.quota / 1e6) + ' MB'));
if (window.caches) caches.keys().then(async (ks) => { for (const k of ks) { const c = await caches.open(k); const e = await c.keys(); log('saved on this phone:', k, '=', e.length, 'files', e.length < 20 ? '' : '(many)'); } }).catch(() => {});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().then((p) => log('persistent storage granted:', p)).catch(() => {});

// ---------- offline copy of the app ----------
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
  navigator.serviceWorker.register('./sw.js').then(() => log('offline copy: registered')).catch((e) => log('offline copy failed:', e.message));
}

// ---------- hosts contacted ----------
const hosts = new Map();
function noteHost(h, what) { if (!h) return; const k = h; hosts.set(k, (hosts.get(k) || 0) + 1); renderHosts(); if (h !== location.host) log('NETWORK →', h, what || ''); }
function renderHosts() {
  const ul = $('#hosts'); ul.innerHTML = '';
  for (const [h, n] of hosts) {
    const li = document.createElement('li'); const mine = h === location.host;
    li.innerHTML = '<b></b> <span class="' + (mine ? 'good' : 'warn') + '"></span>';
    li.firstChild.textContent = h; li.lastChild.textContent = mine ? '(this app\'s own site)' : '(outside: only the model download should appear here)'; ul.appendChild(li);
  }
  if (!hosts.size) ul.innerHTML = '<li class="good">None so far</li>';
}
const _fetch = window.fetch.bind(window);
window.fetch = (input, init) => { try { noteHost(new URL(typeof input === 'string' ? input : input.url, location.href).host, 'fetch'); } catch (e) {} return _fetch(input, init); };
setInterval(() => { for (const e of performance.getEntriesByType('resource')) { try { const h = new URL(e.name).host; if (!e._seen) { e._seen = 1; noteHost(h); } } catch (x) {} } }, 2500);
renderHosts();

// ---------- speech worker ----------
let modelReady = false;
const worker = new Worker('./asr-worker.js', { type: 'module' });
const files = new Map();
let pendingLoad = null;
worker.onmessage = (e) => {
  const m = e.data;
  if (m.type === 'host') noteHost(m.host, m.path);
  else if (m.type === 'progress') onProgress(m.data);
  else if (m.type === 'ready') {
    modelReady = true; working(''); $('#bar').style.width = '100%';
    setStatus('Ready ✓ (loaded in ' + (m.loadMs / 1000).toFixed(1) + ' s)' + (m.stub ? ' [test mode]' : ''), 'good');
    $('#recBtn').disabled = false; log('model ready in', (m.loadMs / 1000).toFixed(1), 's'); setLoadButtons(false);
    $('#btnLoad').textContent = 'Reload model'; $('#btnLoad').classList.remove('primary');
  } else if (m.type === 'result') onResult(m);
  else if (m.type === 'error') {
    log('WORKER ERROR (' + m.where + '):', m.message);
    if (m.where === 'load') {
      working('');
      const notSaved = /not found locally|allowRemoteModels|local_files_only|Failed to fetch|404/i.test(m.message);
      setStatus(notSaved ? 'The speech model is not saved on this phone yet. Tap "Download once…" (needs internet).' : 'Could not load the model: ' + m.message, 'bad');
      setLoadButtons(false); $('#btnLoad').textContent = 'Try loading again'; $('#btnLoad').classList.add('primary');
    } else if (m.where === 'transcribe') { segError(m.id, m.message); }
  }
};
worker.onerror = (e) => { working(''); log('WORKER CRASH:', e.message || e); setStatus('The speech worker crashed. Try the Tiny model, then send me a screenshot of the log.', 'bad'); setLoadButtons(false); };

function setStatus(t, cls) { const s = $('#modelStatus'); s.textContent = t; s.className = 'status ' + (cls || ''); }
function setLoadButtons(busy) { $('#btnLoad').disabled = busy; $('#btnDownload').disabled = busy; $('#modelSel').disabled = busy; }
function onProgress(d) {
  if (d.file && d.total) { files.set(d.file, { loaded: d.loaded || 0, total: d.total }); }
  let L = 0, T = 0; for (const v of files.values()) { L += v.loaded; T += v.total; }
  if (T) { $('#bar').style.width = Math.min(99, (L / T) * 100).toFixed(0) + '%'; setStatus('Working… ' + (L / 1e6).toFixed(1) + ' of ' + (T / 1e6).toFixed(1) + ' MB'); }
  else setStatus('Working…');
}
function loadModel(remote) {
  working('load'); modelReady = false; files.clear(); $('#bar').style.width = '3%'; setLoadButtons(true); $('#recBtn').disabled = true;
  setStatus(remote ? 'Downloading once from huggingface.co…' : 'Loading from this phone…');
  log('load model', $('#modelSel').value, 'remote allowed:', remote);
  worker.postMessage({ type: 'load', model: $('#modelSel').value, remote, stub: STUB });
}
$('#btnLoad').onclick = () => loadModel(false);
$('#btnDownload').onclick = () => {
  if (confirm('Download the speech model once from huggingface.co?\n\nIt is a public file (about 40–80 MB). Nothing you say or write is sent. After this the app works offline.')) loadModel(true);
};
// ---- crash guard: if the phone shuts the app down (usually because it ran out of memory), the next start must not walk into the same wall ----
const TINY = 'Xenova/whisper-tiny.en';
const BOOTS = (() => { const now = Date.now(); let a = []; try { a = JSON.parse(lsGet('vm.boots', '[]')).filter((t) => now - t < 180000); } catch (e) {} a.push(now); lsSet('vm.boots', JSON.stringify(a)); return a.length; })();
const died = (() => { try { return JSON.parse(lsGet('vm.working', 'null')); } catch (e) { return null; } })();
function working(what) { lsSet('vm.working', what ? JSON.stringify({ what, model: $('#modelSel').value, t: Date.now() }) : ''); }
// the saved model loads by itself when the app opens (it only ever reads from this phone; "Download once" is still your tap)
try { const sv = localStorage.getItem('vm.model'); if (sv && [...$('#modelSel').options].some((o) => o.value === sv)) $('#modelSel').value = sv; } catch (e) {}
$('#modelSel').onchange = () => { try { localStorage.setItem('vm.model', $('#modelSel').value); } catch (e) {} loadModel(false); };
let autoLoad = true;
if (died) log('THE LAST SESSION ENDED WITHOUT FINISHING, while:', died.what, '| model:', died.model, '| starts in 3 min:', BOOTS);
if (died && died.model && died.model !== TINY && (died.what === 'load' || BOOTS >= 2)) {
  $('#modelSel').value = TINY; lsSet('vm.model', TINY);
  banner('The phone shut the app down while it was using the bigger "Base" speech model. I switched back to the smaller Tiny model so the app stays up. You can try Base again later from the list in step 1.', 'warn');
}
if (BOOTS >= 3 && died) { // opened 3 times in 3 minutes AND the last start died in the middle of loading or working: that is a crash loop (reopening 3 times in a row after an update is normal)
  autoLoad = false;
  banner('The app restarted ' + BOOTS + ' times in a few minutes, so it started in safe mode. The speech model is not loaded. You can still use your saved text and cards. When you want to record, tap "Load saved model" in step 1. If it restarts again, open the log at the bottom and send me a screenshot.', 'warn');
}
if (autoLoad) loadModel(false); else setStatus('Safe mode: tap "Load saved model" when you want to record.', 'warn');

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

// ---------- recording ----------
let ctx, stream, node, sink, resampler, segmenter, wake = null;
let recording = false, tStart = 0, captured = 0, segId = 0, inflight = 0, doneCount = 0, audioSecsDone = 0, computeMsDone = 0;
let wordList = [];
const transcript = []; const segEls = new Map(); const segAudioSecs = new Map(); const segSpeech = new Map();

function fmtT(s) { s = Math.floor(s); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
let tick = null, lastLvl = 0;
function levelLog(force) {
  if (!segmenter || !recording && !force) return;
  if (!force && performance.now() - lastLvl < 10000) return; lastLvl = performance.now();
  log('levels (x1000): loudest in last 10 s', Math.round(segmenter.winPeak * 1000), '| room quiet level', Math.round(segmenter.floor * 1000), '| speech trigger', Math.round(segmenter.thr * 1000), '| speech frames', segmenter.winSpeech);
  segmenter.winPeak = 0; segmenter.winSpeech = 0;
}
function refreshStats() {
  const el = recording ? (performance.now() - tStart) / 1000 : 0;
  if (recording) $('#timer').textContent = fmtT(el);
  if (ctx && el > 0) { const got = captured / ctx.sampleRate; $('#sAudio').textContent = got.toFixed(0) + ' s / ' + el.toFixed(0) + ' s'; }
  $('#sSpeed').textContent = audioSecsDone > 0 ? (computeMsDone / 1000 / audioSecsDone).toFixed(2) + '×' : '–';
  $('#sQueue').textContent = inflight; $('#sDone').textContent = doneCount;
  const sg = segmenter, lv = sg && recording ? sg.level : 0;
  $('#meter').style.width = (lv > 0 ? Math.max(0, Math.min(100, (20 * Math.log10(lv) + 60) * 2)) : 0) + '%'; // log scale: even a quiet voice moves it
  $('#meter').className = sg && sg.hot ? 'hot' : '';
  if (sg) {
    $('#sHeard').textContent = (sg.speechTotal * 0.02).toFixed(0) + ' s';
    $('#sLevels').textContent = Math.round(sg.peak * 1000) + ' · ' + Math.round(sg.floor * 1000) + ' · ' + Math.round(sg.thr * 1000);
  }
}

async function startRec() {
  if (!modelReady) return;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
  } catch (e) { log('Microphone refused:', e.name, e.message); alert('The microphone was blocked. In Settings → Apps → Safari (or the Home Screen app) allow the microphone, then try again.'); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  ctx.onstatechange = () => log('audio engine state →', ctx && ctx.state);
  try { await ctx.resume(); await ctx.audioWorklet.addModule('./recorder-worklet.js'); }
  catch (e) { log('audio setup failed:', e.message); alert('Audio setup failed: ' + e.message); stopTracks(); return; }
  log('mic sample rate:', ctx.sampleRate);
  const src = ctx.createMediaStreamSource(stream);
  node = new AudioWorkletNode(ctx, 'rec-proc'); sink = ctx.createGain(); sink.gain.value = 0;
  src.connect(node); node.connect(sink); sink.connect(ctx.destination);
  resampler = new Resampler(ctx.sampleRate, 16000);
  segmenter = new Segmenter(submit);
  captured = 0; tStart = performance.now(); recording = true; working('work');
  node.port.onmessage = (e) => { captured += e.data.length; segmenter.push(resampler.push(e.data)); };
  const tr = stream.getAudioTracks()[0];
  tr.onended = () => log('MIC TRACK ENDED at', ((performance.now() - tStart) / 1000).toFixed(0), 's'); tr.onmute = () => log('mic muted by iOS'); tr.onunmute = () => log('mic unmuted');
  if ($('#wakeToggle').checked) await getWake();
  $('#recBtn').classList.add('on'); $('#recBtn').textContent = 'Stop'; $('#segs').innerHTML = ''; $('#btnCopyT').disabled = true; $('#btnToBrain').disabled = true;
  transcript.length = 0; segSpeech.clear(); doneCount = 0; audioSecsDone = 0; computeMsDone = 0; segEls.clear(); renderSaid();
  tick = setInterval(() => { refreshStats(); levelLog(); }, 250); lastLvl = performance.now(); log('recording started');
}
function stopTracks() { try { stream && stream.getTracks().forEach((t) => t.stop()); } catch (e) {} stream = null; }
async function stopRec() {
  if (!recording) return; recording = false;
  segmenter.push(new Float32Array(0)); segmenter.flush(); levelLog(true);
  try { node.port.onmessage = null; node.disconnect(); } catch (e) {}
  stopTracks(); try { await ctx.close(); } catch (e) {} releaseWake();
  clearInterval(tick); refreshStats(); $('#recBtn').classList.remove('on'); $('#recBtn').textContent = 'Record';
  const secs = (performance.now() - tStart) / 1000; log('recording stopped after', secs.toFixed(0), 's; mic delivered', (captured / ctx.sampleRate).toFixed(0), 's of audio');
  renderSaid(); if (inflight === 0) finishUp();
}
async function getWake() { try { if ('wakeLock' in navigator) { wake = await navigator.wakeLock.request('screen'); log('screen-awake lock on'); wake.addEventListener('release', () => log('screen-awake lock released')); } } catch (e) { log('screen-awake lock refused:', e.name); } }
function releaseWake() { try { wake && wake.release(); } catch (e) {} wake = null; }
document.addEventListener('visibilitychange', () => {
  log('page is now', document.visibilityState, recording ? '(recording)' : '');
  if (document.visibilityState === 'visible' && recording && $('#wakeToggle').checked && !wake) getWake();
});
$('#recBtn').onclick = () => (recording ? stopRec() : startRec());

// ---------- transcription queue ----------
function submit(audio, speechSecs) {
  const id = ++segId; inflight++;
  const el = document.createElement('div'); el.className = 'seg pending'; el.innerHTML = '<span>Listening…</span><small></small>';
  el.querySelector('small').textContent = speechSecs.toFixed(1) + ' s of speech'; $('#segs').appendChild(el); segEls.set(id, el); segAudioSecs.set(id, audio.length / 16000); segSpeech.set(id, speechSecs);
  const secsSent = audio.length / 16000;
  renderSaid(); worker.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]); log('piece', id, 'sent:', secsSent.toFixed(1), 's of audio');
}
function renderSaid() { // one running paragraph, however the recorder cut the audio
  const el = $('#said'); if (!el) return;
  const txt = joinPieces(transcript); el.textContent = '';
  if (txt) el.appendChild(document.createTextNode(txt));
  if (inflight > 0) { const l = document.createElement('span'); l.className = 'live'; l.textContent = (txt ? ' ' : '') + '…'; el.appendChild(l); }
  el.classList.toggle('empty', !txt && inflight === 0);
  if (!txt && inflight === 0) el.textContent = recording ? 'Listening… your words will appear here as you pause.' : 'Your words will show up here as one running paragraph.';
}
const NOISE = /^\s*[\[(].*[\])]\s*$/;
const JUNK = /^\W*(?:thank you(?: so much| very much)?|thanks(?: for watching)?|you|bye(?:-bye)?|so|oh|uh|um|hmm+|mm+|yeah|yes|okay|ok)\W*$/i; // what Whisper makes up from a cough or a clunk
function onResult(m) {
  inflight--; const secs = segAudioSecs.get(m.id) || 0; doneCount++; audioSecsDone += secs; computeMsDone += m.ms;
  let text = (m.text || '').replace(/\[[^\]]*\]|\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  if (NOISE.test(m.text || '') || !text) text = '';
  if (text) { const fw = fixWords(text, wordList); if (fw.text !== text) { log('my words:', fw.changes.join('; ')); text = fw.text; } }
  if (text && (segSpeech.get(m.id) || 0) < 2 && JUNK.test(text)) { log('piece', m.id, 'dropped (a short sound that was not speech):', JSON.stringify(text)); text = ''; }
  const el = segEls.get(m.id);
  if (el) { el.classList.remove('pending'); el.firstChild.textContent = text || '(no speech recognised)'; el.querySelector('small').textContent = secs.toFixed(1) + ' s of audio took ' + (m.ms / 1000).toFixed(1) + ' s to transcribe'; }
  if (text) { transcript.push(text); saveSessSoon(); }
  log('piece', m.id, 'done:', (m.ms / 1000).toFixed(1), 's for', secs.toFixed(1), 's audio →', JSON.stringify(text.slice(0, 80)));
  renderSaid(); refreshStats(); if (!recording && inflight === 0) finishUp();
}
function segError(id, msg) { inflight = Math.max(0, inflight - 1); const el = segEls.get(id); if (el) { el.classList.remove('pending'); el.firstChild.textContent = 'This piece failed: ' + msg; } renderSaid(); refreshStats(); if (!recording && inflight === 0) finishUp(); }
function finishUp() { working(''); saveSessSoon(); $('#btnCopyT').disabled = !transcript.length; $('#btnToBrain').disabled = !transcript.length; log('ALL DONE. Overall speed', audioSecsDone ? (computeMsDone / 1000 / audioSecsDone).toFixed(2) + '× real time' : 'n/a'); }
$('#btnCopyT').onclick = async () => { try { await navigator.clipboard.writeText(joinPieces(transcript)); log('transcript copied'); } catch (e) { log('copy failed', e.message); } };
$('#btnToBrain').onclick = () => { $('#brainText').value = joinPieces(transcript); $('#cBrain').scrollIntoView({ behavior: 'smooth' }); runBrain(); };

// ---------- my settings (saved only on this phone) ----------
const DEFAULT_WORDS = 'Path of Exile = path of exhale, pass of exile\nDota = dota 2, dotah\nNana = nanna';
function applyBedtime() { const [h, m] = ($('#bedtime').value || '23:00').split(':').map(Number); setBedtime(h, m); }
$('#bedtime').value = lsGet('vm.bedtime', '23:00'); applyBedtime();
$('#bedtime').onchange = () => { lsSet('vm.bedtime', $('#bedtime').value); applyBedtime(); log('bedtime set to', $('#bedtime').value); if ($('#brainText').value.trim() && !cards.some((c) => c.edited || c.added)) runBrain(true); };
$('#words').value = lsGet('vm.words', DEFAULT_WORDS); wordList = parseWordList($('#words').value);
$('#btnSaveWords').onclick = () => { lsSet('vm.words', $('#words').value); wordList = parseWordList($('#words').value); $('#wordsNote').textContent = 'Saved ✓ (' + wordList.length + ' words)'; log('my words saved:', wordList.length); };

// ---------- what was already sent (so a second tap never makes duplicates) ----------
const normT = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
function loadSent() { try { const cut = Date.now() - 3 * 86400000; return JSON.parse(lsGet('vm.sent', '[]')).filter((x) => x && x.t > cut); } catch (e) { return []; } }
function wasSent(i, sent) { const al = i.alarmAt.getTime(); return sent.some((x) => x.k === normT(i.title) && Math.abs(x.a - al) <= 20 * 60000); }

// ---------- brain + editable cards ----------
let cards = [];                                   // what the cards on screen stand for; edits change these
const visible = () => cards.filter((c) => !c.removed);
const toInput = (d) => isoLocal(d).replace(' ', 'T');
const nextFullHour = () => { const d = new Date(); d.setMinutes(0, 0, 0); d.setHours(d.getHours() + 1); if (d.getTime() - Date.now() < 30 * 60000) d.setHours(d.getHours() + 1); return d; };
const sendable = (c, sent) => !c.removed && c.title.trim().length >= 2 && c.alarmAt && c.alarmAt.getTime() > Date.now() && !wasSent(c, sent);

function runBrain(force) {
  if (!force && cards.some((c) => !c.removed && (c.edited || c.added)) && !confirm('Finding the to-dos again will replace the changes you made to the cards. Continue?')) return;
  const r = extract($('#brainText').value, new Date());
  cards = $('#brainText').value.trim() ? r.items.map((i) => ({ ...i, edited: false, removed: false })) : [];
  chatBits = $('#brainText').value.trim() ? r.chat : [];
  renderCards(); log('brain found', r.items.length, 'items,', r.items.filter((i) => i.alarmAt).length, 'with alarms');
}
let chatBits = [];
function renderCards() {
  const out = $('#brainOut'); out.innerHTML = '';
  if (!$('#brainText').value.trim() && !cards.length) out.innerHTML = '<p class="note">Nothing here yet.</p>';
  else if (!visible().length && !chatBits.length && !cards.length) out.innerHTML = '<p class="note">No to-dos found. (This is plain chat.)</p>';
  else if (!visible().length && !cards.length) out.innerHTML = '<p class="note">No to-dos found.</p>';
  for (const c of cards) { if (!c.removed) out.appendChild(buildCard(c)); }
  for (const c of cards) if (!c.removed && c.fit) c.fit();
  if (chatBits.length) { const dt = document.createElement('details'); const s = document.createElement('summary'); s.textContent = chatBits.length + (chatBits.length === 1 ? ' bit' : ' bits') + ' treated as plain chat'; dt.appendChild(s); const p = document.createElement('p'); p.className = 'note'; p.textContent = chatBits.join('  ·  '); dt.appendChild(p); out.appendChild(dt); }
  refreshAll();
}
function buildCard(c) {
  const d = document.createElement('div'); d.className = 'item'; c.el = d;
  const t = document.createElement('textarea'); t.rows = 1; t.className = 'ed-title'; t.value = c.title; t.placeholder = 'What to remember'; t.setAttribute('aria-label', 'What to remember'); d.appendChild(t);
  c.fit = () => { t.style.height = 'auto'; t.style.height = (t.scrollHeight + 2) + 'px'; };
  t.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); t.blur(); } });
  const row = document.createElement('div'); row.className = 'ed-row';
  const lab = document.createElement('label'); lab.textContent = 'Buzzes at'; row.appendChild(lab);
  const tm = document.createElement('input'); tm.type = 'datetime-local'; tm.className = 'ed-time'; tm.setAttribute('aria-label', 'When it buzzes'); if (c.alarmAt) tm.value = toInput(c.alarmAt); row.appendChild(tm);
  d.appendChild(row);
  const foot = document.createElement('div'); foot.className = 'ed-foot'; d.appendChild(foot);
  const tags = document.createElement('div'); tags.className = 'ed-tags'; foot.appendChild(tags); c.tagsEl = tags;
  const del = document.createElement('button'); del.className = 'ed-del'; del.textContent = 'Remove'; foot.appendChild(del);
  if (c.context) { const p = document.createElement('p'); p.textContent = 'Because: ' + c.context; d.appendChild(p); c.ctxEl = p; }
  const why = document.createElement('p'); why.className = 'ed-why'; d.appendChild(why); c.whyEl = why;
  if (c.source) { const p2 = document.createElement('p'); p2.textContent = 'You said: "' + c.source + '"'; d.appendChild(p2); }
  t.addEventListener('input', () => { t.value = t.value.replace(/\n/g, ' '); c.fit(); c.title = t.value; c.notifText = t.value.trim(); c.context = ''; if (c.ctxEl) { c.ctxEl.remove(); c.ctxEl = null; } c.edited = true; refreshAll(); });
  tm.addEventListener('change', () => {
    c.edited = true;
    if (!tm.value) { c.alarmAt = null; c.when = null; c.needsTime = true; }
    else { const v = new Date(tm.value); if (!isNaN(v)) { c.alarmAt = v; c.when = v; c.needsTime = false; c.needsConfirm = false; c.precision = 'exact'; c.timeSet = true; } }
    refreshAll();
  });
  del.addEventListener('click', () => { c.removed = true; d.remove(); log('removed card:', c.title); refreshAll(); });
  return d;
}
// ---- your work survives a restart (text only, kept on this phone) ----
const CARD_KEYS = ['title', 'notifText', 'category', 'kind', 'context', 'source', 'precision', 'confidence', 'reasons', 'needsTime', 'needsConfirm', 'edited', 'added', 'timeSet'];
let sessT = null; const saveSessSoon = () => { clearTimeout(sessT); sessT = setTimeout(saveSess, 300); };
function saveSess() {
  try {
    const o = { t: Date.now(), transcript: transcript.slice(), brain: $('#brainText').value, chat: chatBits, cards: cards.filter((c) => !c.removed).map((c) => { const x = {}; for (const k of CARD_KEYS) x[k] = c[k]; x.when = c.when ? c.when.getTime() : null; x.alarmAt = c.alarmAt ? c.alarmAt.getTime() : null; return x; }) };
    lsSet('vm.sess', JSON.stringify(o));
  } catch (e) {}
}
function restoreSess() {
  let o = null; try { o = JSON.parse(lsGet('vm.sess', 'null')); } catch (e) {}
  if (!o || Date.now() - o.t > 6 * 3600000 || !((o.cards || []).length || (o.transcript || []).length || String(o.brain || '').trim())) return false;
  transcript.push(...(o.transcript || [])); $('#brainText').value = o.brain || ''; chatBits = o.chat || [];
  cards = (o.cards || []).map((x) => ({ ...x, when: x.when ? new Date(x.when) : null, alarmAt: x.alarmAt ? new Date(x.alarmAt) : null, removed: false }));
  $('#btnCopyT').disabled = !transcript.length; $('#btnToBrain').disabled = !transcript.length; renderSaid();
  renderCards();
  const mins = Math.max(1, Math.round((Date.now() - o.t) / 60000));
  const p = document.createElement('p'); p.className = 'note'; p.id = 'restoredNote';
  p.textContent = 'Your last work is back (saved ' + (mins < 90 ? mins + ' min' : Math.round(mins / 60) + ' h') + ' ago). ';
  const b = document.createElement('button'); b.id = 'btnClearSess'; b.textContent = 'Clear it'; b.style.cssText = 'padding:4px 10px;font-size:13px';
  b.onclick = () => { transcript.length = 0; $('#brainText').value = ''; cards = []; chatBits = []; lsSet('vm.sess', ''); renderCards(); renderSaid(); p.remove(); $('#btnCopyT').disabled = true; $('#btnToBrain').disabled = true; };
  p.appendChild(b); $('#brainOut').parentNode.insertBefore(p, $('#brainOut'));
  log('restored the last session:', transcript.length, 'pieces,', cards.length, 'cards');
  return true;
}
$('#brainText').addEventListener('input', saveSessSoon);

function refreshAll() {
  saveSessSoon();
  const sent = loadSent(); const now = Date.now();
  for (const c of cards) {
    if (c.removed || !c.tagsEl) continue;
    const tags = c.tagsEl; tags.innerHTML = '';
    const tag = (txt, cls) => { const s = document.createElement('span'); s.className = 'tag ' + (cls || ''); s.textContent = txt; tags.appendChild(s); };
    tag(c.category || 'Tasks');
    if (c.alarmAt && c.alarmAt.getTime() <= now) tag('that time has passed', 't-confirm');
    else if (!c.alarmAt) tag('no time yet: pick one to get a reminder', 't-confirm');
    else if ((c.needsConfirm || c.needsTime) && !c.timeSet) tag('quick check needed', 't-confirm');
    if (c.alarmAt && wasSent(c, sent)) tag('Sent ✓', 't-ok');
    c.whyEl.textContent = c.timeSet ? '' : (c.reasons || []).join(' · ');
  }
  const ready = visible().filter((c) => sendable(c, sent)); const withAlarm = visible().filter((c) => c.alarmAt && c.title.trim().length >= 2);
  $('#btnSendItems').disabled = !ready.length; $('#btnICS').disabled = !withAlarm.length;
  $('#btnSendItems').textContent = ready.length ? 'Send ' + ready.length + (ready.length === 1 ? ' reminder' : ' reminders') : withAlarm.length ? (withAlarm.every((c) => wasSent(c, sent)) ? 'All sent ✓' : 'Nothing to send yet') : 'Send the found items';
}
$('#btnBrain').onclick = () => runBrain();
$('#btnAddCard').onclick = () => {
  const d = nextFullHour();
  const c = { title: '', notifText: '', category: 'Tasks', kind: 'task', context: '', source: '', when: d, alarmAt: d, precision: 'exact', confidence: 'high', reasons: [], needsTime: false, needsConfirm: false, edited: true, added: true, removed: false, timeSet: true };
  cards.push(c); renderCards(); const inp = c.el.querySelector('.ed-title'); inp.scrollIntoView({ block: 'center', behavior: 'smooth' }); inp.focus();
};

// ---------- hand-off to Reminders ----------
function openShortcut(items) {
  const url = buildShortcutURL(items);
  const holder = $('#remLink'); holder.innerHTML = '';
  const a = document.createElement('a'); a.className = 'btn'; a.href = url; a.textContent = 'Tap here if nothing opened'; holder.appendChild(a);
  log('opening shortcut with', items.filter((i) => i.alarmAt).length, 'reminder(s)');
  a.click();
}
$('#btnSendItems').onclick = () => {
  const sent = loadSent(); const fresh = visible().filter((c) => sendable(c, sent));
  if (!fresh.length) { $('#sentNote').textContent = 'Nothing new to send: everything here was already sent.'; return; }
  for (const c of fresh) sent.push({ k: normT(c.title), a: c.alarmAt.getTime(), t: Date.now() });
  lsSet('vm.sent', JSON.stringify(sent));
  const hm = new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true });
  $('#sentNote').textContent = 'Sent ' + fresh.length + (fresh.length === 1 ? ' reminder' : ' reminders') + ' to Apple Reminders at ' + hm + '. Check the Reminders app.';
  openShortcut(fresh.map((c) => ({ title: c.title.trim(), notifText: (c.notifText || c.title).trim(), alarmAt: c.alarmAt, when: c.when }))); refreshAll();
};
$('#btnForgetSent').onclick = () => { lsSet('vm.sent', '[]'); $('#sentNote').textContent = 'Forgot the sent list. The next tap will send everything again.'; log('sent list cleared'); refreshAll(); };
$('#btnICS').onclick = () => {
  const blob = new Blob([buildICS(visible().filter((c) => c.alarmAt && c.title.trim()))], { type: 'text/calendar' }); const url = URL.createObjectURL(blob);
  const holder = $('#remLink'); holder.innerHTML = ''; const a = document.createElement('a'); a.className = 'btn'; a.href = url; a.textContent = 'Open calendar file'; holder.appendChild(a); a.click();
};

$('#btnCopyLog').onclick = async () => { try { await navigator.clipboard.writeText(logEl.textContent); log('log copied'); } catch (e) { log('copy failed:', e.message); } };
if (!restoreSess()) runBrain(true);
window.__vm = { extract, renderSaid, get ready() { return modelReady; }, get transcript() { return transcript; }, get inflight() { return inflight; }, get items() { return visible(); } };
