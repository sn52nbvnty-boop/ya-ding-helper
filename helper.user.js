// ==UserScript==
// @name         亞丁英雄傳 練功輔助
// @namespace    yading-lianggong-fuzhu
// @version      1.1.0
// @description  自動回村補藥水、賣物、補箭再回原練功點；沒經驗自動瞬移；被玩家攻擊自動逃跑
// @match        https://classic.lescaria.com/*
// @match        http://classic.lescaria.com/*
// @run-at       document-start
// @grant        none
// ==/UserScript==

(function () {
  'use strict';
  const VERSION = '2.8.1';
  // 熱更新：已經有舊版在跑 → 等它沒在忙，接手它的狀態（練功點、紀錄、背包…）再換掉，不用重新整理遊戲
  function boot() {
    const OLD = window.__ydHelper;
    if (OLD && OLD.st && OLD.st.busy) { setTimeout(boot, 2000); return; }
    let carry = null;
    try {
      if (OLD && OLD.dispose) carry = OLD.dispose();
      else if (OLD && OLD.cfg) { OLD.cfg.on = false; carry = { st: OLD.st }; } // 很舊的版本：讓它停手
    } catch (e) { /* 忽略 */ }
    main(carry);
  }
  function main(carry) {

  // ======================= 設定 =======================
  const DEF = {
    on: false,                 // 輔助總開關
    mode: 'full',              // full 全自動／semi 半自動（不碰 ATS、不移動，只在打開商店時自動買賣）
    // --- 回村補給 ---
    supplyOn: true,
    supplies: [                // 名稱（部分文字即可）、少於幾個就回村、買到幾個、只在拿弓時才需要
      { name: '紅色藥水', min: 20, target: 200, bow: false },
      { name: '箭', min: 100, target: 2000, bow: true },
      { name: '', min: 0, target: 0, bow: false },
      { name: '', min: 0, target: 0, bow: false },
    ],
    weightPct: 80,             // 負重到幾 % 回村（0＝不看）
    bagFull: 170,              // （舊）背包到幾格回村；讀得到背包上限時改用 bagLeft
    bagLeft: 5,                // 背包剩幾格就回村賣東西（0＝不看）
    // --- 掛機點（存好的練功位置，回村補完就回這裡）---
    spots: [],                 // [{ name, spot:{map,x,y,mapId,gx,gy,trail}, ok, fail, at }]
    spotUse: '',               // 使用中的掛機點名稱（''＝用當下的位置）
    // --- 掛機地圖排程（由上到下＝優先順序；桌面程式的「掛機地圖」表格）---
    spotList: [],              // [{ id, on, timeOn, from, to, days, key('here'|'map:編號'|'bm:記憶座標'), name, ...每點設定 }]
    rot: { timerOn: false, timerMin: 300, noExpOn: false, noExpSec: 300, supplyFirst: false, afterHome: false, afterDeath: false, backFirstOn: false, backFirstMin: 300 },
    sellNames: '',             // 回村要賣的物品（逗號分隔，部分文字即可）
    keepNames: '',             // 絕對不要賣的（逗號分隔）
    merchants: '',             // 商人名稱（逗號分隔，依序去找）
    homeBy: 'item',            // 回村方式：item 道具／skill 技能
    homeItem: '傳送回家的卷軸',
    homeSkill: 0,
    backBy: 'item',            // 回練功點方式：item 受祝福的瞬間移動卷軸／skill 瞬間移動技能
    backItem: '瞬間移動卷軸',
    backSkill: 5,
    // --- 沒經驗瞬移 ---
    noExpOn: true,
    noExpSec: 60,
    noMobOn: false,            // 附近沒怪幾秒也瞬移
    noMobSec: 15,
    tpBy: 'item',              // 瞬移方式：item／skill
    tpItem: '瞬間移動卷軸',
    tpSkill: 5,
    skillMpPct: 20,            // 用技能（瞬移／回村／回練功點／解毒…）時，MP 低於這個 % 就改用道具
    // --- 中毒自動解毒（技能 MP 不足就用道具）---
    cureOn: true,
    cureSkill: 0,              // 解毒術技能編號（0＝不用技能，只用道具）
    cureItems: '解毒藥水,安特的樹枝,解毒劑',   // 解毒道具（逗號分隔，依序找）
    // --- 被玩家攻擊 ---
    pvpOn: true,
    pvpPet: true,              // 玩家的寵物、召喚怪打我也算
    pvpAction: 'tp',           // tp 瞬移／home 回村／mark 換地圖（記憶座標）
    pvpMark: '',               // 換地圖用的記憶座標名稱
    pvpAfter: 'continue',      // continue 接著練／stop 停止練功
    pvpBackSec: 0,             // 回村後等幾秒自動回原練功點（0＝不回去）
    // --- 其他 ---
    stopOnDeath: true,
    // --- 動作間隔（避免送太密）---
    gapMs: 400,                // 每個動作至少隔幾毫秒
    gapRand: 600,              // 再隨機多等 0～幾毫秒
    maxPerMin: 40,             // 每分鐘最多送幾個動作
    // --- 背包整理（名稱從背包選，完全相同才算）---
    sellList: [],              // 回村時賣掉
    dropList: [],              // 撿到就丟在地上
    destroyList: [],           // 撿到就刪除
    // --- 危險判斷（可多列）：HP 或 MP 低於幾 % 就用某個道具 ---
    dangers: [
      { stat: 'hp', pct: 60, item: '治癒藥水', sec: 2 },
      { stat: 'hp', pct: 25, item: '瞬間移動卷軸', sec: 5 },
    ],
    autoAts: true,             // 按開始輔助時，自動開 ATS 自動練功
    reconnectOn: true,         // 斷線（畫面出現「遊戲已關閉／請按 F5」）自動重整網頁重連
    // --- 撿地上的東西 ---
    lootOn: false,             // 輔助自己撿地上的東西
    lootRange: 4,              // 幾格內才去撿
    lootOthers: false,         // 別人打出來的，保護時間過了也撿
    lootCd: 15,                // 別人打出來的保護幾秒（這段時間只有對方能撿）
    // --- 路線（瞬移到入口再走進去的地圖）---
    routeOn: true,             // 記住怎麼走進練功地圖，回練功點時照原路走
    // --- 黑名單 ---
    blackOn: true,             // 看到黑名單玩家就用指定道具
    autoBlack: true,           // 被玩家攻擊就自動加入黑名單
    blacklist: [],
    blackItem: '瞬間移動卷軸',
    alwaysDay: false,          // 全白天（自己按開關；只改自己畫面，不送任何東西給伺服器）
    semiBlack: false,          // 半自動也啟用黑名單（自己勾）
    blackHitOnly: false,       // 黑名單：被打才飛（看到不飛，黑名單的人或他的寵物打到我才用道具）
    semiTp: false,             // 半自動也啟用沒經驗／沒怪瞬移（自己勾，ATS 開著才瞬移）
    semiPvp: false,            // 半自動也啟用被玩家攻擊逃跑（自己勾）
    // --- 寵物（技能編號自己填，因為不一定每個人都有這些技能）---
    petHealOn: false, petHealSkill: 0, petHealPct: 70,    // 寵物血低於幾% 就補血（4 種補血技能自己填編號）
    petHasteOn: false, petHasteSkill: 0,                  // 自動放加速術（沒加速才放）
    petFleeOn: false, petFleeMob: false, petFleePc: true, // 寵物被打就瞬移（怪／玩家可分別勾）
    petDead: 'none', petReviveItem: '復活卷軸',            // 寵物死掉：none 不處理／revive 用復活卷軸／store 回保管處領
    petRetrieve: false,                                   // 沒有寵物時，自動用說話卷軸飛去寵物保管處領寵
    panelX: -1, panelY: 80, panelOpen: true,
  };
  const KEY = 'ydHelper.cfg';
  let cfg = load();
  const EMBED = !!window.__ydEmbedded;
  // 補給清單列數不固定
  function supRows(arr) {
    return (Array.isArray(arr) ? arr : DEF.supplies).map((x) => Object.assign({ name: '', min: 0, target: 0, bow: false }, x));
  }
  function load() {
    if (window.__ydCfg) {
      const s = window.__ydCfg;
      const c = Object.assign({}, DEF, s);
      c.supplies = supRows(s.supplies);
      return c;
    }
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (s) {
        const c = Object.assign({}, DEF, s);
        c.supplies = supRows(s.supplies);
        return c;
      }
    } catch (e) { /* 用預設 */ }
    return JSON.parse(JSON.stringify(DEF));
  }
  function save() { if (EMBED) return; try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) { /* 忽略 */ } }

  // ======================= 文字表（物品名稱） =======================
  let DESC = (carry && carry.DESC) || [];
  async function tbl(path) {
    try {
      const r = await fetch(path);
      return r.ok ? new TextDecoder('big5').decode(await r.arrayBuffer()).split(/\r?\n/) : [];
    } catch (e) { return []; }
  }
  (async () => {
    const [a, b] = await Promise.all([tbl('/classic-world/tbl/desc-c.tbl'), tbl('/desc-c.tbl')]);
    if (a.length || b.length) DESC = Array.from({ length: Math.max(a.length, b.length) }, (_, i) => a[i] || b[i] || '');
  })();
  const CODE_RE = /\\(?:([fa])(.)|F[0-4]|b[0-|]|i[0-5]|d[0-7]|[kjc])/g;
  function nm(raw) {
    if (raw == null) return '';
    let s = String(raw).replace(/\$(\d+)/g, (m, n) => DESC[Number(n) + 1] || m);
    return s.replace(CODE_RE, '').replace(/\^/g, ' ').replace(/\s*\(\d+\)$/, '').trim();
  }
  const words = (s) => String(s || '').split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean);
  const hit = (name, list) => list.some((w) => name.includes(w));

  // ======================= 遊戲狀態 =======================
  let WL = null, net = null;
  const st = Object.assign({
    hp: 0, maxHp: 0, mp: 0, maxMp: 0, exp: -1, level: 0, weight: -1,
    hunting: false, lastExpAt: Date.now(), lastMobAt: Date.now(), lastTpAt: 0,
    inv: new Map(), bookmarks: [], map: -1, dead: false,
    busy: '', lastPvpAt: 0, spot: null, log: [], skills: new Set(),
    hitBy: [], blackAt: 0, shopNames: [], cleanAt: new Map(),
  }, carry && carry.st);
  st.busy = '';
  if (!st.hitBy) st.hitBy = [];
  if (!st.shopNames) st.shopNames = [];
  if (!(st.cleanAt instanceof Map)) st.cleanAt = new Map();
  if (!(st.poor instanceof Map)) st.poor = new Map();   // 錢不夠買的補給（名稱 → 單價、一份幾個）
  if (!(st.mobHit instanceof Map)) st.mobHit = new Map(); // 怪物 → 最後打它的是誰（判斷掉落物是誰的）
  if (!(st.ground instanceof Map)) st.ground = new Map(); // 地上物品 → 出現時間、是誰的、試撿幾次
  if (!(st.spotFail instanceof Map)) st.spotFail = new Map(); // 掛機排程：哪一列上次去失敗（原因）
  if (!(st.spotOk instanceof Map)) st.spotOk = new Map();     // 掛機排程：哪一列上次成功到達（時間）
  if (!st.expAt) st.expAt = Date.now();                       // 真的拿到經驗的時間（瞬移不會重設）
  // 物品「基本名稱」：拿掉 (揮舞)(穿戴) 這種狀態字，清單比對用完全相同
  const base = (n) => String(n || '').replace(/\s*\((揮舞|穿戴|使用中)\)\s*$/, '').trim();
  const inList = (n, list) => (list || []).includes(base(n));
  const waiters = [];
  function waitMsg(pred, ms) {
    return new Promise((res) => {
      const w = { pred, res };
      waiters.push(w);
      setTimeout(() => { const i = waiters.indexOf(w); if (i >= 0) { waiters.splice(i, 1); res(null); } }, ms);
    });
  }
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function W() { return WL && WL.world; }
  function selfEnt() { const w = W(); return w && w.self; }
  function selfId() { const w = W(); return (w && (w.selfId || (w.self && w.self.obj && w.self.obj.id))) || 0; }
  // 送出排隊：每個動作中間隔一段隨機時間、每分鐘有上限，避免太密被當成攻擊
  const outQ = []; let outBusy = false, lastSendAt = 0; const sentAt = [];
  function send(m) { if (!net) return; outQ.push(m); pump(); }
  function pump() {
    if (outBusy || !outQ.length) return;
    outBusy = true;
    const now = Date.now();
    while (sentAt.length && now - sentAt[0] > 60000) sentAt.shift();
    let wait = Math.max(0, lastSendAt + (cfg.gapMs || 0) + Math.random() * (cfg.gapRand || 0) - now);
    if (cfg.maxPerMin > 0 && sentAt.length >= cfg.maxPerMin) wait = Math.max(wait, sentAt[0] + 60000 - now);
    setTimeout(() => {
      const m = outQ.shift();
      try { net.send(m); } catch (e) { /* 忽略 */ }
      lastSendAt = Date.now(); sentAt.push(lastSendAt);
      outBusy = false; pump();
    }, wait);
  }

  function onMsg(m) {
    if (!m || !m.t) return;
    for (let i = waiters.length - 1; i >= 0; i--) {
      try { if (waiters[i].pred(m)) { const w = waiters.splice(i, 1)[0]; w.res(m); } } catch (e) { /* 忽略 */ }
    }
    switch (m.t) {
      case 'self.status': Object.assign(st, { hp: m.status.hp, maxHp: m.status.maxHp, mp: m.status.mp, maxMp: m.status.maxMp, level: m.status.level });
        if (m.status.exp !== undefined) noteExp(m.status.exp);
        if (m.status.weightPct !== undefined) st.weight = m.status.weightPct;
        break;
      case 'self.hp': if (m.hp !== undefined) st.hp = m.hp; if (m.maxHp !== undefined) st.maxHp = m.maxHp; break;
      case 'self.mp': if (m.mp !== undefined) st.mp = m.mp; if (m.maxMp !== undefined) st.maxMp = m.maxMp; break;
      case 'self.exp': noteExp(m.exp); st.level = m.level; break;
      case 'self.weight': st.weight = m.value; break;
      case 'self.patch': if (m.status && m.status.weightPct !== undefined) st.weight = m.status.weightPct; break;
      case 'hunt.state': st.hunting = !!m.on; if (m.on) { st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); } break;
      case 'inv.list': st.invKnown = true; st.inv.clear(); (m.items || []).forEach((it) => st.inv.set(it.id, Object.assign({}, it))); break;
      case 'inv.add': if (m.item) st.inv.set(m.item.id, Object.assign({}, m.item)); break;
      case 'inv.remove': st.inv.delete(m.id); break;
      case 'inv.update': { const it = st.inv.get(m.id); if (it) for (const k of ['name', 'count', 'bless', 'equipped']) if (m[k] !== undefined) it[k] = m[k]; break; }
      case 'bookmark.list': st.bookmarks = m.items || []; break;
      case 'bookmark.add': if (m.item) st.bookmarks = st.bookmarks.filter((b) => b.id !== m.item.id).concat([m.item]); break;
      case 'skill.list': (m.ids || []).forEach((id) => (m.mode === 'remove' ? st.skills.delete(id) : st.skills.add(id))); break;
      case 'world.map': st.map = m.mapId; break;
      case 'self.invMax': if (m.max > 0) st.invMax = m.max; break;
      case 'info.maps': learnMapNames(m.maps); break;
      case 'info.map': if (m.map) learnMapNames([m.map]); break;
      case 'world.enter': st.inv.clear(); st.exp = -1; st.trail = null; break;
      case 'obj.attack': noteMobHit(m.id, m.targetId); if (m.targetId && m.targetId === selfId()) onHit(m.id); else if (m.targetId && isMyPet(m.targetId)) onPetHit(m.id); break;
      case 'obj.attackMany': (m.hits || []).forEach((h) => noteMobHit(m.id, h.id)); if ((m.hits || []).some((h) => h.id === selfId())) onHit(m.id); else if ((m.hits || []).some((h) => isMyPet(h.id))) onPetHit(m.id); break;
      case 'obj.hpPct': if (m.id !== undefined && m.pct !== undefined && isMyPet(m.id)) { if (!(st.petHp instanceof Map)) st.petHp = new Map(); st.petHp.set(m.id, m.pct); } break;
      case 'obj.put': if (m.obj && m.obj.kind === 'item' && !st.ground.has(m.obj.id)) st.ground.set(m.obj.id, { at: Date.now(), tries: 0 }); break;
      case 'obj.remove': st.ground.delete(m.id); break;
      case 'obj.revive': if (m.id === selfId()) st.reviveAt = Date.now(); break;   // 復活由每秒檢查處理（才接得到「死亡後切換掛機點」）
      case 'shop.sellList':
        if (!st.shopPrices) st.shopPrices = {};
        if (!m.skill) for (const r of m.items || []) {
          const n = nm(r.name).replace(/\(\d+\)$/, '');
          if (n && !st.shopNames.includes(n)) st.shopNames.push(n);
          // 記價格：一份多少錢、一份幾個（例：箭 1 元／10 支）
          if (n && Number(r.price) > 0) st.shopPrices[n] = { price: Number(r.price), pack: packOf(r.name) };
        }
        // 記住「這個村莊的這個商人」賣什麼（自己手動打開商店也會記）
        if (!m.skill) { const o = shopOwner(m); if (o) shopSave(o, { sells: (m.items || []).map((r) => nm(r.name).replace(/\(\d+\)$/, '')).filter(Boolean) }); }
        if (!m.skill && !st.busy) buyOpened(m);
        break;
      case 'shop.buyList': { const o = shopOwner(m); if (o) shopSave(o, { buys: true }); if (!st.busy) sellOpened(m); break; }
    }
  }
  function noteExp(e) {
    if (e === undefined || e === null) return;
    if (st.exp >= 0 && e > st.exp) { st.lastExpAt = Date.now(); st.expAt = Date.now(); }
    st.exp = e;
  }

  // ======================= 背包工具 =======================
  function items() { return [...st.inv.values()].map((it) => Object.assign({ n: nm(it.name) }, it)); }
  function countOf(word) { return items().filter((it) => it.n.includes(word)).reduce((a, it) => a + (it.count || 1), 0); }
  function findItem(word, prefer) {
    const list = items().filter((it) => word && it.n.includes(word) && !it.equipped);
    if (prefer) list.sort((a, b) => prefer(b) - prefer(a));
    return list[0] || null;
  }
  function usingBow() { return items().some((it) => it.equipped && it.n.includes('弓') && !it.n.includes('箭')); }
  function weightPct() { return st.weight < 0 ? -1 : Math.round(st.weight * 100 / 242); }

  // ======================= 周圍：怪物與玩家 =======================
  function ents() { const w = W(); return w && w.ents ? [...w.ents.values()] : []; }
  function cheb(a, b) { return Math.max(Math.abs(a.gx - b.gx), Math.abs(a.gy - b.gy)); }
  function isMob(e) {
    const o = e && e.obj; if (!o || e.dead) return false;
    return o.kind === 'npc' && !o.master && o.npc !== 'g' && o.npc !== 'n';
  }
  function mobsNear(r) { const me = selfEnt(); if (!me) return 0; return ents().filter((e) => e !== me && isMob(e) && cheb(e, me) <= r).length; }
  function onHit(attackerId) {
    const e = W() && W().ents && W().ents.get(attackerId);
    if (!e || !e.obj || attackerId === selfId()) return;
    const me = W().self;
    const isPc = e.obj.kind === 'pc';
    const isPet = e.obj.kind === 'npc' && e.obj.master && (!me || e.obj.master !== (me.obj && me.obj.name));
    if (!isPc && !isPet) return;
    // 記下誰打我（寵物算主人）；設定要的話自動加入黑名單
    const who = nm(isPc ? e.obj.name : e.obj.master);
    if (who) {
      st.hitBy = [who].concat(st.hitBy.filter((x) => x !== who)).slice(0, 20);
      if (cfg.autoBlack && !cfg.blacklist.includes(who)) { cfg.blacklist = cfg.blacklist.concat([who]); log('🚫 ' + who + ' 打我，加入黑名單'); }
      // 黑名單「被打才飛」：黑名單的人（或他的寵物）打到我 → 用黑名單道具（看到時不飛）。半自動也照黑名單設定運作。
      if (cfg.on && cfg.blackOn && cfg.blackHitOnly && cfg.blacklist.includes(who)) {
        if (Date.now() - st.blackAt >= 6000) { st.blackAt = Date.now(); blackUse(who, '打我'); }
        return;
      }
    }
    if (!cfg.on || !cfg.pvpOn || (isPet && !cfg.pvpPet)) return;   // 被玩家攻擊逃跑：照 pvpOn，半自動一樣會做
    if (Date.now() - st.lastPvpAt < 8000) return;
    st.lastPvpAt = Date.now();
    log('⚠ 被玩家攻擊：' + nm(isPc ? e.obj.name : e.obj.master));
    escape();
  }

  // ======================= 寵物 =======================
  function selfName() { const me = selfEnt(); return me && me.obj ? nm(me.obj.name) : ''; }
  function isMyPet(id) { const e = W() && W().ents && W().ents.get(id); return !!(e && e.obj && e.obj.pet && e.obj.master && selfName() && nm(e.obj.master) === selfName()); }
  function myPets() { const n = selfName(); return n ? ents().filter((e) => e.obj && e.obj.pet && e.obj.master && nm(e.obj.master) === n) : []; }
  function petHpOf(e) { const v = st.petHp instanceof Map ? st.petHp.get(e.obj.id) : undefined; return v === undefined ? 100 : v; }
  function castOnPet(skillId, e) {
    const w = W(); let at = null;
    try { at = w.map.toWorld(e.gx, e.gy); } catch (x) { /* 用格子也送送看 */ }
    send(Object.assign({ t: 'skill.cast', skillId: Number(skillId), targetId: e.obj.id }, at ? { x: at.x, y: at.y } : {}));
  }
  // 每秒：補血、加速、死掉復活（只送技能/道具，不會移動）
  function petCare() {
    if (st.dead) return;
    const now = Date.now(), pets = myPets();
    if (!pets.length) return;
    // 新出現的寵物（剛領出來、剛召喚）→ 自動改成「攻擊姿態」，不然寵物會停在「休息」不動。
    // 遊戲的指令跟你在寵物選單按「攻擊姿態」一模一樣（實測錄到的）。
    if (!st.petAggro) st.petAggro = new Set();
    const fresh = pets.filter((e) => !e.dead && !st.petAggro.has(e.obj.id));
    if (fresh.length && now - (st.petAggroAt || 0) > 1500) {
      st.petAggroAt = now;
      const e = fresh[0]; st.petAggro.add(e.obj.id);
      send({ t: 'npc.action', id: e.obj.id, action: 'aggressive' });
      log('🐾 寵物「' + nm(e.obj.name) + '」改成攻擊姿態');
      return;
    }
    if (st.busy) return;
    if (cfg.petHealOn && cfg.petHealSkill && now - (st.petHealAt || 0) > 3000) {
      const hurt = pets.find((e) => !e.dead && petHpOf(e) < cfg.petHealPct);
      if (hurt) { st.petHealAt = now; castOnPet(cfg.petHealSkill, hurt); if (now - (st.petHealLog || 0) > 10000) { st.petHealLog = now; log('🐾 寵物血 ' + petHpOf(hurt) + '% → 補血'); } return; }
    }
    if (cfg.petHasteOn && cfg.petHasteSkill && now - (st.petHasteAt || 0) > 8000) {
      const noH = pets.find((e) => !e.dead && !e.obj.haste);
      if (noH) { st.petHasteAt = now; castOnPet(cfg.petHasteSkill, noH); log('🐾 幫寵物放加速'); return; }
    }
    if (cfg.petDead === 'revive' && now - (st.petReviveAt || 0) > 5000) {
      const dead = pets.find((e) => e.dead);
      if (dead) {
        st.petReviveAt = now;
        const it = findItem(cfg.petReviveItem || '復活卷軸');
        if (it) { useItem(it, { targetId: dead.obj.id }); log('🐾 用「' + it.n + '」復活寵物'); }
        else if (now - (st.petReviveMiss || 0) > 30000) { st.petReviveMiss = now; log('❌ 寵物死了，但背包沒有「' + (cfg.petReviveItem || '復活卷軸') + '」'); }
      }
    }
  }
  // 寵物被攻擊 → 瞬移（怪／玩家可分別勾）
  function onPetHit(attackerId) {
    if (!cfg.on || !cfg.petFleeOn || st.busy) return;   // 寵物被打逃跑：照 petFleeOn，半自動一樣會做
    const e = W() && W().ents && W().ents.get(attackerId);
    if (!e || !e.obj || attackerId === selfId()) return;
    const isPc = e.obj.kind === 'pc';
    const isMobHit = e.obj.kind === 'npc' && !e.obj.master;
    if (isPc && !cfg.petFleePc) return;
    if (isMobHit && !cfg.petFleeMob) return;
    if (!isPc && !isMobHit) return;
    if (Date.now() - (st.petFleeAt || 0) < 8000) return;
    st.petFleeAt = Date.now();
    log('🐾 寵物被' + (isPc ? '玩家' : '怪') + '攻擊 → 瞬移');
    randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '寵物被攻擊');
  }

  // 說話卷軸：打開傳送書 → 拿到各村莊 NPC 傳送清單（村莊→NPC→id）
  async function petBook() {
    const sc = findItem('說話卷軸');
    if (!sc) return null;
    const wait = waitMsg((m) => m.t === 'teleport.list', 5000);
    send({ t: 'item.use', id: sc.id });
    const m = await wait;
    return m ? m.groups : null;
  }
  // 傳送書每一列的名稱（真實遊戲欄位是 r.n，相容舊的 r.name）
  const bookRowName = (r) => nm(r && (r.n !== undefined ? r.n : r.name) || '');
  function bookRows(groups) { const out = []; for (const g of groups || []) for (const r of g.rows || []) if (!r.off) out.push(r); return out; }
  function bookRowFor(groups, word) { return bookRows(groups).find((r) => bookRowName(r).includes(word)) || null; }
  function petStorageId(groups) { const r = bookRowFor(groups, '寵物保管'); return r ? r.id : 0; }
  // 走不到某個 NPC 時：用「說話卷軸」傳送書飛到名稱相符的點（說話卷軸是新手前 3 天的道具，過了就沒有）
  async function flyBook(word) {
    if (!findItem('說話卷軸')) return false;
    const groups = await petBook();
    const r = groups && bookRowFor(groups, word);
    if (!r) return false;
    log('🧭 走不到「' + word + '」→ 用說話卷軸飛到「' + bookRowName(r) + '」');
    send({ t: 'teleport.go', id: r.id });
    if (!(await teleported(10000))) { log('⚠ 說話卷軸傳送「' + word + '」沒成功'); return false; }
    await sleep(2000);
    return true;
  }
  // 一鍵建檔：趁「說話卷軸」還在（新手前 3 天的道具，之後回收就永遠沒有），
  // 自動飛過傳送書上的每個村莊 NPC，讓 trackMap／rememberNpcs 把地圖與 NPC 位置「永久」記下來並回傳主控。
  // 村莊之後靠回家卷軸／傳送師永遠到得了，所以記住的村內 NPC 位置是永久有效的。
  async function survey() {
    if (st.busy) { log('⚠ 正在「' + st.busy + '」，等一下再建檔'); return false; }
    st.busy = '建檔'; st.surveyStop = false;
    try {
      await stopHunt();
      const groups = await petBook();
      if (!groups) { log('❌ 建檔：背包沒有「說話卷軸」。這個道具只有新手前 3 天有，回收後就拿不回來，所以村莊 NPC 建檔只能趁現在做。'); return false; }
      const total = bookRows(groups).length;
      log('📋 開始建檔：會飛去傳送書上的 ' + total + ' 個點，把地圖和 NPC 位置永久記下來（會回傳主控）。想中斷按「停止」。');
      let i = 0, okn = 0;
      for (const g of groups) {
        const vn = nm((g && (g.v || g.name)) || '');
        for (const r of (g && g.rows) || []) {
          if (st.surveyStop) { log('⏹ 建檔已中斷（記了 ' + okn + '/' + total + '）'); return true; }
          if (r.off) continue;
          i++;
          const name = (vn ? vn + ' ' : '') + bookRowName(r);
          log('📋 ' + i + '/' + total + '：飛去「' + name + '」');
          const tele = teleported(12000);
          send({ t: 'teleport.go', id: r.id });
          if (!(await tele)) { log('　⚠ 「' + name + '」沒反應，跳過'); continue; }
          await sleep(3200);               // 站穩，讓 trackMap 記住這張地圖＋進場座標
          rememberNpcs();                  // 記住這裡看得到的 NPC 位置
          const p = posHere();
          log('　✔ ' + mapNm(W().mapId) + '（' + (p ? p.gx + ',' + p.gy : '?') + '）');
          okn++;
          if (st.dead) { log('💀 建檔中角色死亡，中止。等你處理好再按一次建檔。'); return false; }
        }
      }
      log('✅ 村莊 NPC 建檔完成：記了 ' + okn + ' 個點（地圖＋NPC 位置已永久存下、回傳主控）。回村。');
      try { await goHome(); } catch (e) { /* 回不了村就算了 */ }
      return true;
    } catch (e) { log('❌ 建檔失敗：' + e.message); return false; }
    finally {
      st.busy = ''; st.surveyStop = false;
      if (cfg.on && !semi()) { log('▶ 建檔結束，回去繼續掛機'); try { onStart(); } catch (e) { /* 忽略 */ } }
    }
  }
  // ======================= 村莊／傳送師資料（建檔）=======================
  // ydHelper.villages = { 村名: { name, mapId, gx, gy（傳送師位置）, tele: 傳送師名, dests: [{ name, price, act }], at } }
  // 傳送師第二頁（teleportURL）每一行在網頁裡是 <span data-action="teleport gludin-kent">肯特：220金幣</span>，
  // 讀這個就知道每個傳送師可以去哪、多少錢、要送什麼指令（跟你用滑鼠點那一行一模一樣）。
  const VIL_KEY = 'ydHelper.villages';
  function villages() { try { return JSON.parse(localStorage.getItem(VIL_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function villagesSave(V) { try { localStorage.setItem(VIL_KEY, JSON.stringify(V)); } catch (e) { /* 忽略 */ } }
  const vnorm = (s) => String(s || '').replace(/[【】\s]/g, '').replace(/(村|村莊)$/, '');
  function villageByName(n) { const V = villages(), k = vnorm(n); return Object.values(V).find((v) => vnorm(v.name) === k) || null; }
  // 畫面左下角的村莊名稱（遊戲有顯示，網頁讀得到）
  function villageLabel() {
    try {
      for (const el of document.querySelectorAll('.m-csb__label')) { const t = (el.textContent || '').trim(); if (/^[^\s：:0-9]{1,8}(村|之島)$/.test(t)) return t; }
    } catch (e) { /* 忽略 */ }
    return '';
  }
  // 現在在哪個村莊（看左下角名稱；讀不到就找同一張地圖、80 格內最近的村莊）
  function currentVillage() {
    const lab = villageLabel(); if (lab) { const v = villageByName(lab); if (v) return v; }
    const w = W(), me = selfEnt(); if (!w || !me) return null;
    let best = null, bd = 81;
    for (const v of Object.values(villages())) if (v.mapId === w.mapId) { const d = cheb(me, v); if (d < bd) { bd = d; best = v; } }
    return best;
  }
  // 讀目前打開的傳送師第二頁
  function readTeleDests() {
    const out = [];
    try {
      for (const el of document.querySelectorAll('[data-action]')) {
        const act = el.getAttribute('data-action') || '', txt = (el.textContent || '').trim();
        if (!/^teleport/i.test(act) || !txt) continue;
        const m = /^(.+?)\s*[：:]\s*(?:金幣\()?\s*(\d+)/.exec(txt);
        out.push({ name: m ? m[1].trim() : txt, price: m ? Number(m[2]) : 0, act });
      }
    } catch (e) { /* 忽略 */ }
    return out;
  }
  // 跟傳送師對話、打開第二頁，記下目的地
  async function learnTeleporter(npc, vname) {
    send({ t: 'npc.talk', id: npc.obj.id });
    await waitMsg((m) => m.t === 'npc.html', 4000); await sleep(600);
    send({ t: 'npc.action', id: npc.obj.id, action: 'teleportURL' });
    await waitMsg((m) => m.t === 'npc.html', 4000); await sleep(900);
    const dests = readTeleDests();
    closeShopUi();
    if (!dests.length) return null;
    const V = villages(), w = W();
    V[vnorm(vname)] = { name: vname, mapId: w.mapId, gx: npc.gx, gy: npc.gy, tele: nm(npc.obj.name), dests, at: Date.now() };
    villagesSave(V);
    return V[vnorm(vname)];
  }
  // 從某個村莊坐傳送師到別的村莊：找最便宜的轉乘路線（只走「teleport 村莊」這種，地監那種不算）
  function villageRoute(fromName, toName) {
    const V = villages(), from = vnorm(fromName), to = vnorm(toName);
    if (from === to) return [];
    const dist = new Map([[from, 0]]), prev = new Map(), todo = new Set([from]);
    while (todo.size) {
      let u = null; for (const x of todo) if (u === null || dist.get(x) < dist.get(u)) u = x;
      todo.delete(u);
      const v = V[u]; if (!v) continue;
      for (const d of v.dests || []) {
        if (!/^teleport /i.test(d.act)) continue;
        const k = vnorm(d.name); if (!V[k]) continue;
        const c = dist.get(u) + (d.price || 0) + 1;
        if (!dist.has(k) || c < dist.get(k)) { dist.set(k, c); prev.set(k, { from: u, d }); todo.add(k); }
      }
    }
    if (!prev.has(to)) return null;
    const path = []; let c = to;
    while (c !== from) { const x = prev.get(c); path.unshift({ from: x.from, to: c, act: x.d.act, price: x.d.price }); c = x.from; }
    return path;
  }
  // 掛機點離哪個村莊最近（同一張地圖看直線距離；別張地圖看從那個村莊的地圖走記住的入口過去）
  function bestVillageFor(sp) {
    let best = null, bc = Infinity;
    for (const v of Object.values(villages())) {
      let c = Infinity;
      if (v.mapId === sp.mapId) c = cheb(v, sp);
      else {
        const path = findPath(v.mapId, sp.mapId);
        if (path && path.length) { const s0 = path[0]; c = (s0.gx !== undefined ? cheb(v, s0) : 30) + 60 * path.length; }
      }
      if (c < bc) { bc = c; best = v; }
    }
    return best ? { v: best, cost: bc } : null;
  }
  // 我現在這裡到掛機點大概多遠（算法同上）
  function costFromHere(sp) {
    const w = W(), me = selfEnt(); if (!w || !me) return Infinity;
    if (w.mapId === sp.mapId) return cheb(me, sp);
    const path = findPath(w.mapId, sp.mapId);
    if (path && path.length) { const s0 = path[0]; return (s0.gx !== undefined ? cheb(me, s0) : 30) + 60 * path.length; }
    return Infinity;
  }
  // ★回練功點前：如果坐傳送師到別的村莊比較近，就先坐過去（錢不夠就不坐）
  async function villageHop(sp, label) {
    if (!sp || sp.mapId === undefined) return false;
    const cur = currentVillage(); if (!cur) return false;
    const b = bestVillageFor(sp); if (!b || vnorm(b.v.name) === vnorm(cur.name)) return false;
    const here = costFromHere(sp);
    if (here !== Infinity && here <= b.cost + 120) return false;   // 從這裡走過去也差不多近，不花錢
    const route = villageRoute(cur.name, b.v.name);
    if (!route || !route.length) return false;
    const fee = route.reduce((a, x) => a + (x.price || 0), 0);
    if (goldNow() < fee + 50) { log('💸 想坐傳送師去「' + b.v.name + '」比較近，但錢不夠（要 ' + fee + ' 元）'); return false; }
    log('🧙 去' + (label || '練功點') + '：先坐傳送師 ' + route.map((x) => x.from + '→' + x.to).join('、') + '（' + fee + ' 元），「' + b.v.name + '」離目的地最近');
    for (const hop of route) {
      const v = villages()[hop.from];
      const npc = await findNpc(v.tele || '傳送師');
      if (!npc) throw new Error('找不到「' + hop.from + '」的傳送師');
      await walkNear(npc);
      send({ t: 'npc.talk', id: npc.obj.id });
      await waitMsg((m) => m.t === 'npc.html', 4000); await sleep(500);
      send({ t: 'npc.action', id: npc.obj.id, action: 'teleportURL' });
      await waitMsg((m) => m.t === 'npc.html', 4000); await sleep(600);
      const tele = teleported(10000);
      send({ t: 'npc.action', id: npc.obj.id, action: hop.act });
      const ok = await tele; closeShopUi();
      if (!ok) throw new Error('坐傳送師去「' + hop.to + '」沒成功');
      await sleep(2500);
    }
    return true;
  }
  // 一鍵建檔（村莊）：用說話卷軸飛到每個村莊的傳送師、雜貨商、武器商，記下傳送目的地和商店賣什麼。
  // 只看清單、不傳送、不買東西（建檔中買賣都停著）。
  async function teleSurvey(only) {
    if (st.busy) { log('⚠ 正在「' + st.busy + '」，等一下再建檔'); return false; }
    st.busy = '建檔'; st.surveyStop = false;
    let nv = 0, ns = 0;
    try {
      await stopHunt();
      const groups = await petBook(); closeShopUi();
      if (!groups) { log('❌ 建檔：背包沒有「說話卷軸」'); return false; }
      log('📋 開始村莊建檔：每個村莊的傳送師（能去哪、多少錢）＋雜貨商、武器商（賣什麼）。想中斷按「停止」。');
      for (const g of groups) {
        const vname = String((g && (g.v || g.name)) || '').replace(/[【】]/g, '').trim();
        for (const r of (g && g.rows) || []) {
          if (st.surveyStop) { log('⏹ 建檔中斷（村莊 ' + nv + '、商店 ' + ns + '）'); return true; }
          if (r.off) continue;
          if (Array.isArray(only) && only.length && !only.includes(r.id)) continue;
          const rn = bookRowName(r);
          const kind = /傳送師/.test(rn) ? 'tele' : /雜貨|武器|藥水/.test(rn) ? 'shop' : '';
          if (!kind) continue;
          const tele = teleported(12000);
          send({ t: 'teleport.go', id: r.id });
          if (!(await tele)) { log('　⚠ 飛去「' + vname + ' ' + rn + '」沒反應，跳過'); continue; }
          await sleep(2500); rememberNpcs();
          const word = kind === 'tele' ? '傳送師' : (/雜貨/.test(rn) ? '雜貨' : /藥水/.test(rn) ? '藥水' : '武器');
          const findIt = () => { const me = selfEnt(); return ents().filter((e) => e.obj && e.obj.kind === 'npc' && !e.obj.master && !e.dead && nm(e.obj.name).includes(word))
            .sort((a, b) => cheb(a, me) - cheb(b, me))[0]; };
          let npc = findIt();
          for (let k = 0; !npc && k < 6; k++) { await sleep(1000); npc = findIt(); }   // 剛落地 NPC 還沒出現：多等幾秒
          if (!npc) { log('　⚠ 「' + vname + '」附近看不到' + rn); continue; }
          try { await walkNear(npc); } catch (e) { /* 走不到也試著對話 */ }
          if (kind === 'tele') {
            const v = await learnTeleporter(npc, vname);
            if (v) { nv++; log('　🧙 ' + vname + '「' + v.tele + '」可以去：' + v.dests.map((d) => d.name + ' ' + d.price).join('、')); }
            else log('　⚠ ' + vname + '傳送師的清單讀不到');
          } else {
            send({ t: 'npc.talk', id: npc.obj.id });
            await waitMsg((m) => m.t === 'npc.html' || m.t === 'shop.sellList', 4000); await sleep(400);
            send({ t: 'npc.action', id: npc.obj.id, action: 'buy' });
            const sl = await waitMsg((m) => m.t === 'shop.sellList' && !m.skill, 4000);
            closeShopUi();
            if (sl) { ns++; log('　🛒 ' + vname + '「' + nm(npc.obj.name) + '」賣 ' + (sl.items || []).length + ' 樣' + ((sl.items || []).some((x) => /箭/.test(nm(x.name))) ? '（有箭）' : '')); }
            else log('　⚠ ' + vname + '「' + nm(npc.obj.name) + '」打不開購買清單');
          }
          if (st.dead) { log('💀 建檔中角色死亡，中止'); return false; }
        }
      }
      log('✅ 村莊建檔完成：傳送師 ' + nv + ' 個、商店 ' + ns + ' 家（已永久記住）');
      return true;
    } catch (e) { log('❌ 建檔失敗：' + e.message); return false; }
    finally { st.busy = ''; st.surveyStop = false; closeShopUi(); }
  }

  // 自動領寵：說話卷軸飛到寵物保管處 → 走到 NPC → 打開寵物倉庫 → 全部領回
  async function retrievePets(why) {
    if (st.busy) return false;
    st.busy = '領寵';
    const wasHunting = st.hunting;
    try {
      await stopHunt();
      const groups = await petBook();
      if (!groups) { log('⚠ 領寵：背包沒有「說話卷軸」，沒辦法自動飛去寵物保管處（3 天新手期過了就沒有這道具）'); return false; }
      const id = petStorageId(groups);
      if (!id) { log('⚠ 領寵：傳送清單裡找不到「寵物保管處」'); return false; }
      log('🐾 ' + (why || '領寵') + '：飛去寵物保管處');
      send({ t: 'teleport.go', id });
      if (!(await teleported(10000))) { log('❌ 領寵：傳送到寵物保管處沒成功'); return false; }
      await sleep(2500);
      const npc = await findNpc('寵物保管');
      if (!npc) { log('⚠ 領寵：到了但找不到寵物保管處 NPC（它可能在附近，角色走過去看一次就會記住）'); return false; }
      await walkNear(npc);
      send({ t: 'npc.talk', id: npc.obj.id });
      const wl = await waitMsg((m) => m.t === 'wh.list' && (m.kind === 'pet' || /寵物/.test(String(m.kind || ''))), 4000);
      if (!wl) { closeShopUi(); log('⚠ 領寵：打開寵物保管處但沒收到寵物清單'); return false; }
      const rows = wl.items || wl.rows || [];
      if (!rows.length) { closeShopUi(); log('ℹ 寵物保管處裡沒有寄放的寵物'); return false; }
      send({ t: 'wh.take', npcId: wl.npcId || npc.obj.id, kind: 'pet', lines: rows.map((r) => ({ id: r.id !== undefined ? r.id : r.key, count: r.count || 1 })) });
      await sleep(1200); closeShopUi();
      log('🐾 領寵完成：領了 ' + rows.length + ' 隻');
      return true;
    } catch (e) { log('❌ 領寵失敗：' + e.message); notify('領寵失敗：' + e.message); return false; }
    finally { st.busy = ''; if (wasHunting && cfg.on && !st.dead) startHunt(); st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); }
  }

  // ======================= 動作 =======================
  function useItem(it, extra) { send(Object.assign({ t: 'item.use', id: it.id }, extra || {})); }
  function cast(id, extra) { send(Object.assign({ t: 'skill.cast', skillId: Number(id) }, extra || {})); }
  const teleported = (ms) => waitMsg((m) => m.t === 'world.teleport' || m.t === 'world.map' || m.t === 'world.enter', ms);

  // 放技能的 MP 夠不夠：MP 低於 skillMpPct% 就改用道具（讀不到上限就當夠）
  function mpEnough() { return !st.maxMp || st.mp * 100 / st.maxMp >= (cfg.skillMpPct || 0); }
  async function randomTp(by, itemName, skillId, why) {
    if (Date.now() - st.lastTpAt < 3000) return false;
    st.lastTpAt = Date.now();
    // 優先順序由 by 決定（'skill'＝技能優先／'item'＝道具優先）；技能一律看 MP，不足就改用道具。
    // ★亂飛只用「一般」瞬間移動卷軸，絕不碰珍貴的「受祝福（祝瞬）」——祝瞬只留給「飛到指定座標」。
    const word = itemName || '瞬間移動卷軸';
    const plain = items().filter((x) => word && x.n.includes(word) && !x.equipped && x.bless !== 0)[0];
    const skillReady = !!(skillId && mpEnough());
    const useSkill = by === 'skill' ? skillReady : !plain;   // 技能優先：MP 夠就用技能；道具優先：沒一般卷軸了才退用技能
    if (useSkill && skillId) { cast(skillId); log('瞬移（技能）：' + why + (by === 'item' ? '（沒一般卷軸，改用技能）' : '')); }
    else if (plain) {
      if (by === 'skill' && skillId && !skillReady) log('MP 不足（<' + (cfg.skillMpPct || 0) + '%）→ 改用道具瞬移');
      useItem(plain); log('瞬移（' + plain.n + '）：' + why);
    }
    else {
      if (Date.now() - (st.noPlainTpAt || 0) > 30000) { st.noPlainTpAt = Date.now(); log('❌ 沒有「一般的' + word + '」可亂飛（祝瞬留著飛指定座標，不拿來亂飛）'); }
      return false;
    }
    st.lastExpAt = Date.now(); st.lastMobAt = Date.now();   // 送出就先重算，等傳送結果的這幾秒不會再飛一次
    const ok = await teleported(5000);
    st.lastExpAt = Date.now(); st.lastMobAt = Date.now();
    if (ok) setTimeout(afterRandomTp, 1500);   // 掛機中心跟著換（有鎖定範圍的除外）
    return !!ok;
  }
  async function goHome() {
    if (cfg.homeBy === 'skill' && cfg.homeSkill && mpEnough()) cast(cfg.homeSkill);
    else {
      if (cfg.homeBy === 'skill' && cfg.homeSkill) log('MP 不足（<' + (cfg.skillMpPct || 0) + '%）→ 改用道具回村');
      const it = findItem(cfg.homeItem);
      if (!it) throw new Error('背包沒有「' + cfg.homeItem + '」');
      useItem(it);
    }
    if (!(await teleported(10000))) throw new Error('回村沒有成功（10 秒沒反應）');
    await sleep(2500);
  }
  // 走路回某一格（同一張地圖才行）；卡住會重新找路
  async function walkBack(pt, label) {
    const w = W();
    if (!w || pt.gx === undefined) throw new Error('沒有記到' + label + '的格子座標，走不回去');
    if (w.mapId !== pt.mapId) throw new Error(label + '在別張地圖，走不回去（需要受祝福的瞬間移動卷軸）');
    log('🚶 走路回' + label + '（' + pt.gx + ',' + pt.gy + '）');
    const t0 = Date.now(); let last = '', still = 0, fails = 0;
    while (Date.now() - t0 < 6 * 60000) {
      const me = w.self; if (!me) throw new Error('角色不見了');
      if (st.dead) throw new Error('角色死亡');
      if (cheb(me, pt) <= 2) { log('✅ 走到' + label); return; }
      const pos = me.gx + ',' + me.gy;
      still = pos === last ? still + 1 : 0; last = pos;
      if ((!me.stepping && !(me.queue && me.queue.length)) || still >= 8) {
        let ok = false;
        for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [2, 2], [-2, -2], [2, -2], [-2, 2]]) {
          try { if (w.walkTo(pt.gx + dx, pt.gy + dy)) { ok = true; break; } } catch (e) { /* 換下一格 */ }
        }
        if (!ok && ++fails >= 5) throw new Error('找不到路走回' + label);
        still = 0;
      }
      await sleep(1000);
    }
    throw new Error('走回' + label + '超過 6 分鐘');
  }
  async function goTo(pt, label, plain) {
    const w0 = W();
    if (!plain && pt.trail && pt.trail.steps && pt.trail.steps.length && w0 && pt.mapId !== undefined && w0.mapId !== pt.mapId) {
      log('🧭 照記住的路線回' + label + '：' + routeText(pt.trail));
      await followRoute(pt.trail);
      if (W().mapId !== pt.mapId) throw new Error('照路線走完，還是不在' + label + '的地圖');
      await walkBack(pt, label);
      return;
    }
    // 沒有這個點自己的路線 → 用記住的地圖連結查路走過去；
    // 中間有一段走不通 → 標成不通，從現在的位置找別條路（最多換 3 次）
    if (!plain && w0 && pt.mapId !== undefined && w0.mapId !== pt.mapId) {
      const bad = new Set();
      let lastErr = null;
      for (let tries = 0; tries < 4; tries++) {
        const cur = W().mapId;
        if (cur === pt.mapId) { await walkBack(pt, label); return; }
        const path = findPath(cur, pt.mapId, bad);
        if (!path || !path.length) break;
        const tr = { origin: { kind: 'map', mapId: cur }, steps: path };
        log((tries ? '🔀 換別條路回' : '🗺 用記住的地圖連結回') + label + '：' + routeText(tr));
        try {
          await followRoute(tr, bad);
          if (W().mapId !== pt.mapId) throw new Error('照地圖連結走完，還是不在' + label + '的地圖');
          await walkBack(pt, label);
          return;
        } catch (e) {
          lastErr = e;
          if (st.dead) throw e;
          log('⚠ 這條路走不通（' + e.message + '），試試別條');
        }
      }
      if (lastErr) throw new Error('記住的路都走不通：' + lastErr.message);
    }
    const at = { map: pt.map, x: pt.x, y: pt.y };
    const blessed = items().find((x) => x.n.includes(cfg.backItem || '瞬間移動卷軸') && x.bless === 0 && !x.equipped);
    if (cfg.backBy === 'walk' || (cfg.backBy !== 'skill' && !blessed && pt.gx !== undefined && W() && W().mapId === pt.mapId)) {
      await walkBack(pt, label); return;
    }
    // 飛去指定座標：技能(指定傳送) MP 夠就用技能；MP 不足就改用受祝福卷軸（沒卷軸才退回硬放技能）
    if (cfg.backBy === 'skill' && cfg.backSkill && (mpEnough() || !blessed)) cast(cfg.backSkill, { at });
    else if (blessed) {
      if (cfg.backBy === 'skill') log('MP 不足（<' + (cfg.skillMpPct || 0) + '%）→ 改用受祝福卷軸飛回');
      useItem(blessed, { at });
    }
    else throw new Error('沒有「受祝福的' + (cfg.backItem || '瞬間移動卷軸') + '」' + (cfg.backBy === 'skill' ? '、MP 也不足' : '') + '，而且' + label + '在別張地圖，回不去');
    if (!(await teleported(10000))) throw new Error('傳送到' + label + '沒有成功');
    await sleep(2000);
  }
  async function stopHunt() {
    if (!st.hunting) return;
    send({ t: 'hunt.set', on: false });
    await waitMsg((m) => m.t === 'hunt.state' && !m.on, 5000);
    await sleep(500);
  }
  function startHunt() { send({ t: 'hunt.set', on: true }); }

  // 目前位置（世界座標＋格子＋怎麼走進來的路線）
  function spotHere() {
    const w = W(); const p = w && w.selfWorld && w.selfWorld();
    if (!p) return null;
    const me = w.self;
    const spot = Object.assign({}, p, me ? { gx: me.gx, gy: me.gy, mapId: w.mapId } : {});
    const tr = st.trail;
    if (tr && tr.steps.length && tr.steps[tr.steps.length - 1].toMap === w.mapId) spot.trail = JSON.parse(JSON.stringify(tr));
    return spot;
  }
  async function rememberSpot() {
    const w = W(); const p = w && w.selfWorld && w.selfWorld();
    if (!p) throw new Error('讀不到目前位置');
    st.spot = spotHere();
    // 也存成記憶座標（有的伺服器要記憶座標才能傳）
    const name = '輔助練功點';
    if (st.bookmarks.some((b) => nm(b.name) === name)) { send({ t: 'bookmark.delete', name }); await sleep(600); }
    send({ t: 'bookmark.add', name });
    const r = await waitMsg((m) => m.t === 'bookmark.add' && m.item && nm(m.item.name) === name, 3000);
    if (r && r.item && r.item.map !== undefined) st.spot = Object.assign({}, st.spot, { map: r.item.map, x: r.item.x, y: r.item.y });
  }

  // 走到 NPC 旁邊
  async function walkNear(npc) {
    const w = W(); const t0 = Date.now(); st.walkNearFail = 0;
    while (Date.now() - t0 < 60000) {
      const me = w.self; if (!me) throw new Error('角色不見了');
      const cur = w.ents.get(npc.obj.id) || npc;
      if (cheb(me, cur) <= 2) return true;
      if (!me.stepping && !(me.queue && me.queue.length)) {
        let ok = false;
        for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1], [0, 0]]) {
          try { if (w.walkTo(cur.gx + dx, cur.gy + dy)) { ok = true; break; } } catch (e) { /* 換下一格 */ }
        }
        if (!ok) {
          st.walkNearFail = (st.walkNearFail || 0) + 1;
          if (st.walkNearFail >= 6) { st.walkNearFail = 0; throw new Error('走不到商人「' + nm(cur.obj.name) + '」旁邊'); }
        } else st.walkNearFail = 0;
      }
      await sleep(700);
    }
    throw new Error('走到商人花太久');
  }
  function npcPosKey(map, name) { return 'ydHelper.npc.' + map + '.' + name; }
  function rememberNpcs() {
    const w = W(); if (!w) return;
    for (const e of ents()) if (e.obj && e.obj.kind === 'npc' && (e.obj.npc === 'n' || e.obj.npc === undefined)) {
      const n = nm(e.obj.name); if (!n) continue;
      try { localStorage.setItem(npcPosKey(w.mapId, n), JSON.stringify({ gx: e.gx, gy: e.gy })); } catch (x) { /* 忽略 */ }
    }
  }
  // 已知 NPC 位置（地圖編號 → 名稱 → 格子座標）。遊戲不提供 NPC 清單，所以：內建 + 角色看過一次就記住。
  const NPC_POS = {
    0: { '雜貨商 潘朵拉': [385, 243], '煙火商人 庫德': [380, 251] },   // 說話之島村（2026-11-27 實測）
  };
  function knownNpcSpots(word) {
    const w = W(), out = [];
    const pre = 'ydHelper.npc.' + w.mapId + '.';
    for (let k = 0; k < localStorage.length; k++) {
      const key = localStorage.key(k);
      if (key && key.startsWith(pre) && key.slice(pre.length).includes(word)) {
        try { const p = JSON.parse(localStorage.getItem(key)); out.push({ n: key.slice(pre.length), gx: p.gx, gy: p.gy }); } catch (e) { /* 忽略 */ }
      }
    }
    const tbl = NPC_POS[w.mapId] || {};
    for (const n of Object.keys(tbl)) if (n.includes(word) && !out.some((o) => o.n === n)) out.push({ n, gx: tbl[n][0], gy: tbl[n][1] });
    return out;
  }
  const npcNamed = (word) => ents().find((x) => x.obj && x.obj.kind === 'npc' && !x.dead && nm(x.obj.name).includes(word));
  async function findNpc(word) {
    const w = W();
    let e = npcNamed(word);
    if (e) return e;
    // 看不到：走到記得的位置（內建的或之前看過的），一邊走一邊找
    const spots = knownNpcSpots(word);
    if (!spots.length && !findItem('說話卷軸')) { log('⚠ 不知道「' + word + '」在哪：請自己走到看得到他的地方一次，之後就會記住（或帶「說話卷軸」，我可以自己飛過去）'); return null; }
    const me0 = selfEnt();
    for (const p of spots) {
      if (me0 && cheb(me0, p) > 100) continue;   // 大地圖上別的村莊的同名 NPC：不走過去
      log('🚶 走去找「' + p.n + '」（' + p.gx + ',' + p.gy + '）');
      let ok = false;
      for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, -1], [2, 0], [0, 2]]) {
        try { if (w.walkTo(p.gx + dx, p.gy + dy)) { ok = true; break; } } catch (x) { /* 換下一格 */ }
      }
      if (!ok) continue;
      const t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        await sleep(800);
        e = npcNamed(word);
        if (e) return e;
        if (w.self && !w.self.stepping && !(w.self.queue && w.self.queue.length)) break;
      }
    }
    // 看得到的走不到、也沒記住位置 → 用說話卷軸傳送書飛過去
    if (await flyBook(word)) {
      const t0 = Date.now();
      while (Date.now() - t0 < 8000) { await sleep(500); e = npcNamed(word); if (e) return e; }
    }
    return npcNamed(word) || null;
  }
  // ======================= 商人記憶：每個村莊（地圖）各自記住哪個商人賣什麼、收不收東西 =======================
  // 存在 localStorage：ydHelper.shop.<地圖編號>.<商人名稱> = { sells: [賣的東西], buys: 收不收東西, at }
  const SHOP_PRE = 'ydHelper.shop.';
  function shopMem(map, name) { try { return JSON.parse(localStorage.getItem(SHOP_PRE + map + '.' + name) || 'null'); } catch (e) { return null; } }
  function shopSave(name, patch) {
    const w = W(); if (!w || w.mapId === undefined || !name) return;
    const o = Object.assign(shopMem(w.mapId, name) || {}, patch, { at: Date.now() });
    try { localStorage.setItem(SHOP_PRE + w.mapId + '.' + name, JSON.stringify(o)); } catch (e) { /* 忽略 */ }
  }
  // 這個村莊記得的商店 → [{ n, sells, buys }]
  function shopsHere() {
    const w = W(), out = []; if (!w) return out;
    const pre = SHOP_PRE + w.mapId + '.';
    try {
      for (let k = 0; k < localStorage.length; k++) {
        const key = localStorage.key(k);
        if (key && key.startsWith(pre)) { const o = JSON.parse(localStorage.getItem(key) || 'null'); if (o) out.push(Object.assign({ n: key.slice(pre.length) }, o)); }
      }
    } catch (e) { /* 忽略 */ }
    return out;
  }
  // 商店訊息是哪個商人的：用訊息裡的 npcId 找畫面上的 NPC，找不到就用最後一次對話的 NPC
  function shopOwner(m) {
    const w = W(), id = m.npcId || (st.talk && st.talk.id);
    const e = w && w.ents && id && w.ents.get(id);
    if (e && e.obj) return nm(e.obj.name);
    return st.talk && st.talk.id === id && Date.now() - st.talk.at < 120000 ? st.talk.name : '';
  }
  // 商店有沒有賣這樣補給（名稱完全相同，或包含）
  const sellsIt = (sells, name) => (sells || []).some((x) => x === name || x.includes(name));
  // 名稱片段 → 這個村莊裡對得上的商人全名（畫面上看得到的＋記得位置的＋記得商店的）
  function npcNamesHere(word, onlyShopkeeper) {
    const out = new Set();
    for (const e of ents()) if (e.obj && e.obj.kind === 'npc' && !e.obj.master && !e.dead && (!onlyShopkeeper || e.obj.npc === 'n')) { const n = nm(e.obj.name); if (n && n.includes(word)) out.add(n); }
    for (const p of knownNpcSpots(word)) out.add(p.n);
    for (const s of shopsHere()) if (s.n.includes(word)) out.add(s.n);
    return [...out];
  }
  // 離我多遠（不知道位置回傳 NPC_UNKNOWN）
  const NPC_UNKNOWN = 1e9;
  function npcDist(name) {
    const me = selfEnt(); if (!me) return NPC_UNKNOWN;
    const e = ents().find((x) => x.obj && x.obj.kind === 'npc' && nm(x.obj.name) === name);
    if (e) return cheb(e, me);
    const p = knownNpcSpots(name).find((o) => o.n === name);
    return p ? cheb(p, me) : NPC_UNKNOWN;
  }
  // 背包裡還有沒有要賣的
  function sellables() {
    const sellW = words(cfg.sellNames), keepW = words(cfg.keepNames).concat(cfg.supplies.map((s) => s.name).filter(Boolean));
    return items().filter((it) => !it.equipped && (inList(it.n, cfg.sellList) || hit(it.n, sellW)) && !hit(it.n, keepW));
  }
  // 這次回村下一個要找的商人（找過的不再找）：
  //   1. 缺的補給 → 這個村莊記得「有賣」的商人，能一次買最多樣的先去（設定的商人優先、再來是近的）
  //   2. 有東西要賣 → 記得「會收」的商人
  //   3. 還有不知道誰賣的 → 去還沒打開過商店的商人看看（先找設定的，再找名字有「商」的）
  // 缺的補給 → 說話卷軸傳送書裡該找的店家名稱片段（箭→武器商；水/藥/血/魔力→雜貨商、藥水商；其他→雜貨商）
  function bookShopCands(left, toSell) {
    const w = new Set();
    for (const x of left || []) {
      const n = x.s.name || '';
      if (x.s.bow || /箭/.test(n)) w.add('武器商');
      else if (/水|藥|血|魔力|魔/.test(n)) { w.add('雜貨商'); w.add('藥水商'); }
      else w.add('雜貨商');
    }
    if (toSell) w.add('雜貨商');
    return [...w];
  }
  function nextMerchant(done, tried, opts) {
    const pref = words(cfg.merchants);
    const rank = (n) => { const i = pref.findIndex((p) => n.includes(p)); return (i < 0 ? 99 : i) * 1000 + Math.min(999, npcDist(n)); };
    const want = (opts && opts.buy === false) ? [] : needs().filter((x) => !tried.has(x.s.name) && !poorSkip(x.s));
    const toSell = sellables().length > 0;
    // 太遠的商人不去：亞丁大陸這種大地圖上有好幾個村莊，別跑去別的村莊找（就地補貨只找看得到的）
    const maxD = (opts && opts.maxD) || 0;
    const tooFar = (n) => { if (!maxD) return false; const d = npcDist(n); return d >= NPC_UNKNOWN ? !!(opts && opts.here) : d > maxD; };
    const shops = shopsHere().filter((s) => !done.has(s.n) && !tooFar(s.n));
    // 1. 有賣缺的東西
    const sell1 = shops.map((s) => ({ s, k: want.filter((x) => sellsIt(s.sells, x.s.name)) })).filter((x) => x.k.length)
      .sort((a, b) => b.k.length - a.k.length || rank(a.s.n) - rank(b.s.n))[0];
    if (sell1) return { n: sell1.s.n, why: '買 ' + sell1.k.map((x) => x.s.name).join('、') };
    // 2. 會收東西
    if (toSell) {
      const b = shops.filter((s) => s.buys === true).sort((a, c) => rank(a.n) - rank(c.n))[0];
      if (b) return { n: b.n, why: '賣東西' };
    }
    // 3. 沒打開過商店的商人
    // ★只算「這個村莊」的商店（大地圖上別的村莊有賣不算），不然會以為有人賣、就不去問這村的商人，結果什麼都沒買就走
    const left = want.filter((x) => !shopsHere().some((s) => !tooFar(s.n) && sellsIt(s.sells, x.s.name)));
    if (left.length || toSell) {
      const unknown = (n) => {
        if (done.has(n) || tooFar(n)) return false;
        const s = shopMem(W().mapId, n);
        return left.length ? !(s && s.sells) : !(s && s.buys !== undefined);
      };
      let cand = [];
      for (const p of pref) cand = cand.concat(npcNamesHere(p, false));
      cand = cand.concat(npcNamesHere('商', true));
      cand = [...new Set(cand)].filter(unknown).sort((a, b) => rank(a) - rank(b));
      // 這個村莊看不到、也沒記住任何商人 → 用說話卷軸傳送書能到的店家（findNpc 會自己飛過去）
      if (!cand.length && !(opts && opts.here) && findItem('說話卷軸')) cand = bookShopCands(left, toSell).filter((n) => !done.has(n));
      if (cand.length) return { n: cand[0], why: left.length ? '看看有沒有賣 ' + left.map((x) => x.s.name).join('、') : '賣東西' };
      if (left.length && !(opts && opts.quiet)) log('⚠ 這個村莊不知道誰賣「' + left.map((x) => x.s.name).join('、') + '」：請自己打開一次那個商人的「購買」，之後就會記住');
    }
    return null;
  }
  // 所有算得上「商人」的名字（站在旁邊時判斷要不要就地買用）
  function merchantList() {
    const out = new Set(shopsHere().filter((s) => (s.sells && s.sells.length) || s.buys).map((s) => s.n));
    for (const p of words(cfg.merchants)) out.add(p);
    for (const e of ents()) if (e.obj && e.obj.kind === 'npc' && e.obj.npc === 'n' && nm(e.obj.name).includes('商')) out.add(nm(e.obj.name));
    return [...out];
  }
  function merchantNear(r) {
    const me = selfEnt(); if (!me) return null;
    const ms = merchantList();
    return ents().find((e) => e.obj && e.obj.kind === 'npc' && !e.dead && ms.some((m) => nm(e.obj.name).includes(m)) && cheb(e, me) <= r) || null;
  }
  // 整包賣的東西（例如「箭(10)」＝買 1 份給 10 支）
  function packOf(raw) {
    const m = /\((\d+)\)\s*$/.exec(String(raw || '').replace(/\$(\d+)/g, (x, n) => DESC[Number(n) + 1] || x));
    return m ? Math.max(1, Number(m[1])) : 1;
  }
  function closeShopUi() {
    for (const sel of ['.npc-store', '.npc-dialogue', '#wl-npc']) {
      const el = document.querySelector(sel); if (el) el.hidden = true;
    }
  }
  function needs() {
    const bow = usingBow();
    return cfg.supplies.filter((s) => s.name && s.target > 0 && (!s.bow || bow))
      .map((s) => ({ s, have: countOf(s.name) }))
      .filter((x) => x.have < x.s.target);
  }
  // 商人的「賣」清單裡，哪些是設成要賣的（裝備中、補給、不賣清單的不算）
  function sellLines(bl) {
    const sellW = words(cfg.sellNames), keepW = words(cfg.keepNames).concat(cfg.supplies.map((s) => s.name).filter(Boolean));
    return (bl.items || []).map((x) => st.inv.get(x.id)).filter(Boolean)
      .map((it) => ({ it, n: nm(it.name) }))
      .filter((x) => !x.it.equipped && (inList(x.n, cfg.sellList) || hit(x.n, sellW)) && !hit(x.n, keepW))
      .map((x) => ({ id: x.it.id, count: x.it.count || 1 }));
  }
  function semi() { return cfg.mode === 'semi'; }
  // 自己打開商人的「購買」畫面 → 輔助開著就照補給清單買
  async function buyOpened(sl) {
    if (!cfg.on || st.busy || st.dead || !cfg.supplyOn || !st.invKnown) return;
    if (!needs().length) return;
    st.busy = '買東西';
    try {
      await sleep(400);
      log('🛒 購買畫面打開了 → 照補給清單買');
      await buyAll(sl, sl.npcId || (st.talk && st.talk.id), shopOwner(sl) || '商人');
      closeShopUi();
    } catch (e) { log('❌ 買東西失敗：' + e.message); }
    finally { st.busy = ''; }
  }
  // 自己打開商人的「販賣」畫面 → 輔助開著就直接把設成「回村賣掉」的東西賣掉
  async function sellOpened(bl) {
    if (!cfg.on || st.busy || st.dead) return;
    const lines = sellLines(bl);
    if (!lines.length) {
      if (Date.now() - (st.sellHintAt || 0) > 60000) { st.sellHintAt = Date.now(); log('ℹ 打開了販賣畫面，但背包沒有設成「回村賣掉」的東西：請到「背包」分頁，把要賣的選起來按「← 回村賣掉」'); }
      return;
    }
    st.busy = '賣東西';
    try {
      await sleep(400);
      send({ t: 'shop.sell', npcId: bl.npcId || (st.talk && st.talk.id), lines });
      log('💰 販賣畫面打開了 → 賣掉 ' + lines.length + ' 種物品');
      await sleep(1200);
      closeShopUi();
    } finally { st.busy = ''; }
  }
  // 跟一個商人買賣；回傳這個商人有賣的補給名稱（買過就不再找別人買）
  async function trade(npc) {
    const id = npc.obj.id; const label = nm(npc.obj.name);
    send({ t: 'npc.talk', id });
    const talked = await waitMsg((m) => (m.t === 'npc.html' || m.t === 'shop.sellList' || m.t === 'shop.buyList'), 4000);
    // 賣（記得這個商人不收東西就不問）
    const sellW = words(cfg.sellNames), keepW = words(cfg.keepNames).concat(cfg.supplies.map((s) => s.name).filter(Boolean));
    const mem = shopMem(W().mapId, label);
    if ((sellW.length || (cfg.sellList || []).length) && sellables().length && !(mem && mem.buys === false)) {
      send({ t: 'npc.action', id, action: 'sell' });
      const bl = await waitMsg((m) => m.t === 'shop.buyList', 4000);
      if (!bl && talked) shopSave(label, { buys: false });
      if (bl) {
        const lines = sellLines(bl);
        if (lines.length) {
          send({ t: 'shop.sell', npcId: bl.npcId || id, lines });
          log('賣掉 ' + lines.length + ' 種物品（' + label + '）');
          await sleep(1200);
        }
      }
    }
    // 買（記得這個商人沒賣缺的東西就不問）
    const nd = needs();
    let got = [];
    if (nd.length && !(mem && mem.sells && !nd.some((x) => sellsIt(mem.sells, x.s.name)))) {
      send({ t: 'npc.action', id, action: 'buy' });
      const sl = await waitMsg((m) => m.t === 'shop.sellList' && !m.skill, 4000);
      if (!sl && talked) shopSave(label, { sells: [] });
      if (sl) got = await buyAll(sl, id, label);
    }
    closeShopUi();
    return got;
  }
  // 買東西：補給清單由上到下＝優先順序。錢不夠時：
  //   第 1 輪：照優先順序，每樣先補到「少於幾個」那條線（大家都先有最低量，才不會一出門又回村）
  //   第 2 輪：照優先順序，再補到「買到幾個」，錢用完就停
  // 讀不到金幣（背包沒有這一格）就不限制，交給遊戲判斷
  async function buyAll(sl, id, label) {
    const rows = sl.items || [];
    let gold = goldNow();
    const bought = new Map();   // 名稱 → 這次買了幾份
    const warned = new Set();
    const plan = [];
    for (const x of needs()) {
      // 名稱完全相同優先（避免「治癒藥水」買成「強力治癒藥水」）
      const row = rows.find((r) => nm(r.name) === x.s.name) || rows.find((r) => nm(r.name).includes(x.s.name));
      if (!row) { log('⚠ ' + label + '沒賣「' + x.s.name + '」'); continue; }
      plan.push({ s: x.s, row, pack: packOf(row.name), price: Number(row.price) || 0, base: x.have });
    }
    // 錢夠全部買到目標量 → 一次買足；不夠才分兩輪
    const total = plan.reduce((a, p) => a + Math.max(0, Math.ceil((p.s.target - p.base) / p.pack)) * p.price, 0);
    for (const pass of gold >= total ? [2] : [1, 2]) {
      for (const p of plan) {
        const have = p.base + (bought.get(p.s.name) || 0) * p.pack;   // 用買之前的數量算（背包更新會晚到）
        const goal = pass === 1 ? Math.min(p.s.target, p.s.min) : p.s.target;
        let n = Math.min(9999, Math.ceil((goal - have) / p.pack));
        if (n <= 0) continue;
        const can = p.price > 0 ? Math.floor(gold / p.price) : n;
        if (can < n) {
          if (can <= 0) {
            if (!warned.has(p.s.name)) { warned.add(p.s.name); log('❌ 金幣不夠買「' + p.s.name + '」（剩 ' + gold + ' 元）'); }
            continue;
          }
          log('⚠ 金幣不夠，「' + p.s.name + '」只買 ' + can + ' 份（想買 ' + n + ' 份）');
          n = can;
        }
        send({ t: 'shop.buy', npcId: sl.npcId || id, lines: [{ orderId: p.row.orderId, count: n }] });
        const fail = await waitMsg((m) => m.t === 'sys.code' && m.id === 3559, 1500);
        if (fail) { log('❌ 金幣不足，「' + p.s.name + '」沒買到'); gold = 0; continue; }
        gold -= n * p.price;
        bought.set(p.s.name, (bought.get(p.s.name) || 0) + n);
        log('買了：' + nm(p.row.name) + (p.pack > 1 ? '(' + p.pack + ')' : '') + '×' + n + (p.pack > 1 ? '（共 ' + n * p.pack + '）' : '') + '，' + n * p.price + ' 元（' + label + '）');
        await sleep(600);
      }
    }
    // 買完還低於「少於幾個」的 → 記成「缺錢」：之後錢夠了才再為它回村，不會一直來回卡住
    for (const p of plan) {
      const have = p.base + (bought.get(p.s.name) || 0) * p.pack;   // 用買之前的數量算（背包更新會晚到）
      if (have < p.s.min) st.poor.set(p.s.name, { price: p.price, pack: p.pack });
      else st.poor.delete(p.s.name);
    }
    return plan.map((p) => p.s.name);
  }
  function goldNow() { return items().some((it) => it.n === '金幣') ? countOf('金幣') : Infinity; }
  // 「缺錢」的補給：錢夠補到（少於幾個 ×2，最多到買到幾個）才再回村
  function poorSkip(s) {
    const p = st.poor.get(s.name); if (!p) return false;
    const have = countOf(s.name);
    if (have >= s.min) { st.poor.delete(s.name); return false; }
    const need = Math.ceil((Math.min(s.target, s.min * 2) - have) / p.pack) * p.price;
    return goldNow() < need;
  }

  async function supplyTrip(why, opts) {
    if (st.busy) return;
    st.busy = '回村補給';
    const wasHunting = st.hunting || (opts && opts.resume);
    const here = opts && opts.here;   // 人已經在商人旁邊：就地買賣，不回村也不回練功點
    log((here ? '🛒 就地補貨：' : '🏠 回村補給：') + why);
    // 補完回哪裡：在外面掛機 → 回原地點（回村前站的位置）；人在村莊才去選好的掛機點
    const inTown = !!(W() && (W().inVillage || (homeMapId() !== undefined && W().mapId === homeMapId())));
    const useList = SL().length > 0;
    const use = !here && !useList && !(opts && opts.spot) && inTown ? activeSpot() : null;
    // 掛機地圖排程：補完要去哪一列（指定的／每次回城就換下一個／原本那一列）
    let target = !here && useList ? (opts && opts.target) || null : null;
    if (!here && useList && !target) {
      const cur = curEntry();
      if (ROT().afterHome) { target = nextEntry(cur); if (target && cur && target.id !== cur.id) log('🔁 每次回城後切換掛機點 → 補完去「' + entryLabel(target) + '」'); }
      else if (cur && entryOk(cur)) target = cur;
      else target = nextEntry(cur);
    }
    try {
      if (!here) {
        if (target && target.key === 'here' && !st.hereSpot) { const sp = spotHere(); if (sp && sp.gx !== undefined) st.hereSpot = sp; }
        if (target) await stopHunt();
        else if (opts && opts.spot) st.spot = opts.spot;
        else if (use) st.spot = use.spot;
        else await rememberSpot();
        await stopHunt();
        if (!(opts && opts.alreadyHome)) await goHome();
      }
      rememberNpcs();
      // 依這個村莊記得的商店挑商人：缺什麼就去找有賣的，賣完、買完就不再多跑
      const done = new Set(), tried = new Set();
      // ★回村一定先去「雜貨店」和「武器店」各一次（藥水、卷軸在雜貨店；箭在武器店，少數雜貨店也有箭）
      if (!here) {
        for (const word of ['雜貨', '武器']) {
          const me = selfEnt();
          const cands = npcNamesHere(word, false).filter((n) => !done.has(n))
            .map((n) => ({ n, d: npcDist(n) })).filter((x) => x.d <= 100).sort((a, b) => a.d - b.d);
          if (!cands.length) { log('⚠ 這個村莊附近找不到「' + word + '」商人'); continue; }
          const n0 = cands[0].n; done.add(n0);
          log('🛒 回村必去：「' + n0 + '」');
          const npc = await findNpc(n0);
          if (!npc) { log('⚠ 找不到「' + n0 + '」'); continue; }
          try { await walkNear(npc); for (const x of await trade(npc)) tried.add(x); }
          catch (e2) { if (st.dead) throw e2; log('⚠ ' + e2.message); closeShopUi(); }
          rememberNpcs();
          void me;
        }
      }
      for (let i = 0; i < 8; i++) {
        const pick = nextMerchant(done, tried, { maxD: here ? 20 : 100, here });
        if (!pick) { if (!i) log('⚠ 這個村莊找不到可以買賣的商人（附近沒有名字有「商」的 NPC，也沒有記得的商店），只回村不買賣'); break; }
        done.add(pick.n);
        log('🛒 找「' + pick.n + '」：' + pick.why);
        const npc = await findNpc(pick.n);
        if (!npc) { log('⚠ 找不到商人「' + pick.n + '」，換下一個'); continue; }
        try {
          await walkNear(npc);
          for (const n of await trade(npc)) tried.add(n);
        } catch (e2) {
          if (st.dead) throw e2;
          log('⚠ ' + e2.message + '，換下一個商人');
          closeShopUi();
        }
        rememberNpcs();
      }
      const left = needs().filter((x) => x.have < x.s.min);
      // ★防止「回村→回練功點→馬上又說不夠→再回村」無限循環：這趟買不到的，30 分鐘內不再為它回村
      const cool = st.supplyCool || (st.supplyCool = new Map());
      for (const s of cfg.supplies) if (s.name && !left.some((x) => x.s.name === s.name)) cool.delete(s.name);
      for (const x of left) cool.set(x.s.name, Date.now() + 30 * 60000);
      if (left.length) log('⚠ 還不夠：' + left.map((x) => x.s.name + ' ' + x.have).join('、') + '（這裡買不到，30 分鐘內不會再為它回村，免得來回跑）');
      if (here) { log('✅ 補貨完成'); return; }
      if (opts && opts.full) {
        const f = fullNow();
        if (f) { st.fullStuck = true; log('⚠ 賣完還是滿的（' + f + '）：剩下的東西沒設成「回村賣掉」，先回去練功，等東西變少才會再為這個回村'); }
      }
      if (target) {
        st.curSpot = target.id;
        await travelEntry(target);
        st.spotFail.delete(target.id); st.spotOk.set(target.id, Date.now());
        st.spotSince = Date.now(); st.spotTpAt = Date.now();
        if (target.tpArrive) { await randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '到達後瞬移'); }
        startHunt(); log('✅ 補給完成，到掛機點「' + entryLabel(target) + '」開始練功');
        return;
      }
      if (use) { const plan = await travel(st.spot, '掛機點「' + use.name + '」'); await arrived(st.spot, '掛機點「' + use.name + '」'); markSpot(use.key, { ok: plan.how, fail: '' }); }
      else {
        try { await villageHop(st.spot, '練功點'); } catch (e) { log('⚠ 坐傳送師失敗（' + e.message + '），改用原本的路'); }
        await goTo(st.spot, '練功點'); await arrived(st.spot, '練功點');
      }
      if (wasHunting) { startHunt(); log('✅ 補給完成，回到練功點繼續練功'); }
      else log('✅ 補給完成，回到練功點');
    } catch (e) {
      st.supplyFailAt = Date.now();   // 失敗後 5 分鐘內不再自動回村（避免一直回村→失敗→回村）
      log('❌ 補給中斷：' + e.message + '（5 分鐘內不會再自動回村）');
      notify('補給中斷：' + e.message);
      if (use) markSpot(use.key, { fail: e.message });
      if (target) st.spotFail.set(target.id, e.message);
    } finally {
      closeShopUi();
      st.busy = '';
      st.lastExpAt = Date.now(); st.lastMobAt = Date.now();
    }
  }

  // ======================= 身上滿了 =======================
  // 負重或背包格數到設定值 → 回傳原因（沒滿回傳 ''）
  function fullNow() {
    const wp = weightPct();
    if (cfg.weightPct > 0 && wp >= cfg.weightPct) return '負重 ' + wp + '%';
    const max = st.invMax || 180;
    if (cfg.bagLeft > 0 && st.inv.size >= max - cfg.bagLeft) return '背包 ' + st.inv.size + '/' + max + ' 格';
    return '';
  }

  // ======================= 掛機點：存好的練功位置 =======================
  // 存的時候就判斷「回不回得去」：
  //   1. 有記到從村莊走過來的路線（找傳送 NPC、走入口）→ 回村後照路線走
  //   2. 就在村莊那張地圖 → 回村後走路過去
  //   3. 都不是 → 要有受祝福的瞬間移動卷軸（或瞬移技能）直接傳過去
  //   都不行 → 存起來但標「去不了」，不會拿來用。按「試走」會真的從村莊出發走一次確認。
  function homeMapId() {
    if (st.homeMap !== undefined) return st.homeMap;
    try { const v = localStorage.getItem('ydHelper.homeMap'); return v === null ? undefined : Number(v); } catch (e) { return undefined; }
  }
  function setHomeMap(id) { st.homeMap = id; try { localStorage.setItem('ydHelper.homeMap', String(id)); } catch (e) { /* 忽略 */ } }
  // 技能編號→中文名：遊戲每次「施放技能」會把那個技能的完整資料放進 world.lastSpell（含 id 和中文 name）。
  // 不管輔助開不開，只要玩家（或輔助）放到技能，就把名字永久記下來，之後 UI 才能顯示中文、不是數字。
  const SKILLNAME_KEY = 'ydHelper.skillNames';
  function skillNames() { try { return JSON.parse(localStorage.getItem(SKILLNAME_KEY) || '{}') || {}; } catch (e) { return {}; } }
  // 內建技能編號→中文名對照表（亞丁標準魔法／騎士技能，已和遊戲實抓的名字核對一致）。
  // 遊戲實際放到技能時會以 lastSpell 的名字為準覆蓋這張表（見 recordSpell）。
  const SKILL_REF = {
    1: '初級治癒術', 2: '日光術', 3: '保護罩', 4: '光箭', 5: '指定傳送', 6: '冰箭', 7: '風刃', 8: '神聖武器',
    9: '解毒術', 10: '寒冷戰慄', 11: '毒咒', 12: '擬似魔法武器', 13: '無所遁形術', 14: '負重強化', 15: '火箭', 16: '地獄之牙',
    17: '極光雷電', 18: '起死回生術', 19: '中級治癒術', 20: '闇盲咒術', 21: '鎧甲護持', 22: '寒冰氣息', 23: '能量感測',
    25: '燃燒的火球', 26: '通暢氣脈術', 27: '壞物術', 28: '吸血鬼之吻', 29: '緩速術', 30: '岩牢', 31: '魔法屏障', 32: '冥想術',
    33: '木乃伊的詛咒', 34: '極道落雷', 35: '高級治癒術', 36: '迷魅術', 37: '聖潔之光', 38: '冰錐', 39: '魔力奪取', 40: '黑闇之影',
    41: '造屍術', 42: '體魄強健術', 43: '加速術', 44: '魔法相消術', 45: '地裂術', 46: '烈炎術', 47: '弱化術', 48: '祝福魔法武器',
    49: '體力回復術', 50: '冰矛圍籬', 51: '召喚術', 52: '神聖疾走', 53: '龍捲風', 54: '強力加速術', 55: '狂暴術', 56: '疾病術',
    57: '全部治癒術', 58: '火牢', 59: '冰雪暴', 60: '隱身術', 61: '返生術', 62: '震裂術', 63: '治癒能量風暴', 64: '魔法封印',
    65: '雷霆風暴', 66: '沉睡之霧', 67: '變形術', 68: '聖結界', 69: '集體傳送術', 70: '火風暴', 71: '藥水霜化術', 72: '強力無所遁形術',
    73: '創造魔法武器', 74: '流星雨', 75: '終極返生術', 76: '集體緩速術', 77: '究極光裂術', 78: '絕對屏障', 79: '靈魂昇華', 80: '冰雪颶風',
    87: '衝擊之暈', 88: '增幅防禦', 89: '尖刺盔甲', 90: '堅固防護', 91: '反擊屏障',
    97: '暗隱術', 98: '附加劇毒', 99: '影之防護', 100: '提煉魔石', 101: '行走加速', 102: '燃燒鬥志', 103: '暗黑盲咒', 104: '毒性抵抗',
    105: '雙重破壞', 106: '暗影閃避', 107: '暗影之牙', 108: '會心一擊', 109: '力量提升', 110: '敏捷提升', 111: '閃避提升', 112: '破壞盔甲',
    113: '精準目標', 114: '激勵士氣', 115: '威嚇', 116: '衝擊士氣', 117: '援護盟友', 118: '鋼鐵士氣', 119: '灼熱武器', 120: '閃亮之盾',
    129: '魔法防禦', 130: '心靈轉換', 131: '世界樹的呼喚', 132: '三重矢', 133: '弱化屬性', 134: '鏡反射', 135: '精靈重力', 136: '魔力護盾',
    137: '淨化精神', 138: '屬性防禦', 139: '魂體轉換', 140: '單屬性防禦',
    145: '釋放元素', 146: '魂體轉換', 147: '單屬性防禦', 148: '火焰武器', 149: '風之神射', 150: '風之疾走', 151: '大地防護', 152: '地面障礙',
    153: '魔法消除', 154: '召喚屬性精靈', 155: '烈炎氣息', 156: '暴風之眼', 157: '大地屏障', 158: '生命之泉', 159: '大地的祝福', 160: '水之防護',
    161: '封印禁地', 162: '召喚強力屬性精靈', 163: '烈炎武器', 164: '生命的祝福', 165: '生命呼喚', 166: '暴風神射', 167: '風之枷鎖', 168: '鋼鐵防護',
    169: '體能激發', 170: '水之元氣', 171: '屬性之火', 172: '暴風疾走', 173: '污濁之水', 174: '精準射擊', 175: '烈焰之魂', 176: '能量激發',
  };
  // 某個技能編號的中文名：優先用遊戲實抓的，其次用內建對照表
  function skillLabel(id) { const m = skillNames(); return m[id] || SKILL_REF[id] || ''; }
  function recordSpell() {
    try {
      const ls = W() && W().lastSpell;
      if (!ls || ls.id === undefined || ls.id === null || !ls.name) return;
      const m = skillNames();
      if (m[ls.id] !== ls.name) {
        m[ls.id] = ls.name;
        try { localStorage.setItem(SKILLNAME_KEY, JSON.stringify(m)); } catch (e) { /* 忽略 */ }
        log('📖 記住技能：' + ls.id + ' = ' + ls.name);
      }
    } catch (e) { /* 忽略 */ }
  }
  function blessedCount() {
    return items().filter((x) => x.n.includes(cfg.backItem || '瞬間移動卷軸') && x.bless === 0 && !x.equipped).reduce((a, x) => a + (x.count || 1), 0);
  }
  function spotPlan(sp) {
    if (!sp || sp.mapId === undefined || sp.gx === undefined) return { ok: false, why: '沒有記到格子座標' };
    const home = homeMapId();
    const bl = blessedCount();
    const skill = cfg.backBy === 'skill' && !!cfg.backSkill;
    const canTp = cfg.backBy !== 'walk' && (skill || bl > 0);
    const tpHow = skill ? '用瞬間移動技能傳過去' : '用受祝福的瞬間移動卷軸傳過去（身上 ' + bl + ' 張）';
    const tr = sp.trail;
    if (tr && tr.steps && tr.steps.length) {   // 記到的路線一律拿來用（不再看「記住路線」勾不勾，關掉只會害掛機點全部去不了）
      const o = tr.origin;
      if (o.kind === 'home' || (home !== undefined && o.mapId === home)) return { ok: true, home: true, how: '回村後照路線走：' + routeText(tr) };
      if (o.kind === 'at' && o.at && canTp) return { ok: true, how: tpHow.replace('傳過去', '傳到路線起點') + '，再照路線走：' + routeText(tr) };
      const p2 = home !== undefined ? findPath(home, sp.mapId) : null;
      if (p2 && p2.length) return { ok: true, home: true, noRoute: true, how: '回村後照記住的地圖連結走：' + routeText({ origin: { kind: 'home', mapId: home }, steps: p2 }) };
      if (canTp) return { ok: true, noRoute: true, how: tpHow };
      return { ok: false, why: '記到的路線不是從村莊開始走的，身上也沒有受祝福的瞬間移動卷軸。請先回村，再自己從村莊走到這裡，重新存一次' };
    }
    if (home !== undefined && sp.mapId === home) return { ok: true, home: true, how: '就在村莊這張地圖，回村後走路過去' };
    const path = home !== undefined ? findPath(home, sp.mapId) : null;
    if (path && path.length) return { ok: true, home: true, how: '回村後照記住的地圖連結走：' + routeText({ origin: { kind: 'home', mapId: home }, steps: path }) };
    if (canTp) return { ok: true, how: tpHow };
    { const b = bestVillageFor(sp);
      if (b && b.cost < Infinity) return { ok: true, home: true, how: '回村後坐傳送師到「' + b.v.name + '」，再走過去' }; }
    // 去不了：把真正的原因列出來（別再一律寫「沒有卷軸」誤導人）
    const blockers = [];
    blockers.push('沒有記到從村莊走過來的路線（自己從村莊走過去一次就會記住）');
    if (cfg.backBy === 'walk') blockers.push('「回練功點用」設成「走路回去」，不會用卷軸');
    else if (!(skill || bl > 0)) blockers.push('身上沒有受祝福的瞬間移動卷軸');
    return { ok: false, why: (home === undefined ? '還不知道你的村莊是哪張地圖；' : '這裡跟村莊不在同一張地圖；')
      + blockers.join('；') + '。先回村自己走到這裡一次（會自動記住路），或把「回練功點用」改成「受祝福卷軸」' };
  }
  // 掛機點代號：「map:地圖編號」＝去過的地圖（自動記錄），其他＝自己存的掛機點名稱
  function spotByKey(key) {
    if (!key) return null;
    if (String(key).startsWith('map:')) {
      const r = mapsMem()[String(key).slice(4)];
      if (!r) return null;
      const pos = r.hunt || r.entry;
      if (!pos) return null;
      return { key, name: mapLabel(r), spot: Object.assign({ mapId: r.mapId }, pos), ok: r.ok || '', fail: r.fail || '' };
    }
    const x = (cfg.spots || []).find((y) => y.name === key);
    return x ? Object.assign({ key }, x) : null;
  }
  function activeSpot() { return spotByKey(cfg.spotUse); }
  function markSpot(key, patch) {
    if (String(key).startsWith('map:')) {
      const M = mapsMem(), r = M[String(key).slice(4)];
      if (r) { Object.assign(r, patch); mapsSave(M); }
      return;
    }
    cfg.spots = (cfg.spots || []).map((x) => (x.name === key ? Object.assign({}, x, patch, { at: Date.now() }) : x));
    save();
  }

  // ======================= 去過的地圖：走到新地圖就自動記下（進來的位置、最後掛機的位置）=======================
  const MAPS_KEY = 'ydHelper.maps', MAPNAME_KEY = 'ydHelper.mapNames';
  function mapsMem() { try { return JSON.parse(localStorage.getItem(MAPS_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function mapsSave(M) { try { localStorage.setItem(MAPS_KEY, JSON.stringify(M)); } catch (e) { /* 忽略 */ } }
  function mapNames() { try { return JSON.parse(localStorage.getItem(MAPNAME_KEY) || '{}') || {}; } catch (e) { return {}; } }
  // 遊戲「地圖介紹」送來的名稱（id 可能是世界地圖編號），有就記下來
  function learnMapNames(list) {
    if (!Array.isArray(list)) return;
    const N = mapNames();
    for (const x of list) { const id = x && (x.id !== undefined ? x.id : x.mapId); const n = x && (x.name || x.title); if (id !== undefined && n) N[id] = nm(n); }
    try { localStorage.setItem(MAPNAME_KEY, JSON.stringify(N)); } catch (e) { /* 忽略 */ }
  }
  function mapLabel(r) {
    if (r.name) return r.name;
    const N = mapNames();
    const n = (r.wmap !== undefined && N[r.wmap]) || N[r.mapId];
    return n || ('地圖 ' + r.mapId);
  }
  function posHere() {
    const w = W(), me = w && w.self, p = w && w.selfWorld && w.selfWorld();
    if (!me || !p) return null;
    return { gx: me.gx, gy: me.gy, map: p.map, x: p.x, y: p.y };
  }
  // 每秒看一次：新地圖 → 記進來的位置；在這張圖練功 → 記最後掛機的位置
  function trackMap() {
    const w = W(); if (!w || w.mapId === undefined || w.mapId < 0) return;
    const pos = posHere(); if (!pos) return;
    const M = mapsMem(), id = String(w.mapId);
    let r = M[id], changed = false;
    if (!r) {
      if (st.mapSeenId !== id) { st.mapSeenId = id; st.mapSeenAt = Date.now(); return; }  // 剛換圖，等落地站穩
      if (Date.now() - st.mapSeenAt < 2500) return;
      r = M[id] = { mapId: w.mapId, wmap: pos.map, entry: pos, at: Date.now() };
      changed = true;
      log('🗺 記住新地圖，自動加進掛機點：' + mapLabel(r) + '（進來的位置 ' + pos.gx + ',' + pos.gy + '）');
    }
    if (st.mapSeenId !== id) { st.mapSeenId = id; st.mapSeenAt = Date.now(); }
    if (r.removed) return;
    const village = !!w.inVillage;
    if (r.village !== village) { r.village = village; changed = true; }
    if (st.hunting && !st.busy && (!r.huntAt || Date.now() - r.huntAt > 10000)) { r.hunt = pos; r.huntAt = Date.now(); changed = true; }
    if (changed) mapsSave(M);
  }
  function mapsList() {
    const M = mapsMem();
    return Object.values(M).filter((r) => !r.removed).sort((a, b) => (a.village ? 1 : 0) - (b.village ? 1 : 0) || (b.huntAt || b.at || 0) - (a.huntAt || a.at || 0)).map((r) => {
      const key = 'map:' + r.mapId, sp = spotByKey(key), p = sp ? spotPlan(sp.spot) : { ok: false, why: '沒有位置' };
      const pos = r.hunt || r.entry || {};
      return { key, mapId: r.mapId, name: mapLabel(r) + (r.from ? '（共享）' : ''), village: !!r.village, hunted: !!r.hunt, gx: pos.gx, gy: pos.gy,
        ok: p.ok, how: p.how || '', why: p.why || '', tried: r.ok || '', fail: r.fail || '' };
    });
  }
  function removeMap(id) {
    const M = mapsMem(), r = M[String(id)]; if (!r) return;
    r.removed = true; mapsSave(M);
    if (cfg.spotUse === 'map:' + id) cfg.spotUse = '';
    log('✖ 掛機點「' + mapLabel(r) + '」刪掉了（之後走到這張圖也不會自動加回；要加回請站在那裡按「把現在位置加成掛機點」）');
  }
  function addHere() {
    const w = W(), pos = posHere();
    if (!w || !pos) { log('❌ 讀不到目前位置'); return false; }
    const M = mapsMem(), id = String(w.mapId);
    const r = M[id] || (M[id] = { mapId: w.mapId, wmap: pos.map, entry: pos, at: Date.now() });
    r.removed = false; r.hunt = pos; r.huntAt = Date.now(); r.village = !!w.inVillage;
    mapsSave(M);
    const p = spotPlan(Object.assign({ mapId: w.mapId }, pos));
    log('📍 掛機點「' + mapLabel(r) + '」（' + pos.gx + ',' + pos.gy + '）　' + (p.ok ? '回去的方法：' + p.how : '⚠ 現在還回不去：' + p.why));
    return true;
  }
  // ======================= 永遠天亮 =======================
  // 遊戲照「現在幾點」算畫面要多暗再蓋一層黑色；這裡讓它一直算成「不暗」。只改自己的畫面。
  const ZERO_DARK_FN = () => 0;
  function applyDay() {
    const w = W(); if (!w || typeof w.drawDark !== 'function') return;
    if (cfg.alwaysDay && !w.__ydDay) {
      // 鎖成全亮：用攔截式屬性，get 永遠回 0、set 被吃掉，這樣遊戲每幀想把 darkness 改回夜晚也改不動，就不會一亮一暗閃爍
      try {
        w.__ydDarkOrig = Object.getOwnPropertyDescriptor(w, 'darkness') || { value: w.darkness, writable: true, configurable: true, enumerable: true };
        Object.defineProperty(w, 'darkness', { configurable: true, enumerable: true, get: () => ZERO_DARK_FN, set: () => {} });
        w.__ydDay = true;
      } catch (e) { w.darkness = ZERO_DARK_FN; w.__ydDay = true; }
    } else if (!cfg.alwaysDay && w.__ydDay) {
      // 還原成遊戲原本的日夜
      try { Object.defineProperty(w, 'darkness', w.__ydDarkOrig || { value: undefined, writable: true, configurable: true, enumerable: true }); }
      catch (e) { try { delete w.darkness; } catch (x) { /* 忽略 */ } }
      w.__ydDarkOrig = undefined; w.__ydDay = false;
    }
  }

  // ======================= 分機路線回傳 =======================
  // 分機：把自己記到的地圖連結、去過的地圖交出去（桌面程式負責上傳）
  function exportShare() {
    const M = mapsMem(), maps = [];
    for (const r of Object.values(M)) if (!r.removed && !r.from) maps.push({ mapId: r.mapId, wmap: r.wmap, entry: r.entry, hunt: r.hunt, village: !!r.village });
    return JSON.stringify({ links: links().filter((x) => !x.from).map((x) => { const y = Object.assign({}, x); delete y.at; return y; }), maps });
  }
  // 主控：收到大家回傳的路線 → 檢查格式後合併（自己記的優先，不會被蓋掉）
  const okNum = (v) => typeof v === 'number' && isFinite(v) && Math.abs(v) < 1e7;
  const okStr = (v, n) => typeof v === 'string' && v.length > 0 && v.length <= n && !/[\u0000-\u001f<>]/.test(v);
  const okPos = (p) => p && okNum(p.gx) && okNum(p.gy) && (p.x === undefined || okNum(p.x)) && (p.y === undefined || okNum(p.y));
  function importShare(data) {
    let d = data; try { if (typeof d === 'string') d = JSON.parse(d); } catch (e) { return { links: 0, maps: 0 }; }
    let nl = 0, nm2 = 0;
    const L = links(), have = new Set(L.map(linkKey));
    for (const x of (d && d.links) || []) {
      if (!x || !okNum(x.mapId) || !okNum(x.toMap) || x.mapId === x.toMap) continue;
      let s;
      if (x.kind === 'portal' && okNum(x.gx) && okNum(x.gy)) s = { kind: 'portal', mapId: x.mapId, toMap: x.toMap, gx: x.gx, gy: x.gy };
      else if (x.kind === 'npc' && okStr(x.name, 40)) {
        const acts = Array.isArray(x.actions) ? x.actions.filter((a) => okStr(a, 60)).slice(0, 6) : [];
        s = { kind: 'npc', mapId: x.mapId, toMap: x.toMap, name: x.name, actions: acts };
        if (okNum(x.gx) && okNum(x.gy)) { s.gx = x.gx; s.gy = x.gy; }
        if (x.go !== undefined && (okNum(x.go) || okStr(x.go, 40))) s.go = x.go;
      } else continue;
      const k = linkKey(s);
      if (have.has(k)) continue;
      have.add(k); L.push(Object.assign(s, { from: 'share', at: Date.now() })); nl++;
    }
    try { localStorage.setItem(LINK_KEY, JSON.stringify(L.slice(-600))); } catch (e) { /* 忽略 */ }
    const M = mapsMem();
    for (const x of (d && d.maps) || []) {
      if (!x || !okNum(x.mapId) || M[String(x.mapId)]) continue;
      const entry = okPos(x.entry) ? x.entry : null, hunt = okPos(x.hunt) ? x.hunt : null;
      if (!entry && !hunt) continue;
      M[String(x.mapId)] = { mapId: x.mapId, wmap: okNum(x.wmap) ? x.wmap : x.mapId, entry: entry || hunt, hunt: hunt || undefined, village: !!x.village, from: 'share', at: Date.now() };
      nm2++;
    }
    mapsSave(M);
    if (nl || nm2) log('🌐 收到分機回傳：新路線 ' + nl + ' 條、新地圖 ' + nm2 + ' 張');
    return { links: nl, maps: nm2 };
  }
  function renameMap(id, name) {
    const M = mapsMem(), r = M[String(id)]; if (!r) return;
    r.name = String(name || '').trim(); mapsSave(M);
    log('✏ 地圖 ' + id + ' 改名為「' + (r.name || mapLabel(r)) + '」');
  }
  // 驗證：真的到了那張地圖、那個定點附近（離太遠就再走過去，走不到就老實報失敗，不會假裝成功）
  async function arrived(sp, label) {
    const w = W();
    if (!w || sp.mapId === undefined) return;
    if (w.mapId !== sp.mapId) throw new Error('沒到「' + label + '」那張地圖（傳到了地圖 ' + w.mapId + '，應該是 ' + sp.mapId + '）');
    if (sp.gx === undefined) return;
    const me = w.self;
    if (me && cheb(me, sp) > 3) {
      try { await walkBack(sp, label); } catch (e) { throw new Error('到了地圖但走不到定點（' + sp.gx + ',' + sp.gy + '）：' + e.message); }
    }
    const m2 = w.self;
    if (m2 && cheb(m2, sp) > 3) throw new Error('到了附近但停在（' + m2.gx + ',' + m2.gy + '），到不了定點（' + sp.gx + ',' + sp.gy + '）');
  }
  // 從現在的位置去某個掛機點（要先回村的會先回村）
  async function travel(sp, label) {
    const plan = spotPlan(sp);
    if (!plan.ok) throw new Error(label + '去不了：' + plan.why);
    const w = W();
    if (plan.home && w.mapId !== sp.mapId && w.mapId !== homeMapId() && !(sp.trail && w.mapId === sp.trail.origin.mapId)) {
      log('🏠 先回村，再去' + label);
      await goHome();
    }
    try { if (await villageHop(sp, label)) log('🧙 坐完傳送師，接著走去' + label); } catch (e) { log('⚠ 坐傳送師失敗（' + e.message + '），改用原本的路'); }
    log('🧭 去' + label + '：' + plan.how);
    await goTo(plan.noRoute ? Object.assign({}, sp, { trail: null }) : sp, label);
    return plan;
  }
  function saveSpot(name) {
    name = String(name || '').trim() || ('掛機點' + ((cfg.spots || []).length + 1));
    const sp = spotHere();
    if (!sp || sp.gx === undefined) { log('❌ 讀不到目前位置，存不了掛機點'); return false; }
    const w = W(), tr = st.trail;
    if (tr && tr.origin.kind === 'home' && tr.origin.mapId === w.mapId) setHomeMap(w.mapId);  // 人就在村莊地圖
    const plan = spotPlan(sp);
    cfg.spots = (cfg.spots || []).filter((x) => x.name !== name).concat([{ name, spot: sp, ok: '', fail: plan.ok ? '' : plan.why, at: Date.now() }]);
    save();
    log('📍 存了掛機點「' + name + '」：地圖 ' + sp.mapId + '（' + sp.gx + ',' + sp.gy + '）　' +
      (plan.ok ? '回去的方法：' + plan.how + '（還沒試走過，建議按「試走」確認一次）' : '⚠ 現在回不去：' + plan.why));
    return plan.ok;
  }
  // 去掛機點；fromHome＝先回村再出發（試走，跟補完貨回去的情況一樣）
  async function goSpot(name, opts) {   // name＝掛機點代號
    if (st.busy) { log('⚠ 正在' + st.busy + '，等一下再去掛機點'); return false; }
    const s = spotByKey(name);
    if (!s) { log('❌ 沒有掛機點「' + name + '」'); return false; }
    st.busy = '去掛機點';
    const label = '掛機點「' + s.name + '」';
    try {
      const plan = spotPlan(s.spot);
      if (!plan.ok) throw new Error(label + '去不了：' + plan.why);
      await stopHunt();
      if (opts && opts.fromHome) { log('🧪 試走' + label + '：先回村，從村莊出發'); await goHome(); }
      const p2 = await travel(s.spot, label);
      // 驗證真的到了定點，才算成功（避免傳錯地方還報成功）
      await arrived(s.spot, s.name);
      const me = selfEnt();
      markSpot(name, { ok: p2.how, fail: '' });
      log('✅ 走到' + label + '（地圖 ' + W().mapId + '　' + (me ? me.gx + ',' + me.gy : '') + '）');
      if (opts && opts.hunt && cfg.on) { startHunt(); log('▶ 在' + label + '開始掛機'); }
      return true;
    } catch (e) {
      markSpot(name, { fail: e.message });
      log('❌ 去' + label + '失敗：' + e.message);
      notify('去掛機點失敗：' + e.message);
      return false;
    } finally {
      st.busy = '';
      st.lastExpAt = Date.now(); st.lastMobAt = Date.now();
    }
  }

  // ======================= 掛機地圖排程（多個掛機點輪流、時段、每點自己的設定）=======================
  // cfg.spotList 由上到下＝優先順序。每一列：
  //   on 生效、timeOn+from/to 時段（跨午夜可）、days 星期幾（空＝每天）、key 去哪裡（here 原地／map:編號／bm:記憶座標）
  //   name 備註、homeFirst 出發前先回村補給、how 怎麼過去（auto／tp 直接用受祝福卷軸／walk 只走路由）、bm 先用祝瞬到這個記憶座標
  //   center 掛機中心（{mapId,gx,gy}，空＝用記住的位置）、offOn/off 隨機偏移、tpArrive 到達後瞬移
  //   tpEveryOn/tpEvery 定時瞬移（分）、noMobOn/noMobSec 沒怪瞬移、backCenter 打完回中心、lockOn/lockR 鎖定範圍
  //   crowdOn/crowdR/crowdN/crowdAct 人多就瞬移或換點、noExpOn/noExpSec 這點自己的沒經驗瞬移、stayOn/stayMin 這點最多掛幾分、noCheck 不回村補給
  const SL = () => (Array.isArray(cfg.spotList) ? cfg.spotList : []).filter((e) => e && e.key);
  const ROT = () => Object.assign({}, DEF.rot, cfg.rot || {});
  const hm = (s) => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '')); return m ? Number(m[1]) * 60 + Number(m[2]) : 0; };
  function inTime(e, d) {
    d = d || new Date();
    if (Array.isArray(e.days) && e.days.length && !e.days.includes(d.getDay())) return false;
    if (!e.timeOn) return true;
    const a = hm(e.from), b = hm(e.to), n = d.getHours() * 60 + d.getMinutes();
    if (a === b) return true;
    return a < b ? n >= a && n < b : n >= a || n < b;
  }
  function entryLabel(e) {
    if (e.name) return e.name;
    if (e.key === 'here') return '原地掛機';
    if (String(e.key).startsWith('bm:')) return '記憶座標 ' + String(e.key).slice(3);
    const s = spotByKey(e.key); return s ? s.name : String(e.key);
  }
  function bookmarkNamed(n) { n = String(n || '').trim(); return n ? (st.bookmarks.find((b) => nm(b.name) === n) || st.bookmarks.find((b) => nm(b.name).includes(n)) || null) : null; }
  // 這一列要去的地方 → { here } 或 { spot, bm } 或 { why }（去不了）
  function entryTarget(e) {
    if (e.key === 'here') return { here: true };
    if (String(e.key).startsWith('bm:')) {
      const b = bookmarkNamed(String(e.key).slice(3));
      return b ? { bmOnly: b } : { why: '找不到記憶座標「' + String(e.key).slice(3) + '」' };
    }
    const s = spotByKey(e.key);
    if (!s) return { why: '這張地圖已經刪掉或還沒記到位置' };
    let sp = Object.assign({}, s.spot);
    if (e.center && e.center.gx !== undefined) {
      if (e.center.mapId === undefined || e.center.mapId === sp.mapId) sp = Object.assign(sp, { gx: e.center.gx, gy: e.center.gy });
      else sp = { mapId: e.center.mapId, gx: e.center.gx, gy: e.center.gy };   // 中心在別張圖：沒有自己的路線，靠地圖連結
    }
    const out = { spot: sp };
    if (e.bm) { const b = bookmarkNamed(e.bm); if (!b) return { why: '找不到記憶座標「' + e.bm + '」' }; out.bm = b; }
    return out;
  }
  function entryPlan(e) {
    const t = entryTarget(e);
    if (t.why) return { ok: false, why: t.why };
    if (t.here) return { ok: true, how: '在按開始（或換到這一列）時站的地方掛機' };
    if (t.bmOnly) return blessedCount() > 0 || (cfg.backBy === 'skill' && cfg.backSkill) ? { ok: true, how: '用受祝福的瞬間移動卷軸傳到記憶座標「' + nm(t.bmOnly.name) + '」' } : { ok: false, why: '身上沒有受祝福的瞬間移動卷軸，傳不到記憶座標' };
    if (t.bm) return blessedCount() > 0 || (cfg.backBy === 'skill' && cfg.backSkill) ? { ok: true, how: '先用受祝福卷軸傳到記憶座標「' + nm(t.bm.name) + '」，再走到掛機中心' } : { ok: false, why: '身上沒有受祝福的瞬間移動卷軸，傳不到記憶座標' };
    if (e.how === 'tp') return blessedCount() > 0 || (cfg.backBy === 'skill' && cfg.backSkill) ? { ok: true, how: '用受祝福的瞬間移動卷軸直接傳過去' } : { ok: false, why: '設定「直接用受祝福卷軸」，但身上沒有' };
    const p = spotPlan(t.spot);
    if (e.how === 'walk' && p.ok && !p.home && !(t.spot.mapId === (W() && W().mapId))) return { ok: false, why: '設定「只走路」，但沒有記到從村莊走過去的路' };
    return p;
  }
  const entryOk = (e) => e.on !== false && inTime(e) && entryPlan(e).ok;
  const eligible = () => SL().filter(entryOk);
  const curEntry = () => SL().find((e) => e.id === st.curSpot) || null;
  // 下一個可以去的（照順序接在目前這列後面，繞回開頭）；只有自己一個就回傳自己
  function nextEntry(cur) {
    const all = SL(), ok = eligible();
    if (!ok.length) return null;
    if (!cur) return ok[0];
    const i = all.findIndex((e) => e.id === cur.id);
    for (let k = 1; k <= all.length; k++) { const e = all[(i + k) % all.length]; if (ok.includes(e)) return e; }
    return ok[0];
  }
  function centerNow() { return st.entryCenter || null; }
  function afterRandomTp() {
    const cur = curEntry();
    if (!cur || cur.lockOn) return;   // 鎖定範圍：中心不動，會走回去
    const sp = spotHere(); if (sp && sp.gx !== undefined) st.entryCenter = { mapId: sp.mapId, gx: sp.gx, gy: sp.gy };
  }
  // 從這裡出發，去某一列（不含回村補給；要回村的由呼叫的人先處理）
  async function travelEntry(e) {
    const t = entryTarget(e), label = '掛機點「' + entryLabel(e) + '」';
    if (t.why) throw new Error(label + '去不了：' + t.why);
    if (t.here) {
      const h = st.hereSpot;
      if (h && W() && (W().mapId !== h.mapId || cheb(selfEnt(), h) > 3)) { await goTo(h, label); await arrived(h, entryLabel(e)); }
      if (!h) { const sp = spotHere(); st.hereSpot = sp && sp.gx !== undefined ? { mapId: sp.mapId, gx: sp.gx, gy: sp.gy, map: sp.map, x: sp.x, y: sp.y, trail: sp.trail } : null; }
      st.entryCenter = st.hereSpot ? { mapId: st.hereSpot.mapId, gx: st.hereSpot.gx, gy: st.hereSpot.gy } : null;
      return;
    }
    if (t.bmOnly) {
      log('🧭 去' + label + '：用受祝福卷軸傳到記憶座標「' + nm(t.bmOnly.name) + '」');
      await goTo(t.bmOnly, label, true);
      const sp = spotHere(); st.entryCenter = sp && sp.gx !== undefined ? { mapId: sp.mapId, gx: sp.gx, gy: sp.gy } : null;
      return;
    }
    let sp = t.spot;
    if (e.offOn && e.off > 0) {
      const r = () => Math.round((Math.random() * 2 - 1) * e.off);
      sp = Object.assign({}, sp, { gx: sp.gx + r(), gy: sp.gy + r() });
    }
    const w = W();
    if (w && w.mapId === sp.mapId) { if (cheb(selfEnt(), sp) > 3) await walkBack(sp, label); }
    else if (t.bm) {
      log('🧭 去' + label + '：先傳到記憶座標「' + nm(t.bm.name) + '」');
      await goTo(t.bm, '記憶座標「' + nm(t.bm.name) + '」', true);
      await goTo(Object.assign({}, sp, { trail: null }), label);
    } else if (e.how === 'tp') {
      log('🧭 去' + label + '：用受祝福卷軸直接傳過去');
      await goTo(Object.assign({}, sp, { trail: null }), label, true);
    } else await travel(sp, label);
    await arrived(sp, entryLabel(e));
    st.entryCenter = { mapId: t.spot.mapId, gx: t.spot.gx, gy: t.spot.gy };
  }
  // 換到某一列（why＝原因）。supply＝先回村補給再過去
  async function goEntry(e, why, opts) {
    if (!e || st.busy) return false;
    const label = '掛機點「' + entryLabel(e) + '」';
    st.curSpot = e.id; st.spotSince = Date.now(); st.spotTpAt = Date.now(); st.crowdAt = 0;
    if (e.key === 'here' && !st.hereSpot) { const sp = spotHere(); if (sp && sp.gx !== undefined) st.hereSpot = sp; }
    log('🗺 ' + why + ' → ' + label);
    if ((opts && opts.supply) || e.homeFirst) { await supplyTrip(why + '，先回村補給', { target: e, resume: true }); return true; }
    st.busy = '去掛機點';
    try {
      await stopHunt();
      await travelEntry(e);
      st.spotFail.delete(e.id); st.spotOk.set(e.id, Date.now());
      log('✅ 到了' + label);
      if (e.tpArrive) { st.busy = ''; await randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '到達後瞬移'); }
      if (cfg.autoAts !== false || opts && opts.hunt) { startHunt(); log('▶ 在' + label + '開始掛機'); }
      return true;
    } catch (err) {
      st.spotFail.set(e.id, err.message);
      log('❌ 去' + label + '失敗：' + err.message);
      notify('去掛機點失敗：' + err.message);
      return false;
    } finally {
      if (st.busy === '去掛機點') st.busy = '';
      st.spotSince = Date.now(); st.spotTpAt = Date.now();
      st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); st.expAt = Date.now();
    }
  }
  // 換點的時機（全自動、練功中、沒在忙才看）；有換就回傳 true
  function spotRotate() {
    const all = SL(); if (!all.length) return false;
    const now = Date.now(), R = ROT(), cur = curEntry();
    const sw = (to, why) => {
      if (!to) return false;
      if (cur && to.id === cur.id) { st.spotSince = now; return false; }   // 只有自己能去：留在原地重新計時
      goEntry(to, why, { supply: R.supplyFirst });
      return true;
    };
    if (!cur) {
      // 還沒在任何一列（例如時段都還沒到）：有能去的就過去（每分鐘看一次）
      if (now - (st.rotIdleAt || 0) < 60000) return false;
      st.rotIdleAt = now;
      const f = eligible()[0];
      return f ? sw(f, '時段到了／開始排程') : false;
    }
    if (!entryOk(cur)) {
      const why = cur.on === false ? '這一列取消生效' : !inTime(cur) ? '「' + entryLabel(cur) + '」的時段結束了' : '「' + entryLabel(cur) + '」去不了了';
      const n = nextEntry(cur);
      if (n && n.id !== cur.id) return sw(n, why);
      if (now - (st.rotWarnAt || 0) > 600000) { st.rotWarnAt = now; log('ℹ ' + why + '，但沒有其他可以去的掛機點，先留在這裡'); }
      return false;
    }
    const since = now - (st.spotSince || now);
    if (cur.stayOn && cur.stayMin > 0 && since > cur.stayMin * 60000) return sw(nextEntry(cur), '在「' + entryLabel(cur) + '」掛滿 ' + cur.stayMin + ' 分鐘');
    if (R.timerOn && R.timerMin > 0 && since > R.timerMin * 60000) return sw(nextEntry(cur), '定時切換（每 ' + R.timerMin + ' 分鐘）');
    if (R.noExpOn && R.noExpSec > 0 && now - (st.expAt || now) > R.noExpSec * 1000 && since > R.noExpSec * 1000) return sw(nextEntry(cur), R.noExpSec + ' 秒經驗沒變化');
    if (R.backFirstOn && R.backFirstMin > 0) {
      const f = eligible()[0];
      if (f && f.id !== cur.id && since > R.backFirstMin * 60000) return sw(f, '換點後 ' + R.backFirstMin + ' 分鐘，回第一優先');
    }
    return false;
  }
  // 這一列自己的掛機規則（範圍、回中心、人多、定時瞬移、沒怪瞬移）；有動作就回傳 true
  function nearPlayers(r) { const me = selfEnt(); if (!me) return 0; return ents().filter((e) => e !== me && e.obj && e.obj.kind === 'pc' && !e.dead && cheb(e, me) <= r).length; }
  async function backToCenter(c, why) {
    st.busy = '回掛機中心';
    try {
      log('↩ ' + why + '，走回掛機中心（' + c.gx + ',' + c.gy + '）');
      const was = st.hunting;
      await stopHunt();
      await walkBack(c, '掛機中心');
      if (was) startHunt();
    } catch (e) { log('⚠ 回掛機中心失敗：' + e.message); }
    finally { st.busy = ''; st.centerAt = Date.now(); }
  }
  function spotGuard() {
    const cur = curEntry(); if (!cur) return false;
    const now = Date.now(), me = selfEnt(), w = W(), c = centerNow();
    if (!me || !w) return false;
    if (cur.crowdOn && cur.crowdN > 0 && now - (st.crowdAt || 0) > 15000 && nearPlayers(cur.crowdR || 4) >= cur.crowdN) {
      st.crowdAt = now;
      const n = nearPlayers(cur.crowdR || 4) + ' 個玩家在 ' + (cur.crowdR || 4) + ' 格內';
      if (cur.crowdAct === 'next') { const nx = nextEntry(cur); if (nx && nx.id !== cur.id) { goEntry(nx, n + '，換掛機點'); return true; } }
      randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, n); return true;
    }
    if (cur.tpEveryOn && cur.tpEvery > 0 && now - (st.spotTpAt || now) > cur.tpEvery * 60000) {
      st.spotTpAt = now; randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '定時瞬移（每 ' + cur.tpEvery + ' 分鐘）'); return true;
    }
    if (cur.noExpOn && cur.noExpSec > 0 && now - st.lastExpAt > cur.noExpSec * 1000 && idleTp('exp', cur.noExpSec + ' 秒沒經驗（這個掛機點的設定）')) return true;
    if (cur.noMobOn && cur.noMobSec > 0 && now - st.lastMobAt > cur.noMobSec * 1000 && idleTp('mob', cur.noMobSec + ' 秒附近沒怪（這個掛機點的設定）')) return true;
    if (c && c.mapId === w.mapId && now - (st.centerAt || 0) > 8000) {
      const d = cheb(me, c);
      if (cur.lockOn && cur.lockR > 0 && d > cur.lockR) { backToCenter(c, '離掛機中心 ' + d + ' 格，超出鎖定範圍 ' + cur.lockR + ' 格'); return true; }
      if (cur.backCenter && d > 2) {
        if (mobsNear(3) > 0 || st.lootBusy) st.idleSince = 0;
        else if (!st.idleSince) st.idleSince = now;
        else if (now - st.idleSince > 5000) { st.idleSince = 0; backToCenter(c, '附近打完了'); return true; }
      } else st.idleSince = 0;
    }
    return false;
  }

  async function escape() {
    if (st.busy) return;
    const a = cfg.pvpAction;
    try {
      if (a === 'tp') {
        await randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '躲避玩家');
        if (cfg.pvpAfter === 'stop') { await stopHunt(); log('已停止練功'); }
      } else if (a === 'home') {
        st.busy = '逃回村';
        const spot = spotHere();
        await stopHunt();
        await goHome();
        log('已逃回村');
        if (cfg.pvpBackSec > 0 && spot) {
          log('等 ' + cfg.pvpBackSec + ' 秒後回練功點');
          await sleep(cfg.pvpBackSec * 1000);
          st.busy = '';
          await supplyTrip('逃回村後順便補給', { spot: spot || st.spot, alreadyHome: true, resume: cfg.pvpAfter !== 'stop' });
        }
      } else if (a === 'mark') {
        const b = st.bookmarks.find((x) => nm(x.name) === cfg.pvpMark.trim()) || st.bookmarks.find((x) => nm(x.name).includes(cfg.pvpMark.trim()));
        if (!b) { log('❌ 找不到記憶座標「' + cfg.pvpMark + '」，改用瞬移'); await randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '躲避玩家'); }
        else { st.busy = '換地圖'; await goTo(b, '「' + nm(b.name) + '」'); log('已換到「' + nm(b.name) + '」'); }
        if (cfg.pvpAfter === 'stop') { await stopHunt(); log('已停止練功'); }
      }
    } catch (e) { log('❌ 逃跑失敗：' + e.message); notify('逃跑失敗：' + e.message); }
    finally { if (st.busy !== '回村補給') st.busy = ''; }
  }

  // ======================= 地上物品：是誰的、能不能撿 =======================
  // 遊戲不會直接說地上的東西是誰的，所以這樣推算：東西掉出來的那格旁邊，剛死的怪最後是誰打的，就是誰的。
  // 別人的東西有保護時間（只有對方能撿），時間到了才可以撿；撿不起來也當成「還在保護」，等一下再試。
  function noteMobHit(by, target) {
    if (!by || !target || !W() || !W().ents) return;
    const e = W().ents.get(target);
    if (!e || !e.obj || e.obj.kind !== 'npc' || e.obj.master) return;
    st.mobHit.set(target, { by, at: Date.now(), gx: e.gx, gy: e.gy });
    if (st.mobHit.size > 300) { const old = Date.now() - 30000; for (const [k, r] of st.mobHit) if (r.at < old) st.mobHit.delete(k); }
  }
  function isMine(id) {
    if (id === selfId()) return true;
    const e = W() && W().ents && W().ents.get(id), me = selfEnt();
    return !!(e && e.obj && e.obj.master && me && me.obj && nm(e.obj.master) === nm(me.obj.name)); // 我的寵物打的也算我的
  }
  function ownerOf(e, g) {
    if (g.owner) return g.owner;
    let best = null;
    for (const [mid, r] of st.mobHit) {
      if (Math.abs(g.at - r.at) > 8000) continue;
      const mob = W().ents.get(mid);
      if (mob && !mob.dead) continue;            // 還活著的怪不算
      if (cheb(mob || r, e) > 1) continue;
      if (!best || r.at > best.at) best = r;
    }
    g.owner = !best ? 'free' : isMine(best.by) ? 'me' : 'other';
    return g.owner;
  }
  function groundInfo(id) {
    let g = st.ground.get(id);
    if (!g) { g = { at: Date.now(), tries: 0 }; st.ground.set(id, g); }
    return g;
  }
  function lootable(e) {
    const g = groundInfo(e.obj.id), now = Date.now();
    const n = base(nm(e.obj.name));
    if (inList(n, cfg.dropList) || inList(n, cfg.destroyList)) return false;  // 設成丟棄／刪除的就不撿
    if (g.tries >= 3 || (g.until && now < g.until)) return false;
    if (ownerOf(e, g) === 'other') {
      if (!cfg.lootOthers) return false;
      if (now < g.at + (cfg.lootCd || 0) * 1000) return false;
    }
    return true;
  }
  function groundNear(r) {
    const me = selfEnt(); if (!me) return [];
    return ents().filter((e) => e.obj && e.obj.kind === 'item' && !e.dead && cheb(e, me) <= r).sort((a, b) => cheb(a, me) - cheb(b, me));
  }
  async function lootRun(first) {
    if (st.busy) return;
    st.busy = '撿東西';
    const wasHunting = st.hunting;
    try {
      if (wasHunting) await stopHunt();   // 遊戲規定：自動練功中不能手動撿，先停一下
      let e = first, n = 0;
      while (e && n < 8 && cfg.on && !st.dead) {
        n++;
        await pickOne(W(), e);
        e = groundNear(cfg.lootRange).find(lootable);
      }
    } catch (x) { log('❌ 撿東西失敗：' + x.message); }
    finally {
      st.busy = '';
      st.lootAt = Date.now();
      if (wasHunting && cfg.on && !st.dead) startHunt();
      st.lastExpAt = Date.now(); st.lastMobAt = Date.now();
    }
  }
  async function pickOne(w, e) {
    const id = e.obj.id, g = groundInfo(id), name = nm(e.obj.name) || '物品';
    const t0 = Date.now();
    while (Date.now() - t0 < 8000) {
      const me = w.self; if (!me) return;
      if (!w.ents.has(id)) return;   // 已經被撿走
      if (cheb(me, e) <= 1) break;
      if (!me.stepping && !(me.queue && me.queue.length)) {
        let ok = false; try { ok = w.walkTo(e.gx, e.gy); } catch (x) { /* 忽略 */ }
        if (!ok) { g.tries = 9; log('⚠ 走不到「' + name + '」，不撿'); return; }
      }
      await sleep(300);
    }
    g.tries++;
    if (cheb(w.self, e) > 1) return;
    try { // 跟遊戲一樣：在旁邊一格要先轉向
      const me = w.self;
      if (cheb(me, e) === 1 && w.headingTo) { const h = w.headingTo(me, e.gx, e.gy, me.heading); if (h !== me.heading) { me.heading = h; send({ t: 'move.face', heading: h }); } }
    } catch (x) { /* 忽略 */ }
    const at = w.map.toWorld(e.gx, e.gy);
    send({ t: 'item.pickup', id, x: at.x, y: at.y, count: e.obj.count || 1 });
    const got = await waitMsg((m) => m.t === 'obj.remove' && m.id === id, 2500 + outQ.length * 1000);
    if (got) { log('🖐 撿到：' + name + (e.obj.count > 1 ? '×' + e.obj.count : '')); st.ground.delete(id); return; }
    // 沒撿起來：多半是別人的、還在保護時間
    if (g.owner !== 'me') g.owner = 'other';
    g.until = Date.now() + (cfg.lootCd || 0) * 1000;
    log('⏳「' + name + '」現在撿不起來（應該是別人的、還在保護時間）' + (cfg.lootOthers ? '，' + cfg.lootCd + ' 秒後再試' : '，不撿'));
  }

  // ======================= 路線：瞬移到入口再走進去的地圖 =======================
  // 從「最後一次回村／傳到某個座標」開始，記下：找哪個 NPC 傳送（點了哪些選項）、走進哪個入口。
  // 回練功點時照原路：回村 → 找同一個 NPC 傳送 → 走同一個入口 → 走到練功點。
  function talkStep() {
    const t = st.talk && Date.now() - st.talk.at < 120000 ? st.talk : null;
    return { kind: 'npc', name: t ? t.name : '', gx: t ? t.gx : undefined, gy: t ? t.gy : undefined, mapId: W() && W().mapId, actions: t ? t.actions.slice() : [] };
  }
  // 看我們（或玩家自己）送出去的動作，知道等一下的換地圖是怎麼來的
  function onOut(m) {
    if (!m || !m.t) return;
    const w = W(), now = Date.now();
    if (m.t === 'npc.talk') {
      const e = w && w.ents && w.ents.get(m.id);
      // 寵物／召喚獸（有 master）不是傳送點，別記成傳送 NPC，否則會把自己的寵物（例如「狼」）記成傳送師、污染路線
      if (e && e.obj && e.obj.master) st.talk = null;
      else st.talk = { id: m.id, name: e ? nm(e.obj.name) : '', gx: e ? e.gx : undefined, gy: e ? e.gy : undefined, actions: [], at: now };
    } else if (m.t === 'npc.action' && st.talk && st.talk.id === m.id && !['buy', 'sell', 'none'].includes(m.action)) {
      st.talk.actions.push(m.action); st.talk.at = now;
      if (/^teleport/i.test(m.action) && m.action !== 'teleportURL') st.pendingTp = { kind: 'npc', at: now, step: talkStep() };
    } else if (m.t === 'teleport.go') {
      // 說話卷軸（傳送書）飛的：不是跟 NPC 傳送，別記成「某 NPC 可以傳到這裡」
      if (st.bookAt && (!st.talk || st.talk.at < st.bookAt)) st.pendingTp = { kind: 'book', at: now };
      else st.pendingTp = { kind: 'npc', at: now, step: Object.assign(talkStep(), { go: m.id }) };
    } else if (m.t === 'item.use') {
      const it = st.inv.get(m.id), n = it ? nm(it.name) : '';
      if (hit(n, words(cfg.cureItems))) watchCure();   // 用解毒道具 → 準備學「中毒圖示」
      if (/說話卷軸/.test(n)) st.bookAt = now;
      if (/回家/.test(n)) st.pendingTp = { kind: 'home', at: now };
      else if (m.at) st.pendingTp = { kind: 'at', at: now, to: m.at };
      else if (/瞬間移動|傳送/.test(n)) st.pendingTp = { kind: 'tp', at: now };
    } else if (m.t === 'skill.cast') {
      const sid = Number(m.skillId);
      if (curSkillId() && sid === curSkillId()) watchCure();   // 放解毒術 → 準備學「中毒圖示」
      if (cfg.homeSkill && sid === Number(cfg.homeSkill)) st.pendingTp = { kind: 'home', at: now };
      else if ([5, 69, Number(cfg.tpSkill), Number(cfg.backSkill)].includes(sid)) st.pendingTp = { kind: m.at ? 'at' : 'tp', at: now, to: m.at };
    }
  }
  const portalCells = new WeakMap();
  function pts2cells(w) {
    let c = portalCells.get(w.portals);
    if (!c) {
      c = []; const p = w.portals.pts || [];
      for (let i = 0; i + 1 < p.length; i += 2) { const x = w.map.toCell(p[i], p[i + 1]); c.push([x.gx, x.gy]); }
      portalCells.set(w.portals, c);
    }
    return c;
  }
  let lastPos = null;
  function sample() {
    const w = W(), me = w && w.self;
    if (!w || !me || w.mapId === undefined) return;
    if (lastPos && w.mapId !== lastPos.mapId) { try { mapChanged(lastPos, w.mapId); } catch (e) { /* 忽略 */ } }
    let portals = lastPos && lastPos.mapId === w.mapId ? lastPos.portals : [];
    try { if (w.portals && w.portals.map === w.mapId && w.map) portals = pts2cells(w); } catch (e) { /* 忽略 */ }
    lastPos = { mapId: w.mapId, gx: me.gx, gy: me.gy, portals };
    if (Date.now() - (st.trackAt || 0) > 1000) { st.trackAt = Date.now(); try { trackMap(); } catch (e) { /* 忽略 */ } }
  }
  function mapChanged(prev, to) {
    st.ground.clear(); st.mobHit.clear();
    const p = st.pendingTp && Date.now() - st.pendingTp.at < 15000 ? st.pendingTp : null;
    st.pendingTp = null;
    const near = (prev.portals || []).map(([gx, gy]) => ({ gx, gy, d: Math.max(Math.abs(gx - prev.gx), Math.abs(gy - prev.gy)) })).sort((a, b) => a.d - b.d)[0];
    const start = () => st.trail || (st.trail = { origin: { kind: 'map', mapId: prev.mapId }, steps: [] });
    if (p && p.kind === 'npc') { const s = Object.assign(p.step, { mapId: prev.mapId, toMap: to }); start().steps.push(s); learnLink(s); }
    else if (p && p.kind === 'home') { st.trail = { origin: { kind: 'home', mapId: to }, steps: [] }; setHomeMap(to); }
    else if (near && near.d <= (p ? 1 : 2) && (!p || p.kind === 'tp')) { const s = { kind: 'portal', mapId: prev.mapId, gx: near.gx, gy: near.gy, toMap: to }; start().steps.push(s); learnLink(s); }
    else {
      // 用卷軸／技能傳到某處、或不知道怎麼來的：從落地的位置重新記
      st.trail = { origin: { kind: 'at', mapId: to, at: (p && p.to) || null }, steps: [] };
      if (!(p && p.to)) setTimeout(() => { const w = W(); const o = st.trail && st.trail.origin; if (o && o.mapId === to && !o.at && w && w.mapId === to && w.selfWorld) o.at = w.selfWorld(); }, 2500);
    }
    // 走回路線前面去過的地圖 → 後面那段砍掉（只留最短的走法）
    const tr = st.trail;
    if (tr.origin.mapId === to) tr.steps = [];
    else { const i = tr.steps.findIndex((s) => s.toMap === to); if (i >= 0) tr.steps.length = i + 1; }
    if (tr.steps.length) log('🧭 記住路線：' + routeText(tr));
  }
  // ======================= 地圖連結：每次換地圖都記下來（走哪個入口、找哪個 NPC 傳送 → 到哪張地圖）=======================
  // 存在 localStorage，之後要去某張地圖時，從現在的地圖（或村莊）自己查路走過去
  const LINK_KEY = 'ydHelper.links';
  function links() { try { return JSON.parse(localStorage.getItem(LINK_KEY) || '[]') || []; } catch (e) { return []; } }
  const linkKey = (x) => x.kind + '|' + x.mapId + '|' + x.toMap + '|' + (x.kind === 'portal' ? x.gx + ',' + x.gy : (x.name || '') + '|' + (x.actions || []).join('/') + '|' + (x.go || ''));
  function learnLink(s) {
    if (!s || s.mapId === undefined || s.toMap === undefined || s.mapId === s.toMap) return;
    if (s.kind === 'npc' && !s.name) return;   // 不知道找誰傳的不記
    if (s.kind === 'npc' && /商/.test(s.name)) return;   // 商人不會傳送：別把「跟商人買完剛好換地圖」誤記成傳送連結
    const L = links(), k = linkKey(s);
    const old = L.find((x) => linkKey(x) === k);
    const rest = L.filter((x) => linkKey(x) !== k);
    rest.push(Object.assign({}, JSON.parse(JSON.stringify(s)), { at: Date.now() }));
    try { localStorage.setItem(LINK_KEY, JSON.stringify(rest.slice(-300))); } catch (e) { /* 忽略 */ }
    if (!old) log('🗺 記住地圖連結：' + mapNm(s.mapId) + (s.kind === 'portal' ? ' 走入口' : ' 找「' + s.name + '」傳送') + ' → ' + mapNm(s.toMap));
  }
  // 從 from 地圖到 to 地圖：用記住的連結找最少步的走法（找不到回傳 null）
  function findPath(from, to, bad) {
    if (from === undefined || to === undefined) return null;
    if (from === to) return [];
    const L = links().filter((x) => !(bad && bad.has(linkKey(x)))), prev = new Map([[from, null]]), q = [from];
    while (q.length) {
      const m = q.shift();
      for (const s of L) {
        if (s.mapId !== m || prev.has(s.toMap)) continue;
        prev.set(s.toMap, s);
        if (s.toMap === to) {
          const path = []; let c = to;
          while (c !== from) { const x = prev.get(c); path.unshift(x); c = x.mapId; }
          return path.map((x) => JSON.parse(JSON.stringify(x)));
        }
        q.push(s.toMap);
      }
    }
    return null;
  }
  // 地圖編號 → 名稱（讀不到名稱才顯示編號）
  function mapNm(id) { if (id === undefined) return '？'; const N = mapNames(); return N[id] || ('地圖 ' + id); }
  function routeText(tr) {
    const o = tr.origin;
    const head = o.kind === 'home' ? '回村（' + mapNm(o.mapId) + '）' : o.kind === 'at' ? '傳到' + mapNm(o.mapId) : '從' + mapNm(o.mapId);
    return [head].concat(tr.steps.map((s) => s.kind === 'portal' ? '走入口→' + mapNm(s.toMap) : '找「' + (s.name || '傳送') + '」傳送→' + mapNm(s.toMap))).join(' → ');
  }
  async function followRoute(tr, bad) {
    const w = W();
    if (w.mapId !== tr.origin.mapId) {
      if (tr.origin.kind === 'at' && tr.origin.at) await goTo(Object.assign({}, tr.origin.at), '路線起點', true);
      else throw new Error('路線要從地圖 ' + tr.origin.mapId + ' 出發，現在在地圖 ' + w.mapId + '（回村的村莊不一樣？）');
    }
    for (const s of tr.steps) {
      if (W().mapId !== s.mapId) throw new Error('路線走到一半跑錯地圖（在地圖 ' + W().mapId + '，應該在 ' + s.mapId + '）');
      try {
        if (s.kind === 'portal') await walkPortal(s);
        else await npcTeleport(s);
      } catch (e) {
        if (bad) bad.add(linkKey(s));   // 這段走不通：記下來，換別條路
        throw e;
      }
    }
  }
  async function walkPortal(s) {
    const w = W(), from = w.mapId, t0 = Date.now();
    log('🚪 走進入口（' + s.gx + ',' + s.gy + '）');
    let fails = 0, onAt = 0;
    while (Date.now() - t0 < 3 * 60000) {
      if (w.mapId !== from) { await sleep(2500); return; }
      const me = w.self; if (!me) throw new Error('角色不見了');
      if (st.dead) throw new Error('角色死亡');
      if (!me.stepping && !(me.queue && me.queue.length)) {
        if (me.gx === s.gx && me.gy === s.gy) {
          if (!onAt) onAt = Date.now();
          else if (Date.now() - onAt > 4000) { // 站在入口上沒反應：退一步再踩一次
            try { w.walkTo(s.gx + 1, s.gy) || w.walkTo(s.gx, s.gy + 1) || w.walkTo(s.gx - 1, s.gy) || w.walkTo(s.gx, s.gy - 1); } catch (x) { /* 忽略 */ }
            onAt = 0; await sleep(1500);
          }
        } else {
          let ok = false; try { ok = w.walkTo(s.gx, s.gy); } catch (x) { /* 忽略 */ }
          if (!ok && ++fails >= 5) throw new Error('找不到路走到入口（' + s.gx + ',' + s.gy + '）');
        }
      }
      await sleep(500);
    }
    throw new Error('走進入口超過 3 分鐘');
  }
  async function npcTeleport(s) {
    const w = W();
    let id = 0;
    if (s.name) {
      let npc = await findNpc(s.name);
      if (!npc && s.gx !== undefined) {
        log('🚶 走去找「' + s.name + '」（' + s.gx + ',' + s.gy + '）');
        try { w.walkTo(s.gx, s.gy + 1) || w.walkTo(s.gx + 1, s.gy); } catch (x) { /* 忽略 */ }
        const t0 = Date.now();
        while (!npc && Date.now() - t0 < 60000) { await sleep(800); npc = npcNamed(s.name); }
      }
      if (!npc) throw new Error('找不到傳送的 NPC「' + s.name + '」');
      await walkNear(npc);
      id = npc.obj.id;
      log('🧭 找「' + s.name + '」傳送');
      send({ t: 'npc.talk', id });
      await waitMsg((m) => m.t === 'npc.html' || m.t === 'teleport.list', 4000);
    }
    const tele = teleported(25000);
    const list = s.go ? waitMsg((m) => m.t === 'teleport.list', 10000) : null;
    for (const a of s.actions || []) { if (id) send({ t: 'npc.action', id, action: a }); await sleep(1500); }
    if (s.go) { await list; send({ t: 'teleport.go', id: s.go }); }
    const ok = await tele;
    closeShopUi();
    if (!ok) throw new Error('找「' + (s.name || '傳送') + '」傳送沒有成功');
    await sleep(2500);
  }

  // ======================= 黑名單、背包整理 =======================
  function nearPcs() {
    const me = selfEnt();
    return ents().filter((e) => e !== me && e.obj && e.obj.kind === 'pc' && !e.dead).map((e) => nm(e.obj.name)).filter(Boolean);
  }
  function blackCheck() {
    const list = cfg.blacklist || [];
    if (!list.length || cfg.blackHitOnly) return false;   // 被打才飛：看到不飛，等他打我（在 onHit 處理）
    const bad = nearPcs().find((n) => list.includes(n));
    if (!bad || Date.now() - st.blackAt < 6000) return false;
    st.blackAt = Date.now();
    blackUse(bad, '出現');
    return true;
  }
  function blackUse(bad, why) {
    const name = cfg.blackItem || '瞬間移動卷軸';
    if (name.includes('瞬間移動')) { st.lastTpAt = 0; randomTp('item', name, 0, '黑名單「' + bad + '」' + why); return; }
    const it = findItem(name);
    if (!it) { log('❌ 黑名單「' + bad + '」' + why + '，但背包沒有「' + name + '」'); return; }
    useItem(it); log('🚫 黑名單「' + bad + '」' + why + ' → 用了「' + it.n + '」');
  }
  // 丟在腳邊那一格（遊戲要帶位置才會丟，跟用滑鼠拖到地上一樣）
  function dropAt() {
    const w = W(), me = selfEnt();
    try { if (w && w.map && me) return w.map.toWorld(me.gx + 1, me.gy); } catch (e) { /* 忽略 */ }
    return {};
  }
  function clean() {
    const drop = cfg.dropList || [], des = cfg.destroyList || [];
    if (!drop.length && !des.length) return;
    const me = selfEnt();
    if (me && me.obj && me.obj.action === 70) return; // 開著商店時遊戲不給丟
    const now = Date.now();
    for (const it of items()) {
      if (it.equipped) continue;
      const last = st.cleanAt.get(it.id) || 0;
      if (now - last < 5000) continue;
      if (inList(it.n, des) && !(it.status & 4)) {
        st.cleanAt.set(it.id, now); send({ t: 'item.destroy', id: it.id, count: it.count || 1 });
        log('🗑 刪除：' + it.n + (it.count > 1 ? '×' + it.count : ''));
      } else if (inList(it.n, drop)) {
        st.cleanAt.set(it.id, now); send(Object.assign({ t: 'item.drop', id: it.id, count: it.count || 1 }, dropAt()));
        log('⬇ 丟棄：' + it.n + (it.count > 1 ? '×' + it.count : ''));
      }
    }
  }

  // ======================= 中毒自動解毒 =======================
  // buff/debuff 圖示沒有名字（只有圖庫座標），所以用「自動學習」：玩家（或輔助）解毒那一次，
  // 記住「解毒前有、解毒後消失」的那個圖示＝中毒圖示；之後看到它就自動解毒（技能 MP 夠用技能、不夠用道具）。
  function buffIcons() {
    try {
      return [...document.querySelectorAll('#wl-buffs .b')].map((b) => {
        const s = b.querySelector('span[style*="background-image"]'); if (!s) return '';
        const stl = s.getAttribute('style') || '';
        const img = (stl.match(/background-image:\s*url\(["']?([^"')]+)/) || [])[1] || '';
        const pos = (stl.match(/background-position:\s*([^;]+)/) || [])[1] || '';
        return img.split('/').pop() + '|' + pos.trim();
      }).filter(Boolean);
    } catch (e) { return []; }
  }
  const POISON_KEY = 'ydHelper.poisonIcon';
  function poisonIcon() { try { return localStorage.getItem(POISON_KEY) || ''; } catch (e) { return ''; } }
  function isPoisoned() {
    const me = selfEnt();
    if (me && me.obj && typeof me.obj.poison === 'boolean') return me.obj.poison;   // 遊戲直接告訴我們有沒有中毒
    const p = poisonIcon(); return !!p && buffIcons().indexOf(p) >= 0;               // 舊方法：學到的中毒圖示
  }
  function watchCure() { st.cureWatch = { before: buffIcons(), at: Date.now() }; }   // 解毒前快照
  function learnPoison() {
    const w = st.cureWatch; if (!w) return;
    if (Date.now() - w.at < 1200) return;                 // 等圖示更新
    st.cureWatch = null;
    const now = buffIcons();
    const gone = w.before.filter((x) => now.indexOf(x) < 0);
    if (gone.length === 1 && gone[0] !== poisonIcon()) {  // 剛好少一個 → 那就是中毒圖示
      try { localStorage.setItem(POISON_KEY, gone[0]); log('📖 記住「中毒」圖示了，之後會自動解毒'); } catch (e) { /* 忽略 */ }
    }
  }
  // 解毒術技能編號：有設就用設的，沒設就自動找角色會的技能裡名字含「解毒」的
  function curSkillId() {
    if (cfg.cureSkill) return Number(cfg.cureSkill);
    for (const id of (st.skills || [])) if (/解毒/.test(skillLabel(id) || '')) return id;
    return 0;
  }
  function cureCheck() {
    if (!cfg.cureOn || st.dead) return false;   // 走路、回村途中也解毒（喝藥水不會打斷移動）
    if (!isPoisoned()) return false;
    if (Date.now() - (st.cureAt || 0) < 4000) return false;
    st.cureAt = Date.now();
    const sk = curSkillId();
    if (sk && mpEnough()) { cast(sk); log('💊 中毒 → 解毒術'); return true; }
    for (const name of words(cfg.cureItems)) { const it = findItem(name); if (it) { useItem(it); log('💊 中毒 → 用「' + it.n + '」解毒' + (sk ? '（MP 不足改用道具）' : '')); return true; } }
    if (sk) { cast(sk); log('💊 中毒 → 解毒術（沒有解毒道具）'); return true; }
    if (Date.now() - (st.cureMissAt || 0) > 30000) { st.cureMissAt = Date.now(); log('⚠ 中毒了，但沒有解毒術也沒有解毒藥水'); }
    return false;
  }

  // ======================= 危險判斷、就地補貨、自動開 ATS =======================
  // 補血用的那幾列（HP、不是瞬移／回村道具）
  function healRows() { return (cfg.dangers || []).filter((r) => r && r.item && r.pct > 0 && r.stat !== 'mp' && !/瞬間移動|傳送回家/.test(r.item)); }
  function hpPct() { return st.maxHp ? st.hp * 100 / st.maxHp : 100; }
  // HP 低於補血線、身上卻沒有任何補血道具 → 回傳缺的道具名稱（不缺回傳 ''）
  function hpLowNoPot() {
    const rows = healRows(); if (!rows.length || !st.maxHp) return '';
    if (hpPct() >= Math.max(...rows.map((r) => r.pct))) return '';
    if (rows.some((r) => findItem(r.item))) return '';
    return rows[0].item;
  }
  // 沒經驗／沒怪「亂飛」前先看能不能飛：村莊裡不飛、正在打怪不算沒經驗、血偏低先喝水不飛
  function idleTpBlock(kind) {
    const w = W();
    if (w && w.inVillage) return '人在村莊裡';
    if (kind === 'exp' && mobsNear(2) > 0) return '正在打怪';
    const rows = healRows();
    if (rows.length && st.maxHp && hpPct() < Math.max(...rows.map((r) => r.pct))) return 'HP 偏低（先補血）';
    return '';
  }
  function idleTp(kind, why) {
    const b = idleTpBlock(kind);
    if (b) {
      if (Date.now() - (st.idleTpLogAt || 0) > 60000) { st.idleTpLogAt = Date.now(); log('⏸ ' + why + '，但' + b + '，先不瞬移'); }
      return false;
    }
    randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, why);
    return true;
  }
  function dangerCheck(noMove) {
    if (!st.dangerAt) st.dangerAt = new Map();
    const rows = (cfg.dangers || []).filter((r) => r && r.item && r.pct > 0).slice().sort((a, b) => a.pct - b.pct);
    for (const r of rows) {
      const mp = r.stat === 'mp';
      const cur = mp ? st.mp : st.hp, max = mp ? st.maxMp : st.maxHp;
      if (!max || cur * 100 / max >= r.pct) continue;
      const key = r.stat + '|' + r.pct + '|' + r.item;
      if (Date.now() - (st.dangerAt.get(key) || 0) < Math.max(0.5, r.sec || 2) * 1000) continue;
      const tp = /瞬間移動|傳送回家/.test(r.item);
      if (tp && (st.busy || noMove)) continue;
      st.dangerAt.set(key, Date.now());
      const what = (mp ? 'MP ' : 'HP ') + cur + '/' + max + ' 低於 ' + r.pct + '%';
      const it = findItem(r.item);
      if (!it) {
        if (Date.now() - (st.dangerMissAt || 0) > 30000) { st.dangerMissAt = Date.now(); log('❌ ' + what + '，但背包沒有「' + r.item + '」'); }
        continue;
      }
      if (/瞬間移動/.test(r.item)) { st.lastTpAt = 0; randomTp('item', r.item, 0, what); }
      else {
        useItem(it);
        if (tp || Date.now() - (st.dangerLogAt || 0) > 10000) { st.dangerLogAt = Date.now(); log('⚠ ' + what + ' → 用「' + it.n + '」'); }
      }
      return true;
    }
    return false;
  }
  function localBuy() {
    if (!cfg.supplyOn || !st.invKnown) return;
    if (Date.now() - (st.localBuyAt || 0) < 120000) return;
    const toSell = sellables().length > 0;
    if ((!needs().length && !toSell) || !merchantNear(15)) return;
    st.localBuyAt = Date.now();
    supplyTrip(needs().length ? '人在商人附近，補給不足' : '人在商人附近，有東西要賣', { here: true });
  }
  function onStart() {
    st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); st.localBuyAt = 0; st.fullStuck = false;
    if (semi()) { log('✋ 半自動：你自己開關 ATS。只「不自動回村」「不自動走回掛機」，其他功能（保命、寵物、黑名單、撿東西、沒經驗／沒怪瞬移…）照你各自的勾選運作'); return; }
    // 掛機地圖排程：照優先順序找第一個現在可以去的；已經在那裡就直接開始
    st.curSpot = null; st.hereSpot = null; st.entryCenter = null; st.rotIdleAt = Date.now();
    if (SL().length) {
      setTimeout(() => {
        if (!cfg.on || st.busy || st.dead || semi()) return;
        const first = eligible()[0];
        if (!first) { log('ℹ 掛機地圖清單裡現在沒有能去的（時段／星期沒到、或去不了），先在原地' + (cfg.autoAts ? '開 ATS' : '待命')); if (cfg.autoAts && !st.hunting && !merchantNear(15) && !(W() && W().inVillage)) startHunt(); return; }
        const t = entryTarget(first), w = W(), me = selfEnt();
        if (t.here || (t.spot && w && me && w.mapId === t.spot.mapId && cheb(me, t.spot) <= 15)) {
          st.curSpot = first.id; st.spotSince = Date.now(); st.spotTpAt = Date.now();
          const sp = spotHere();
          if (t.here) st.hereSpot = sp;
          st.entryCenter = t.spot ? { mapId: t.spot.mapId, gx: t.spot.gx, gy: t.spot.gy } : (sp ? { mapId: sp.mapId, gx: sp.gx, gy: sp.gy } : null);
          if (cfg.autoAts && !st.hunting) { startHunt(); log('▶ 已在掛機點「' + entryLabel(first) + '」，開啟 ATS 自動練功'); }
          return;
        }
        goEntry(first, '開始：第一優先的掛機點', { hunt: true });
      }, 1500);
      return;
    }
    // 有選掛機點、人不在那裡 → 先走過去再開始掛機
    const use = activeSpot();
    if (use) {
      setTimeout(() => {
        if (!cfg.on || st.busy || st.dead) return;
        const w = W(), me = selfEnt(), sp = use.spot;
        if (w && me && w.mapId === sp.mapId && cheb(me, sp) <= 15) { if (cfg.autoAts && !st.hunting) { startHunt(); log('▶ 已在掛機點「' + use.name + '」，開啟 ATS 自動練功'); } return; }
        goSpot(use.key, { hunt: cfg.autoAts });
      }, 1500);
      return;
    }
    if (!cfg.autoAts) return;
    setTimeout(() => {
      if (!cfg.on || st.hunting || st.busy || st.dead) return;
      if (merchantNear(15)) { log('ℹ 在商人旁邊，先不開 ATS（補完貨請自己移動到練功點）'); return; }
      if (W() && W().inVillage) { log('ℹ 人在村莊裡，先不開 ATS（在村莊開會一直沒怪→亂飛）。請在「掛機地圖」選要去的地方，或自己走到練功點'); return; }
      startHunt(); log('▶ 自動開啟 ATS 自動練功');
    }, 1500);
  }

  // ======================= 斷線自動重連 =======================
  // 遊戲斷線會在畫面蓋一層「遊戲已關閉，請按 F5 刷新網頁」。偵測到就自己重整網頁；
  // 重整後只要 Chrome 記得登入、遊戲自動進去，輔助會重新接上（cfg.on 保留 → onStart 重開 ATS 繼續）。
  // 選角畫面是遊戲載入後才動態生成的，為避免誤點到「刪除角色」等按鈕，這裡只負責重整，不盲目點選角。
  const DISC_RE = /遊戲已關閉|請按\s*F5|刷新網頁|連線已?中斷|連線逾時|重新連線|連線中斷/;
  function inGameNow() { const w = W(); return !!(w && w.self); }
  // 斷線了沒：遊戲的連線關掉了，或畫面中間跳出「遊戲已關閉，請按F5」那個框。
  // ★斷線後遊戲畫面（角色）還留在底下，所以不能用「角色還在」判斷沒斷線（以前就是這樣才一直不重整）。
  //   只看那個彈出框的字，不看整頁（聊天室有人打「請按F5」不會誤判）。
  function disconnected() {
    try { const ws = net && net.ws; if (ws && ws.readyState === 3) return '連線已關閉'; } catch (e) { /* 忽略 */ }
    try {
      for (const el of document.querySelectorAll('.wl-centry__popup, .m-csb')) {
        if (el.offsetParent === null && getComputedStyle(el).position !== 'fixed') continue;   // 沒顯示的不算
        const t = el.innerText || '';
        if (DISC_RE.test(t)) return t.replace(/\s+/g, ' ').trim().slice(0, 30);
      }
    } catch (e) { /* 忽略 */ }
    if (!inGameNow()) {   // 還沒進遊戲（例如載入失敗的頁面）：整頁找斷線字樣
      try { const t = (document.body && document.body.innerText) || ''; if (/遊戲已關閉|請按\s*F5/.test(t)) return '畫面顯示斷線'; } catch (e) { /* 忽略 */ }
    }
    return '';
  }
  function reconnectCheck() {
    if (cfg.reconnectOn === false) return;
    const why = disconnected();
    if (!why) { st.discSeen = 0; return; }
    const now = Date.now();
    if (!st.discSeen) st.discSeen = now;             // 第一次看到斷線字樣
    if (now - st.discSeen < 1500) return;            // 持續 1.5 秒才確定（避免畫面一閃）
    const ss = (k, v) => { try { if (v === undefined) return Number(sessionStorage.getItem(k) || 0); sessionStorage.setItem(k, String(v)); } catch (e) { /* 忽略 */ } return 0; };
    const n = ss('ydHelper.reloadN');
    const gap = Math.min(300000, 25000 * Math.pow(2, n));   // 25 秒、50 秒、100 秒…最多 5 分鐘（伺服器維修中也不會狂重整）
    if (now - ss('ydHelper.reloadAt') < gap) return;
    ss('ydHelper.reloadAt', now); ss('ydHelper.reloadN', n + 1);
    if (cfg.on) ss('ydHelper.relog', now);                  // 輔助開著才自動重新登入、自動選角
    st.discSeen = 0;
    try { log('🔌 偵測到斷線（' + why + '）→ 自動重新整理網頁重連'); } catch (e) { /* 忽略 */ }
    try { notify('偵測到斷線，自動重整網頁重連'); } catch (e) { /* 忽略 */ }
    try { location.reload(); } catch (e) { try { location.href = location.href; } catch (x) { /* 忽略 */ } }
  }

  // ======================= 斷線重整後：自動登入、自動選角 =======================
  // 登入：帳號密碼是 Chrome 記住的，網頁裡的程式拿不到密碼（Chrome 要有真的點擊才交出來），
  //   所以這裡只回報「登入畫面在哪」，由桌面程式送真的點擊到密碼欄再按 Enter（密碼完全不經過輔助）。
  // 選角：直接送「進入角色」（跟你點角色再按 ok 一樣），不點畫面，不會誤按到「刪除角色」。
  function relogActive() { try { const t = Number(sessionStorage.getItem('ydHelper.relog') || 0); return t > 0 && Date.now() - t < 15 * 60000; } catch (e) { return false; } }
  function loginBox() {
    try {
      const pw = [...document.querySelectorAll('input[type=password]')].find((i) => i.getBoundingClientRect().width > 0);
      if (!pw) return null;
      const r = pw.getBoundingClientRect(), cx = Math.round(r.x + r.width / 2), cy = Math.round(r.y + r.height / 2);
      return { pw: [cx, cy], ok: [cx - 2, Math.round(cy + r.height * 11.2)] };
    } catch (e) { return null; }
  }
  function relogStep() {
    if (inGameNow()) {
      const nm0 = selfName();
      if (nm0 && Date.now() - (st.charSavedAt || 0) > 30000) { st.charSavedAt = Date.now(); try { localStorage.setItem('ydHelper.lastChar', nm0); } catch (e) { /* 忽略 */ } }
      if (relogActive()) {
        try { sessionStorage.removeItem('ydHelper.relog'); sessionStorage.setItem('ydHelper.reloadN', '0'); } catch (e) { /* 忽略 */ }
        log('✅ 斷線後自動重新登入成功，回到遊戲');
      }
      return;
    }
    if (!relogActive() || !WL || !net) return;
    if (loginBox()) { st.loginGoneAt = 0; return; }   // 還在登入畫面：等桌面程式幫忙按
    const ws = net.ws;
    if (!ws || ws.readyState !== 1 || net.inWorld) return;
    if (!st.loginGoneAt) { st.loginGoneAt = Date.now(); return; }
    if (Date.now() - st.loginGoneAt < 3000) return;    // 登入畫面剛消失：等選角畫面出來
    let name = ''; try { name = localStorage.getItem('ydHelper.lastChar') || ''; } catch (e) { /* 忽略 */ }
    if (!name) { if (!st.relogNoName) { st.relogNoName = true; log('⚠ 不知道要選哪個角色（還沒記到角色名字），請自己選一次'); } return; }
    if (Date.now() - (st.charEnterAt || 0) < 8000 || (st.charEnterN || 0) >= 5) return;
    st.charEnterAt = Date.now(); st.charEnterN = (st.charEnterN || 0) + 1;
    log('🔑 自動選角色「' + name + '」進遊戲');
    try { net.send({ t: 'char.enter', name }); } catch (e) { /* 忽略 */ }
  }

  // ======================= 每秒檢查 =======================
  let lastNeedLog = 0;
  function tick() {
    try { reconnectCheck(); } catch (e) { /* 忽略 */ }   // 斷線自動重整（即使還沒接上遊戲也要跑）
    try { relogStep(); } catch (e) { /* 忽略 */ }        // 重整後自動登入、選角
    if (!WL) return;
    recordSpell();   // 有放到技能就記住它的中文名（永久）
    learnPoison();   // 解毒後學「中毒圖示」（只有剛解毒時才動作）
    const me = selfEnt();
    if (me && (me.dead || st.hp === 0 && st.maxHp > 0)) {
      if (!st.dead) { st.dead = true; log('💀 角色死亡'); if (cfg.on && cfg.stopOnDeath && !(SL().length && ROT().afterDeath)) notify('角色死亡，輔助暫停'); }
    } else {
      // 復活（重新開始）→ 死亡後切換掛機點：等站穩再補給、去下一個點
      if (st.dead && cfg.on && !semi() && SL().length && ROT().afterDeath) {
        const cur = curEntry();
        setTimeout(() => {
          if (!cfg.on || st.dead || st.busy) return;
          const n = nextEntry(cur) || cur;
          if (n) goEntry(n, '死亡後切換掛機點', { supply: true });
        }, 5000);
      }
      st.dead = false;
    }
    if (mobsNear(12) > 0) st.lastMobAt = Date.now();
    applyDay();
    render();
    // 自動練功開關以遊戲畫面上的為準（熱更新、重開後也不會錯）
    if (W() && typeof W().hunting === 'boolean') st.hunting = W().hunting;
    // 經過的 NPC 都記位置，回村時才知道往哪走
    if (Date.now() - (st.npcSeenAt || 0) > 5000) { st.npcSeenAt = Date.now(); rememberNpcs(); }
    if (st.dead) return;
    // ★安全網：只要角色活著，HP／MP 低於設定就補血／喝水（不移動、不瞬移），
    //   不管輔助有沒有開、ATS 有沒有開 → 避免「停了輔助或關了 ATS 還被怪打」而死掉。
    if (!st.busy) { try { dangerCheck(true); } catch (e) { /* 忽略 */ } }
    try { cureCheck(); } catch (e) { /* 忽略 */ }   // 保命＋自動解毒（各模式、ATS 開不開都做）
    if (!cfg.on) return;
    // 半自動：只喝水、整理背包；買賣等你自己打開商店
    // 半自動：你自己開關 ATS。只「不自動回村補給」「不自動走回掛機／排程換點」；
    // 其他功能（寵物照顧、保命、黑名單、撿東西、沒經驗／沒怪瞬移…）全部照各自的開關運作。
    if (semi()) {
      petCare();                                   // 寵物補血／加速／復活（照寵物設定；只放技能或用道具）
      if (dangerCheck()) return;                   // 保命：喝水／用道具／低血瞬移（照保命設定）
      if (st.busy) return;
      if (cfg.blackOn && blackCheck()) return;     // 黑名單出現就飛（照黑名單設定）
      clean();                                     // 丟棄／刪除清單
      if (cfg.lootOn && Date.now() - (st.lootAt || 0) > 3000) {   // 撿地上的東西（照撿東西設定）
        const e = groundNear(cfg.lootRange || 4).find(lootable);
        if (e) { lootRun(e); return; }
      }
      if (st.hunting) {                            // 沒經驗／沒怪就瞬移（是瞬移，不是回村也不是走回掛機）
        if (cfg.noExpOn && Date.now() - st.lastExpAt > cfg.noExpSec * 1000 && idleTp('exp', cfg.noExpSec + ' 秒沒經驗')) return;
        if (cfg.noMobOn && Date.now() - st.lastMobAt > cfg.noMobSec * 1000 && idleTp('mob', cfg.noMobSec + ' 秒附近沒怪')) return;
      }
      return;
    }
    // 0. 寵物照顧（補血/加速/復活；只送技能，不移動、不阻擋後面的邏輯）
    petCare();
    // 0b. 沒有活著的寵物 → 自動去保管處領寵（要有說話卷軸、在練功時；60 秒最多一次）
    if ((cfg.petRetrieve || cfg.petDead === 'store') && st.hunting && !st.busy && selfName()
        && myPets().filter((e) => !e.dead).length === 0 && findItem('說話卷軸')
        && Date.now() - (st.petRetrieveAt || 0) > 60000) {
      st.petRetrieveAt = Date.now(); retrievePets('沒有寵物'); return;
    }
    // 0-. 沒血又沒補血藥水：一直瞬移只是到處亂飛，直接回村買藥（買不到的 30 分鐘內不再為它回村）
    if (!st.busy && cfg.supplyOn && st.invKnown && !(W() && W().inVillage) && Date.now() - (st.supplyFailAt || 0) > 120000 && Date.now() - (st.noPotTripAt || 0) > 600000) {
      const miss = hpLowNoPot();
      if (miss && !(((st.supplyCool && st.supplyCool.get(miss)) || 0) > Date.now()) && (findItem(cfg.homeItem) || (cfg.homeBy === 'skill' && cfg.homeSkill))) {
        st.noPotTripAt = Date.now();   // 10 分鐘最多一次（買不到藥也不會一直回村）
        supplyTrip('HP ' + st.hp + '/' + st.maxHp + ' 偏低，身上沒有「' + miss + '」→ 回村買');
        return;
      }
    }
    // 0. 危險判斷：HP／MP 低就用道具（補給途中也會喝水，但不會瞬移打斷補給）
    if (dangerCheck()) return;
    if (st.busy) return;
    // 0a. 黑名單玩家出現 → 用指定道具（不用等自動練功開著）
    if (cfg.blackOn && blackCheck()) return;
    // 0b. 背包整理：丟棄／刪除清單裡的東西
    clean();
    // 0c. 撿地上的東西（別人的、還在保護時間的不撿）
    if (cfg.lootOn && Date.now() - (st.lootAt || 0) > 3000) {
      const e = groundNear(cfg.lootRange || 4).find(lootable);
      if (e) { lootRun(e); return; }
    }
    // 目前在哪一列掛機排程（下面好幾處會用）。一定要在使用前宣告，
    // 否則「沒練功」那段會在 const 之前用到它，造成暫時死區 ReferenceError，整個 tick 中斷。
    const curE = curEntry();
    // 沒在練功、人在商人旁邊、補給不夠 → 就地補貨
    if (!st.hunting) {
      // 排程：上次去掛機點失敗、停在半路 → 1 分半後換下一個能去的試試
      if (curE && st.spotFail.has(curE.id) && Date.now() - (st.spotSince || 0) > 90000) {
        const n = nextEntry(curE); st.spotSince = Date.now();
        if (n) { goEntry(n, '「' + entryLabel(curE) + '」去不了（' + st.spotFail.get(curE.id) + '）', { hunt: true }); return; }
      }
      localBuy(); return;
    }
    // 1. 補給
    if (cfg.supplyOn && st.invKnown && !(curE && curE.noCheck) && Date.now() - (st.supplyFailAt || 0) > 300000) {
      const bow = usingBow();
      const cool = st.supplyCool || new Map();
      const low = cfg.supplies.filter((s) => s.name && s.min > 0 && (!s.bow || bow)).find((s) => countOf(s.name) < s.min && !poorSkip(s) && !((cool.get(s.name) || 0) > Date.now()));
      if (low) { supplyTrip((s => s.name + ' 剩 ' + countOf(s.name))(low)); return; }
      // 身上滿了（負重或背包格數）→ 回村賣掉，再回原地點繼續掛機
      const full = fullNow();
      if (!full) st.fullStuck = false;
      else if (!st.fullStuck) {
        if (sellables().length) { supplyTrip('身上滿了（' + full + '），回村賣東西', { full: true }); return; }
        if (Date.now() - (st.fullWarnAt || 0) > 300000) {
          st.fullWarnAt = Date.now();
          log('⚠ 身上滿了（' + full + '），但背包裡沒有設成「回村賣掉」的東西，回村也清不掉：請到「背包」分頁把要賣的東西設成「回村賣掉」');
        }
      }
    }
    // 1b. 掛機地圖排程：換點時機、這一點自己的規則（範圍、回中心、人多、定時瞬移…）
    if (spotRotate()) return;
    if (spotGuard()) return;
    // 2. 沒經驗（這一點有自己的設定就用它的）
    if (cfg.noExpOn && !(curE && curE.noExpOn) && Date.now() - st.lastExpAt > cfg.noExpSec * 1000) {
      if (idleTp('exp', cfg.noExpSec + ' 秒沒經驗')) return;
    }
    // 3. 沒怪
    if (cfg.noMobOn && !(curE && curE.noMobOn) && Date.now() - st.lastMobAt > cfg.noMobSec * 1000) {
      if (idleTp('mob', cfg.noMobSec + ' 秒附近沒怪')) return;
    }
    if (Date.now() - lastNeedLog > 600000) lastNeedLog = Date.now();
  }

  // ======================= 介面 =======================
  function log(s) {
    const t = new Date();
    st.log.unshift(String(t.getHours()).padStart(2, '0') + ':' + String(t.getMinutes()).padStart(2, '0') + ':' + String(t.getSeconds()).padStart(2, '0') + ' ' + s);
    st.log.length = Math.min(st.log.length, 60);
    renderLog();
  }
  function notify(s) {
    try { window.dispatchEvent(new CustomEvent('wl:toast', { detail: '【輔助】' + s })); } catch (e) { /* 忽略 */ }
  }
  const CSS = `
#ydh-btn{position:fixed;right:8px;top:8px;z-index:99999;padding:6px 10px;border-radius:6px;border:1px solid #c9a14a;background:#2a1f10;color:#ffd98a;font:14px "Microsoft JhengHei",system-ui;cursor:pointer}
#ydh{position:fixed;z-index:99998;width:330px;max-height:80vh;overflow:auto;background:rgba(20,16,10,.95);color:#eee;border:1px solid #c9a14a;border-radius:8px;font:13px "Microsoft JhengHei",system-ui;box-shadow:0 4px 18px #000a}
#ydh header{position:sticky;top:0;background:#3a2a12;padding:6px 8px;cursor:move;display:flex;justify-content:space-between;align-items:center;color:#ffd98a;font-weight:bold}
#ydh section{padding:6px 8px;border-top:1px solid #4a3a20}
#ydh h4{margin:2px 0 4px;color:#94deff;font-size:13px}
#ydh label{display:flex;align-items:center;gap:4px;margin:3px 0}
#ydh input[type=number]{width:56px}
#ydh input[type=text]{flex:1;min-width:0}
#ydh input,#ydh select{background:#111;color:#fff;border:1px solid #666;border-radius:3px;padding:1px 3px;font:13px "Microsoft JhengHei",system-ui}
#ydh table{width:100%;border-collapse:collapse}#ydh td{padding:1px 2px}
#ydh td input[type=text]{width:100%}
#ydh .row{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}
#ydh button{background:#5a3f16;color:#ffe;border:1px solid #c9a14a;border-radius:4px;padding:3px 8px;cursor:pointer;font:13px "Microsoft JhengHei",system-ui}
#ydh .st{white-space:pre-wrap;color:#cfe;line-height:1.5}
#ydh .log{white-space:pre-wrap;max-height:140px;overflow:auto;color:#ddd;font-size:12px;background:#0008;padding:4px;border-radius:4px}
#ydh .tip{color:#aaa;font-size:12px}
#ydh .big{font-size:15px;padding:4px 12px}
#ydh .on{background:#1d6b2a}#ydh .off{background:#7a1d1d}
`;
  let panel = null;
  function el(h) { const d = document.createElement('div'); d.innerHTML = h.trim(); return d.firstChild; }
  function buildUi() {
    if (panel || !document.body) return;
    const style = document.createElement('style'); style.textContent = CSS; document.head.appendChild(style);
    const btn = el('<button id="ydh-btn">輔助</button>');
    document.body.appendChild(btn);
    const sup = cfg.supplies.map((s, i) => `<tr>
      <td><input type="text" data-s="${i}.name" value="${esc(s.name)}" placeholder="物品名稱"></td>
      <td><input type="number" data-s="${i}.min" value="${s.min}"></td>
      <td><input type="number" data-s="${i}.target" value="${s.target}"></td>
      <td style="text-align:center"><input type="checkbox" data-s="${i}.bow" ${s.bow ? 'checked' : ''}></td></tr>`).join('');
    panel = el(`<div id="ydh">
<header><span>⚔ 練功輔助</span><span><button data-act="hide">－</button></span></header>
<section><div class="row"><button class="big" data-act="toggle"></button></div>
<div class="st" id="ydh-st"></div></section>
<section><h4>🏠 自動回村補給（補完回原練功點）</h4>
<label><input type="checkbox" data-k="supplyOn">開啟</label>
<table><tr class="tip"><td>物品名稱</td><td>少於</td><td>買到</td><td>拿弓才要</td></tr>${sup}</table>
<label>負重到 <input type="number" data-k="weightPct"> % 也回村（0＝不看）</label>
<label>商人名稱 <input type="text" data-k="merchants" placeholder="例：潘朵拉,巴辛"></label>
<label>要賣的物品 <input type="text" data-k="sellNames" placeholder="逗號分隔，例：短劍,皮盔甲"></label>
<label>絕不賣 <input type="text" data-k="keepNames" placeholder="逗號分隔"></label>
<label>回村用 <select data-k="homeBy"><option value="item">道具</option><option value="skill">技能</option></select>
 <input type="text" data-k="homeItem" placeholder="道具名稱"> 技能編號 <input type="number" data-k="homeSkill"></label>
<label>回練功點用 <select data-k="backBy"><option value="item">受祝福道具</option><option value="skill">技能</option></select>
 <input type="text" data-k="backItem"> 技能編號 <input type="number" data-k="backSkill"></label>
<div class="tip">「箭」那列勾「拿弓才要」：拿弓時箭不夠就自動回村買箭。回練功點要用「受祝福的瞬間移動卷軸」（或瞬移技能 5），請記得一起放進補給清單。</div></section>
<section><h4>✨ 沒經驗／沒怪就瞬移</h4>
<label><input type="checkbox" data-k="noExpOn">超過 <input type="number" data-k="noExpSec"> 秒沒得到經驗就瞬移</label>
<label><input type="checkbox" data-k="noMobOn">附近超過 <input type="number" data-k="noMobSec"> 秒沒怪就瞬移</label>
<label>瞬移用 <select data-k="tpBy"><option value="item">道具</option><option value="skill">技能</option></select>
 <input type="text" data-k="tpItem"> 技能編號 <input type="number" data-k="tpSkill"></label></section>
<section><h4>🛡 被玩家攻擊</h4>
<label><input type="checkbox" data-k="pvpOn">開啟</label>
<label><input type="checkbox" data-k="pvpPet">玩家的寵物／召喚怪打我也算</label>
<label>動作 <select data-k="pvpAction"><option value="tp">瞬移</option><option value="home">回村</option><option value="mark">換地圖（記憶座標）</option></select></label>
<label>記憶座標名稱 <input type="text" data-k="pvpMark" placeholder="選「換地圖」時用"></label>
<label>之後 <select data-k="pvpAfter"><option value="continue">繼續練功</option><option value="stop">停止練功</option></select></label>
<label>回村後等 <input type="number" data-k="pvpBackSec"> 秒再回練功點（0＝不回去）</label></section>
<section><h4>🧪 手動測試</h4><div class="row">
<button data-act="supply">立即回村補給</button><button data-act="tp">立即瞬移</button><button data-act="flee">測試逃跑</button><button data-act="inv">看背包名稱</button></div></section>
<section><h4>📋 紀錄</h4><div class="log" id="ydh-log"></div>
<div class="tip">設定改了會自動儲存。版本 ${VERSION}</div></section></div>`);
    document.body.appendChild(panel);
    // 位置
    const place = () => { panel.style.left = (cfg.panelX < 0 ? (window.innerWidth - 345) : cfg.panelX) + 'px'; panel.style.top = cfg.panelY + 'px'; panel.style.display = cfg.panelOpen ? '' : 'none'; };
    place();
    btn.onclick = () => { cfg.panelOpen = !cfg.panelOpen; save(); place(); };
    // 拖曳
    const hd = panel.querySelector('header');
    hd.addEventListener('pointerdown', (e) => {
      if (e.target.tagName === 'BUTTON') return;
      const sx = e.clientX - panel.offsetLeft, sy = e.clientY - panel.offsetTop;
      const mv = (ev) => { cfg.panelX = Math.max(0, ev.clientX - sx); cfg.panelY = Math.max(0, ev.clientY - sy); place(); };
      const up = () => { removeEventListener('pointermove', mv); removeEventListener('pointerup', up); save(); };
      addEventListener('pointermove', mv); addEventListener('pointerup', up);
    });
    // 不讓遊戲吃到按鍵
    for (const ev of ['keydown', 'keyup', 'keypress', 'pointerdown', 'mousedown', 'wheel', 'touchstart']) panel.addEventListener(ev, (e) => e.stopPropagation());
    // 欄位
    panel.querySelectorAll('[data-k]').forEach((inp) => {
      const k = inp.dataset.k;
      if (inp.type === 'checkbox') inp.checked = !!cfg[k]; else inp.value = cfg[k];
      inp.addEventListener('change', () => {
        cfg[k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Math.max(0, Number(inp.value) || 0) : inp.value;
        save();
      });
    });
    panel.querySelectorAll('[data-s]').forEach((inp) => {
      const [i, k] = inp.dataset.s.split('.');
      inp.addEventListener('change', () => {
        cfg.supplies[i][k] = inp.type === 'checkbox' ? inp.checked : inp.type === 'number' ? Math.max(0, Number(inp.value) || 0) : inp.value.trim();
        save();
      });
    });
    panel.addEventListener('click', (e) => {
      const a = e.target.dataset && e.target.dataset.act; if (!a) return;
      if (a === 'hide') { cfg.panelOpen = false; save(); place(); }
      if (a === 'toggle') { cfg.on = !cfg.on; save(); log(cfg.on ? '▶ 輔助開啟' : '⏸ 輔助關閉'); st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); if (cfg.on) onStart(); }
      if (a === 'supply') supplyTrip('手動測試', { resume: st.hunting });
      if (a === 'tp') randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '手動測試');
      if (a === 'flee') { st.lastPvpAt = Date.now(); log('測試逃跑'); escape(); }
      if (a === 'inv') log('背包：' + items().map((x) => x.n + (x.count > 1 ? '×' + x.count : '') + (x.equipped ? '（裝備中）' : '') + (x.bless === 0 ? '（受祝福）' : '')).join('、'));
      render();
    });
    render(); renderLog();
  }
  function esc(s) { return String(s).replace(/[&"<>]/g, (c) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[c])); }
  function statusLines() {
    const bow = usingBow();
    const sup = cfg.supplies.filter((s) => s.name && (!s.bow || bow)).map((s) => s.name + ' ' + countOf(s.name)).join('　');
    const wp = weightPct();
    const lines = [
      !WL ? '⏳ 等遊戲載入…' : !selfEnt() ? '⏳ 等角色進入遊戲…' : !st.invKnown ? '⚠ 還沒讀到背包：請按 F5 重新整理遊戲一次' : '',
      '自動練功：' + (st.hunting ? '進行中' : '沒有開') + (st.busy ? '　｜　正在：' + st.busy : ''),
      'HP ' + st.hp + '/' + st.maxHp + '　MP ' + st.mp + '/' + st.maxMp + (wp >= 0 ? '　負重 ' + wp + '%' : '') + (st.invKnown ? '　背包 ' + st.inv.size + '/' + (st.invMax || 180) + ' 格' : ''),
      activeSpot() ? '掛機點：' + activeSpot().name + '（補完貨回這裡）' : '',
      st.fullStuck ? '⚠ 身上滿了但沒東西可賣，等東西變少才再回村' : '',
      '附近怪物：' + mobsNear(12) + ' 隻　' + (bow ? '（拿弓）' : ''),
      '上次得經驗：' + Math.round((Date.now() - st.lastExpAt) / 1000) + ' 秒前',
      sup ? '補給：' + sup : '',
      st.poor.size ? '💸 錢不夠先不回村買：' + [...st.poor.keys()].join('、') + '（錢夠了才回去）' : '',
      (() => { const sh = WL && W() ? shopsHere().filter((x) => (x.sells && x.sells.length) || x.buys) : []; return sh.length ? '這個村莊記得的商店：' + sh.map((x) => x.n + (x.sells && x.sells.length ? '（賣 ' + x.sells.length + ' 樣' + (x.buys ? '、收東西' : '') + '）' : x.buys ? '（收東西）' : '')).join('、') : ''; })(),
      st.spot ? '練功點：地圖 ' + st.spot.map + '（' + st.spot.x + ',' + st.spot.y + '）' : '',
      st.spot && st.spot.trail ? '練功點路線：' + routeText(st.spot.trail) : '',
      st.trail && st.trail.steps.length ? '目前路線：' + routeText(st.trail) : '',
      (() => { const n = links().length; return n ? '記住的地圖連結：' + n + ' 條' : ''; })(),
      cfg.mode === 'semi' ? '✋ 半自動：你自己開 ATS；不自動回村、不自動走回掛機，其他功能照各自開關' : '',
    ].filter(Boolean);
    return lines;
  }
  function render() {
    if (!panel) return;
    const b = panel.querySelector('[data-act="toggle"]');
    b.textContent = cfg.on ? '✅ 輔助運作中（按一下關閉）' : '⏸ 輔助已關閉（按一下開啟）';
    b.className = 'big ' + (cfg.on ? 'on' : 'off');
    panel.querySelector('#ydh-st').textContent = statusLines().join('\n');
  }
  function renderLog() { if (panel) panel.querySelector('#ydh-log').textContent = st.log.join('\n'); }

  // ======================= 接上遊戲 =======================
  function attach(v) {
    if (!v || !v.net || WL === v) return;
    WL = v; net = v.net;
    // 只掛一次轉接：訊息永遠交給「目前這一版」的輔助（熱更新後舊版就收不到了）
    if (!net.__ydHooked) {
      net.__ydHooked = true;
      net.on((m) => { const h = window.__ydHelper; if (h && h.onMsg) h.onMsg(m); });
    }
    // 看送出去的動作（記路線用），同樣只掛一次
    if (!net.__ydOut) {
      net.__ydOut = true;
      const orig = net.send;
      net.send = function (m) { try { const h = window.__ydHelper; if (h && h.onOut) h.onOut(m); } catch (e) { /* 忽略 */ } return orig.apply(this, arguments); };
    }
    // 已經在遊戲中才裝上：補讀狀態
    try { (v.recent || []).forEach((m) => { if (m.t === 'self.status' || m.t === 'hunt.state') onMsg(m); }); } catch (e) { /* 忽略 */ }
    send({ t: 'bookmark.list' });
    if (!Object.keys(mapNames()).length) send({ t: 'info.query', kind: 'maps' });
    log('已接上遊戲');
  }
  try {
    let cur = window.__wl;
    Object.defineProperty(window, '__wl', {
      configurable: true, enumerable: true,
      get() { return cur; },
      set(v) { cur = v; try { attach(v); } catch (e) { /* 忽略 */ } },
    });
    if (cur) attach(cur);
  } catch (e) { /* 改用輪詢 */ }
  const poll = setInterval(() => { if (window.__wl) attach(window.__wl); if (document.body && !EMBED) buildUi(); if (WL && (panel || EMBED)) clearInterval(poll); }, 500);
  const tickTimer = setInterval(tick, 1000);
  const sampleTimer = setInterval(sample, 250);
  let disposed = false;
  function dispose() {
    disposed = true;
    // 全白天：攔截保留，交給新版 applyDay 依 __ydDay 判斷（不重複攔截、也不會每次熱更新閃一下黑），
    // 原本的 darkness 一直存在 w.__ydDarkOrig，關掉全白天時才還原；不要在這裡 delete 把原值弄丟。
    clearInterval(poll); clearInterval(tickTimer); clearInterval(sampleTimer);
    outQ.length = 0;
    if (panel) { try { panel.remove(); document.getElementById('ydh-btn')?.remove(); } catch (e) { /* 忽略 */ } }
    return { st, DESC };
  }

  // 給桌面程式控制用
  function act(a, arg) {
    if (a === 'saveSpot') return saveSpot(arg);
    if (a === 'renameMap') { renameMap(arg && arg[0], arg && arg[1]); return; }
    if (a === 'removeMap') { removeMap(arg); return; }
    if (a === 'addHere') return addHere();
    if (a === 'goSpot') { goSpot(arg, { hunt: true }); return; }
    if (a === 'testSpot') { goSpot(arg, { fromHome: true, hunt: true }); return; }
    if (a === 'testEntry' || a === 'goEntry') {   // 掛機地圖表格：試走（先回村再過去）／馬上換過去
      const e = SL().find((x) => x.id === arg);
      if (!e) { log('❌ 找不到這一列掛機點'); return; }
      if (st.busy) { log('⚠ 正在' + st.busy + '，等一下再試'); return; }
      if (a === 'testEntry' && e.key !== 'here') { log('🧪 試走「' + entryLabel(e) + '」：先回村補給，再過去'); supplyTrip('試走', { target: e, resume: true }); st.curSpot = e.id; return; }
      goEntry(e, '手動換點', { hunt: true }); return;
    }
    if (a === 'survey') return survey();
    if (a === 'toggle') { cfg.on = !cfg.on; log(cfg.on ? '▶ 輔助開啟' : '⏸ 輔助關閉'); st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); if (cfg.on) onStart(); }
    if (a === 'start' && !cfg.on) act('toggle');
    if (a === 'stop') { st.surveyStop = true; if (cfg.on) act('toggle'); }
    if (a === 'supply') supplyTrip('手動測試', { resume: st.hunting });
    if (a === 'tp') { st.lastTpAt = 0; randomTp(cfg.tpBy, cfg.tpItem, cfg.tpSkill, '手動測試'); }
    if (a === 'flee') { st.lastPvpAt = Date.now(); log('測試逃跑'); escape(); }
    if (a === 'inv') log('背包：' + items().map((x) => x.n + (x.count > 1 ? '×' + x.count : '') + (x.equipped ? '（裝備中）' : '') + (x.bless === 0 ? '（受祝福）' : '')).join('、'));
  }
  function setCfg(o) {
    const on = cfg.on;
    for (const k of Object.keys(o || {})) if (k !== 'supplies') cfg[k] = o[k];
    if (o && o.supplies) cfg.supplies = supRows(o.supplies);
    if (cfg.on !== on) { log(cfg.on ? '▶ 輔助開啟' : '⏸ 輔助關閉'); st.lastExpAt = Date.now(); st.lastMobAt = Date.now(); if (cfg.on) onStart(); }
    save();
  }
  function status() {
    let lines = [];
    try { lines = statusLines(); } catch (e) { lines = ['讀取狀態失敗：' + e.message]; }
    // 背包：同名合併
    const inv = new Map();
    for (const it of items()) {
      const n = base(it.n); if (!n) continue;
      const g = inv.get(n) || { n, count: 0, equipped: false, locked: false };
      g.count += it.count || 1; g.equipped = g.equipped || !!it.equipped; g.locked = g.locked || !!(it.status & 4);
      inv.set(n, g);
    }
    const npcs = ents().filter((e) => e.obj && e.obj.kind === 'npc' && e.obj.npc === 'n').map((e) => nm(e.obj.name)).filter(Boolean);
    return JSON.stringify({ on: cfg.on, mode: cfg.mode || 'full', hunting: st.hunting, busy: st.busy, lines, relog: relogActive() ? loginBox() : null, log: st.log.slice(0, 60), version: VERSION,
      names: [...new Set(items().map((x) => base(x.n)).filter(Boolean).concat(st.shopNames))],
      shop: st.shopNames,
      // 價格判斷用：目前金幣（讀不到就是 null）、開過的商店價格、補給清單每列身上有幾個、是不是拿弓
      gold: items().some((it) => it.n === '金幣') ? countOf('金幣') : null,
      prices: st.shopPrices || {},
      have: cfg.supplies.map((s) => (s.name ? countOf(s.name) : 0)),
      bow: usingBow(),
      inv: [...inv.values()], hitBy: st.hitBy, near: [...new Set(nearPcs())], npcs: [...new Set(npcs)],
      blacklist: cfg.blacklist,
      spots: cfg.spots || [], spotUse: cfg.spotUse || '', maps: mapsList(), invMax: st.invMax || 0, mapNames: [...new Set(Object.values(mapNames()).filter(Boolean))],
      // 技能：角色會的技能編號、以及「編號→中文名」（放過的才有名字；UI 下拉用）
      skills: [...(st.skills || [])].sort((a, b) => a - b),
      skillNames: (() => { const o = {}, cap = skillNames(); for (const id of (st.skills || [])) o[id] = cap[id] || SKILL_REF[id] || ('技能 #' + id); for (const id in cap) o[id] = cap[id]; return o; })(),
      skillRef: SKILL_REF,
      spotPlans: (cfg.spots || []).map((s) => { const p = spotPlan(s.spot); return { name: s.name, ok: p.ok, how: p.how || '', why: p.why || '' }; }),
      marks: st.bookmarks.map((b) => nm(b.name)), queue: outQ.length,
      // 掛機地圖排程：每列現在能不能去、怎麼去、上次結果；目前在哪一列、掛多久；角色現在的位置（獲取座標用）
      sched: { cur: st.curSpot || '', since: st.spotSince || 0, now: Date.now(),
        rows: SL().map((e) => { const p = entryPlan(e); return { id: e.id, label: entryLabel(e), ok: !!p.ok, how: p.how || '', why: p.why || '', inTime: inTime(e), fail: st.spotFail.get(e.id) || '', okAt: st.spotOk.get(e.id) || 0 }; }) },
      pos: (() => { const w = W(), me = selfEnt(); return w && me ? { mapId: w.mapId, gx: me.gx, gy: me.gy, name: (mapsMem()[String(w.mapId)] && mapLabel(mapsMem()[String(w.mapId)])) || ('地圖 ' + w.mapId) } : null; })() });
  }
  window.__ydVillage = { villages, currentVillage, villageRoute, bestVillageFor, villageHop, teleSurvey, readTeleDests };
  window.__ydHelper = { version: VERSION, teleSurvey, villages, currentVillage, villageRoute, bestVillageFor, dispose, act, setCfg, status, cfg, st, onMsg: (m) => { if (!disposed) onMsg(m); }, onOut: (m) => { if (!disposed) onOut(m); }, nm, items, needs, usingBow, mobsNear, supplyTrip, escape, randomTp, walkBack, tick, log, packOf, dangerCheck, merchantNear, merchantList, nextMerchant, shopsHere, knownNpcSpots, lootable, groundNear, lootRun, goTo, routeText, followRoute, spotHere, buyAll, poorSkip, sample, trackMap, mapsList, spotByKey, renameMap, removeMap, addHere, applyDay, exportShare, importShare, findPath, links, learnLink, fullNow, spotPlan, saveSpot, goSpot, travel, sellables, inTime, entryPlan, eligible, nextEntry, goEntry, spotRotate, spotGuard, curEntry, myPets, isMyPet, petCare, onPetHit, castOnPet, retrievePets, petBook, petStorageId, findNpc, flyBook, survey, skillNames, skillLabel, recordSpell, _setDesc: (d) => { DESC = d; } };
  if (carry) log('🔄 輔助已更新到 ' + VERSION + '（沒有重新整理遊戲）');
  }
  boot();
})();
