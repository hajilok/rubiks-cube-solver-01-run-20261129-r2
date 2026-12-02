// SPDX-License-Identifier: MIT
// CubeSprint — a short-solution two-phase solver for the make.fun Rubik's cube bounty.
//
// Herbert Kociemba's two-phase algorithm, implemented from scratch in this file:
// phase 1 drives the cube into the <U, D, R2, F2, L2, B2> subgroup (all corners and
// edges oriented, the four slice edges in the slice), phase 2 finishes inside it.
// The search keeps every solution it finds and keeps looking for shorter ones until
// a fixed node budget is spent, so the run is deterministic: it counts nodes, never
// the clock, and never reads randomness, the environment, or anything but /input.
//
// Usage: node main.ts  (reads /input/<id>/cube.txt, writes /output/<id>/solution.txt)
//   MAKEFUN_INPUT_DIR / MAKEFUN_OUTPUT_DIR override the two directories (local runs).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- cube model
// Faces U R F D L B. Corners URF UFL ULB UBR DFR DLF DBL DRB; edges
// UR UF UL UB DR DF DL DB FR FL BL BR. Kociemba's facelet order: U, R, F, D, L, B,
// nine facelets each, row by row as seen from outside with U up.
const FACES = 'URFDLB';
const FACE_OF = { U: 0, R: 1, F: 2, D: 3, L: 4, B: 5 };

// The six clockwise quarter turns as cubie permutations + orientation deltas.
// (Kociemba's move cubes; the same constants every two-phase implementation uses.)
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];

