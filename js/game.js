/* game.js - state, chunk loading, player control, actions, persistence and HUD */
(function () {
  'use strict';
  var U = OW.U, World = OW.World, Agents = OW.Agents, Input = OW.Input;
  var FEAT = OW.FEAT, YIELD = OW.YIELD, TERRAIN = OW.TERRAIN, CHUNK = OW.CHUNK;

  var DAY = 240;        // seconds per full day
  var ACTIVE = 26;      // agents farther than this (tiles) are frozen
  var LOAD = 3;         // chunks kept loaded around the player
  var WALK_SPEED = 4.2;
  var SAVE_KEY = 'openfield.save.v1';
  var NAMES = Agents.NAMES;
  var KEYMAP = { e: 'gather', t: 'talk', g: 'give', q: 'eat', b: 'build', r: 'stock', escape: 'menu' };

  var S = {
    world: null, seed: 0, clock: 0, light: 1, label: '', player: null,
    agents: [], wild: [], loaded: new Set(), popMap: {},
    floats: [], logs: [], marker: null, paused: false, nextId: 1,
    saveT: 20, birthT: 15, popT: 0, hudT: 0, chunkT: 0
  };
  var P = {
    x: 0, y: 0, hunger: 10, inv: { wood: 0, stone: 0, berries: 0 },
    face: { x: 0, y: 1 }, walkT: 0, route: null, task: null
  };
  var keys = {};

  // context handed to the agent AI
  var G = {
    night: false,
    player: P,
    log: function (msg) { log(msg); },
    distPlayer: function (a) { return Math.hypot(a.x - P.x, a.y - P.y); },
    playerTile: function () { return { x: Math.floor(P.x), y: Math.floor(P.y) }; },
    popOf: function (sid) { return S.popMap[sid] || 0; },
    nearestVillager: function (a, r) {
      var best = null, bd = r;
      for (var i = 0; i < S.agents.length; i++) {
        var o = S.agents[i];
        if (o === a || o.act === 'chat' || o.act === 'sleep') continue;
        var d = Math.hypot(o.x - a.x, o.y - a.y);
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    }
  };

  function el(id) { return document.getElementById(id); }

  /* ---------- time ---------- */

  function daylight(clock) {
    var p = (clock % DAY) / DAY;
    return 0.5 - 0.5 * Math.cos(2 * Math.PI * p);
  }

  function phaseLabel(light, clock) {
    var p = (clock % DAY) / DAY;
    if (light < 0.3) return 'Night';
    if (light < 0.55) return p < 0.5 ? 'Dawn' : 'Dusk';
    return p < 0.5 ? 'Morning' : 'Afternoon';
  }

  /* ---------- messages ---------- */

  function log(msg) {
    S.logs.push({ text: msg, t: S.clock });
    if (S.logs.length > 6) S.logs.shift();
  }

  function float(x, y, text) {
    S.floats.push({ x: x, y: y, text: text, age: 0 });
  }

  /* ---------- movement ---------- */

  function canStand(x, y) {
    var r = 0.28, W = S.world;
    return W.walkable(Math.floor(x - r), Math.floor(y - r)) &&
      W.walkable(Math.floor(x + r), Math.floor(y - r)) &&
      W.walkable(Math.floor(x - r), Math.floor(y + r)) &&
      W.walkable(Math.floor(x + r), Math.floor(y + r));
  }

  function speedNow() {
    return WALK_SPEED * (P.hunger > 90 ? 0.6 : 1);
  }

  function faceToward(dx, dy) {
    if (!dx && !dy) return;
    P.face = Math.abs(dx) > Math.abs(dy) ? { x: Math.sign(dx), y: 0 } : { x: 0, y: Math.sign(dy) };
  }

  function cancelTask() {
    P.task = null;
    P.route = null;
  }

  // manual input: ix iy is a velocity with magnitude at most 1
  function moveBy(ix, iy, dt) {
    var sp = speedNow() * dt;
    var nx = P.x + ix * sp, ny = P.y + iy * sp;
    if (canStand(nx, P.y)) P.x = nx;
    if (canStand(P.x, ny)) P.y = ny;
  }

  // follows the current task (walk, gather or talk) by routing when needed
  function runTask(dt) {
    var T = P.task;
    if (!T) return;
    var px = Math.floor(P.x), py = Math.floor(P.y);
    var gx, gy;

    if (T.kind === 'talk') {
      var ent = T.ent;
      gx = Math.floor(ent.x);
      gy = Math.floor(ent.y);
      if (Math.max(Math.abs(px - gx), Math.abs(py - gy)) <= 1) {
        cancelTask();
        faceToward(ent.x - P.x, ent.y - P.y);
        talkTo(ent);
        return;
      }
      T.replan -= dt;
      if (T.replan <= 0) { T.replan = 1; P.route = null; }
    } else {
      gx = T.x;
      gy = T.y;
      var d = Math.abs(px - gx) + Math.abs(py - gy);
      if (T.kind === 'walk' && d === 0) { cancelTask(); return; }
      if (T.kind === 'gather' && d === 1) {
        P.route = null;
        faceToward(gx - px, gy - py);
        T.timer -= dt;
        if (T.timer <= 0) {
          T.timer = 0.45;
          if (gather() !== 'hit') cancelTask();
        }
        return;
      }
    }

    if (!P.route) {
      P.route = Agents.findRoute(px, py, gx, gy, T.kind === 'walk');
      if (!P.route) { log('Cannot reach that'); cancelTask(); return; }
      if (P.route.length === 0) { cancelTask(); return; }
    }

    var nxt = P.route[0];
    var cx = nxt.x + 0.5, cy = nxt.y + 0.5;
    var dx = cx - P.x, dy = cy - P.y, dd = Math.hypot(dx, dy);
    var step = speedNow() * dt;
    if (dd <= step) {
      P.x = cx;
      P.y = cy;
      P.route.shift();
      if (P.route.length === 0) P.route = null;
    } else {
      var nx = P.x + dx / dd * step, ny = P.y + dy / dd * step;
      if (canStand(nx, ny)) {
        P.x = nx;
        P.y = ny;
      } else {
        P.route = null;
        T.fails = (T.fails || 0) + 1;
        if (T.fails > 4) { log('Path blocked'); cancelTask(); return; }
      }
    }
    faceToward(dx, dy);
    P.walkT += dt;
  }

  function updatePlayer(dt) {
    var ix = 0, iy = 0;
    if (keys.a || keys.arrowleft) ix -= 1;
    if (keys.d || keys.arrowright) ix += 1;
    if (keys.w || keys.arrowup) iy -= 1;
    if (keys.s || keys.arrowdown) iy += 1;
    var st = Input.stick();
    if (st.active) { ix += st.x; iy += st.y; }
    var m = Math.hypot(ix, iy);
    if (m > 1) { ix /= m; iy /= m; m = 1; }

    P.hunger = Math.min(100, P.hunger + dt * 0.10);
    if (m > 0.12) {
      cancelTask();
      faceToward(ix, iy);
      moveBy(ix, iy, dt);
      P.walkT += dt;
    } else {
      P.walkT = 0;
      runTask(dt);
    }
  }

  /* ---------- chunks, settlements and population ---------- */

  function addVillager(s, x, y, rnd) {
    var name = NAMES[Math.floor(rnd() * NAMES.length)];
    var a = Agents.makeVillager(S.nextId++, name, x + 0.5, y + 0.5, s.id, s.x, s.y, rnd);
    S.agents.push(a);
    return a;
  }

  function loadChunk(cx, cy, k) {
    S.loaded.add(k);
    var W = S.world;
    var rnd = U.rng((U.hash(cx, cy, S.seed + 11) * 4294967296) >>> 0);
    var s = W.planChunk(cx, cy);
    if (s) {
      for (var i = 0; i < 3; i++) {
        var ang = i * 2.1 + rnd() * 0.5, rr = 2 + rnd() * 1.5;
        var tx = s.x + Math.round(Math.cos(ang) * rr), ty = s.y + Math.round(Math.sin(ang) * rr);
        if (!W.walkable(tx, ty)) { tx = s.x; ty = s.y; }
        addVillager(s, tx, ty, rnd);
      }
    }
    var n = rnd() < 0.5 ? 2 + Math.floor(rnd() * 2) : 0;
    for (var j = 0; j < n; j++) {
      var dx = cx * CHUNK + Math.floor(rnd() * CHUNK), dy = cy * CHUNK + Math.floor(rnd() * CHUNK);
      var t = W.terrain(dx, dy);
      if ((t === TERRAIN.GRASS || t === TERRAIN.FOREST) && W.walkable(dx, dy)) {
        var d = Agents.makeDeer(S.nextId++, dx + 0.5, dy + 0.5, rnd);
        d.ck = k;
        S.wild.push(d);
      }
    }
  }

  function updateChunks() {
    var pcx = Math.floor(P.x / CHUNK), pcy = Math.floor(P.y / CHUNK);
    for (var cy = pcy - LOAD; cy <= pcy + LOAD; cy++) {
      for (var cx = pcx - LOAD; cx <= pcx + LOAD; cx++) {
        var k = cx + ',' + cy;
        if (!S.loaded.has(k)) loadChunk(cx, cy, k);
      }
    }
    S.loaded.forEach(function (k) {
      var p = k.split(',');
      if (Math.abs(+p[0] - pcx) > LOAD + 1 || Math.abs(+p[1] - pcy) > LOAD + 1) S.loaded.delete(k);
    });
    S.wild = S.wild.filter(function (d) { return S.loaded.has(d.ck); });
  }

  function recountPop() {
    var m = {};
    for (var i = 0; i < S.agents.length; i++) {
      var sid = S.agents[i].sid;
      m[sid] = (m[sid] || 0) + 1;
    }
    S.popMap = m;
  }

  function settlementTick() {
    S.world.settlements.forEach(function (s) {
      var pop = S.popMap[s.id] || 0;
      var cap = Math.min(12, 3 + s.houses.length * 2);
      if (s.houses.length > 0 && s.food >= 3 && pop < cap && Math.random() < 0.5) {
        s.food -= 2;
        var a = addVillager(s, s.x + 1, s.y, Math.random);
        if (Math.hypot(s.x - P.x, s.y - P.y) < 16) log(a.name + ' joined ' + s.name);
      }
    });
  }

  function nearestSettlement(r) {
    var best = null, bd = r;
    S.world.settlements.forEach(function (s) {
      var d = Math.hypot(s.x - P.x, s.y - P.y);
      if (d < bd) { bd = d; best = s; }
    });
    return best;
  }

  function villagerNear(x, y, r) {
    var best = null, bd = r;
    for (var i = 0; i < S.agents.length; i++) {
      var a = S.agents[i];
      var d = Math.hypot(a.x - x, a.y - y);
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  // frozen villagers get a rough catch up when the player returns
  function catchUp(a) {
    var gap = Math.min(600, S.clock - a.simT);
    a.needs.hunger = Math.min(100, a.needs.hunger + gap * 0.12);
    a.needs.social = Math.min(100, a.needs.social + gap * 0.04);
    a.needs.energy = Math.max(0, a.needs.energy - gap * 0.07);
    if (gap > 60) {
      a.x = a.home.x + 0.5;
      a.y = a.home.y + 0.5;
    }
    a.act = 'idle';
    a.timer = 1;
    a.path = null;
    a.goal = null;
    a.tgt = null;
  }

  function updateAgents(list, dt) {
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      if (Math.hypot(a.x - P.x, a.y - P.y) > ACTIVE) continue;
      if (a.kind === 'villager' && a.simT && S.clock - a.simT > 20) catchUp(a);
      a.simT = S.clock;
      Agents.update(a, dt, G);
    }
  }

  /* ---------- player actions ---------- */

  function facingTile() {
    return { x: Math.floor(P.x) + P.face.x, y: Math.floor(P.y) + P.face.y };
  }

  // returns 'hit' | 'done' | 'none'
  function gather() {
    var f = facingTile();
    var hit = S.world.hit(f.x, f.y);
    if (!hit) { float(f.x, f.y, 'nothing'); return 'none'; }
    if (!hit.done) { float(f.x, f.y, 'hit'); return 'hit'; }
    var y = YIELD[hit.kind];
    P.inv[y[0]] += y[1];
    float(f.x, f.y, '+' + y[1] + ' ' + y[0]);
    log('Gathered ' + y[1] + ' ' + y[0]);
    return 'done';
  }

  function talkTo(a) {
    Agents.say(a, a.intent);
    a.affinity += 0.2;
    log(a.name + ' is ' + a.intent);
  }

  function talk() {
    var a = villagerNear(P.x, P.y, 2.6);
    if (!a) { log('Nobody nearby'); return; }
    talkTo(a);
  }

  function giveBerry() {
    if (P.inv.berries < 1) { log('You have no berries'); return; }
    var a = villagerNear(P.x, P.y, 2.6);
    if (!a) { log('Nobody nearby'); return; }
    P.inv.berries--;
    a.pack.berries += 1;
    a.affinity += 1;
    Agents.say(a, 'Thank you');
    log('Gave a berry to ' + a.name);
  }

  function eatBerry() {
    if (P.inv.berries < 1) { log('No berries to eat'); return; }
    P.inv.berries--;
    P.hunger = Math.max(0, P.hunger - 30);
    float(Math.floor(P.x), Math.floor(P.y), 'yum');
    log('Ate a berry');
  }

  function buildHouse() {
    var f = facingTile();
    if (P.inv.wood < 5 || P.inv.stone < 2) { log('Need 5 wood and 2 stone'); return; }
    if (!S.world.canBuild(f.x, f.y)) { log('Cannot build there'); return; }
    S.world.build(f.x, f.y);
    P.inv.wood -= 5;
    P.inv.stone -= 2;
    var s = nearestSettlement(16);
    if (s) s.houses.push({ x: f.x, y: f.y });
    float(f.x, f.y, 'house');
    log('Built a house' + (s ? ' in ' + s.name : ''));
  }

  function stockSettlement() {
    var s = nearestSettlement(16);
    if (!s) { log('No settlement nearby'); return; }
    if (P.inv.wood + P.inv.stone + P.inv.berries === 0) { log('Nothing to store'); return; }
    s.wood += P.inv.wood;
    s.stone += P.inv.stone;
    s.food += P.inv.berries;
    P.inv.wood = 0;
    P.inv.stone = 0;
    P.inv.berries = 0;
    log('Stored goods in ' + s.name);
  }

  // single entry point for keyboard, on-screen buttons and menu
  function doAction(name) {
    if (name === 'menu') { togglePause(); return; }
    if (S.paused) return;
    switch (name) {
      case 'gather': gather(); break;
      case 'talk': talk(); break;
      case 'give': giveBerry(); break;
      case 'eat': eatBerry(); break;
      case 'build': buildHouse(); break;
      case 'stock': stockSettlement(); break;
    }
  }

  // tap or click on the world: talk to a villager, gather a node, or walk to a tile
  function onTap(cx, cy) {
    if (S.paused) return;
    var w = OW.Render.toWorld(cx, cy);
    S.marker = { x: w.x, y: w.y, age: 0 };

    var a = villagerNear(w.x, w.y, 0.8);
    if (a) {
      P.task = { kind: 'talk', ent: a, replan: 1, fails: 0 };
      P.route = null;
      return;
    }
    var tx = Math.floor(w.x), ty = Math.floor(w.y);
    var f = S.world.feature(tx, ty);
    if (f === FEAT.TREE || f === FEAT.BUSH || f === FEAT.STONE) {
      P.task = { kind: 'gather', x: tx, y: ty, timer: 0, fails: 0 };
      P.route = null;
      return;
    }
    if (tx === Math.floor(P.x) && ty === Math.floor(P.y)) { cancelTask(); return; }
    if (!S.world.walkable(tx, ty)) { log('Cannot go there'); return; }
    P.task = { kind: 'walk', x: tx, y: ty, timer: 0, fails: 0 };
    P.route = null;
  }

  /* ---------- persistence ---------- */

  function save() {
    if (!S.world) return;
    var W = S.world;
    var data = {
      v: 1, seed: S.seed, clock: S.clock, nextId: S.nextId,
      player: { x: P.x, y: P.y, hunger: P.hunger, inv: P.inv },
      edits: Array.from(W.edits.entries()),
      depleted: Array.from(W.depleted.entries()),
      spawned: Array.from(W.spawned),
      nextSettlement: W.nextSettlement,
      settlements: Array.from(W.settlements.values()),
      agents: S.agents.map(function (a) { return Agents.serialize(a); })
    };
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(data)); } catch (e) { /* storage full or blocked */ }
  }

  function load() {
    var d = null;
    try { d = JSON.parse(localStorage.getItem(SAVE_KEY)); } catch (e) { d = null; }
    if (!d || d.v !== 1) return false;
    var W = new World(d.seed);
    W.edits = new Map(d.edits);
    W.depleted = new Map(d.depleted);
    W.spawned = new Set(d.spawned);
    W.nextSettlement = d.nextSettlement;
    d.settlements.forEach(function (s) { W.settlements.set(s.id, s); });
    S.world = W;
    S.seed = d.seed;
    S.clock = d.clock;
    S.nextId = d.nextId;
    P.x = d.player.x;
    P.y = d.player.y;
    P.hunger = d.player.hunger;
    P.inv = d.player.inv;
    cancelTask();
    S.agents = d.agents.map(function (s) {
      var a = Agents.makeVillager(s.id, s.name, s.x, s.y, s.sid, s.home.x, s.home.y, Math.random);
      a.traits = s.traits; a.hue = s.hue; a.needs = s.needs; a.pack = s.pack;
      a.affinity = s.affinity; a.simT = s.simT;
      return a;
    });
    return true;
  }

  function randomSeed() {
    return Math.floor(Math.random() * 2147483646) + 1;
  }

  function newGame(seed) {
    S.seed = seed;
    S.world = new World(seed);
    Agents.init(S.world);
    S.clock = DAY * 0.3;
    S.nextId = 1;
    S.agents = [];
    S.wild = [];
    S.loaded = new Set();
    S.floats = [];
    S.logs = [];
    S.marker = null;
    P.inv = { wood: 0, stone: 0, berries: 0 };
    P.hunger = 10;
    P.face = { x: 0, y: 1 };
    P.walkT = 0;
    cancelTask();
    var site = S.world.findSite(0, 0, 80);
    if (site) {
      var s = S.world.addSettlement(site.x, site.y);
      var rnd = U.rng(seed);
      for (var i = 0; i < 3; i++) {
        addVillager(s, s.x + Math.round(Math.cos(i * 2.1) * 2.5), s.y + Math.round(Math.sin(i * 2.1) * 2.5), rnd);
      }
      P.x = s.x + 0.5;
      P.y = s.y + 0.5;
      log('Welcome to ' + s.name);
    } else {
      P.x = 0.5;
      P.y = 0.5;
    }
  }

  /* ---------- input ---------- */

  function togglePause(force) {
    S.paused = typeof force === 'boolean' ? force : !S.paused;
    el('menu').classList.toggle('hidden', !S.paused);
  }

  function onKeyDown(e) {
    var k = e.key.toLowerCase();
    if (k.indexOf('arrow') === 0 || k === ' ') e.preventDefault();
    keys[k] = true;
    if (e.repeat) return;
    var name = KEYMAP[k];
    if (name) {
      if (name === 'menu') e.preventDefault();
      doAction(name);
    }
  }

  function onKeyUp(e) { keys[e.key.toLowerCase()] = false; }

  /* ---------- HUD ---------- */

  function updateHud() {
    el('clock').textContent = 'Day ' + (Math.floor(S.clock / DAY) + 1) + '  ' + S.label;
    el('inv-wood').textContent = P.inv.wood;
    el('inv-stone').textContent = P.inv.stone;
    el('inv-berries').textContent = P.inv.berries;
    el('bar-hunger').style.width = Math.round(P.hunger) + '%';

    var s = nearestSettlement(30);
    if (s) {
      el('settle-name').textContent = s.name;
      el('settle-info').textContent = 'Wood ' + s.wood + '  Stone ' + s.stone + '  Food ' + s.food +
        '  Houses ' + s.houses.length + '  Pop ' + (S.popMap[s.id] || 0);
    } else {
      el('settle-name').textContent = 'No settlement nearby';
      el('settle-info').textContent = '';
    }

    var limit = Input.layout().compact ? 3 : 6;
    var box = el('log');
    box.innerHTML = '';
    var shown = 0;
    for (var i = S.logs.length - 1; i >= 0 && shown < limit; i--) {
      if (S.clock - S.logs[i].t > 8) continue;
      var d = document.createElement('div');
      d.textContent = S.logs[i].text;
      box.insertBefore(d, box.firstChild);
      shown++;
    }
  }

  /* ---------- loop ---------- */

  function step(dt) {
    S.clock += dt;
    S.world.tick(S.clock);
    S.light = daylight(S.clock);
    S.label = phaseLabel(S.light, S.clock);
    G.night = S.light < 0.3;

    updatePlayer(dt);

    S.chunkT -= dt;
    if (S.chunkT <= 0) { S.chunkT = 0.5; updateChunks(); }
    S.popT -= dt;
    if (S.popT <= 0) { S.popT = 2; recountPop(); }
    S.birthT -= dt;
    if (S.birthT <= 0) { S.birthT = 15; settlementTick(); }

    updateAgents(S.agents, dt);
    updateAgents(S.wild, dt);

    S.floats.forEach(function (f) { f.age += dt; });
    S.floats = S.floats.filter(function (f) { return f.age < 1.2; });
    if (S.marker) {
      S.marker.age += dt;
      if (S.marker.age > 0.5) S.marker = null;
    }

    S.saveT -= dt;
    if (S.saveT <= 0) { S.saveT = 20; save(); }
  }

  var last = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (!S.paused) step(dt);
    S.hudT -= dt;
    if (S.hudT <= 0) { S.hudT = 0.2; updateHud(); }
    OW.Render.draw(S, S.paused ? 0 : dt);
    requestAnimationFrame(frame);
  }

  function init() {
    S.player = P;
    Agents.init(null);
    if (!load()) newGame(randomSeed());
    Agents.init(S.world);
    updateChunks();
    recountPop();

    Input.init({ tap: onTap, action: doAction });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', function () { keys = {}; });
    window.addEventListener('pagehide', save);
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { save(); togglePause(true); }
    });
    el('btn-resume').onclick = function () { togglePause(false); };
    el('btn-save').onclick = function () { save(); log('Game saved'); };
    el('btn-new').onclick = function () {
      if (!window.confirm('Start a new world and erase the current save')) return;
      newGame(randomSeed());
      save();
      togglePause(false);
    };

    requestAnimationFrame(function (now) { last = now; frame(now); });
  }

  init();
})();
