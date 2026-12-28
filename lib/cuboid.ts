// 5학년 2학기 「직육면체」 단원용 계산
//  - 직육면체 모델: 꼭짓점 ㄱ~ㅇ, 면 6, 모서리 12 (평행·수직·같은 길이)
//  - 겨냥도: 보는 방향에 따라 보이는/보이지 않는 면·모서리·꼭짓점
//  - 전개도: 정육면체 전개도 11가지, 직육면체 크기에 맞춘 배치, 접기 변환,
//    접었을 때 만나는 점·겹치는 선분·평행한 면, 그린 전개도 판정
//  - 확인 문제 만들기
import { V3, v, rotate, rotateAboutAxis, foldsToCube } from "./solid3d";

// ===== 직육면체 모델 =====
export type Axis = 0 | 1 | 2; // 0: x(가로) · 1: y(높이) · 2: z(세로, 앞뒤)
export type Dims = { a: number; b: number; c: number }; // a 가로 · b 세로 · c 높이 (cm)
export const axisLen = (d: Dims, ax: Axis) => (ax === 0 ? d.a : ax === 1 ? d.c : d.b);
export const AXIS_WORD = ["가로", "높이", "세로"] as const;
export const isCubeDims = (d: Dims) => d.a === d.b && d.b === d.c;
// 받침에 맞는 조사: josa("면", "은", "는") → "면은", josa("모서리", "은", "는") → "모서리는"
export function josa(word: string, withB: string, withoutB: string): string {
  const ch = word.trim().slice(-1);
  const code = ch.charCodeAt(0);
  let has = true;
  if (code >= 0xac00 && code <= 0xd7a3) has = (code - 0xac00) % 28 !== 0;
  else if (code >= 0x3131 && code <= 0x314e) has = true; // 자음 이름(기역·니은…)은 모두 받침이 있어요
  else if (/[0-9]/.test(ch)) has = "013678".includes(ch);
  return word + (has ? withB : withoutB);
}

// 위 ㄱㄴㄷㄹ(앞왼·앞오·뒤오·뒤왼), 아래 ㅁㅂㅅㅇ(같은 순서) — 직육면체 ㄱㄴㄷㄹ-ㅁㅂㅅㅇ
export const VNAMES = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ"];
const VSIGN: [number, number, number][] = [
  [-1, 1, 1],
  [1, 1, 1],
  [1, 1, -1],
  [-1, 1, -1],
  [-1, -1, 1],
  [1, -1, 1],
  [1, -1, -1],
  [-1, -1, -1],
];
export function cuboidVerts(d: Dims): V3[] {
  return VSIGN.map(([x, y, z]) => v((x * d.a) / 2, (y * d.c) / 2, (z * d.b) / 2));
}

// 꼭짓점 순환을 '가장 앞 글자부터, 더 앞 글자 이웃 쪽으로' 읽은 이름 (면 ㄱㄴㄷㄹ, 면 ㄴㄷㅅㅂ …)
export function cycleName(vi: number[], names: string[]): string {
  const n = vi.length;
  let s = 0;
  for (let i = 1; i < n; i++) if (vi[i] < vi[s]) s = i;
  const dir = vi[(s + 1) % n] < vi[(s - 1 + n) % n] ? 1 : -1;
  return Array.from({ length: n }, (_, t) => names[vi[(((s + dir * t) % n) + n) % n]]).join("");
}

export type FaceKey = "top" | "bottom" | "front" | "back" | "right" | "left";
export type CFace = { key: FaceKey; label: string; axis: Axis; sign: 1 | -1; vi: number[]; name: string };
const RAW_FACES: Omit<CFace, "name">[] = [
  { key: "top", label: "위", axis: 1, sign: 1, vi: [0, 1, 2, 3] },
  { key: "bottom", label: "아래", axis: 1, sign: -1, vi: [4, 5, 6, 7] },
  { key: "front", label: "앞", axis: 2, sign: 1, vi: [0, 1, 5, 4] },
  { key: "back", label: "뒤", axis: 2, sign: -1, vi: [3, 2, 6, 7] },
  { key: "right", label: "오른쪽", axis: 0, sign: 1, vi: [1, 2, 6, 5] },
  { key: "left", label: "왼쪽", axis: 0, sign: -1, vi: [0, 3, 7, 4] },
];
export const CFACES: CFace[] = RAW_FACES.map((f) => ({ ...f, name: cycleName(f.vi, VNAMES) }));

export type CEdge = { i: number; j: number; axis: Axis; name: string; faces: number[] };
const RAW_EDGES: [number, number, Axis][] = [
  [0, 1, 0], [1, 2, 2], [2, 3, 0], [0, 3, 2],
  [4, 5, 0], [5, 6, 2], [6, 7, 0], [4, 7, 2],
  [0, 4, 1], [1, 5, 1], [2, 6, 1], [3, 7, 1],
];
export const CEDGES: CEdge[] = RAW_EDGES.map(([i, j, axis]) => ({
  i,
  j,
  axis,
  name: VNAMES[i] + VNAMES[j],
  faces: CFACES.map((f, fi) => (f.vi.includes(i) && f.vi.includes(j) ? fi : -1)).filter((x) => x >= 0),
}));
export const VERT_FACES: number[][] = VNAMES.map((_, vi) => CFACES.map((f, fi) => (f.vi.includes(vi) ? fi : -1)).filter((x) => x >= 0));
export const VERT_EDGES: number[][] = VNAMES.map((_, vi) => CEDGES.map((e, ei) => (e.i === vi || e.j === vi ? ei : -1)).filter((x) => x >= 0));

