/* Admin KURAKIT AR: tulis langsung ke folder situs lewat File System Access API (Chrome). */
(function () {
  'use strict';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const enc = (p) => p.split('/').map(encodeURIComponent).join('/');
  const rand = () => Math.random().toString(36).slice(2, 8);
  const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
  function view(id) { ['vConnect', 'vMain', 'vEdit', 'vPrint'].forEach((v) => $('#' + v).classList.toggle('hidden', v !== id)); window.scrollTo(0, 0); }
  let tt; function toast(t, ms) { const e = $('#toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(tt); tt = setTimeout(() => e.classList.add('hidden'), ms || 3500); }

  let root = null, DATA = { acara: {}, karya: [] }, ED = null;
  const urlCache = [];   // object URL yang perlu dibebaskan

  /* ---------- simpan akses folder (IndexedDB) ---------- */
  const idb = {
    open: () => new Promise((res, rej) => { const r = indexedDB.open('kurakit-admin', 1); r.onupgradeneeded = () => r.result.createObjectStore('kv'); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }),
    async get(k) { const db = await this.open(); return new Promise((res) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => res(null); }); },
    async set(k, v) { const db = await this.open(); return new Promise((res) => { const t = db.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, k); t.oncomplete = () => res(); t.onerror = () => res(); }); }
  };

  /* ---------- helper file ---------- */
  async function getDir(base, path, create) {
    let d = base;
    for (const part of path.split('/').filter(Boolean)) d = await d.getDirectoryHandle(part, { create: !!create });
    return d;
  }
  async function writeFile(dir, name, data) {
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    if (data instanceof Blob) await data.stream().pipeTo(w); else { await w.write(data); await w.close(); }
  }
  async function readFile(dir, name) { return (await dir.getFileHandle(name)).getFile(); }
  async function saveData() {
    const d = await getDir(root, 'data', true);
    await writeFile(d, 'karya.json', JSON.stringify(DATA, null, 2));
  }

  /* ---------- sambung folder ---------- */
  async function connect(handle) {
    $('#connErr').textContent = '';
    try {
      // cek isi folder
      try { await root_check(handle); } catch (e) { $('#connErr').textContent = 'Folder ini tidak berisi file situs (ar.html tidak ditemukan). Pilih folder yang berisi admin.html dan ar.html.'; return; }
      root = handle;
      try { const d = await getDir(root, 'data'); DATA = JSON.parse(await (await readFile(d, 'karya.json')).text()); }
      catch (e) { DATA = { acara: { nama: 'KURAKIT', sekolah: '', urlDasar: '' }, karya: [] }; }
      DATA.acara = DATA.acara || {}; DATA.karya = DATA.karya || [];
      await idb.set('root', handle);
      $('#folderName').textContent = '📁 ' + handle.name;
      renderMain(); view('vMain');
    } catch (e) { $('#connErr').textContent = 'Gagal membuka folder: ' + e.message; }
  }
  async function root_check(h) { await h.getFileHandle('ar.html'); }

  $('#btnPick').addEventListener('click', async () => {
    if (!window.showDirectoryPicker) { $('#connErr').textContent = 'Browser ini belum mendukung. Buka dengan Google Chrome di komputer.'; return; }
    try { const h = await window.showDirectoryPicker({ mode: 'readwrite', id: 'kurakit-site' }); await connect(h); }
    catch (e) { if (e.name !== 'AbortError') $('#connErr').textContent = 'Gagal: ' + e.message; }
  });
  (async function initResume() {
    if (!window.showDirectoryPicker) { $('#connErr').textContent = 'Browser ini belum mendukung. Buka dengan Google Chrome di komputer.'; return; }
    try {
      const h = await idb.get('root');
      if (!h) return;
      const b = $('#btnResume'); b.textContent = '↩ Lanjutkan dengan folder "' + h.name + '"'; b.classList.remove('hidden');
      b.addEventListener('click', async () => {
        try { if ((await h.requestPermission({ mode: 'readwrite' })) !== 'granted') { $('#connErr').textContent = 'Izin tidak diberikan.'; return; } await connect(h); }
        catch (e) { $('#connErr').textContent = 'Gagal: ' + e.message; }
      });
    } catch (e) { /* abaikan */ }
  })();

  /* ---------- daftar karya ---------- */
  async function thumbFor(k) {
    try {
      const dir = await getDir(root, 'karya/' + k.id);
      const f = (k.blueprint && k.blueprint[0] && k.blueprint[0].file) || (k.bts && k.bts[0] && (k.bts[0].poster || (k.bts[0].jenis !== 'video' && k.bts[0].file)));
      if (!f) return ''; const u = URL.createObjectURL(await readFile(dir, f)); urlCache.push(u); return u;
    } catch (e) { return ''; }
  }
  async function renderMain() {
    urlCache.splice(0).forEach((u) => URL.revokeObjectURL(u));
    $('#setNama').value = DATA.acara.nama || ''; $('#setSekolah').value = DATA.acara.sekolah || ''; $('#setUrl').value = DATA.acara.urlDasar || '';
    $('#count').textContent = DATA.karya.length ? '(' + DATA.karya.length + ')' : '';
    const L = $('#karyaList');
    if (!DATA.karya.length) { L.innerHTML = '<div class="empty">Belum ada karya.<br>Klik <b>＋ Karya baru</b> untuk mulai.</div>'; return; }
    L.innerHTML = '';
    for (const k of DATA.karya) {
      const th = await thumbFor(k);
      const c = document.createElement('div'); c.className = 'kcard';
      c.innerHTML = '<img alt="" src="' + th + '"><div class="info"><b>' + esc(k.judul) + (k.contoh ? '<span class="badge">CONTOH</span>' : '') + '</b><span>' +
        esc([k.pembuat, k.kelas].filter(Boolean).join(' · ') || '—') + ' · ' + (k.blueprint || []).length + ' blueprint · ' + (k.bts || []).length + ' behind the scene</span></div>' +
        '<div class="row"><button class="btn small" data-a="edit">Ubah</button><button class="btn small" data-a="qr">QR</button><button class="btn small" data-a="png">Unduh QR</button><button class="btn small danger" data-a="del">Hapus</button></div>';
      c.querySelector('[data-a=edit]').onclick = () => openEditor(k);
      c.querySelector('[data-a=qr]').onclick = () => openPrint([k]);
      c.querySelector('[data-a=png]').onclick = () => downloadQR(k);
      c.querySelector('[data-a=del]').onclick = () => delKarya(k);
      L.appendChild(c);
    }
  }
  $('#btnSaveSet').addEventListener('click', async () => {
    let u = $('#setUrl').value.trim(); if (u && !/^https?:\/\//i.test(u)) u = 'https://' + u; if (u && !u.endsWith('/')) u += '/';
    DATA.acara.nama = $('#setNama').value.trim() || 'KURAKIT'; DATA.acara.sekolah = $('#setSekolah').value.trim(); DATA.acara.urlDasar = u;
    $('#setUrl').value = u;
    try { await saveData(); toast('Pengaturan tersimpan'); } catch (e) { toast('Gagal menyimpan: ' + e.message); }
  });
  async function delKarya(k) {
    if (!confirm('Hapus karya "' + k.judul + '" beserta semua foto/videonya? Ini tidak bisa dibatalkan.')) return;
    try {
      try { const d = await getDir(root, 'karya'); await d.removeEntry(k.id, { recursive: true }); } catch (e) { /* folder mungkin tidak ada */ }
      DATA.karya = DATA.karya.filter((x) => x.id !== k.id); await saveData(); await renderMain(); toast('Karya dihapus');
    } catch (e) { toast('Gagal menghapus: ' + e.message); }
  }

  /* ---------- editor ---------- */
  $('#btnNew').addEventListener('click', () => openEditor(null));
  $('#btnBack').addEventListener('click', () => { if (confirm('Kembali tanpa menyimpan perubahan?')) { freeEd(); view('vMain'); } });
  function freeEd() { if (ED) { ED._urls.forEach((u) => URL.revokeObjectURL(u)); } ED = null; }

  async function loadThumb(dir, name) { try { const u = URL.createObjectURL(await readFile(dir, name)); ED._urls.push(u); return u; } catch (e) { return ''; } }
  async function openEditor(k) {
    freeEd();
    ED = { id: k ? k.id : null, _urls: [], narasi: null, blueprint: [], bts: [] };
    $('#editTitle').textContent = k ? 'Ubah karya' : 'Karya baru';
    $('#fJudul').value = k ? k.judul : ''; $('#fPembuat').value = k ? k.pembuat || '' : ''; $('#fKelas').value = k ? k.kelas || '' : ''; $('#fCerita').value = k ? k.cerita || '' : '';
    $('#saveMsg').textContent = '';
    if (k) {
      let dir = null; try { dir = await getDir(root, 'karya/' + k.id); } catch (e) { /* kosong */ }
      if (k.narasi) ED.narasi = { name: k.narasi };
      for (const b of k.blueprint || []) ED.blueprint.push({ name: b.file, ket: b.ket || '', thumb: dir ? await loadThumb(dir, b.file) : '' });
      for (const b of k.bts || []) ED.bts.push({ jenis: b.jenis, name: b.file, posterName: b.poster || '', ket: b.ket || '', thumb: dir ? await loadThumb(dir, b.jenis === 'video' ? (b.poster || b.file) : b.file) : '' });
    }
    renderNarasi(); renderItems(); view('vEdit');
  }
  function renderNarasi() {
    const r = $('#narasiRow');
    r.innerHTML = '';
    if (ED.narasi) {
      const s = document.createElement('span'); s.textContent = '🔊 ' + (ED.narasi.file ? ED.narasi.file.name : ED.narasi.name);
      const b = document.createElement('button'); b.className = 'btn small danger'; b.textContent = 'Hapus suara';
      b.onclick = () => { ED.narasi = null; renderNarasi(); };
      r.append(s, b);
    }
    $('#btnNarasi').textContent = ED.narasi ? 'Ganti file suara' : 'Pilih file suara';
  }
  $('#btnNarasi').onclick = () => $('#fNarasi').click();
  $('#fNarasi').onchange = (e) => { const f = e.target.files[0]; if (f) { ED.narasi = { file: f }; renderNarasi(); } e.target.value = ''; };

  function itemRow(list, i) {
    const it = list[i];
    const d = document.createElement('div'); d.className = 'item';
    const isVid = it.jenis === 'video';
    const size = it.file ? it.file.size : 0;
    const warn = isVid && size > 40 * 1048576;
    const mov = it.file && /\.mov$/i.test(it.file.name);
    d.innerHTML = '<div class="th">' + (it.thumb ? '<img alt="" src="' + it.thumb + '">' : '') + (isVid ? '<i>▶ video</i>' : '') + '</div>' +
      '<div class="body"><input placeholder="Keterangan singkat (opsional)" value="' + esc(it.ket) + '">' +
      '<div class="meta' + (warn || mov ? ' warn' : '') + '">' + esc(it.file ? it.file.name + ' · ' + mb(size) : 'tersimpan') +
      (warn ? ' — besar, sebaiknya dipersingkat' : '') + (mov ? ' — file .mov dari iPhone kadang tidak bisa diputar di Android; atur kamera iPhone ke "Paling Kompatibel"' : '') + '</div></div>' +
      '<div class="acts"><button title="Naik">▲</button><button title="Turun">▼</button><button title="Hapus">✕</button></div>';
    d.querySelector('input').oninput = (e) => { it.ket = e.target.value; };
    const [up, dn, rm] = d.querySelectorAll('.acts button');
    up.onclick = () => { if (i > 0) { [list[i - 1], list[i]] = [list[i], list[i - 1]]; renderItems(); } };
    dn.onclick = () => { if (i < list.length - 1) { [list[i + 1], list[i]] = [list[i], list[i + 1]]; renderItems(); } };
    rm.onclick = () => { list.splice(i, 1); renderItems(); };
    return d;
  }
  function renderItems() {
    const a = $('#listBp'), b = $('#listBts'); a.innerHTML = ''; b.innerHTML = '';
    ED.blueprint.forEach((_, i) => a.appendChild(itemRow(ED.blueprint, i)));
    ED.bts.forEach((_, i) => b.appendChild(itemRow(ED.bts, i)));
    if (!ED.blueprint.length) a.innerHTML = '<p class="note">Belum ada blueprint.</p>';
    if (!ED.bts.length) b.innerHTML = '<p class="note">Belum ada foto/video.</p>';
  }
  $('#btnBp').onclick = () => $('#fBp').click();
  $('#btnBts').onclick = () => $('#fBts').click();
  $('#fBp').onchange = (e) => {
    for (const f of e.target.files) { const u = URL.createObjectURL(f); ED._urls.push(u); ED.blueprint.push({ jenis: 'foto', file: f, ket: '', thumb: u }); }
    e.target.value = ''; renderItems();
  };
  $('#fBts').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) {
      const isVid = f.type.startsWith('video/') || /\.(mp4|mov|webm|m4v)$/i.test(f.name);
      const it = { jenis: isVid ? 'video' : 'foto', file: f, ket: '', thumb: '' };
      if (isVid) { it.poster = await videoPoster(f); if (it.poster) { it.thumb = URL.createObjectURL(it.poster); ED._urls.push(it.thumb); } }
      else { it.thumb = URL.createObjectURL(f); ED._urls.push(it.thumb); }
      ED.bts.push(it); renderItems();
    }
  };

  /* ---------- pengolah media ---------- */
  async function toJpeg(file, max, q) {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
    const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((r) => c.toBlob(r, 'image/jpeg', q));
  }
  function videoPoster(file) {
    return new Promise((res) => {
      const v = document.createElement('video'), url = URL.createObjectURL(file);
      let done = false; const fin = (b) => { if (done) return; done = true; URL.revokeObjectURL(url); res(b); };
      v.muted = true; v.playsInline = true; v.preload = 'auto'; v.src = url;
      v.onloadeddata = () => { try { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); } catch (e) { fin(null); } };
      v.onseeked = () => {
        try {
          const s = Math.min(1, 900 / Math.max(v.videoWidth, v.videoHeight));
          const c = document.createElement('canvas'); c.width = Math.round(v.videoWidth * s); c.height = Math.round(v.videoHeight * s);
          c.getContext('2d').drawImage(v, 0, 0, c.width, c.height); c.toBlob((b) => fin(b), 'image/jpeg', 0.82);
        } catch (e) { fin(null); }
      };
      v.onerror = () => fin(null); setTimeout(() => fin(null), 10000);
    });
  }

  /* ---------- simpan karya ---------- */
  const slug = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 28) || 'karya';
  function newId(judul) {
    let n = 0; DATA.karya.forEach((k) => { const m = /^(\d+)-/.exec(k.id); if (m) n = Math.max(n, +m[1]); });
    return String(n + 1).padStart(2, '0') + '-' + slug(judul);
  }
  $('#btnSave').addEventListener('click', async () => {
    const judul = $('#fJudul').value.trim();
    if (!judul) { toast('Judul karya harus diisi'); $('#fJudul').focus(); return; }
    const btn = $('#btnSave'), msg = $('#saveMsg'); btn.disabled = true;
    try {
      const isNew = !ED.id; const id = ED.id || newId(judul);
      const dir = await getDir(root, 'karya/' + id, true);
      const keep = new Set(); const out = { id, judul, pembuat: $('#fPembuat').value.trim(), kelas: $('#fKelas').value.trim(), cerita: $('#fCerita').value.trim(), blueprint: [], bts: [] };

      if (ED.narasi) {
        if (ED.narasi.file) { const ext = (ED.narasi.file.name.split('.').pop() || 'mp3').toLowerCase(); const nm = 'narasi-' + rand() + '.' + ext; msg.textContent = 'Menyimpan suara…'; await writeFile(dir, nm, ED.narasi.file); out.narasi = nm; }
        else out.narasi = ED.narasi.name;
        keep.add(out.narasi);
      }
      let n = 0, total = ED.blueprint.length + ED.bts.length;
      for (const it of ED.blueprint) {
        msg.textContent = 'Menyimpan blueprint ' + (++n) + ' dari ' + total + '…';
        let nm = it.name;
        if (it.file) { nm = 'bp-' + rand() + '.jpg'; await writeFile(dir, nm, await toJpeg(it.file, 2000, 0.88)); }
        keep.add(nm); out.blueprint.push({ file: nm, ket: it.ket.trim() });
      }
      for (const it of ED.bts) {
        msg.textContent = 'Menyimpan behind the scene ' + (++n) + ' dari ' + total + '…';
        let nm = it.name, pn = it.posterName || '';
        if (it.file) {
          if (it.jenis === 'video') {
            const ext = (it.file.name.split('.').pop() || 'mp4').toLowerCase(); nm = 'bts-' + rand() + '.' + ext; await writeFile(dir, nm, it.file);
            pn = ''; if (it.poster) { pn = nm.replace(/\.[^.]+$/, '') + '-poster.jpg'; await writeFile(dir, pn, it.poster); }
          } else { nm = 'bts-' + rand() + '.jpg'; await writeFile(dir, nm, await toJpeg(it.file, 1600, 0.85)); }
        }
        keep.add(nm); const o = { jenis: it.jenis, file: nm, ket: it.ket.trim() };
        if (it.jenis === 'video' && pn) { o.poster = pn; keep.add(pn); }
        out.bts.push(o);
      }
      // bersihkan file yang tidak dipakai lagi
      const names = []; for await (const [name] of dir.entries()) names.push(name);
      for (const nm of names) if (!keep.has(nm)) { try { await dir.removeEntry(nm); } catch (e) { /* abaikan */ } }

      const idx = DATA.karya.findIndex((x) => x.id === id);
      if (idx >= 0) DATA.karya[idx] = out; else DATA.karya.push(out);
      msg.textContent = 'Menulis data…'; await saveData();
      msg.textContent = ''; freeEd(); await renderMain(); view('vMain'); toast(isNew ? 'Karya tersimpan' : 'Perubahan tersimpan');
    } catch (e) { msg.textContent = 'Gagal menyimpan: ' + e.message; console.error(e); }
    btn.disabled = false;
  });

  /* ---------- QR ---------- */
  function qrModules(text) {
    const q = new window.QRLib.QRCode(-1, window.QRLib.Level.M); q.addData(text); q.make();
    const n = q.getModuleCount(); const m = []; for (let r = 0; r < n; r++) { m.push([]); for (let c = 0; c < n; c++) m[r].push(q.isDark(r, c)); } return m;
  }
  function qrSVG(text) {
    const m = qrModules(text), n = m.length, Q = 4; let p = '';
    for (let r = 0; r < n; r++) { let c = 0; while (c < n) { if (m[r][c]) { let s = c; while (c < n && m[r][c]) c++; p += 'M' + (s + Q) + ' ' + (r + Q) + 'h' + (c - s) + 'v1h-' + (c - s) + 'z'; } else c++; } }
    const t = n + Q * 2;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t + ' ' + t + '" shape-rendering="crispEdges"><rect width="' + t + '" height="' + t + '" fill="#fff"/><path d="' + p + '" fill="#000"/></svg>';
  }
  function linkFor(k) {
    const base = (DATA.acara.urlDasar || '').trim();
    return base ? base + 'ar.html?k=' + encodeURIComponent(k.id) : '';
  }
  function needUrl() { if (!(DATA.acara.urlDasar || '').trim()) { toast('Isi dulu "Alamat situs" di Pengaturan acara, lalu klik Simpan pengaturan.', 5000); return true; } return false; }
  function openPrint(list) {
    if (needUrl()) return;
    const A = $('#printArea'); A.innerHTML = '';
    list.forEach((k) => {
      const c = document.createElement('div'); c.className = 'qcard';
      c.innerHTML = '<div class="qr">' + qrSVG(linkFor(k)) + '</div><div class="txt"><span class="chip">' + esc(DATA.acara.nama || 'KURAKIT') + '</span><h3>' + esc(k.judul) + '</h3><p class="by">' +
        esc([k.pembuat, k.kelas].filter(Boolean).join(' · ')) + '</p><p class="how"><b>Scan dengan kamera HP</b> untuk melihat blueprint &amp; behind the scene karya ini.</p></div>';
      A.appendChild(c);
    });
    view('vPrint');
  }
  $('#btnPrintAll').onclick = () => { if (!DATA.karya.length) { toast('Belum ada karya'); return; } openPrint(DATA.karya); };
  $('#btnPrintBack').onclick = () => view('vMain');
  $('#btnDoPrint').onclick = () => window.print();
  function downloadQR(k) {
    if (needUrl()) return;
    const m = qrModules(linkFor(k)), n = m.length, Q = 4, S = 12, t = (n + Q * 2) * S;
    const c = document.createElement('canvas'); c.width = c.height = t; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, t, t); x.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) if (m[r][q]) x.fillRect((q + Q) * S, (r + Q) * S, S, S);
    c.toBlob((b) => { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'QR ' + k.judul.replace(/[\\/:*?"<>|]/g, '') + '.png'; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); });
  }
})();
