// 아이가 점종이·모눈종이에 직접 그린 겨냥도와 전개도를 확인해요.
// 좌표는 모두 점(격자) 번호 — x 오른쪽, y 아래쪽.
import { Dims, Rect, rectsToNet, analyzeNet, NetInfo, NetFace } from "./cuboid";

export type Pt = { x: number; y: number };
export type Seg = { a: Pt; b: Pt; dash: boolean; locked?: boolean };

const key = (p: Pt) => `${p.x},${p.y}`;
const same = (p: Pt, q: Pt) => p.x === q.x && p.y === q.y;
const less = (p: Pt, q: Pt) => p.x < q.x || (p.x === q.x && p.y < q.y);
const cross = (ax: number, ay: number, bx: number, by: number) => ax * by - ay * bx;
// 끝점 순서를 맞춰요 (왼쪽 → 오른쪽, 같으면 위 → 아래)
export const orient = (s: Seg): Seg => (less(s.b, s.a) ? { ...s, a: s.b, b: s.a } : s);
export const sameSeg = (s: Seg, t: Seg) => {
  const p = orient(s);
  const q = orient(t);
  return same(p.a, q.a) && same(p.b, q.b);
};

// 한 직선 위에서 맞닿거나 겹치는 같은 종류의 선은 하나로 이어요 (모서리를 두 번에 나눠 그려도 되게)
export function mergeSegs(segs: Seg[]): Seg[] {
  let out = segs.filter((s) => !same(s.a, s.b)).map(orient);
  for (let changed = true; changed; ) {
    changed = false;
    outer: for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const p = out[i];
        const q = out[j];
        if (p.dash !== q.dash) continue;
        const dx = p.b.x - p.a.x;
        const dy = p.b.y - p.a.y;
        if (cross(dx, dy, q.a.x - p.a.x, q.a.y - p.a.y) !== 0 || cross(dx, dy, q.b.x - p.a.x, q.b.y - p.a.y) !== 0) continue;
        // 같은 직선: 끝점 순서로 겹치거나 맞닿는지
        const lo = less(p.a, q.a) ? p : q;
        const hi = lo === p ? q : p;
        if (less(lo.b, hi.a)) continue; // 떨어져 있어요
        const b = less(lo.b, hi.b) ? hi.b : lo.b;
        out = out.filter((_, k) => k !== i && k !== j);
        out.push({ a: lo.a, b, dash: p.dash, locked: p.locked && q.locked });
        changed = true;
        break outer;
      }
  }
  return out;
}

// ---------- 겨냥도 ----------
export type SketchCheck = {
  ok: boolean;
  msg: string;
  bad: Seg[]; // 다시 볼 선 (빨갛게)
  faces?: Pt[][]; // 맞았을 때 보이는 면 3개 (색칠용)
  hidden?: Pt; // 보이지 않는 꼭짓점
  size?: { w: number; h: number } | null; // 앞면이 반듯한 직사각형이면 가로·높이 칸 수
  solid: number;
  dashed: number;
};

function hull(pts: Pt[]): Pt[] {
  const P = [...pts].sort((p, q) => p.x - q.x || p.y - q.y);
  const build = (list: Pt[]) => {
    const h: Pt[] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(h[h.length - 1].x - h[h.length - 2].x, h[h.length - 1].y - h[h.length - 2].y, p.x - h[h.length - 2].x, p.y - h[h.length - 2].y) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...build(P), ...build([...P].reverse())];
}

