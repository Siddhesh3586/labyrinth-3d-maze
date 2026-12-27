'use strict';
/* Labyrinth3D — first-person maze escape.
   Pure engine (seeded RNG, maze gen, BFS, DDA raycast, collision) is
   exported for Node tests; the game UI only boots in a browser. */

/* ---------- seeded RNG ---------- */
function hashSeed(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  const s = String(str);
  for (let i = 0; i < s.length; i++) {
    const ch = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (h2 >>> 0) * 4294967296 + (h1 >>> 0);
}
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function rngFromSeed(seed) { return mulberry32(hashSeed(seed) % 4294967296); }

/* ---------- maze generation: iterative recursive backtracker ---------- */
/* cols x rows CELLS -> grid is (2*cols+1) x (2*rows+1); 1 = wall, 0 = open. */
function generateMaze(cols, rows, seed) {
  const rand = rngFromSeed(seed);
  const w = cols * 2 + 1, h = rows * 2 + 1;
  const grid = Array.from({ length: h }, () => new Array(w).fill(1));
  const visited = Array.from({ length: rows }, () => new Array(cols).fill(false));
  const stack = [[0, 0]];
  visited[0][0] = true;
  grid[1][1] = 0;
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  while (stack.length) {
    const [cx, cy] = stack[stack.length - 1];
    const options = dirs.filter(([dx, dy]) => {
      const nx = cx + dx, ny = cy + dy;
      return nx >= 0 && ny >= 0 && nx < cols && ny < rows && !visited[ny][nx];
    });
    if (!options.length) { stack.pop(); continue; }
    const [dx, dy] = options[Math.floor(rand() * options.length)];
    const nx = cx + dx, ny = cy + dy;
    grid[cy * 2 + 1 + dy][cx * 2 + 1 + dx] = 0;   /* knock the wall between */
    grid[ny * 2 + 1][nx * 2 + 1] = 0;
    visited[ny][nx] = true;
    stack.push([nx, ny]);
  }
  /* braid a few loops so it feels like a labyrinth, not a tree */
  const braids = Math.floor(cols * rows * 0.06);
  for (let i = 0; i < braids; i++) {
    const x = 1 + Math.floor(rand() * (w - 2));
    const y = 1 + Math.floor(rand() * (h - 2));
    if (grid[y][x] === 1 && ((grid[y][x - 1] === 0 && grid[y][x + 1] === 0) ||
        (grid[y - 1][x] === 0 && grid[y + 1][x] === 0))) grid[y][x] = 0;
  }
  return {
    grid, w, h, cols, rows, seed: String(seed),
    start: { x: 1, y: 1 },
    exit: { x: w - 2, y: h - 2 }
  };
}

/* ---------- BFS shortest path (hint + placement + solvability) ---------- */
function bfsPath(grid, start, goal) {
  const h = grid.length, w = grid[0].length;
  const prev = new Map();
  const key = (x, y) => y * w + x;
  const queue = [[start.x, start.y]];
  prev.set(key(start.x, start.y), null);
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    if (x === goal.x && y === goal.y) {
      const path = [];
      let cur = [x, y];
      while (cur) { path.push({ x: cur[0], y: cur[1] }); cur = prev.get(key(cur[0], cur[1])); }
      return path.reverse();
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1 || prev.has(key(nx, ny))) continue;
      prev.set(key(nx, ny), [x, y]);
      queue.push([nx, ny]);
    }
  }
  return null;
}
function bfsDistances(grid, start) {
  const h = grid.length, w = grid[0].length;
  const dist = Array.from({ length: h }, () => new Array(w).fill(-1));
  const queue = [[start.x, start.y]];
  dist[start.y][start.x] = 0;
  for (let head = 0; head < queue.length; head++) {
    const [x, y] = queue[head];
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (grid[ny][nx] === 1 || dist[ny][nx] !== -1) continue;
      dist[ny][nx] = dist[y][x] + 1;
      queue.push([nx, ny]);
    }
  }
  return dist;
}

/* ---------- DDA raycast: one ray through the grid ---------- */
/* Returns perpendicular-ready distance along the ray, side hit (0 = x-side,
   1 = y-side), the wall cell, and wallX (0..1 across the wall face). */
function castRay(grid, px, py, angle) {
  const dirX = Math.cos(angle), dirY = Math.sin(angle);
  let mapX = Math.floor(px), mapY = Math.floor(py);
  const deltaX = dirX === 0 ? Infinity : Math.abs(1 / dirX);
  const deltaY = dirY === 0 ? Infinity : Math.abs(1 / dirY);
  const stepX = dirX < 0 ? -1 : 1, stepY = dirY < 0 ? -1 : 1;
  let sideX = dirX < 0 ? (px - mapX) * deltaX : (mapX + 1 - px) * deltaX;
  let sideY = dirY < 0 ? (py - mapY) * deltaY : (mapY + 1 - py) * deltaY;
  let side = 0, guard = 0;
  while (guard++ < 512) {
    if (sideX < sideY) { sideX += deltaX; mapX += stepX; side = 0; }
    else { sideY += deltaY; mapY += stepY; side = 1; }
    if (mapY < 0 || mapY >= grid.length || mapX < 0 || mapX >= grid[0].length) break;
    if (grid[mapY][mapX] === 1) break;
  }
  const dist = side === 0 ? sideX - deltaX : sideY - deltaY;
  let wallX = side === 0 ? py + dist * dirY : px + dist * dirX;
  wallX -= Math.floor(wallX);
  return { dist: Math.max(dist, 0.0001), side, mapX, mapY, wallX };
}