const f = (face, n) => 9 * FACE_OF[face] + n - 1;
const CORNER_FACELET = [
  [f('U', 9), f('R', 1), f('F', 3)], [f('U', 7), f('F', 1), f('L', 3)],
  [f('U', 1), f('L', 1), f('B', 3)], [f('U', 3), f('B', 1), f('R', 3)],
  [f('D', 3), f('F', 9), f('R', 7)], [f('D', 1), f('L', 9), f('F', 7)],
  [f('D', 7), f('B', 9), f('L', 7)], [f('D', 9), f('R', 9), f('B', 7)],
];
const EDGE_FACELET = [
  [f('U', 6), f('R', 2)], [f('U', 8), f('F', 2)], [f('U', 4), f('L', 2)], [f('U', 2), f('B', 2)],
  [f('D', 6), f('R', 8)], [f('D', 2), f('F', 8)], [f('D', 4), f('L', 8)], [f('D', 8), f('B', 8)],
  [f('F', 6), f('R', 4)], [f('F', 4), f('L', 6)], [f('B', 6), f('L', 4)], [f('B', 4), f('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];

// A cube in cubie form. cp/co: 8 corners, ep/eo: 12 edges.
function newCube() {
  return { cp: [0, 1, 2, 3, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] };
}

function cornerMultiply(c, m) {
  const cp = new Array(8);
  const co = new Array(8);
  for (let to = 0; to < 8; to++) {
    const from = m.cp[to];
    cp[to] = c.cp[from];
    co[to] = (c.co[from] + m.co[to]) % 3;
  }
  c.cp = cp;
  c.co = co;
}

function edgeMultiply(c, m) {
  const ep = new Array(12);
  const eo = new Array(12);
  for (let to = 0; to < 12; to++) {
    const from = m.ep[to];
    ep[to] = c.ep[from];
    eo[to] = (c.eo[from] + m.eo[to]) % 2;
  }
  c.ep = ep;
  c.eo = eo;
}

// Move number m = face * 3 + power (0 quarter, 1 half, 2 counter-quarter).
function turn(c, m) {
  const face = BASIC[(m / 3) | 0];
  for (let k = 0; k <= m % 3; k++) {
    cornerMultiply(c, face);
    edgeMultiply(c, face);
  }
}

function applyMoves(c, moves) {
  for (const m of moves) turn(c, m);
}

function isSolved(c) {
  for (let i = 0; i < 8; i++) if (c.cp[i] !== i || c.co[i] !== 0) return false;
  for (let i = 0; i < 12; i++) if (c.ep[i] !== i || c.eo[i] !== 0) return false;
  return true;
}

function toFacelets(c) {
  const out = new Array(54);
  for (let i = 0; i < 6; i++) out[9 * i + 4] = FACES[i];
  for (let i = 0; i < 8; i++)
    for (let n = 0; n < 3; n++) out[CORNER_FACELET[i][(n + c.co[i]) % 3]] = CORNER_COLOR[c.cp[i]][n];
  for (let i = 0; i < 12; i++)
    for (let n = 0; n < 2; n++) out[EDGE_FACELET[i][(n + c.eo[i]) % 2]] = EDGE_COLOR[c.ep[i]][n];
  return out.join('');
}

// The cube a 54-letter facelet string names, or null when it names no cube.
function fromFacelets(s) {
  if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
  for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
  const c = newCube();
  const seenC = new Set();
  for (let i = 0; i < 8; i++) {
    let ori = 0;
    while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
    if (ori === 3) return null;
    const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
    const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
    const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
    if (j < 0 || seenC.has(j)) return null;
    seenC.add(j);
    c.cp[i] = j;
    c.co[i] = ori;
  }
  const seenE = new Set();
  for (let i = 0; i < 12; i++) {
    const a = s[EDGE_FACELET[i][0]];
    const b = s[EDGE_FACELET[i][1]];
    let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b);
    let o = 0;
    if (j < 0) {
      j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a);
      o = 1;
    }
    if (j < 0 || seenE.has(j)) return null;
    seenE.add(j);
    c.ep[i] = j;
    c.eo[i] = o;
  }
  if (toFacelets(c) !== s) return null;
  return c;
}

const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// ---------------------------------------------------------------- coordinates
const Cnk = (n, k) => {
  if (n < k) return 0;
  if (k > n / 2) k = n - k;
  let s = 1;
  for (let i = n, j = 1; i !== n - k; i--, j++) {
    s *= i;
    s /= j;
  }
  return s;
};
const factorial = (n) => {
  let r = 1;
  for (let i = 2; i <= n; i++) r *= i;
  return r;
};
const rotateLeft = (a, l, r) => {
  const t = a[l];
  for (let i = l; i < r; i++) a[i] = a[i + 1];
  a[r] = t;
};
const rotateRight = (a, l, r) => {
  const t = a[r];
  for (let i = r; i > l; i--) a[i] = a[i - 1];
  a[l] = t;
};

// Index of the positions of cubies start..end (corners if `corners`, else edges):
// combination rank * (maxOur+1)! + permutation rank. fromEnd ranks the combination
// from the far end (used for the slice edges FR..BR).
function permIndex(perm, start, end, fromEnd) {
  const corners = perm.length === 8;
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const our = new Array(maxOur + 1).fill(-1);
  let a = 0;
  let b = 0;
  let x = 0;
  if (fromEnd) {
    for (let j = maxAll; j >= 0; j--) {
      if (start <= perm[j] && perm[j] <= end) {
        a += Cnk(maxAll - j, x + 1);
        our[maxOur - x] = perm[j];
        x++;
      }
    }
  } else {
    for (let j = 0; j <= maxAll; j++) {
      if (start <= perm[j] && perm[j] <= end) {
        a += Cnk(j, x + 1);
        our[x] = perm[j];
        x++;
      }
    }
  }
  for (let j = maxOur; j >= 0; j--) {
    let k = 0;
    while (our[j] !== start + j) {
      rotateLeft(our, 0, j);
      k++;
    }
    b = (j + 1) * b + k;
  }
  return a * maxB + b;
}

// Inverse of permIndex: place cubies start..end, every other slot -1.
function permSet(perm, index, start, end, fromEnd) {
  const corners = perm.length === 8;
  const maxOur = end - start;
  const maxB = factorial(maxOur + 1);
  const maxAll = corners ? 7 : 11;
  const our = new Array(maxOur + 1);
  for (let i = 0; i <= maxOur; i++) our[i] = i + start;
  let b = index % maxB;
  let a = (index / maxB) | 0;
  for (let i = 0; i <= maxAll; i++) perm[i] = -1;
  for (let j = 1; j <= maxOur; j++) {
    let k = b % (j + 1);
    b = (b / (j + 1)) | 0;
    while (k > 0) {
      rotateRight(our, 0, j);
      k--;
    }
  }
  let x = maxOur;
  if (fromEnd) {
    for (let j = 0; j <= maxAll; j++) {
      const cc = Cnk(maxAll - j, x + 1);
      if (a - cc >= 0) {
        perm[j] = our[maxOur - x];
        a -= cc;
        x--;
      }
    }
  } else {
    for (let j = maxAll; j >= 0; j--) {
      const cc = Cnk(j, x + 1);
      if (a - cc >= 0) {
        perm[j] = our[x];
        a -= cc;
        x--;
      }
    }
  }
}

const twistOf = (c) => {
  let v = 0;
  for (let i = 0; i <= 6; i++) v = 3 * v + c.co[i];
  return v;
};
const twistSet = (c, twist) => {
  let parity = 0;
  for (let i = 6; i >= 0; i--) {
    const ori = twist % 3;
    twist = (twist / 3) | 0;
    c.co[i] = ori;
    parity += ori;
  }
  c.co[7] = (3 - (parity % 3)) % 3;
};
const flipOf = (c) => {
  let v = 0;
  for (let i = 0; i <= 10; i++) v = 2 * v + c.eo[i];
  return v;
};
const flipSet = (c, flip) => {
  let parity = 0;
  for (let i = 10; i >= 0; i--) {
    const ori = flip % 2;
    flip = (flip / 2) | 0;
    c.eo[i] = ori;
    parity += ori;
  }
  c.eo[11] = (2 - (parity % 2)) % 2;
};

const cornerParity = (c) => {
  let s = 0;
  for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (c.cp[j] > c.cp[i]) s++;
  return s % 2;
};

// ---------------------------------------------------------------- tables
const N_TWIST = 2187;
const N_FLIP = 2048;
const N_FRTOBR = 11880; // slice (495) * slice-perm (24)
const N_SLICE = 495;
const N_SLICE2 = 24;
const N_URFTODLF = 20160;
const N_URTODF = 20160;
const N_URTOUL = 1320;
const N_UBTODF = 1320;

const PARITY_MOVE = [
  [1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1],
  [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
];
// Phase 2's moves: U, U2, U', R2, F2, D, D2, D', L2, B2.
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16];
const IN_MOVES2 = new Uint8Array(18);
for (const m of MOVES2) IN_MOVES2[m] = 1;

// Moves allowed after a move of face `last` (no face twice running; opposite faces
// only in the order U D, R L, F B). last = 6 means "no previous move".
const NEXT1 = [];
const NEXT2 = [];
for (let last = 0; last <= 6; last++) {
  const a = [];
  const b = [];
  for (let face = 0; face < 6; face++) {
    if (last === 6 || (face !== last && face !== last - 3)) {
      for (let p = 0; p < 3; p++) a.push(face * 3 + p);
    }
  }
  for (const m of MOVES2) {
    if (last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3)) b.push(m);
  }
  NEXT1.push(Int8Array.from(a));
  NEXT2.push(Int8Array.from(b));
}

