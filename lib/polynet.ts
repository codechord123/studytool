// 🧩 여러 입체(직육면체·각기둥·각뿔)의 전개도 — 다각형 면
//  · 실제 입체(꼭짓점·면)를 만든 뒤, 어느 모서리를 접는 선으로 남길지(펼치는 나무)를 정해 펼쳐요.
//  · 접는 각도는 입체의 실제 모양에서 계산해요 (직육면체는 90°, 오각기둥 옆면끼리는 72° …).
//  · 펼친 종이는 책상(y=0) 위에 놓이고, 바닥 면은 그대로 두고 나머지 면을 위로 접어 올려요.
import { V3, v, add, sub, scaleV, dot, cross, norm, len, rotateAboutAxis } from "./solid3d";

export type P2 = { x: number; y: number };
export type SolidKind = "box" | "prism" | "pyramid";
// box: a=가로, b=세로, h=높이 · prism/pyramid: n=밑면의 변 수, a=밑면 한 변, h=높이
export type SolidDef = { kind: SolidKind; n: number; a: number; b: number; h: number };
export type FaceRole = "bottom" | "top" | "side";
export type Solid3 = { verts: V3[]; faces: { vi: number[]; role: FaceRole }[] };

const NAMES_N: Record<number, string> = { 3: "삼각", 4: "사각", 5: "오각", 6: "육각" };
export function solidName(d: SolidDef): string {
  if (d.kind === "box") return d.a === d.b && d.b === d.h ? "정육면체" : "직육면체";
  return `${NAMES_N[d.n] ?? d.n}${d.kind === "prism" ? "기둥" : "뿔"}`;
}

// 밑면 다각형 (책상 위 x-z 평면, 0번 변이 앞쪽)
export function basePolygon(d: SolidDef): P2[] {
  if (d.kind === "box") {
    const { a, b } = d;
    return [
      { x: a / 2, y: b / 2 },
      { x: -a / 2, y: b / 2 },
      { x: -a / 2, y: -b / 2 },
      { x: a / 2, y: -b / 2 },
    ];
  }
  const n = d.n;
  const R = d.a / (2 * Math.sin(Math.PI / n));
  return Array.from({ length: n }, (_, k) => {
    const th = Math.PI / 2 - Math.PI / n + (2 * Math.PI * k) / n;
    return { x: R * Math.cos(th), y: R * Math.sin(th) };
  });
}

// 모든 면이 바깥쪽을 보도록 (오른손 법칙으로 구한 법선이 바깥쪽)
function orientOutward(verts: V3[], faces: { vi: number[]; role: FaceRole }[]) {
  const C = scaleV(verts.reduce((s, p) => add(s, p), v(0, 0, 0)), 1 / verts.length);
  return faces.map((f) => {
    const P = f.vi.map((k) => verts[k]);
    const fc = scaleV(P.reduce((s, p) => add(s, p), v(0, 0, 0)), 1 / P.length);
    const n = cross(sub(P[1], P[0]), sub(P[2], P[0]));
    return dot(n, sub(fc, C)) < 0 ? { ...f, vi: [...f.vi].reverse() } : f;
  });
}

// 면 번호: 각기둥·직육면체 0=아래 밑면, 1=위 밑면, 2+i=옆면 i / 각뿔 0=밑면, 1+i=옆면 i
export function makeSolid(d: SolidDef): Solid3 {
  const base = basePolygon(d);
  const n = base.length;
  if (d.kind === "pyramid") {
    const verts = [...base.map((p) => v(p.x, 0, p.y)), v(0, d.h, 0)];
    const faces = [{ vi: base.map((_, k) => k), role: "bottom" as FaceRole }];
    for (let i = 0; i < n; i++) faces.push({ vi: [i, (i + 1) % n, n], role: "side" });
    return { verts, faces: orientOutward(verts, faces) };
  }
  const verts = [...base.map((p) => v(p.x, 0, p.y)), ...base.map((p) => v(p.x, d.h, p.y))];
  const faces: { vi: number[]; role: FaceRole }[] = [
    { vi: base.map((_, k) => k), role: "bottom" },
    { vi: base.map((_, k) => n + k), role: "top" },
  ];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push({ vi: [i, j, n + j, n + i], role: "side" });
  }
  return { verts, faces: orientOutward(verts, faces) };
}