export const faceNormal = (f: CFace): V3 => v(f.axis === 0 ? f.sign : 0, f.axis === 1 ? f.sign : 0, f.axis === 2 ? f.sign : 0);
export const parallelFace = (fi: number) => CFACES.findIndex((g, gi) => gi !== fi && g.axis === CFACES[fi].axis);
export const perpFaces = (fi: number) => CFACES.map((g, gi) => (g.axis !== CFACES[fi].axis ? gi : -1)).filter((x) => x >= 0);
export const sameLengthEdges = (ei: number) => CEDGES.map((e, k) => (k !== ei && e.axis === CEDGES[ei].axis ? k : -1)).filter((x) => x >= 0);
// 면의 두 변 길이 [가로쪽, 세로쪽] (면의 축이 아닌 두 축)
export function faceSides(d: Dims, fi: number): [number, number] {
  const ax = CFACES[fi].axis;
  const others = ([0, 1, 2] as Axis[]).filter((x) => x !== ax);
  return [axisLen(d, others[0]), axisLen(d, others[1])];
}

// 교과서 겨냥도처럼 '앞·오른쪽·위'가 보이는 방향
export const STD_VIEW = { yaw: -0.6, pitch: 0.48 };

export type Visibility = { face: boolean[]; edge: boolean[]; vert: boolean[] };
// 볼록한 입체라서: 면은 바깥 방향이 보는 사람 쪽이면 보이고, 모서리·꼭짓점은 붙은 면 중 하나라도 보이면 보여요
export function visibility(yaw: number, pitch: number): Visibility {
  const face = CFACES.map((f) => rotate(faceNormal(f), yaw, pitch).z > 1e-6);
  const edge = CEDGES.map((e) => e.faces.some((fi) => face[fi]));
  const vert = VERT_FACES.map((fs) => fs.some((fi) => face[fi]));
  return { face, edge, vert };
}
export function visibleCounts(vis: Visibility) {
  const cnt = (arr: boolean[]) => arr.filter(Boolean).length;
  return {
    faces: [cnt(vis.face), vis.face.length - cnt(vis.face)],
    edges: [cnt(vis.edge), vis.edge.length - cnt(vis.edge)],
    verts: [cnt(vis.vert), vis.vert.length - cnt(vis.vert)],
  };
}

// ===== 전개도 (정육면체 11가지 · 아닌 것) =====
export type Cell = [number, number];
const DIRS: [number, number][] = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const ck = (x: number, y: number) => `${x},${y}`;
export function normCells(cells: Cell[]): Cell[] {
  const mx = Math.min(...cells.map((c) => c[0]));
  const my = Math.min(...cells.map((c) => c[1]));
  return cells.map(([x, y]) => [x - mx, y - my] as Cell).sort((p, q) => p[1] - q[1] || p[0] - q[0]);
}
const cellsStr = (cells: Cell[]) => cells.map(([x, y]) => ck(x, y)).join(";");
// 돌리고 뒤집은 8가지 모양
export function cellVariants(cells: Cell[]): Cell[][] {
  const out: Cell[][] = [];
  let cur = cells;
  for (let r = 0; r < 4; r++) {
    cur = cur.map(([x, y]) => [-y, x] as Cell);
    out.push(normCells(cur));
    out.push(normCells(cur.map(([x, y]) => [-x, y] as Cell)));
  }
  return out;
}
export const canonicalCells = (cells: Cell[]) => cellVariants(cells).map(cellsStr).sort()[0];

function freePolyominoes(n: number): Cell[][] {
  let level = new Map<string, Cell[]>([[canonicalCells([[0, 0]]), [[0, 0]]]]);
  for (let k = 1; k < n; k++) {
    const next = new Map<string, Cell[]>();
    for (const cells of level.values()) {
      const set = new Set(cells.map(([x, y]) => ck(x, y)));
      for (const [x, y] of cells)
        for (const [dx, dy] of DIRS) {
          if (set.has(ck(x + dx, y + dy))) continue;
          const g: Cell[] = [...cells, [x + dx, y + dy]];
          const key = canonicalCells(g);
          if (!next.has(key)) next.set(key, normCells(g));
        }
    }
    level = next;
  }
  return [...level.values()];
}
const widthOf = (cells: Cell[]) => Math.max(...cells.map((c) => c[0])) + 1;
const heightOf = (cells: Cell[]) => Math.max(...cells.map((c) => c[1])) + 1;
export function maxRun(cells: Cell[]): number {
  const set = new Set(cells.map(([x, y]) => ck(x, y)));
  let best = 0;
  for (const [x, y] of cells) {
    if (set.has(ck(x - 1, y))) continue;
    let r = 1;
    while (set.has(ck(x + r, y))) r++;
    best = Math.max(best, r);
  }
  return best;
}
export function has2x2(cells: Cell[]): boolean {
  const set = new Set(cells.map(([x, y]) => ck(x, y)));
  return cells.some(([x, y]) => set.has(ck(x + 1, y)) && set.has(ck(x, y + 1)) && set.has(ck(x + 1, y + 1)));
}
// 보기 좋은 방향: 가로로 길게, 가장 긴 줄이 가로
function displayOrient(cells: Cell[]): Cell[] {
  const vs = cellVariants(cells).filter((c) => widthOf(c) >= heightOf(c));
  vs.sort((p, q) => maxRun(q) - maxRun(p) || (cellsStr(p) < cellsStr(q) ? -1 : 1));
  return vs[0];
}
const HEXOMINOES = freePolyominoes(6);
// 정육면체 전개도 11가지 (1-4-1형 6가지가 먼저)
export const CUBE_NETS: Cell[][] = HEXOMINOES.filter((c) => foldsToCube(c))
  .map(displayOrient)
  .sort((p, q) => maxRun(q) - maxRun(p) || (cellsStr(p) < cellsStr(q) ? -1 : 1));