export function checkSketch(input: Seg[], want?: { w: number; h: number }): SketchCheck {
  const segs = mergeSegs(input);
  const solid = segs.filter((s) => !s.dash).length;
  const dashed = segs.length - solid;
  const fail = (msg: string, bad: Seg[] = []): SketchCheck => ({ ok: false, msg, bad, solid, dashed });
  if (!segs.length) return fail("점과 점을 이어 모서리를 그려 보세요.");
  if (segs.length < 12) {
    if (segs.length === 9 && dashed === 0) return fail("보이는 모서리 9개를 다 그렸어요! 이제 보이지 않는 모서리 3개를 점선으로 그려요.");
    return fail(`직육면체의 모서리는 모두 12개예요 — 지금 ${segs.length}개 그렸어요.`);
  }
  if (segs.length > 12) return fail(`선이 ${segs.length}개예요 — 모서리는 12개니까 남는 선을 지워요.`);

  // 평행한 모서리 4개씩 3묶음 (기울기와 길이가 같은 선끼리)
  const groups = new Map<string, Seg[]>();
  for (const s of segs) {
    const k = `${s.b.x - s.a.x},${s.b.y - s.a.y}`;
    groups.set(k, [...(groups.get(k) ?? []), s]);
  }
  const odd = [...groups.values()].filter((g) => g.length !== 4).flat();
  if (groups.size !== 3 || odd.length) return fail("서로 평행한 모서리 4개는 기울기와 길이가 같아야 해요 — 빨간 선을 다시 그려 보세요.", odd.length < 12 ? odd : []);
  const [u, v, t] = [...groups.keys()].map((k) => k.split(",").map(Number));
  if (cross(u[0], u[1], v[0], v[1]) === 0 || cross(u[0], u[1], t[0], t[1]) === 0 || cross(v[0], v[1], t[0], t[1]) === 0)
    return fail("모서리가 한 줄로 겹쳐 보여요 — 비스듬한 모서리의 방향을 바꿔 보세요.");

  // 꼭짓점 8개, 꼭짓점마다 모서리 3개
  const deg = new Map<string, number>();
  const pts = new Map<string, Pt>();
  for (const s of segs)
    for (const p of [s.a, s.b]) {
      deg.set(key(p), (deg.get(key(p)) ?? 0) + 1);
      pts.set(key(p), p);
    }
  // 상자 모양(평행육면체)인지: 한 꼭짓점 o에서 세 방향으로 가는 8개 점과 그 사이의 모서리 12개가 그린 선과 꼭 같아야 해요
  const add = (p: Pt, d: number[], k: number) => ({ x: p.x + d[0] * k, y: p.y + d[1] * k });
  const drawn = (p: Pt, q: Pt) => segs.some((s) => sameSeg(s, { a: p, b: q, dash: false }));
  let corner: ((a: number, b: number, c: number) => Pt) | null = null;
  for (const o of pts.values()) {
    const f = (a: number, b: number, c: number) => add(add(add(o, u, a), v, b), t, c);
    const B = [0, 1];
    if (B.every((i) => B.every((j) => drawn(f(0, i, j), f(1, i, j)) && drawn(f(i, 0, j), f(i, 1, j)) && drawn(f(i, j, 0), f(i, j, 1))))) {
      corner = f;
      break;
    }
  }
  const eight = corner ? new Set([0, 1].flatMap((i) => [0, 1].flatMap((j) => [0, 1].map((k) => key(corner!(i, j, k)))))).size : 0;
  if (corner && eight < 8) return fail("꼭짓점이 겹쳐 보여요 — 비스듬한 모서리의 길이나 방향을 바꿔 보세요.");
  if (!corner) {
    const loose = segs.filter((s) => deg.get(key(s.a)) !== 3 || deg.get(key(s.b)) !== 3);
    if (loose.length && loose.length < 12) return fail("꼭짓점마다 모서리 3개가 만나야 해요 — 빨간 선의 끝이 다른 모서리와 맞닿지 않았어요.", loose);
    return fail("모서리들이 상자 모양으로 이어지지 않았어요 — 마주 보는 면이 같은 모양인지 확인해요.");
  }

  // 크기 (크기가 주어진 문제): 앞면은 반듯한 직사각형
  const hor = [u, v, t].find((d) => d[1] === 0);
  const ver = [u, v, t].find((d) => d[0] === 0);
  const size = hor && ver ? { w: Math.abs(hor[0]), h: Math.abs(ver[1]) } : null;
  if (want) {
    if (!size) return fail(`앞면을 반듯한 직사각형으로 그려요 — 가로 ${want.w}칸, 높이 ${want.h}칸.`);
    if (size.w !== want.w) return fail(`앞면의 가로가 ${size.w}칸이에요 — ${want.w}칸으로 그려요.`, groups.get(`${hor![0]},${hor![1]}`));
    if (size.h !== want.h) return fail(`앞면의 높이가 ${size.h}칸이에요 — ${want.h}칸으로 그려요.`, groups.get(`${ver![0]},${ver![1]}`));
  }

  // 점선: 테두리(육각형) 안쪽에 있는 두 꼭짓점 중 하나가 보이지 않는 꼭짓점 — 거기서 만나는 3개가 점선
  const all = [...pts.values()];
  const H = new Set(hull(all).map(key));
  const inner = all.filter((p) => !H.has(key(p)));
  if (inner.length !== 2) return fail("모서리가 겹쳐 보여요 — 비스듬한 모서리의 방향이나 길이를 바꿔 보세요.");
  const at = (p: Pt) => segs.filter((s) => same(s.a, p) || same(s.b, p));
  // 점선이 많이 모인 쪽이 숨은 꼭짓점. 미리 그려 둔 실선이 닿은 쪽은 보이는 꼭짓점. 비기면 아래쪽(위에서 내려다본 그림)
  const score = (p: Pt) => at(p).filter((s) => s.dash).length * 10 - at(p).filter((s) => !s.dash && s.locked).length * 100 + p.y * 0.01;
  const hid = score(inner[0]) >= score(inner[1]) ? inner[0] : inner[1];
  const need = at(hid);
  const wrong = [...segs.filter((s) => s.dash && !need.includes(s)), ...need.filter((s) => !s.dash)];
  if (wrong.length) {
    if (dashed === 0) return fail("보이지 않는 모서리 3개는 점선으로 그려요.", need);
    if (dashed !== 3) return fail(`점선은 3개예요 (지금 ${dashed}개) — 보이지 않는 모서리는 한 꼭짓점에서 만나는 3개예요.`, wrong);
    return fail("점선 3개는 보이지 않는 한 꼭짓점에서 만나야 해요 — 빨간 선을 확인해요.", wrong);
  }
  // 보이는 면 3개 = 다른 쪽(앞쪽) 꼭짓점을 품은 면
  const near = same(hid, inner[0]) ? inner[1] : inner[0];
  const quads: Pt[][] = [];
  for (const fix of [0, 1, 2])
    for (const val of [0, 1]) {
      const q = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([i, j]) => (fix === 0 ? corner!(val, i, j) : fix === 1 ? corner!(i, val, j) : corner!(i, j, val)));
      if (q.some((p) => same(p, near))) quads.push(q);
    }
  return { ok: true, msg: "겨냥도를 바르게 그렸어요!", bad: [], faces: quads, hidden: hid, size, solid, dashed };
}

