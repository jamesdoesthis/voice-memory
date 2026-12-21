// rules.js — the "brain" for Step 0.
// English only. Pure rules, no AI model, no network. Works in the browser and in Node (for tests).
// Principle: never silently invent a time. Anything guessed is flagged "confirm".

const DAY_NAMES = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MONTH_RE = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, 'forty-five': 45, sixty: 60 };
const NUM_RE = '(?:\\d{1,2}|a|an|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty[ -]five|forty|sixty)';

const LEAD_MIN = 5; // alarm this many minutes before an exact time
// The person's own settings (the page fills these in from what they saved on the phone)
export const SETTINGS = { bedtime: { h: 23, m: 0 }, bedLead: 15 }; // "before bed" = this many minutes before bedtime
export function setBedtime(h, m) { if (Number.isInteger(h) && Number.isInteger(m) && h >= 0 && h < 24 && m >= 0 && m < 60) SETTINGS.bedtime = { h, m }; }

function num(s) {
  s = String(s).toLowerCase().trim();
  if (/^\d+$/.test(s)) return parseInt(s, 10);
  return NUMW[s];
}
function monthIndex(s) { const k = s.slice(0, 3).toLowerCase(); return MONTHS.findIndex(m => m.startsWith(k)); }
function startOfDay(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }
function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
function at(day, h, m = 0) { const x = new Date(day); x.setHours(h, m, 0, 0); return x; }
function mer(s) { return /^p/i.test(s) ? 'pm' : /^a/i.test(s) ? 'am' : null; }