// 전개도가 '아닌' 것 (네 칸이 정사각형으로 모인 것은 빼고, 헷갈리기 쉬운 모양 위주)
export const NOT_NETS: Cell[][] = HEXOMINOES.filter((c) => !foldsToCube(c) && !has2x2(c))
  .map(displayOrient)
  .sort((p, q) => maxRun(q) - maxRun(p) || (cellsStr(p) < cellsStr(q) ? -1 : 1))
  .slice(0, 6);

// ===== 전개도 배치·접기 =====
export type Side = "E" | "W" | "S" | "N";
export type Rect = { x: number; y: number; w: number; h: number };
export type NetFace = Rect & { parent: number; side: Side | null };
const EPS = 1e-6;

// 칸 모양(정육면체 전개도)을 직육면체 크기에 맞춰 직사각형으로 배치 — 밑면(가로×세로)을 기준으로 굴려 가며
// 이웃 면의 크기를 정해요. 겹치거나 꼭짓점이 어긋나면 null.
export function layoutCells(cells: Cell[], d: Dims): NetFace[] | null {
  const idx = new Map(cells.map((c, i) => [ck(c[0], c[1]), i]));
  const deg = cells.map(([x, y]) => DIRS.filter(([dx, dy]) => idx.has(ck(x + dx, y + dy))).length);
  let root = 0;
  cells.forEach((_, i) => {
    if (deg[i] > deg[root]) root = i;
  });
  type St = { ax: Axis; ay: Axis; nz: Axis };
  const st: (St | null)[] = cells.map(() => null);
  const out: (NetFace | null)[] = cells.map(() => null);
  st[root] = { ax: 0, ay: 2, nz: 1 };
  out[root] = { x: 0, y: 0, w: d.a, h: d.b, parent: -1, side: null };
  const q = [root];
  while (q.length) {
    const i = q.shift()!;
    const p = out[i]!;
    const s = st[i]!;
    const [cx, cy] = cells[i];
    const moves: [number, number, Side][] = [
      [1, 0, "E"],
      [-1, 0, "W"],
      [0, 1, "S"],
      [0, -1, "N"],
    ];
    for (const [dx, dy, side] of moves) {
      const j = idx.get(ck(cx + dx, cy + dy));
      if (j == null || out[j]) continue;
      const ns: St = side === "E" || side === "W" ? { ax: s.nz, ay: s.ay, nz: s.ax } : { ax: s.ax, ay: s.nz, nz: s.ay };
      const w = axisLen(d, ns.ax);
      const h = axisLen(d, ns.ay);
      const x = side === "E" ? p.x + p.w : side === "W" ? p.x - w : p.x;
      const y = side === "S" ? p.y + p.h : side === "N" ? p.y - h : p.y;
      st[j] = ns;
      out[j] = { x, y, w, h, parent: i, side };
      q.push(j);
    }
  }
  if (out.some((f) => !f)) return null;
  const faces = normalizeRects(out as NetFace[]);
  return cleanLayout(faces) ? faces : null;
}
function normalizeRects<T extends Rect>(rs: T[]): T[] {
  const mx = Math.min(...rs.map((r) => r.x));
  const my = Math.min(...rs.map((r) => r.y));
  return rs.map((r) => ({ ...r, x: r.x - mx, y: r.y - my }));
}
export const rectCorners = (r: Rect) => [
  { x: r.x, y: r.y },
  { x: r.x + r.w, y: r.y },
  { x: r.x + r.w, y: r.y + r.h },
  { x: r.x, y: r.y + r.h },
];
export function rectsOverlap(p: Rect, q: Rect): boolean {
  const ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
  const oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
  return ox > EPS && oy > EPS;
}
// 겹침 없고, 한 면의 꼭짓점이 다른 면의 변 '가운데'에 닿지 않는 깔끔한 배치인지
export function cleanLayout(faces: Rect[]): boolean {
  for (let i = 0; i < faces.length; i++)
    for (let j = i + 1; j < faces.length; j++) if (rectsOverlap(faces[i], faces[j])) return false;
  for (let i = 0; i < faces.length; i++)
    for (const p of rectCorners(faces[i]))
      for (let j = 0; j < faces.length; j++) {
        if (j === i) continue;
        const r = faces[j];
        const onV = (Math.abs(p.x - r.x) < EPS || Math.abs(p.x - r.x - r.w) < EPS) && p.y > r.y + EPS && p.y < r.y + r.h - EPS;
        const onH = (Math.abs(p.y - r.y) < EPS || Math.abs(p.y - r.y - r.h) < EPS) && p.x > r.x + EPS && p.x < r.x + r.w - EPS;
        if (onV || onH) return false;
      }
  return true;
}