// 문제 만들기: 앞면 (ox,oy)에서 가로 w·높이 h, 뒤쪽으로 (dx, -dy)만큼 비스듬히
export function sketchTarget(ox: number, oy: number, w: number, h: number, dx: number, dy: number): Seg[] {
  const F = [
    { x: ox, y: oy },
    { x: ox + w, y: oy },
    { x: ox + w, y: oy + h },
    { x: ox, y: oy + h },
  ];
  const B = F.map((p) => ({ x: p.x + dx, y: p.y - dy }));
  // 오른쪽 위로 비스듬하면 뒤 왼쪽 아래(B[3]), 왼쪽 위로 비스듬하면 뒤 오른쪽 아래(B[2])가 보이지 않아요
  const hid = dx > 0 ? 3 : 2;
  const segs: Seg[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    segs.push({ a: F[i], b: F[j], dash: false });
    segs.push({ a: B[i], b: B[j], dash: i === hid || j === hid });
    segs.push({ a: F[i], b: B[i], dash: i === hid });
  }
  return segs.map(orient);
}

// ---------- 전개도 (모눈 선) ----------
// 모눈 한 칸짜리 선: "h,x,y" = (x,y)→(x+1,y), "v,x,y" = (x,y)→(x,y+1)
export type EdgeMap = Record<string, "solid" | "dash">;
export const hKey = (x: number, y: number) => `h,${x},${y}`;
export const vKey = (x: number, y: number) => `v,${x},${y}`;
// 점에서 점까지(가로 또는 세로) 지나는 한 칸짜리 선들
export function unitKeys(a: Pt, b: Pt): string[] {
  const out: string[] = [];
  if (a.y === b.y) for (let x = Math.min(a.x, b.x); x < Math.max(a.x, b.x); x++) out.push(hKey(x, a.y));
  else if (a.x === b.x) for (let y = Math.min(a.y, b.y); y < Math.max(a.y, b.y); y++) out.push(vKey(a.x, y));
  return out;
}
export function keySeg(k: string, dash = false): Seg {
  const [o, xs, ys] = k.split(",");
  const x = Number(xs);
  const y = Number(ys);
  return { a: { x, y }, b: o === "h" ? { x: x + 1, y } : { x, y: y + 1 }, dash };
}
export const edgeSegs = (edges: EdgeMap): Seg[] => mergeSegs(Object.entries(edges).map(([k, st]) => keySeg(k, st === "dash")));

