// DOM UI: menus, lobby, HUD, minimap, keybind editor, settings.
import * as THREE from 'three';
import { SKINS, RARITY } from './character.js';
import { WEAPONS, CONSUMABLES, AMMO, weaponModel, consumableModel } from './weapons.js';
import { ACTIONS, pretty } from './input.js';
import { POIS, ROADS } from './terrain.js';
import { BMAT } from './build.js';
import { fmtTime, clamp } from './util.js';

const $ = (id) => document.getElementById(id);
const hexCss = (h) => '#' + h.toString(16).padStart(6, '0');

export class UI {
  constructor(game) {
    this.g = game; this.icons = {}; this.feed = []; this.mapCv = null; this.lastHud = 0; this.dmgNums = []; this.toastT = 0; this.msgT = 0; this.promptShown = '';
    this.slotEls = []; for (let i = 0; i < 6; i++) { const e = $('slot' + i); this.slotEls.push(e); }
    this.mm = $('minimap'); this.mmx = this.mm.getContext('2d'); this.fullMap = $('fullmap'); this.fmx = this.fullMap.getContext('2d');
  }

  // ---------------------------------------------------------------- loading
  loading(p, text) { $('lbar').style.width = Math.round(p * 100) + '%'; $('ltext').textContent = text; }
  hideLoading() { $('loading').classList.add('gone'); setTimeout(() => ($('loading').style.display = 'none'), 600); }