// 그린 면(직사각형)들로 접는 순서(나무 모양) 만들기 — 변 전체가 꼭 맞게 붙은 면끼리 접는 선
export function rectsToNet(rects: Rect[]): { faces: NetFace[]; connected: boolean } {
  const n = rects.length;
  const adj: { j: number; side: Side }[][] = rects.map(() => []);
  const eq = (a: number, b: number) => Math.abs(a - b) < EPS;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const p = rects[i];
      const q = rects[j];
      if (eq(p.x + p.w, q.x) && eq(p.y, q.y) && eq(p.h, q.h)) adj[i].push({ j, side: "E" });
      if (eq(q.x + q.w, p.x) && eq(p.y, q.y) && eq(p.h, q.h)) adj[i].push({ j, side: "W" });
      if (eq(p.y + p.h, q.y) && eq(p.x, q.x) && eq(p.w, q.w)) adj[i].push({ j, side: "S" });
      if (eq(q.y + q.h, p.y) && eq(p.x, q.x) && eq(p.w, q.w)) adj[i].push({ j, side: "N" });
    }
  let root = 0;
  rects.forEach((_, i) => {
    if (adj[i].length > adj[root].length) root = i;
  });
  const faces: NetFace[] = rects.map((r) => ({ ...r, parent: -2, side: null }));
  if (!n) return { faces, connected: false };
  faces[root].parent = -1;
  const q = [root];
  while (q.length) {
    const i = q.shift()!;
    for (const { j, side } of adj[i]) {
      if (faces[j].parent !== -2) continue;
      faces[j].parent = i;
      faces[j].side = side;
      q.push(j);
    }
  }
  return { faces, connected: faces.every((f) => f.parent !== -2) };
}

// 접는 선(이 면이 부모 면에 붙은 변)과 회전축 — 종이(가로 x, 아래쪽 z) 위의 면을 이 축으로 돌려요
function hingeOf(f: NetFace): { p: V3; k: V3 } {
  switch (f.side) {
    case "E":
      return { p: v(f.x, 0, 0), k: v(0, 0, 1) };
    case "W":
      return { p: v(f.x + f.w, 0, 0), k: v(0, 0, -1) };
    case "S":
      return { p: v(0, 0, f.y), k: v(-1, 0, 0) };
    default:
      return { p: v(0, 0, f.y + f.h), k: v(1, 0, 0) };
  }
}
export function hingeSegment(f: NetFace): [{ x: number; y: number }, { x: number; y: number }] | null {
  switch (f.side) {
    case "E":
      return [{ x: f.x, y: f.y }, { x: f.x, y: f.y + f.h }];
    case "W":
      return [{ x: f.x + f.w, y: f.y }, { x: f.x + f.w, y: f.y + f.h }];
    case "S":
      return [{ x: f.x, y: f.y }, { x: f.x + f.w, y: f.y }];
    case "N":
      return [{ x: f.x, y: f.y + f.h }, { x: f.x + f.w, y: f.y + f.h }];
    default:
      return null;
  }
}
// t: 0 = 펼침, 1 = 다 접음 (모든 접는 선을 90°×t). 안쪽 면부터 차례로 돌려요
// t가 배열이면 면마다 따로 접은 정도(한 면씩 접기).
// 책상 위의 종이처럼 바닥 면은 그대로 두고 나머지 면을 위로 접어 올려요 (바닥 면 = 「아래」)
export function foldPoint(faces: NetFace[], fi: number, x: number, y: number, t: number | number[]): V3 {
  let P = v(x, 0, y);
  let f = fi;
  let guard = 0;
  while (faces[f] && faces[f].parent >= 0 && guard++ < 20) {
    const h = hingeOf(faces[f]);
    const tf = Array.isArray(t) ? t[f] ?? 0 : t;
    P = rotateAboutAxis(P, h.p, h.k, (tf * Math.PI) / 2);
    f = faces[f].parent;
  }
  return P;
}
export const foldFace = (faces: NetFace[], fi: number, t: number | number[]): V3[] => rectCorners(faces[fi]).map((p) => foldPoint(faces, fi, p.x, p.y, t));
// 접으면 같은 꼭짓점이 되는 점끼리 같은 번호 (꼭짓점 색 스티커용)
export function cornerGroups(info: NetInfo): number[] {
  const keys: string[] = [];
  return info.folded.map((p) => {
    const k = `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`;
    let g = keys.indexOf(k);
    if (g < 0) {
      keys.push(k);
      g = keys.length - 1;
    }
    return g;
  });
}

