/* KURAKIT AR - kamera HP + panel blueprint & behind the scene yang melayang.
   Tanpa library luar: pakai CSS 3D + sensor gerak (gyroscope). */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const KID = new URLSearchParams(location.search).get('k');
  const RAD = 1100;          // jarak panel dari pengguna (px)
  const SPACING = 34;        // jarak antar panel (derajat)
  const PER_ROW = 8;

  let DATA = null, K = null, BASE = '', PANELS = [];
  let arOn = false, sensorOn = false, camStream = null;
  const ang = { a: 0, b: 90, g: 0 };
  let yaw = 0, pitch = 0;               // geser manual
  let Rc = null;                         // rotasi yang sudah dihaluskan
  let needRef = true, h0 = 0, el0 = 0, t0 = 0;
  let nodes = [], focusIdx = -1, raf = 0;
  const audio = new Audio();
  let audioBtns = [];

  /* ---------- util ---------- */
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
  function show(id) { ['intro', 'ar', 'list'].forEach((s) => $('#' + s).classList.toggle('hidden', s !== id)); }
  let toastT;
  function toast(t, ms) {
    const el = $('#toast'); el.textContent = t; el.classList.remove('hidden');
    clearTimeout(toastT); toastT = setTimeout(() => el.classList.add('hidden'), ms || 4000);
  }

  /* ---------- data ---------- */
  async function load() {
    try {
      const r = await fetch('data/karya.json?v=' + Date.now());
      DATA = await r.json();
    } catch (e) { $('#introTitle').textContent = 'Halaman belum bisa dimuat'; return; }
    const ev = (DATA.acara && DATA.acara.nama) || 'KURAKIT';
    K = (DATA.karya || []).find((x) => x.id === KID);
    if (!K) {
      if (!KID) { location.replace('index.html'); return; }
      $('#introTitle').textContent = 'Karya tidak ditemukan';
      $('#introMaker').innerHTML = '<a href="index.html">Lihat semua karya</a>';
      return;
    }
    BASE = 'karya/' + K.id + '/';
    document.title = K.judul + ' · ' + ev;
    $('#introEvent').textContent = ev;
    $('#introTitle').textContent = K.judul;
    $('#introMaker').textContent = [K.pembuat, K.kelas].filter(Boolean).join(' · ');
    $('#hudTitle').textContent = K.judul;
    buildPanelsData();
    $('#btnAR').disabled = false; $('#btnList').disabled = false;
  }

  function buildPanelsData() {
    PANELS = [{ tipe: 'info' }];
    (K.blueprint || []).forEach((b) => PANELS.push({ tipe: 'blueprint', src: BASE + enc(b.file), ket: b.ket || '' }));
    (K.bts || []).forEach((b) => PANELS.push({
      tipe: b.jenis === 'video' ? 'video' : 'foto', src: BASE + enc(b.file),
      poster: b.poster ? BASE + enc(b.poster) : '', ket: b.ket || ''
    }));
  }
  const TAG = { info: ['info', 'KARYA'], blueprint: ['blueprint', 'BLUEPRINT'], foto: ['bts', 'BEHIND THE SCENE'], video: ['bts', 'BEHIND THE SCENE · VIDEO'] };

  /* ---------- narasi audio ---------- */
  function narasiButton() {
    if (!K.narasi) return null;
    const b = document.createElement('button');
    b.className = 'audiobtn'; b.textContent = '🔊 Dengarkan cerita';
    b.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!audio.src || !audio.src.endsWith(enc(BASE + K.narasi))) audio.src = BASE + enc(K.narasi);
      if (audio.paused) audio.play().catch(() => toast('Suara tidak bisa diputar')); else audio.pause();
    });
    audioBtns.push(b);
    return b;
  }
  audio.addEventListener('play', () => audioBtns.forEach((b) => (b.textContent = '⏸ Hentikan suara')));
  audio.addEventListener('pause', () => audioBtns.forEach((b) => (b.textContent = '🔊 Dengarkan cerita')));
  audio.addEventListener('ended', () => audioBtns.forEach((b) => (b.textContent = '🔊 Dengarkan cerita')));

  /* ---------- panel di dunia AR ---------- */
  function panelEl(p) {
    const el = document.createElement('div');
    el.className = 'panel';
    const [cls, label] = TAG[p.tipe];
    if (p.tipe === 'info') {
      el.innerHTML = '<span class="tag ' + cls + '">' + label + '</span><h3>' + esc(K.judul) + '</h3><p class="by">' +
        esc([K.pembuat, K.kelas].filter(Boolean).join(' · ')) + '</p>' +
        (K.cerita ? '<p class="story">' + esc(K.cerita) + '</p>' : '') +
        '<span class="go">Putar HP ke kanan ➜ lihat blueprint &amp; proses</span><div class="aud"></div>';
      const nb = narasiButton(); if (nb) el.querySelector('.aud').appendChild(nb);
      return el;
    }
    let media;
    if (p.tipe === 'video') {
      media = p.poster ? '<img alt="" src="' + p.poster + '">' : '<video muted preload="metadata" playsinline src="' + p.src + '#t=0.1" style="width:100%;pointer-events:none"></video>';
      media += '<div class="play">▶</div>';
    } else media = '<img alt="" src="' + p.src + '">';
    el.innerHTML = '<span class="tag ' + cls + '">' + label + '</span><div class="media">' + media + '</div>' +
      (p.ket ? '<p class="cap">' + esc(p.ket) + '</p>' : '') + '<span class="go">Ketuk untuk memperbesar</span>';
    el.addEventListener('click', () => { if (!dragged) openLightbox(p); });
    return el;
  }

  function buildWorld() {
    const w = $('#world'); w.innerHTML = ''; nodes = []; audioBtns = [];
    PANELS.forEach((p, i) => { const el = panelEl(p); w.appendChild(el); nodes.push({ el, nf: [0, 1, 0], p }); });
    const d = $('#dots'); d.innerHTML = PANELS.map(() => '<i></i>').join('');
  }

  function placePanels() {
    const D = Math.PI / 180;
    nodes.forEach((n, i) => {
      const row = Math.floor(i / PER_ROW), col = i % PER_ROW;
      const h = h0 + col * SPACING * D;
      const phi = Math.max(-1.0, Math.min(1.0, el0 + row * 30 * D));
      const sh = Math.sin(h), ch = Math.cos(h), sp = Math.sin(phi), cp = Math.cos(phi);
      const r = [ch, -sh, 0], nf = [cp * sh, cp * ch, sp];
      const dn = [sp * sh, sp * ch, -cp];
      const p = nf.map((v) => v * RAD);
      n.nf = nf;
      n.el.style.transform = 'matrix3d(' + [
        r[0], r[1], r[2], 0,
        dn[0], dn[1], dn[2], 0,
        -nf[0], -nf[1], -nf[2], 0,
        p[0], p[1], p[2], 1
      ].join(',') + ') translate(-50%,-50%)';
    });
  }

  /* ---------- matriks rotasi ---------- */
  function rotFrom(aD, bD, gD, scrD) {
    const d = Math.PI / 180, a = aD * d, b = bD * d, g = gD * d;
    const ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b), cg = Math.cos(g), sg = Math.sin(g);
    const R = [
      ca * cg - sa * sb * sg, -cb * sa, cg * sa * sb + ca * sg,
      cg * sa + ca * sb * sg, ca * cb, sa * sg - ca * cg * sb,
      -cb * sg, sb, cb * cg
    ];
    if (!scrD) return R;
    const t = -scrD * d, c = Math.cos(t), s = Math.sin(t);       // R * Rz(-layar)
    const Z = [c, -s, 0, s, c, 0, 0, 0, 1], O = new Array(9).fill(0);
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) O[i * 3 + j] += R[i * 3 + k] * Z[k * 3 + j];
    return O;
  }
  function smooth(A, B, t) {
    const R = A.map((v, i) => v + (B[i] - v) * t);
    const col = (j) => [R[j], R[3 + j], R[6 + j]];
    const nrm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const c0 = nrm(col(0)); let c1 = col(1); const k = dot(c1, c0);
    c1 = nrm([c1[0] - k * c0[0], c1[1] - k * c0[1], c1[2] - k * c0[2]]);
    const c2 = [c0[1] * c1[2] - c0[2] * c1[1], c0[2] * c1[0] - c0[0] * c1[2], c0[0] * c1[1] - c0[1] * c1[0]];
    return [c0[0], c1[0], c2[0], c0[1], c1[1], c2[1], c0[2], c1[2], c2[2]];
  }
  const screenAngle = () => (screen.orientation && typeof screen.orientation.angle === 'number') ? screen.orientation.angle : (window.orientation || 0);

  function setReference() {
    // arah kamera = R * (0,0,-1)
    let dx = -Rc[2], dy = -Rc[5], dz = -Rc[8];
    let hd = Math.atan2(dx, dy);
    if (Math.abs(dz) > 0.85) hd = Math.atan2(Rc[1], Rc[4]);       // HP menghadap ke bawah: pakai arah atas HP
    h0 = hd;
    el0 = 0;                                                     // dikunci sejajar pandangan mata
    placePanels(); needRef = false;
  }

  /* ---------- loop render ---------- */
  function loop() {
    if (!arOn) return;
    const a = (sensorOn ? ang.a : 0) - yaw;
    const b = (sensorOn ? ang.b : 90) + pitch;
    const g = sensorOn ? ang.g : 0;
    const Rt = rotFrom(a, b, g, screenAngle());
    Rc = Rc ? smooth(Rc, Rt, 0.35) : Rt;
    if (needRef && (sensorOn || performance.now() - t0 > 1300)) setReference();
    const P = Math.round(window.innerHeight * 0.87 * zoom);
    $('#stage').style.perspective = P + 'px';
    $('#world').style.transform = 'translateZ(' + P + 'px) matrix3d(' + [
      Rc[0], -Rc[1], Rc[2], 0,
      Rc[3], -Rc[4], Rc[5], 0,
      Rc[6], -Rc[7], Rc[8], 0,
      0, 0, 0, 1
    ].join(',') + ')';
    if (!needRef) updateFocus();
    raf = requestAnimationFrame(loop);
  }
  let zoom = 1;
  const clampZ = (z) => Math.max(1, Math.min(3.5, z));
  let lastLab = '';
  function setLabel(t) { if (t !== lastLab) { lastLab = t; $('#hudLabel').textContent = t; } }
  function updateFocus() {
    const d = [-Rc[2], -Rc[5], -Rc[8]];
    let best = -1, bd = 0.94;
    nodes.forEach((n, i) => { const v = d[0] * n.nf[0] + d[1] * n.nf[1] + d[2] * n.nf[2]; if (v > bd) { bd = v; best = i; } });
    if (best !== focusIdx) {
      focusIdx = best;
      nodes.forEach((n, i) => n.el.classList.toggle('focus', i === best));
      $('#dots').querySelectorAll('i').forEach((e, i) => e.classList.toggle('on', i === best));
    }
    if (best >= 0) {
      const p = PANELS[best];
      setLabel(p.tipe === 'info' ? 'Cerita karya' : TAG[p.tipe][1].replace('BEHIND THE SCENE', 'Behind the scene').replace('BLUEPRINT', 'Blueprint').replace('· VIDEO', '· video') + (p.ket ? ' — ' + p.ket : ''));
    } else if (d[2] < -0.42) setLabel('⬆ Angkat HP sejajar pandangan mata');
    else if (d[2] > 0.42) setLabel('⬇ Turunkan HP sejajar pandangan mata');
    else setLabel('Putar HP pelan-pelan ke kanan ➜');
  }

  /* ---------- mulai / berhenti AR ---------- */
  function onOrient(e) {
    if (e.alpha == null || e.beta == null) return;
    if (!sensorOn) Rc = null;
    sensorOn = true; ang.a = e.alpha; ang.b = e.beta; ang.g = e.gamma || 0;
  }
  async function startAR() {
    // izin sensor (iOS) harus diminta langsung dari ketukan
    let ok = true;
    if (typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function') {
      try { ok = (await DeviceOrientationEvent.requestPermission()) === 'granted'; } catch (e) { ok = false; }
    }
    show('ar'); t0 = performance.now(); arOn = true; sensorOn = false; Rc = null; needRef = true; yaw = 0; pitch = 0; focusIdx = -1; lastLab = ''; zoom = 1;
    buildWorld();
    $('#cam').classList.add('off');
    window.addEventListener('deviceorientation', onOrient);   // tetap dipasang; kalau ditolak, tidak ada data masuk
    startCam();
    cancelAnimationFrame(raf); raf = requestAnimationFrame(loop);
    toast('Cubit dua jari atau tombol ＋ − untuk zoom', 4500);
    setTimeout(() => {
      if (!sensorOn && arOn) toast('Sensor gerak tidak terbaca. Geser layar dengan jari untuk melihat sekeliling.', 6000);
    }, 1500);
  }
  async function startCam() {
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
      const v = $('#cam'); v.srcObject = camStream; v.classList.remove('off');
      v.play().catch(() => { });
    } catch (e) { toast('Kamera tidak bisa dibuka. AR tetap jalan dengan latar polos.', 6000); }
  }
  function stopAR() {
    arOn = false; cancelAnimationFrame(raf);
    window.removeEventListener('deviceorientation', onOrient);
    if (camStream) { camStream.getTracks().forEach((t) => t.stop()); camStream = null; }
    audio.pause();
  }

  /* ---------- geser manual, cubit zoom & ketuk ---------- */
  let dragged = false, down = null;
  const stage = $('#ar');
  const ptrs = new Map(); let pinch0 = null;
  const dist = () => { const [a, b] = [...ptrs.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const quietDrag = (ms) => setTimeout(() => (dragged = false), ms);
  stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.hud') || e.target.closest('#zoombar')) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 1) { down = { x: e.clientX, y: e.clientY, moved: false }; dragged = false; }
    else if (ptrs.size === 2) { down = null; dragged = true; pinch0 = { d: dist(), z: zoom }; }
  });
  stage.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size >= 2) { if (pinch0) zoom = clampZ(pinch0.z * dist() / pinch0.d); dragged = true; return; }
    if (!down || sensorOn) return;      // dengan sensor gerak: layar tidak bisa digeser, hanya zoom
    const dx = e.clientX - down.x, dy = e.clientY - down.y;
    if (!down.moved && Math.hypot(dx, dy) < 10) return;
    down.moved = true; dragged = true;
    yaw -= (dx * 0.18) / zoom; pitch += (dy * 0.18) / zoom;
    if (!sensorOn) pitch = Math.max(-80, Math.min(80, pitch));
    down.x = e.clientX; down.y = e.clientY;
  });
  const endPtr = (e) => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2) pinch0 = null;
    if (ptrs.size === 0) { down = null; quietDrag(60); } else { down = null; dragged = true; quietDrag(250); }
  };
  stage.addEventListener('pointerup', endPtr); stage.addEventListener('pointercancel', endPtr);
  stage.addEventListener('wheel', (e) => { e.preventDefault(); zoom = clampZ(zoom * (e.deltaY < 0 ? 1.12 : 0.89)); }, { passive: false });
  ['gesturestart', 'gesturechange'].forEach((n) => document.addEventListener(n, (e) => e.preventDefault()));   // cegah zoom halaman di iOS
  $('#zIn').addEventListener('click', () => { zoom = clampZ(zoom * 1.3); });
  $('#zOut').addEventListener('click', () => { zoom = clampZ(zoom / 1.3); });

  /* ---------- lightbox (zoom & geser) ---------- */
  const LB = { s: 1, x: 0, y: 0, img: null }; const lbp = new Map(); let lbPinch = null, lbPan = null, lastTap = 0;
  function lbApply() {
    const im = LB.img; if (!im) return;
    const mx = Math.max(0, (im.clientWidth * LB.s - $('#lbBody').clientWidth) / 2), my = Math.max(0, (im.clientHeight * LB.s - $('#lbBody').clientHeight) / 2);
    LB.x = Math.max(-mx, Math.min(mx, LB.x)); LB.y = Math.max(-my, Math.min(my, LB.y));
    if (LB.s <= 1.001) { LB.x = 0; LB.y = 0; }
    im.style.transform = 'translate(' + LB.x + 'px,' + LB.y + 'px) scale(' + LB.s + ')';
  }
  const lbDist = () => { const [a, b] = [...lbp.values()]; return Math.hypot(a.x - b.x, a.y - b.y) || 1; };
  const lbBody = $('#lbBody');
  lbBody.addEventListener('pointerdown', (e) => {
    if (!LB.img || e.target !== LB.img) return;
    lbp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lbp.size === 2) { lbPinch = { d: lbDist(), s: LB.s }; lbPan = null; }
    else { lbPan = { x: e.clientX, y: e.clientY }; const t = Date.now(); if (t - lastTap < 300) { LB.s = LB.s > 1.2 ? 1 : 2.5; lbApply(); } lastTap = t; }
  });
  lbBody.addEventListener('pointermove', (e) => {
    if (!lbp.has(e.pointerId)) return;
    lbp.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (lbp.size >= 2 && lbPinch) { LB.s = Math.max(1, Math.min(6, lbPinch.s * lbDist() / lbPinch.d)); lbApply(); }
    else if (lbPan && LB.s > 1) { LB.x += e.clientX - lbPan.x; LB.y += e.clientY - lbPan.y; lbPan = { x: e.clientX, y: e.clientY }; lbApply(); }
  });
  const lbEnd = (e) => { lbp.delete(e.pointerId); if (lbp.size < 2) lbPinch = null; lbPan = lbp.size === 1 ? { ...[...lbp.values()][0] } : null; };
  lbBody.addEventListener('pointerup', lbEnd); lbBody.addEventListener('pointercancel', lbEnd);
  lbBody.addEventListener('wheel', (e) => { if (!LB.img) return; e.preventDefault(); LB.s = Math.max(1, Math.min(6, LB.s * (e.deltaY < 0 ? 1.15 : 0.87))); lbApply(); }, { passive: false });

  function openLightbox(p) {
    const body = $('#lbBody'); body.innerHTML = ''; LB.s = 1; LB.x = 0; LB.y = 0; LB.img = null; lbp.clear();
    if (p.tipe === 'video') {
      const v = document.createElement('video');
      v.src = p.src; v.controls = true; v.playsInline = true; v.autoplay = true; if (p.poster) v.poster = p.poster;
      body.appendChild(v); v.play().catch(() => { });
    } else {
      const im = document.createElement('img'); im.src = p.src; im.alt = ''; im.draggable = false; LB.img = im;
      body.appendChild(im);
    }
    $('#lbCap').textContent = (p.ket || '') + (p.tipe !== 'video' ? (p.ket ? ' · ' : '') + 'cubit dua jari atau ketuk dua kali untuk zoom' : '');
    $('#lightbox').classList.remove('hidden');
  }
  function closeLightbox() {
    const v = $('#lbBody video'); if (v) v.pause();
    LB.img = null; $('#lbBody').innerHTML = ''; $('#lightbox').classList.add('hidden');
  }
  $('#lbClose').addEventListener('click', closeLightbox);

  /* ---------- tampilan daftar ---------- */
  function buildList() {
    audioBtns = [];
    $('#listEvent').textContent = (DATA.acara && DATA.acara.nama) || 'KURAKIT';
    $('#listTitle').textContent = K.judul;
    $('#listMaker').textContent = [K.pembuat, K.kelas].filter(Boolean).join(' · ');
    const body = $('#listBody'); body.innerHTML = '';
    PANELS.forEach((p) => {
      const c = document.createElement('div'); c.className = 'card';
      const [cls, label] = TAG[p.tipe];
      if (p.tipe === 'info') {
        c.innerHTML = '<span class="tag ' + cls + '">' + label + '</span>' + (K.cerita ? '<p>' + esc(K.cerita) + '</p>' : '<p>' + esc(K.judul) + '</p>') + '<div class="aud"></div>';
        const nb = narasiButton(); if (nb) c.querySelector('.aud').appendChild(nb);
      } else if (p.tipe === 'video') {
        c.innerHTML = '<span class="tag ' + cls + '">' + label + '</span><video controls playsinline preload="metadata" ' + (p.poster ? 'poster="' + p.poster + '"' : '') + ' src="' + p.src + '"></video>' + (p.ket ? '<p class="cap">' + esc(p.ket) + '</p>' : '');
      } else {
        c.innerHTML = '<span class="tag ' + cls + '">' + label + '</span><img alt="" src="' + p.src + '">' + (p.ket ? '<p class="cap">' + esc(p.ket) + '</p>' : '');
        c.querySelector('img').addEventListener('click', () => openLightbox(p));
      }
      body.appendChild(c);
    });
  }
  function toList() { stopAR(); buildList(); show('list'); $('#list').scrollTop = 0; }

  /* ---------- tombol ---------- */
  $('#btnAR').addEventListener('click', startAR);
  $('#btnList').addEventListener('click', toList);
  $('#btnToList').addEventListener('click', toList);
  $('#btnBackAR').addEventListener('click', () => { audio.pause(); show('intro'); });
  $('#btnClose').addEventListener('click', () => { stopAR(); show('intro'); });
  $('#btnCenter').addEventListener('click', () => { yaw = 0; pitch = 0; needRef = true; toast('Panel dipusatkan di depan Anda', 2000); });
  document.addEventListener('visibilitychange', () => { if (document.hidden) audio.pause(); });

  load();
})();