  // ---------------------------------------------------------------- icons (rendered from the real 3D models)
  makeIcons() {
    const c = document.createElement('canvas'); c.width = c.height = 160;
    const r = new THREE.WebGLRenderer({ canvas: c, alpha: true, antialias: true, preserveDrawingBuffer: true }); r.setSize(160, 160, false); r.setClearColor(0, 0);
    const sc = new THREE.Scene(); sc.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.4)); const dl = new THREE.DirectionalLight(0xffffff, 3.2); dl.position.set(2, 3, 4); sc.add(dl);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
    const snap = (model, key, side = true) => {
      const box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
      model.position.sub(ctr); const g = new THREE.Group(); g.add(model); sc.add(g);
      if (side) { g.rotation.y = -Math.PI / 2 + 0.35; g.rotation.x = 0.1; } else { g.rotation.y = 0.5; g.rotation.x = 0.25; }
      const m = Math.max(size.x, size.y, size.z) * 0.62; cam.left = -m; cam.right = m; cam.top = m; cam.bottom = -m; cam.position.set(0, 0, 5); cam.updateProjectionMatrix();
      r.render(sc, cam); this.icons[key] = c.toDataURL(); sc.remove(g);
    };
    for (const id of Object.keys(WEAPONS)) snap(weaponModel(id, 'common'), id, true);
    for (const id of Object.keys(CONSUMABLES)) snap(consumableModel(id), id, false);
    r.dispose();
  }

  // ---------------------------------------------------------------- menu
  buildMenu() {
    const g = this.g, S = g.settings;
    document.querySelectorAll('#tabs button').forEach((b) => b.addEventListener('click', () => this.tab(b.dataset.tab)));
    $('nameIn').value = S.name; $('nameIn').addEventListener('input', (e) => { S.name = e.target.value.slice(0, 14) || 'Player'; g.saveSettings(); });
    $('playBtn').addEventListener('click', () => g.queueMatch());
    this.buildSkinGrid(); this.buildKeys(); this.buildSettings();
    $('poiList').innerHTML = POIS.map((p) => `<span>${p.name}</span>`).join('');
  }
  tab(name) {
    document.querySelectorAll('#tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === name));
    document.querySelectorAll('#menu section').forEach((s) => s.classList.toggle('hidden', s.id !== 'tab-' + name));
    $('menu').classList.toggle('wide', name === 'keys' || name === 'settings');
  }
  buildSkinGrid() {
    const g = this.g, grid = $('skinGrid'); grid.innerHTML = '';
    for (const s of SKINS) {
      const d = document.createElement('button'); d.className = 'skin' + (s.id === g.settings.skin ? ' on' : ''); d.dataset.id = s.id;
      const rc = RARITY[s.rarity].css;
      d.style.setProperty('--rc', rc);
      d.innerHTML = `<div class="sw" style="background:linear-gradient(135deg,${hexCss(s.suit)},${hexCss(s.accent)} 55%,${hexCss(s.trim)})"><i style="background:${hexCss(s.trim)};box-shadow:0 0 18px ${hexCss(s.trim)}"></i></div><b>${s.name}</b><em style="color:${rc}">${RARITY[s.rarity].name}</em>`;
      d.addEventListener('click', () => { g.setSkin(s.id); grid.querySelectorAll('.skin').forEach((x) => x.classList.toggle('on', x.dataset.id === s.id)); });
      grid.appendChild(d);
    }
  }
  buildKeys() {
    const inp = this.g.input, list = $('keyList'); list.innerHTML = '';
    let group = '';
    for (const [id, label, , grp] of ACTIONS) {
      if (grp !== group) { group = grp; const h = document.createElement('h4'); h.textContent = grp; list.appendChild(h); }
      const row = document.createElement('div'); row.className = 'krow'; row.innerHTML = `<span>${label}</span>`;
      const b = document.createElement('button'); b.textContent = pretty(inp.binds[id]); b.dataset.id = id;
      b.addEventListener('click', () => {
        b.textContent = 'Press a key...'; b.classList.add('wait');
        const mouse = (e) => { e.preventDefault(); done('Mouse' + e.button); };
        const done = (code) => { inp.capture = null; removeEventListener('mousedown', mouse, true); b.classList.remove('wait'); if (code) inp.rebind(id, code); this.refreshKeys(); };
        setTimeout(() => addEventListener('mousedown', mouse, true), 50); inp.capture = (code) => done(code);
      });
      row.appendChild(b); list.appendChild(row);
    }
    $('keyReset').onclick = () => { inp.reset(); this.refreshKeys(); };
  }
  refreshKeys() { document.querySelectorAll('#keyList button').forEach((b) => (b.textContent = pretty(this.g.input.binds[b.dataset.id]))); this.hotbarKeys(); }
  buildSettings() {
    const g = this.g, S = g.settings;
    const bind = (id, key, fmt = (v) => v, parse = (v) => v) => {
      const el = $(id); if (el.type === 'checkbox') el.checked = S[key]; else el.value = S[key];
      const out = $(id + 'V'); if (out) out.textContent = fmt(S[key]);
      el.addEventListener('input', () => { S[key] = el.type === 'checkbox' ? el.checked : parse(el.value); if (out) out.textContent = fmt(S[key]); g.saveSettings(); g.applySettings(); });
    };
    bind('sQuality', 'quality'); bind('sSens', 'sens', (v) => (+v).toFixed(2), parseFloat); bind('sFov', 'fov', (v) => v + '°', parseFloat);
    bind('sBloom', 'bloom'); bind('sDyn', 'dyn'); bind('sFps', 'fps'); bind('sBots', 'bots', (v) => v, (v) => parseInt(v));
  }

  // ---------------------------------------------------------------- matchmaking
  showMM(on) { $('mm').classList.toggle('hidden', !on); }
  setMM(count, total, names, status, cd) {
    $('mmCount').textContent = `${count} / ${total}`; $('mmFill').style.width = (count / total * 100) + '%'; $('mmStatus').textContent = status;
    $('mmCd').textContent = cd > 0 ? cd : ''; $('mmCd').classList.toggle('on', cd > 0);
    $('mmList').innerHTML = names.slice(-14).map((n, i, a) => `<li class="${i === a.length - 1 ? 'new' : ''}">${n}</li>`).join('');
  }

  // ---------------------------------------------------------------- HUD
  showHud(on) { $('hud').classList.toggle('hidden', !on); }
  showInv(open) {
    let el = $('inv'); if (!el) { el = document.createElement('div'); el.id = 'inv'; $('hud').appendChild(el); }
    el.classList.toggle('on', open); if (open) this.renderInv(); this.invT = 0;
  }
  renderInv() {
    const g = this.g, p = g.player; if (!p) return; const el = $('inv'); if (!el) return;
    const rar = (it) => it.kind === 'weapon' ? RARITY[it.rarity].css : it.kind === 'consumable' ? hexCss(CONSUMABLES[it.id].glow) : '#999';
    let h = '<div class="invh">INVENTORY<small>Alt to close</small></div><div class="invgrid">';
    for (let i = 0; i < 6; i++) {
      const it = p.inv[i];
      if (!it) { h += `<div class="ic empty"><b>${i + 1}</b><span>Empty</span></div>`; continue; }
      let name, line1 = '', line2 = '';
      if (it.kind === 'weapon') { const w = WEAPONS[it.id], st = g.weaponStatsFor(it); name = w.name; line1 = RARITY[it.rarity].name; line2 = it.id === 'pickaxe' ? 'Harvesting tool' : `DMG ${Math.round(st.dmg)} | Mag ${it.mag}/${st.mag} | Reserve ${p.ammo[w.ammo]}`; }
      else { name = CONSUMABLES[it.id].name; line1 = 'x' + (it.count || 1); line2 = CONSUMABLES[it.id].desc || ''; }
      h += `<div class="ic ${p.sel === i ? 'sel' : ''}" style="--rc:${rar(it)}" data-i="${i}"><b>${i + 1}</b><img src="${this.icons[it.id] || ''}"><em>${name}</em><span style="color:${rar(it)}">${line1}</span><small>${line2}</small>${it.id === 'pickaxe' ? '' : `<button data-drop="${i}">Drop</button>`}</div>`;
    }
    h += `</div><div class="invm"><span class="w">WOOD ${p.mats.wood}</span><span class="s">STONE ${p.mats.stone}</span><span class="m">METAL ${p.mats.metal}</span></div>`;
    h += `<div class="inva">${Object.keys(p.ammo).map((k) => `<span>${k.toUpperCase()} ${p.ammo[k]}</span>`).join('')}</div>`;
    el.innerHTML = h;
    el.querySelectorAll('[data-drop]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); g.dropSlot(p, +b.dataset.drop); this.renderInv(); }));
    el.querySelectorAll('.ic[data-i]').forEach((c) => c.addEventListener('click', () => { p.select(+c.dataset.i); g.buildMode = false; this.renderInv(); }));
  }
  hotbarKeys() { const b = this.g.input.binds; this.slotEls.forEach((e, i) => { e.querySelector('.k').textContent = pretty(b['slot' + (i + 1)]); }); }
  toast(text, ms = 2200) { const t = $('toast'); t.textContent = text; t.classList.add('on'); this.toastT = ms / 1000; }
  msg(big, small = '', ms = 3000) { $('msgBig').textContent = big; $('msgSmall').textContent = small; $('msg').classList.add('on'); this.msgT = ms / 1000; }
  setPrompt(html) { if (html === this.promptShown) return; this.promptShown = html; const p = $('prompt'); if (html) { p.innerHTML = html; p.classList.add('on'); } else p.classList.remove('on'); }
  hint(html) { const h = $('hint'); if (html) { h.innerHTML = html; h.classList.add('on'); } else h.classList.remove('on'); }
  killfeed(html, mine = false) {
    const e = document.createElement('div'); e.className = 'kf' + (mine ? ' mine' : ''); e.innerHTML = html; $('killfeed').prepend(e);
    setTimeout(() => e.classList.add('out'), 5200); setTimeout(() => e.remove(), 5800);
    while ($('killfeed').children.length > 6) $('killfeed').lastChild.remove();
  }
  hitmarker(head, kill) { const h = $('hitm'); h.className = ''; void h.offsetWidth; h.className = 'on' + (head ? ' head' : '') + (kill ? ' kill' : ''); }
  damageNumber(x, y, text, head) {
    const e = document.createElement('div'); e.className = 'dn' + (head ? ' head' : ''); e.textContent = text; e.style.left = x + 'px'; e.style.top = y + 'px'; $('dmgnums').appendChild(e); setTimeout(() => e.remove(), 900);
  }
  hurt(angle) { const h = $('hurt'); h.classList.remove('on'); void h.offsetWidth; h.classList.add('on'); if (angle !== undefined) { const r = $('dmgring'); r.style.setProperty('--a', angle + 'rad'); r.classList.remove('on'); void r.offsetWidth; r.classList.add('on'); } }

  updateHud(dt, game) {
    const p = game.player; if (!p) return;
    if (this.toastT > 0) { this.toastT -= dt; if (this.toastT <= 0) $('toast').classList.remove('on'); }
    if (this.msgT > 0) { this.msgT -= dt; if (this.msgT <= 0) $('msg').classList.remove('on'); }
    $('hpFill').style.width = p.health + '%'; $('hpNum').textContent = Math.ceil(p.health); $('shFill').style.width = p.shield + '%'; $('shNum').textContent = Math.ceil(p.shield);
    $('hpFill').classList.toggle('low', p.health < 30);
    $('alive').textContent = game.aliveCount(); $('elims').textContent = p.kills;
    const st = game.storm;
    if (st.active) { $('storm').classList.add('on'); $('stormT').textContent = fmtTime(st.timer); $('stormL').textContent = st.mode === 'shrink' ? 'STORM CLOSING' : st.phase === 0 ? 'STORM FORMING' : 'NEXT CIRCLE'; $('storm').classList.toggle('closing', st.mode === 'shrink'); } else $('storm').classList.remove('on');
    if (game.invOpen && (this.invT = (this.invT || 0) + dt) > 0.25) { this.invT = 0; this.renderInv(); }
    // hotbar
    this.slotEls.forEach((e, i) => {
      const it = p.inv[i]; const sel = p.sel === i && !game.buildMode;
      e.classList.toggle('sel', sel); e.classList.toggle('empty', !it);
      const img = e.querySelector('img'), cnt = e.querySelector('.c');
      if (it) {
        const key = it.id; if (img.dataset.k !== key + it.rarity) { img.src = this.icons[key] || ''; img.dataset.k = key + it.rarity; }
        e.style.setProperty('--rc', it.kind === 'weapon' ? RARITY[it.rarity].css : it.kind === 'consumable' ? hexCss(CONSUMABLES[it.id].glow) : '#999'); img.style.display = 'block';
        cnt.textContent = it.kind === 'consumable' && it.count > 1 ? 'x' + it.count : it.kind === 'weapon' && it.id !== 'pickaxe' ? it.mag : '';
        const nm = e.querySelector('.nm'); nm.textContent = it.kind === 'weapon' ? WEAPONS[it.id].name : CONSUMABLES[it.id].name;
      } else { img.style.display = 'none'; img.dataset.k = ''; cnt.textContent = ''; e.querySelector('.nm').textContent = ''; e.style.setProperty('--rc', '#4a5a70'); }
    });
    // ammo
    const it = p.held(); const ab = $('ammoBox');
    if (it && it.kind === 'weapon' && it.id !== 'pickaxe' && !game.buildMode) {
      const w = WEAPONS[it.id]; ab.classList.add('on'); $('ammoMag').textContent = it.mag; $('ammoRes').textContent = p.ammo[w.ammo]; $('ammoName').textContent = RARITY[it.rarity].name + ' ' + w.name; $('ammoName').style.color = RARITY[it.rarity].css;
      $('reloadBar').style.width = p.reloadT > 0 ? (100 - p.reloadT / (game.weaponStatsFor(it).reload) * 100) + '%' : '0%'; $('reloadBar').parentElement.classList.toggle('on', p.reloadT > 0);
    } else ab.classList.remove('on');
    // mats
    for (const m of ['wood', 'stone', 'metal']) { $('m_' + m).textContent = p.mats[m]; $('mt_' + m).classList.toggle('sel', p.buildMat === m); }
    $('buildBar').classList.toggle('on', game.buildMode);
    document.querySelectorAll('#buildBar .bp').forEach((e) => e.classList.toggle('sel', e.dataset.t === game.buildType));
    // use bar
    const ub = $('useBar'); if (p.useT > 0) { ub.classList.add('on'); $('useFill').style.width = (100 - p.useT / p.useMax * 100) + '%'; $('useName').textContent = CONSUMABLES[p.held().id].name; } else ub.classList.remove('on');
    $('cross').classList.toggle('ads', game.isAiming(p)); $('cross').style.opacity = game.scoped ? 0 : 1; $('cross').style.setProperty('--sp', (6 + p.recoil * 10 + (Math.hypot(p.vel.x, p.vel.z) > 1 ? 4 : 0)) + 'px');
    $('scope').classList.toggle('on', !!game.scoped);
    $('stormfx').classList.toggle('on', game.playerInStorm);
    $('perf').style.display = game.settings.fps ? 'block' : 'none';
  }

  // ---------------------------------------------------------------- maps
  setMap(cv) { this.mapCv = cv; }
  drawMinimap(game) {
    const p = game.player, c = this.mmx, W = 210, k = 0.62, st = game.storm; if (!this.mapCv) return;
    c.clearRect(0, 0, W, W); c.save(); c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, 7); c.clip();
    c.fillStyle = '#0b2a40'; c.fillRect(0, 0, W, W);
    const yaw = game.state === 'spectate' && game.spec ? game.spec.yaw : p.yaw, pos = game.state === 'spectate' && game.spec ? game.spec.pos : p.pos;
    c.translate(W / 2, W / 2); c.rotate(yaw - Math.PI); c.scale(k, k); c.translate(-pos.x, -pos.z);
    c.drawImage(this.mapCv, -620, -620, 1240, 1240);
    c.fillStyle = 'rgba(255,255,255,0.9)'; c.strokeStyle = 'rgba(0,0,0,0.6)';
    for (const o of POIS) { c.beginPath(); c.arc(o.x, o.z, 4 / k, 0, 7); c.fill(); }
    this.drawStorm(c, st, 1 / k);
    if (game.bus && game.state !== 'playing' || game.bus && game.bus.active) { c.strokeStyle = 'rgba(255,255,255,0.55)'; c.setLineDash([10 / k, 8 / k]); c.lineWidth = 2 / k; c.beginPath(); c.moveTo(game.bus.a.x, game.bus.a.z); c.lineTo(game.bus.b.x, game.bus.b.z); c.stroke(); c.setLineDash([]); c.fillStyle = '#19f0ff'; c.beginPath(); c.arc(game.bus.pos.x, game.bus.pos.z, 6 / k, 0, 7); c.fill(); }
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 3; c.beginPath(); c.arc(W / 2, W / 2, W / 2 - 2, 0, 7); c.stroke();
    c.fillStyle = '#ffe14a'; c.strokeStyle = '#000'; c.lineWidth = 2; c.beginPath(); c.moveTo(W / 2, W / 2 - 9); c.lineTo(W / 2 + 6.5, W / 2 + 7); c.lineTo(W / 2, W / 2 + 3); c.lineTo(W / 2 - 6.5, W / 2 + 7); c.closePath(); c.fill(); c.stroke();
  }
  drawStorm(c, st, w) {
    if (!st.active && st.r > 650) return;
    c.save(); c.lineWidth = 3 * w;
    c.beginPath(); c.rect(-2000, -2000, 4000, 4000); c.arc(st.cx, st.cz, Math.max(st.r, 0.01), 0, 7, true); c.fillStyle = 'rgba(140,60,255,0.32)'; c.fill('evenodd');
    c.strokeStyle = '#c58bff'; c.beginPath(); c.arc(st.cx, st.cz, Math.max(st.r, 0.01), 0, 7); c.stroke();
    if (st.nextR !== undefined && st.mode === 'wait') { c.strokeStyle = '#fff'; c.beginPath(); c.arc(st.nx, st.nz, st.nextR, 0, 7); c.stroke(); }
    c.restore();
  }
  drawFullMap(game) {
    if (!this.mapCv) return; const c = this.fmx, W = this.fullMap.width, s = W / 1240, p = game.player, st = game.storm;
    c.clearRect(0, 0, W, W); c.drawImage(this.mapCv, 0, 0, W, W);
    c.save(); c.translate(W / 2, W / 2); c.scale(s, s);
    this.drawStorm(c, st, 1 / s * 0.7);
    if (game.bus) { c.strokeStyle = 'rgba(255,255,255,0.8)'; c.lineWidth = 3 / s; c.setLineDash([14 / s, 10 / s]); c.beginPath(); c.moveTo(game.bus.a.x, game.bus.a.z); c.lineTo(game.bus.b.x, game.bus.b.z); c.stroke(); c.setLineDash([]); c.fillStyle = '#19f0ff'; c.beginPath(); c.arc(game.bus.pos.x, game.bus.pos.z, 8 / s, 0, 7); c.fill(); }
    c.font = `bold ${15 / s}px "Lilita One", Impact, sans-serif`; c.textAlign = 'center'; c.lineJoin = 'round';
    for (const o of POIS) { c.fillStyle = '#fff'; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.lineWidth = 4 / s; c.strokeText(o.name.toUpperCase(), o.x, o.z); c.fillText(o.name.toUpperCase(), o.x, o.z); }
    c.translate(p.pos.x, p.pos.z); c.rotate(Math.PI - p.yaw); c.fillStyle = '#ffe14a'; c.strokeStyle = '#000'; c.lineWidth = 2.5 / s;
    c.beginPath(); c.moveTo(0, -12 / s); c.lineTo(8 / s, 10 / s); c.lineTo(0, 5 / s); c.lineTo(-8 / s, 10 / s); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  // ---------------------------------------------------------------- end screens
  showEnd(kind, data) {
    const e = $('end'); e.className = 'overlay ' + kind;
    $('endTitle').textContent = kind === 'win' ? '#1 VICTORY' : kind === 'dead' ? `#${data.place}` : 'MATCH OVER';
    $('endSub').textContent = kind === 'win' ? 'Last one standing' : kind === 'dead' ? (data.by ? `Eliminated by ${data.by}` : 'Eliminated') : 'You made it to the end';
    $('endStats').innerHTML = `<div><b>${data.kills}</b><span>Eliminations</span></div><div><b>${data.place === 1 ? 1 : data.place}</b><span>Placement</span></div><div><b>${fmtTime(data.time)}</b><span>Survived</span></div>`;
    $('endSpec').style.display = kind === 'dead' ? '' : 'none';
    e.classList.remove('hidden');
  }
  hideEnd() { $('end').classList.add('hidden'); }
}