/* ---------- collision: circle vs wall cells ---------- */
function collides(grid, x, y, r) {
  const x0 = Math.floor(x - r), x1 = Math.floor(x + r);
  const y0 = Math.floor(y - r), y1 = Math.floor(y + r);
  for (let cy = y0; cy <= y1; cy++) {
    for (let cx = x0; cx <= x1; cx++) {
      if (cy < 0 || cy >= grid.length || cx < 0 || cx >= grid[0].length || grid[cy][cx] === 1) {
        const nearX = Math.max(cx, Math.min(x, cx + 1));
        const nearY = Math.max(cy, Math.min(y, cy + 1));
        const dx = x - nearX, dy = y - nearY;
        if (dx * dx + dy * dy < r * r) return true;
      }
    }
  }
  return false;
}
/* axis-separated move => natural wall sliding */
function tryMove(grid, pos, dx, dy, r) {
  let moved = 0;
  if (!collides(grid, pos.x + dx, pos.y, r)) { pos.x += dx; moved += Math.abs(dx); }
  if (!collides(grid, pos.x, pos.y + dy, r)) { pos.y += dy; moved += Math.abs(dy); }
  return moved;
}

const DIFFS = {
  easy:   { label: 'Easy',   cols: 11, rows: 11, gems: 5,  key: false, par: 75 },
  medium: { label: 'Medium', cols: 15, rows: 15, gems: 8,  key: true,  par: 150 },
  hard:   { label: 'Hard',   cols: 21, rows: 21, gems: 12, key: true,  par: 280 }
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { hashSeed, rngFromSeed, generateMaze, bfsPath, bfsDistances, castRay, collides, tryMove, DIFFS };
}