// ---------- time understanding ----------
// Returns { found, spans, when, precision, confidence, alarmAt, reasons }
export const RULES_VERSION = 14;
export function parseWhen(text, now = new Date()) {
  let t = text.toLowerCase();
  const spans = [];
  const reasons = [];
  const take = (m, extra = 0) => { spans.push([m.index, m.index + m[0].length]); return m; };
  let m;

  // 1. relative durations: "in two hours", "in about 15 minutes", "in the next half an hour"
  const IN = '\\bin\\s+(?:(?:about|around|roughly|approximately|another|maybe|just|like|only|the next|next)\\s+)*';
  let relMs = null; let unitMissing = false;
  if ((m = t.match(new RegExp(IN + '(?:an?|one)\\s+hour\\s+and\\s+a\\s+half\\b')))) { take(m); relMs = 90 * 60000; }
  else if ((m = t.match(new RegExp(IN + 'half an hour\\b')))) { take(m); relMs = 30 * 60000; }
  else if ((m = t.match(new RegExp(IN + '(a couple of|a few|couple of|few)\\s+(minutes?|mins?|hours?|hrs?|days?)\\b')))) {
    take(m); const n = /couple/.test(m[1]) ? 2 : 3; const unit = m[2][0];
    relMs = n * (unit === 'm' ? 60000 : unit === 'h' ? 3600000 : 86400000); reasons.push('approximate: "' + m[0] + '"');
  } else if ((m = t.match(new RegExp(IN + '(' + NUM_RE + ')\\s*(minutes?|mins?|hours?|hrs?|days?|weeks?)\\b')))) {
    const n = num(m[1]); if (n) {
      take(m); const u = m[2][0] === 'm' ? 60000 : m[2][0] === 'h' ? 3600000 : m[2][0] === 'd' ? 86400000 : 604800000;
      relMs = n * u;
    }
  } else if ((m = t.match(new RegExp(IN + '(\\d{1,2})\\b(?!\\s*(?:am|pm|a\\.m|p\\.m|o\\W?clock|[:.]\\d|%|st\\b|nd\\b|rd\\b|th\\b|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|years?|kg|km|people|dollars|bucks|of\\b))')))) {
    // "in about 10" and then nothing: the unit (minutes? hours?) was not heard. Never guess a clock time from it.
    take(m); unitMissing = true; reasons.push('"' + m[0].trim() + '": minutes or hours? The unit was not heard');
    t = t.slice(0, m.index) + ' '.repeat(m[0].length) + t.slice(m.index + m[0].length);
  }

  // 2. day words
  let day = null; let dayConf = 'high'; let dayKind = null;
  let vague0 = false;
  if (relMs === null && (m = t.match(new RegExp('\\b' + DAYW + '\\s+or\\s+' + DAYW + '\\b')))) {
    take(m); vague0 = true; reasons.push('two days named ("' + m[0] + '"): which one?');
    t = t.slice(0, m.index) + ' '.repeat(m[0].length) + t.slice(m.index + m[0].length);
  }
  if (relMs === null) {
    if ((m = t.match(/\bday after tomorrow\b/))) { take(m); day = addDays(startOfDay(now), 2); dayKind = 'day'; }
    else if ((m = t.match(/\btomorrow\b/))) { take(m); day = addDays(startOfDay(now), 1); dayKind = 'day'; }
    else if ((m = t.match(/\b(?:later )?today\b/))) { take(m); day = startOfDay(now); dayKind = 'day'; }
    else if ((m = t.match(/\btonight\b/))) { take(m); day = startOfDay(now); dayKind = 'day'; }
    else if ((m = t.match(/\b(this|next|on)?\s*(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) {
      take(m); const target = DAY_NAMES.indexOf(m[2]); let ahead = (target - now.getDay() + 7) % 7; if (ahead === 0) ahead = 7;
      if (m[1] === 'next') { dayConf = 'confirm'; reasons.push('"next ' + m[2] + '": this coming one, or the one after?'); }
      day = addDays(startOfDay(now), ahead); dayKind = 'day';
    } else if ((m = t.match(/\b(?:this|next|on the|over the)\s+weekend\b/))) {
      take(m); const ahead = (6 - now.getDay() + 7) % 7; day = addDays(startOfDay(now), ahead === 0 && now.getHours() >= 12 ? 7 : ahead);
      dayKind = 'weekend'; dayConf = 'confirm'; reasons.push('weekend: which day?');
    } else if ((m = t.match(/\bnext week\b/))) {
      take(m); const ahead = ((1 - now.getDay() + 7) % 7) || 7; day = addDays(startOfDay(now), ahead); dayKind = 'week'; dayConf = 'confirm'; reasons.push('next week: which day?');
    } else if ((m = t.match(new RegExp('\\b(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MONTH_RE + '\\b')))
      || (m = t.match(new RegExp('\\b(?:on\\s+)?' + MONTH_RE + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b')))) {
      take(m);
      const dayNum = /^\d/.test(m[1]) ? parseInt(m[1], 10) : parseInt(m[2], 10);
      const mon = monthIndex(/^\d/.test(m[1]) ? m[2] : m[1]);
      let d = new Date(now.getFullYear(), mon, dayNum); if (d < startOfDay(now)) d = new Date(now.getFullYear() + 1, mon, dayNum);
      day = d; dayKind = 'day';
    } else if ((m = t.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/))) {
      take(m); // Australian order: day/month
      const dd = parseInt(m[1], 10), mm = parseInt(m[2], 10) - 1; let yy = m[3] ? parseInt(m[3], 10) : now.getFullYear(); if (yy < 100) yy += 2000;
      let d = new Date(yy, mm, dd); if (!m[3] && d < startOfDay(now)) d = new Date(yy + 1, mm, dd);
      day = d; dayKind = 'day'; dayConf = 'confirm'; reasons.push('date read as day/month');
    } else if ((m = t.match(/\bon the (\d{1,2})(?:st|nd|rd|th)\b/))) {
      take(m); const dayNum = parseInt(m[1], 10); let d = new Date(now.getFullYear(), now.getMonth(), dayNum);
      if (d < startOfDay(now)) d = new Date(now.getFullYear(), now.getMonth() + 1, dayNum);
      day = d; dayKind = 'day';
    }
  }

  // 3. clock times
  let clock = null; // {h, m, mer, h24}
  if (relMs === null) {
    if ((m = t.match(/\b(half past|quarter past|quarter to|twenty past|twenty to|ten past|ten to|five past|five to)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b/))) {
      take(m); let h = num(m[2]); const off = { 'half past': 30, 'quarter past': 15, 'quarter to': -15, 'twenty past': 20, 'twenty to': -20, 'ten past': 10, 'ten to': -10, 'five past': 5, 'five to': -5 }[m[1]];
      let mi = off; if (off < 0) { h = h - 1; mi = 60 + off; } clock = { h, m: mi, mer: null };
    } else if ((m = t.match(/\b(\d{1,2})[:.](\d{2})\s*(a\.?m\.?|p\.?m\.?)?(?![\d])/)) && +m[1] <= 24 && +m[2] < 60) {
      take(m); clock = { h: +m[1], m: +m[2], mer: m[3] ? mer(m[3]) : null };
    } else if ((m = t.match(/\b(\d{1,2})\s*(a\.?m\.?|p\.?m\.?)(?![a-z])/)) && +m[1] >= 1 && +m[1] <= 12) {
      take(m); clock = { h: +m[1], m: 0, mer: mer(m[2]) };
    } else if ((m = t.match(/\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\s*o'?\s?clock\b/))) {
      take(m); clock = { h: num(m[1]), m: 0, mer: null };
    } else if ((m = t.match(/\b(noon|midday)\b/))) { take(m); clock = { h: 12, m: 0, mer: 'pm', fixed: true }; }
    else if ((m = t.match(/\bmidnight\b/))) { take(m); clock = { h: 0, m: 0, mer: 'am', fixed: true }; }
    else if ((m = t.match(/\b(?:at|around|about|by|before|after)\s+(\d{1,2})\b(?!\s*(?:st|nd|rd|th|%|kg|km|people|dollars|bucks|years|minutes|mins|hours|hrs|\/))(?![:.]\d)/)) && +m[1] >= 1 && +m[1] <= 12) {
      take(m); clock = { h: +m[1], m: 0, mer: null };
    }
  }

  // 4. part of day
  let part = null;
  if (relMs === null && !clock) {
    const P = [
      [/\bfirst thing(?: in the morning)?\b/, 'first thing', 8, 0],
      [/\b(?:this |in the |tomorrow |)morning\b/, 'morning', 9, 0],
      [/\b(?:this |in the |)afternoon\b/, 'afternoon', 14, 0],
      [/\b(?:this |in the |)evening\b/, 'evening', 18, 0],
      [/\btonight\b/, 'tonight', 19, 0],
      [/\blunch ?time\b|\blunch\b/, 'lunch', 12, 0],
      [/\bdinner ?time\b|\bdinner\b/, 'dinner', 18, 0],
      [/\bafter work\b/, 'after work', 17, 30],
      [/\bbefore work\b/, 'before work', 7, 0],
      [/\bend of (?:the )?day\b|\beod\b/, 'end of day', 16, 30],
      [/\bbefore (?:going to )?(?:bed|sleep)\b|\bbed ?time\b/, 'bedtime', SETTINGS.bedtime.h, SETTINGS.bedtime.m],
    ];
    for (const [re, name, h, mi] of P) { const mm = t.match(re); if (mm) { take(mm); part = { name, h, m: mi }; break; } }
  }
  // "tonight" / "later today" also imply a day; part-of-day words that name an evening imply pm
  let vague = unitMissing || vague0;
  if (relMs === null && !clock && !part && !day && !vague) {
    if ((m = t.match(/\blater\b|\bsoon\b|\bin a bit\b|\bshortly\b/))) { take(m); vague = true; reasons.push('vague: "' + m[0] + '" has no real time'); }
  }

  const found = relMs !== null || !!day || !!clock || !!part || vague;
  if (!found) return { found: false, spans: [], when: null, precision: 'none', confidence: 'high', alarmAt: null, reasons: [] };

  // ---- compose ----
  let when = null; let precision = 'none'; let confidence = 'high';

  if (relMs !== null) {
    when = new Date(now.getTime() + relMs); precision = 'exact';
    const lead = relMs <= 15 * 60000 ? 0 : LEAD_MIN; return finish(when, precision, confidence, lead);
  }
  if (clock) {
    let { h, m: mi, mer: mr } = clock;
    const baseDay = day || startOfDay(now);
    const partHint = /\bmorning\b|\bam\b/.test(t) ? 'am' : /\b(afternoon|evening|tonight|night|dinner|lunch)\b/.test(t) ? 'pm' : null;
    if (h > 12 || h === 0 && !clock.fixed) { /* 24-hour clock, fine */ }
    else if (mr || clock.fixed) { if (mr === 'pm' && h < 12) h += 12; if (mr === 'am' && h === 12) h = 0; }
    else if (partHint) { if (partHint === 'pm' && h < 12) h += 12; if (partHint === 'am' && h === 12) h = 0; }
    else {
      // no am/pm given: work out which one is realistic
      const cand = [];
      for (const hh of (h === 12 ? [0, 12] : [h, h + 12])) { const c = at(baseDay, hh, mi); const inDay = c.getHours() >= 6 && c.getHours() < 23; if (inDay) cand.push(hh); }
      if (cand.length === 1) h = cand[0];
      else if (cand.length === 2) {
        // both plausible: choose the next one coming up, but ask
        const upcoming = cand.find(hh => at(baseDay, hh, mi) >= now) ?? cand[cand.length - 1];
        h = upcoming; confidence = 'confirm'; reasons.push('am or pm? assumed ' + (h >= 12 ? 'pm' : 'am'));
      } else { h = h === 12 ? 12 : h + 12; confidence = 'confirm'; reasons.push('am or pm? assumed'); }
    }
    when = at(baseDay, h % 24, mi);
    if (!day && when < now) { // already passed today
      const next = addDays(when, 1); reasons.push('that time has already passed today: moved to tomorrow'); when = next; confidence = 'confirm';
    }
    if (dayConf === 'confirm') confidence = 'confirm';
    precision = 'exact'; return finish(when, precision, confidence, LEAD_MIN);
  }
  if (part && part.name === 'bedtime') { // the person's own bedtime: not a guess, so no "please check" flag
    const d = day || startOfDay(now);
    when = at(d, part.h, part.m);
    if (!day && when.getTime() - SETTINGS.bedLead * 60000 < now.getTime()) when = addDays(when, 1);
    reasons.push('before bed: ' + SETTINGS.bedLead + ' minutes before your ' + fmtClock(when) + ' bedtime');
    return finish(when, 'exact', 'high', SETTINGS.bedLead);
  }
  if (part) {
    let d = day || startOfDay(now);
    when = at(d, part.h, part.m); precision = 'part'; confidence = 'confirm'; reasons.push('approximate: "' + part.name + '" suggested as ' + fmtClock(when));
    if (!day && when < now) { when = addDays(when, 1); reasons.push('already passed today: moved to tomorrow'); }
    return finish(when, precision, confidence, 0);
  }
  if (day) {
    when = at(day, 9, 0); precision = 'day'; confidence = 'confirm'; reasons.push('no time said: suggested 9:00 am');
    if (when.getTime() - now.getTime() < 30 * 60000 && day.getTime() === startOfDay(now).getTime()) { // today, and 9:00 am is gone: suggest the next full hour instead
      let h = now.getHours() + 1; if (at(day, h, 0).getTime() - now.getTime() < 30 * 60000) h++;
      if (h >= 23) { return { found: true, spans, when: null, precision: 'vague', confidence: 'confirm', alarmAt: null, reasons: ['today, but no time said and it is late'] }; }
      when = at(day, h, 0); reasons.length = 0; reasons.push('no time said: suggested ' + fmtClock(when) + ' (the next full hour)');
    }
    return finish(when, precision, confidence, 0);
  }
  // vague
  return { found: true, spans, when: null, precision: 'vague', confidence: 'confirm', alarmAt: null, reasons };

  function finish(w, p, c, lead) {
    let alarm = new Date(w.getTime() - lead * 60000); if (alarm < now) alarm = w < now ? null : w;
    return { found: true, spans, when: w, precision: p, confidence: c, alarmAt: alarm, reasons };
  }
}

function fmtClock(d) { return d.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit', hour12: true }).replace(/\s/g, ' ').toLowerCase(); }
export function fmtWhen(d, now = new Date()) {
  if (!d) return '';
  const sod = startOfDay(now).getTime(); const dd = Math.round((startOfDay(d).getTime() - sod) / 86400000);
  const time = fmtClock(d);
  if (dd === 0) return 'Today ' + time; if (dd === 1) return 'Tomorrow ' + time;
  return d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }) + ', ' + time;
}

// ---------- reading a conversation ----------
const TASK_CUE = [
  /\b(need|needs|needed)\s+to\b/, /\b(have|has|got)\s+to\b/, /\bgotta\b/, /\bmust\b/, /\bshould\b/, /\bought to\b/, /\bsupposed to\b/,
  /\b(don'?t|do not) forget\b/, /\bremember to\b/, /\bremind me\b/, /\bmake sure\b/, /\blet'?s\b/, /\bwe could\b/, /\bwant to\b|\bwanna\b/,
  /\b(going to|gonna)\b/, /\bwe'?ll\b|\bi'?ll\b/, /\b(?:we|i) will(?! be\b)/, /\b(can|could|will) you\b/, /\bplease\b/, /\bbetter\b/,
  /^(?:and |also |oh |so |then |maybe |ok |okay )*(call|ring|phone|email|text|message|pay|book|buy|get|fix|move|clean|bring|take|send|check|order|cancel|renew|ask|organi[sz]e|schedule|pick|drop|collect|return|water|feed|wash|pack|charge|print|post|submit|sign|reply|follow|arrange|confirm|change|replace|sort|find|grab|lock|put|set|prepare|cook|bake|tidy|empty|mow|vacuum|stop|be|meet|leave|arrive|go|head|come|walk|drive|visit|see|wait|start|finish|do|have|keep|let|use|try|look|read|watch|write|plan|talk|speak)\b/,
];
const REL_SOON = /\b(?:in|within)\s+(?:the\s+next\s+|about\s+|around\s+|another\s+)?(?:an?|\d+|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty|forty[- ]five|sixty|half an?)\s*(?:minutes?|mins?|hours?|hrs?)\b/;
const PAST = /\b(yesterday|last (?:night|week|month|year)|ago|was|were|went|had|did|already)\b/;
const FILLER_START = /^(?:(?:and|so|well|okay|ok|also|oh|um|uh|like|maybe|perhaps|probably|actually|just|yeah|yep|right|then|but|plus|anyway|by the way|oh and|i think|i guess|i suppose|i reckon|i believe|i feel like|i was thinking|we think|we should probably|i should probably)\s*,?\s+)+/i;
const CUE_STRIP = [
  /\b(?:don'?t|do not)\s+forget\s+(?:to\s+|that\s+)?(?:(?:we|i|you)\s+)?(?:(?:need|have|got|should|must)\s+to\s+)?/i,
  /\bremember\s+(?:to|that)\s+/i, /\bremind me\s+(?:to\s+)?/i, /\bmake sure\s+(?:(?:we|i|you)\s+)?(?:to\s+)?/i,
  /\b(?:we|i|you)?\s*(?:really\s+|probably\s+|also\s+|just\s+|maybe\s+)*(?:should|need to|needs to|have to|has to|got to|gotta|must|ought to|better|want to|wanna|going to|gonna|will|'ll|supposed to)\s*(?:probably\s+|also\s+|really\s+|just\s+|maybe\s+)*/i,
  /\blet'?s\s+/i, /\b(?:can|could|will)\s+you\s+(?:please\s+)?/i, /\bplease\s+/i, /\bwe could\s+/i,
];
const CATS = [
  ['Shopping & Errands', /\b(groceries|grocery|shopping|milk|bread|eggs|supermarket|woolies|woolworths|coles|aldi|bunnings|chemist|pharmacy|post office|pick ?up|collect|drop ?off|return|buy|order|petrol|fuel)\b/],
  ['Home & Maintenance', /\b(tap|leak|leaking|leaky|fix|repair|electrician|plumber|builder|gutter|garden|lawn|mow|aircon|air con|light ?bulb|globe|paint|rubbish|bins?|roof|fence|pool|pest|cleaner|clean|vacuum|laundry|dishwasher|maintenance|oven|fridge|door|window)\b/],
  ['Ideas & Plans', /\b(idea|what if|we could|could try|trip|holiday|weekend away|thinking about|consider|look into|plan(?:ning)? (?:a|the|our)|would be (?:nice|good|cool)|maybe we)\b/],
  ['Important Notes', /\b(remember that|note that|keep in mind|important|the (?:code|number|address) (?:is|for))\b/],
];

function hasSignal(txt) { const l = txt.toLowerCase(); return TASK_CUE.some(re => re.test(l)) || parseWhen(txt, new Date()).found; }
// split ", and ...", ", so ...", ", but ..." when both halves carry their own task or time
function refine(clause) {
  const re = /,\s+(?:and\s+|so\s+|but\s+)/gi; let m;
  while ((m = re.exec(clause))) {
    const left = clause.slice(0, m.index), right = clause.slice(m.index + m[0].length);
    if (left.trim().split(/\s+/).length >= 2 && right.trim().split(/\s+/).length >= 2 && hasSignal(left) && hasSignal(right)) return [...refine(left), ...refine(right)];
  }
  return [clause];
}

// "6pm. I'm sorry, 6am"  →  "6am"      "on Thursday, no wait, Friday"  →  "Friday"
const CLK = '(?:\\d{1,2}[:.]\\d{2}\\s*(?:a\\.?m\\.?|p\\.?m\\.?)?|\\d{1,2}\\s*(?:a\\.?m\\.?|p\\.?m\\.?)(?![a-z])|noon|midnight)';
const DAYW = '(?:today|tonight|tomorrow|monday|tuesday|wednesday|thursday|friday|saturday|sunday)';
const SORRY = '[\\s,.;]*(?:(?:no|oh|um|uh)[,\\s]+)*(?:i\'?m sorry|sorry|i mean|i meant|no wait|wait no|no no|actually|make that|correction|scratch that)[,\\s]+(?:(?:at|on|around|it\'s|its)\\s+)?';
export function applyCorrections(text) {
  return text.replace(new RegExp('(' + CLK + ')' + SORRY + '(' + CLK + ')', 'gi'), '$2').replace(new RegExp('(' + DAYW + ')' + SORRY + '(' + DAYW + ')', 'gi'), '$2');
}
// "I I need to to call" -> "I need to call"   (only small everyday words, so "very very" is left alone)
const STUTTER = ['i', 'we', 'you', 'he', 'she', 'they', 'it', 'to', 'the', 'a', 'an', 'and', 'in', 'at', 'on', 'of', 'my', 'is', 'are', 'was', 'for', 'so', 'but', 'if'];
export function collapseRepeats(text) {
  return text.replace(new RegExp('\\b(' + STUTTER.join('|') + ')(?:(?:\\s*[,…-]|\\.\\.\\.)?\\s+\\1\\b)+', 'gi'), '$1');
}
// "call John at 5, no wait, message John"  ->  "message John at 5"   (the new action wins, and keeps the time if it did not give a new one)
const ACT_MARK = '(?:no(?:,)?\\s+wait|wait(?:,)?\\s+no|no no|i mean|i meant|or rather|make that|sorry)';
export function applyActionCorrections(text, now = new Date()) {
  const re = new RegExp('([^.!?\\n]*?\\S)\\s*[,;—–-]\\s*' + ACT_MARK + '[,\\s]+([^.!?\\n]{6,})', 'gi');
  return text.replace(re, (all, left, right) => {
    if (!TASK_CUE.some(c => c.test(right.trim().toLowerCase()))) return all;  // the new part must itself sound like something to do
    const lw = parseWhen(left, now), rw = parseWhen(right, now);
    if (rw.found || !lw.found) return right.trim();
    const carried = lw.spans.sort((x, y) => x[0] - y[0]).map(([a, b]) => left.slice(a, b)).join(' ');
    return right.trim() + ' ' + carried;
  });
}
// "um", "uh" and friends are removed before anything is read
export function removeFillers(text) { return text.replace(/(^|[\s,.])(?:um+|uh+|erm|er|ah+|hmm+|mm+)(?=[\s,.!?]|$)[,]?/gi, '$1').replace(/\s+,/g, ',').replace(/,\s*,/g, ',').replace(/[ \t]{2,}/g, ' '); }
// "call the dentist, I mean the doctor, at 3pm"  ->  "call the doctor, at 3pm"
export function applyNounCorrections(text) {
  return text.replace(/\b((?:the|my|our|a|an)\s+[a-z'’-]+)\s*[,;—–-]\s*(?:i mean|no wait|sorry|or rather|make that)[,\s]+((?:the|my|our|a|an)\s+[a-z'’-]+)/gi, '$2');
}
// "scratch that", "never mind": the thing just before it is dropped
const UNDO_ONLY = /^(?:(?:oh|um|uh|no|okay|ok|so|wait|hang on)[, ]+)*(?:scratch (?:that|it)|cancel (?:that|it)|forget (?:that|it)|ignore (?:that|it)|delete (?:that|it)|disregard (?:that|it)|remove (?:that|it)|never ?mind(?: that| it)?|take that back)\W*$/i;
const UNDO_TAIL = /[,;—–-]?\s*\b(?:scratch that|cancel that|never ?mind(?: that)?|forget (?:that|it)|ignore that|disregard that|take that back)\W*$/i;

// A piece of speech can end right before the time ("...message brother" / "10pm."). If a new line is only a time, glue it to the line before.
// Glue the pieces of one recording into one flowing paragraph. A pause where the recorder cut is NOT a new thought.
// Only when the next piece clearly starts a new to-do ("I need to...", "remind me...") and the last one stopped without an ending, put in a full stop.
const NEW_THOUGHT = /^(?:(?:i|we|you)\s+(?:need|have to|has to|should|must|gotta|got to|want to|will|'ll)\b|remember\b|remind\b|don'?t forget\b|please\b|let'?s\b|(?:call|pick|buy|book|pay|fix|make|take|bring|send|check|order|cancel|renew|ask|clean|move|get|message|text|email|ring)\s)/i;
const DANGLING = /\b(?:and|or|but|so|then|to|the|a|an|of|at|on|in|for|with|from|by|my|our|your|his|her|their|that|because|if|when|while|also|around|about|before|after|until|till|than|as|is|are|was|were|be|will)$/i;
export function joinPieces(pieces) {
  let out = '';
  for (let p of pieces || []) {
    p = String(p || '').replace(/\s+/g, ' ').trim(); if (!p) continue;
    if (!out) { out = p; continue; }
    const ended = /[.!?]["')\]]*$/.test(out);
    out += (!ended && !DANGLING.test(out) && NEW_THOUGHT.test(p) ? '. ' : ' ') + p;
  }
  return out;
}

function isTimeOnly(frag) {
  const w = parseWhen(frag, new Date());
  if (!w.found) return false;
  let s = frag;
  for (const [a, b] of [...w.spans].sort((x, y) => y[0] - x[0])) s = s.slice(0, a) + ' ' + s.slice(b);
  return s.replace(/\b(?:at|around|about|by|before|after|on|in|for|until|till|this|next|maybe|like|or|so|then|and)\b/gi, ' ').replace(/[^a-z]/gi, '') === '';
}
function stitchTimeOnly(text) {
  const lines = text.split(/\n+/).map(l => l.trim()).filter(Boolean);
  const out = [];
  for (const line of lines) {
    const prev = out.length ? out[out.length - 1] : '';
    const first = (line.match(/^[^.!?]*[.!?]?/) || [''])[0].trim();
    const lastSentence = (prev.split(/(?<=[.!?])\s+/).pop() || '').split(/\s+(?:and then|then|and also|and|also)\s+|[,;]\s*/i).pop() || '';
    if (prev && !/[.!?]$/.test(prev) && first && isTimeOnly(first) && !parseWhen(lastSentence, new Date()).found) out[out.length - 1] = prev + ' ' + line;
    else out.push(line);
  }
  return out.join('\n');
}

function splitClauses(text) {
  const out = [];
  text = stitchTimeOnly(text);
  text = applyCorrections(text.replace(/([^.!?\s])[ \t]*\n+[ \t]*/g, '$1. '));  // a new line = a new thought
  const sentences = text.replace(/\s+/g, ' ').trim().split(/(?<=[.!?])\s+/);
  for (const s of sentences) {
    const lead = "(?=(?:(?:i|we|you)\\s+(?:need|have|has|should|must|gotta|got|want|will|'ll|could|can)\\b|(?:don'?t|do not)\\s+forget|remember|remind|please|let'?s|maybe|call|pick|buy|book|pay|fix|make|take|bring|send|check|order|cancel|renew|ask|clean|move|get)\\b)";
    const re = new RegExp(',\\s+(?:and\\s+)?(?:also|then|oh)\\s+|\\s+and\\s+(?:also|then|oh)\\s+|\\s+oh\\s+(?:and\\s+)?|,?\\s+and\\s+' + lead + '|;\\s+', 'i');
    const parts = s.split(re);
    for (const p of parts) { for (const q of refine(p.trim())) if (q) out.push(q); }
  }
  // "...message brother." + "10pm." : a sentence that is only a time belongs to the one before it
  const merged = [];
  for (const c of out) {
    const prev = merged.length ? merged[merged.length - 1] : '';
    if (prev && c.length < 40 && isTimeOnly(c) && !parseWhen(prev, new Date()).found && TASK_CUE.some((re) => re.test(prev.toLowerCase()))) merged[merged.length - 1] = prev.replace(/[.!?]+$/, '') + ' ' + c;
    else merged.push(c);
  }
  return merged;
}

function cleanTitle(clause, spans) {
  let s = clause;
  // remove time phrases (right to left), plus a dangling preposition before them
  const sorted = [...spans].sort((a, b) => b[0] - a[0]);
  for (const [a, b] of sorted) {
    let start = a; const before = s.slice(0, a).match(/\b(?:at|around|about|by|before|after|on|in|for|until|till|this|next)\s*$/i); if (before) start = a - before[0].length;
    s = s.slice(0, start) + ' ' + s.slice(b);
  }
  if (/\b(?:for|to|if|and|but|so|or|the|a|an|my|our|with|of|that|because|when|while)\W*$/i.test(clause)) s = s.replace(/\bif\b.*$/i, ''); // trailed off mid-thought: drop the unfinished "if ..." tail
  s = s.replace(/\b(?:early |late )?(?:in the|this) (?:morning|afternoon|evening)\b/gi, ' ');
  s = s.replace(/\bbecause\b.*$/i, '').replace(/\b(?:since|so that|cos|'cause)\b.*$/i, '');
  s = s.replace(/^\s*((?:i|we)\s+)(?:(?:actually|still|also|definitely|really|just|now|probably|totally|obviously|simply|then)\s+)+/i, '$1'); // "I actually need to buy milk" -> "I need to buy milk"
  s = s.replace(FILLER_START, '');
  for (let pass = 0; pass < 3; pass++) for (const re of CUE_STRIP) s = s.replace(re, '');
  s = s.replace(/\b(?:from now|right now|from here)\b/gi, ' ');
  s = s.replace(FILLER_START, '').replace(/\s+/g, ' ').replace(/^[\s,.;:-]+|[\s,.;:!?-]+$/g, '').trim();
  for (let k = 0; k < 3; k++) s = s.replace(/\s+(?:at|around|about|by|on|in|for|to|if|and|but|so|or|the|a|an|my|our|with|of|that|because|then|when|while|from)$/i, '').replace(/[\s,.;:!?-]+$/, '').trim();
  s = s.replace(/^to\s+/i, '');
  if (!s) return '';
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function contextOf(clause) {
  const m = clause.match(/\b(?:because|since|so that|cos|'cause)\s+(.+)$/i);
  if (!m) return '';
  const c = m[1].replace(/[\s,.;!?]+$/, '');
  return c.charAt(0).toUpperCase() + c.slice(1);
}

let idCounter = 0;
// ---------- "set an alarm for 10 mins": a real Clock alarm, titled with the person's own words ----------
const ALARM_RE = /\b(?:set|make|create|start)\b(?:(?!remind)[^.!?]){0,28}?\b(?:alarm|timer)s?\b/;
const ALARM_START = /^(?:(?:and|also|oh|so|then|maybe|ok|okay|alright|right|well|um|uh|please)[,\s]+)*(?:set|make|create|start)\b/;
const WAKE_RE = /\bwake (?:me|us) (?:up )?(?:at|in|by|around)\b/;
const HOURWORDS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
// turn how people say an alarm time ("for 10 mins", "a 10 minute timer", "for 6") into what parseWhen already understands
function alarmTimeText(clause) {
  let s = clause;
  s = s.replace(/\b(?:an?\s+)?(\d+|an?|one|two|three|four|five|six|seven|eight|nine|ten|fifteen|twenty|thirty|forty[ -]five|forty|sixty)[- ](minute|min|hour|hr)s?[- ](?:timer|alarm)\b/i, 'timer in $1 $2s');
  s = s.replace(/\b(?:for\s+|in\s+)?(\d+|an?|one|two|three|four|five|six)\s*(?:hours?|hrs?)\s*(?:and\s+)?(\d+)\s*(?:minutes?|mins?)\b/i, (m, h, mi) => ' in ' + ((/^\d+$/.test(h) ? +h : (HOURWORDS[h.toLowerCase()] || 0)) * 60 + +mi) + ' minutes');
  s = s.replace(/\bfor\s+(?=(?:about\s+|around\s+|another\s+)?(?:an?|half an?|\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty[ -]five|forty|sixty)\s*(?:minutes?|mins?|hours?|hrs?)\b)/i, 'in ');
  s = s.replace(/\bfor\s+(\d{1,2}(?::\d{2})?)\b(?!\s*(?:minutes?|mins?|hours?|hrs?|seconds?|days?))/i, 'at $1');
  return s;
}
function ceilMinute(d) { const x = new Date(d.getTime()); if (x.getSeconds() || x.getMilliseconds()) { x.setSeconds(0, 0); x.setTime(x.getTime() + 60000); } return x; }   // a Clock alarm rings at :00, never early
function spokenTitle(clause) {
  let t = clause.replace(/[\s.!?,;:]+$/, '').replace(/^(?:(?:and|also|oh|so|then|maybe|ok|okay|alright|right|well|um|uh)[,\s]+)+/i, '').trim();
  if (t.length > 1 && !/^I(?:['’\s]|$)/.test(t) && !/[A-Z]/.test(t[1])) t = t[0].toLowerCase() + t.slice(1);
  return 'You said: ' + t;
}
// Clock alarms have a time of day but no date, so a real alarm only works within the next 24 hours
export function realAlarm(i, now = Date.now()) {
  if (!i || !i.isAlarm || !i.alarmAt) return false; const d = i.alarmAt.getTime() - now; return d > 0 && d <= 24 * 3600000;
}
function alarmItem(clause, now) {
  const w = parseWhen(alarmTimeText(clause), now);
  let at = w.found && w.when ? ceilMinute(w.when) : null;
  const title = spokenTitle(clause);
  return {
    id: 'i' + (++idCounter), kind: 'task', category: 'Alarms', isAlarm: true, title, context: '', source: clause,
    when: at, precision: w.precision, confidence: w.confidence, alarmAt: at, reasons: w.reasons || [],
    needsTime: w.found && !at, needsConfirm: !!at && (w.confidence === 'confirm' || w.precision !== 'exact'), notifText: title,
  };
}

export function extract(text, now = new Date()) {
  const items = []; const chat = [];
  const seen = new Set();
  text = collapseRepeats(applyNounCorrections(applyActionCorrections(applyCorrections(removeFillers(text || '')), now)));
  for (const clause of splitClauses(text)) {
    if (UNDO_ONLY.test(clause.trim())) { // "scratch that": drop the item before it
      const last = items.pop(); if (last) { seen.delete(last.title.toLowerCase()); chat.push('(you said "' + clause.replace(/[.!]+$/, '').trim() + '": dropped "' + last.title + '")'); }
      continue;
    }
    if (UNDO_TAIL.test(clause) && clause.replace(UNDO_TAIL, '').trim().length > 0) { chat.push(clause + ' (dropped)'); continue; } // "call John at 5, scratch that"

    const lower = clause.toLowerCase();
    const when = parseWhen(clause, now);
    const hasCue = TASK_CUE.some(re => re.test(lower));
    const isPast = PAST.test(lower) && !hasCue;
    if (!PAST.test(lower) && (((hasCue || ALARM_START.test(lower)) && ALARM_RE.test(lower) && !/\bsmoke (?:alarm|detector)/.test(lower)) || WAKE_RE.test(lower))) {
      const a = alarmItem(clause, now); const k = a.title.toLowerCase();
      if (!seen.has(k)) { seen.add(k); items.push(a); }
      continue;
    }
    if ((!hasCue && !when.found) || isPast) { chat.push(clause); continue; }
    // a clear "in 5 minutes" with no action word is probably a mis-heard verb ("Intercheck the oven"): keep it as a card the person must confirm, never drop it silently
    let guess = false;
    if (!hasCue && when.found && !/\b(coming|arriv|visit|dinner|lunch|meeting|appointment|booking|party|birthday|flight|game|class|pick|drop|call|interview|dentist|doctor|due|deadline|guests?|be at|be there|leave|meet|arrive|start|finish|go|going|head|heading|fly|flying|drive|driving|travel|home|back|check ?in|check ?out|depart|return|land|stay)\b/.test(lower)) {
      if (REL_SOON.test(lower) && clause.trim().split(/\s+/).length >= 4) guess = true; else { chat.push(clause); continue; }
    }
    // a clause that starts like a question or a half-finished thought ("where I need to...") is chat, never a to-do
    if (!when.found && /^(?:where|when|what|how|why|who|which)\b/i.test(clause.replace(FILLER_START, ''))) { chat.push(clause); continue; }
    const title = cleanTitle(clause, when.spans);
    if (!title || title.length < 3) { chat.push(clause); continue; }
    // "Stuff I need to do tonight." is a heading for the list that follows, not a to-do
    if (/^(?:stuff|things?|everything|anything|something|some things|a few things|a couple of things|the stuff|the things|all the things|all the stuff)\b.*\b(?:do|get|buy|fix|sort|finish|handle|bring|take)$/i.test(title)) { chat.push(clause); continue; }
    // "let's try this one", "okay let's test it": talking about the app itself, not a to-do
    if (!when.found && /^(?:try|test|check|see|do|start|begin|go|look)(?:\s+(?:this|that|it|one|these|those|here|now|again|first|out))+$/i.test(title)) { chat.push(clause); continue; }
    let category = 'Tasks'; let kind = hasCue ? 'task' : 'event';
    for (const [name, re] of CATS) { if (re.test(lower)) { category = name; break; } }
    if (category === 'Ideas & Plans') kind = 'idea'; if (category === 'Important Notes') kind = 'note';
    const key = title.toLowerCase(); if (seen.has(key)) continue; seen.add(key);
    const context = contextOf(clause);
    if (kind === 'idea' || kind === 'note') { when.alarmAt = null; }
    const needsConfirm = when.found && (guess || when.confidence === 'confirm' || when.precision !== 'exact');
    if (guess) when.reasons = ["I could not find a clear action word, so make sure the words are right"].concat(when.reasons || []);
    items.push({
      id: 'i' + (++idCounter), kind, category, title, context, source: clause,
      when: when.found ? when.when : null, precision: when.precision, confidence: when.confidence, alarmAt: when.alarmAt, reasons: when.reasons,
      needsTime: when.found && !when.when, needsConfirm,
      notifText: context ? title + ' — ' + context.charAt(0).toLowerCase() + context.slice(1) : title,
    });
  }
  return { items, chat };
}

// ---------- hand-off to Apple Reminders ----------
function pad(n) { return String(n).padStart(2, '0'); }
export function isoLocal(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
// One line per reminder:  title|YYYY-MM-DD HH:mm        (a reminder without a time is  title|none, only when opts.untimed is on)
// A real Clock alarm is  title|alarm|YYYY-MM-DD HH:mm   (an old shortcut that only reads the first and last parts still makes a normal reminder from it)
export function buildShortcutPayload(items, opts = {}) {
  const lines = [];
  for (const i of items) {
    const t = String(i.notifText || i.title || '').replace(/[|\r\n]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
    if (!t) continue;
    if (i.alarmAt) lines.push(t + (realAlarm(i, opts.now || Date.now()) ? '|alarm|' : '|') + isoLocal(i.alarmAt));
    else if (opts.untimed) lines.push(t + '|none');
  }
  return lines.join('\n');
}
export function buildShortcutURL(items, name = 'Voice Memory Add', opts = {}) {
  return 'shortcuts://run-shortcut?name=' + encodeURIComponent(name || 'Voice Memory Add') + '&input=text&text=' + encodeURIComponent(buildShortcutPayload(items, opts));
}
function icsDate(d) { return d.getFullYear() + pad(d.getMonth() + 1) + pad(d.getDate()) + 'T' + pad(d.getHours()) + pad(d.getMinutes()) + '00'; }
export function buildICS(items) {
  const stamp = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const ev = items.filter(i => i.alarmAt).map((i, n) => [
    'BEGIN:VEVENT', 'UID:vm-' + Date.now() + '-' + n + '@voice-memory.local', 'DTSTAMP:' + stamp,
    'DTSTART:' + icsDate(i.when || i.alarmAt), 'DTEND:' + icsDate(new Date((i.when || i.alarmAt).getTime() + 15 * 60000)),
    'SUMMARY:' + i.notifText.replace(/[,;\\]/g, ' '),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + i.title.replace(/[,;\\]/g, ' '),
    'TRIGGER;RELATED=START:-PT' + Math.max(0, Math.round(((i.when || i.alarmAt) - i.alarmAt) / 60000)) + 'M', 'END:VALARM', 'END:VEVENT'].join('\r\n'));
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Voice Memory//Step0//EN', 'CALSCALE:GREGORIAN', ...ev, 'END:VCALENDAR'].join('\r\n');
}


// ---------- my own words ----------
// One entry per line:  Path of Exile = path of exhale, pass of exile      (the part after "=" is optional: things it is often heard as)
// Short words only get exact "heard as" matches (so "Mama" never turns into "Nana"); long names are also matched when a letter or two is off.
export function parseWordList(text) {
  return String(text || '').split(/\n/).map(l => l.trim()).filter(Boolean).map(l => {
    const [canon, rest] = l.split('='); return { canon: canon.trim(), alias: (rest || '').split(',').map(a => a.trim()).filter(Boolean) };
  }).filter(e => e.canon);
}
function lettersOnly(w) { return w.toLowerCase().replace(/[^a-z0-9]/g, ''); }
function editDistance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
export function fixWords(text, entries) {
  if (!text || !entries || !entries.length) return { text, changes: [] };
  const changes = []; let out = text;
  for (const e of entries) {
    const targets = [e.canon, ...e.alias].map(lettersOnly); const canonKey = lettersOnly(e.canon);
    const fuzzy = canonKey.length >= 8 ? (canonKey.length >= 11 ? 2 : 1) : 0;
    const cw = e.canon.split(/\s+/).length;
    const sizes = [...new Set([cw - 1, cw, cw + 1, ...e.alias.map(a => a.split(/\s+/).length)].filter(k => k >= 1))].sort((x, y) => x - y);
    const wordRe = /[A-Za-z0-9'’]+/g; const words = []; let m;
    while ((m = wordRe.exec(out))) words.push({ a: m.index, b: m.index + m[0].length });
    const hits = [];
    for (let i = 0; i < words.length; i++) {
      let best = null;
      for (const k of sizes) {
        if (i + k > words.length) continue;
        const raw = out.slice(words[i].a, words[i + k - 1].b); const key = lettersOnly(raw);
        let dist = targets.includes(key) ? 0 : (fuzzy && Math.abs(key.length - canonKey.length) <= fuzzy ? editDistance(key, canonKey) : 99);
        if (dist <= (targets.includes(key) ? 0 : fuzzy) && (!best || dist < best.dist)) best = { k, raw, dist };
      }
      if (best) { hits.push({ a: words[i].a, b: words[i + best.k - 1].b, raw: best.raw }); i += best.k - 1; }
    }
    for (const h of hits.reverse()) { if (h.raw !== e.canon) { out = out.slice(0, h.a) + e.canon + out.slice(h.b); changes.push(h.raw + ' → ' + e.canon); } }
  }
  return { text: out, changes };
}