// ---------- 펼치기 ----------
export type PFace = {
  pts: P2[]; // 펼친 종이 위 꼭짓점 (책상 x-z → 화면 x-y)
  vi: number[]; // 입체의 꼭짓점 번호
  parent: number; // 붙어 있는 면 (바닥 면은 -1)
  hinge: [number, number]; // 부모와 맞닿은 변(pts 번호)
  angle: number; // 다 접을 때 돌아가는 각 (라디안)
  sgn: 1 | -1; // 위로 접히는 회전 방향
  role: FaceRole;
};
export type PolyNet = { faces: PFace[]; solid: Solid3; def: SolidDef };

const centroid2 = (P: P2[]) => ({ x: P.reduce((s, p) => s + p.x, 0) / P.length, y: P.reduce((s, p) => s + p.y, 0) / P.length });
const faceNormal = (S: Solid3, fi: number) => {
  const P = S.faces[fi].vi.map((k) => S.verts[k]);
  return norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
};
// 면을 자기 평면에 펼친 2D 좌표 (바깥쪽이 책상 아래를 보도록 — 위로 접으면 입체가 책상 위에 생겨요)
function local2D(S: Solid3, fi: number): P2[] {
  const vi = S.faces[fi].vi;
  const P0 = S.verts[vi[0]];
  const n = faceNormal(S, fi);
  const e1 = norm(sub(S.verts[vi[1]], P0));
  const e2 = cross(n, e1);
  return vi.map((k) => {
    const d = sub(S.verts[k], P0);
    return { x: dot(d, e1), y: dot(d, e2) };
  });
}
const rot2 = (p: P2, a: number): P2 => ({ x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) });

// tree: [부모 면, 자식 면] 목록 (root에서 이어지는 나무)
export function unfold(def: SolidDef, tree: [number, number][], root = 0): PolyNet {
  const S = makeSolid(def);
  const N = S.faces.length;
  const placed: (P2[] | null)[] = Array(N).fill(null);
  const parent = Array(N).fill(-1);
  const hinge: [number, number][] = Array(N).fill([0, 1]);
  const angle = Array(N).fill(0);
  placed[root] = local2D(S, root);
  const queue = [root];
  while (queue.length) {
    const p = queue.shift()!;
    for (const [pa, c] of tree) {
      if (pa !== p || placed[c]) continue;
      const pv = S.faces[p].vi;
      const cv = S.faces[c].vi;
      // 자식 면에서 부모와 함께 가진 변 (차례로 이어진 두 꼭짓점)
      let k0 = -1;
      for (let k = 0; k < cv.length; k++) if (pv.includes(cv[k]) && pv.includes(cv[(k + 1) % cv.length])) k0 = k;
      if (k0 < 0) throw new Error(`면 ${p}와 면 ${c}는 맞닿아 있지 않아요`);
      const k1 = (k0 + 1) % cv.length;
      const A = placed[p]![pv.indexOf(cv[k0])];
      const B = placed[p]![pv.indexOf(cv[k1])];
      const L = local2D(S, c);
      const a = L[k0];
      const b = L[k1];
      const phi = Math.atan2(B.y - A.y, B.x - A.x) - Math.atan2(b.y - a.y, b.x - a.x);
      placed[c] = L.map((q) => {
        const r = rot2({ x: q.x - a.x, y: q.y - a.y }, phi);
        return { x: r.x + A.x, y: r.y + A.y };
      });
      parent[c] = p;
      hinge[c] = [k0, k1];
      angle[c] = Math.acos(Math.max(-1, Math.min(1, dot(faceNormal(S, p), faceNormal(S, c)))));
      queue.push(c);
    }
  }
  if (placed.some((x) => !x)) throw new Error("펼치는 나무가 모든 면을 잇지 않아요");
  const faces: PFace[] = placed.map((pts, fi) => {
    const P = pts!;
    const [h0, h1] = hinge[fi];
    const A = P[h0];
    const B = P[h1];
    const c = centroid2(P);
    const kx = B.x - A.x;
    const kz = B.y - A.y;
    const up = kz * (c.x - A.x) - kx * (c.y - A.y); // (축 × 면 쪽).y > 0 이면 + 방향 회전이 위로
    return { pts: P, vi: S.faces[fi].vi, parent: parent[fi], hinge: hinge[fi], angle: angle[fi], sgn: up >= 0 ? 1 : -1, role: S.faces[fi].role };
  });
  return { faces, solid: S, def };
}