/* ================= browser game ================= */
if (typeof document !== 'undefined') {
  const $ = id => document.getElementById(id);
  const view = $('view'), vctx = view.getContext('2d');
  const compass = $('compass'), cctx = compass.getContext('2d');
  const minimap = $('minimap'), mctx = minimap.getContext('2d');
  const FOV = Math.PI / 3;                 /* 60 degrees */
  const STORE_KEY = 'labyrinth3d.v1';

  const store = (() => {
    try { return JSON.parse(localStorage.getItem(STORE_KEY)) || {}; } catch (e) { return {}; }
  })();
  store.escaped = store.escaped || 0;
  store.gemsTotal = store.gemsTotal || 0;
  store.best = store.best || {};
  store.sound = store.sound !== false;
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); } catch (e) {} };

  /* ---- procedural stone-wall texture (drawn once, sliced per column) ---- */
  const wallTex = document.createElement('canvas');
  wallTex.width = wallTex.height = 128;
  (() => {
    const c = wallTex.getContext('2d');
    const rand = rngFromSeed('labyrinth-stone');
    c.fillStyle = '#4a3419'; c.fillRect(0, 0, 128, 128);
    const rowH = 21;
    for (let row = 0; row * rowH < 128; row++) {
      const offset = row % 2 ? -32 : 0;
      for (let bx = offset; bx < 128; bx += 64) {
        const tone = 0.82 + rand() * 0.36;
        const r = Math.floor(122 * tone), g = Math.floor(90 * tone), b = Math.floor(52 * tone);
        c.fillStyle = `rgb(${r},${g},${b})`;
        c.fillRect(bx + 2, row * rowH + 2, 60, rowH - 4);
        c.fillStyle = 'rgba(255,222,160,0.16)';
        c.fillRect(bx + 2, row * rowH + 2, 60, 3);
        c.fillStyle = 'rgba(0,0,0,0.28)';
        c.fillRect(bx + 2, (row + 1) * rowH - 5, 60, 3);
        for (let i = 0; i < 26; i++) {
          c.fillStyle = rand() > 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,230,180,0.10)';
          c.fillRect(bx + 3 + rand() * 57, row * rowH + 3 + rand() * (rowH - 6), 2, 2);
        }
        if (rand() > 0.72) { /* carved meander notch on some blocks */
          c.strokeStyle = 'rgba(40,24,8,0.55)'; c.lineWidth = 2;
          const mx = bx + 22, my = row * rowH + 6;
          c.beginPath(); c.moveTo(mx, my + 9); c.lineTo(mx, my); c.lineTo(mx + 18, my);
          c.lineTo(mx + 18, my + 6); c.lineTo(mx + 7, my + 6); c.stroke();
        }
      }
    }
  })();

  /* ---- sound: tiny WebAudio chimes, no files ---- */
  let audio = null;
  function tone(freq, t0, dur, type, gain) {
    if (!store.sound) return;
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === 'suspended') audio.resume();
      const o = audio.createOscillator(), g = audio.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      g.gain.setValueAtTime(gain || 0.12, audio.currentTime + t0);
      g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + t0 + dur);
      o.connect(g).connect(audio.destination);
      o.start(audio.currentTime + t0); o.stop(audio.currentTime + t0 + dur);
    } catch (e) {}
  }
  const sfx = {
    gem: () => { tone(1318, 0, 0.18); tone(1760, 0.07, 0.22); },
    key: () => { tone(784, 0, 0.16, 'triangle'); tone(1175, 0.12, 0.3, 'triangle'); },
    locked: () => tone(196, 0, 0.25, 'square', 0.05),
    win: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, i * 0.14, 0.4, 'triangle', 0.14))
  };

  /* ---- game state ---- */
  const G = {
    diff: 'medium', seed: '', level: 1, maze: null,
    px: 1.5, py: 1.5, angle: 0, stamina: 1,
    gems: [], keyPos: null, hasKey: false, gemsGot: 0,
    state: 'ready', elapsed: 0, penalty: 0, steps: 0, distWalked: 0,
    hintsLeft: 3, hintsUsed: 0, hintPath: null, hintUntil: 0,
    explored: new Set(), keys: new Set(), joy: { x: 0, y: 0 },
    sprintTouch: false, mapOn: false, lockedMsgAt: 0
  };

  const fmt = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  let toastTimer = 0;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg; el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  function placeItems(maze, diff) {
    const rand = rngFromSeed(maze.seed + ':items');
    const dist = bfsDistances(maze.grid, maze.start);
    const open = [];
    for (let y = 1; y < maze.h - 1; y++)
      for (let x = 1; x < maze.w - 1; x++)
        if (maze.grid[y][x] === 0 && dist[y][x] > 4 &&
            !(x === maze.exit.x && y === maze.exit.y)) open.push({ x, y, d: dist[y][x] });
    open.sort((a, b) => b.d - a.d);
    let keyPos = null;
    if (diff.key) {
      const pool = open.slice(0, Math.max(4, Math.floor(open.length * 0.25)));
      const pick = pool[Math.floor(rand() * pool.length)];
      keyPos = { x: pick.x + 0.5, y: pick.y + 0.5, cx: pick.x, cy: pick.y };
    }
    const gems = [];
    const shuffled = open.slice().sort(() => rand() - 0.5);
    for (const cell of shuffled) {
      if (gems.length >= diff.gems) break;
      if (keyPos && cell.x === keyPos.cx && cell.y === keyPos.cy) continue;
      if (gems.some(g => Math.abs(g.cx - cell.x) + Math.abs(g.cy - cell.y) < 4)) continue;
      gems.push({ x: cell.x + 0.5, y: cell.y + 0.5, cx: cell.x, cy: cell.y, taken: false,
                  hue: [45, 160, 200, 280, 340][gems.length % 5] });
    }
    return { gems, keyPos };
  }

  function newMaze(seed, diffName, level) {
    const diff = DIFFS[diffName];
    const grow = Math.min((level - 1) * 2, 10);
    G.diff = diffName; G.seed = String(seed); G.level = level;
    G.maze = generateMaze(diff.cols + grow, diff.rows + grow, G.seed);
    const items = placeItems(G.maze, diff);
    G.gems = items.gems; G.keyPos = items.keyPos;
    G.hasKey = !diff.key; G.gemsGot = 0;
    G.px = G.maze.start.x + 0.5; G.py = G.maze.start.y + 0.5;
    G.angle = G.maze.grid[1][2] === 0 ? 0 : Math.PI / 2;
    G.stamina = 1; G.elapsed = 0; G.penalty = 0; G.steps = 0; G.distWalked = 0;
    G.hintsLeft = 3; G.hintsUsed = 0; G.hintPath = null;
    G.explored = new Set();
    G.state = 'ready';
    $('seedInput').value = G.seed;
    $('seedInfo').textContent =
      `${diff.label} · ${G.maze.cols}×${G.maze.rows} cells · seed “${G.seed}” · Level ${level}`;
    document.querySelectorAll('[data-diff]').forEach(b => {
      const on = b.dataset.diff === diffName;
      b.classList.toggle('active', on); b.setAttribute('aria-pressed', on);
    });
    $('readyTitle').textContent = level > 1 ? `Level ${level} — Deeper Still` : 'Enter the Labyrinth';
    $('readyText').textContent = diff.key
      ? 'The exit door is locked. Find the 🗝️ golden key, gather 💎 gems, then escape through the glowing door.'
      : 'The exit door stands open. Gather 💎 gems on your way and escape through the glowing door.';
    $('winOverlay').hidden = true;
    $('readyOverlay').hidden = false;
    $('pauseBtn').textContent = '⏸ Pause';
    $('pauseBtn').setAttribute('aria-pressed', 'false');
    updateHud(); renderStats(); markExplored();
    try {
      history.replaceState(null, '', `#seed=${encodeURIComponent(G.seed)}&diff=${diffName}`);
    } catch (e) {}
  }

  function objectiveText() {
    const diff = DIFFS[G.diff];
    if (diff.key && !G.hasKey) return '🗝️ Find the golden key — the exit is locked.';
    if (diff.key && G.hasKey) return '🔓 Key claimed! Reach the glowing exit door.';
    return '🚪 Reach the glowing exit door.';
  }
  function updateHud() {
    $('objective').textContent = objectiveText();
    $('hudTime').textContent = fmt(G.elapsed + G.penalty);
    $('hudSteps').textContent = G.steps;
    $('hudGems').textContent = `${G.gemsGot}/${G.gems.length}`;
    const diff = DIFFS[G.diff];
    $('hudKey').innerHTML = !diff.key ? '🗝️ <b>open</b>' : G.hasKey ? '🗝️ <b>held</b>' : '🗝️ <b>—</b>';
    $('hudKey').setAttribute('aria-label', !diff.key ? 'Exit open' : G.hasKey ? 'Key held' : 'Key not collected');
    $('hintCount').textContent = G.hintsLeft;
    $('staminaBar').style.width = `${Math.round(G.stamina * 100)}%`;
  }
  function renderStats() {
    $('statEscaped').textContent = store.escaped;
    $('statGems').textContent = store.gemsTotal;
    const bests = Object.values(store.best);
    $('statBest').textContent = bests.length ? fmt(Math.min(...bests)) : '—';
    $('bestList').innerHTML = Object.keys(DIFFS).map(k =>
      `<li><span>${DIFFS[k].label} ${DIFFS[k].cols}×${DIFFS[k].rows}</span><b>${store.best[k] ? fmt(store.best[k]) : 'not escaped yet'}</b></li>`).join('');
  }

  function markExplored() {
    const cx = Math.floor(G.px), cy = Math.floor(G.py);
    for (let y = cy - 2; y <= cy + 2; y++)
      for (let x = cx - 2; x <= cx + 2; x++)
        if (x >= 0 && y >= 0 && x < G.maze.w && y < G.maze.h) G.explored.add(y * G.maze.w + x);
  }

  /* ---------- rendering ---------- */
  const COL_W = 3;                       /* render every 3px column */
  const zbuffer = new Float32Array(Math.ceil(view.width / COL_W));
  function render(now) {
    const W = view.width, H = view.height, horizon = H / 2;
    const flicker = 0.92 + Math.sin(now / 90) * 0.03 + Math.sin(now / 37) * 0.025;
    /* ceiling + floor */
    let grad = vctx.createLinearGradient(0, 0, 0, horizon);
    grad.addColorStop(0, '#0a0602'); grad.addColorStop(1, '#2b1c0c');
    vctx.fillStyle = grad; vctx.fillRect(0, 0, W, horizon);
    grad = vctx.createLinearGradient(0, horizon, 0, H);
    grad.addColorStop(0, '#3a2812'); grad.addColorStop(1, '#140c04');
    vctx.fillStyle = grad; vctx.fillRect(0, horizon, W, H - horizon);
    /* floor stone seams rushing past */
    vctx.strokeStyle = 'rgba(0,0,0,0.35)'; vctx.lineWidth = 1;
    for (let i = 1; i <= 7; i++) {
      const y = horizon + (H - horizon) * Math.pow(i / 7, 2.1);
      vctx.beginPath(); vctx.moveTo(0, y); vctx.lineTo(W, y); vctx.stroke();
    }
    /* walls */
    const cols = zbuffer.length;
    for (let i = 0; i < cols; i++) {
      const camX = (i / cols) * 2 - 1;
      const rayAngle = G.angle + Math.atan(camX * Math.tan(FOV / 2));
      const hit = castRay(G.maze.grid, G.px, G.py, rayAngle);
      const perp = hit.dist * Math.cos(rayAngle - G.angle);   /* fisheye correction */
      zbuffer[i] = perp;
      const wallH = Math.min(H * 2.4, H / Math.max(perp, 0.05));
      const top = horizon - wallH / 2;
      const sx = Math.floor(hit.wallX * 127);
      vctx.drawImage(wallTex, sx, 0, 1, 128, i * COL_W, top, COL_W + 1, wallH);
      const shade = Math.min(0.88, (perp / 9) * 0.85 + (hit.side ? 0.16 : 0));
      vctx.fillStyle = `rgba(8,4,0,${(shade / flicker).toFixed(3)})`;
      vctx.fillRect(i * COL_W, top, COL_W + 1, wallH);
      /* warm torch tint on near walls */
      if (perp < 3.2) {
        vctx.fillStyle = `rgba(255,166,60,${((1 - perp / 3.2) * 0.13 * flicker).toFixed(3)})`;
        vctx.fillRect(i * COL_W, top, COL_W + 1, wallH);
      }
    }
    drawSprites(now, W, H, horizon);
    /* torch vignette */
    const vg = vctx.createRadialGradient(W / 2, H / 2, H * 0.28, W / 2, H / 2, H * 0.85);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, `rgba(0,0,0,${(0.78 / flicker).toFixed(3)})`);
    vctx.fillStyle = vg; vctx.fillRect(0, 0, W, H);
    const tg = vctx.createRadialGradient(W / 2, H * 0.62, 10, W / 2, H * 0.62, H * 0.75);
    tg.addColorStop(0, `rgba(255,176,66,${(0.13 * flicker).toFixed(3)})`);
    tg.addColorStop(1, 'rgba(255,176,66,0)');
    vctx.fillStyle = tg; vctx.fillRect(0, 0, W, H);
    drawCompass();
    if (G.mapOn) drawMinimap(now);
  }

  function project(x, y, W, H, horizon) {
    const dx = x - G.px, dy = y - G.py;
    const dist = Math.hypot(dx, dy);
    let rel = Math.atan2(dy, dx) - G.angle;
    while (rel > Math.PI) rel -= Math.PI * 2;
    while (rel < -Math.PI) rel += Math.PI * 2;
    const perp = dist * Math.cos(rel);
    if (perp < 0.12 || Math.abs(rel) > FOV * 0.85) return null;
    const screenX = (0.5 + Math.tan(rel) / (2 * Math.tan(FOV / 2))) * W;
    return { dist, perp, screenX, size: H / perp, horizon };
  }
  /* draw a sprite in vertical stripes, occluded by the wall z-buffer */
  function drawSpriteStripes(p, W, drawStripe) {
    const half = p.size / 2;
    const x0 = Math.max(0, Math.floor(p.screenX - half));
    const x1 = Math.min(W, Math.ceil(p.screenX + half));
    for (let x = x0; x < x1; x += COL_W) {
      const col = Math.min(zbuffer.length - 1, Math.floor(x / COL_W));
      if (p.perp >= zbuffer[col]) continue;
      drawStripe(x, (x - (p.screenX - half)) / p.size);
    }
  }
  function drawSprites(now, W, H, horizon) {
    const sprites = [];
    for (const gem of G.gems) if (!gem.taken) sprites.push({ kind: 'gem', x: gem.x, y: gem.y, gem });
    if (G.keyPos && !G.hasKey) sprites.push({ kind: 'key', x: G.keyPos.x, y: G.keyPos.y });
    sprites.push({ kind: 'door', x: G.maze.exit.x + 0.5, y: G.maze.exit.y + 0.5 });
    sprites.sort((a, b) =>
      Math.hypot(b.x - G.px, b.y - G.py) - Math.hypot(a.x - G.px, a.y - G.py));
    for (const s of sprites) {
      const p = project(s.x, s.y, W, H, horizon);
      if (!p) continue;
      if (s.kind === 'door') {
        const doorH = p.size * 0.92, doorW = p.size * 0.62;
        const top = horizon - doorH / 2 + p.size * 0.04;
        const glow = 0.55 + Math.sin(now / 280) * 0.2;
        drawSpriteStripes({ ...p, size: doorW }, W, x => {
          const u = Math.abs((x - p.screenX) / (doorW / 2));
          const arch = Math.sqrt(Math.max(0, 1 - u * u)) * doorH * 0.16;
          const g = vctx.createLinearGradient(0, top, 0, top + doorH);
          g.addColorStop(0, `rgba(255,217,138,${glow})`);
          g.addColorStop(1, 'rgba(196,123,18,0.92)');
          vctx.fillStyle = g;
          vctx.fillRect(x, top + doorH * 0.16 - arch, COL_W + 1, doorH - doorH * 0.16 + arch);
          vctx.fillStyle = 'rgba(60,36,8,0.85)';
          if (Math.floor((x - p.screenX) / Math.max(4, doorW / 7)) % 2 === 0)
            vctx.fillRect(x, top + doorH * 0.16 - arch, 1.4, doorH);
        });
      } else if (s.kind === 'key') {
        const bob = Math.sin(now / 320) * p.size * 0.05;
        const cy = horizon + bob, r = p.size * 0.16;
        drawSpriteStripes({ ...p, size: r * 3.4 }, W, x => {
          const u = (x - p.screenX) / r;
          vctx.fillStyle = '#ffd98a';
          if (Math.abs(u + 0.55) < 0.42) {          /* bow of the key */
            const hh = Math.sqrt(Math.max(0, 0.42 * 0.42 - (u + 0.55) ** 2)) * r * 2;
            vctx.fillRect(x, cy - hh / 2, COL_W + 1, hh);
            vctx.fillStyle = 'rgba(20,12,4,0.9)';
            vctx.fillRect(x, cy - hh / 4, COL_W + 1, hh / 2);
          } else if (u > -0.2 && u < 1.15) {          /* shaft + teeth */
            vctx.fillRect(x, cy - r * 0.16, COL_W + 1, r * 0.32);
            if (u > 0.75) vctx.fillRect(x, cy, COL_W + 1, r * 0.55);
            if (u > 0.35 && u < 0.55) vctx.fillRect(x, cy, COL_W + 1, r * 0.42);
          }
        });
      } else {
        const bob = Math.sin(now / 260 + s.gem.cx) * p.size * 0.045;
        const cy = horizon + p.size * 0.08 + bob, r = p.size * 0.15;
        drawSpriteStripes({ ...p, size: r * 2 }, W, x => {
          const u = Math.abs((x - p.screenX) / r);
          if (u >= 1) return;
          const hh = (1 - u) * r * 1.5;
          vctx.fillStyle = `hsl(${s.gem.hue} 90% ${58 + (1 - u) * 18}%)`;
          vctx.fillRect(x, cy - hh, COL_W + 1, hh * 2);
          vctx.fillStyle = 'rgba(255,255,255,0.75)';
          vctx.fillRect(x, cy - hh, COL_W + 1, Math.max(1, hh * 0.3));
        });
      }
    }
  }

  function drawCompass() {
    const W = compass.width, H = compass.height;
    cctx.clearRect(0, 0, W, H);
    const names = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'];
    const pxPerRad = W / (Math.PI * 1.15);
    cctx.textAlign = 'center';
    for (let d = 0; d < 360; d += 15) {
      let rel = (d * Math.PI / 180) - G.angle;
      while (rel > Math.PI) rel -= Math.PI * 2;
      while (rel < -Math.PI) rel += Math.PI * 2;
      const x = W / 2 + rel * pxPerRad;
      if (x < -20 || x > W + 20) continue;
      const major = d % 45 === 0;
      cctx.strokeStyle = major ? '#e8a33d' : 'rgba(201,168,106,0.5)';
      cctx.beginPath(); cctx.moveTo(x, H - 4); cctx.lineTo(x, H - (major ? 14 : 9)); cctx.stroke();
      if (major) {
        cctx.fillStyle = d % 90 === 0 ? '#ffd98a' : '#c9a86a';
        cctx.font = `700 ${d % 90 === 0 ? 15 : 11}px Cinzel, serif`;
        cctx.fillText(names[d / 45], x, 15);
      }
    }
    cctx.fillStyle = '#ffd98a';
    cctx.beginPath(); cctx.moveTo(W / 2 - 6, 2); cctx.lineTo(W / 2 + 6, 2); cctx.lineTo(W / 2, 11); cctx.fill();
  }

  function drawMinimap(now) {
    const S = minimap.width, cell = S / Math.max(G.maze.w, G.maze.h);
    mctx.clearRect(0, 0, S, S);
    for (let y = 0; y < G.maze.h; y++) {
      for (let x = 0; x < G.maze.w; x++) {
        if (!G.explored.has(y * G.maze.w + x)) continue;
        mctx.fillStyle = G.maze.grid[y][x] === 1 ? '#5a4122' : '#e9d9b4';
        mctx.fillRect(x * cell, y * cell, Math.ceil(cell), Math.ceil(cell));
      }
    }
    if (G.hintPath && now < G.hintUntil) {
      mctx.strokeStyle = '#e8a33d'; mctx.lineWidth = Math.max(2, cell * 0.45);
      mctx.beginPath();
      G.hintPath.forEach((p, i) => {
        const x = (p.x + 0.5) * cell, y = (p.y + 0.5) * cell;
        i ? mctx.lineTo(x, y) : mctx.moveTo(x, y);
      });
      mctx.stroke();
    }
    if (G.keyPos && !G.hasKey && G.explored.has(G.keyPos.cy * G.maze.w + G.keyPos.cx)) {
      mctx.fillStyle = '#c47b12';
      mctx.beginPath(); mctx.arc(G.keyPos.x * cell, G.keyPos.y * cell, cell * 0.42, 0, 7); mctx.fill();
    }
    if (G.explored.has(G.maze.exit.y * G.maze.w + G.maze.exit.x)) {
      mctx.fillStyle = '#2e7d32';
      mctx.fillRect(G.maze.exit.x * cell, G.maze.exit.y * cell, cell, cell);
    }
    /* player arrow */
    mctx.save();
    mctx.translate(G.px * cell, G.py * cell);
    mctx.rotate(G.angle);
    mctx.fillStyle = '#b3261e';
    mctx.beginPath();
    mctx.moveTo(cell * 0.7, 0); mctx.lineTo(-cell * 0.5, cell * 0.42); mctx.lineTo(-cell * 0.5, -cell * 0.42);
    mctx.closePath(); mctx.fill();
    mctx.restore();
  }

  /* ---------- gameplay ---------- */
  function win() {
    G.state = 'won';
    const total = G.elapsed + G.penalty;
    const diff = DIFFS[G.diff];
    const timeScore = total <= diff.par ? 1 : total <= diff.par * 1.8 ? 0.6 : 0.3;
    const gemScore = G.gems.length ? G.gemsGot / G.gems.length : 1;
    const score = timeScore * 0.55 + gemScore * 0.45 - G.hintsUsed * 0.08;
    const stars = score >= 0.78 ? 3 : score >= 0.48 ? 2 : 1;
    store.escaped += 1;
    store.gemsTotal += G.gemsGot;
    let note = '';
    if (G.level === 1 && (!store.best[G.diff] || total < store.best[G.diff])) {
      store.best[G.diff] = Math.round(total * 10) / 10;
      note = '🏆 New best time for ' + diff.label + '!';
    }
    save(); renderStats();
    $('winStars').textContent = '★★★'.slice(0, stars) + '☆☆☆'.slice(0, 3 - stars);
    $('winStars').setAttribute('aria-label', stars + ' of 3 stars');
    $('winTime').textContent = fmt(total) + (G.penalty ? ` (+${G.penalty}s hints)` : '');
    $('winGems').textContent = `${G.gemsGot}/${G.gems.length}`;
    $('winSteps').textContent = G.steps;
    $('winHints').textContent = G.hintsUsed;
    $('winNote').textContent = note || (stars === 3 ? 'Perfect escape — the minotaur applauds.' : 'Next level grows the maze. Dare again?');
    $('winOverlay').hidden = false;
    sfx.win();
  }

  function update(dt, now) {
    if (G.state !== 'playing') return;
    G.elapsed += dt;
    const k = G.keys;
    let fwd = 0, turn = 0;
    if (k.has('w') || k.has('arrowup')) fwd += 1;
    if (k.has('s') || k.has('arrowdown')) fwd -= 1;
    if (k.has('a') || k.has('arrowleft') || k.has('q')) turn -= 1;
    if (k.has('d') || k.has('arrowright') || k.has('e')) turn += 1;
    fwd += -G.joy.y;
    turn += G.joy.x * 1.15;
    fwd = Math.max(-1, Math.min(1, fwd));
    turn = Math.max(-1.3, Math.min(1.3, turn));
    G.angle += turn * 2.3 * dt;
    const wantSprint = (k.has('shift') || G.sprintTouch) && fwd > 0;
    const sprinting = wantSprint && G.stamina > 0.02;
    G.stamina = Math.max(0, Math.min(1, G.stamina + (sprinting ? -0.32 : 0.18) * dt));
    if (fwd !== 0) {
      const speed = (sprinting ? 4.3 : 2.6) * fwd * dt;
      const moved = tryMove(G.maze.grid,
        { get x() { return G.px; }, set x(v) { G.px = v; },
          get y() { return G.py; }, set y(v) { G.py = v; } },
        Math.cos(G.angle) * speed, Math.sin(G.angle) * speed, 0.22);
      G.distWalked += moved;
      G.steps = Math.floor(G.distWalked * 2);
      markExplored();
    }
    /* pickups */
    for (const gem of G.gems) {
      if (!gem.taken && Math.hypot(gem.x - G.px, gem.y - G.py) < 0.55) {
        gem.taken = true; G.gemsGot++;
        toast(`💎 Gem ${G.gemsGot}/${G.gems.length} — chamak gaya!`);
        sfx.gem();
      }
    }
    if (G.keyPos && !G.hasKey && Math.hypot(G.keyPos.x - G.px, G.keyPos.y - G.py) < 0.6) {
      G.hasKey = true;
      toast('🗝️ Golden key claimed — exit unlocked!');
      sfx.key();
    }
    const exitD = Math.hypot(G.maze.exit.x + 0.5 - G.px, G.maze.exit.y + 0.5 - G.py);
    if (exitD < 0.6) {
      if (G.hasKey) { win(); return; }
      if (now - G.lockedMsgAt > 2600) {
        G.lockedMsgAt = now;
        toast('🔒 Locked! Pehle golden key dhoondo.');
        sfx.locked();
      }
    }
    updateHud();
  }

  let lastT = performance.now();
  function loop(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    update(dt, now);
    render(now);
    requestAnimationFrame(loop);
  }

  /* ---------- input ---------- */
  const GAME_KEYS = ['w', 'a', 's', 'd', 'q', 'e', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'];
  window.addEventListener('keydown', e => {
    const key = e.key.toLowerCase();
    if (GAME_KEYS.includes(key) && document.activeElement.tagName !== 'INPUT') {
      G.keys.add(key);
      if (key.startsWith('arrow')) e.preventDefault();
    }
    if (key === 'm') toggleMap();
    if (key === 'p' || key === 'escape') togglePause();
  });
  window.addEventListener('keyup', e => G.keys.delete(e.key.toLowerCase()));
  window.addEventListener('blur', () => G.keys.clear());

  /* drag to look */
  let dragging = null;
  view.addEventListener('pointerdown', e => {
    dragging = { x: e.clientX };
    view.setPointerCapture(e.pointerId);
  });
  view.addEventListener('pointermove', e => {
    if (!dragging) return;
    G.angle += (e.clientX - dragging.x) * 0.0052;
    dragging.x = e.clientX;
  });
  ['pointerup', 'pointercancel'].forEach(ev => view.addEventListener(ev, () => dragging = null));

  /* virtual joystick */
  const joy = $('joystick'), knob = $('joyKnob');
  let joyId = null;
  function joyMove(e) {
    const r = joy.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    G.joy.x = Math.abs(dx) < 0.14 ? 0 : dx;
    G.joy.y = Math.abs(dy) < 0.14 ? 0 : dy;
    knob.style.transform = `translate(calc(-50% + ${dx * 36}px), calc(-50% + ${dy * 36}px))`;
  }
  joy.addEventListener('pointerdown', e => { joyId = e.pointerId; joy.setPointerCapture(joyId); joyMove(e); });
  joy.addEventListener('pointermove', e => { if (e.pointerId === joyId) joyMove(e); });
  const joyEnd = () => { joyId = null; G.joy = { x: 0, y: 0 }; knob.style.transform = 'translate(-50%,-50%)'; };
  joy.addEventListener('pointerup', joyEnd);
  joy.addEventListener('pointercancel', joyEnd);

  /* ---------- controls wiring ---------- */
  function begin() {
    if (G.state === 'ready' || G.state === 'paused') {
      G.state = 'playing';
      $('readyOverlay').hidden = true;
      $('pauseBtn').textContent = '⏸ Pause';
      $('pauseBtn').setAttribute('aria-pressed', 'false');
      view.focus({ preventScroll: true });
    }
  }
  function togglePause() {
    if (G.state === 'playing') {
      G.state = 'paused';
      $('pauseBtn').textContent = '▶ Resume';
      $('pauseBtn').setAttribute('aria-pressed', 'true');
      toast('⏸ Paused — saans lo.');
    } else if (G.state === 'paused') begin();
  }
  function toggleMap() {
    G.mapOn = !G.mapOn;
    minimap.hidden = !G.mapOn;
    $('mapBtn').setAttribute('aria-pressed', G.mapOn);
  }
  $('beginBtn').addEventListener('click', begin);
  $('pauseBtn').addEventListener('click', togglePause);
  $('mapBtn').addEventListener('click', toggleMap);
  $('restartBtn').addEventListener('click', () => { newMaze(G.seed, G.diff, G.level); begin(); });
  $('replayBtn').addEventListener('click', () => { newMaze(G.seed, G.diff, G.level); begin(); });
  $('nextBtn').addEventListener('click', () => {
    newMaze(G.seed + '-L' + (G.level + 1), G.diff, G.level + 1);
    begin();
  });
  $('hintBtn').addEventListener('click', () => {
    if (G.state !== 'playing') { toast('Pehle labyrinth mein enter karo.'); return; }
    if (G.hintsLeft <= 0) { toast('Hints khatam — ab khud raasta dhoondo!'); return; }
    const target = (G.keyPos && !G.hasKey)
      ? { x: G.keyPos.cx, y: G.keyPos.cy } : G.maze.exit;
    G.hintPath = bfsPath(G.maze.grid,
      { x: Math.floor(G.px), y: Math.floor(G.py) }, target);
    G.hintUntil = performance.now() + 4500;
    G.hintsLeft--; G.hintsUsed++; G.penalty += 15;
    if (!G.mapOn) toggleMap();
    /* reveal the hinted corridor on the minimap */
    if (G.hintPath) for (const p of G.hintPath) G.explored.add(p.y * G.maze.w + p.x);
    toast(`🧭 Path shown (+15s) — ${G.keyPos && !G.hasKey ? 'key ki taraf' : 'exit ki taraf'}!`);
    updateHud();
  });
  $('soundBtn').addEventListener('click', () => {
    store.sound = !store.sound; save();
    $('soundBtn').textContent = store.sound ? '🔊 Sound' : '🔇 Muted';
    $('soundBtn').setAttribute('aria-pressed', store.sound);
  });
  $('sprintBtn').addEventListener('click', () => {
    G.sprintTouch = !G.sprintTouch;
    $('sprintBtn').setAttribute('aria-pressed', G.sprintTouch);
  });
  $('lookHintBtn').addEventListener('click', () => toast('👀 View ko left-right drag karo to look around.'));

  document.querySelectorAll('[data-diff]').forEach(b =>
    b.addEventListener('click', () => newMaze(G.seed || 'minotaur-7', b.dataset.diff, 1)));
  $('seedForm').addEventListener('submit', e => {
    e.preventDefault();
    const seed = $('seedInput').value.trim() || 'minotaur-7';
    newMaze(seed, G.diff, 1);
    toast(`🏛️ Maze “${seed}” carved.`);
  });
  $('randomBtn').addEventListener('click', () =>
    newMaze('maze-' + Math.random().toString(36).slice(2, 8), G.diff, 1));
  $('dailyBtn').addEventListener('click', () => {
    const d = new Date();
    const seed = `daily-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    newMaze(seed, G.diff, 1);
    toast('📅 Aaj ka daily maze ready hai!');
  });
  $('shareBtn').addEventListener('click', async () => {
    const url = `${location.origin}${location.pathname}#seed=${encodeURIComponent(G.seed)}&diff=${G.diff}`;
    try {
      await navigator.clipboard.writeText(url);
      toast('🔗 Share link copied — dost ko challenge karo!');
    } catch (e) {
      toast('Link: ' + url);
    }
  });

  /* ---------- boot from hash or default ---------- */
  $('soundBtn').textContent = store.sound ? '🔊 Sound' : '🔇 Muted';
  $('soundBtn').setAttribute('aria-pressed', store.sound);
  const params = new URLSearchParams(location.hash.replace(/^#/, ''));
  const startDiff = DIFFS[params.get('diff')] ? params.get('diff') : 'medium';
  newMaze(params.get('seed') || 'minotaur-7', startDiff, 1);
  requestAnimationFrame(loop);
}