export type NetCheck = {
  ok: boolean;
  msg: string;
  bad: string[]; // 다시 볼 한 칸 선
  badCells: [number, number][]; // 다시 볼 칸
  rects: Rect[]; // 찾은 면
  net: { faces: NetFace[]; connected: boolean } | null;
  info: NetInfo | null;
};

export function checkNetDrawing(edges: EdgeMap, cols: number, rows: number, want?: Dims): NetCheck {
  const fail = (msg: string, bad: string[] = [], badCells: [number, number][] = [], rects: Rect[] = []): NetCheck => ({ ok: false, msg, bad, badCells, rects, net: null, info: null });
  const keys = Object.keys(edges);
  if (!keys.length) return fail("모눈 선을 따라 전개도의 테두리부터 그려 보세요.");
  // 바깥에서 물을 부어요 — 선에 막혀 물이 못 들어가는 칸이 전개도 안쪽
  const W = cols + 2;
  const Hh = rows + 2;
  const id = (cx: number, cy: number) => (cy + 1) * W + (cx + 1); // 칸 (-1..cols, -1..rows)
  const open = (cx: number, cy: number, dir: number) => {
    // dir 0 오른쪽 · 1 아래 · 2 왼쪽 · 3 위 — 사이에 선이 없으면 지나갈 수 있어요
    if (dir === 0) return !edges[vKey(cx + 1, cy)];
    if (dir === 1) return !edges[hKey(cx, cy + 1)];
    if (dir === 2) return !edges[vKey(cx, cy)];
    return !edges[hKey(cx, cy)];
  };
  const D = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  const comp = new Int32Array(W * Hh).fill(-1);
  const flood = (sx: number, sy: number, c: number) => {
    const st = [[sx, sy]];
    comp[id(sx, sy)] = c;
    const cells: [number, number][] = [];
    while (st.length) {
      const [x, y] = st.pop()!;
      cells.push([x, y]);
      for (let d = 0; d < 4; d++) {
        const nx = x + D[d][0];
        const ny = y + D[d][1];
        if (nx < -1 || ny < -1 || nx > cols || ny > rows) continue;
        if (comp[id(nx, ny)] !== -1 || !open(x, y, d)) continue;
        comp[id(nx, ny)] = c;
        st.push([nx, ny]);
      }
    }
    return cells;
  };
  flood(-1, -1, 0); // 0 = 바깥
  const faces: [number, number][][] = [];
  for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) if (comp[id(x, y)] === -1) faces.push(flood(x, y, faces.length + 1));
  const side = (k: string): [number, number] => {
    const [o, xs, ys] = k.split(",");
    const x = Number(xs);
    const y = Number(ys);
    return o === "h" ? [comp[id(x, y - 1)], comp[id(x, y)]] : [comp[id(x - 1, y)], comp[id(x, y)]];
  };
  // 끝이 어디에도 이어지지 않은 선
  const deg = new Map<string, number>();
  for (const k of keys) {
    const s = keySeg(k);
    for (const p of [s.a, s.b]) deg.set(key(p), (deg.get(key(p)) ?? 0) + 1);
  }
  const free = (k: string) => {
    const s = keySeg(k);
    return deg.get(key(s.a)) === 1 || deg.get(key(s.b)) === 1;
  };
  if (!faces.length) return fail("아직 닫힌 면이 없어요 — 끊긴 곳 없이 한 바퀴 이어서 그려요.", keys.filter(free));
  const rects: Rect[] = faces.map((cells) => {
    const xs = cells.map((c) => c[0]);
    const ys = cells.map((c) => c[1]);
    const x = Math.min(...xs);
    const y = Math.min(...ys);
    return { x, y, w: Math.max(...xs) - x + 1, h: Math.max(...ys) - y + 1 };
  });
  // 어느 면도 둘러싸지 못한 선: 전개도에 이어져 있으면 덜 닫힌 테두리, 떨어져 있으면 남는 선
  const outside = keys.filter((k) => side(k)[0] === 0 && side(k)[1] === 0);
  if (outside.length) {
    const group = new Map<string, string>(); // 점 → 이어진 덩어리의 대표 점
    const find = (p: string): string => {
      const g = group.get(p) ?? p;
      if (g === p) return p;
      const r = find(g);
      group.set(p, r);
      return r;
    };
    for (const k of keys) {
      const sg = keySeg(k);
      group.set(find(key(sg.a)), find(key(sg.b)));
    }
    const netGroups = new Set(keys.filter((k) => !outside.includes(k)).map((k) => find(key(keySeg(k).a))));
    const attached = outside.filter((k) => netGroups.has(find(key(keySeg(k).a))));
    if (attached.length) {
      const ends = attached.filter(free);
      return fail("닫히지 않은 곳이 있어요 — 빨간 선의 끝을 이어서 닫거나, 남는 선이면 지워요.", ends.length ? ends : attached, [], rects);
    }
    return fail("전개도 밖에 남는 선이 있어요 — 지우개로 지워요.", outside, [], rects);
  }
  const dangling = keys.filter((k) => side(k)[0] === side(k)[1]);
  if (dangling.length) return fail("면 안에서 끊긴 선이 있어요 — 접는 선은 면의 끝에서 끝까지 이어 그려요.", dangling, [], rects);
  // 면은 모두 직사각형
  const notRect = faces.findIndex((cells, i) => cells.length !== rects[i].w * rects[i].h);
  if (notRect >= 0) return fail("직사각형이 아닌 면이 있어요 — 접는 선(점선)을 그어 면을 나눠요.", [], faces[notRect], rects);
  // 여기부터는 접어 볼 수 있어요
  const net = rectsToNet(rects);
  const info = analyzeNet(net.faces);
  const foldable = (msg: string, bad: string[] = []): NetCheck => ({ ok: false, msg, bad, badCells: [], rects, net, info });
  if (rects.length < 6) return foldable(`면이 ${rects.length}개예요 — 직육면체의 면은 6개예요. 면을 더 그리거나 접는 선(점선)을 그어 면을 나눠요.`);
  if (rects.length > 6) return foldable(`면이 ${rects.length}개예요 — 직육면체의 면은 6개니까 남는 면을 지워요.`);
  // 바깥 테두리 = 자르는 선 = 실선
  const rim = keys.filter((k) => (side(k)[0] === 0) !== (side(k)[1] === 0) && edges[k] === "dash");
  if (rim.length) return foldable("바깥 테두리는 가위로 자르는 선이에요 — 실선으로 그려요.", rim);
  // 면과 면 사이: 변 전체가 꼭 맞으면 접는 선(점선), 일부만 닿으면 잘린 선(실선)
  const between = new Map<string, string[]>();
  for (const k of keys) {
    const [p, q] = side(k);
    if (p === 0 || q === 0 || p === q) continue;
    const kk = `${Math.min(p, q)}|${Math.max(p, q)}`;
    between.set(kk, [...(between.get(kk) ?? []), k]);
  }
  for (const [kk, list] of between) {
    const [i, j] = kk.split("|").map((n) => Number(n) - 1);
    const full = fullEdge(rects[i], rects[j]);
    const solidK = list.filter((k) => edges[k] === "solid");
    const dashK = list.filter((k) => edges[k] === "dash");
    if (full && solidK.length) return foldable("면과 면 사이는 접는 선이에요 — 점선으로 그려요.", solidK);
    if (!full && dashK.length) return foldable("접는 선은 두 면의 변이 꼭 맞을 때만 생겨요 — 길이가 다른 곳은 잘린 선(실선)이에요.", dashK);
  }
  let problem = info.problem;
  if (!problem && want) {
    const box = [...info.box].map((x) => Math.round(x * 1000) / 1000).sort((a, b) => a - b);
    const w = [want.a, want.b, want.c].sort((a, b) => a - b);
    if (box.join() !== w.join()) problem = `접으니 ${box.join("·")}cm 상자가 돼요 — 만들려는 크기(${w.join("·")}cm)와 달라요`;
  }
  const ok = !problem && info.valid;
  return { ok, msg: ok ? "전개도를 바르게 그렸어요!" : (problem ?? "접으면 상자가 되지 않아요"), bad: [], badCells: [], rects, net, info };
}