// 펼친 그림 전체를 돌리고(뒤집지 않음) 왼쪽 위를 (0,0)에 맞춰요
export function turnNet(net: PolyNet, ang: number): PolyNet {
  const faces = net.faces.map((f) => ({ ...f, pts: f.pts.map((p) => rot2(p, ang)) }));
  const all = faces.flatMap((f) => f.pts);
  const mx = Math.min(...all.map((p) => p.x));
  const my = Math.min(...all.map((p) => p.y));
  const moved = faces.map((f) => {
    const pts = f.pts.map((p) => ({ x: p.x - mx, y: p.y - my }));
    const [h0, h1] = f.hinge;
    const A = pts[h0];
    const B = pts[h1];
    const c = centroid2(pts);
    const up = (B.y - A.y) * (c.x - A.x) - (B.x - A.x) * (c.y - A.y);
    return { ...f, pts, sgn: (up >= 0 ? 1 : -1) as 1 | -1 };
  });
  return { ...net, faces: moved };
}

// ---------- 접기 ----------
export function foldPoint(net: PolyNet, fi: number, x: number, y: number, t: number | number[]): V3 {
  let P = v(x, 0, y);
  let f = fi;
  let guard = 0;
  while (net.faces[f] && net.faces[f].parent >= 0 && guard++ < 30) {
    const F = net.faces[f];
    const A = F.pts[F.hinge[0]];
    const B = F.pts[F.hinge[1]];
    const tf = Array.isArray(t) ? t[f] ?? 0 : t;
    P = rotateAboutAxis(P, v(A.x, 0, A.y), v(B.x - A.x, 0, B.y - A.y), F.sgn * tf * F.angle);
    f = F.parent;
  }
  return P;
}
export const foldPolyFace = (net: PolyNet, fi: number, t: number | number[]): V3[] => net.faces[fi].pts.map((p) => foldPoint(net, fi, p.x, p.y, t));

// ---------- 여러 가지 전개도 ----------
export type NetVariant = { label: string; tree: [number, number][]; root: number };
export function netVariants(d: SolidDef): NetVariant[] {
  const n = d.kind === "box" ? 4 : d.n;
  if (d.kind === "pyramid") {
    const T = (i: number) => 1 + ((i + n) % n);
    const star: [number, number][] = Array.from({ length: n }, (_, i) => [0, T(i)] as [number, number]);
    const k = Math.floor((n - 1) / 2);
    const fan: [number, number][] = [[0, T(0)]];
    for (let i = 0; i < k; i++) fan.push([T(i), T(i + 1)]);
    for (let i = 0; i > -(n - 1 - k); i--) fan.push([T(i), T(i - 1)]);
    const fan1: [number, number][] = [[0, T(0)]];
    for (let i = 0; i < n - 1; i++) fan1.push([T(i), T(i + 1)]);
    const half: [number, number][] = [[0, T(0)], [0, T(Math.floor(n / 2))]];
    for (let i = 0; i < n; i++) if (i !== 0 && i !== Math.floor(n / 2)) half.push([T(i < Math.floor(n / 2) ? i - 1 : i - 1), T(i)]);
    return [
      { label: "밑면 둘레에 옆면", tree: star, root: 0 },
      { label: "옆면을 부채처럼", tree: fan, root: 0 },
      { label: "옆면을 한 줄로", tree: fan1, root: 0 },
      { label: "옆면을 두 묶음으로", tree: half, root: 0 },
    ];
  }
  const S = (i: number) => 2 + i;
  const strip = (from: number): [number, number][] => {
    const t: [number, number][] = [];
    for (let i = from; i < n - 1; i++) t.push([S(i), S(i + 1)]);
    for (let i = from; i > 0; i--) t.push([S(i), S(i - 1)]);
    return t;
  };
  const mk = (kb: number, kt: number): [number, number][] => [[0, S(kb)], ...strip(kb), [S(kt), 1]];
  const m = Math.floor((n - 1) / 2);
  const out: NetVariant[] = [
    { label: "두 밑면이 같은 옆면에", tree: mk(m, m), root: 0 },
    { label: "두 밑면이 다른 옆면에", tree: mk(m, Math.min(n - 1, m + 1)), root: 0 },
    { label: "두 밑면이 양 끝에", tree: mk(0, n - 1), root: 0 },
    { label: "두 밑면이 한쪽 끝에", tree: mk(0, 0), root: 0 },
  ];
  return out;
}