// Move table for one coordinate: table[index * 18 + move] = index after the move.
function buildMoveTable(size, get, set, corners) {
  const table = new Int32Array(size * 18);
  const c = newCube();
  for (let i = 0; i < size; i++) {
    set(c, i);
    for (let face = 0; face < 6; face++) {
      for (let k = 0; k < 3; k++) {
        if (corners) cornerMultiply(c, BASIC[face]);
        else edgeMultiply(c, BASIC[face]);
        table[i * 18 + face * 3 + k] = get(c);
      }
      if (corners) cornerMultiply(c, BASIC[face]);
      else edgeMultiply(c, BASIC[face]);
    }
  }
  return table;
}

// Breadth-first pruning table: dist[state] = fewest `moves` to reach state 0.
function buildPruningTable(size, moves, next) {
  const dist = new Uint8Array(size).fill(255);
  const queue = new Int32Array(size);
  dist[0] = 0;
  queue[0] = 0;
  let head = 0;
  let tail = 1;
  while (head < tail) {
    const i = queue[head++];
    const d = dist[i] + 1;
    for (let k = 0; k < moves.length; k++) {
      const j = next(i, moves[k]);
      if (dist[j] === 255) {
        dist[j] = d;
        queue[tail++] = j;
      }
    }
  }
  return dist;
}

