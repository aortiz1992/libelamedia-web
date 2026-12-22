/* Aula de español — app de una sola página.
   El contenido llega cifrado en data.enc (AES-GCM, clave PBKDF2-SHA256 de la contraseña).
   Progreso, tarjetas y textos: localStorage del navegador de la alumna. */
(function () {
  'use strict';
  var ITER = 250000;
  var KEY_STORE = 'aula.key';
  var STATE_STORE = 'aula.v1';
  var app = document.getElementById('app');
  var DATA = null;           // { plan, semanas: { "1": {...} } }
  var S = loadState();

  /* ---------------- utilidades ---------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  function unb64(s) { var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; }
  function today() { var d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
  function addDays(iso, n) { var d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return d.toISOString().slice(0, 10); }
  function toast(msg) { var t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; document.body.appendChild(t); setTimeout(function () { t.remove(); }, 2200); }
  function shuffle(a) { a = a.slice(); for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var x = a[i]; a[i] = a[j]; a[j] = x; } return a; }

  function loadState() {
    var s = null;
    try { s = JSON.parse(localStorage.getItem(STATE_STORE)); } catch (e) {}
    s = s || {};
    s.done = s.done || {};      // "w01d1:3": true
    s.scores = s.scores || {};  // "w01d1:6": {best, total, first, date}
    s.srs = s.srs || {};        // es: {box, due, tr, de, w}
    s.notes = s.notes || {};    // "w01d1:5:0": texto
    s.days = s.days || [];      // fechas con actividad
    s.skip = s.skip || {};      // bloques marcados como hechos sin hacerlos ("w01d1:3": fecha)
    return s;
  }
  function save() {
    var t = today();
    if (S.days.indexOf(t) < 0) S.days.push(t);
    try { localStorage.setItem(STATE_STORE, JSON.stringify(S)); } catch (e) {}
    pushState();
  }
  function streak() {
    var n = 0, d = today();
    if (S.days.indexOf(d) < 0) d = addDays(d, -1);
    while (S.days.indexOf(d) >= 0) { n++; d = addDays(d, -1); }
    return n;
  }

  /* ---------------- normalización de respuestas ---------------- */
  function norm(s) {
    return String(s).toLowerCase().replace(/[¿?¡!.,;:"“”—–]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function noAcc(s) { return s.normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  // devuelve 'ok' | 'acento' | 'mal'
  function check(input, answers, strict) {
    var n = norm(input);
    if (!n) return 'mal';
    for (var i = 0; i < answers.length; i++) if (norm(answers[i]) === n) return 'ok';
    if (strict) return 'mal';
    for (var j = 0; j < answers.length; j++) if (noAcc(norm(answers[j])) === noAcc(n)) return 'acento';
    return 'mal';
  }
  function arr(x) { return Array.isArray(x) ? x : String(x).split('|'); }

  /* ---------------- progreso en la nube (Google Sheet vía Apps Script) ---------------- */
  var CFG = null;
  function syncOn() { return !!(CFG && CFG.url && CFG.clave); }
  function post(body, keep) {
    if (!syncOn()) return Promise.resolve(null);
    body.clave = CFG.clave;
    var txt = JSON.stringify(body);
    return fetch(CFG.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: txt, keepalive: !!keep && txt.length < 60000 })
      .then(function (r) { return r.json(); }).catch(function () { return null; });
  }
  var pushT = null;
  function pushState(now) {
    if (!syncOn()) return;
    clearTimeout(pushT);
    pushT = setTimeout(function () { post({ accion: 'estado', estado: S }, now); }, now ? 0 : 4000);
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'hidden' && pushT) pushState(true); });
  function pullState() {
    return post({ accion: 'leer' }).then(function (r) {
      var rem = r && r.estado;
      if (!rem || !rem.done) return false;
      if (Object.keys(rem.done).length <= Object.keys(S.done).length) return false;
      try { localStorage.setItem(STATE_STORE, JSON.stringify(rem)); } catch (e) {}
      S = loadState();
      return true;
    });
  }

  /* ---------------- voz ---------------- */
  var voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    var v = speechSynthesis.getVoices();
    voice = v.find(function (x) { return x.lang === 'es-ES'; }) || v.find(function (x) { return /^es/.test(x.lang); }) || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; }
  function speak(text, slow) {
    if (!('speechSynthesis' in window)) { toast('Bu tarayıcıda ses yok'); return; }
    speechSynthesis.cancel();
    var u = new SpeechSynthesisUtterance(text.replace(/\.\.\./g, ''));
    u.lang = 'es-ES'; if (voice) u.voice = voice; u.rate = slow ? 0.65 : 0.9;
    speechSynthesis.speak(u);
  }
  function spk(text) { return '<button type="button" class="speak" data-say="' + esc(text) + '" aria-label="Dinle">🔊</button>'; }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-say]');
    if (b) { speak(b.getAttribute('data-say'), b.hasAttribute('data-slow')); return; }
    var es = e.target.closest('.panel .es');
    if (es && !e.target.closest('button')) speak(es.textContent);
  });

  /* ---------------- cifrado ---------------- */
  function deriveKey(pw, salt) {
    var enc = new TextEncoder();
    return crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveKey']).then(function (base) {
      return crypto.subtle.deriveKey({ name: 'PBKDF2', salt: salt, iterations: ITER, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, true, ['decrypt']);
    });
  }
  function decrypt(key, pkg) {
    return crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(pkg.iv) }, key, unb64(pkg.ct)).then(function (buf) {
      return JSON.parse(new TextDecoder().decode(buf));
    });
  }
  function getPkg() { return fetch('data.enc', { cache: 'no-cache' }).then(function (r) { if (!r.ok) throw new Error('data'); return r.json(); }); }

  function tryRemembered() {
    var raw = null;
    try { raw = localStorage.getItem(KEY_STORE); } catch (e) {}
    if (!raw) return;
    getPkg().then(function (pkg) {
      return crypto.subtle.importKey('raw', unb64(raw), { name: 'AES-GCM' }, false, ['decrypt']).then(function (k) { return decrypt(k, pkg); });
    }).then(start).catch(function () { try { localStorage.removeItem(KEY_STORE); } catch (e) {} });
  }
  $('#lockForm').addEventListener('submit', function (e) {
    e.preventDefault();
    var pw = $('#pw').value, btn = e.target.querySelector('button');
    btn.disabled = true; btn.textContent = '…';
    $('#lockError').hidden = true;
    getPkg().then(function (pkg) {
      return deriveKey(pw, unb64(pkg.salt)).then(function (key) {
        return decrypt(key, pkg).then(function (data) {
          if ($('#remember').checked) {
            crypto.subtle.exportKey('raw', key).then(function (raw) { try { localStorage.setItem(KEY_STORE, b64(raw)); } catch (err) {} });
          }
          return data;
        });
      });
    }).then(start).catch(function () {
      $('#lockError').hidden = false; btn.disabled = false; btn.textContent = 'Gir';
    });
  });
  tryRemembered();

  /* ---------------- navegación ---------------- */
  function start(data) {
    DATA = data;
    CFG = (data.config && data.config.progreso) || null;
    window.addEventListener('hashchange', route);
    route();
    if (syncOn()) pullState().then(function (changed) { if (changed) { toast('İlerleme yüklendi ☁️'); route(); } });
  }
  function go(h) { location.hash = h; }
  function route() {
    if (!DATA) return;
    var h = location.hash.replace(/^#\/?/, '').split('/');
    window.scrollTo(0, 0);
    if ('speechSynthesis' in window) speechSynthesis.cancel();
    stopTimer();
    if (h[0] === 'progreso') return progreso();
    if (h[0] === 'd' && h[1]) {
      var day = findDay(h[1]);
      if (!day) return home();
      if (h[2] === 'b' && h[3] !== undefined) return block(day, +h[3]);
      return dayView(day);
    }
    home();
  }
  function allDays() {
    var out = [];
    DATA.plan.semanas.forEach(function (w) {
      var sem = DATA.semanas[String(w.n)];
      w.dias.forEach(function (t, i) {
        var id = 'w' + String(w.n).padStart(2, '0') + 'd' + (i + 1);
        var d = sem && sem.dias.find(function (x) { return x.id === id; });
        out.push({ id: id, w: w.n, i: i, titulo: t, data: d || null });
      });
    });
    return out;
  }
  function findDay(id) { var d = allDays().find(function (x) { return x.id === id; }); return d && d.data ? d : null; }
  function dayDone(d) { return d.data && d.data.bloques.every(function (b, i) { return S.done[d.id + ':' + i]; }); }
  function blocksDone(d) { return d.data ? d.data.bloques.filter(function (b, i) { return S.done[d.id + ':' + i]; }).length : 0; }
  function NAME() { return (DATA && DATA.plan.alumna) || ''; }
  function SOL() { return (DATA && DATA.plan.gatos && DATA.plan.gatos.sol) || 'Sol'; }
  function LUNA() { return (DATA && DATA.plan.gatos && DATA.plan.gatos.luna) || 'Luna'; }
  function nightTime() { var h = new Date().getHours(); return h >= 20 || h < 6; }
  function pick(a) { return a[Math.floor(Math.random() * a.length)]; }
  function saludo() { var h = new Date().getHours(); return h < 12 ? 'Buenos días' : h < 20 ? 'Buenas tardes' : 'Buenas noches'; }
  function header() {
    var s = streak();
    return '<header class="top"><button class="brand" onclick="location.hash=\'#/\'">Aula de español' + (NAME() ? '<small>de ' + esc(NAME()) + '</small>' : '') + '</button>' +
      (s ? '<span class="streak" title="Seri">🔥<b>' + s + '</b>gün</span>' : '') + '</header>';
  }
  function celebrate(img, title, line, btn, after) {
    var el = document.createElement('div');
    el.className = 'celebrate';
    el.innerHTML = '<div class="card" role="dialog" aria-modal="true"><img src="img/' + img + '" alt=""><h2>' + esc(title) + '</h2><span class="hand">' + esc(line) + '</span><button class="btn btn-primary">' + esc(btn) + '</button></div>';
    document.body.appendChild(el);
    var close = function () { el.remove(); if (after) after(); };
    el.querySelector('button').onclick = close;
    el.addEventListener('click', function (e) { if (e.target === el) close(); });
    el.querySelector('button').focus();
  }
  function weekDone(n) { var ds = allDays().filter(function (d) { return d.w === n; }); return ds.every(function (d) { return d.data && dayDone(d); }); }

  /* ---------------- inicio ---------------- */
  function home() {
    var days = allDays();
    var avail = days.filter(function (d) { return d.data; });
    var next = avail.find(function (d) { return !dayDone(d); });
    var allDone = !next;
    next = next || avail[avail.length - 1];
    var doneDays = days.filter(dayDone).length;
    var due = dueCards().length;
    var bd = blocksDone(next), nb = next.data.bloques.length;
    var h = header();
    h += '<section class="welcome"><img src="img/portada.webp" width="1600" height="893" alt="İki kedi bir İspanyol meydanında kahve içiyor">' +
      '<div class="greet"><h1>¡' + saludo() + (NAME() ? ', ' + esc(NAME()) : '') + '!</h1><span class="hand">' +
      (allDone ? 'Hepsini bitirdin, harikasın ♥' : bd ? 'Kaldığın yerden devam edelim ♥' : 'Bugün de birlikte öğrenelim ♥') + '</span></div></section>';
    h += '<section class="todaycard"><p class="kicker">' + (allDone ? 'Son ders' : 'Bugün') + ' · ' + next.w + '. hafta, ' + (next.i + 1) + '. gün</p>' +
      '<h2>' + esc(next.data.titulo_tr) + '</h2><p class="meta">' + esc(next.data.titulo_es) + '</p>' +
      '<div class="progress" aria-hidden="true"><span style="width:' + Math.round(100 * bd / nb) + '%"></span></div>' +
      '<div class="row"><p class="meta" style="margin:0">' + bd + ' / ' + nb + ' blok · ~3 saat · tekrar bekleyen kart: <b>' + due + '</b></p>' +
      '<button class="btn btn-primary" onclick="location.hash=\'#/d/' + next.id + '\'">' + (bd ? 'Devam et →' : 'Başla →') + '</button></div></section>';
    var note = allDone
      ? ['gatos-duermen.webp', 'Bütün dersleri bitirdin! Sol ve Luna biraz uyuyor… yeni hafta çok yakında. 💤', '¡Buenas noches, ' + (NAME() || 'guapa') + '!']
      : bd ? ['gatos-animan.webp', 'Çok iyi gidiyorsun. Bir blok daha, sonra kahve molası? ☕', '¡Ánimo, ' + (NAME() || 'guapa') + '!']
      : ['gatos-hola.webp', pick(['Seni bekliyorduk! Bugün yeni kelimeler var. 🐾', 'Her gün biraz daha İspanyolca. Sol ve Luna yanında!', 'Hazır mısın? Kalemini al, başlıyoruz. ✏️', 'Bil bakalım: Sol = güneş ☀️, Luna = ay 🌙. İkisi de İspanyolca!']), '¡Hola, ' + (NAME() || 'guapa') + '!'];
    var who = allDone || nightTime() ? '🌙 ' + LUNA() : '☀️ ' + SOL();
    h += '<div class="cats-note"><img src="img/' + note[0] + '" width="110" height="110" alt="' + esc(SOL() + ' ve ' + LUNA()) + '"><div class="bubble"><span class="hand">' + esc(note[2]) + '</span>' + esc(note[1]) + '<span class="sign">— ' + esc(who) + '</span></div></div>';
    if (!Object.keys(S.done).length) h += '<p class="meta skipline">Daha önce başladın ve ilerlemen mi kayboldu? <a href="#/progreso">⏩ Kaldığın yerden devam et</a></p>';
    var studied = S.days.indexOf(today()) >= 0 && Object.keys(S.done).length, saved = S.backup === today();
    h += '<section class="hero bkbar' + (studied && !saved ? ' bkwarn' : '') + '"><p style="margin:0 0 .6rem">' +
      (studied && !saved ? '<b>💾 Bugün çalıştın!</b> Bitirince ilerlemeni indir ve dosyayı sakla. Yarın “İlerlemeyi yükle” ile kaldığın yerden devam edersin.'
        : saved ? '✓ Bugünkü ilerlemen indirildi (' + today() + '). Yeni bir cihazda veya tarayıcıda: “İlerlemeyi yükle”.'
        : 'İlerlemen sadece bu tarayıcıda kayıtlı. Her oturumdan sonra indir, ertesi gün gerekirse yükle.') +
      '</p><p style="margin:0"><button class="btn btn-small btn-primary" data-backup>💾 İlerlemeyi indir</button> <button class="btn btn-small" data-restore>📂 İlerlemeyi yükle</button>' +
      (S.backup ? ' <span class="meta">Son indirme: ' + S.backup + '</span>' : '') + '</p></section>';
    h += '<div class="sechead"><h2>Pul koleksiyonun</h2><span class="meta">' + doneDays + ' / 60 gün</span></div><section class="weeks">';
    DATA.plan.semanas.forEach(function (w) {
      var has = !!DATA.semanas[String(w.n)], got = has && weekDone(w.n);
      var stamp = has ? '<div class="stamp' + (got ? ' got' : '') + '"><img src="img/sello-w' + String(w.n).padStart(2, '0') + '.webp" alt="" onerror="this.parentNode.className=\'stamp empty\';this.parentNode.textContent=\'' + w.n + '\'">' + (got ? '<span class="pm">✓</span>' : '') + '</div>'
        : '<div class="stamp empty" aria-hidden="true">' + w.n + '</div>';
      h += '<article class="week' + (has ? '' : ' locked') + '">' + stamp + '<div><h3>' + w.n + '. hafta <span class="lvl">' + esc(w.nivel) + '</span></h3><p class="meta" style="margin:0">' + esc(w.tema_tr) + '</p><div class="days">';
      days.filter(function (d) { return d.w === w.n; }).forEach(function (d) {
        var cls = 'day' + (d.i === 4 ? ' fri' : '') + (!d.data ? ' locked' : '') + (dayDone(d) ? ' done' : '') + (!allDone && d.id === next.id ? ' today' : '');
        var lbl = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum'][d.i];
        h += '<button class="' + cls + '" title="' + esc(d.titulo) + '"' + (d.data ? ' onclick="location.hash=\'#/d/' + d.id + '\'"' : ' disabled') + '>' + (d.i + 1) + '<small>' + (d.i === 4 ? 'Sınav' : lbl) + '</small></button>';
      });
      h += '</div></div></article>';
    });
    h += '</section><p class="meta footnote">Her haftayı bitirince Sol ve Luna sana yeni bir pul getirir 📮 Hafta sonları: sadece kart tekrarı (15–30 dk).<br><a href="#/progreso">📊 İlerleme ve yedek</a></p>';
    app.innerHTML = h;
  }

  /* ---------------- día ---------------- */
  var ICON = { inicio: '👋', repaso: '🔁', leccion: '📘', vocab: '🗂️', ejercicios: '✏️', lectura: '🎧', produccion: '🗣️', reto: '🎨', test: '✅' };
  function dayView(d) {
    var D = d.data;
    var h = header() + '<section class="dayhead"><p class="kicker">' + d.w + '. hafta · ' + (d.i + 1) + '. gün</p><h2>' + esc(D.titulo_tr) + '</h2><p class="sub">' + esc(D.titulo_es) + '</p></section><div class="blocks">';
    D.bloques.forEach(function (b, i) {
      var done = S.done[d.id + ':' + i];
      var sc = S.scores[d.id + ':' + i];
      var extra = sc ? ' · ' + (b.modo === 'serio' ? 'not: ' + sc.first + '/' + sc.total : 'en iyi: ' + sc.best + '/' + sc.total) : '';
      h += '<button class="blockrow' + (done ? ' done' : '') + '" onclick="location.hash=\'#/d/' + d.id + '/b/' + i + '\'"><span class="ic">' + (ICON[b.tipo] || '•') + '</span><span class="t">' + esc(b.titulo) +
        '<small>' + b.minutos + ' dk' + extra + '</small></span><span class="chk">' + (done ? '✓' : '›') + '</span></button>';
    });
    h += '</div>';
    if (!dayDone(d)) h += '<p class="meta skipline"><button class="btn btn-small" data-skipday="' + d.id + '">⏩ Bu günü daha önce yaptım — tamamlandı say</button></p>';
    else h += '<section class="hero bkbar' + (S.backup === today() ? '' : ' bkwarn') + '" style="margin-top:1.2rem"><p style="margin:0 0 .6rem"><b>🎉 Bu gün bitti!</b> ' + (S.backup === today() ? 'İlerlemen bugün indirildi ✓' : 'Şimdi ilerlemeni indir ve dosyayı sakla.') + '</p><p style="margin:0"><button class="btn btn-small btn-primary" data-backup>💾 İlerlemeyi indir</button></p></section>';
    app.innerHTML = h;
  }

  /* ---------------- saltar (si el progreso se perdió) ---------------- */
  function skipDay(d) {
    var n = Object.keys(S.srs).length;
    d.data.bloques.forEach(function (b, i) {
      var key = d.id + ':' + i;
      if (S.done[key]) return;
      S.done[key] = true; S.skip[key] = today();
      if (b.tipo === 'vocab') b.palabras.forEach(function (p) {
        // tarjetas repartidas en la próxima semana para no amontonarlas el mismo día
        if (!S.srs[p.es]) S.srs[p.es] = { box: 1, due: addDays(today(), 1 + (n++ % 7)), tr: p.tr, de: p.de, w: d.w };
      });
    });
  }
  function skipUntil(id) {
    var list = allDays().filter(function (d) { return d.data; }), k = 0;
    for (; k < list.length && list[k].id !== id; k++) skipDay(list[k]);
    save(); return k;
  }
  function undoSkips() {
    Object.keys(S.skip).forEach(function (key) { delete S.done[key]; });
    S.skip = {}; save();
  }
  document.addEventListener('click', function (e) {
    var b = e.target.closest('[data-skipday]');
    if (b) {
      var d = findDay(b.getAttribute('data-skipday'));
      if (!d || !confirm('Bu günün bütün blokları “tamamlandı” olarak işaretlensin mi? (Notların ve yazdıkların silinmez.)')) return;
      skipDay(d); save(); toast('⏩ Gün tamamlandı sayıldı'); location.hash = '#/';
      return;
    }
    if (e.target.closest('[data-skipuntil]')) {
      var sel = $('#skipSel'), opt = sel && sel.options[sel.selectedIndex];
      if (!opt || !confirm('“' + opt.text + '” gününden ÖNCEKİ bütün günler tamamlandı sayılsın mı?')) return;
      var n = skipUntil(sel.value); toast('⏩ ' + n + ' gün tamamlandı sayıldı'); location.hash = '#/d/' + sel.value;
      return;
    }
    if (e.target.closest('[data-unskip]')) {
      if (!confirm('Atlanan (⏩) bütün bloklar tekrar “yapılmadı” olsun mu?')) return;
      undoSkips(); toast('Geri alındı'); progreso();
    }
  });

  /* ---------------- bloque ---------------- */
  function block(d, i) {
    var b = d.data.bloques[i];
    if (!b) return dayView(d);
    var key = d.id + ':' + i;
    var h = header() + '<p class="meta"><a href="#/d/' + d.id + '">‹ ' + esc(d.data.titulo_tr) + '</a></p><section class="panel"><h2>' + esc(b.titulo) + '</h2><p class="meta">⏱ ' + b.minutos + ' dk</p>';
    if (b.instruccion) h += '<p class="instr">' + esc(b.instruccion) + '</p>';
    h += '<div id="body"></div><div class="blockfoot"><button class="btn btn-small" onclick="location.hash=\'#/d/' + d.id + '\'">Geri</button>' +
      '<button class="btn btn-primary btn-small" id="doneBtn">' + (S.done[key] ? 'Tamamlandı ✓' : 'Tamamladım') + '</button></div></section>';
    app.innerHTML = h;
    var body = $('#body');
    var R = { inicio: renderHtml, leccion: renderHtml, vocab: renderVocab, ejercicios: renderItems, lectura: renderLectura, produccion: renderProd, reto: renderProd, repaso: renderRepaso, test: renderItems };
    (R[b.tipo] || renderHtml)(body, b, d, key);
    $('#doneBtn').addEventListener('click', function () {
      S.done[key] = true;
      if (b.tipo === 'vocab') addCards(b.palabras, d.w);
      save();
      logBlock(d, i, b, key);
      var last = i + 1 >= d.data.bloques.length;
      if (!last) { toast(pick(['¡Muy bien!', '¡Genial!', '¡Olé!']) + ' Sonraki blok →'); setTimeout(function () { location.hash = '#/d/' + d.id + '/b/' + (i + 1); }, 600); return; }
      var nm = NAME() ? ', ' + NAME() : '';
      if (weekDone(d.w)) celebrate('sello-w' + String(d.w).padStart(2, '0') + '.webp', '¡Semana completada' + nm + '!', SOL() + ' ve ' + LUNA() + ' yeni pulunu getirdi 📮 Seninle gurur duyuyoruz ♥', 'Pullarımı gör', function () { location.hash = '#/'; });
      else celebrate('gatos-matasellos.webp', '¡Día completado' + nm + '!', pick(['Bir gün daha bitti — ' + SOL() + ' ve ' + LUNA() + ' seninle gurur duyuyor ♥', 'Bugün çok çalıştın. ' + LUNA() + ' diyor ki: biraz dinlen! 🌙', SOL() + ' diyor ki: her gün B1’e biraz daha yakınız! ☀️']), '¡Gracias!', function () { location.hash = '#/'; });
    });
  }

  function renderHtml(body, b) { body.innerHTML = (b.html || []).join(''); }

  // registro para Antonio: una fila por bloque terminado (nota + textos escritos)
  function scoreTxt(sc) { return sc ? (sc.first !== undefined ? 'oficial ' + sc.first + '/' + sc.total + ' · mejor ' : '') + sc.best + '/' + sc.total : ''; }
  function logBlock(d, i, b, key) {
    if (!syncOn()) return;
    var textos = Object.keys(S.notes).filter(function (k) { return k.indexOf(key + ':') === 0 && S.notes[k].trim(); }).map(function (k) {
      var t = (b.tareas || [])[+k.split(':').pop()];
      return (t ? '[' + t.tr.slice(0, 60) + '] ' : '') + S.notes[k].trim();
    });
    post({ accion: 'evento', dia: d.id, semana: d.w, bloque: i + 1, titulo: b.titulo, tipo: b.tipo,
      resultado: scoreTxt(S.scores[key] || S.scores[key + ':q']), texto: textos.join('\n\n') }, true);
  }

  /* vocabulario + tarjetas */
  function renderVocab(body, b) {
    var h = '<div class="vlist">' + b.palabras.map(function (p) {
      return '<div class="vrow"><span class="v-es">' + esc(p.es) + spk(p.es) + '</span><span class="v-tr">' + esc(p.tr) + '</span><span class="v-de">🇩🇪 ' + esc(p.de) + '</span></div>';
    }).join('') + '</div><h3>Kartlarla çalış</h3><div id="cards"></div>';
    body.innerHTML = h;
    flashcards($('#cards'), shuffle(b.palabras), null);
  }
  function flashcards(root, list, onAnswer) {
    var k = 0, shown = false;
    function draw() {
      if (k >= list.length) { root.innerHTML = '<p class="count">Bitti! ' + list.length + ' kart. İstersen <button class="btn btn-small" id="again">baştan</button></p>'; $('#again').onclick = function () { k = 0; list = shuffle(list); draw(); }; return; }
      var p = list[k];
      root.innerHTML = '<p class="count">' + (k + 1) + ' / ' + list.length + '</p><div class="flash" id="fc"><div><div class="f-es">' + esc(p.es) + '</div>' +
        (shown ? '<div class="f-tr">' + esc(p.tr) + '</div><div class="f-de">' + esc(p.de) + '</div>' : '<p class="meta">Çevirmek için dokun</p>') + '</div></div>' +
        (shown ? '<div class="flash-btns"><button class="btn" id="bad">Tekrar</button><button class="btn btn-primary" id="good">Bildim</button></div>' : '');
      speak(p.es);
      $('#fc').onclick = function () { shown = true; draw(); };
      if (shown) {
        $('#bad').onclick = function () { if (onAnswer) onAnswer(p, false); list.push(p); next(); };
        $('#good').onclick = function () { if (onAnswer) onAnswer(p, true); next(); };
      }
    }
    function next() { k++; shown = false; draw(); }
    draw();
  }

  /* repaso espaciado (Leitner) */
  var INTERVAL = [0, 1, 2, 4, 7, 14, 30];
  function addCards(words, w) {
    words.forEach(function (p) { if (!S.srs[p.es]) S.srs[p.es] = { box: 0, due: addDays(today(), 1), tr: p.tr, de: p.de, w: w }; });
  }
  function dueCards() { var t = today(); return Object.keys(S.srs).filter(function (k) { return S.srs[k].due <= t; }).map(function (k) { return { es: k, tr: S.srs[k].tr, de: S.srs[k].de }; }); }
  function renderRepaso(body, b, d) {
    var list = b.todas ? Object.keys(S.srs).filter(function (k) { return S.srs[k].w === d.w; }).map(function (k) { return { es: k, tr: S.srs[k].tr, de: S.srs[k].de }; }) : dueCards();
    if (!list.length) { body.innerHTML = '<p>Bugün tekrar edilecek kart yok 🎉 Kelime bloklarını bitirdikçe kartlar buraya gelir. Bu sürede önceki günlerin kelime listesini sesli oku.</p>'; return; }
    body.innerHTML = '<p>' + list.length + ' kart. Hatırladıkların bir sonraki tekrarda daha geç gelir.</p><div id="cards"></div>';
    flashcards($('#cards'), shuffle(list), function (p, ok) {
      var c = S.srs[p.es]; if (!c) return;
      c.box = ok ? Math.min(c.box + 1, INTERVAL.length - 1) : 0;
      c.due = addDays(today(), ok ? INTERVAL[c.box] : 1);
      save();
    });
  }

  /* lectura / escucha */
  function renderLectura(body, b, d, key) {
    var h = '<p><button class="btn btn-small" id="playAll">▶ Hepsini dinle</button> <button class="btn btn-small" id="togTr">Çeviriyi göster</button></p><div id="txt" class="trad-hidden">';
    b.texto.forEach(function (l) {
      h += '<div class="line">' + (l.who ? '<span class="who">' + esc(l.who) + '</span>' : '') + '<span class="txt"><span class="es">' + esc(l.es) + '</span>' + spk(l.es) + '<div class="tr">' + esc(l.tr) + '</div></span></div>';
    });
    h += '</div><h3>Sorular</h3><div id="qs"></div>';
    body.innerHTML = h;
    $('#togTr').onclick = function () { var t = $('#txt'); t.classList.toggle('trad-hidden'); this.textContent = t.classList.contains('trad-hidden') ? 'Çeviriyi göster' : 'Çeviriyi gizle'; };
    $('#playAll').onclick = function () {
      if (!('speechSynthesis' in window)) return;
      speechSynthesis.cancel();
      b.texto.forEach(function (l) { var u = new SpeechSynthesisUtterance(l.es); u.lang = 'es-ES'; if (voice) u.voice = voice; u.rate = 0.9; speechSynthesis.speak(u); });
    };
    renderItems($('#qs'), { items: b.preguntas, modo: 'amigable' }, d, key + ':q');
  }

  /* producción */
  function renderProd(body, b, d, key) {
    body.innerHTML = b.tareas.map(function (t, j) {
      var nk = key + ':' + j;
      return '<div class="task">' + (t.scene ? '<div class="scene" aria-hidden="true">' + esc(t.scene) + '</div>' : '') +
        '<p><b>' + (t.tipo === 'hablar' ? '🗣️ Konuşma' : '✍️ Yazma') + ':</b> ' + esc(t.tr) + '</p>' +
        (t.tipo === 'escribir' ?'<textarea data-note="' + nk + '" placeholder="Buraya İspanyolca yaz…">' + esc(S.notes[nk] || '') + '</textarea>' : '') +
        (t.modelo ? '<details><summary>Örnek cevap</summary><p class="es">' + esc(t.modelo) + spk(t.modelo) + '</p></details>' : '') + '</div>';
    }).join('');
    body.querySelectorAll('textarea').forEach(function (ta) {
      ta.addEventListener('input', function () { S.notes[ta.getAttribute('data-note')] = ta.value; save(); });
    });
  }

  /* ---------------- ejercicios y tests ---------------- */
  var timerId = null;
  function stopTimer() { if (timerId) { clearInterval(timerId); timerId = null; } }

  var DEFQ = {
    corrige: 'Hatayı bul ve cümleyi düzelt.', tabla: 'Tabloyu doldur.', cloze: 'Boşlukları doldur.',
    dialogo: 'Diyaloğu doğru sıraya koy (satırlara dokun).', clasifica: 'Her kelimeyi doğru gruba koy.',
    cruci: 'Bulmaca: ipuçlarını çöz. Baş harfler gizli bir kelime oluşturur!', intruso: 'Hangisi gruba uymuyor?',
    escucha: 'Dinle ve cevapla (önce yazıya bakma!).', reloj: 'Saat kaç? İspanyolca yaz.', letras: 'Harfleri sırala: kelimeyi bul.',
    elige: 'Her boşluk için doğru seçeneği seç.', marca: 'Doğru kelimelere dokun.', chat: 'Sohbeti tamamla: doğru cevabı seç.'
  };
  function normItem(it) {
    var o = {}; for (var k in it) o[k] = it[k];
    if (!o.q && DEFQ[o.t]) o.q = DEFQ[o.t];
    if (o.t === 'vf') { o.t = 'choice'; o.opts = ['✓ Doğru (verdadero)', '✗ Yanlış (falso)']; o.a = it.a ? 0 : 1; }
    if (o.t === 'intruso') o.t = 'choice';
    if (o.t === 'escucha') { o.t = 'choice'; o.audio = it.es; }
    if (o.t === 'reloj') { o.t = 'fill'; o.clock = [it.h, it.m]; }
    if (o.t === 'letras') { o.t = 'order'; o.words = it.a.toUpperCase().split(''); o.a = it.a.toUpperCase(); o.sep = ''; o.letras = true; }
    return o;
  }
  function clozeParts(t) {
    var out = [], re = /\{\{(.+?)\}\}/g, last = 0, m;
    while ((m = re.exec(t))) { out.push({ s: t.slice(last, m.index) }); out.push({ gap: true, a: m[1].split('|') }); last = re.lastIndex; }
    out.push({ s: t.slice(last) });
    return out;
  }
  function eligeParts(t) {
    var out = [], re = /\[\[(.+?)\]\]/g, last = 0, m;
    while ((m = re.exec(t))) { var o = m[1].split('|'); out.push({ s: t.slice(last, m.index) }); out.push({ gap: true, a: [o[0]], opts: o }); last = re.lastIndex; }
    out.push({ s: t.slice(last) });
    return out;
  }
  function marcaToks(t) { return t.split(/\s+/).filter(Boolean).map(function (w) { var hit = /\*/.test(w); return { w: w.replace(/\*/g, ''), hit: hit }; }); }
  function clockSvg(h, m) {
    var ha = ((h % 12) + m / 60) * 30, ma = m * 6, t = '';
    for (var i = 0; i < 12; i++) { var a = i * Math.PI / 6; t += '<line x1="' + (50 + 40 * Math.sin(a)).toFixed(1) + '" y1="' + (50 - 40 * Math.cos(a)).toFixed(1) + '" x2="' + (50 + 45 * Math.sin(a)).toFixed(1) + '" y2="' + (50 - 45 * Math.cos(a)).toFixed(1) + '" stroke-width="' + (i % 3 ? 1.5 : 3) + '"/>'; }
    return '<svg class="clock" viewBox="0 0 100 100" width="130" height="130" role="img" aria-label="saat"><circle cx="50" cy="50" r="47" class="cf"/><g class="ct">' + t + '</g>' +
      '<line x1="50" y1="50" x2="50" y2="26" class="hh" transform="rotate(' + ha + ' 50 50)"/><line x1="50" y1="50" x2="50" y2="14" class="mh" transform="rotate(' + ma + ' 50 50)"/><circle cx="50" cy="50" r="3.5" class="cc"/></svg>';
  }
  var MULTI = { tabla: 1, cloze: 1, cruci: 1, elige: 1 };
  function multiSpec(it) {
    if (it.t === 'elige') return eligeParts(it.texto).filter(function (p) { return p.gap; }).map(function (p) { return p.a; });
    if (it.t === 'tabla') return it.rows.map(function (r) { return arr(r[1]); });
    if (it.t === 'cloze') return clozeParts(it.texto).filter(function (p) { return p.gap; }).map(function (p) { return p.a; });
    return it.clues.map(function (c) { return arr(c.a); });
  }

  function renderItems(body, b, d, key) {
    var serio = b.modo === 'serio';
    var items = b.items.map(normItem);
    var real = items.filter(function (it) { return it.t !== 'h'; }).length;
    var answers = items.map(function () { return null; });
    var results = items.map(function () { return null; });   // true/false
    var h = '', n = 0, prevQ = null;
    if (serio) h += '<p class="timer" id="timer"></p><p><button class="btn btn-primary" id="startExam">Sınavı başlat</button></p>';
    h += '<div id="qwrap"' + (serio ? ' hidden' : '') + '>';
    items.forEach(function (it, j) {
      if (it.t === 'h') { prevQ = null; h += '<h3 class="sec">' + esc(it.q) + '</h3>'; return; }
      n++;
      var qtxt = it.q === prevQ && DEFQ[b.items[j].t] === it.q ? '' : (it.q || '');
      prevQ = it.q;
      h += '<div class="q" data-j="' + j + '">' + (it.scene ? '<div class="scene" aria-hidden="true">' + esc(it.scene) + '</div>' : '') +
        '<div class="qt">' + (serio ? '' : '<span class="qn">' + n + '</span>') + esc(qtxt) + '</div><div class="qa"></div></div>';
    });
    h += '</div><div id="result"></div>';
    body.innerHTML = h;

    items.forEach(function (it, j) { if (it.t !== 'h') buildItem($('.q[data-j="' + j + '"] .qa', body), it, j); });

    if (!serio) {
      var fin = document.createElement('p'); fin.innerHTML = '<button class="btn" id="score">Sonucu gör</button>';
      body.appendChild(fin);
      $('#score', body).onclick = function () { showScore(false); };
    } else {
      $('#startExam', body).onclick = function () {
        $('#qwrap', body).hidden = false; this.parentNode.remove();
        var end = Date.now() + b.minutos * 60000;
        var fin = document.createElement('p'); fin.innerHTML = '<button class="btn btn-primary" id="submitExam">Sınavı bitir ve gönder</button>';
        body.appendChild(fin);
        $('#submitExam', body).onclick = function () { if (confirm('Sınavı bitirmek istediğine emin misin?')) finishExam(); };
        timerId = setInterval(function () {
          var left = Math.max(0, end - Date.now()), m = Math.floor(left / 60000), s = Math.floor(left % 60000 / 1000);
          var t = $('#timer'); if (t) t.textContent = '⏱ ' + m + ':' + String(s).padStart(2, '0');
          if (!left) { stopTimer(); finishExam(); }
        }, 500);
      };
    }

    function finishExam() {
      stopTimer();
      items.forEach(function (it, j) { if (it.t !== 'h') grade(it, j); });
      var sb = $('#submitExam'); if (sb) sb.parentNode.remove();
      showScore(true);
    }
    function showScore() {
      var ok = results.filter(function (r) { return r === true; }).length;
      var total = real;
      var sc = S.scores[key] || { best: 0, total: total };
      if (serio && sc.first === undefined) { sc.first = ok; sc.date = today(); }
      sc.best = Math.max(sc.best || 0, ok); sc.total = total; S.scores[key] = sc; save();
      var pct = Math.round(100 * ok / total);
      var msg = pct >= 90 ? '¡Excelente! 🌟' : pct >= 70 ? '¡Muy bien! 👏' : pct >= 50 ? 'İyi gidiyorsun, hatalarını tekrar et 💪' : 'Dersi bir kez daha oku ve tekrar dene — bu çok normal 🌱';
      var pic = serio ? (pct >= 60 ? 'examen.webp' : 'gatos-piensan.webp') : pct >= 80 ? 'gatos-celebran.webp' : pct >= 50 ? 'gatos-animan.webp' : 'gatos-piensan.webp';
      if (serio && pct >= 60 && sc.date === today() && sc.first === ok) celebrate('examen.webp', '¡Aprobado' + (NAME() ? ', ' + NAME() : '') + '!', 'Haftalık sınavı geçtin: ' + ok + ' / ' + total + ' 🏅 ' + SOL() + ' ve ' + LUNA() + ' dans ediyor!', '¡Olé!');
      $('#result', body).innerHTML = '<div class="score"><img src="img/' + pic + '" alt=""><div class="big">' + ok + ' / ' + total + '</div><p>' + msg + '</p>' +
        (serio ? '<p class="meta">Resmî not: ' + sc.first + ' / ' + total + (sc.date ? ' (' + sc.date + ')' : '') + '. Tekrar edebilirsin ama ilk not kayıtlı kalır.</p>' : '') + '</div>';
      $('#result', body).scrollIntoView({ behavior: 'smooth', block: 'center' });
    }

    function qel(j) { return $('.q[data-j="' + j + '"]', body); }
    function feedback(j, ok, it, extra, noCorr) {
      results[j] = ok;
      if (serio && timerId) return; // sin feedback durante el examen
      var q = qel(j);
      var old = $('.fb', q); if (old) old.remove();
      var f = document.createElement('div');
      f.className = 'fb ' + (ok ? 'ok' : 'ko');
      var corr = it.t === 'choice' ? it.opts[it.a] : (it.t === 'order' ? it.a : (it.a && it.a[0]));
      f.innerHTML = '<img src="img/' + (ok ? 'gatos-animan' : 'gatos-piensan') + '.webp" alt="" width="54" height="54"><span class="fbt"><span class="who">' +
        esc(ok ? '☀️ ' + SOL() + ': ' + pick(['¡Muy bien' + (NAME() ? ', ' + NAME() : '') + '!', '¡Perfecto!', '¡Eso es!', '¡Genial!', '¡Olé!']) : '🌙 ' + LUNA() + ': ' + pick(['Casi…', 'No pasa nada ♥', 'Tranquila, bir daha bak', 'Uy, casi casi'])) + '</span>' +
        (ok ? '' : (noCorr ? '' : 'Doğru cevap: <b>' + esc(corr) + '</b>. ')) + (extra || '') + (it.exp ? ' ' + esc(it.exp) : '') + '</span>';
      q.appendChild(f);
    }
    function mark(el, good) { if (!el) return; el.classList.remove('right', 'wrong'); el.classList.add(good ? 'right' : 'wrong'); }

    function grade(it, j) {
      var a = answers[j], q = qel(j);
      if (it.t === 'choice') { markChoice(j, it); feedback(j, a === it.a, it); return; }
      if (it.t === 'match') { feedback(j, a === true, it); return; }
      if (it.t === 'marca') {
        var tk = marcaToks(it.texto), selm = a || [], badM = 0, want = [];
        tk.forEach(function (x, m) { var on = selm.indexOf(m) >= 0, el = q.querySelector('.mk[data-m="' + m + '"]'); if (x.hit) want.push(x.w); if (on !== x.hit) badM++; if (el) { el.classList.remove('right', 'wrong', 'miss'); if (on) el.classList.add(x.hit ? 'right' : 'wrong'); else if (x.hit) el.classList.add('miss'); } });
        feedback(j, !badM, it, badM ? 'Doğrusu: <b>' + want.map(esc).join(' · ') + '</b>.' : '', true);
        return;
      }
      if (it.t === 'chat') {
        var stp = it.lineas.filter(function (l) { return l.opts; }), cs = a || [];
        var okC = stp.every(function (l, m) { return cs[m] === l.a; });
        feedback(j, okC, it, okC ? '' : 'Doğrusu: <b>' + stp.map(function (l) { return esc(l.opts[l.a]); }).join(' → ') + '</b>.', true);
        return;
      }
      if (it.t === 'order') { var r = check(a || '', [it.a]); feedback(j, r !== 'mal', it, r === 'acento' ? 'Aksanlara dikkat.' : ''); return; }
      if (MULTI[it.t]) {
        var spec = multiSpec(it), vals = a || [], bad = [], ins = q.querySelectorAll('.mi');
        spec.forEach(function (ans, m) {
          var res = check(vals[m] || '', ans, it.estricto);
          mark(ins[m], res !== 'mal');
          if (res === 'mal') bad.push(it.t === 'tabla' ? it.rows[m][0] + ' → ' + ans[0] : ans[0]);
        });
        var okM = !bad.length;
        feedback(j, okM, it, okM ? (it.oculta ? '🔎 Gizli kelime: <b>' + esc(it.oculta) + '</b>' + (it.oculta_tr ? ' = ' + esc(it.oculta_tr) : '') + '.' : '')
          : 'Doğrusu: <b>' + bad.map(esc).join(' · ') + '</b>.', true);
        return;
      }
      if (it.t === 'dialogo') {
        var seq = a || [];
        var okD = seq.length === it.lineas.length && seq.every(function (k, m) { return k === m; });
        q.querySelectorAll('.dlg-built .chip').forEach(function (c, m) { mark(c, seq[m] === m); });
        feedback(j, okD, it, okD ? '' : 'Doğru sıra:<ol class="dlg-sol">' + it.lineas.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ol>', true);
        return;
      }
      if (it.t === 'clasifica') {
        var ch = a || [], badC = [];
        it.words.forEach(function (w, m) {
          var good = ch[m] === w[1];
          mark(q.querySelector('.cls-row[data-m="' + m + '"]'), good);
          if (!good) badC.push(w[0] + ' → ' + it.cats[w[1]]);
        });
        feedback(j, !badC.length, it, badC.length ? 'Doğrusu: <b>' + badC.map(esc).join(' · ') + '</b>.' : '', true);
        return;
      }
      // fill / translate / dictado / corrige
      var res2 = check(a || '', it.a, it.estricto);
      mark($('input', q), res2 !== 'mal');
      feedback(j, res2 !== 'mal', it, res2 === 'acento' ? '⚠️ Aksan işaretini unutma: <b>' + esc(it.a[0]) + '</b>.' : '');
    }
    function markChoice(j, it) {
      var opts = body.querySelectorAll('.q[data-j="' + j + '"] .opt');
      opts.forEach(function (o, k) { o.classList.remove('right', 'wrong'); if (k === it.a) o.classList.add('right'); else if (k === answers[j]) o.classList.add('wrong'); });
    }
    function ckBtn() { return '<button type="button" class="btn btn-small ck">' + (serio ? 'Kaydet' : 'Kontrol') + '</button>'; }
    function onCk(root, it, j, read) {
      $('.ck', root).onclick = function () { read(); if (serio) this.textContent = 'Kaydedildi'; else grade(it, j); };
    }

    function buildItem(root, it, j) {
      if (it.t === 'choice') {
        root.innerHTML = (it.audio ? '<p class="listen">' + spk(it.audio) + ' <button type="button" class="speak" data-say="' + esc(it.audio) + '" data-slow aria-label="Yavaş dinle">🐢</button> <button type="button" class="btn btn-small showtxt">yazıyı göster</button><span class="ltxt" hidden>' + esc(it.audio) + '</span></p>' : '') + '<div class="opts">' + it.opts.map(function (o, k) { return '<button type="button" class="opt" data-k="' + k + '">' + esc(o) + '</button>'; }).join('') + '</div>';
        var stx = $('.showtxt', root); if (stx) stx.onclick = function () { this.remove(); $('.ltxt', root).hidden = false; };
        root.querySelectorAll('.opt').forEach(function (o) {
          o.onclick = function () {
            answers[j] = +o.getAttribute('data-k');
            if (serio) { root.querySelectorAll('.opt').forEach(function (x) { x.classList.remove('sel'); }); o.classList.add('sel'); }
            else grade(it, j);
          };
        });
        return;
      }
      if (it.t === 'fill' || it.t === 'translate' || it.t === 'dictado' || it.t === 'corrige') {
        root.innerHTML = (it.clock ? clockSvg(it.clock[0], it.clock[1]) : '') + (it.t === 'dictado' ? '<p>' + spk(it.es) + ' <button type="button" class="speak" data-say="' + esc(it.es) + '" data-slow aria-label="Yavaş dinle">🐢</button></p>' : '') +
          (it.t === 'corrige' ? '<p class="wrongline">' + esc(it.frase) + '</p>' : '') +
          '<div class="qin"><input type="text" autocomplete="off" autocapitalize="off" spellcheck="false" lang="es">' + ckBtn() + '</div>';
        var inp = $('input', root);
        if (it.t === 'corrige') inp.value = it.frase;
        var read = function () { answers[j] = inp.value; };
        onCk(root, it, j, read);
        inp.addEventListener('keydown', function (e) { if (e.key === 'Enter') $('.ck', root).click(); });
        if (serio) inp.addEventListener('input', read);
        return;
      }
      if (MULTI[it.t]) {
        var inAttr = 'type="text" class="mi" autocomplete="off" autocapitalize="off" spellcheck="false" lang="es"';
        if (it.t === 'tabla') {
          root.innerHTML = '<table class="tbl">' + (it.cols ? '<tr><th>' + esc(it.cols[0]) + '</th><th>' + esc(it.cols[1]) + '</th></tr>' : '') +
            it.rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td><input ' + inAttr + '></td></tr>'; }).join('') + '</table>' + ckBtn();
        } else if (it.t === 'elige') {
          root.innerHTML = '<p class="cloze">' + eligeParts(it.texto).map(function (p) {
            return p.gap ? '<select class="mi"><option value="">…</option>' + shuffle(p.opts).map(function (o) { return '<option>' + esc(o) + '</option>'; }).join('') + '</select>' : esc(p.s);
          }).join('') + '</p>' + ckBtn();
        } else if (it.t === 'cloze') {
          root.innerHTML = '<p class="cloze">' + clozeParts(it.texto).map(function (p) {
            return p.gap ? '<input ' + inAttr + ' size="' + Math.max(4, p.a[0].length + 1) + '">' : esc(p.s);
          }).join('') + '</p>' + ckBtn();
        } else {
          root.innerHTML = '<div class="cru">' + it.clues.map(function (c, m) {
            var a0 = arr(c.a)[0];
            return '<label class="cru-row"><span class="cru-n">' + (m + 1) + '</span><span class="cru-q">' + esc(c.q) + ' <small>(' + a0.length + ')</small></span><input ' + inAttr + ' maxlength="' + (a0.length + 4) + '"></label>';
          }).join('') + '</div>' + ckBtn();
        }
        var ins = root.querySelectorAll('.mi');
        var readM = function () { answers[j] = Array.prototype.map.call(ins, function (x) { return x.value; }); };
        ins.forEach(function (x) { x.addEventListener('input', readM); x.addEventListener('change', readM); });
        onCk(root, it, j, readM);
        return;
      }
      if (it.t === 'dialogo') {
        var pool = shuffle(it.lineas.map(function (s, k) { return { s: s, k: k }; }));
        var built = [];
        var drawD = function () {
          root.innerHTML = '<ol class="dlg-built">' + built.map(function (x, m) { return '<li><button type="button" class="chip line" data-m="' + m + '">' + esc(x.s) + '</button></li>'; }).join('') + '</ol>' +
            '<div class="dlg-pool">' + pool.filter(function (x) { return built.indexOf(x) < 0; }).map(function (x) { return '<button type="button" class="chip line" data-k="' + x.k + '">' + esc(x.s) + '</button>'; }).join('') + '</div>' + ckBtn();
          root.querySelectorAll('.dlg-pool .chip').forEach(function (c) { c.onclick = function () { built.push(pool.find(function (x) { return x.k === +c.getAttribute('data-k'); })); drawD(); }; });
          root.querySelectorAll('.dlg-built .chip').forEach(function (c) { c.onclick = function () { built.splice(+c.getAttribute('data-m'), 1); drawD(); }; });
          onCk(root, it, j, function () { answers[j] = built.map(function (x) { return x.k; }); });
        };
        drawD();
        return;
      }
      if (it.t === 'clasifica') {
        var chosen = [];
        var order = shuffle(it.words.map(function (w, m) { return m; }));
        root.innerHTML = '<div class="cls">' + order.map(function (m) {
          return '<div class="cls-row" data-m="' + m + '"><span class="cls-w">' + esc(it.words[m][0]) + '</span><span class="seg">' +
            it.cats.map(function (c, ci) { return '<button type="button" data-c="' + ci + '">' + esc(c) + '</button>'; }).join('') + '</span></div>';
        }).join('') + '</div>' + ckBtn();
        root.querySelectorAll('.cls-row').forEach(function (row) {
          var m = +row.getAttribute('data-m');
          row.querySelectorAll('[data-c]').forEach(function (bt) {
            bt.onclick = function () {
              chosen[m] = +bt.getAttribute('data-c');
              row.querySelectorAll('[data-c]').forEach(function (x) { x.classList.toggle('sel', x === bt); });
              answers[j] = chosen.slice();
            };
          });
        });
        onCk(root, it, j, function () { answers[j] = chosen.slice(); });
        return;
      }
      if (it.t === 'marca') {
        var on = [];
        root.innerHTML = '<p class="marca">' + marcaToks(it.texto).map(function (x, m) { return '<button type="button" class="mk" data-m="' + m + '">' + esc(x.w) + '</button>'; }).join(' ') + '</p>' + ckBtn();
        root.querySelectorAll('.mk').forEach(function (bt) {
          bt.onclick = function () { var m = +bt.getAttribute('data-m'), k = on.indexOf(m); if (k < 0) on.push(m); else on.splice(k, 1); bt.classList.toggle('sel', k < 0); answers[j] = on.slice(); };
        });
        onCk(root, it, j, function () { answers[j] = on.slice(); });
        return;
      }
      if (it.t === 'chat') {
        var picks = [];
        var drawC = function () {
          var h = '<div class="chat">', st = 0, stop = false;
          it.lineas.forEach(function (l) {
            if (stop) return;
            if (!l.opts) { h += '<div class="bub them"><b>' + esc(l.who || '') + '</b>' + esc(l.es) + spk(l.es) + '</div>'; return; }
            var p = picks[st];
            if (p === undefined) {
              h += '<div class="bub-opts" data-st="' + st + '">' + shuffle(l.opts.map(function (o, k) { return k; })).map(function (k) { return '<button type="button" class="opt" data-k="' + k + '">' + esc(l.opts[k]) + '</button>'; }).join('') + '</div>';
              stop = true;
            } else h += '<div class="bub me' + (serio ? '' : (p === l.a ? ' right' : ' wrong')) + '">' + esc(l.opts[p]) + '</div>';
            st++;
          });
          root.innerHTML = h + '</div>';
          root.querySelectorAll('.bub-opts .opt').forEach(function (o) {
            o.onclick = function () {
              picks.push(+o.getAttribute('data-k')); answers[j] = picks.slice(); drawC();
              var nst = it.lineas.filter(function (l) { return l.opts; }).length;
              if (picks.length === nst && !serio) grade(it, j);
            };
          });
        };
        drawC();
        return;
      }
      if (it.t === 'order') {
        var poolO = shuffle(it.words.map(function (w, k) { return { w: w, k: k }; }));
        var builtO = [];
        var draw = function () {
          root.innerHTML = '<div class="built">' + builtO.map(function (x, m) { return '<button type="button" class="chip" data-n="' + m + '">' + esc(x.w) + '</button>'; }).join('') + '</div>' +
            '<div class="chips">' + poolO.map(function (x) { var used = builtO.indexOf(x) >= 0; return '<button type="button" class="chip' + (used ? ' used' : '') + '" data-k="' + x.k + '"' + (used ? ' disabled' : '') + '>' + esc(x.w) + '</button>'; }).join('') + '</div>' + ckBtn();
          root.querySelectorAll('.chips .chip').forEach(function (c) { c.onclick = function () { builtO.push(poolO.find(function (x) { return x.k === +c.getAttribute('data-k'); })); draw(); }; });
          root.querySelectorAll('.built .chip').forEach(function (c) { c.onclick = function () { builtO.splice(+c.getAttribute('data-n'), 1); draw(); }; });
          onCk(root, it, j, function () { answers[j] = builtO.map(function (x) { return x.w; }).join(it.sep !== undefined ? it.sep : ' '); });
        };
        draw();
        return;
      }
      if (it.t === 'match') {
        var left = it.pairs.map(function (p, k) { return { s: p[0], k: k }; });
        var right = shuffle(it.pairs.map(function (p, k) { return { s: p[1], k: k }; }));
        var sel = null, paired = {}, errors = 0;
        var drawM = function () {
          root.innerHTML = '<div class="match"><div class="chips" style="flex-direction:column">' + left.map(function (x) { return '<button type="button" class="chip' + (paired[x.k] ? ' paired' : '') + (sel === x.k ? ' sel' : '') + '" data-l="' + x.k + '">' + esc(x.s) + '</button>'; }).join('') +
            '</div><div class="chips" style="flex-direction:column">' + right.map(function (x) { return '<button type="button" class="chip' + (paired[x.k] ? ' paired' : '') + '" data-r="' + x.k + '">' + esc(x.s) + '</button>'; }).join('') + '</div></div>';
          root.querySelectorAll('[data-l]').forEach(function (c) { c.onclick = function () { if (!paired[+c.getAttribute('data-l')]) { sel = +c.getAttribute('data-l'); drawM(); speak(left[sel].s); } }; });
          root.querySelectorAll('[data-r]').forEach(function (c) {
            c.onclick = function () {
              if (sel === null) return;
              var k = +c.getAttribute('data-r');
              if (k === sel) { paired[k] = true; sel = null; } else { errors++; c.classList.add('wrong'); setTimeout(drawM, 400); return; }
              drawM();
              if (Object.keys(paired).length === it.pairs.length) { answers[j] = errors === 0; if (serio) results[j] = answers[j]; else feedback(j, true, it, errors ? '(' + errors + ' hata ile)' : ''); }
            };
          });
        };
        drawM();
      }
    }
  }

  /* ---------------- progreso y copia de seguridad ---------------- */
  function backupDue() { var last = S.backup || S.days[0] || today(); return S.days.length >= 3 && addDays(last, 7) <= today(); }
  function downloadBackup() {
    var blob = new Blob([JSON.stringify({ app: 'aula', v: 1, fecha: today(), estado: S }, null, 1)], { type: 'application/json' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'aula-ilerleme-' + today() + '.json';
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 2000);
    S.backup = today(); save(); toast('İlerleme indirildi 💾 Dosyayı sakla');
    route();
  }
  function loadBackup(file) {
    var r = new FileReader();
    r.onload = function () {
      try {
        var j = JSON.parse(r.result);
        if (!j || j.app !== 'aula' || !j.estado || !j.estado.done) throw new Error('x');
        var nf = Object.keys(j.estado.done).length, nh = Object.keys(S.done).length;
        var NL = String.fromCharCode(10);
        if (!confirm('Bu ilerleme dosyası yüklensin mi?' + NL + NL + 'Dosya: ' + j.fecha + ' · ' + nf + ' blok' + NL + 'Bu cihaz: ' + nh + ' blok' +
          (nf < nh ? NL + NL + '⚠️ Dosyada bu cihazdakinden DAHA AZ ilerleme var!' : '') + NL + NL + 'Bu cihazdaki ilerlemenin yerine geçer.')) return;
        localStorage.setItem(STATE_STORE, JSON.stringify(j.estado));
        S = loadState(); toast('İlerleme yüklendi ✓ Kaldığın yerden devam!'); route();
      } catch (e) { toast('Bu dosya bir Aula ilerleme dosyası değil'); }
    };
    r.readAsText(file);
  }
  document.addEventListener('click', function (e) {
    if (e.target.closest('[data-backup]')) downloadBackup();
    if (e.target.closest('[data-restore]')) {
      var f = document.createElement('input'); f.type = 'file'; f.accept = '.json,application/json';
      f.onchange = function () { if (f.files[0]) loadBackup(f.files[0]); };
      f.click();
    }
  });
  if (navigator.storage && navigator.storage.persist) { try { navigator.storage.persist(); } catch (e) {} }

  function progreso() {
    var h = header() + '<p class="meta"><a href="#/">‹ Ana sayfa</a></p><section class="panel"><h2>İlerleme · Progreso</h2>' +
      '<p class="meta">Aktif gün: <b>' + S.days.length + '</b> · Seri: <b>' + streak() + '</b> · Kart: <b>' + Object.keys(S.srs).length + '</b> · Son yedek: <b>' + (S.backup || '—') + '</b></p>' +
      '<p class="bk"><button class="btn btn-small btn-primary" data-backup>💾 İlerlemeyi indir</button> <button class="btn btn-small" data-restore>📂 İlerlemeyi yükle</button></p>';
    var avail = allDays().filter(function (d) { return d.data; });
    var nextD = avail.find(function (d) { return !dayDone(d); }) || avail[avail.length - 1];
    h += '<div class="task skipbox"><h3>⏩ İlerlemen mi kayboldu?</h3><p>Yedeğin yoksa sorun değil: kaldığın günü seç. Ondan önceki bütün günler “tamamlandı” sayılır ve kelimeleri tekrar kartlarına eklenir.</p>' +
      '<p><label>Kaldığım gün: <select id="skipSel">' + avail.map(function (d) {
        return '<option value="' + d.id + '"' + (d.id === nextD.id ? ' selected' : '') + '>' + d.w + '. hafta, ' + (d.i + 1) + '. gün — ' + esc(d.data.titulo_tr) + '</option>';
      }).join('') + '</select></label> <button class="btn btn-small btn-primary" data-skipuntil>Buradan devam et →</button></p>' +
      (Object.keys(S.skip).length ? '<p class="meta">⏩ işaretli bloklar atlandı. <button class="btn btn-small" data-unskip>Atlamaları geri al</button></p>' : '') + '</div>';
    allDays().filter(function (d) { return d.data; }).forEach(function (d) {
      var rows = '';
      d.data.bloques.forEach(function (b, i) {
        var key = d.id + ':' + i, sc = S.scores[key] || S.scores[key + ':q'];
        var txt = Object.keys(S.notes).filter(function (k) { return k.indexOf(key + ':') === 0 && S.notes[k].trim(); }).map(function (k) { return '<p class="ptxt">' + esc(S.notes[k]) + '</p>'; }).join('');
        if (!S.done[key] && !sc && !txt) return;
        rows += '<tr><td>' + (S.skip[key] ? '⏩' : S.done[key] ? '✓' : '·') + '</td><td>' + esc(b.titulo) + (txt ? '<details><summary>Yazdıkları</summary>' + txt + '</details>' : '') + '</td><td>' + esc(scoreTxt(sc)) + '</td></tr>';
      });
      if (rows) h += '<h3>' + d.w + '. hafta · ' + (d.i + 1) + '. gün — ' + esc(d.data.titulo_es) + '</h3><table class="prog">' + rows + '</table>';
    });
    app.innerHTML = h + '</section>';
  }
})();