// 보기 좋게 돌린 전개도 (각기둥: 옆면 띠가 가로, 밑면이 아래 / 각뿔: 밑면이 아래, 옆면이 위로)
export function buildNet(d: SolidDef, variant: NetVariant): PolyNet {
  let net = unfold(d, variant.tree, variant.root);
  const C = (fi: number) => centroid2(net.faces[fi].pts);
  if (d.kind === "pyramid") {
    const b = C(0);
    const sides = net.faces.map((_, i) => i).filter((i) => i > 0);
    const m = sides.reduce((s, i) => ({ x: s.x + C(i).x / sides.length, y: s.y + C(i).y / sides.length }), { x: 0, y: 0 });
    const dir = variant.tree.length === sides.length && variant.tree.every(([p]) => p === 0) ? sub2(C(1), b) : sub2(m, b);
    net = turnNet(net, -Math.PI / 2 - Math.atan2(dir.y, dir.x));
    return net;
  }
  const n = net.faces.length - 2;
  const dir = sub2(C(2 + n - 1), C(2));
  net = turnNet(net, -Math.atan2(dir.y, dir.x));
  const sy = net.faces.slice(2).reduce((s, f) => s + centroid2(f.pts).y, 0) / n;
  if (centroid2(net.faces[0].pts).y < sy) net = turnNet(net, Math.PI); // 아래 밑면이 아래쪽에 오게
  return net;
}
const sub2 = (a: P2, b: P2): P2 => ({ x: a.x - b.x, y: a.y - b.y });