// 두 면의 변 전체가 꼭 맞게 붙었는지 (= 접는 선)
export function fullEdge(p: Rect, q: Rect): boolean {
  return (p.y === q.y && p.h === q.h && (p.x + p.w === q.x || q.x + q.w === p.x)) || (p.x === q.x && p.w === q.w && (p.y + p.h === q.y || q.y + q.h === p.y));
}

// 면(직사각형)들로 전개도 선 만들기 — 테스트와 「보기」용
export function rectsToEdges(rects: Rect[]): EdgeMap {
  const out: EdgeMap = {};
  for (const r of rects) {
    for (let x = r.x; x < r.x + r.w; x++) for (const y of [r.y, r.y + r.h]) out[hKey(x, y)] = "solid";
    for (let y = r.y; y < r.y + r.h; y++) for (const x of [r.x, r.x + r.w]) out[vKey(x, y)] = "solid";
  }
  for (let i = 0; i < rects.length; i++)
    for (let j = i + 1; j < rects.length; j++) {
      const p = rects[i];
      const q = rects[j];
      if (!fullEdge(p, q)) continue;
      if (p.y === q.y && p.h === q.h) {
        const x = p.x + p.w === q.x ? q.x : p.x;
        for (let y = p.y; y < p.y + p.h; y++) out[vKey(x, y)] = "dash";
      } else {
        const y = p.y + p.h === q.y ? q.y : p.y;
        for (let x = p.x; x < p.x + p.w; x++) out[hKey(x, y)] = "dash";
      }
    }
  return out;
}