// ===== 전개도 분석: 이름 · 만나는 점 · 겹치는 선분 · 평행한 면 · 판정 =====
export const NET_PT_NAMES = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
export const NET_FACE_NAMES = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차"];
export const FOLDED_LABEL: Record<string, string> = { y0: "아래", y1: "위", x0: "왼쪽", x1: "오른쪽", z0: "뒤", z1: "앞" };
export type NetInfo = {
  faces: NetFace[];
  pts: { x: number; y: number }[];
  ptName: string[];
  faceCorner: number[][]; // 면마다 꼭짓점 번호 4개 (왼위·오위·오아래·왼아래)
  faceName: string[];
  folded: V3[]; // 점마다 다 접었을 때 위치
  meet: number[][]; // 점마다 접으면 만나는 다른 점들
  hinges: [number, number][]; // 접는 선(점선)
  cuts: { p: number; q: number; len: number; mate: number }[]; // 자르는 선(실선)과 접었을 때 겹치는 짝
  slot: string[]; // 면마다 접었을 때 자리 (x0·x1·y0·y1·z0·z1, 맞지 않으면 "?")
  parallel: number[];
  overlap: [number, number][];
  box: [number, number, number];
  valid: boolean;
  problem: string | null;
};
const near = (a: number, b: number, e = 1e-4) => Math.abs(a - b) < e;
const pkey = (p: { x: number; y: number }) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)}`;
const vkey = (p: V3) => `${Math.round(p.x * 1000)},${Math.round(p.y * 1000)},${Math.round(p.z * 1000)}`;
const koName = (list: string[], i: number) => (i < list.length ? list[i] : list[i % list.length] + "′");

export function analyzeNet(faces: NetFace[]): NetInfo {
  // 점: 모든 면의 꼭짓점 (읽는 순서로 ㄱ, ㄴ, ㄷ …)
  const map = new Map<string, { x: number; y: number }>();
  faces.forEach((f) => rectCorners(f).forEach((p) => map.set(pkey(p), p)));
  const pts = [...map.values()].sort((p, q) => p.y - q.y || p.x - q.x);
  const pidx = new Map(pts.map((p, i) => [pkey(p), i]));
  const ptName = pts.map((_, i) => koName(NET_PT_NAMES, i));
  const faceCorner = faces.map((f) => rectCorners(f).map((p) => pidx.get(pkey(p))!));
  const order = faces.map((_, i) => i).sort((i, j) => faces[i].y - faces[j].y || faces[i].x - faces[j].x);
  const faceName: string[] = [];
  order.forEach((fi, k) => (faceName[fi] = koName(NET_FACE_NAMES, k)));
  // 다 접었을 때 위치
  const folded: V3[] = pts.map(() => v(0, 0, 0));
  const done = pts.map(() => false);
  faces.forEach((f, fi) =>
    rectCorners(f).forEach((p) => {
      const k = pidx.get(pkey(p))!;
      if (done[k]) return;
      folded[k] = foldPoint(faces, fi, p.x, p.y, 1);
      done[k] = true;
    })
  );
  const groups = new Map<string, number[]>();
  folded.forEach((p, i) => {
    const k = vkey(p);
    groups.set(k, [...(groups.get(k) ?? []), i]);
  });
  const meet = folded.map((p, i) => groups.get(vkey(p))!.filter((j) => j !== i));
  // 접는 선 / 자르는 선
  const hingeSet = new Set<string>();
  const hinges: [number, number][] = [];
  faces.forEach((f) => {
    const seg = hingeSegment(f);
    if (!seg) return;
    const a = pidx.get(pkey(seg[0]));
    const b = pidx.get(pkey(seg[1]));
    if (a == null || b == null) return;
    hinges.push([a, b]);
    hingeSet.add([a, b].sort((x, y) => x - y).join("-"));
  });
  const cuts: NetInfo["cuts"] = [];
  faces.forEach((_, fi) => {
    const c = faceCorner[fi];
    for (let s = 0; s < 4; s++) {
      const a = c[s];
      const b = c[(s + 1) % 4];
      const k = [a, b].sort((x, y) => x - y).join("-");
      if (hingeSet.has(k)) continue;
      if (cuts.some((e) => [e.p, e.q].sort((x, y) => x - y).join("-") === k)) continue;
      cuts.push({ p: a, q: b, len: Math.hypot(pts[a].x - pts[b].x, pts[a].y - pts[b].y), mate: -1 });
    }
  });
  const ekey = (e: { p: number; q: number }) => [vkey(folded[e.p]), vkey(folded[e.q])].sort().join("|");
  cuts.forEach((e, i) => {
    if (e.mate >= 0) return;
    const j = cuts.findIndex((g, gi) => gi !== i && g.mate < 0 && ekey(g) === ekey(e));
    if (j >= 0) {
      e.mate = j;
      cuts[j].mate = i;
    }
  });
  // 접었을 때 면의 자리
  const all = folded;
  const lo = [Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.min(...all.map((p) => p.z))];
  const hi = [Math.max(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y)), Math.max(...all.map((p) => p.z))];
  const box: [number, number, number] = [hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]];
  const comp = (p: V3, ax: number) => (ax === 0 ? p.x : ax === 1 ? p.y : p.z);
  const slot = faces.map((_, fi) => {
    const P = faceCorner[fi].map((k) => folded[k]);
    for (const ax of [0, 1, 2]) {
      const vals = P.map((p) => comp(p, ax));
      if (!vals.every((x) => near(x, vals[0]))) continue;
      const side = near(vals[0], lo[ax]) ? "0" : near(vals[0], hi[ax]) ? "1" : "";
      if (!side) return "?";
      const others = [0, 1, 2].filter((o) => o !== ax);
      const covers = others.every((o) => {
        const ov = P.map((p) => comp(p, o));
        return near(Math.min(...ov), lo[o]) && near(Math.max(...ov), hi[o]);
      });
      return covers ? `${"xyz"[ax]}${side}` : "?";
    }
    return "?";
  });
  const overlap: [number, number][] = [];
  for (let i = 0; i < faces.length; i++)
    for (let j = i + 1; j < faces.length; j++) if (slot[i] !== "?" && slot[i] === slot[j]) overlap.push([i, j]);
  const parallel = slot.map((s, i) => (s === "?" ? -1 : slot.findIndex((t, j) => j !== i && t[0] === s[0] && t[1] !== s[1])));
  const connected = faces.every((f) => f.parent !== -2);
  let problem: string | null = null;
  if (faces.length !== 6) problem = `면이 6개여야 해요 (지금 ${faces.length}개)`;
  else if (!connected) problem = "떨어져 있는 면이 있어요 — 면끼리 변이 꼭 맞게 붙어 있어야 해요";
  else if (overlap.length) problem = `접으면 면 ${josa(faceName[overlap[0][0]], "과", "와")} 면 ${josa(faceName[overlap[0][1]], "이", "가")} 겹쳐요`;
  else if (slot.some((s) => s === "?")) problem = "접었을 때 모서리가 꼭 맞지 않는 면이 있어요 — 맞닿는 변의 길이를 확인해요";
  const valid = !problem && new Set(slot).size === 6;
  return { faces, pts, ptName, faceCorner, faceName, folded, meet, hinges, cuts, slot, parallel, overlap, box, valid, problem };
}

// 그린 전개도의 모양(돌리거나 뒤집어도 같은 것은 하나로) — 찾은 전개도 세기용
export function canonicalRects(rects: Rect[]): string {
  const forms: string[] = [];
  for (let r = 0; r < 4; r++)
    for (const flip of [false, true]) {
      const tr = rects.map((q) => {
        let cs = rectCorners(q).map((p) => ({ x: flip ? -p.x : p.x, y: p.y }));
        for (let k = 0; k < r; k++) cs = cs.map((p) => ({ x: -p.y, y: p.x }));
        const xs = cs.map((p) => p.x);
        const ys = cs.map((p) => p.y);
        return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
      });
      const n = normalizeRects(tr)
        .map((q) => `${q.x},${q.y},${q.w},${q.h}`)
        .sort()
        .join(";");
      forms.push(n);
    }
  return forms.sort()[0];
}

// ===== 확인 문제 =====
export type QFigure =
  | { kind: "cuboid"; dims: Dims; names: boolean; dimLabels: boolean; highlightFace?: number }
  | { kind: "net"; cells: Cell[]; dims: Dims; ptNames: boolean; faceNames: boolean };
export type Question = { tag: string; prompt: string; fig?: QFigure; choices: string[]; answer: number; explain: string };

export type Rnd = () => number;
export const pick = <T,>(arr: T[], rnd: Rnd): T => arr[Math.floor(rnd() * arr.length)];
export function shuffle<T>(arr: T[], rnd: Rnd): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// 정답 1개 + 오답들을 섞어 보기 4개(또는 그 이하)
export function choicesOf(correct: string, wrong: string[], rnd: Rnd, n = 4): { choices: string[]; answer: number } {
  const w = shuffle([...new Set(wrong.filter((x) => x !== correct))], rnd).slice(0, n - 1);
  const choices = shuffle([correct, ...w], rnd);
  return { choices, answer: choices.indexOf(correct) };
}
export const OX = ["⭕ 맞아요", "❌ 틀려요"];
export const randDims = (rnd: Rnd): Dims => {
  const vals = shuffle([2, 3, 4, 5, 6, 7, 8], rnd).slice(0, 3);
  return { a: vals[0], b: vals[1], c: vals[2] };
};
export const STATEMENTS: [string, boolean, string][] = [
  ["정육면체는 직육면체라고 할 수 있어요.", true, "정육면체의 면인 정사각형도 직사각형이에요. 그래서 정육면체는 직육면체예요."],
  ["직육면체는 정육면체라고 할 수 있어요.", false, "직육면체의 면은 직사각형이라 정사각형이 아닐 수 있어요. 그래서 직육면체를 정육면체라고 할 수는 없어요."],
  ["직육면체의 면은 모두 직사각형이에요.", true, "직육면체는 직사각형 6개로 둘러싸인 도형이에요."],
  ["직육면체에서 서로 평행한 면은 모두 3쌍이에요.", true, "위·아래, 앞·뒤, 왼쪽·오른쪽 — 모두 3쌍이에요."],
  ["직육면체에서 한 면과 수직인 면은 2개예요.", false, "한 면과 수직인 면은 4개예요 (평행한 면만 빼고 모두)."],
  ["직육면체의 한 꼭짓점에서 만나는 면은 3개예요.", true, "한 꼭짓점에서 면 3개, 모서리 3개가 만나요."],
  ["정육면체는 모든 모서리의 길이가 같아요.", true, "정육면체는 정사각형 6개로 둘러싸여 모서리 12개의 길이가 모두 같아요."],
  ["겨냥도에서 보이지 않는 모서리는 실선으로 그려요.", false, "보이는 모서리는 실선, 보이지 않는 모서리는 점선으로 그려요."],
  ["전개도에서 잘린 모서리는 점선으로 그려요.", false, "잘린 모서리는 실선, 잘리지 않은(접는) 모서리는 점선으로 그려요."],
  ["직육면체의 전개도에서 마주 보는 면은 모양과 크기가 같아요.", true, "접었을 때 평행한 두 면이므로 모양과 크기가 같아요."],
];

export function qCount(rnd: Rnd): Question {
  const [what, ans] = pick<[string, number]>([["면", 6], ["모서리", 12], ["꼭짓점", 8]], rnd);
  const { choices, answer } = choicesOf(`${ans}개`, ["6개", "8개", "12개", "4개", "10개"], rnd);
  return {
    tag: "구성 요소",
    prompt: `직육면체의 ${josa(what, "은", "는")} 모두 몇 개인가요?`,
    fig: { kind: "cuboid", dims: randDims(rnd), names: false, dimLabels: false },
    choices,
    answer,
    explain: "직육면체는 면 6개, 모서리 12개, 꼭짓점 8개예요.",
  };
}
export function qHidden(rnd: Rnd): Question {
  const shown = rnd() < 0.5;
  const [what, vis, hid] = pick<[string, number, number]>([["면", 3, 3], ["모서리", 9, 3], ["꼭짓점", 7, 1]], rnd);
  const ans = shown ? vis : hid;
  const { choices, answer } = choicesOf(`${ans}개`, ["1개", "3개", "6개", "7개", "9개", "12개"], rnd);
  return {
    tag: "겨냥도",
    prompt: `직육면체의 겨냥도에서 ${shown ? "보이는" : "보이지 않는"} ${josa(what, "은", "는")} 몇 개인가요?`,
    fig: { kind: "cuboid", dims: randDims(rnd), names: false, dimLabels: false },
    choices,
    answer,
    explain: "겨냥도에서 보이는 면 3개·모서리 9개·꼭짓점 7개, 보이지 않는 면 3개·모서리 3개(점선)·꼭짓점 1개예요.",
  };
}
export function qParallel(rnd: Rnd): Question {
  const fi = Math.floor(rnd() * 6);
  const par = parallelFace(fi);
  const { choices, answer } = choicesOf(
    `면 ${CFACES[par].name}`,
    perpFaces(fi).map((g) => `면 ${CFACES[g].name}`),
    rnd
  );
  return {
    tag: "평행한 면",
    prompt: `면 ${CFACES[fi].name}과 평행한 면은 어느 것인가요?`,
    fig: { kind: "cuboid", dims: randDims(rnd), names: true, dimLabels: false, highlightFace: fi },
    choices,
    answer,
    explain: `면 ${CFACES[fi].name}과 마주 보는 면 ${CFACES[par].name}은 아무리 늘여도 만나지 않아요. 이런 두 면을 평행하다고 해요.`,
  };
}
export function qNotPerp(rnd: Rnd): Question {
  const fi = Math.floor(rnd() * 6);
  const par = parallelFace(fi);
  const perps = shuffle(perpFaces(fi), rnd).slice(0, 3);
  const correct = `면 ${CFACES[par].name}`;
  const choices = shuffle([correct, ...perps.map((g) => `면 ${CFACES[g].name}`)], rnd);
  return {
    tag: "수직인 면",
    prompt: `면 ${CFACES[fi].name}과 수직인 면이 아닌 것은 어느 것인가요?`,
    fig: { kind: "cuboid", dims: randDims(rnd), names: true, dimLabels: false, highlightFace: fi },
    choices,
    answer: choices.indexOf(correct),
    explain: `한 면과 수직인 면은 4개예요. 면 ${CFACES[par].name}은 면 ${CFACES[fi].name}과 평행한 면이라 수직이 아니에요.`,
  };
}
// 길이를 적은 모서리: ㅁㅂ(가로) · ㅂㅅ(세로) · ㄴㅂ(높이)
export const DIM_LABEL_EDGES = [CEDGES.findIndex((e) => e.name === "ㅁㅂ"), CEDGES.findIndex((e) => e.name === "ㅂㅅ"), CEDGES.findIndex((e) => e.name === "ㄴㅂ")];
export function qEdgeLen(rnd: Rnd): Question {
  const d = randDims(rnd);
  const cand = CEDGES.map((_, i) => i).filter((i) => !DIM_LABEL_EDGES.includes(i));
  const ei = pick(cand, rnd);
  const e = CEDGES[ei];
  const ans = axisLen(d, e.axis);
  const { choices, answer } = choicesOf(`${ans}cm`, [`${d.a}cm`, `${d.b}cm`, `${d.c}cm`, `${d.a + d.b}cm`, `${ans + 1}cm`], rnd);
  return {
    tag: "모서리의 길이",
    prompt: `모서리 ${e.name}의 길이는 몇 cm인가요?`,
    fig: { kind: "cuboid", dims: d, names: true, dimLabels: true },
    choices,
    answer,
    explain: `직육면체에서 평행한 모서리 4개는 길이가 같아요. 모서리 ${e.name}은 ${AXIS_WORD[e.axis]} ${ans}cm인 모서리와 평행해요.`,
  };
}
export function qEdgeSum(rnd: Rnd): Question {
  const cube = rnd() < 0.35;
  const d = cube ? (() => {
    const s = 2 + Math.floor(rnd() * 6);
    return { a: s, b: s, c: s };
  })() : randDims(rnd);
  const ans = 4 * (d.a + d.b + d.c);
  const s3 = d.a + d.b + d.c;
  const { choices, answer } = choicesOf(`${ans}cm`, [`${s3}cm`, `${2 * s3}cm`, `${3 * s3}cm`, `${ans + 4}cm`], rnd);
  return {
    tag: "모서리 길이의 합",
    prompt: cube
      ? `한 모서리의 길이가 ${d.a}cm인 정육면체의 모든 모서리의 길이의 합은 몇 cm인가요?`
      : `가로 ${d.a}cm, 세로 ${d.b}cm, 높이 ${d.c}cm인 직육면체의 모든 모서리의 길이의 합은 몇 cm인가요?`,
    fig: { kind: "cuboid", dims: d, names: false, dimLabels: true },
    choices,
    answer,
    explain: cube
      ? `정육면체의 모서리는 12개이고 길이가 모두 같아요 → ${d.a} × 12 = ${ans}cm`
      : `길이가 같은 모서리가 4개씩 3묶음 → (${d.a} + ${d.b} + ${d.c}) × 4 = ${ans}cm`,
  };
}
export function qOX(rnd: Rnd): Question {
  const [s, truth, why] = pick(STATEMENTS, rnd);
  return { tag: "맞나요 틀리나요", prompt: s, choices: OX, answer: truth ? 0 : 1, explain: why };
}
export function randomNetCells(rnd: Rnd, valid = true): Cell[] {
  const base = valid ? pick(CUBE_NETS, rnd) : pick(NOT_NETS, rnd);
  const vs = cellVariants(base).filter((c) => widthOf(c) >= heightOf(c));
  return pick(vs, rnd);
}
function qNetValid(rnd: Rnd): Question {
  const valid = rnd() < 0.5;
  const cells = randomNetCells(rnd, valid);
  return {
    tag: "정육면체의 전개도",
    prompt: "이 그림은 정육면체의 전개도인가요?",
    fig: { kind: "net", cells, dims: { a: 1, b: 1, c: 1 }, ptNames: false, faceNames: false },
    choices: OX,
    answer: valid ? 0 : 1,
    explain: valid ? "접으면 정사각형 6개가 겹치지 않고 정육면체가 돼요." : "접으면 겹치는 면이 생겨서 정육면체가 되지 않아요.",
  };
}
function netInfoOf(cells: Cell[], d: Dims): NetInfo {
  return analyzeNet(layoutCells(cells, d)!);
}
function qNetParallel(rnd: Rnd): Question {
  const cells = randomNetCells(rnd);
  const info = netInfoOf(cells, { a: 1, b: 1, c: 1 });
  const fi = Math.floor(rnd() * 6);
  const par = info.parallel[fi];
  const others = info.faces.map((_, j) => j).filter((j) => j !== fi && j !== par);
  const { choices, answer } = choicesOf(`면 ${info.faceName[par]}`, others.map((j) => `면 ${info.faceName[j]}`), rnd);
  return {
    tag: "전개도 · 평행한 면",
    prompt: `전개도를 접어서 정육면체를 만들 때, 면 ${josa(info.faceName[fi], "과", "와")} 평행한 면은 어느 것인가요?`,
    fig: { kind: "net", cells, dims: { a: 1, b: 1, c: 1 }, ptNames: false, faceNames: true },
    choices,
    answer,
    explain: `접었을 때 면 ${josa(info.faceName[fi], "과", "와")} 마주 보는 면 ${josa(info.faceName[par], "이", "가")} 평행한 면이에요. 전개도에서는 한 칸 건너 같은 줄에 있는 경우가 많아요.`,
  };
}
function qNetMeet(rnd: Rnd): Question {
  const cells = randomNetCells(rnd);
  const info = netInfoOf(cells, { a: 1, b: 1, c: 1 });
  const cand = info.pts.map((_, i) => i).filter((i) => info.meet[i].length > 0);
  const p = pick(cand, rnd);
  const mate = pick(info.meet[p], rnd);
  const wrong = info.pts.map((_, i) => i).filter((i) => i !== p && !info.meet[p].includes(i));
  const { choices, answer } = choicesOf(`점 ${info.ptName[mate]}`, wrong.map((i) => `점 ${info.ptName[i]}`), rnd);
  return {
    tag: "전개도 · 만나는 점",
    prompt: `전개도를 접었을 때 점 ${info.ptName[p]}과 만나는 점은 어느 것인가요?`,
    fig: { kind: "net", cells, dims: { a: 1, b: 1, c: 1 }, ptNames: true, faceNames: false },
    choices,
    answer,
    explain: `점 ${info.ptName[p]}과 만나는 점은 ${info.meet[p].map((i) => `점 ${info.ptName[i]}`).join(", ")}이에요. 📄 전개도 탭에서 접어 보며 확인해 보세요.`,
  };
}
function qNetEdge(rnd: Rnd): Question {
  const cells = randomNetCells(rnd);
  const info = netInfoOf(cells, { a: 1, b: 1, c: 1 });
  const cand = info.cuts.map((_, i) => i).filter((i) => info.cuts[i].mate >= 0);
  const ei = pick(cand, rnd);
  const e = info.cuts[ei];
  const m = info.cuts[e.mate];
  const nm = (x: { p: number; q: number }) => `선분 ${info.ptName[x.p]}${info.ptName[x.q]}`;
  const wrong = info.cuts.filter((_, i) => i !== ei && i !== e.mate).map(nm);
  const { choices, answer } = choicesOf(nm(m), wrong, rnd);
  return {
    tag: "전개도 · 겹치는 선분",
    prompt: `전개도를 접었을 때 ${nm(e)}과 겹치는 선분은 어느 것인가요?`,
    fig: { kind: "net", cells, dims: { a: 1, b: 1, c: 1 }, ptNames: true, faceNames: false },
    choices,
    answer,
    explain: `접으면 ${nm(e)}과 ${nm(m)}이 만나 한 모서리가 돼요. 겹치는 두 선분은 길이가 같아요.`,
  };
}
export function makeCuboidQuiz(rnd: Rnd = Math.random): Question[] {
  const qs = [
    qCount(rnd),
    qHidden(rnd),
    qParallel(rnd),
    qNotPerp(rnd),
    qEdgeLen(rnd),
    qEdgeSum(rnd),
    qOX(rnd),
    qNetValid(rnd),
    qNetParallel(rnd),
    rnd() < 0.5 ? qNetMeet(rnd) : qNetEdge(rnd),
  ];
  return qs;
}