// ---------- 넓이·겹침 ----------
export function polyArea(P: P2[]): number {
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i];
    const b = P[(i + 1) % P.length];
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}
// 볼록 다각형 두 개가 겹친 넓이 (서덜랜드–호지먼 자르기)
export function overlapArea(A: P2[], B: P2[]): number {
  const sgnArea = (P: P2[]) => P.reduce((s, a, i) => s + a.x * P[(i + 1) % P.length].y - P[(i + 1) % P.length].x * a.y, 0);
  const clipper = sgnArea(B) < 0 ? [...B].reverse() : B;
  let out = sgnArea(A) < 0 ? [...A].reverse() : [...A];
  for (let i = 0; i < clipper.length && out.length; i++) {
    const c1 = clipper[i];
    const c2 = clipper[(i + 1) % clipper.length];
    const inside = (p: P2) => (c2.x - c1.x) * (p.y - c1.y) - (c2.y - c1.y) * (p.x - c1.x) >= -1e-9;
    const inter = (p: P2, q: P2): P2 => {
      const a1 = c2.y - c1.y;
      const b1 = c1.x - c2.x;
      const d1 = a1 * c1.x + b1 * c1.y;
      const a2 = q.y - p.y;
      const b2 = p.x - q.x;
      const d2 = a2 * p.x + b2 * p.y;
      const det = a1 * b2 - a2 * b1 || 1e-12;
      return { x: (b2 * d1 - b1 * d2) / det, y: (a1 * d2 - a2 * d1) / det };
    };
    const inp = out;
    out = [];
    for (let k = 0; k < inp.length; k++) {
      const cur = inp[k];
      const prev = inp[(k + inp.length - 1) % inp.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(inter(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(inter(prev, cur));
    }
  }
  return out.length >= 3 ? polyArea(out) : 0;
}
export function netOverlaps(net: PolyNet): [number, number][] {
  const out: [number, number][] = [];
  const F = net.faces;
  const tol = 1e-4 * Math.max(...F.map((f) => polyArea(f.pts)));
  for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) if (overlapArea(F[i].pts, F[j].pts) > tol) out.push([i, j]);
  return out;
}
// 겹치지 않는 전개도만
export function validVariants(d: SolidDef): { variant: NetVariant; net: PolyNet }[] {
  const out: { variant: NetVariant; net: PolyNet }[] = [];
  for (const variant of netVariants(d)) {
    try {
      const net = buildNet(d, variant);
      if (!netOverlaps(net).length) out.push({ variant, net });
    } catch {
      /* 나무가 맞지 않으면 건너뛰어요 */
    }
  }
  return out;
}

// ---------- 분석: 점 이름 · 만나는 점 · 겹치는 선분 · 평행한 면 ----------
export const PT_NAMES = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
export const FACE_NAMES = ["가", "나", "다", "라", "마", "바", "사", "아", "자", "차", "카", "타", "파", "하"];
export type PolyInfo = {
  net: PolyNet;
  pts: P2[];
  ptName: string[];
  faceCorner: number[][];
  faceName: string[];
  folded: V3[];
  group: number[]; // 접으면 같은 꼭짓점인 점끼리 같은 번호
  meet: number[][];
  hinges: { p: number; q: number; fi: number }[];
  cuts: { p: number; q: number; fi: number; len: number; mate: number }[];
  parallel: number[]; // 평행한 면 (없으면 -1)
  area: number[];
  vertexCount: number;
  solidVert: number[]; // 점이 입체의 몇 번 꼭짓점이 되는지
};
export function analyzePoly(net: PolyNet): PolyInfo {
  const pts: P2[] = [];
  const scale = Math.max(1, ...net.faces.flatMap((f) => f.pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))));
  const tol = 1e-6 * scale;
  const idx = (p: P2) => {
    let k = pts.findIndex((q) => Math.abs(q.x - p.x) < tol && Math.abs(q.y - p.y) < tol);
    if (k < 0) {
      pts.push(p);
      k = pts.length - 1;
    }
    return k;
  };
  const rawCorner = net.faces.map((f) => f.pts.map(idx));
  // 점 이름: 위에서 아래로, 왼쪽에서 오른쪽으로
  const order = pts.map((_, i) => i).sort((i, j) => (Math.abs(pts[i].y - pts[j].y) > tol * 10 ? pts[i].y - pts[j].y : pts[i].x - pts[j].x));
  const remap = Array(pts.length);
  order.forEach((old, k) => (remap[old] = k));
  const sortedPts = order.map((i) => pts[i]);
  const faceCorner = rawCorner.map((c) => c.map((k) => remap[k]));
  const ptName = sortedPts.map((_, i) => (i < PT_NAMES.length ? PT_NAMES[i] : `${PT_NAMES[i % PT_NAMES.length]}′`));
  const owner = sortedPts.map((_, i) => faceCorner.findIndex((c) => c.includes(i)));
  const folded = sortedPts.map((p, i) => foldPoint(net, owner[i], p.x, p.y, 1));
  const ftol = 1e-4 * scale;
  const same = (a: V3, b: V3) => len(sub(a, b)) < ftol;
  const group: number[] = [];
  const reps: V3[] = [];
  folded.forEach((p) => {
    let g = reps.findIndex((q) => same(p, q));
    if (g < 0) {
      reps.push(p);
      g = reps.length - 1;
    }
    group.push(g);
  });
  const meet = folded.map((_, i) => folded.map((_, j) => j).filter((j) => j !== i && group[j] === group[i]));
  const key = (p: number, q: number) => (p < q ? `${p}-${q}` : `${q}-${p}`);
  const hingeKeys = new Set<string>();
  const hinges: PolyInfo["hinges"] = [];
  net.faces.forEach((f, fi) => {
    if (f.parent < 0) return;
    const p = faceCorner[fi][f.hinge[0]];
    const q = faceCorner[fi][f.hinge[1]];
    if (!hingeKeys.has(key(p, q))) {
      hingeKeys.add(key(p, q));
      hinges.push({ p, q, fi });
    }
  });
  const cuts: PolyInfo["cuts"] = [];
  faceCorner.forEach((c, fi) =>
    c.forEach((p, k) => {
      const q = c[(k + 1) % c.length];
      if (hingeKeys.has(key(p, q))) return;
      cuts.push({ p, q, fi, len: Math.hypot(sortedPts[p].x - sortedPts[q].x, sortedPts[p].y - sortedPts[q].y), mate: -1 });
    })
  );
  cuts.forEach((e, i) => {
    e.mate = cuts.findIndex((o, j) => j !== i && ((group[o.p] === group[e.p] && group[o.q] === group[e.q]) || (group[o.p] === group[e.q] && group[o.q] === group[e.p])));
  });
  const nrm = net.faces.map((_, fi) => {
    const P = foldPolyFace(net, fi, 1);
    return norm(cross(sub(P[1], P[0]), sub(P[2], P[0])));
  });
  const parallel = nrm.map((a, i) => nrm.findIndex((b, j) => j !== i && dot(a, b) < -0.9999));
  return {
    net,
    pts: sortedPts,
    ptName,
    faceCorner,
    faceName: net.faces.map((_, i) => FACE_NAMES[i] ?? `${i + 1}`),
    folded,
    group,
    meet,
    hinges,
    cuts,
    parallel,
    area: net.faces.map((f) => polyArea(f.pts)),
    vertexCount: reps.length,
    solidVert: sortedPts.map((_, i) => net.faces[owner[i]].vi[faceCorner[owner[i]].indexOf(i)]),
  };
}