// ---------- 지우개: 가까운 선 찾기 ----------
export function distToSeg(s: Seg, x: number, y: number): number {
  const dx = s.b.x - s.a.x;
  const dy = s.b.y - s.a.y;
  const k = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (y - s.a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - s.a.x - dx * k, y - s.a.y - dy * k);
}
// 내가 그린 선 가운데 (x, y)에 가장 가까운 선 (미리 그려 둔 선은 못 지워요). 없으면 -1
export function pickSeg(segs: Seg[], x: number, y: number, tol = 0.35): number {
  let best = -1;
  let bd = tol;
  segs.forEach((s, i) => {
    if (s.locked) return;
    const d = distToSeg(s, x, y);
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}
// 모눈 선 가운데 (x, y)에 가장 가까운 한 칸짜리 선
export function pickUnit(edges: EdgeMap, x: number, y: number, tol = 0.35): string | null {
  const h = hKey(Math.floor(x), Math.round(y));
  const v = vKey(Math.round(x), Math.floor(y));
  const dh = edges[h] ? Math.abs(y - Math.round(y)) : Infinity;
  const dv = edges[v] ? Math.abs(x - Math.round(x)) : Infinity;
  if (Math.min(dh, dv) > tol) return null;
  return dh <= dv ? h : v;
}
// ---------- 겨냥도 그리기 문제 ----------
// 1 점선 긋기: 보이는 모서리 9개가 그려져 있어요 · 2 이어 그리기: 앞면과 비스듬한 모서리 하나 · 3 보고 그리기: 빈 점종이 (앞면의 크기가 정해져 있어요)
export type SketchProblem = { level: 1 | 2 | 3; given: Seg[]; answer: Seg[]; want?: { w: number; h: number }; dims: Dims };
export function makeSketchProblem(level: 1 | 2 | 3, rnd: () => number = Math.random, cols = 12, rows = 9): SketchProblem {
  const pick = <T,>(list: T[]) => list[Math.floor(rnd() * list.length)];
  const w = pick([4, 5, 6]);
  const h = pick([2, 3, 4]);
  const dx = pick([2, 3]);
  const dy = h === 2 ? 1 : pick(dx === 2 ? [1, 2] : [2]); // 높이와 같으면 뒤쪽 모서리가 앞면의 모서리와 한 줄로 겹쳐요
  const dir = level > 1 && rnd() < 0.35 ? -1 : 1; // 가끔은 왼쪽 위로 비스듬히
  const ox = Math.floor((cols - (w + dx)) / 2) + (dir < 0 ? dx : 0);
  const oy = Math.floor((rows - (h + dy)) / 2) + dy;
  const answer = sketchTarget(ox, oy, w, h, dx * dir, dy);
  const front = (s: Seg) => [s.a, s.b].every((p) => (p.x === ox || p.x === ox + w) && (p.y === oy || p.y === oy + h)); // 앞면의 네 모서리
  // 앞면의 위쪽 꼭짓점 가운데 안쪽으로 들어가는 모서리가 실선인 것 하나
  const lead = answer.find((s) => !s.dash && !front(s) && s.a.x !== s.b.x && s.a.y !== s.b.y && [s.a, s.b].some((p) => p.y === oy && p.x === (dir > 0 ? ox + w : ox)));
  const given = level === 1 ? answer.filter((s) => !s.dash) : level === 2 ? answer.filter((s) => front(s) || s === lead) : [];
  return {
    level,
    given: given.map((s) => ({ ...s, locked: true })),
    answer,
    want: level === 3 ? { w, h } : undefined,
    dims: { a: w, b: dx + 1, c: h },
  };
}

// ---------- 전개도 밑그림: 옆면 4개를 한 줄로, 첫 옆면의 위·아래에 밑면 ----------
export function standardNetRects(d: Dims, cols: number, rows: number): Rect[] {
  const { a, b, c } = d;
  const x0 = Math.max(0, Math.floor((cols - 2 * (a + b)) / 2));
  const y0 = Math.max(0, Math.floor((rows - (c + 2 * b)) / 2));
  const xs = [x0, x0 + a, x0 + a + b, x0 + 2 * a + b];
  return [
    { x: xs[0], y: y0, w: a, h: b },
    { x: xs[0], y: y0 + b, w: a, h: c },
    { x: xs[1], y: y0 + b, w: b, h: c },
    { x: xs[2], y: y0 + b, w: a, h: c },
    { x: xs[3], y: y0 + b, w: b, h: c },
    { x: xs[0], y: y0 + b + c, w: a, h: b },
  ];
}
