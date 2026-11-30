/* ============================================================
   DELCO DASH — prototype v0.1
   One-thumb endless runner. Canvas, zero dependencies.
   ============================================================ */
(function () {
'use strict';

// ---------- constants ----------
var TOWNS = ['Ridley', 'Media', 'Springfield', 'Upper Darby', 'Havertown', 'Swarthmore', 'Chester', 'Aston'];
var LANES_GROUND_Y = 0.82; // fraction of height

// coupon milestones: score threshold -> coupon. Each establishment has exactly 2.
var COUPONS = [
  { score: 500,   place: "WOO-WOO'S",       deal: 'Free coffee, any size',           code: 'WOO-COFFEE-500' },
  { score: 1500,  place: 'PIZZA PALACE',     deal: '$2 off any large pie',            code: 'PIE-OFF-1500' },
  { score: 2500,  place: "WOO-WOO'S",       deal: 'Free chips & drink w/ hoagie',    code: 'WOO-CHIPS-2500' },
  { score: 3500,  place: 'SWISS BARN',       deal: 'Free half-gallon of milk',        code: 'BARN-MILK-3500' },
  { score: 5000,  place: 'PIZZA PALACE',     deal: 'Free garlic knots w/ any pie',    code: 'PIE-KNOTS-5000' },
  { score: 6500,  place: 'THE ALE HAUS',     deal: 'Free appetizer w/ any entrée',    code: 'HAUS-APPS-6500' },
  { score: 8000,  place: 'SWISS BARN',       deal: '10% off your whole order',        code: 'BARN-TEN-8000' },
  { score: 9500,  place: 'THUNDERBIRD BOWL', deal: 'Free game + shoe rental',         code: 'BIRD-GAME-9500' },
  { score: 11000, place: 'THE ALE HAUS',     deal: 'Free dessert, on the haus',       code: 'HAUS-DESSERT-11000' },
  { score: 13000, place: 'THUNDERBIRD BOWL', deal: '2-for-1 cosmic bowling night',    code: 'BIRD-COSMIC-13000' }
];

// perk unlocked when BOTH of a place's coupons are redeemed in real life
var PLACE_PERKS = {
  "WOO-WOO'S":       { emoji: '🧲', name: 'HOAGIE MAGNET',  desc: 'Nearby pickups drift toward you. The hoagies can smell you.' },
  'PIZZA PALACE':    { emoji: '🛡️', name: 'PIZZA SHIELD',   desc: 'One free save per run — a crash smashes the obstacle instead of you.' },
  'SWISS BARN':      { emoji: '🥛', name: 'MOO JUICE',      desc: 'Coffee 2x multiplier lasts twice as long (12s).' },
  'THE ALE HAUS':    { emoji: '🍺', name: 'HAPPY HOUR',     desc: 'Combo window doubled — chain pickups for 5s instead of 2.5s.' },
  'THUNDERBIRD BOWL': { emoji: '🎳', name: 'STRIKE ZONE',   desc: 'Smash points tripled (+75) and golden hoagies spawn twice as often.' }
};

// fake rival-town scores for Town Wars (seeded, persistent-ish)
var RIVAL_BASE = { 'Ridley': 4200, 'Media': 6100, 'Springfield': 3800, 'Upper Darby': 5500, 'Havertown': 2900, 'Swarthmore': 1800, 'Chester': 4700, 'Aston': 2400 };

// ---------- storage ----------
function lsGet(k, d) { try { var v = localStorage.getItem('delco_' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } }
function lsSet(k, v) { try { localStorage.setItem('delco_' + k, JSON.stringify(v)); } catch (e) {} }

// ---------- seeded RNG (Daily Dash uses it, free play uses Math.random) ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = a + 0x6D2B79F5 | 0;
    var t = Math.imul(a ^ a >>> 15, 1 | a);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}
var R = Math.random; // active rng — swapped for seeded one in Daily Dash
function dayKey() {
  var d = new Date();
  return '' + d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate();
}
function daySeed() {
  var d = new Date();
  return d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
}

// ---------- canvas setup ----------
var canvas = document.getElementById('game');
var ctx = canvas.getContext('2d');
var W = 0, H = 0, DPR = 1, GROUND = 0;

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  // fit within viewport, portrait-ish max width for desktop
  var vw = window.innerWidth, vh = window.innerHeight;
  var cw = Math.min(vw, vh * 0.62, 480);
  var ch = vh;
  canvas.style.width = cw + 'px';
  canvas.style.height = ch + 'px';
  canvas.width = Math.floor(cw * DPR);
  canvas.height = Math.floor(ch * DPR);
  W = cw; H = ch;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  GROUND = H * LANES_GROUND_Y;
}
window.addEventListener('resize', resize);
resize();

// ---------- game state ----------
var S = {
  mode: 'menu',           // menu | play | over
  t: 0,
  dist: 0,
  score: 0,
  best: lsGet('best', 0),
  speed: 4.2,
  hoagies: 0,
  town: lsGet('town', null),
  unlocked: lsGet('unlocked', []),   // coupon indexes
  mult: 1, multT: 0,                 // coffee multiplier
  invincible: 0,
  shake: 0,
  newUnlocks: [],
  combo: 0, comboT: 0,               // pickup streak
  daily: false,                      // Daily Dash mode
  redeemed: lsGet('redeemed', []),   // coupon indexes marked as used IRL
  abilities: lsGet('abilities', {}), // place -> true when perk unlocked
  shieldUsed: false                  // pizza shield, once per run
};

var player = {
  x: 0, y: 0, vy: 0, w: 34, h: 46,
  jumps: 0, grounded: true, runFrame: 0
};

var obstacles = [];   // {x, type, w, h, y, hit}
var pickups = [];     // {x, y, type, taken}
var particles = [];   // smash debris
var floats = [];      // floating score popups {x, y, text, t}
var clouds = [];
var buildings = [];   // parallax landmarks
var groundStuff = []; // scrolling ground detail
var spawnT = 0, pickupT = 0;

// ---------- entities ----------
var OBSTACLES = {
  pothole: { w: 46, h: 14, duck: false },
  cone:    { w: 26, h: 34, duck: false },
  seagull: { w: 40, h: 26, duck: false, fly: true },
  septa:   { w: 90, h: 60, duck: false }
};
var PICKUPS = {
  hoagie:     { pts: 50,  r: 13 },
  pretzel:    { pts: 25,  r: 11 },
  pizza:      { pts: 100, r: 14 },
  coffee:     { pts: 15,  r: 11 },
  goldhoagie: { pts: 25,  r: 15 }
};

function addFloat(x, y, text) {
  floats.push({ x: x, y: y, text: text, t: 55 });
}

function resetWorld() {
  obstacles = []; pickups = []; clouds = []; buildings = []; groundStuff = [];
  particles = []; floats = [];
  S.t = 0; S.dist = 0; S.score = 0; S.speed = 3.8; S.hoagies = 0;
  S.mult = 1; S.multT = 0; S.invincible = 0; S.shake = 0; S.newUnlocks = [];
  S.combo = 0; S.comboT = 0;
  S.shieldUsed = false;
  R = S.daily ? mulberry32(daySeed()) : Math.random;
  player.x = W * 0.22; player.y = GROUND; player.vy = 0; player.jumps = 0; player.grounded = true; player.onBus = null;
  spawnT = 40; pickupT = 20;
  // seed clouds
  for (var i = 0; i < 5; i++) clouds.push({ x: Math.random() * W, y: 30 + Math.random() * H * 0.25, s: 0.6 + Math.random() * 0.8, v: 0.2 + Math.random() * 0.3 });
  // seed building strip (parallax skyline)
  seedBuildings();
}

var SKYLINE = ['WAWA-SIGN', 'WATERTOWER', 'ROWHOME', 'CHURCH', 'BOWLING', 'PIZZASHOP', 'MALL', 'ROWHOME', 'SWISSBARN'];
var bScroll = 0;
function seedBuildings() {
  buildings = [];
  var x = 0;
  var i = 0;
  while (x < W + 200) {
    var type = SKYLINE[i % SKYLINE.length];
    var bw = type === 'WAWA-SIGN' ? 90 : type === 'MALL' ? 140 : type === 'ROWHOME' ? 110 : 70 + (i * 37) % 50;
    buildings.push({ x: x, type: type, w: bw });
    x += bw + 24 + (i * 53) % 40;
    i++;
  }
}

// ---------- input ----------
function jump() {
  if (S.mode !== 'play') return;
  if (player.jumps < 2) {
    player.vy = player.jumps === 0 ? -11.5 : -10;
    player.jumps++;
    player.grounded = false;
    player.onBus = null;
    if (player.jumps === 2) sfx(440, 0.08, 'square', 0.05); // double jump: synth blip
    else if (!playRec('yo')) sfx(320, 0.08, 'square', 0.05); // first jump: "yo!" or fallback
  }
}

// welcome greeting — browsers block audio before the first gesture, so fire it once on first interaction
var welcomePlayed = false;
function tryWelcome() {
  if (welcomePlayed || S.mode !== 'menu') return;
  welcomePlayed = true;
  playRec('welcome');
}
window.addEventListener('pointerdown', tryWelcome, { once: false });
window.addEventListener('keydown', tryWelcome, { once: false });

canvas.addEventListener('pointerdown', function (e) { e.preventDefault(); jump(); });
window.addEventListener('keydown', function (e) {
  if (e.code === 'Space' || e.code === 'ArrowUp') { e.preventDefault(); jump(); }
  if (e.code === 'Enter' && S.mode === 'menu') startGame();
  if (e.code === 'Enter' && S.mode === 'over') startGame();
});

// ---------- audio (tiny synth) ----------
var AC = null;
function sfx(freq, dur, type, vol) {
  try {
    if (!AC) AC = new (window.AudioContext || window.webkitAudioContext)();
    if (AC.state === 'suspended') AC.resume();
    var o = AC.createOscillator(), g = AC.createGain();
    o.type = type || 'square'; o.frequency.value = freq;
    g.gain.setValueAtTime(vol || 0.06, AC.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, AC.currentTime + dur);
    o.connect(g); g.connect(AC.destination);
    o.start(); o.stop(AC.currentTime + dur);
  } catch (e) {}
}
function pickupSnd(type) {
  if (type === 'coffee') { sfx(520, .07, 'square', .05); setTimeout(function(){ sfx(780, .09, 'square', .05); }, 60); }
  else if (type === 'pizza') { sfx(440, .06, 'square', .05); setTimeout(function(){ sfx(660, .06, 'square', .05); }, 50); setTimeout(function(){ sfx(880, .1, 'square', .05); }, 100); }
  else sfx(600, .06, 'square', .04);
}
// ---------- recorded sounds (drop files in assets/, synth is the fallback) ----------
var REC_NAMES = ['welcome','yo','wit','jawn','wawarun','death1','death2','death3','penndot','gull','septa-taunt','gobirds','delco-crowd','munch','crunch','slurp','ching','shield','smash','whoosh','scan','septa','pins','seagulls','street'];
var RECS = {}; // name -> url string once probed, null if missing
(function probeRecs() {
  REC_NAMES.forEach(function (name) {
    var exts = ['webm', 'm4a'], i = 0;
    (function tryNext() {
      if (i >= exts.length) { RECS[name] = null; return; }
      var a = new Audio();
      a.preload = 'auto';
      a.addEventListener('loadeddata', function () { RECS[name] = 'assets/' + name + '.' + exts[i]; }, { once: true });
      a.addEventListener('error', function () { i++; tryNext(); }, { once: true });
      a.src = 'assets/' + name + '.' + exts[i];
    })();
  });
})();

function playRec(name, volume) {
  var src = RECS[name];
  if (!src) return false;
  try {
    var a = new Audio(src);
    if (volume !== undefined) a.volume = Math.max(0, Math.min(1, volume));
    var p = a.play();
    if (p && p.catch) p.catch(function () {});
    return true;
  } catch (e) { return false; }
}

// street ambience — loops quietly under gameplay
var streetAudio = null;
function startStreet() {
  if (!RECS['street'] || streetAudio) return;
  try {
    streetAudio = new Audio(RECS['street']);
    streetAudio.loop = true;
    streetAudio.volume = 0.22;
    var p = streetAudio.play();
    if (p && p.catch) p.catch(function () { streetAudio = null; });
  } catch (e) { streetAudio = null; }
}
function stopStreet() {
  if (streetAudio) { try { streetAudio.pause(); } catch (e) {} streetAudio = null; }
}

function crashSnd() { sfx(140, .3, 'sawtooth', .12); sfx(90, .4, 'triangle', .1); }
function fanfare() {
  var notes = [523, 659, 784, 1047];
  notes.forEach(function (n, i) { setTimeout(function () { sfx(n, .15, 'square', .06); }, i * 110); });
}

// ---------- spawning ----------
function spawnObstacle() {
  var keys = Object.keys(OBSTACLES);
  // weight: potholes/cones common, seagull mid, septa rare but big
  var r = R();
  var type;
  if (r < 0.32) type = 'pothole';
  else if (r < 0.62) type = 'cone';
  else if (r < 0.86) type = 'seagull';
  else type = 'septa';
  var def = OBSTACLES[type];
  obstacles.push({
    x: W + 60,
    type: type,
    w: def.w, h: def.h,
    y: def.fly ? GROUND - 30 - R() * 20 : GROUND,
    bob: R() * Math.PI * 2,
    hit: false,
    passed: false
  });
  // ambience: bus air brakes / gull cries as they approach
  if (type === 'septa') playRec('septa', 0.7);
  else if (type === 'seagull' && Math.random() < 0.5) playRec('seagulls', 0.5);
}

function spawnPickups() {
  // arcs of pickups — rare golden hoagie single spawn (Strike Zone doubles the odds)
  if (R() < (S.abilities['THUNDERBIRD BOWL'] ? 0.12 : 0.06)) {
    pickups.push({ x: W + 60, y: GROUND - 40 - R() * 60, type: 'goldhoagie', taken: false, spin: 0 });
    return;
  }
  var keys = ['hoagie', 'pretzel', 'pretzel', 'hoagie', 'coffee', 'pizza'];
  var type = keys[(R() * keys.length) | 0];
  var arcH = 30 + R() * 90;
  var n = 3 + ((R() * 3) | 0);
  for (var i = 0; i < n; i++) {
    pickups.push({
      x: W + 60 + i * 34,
      y: GROUND - 24 - Math.sin((i / (n - 1)) * Math.PI) * arcH,
      type: type, taken: false, spin: R() * 6
    });
  }
}

// ---------- update ----------
function update() {
  if (S.mode !== 'play') return;
  S.t++;
  // ramp speed slowly, cap
  S.speed = Math.min(3.8 + S.t / 1200, 8.2);
  var spd = S.speed * (S.multT > 0 ? 1.15 : 1);

  S.dist += spd * 0.1;
  S.score += spd * 0.06 * S.mult;

  if (S.multT > 0) { S.multT--; if (S.multT === 0) S.mult = 1; }
  if (S.invincible > 0) S.invincible--;
  if (S.comboT > 0) { S.comboT--; if (S.comboT === 0) S.combo = 0; }
  if (S.shake > 0) S.shake *= 0.85;

  // floating texts + particles
  for (var fi = floats.length - 1; fi >= 0; fi--) {
    var fl = floats[fi];
    fl.y -= 0.7; fl.x -= spd * 0.5; fl.t--;
    if (fl.t <= 0) floats.splice(fi, 1);
  }
  for (var pi = particles.length - 1; pi >= 0; pi--) {
    var pt = particles[pi];
    pt.x += pt.vx - spd * 0.5; pt.y += pt.vy; pt.vy += 0.3; pt.t--;
    if (pt.t <= 0 || pt.y > H) particles.splice(pi, 1);
  }

  // player physics
  player.vy += 0.55;
  player.y += player.vy;
  if (player.y >= GROUND) {
    if (!player.grounded) { player.grounded = true; player.jumps = 0; }
    player.y = GROUND; player.vy = 0;
  } else player.grounded = false;
  player.runFrame += spd * 0.05;

  // riding a SEPTA bus roof — snap to roof while overlapping, fall off the back otherwise
  if (player.onBus) {
    var rb = player.onBus;
    var onRoof = player.x + player.w * 0.25 > rb.x && player.x - player.w * 0.25 < rb.x + rb.w;
    if (onRoof && player.vy >= 0) {
      player.y = GROUND - rb.h;
      player.vy = 0;
      player.grounded = true;
      player.jumps = 0;
    } else {
      player.onBus = null;
    }
  }

  // spawn logic — gap scales with speed
  spawnT -= spd;
  if (spawnT <= 0) {
    spawnObstacle();
    spawnT = 150 + R() * 170 - S.speed * 6;
    if (R() < 0.55) spawnPickups();
  }

  // move obstacles
  for (var i = obstacles.length - 1; i >= 0; i--) {
    var o = obstacles[i];
    o.x -= spd;
    if (o.type === 'seagull') { o.bob += 0.12; o.y += Math.sin(o.bob) * 0.8; }
    if (o.x + o.w < -20) { obstacles.splice(i, 1); continue; }
    // collision + near-miss + smash
    if (!o.hit) {
      var px = player.x, py = player.y - player.h, pw = player.w * 0.7, ph = player.h;
      var ox = o.x, oy = o.type === 'seagull' ? o.y : GROUND - o.h, ow = o.w, oh = o.h;
      // SEPTA: land on the roof and ride it instead of crashing
      if (o.type === 'septa' && S.invincible <= 0) {
        var roofY = oy;
        var overlapX = px - pw / 2 < ox + ow && px + pw / 2 > ox;
        if (overlapX && player.vy >= 0 && player.y <= roofY + 12 && player.y >= roofY - 34) {
          player.y = roofY;
          player.vy = 0;
          player.grounded = true;
          player.jumps = 0;
          player.onBus = o;
          continue;
        }
        if (player.onBus === o) continue; // riding this bus — no crash
      }
      var overlap = px - pw / 2 < ox + ow && px + pw / 2 > ox && py < oy + oh && py + ph > oy;
      if (overlap) {
        if (S.invincible > 0) {
          smashObstacle(o, i);
          continue;
        }
        // Pizza Shield perk — one free save per run
        if (S.abilities['PIZZA PALACE'] && !S.shieldUsed) {
          S.shieldUsed = true;
          smashObstacle(o, i);
          S.invincible = 70; // brief grace period
          toast('🛡️ PIZZA SHIELD SAVED YOU!');
          playRec('shield');
          continue;
        }
        crash(o.type);
        return;
      }
      // near-miss / dodge bonus: obstacle cleared past the player
      if (!o.passed && o.x + o.w < player.x - player.w * 0.35) {
        o.passed = true;
        S.score += 10 * S.mult;
        addFloat(player.x + 14, player.y - player.h - 8, '+10');
        playRec('whoosh');
      }
    }
  }

  // move pickups
  for (var j = pickups.length - 1; j >= 0; j--) {
    var p = pickups[j];
    p.x -= spd; p.spin += 0.1;
    if (p.x < -30) { pickups.splice(j, 1); continue; }
    if (!p.taken) {
      // Hoagie Magnet perk — pickups drift toward the player
      if (S.abilities["WOO-WOO'S"]) {
        var mdx = player.x - p.x, mdy = (player.y - player.h / 2) - p.y;
        var md = Math.sqrt(mdx * mdx + mdy * mdy);
        if (md < 110 && md > 1) {
          p.x += (mdx / md) * spd * 1.1;
          p.y += (mdy / md) * spd * 1.1;
        }
      }
      var dx = p.x - player.x, dy = p.y - (player.y - player.h / 2);
      if (dx * dx + dy * dy < 32 * 32) {
        p.taken = true;
        pickups.splice(j, 1);
        var def = PICKUPS[p.type];
        // combo streak — chain pickups within ~2.5s to multiply their value
        S.combo++;
        S.comboT = S.abilities['THE ALE HAUS'] ? 300 : 150; // Happy Hour doubles the combo window
        var comboMult = Math.min(S.combo, 5);
        var pts = def.pts * S.mult * comboMult;
        S.score += pts;
        addFloat(p.x, p.y - 18, '+' + pts + (S.combo > 1 ? ' x' + S.combo : ''));
        if (p.type === 'hoagie' || p.type === 'goldhoagie') S.hoagies++;
        if (p.type === 'coffee') { S.mult = 2; S.multT = S.abilities['SWISS BARN'] ? 60 * 12 : 60 * 6; } // Moo Juice doubles duration
        if (p.type === 'goldhoagie') {
          S.invincible = 60 * 6;
          toast('🌯 GOLDEN HOAGIE — SMASH EVERYTHING!');
          if (!playRec('wit')) fanfare();
        } else {
          var recName = p.type === 'hoagie' ? 'munch' : p.type === 'pretzel' ? 'crunch' : p.type === 'coffee' ? 'slurp' : null;
          if (!recName || !playRec(recName)) pickupSnd(p.type);
        }
        if (S.combo === 5 || S.combo === 10) playRec('jawn');
        checkCoupons();
      }
    }
  }

  // clouds + parallax
  bScroll += spd * 0.25;
  clouds.forEach(function (c) { c.x -= c.v; if (c.x < -80) { c.x = W + 80; c.y = 30 + Math.random() * H * 0.25; } });
  // shift buildings, recycle
  buildings.forEach(function (b) { b.x -= spd * 0.25; });
  if (buildings.length && buildings[0].x + buildings[0].w < -20) {
    var b0 = buildings.shift();
    var last = buildings[buildings.length - 1];
    b0.x = last.x + last.w + 24 + Math.random() * 50;
    b0.type = SKYLINE[(Math.random() * SKYLINE.length) | 0];
    buildings.push(b0);
  }

  checkCoupons();
}

function checkCoupons() {
  var sc = Math.floor(S.score);
  COUPONS.forEach(function (c, idx) {
    if (sc >= c.score && S.unlocked.indexOf(idx) === -1 && S.newUnlocks.indexOf(idx) === -1) {
      S.newUnlocks.push(idx);
      S.unlocked.push(idx);
      lsSet('unlocked', S.unlocked);
      if (!playRec('ching')) fanfare();
      toast('🎟️ COUPON UNLOCKED: ' + c.deal + ' @ ' + c.place);
    }
  });
}

function smashObstacle(o, idx) {
  obstacles.splice(idx, 1);
  var smashPts = S.abilities['THUNDERBIRD BOWL'] ? 75 : 25; // Strike Zone triples smash value
  S.score += smashPts * S.mult;
  var cy = o.type === 'seagull' ? o.y : GROUND - o.h / 2;
  for (var k = 0; k < 12; k++) {
    particles.push({
      x: o.x + o.w / 2, y: cy,
      vx: (Math.random() - 0.3) * 6, vy: -Math.random() * 5.5,
      t: 26 + Math.random() * 12,
      color: Math.random() < 0.5 ? '#f5c93a' : '#fff'
    });
  }
  addFloat(o.x + o.w / 2, cy - 24, 'SMASH +' + smashPts);
  S.shake = Math.max(S.shake, 5);
  if (!playRec('smash')) sfx(180, .12, 'sawtooth', .09);
}

function crash(obType) {
  // type-specific death line if recorded, generic crash synth otherwise
  var deathRec = obType === 'pothole' ? 'penndot'
    : obType === 'seagull' ? 'gull'
    : obType === 'septa' ? 'septa-taunt'
    : null;
  if (!deathRec || !playRec(deathRec)) {
    var generic = ['death1', 'death2', 'death3'][(Math.random() * 3) | 0];
    if (!playRec(generic)) crashSnd();
  } else {
    crashSnd();
  }
  S.shake = 12;
  S.mode = 'over';
  stopStreet();
  var sc = Math.floor(S.score);
  var isBest = sc > S.best;
  if (isBest) { S.best = sc; lsSet('best', sc); }
  // contribute to town score
  var townScores = lsGet('townScores', {});
  if (S.town) {
    townScores[S.town] = (townScores[S.town] || 0) + sc;
    lsSet('townScores', townScores);
  }
  setTimeout(showGameOver, 650);
}

// ---------- drawing ----------
function draw() {
  ctx.save();
  if (S.shake > 0.5) ctx.translate((Math.random() - .5) * S.shake, (Math.random() - .5) * S.shake);

  // sky — Delco dusk
  var g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#2a1e3f');
  g.addColorStop(0.45, '#7a3355');
  g.addColorStop(0.72, '#e86a4a');
  g.addColorStop(1, '#f5a65b');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // sun
  ctx.fillStyle = '#ffd98a';
  ctx.beginPath(); ctx.arc(W * 0.78, H * 0.42, 34, 0, 7); ctx.fill();
  ctx.fillStyle = 'rgba(255,217,138,.25)';
  ctx.beginPath(); ctx.arc(W * 0.78, H * 0.42, 52, 0, 7); ctx.fill();

  // clouds
  ctx.fillStyle = 'rgba(255,235,220,.55)';
  clouds.forEach(function (c) {
    ctx.beginPath();
    ctx.ellipse(c.x, c.y, 26 * c.s, 11 * c.s, 0, 0, 7);
    ctx.ellipse(c.x + 18 * c.s, c.y + 3, 18 * c.s, 9 * c.s, 0, 0, 7);
    ctx.fill();
  });

  drawSkyline();

  // road
  ctx.fillStyle = '#3a3a42';
  ctx.fillRect(0, GROUND + 4, W, H - GROUND);
  // sidewalk strip
  ctx.fillStyle = '#8a8a92';
  ctx.fillRect(0, GROUND - 2, W, 8);
  // dashes
  ctx.fillStyle = '#f5c93a';
  var dashOff = (S.t * (S.mode === 'play' ? S.speed : 2)) % 60;
  for (var dx = -60; dx < W + 60; dx += 60) {
    ctx.fillRect(dx - dashOff, GROUND + 34, 26, 5);
  }

  drawPickups();
  drawObstacles();
  drawParticles();
  if (S.mode === 'play' || S.mode === 'menu') drawPlayer();
  drawFloats();

  // HUD
  if (S.mode === 'play') drawHUD();

  ctx.restore();
}

function drawSkyline() {
  buildings.forEach(function (b) {
    var baseY = GROUND - 2;
    ctx.save();
    ctx.translate(b.x, 0);
    ctx.fillStyle = '#1f1428';
    if (b.type === 'WAWA-SIGN') {
      // generic goose-sign store
      ctx.fillRect(0, baseY - 54, b.w, 54);
      ctx.fillStyle = '#c92a2a';
      ctx.fillRect(6, baseY - 48, b.w - 12, 18);
      ctx.fillStyle = '#ffd98a';
      ctx.font = '800 11px Inter';
      ctx.textAlign = 'center';
      ctx.fillText("WOO-WOO'S", b.w / 2, baseY - 35);
      ctx.fillStyle = '#ffd98a';
      ctx.fillRect(10, baseY - 24, 16, 24);
      ctx.fillRect(34, baseY - 24, 40, 14);
    } else if (b.type === 'WATERTOWER') {
      ctx.strokeStyle = '#1f1428'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(20, baseY); ctx.lineTo(28, baseY - 60); ctx.moveTo(48, baseY); ctx.lineTo(40, baseY - 60); ctx.stroke();
      ctx.fillStyle = '#2c1f38';
      ctx.beginPath(); ctx.ellipse(34, baseY - 66, 24, 16, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#39b54a';
      ctx.font = '800 8px Inter'; ctx.textAlign = 'center';
      ctx.fillText('DELCO', 34, baseY - 63);
    } else if (b.type === 'ROWHOME') {
      for (var i = 0; i < 3; i++) {
        ctx.fillStyle = i % 2 ? '#241830' : '#1f1428';
        ctx.fillRect(i * 36, baseY - 44, 34, 44);
        ctx.fillStyle = '#ffd98a';
        if (Math.random() < 0.001) {} // keep static-ish
        ctx.fillRect(i * 36 + 6, baseY - 36, 8, 10);
        ctx.fillRect(i * 36 + 20, baseY - 36, 8, 10);
      }
    } else if (b.type === 'CHURCH') {
      ctx.fillRect(8, baseY - 40, 44, 40);
      ctx.beginPath(); ctx.moveTo(20, baseY - 40); ctx.lineTo(30, baseY - 72); ctx.lineTo(40, baseY - 40); ctx.fill();
      ctx.fillStyle = '#f5c93a';
      ctx.fillRect(28, baseY - 70, 4, 12); ctx.fillRect(24, baseY - 66, 12, 4);
    } else if (b.type === 'BOWLING') {
      ctx.fillRect(0, baseY - 36, b.w, 36);
      ctx.fillStyle = '#8f4ad0';
      ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
      ctx.fillText('THUNDERBIRD', b.w / 2, baseY - 20);
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.arc(b.w / 2, baseY - 44, 7, 0, 7); ctx.fill();
    } else if (b.type === 'PIZZASHOP') {
      ctx.fillRect(0, baseY - 38, b.w, 38);
      ctx.fillStyle = '#e86a4a';
      ctx.font = '800 10px Inter'; ctx.textAlign = 'center';
      ctx.fillText('PIZZA', b.w / 2, baseY - 22);
      // striped awning
      for (var a = 0; a < 5; a++) {
        ctx.fillStyle = a % 2 ? '#fff' : '#c92a2a';
        ctx.fillRect(4 + a * ((b.w - 8) / 5), baseY - 16, (b.w - 8) / 5, 5);
      }
    } else if (b.type === 'SWISSBARN') {
      ctx.fillStyle = '#2c1f38';
      ctx.beginPath();
      ctx.moveTo(0, baseY); ctx.lineTo(0, baseY - 30); ctx.lineTo(b.w / 2, baseY - 52); ctx.lineTo(b.w, baseY - 30); ctx.lineTo(b.w, baseY);
      ctx.fill();
      ctx.fillStyle = '#39b54a';
      ctx.font = '800 8px Inter'; ctx.textAlign = 'center';
      ctx.fillText('SWISS BARN', b.w / 2, baseY - 28);
    } else { // MALL
      ctx.fillRect(0, baseY - 30, b.w, 30);
      ctx.fillStyle = '#54705c';
      ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
      ctx.fillText('THE MALL', b.w / 2, baseY - 12);
    }
    ctx.restore();
  });
}

function drawPlayer() {
  var x = player.x, y = player.y;
  var jumpPose = !player.grounded;
  ctx.save();
  ctx.translate(x, y);

  // shadow
  ctx.fillStyle = 'rgba(0,0,0,.3)';
  ctx.beginPath(); ctx.ellipse(0, 2, 16, 4, 0, 0, 7); ctx.fill();

  var legSwing = jumpPose ? 0.5 : Math.sin(player.runFrame) * 0.9;
  var flash = (S.multT > 0 || S.invincible > 0) && (S.t % 10 < 5);

  // golden aura during hoagie mode
  if (S.invincible > 0) {
    ctx.strokeStyle = 'rgba(245,201,58,' + (0.5 + Math.sin(S.t * 0.3) * 0.3) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(0, -26, 30 + Math.sin(S.t * 0.2) * 3, 0, 7); ctx.stroke();
  }

  // Delco Legend — gold skin when every place's perks are unlocked
  var legend = isLegend();

  // legs
  ctx.strokeStyle = legend ? '#a87f14' : '#2b3a8f';
  ctx.lineWidth = 6; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(-6 + legSwing * 8, -2); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, -20); ctx.lineTo(6 - legSwing * 8, -2); ctx.stroke();

  // body — midnight green jersey (go birds), gold for legends
  ctx.fillStyle = flash || legend ? '#f5c93a' : '#004c54';
  ctx.fillRect(-10, -40, 20, 22);
  ctx.fillStyle = legend ? '#a87f14' : '#fff';
  ctx.font = '800 10px Inter'; ctx.textAlign = 'center';
  ctx.fillText('9', 0, -25);

  // arms
  ctx.strokeStyle = flash ? '#f5c93a' : '#004c54';
  ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(-9, -36); ctx.lineTo(-14 + legSwing * 6, -24); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(9, -36); ctx.lineTo(14 - legSwing * 6, -24); ctx.stroke();

  // head
  ctx.fillStyle = '#e8b88a';
  ctx.beginPath(); ctx.arc(0, -48, 9, 0, 7); ctx.fill();
  // backwards cap
  ctx.fillStyle = '#004c54';
  ctx.beginPath(); ctx.arc(0, -50, 9, Math.PI, 0); ctx.fill();
  ctx.fillRect(-14, -53, 10, 3);

  ctx.restore();
}

function drawObstacles() {
  obstacles.forEach(function (o) {
    var gy = o.type === 'seagull' ? o.y : GROUND;
    ctx.save();
    ctx.translate(o.x, 0);
    if (o.type === 'pothole') {
      ctx.fillStyle = '#17171d';
      ctx.beginPath(); ctx.ellipse(o.w / 2, GROUND + 8, o.w / 2, 7, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#0c0c10';
      ctx.beginPath(); ctx.ellipse(o.w / 2, GROUND + 8, o.w / 2 - 8, 4, 0, 0, 7); ctx.fill();
    } else if (o.type === 'cone') {
      ctx.fillStyle = '#ff7a1a';
      ctx.beginPath(); ctx.moveTo(o.w / 2, gy - o.h); ctx.lineTo(0, gy); ctx.lineTo(o.w, gy); ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.fillRect(o.w * 0.22, gy - o.h * 0.45, o.w * 0.56, 5);
      ctx.fillStyle = '#cc5500';
      ctx.fillRect(-4, gy - 3, o.w + 8, 3);
    } else if (o.type === 'seagull') {
      var flap = Math.sin(o.bob * 2) * 8;
      ctx.strokeStyle = '#e8e8ee';
      ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(o.w / 2, gy); ctx.lineTo(4, gy - 8 - flap); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(o.w / 2, gy); ctx.lineTo(o.w - 4, gy - 8 + flap); ctx.stroke();
      ctx.fillStyle = '#f2f2f5';
      ctx.beginPath(); ctx.ellipse(o.w / 2, gy, 11, 7, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#f5c93a';
      ctx.beginPath(); ctx.moveTo(o.w / 2 - 11, gy); ctx.lineTo(o.w / 2 - 18, gy + 2); ctx.lineTo(o.w / 2 - 11, gy + 4); ctx.fill();
    } else { // septa bus
      var by = GROUND - o.h;
      ctx.fillStyle = '#1f6fb5';
      ctx.fillRect(0, by, o.w, o.h);
      ctx.fillStyle = '#fff';
      ctx.font = '800 10px Inter'; ctx.textAlign = 'center';
      ctx.fillText('SEPTA', o.w / 2, by + 16);
      ctx.fillStyle = '#bfe3ff';
      for (var i = 0; i < 4; i++) ctx.fillRect(8 + i * 20, by + 22, 14, 12);
      ctx.fillStyle = '#111';
      ctx.beginPath(); ctx.arc(18, GROUND, 8, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(o.w - 18, GROUND, 8, 0, 7); ctx.fill();
    }
    ctx.restore();
  });
}

function drawPickups() {
  pickups.forEach(function (p) {
    ctx.save();
    ctx.translate(p.x, p.y);
    var bob = Math.sin(p.spin) * 2;
    ctx.translate(0, bob);
    if (p.type === 'hoagie' || p.type === 'goldhoagie') {
      if (p.type === 'goldhoagie') {
        ctx.shadowColor = '#f5c93a'; ctx.shadowBlur = 18;
        ctx.rotate(Math.sin(p.spin * 0.5) * 0.3);
      } else {
        ctx.rotate(Math.sin(p.spin * 0.5) * 0.15);
      }
      ctx.fillStyle = p.type === 'goldhoagie' ? '#f5c93a' : '#d9a45b';
      ctx.beginPath(); ctx.ellipse(0, 0, 15, 6, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#c92a2a'; ctx.fillRect(-9, -4, 5, 2);
      ctx.fillStyle = '#39b54a'; ctx.fillRect(1, -4, 6, 2);
      ctx.shadowBlur = 0;
    } else if (p.type === 'pretzel') {
      ctx.strokeStyle = '#a86a2c'; ctx.lineWidth = 4; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(-4, 0, 5, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.arc(4, 0, 5, 0, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(-7, 4); ctx.lineTo(7, 4); ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillRect(-5, -6, 1.5, 1.5); ctx.fillRect(3, -7, 1.5, 1.5); ctx.fillRect(0, -3, 1.5, 1.5);
    } else if (p.type === 'pizza') {
      ctx.fillStyle = '#f5c93a';
      ctx.beginPath(); ctx.moveTo(0, 10); ctx.lineTo(-10, -8); ctx.lineTo(10, -8); ctx.fill();
      ctx.strokeStyle = '#c98a3a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(-10, -8); ctx.lineTo(10, -8); ctx.stroke();
      ctx.fillStyle = '#c92a2a';
      ctx.beginPath(); ctx.arc(-3, -3, 2.5, 0, 7); ctx.fill();
      ctx.beginPath(); ctx.arc(3, 1, 2.5, 0, 7); ctx.fill();
    } else { // coffee — glows
      ctx.shadowColor = '#f5c93a'; ctx.shadowBlur = 12;
      ctx.fillStyle = '#c92a2a';
      ctx.fillRect(-6, -8, 12, 15);
      ctx.fillStyle = '#fff';
      ctx.fillRect(-6, -8, 12, 4);
      ctx.fillStyle = '#7a4d00';
      ctx.font = '800 8px Inter'; ctx.textAlign = 'center';
      ctx.fillText('W', 0, 5);
    }
    ctx.restore();
  });
}

function drawHUD() {
  var sc = Math.floor(S.score);
  ctx.fillStyle = 'rgba(10,16,11,.55)';
  roundRect(10, 12, 150, 52, 10); ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = '800 24px Bungee, Inter';
  ctx.textAlign = 'left';
  ctx.fillText(sc.toLocaleString(), 20, 42);
  ctx.fillStyle = '#9db8a1';
  ctx.font = '700 10px Inter';
  ctx.fillText(Math.floor(S.dist) + ' FT · ' + S.hoagies + ' 🌯', 20, 57);

  // multiplier badge
  if (S.multT > 0) {
    ctx.fillStyle = '#f5c93a';
    roundRect(W - 76, 12, 66, 26, 8); ctx.fill();
    ctx.fillStyle = '#1c1410';
    ctx.font = '800 13px Bungee, Inter'; ctx.textAlign = 'center';
    ctx.fillText('2X ☕', W - 43, 30);
  }

  // combo badge
  if (S.combo > 1) {
    ctx.fillStyle = '#39b54a';
    roundRect(W - 76, S.multT > 0 ? 44 : 12, 66, 26, 8); ctx.fill();
    ctx.fillStyle = '#06210c';
    ctx.font = '800 12px Bungee, Inter'; ctx.textAlign = 'center';
    ctx.fillText('x' + Math.min(S.combo, 5) + ' 🔥', W - 43, (S.multT > 0 ? 44 : 12) + 18);
  }

  // hoagie mode timer bar
  if (S.invincible > 0) {
    ctx.fillStyle = 'rgba(245,201,58,.9)';
    roundRect(10, 70, 150 * (S.invincible / 360), 8, 4); ctx.fill();
    ctx.font = '800 9px Inter'; ctx.textAlign = 'left'; ctx.fillStyle = '#f5c93a';
    ctx.fillText('HOAGIE MODE', 12, 67);
  }

  // daily badge
  if (S.daily) {
    ctx.fillStyle = '#8f4ad0';
    roundRect(10, S.invincible > 0 ? 86 : 70, 60, 18, 6); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 9px Inter'; ctx.textAlign = 'center';
    ctx.fillText('📅 DAILY', 40, (S.invincible > 0 ? 86 : 70) + 13);
  }

  // next coupon progress
  var next = null;
  for (var i = 0; i < COUPONS.length; i++) {
    if (S.unlocked.indexOf(i) === -1) { next = COUPONS[i]; break; }
  }
  if (next) {
    var pct = Math.min(sc / next.score, 1);
    ctx.fillStyle = 'rgba(10,16,11,.55)';
    roundRect(10, H - 26, W - 20, 12, 6); ctx.fill();
    ctx.fillStyle = '#39b54a';
    roundRect(11, H - 25, (W - 22) * pct, 10, 5); ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '700 9px Inter'; ctx.textAlign = 'center';
    ctx.fillText('NEXT: ' + next.deal + ' @ ' + next.place + ' (' + next.score.toLocaleString() + ')', W / 2, H - 31);
  }
}

function drawParticles() {
  particles.forEach(function (pt) {
    ctx.fillStyle = pt.color;
    ctx.globalAlpha = Math.min(1, pt.t / 20);
    ctx.fillRect(pt.x - 2, pt.y - 2, 4, 4);
  });
  ctx.globalAlpha = 1;
}

function drawFloats() {
  ctx.font = '800 13px Bungee, Inter';
  ctx.textAlign = 'center';
  floats.forEach(function (f) {
    ctx.globalAlpha = Math.min(1, f.t / 30);
    ctx.fillStyle = '#f5c93a';
    ctx.strokeStyle = 'rgba(0,0,0,.6)';
    ctx.lineWidth = 3;
    ctx.strokeText(f.text, f.x, f.y);
    ctx.fillText(f.text, f.x, f.y);
  });
  ctx.globalAlpha = 1;
}

function roundRect(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// ---------- loop ----------
var lastTs = 0;
function loop(ts) {
  update();
  draw();
}
// continuous raf driver
function rafDriver() {
  loop();
  requestAnimationFrame(rafDriver);
}

// ---------- UI wiring ----------
var $ = function (id) { return document.getElementById(id); };

function toast(msg) {
  var t = $('toast');
  t.textContent = msg;
  t.style.opacity = '1';
  clearTimeout(t._h);
  t._h = setTimeout(function () { t.style.opacity = '0'; }, 2600);
}

// town picker
var townGrid = $('townGrid');
TOWNS.forEach(function (t) {
  var b = document.createElement('button');
  b.className = 'town-btn' + (S.town === t ? ' sel' : '');
  b.textContent = t;
  b.onclick = function () {
    S.town = t; lsSet('town', t);
    townGrid.querySelectorAll('.town-btn').forEach(function (x) { x.classList.remove('sel'); });
    b.classList.add('sel');
    sfx(600, .06, 'square', .04);
  };
  townGrid.appendChild(b);
});

function startGame(daily) {
  if (!S.town) { S.town = 'Ridley'; lsSet('town', 'Ridley'); }
  S.daily = !!daily;
  $('startScreen').classList.add('hidden');
  $('overScreen').classList.add('hidden');
  $('couponScreen').classList.add('hidden');
  $('lbScreen').classList.add('hidden');
  resetWorld();
  S.mode = 'play';
  startStreet();
  if (!playRec('wawarun')) {
    sfx(440, .08, 'square', .05);
    setTimeout(function(){ sfx(660, .1, 'square', .05); }, 90);
  }
}

$('playBtn').onclick = function () { startGame(false); };
$('againBtn').onclick = function () { startGame(S.daily); };
$('dailyBtn').onclick = function () { startGame(true); };

function showGameOver() {
  var sc = Math.floor(S.score);
  $('finalScore').textContent = sc.toLocaleString();
  var newBest = sc >= S.best && sc > 0;
  if (newBest) playRec('gobirds');
  var bestLine = 'best: ' + S.best.toLocaleString() + (newBest ? ' — NEW BEST 🔥' : '');
  if (S.daily) {
    var dk = 'dailyBest_' + dayKey();
    var db = lsGet(dk, 0);
    if (sc > db) { lsSet(dk, sc); db = sc; }
    bestLine += ' · 📅 daily best: ' + db.toLocaleString();
  }
  $('bestLine').textContent = bestLine;
  $('overTown').textContent = 'IN ' + (S.town || 'DELCO').toUpperCase();
  $('stHoagies').textContent = S.hoagies;
  $('stDist').textContent = Math.floor(S.dist).toLocaleString() + ' ft';

  // town rank
  var board = buildLeaderboard();
  var rank = board.findIndex(function (r) { return r.you; }) + 1;
  $('stRank').textContent = rank > 0 ? '#' + rank + ' of ' + board.length : '—';

  // unlock notice
  var un = $('unlockNotice');
  un.innerHTML = '';
  if (S.newUnlocks.length) {
    S.newUnlocks.forEach(function (idx) {
      var c = COUPONS[idx];
      var d = document.createElement('div');
      d.className = 'coupon';
      d.innerHTML = '<div class="c-place">🎟️ ' + c.place + '</div><div class="c-deal">' + c.deal + '</div><div class="c-code">TAP TO REDEEM · ' + c.code + '</div><div class="demo-wm">DEMO</div>';
      d.style.cursor = 'pointer';
      (function (cp) { d.onclick = function () { openBarcode(cp); }; })(c);
      un.appendChild(d);
    });
  }
  $('overScreen').classList.remove('hidden');
}

// ---------- redemption tracking + perks ----------
function isLegend() {
  return Object.keys(PLACE_PERKS).every(function (p) { return S.abilities[p]; });
}

function couponsForPlace(place) {
  var idxs = [];
  COUPONS.forEach(function (c, i) { if (c.place === place) idxs.push(i); });
  return idxs;
}

function markRedeemed(couponIdx) {
  if (S.redeemed.indexOf(couponIdx) !== -1) return;
  S.redeemed.push(couponIdx);
  lsSet('redeemed', S.redeemed);
  fanfare();
  var c = COUPONS[couponIdx];
  // check if this completes the establishment
  var idxs = couponsForPlace(c.place);
  var allUsed = idxs.every(function (i) { return S.redeemed.indexOf(i) !== -1; });
  if (allUsed && !S.abilities[c.place]) {
    S.abilities[c.place] = true;
    lsSet('abilities', S.abilities);
    var perk = PLACE_PERKS[c.place];
    setTimeout(function () {
      if (c.place === 'THUNDERBIRD BOWL' && playRec('pins')) {} else fanfare();
      toast(perk.emoji + ' PERK UNLOCKED: ' + perk.name + ' — ' + perk.desc);
    }, 1200);
    if (isLegend()) {
      setTimeout(function () {
        if (!playRec('delco-crowd')) fanfare();
        toast('👑 DELCO LEGEND STATUS — you\'ve conquered every spot in the county. Gold skin unlocked.');
      }, 4500);
    }
  } else {
    var remaining = idxs.filter(function (i) { return S.redeemed.indexOf(i) === -1; }).length;
    toast('✅ Redeemed! ' + (remaining ? remaining + ' more coupon' + (remaining > 1 ? 's' : '') + ' at ' + c.place + ' to unlock their perk' : ''));
  }
}

function showPerks() {
  var el = $('perkList');
  el.innerHTML = '';
  Object.keys(PLACE_PERKS).forEach(function (place) {
    var perk = PLACE_PERKS[place];
    var idxs = couponsForPlace(place);
    var usedCount = idxs.filter(function (i) { return S.redeemed.indexOf(i) !== -1; }).length;
    var unlockedCount = idxs.filter(function (i) { return S.unlocked.indexOf(i) !== -1; }).length;
    var owned = !!S.abilities[place];
    var d = document.createElement('div');
    d.className = 'perk-row' + (owned ? ' owned' : '');
    var status = owned ? 'ACTIVE ⚡' : usedCount + '/' + idxs.length + ' used';
    d.innerHTML = '<div class="perk-head"><span class="perk-emoji">' + perk.emoji + '</span>' +
      '<span class="perk-place">' + place + '</span><span class="perk-status">' + status + '</span></div>' +
      '<div class="perk-desc"><b>' + perk.name + '</b> — ' + perk.desc + '</div>' +
      '<div class="perk-bar"><div class="perk-fill" style="width:' + Math.round(usedCount / idxs.length * 100) + '%"></div></div>' +
      (unlockedCount < idxs.length && !owned ? '<div class="perk-desc" style="color:#6f9076;margin-top:4px">🔒 Earn both coupons in-game first (' + unlockedCount + '/' + idxs.length + ' unlocked)</div>' : '');
    el.appendChild(d);
  });
  var lb = $('legendBox');
  var legend = isLegend();
  lb.innerHTML = '<div class="legend-box' + (legend ? '' : ' locked') + '">' +
    '<div class="legend-title">👑 DELCO LEGEND</div>' +
    '<div class="legend-desc">' + (legend ? 'ACTIVE — gold skin equipped. You ARE the county.' : 'Unlock every perk to become a Delco Legend: permanent gold skin.') + '</div></div>';
  $('perkScreen').classList.remove('hidden');
}

// ---------- share card image (viral social posts) ----------
function makeShareCard(sc, rank, cb) {
  var cv = document.createElement('canvas');
  cv.width = 1080; cv.height = 1350;
  var g = cv.getContext('2d');

  // bg — night green with sunset band
  var grad = g.createLinearGradient(0, 0, 0, 1350);
  grad.addColorStop(0, '#14231a');
  grad.addColorStop(0.55, '#2a1e3f');
  grad.addColorStop(0.78, '#e86a4a');
  grad.addColorStop(1, '#f5a65b');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1080, 1350);

  // road strip
  g.fillStyle = '#3a3a42';
  g.fillRect(0, 1120, 1080, 230);
  g.fillStyle = '#f5c93a';
  for (var dx = 0; dx < 1080; dx += 120) g.fillRect(dx, 1225, 60, 10);

  // title
  g.textAlign = 'center';
  g.fillStyle = '#f5c93a';
  g.font = '110px Bungee, Inter';
  g.fillText('DELCO', 540, 180);
  g.fillStyle = '#39b54a';
  g.fillText('DASH', 540, 290);

  // big score
  g.fillStyle = '#fff';
  g.font = '200px Bungee, Inter';
  g.fillText(sc.toLocaleString(), 540, 560);
  g.fillStyle = '#9db8a1';
  g.font = '700 44px Inter';
  g.fillText(S.daily ? '📅 DAILY DASH · ' + dayKey() : 'points', 540, 630);

  // stats
  g.font = '800 52px Inter';
  g.fillStyle = '#fff';
  g.fillText('🌯 x' + S.hoagies + '   ·   🏃 ' + Math.floor(S.dist).toLocaleString() + ' ft', 540, 750);
  g.fillStyle = '#f5c93a';
  g.fillText((S.town || 'DELCO').toUpperCase() + (rank ? ' · #' + rank + ' IN TOWN WARS' : ''), 540, 840);
  g.fillStyle = '#9db8a1';
  g.font = '700 42px Inter';
  g.fillText('🎟️ ' + S.unlocked.length + '/' + COUPONS.length + ' coupons unlocked', 540, 920);

  // trash talk footer
  g.fillStyle = '#1c1410';
  g.font = '800 48px Bungee, Inter';
  g.fillText('BET YOU CAN\'T BEAT IT 🦅', 540, 1290);

  cv.toBlob(cb, 'image/png');
}

$('shareBtn').onclick = function () {
  var sc = Math.floor(S.score);
  var rank = (function(){ var b = buildLeaderboard(); return b.findIndex(function(r){return r.you;}) + 1; })();
  var text = '🏃 DELCO DASH\n' +
    'Score: ' + sc.toLocaleString() + ' 🌯x' + S.hoagies + '\n' +
    'Repping ' + (S.town || 'Delco') + (rank ? ' — #' + rank + ' in Town Wars' : '') + '\n' +
    'Coupons unlocked: ' + S.unlocked.length + '/' + COUPONS.length + '\n' +
    'Bet you can\'t beat it. 🦅';
  toast('🎨 Making your score card...');
  makeShareCard(sc, rank, function (blob) {
    if (!blob) { toast('Share failed — score: ' + sc); return; }
    var file;
    try { file = new File([blob], 'delco-dash.png', { type: 'image/png' }); } catch (e) { file = null; }
    if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: 'Delco Dash', text: text }).catch(function () {});
    } else if (navigator.share) {
      navigator.share({ title: 'Delco Dash', text: text }).catch(function () {});
      downloadBlob(blob);
    } else {
      downloadBlob(blob);
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { toast('�️ Card saved + score copied'); });
      else toast('🖼️ Score card downloaded');
    }
  });
  sfx(700, .07, 'square', .04);
};

function downloadBlob(blob) {
  var a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'delco-dash-score.png';
  document.body.appendChild(a);
  a.click();
  setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 2000);
}

function buildLeaderboard() {
  var mine = lsGet('townScores', {});
  var rows = [];
  TOWNS.forEach(function (t) {
    var total = (RIVAL_BASE[t] || 0) + (mine[t] || 0);
    rows.push({ town: t, score: total, you: S.town === t });
  });
  rows.sort(function (a, b) { return b.score - a.score; });
  return rows;
}

function showLeaderboard() {
  var rows = buildLeaderboard();
  var el = $('lbList');
  el.innerHTML = '';
  rows.forEach(function (r, i) {
    var d = document.createElement('div');
    d.className = 'lb-row' + (r.you ? ' you' : '');
    d.innerHTML = '<span class="lb-rank">' + (i + 1) + '</span><span class="lb-town">' + r.town +
      (i === 0 ? ' <span class="mayor-tag">👑 MAYOR</span>' : '') + '</span><span class="lb-score">' + r.score.toLocaleString() + '</span>';
    el.appendChild(d);
  });
  $('lbScreen').classList.remove('hidden');
}

function showCoupons() {
  var el = $('couponList');
  el.innerHTML = '';
  COUPONS.forEach(function (c, i) {
    var got = S.unlocked.indexOf(i) !== -1;
    var used = S.redeemed.indexOf(i) !== -1;
    var d = document.createElement('div');
    d.className = 'coupon' + (got ? '' : ' locked');
    if (used) d.style.opacity = '0.55';
    d.innerHTML = '<div class="c-place">' + c.place + '</div><div class="c-deal">' + c.deal + '</div>' +
      '<div class="c-code">' + (used ? '✅ REDEEMED' : got ? 'TAP TO REDEEM · ' + c.code : 'Unlock at ' + c.score.toLocaleString() + ' pts') + '</div><div class="demo-wm">DEMO</div>';
    if (got) {
      d.style.cursor = 'pointer';
      (function (cp) { d.onclick = function () { openBarcode(cp); }; })(c);
    }
    el.appendChild(d);
  });
  $('couponScreen').classList.remove('hidden');
}

// ---------- Code 39 barcode (real, scannable) ----------
// each char = 9 alternating bar/space elements, 1=wide 0=narrow; '*' is start/stop
var C39 = {
  '0':'000110100','1':'100100001','2':'001100001','3':'101100000','4':'000110001',
  '5':'100110000','6':'001110000','7':'000100101','8':'100100100','9':'001100100',
  'A':'100001001','B':'001001001','C':'101001000','D':'000011001','E':'100011000',
  'F':'001011000','G':'000001101','H':'100001100','I':'001001100','J':'000011100',
  'K':'100000011','L':'001000011','M':'101000010','N':'000010011','O':'100010010',
  'P':'001010010','Q':'000000111','R':'100000110','S':'001000110','T':'000010110',
  'U':'110000001','V':'011000001','W':'111000000','X':'010010001','Y':'110010000',
  'Z':'011010000','-':'010000101','.':'110000100',' ':'011000100','*':'010010100'
};

function drawCode39(cv, text) {
  var code = ('*' + text.toUpperCase() + '*').split('').filter(function (c) { return C39[c]; });
  var narrow = 2, wide = 5, gap = narrow, height = 90;
  // measure total width in narrow units
  var units = 0;
  code.forEach(function (c, i) {
    for (var b = 0; b < 9; b++) units += C39[c][b] === '1' ? wide / narrow : 1;
    if (i < code.length - 1) units += 1; // inter-char gap
  });
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var cssW = cv.clientWidth || 320;
  var scale = cssW / units;
  cv.width = Math.floor(cssW * dpr);
  cv.height = Math.floor(height * dpr);
  var g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, cssW, height);
  g.fillStyle = '#000';
  var x = 0;
  code.forEach(function (c, ci) {
    var isBar = true;
    for (var b = 0; b < 9; b++) {
      var wUnits = C39[c][b] === '1' ? wide / narrow : 1;
      var wpx = wUnits * scale;
      if (isBar) g.fillRect(x, 0, Math.max(wpx - 0.4, 1), height);
      x += wpx;
      isBar = !isBar;
    }
    x += scale; // gap
  });
}

var bcCurrentIdx = -1;
function openBarcode(c) {
  bcCurrentIdx = COUPONS.indexOf(c);
  $('bcPlace').textContent = '🎟️ ' + c.place;
  $('bcDeal').textContent = c.deal;
  $('bcCode').textContent = c.code;
  var exp = new Date(Date.now() + 30 * 864e5);
  $('bcExpiry').textContent = 'Demo coupon · one per customer · expires ' + exp.toLocaleDateString();
  // redemption state
  var already = S.redeemed.indexOf(bcCurrentIdx) !== -1;
  var rb = $('bcRedeem');
  rb.disabled = already;
  rb.textContent = already ? '✅ REDEEMED' : '✅ MARK AS REDEEMED';
  rb.style.opacity = already ? '0.45' : '1';
  // progress hint for the perk
  var idxs = couponsForPlace(c.place);
  var usedCount = idxs.filter(function (i) { return S.redeemed.indexOf(i) !== -1; }).length;
  if (!S.abilities[c.place]) {
    $('bcExpiry').textContent += ' · ' + usedCount + '/' + idxs.length + ' used toward ' + PLACE_PERKS[c.place].name;
  }
  $('barcodeScreen').classList.remove('hidden');
  // render after visible so clientWidth is correct
  requestAnimationFrame(function () { drawCode39($('barcodeCanvas'), c.code); });
  if (!playRec('scan')) {
    sfx(660, .07, 'square', .05);
    setTimeout(function(){ sfx(880, .09, 'square', .05); }, 70);
  }
}

$('bcRedeem').onclick = function () {
  if (bcCurrentIdx >= 0 && S.redeemed.indexOf(bcCurrentIdx) === -1) {
    markRedeemed(bcCurrentIdx);
    var rb = $('bcRedeem');
    rb.disabled = true;
    rb.textContent = '✅ REDEEMED';
    rb.style.opacity = '0.45';
  }
};
$('bcClose').onclick = function () { $('barcodeScreen').classList.add('hidden'); };
$('perksBtn').onclick = showPerks;
$('perkBack').onclick = function () { $('perkScreen').classList.add('hidden'); };

$('couponsBtn').onclick = showCoupons;
$('startCouponsBtn').onclick = showCoupons;
$('warsBtn').onclick = showLeaderboard;
$('couponBack').onclick = function () { $('couponScreen').classList.add('hidden'); };
$('lbBack').onclick = function () { $('lbScreen').classList.add('hidden'); };

// menu attract mode: show world idling behind the start panel
resetWorld();
S.mode = 'menu';
rafDriver();

// idle drift for menu backdrop
setInterval(function () {
  if (S.mode !== 'play') {
    buildings.forEach(function (b) { b.x -= 0.6; });
    if (buildings.length && buildings[0].x + buildings[0].w < -20) {
      var b0 = buildings.shift();
      var last = buildings[buildings.length - 1];
      b0.x = last.x + last.w + 24 + Math.random() * 50;
      buildings.push(b0);
    }
    clouds.forEach(function (c) { c.x -= c.v * 0.5; if (c.x < -80) c.x = W + 80; });
    if (player.grounded) player.runFrame += 0.08;
  }
}, 16);

// expose leaderboard for a future button — add long-press on title? simpler: tap tagline
document.querySelector('#startScreen .tagline').style.cursor = 'pointer';
document.querySelector('#startScreen .tagline').onclick = showLeaderboard;

})();