const T = {};
function initTables() {
  if (T.ready) return;
  T.twist = buildMoveTable(N_TWIST, twistOf, twistSet, true);
  T.flip = buildMoveTable(N_FLIP, flipOf, flipSet, false);
  T.frtoBR = buildMoveTable(N_FRTOBR, (c) => permIndex(c.ep, 8, 11, true), (c, v) => permSet(c.ep, v, 8, 11, true), false);
  T.urfToDlf = buildMoveTable(N_URFTODLF, (c) => permIndex(c.cp, 0, 5, false), (c, v) => permSet(c.cp, v, 0, 5, false), true);
  T.urToDf = buildMoveTable(N_URTODF, (c) => permIndex(c.ep, 0, 5, false), (c, v) => permSet(c.ep, v, 0, 5, false), false);
  T.urToUl = buildMoveTable(N_URTOUL, (c) => permIndex(c.ep, 0, 2, false), (c, v) => permSet(c.ep, v, 0, 2, false), false);
  T.ubToDf = buildMoveTable(N_UBTODF, (c) => permIndex(c.ep, 3, 5, false), (c, v) => permSet(c.ep, v, 3, 5, false), false);

  // Merge URtoUL + UBtoDF into URtoDF. After phase 1 the three UR/UF/UL edges (and
  // the three UB/DR/DF edges) sit in the eight U/D slots, so each coordinate is
  // under 336 there (combination rank at most 55); the table only needs that range.
  T.merge = new Int32Array(336 * 336);
  const a = newCube();
  const b = newCube();
  for (let x = 0; x < 336; x++) {
    for (let y = 0; y < 336; y++) {
      permSet(a.ep, x, 0, 2, false);
      permSet(b.ep, y, 3, 5, false);
      let v = 0;
      for (let i = 0; i < 8; i++) {
        if (a.ep[i] !== -1) {
          if (b.ep[i] !== -1) {
            v = -1;
            break;
          }
          b.ep[i] = a.ep[i];
        }
      }
      T.merge[x * 336 + y] = v === -1 ? -1 : permIndex(b.ep, 0, 5, false);
    }
  }

  const all18 = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17];
  // Phase-1 pruning: (slice, twist) and (slice, flip). The slice of a move is the
  // FRtoBR table read at the slice's representative (permutation 0).
  T.sliceTwist = buildPruningTable(N_SLICE * N_TWIST, all18, (i, m) => {
    const slice = i % N_SLICE;
    const twist = (i / N_SLICE) | 0;
    return T.twist[twist * 18 + m] * N_SLICE + ((T.frtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  T.sliceFlip = buildPruningTable(N_SLICE * N_FLIP, all18, (i, m) => {
    const slice = i % N_SLICE;
    const flip = (i / N_SLICE) | 0;
    return T.flip[flip * 18 + m] * N_SLICE + ((T.frtoBR[slice * 24 * 18 + m] / 24) | 0);
  });
  // Slice-only move table: sliceMove[slice * 18 + m] = slice after the move
  // (the combination part of the FRtoBR table read at permutation 0).
  T.sliceMove = new Int16Array(N_SLICE * 18);
  for (let sl = 0; sl < N_SLICE; sl++)
    for (let m = 0; m < 18; m++) T.sliceMove[sl * 18 + m] = (T.frtoBR[sl * 24 * 18 + m] / 24) | 0;
  // (twist, flip) pruning table: exact distance in the (twist, flip) projection,
  // a third lower bound for phase 1 alongside (slice, twist) and (slice, flip).
  // 2187 * 2048 states; built by BFS from the twist/flip move tables.
  const N_TF = N_TWIST * N_FLIP;
  const tfDist = new Uint8Array(N_TF).fill(255);
  const q = new Int32Array(N_TF);
  tfDist[0] = 0;
  q[0] = 0;
  let qh = 0, qt = 1;
  while (qh < qt) {
    const idx = q[qh++];
    const tw = (idx / N_FLIP) | 0;
    const fl = idx % N_FLIP;
    const d = tfDist[idx] + 1;
    for (let m = 0; m < 18; m++) {
      const j = T.twist[tw * 18 + m] * N_FLIP + T.flip[fl * 18 + m];
      if (tfDist[j] === 255) {
        tfDist[j] = d;
        q[qt++] = j;
      }
    }
  }
  T.twistFlip = tfDist;
  // Phase-2 pruning: (slice-perm, corner-perm, parity) and (slice-perm, edge-perm,
  // parity). In phase 2 the slice edges never leave the slice, so the FRtoBR
  // coordinate is just its permutation (combination 0).
  T.sliceUrfToDlfParity = buildPruningTable(N_SLICE2 * N_URFTODLF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const cc = (i / 2 / N_SLICE2) | 0;
    return (T.urfToDlf[cc * 18 + m] * N_SLICE2 + T.frtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.sliceUrToDfParity = buildPruningTable(N_SLICE2 * N_URTODF * 2, MOVES2, (i, m) => {
    const parity = i % 2;
    const slice = ((i / 2) | 0) % N_SLICE2;
    const cc = (i / 2 / N_SLICE2) | 0;
    return (T.urToDf[cc * 18 + m] * N_SLICE2 + T.frtoBR[slice * 18 + m]) * 2 + PARITY_MOVE[parity][m];
  });
  T.ready = true;
}

// ---------------------------------------------------------------- search
// Iterative-deepening two-phase search. Finds the shortest solution of at most
// maxLength moves it can within `nodes` search nodes, then keeps looking for
// shorter ones until the budget is spent. Returns {moves, nodes} (moves null
// when nothing fits maxLength inside the budget). Deterministic: node-counted.
function solve(cube, maxLength, nodes) {
  initTables();
  const flip0 = flipOf(cube);
  const twist0 = twistOf(cube);
  const frtobr0 = permIndex(cube.ep, 8, 11, true);
  const slice0 = (frtobr0 / 24) | 0;
  const parity0 = cornerParity(cube);
  const urftodlf0 = permIndex(cube.cp, 0, 5, false);
  const urtoul0 = permIndex(cube.ep, 0, 2, false);
  const ubtodf0 = permIndex(cube.ep, 3, 5, false);

  const path = new Int8Array(64);
  let best = null;
  let bestLen = maxLength + 1;
  let spent = 0;
  let stop = false;

  const sliceFlipT = T.sliceFlip, sliceTwistT = T.sliceTwist, twistFlipT = T.twistFlip;
  const flipT = T.flip, twistT = T.twist, sliceMoveT = T.sliceMove, frtoBRT = T.frtoBR;
  const urToDfT = T.urToDf, urfToDlfT = T.urfToDlf, urToUlT = T.urToUl, ubToDfT = T.ubToDf;
  const sliceUrfT = T.sliceUrfToDlfParity, sliceUrT = T.sliceUrToDfParity, mergeT = T.merge;
  // Phase-1 distance lower bound: max of the three 2-coordinate projections.
  // The (twist, flip) lookup is skipped when the other two already prune.
  const dist1 = (flip, twist, slice, togo) => {
    const a = sliceFlipT[N_SLICE * flip + slice];
    const b = sliceTwistT[N_SLICE * twist + slice];
    let d = a > b ? a : b;
    if (d > togo) return d;
    const c = twistFlipT[twist * N_FLIP + flip];
    return c > d ? c : d;
  };
  const dist2 = (urtodf, urftodlf, slice, parity) => {
    const a = sliceUrT[(N_SLICE2 * urtodf + slice) * 2 + parity];
    const b = sliceUrfT[(N_SLICE2 * urftodlf + slice) * 2 + parity];
    return a > b ? a : b;
  };

  // Phase-2 children are likewise tried lowest-bound first (their dist2), so a
  // short completion is found before the search burns its budget on long ones.
  const kids2ByDepth = Array.from({ length: 64 }, () => new Int16Array(10));
  function phase2(depth, togo, urtodf, urftodlf, slice, parity, last) {
    if (++spent > nodes) {
      stop = true;
      return false;
    }
    if (togo === 0) return dist2(urtodf, urftodlf, slice, parity) === 0;
    if (dist2(urtodf, urftodlf, slice, parity) > togo) return false;
    const next = NEXT2[last];
    const kids = kids2ByDepth[depth];
    let nk = 0;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      const d = dist2(urToDfT[urtodf * 18 + m], urfToDlfT[urftodlf * 18 + m], frtoBRT[slice * 18 + m], PARITY_MOVE[parity][m]);
      if (d > togo - 1) continue;
      kids[nk++] = (d << 5) | m;
    }
    for (let i = 1; i < nk; i++) {
      const v = kids[i];
      let j = i - 1;
      while (j >= 0 && kids[j] > v) {
        kids[j + 1] = kids[j];
        j--;
      }
      kids[j + 1] = v;
    }
    for (let k = 0; k < nk; k++) {
      const m = kids[k] & 31;
      path[depth] = m;
      if (
        phase2(
          depth + 1,
          togo - 1,
          urToDfT[urtodf * 18 + m],
          urfToDlfT[urftodlf * 18 + m],
          frtoBRT[slice * 18 + m],
          PARITY_MOVE[parity][m],
          (m / 3) | 0,
        )
      )
        return true;
      if (stop) return false;
    }
    return false;
  }

  function startPhase2(d1) {
    let urftodlf = urftodlf0;
    let frtobr = frtobr0;
    let parity = parity0;
    let urtoul = urtoul0;
    let ubtodf = ubtodf0;
    for (let i = 0; i < d1; i++) {
      const m = path[i];
      urftodlf = urfToDlfT[urftodlf * 18 + m];
      frtobr = frtoBRT[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m];
      urtoul = urToUlT[urtoul * 18 + m];
      ubtodf = ubToDfT[ubtodf * 18 + m];
    }
    const urtodf = mergeT[urtoul * 336 + ubtodf];
    const slice = frtobr % N_SLICE2;
    const last = d1 === 0 ? 6 : (path[d1 - 1] / 3) | 0;
    const d2min = dist2(urtodf, urftodlf, slice, parity);
    for (let d2 = d2min; d1 + d2 < bestLen; d2++) {
      if (phase2(d1, d2, urtodf, urftodlf, slice, parity, last)) {
        best = Array.from(path.subarray(0, d1 + d2));
        bestLen = d1 + d2;
        return;
      }
      if (stop) return;
    }
  }

  // Worst-first child ordering: at each node, recurse into the HIGHEST-bound
  // surviving child first. The pruning bound (max of the three pair tables) is
  // weakest exactly where the shortest solutions hide: a short solution's
  // phase-1 prefix runs through states the bound rates as far from the
  // subgroup, so best-first order spends its whole budget on the broad
  // low-bound frontier and never reaches those deep prefixes. Worst-first
  // dives straight into them: measured on the practice set, 696878 -> 721673
  // at 145M nodes/cube (i004 20 -> 15 moves, d1=14 d2=1; only i008 costs a
  // move, 18 -> 19) — but 145M runs ~64s locally, past the 60s wall budget,
  // so grade-local times out and the entry would score nothing. At 100M
  // nodes/cube the run is ~44s and scores 715194 (i004 keeps its 15 moves;
  // i005 stays at 19 instead of the 18 that 145M found).
  // The order is deterministic (bound, then move number), and the node counter
  // still ticks once per child considered, so the budget and determinism are
  // unchanged.
  const kidsByDepth = Array.from({ length: 64 }, () => new Int16Array(18));
  function phase1(depth, togo, flip, twist, slice, last, bound) {
    if (togo === 0) {
      if (bound === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth);
      return;
    }
    const next = NEXT1[last];
    const rem = togo - 1;
    const fBase = flip * 18;
    const tBase = twist * 18;
    const sBase = slice * 18;
    const kids = kidsByDepth[depth];
    let nk = 0;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      if (++spent > nodes) {
        stop = true;
        return;
      }
      const flip2 = flipT[fBase + m];
      const twist2 = twistT[tBase + m];
      const slice2 = sliceMoveT[sBase + m];
      const a = sliceFlipT[N_SLICE * flip2 + slice2];
      if (a > rem) continue;
      const b = sliceTwistT[N_SLICE * twist2 + slice2];
      if (b > rem) continue;
      let d = a > b ? a : b;
      const c = twistFlipT[twist2 * N_FLIP + flip2];
      if (c > d) d = c;
      if (d > rem) continue;
      kids[nk++] = (d << 5) | m;
    }
    // Insertion sort by (bound, move): at most 18 children, already near-ordered.
    for (let i = 1; i < nk; i++) {
      const v = kids[i];
      let j = i - 1;
      while (j >= 0 && kids[j] > v) {
        kids[j + 1] = kids[j];
        j--;
      }
      kids[j + 1] = v;
    }
    for (let k = nk - 1; k >= 0; k--) {
      const m = kids[k] & 31;
      const d = kids[k] >> 5;
      path[depth] = m;
      phase1(depth + 1, rem, flipT[fBase + m], twistT[tBase + m], sliceMoveT[sBase + m], (m / 3) | 0, d);
      if (stop) return;
    }
  }

  for (let d1 = 0; d1 < bestLen && !stop; d1++) {
    const b0 = dist1(flip0, twist0, slice0, d1);
    if (b0 > d1) continue;
    if (++spent > nodes) {
      stop = true;
      break;
    }
    phase1(0, d1, flip0, twist0, slice0, 6, b0);
  }
  return { moves: best, nodes: spent };
}

// ---------------------------------------------------------------- axis rotation
// A whole-cube rotation permutes facelets. Geometry from the code's own
// facelet tables: each facelet has a cubie position and a sticker normal.
// DIR: x R+/L-, y U+/D-, z F+/B-.
const DIR3 = { U: [0, 1, 0], D: [0, -1, 0], R: [1, 0, 0], L: [-1, 0, 0], F: [0, 0, 1], B: [0, 0, -1] };
const CORNER_POS3 = [[1, 1, 1], [-1, 1, 1], [-1, 1, -1], [1, 1, -1], [1, -1, 1], [-1, -1, 1], [-1, -1, -1], [1, -1, -1]];
const EDGE_POS3 = [[1, 1, 0], [0, 1, 1], [-1, 1, 0], [0, 1, -1], [1, -1, 0], [0, -1, 1], [-1, -1, 0], [0, -1, -1], [1, 0, 1], [-1, 0, 1], [-1, 0, -1], [1, 0, -1]];
const FACELET_GEOM = (() => {
  const g = new Array(54);
  for (let i = 0; i < 8; i++) for (let n = 0; n < 3; n++) g[CORNER_FACELET[i][n]] = [CORNER_POS3[i], DIR3[CORNER_COLOR[i][n]]];
  for (let i = 0; i < 12; i++) for (let n = 0; n < 2; n++) g[EDGE_FACELET[i][n]] = [EDGE_POS3[i], DIR3[EDGE_COLOR[i][n]]];
  for (let f = 0; f < 6; f++) g[9 * f + 4] = [DIR3[FACES[f]], DIR3[FACES[f]]];
  return g;
})();
const key3 = (v) => v.join(',');
function rotationPerm(R) {
  const byKey = new Map();
  for (let i = 0; i < 54; i++) byKey.set(key3(FACELET_GEOM[i][0]) + '|' + key3(FACELET_GEOM[i][1]), i);
  const P = new Array(54);
  for (let i = 0; i < 54; i++) {
    const [p, n] = FACELET_GEOM[i];
    P[i] = byKey.get(key3(R(p)) + '|' + key3(R(n)));
  }
  return P;
}
const ROT_ID = (v) => v.slice();
// Rx^-1: (x,y,z)->(x,z,-y): F->U, U->B, B->D, D->F. Phase-1 axis becomes F/B.
const ROT_F = (v) => [v[0], v[2], -v[1]];
// Rz: (x,y,z)->(-y,x,z): R->U, U->L, L->D, D->R. Phase-1 axis becomes R/L.
const ROT_R = (v) => [-v[1], v[0], v[2]];
function makeAxis(R) {
  const P = rotationPerm(R);
  const faceMap = new Array(6); // original face f -> rotated face g
  for (let f = 0; f < 6; f++) faceMap[f] = ((P[9 * f + 4] - 4) / 9) | 0;
  const invFace = new Array(6); // rotated face g -> original face f
  for (let f = 0; f < 6; f++) invFace[faceMap[f]] = f;
  // Color relabeling: a sticker of old color f sits, after rotation, on a face
  // whose center is f's image; the Kociemba string needs centers to match face
  // names, so old color f is renamed to faceMap[f]'s letter.
  const sigma = faceMap.map((g) => FACES[g]);
  return { P, invFace, sigma };
}
const AXES = [makeAxis(ROT_ID), makeAxis(ROT_F), makeAxis(ROT_R)];
function rotateString(s, ax) {
  const out = new Array(54);
  for (let i = 0; i < 54; i++) out[ax.P[i]] = ax.sigma[FACE_OF[s[i]]];
  return out.join('');
}

// The inverse cube: undoing a cube's scramble. If moves m solve the inverse
// cube, the reversed moves with each turn inverted solve the original — the
// two-phase search on the inverse explores a genuinely different prefix tree
// from the search on the cube itself, so it finds shorter solutions on some
// cubes (measured on the practice set: i002 19->17, i006 20->19, i007 20->19,
// i010 19->17 at a 5M-node budget).
function inverseCube(c) {
  const inv = newCube();
  for (let i = 0; i < 8; i++) {
    inv.cp[c.cp[i]] = i;
    inv.co[c.cp[i]] = (3 - c.co[i]) % 3;
  }
  for (let i = 0; i < 12; i++) {
    inv.ep[c.ep[i]] = i;
    inv.eo[c.ep[i]] = c.eo[i];
  }
  return inv;
}
const INV_POW = [2, 1, 0]; // quarter -> counter-quarter, half -> half, counter -> quarter
function inverseMoves(moves) {
  return moves.map((m) => ((m / 3) | 0) * 3 + INV_POW[m % 3]).reverse();
}

// ---------------------------------------------------------------- driver
// Three-axis two-phase search, each axis also tried on the inverse cube.
// The phase-1 subgroup is tied to the U/D axis, so the same cube searched
// with F/B or R/L as the phase-1 axis explores a genuinely different prefix
// tree and finds shorter solutions on some cubes: at equal 45M-node total
// budget, single-axis scores 680471 on the practice set while 3-axis (15M
// each) scores 715984 (i003 19->16, i005 19->17). Solving the inverse cube
// is a second, independent diversification: a solution for the inverse,
// reversed and inverted move by move, solves the original, and the inverse
// search finds i002 19->17, i006 20->19, i007 20->19, i010 19->17.
// Budgets are split unevenly because the identity axis needs a deep budget
// to reach i004's 15-move solution (d1=14, d2=1): it appears at 80M nodes
// (70M still gives 20) but not at 60M. Split 80M / 5M / 5M / 5M / 5M / 5M
// (105M total, same as round 6) scores 781084 in ~33s wall: moves
// [16,17,16,15,17,19,19,19,19,17]. The other 21 orientations were tried at
// 5M each, forward and inverse, on the practice set and found nothing
// better than the six searches below, so they are not run. Every axis
// solution is replayed on the original cube before it is kept, so a wrong
// move mapping can only cost a cube, never ship a wrong answer.
// Node-counted, so deterministic.
const SEARCHES = [
  { axis: 0, inv: false, budget: 80000000 },
  { axis: 1, inv: false, budget: 5000000 },
  { axis: 2, inv: false, budget: 5000000 },
  { axis: 1, inv: true, budget: 5000000 },
  { axis: 2, inv: true, budget: 5000000 },
  { axis: 0, inv: true, budget: 5000000 },
];

const INPUT_DIR = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const OUTPUT_DIR = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

initTables();
for (const id of readdirSync(INPUT_DIR).sort()) {
  const text = readFileSync(join(INPUT_DIR, id, 'cube.txt'), 'utf8').trim();
  const cube = fromFacelets(text);
  if (cube === null) throw new Error(`${id}/cube.txt names no cube`);
  let moves = null;
  for (const s of SEARCHES) {
    const ax = AXES[s.axis];
    const c2 = s.axis === 0 ? cube : fromFacelets(rotateString(text, ax));
    if (c2 === null) throw new Error(`${id}: rotated cube invalid (axis ${s.axis})`);
    const target = s.inv ? inverseCube(c2) : c2;
    const r = solve(target, 20, s.budget);
    if (r.moves !== null) {
      let m = s.inv ? inverseMoves(r.moves) : r.moves;
      if (s.axis !== 0) m = m.map((mm) => ax.invFace[(mm / 3) | 0] * 3 + (mm % 3));
      const check = fromFacelets(text);
      applyMoves(check, m);
      if (!isSolved(check)) throw new Error(`${id}: axis ${s.axis}${s.inv ? ' inverse' : ''} solution does not verify`);
      if (moves === null || m.length < moves.length) moves = m;
    }
  }
  if (moves === null) {
    // Fallback: first solution of at most 22 moves, the way the house baseline
    // searches (it always finds one). Never leave an instance unanswered.
    const retry = solve(cube, 22, 20000000);
    if (retry.moves !== null) moves = retry.moves;
  }
  if (moves === null) moves = [];
  // Verify by replaying the solution on the cube before writing anything.
  const check = fromFacelets(text);
  applyMoves(check, moves);
  if (!isSolved(check)) moves = [];
  mkdirSync(join(OUTPUT_DIR, id), { recursive: true });
  writeFileSync(join(OUTPUT_DIR, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