// ---------- 겉넓이·부피 ----------
export const round1 = (x: number) => Math.round(x * 10) / 10;
export const isInt = (x: number) => Math.abs(x - Math.round(x)) < 1e-6;
// 소수 둘째 자리 안에서 딱 떨어지면 그대로(3.75), 아니면 소수 첫째 자리까지 「약」(10.39… → 약 10.4)
const exactDigits = (x: number) => (isInt(x) ? 0 : isInt(x * 10) ? 1 : isInt(x * 100) ? 2 : -1);
export const isExact = (x: number) => exactDigits(x) >= 0;
export const shown = (x: number) => (isExact(x) ? Math.round(x * 100) / 100 : round1(x)); // 화면에 보이는 값
export const fmtNum = (x: number) => `${shown(x)}`;
export const approx = (x: number) => (isExact(x) ? "" : "약 ");
// 넓이를 구할 때 쓰는 길이(삼각형의 높이 등)는 소수 둘째 자리까지 — 그래야 「밑변 × 높이 ÷ 2」로 계산한 값이 보이는 넓이와 맞아요
export const len2 = (x: number) => (isExact(x) ? shown(x) : Math.round(x * 100) / 100);
export const fmtLen = (x: number) => `${approx(x)}${len2(x)}`;
// 화면에 적는 삼각형의 넓이: 적힌 높이로 「밑변 × 높이 ÷ 2」를 계산해 어림한 값 (아이가 계산한 값과 같게)
export const triShown = (base: number, height: number) => {
  const real = (base * height) / 2;
  return isExact(real) ? shown(real) : Math.round(((base * len2(height)) / 2) * 10 + 1e-9) / 10;
};
export function measures(d: SolidDef) {
  const base = basePolygon(d);
  const baseArea = polyArea(base);
  const perim = base.reduce((s, p, i) => s + Math.hypot(base[(i + 1) % base.length].x - p.x, base[(i + 1) % base.length].y - p.y), 0);
  const baseH = d.kind !== "box" && d.n === 3 ? (d.a * Math.sqrt(3)) / 2 : 0; // 밑면이 정삼각형일 때 그 높이
  if (d.kind === "pyramid") {
    const n = d.n;
    const apo = d.a / (2 * Math.tan(Math.PI / n)); // 밑면 가운데에서 변까지
    const slant = Math.hypot(apo, d.h); // 옆면 삼각형의 높이
    const tri = (d.a * slant) / 2;
    return { baseArea, perim, baseH, slant, sideArea: tri * n, triArea: tri, surface: baseArea + tri * n, volume: (baseArea * d.h) / 3 };
  }
  const sideArea = perim * d.h;
  return { baseArea, perim, baseH, slant: 0, sideArea, triArea: 0, surface: baseArea * 2 + sideArea, volume: baseArea * d.h };
}
