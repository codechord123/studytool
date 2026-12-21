"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Point,
  Shape,
  cloneShapes,
  detectShapeKind,
  flipPoints,
  makeCircle,
  makeCross,
  makeHexagon,
  makeLShape,
  makeParallelogram,
  makeRectangle,
  makeRhombus,
  makeRightTriangle,
  makeTrapezoid,
  makeTriangle,
  mergePolygons,
  polygonArea,
  polygonCentroid,
  pointInPolygon,
  reconstructDefShape,
  rotatePoints,
  scalePoints,
  splitPolygonByLine,
  translatePoints,
  uid,
} from "@/lib/geometry";

type Tool = "draw" | "select" | "cut" | "delete" | "merge" | "measure" | "guide" | "text";
type TextNote = { id: string; x: number; y: number; text: string; color: string; scale?: number };

// 1cm = 80 world px. 카메라(scale)로 화면 크기를 자유 조절한다.
const GRID = 80;
const COLORS = ["#60a5fa", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#f87171"];
const HISTORY_LIMIT = 50;
const MIN_SCALE = 0.2;
const MAX_SCALE = 5;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

// 길이/넓이 표기 (정수 ≒ → 정수, 반정수 ≒ → x.5, 그 외 → 약 X)
function fmtLen(cm: number): string {
  const r = Math.round(cm);
  if (Math.abs(cm - r) < 0.05) return `${r}cm`;
  const h = Math.round(cm * 2) / 2;
  if (Math.abs(cm - h) < 0.05) return `${h}cm`;
  // 대각선처럼 무리수 길이 → 소수 첫째자리로 정확히 표기 ('약 6cm' 대신 '약 5.7cm')
  return `약 ${cm.toFixed(1)}cm`;
}
function fmtArea(cm2: number): string {
  const r = Math.round(cm2);
  if (Math.abs(cm2 - r) < 0.05) return `${r}cm²`;
  const h = Math.round(cm2 * 2) / 2;
  if (Math.abs(cm2 - h) < 0.05) return `${h}cm²`;
  return `약 ${cm2.toFixed(1)}cm²`;
}
// 넓이가 딱 떨어지는지(정수 또는 반정수) 판정
function isAreaNice(cm2: number): boolean {
  return Math.abs(cm2 * 2 - Math.round(cm2 * 2)) < 0.03;
}
// 🎯 슈퍼 알파(딱맞춤) 알고리즘 — 초등 학습 우선순위:
//   1순위) 모든 꼭짓점을 격자 교차점(정수 cm) 위에 올림   → 칸을 셀 수 있게
//   2순위) 그 상태에서 넓이가 '정수'가 되도록 최소한으로 보정
// 원리: 꼭짓점이 모두 격자 위이면 (신발끈 공식상) 넓이는 항상 정수 또는 반정수.
//   반정수(x.5)면, 한 꼭짓점만 '반대편 격자선'으로 한 칸 옮겨 정수로 만든다(최소 이동).
// 이미 '격자 위 + 정수 넓이'면 null 반환.
function niceAreaSnap(points: Point[]): Point[] | null {
  const n = points.length;
  if (n < 3) return null;
  // 2 × 넓이(칸²) — 꼭짓점이 격자 위면 정수. 짝수면 넓이가 정수, 홀수면 반정수.
  const doubledCells = (pts: Point[]) => {
    let d = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      d += (a.x / GRID) * (b.y / GRID) - (b.x / GRID) * (a.y / GRID);
    }
    return d;
  };
  const areaCells = (pts: Point[]) => Math.abs(doubledCells(pts)) / 2;
  const onGrid = (pts: Point[]) => pts.every((p) => Math.abs(p.x / GRID - Math.round(p.x / GRID)) < 1e-6 && Math.abs(p.y / GRID - Math.round(p.y / GRID)) < 1e-6);
  const isWhole = (pts: Point[]) => Math.abs(Math.round(doubledCells(pts)) % 2) < 1e-9;
  // 이미 격자 위 + 정수 넓이면 손대지 않음
  if (onGrid(points) && isWhole(points) && areaCells(points) > 0.4) return null;

  // 1) 모든 꼭짓점을 가장 가까운 격자 교차점으로
  const base = points.map((p) => ({ x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID }));
  if (areaCells(base) > 0.4 && isWhole(base)) return base; // 격자 위 + 넓이 정수 → 완료

  // 2) 반정수(x.5) → 한 꼭짓점을 '원래 위치의 반대편 격자선'으로 한 칸 옮겨 정수 넓이로.
  //    여러 후보 중 원래 위치에서 가장 덜 벗어나는(최소 이동) 것을 선택.
  let best: Point[] | null = null;
  let bestErr = Infinity;
  const axes: ("x" | "y")[] = ["x", "y"];
  for (let i = 0; i < n; i++) {
    for (const ax of axes) {
      const alt = base.map((p) => ({ ...p }));
      const cur = base[i][ax];
      const orig = points[i][ax];
      alt[i][ax] = cur + (orig >= cur ? GRID : -GRID); // 원래 좌표 기준 두 번째로 가까운 격자선
      if (areaCells(alt) > 0.4 && isWhole(alt)) {
        const err = Math.hypot(alt[i].x - points[i].x, alt[i].y - points[i].y);
        if (err < bestErr) { bestErr = err; best = alt; }
      }
    }
  }
  if (best) return best;
  // 3) 정수 해를 못 찾으면 격자 스냅(반정수 넓이)이라도 반환
  return areaCells(base) > 0.4 ? base : null;
}

// 🎓 학습모드: 꼭짓점 vi를 주변(±2칸) 격자점 중 '인접 두 변이 모두 정수 cm'가
//   되는 곳으로 스냅. 예) 밑변 16 삼각형의 꼭대기가 높이 14 근처면 → 높이 15로
//   옮겨 17·17·16 (피타고라스 수) 완성. 그런 곳이 없으면 null(변화 없음).
function learnSnapVertex(pts: Point[], vi: number): Point[] | null {
  const n = pts.length;
  if (n < 3 || n >= 20) return null;
  const P = pts[(vi - 1 + n) % n];
  const N = pts[(vi + 1) % n];
  const V = pts[vi];
  const near = (v: number) => Math.abs(v - Math.round(v)) < 0.02;
  const vx0 = Math.round(V.x / GRID);
  const vy0 = Math.round(V.y / GRID);
  let best: Point | null = null;
  let bestD = Infinity;
  for (let dx = -2; dx <= 2; dx++) {
    for (let dy = -2; dy <= 2; dy++) {
      const c = { x: (vx0 + dx) * GRID, y: (vy0 + dy) * GRID };
      const l1 = Math.hypot(c.x - P.x, c.y - P.y) / GRID;
      const l2 = Math.hypot(c.x - N.x, c.y - N.y) / GRID;
      if (l1 < 0.9 || l2 < 0.9) continue;
      if (!near(l1) || !near(l2)) continue; // 두 변 모두 정수일 때만 후보
      const d = Math.hypot(c.x - V.x, c.y - V.y);
      if (d < bestD) { bestD = d; best = c; }
    }
  }
  if (!best) return null;
  if (Math.abs(best.x - V.x) < 1e-6 && Math.abs(best.y - V.y) < 1e-6) return null; // 이미 그 자리
  const out = pts.map((q, i) => (i === vi ? best! : q));
  if (Math.abs(polygonArea(out)) < GRID * GRID * 0.4) return null; // 찌그러지면 취소
  return out;
}
// 🎓 학습모드: 삼각형의 세 변이 모두 정수 cm가 되도록 꼭짓점 하나를 보정 (가능할 때만)
function learnRefineTriangle(pts: Point[]): Point[] | null {
  if (pts.length !== 3) return null;
  const isInt = (v: number) => Math.abs(v - Math.round(v)) < 0.02;
  const sideLens = (q: Point[]) => q.map((p, i) => Math.hypot(q[(i + 1) % 3].x - p.x, q[(i + 1) % 3].y - p.y) / GRID);
  if (sideLens(pts).every(isInt)) return null; // 이미 모두 정수
  for (let vi = 0; vi < 3; vi++) {
    const r = learnSnapVertex(pts, vi);
    if (r && sideLens(r).every(isInt)) return r;
  }
  return null;
}

// 🪞 일반 다각형의 대칭 판별 (5-2 3단원 합동과 대칭)
//   - 선대칭: 무게중심을 지나는 후보 축(꼭짓점·변 중점 방향)마다 반사 후 자기 자신과 겹치는지 검사
//   - 점대칭: 무게중심 기준 180° 회전 후 자기 자신과 겹치는지 검사
function symmetryInfo(pts: Point[]): { axisAngles: number[]; pointSym: boolean; center: Point } {
  const n = pts.length;
  const c = polygonCentroid(pts);
  const eps = GRID * 0.07;
  const eq = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < eps;
  // 점대칭: 어떤 순환 이동 k에 대해 회전상(180°)이 원래 꼭짓점 순서와 일치하면 성립
  let pointSym = false;
  if (n % 2 === 0 && n >= 4) {
    for (let k = 0; k < n && !pointSym; k++) {
      let ok = true;
      for (let i = 0; i < n; i++) {
        const r = { x: 2 * c.x - pts[i].x, y: 2 * c.y - pts[i].y };
        if (!eq(r, pts[(i + k) % n])) { ok = false; break; }
      }
      pointSym = ok;
    }
  }
  // 선대칭: 후보 축 = 중심→각 꼭짓점, 중심→각 변 중점 방향 (mod 180°, 중복 제거)
  const axisAngles: number[] = [];
  if (n >= 3) {
    const candidates: Point[] = [];
    for (let i = 0; i < n; i++) {
      candidates.push(pts[i]);
      candidates.push({ x: (pts[i].x + pts[(i + 1) % n].x) / 2, y: (pts[i].y + pts[(i + 1) % n].y) / 2 });
    }
    for (const cand of candidates) {
      const dx = cand.x - c.x, dy = cand.y - c.y;
      if (Math.hypot(dx, dy) < eps) continue;
      let ang = Math.atan2(dy, dx);
      if (ang < 0) ang += Math.PI;
      if (ang >= Math.PI - 1e-6) ang = 0;
      if (axisAngles.some((a) => Math.abs(a - ang) < 0.02 || Math.abs(Math.abs(a - ang) - Math.PI) < 0.02)) continue;
      const ux = Math.cos(ang), uy = Math.sin(ang);
      const refl = (p: Point) => {
        const vx = p.x - c.x, vy = p.y - c.y;
        const d = vx * ux + vy * uy;
        return { x: c.x + 2 * ux * d - vx, y: c.y + 2 * uy * d - vy };
      };
      const rp = pts.map(refl);
      // 반사하면 순서가 뒤집힘 → 어떤 k에 대해 rp[i] == pts[(k - i) mod n]
      let ok = false;
      for (let k = 0; k < n && !ok; k++) {
        let good = true;
        for (let i = 0; i < n; i++) {
          if (!eq(rp[i], pts[(((k - i) % n) + n) % n])) { good = false; break; }
        }
        ok = good;
      }
      if (ok) axisAngles.push(ang);
    }
  }
  return { axisAngles, pointSym, center: c };
}

// 🪞🪞 '두 도형'의 대칭 관계 판별 — 축·대칭의 중심이 도형 '밖'(두 도형 사이)에 놓이는 경우
//   - 선대칭의 위치: 두 무게중심을 잇는 선분의 수직이등분선을 축 후보로 반사 검사
//   - 점대칭의 위치: 두 무게중심의 중점을 중심 후보로 180° 회전 검사
function pairSymmetryInfo(
  a: Point[],
  b: Point[]
): { lineSym: { m: Point; dir: Point } | null; pointSym: Point | null } {
  if (a.length !== b.length || a.length < 3 || a.length >= 20) return { lineSym: null, pointSym: null };
  const n = a.length;
  const eps = GRID * 0.07;
  const eq = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y) < eps;
  const ca = polygonCentroid(a);
  const cb = polygonCentroid(b);
  const m = { x: (ca.x + cb.x) / 2, y: (ca.y + cb.y) / 2 };
  // 점대칭의 위치
  let pointSym: Point | null = null;
  {
    const ra = a.map((p) => ({ x: 2 * m.x - p.x, y: 2 * m.y - p.y }));
    if (ra.every((p) => b.some((q) => eq(p, q)))) pointSym = m;
  }
  // 선대칭의 위치 (두 무게중심이 떨어져 있을 때만 — 축은 그 수직이등분선)
  let lineSym: { m: Point; dir: Point } | null = null;
  const dd = Math.hypot(cb.x - ca.x, cb.y - ca.y);
  if (dd > eps) {
    const ux = (cb.x - ca.x) / dd; // 축의 법선 방향
    const uy = (cb.y - ca.y) / dd;
    const refl = (p: Point) => {
      const dist = (p.x - m.x) * ux + (p.y - m.y) * uy;
      return { x: p.x - 2 * dist * ux, y: p.y - 2 * dist * uy };
    };
    const ra = a.map(refl);
    if (ra.every((p) => b.some((q) => eq(p, q)))) lineSym = { m, dir: { x: -uy, y: ux } };
  }
  return { lineSym, pointSym };
}

// 🤝 두 다각형이 서로 합동인지 (변 길이·내각의 순환열 비교, 뒤집기 포함)
function polygonsCongruent(a: Point[], b: Point[]): boolean {
  if (a.length !== b.length || a.length < 3 || a.length >= 20) return false;
  const n = a.length;
  const edges = (p: Point[]) => p.map((q, i) => Math.hypot(p[(i + 1) % n].x - q.x, p[(i + 1) % n].y - q.y));
  const ea = edges(a);
  const aa = interiorAnglesDeg(a);
  const match = (eb: number[], ab: number[]) => {
    for (let k = 0; k < n; k++) {
      let good = true;
      for (let i = 0; i < n; i++) {
        if (Math.abs(ea[i] - eb[(i + k) % n]) > GRID * 0.08 || Math.abs(aa[i] - ab[(i + k) % n]) > 2.5) { good = false; break; }
      }
      if (good) return true;
    }
    return false;
  };
  if (match(edges(b), interiorAnglesDeg(b))) return true;
  const br = [...b].reverse();
  return match(edges(br), interiorAnglesDeg(br));
}

// ===== 🔍 대응점·대응변·대응각 (5-2 «합동과 대칭») =====
// kind: 합동인 두 도형(pair) / 선대칭도형(line) / 점대칭도형(point)
// map[i] = A의 i번 꼭짓점에 대응하는 B의 꼭짓점 번호 (한 도형의 대칭이면 B === A)
type Corr = {
  kind: "pair" | "line" | "point";
  A: Point[];
  B: Point[];
  labelsA: string[];
  labelsB: string[];
  map: number[];
  axis?: { m: Point; dir: Point }; // 대칭축 (선대칭도형 / 선대칭의 위치)
  center?: Point; // 대칭의 중심 (점대칭도형 / 점대칭의 위치)
  // 선대칭도형에서 대칭축이 변의 가운데를 지나면 생기는 '만나는 점'(꼭짓점이 아님) — A에 끼워 넣고 true로 표시
  extra?: boolean[];
  src?: Point[]; // 끼워 넣기 전 원래 도형 꼭짓점 (캔버스의 도형과 같은 배열)
};
type CorrTab = "point" | "side" | "angle";
type CorrItem = { a: number; b: number; self: boolean }; // 점·각: 꼭짓점 번호 / 변: A의 변 i ↔ B의 변 b(꼭짓점 b→b+1)
const KO_VERTEX = ["ㄱ", "ㄴ", "ㄷ", "ㄹ", "ㅁ", "ㅂ", "ㅅ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const CORR_COLORS = ["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5"];
const koV = (t: number) => (t < KO_VERTEX.length ? KO_VERTEX[t] : KO_VERTEX[t % KO_VERTEX.length] + "′");

// 교과서처럼 '맨 위(같으면 왼쪽) 꼭짓점'부터 화면 시계방향으로 ㄱ, ㄴ, ㄷ… 순서
function labelOrder(pts: Point[]): number[] {
  const n = pts.length;
  let s = 0;
  for (let i = 1; i < n; i++) if (pts[i].y < pts[s].y - 1e-6 || (Math.abs(pts[i].y - pts[s].y) < 1e-6 && pts[i].x < pts[s].x)) s = i;
  let a2 = 0;
  for (let i = 0; i < n; i++) a2 += pts[i].x * pts[(i + 1) % n].y - pts[(i + 1) % n].x * pts[i].y;
  const dir = a2 > 0 ? 1 : -1; // y-아래 좌표에서 양수 = 화면 시계방향
  return Array.from({ length: n }, (_, t) => (((s + dir * t) % n) + n) % n); // t번째 이름 → 꼭짓점 번호
}

function nearestIndex(pts: Point[], p: Point): number {
  let best = 0;
  let bd = Infinity;
  pts.forEach((q, j) => {
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bd) { bd = d; best = j; }
  });
  return bd < GRID * 0.12 ? best : -1;
}

// 합동 대응 후보(변 길이·내각 순환열 일치) 중 '평행이동에 가장 가까운' 것을 고름 → 자연스러운 짝
function overlayMap(a: Point[], b: Point[]): number[] | null {
  const n = a.length;
  const edgeLens = (p: Point[]) => p.map((q, i) => Math.hypot(p[(i + 1) % n].x - q.x, p[(i + 1) % n].y - q.y));
  const ea = edgeLens(a);
  const aa = interiorAnglesDeg(a);
  const ca = polygonCentroid(a);
  const cb = polygonCentroid(b);
  let best: number[] | null = null;
  let bestCost = Infinity;
  for (const rev of [false, true]) {
    const order = Array.from({ length: n }, (_, m) => (rev ? n - 1 - m : m));
    const bp = order.map((j) => b[j]);
    const eb = edgeLens(bp);
    const ab = interiorAnglesDeg(bp);
    for (let k = 0; k < n; k++) {
      let ok = true;
      for (let i = 0; i < n && ok; i++) {
        if (Math.abs(ea[i] - eb[(i + k) % n]) > GRID * 0.08 || Math.abs(aa[i] - ab[(i + k) % n]) > 2.5) ok = false;
      }
      if (!ok) continue;
      const map = a.map((_, i) => order[(i + k) % n]);
      let cost = rev ? GRID : 0; // 뒤집지 않은 짝을 조금 더 선호
      for (let i = 0; i < n; i++) {
        cost += Math.hypot(b[map[i]].x - cb.x - (a[i].x - ca.x), b[map[i]].y - cb.y - (a[i].y - ca.y));
      }
      if (cost < bestCost) { bestCost = cost; best = map; }
    }
  }
  return best;
}

function finishCorr(c: Omit<Corr, "labelsA" | "labelsB">): Corr {
  const n = c.A.length;
  const ord = labelOrder(c.A);
  const labelsA: string[] = new Array(n);
  if (c.extra?.some(Boolean)) {
    // 꼭짓점 ㄱㄴㄷ… 먼저, 대칭축과 변이 만나는 점은 그다음 글자(ㅁ, ㅂ…)로 — 교과서 문제처럼
    let t = 0;
    for (const vi of ord) if (!c.extra[vi]) labelsA[vi] = koV(t++);
    for (const vi of ord) if (c.extra[vi]) labelsA[vi] = koV(t++);
  } else ord.forEach((vi, t) => (labelsA[vi] = koV(t)));
  if (c.kind !== "pair") return { ...c, labelsA, labelsB: labelsA };
  // 두 도형: B는 A와 '대응하는 순서'로 이름 → 삼각형 ㄱㄴㄷ ≡ 삼각형 ㄹㅁㅂ (교과서 표기)
  const labelsB: string[] = new Array(n);
  ord.forEach((vi, t) => (labelsB[c.map[vi]] = koV(n + t)));
  return { ...c, labelsA, labelsB };
}

// 대응 기준 후보: 한 도형이면 각 대칭축·점대칭, 두 도형이면 선대칭의 위치·점대칭의 위치·포개기(합동)
function corrOptions(shapesPts: Point[][], preferOverlay = false): { label: string; corr: Corr }[] | { reason: string } {
  const ok = (p: Point[]) => p.length >= 3 && p.length < 20;
  if (shapesPts.length === 1) {
    const A = shapesPts[0];
    if (!ok(A)) return { reason: "꼭짓점이 있는 다각형을 골라 주세요" };
    const info = symmetryInfo(A);
    const out: { label: string; corr: Corr }[] = [];
    // 대칭축은 세로 → 가로 → 대각선 순서, 이름도 방향으로 (화면에 그려진 축과 바로 연결되게)
    const norm = (a: number) => ((a % Math.PI) + Math.PI) % Math.PI;
    const near = (a: number, b: number) => {
      const d = Math.abs(norm(a) - norm(b));
      return Math.min(d, Math.PI - d) < 0.02;
    };
    const rank = (a: number) => (near(a, Math.PI / 2) ? -4 : near(a, 0) ? -3 : near(a, Math.PI / 4) ? -2 : near(a, (3 * Math.PI) / 4) ? -1 : norm(a));
    const axes = [...info.axisAngles].sort((a, b) => rank(a) - rank(b));
    const axisName = (a: number, k: number) =>
      near(a, Math.PI / 2) ? "│ 세로 대칭축" : near(a, 0) ? "─ 가로 대칭축" : near(a, Math.PI / 4) ? "╲ 대각선 대칭축" : near(a, (3 * Math.PI) / 4) ? "╱ 대각선 대칭축" : `대칭축 ${k + 1}`;
    axes.forEach((ang, k) => {
      const dir = { x: Math.cos(ang), y: Math.sin(ang) };
      const m = info.center;
      const refl = (p: Point) => {
        const d = (p.x - m.x) * dir.x + (p.y - m.y) * dir.y;
        return { x: m.x + 2 * d * dir.x - (p.x - m.x), y: m.y + 2 * d * dir.y - (p.y - m.y) };
      };
      // 대칭축이 변의 '안쪽'을 지나면 그 만나는 점을 끼워 넣음 (변 ㄱㄴ → 선분 ㄱㅁ + 선분 ㅁㄴ)
      const aug: Point[] = [];
      const extra: boolean[] = [];
      const side = (p: Point) => (p.x - m.x) * -dir.y + (p.y - m.y) * dir.x;
      const eps = GRID * 0.02;
      A.forEach((p, i) => {
        aug.push(p);
        extra.push(false);
        const q = A[(i + 1) % A.length];
        const s0 = side(p);
        const s1 = side(q);
        if ((s0 > eps && s1 < -eps) || (s0 < -eps && s1 > eps)) {
          const u = s0 / (s0 - s1);
          aug.push({ x: p.x + (q.x - p.x) * u, y: p.y + (q.y - p.y) * u });
          extra.push(true);
        }
      });
      const map = aug.map((p, i) => (extra[i] ? i : nearestIndex(aug, refl(p))));
      if (map.every((j) => j >= 0)) {
        out.push({ label: `🪞 ${axisName(ang, k)}`, corr: finishCorr({ kind: "line", A: aug, B: aug, map, axis: { m, dir }, extra, src: A }) });
      }
    });
    if (info.pointSym) {
      const c = info.center;
      const map = A.map((p) => nearestIndex(A, { x: 2 * c.x - p.x, y: 2 * c.y - p.y }));
      if (map.every((j) => j >= 0)) out.push({ label: "🔃 점대칭", corr: finishCorr({ kind: "point", A, B: A, map, center: c }) });
    }
    if (!out.length) return { reason: "이 도형은 선대칭도형도 점대칭도형도 아니어서, 도형 안에서 짝이 되는 점이 없어요" };
    return out;
  }
  if (shapesPts.length === 2) {
    const [A, B] = shapesPts;
    if (!ok(A) || !ok(B)) return { reason: "꼭짓점이 있는 다각형 두 개를 골라 주세요" };
    if (!polygonsCongruent(A, B)) return { reason: "두 도형이 합동이 아니에요 — 모양과 크기가 같아야 포갰을 때 완전히 겹쳐요" };
    const out: { label: string; corr: Corr }[] = [];
    const info = pairSymmetryInfo(A, B);
    if (info.lineSym) {
      const { m, dir } = info.lineSym;
      const refl = (p: Point) => {
        const d = (p.x - m.x) * dir.x + (p.y - m.y) * dir.y;
        return { x: m.x + 2 * d * dir.x - (p.x - m.x), y: m.y + 2 * d * dir.y - (p.y - m.y) };
      };
      const map = A.map((p) => nearestIndex(B, refl(p)));
      if (map.every((j) => j >= 0)) out.push({ label: "🪞 선대칭의 위치", corr: finishCorr({ kind: "pair", A, B, map, axis: info.lineSym }) });
    }
    if (info.pointSym) {
      const c = info.pointSym;
      const map = A.map((p) => nearestIndex(B, { x: 2 * c.x - p.x, y: 2 * c.y - p.y }));
      if (map.every((j) => j >= 0)) out.push({ label: "🔃 점대칭의 위치", corr: finishCorr({ kind: "pair", A, B, map, center: c }) });
    }
    const om = overlayMap(A, B);
    if (om) {
      const ov = { label: "🤝 포개기", corr: finishCorr({ kind: "pair", A, B, map: om }) };
      if (preferOverlay) out.unshift(ov);
      else out.push(ov);
    }
    if (!out.length) return { reason: "대응을 찾지 못했어요" };
    return out;
  }
  return { reason: "합동인 두 도형을 함께 고르거나(Ctrl/Shift+클릭), 대칭인 도형 하나를 골라 보세요" };
}

// 탭별 짝 목록 — 한 도형의 대칭은 (ㄴ↔ㅁ, ㅁ↔ㄴ) 같은 중복을 한 번만
function corrItems(c: Corr, tab: CorrTab): CorrItem[] {
  const n = c.A.length;
  const single = c.kind !== "pair";
  const ord = labelOrder(c.A); // 이름 순서(ㄱ, ㄴ, ㄷ…)대로 나열
  const out: CorrItem[] = [];
  for (const i of ord) {
    if (tab === "side") {
      const p = c.map[i];
      const q = c.map[(i + 1) % n];
      const j = q === (p + 1) % n ? p : q; // B에서 그 변의 번호(꼭짓점 j→j+1)
      if (single && j < i) continue;
      out.push({ a: i, b: j, self: single && j === i });
    } else {
      if (tab === "angle" && c.extra?.[i]) continue; // 변 위의 점은 각이 아님(180°)
      const j = c.map[i];
      if (single && j < i) continue;
      out.push({ a: i, b: j, self: single && j === i });
    }
  }
  return out;
}

function fmtDeg(deg: number): string {
  const r = Math.round(deg);
  return Math.abs(deg - r) < 0.3 ? `${r}°` : `약 ${r}°`;
}

// 대칭축과 변이 만나는 점 i의 양옆 꼭짓점 (그 점이 놓인 원래 변의 두 끝)
function extraEnds(c: Corr, i: number): [number, number] {
  const n = c.A.length;
  let a = (i - 1 + n) % n;
  while (c.extra?.[a]) a = (a - 1 + n) % n;
  let b = (i + 1) % n;
  while (c.extra?.[b]) b = (b + 1) % n;
  return [a, b];
}
// 꼭짓점 i의 이웃 '꼭짓점' (변 위의 점은 건너뜀) — 각의 이름용
function realNeighbor(c: Corr, i: number, step: 1 | -1): number {
  const n = c.A.length;
  let j = (i + step + n) % n;
  while (c.extra?.[j]) j = (j + step + n) % n;
  return j;
}

// 아이 눈높이 설명 문장 — big: 큰 글씨 한 줄, text: 설명, prop: 대칭의 성질(대응점일 때)
function corrDescribe(c: Corr, tab: CorrTab, it: CorrItem): { big: string; text: string; prop?: string } {
  const n = c.A.length;
  const LA = c.labelsA;
  const LB = c.labelsB;
  const fromAxis = c.kind === "line" || (c.kind === "pair" && !!c.axis);
  if (tab === "point") {
    const la = LA[it.a];
    const lb = LB[it.b];
    if (it.self && c.extra?.[it.a]) {
      const [e0, e1] = extraEnds(c, it.a);
      const half = Math.hypot(c.A[e0].x - c.A[it.a].x, c.A[e0].y - c.A[it.a].y) / GRID;
      return {
        big: `점 ${la}`,
        text: `점 ${la}은 대칭축과 변 ${LA[e0]}${LA[e1]}이 만나는 점이에요. 대칭축 위에 있어서 대응점이 자기 자신이에요.`,
        prop: `대칭축은 변 ${LA[e0]}${LA[e1]}과 수직(90°)으로 만나고, 변을 똑같이 둘로 나눠요 → 선분 ${LA[e0]}${la} = 선분 ${la}${LA[e1]} = ${fmtLen(half)}`,
      };
    }
    if (it.self) {
      return { big: `점 ${la}`, text: `점 ${la}은 대칭축 위에 있어서, 대응점이 자기 자신이에요.` };
    }
    let prop: string | undefined;
    const pa = c.A[it.a];
    const pb = c.B[it.b];
    const half = Math.hypot(pb.x - pa.x, pb.y - pa.y) / 2 / GRID;
    if (c.axis) prop = `선분 ${la}${lb}은 대칭축과 수직(90°)으로 만나고, 대칭축이 선분을 똑같이 둘로 나눠요 → ${fmtLen(half)} + ${fmtLen(half)}`;
    else if (c.center) prop = `선분 ${la}${lb}은 대칭의 중심을 지나고, 중심이 선분을 똑같이 둘로 나눠요 → ${fmtLen(half)} + ${fmtLen(half)}`;
    return { big: `점 ${la} ↔ 점 ${lb}`, text: `점 ${la}의 대응점은 점 ${lb}이에요.`, prop };
  }
  if (tab === "side") {
    const a1 = LA[it.a];
    const a2 = LA[(it.a + 1) % n];
    // B 쪽 이름은 '대응하는 순서'로 (변 ㄱㄴ ↔ 변 ㄹㅁ)
    const b1 = LB[c.map[it.a]];
    const b2 = LB[c.map[(it.a + 1) % n]];
    const p = c.A[it.a];
    const q = c.A[(it.a + 1) % n];
    const len = fmtLen(Math.hypot(q.x - p.x, q.y - p.y) / GRID);
    const ex = c.extra;
    if (ex && (ex[it.a] || ex[(it.a + 1) % n])) {
      // 대칭축이 변의 가운데를 지나 둘로 나뉜 '선분' 짝 — 선분 ㄱㅁ ↔ 선분 ㄴㅁ
      const mid = ex[it.a] ? it.a : (it.a + 1) % n;
      const [e0, e1] = extraEnds(c, mid);
      return {
        big: `선분 ${a1}${a2} ↔ 선분 ${b1}${b2}`,
        text: `대칭축이 변 ${LA[e0]}${LA[e1]}을 점 ${LA[mid]}에서 똑같이 둘로 나눠요. 선분 ${a1}${a2}의 대응변은 선분 ${b1}${b2} — 길이가 둘 다 ${len}로 같아요!`,
      };
    }
    if (it.self) {
      return { big: `변 ${a1}${a2}`, text: `변 ${a1}${a2}은 대칭${fromAxis ? "축" : "의 중심"}이 한가운데를 지나서, 대응변이 자기 자신이에요. (${len})` };
    }
    return { big: `변 ${a1}${a2} ↔ 변 ${b1}${b2}`, text: `변 ${a1}${a2}의 대응변은 변 ${b1}${b2} — 길이가 둘 다 ${len}로 같아요!` };
  }
  const prevA = realNeighbor(c, it.a, -1);
  const nextA = realNeighbor(c, it.a, 1);
  const nameA = `${LA[prevA]}${LA[it.a]}${LA[nextA]}`;
  const nameB = `${LB[c.map[prevA]]}${LB[c.map[it.a]]}${LB[c.map[nextA]]}`;
  const deg = fmtDeg(interiorAnglesDeg(c.A)[it.a]);
  if (it.self) {
    return { big: `각 ${nameA}`, text: `각 ${nameA}은 대칭축이 가운데를 지나서, 대응각이 자기 자신이에요. (${deg})` };
  }
  return { big: `각 ${nameA} ↔ 각 ${nameB}`, text: `각 ${nameA}의 대응각은 각 ${nameB} — 크기가 둘 다 ${deg}로 같아요!` };
}

// 🔍 대응 이름표 위치 — 대칭축과 변이 만나는 점은 도형 '안쪽', 축 옆으로 (바깥의 변 길이 이름표와 겹치지 않게)
function corrLabelAt(c: Corr, i: number, off: number): Point {
  if (!c.extra?.[i]) return corrLabelPos(c.A, i, off);
  const n = c.A.length;
  const p = c.A[i];
  const q = c.A[(i + 1) % n];
  const L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  const ux = (q.x - p.x) / L;
  const uy = (q.y - p.y) / L;
  const g = polygonCentroid(c.src ?? c.A);
  let nx = -uy;
  let ny = ux;
  if ((g.x - p.x) * nx + (g.y - p.y) * ny < 0) {
    nx = -nx;
    ny = -ny;
  }
  // 직각 표시(└)는 다음 꼭짓점 쪽에 그리므로 이름표는 반대쪽에
  return { x: p.x + nx * off * 0.95 - ux * off * 0.85, y: p.y + ny * off * 0.95 - uy * off * 0.85 };
}

// 꼭짓점 이름표 위치: 각의 이등분선 바깥쪽
function corrLabelPos(pts: Point[], i: number, off: number): Point {
  const n = pts.length;
  const cur = pts[i];
  const prev = pts[(i - 1 + n) % n];
  const next = pts[(i + 1) % n];
  const l1 = Math.hypot(prev.x - cur.x, prev.y - cur.y) || 1;
  const l2 = Math.hypot(next.x - cur.x, next.y - cur.y) || 1;
  let bx = -((prev.x - cur.x) / l1 + (next.x - cur.x) / l2);
  let by = -((prev.y - cur.y) / l1 + (next.y - cur.y) / l2);
  let bl = Math.hypot(bx, by);
  if (bl < 1e-3) {
    bx = -(next.y - cur.y) / l2;
    by = (next.x - cur.x) / l2;
    bl = 1;
  }
  bx /= bl;
  by /= bl;
  if (interiorAnglesDeg(pts)[i] > 180) { bx = -bx; by = -by; } // 오목 꼭짓점은 반대쪽이 바깥
  return { x: cur.x + bx * off, y: cur.y + by * off };
}

// 한 변의 '표시 길이'(라벨에 보이는 값)를 소수 첫째자리 단위 수치로 반환
function niceLenCm(cm: number): number {
  const r = Math.round(cm);
  if (Math.abs(cm - r) < 0.05) return r;
  const h = Math.round(cm * 2) / 2;
  if (Math.abs(cm - h) < 0.05) return h;
  // 어림값은 소수 첫째자리 (예: 5.66 → 5.7)
  return Math.round(cm * 10) / 10;
}
// 둘레 = 화면에 보이는 각 변 라벨의 합 (아이가 변을 더한 값과 일치, 깔끔한 수)
function displayPerimeterCm(points: Point[]): number {
  const n = points.length;
  if (n < 2) return 0;
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i];
    const b = points[(i + 1) % n];
    sum += niceLenCm(Math.hypot(b.x - a.x, b.y - a.y) / GRID);
  }
  return sum;
}

type Camera = { scale: number; tx: number; ty: number };
type Measurement = { id: string; a: Point; b: Point };
type Guide = { id: string; a: Point; b: Point };
type Segment = Measurement; // {id,a,b} 공통 구조
type ActiveAux = { kind: "guide" | "measure"; id: string } | null;

// 되돌리기 단위 — 도형뿐 아니라 측정선·가이드까지 함께 스냅샷
type Snapshot = { shapes: Shape[]; measurements: Measurement[]; guides: Guide[]; texts: TextNote[] };
function cloneSegs<T extends Segment>(arr: T[]): T[] {
  return arr.map((m) => ({ ...m, a: { ...m.a }, b: { ...m.b } }));
}

type DragMode =
  | { type: "none" }
  | { type: "pan"; sx: number; sy: number; startCam: Camera; moved?: boolean; maybeDeselect?: boolean }
  | {
      type: "translate";
      shapeId: string;
      startPointer: Point;
      startPoints: Point[];
      startGhosts?: Point[][];
      group?: { id: string; startPoints: Point[]; startGhosts?: Point[][] }[];
    }
  | { type: "vertex"; shapeId: string; vertexIndex: number; startCenter?: Point; startPoints?: Point[] }
  | {
      type: "rotate";
      shapeId: string;
      center: Point;
      startAngle: number;
      startPoints: Point[];
      startGhosts?: Point[][];
    }
  | { type: "cut"; start: Point; current: Point }
  | { type: "measure"; start: Point; current: Point }
  | { type: "guide"; start: Point; current: Point }
  // 가이드/측정선 편집
  | { type: "auxEnd"; kind: "guide" | "measure"; id: string; end: "a" | "b" }
  | { type: "auxMove"; kind: "guide" | "measure"; id: string; startA: Point; startB: Point; startPointer: Point }
  | { type: "symAxis" } // 🪞 선대칭 그리기: 대칭축(세로선) 옮기기
  | { type: "symLine"; start: Point; current: Point } // 🔎 대칭 찾기 게임: 대칭축 긋기
  | { type: "symCenter" } // 🔃 점대칭 그리기: 대칭의 중심 옮기기
  | { type: "textMove"; id: string; startPointer: Point; startX: number; startY: number; downSX: number; downSY: number; wasActive: boolean }
  | { type: "textResize"; id: string; startPointer: Point; startScale: number; startW: number; startH: number }
  | { type: "circleResize"; shapeId: string; center: Point };

// 점 p에서 선분 a-b까지의 최단 거리
function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const L2 = dx * dx + dy * dy || 1;
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

// 축에 평행한 직사각형이면 {x,y,w,h}(월드px) 반환, 아니면 null — 격자 칸 시각화용
function axisAlignedRect(pts: Point[]): { x: number; y: number; w: number; h: number } | null {
  if (pts.length !== 4) return null;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const w = maxX - minX;
  const h = maxY - minY;
  if (w < 1 || h < 1) return null;
  const corners = [
    { x: minX, y: minY },
    { x: maxX, y: minY },
    { x: maxX, y: maxY },
    { x: minX, y: maxY },
  ];
  for (const p of pts) {
    if (!corners.some((c) => Math.abs(c.x - p.x) < 0.5 && Math.abs(c.y - p.y) < 0.5)) return null;
  }
  return { x: minX, y: minY, w, h };
}

// 축에 평행한 직각 다각형(ㄴ자·십자·직사각형)의 내부 단위 칸 목록을 반환. 아니면 null.
// 칸은 도형의 좌상단 모서리 기준으로 정렬하므로, 도형이 절대 격자선과 어긋나 있어도(반-칸 이동 등) 동작한다.
function gridCells(pts: Point[]): { x: number; y: number }[] | null {
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.abs(a.x - b.x) > 0.5 && Math.abs(a.y - b.y) > 0.5) return null; // 대각선 변 → 제외
  }
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const cols = Math.round((maxX - minX) / GRID);
  const rows = Math.round((maxY - minY) / GRID);
  if (cols < 1 || rows < 1 || cols * rows > 800) return null;
  // 가로/세로가 정수 칸 수여야 함 (모서리 기준 정렬이므로 절대 위치는 무관)
  if (Math.abs(maxX - minX - cols * GRID) > 0.1 * GRID) return null;
  if (Math.abs(maxY - minY - rows * GRID) > 0.1 * GRID) return null;
  const cells: { x: number; y: number }[] = [];
  for (let i = 0; i < cols; i++)
    for (let j = 0; j < rows; j++) {
      const c = { x: minX + (i + 0.5) * GRID, y: minY + (j + 0.5) * GRID };
      if (pointInPolygon(c, pts)) cells.push({ x: minX + i * GRID, y: minY + j * GRID });
    }
  return cells.length ? cells : null;
}

// 각 꼭짓점의 내각(도) — 오목(reflex) 꼭짓점은 180°보다 큼. 합은 (n-2)×180°.
function interiorAnglesDeg(pts: Point[]): number[] {
  const n = pts.length;
  if (n < 3) return [];
  let area2 = 0;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % n];
    area2 += a.x * b.y - b.x * a.y;
  }
  const ccw = area2 > 0;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const prev = pts[(i - 1 + n) % n];
    const cur = pts[i];
    const next = pts[(i + 1) % n];
    const v1x = prev.x - cur.x, v1y = prev.y - cur.y;
    const v2x = next.x - cur.x, v2y = next.y - cur.y;
    const th = Math.atan2(Math.abs(v1x * v2y - v1y * v2x), v1x * v2x + v1y * v2y); // 0..π
    let deg = (th * 180) / Math.PI;
    const crossEdge = (cur.x - prev.x) * (next.y - cur.y) - (cur.y - prev.y) * (next.x - cur.x);
    const reflex = ccw ? crossEdge < 0 : crossEdge > 0;
    if (reflex) deg = 360 - deg;
    out.push(deg);
  }
  return out;
}

// 칸세기 모드: 어떤 다각형이든 모눈 칸을 '꽉 찬 칸'과 '걸친 칸'으로 분류 (넓이 어림용)
function gridCountCells(pts: Point[]): { full: Point[]; partial: Point[] } | null {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const i0 = Math.floor(minX / GRID);
  const i1 = Math.ceil(maxX / GRID);
  const j0 = Math.floor(minY / GRID);
  const j1 = Math.ceil(maxY / GRID);
  if ((i1 - i0) * (j1 - j0) > 2000) return null; // 너무 큰 도형은 생략
  const eps = GRID * 0.06;
  const full: Point[] = [];
  const partial: Point[] = [];
  for (let i = i0; i < i1; i++)
    for (let j = j0; j < j1; j++) {
      const x = i * GRID;
      const y = j * GRID;
      const samples: [number, number][] = [
        [x + eps, y + eps],
        [x + GRID - eps, y + eps],
        [x + GRID - eps, y + GRID - eps],
        [x + eps, y + GRID - eps],
        [x + GRID / 2, y + GRID / 2],
      ];
      let inside = 0;
      for (const [sx, sy] of samples) if (pointInPolygon({ x: sx, y: sy }, pts)) inside++;
      if (inside === 5) full.push({ x, y });
      else if (inside > 0) partial.push({ x, y });
    }
  return full.length || partial.length ? { full, partial } : null;
}

function boundsOf(pts: Point[]) {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  return { minX, maxX, minY, maxY, cx: (minX + maxX) / 2, cy: (minY + maxY) / 2 };
}

// 이동 중 다른 도형의 모서리/중심에 정렬(스마트 가이드). dx,dy=보정량, vx/hy=정렬선 좌표
function alignSnap(pts: Point[], all: Shape[], excludeId: string, tol: number) {
  const me = boundsOf(pts);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const s of all) {
    if (s.id === excludeId) continue;
    const b = boundsOf(s.points);
    xs.push(b.minX, b.cx, b.maxX);
    ys.push(b.minY, b.cy, b.maxY);
  }
  const mX = [me.minX, me.cx, me.maxX];
  const mY = [me.minY, me.cy, me.maxY];
  let dx = 0;
  let bestX = tol;
  for (const a of mX) for (const t of xs) {
    const d = Math.abs(t - a);
    if (d < bestX) {
      bestX = d;
      dx = t - a;
    }
  }
  let dy = 0;
  let bestY = tol;
  for (const a of mY) for (const t of ys) {
    const d = Math.abs(t - a);
    if (d < bestY) {
      bestY = d;
      dy = t - a;
    }
  }
  const vx = new Set<number>();
  const hy = new Set<number>();
  for (const t of xs) for (const a of mX) if (Math.abs(a + dx - t) < 0.5) vx.add(t);
  for (const t of ys) for (const a of mY) if (Math.abs(a + dy - t) < 0.5) hy.add(t);
  return { dx, dy, vx: Array.from(vx), hy: Array.from(hy) };
}

function placeAtCenter(pts: Point[], cx: number, cy: number): Point[] {
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const mx = (Math.max(...xs) + Math.min(...xs)) / 2;
  const my = (Math.max(...ys) + Math.min(...ys)) / 2;
  return pts.map((p) => ({ x: p.x - mx + cx, y: p.y - my + cy }));
}

type Preset = { id: string; label: string; formula: string; build: () => Point[]; defKind?: Shape["defKind"] };

// 정n각형 (꼭짓점이 위를 향하도록, 외접원 반지름 R)
function makeRegular(n: number, R: number): Point[] {
  const pts: Point[] = [];
  const start = -Math.PI / 2;
  for (let i = 0; i < n; i++) {
    const a = start + (i * 2 * Math.PI) / n;
    pts.push({ x: R * Math.cos(a), y: R * Math.sin(a) });
  }
  return pts;
}
// 한 변 길이를 '정수 cm(sideUnits칸)'로 딱 떨어지게 만드는 정n각형 → 변 라벨이 '약' 없이 정확
function makeRegularSide(n: number, sideUnits: number): Point[] {
  const R = (sideUnits * GRID) / (2 * Math.sin(Math.PI / n));
  return makeRegular(n, R);
}

// 꼭짓점을 옮길 때 '정각(15°배수)·정수 변길이'에 자동으로 딱 맞춰주는 스냅.
// P·N = 옮기는 꼭짓점의 두 이웃(고정). 맞을 게 없으면 null.
function snapVertexNice(raw: Point, P: Point, N: Point, tolWorld: number): Point | null {
  const STEP = Math.PI / 12; // 15°
  const TOLA = (Math.PI / 180) * 8; // 변 방향 허용오차
  const angDiff = (a: number, b: number) => {
    let d = Math.abs(a - b) % (2 * Math.PI);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  };
  const dP = Math.atan2(raw.y - P.y, raw.x - P.x);
  const dN = Math.atan2(raw.y - N.y, raw.x - N.x);
  const sP = Math.round(dP / STEP) * STEP;
  const sN = Math.round(dN / STEP) * STEP;
  const okP = angDiff(dP, sP) < TOLA;
  const okN = angDiff(dN, sN) < TOLA;
  // 1) 두 변 방향이 모두 예쁜 각 → 두 반직선의 교점(꼭짓점 내각·양쪽 각이 모두 깔끔)
  if (okP && okN) {
    const c1 = Math.cos(sP), s1 = Math.sin(sP), c2 = Math.cos(sN), s2 = Math.sin(sN);
    const den = c1 * s2 - s1 * c2;
    if (Math.abs(den) > 1e-6) {
      const t = ((N.x - P.x) * s2 - (N.y - P.y) * c2) / den;
      const I = { x: P.x + t * c1, y: P.y + t * s1 };
      if (Math.hypot(I.x - raw.x, I.y - raw.y) < tolWorld * 2.2) return I;
    }
  }
  // 2) 한 변만 예쁜 방향 → 그 방향 위에 두고, 길이는 정수 칸에 가까우면 스냅
  const single = (pivot: Point, dir: number, ok: boolean): Point | null => {
    if (!ok) return null;
    let len = Math.hypot(raw.x - pivot.x, raw.y - pivot.y);
    const gi = Math.round(len / GRID) * GRID;
    if (Math.abs(len - gi) < tolWorld) len = gi;
    return { x: pivot.x + len * Math.cos(dir), y: pivot.y + len * Math.sin(dir) };
  };
  const cP = single(P, sP, okP);
  const cN = single(N, sN, okN);
  const dist = (p: Point | null) => (p ? Math.hypot(p.x - raw.x, p.y - raw.y) : Infinity);
  if (cP && dist(cP) <= dist(cN)) return cP;
  if (cN) return cN;
  // 3) 두 이웃 모두에게 정수 cm 거리(그리고 격자 위)인 자리를 탐색 → 마름모·정삼각형 등 만들 때 유용
  //    포인터 주변 반칸 격자에서 두 거리가 모두 반정수(0.5cm 단위)에 아주 가까운 자리를 고름.
  const HALF = GRID / 2;
  const cxg = Math.round(raw.x / HALF) * HALF;
  const cyg = Math.round(raw.y / HALF) * HALF;
  const R = 3; // ±3 * 반칸 = ±1.5cm 반경 검색
  let best: { p: Point; score: number } | null = null;
  const isNice = (len: number) => {
    const halfN = Math.round(len / HALF);
    return { ok: Math.abs(len - halfN * HALF) < 0.05 * GRID, err: Math.abs(len - halfN * HALF) };
  };
  for (let dx = -R; dx <= R; dx++) {
    for (let dy = -R; dy <= R; dy++) {
      const q = { x: cxg + dx * HALF, y: cyg + dy * HALF };
      const lP = Math.hypot(q.x - P.x, q.y - P.y);
      const lN = Math.hypot(q.x - N.x, q.y - N.y);
      const aP = isNice(lP);
      const aN = isNice(lN);
      if (!aP.ok || !aN.ok) continue;
      const pull = Math.hypot(q.x - raw.x, q.y - raw.y);
      if (pull > tolWorld * 2) continue;
      const score = pull + (aP.err + aN.err) * 20;
      if (!best || score < best.score) best = { p: q, score };
    }
  }
  return best ? best.p : null;
}

const PRESETS: Preset[] = [
  { id: "square", label: "정사각형", formula: "한 변 × 한 변", build: () => makeRectangle(0, 0, 4 * GRID, 4 * GRID) },
  { id: "rect", label: "직사각형", formula: "가로 × 세로", build: () => makeRectangle(0, 0, 8 * GRID, 4 * GRID) },
  { id: "rtri", label: "직각삼각형", formula: "밑변 × 높이 ÷ 2", build: () => makeRightTriangle(0, 0, 6 * GRID, 4 * GRID) },
  { id: "tri", label: "삼각형", formula: "밑변 × 높이 ÷ 2", build: () => makeTriangle(0, 0, 6 * GRID, 4 * GRID) },
  { id: "para", label: "평행사변형", formula: "밑변 × 높이", build: () => makeParallelogram(0, 0, 6 * GRID, 4 * GRID, 2 * GRID) },
  { id: "trap", label: "사다리꼴", formula: "(윗변 + 아랫변) × 높이 ÷ 2", build: () => makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID) },
  { id: "rhom", label: "마름모", formula: "대각선 × 대각선 ÷ 2", build: () => makeRhombus(0, 0, 8 * GRID, 6 * GRID), defKind: "rhombus" },
  { id: "circle", label: "원", formula: "반지름 × 반지름 × π", build: () => makeCircle(0, 0, 3 * GRID), defKind: { circle: 3 } },
  { id: "reg3", label: "정삼각형", formula: "밑변 × 높이 ÷ 2", build: () => makeRegularSide(3, 6), defKind: { regular: 3 } },
  { id: "reg5", label: "정오각형", formula: "삼각형 5개로 나누기", build: () => makeRegularSide(5, 4), defKind: { regular: 5 } },
  { id: "hex", label: "정육각형", formula: "삼각형 6개로 나누기", build: () => makeHexagon(0, 0, 3 * GRID), defKind: { regular: 6 } },
  { id: "reg8", label: "정팔각형", formula: "삼각형 8개로 나누기", build: () => makeRegularSide(8, 3), defKind: { regular: 8 } },
  // 정10·정12각형은 초등 5-6학년 커리큘럼 밖 → 인지 부담 완화 위해 제거
  { id: "lshape", label: "ㄴ자 모양", formula: "두 직사각형 합", build: () => makeLShape(0, 0, 6 * GRID, 4 * GRID, 2 * GRID, 2 * GRID) },
  { id: "cross", label: "십자 모양", formula: "정사각형 5개", build: () => makeCross(0, 0, 2 * GRID, 2 * GRID) },
];

type Scenario = { label: string; hint: string; build: (cx: number, cy: number) => Shape[] };
type ScenarioGroup = { shape: string; formula: string; scenarios: Scenario[] };

function S(color: string, pts: Point[]): Shape {
  return { id: uid(), color, points: pts };
}

const SCENARIO_GROUPS: ScenarioGroup[] = [
  {
    shape: "🔷 사다리꼴의 넓이",
    formula: "(윗변 + 아랫변) × 높이 ÷ 2",
    scenarios: [
      {
        label: "① 같은 사다리꼴 두 개 → 평행사변형",
        hint: "똑같은 사다리꼴 두 개 중 하나를 180° 돌려서 옆에 붙여 보세요. 평행사변형(밑변=윗변+아랫변, 높이는 그대로)이 돼요. ➜ 사다리꼴 넓이 = (윗변+아랫변)×높이÷2",
        build: (cx, cy) => [
          S(COLORS[0], placeAtCenter(makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID), cx - 5 * GRID, cy)),
          S(COLORS[1], placeAtCenter(makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID), cx + 5 * GRID, cy)),
        ],
      },
      {
        label: "② 가운데에서 잘라 → 직사각형",
        hint: "사다리꼴을 ‘높이의 절반(중간선)’ 위치에서 가로로 잘라 보세요. 위쪽 조각을 좌우로 뒤집어 옆에 붙이면 직사각형이 돼요. 가로 = (윗변+아랫변)÷2, 세로 = 높이. ➜ 같은 공식이 나와요!",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID), cx, cy))],
      },
      {
        label: "③ 대각선으로 잘라 → 두 개의 삼각형",
        hint: "사다리꼴에 대각선을 그어 잘라 보면 두 개의 삼각형이 나와요. 각 삼각형의 넓이는 ‘밑변×높이÷2’. 두 삼각형 넓이의 합 = (윗변+아랫변)×높이÷2",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID), cx, cy))],
      },
      {
        label: "④ 직사각형 + 삼각형들로 나누기",
        hint: "윗변 양 끝에서 아래로 수직선을 그어 자르면, 가운데 직사각형 + 양쪽 직각삼각형이 돼요. 각 부분의 넓이를 따로 구해서 더해 봐요.",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeTrapezoid(0, 0, 2 * GRID, 6 * GRID, 4 * GRID), cx, cy))],
      },
    ],
  },
  {
    shape: "🔶 평행사변형의 넓이",
    formula: "밑변 × 높이",
    scenarios: [
      {
        label: "① 끝을 잘라 옮기기 → 직사각형",
        hint: "평행사변형의 한쪽 끝에서 수직으로 잘라 잘린 직각삼각형을 반대편으로 옮겨 붙여 보세요. ‘🔗 합치기’로 합치면 직사각형이 돼요. ➜ 평행사변형 넓이 = 밑변 × 높이",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeParallelogram(0, 0, 6 * GRID, 4 * GRID, 2 * GRID), cx, cy))],
      },
      {
        label: "② 대각선으로 잘라 → 두 개의 합동 삼각형",
        hint: "대각선으로 한 번 자르면 똑같은 삼각형 두 개가 나와요. 한 삼각형의 넓이는 평행사변형의 절반: 밑변×높이÷2",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeParallelogram(0, 0, 6 * GRID, 4 * GRID, 2 * GRID), cx, cy))],
      },
    ],
  },
  {
    shape: "🔺 삼각형의 넓이",
    formula: "밑변 × 높이 ÷ 2",
    scenarios: [
      {
        label: "① 직각삼각형 두 개 → 직사각형",
        hint: "똑같은 직각삼각형 두 개 중 하나를 180° 돌려서 빗변끼리 맞붙이면 직사각형이 돼요. 두 개로 직사각형이 되니까 한 개는 그 절반!",
        build: (cx, cy) => [
          S(COLORS[0], placeAtCenter(makeRightTriangle(0, 0, 6 * GRID, 4 * GRID), cx - 4 * GRID, cy)),
          S(COLORS[1], placeAtCenter(makeRightTriangle(0, 0, 6 * GRID, 4 * GRID), cx + 4 * GRID, cy)),
        ],
      },
      {
        label: "② 일반 삼각형 두 개 → 평행사변형",
        hint: "직각이 아닌 삼각형도 똑같이! 한 개를 180° 돌려 한 변을 맞붙이면 평행사변형이 만들어져요. 그 절반이 삼각형의 넓이.",
        build: (cx, cy) => [
          S(COLORS[0], placeAtCenter(makeTriangle(0, 0, 6 * GRID, 4 * GRID), cx - 4 * GRID, cy)),
          S(COLORS[1], placeAtCenter(makeTriangle(0, 0, 6 * GRID, 4 * GRID), cx + 4 * GRID, cy)),
        ],
      },
    ],
  },
  {
    shape: "💎 마름모의 넓이",
    formula: "한 대각선 × 다른 대각선 ÷ 2",
    scenarios: [
      {
        label: "① 두 대각선으로 잘라 → 4개의 직각삼각형",
        hint: "마름모의 두 대각선을 따라 자르면 똑같은 직각삼각형 4개가 나와요. 이들을 다시 배치하면 가로=대각선1, 세로=대각선2÷2인 직사각형이 돼요.",
        build: (cx, cy) => [S(COLORS[2], placeAtCenter(makeRhombus(0, 0, 6 * GRID, 4 * GRID), cx, cy))],
      },
      {
        label: "② 마름모를 둘러싼 직사각형",
        hint: "두 대각선 길이를 가로·세로로 하는 직사각형 안에 마름모가 딱 들어가요. 마름모는 그 직사각형의 절반!",
        build: (cx, cy) => [
          S(COLORS[2], placeAtCenter(makeRhombus(0, 0, 6 * GRID, 4 * GRID), cx, cy)),
          S(COLORS[3], placeAtCenter(makeRectangle(0, 0, 6 * GRID, 4 * GRID), cx, cy)),
        ],
      },
    ],
  },
  {
    shape: "▭ 직사각형의 넓이",
    formula: "가로 × 세로",
    scenarios: [
      {
        label: "① 격자 칸 세어 보기",
        hint: "직사각형 안에 모눈 칸이 몇 개 들어가는지 세어 보세요. ‘가로 칸 수 × 세로 칸 수’가 칸의 개수, 즉 넓이(cm²)예요.",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeRectangle(0, 0, 6 * GRID, 4 * GRID), cx, cy))],
      },
      {
        label: "② 대각선으로 잘라 → 직각삼각형 두 개",
        hint: "직사각형을 대각선으로 자르면 똑같은 직각삼각형 두 개가 돼요. 그래서 직각삼각형의 넓이는 ‘가로×세로÷2’.",
        build: (cx, cy) => [S(COLORS[0], placeAtCenter(makeRectangle(0, 0, 6 * GRID, 4 * GRID), cx, cy))],
      },
    ],
  },
];

// ===== 탐구(조작) 레슨 — 아이가 직접 조작해 공식을 유도 =====
type FillBlank = { parts: string[]; answers: string[]; options: string[] }; // parts.length === answers.length + 1
type Challenge = { question: string; answer: number; unit: string; solution: string; tolerance?: number };
type LessonStep = {
  prompt?: string;
  hint?: string;
  tool?: Tool;
  manual?: boolean; // 자동 감지 불가(관찰형) → '다음' 버튼
  final?: boolean; // 공식 공개 단계
  done?: (shapes: Shape[], reference: Shape[]) => boolean; // 목표 상태 감지(작업 도형 + 비교용 박제)
  success?: string;
  fill?: FillBlank; // 빈칸 채우기 정리
  challenge?: Challenge; // 적용 챌린지(자동 채점)
  drawMode?: "none" | "line" | "point"; // 이 단계에서 켤 대칭 그리기 모드
};
type Lesson = {
  id: string;
  title: string;
  formula: string;
  // working: 아이가 조작하는 도형 / reference: 비교용 박제(읽기 전용 점선)
  build: (cx: number, cy: number) => { working: Shape[]; reference: Shape[] };
  steps: LessonStep[];
  group?: "area" | "sym"; // 서랍에서 묶어 보여줄 단원
  hideAreaCompare?: boolean; // '원본 넓이 → 현재' 비교 숨김 (넓이와 무관한 레슨)
  refLabel?: string; // 비교용 박제 위 안내 문구
  corrMode?: "refPair" | "single"; // 🔍 대응을 자동으로 보여줄 대상 (박제↔작업 도형 / 작업 도형 하나)
  setupSymmetry?: boolean; // 시작할 때 🪞 대칭 표시 켜기
};

// 의미 라벨 (각 도형 빌더의 점 순서에 맞춰 부여)
const TRAP_LABELS = ["윗변", "오른쪽 빗변", "아랫변", "왼쪽 빗변"];
const PARA_LABELS = ["윗변", "오른쪽 변", "아랫변", "왼쪽 변"];
const TRI_LABELS = ["밑변", "오른쪽 변", "왼쪽 변"];
const RTRI_LABELS = ["밑변", "빗변", "높이"];
const RECT_LABELS = ["윗변(가로)", "오른쪽(세로)", "아랫변(가로)", "왼쪽(세로)"];

function withLabels(color: string, pts: Point[], labels: string[]): Shape {
  return { id: uid(), color, points: pts, edgeLabels: labels };
}
function asReference(s: Shape): Shape {
  return { ...s, id: uid(), isReference: true };
}

const LESSONS: Lesson[] = [
  {
    id: "trapezoid",
    title: "사다리꼴 → 평행사변형",
    formula: "(윗변 + 아랫변) × 높이 ÷ 2",
    build: (cx, cy) => {
      const top = 2 * GRID,
        bot = 6 * GRID,
        h = 4 * GRID;
      const w1 = withLabels(COLORS[3], placeAtCenter(makeTrapezoid(0, 0, top, bot, h), cx - 4.5 * GRID, cy + 0.5 * GRID), TRAP_LABELS);
      const w2 = withLabels(COLORS[1], placeAtCenter(makeTrapezoid(0, 0, top, bot, h), cx + 4.5 * GRID, cy + 0.5 * GRID), TRAP_LABELS);
      const ref = asReference(withLabels(COLORS[3], placeAtCenter(makeTrapezoid(0, 0, top, bot, h), cx, cy - 6 * GRID), TRAP_LABELS));
      return { working: [w1, w2], reference: [ref] };
    },
    steps: [
      {
        prompt:
          "🎯 똑같은 사다리꼴 두 개로 '평행사변형'을 만들어 보세요! 한 도형을 선택해 ↷180° 로 돌린 뒤, 빗변끼리 맞붙이고 🔗 합치기를 누르세요.",
        hint: "기울어진 변(빗변)끼리 정확히 맞붙여야 합쳐져요. 🧲 자석을 켜고 천천히 가까이 가져가 보세요!",
        tool: "select",
        done: (shapes) =>
          shapes.length === 1 &&
          detectShapeKind(shapes[0].points).name === "평행사변형" &&
          Math.abs(polygonArea(shapes[0].points) / (GRID * GRID) - 32) < 1.5,
        success: "🎉 평행사변형! 밑변에 '윗변 + 아랫변'이라고 보여요? 두 라벨이 합쳐졌어요!",
      },
      {
        prompt:
          "📏 평행사변형 넓이 = 밑변 × 높이 = (윗변 + 아랫변) × 높이. 그런데 이건 똑같은 사다리꼴 '두 개'로 만든 거예요. 위에 점선의 원본과 비교해 봐요!",
        manual: true,
      },
      {
        fill: {
          parts: ["똑같은 사다리꼴 ", "개를 붙이면 ", "이 돼요. 그 넓이는 (윗변 + 아랫변) × ", " 이고, 사다리꼴은 그 ", " 이에요."],
          answers: ["2", "평행사변형", "높이", "절반"],
          options: ["2", "3", "평행사변형", "삼각형", "높이", "둘레", "절반", "두 배"],
        },
      },
      {
        challenge: {
          question: "윗변 3cm, 아랫변 7cm, 높이 4cm인 사다리꼴의 넓이는?",
          answer: 20,
          unit: "cm²",
          solution: "(3 + 7) × 4 ÷ 2 = 20",
        },
      },
      {
        prompt: "💡 그러니까 사다리꼴 한 개의 넓이 = (윗변 + 아랫변) × 높이 ÷ 2 — 직접 만들어 알아냈어요!",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "triangle",
    title: "삼각형 → 평행사변형",
    formula: "밑변 × 높이 ÷ 2",
    build: (cx, cy) => {
      const W = 6 * GRID,
        H = 4 * GRID;
      const w1 = withLabels(COLORS[2], placeAtCenter(makeTriangle(0, 0, W, H), cx - 4 * GRID, cy + 0.5 * GRID), TRI_LABELS);
      const w2 = withLabels(COLORS[0], placeAtCenter(makeTriangle(0, 0, W, H), cx + 4 * GRID, cy + 0.5 * GRID), TRI_LABELS);
      const ref = asReference(withLabels(COLORS[2], placeAtCenter(makeTriangle(0, 0, W, H), cx, cy - 6 * GRID), TRI_LABELS));
      return { working: [w1, w2], reference: [ref] };
    },
    steps: [
      {
        prompt: "🎯 똑같은 삼각형 두 개로 '평행사변형'을 만들어 보세요! 한 개를 ↷180° 돌려 한 변을 맞붙이고 🔗 합치기.",
        hint: "어느 변에 붙여도 돼요! 한 변이 완전히 겹쳐야 해요. 🧲 자석을 켜면 정확해져요.",
        tool: "select",
        done: (shapes) => {
          if (shapes.length !== 1) return false;
          const kind = detectShapeKind(shapes[0].points).name;
          if (!["평행사변형", "직사각형", "마름모"].includes(kind)) return false;
          return Math.abs(polygonArea(shapes[0].points) / (GRID * GRID) - 24) < 1.5;
        },
        success: "🎉 평행사변형이 됐어요! 두 삼각형으로 만든 거예요.",
      },
      {
        prompt: "📏 평행사변형 넓이 = 밑변 × 높이. 이건 똑같은 삼각형 '두 개'로 만든 거예요. 위 원본과 같은 모양·크기죠?",
        manual: true,
      },
      {
        fill: {
          parts: ["똑같은 삼각형 ", "개를 붙이면 ", "이 돼요. 그 넓이는 밑변 × ", " 이고, 삼각형은 그 ", " 이에요."],
          answers: ["2", "평행사변형", "높이", "절반"],
          options: ["2", "3", "평행사변형", "사다리꼴", "높이", "둘레", "절반", "두 배"],
        },
      },
      {
        challenge: {
          question: "밑변 8cm, 높이 5cm인 삼각형의 넓이는?",
          answer: 20,
          unit: "cm²",
          solution: "8 × 5 ÷ 2 = 20",
        },
      },
      {
        prompt: "💡 삼각형 한 개의 넓이 = 밑변 × 높이 ÷ 2 — 직접 발견했어요!",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "parallelogram",
    title: "평행사변형 → 직사각형",
    formula: "밑변 × 높이",
    build: (cx, cy) => {
      const W = 6 * GRID,
        H = 4 * GRID,
        sk = 2 * GRID;
      const w1 = withLabels(COLORS[4], placeAtCenter(makeParallelogram(0, 0, W, H, sk), cx, cy + 0.5 * GRID), PARA_LABELS);
      const ref = asReference(withLabels(COLORS[4], placeAtCenter(makeParallelogram(0, 0, W, H, sk), cx, cy - 6 * GRID), PARA_LABELS));
      return { working: [w1], reference: [ref] };
    },
    steps: [
      {
        prompt:
          "🎯 평행사변형의 끝부분(기울어진 삼각형)을 ✂️ 자르기로 잘라 반대쪽으로 옮긴 뒤 🔗 합치기를 해 '직사각형'을 만들어 보세요.",
        hint: "자르는 선은 끝의 꼭짓점에서 수직으로 내려야 해요. 잘린 삼각형을 이동해 빈 곳에 끼우고 합치기!",
        tool: "cut",
        done: (shapes) => {
          if (shapes.length !== 1) return false;
          const kind = detectShapeKind(shapes[0].points).name;
          if (kind !== "직사각형" && kind !== "정사각형") return false;
          return Math.abs(polygonArea(shapes[0].points) / (GRID * GRID) - 24) < 1.5;
        },
        success: "🎉 직사각형이 됐어요! 가로(밑변)와 세로(높이)가 평행사변형 때 그대로네요.",
      },
      {
        prompt: "📏 직사각형 넓이 = 가로 × 세로 = 밑변 × 높이. 위 점선 원본과 같은 넓이예요!",
        manual: true,
      },
      {
        fill: {
          parts: ["평행사변형의 끝을 잘라 옮기면 ", "이 돼요. 가로는 ", ", 세로는 ", " 예요. 그래서 넓이는 밑변 × ", " 이에요."],
          answers: ["직사각형", "밑변", "높이", "높이"],
          options: ["직사각형", "삼각형", "밑변", "대각선", "높이", "둘레"],
        },
      },
      {
        challenge: {
          question: "밑변 6cm, 높이 5cm인 평행사변형의 넓이는?",
          answer: 30,
          unit: "cm²",
          solution: "6 × 5 = 30",
        },
      },
      {
        prompt: "💡 평행사변형 넓이 = 밑변 × 높이 — 똑같은 공식! 직사각형으로 변신시켜 알아냈어요.",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "rhombus",
    title: "마름모 = 직사각형의 절반",
    formula: "한 대각선 × 다른 대각선 ÷ 2",
    build: (cx, cy) => {
      const d1 = 6 * GRID,
        d2 = 4 * GRID;
      const r = withLabels(COLORS[3], placeAtCenter(makeRectangle(0, 0, d1, d2), cx, cy + 0.5 * GRID), RECT_LABELS);
      const m = withLabels(COLORS[1], placeAtCenter(makeRhombus(0, 0, d1, d2), cx, cy + 0.5 * GRID), [
        "대각선 절반",
        "대각선 절반",
        "대각선 절반",
        "대각선 절반",
      ]);
      const ref = asReference(withLabels(COLORS[1], placeAtCenter(makeRhombus(0, 0, d1, d2), cx, cy - 6 * GRID), TRAP_LABELS.map(() => "")));
      return { working: [r, m], reference: [ref] };
    },
    steps: [
      {
        prompt:
          "👀 마름모가 직사각형 안에 딱 들어가요. 마름모의 네 꼭짓점이 직사각형의 네 변 가운데에 닿죠? 직사각형의 가로·세로 = 마름모의 두 대각선!",
        manual: true,
      },
      {
        prompt:
          "🤔 직사각형 넓이 = 대각선1 × 대각선2 = 24cm². 마름모는 직사각형 안의 절반만 채워요 (위·아래·좌·우 4개의 삼각형이 똑같이 절반).",
        manual: true,
      },
      {
        fill: {
          parts: ["마름모는 두 대각선을 가로·세로로 하는 ", "의 ", " 이에요. 그래서 넓이는 (대각선 × 대각선) ÷ ", " 예요."],
          answers: ["직사각형", "절반", "2"],
          options: ["직사각형", "평행사변형", "절반", "두 배", "2", "4"],
        },
      },
      {
        challenge: {
          question: "두 대각선이 6cm, 8cm인 마름모의 넓이는?",
          answer: 24,
          unit: "cm²",
          solution: "6 × 8 ÷ 2 = 24",
        },
      },
      {
        prompt: "💡 마름모 넓이 = 한 대각선 × 다른 대각선 ÷ 2",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "rectangle",
    title: "직사각형 = 가로 × 세로 (격자 세기)",
    formula: "가로 × 세로",
    build: (cx, cy) => {
      const W = 6 * GRID,
        H = 4 * GRID;
      const w1 = withLabels(COLORS[0], placeAtCenter(makeRectangle(0, 0, W, H), cx, cy + 0.5 * GRID), RECT_LABELS);
      const ref = asReference(withLabels(COLORS[0], placeAtCenter(makeRectangle(0, 0, W, H), cx, cy - 6 * GRID), RECT_LABELS));
      return { working: [w1], reference: [ref] };
    },
    steps: [
      {
        prompt:
          "👀 직사각형을 한 번 눌러 선택해 보세요. 안에 모눈 칸이 보일 거예요. 가로로 몇 칸? 세로로 몇 칸인가요?",
        manual: true,
        tool: "select",
      },
      {
        prompt: "📏 가로 6칸 × 세로 4칸 = 24칸. 한 칸은 1cm²이니까 넓이도 24cm²!",
        manual: true,
      },
      {
        fill: {
          parts: ["직사각형은 가로 ", "칸 × 세로 ", "칸 = ", "칸. 한 칸이 1cm²니까 넓이는 ", "cm² 예요."],
          answers: ["6", "4", "24", "24"],
          options: ["4", "6", "10", "12", "24"],
        },
      },
      {
        challenge: {
          question: "가로 7cm, 세로 5cm인 직사각형의 넓이는?",
          answer: 35,
          unit: "cm²",
          solution: "7 × 5 = 35",
        },
      },
      {
        prompt: "💡 직사각형 넓이 = 가로 × 세로 — 칸을 세는 게 곧 곱하기였어요!",
        manual: true,
        final: true,
      },
    ],
  },
  // ===== 🪞 합동과 대칭 (5-2 3단원) =====
  {
    id: "congruence",
    group: "sym",
    title: "합동 — 포개어 겹쳐 보기",
    formula: "대응변의 길이 같음 · 대응각의 크기 같음",
    hideAreaCompare: true,
    refLabel: "🎯 여기에 꼭 맞게 포개요",
    corrMode: "refPair",
    build: (cx, cy) => {
      // 세 변이 3·4·5cm인 직각삼각형 — 모든 꼭짓점이 격자 위
      const bx = Math.round(cx / GRID);
      const by = Math.round(cy / GRID);
      const P = (x: number, y: number) => ({ x: x * GRID, y: y * GRID });
      const ref = asReference({ id: uid(), color: COLORS[0], points: [P(bx - 6, by - 1), P(bx - 2, by - 1), P(bx - 6, by + 2)] });
      // 180° 돌려서 오른쪽에 둔 같은 삼각형
      const w = { id: uid(), color: COLORS[3], points: [P(bx + 6, by + 2), P(bx + 2, by + 2), P(bx + 6, by - 1)] };
      return { working: [w], reference: [ref] };
    },
    steps: [
      {
        prompt:
          "🎯 노란 삼각형을 돌리고 옮겨서 점선 삼각형에 꼭 맞게 포개 보세요! 아래 도구의 ↷90° · 180° 버튼으로 돌리고, 끌어서 옮겨요. 같은 색 점끼리 만나야 해요.",
        hint: "180° 버튼을 한 번 누른 뒤, 점 ㄹ이 점 ㄱ 위에 오도록 끌어 보세요. 🧲 자석을 켜면 딱 붙어요.",
        tool: "select",
        done: (shapes, ref) => {
          const a = ref[0]?.points;
          const b = shapes[0]?.points;
          if (!a || !b || a.length !== b.length) return false;
          return a.every((p) => b.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < GRID * 0.2));
        },
        success: "🎉 완전히 겹쳤어요! 이렇게 포개었을 때 완전히 겹치는 두 도형을 '합동'이라고 해요.",
      },
      {
        prompt:
          "🔍 오른쪽 '대응 찾기'에서 [대응점] → [대응변] → [대응각]을 차례로 눌러 보세요. 포갰을 때 겹치는 점·변·각이 짝이에요. 길이와 크기를 비교해 보세요!",
        manual: true,
      },
      {
        fill: {
          parts: ["포개었을 때 완전히 겹치는 두 도형을 서로 ", "이라고 해요. 이때 겹치는 점을 ", ", 겹치는 변을 ", ", 겹치는 각을 ", "이라고 해요."],
          answers: ["합동", "대응점", "대응변", "대응각"],
          options: ["합동", "대칭", "대응점", "꼭짓점", "대응변", "대응각"],
        },
      },
      {
        fill: {
          parts: ["합동인 두 도형에서 대응변의 길이는 서로 ", ". 대응각의 크기도 서로 ", ". 삼각형이니까 대응점·대응변·대응각은 각각 ", "쌍이에요."],
          answers: ["같아요", "같아요", "3"],
          options: ["같아요", "달라요", "3", "6"],
        },
      },
      {
        challenge: {
          question: "삼각형 ㄱㄴㄷ과 삼각형 ㄹㅁㅂ은 서로 합동이에요. 변 ㄴㄷ이 5cm일 때, 대응변 ㅁㅂ은 몇 cm일까요?",
          answer: 5,
          unit: "cm",
          solution: "합동인 두 도형의 대응변은 길이가 같으므로 변 ㅁㅂ = 변 ㄴㄷ = 5cm",
        },
      },
      {
        prompt: "💡 합동인 두 도형은 대응변의 길이와 대응각의 크기가 각각 같아요 — 직접 포개어 확인했어요!",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "line-sym",
    group: "sym",
    title: "선대칭도형의 성질",
    formula: "대응점을 이은 선분 ⟂ 대칭축 · 대칭축이 똑같이 둘로 나눔",
    hideAreaCompare: true,
    corrMode: "single",
    setupSymmetry: true,
    build: (cx, cy) => {
      const bx = Math.round(cx / GRID);
      const by = Math.round(cy / GRID);
      const P = (x: number, y: number) => ({ x: (bx + x) * GRID, y: (by + y) * GRID });
      // 집 모양 오각형 — 세로 대칭축 하나
      const house = { id: uid(), color: COLORS[1], points: [P(0, -3), P(3, 0), P(3, 3), P(-3, 3), P(-3, 0)] };
      return { working: [house], reference: [] };
    },
    steps: [
      {
        prompt:
          "🪞 이 도형은 선대칭도형이에요. 분홍 점선(대칭축)을 따라 접으면 완전히 겹쳐요. 오른쪽 '대응 찾기'에서 ▶ 를 눌러 대응점을 한 쌍씩 살펴보세요. 대칭축 위의 점은 짝이 누구일까요?",
        manual: true,
      },
      {
        prompt:
          "📐 대응점을 이은 선분을 보세요! 대칭축과 └ (직각)으로 만나고, 대칭축까지의 거리가 양쪽이 똑같아요. [대응변]·[대응각] 탭에서 길이와 크기도 비교해 보세요.",
        manual: true,
      },
      {
        fill: {
          parts: ["선대칭도형에서 대응변의 길이와 대응각의 크기는 각각 ", ". 대응점을 이은 선분은 대칭축과 ", "으로 만나요. 대칭축은 대응점을 이은 선분을 둘로 ", " 나눠요."],
          answers: ["같아요", "수직", "똑같이"],
          options: ["같아요", "달라요", "수직", "평행", "똑같이", "다르게"],
        },
      },
      {
        challenge: {
          question: "어떤 선대칭도형에서 대응점끼리 이은 선분의 길이가 10cm예요. 한 대응점에서 대칭축까지의 거리는 몇 cm일까요?",
          answer: 5,
          unit: "cm",
          solution: "대칭축이 대응점을 이은 선분을 똑같이 둘로 나누므로 10 ÷ 2 = 5cm",
        },
      },
      {
        prompt: "💡 선대칭도형: 대응변·대응각은 같고, 대응점을 이은 선분은 대칭축과 수직이며 대칭축이 그 선분을 이등분해요!",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "point-sym",
    group: "sym",
    title: "점대칭도형의 성질",
    formula: "대응점을 이은 선분은 중심을 지남 · 중심이 똑같이 둘로 나눔",
    hideAreaCompare: true,
    corrMode: "single",
    setupSymmetry: true,
    build: (cx, cy) => {
      const bx = Math.round(cx / GRID);
      const by = Math.round(cy / GRID);
      const P = (x: number, y: number) => ({ x: (bx + x) * GRID, y: (by + y) * GRID });
      // 평행사변형 — 선대칭은 아니고 점대칭만 (대응점까지 거리가 5cm, 3cm로 딱 떨어짐)
      const para = { id: uid(), color: COLORS[4], points: [P(-4, -3), P(0, -3), P(4, 3), P(0, 3)] };
      return { working: [para], reference: [] };
    },
    steps: [
      {
        prompt:
          "🔃 이 평행사변형은 점대칭도형이에요. 보라 ✚(대칭의 중심)를 중심으로 180° 돌리면 자기 자신과 완전히 겹쳐요. '대응 찾기'에서 ▶ 로 대응점을 살펴보세요.",
        manual: true,
      },
      {
        prompt:
          "📏 대응점을 이은 선분이 모두 대칭의 중심을 지나죠? 중심에서 양쪽 끝까지의 거리도 똑같아요. 이 도형에 대칭축은 있을까요? (분홍 점선이 없어요!)",
        manual: true,
      },
      {
        fill: {
          parts: ["점대칭도형에서 대응변의 길이와 대응각의 크기는 각각 ", ". 대응점을 이은 선분은 대칭의 중심을 ", ". 대칭의 중심은 대응점을 이은 선분을 둘로 ", " 나눠요."],
          answers: ["같아요", "지나요", "똑같이"],
          options: ["같아요", "달라요", "지나요", "비켜 가요", "똑같이", "다르게"],
        },
      },
      {
        challenge: {
          question: "어떤 점대칭도형에서 대응점끼리 이은 선분의 길이가 12cm예요. 한 대응점에서 대칭의 중심까지는 몇 cm일까요?",
          answer: 6,
          unit: "cm",
          solution: "대칭의 중심이 대응점을 이은 선분을 똑같이 둘로 나누므로 12 ÷ 2 = 6cm",
        },
      },
      {
        prompt: "💡 점대칭도형: 대응변·대응각은 같고, 대응점을 이은 선분은 대칭의 중심을 지나며 중심이 그 선분을 이등분해요!",
        manual: true,
        final: true,
      },
    ],
  },
  {
    id: "sym-draw",
    group: "sym",
    title: "대칭인 도형 그리기",
    formula: "반쪽 + 대응점 = 대칭인 도형",
    hideAreaCompare: true,
    corrMode: "single",
    setupSymmetry: true,
    build: () => ({ working: [], reference: [] }),
    steps: [
      {
        prompt:
          "🪞 분홍 대칭축의 한쪽에 점을 찍어 반쪽만 그려 보세요. 반대쪽은 거울처럼 저절로 그려져요! 시작 점과 끝 점은 꼭 대칭축 위에 찍으세요.",
        hint: "예) 축 위 → 왼쪽 위 → 왼쪽 아래 → 축 위, 그리고 첫 점을 다시 누르거나 Enter!",
        tool: "draw",
        drawMode: "line",
        done: (shapes) => shapes.some((s) => s.points.length >= 3 && s.points.length < 20 && symmetryInfo(s.points).axisAngles.length > 0),
        success: "🎉 선대칭도형 완성! 오른쪽에서 대응점을 확인해 보세요.",
      },
      {
        prompt:
          "🔃 이번엔 점대칭도형! 보라 ✚(대칭의 중심) 한쪽에 반쪽만 그리고, 끝 점은 시작 점의 정반대편(중심을 지나 같은 거리)에 찍어요.",
        hint: "예) 중심 왼쪽 위 → 위쪽 → 중심 오른쪽 아래(시작 점의 반대편), 그리고 Enter!",
        tool: "draw",
        drawMode: "point",
        done: (shapes) => {
          const last = shapes[shapes.length - 1];
          return shapes.length >= 2 && !!last && last.points.length >= 4 && last.points.length < 20 && symmetryInfo(last.points).pointSym;
        },
        success: "🎉 점대칭도형 완성! 대응점을 이은 선분이 모두 중심을 지나요.",
      },
      {
        prompt: "💡 반쪽을 그리고 '대응점'을 찾아 이으면 대칭인 도형이 완성돼요. 📷 제출로 작품을 저장해 보세요!",
        manual: true,
        final: true,
        drawMode: "none",
        tool: "select",
      },
    ],
  },
];

// ===== 🔎 대칭 찾기 게임 (5-2 3단원: 선대칭·점대칭 도형 찾기 / 대칭축 긋기 / 대칭의 중심 찾기) =====
// 정답은 하드코딩하지 않고 symmetryInfo로 실제 도형에서 계산
type SymLibItem = { name: string; pts: () => Point[] }; // 격자 단위(1 = 1cm), 원점 근처
const gp = (arr: [number, number][]) => () => arr.map(([x, y]) => ({ x, y }));
const SYM_LIB: SymLibItem[] = [
  { name: "정사각형", pts: gp([[-2, -2], [2, -2], [2, 2], [-2, 2]]) },
  { name: "직사각형", pts: gp([[-3, -2], [3, -2], [3, 2], [-3, 2]]) },
  { name: "이등변삼각형", pts: gp([[0, -3], [2, 2], [-2, 2]]) },
  { name: "마름모", pts: gp([[0, -3], [2, 0], [0, 3], [-2, 0]]) },
  { name: "평행사변형", pts: gp([[-3, -2], [1, -2], [3, 2], [-1, 2]]) },
  { name: "등변사다리꼴", pts: gp([[-1, -2], [1, -2], [3, 2], [-3, 2]]) },
  { name: "연 모양", pts: gp([[0, -3], [2, -1], [0, 3], [-2, -1]]) },
  { name: "삼각형", pts: gp([[-2, -2], [3, 0], [0, 2]]) },
  { name: "직각삼각형", pts: gp([[-2, -2], [3, 2], [-2, 2]]) },
  { name: "사다리꼴", pts: gp([[-1, -2], [2, -2], [3, 2], [-3, 2]]) },
  { name: "Z 모양", pts: gp([[-3, -2], [1, -2], [1, 0], [3, 0], [3, 2], [-1, 2], [-1, 0], [-3, 0]]) },
  { name: "십자 모양", pts: gp([[-1, -3], [1, -3], [1, -1], [3, -1], [3, 1], [1, 1], [1, 3], [-1, 3], [-1, 1], [-3, 1], [-3, -1], [-1, -1]]) },
  { name: "T 모양", pts: gp([[-3, -2], [3, -2], [3, 0], [1, 0], [1, 3], [-1, 3], [-1, 0], [-3, 0]]) },
  { name: "화살표", pts: gp([[0, -3], [3, 0], [1, 0], [1, 3], [-1, 3], [-1, 0], [-3, 0]]) },
  { name: "ㄱ자 모양", pts: gp([[-2, -3], [0, -3], [0, 1], [2, 1], [2, 3], [-2, 3]]) },
  { name: "정삼각형", pts: () => makeRegular(3, 3) },
  { name: "정오각형", pts: () => makeRegular(5, 3) },
  { name: "정육각형", pts: () => makeRegular(6, 3) },
];
const symOf = (it: SymLibItem) => {
  const info = symmetryInfo(it.pts().map((p) => ({ x: p.x * GRID, y: p.y * GRID })));
  return { axes: info.axisAngles.length, point: info.pointSym };
};

type SymTaskSpec =
  | { kind: "pick"; target: "line" | "point"; items: number[] } // SYM_LIB 번호 6개
  | { kind: "axis"; item: number }
  | { kind: "center"; item: number };
type SymGameState = {
  tasks: SymTaskSpec[];
  index: number;
  score: number;
  results: ("correct" | "wrong" | null)[];
  shapeIds: string[]; // 현재 문제의 도형 id (pick: 6개 / axis·center: 1개)
  picked: string[];
  found: number[]; // 찾은 대칭축 각도
  lines: { a: Point; b: Point; ok: boolean }[]; // 그은 선
  taps: { p: Point; ok: boolean }[];
  status: "playing" | "done";
  feedback: string | null;
  correctNow: boolean | null;
};

function shuffled<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// 10문제: 고르기(선대칭·점대칭) · 대칭축 긋기 · 대칭의 중심 찾기를 고루
function makeSymGame(): SymTaskSpec[] {
  const idx = SYM_LIB.map((_, i) => i);
  const props = idx.map((i) => symOf(SYM_LIB[i]));
  const pick = (target: "line" | "point"): SymTaskSpec => {
    const yes = shuffled(idx.filter((i) => (target === "line" ? props[i].axes > 0 : props[i].point)));
    const no = shuffled(idx.filter((i) => (target === "line" ? props[i].axes === 0 : !props[i].point)));
    const nYes = 2 + Math.floor(Math.random() * 2); // 정답 2~3개
    return { kind: "pick", target, items: shuffled([...yes.slice(0, nYes), ...no.slice(0, 6 - nYes)]) };
  };
  const axisPool = shuffled(idx.filter((i) => props[i].axes >= 1 && props[i].axes <= 4));
  const centerPool = shuffled(idx.filter((i) => props[i].point));
  return [
    pick("line"),
    { kind: "axis", item: axisPool[0] },
    { kind: "axis", item: axisPool[1] },
    pick("point"),
    { kind: "center", item: centerPool[0] },
    { kind: "center", item: centerPool[1] },
    pick(Math.random() < 0.5 ? "line" : "point"),
    { kind: "axis", item: axisPool[2] },
    { kind: "center", item: centerPool[2] },
    { kind: "axis", item: shuffled(idx.filter((i) => props[i].axes >= 2))[0] },
  ];
}

// ===== 📝 학습지 활동: 대칭인 도형 찾기 (종이 학습지와 같은 12도형·같은 번호) =====
type SheetDef = { name: string; pts: Point[] }; // 격자 단위, 원점 중심, 긴 쪽 = SHEET_SIZE
const SHEET_SIZE = 4.6;
function normSheet(raw: [number, number][]): Point[] {
  const xs = raw.map((q) => q[0]);
  const ys = raw.map((q) => q[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const sc = SHEET_SIZE / Math.max(maxX - minX, maxY - minY);
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return raw.map(([x, y]) => ({ x: (x - cx) * sc, y: (y - cy) * sc }));
}
const heartRaw = (): [number, number][] => {
  const N = 36; // 좌우가 정확히 대칭이 되도록 t와 2π−t를 짝으로
  return Array.from({ length: N }, (_, k) => {
    const t = (2 * Math.PI * k) / N;
    return [16 * Math.pow(Math.sin(t), 3), -(13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))];
  });
};
const pinwheelRaw = (): [number, number][] => {
  // 날개 4개(90°씩 돌린 모양) — 점대칭, 선대칭 아님
  const blade: [number, number][] = [
    [0, -3],
    [1.7, -1.1],
    [0.3, 0],
  ];
  const out: [number, number][] = [];
  for (let k = 0; k < 4; k++)
    for (const [x, y] of blade) {
      let px = x;
      let py = y;
      for (let r = 0; r < k; r++) [px, py] = [-py, px];
      out.push([px, py]);
    }
  return out;
};
const hexRaw = (): [number, number][] => Array.from({ length: 6 }, (_, k) => [3 * Math.cos((k * Math.PI) / 3), 3 * Math.sin((k * Math.PI) / 3)]);
const triRaw = (): [number, number][] => Array.from({ length: 3 }, (_, k) => [3 * Math.cos(-Math.PI / 2 + (k * 2 * Math.PI) / 3), 3 * Math.sin(-Math.PI / 2 + (k * 2 * Math.PI) / 3)]);
const SHEET_DEFS: SheetDef[] = [
  { name: "정사각형", pts: normSheet([[-2, -2], [2, -2], [2, 2], [-2, 2]]) },
  { name: "평행사변형", pts: normSheet([[-1.5, -1.5], [3, -1.5], [1.5, 1.5], [-3, 1.5]]) },
  { name: "하트", pts: normSheet(heartRaw()) },
  { name: "바람개비", pts: normSheet(pinwheelRaw()) },
  { name: "정삼각형", pts: normSheet(triRaw()) },
  { name: "알파벳 H", pts: normSheet([[-2.6, -2.6], [-1.2, -2.6], [-1.2, -0.6], [1.2, -0.6], [1.2, -2.6], [2.6, -2.6], [2.6, 2.6], [1.2, 2.6], [1.2, 0.6], [-1.2, 0.6], [-1.2, 2.6], [-2.6, 2.6]]) },
  { name: "사다리꼴", pts: normSheet([[-2, -2], [0.5, -2], [2.5, 2], [-2, 2]]) },
  { name: "마름모", pts: normSheet([[0, -2.5], [1.5, 0], [0, 2.5], [-1.5, 0]]) },
  { name: "알파벳 Z", pts: normSheet([[-2.5, -2.5], [2.5, -2.5], [2.5, -1.5], [-0.9, 1.5], [2.5, 1.5], [2.5, 2.5], [-2.5, 2.5], [-2.5, 1.5], [0.9, -1.5], [-2.5, -1.5]]) },
  { name: "사다리꼴", pts: normSheet([[-1.2, -1.8], [1.2, -1.8], [2.5, 1.8], [-2.5, 1.8]]) },
  { name: "정육각형", pts: normSheet(hexRaw()) },
  { name: "직사각형", pts: normSheet([[-3, -1.8], [3, -1.8], [3, 1.8], [-3, 1.8]]) },
];
type SheetAns = {
  line: boolean;
  point: boolean;
  count: number | null;
  lines: { a: Point; b: Point }[];
  center: Point | null;
  checked: boolean;
  correct: boolean;
  detail: string[];
  found: number[]; // 맞게 그은 대칭축(번호)
  wrong: number[]; // 대칭축이 아닌 선(lines 번호)
};
type SheetCell = { x: number; y: number; w: number; h: number };
type SheetState = {
  ids: string[];
  cells: SheetCell[];
  focus: number | null;
  ans: SheetAns[];
  both: number[];
  none: number[];
  finalChecked: boolean;
  showAll: boolean;
};
const emptySheetAns = (): SheetAns => ({ line: false, point: false, count: null, lines: [], center: null, checked: false, correct: false, detail: [], found: [], wrong: [] });
// 카드 안 위치(격자 단위): 머리줄(번호·이름·대칭축 __개) / 도형 / 아래 두 알약(선대칭도형·점대칭도형)
const SHEET_CARD = { w: 7.4, h: 8.4, head: 1.1, foot: 1.2 };
function sheetPills(cell: SheetCell): { line: SheetCell; point: SheetCell } {
  const pw = cell.w * 0.42;
  const ph = 0.8 * GRID;
  const y = cell.y + cell.h - 0.25 * GRID - ph;
  return {
    line: { x: cell.x + cell.w / 2 - pw - 0.1 * GRID, y, w: pw, h: ph },
    point: { x: cell.x + cell.w / 2 + 0.1 * GRID, y, w: pw, h: ph },
  };
}
const inRect = (r: SheetCell, p: Point) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;

// ===== 🎬 대칭 실험실 — 도형을 자동으로 만들고, 접고(선대칭)·돌리고(점대칭)·포개(합동) 확인 =====
type SymDemoKind = "line" | "point" | "cong";
type SymDemo = {
  kind: SymDemoKind;
  name: string;
  color: string;
  A: Point[]; // 기준 도형(월드 좌표)
  cong: { cB: Point; theta: number; flip: boolean; scale: number } | null; // 합동: 움직이는 도형 B의 처음 자세
  axisIdx: number; // 선대칭: 접는 선 후보 번호
  t: number; // 0 = 처음, 1 = 다 접음/돌림/포갬
  dir: 1 | -1;
  playing: boolean;
  negative: boolean; // '아닌 도형'(비교용)인지
  srcId?: string; // 학생이 고른 도형으로 실험할 때 그 도형 id
};
const DEMO_DUR: Record<SymDemoKind, number> = { line: 1.9, point: 2.6, cong: 3.6 };
const easeIO = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const angDiffPi = (x: number, y: number) => {
  const d = Math.abs(x - y) % Math.PI;
  return Math.min(d, Math.PI - d);
};
// 접는 선 후보: 실제 대칭축 + 세로·가로·대각선(대칭축이 아닐 수도 있음 — 직접 접어 보고 판단)
function demoFoldLines(A: Point[]): { ang: number; isAxis: boolean }[] {
  const info = symmetryInfo(A);
  const out: { ang: number; isAxis: boolean }[] = info.axisAngles.map((ang) => ({ ang: ((ang % Math.PI) + Math.PI) % Math.PI, isAxis: true }));
  for (const ang of [Math.PI / 2, 0, Math.PI / 4, (3 * Math.PI) / 4])
    if (!out.some((o) => angDiffPi(o.ang, ang) < 0.02)) out.push({ ang, isAxis: false });
  // 세로 → 가로 → 나머지(기울기 순)
  const rank = (a: number) => (angDiffPi(a, Math.PI / 2) < 0.02 ? -2 : angDiffPi(a, 0) < 0.02 ? -1 : a);
  return out.sort((a, b) => rank(a.ang) - rank(b.ang));
}
// 다각형을 직선(c를 지나고 법선 n)으로 잘라 f(p)·sign ≥ 0 쪽만 남김 (Sutherland–Hodgman)
function clipHalfPlane(pts: Point[], c: Point, n: Point, sign: number): Point[] {
  const out: Point[] = [];
  const f = (p: Point) => ((p.x - c.x) * n.x + (p.y - c.y) * n.y) * sign;
  for (let i = 0; i < pts.length; i++) {
    const P = pts[i];
    const Q = pts[(i + 1) % pts.length];
    const fp = f(P);
    const fq = f(Q);
    if (fp >= -1e-9) out.push(P);
    if ((fp > 1e-9 && fq < -1e-9) || (fp < -1e-9 && fq > 1e-9)) {
      const t = fp / (fp - fq);
      out.push({ x: P.x + (Q.x - P.x) * t, y: P.y + (Q.y - P.y) * t });
    }
  }
  return out;
}
// 합동 포개기: 밀기 → 돌리기 → 뒤집기 단계(필요한 것만)
function congPhases(c: NonNullable<SymDemo["cong"]>): ("slide" | "rotate" | "flip")[] {
  const ph: ("slide" | "rotate" | "flip")[] = ["slide"];
  if (Math.abs(c.theta) > 1e-6) ph.push("rotate");
  if (c.flip) ph.push("flip");
  return ph;
}
// 진행도 t에서 움직이는 도형 B의 꼭짓점 (A의 i번 꼭짓점 ↔ B의 i번 꼭짓점이 대응)
function congPose(A: Point[], c: NonNullable<SymDemo["cong"]>, t: number): Point[] {
  const cA = polygonCentroid(A);
  const ph = congPhases(c);
  const seg = (name: "slide" | "rotate" | "flip") => {
    const i = ph.indexOf(name);
    if (i < 0) return 1;
    return easeIO(Math.min(1, Math.max(0, t * ph.length - i)));
  };
  const sl = seg("slide");
  const ro = seg("rotate");
  const fl = seg("flip");
  const cx = c.cB.x + (cA.x - c.cB.x) * sl;
  const cy = c.cB.y + (cA.y - c.cB.y) * sl;
  const ang = c.theta * (1 - ro);
  const fx = c.flip ? Math.cos(Math.PI * (1 - fl)) : 1; // -1(뒤집힌 상태) → 1
  const co = Math.cos(ang);
  const si = Math.sin(ang);
  return A.map((p) => {
    const qx = (p.x - cA.x) * c.scale * fx;
    const qy = (p.y - cA.y) * c.scale;
    return { x: cx + qx * co - qy * si, y: cy + qx * si + qy * co };
  });
}
// 다 접었을/돌렸을/포갰을 때 완전히 겹치는지
function demoMatch(d: SymDemo): boolean {
  if (d.kind === "line") return !!demoFoldLines(d.A)[d.axisIdx]?.isAxis;
  if (d.kind === "point") return symmetryInfo(d.A).pointSym;
  return !!d.cong && Math.abs(d.cong.scale - 1) < 1e-6;
}
// 꼭짓점 이름(ㄱㄴㄷ…)과 대응점 짝. partner[i] = i의 대응점(겹치지 않으면 -1), color[i] = 짝 색
function demoPairs(d: SymDemo): { names: string[]; namesB: string[]; partner: number[]; color: string[] } {
  const A = d.A;
  const n = A.length;
  const order = labelOrder(A);
  const rank: number[] = [];
  order.forEach((vi, t) => (rank[vi] = t));
  const names = A.map((_, i) => koV(rank[i]));
  const namesB = A.map((_, i) => koV(n + rank[i]));
  const match = demoMatch(d);
  const c = polygonCentroid(A);
  let partner = A.map(() => -1);
  if (match && d.kind === "cong") partner = A.map((_, i) => i);
  else if (match && d.kind === "point") partner = A.map((p) => nearestIndex(A, { x: 2 * c.x - p.x, y: 2 * c.y - p.y }));
  else if (match && d.kind === "line") {
    const ang = demoFoldLines(A)[d.axisIdx].ang;
    const u = { x: Math.cos(ang), y: Math.sin(ang) };
    partner = A.map((p) => {
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      const along = dx * u.x + dy * u.y;
      return nearestIndex(A, { x: c.x + 2 * along * u.x - dx, y: c.y + 2 * along * u.y - dy });
    });
  }
  // 짝마다 같은 색 (이름 순서대로 색 배정)
  const color = A.map(() => "#475569");
  let ci = 0;
  for (const vi of order) {
    if (color[vi] !== "#475569") continue;
    const col = CORR_COLORS[ci++ % CORR_COLORS.length];
    color[vi] = col;
    if (partner[vi] >= 0) color[partner[vi]] = col;
  }
  return { names, namesB, partner, color };
}
const DEMO_COLORS = ["#93c5fd", "#f9a8d4", "#86efac", "#fcd34d", "#fdba74"]; // 보라는 움직이는 도형(투명 종이) 전용
function pickRandom<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
// 실험용 도형 만들기 (격자 1.5배 크기, 중심 at)
function makeSymDemo(kind: SymDemoKind, negative: boolean, at: Point, prevName?: string): SymDemo {
  const props = SYM_LIB.map((it) => symOf(it));
  let pool = SYM_LIB.map((_, i) => i);
  if (kind === "line") pool = pool.filter((i) => (negative ? props[i].axes === 0 : props[i].axes > 0));
  else if (kind === "point") pool = pool.filter((i) => (negative ? !props[i].point : props[i].point));
  else pool = pool.filter((i) => props[i].axes === 0 && SYM_LIB[i].name !== "Z 모양"); // 대칭축이 없어야 뒤집기가 눈에 띔
  const fresh = pool.filter((i) => SYM_LIB[i].name !== prevName);
  const li = pickRandom(fresh.length ? fresh : pool);
  const sc = 1.5;
  const raw = SYM_LIB[li].pts().map((q) => ({ x: q.x * GRID * sc, y: q.y * GRID * sc }));
  const color = pickRandom(DEMO_COLORS);
  if (kind !== "cong") {
    const c0 = polygonCentroid(raw);
    return { kind, name: SYM_LIB[li].name, color, A: raw.map((q) => ({ x: q.x - c0.x + at.x, y: q.y - c0.y + at.y })), cong: null, axisIdx: 0, t: 0, dir: 1, playing: false, negative };
  }
  // 합동: A는 왼쪽, B는 오른쪽에 돌리고(·뒤집고) 놓음
  const c0 = polygonCentroid(raw);
  const A = raw.map((q) => ({ x: q.x - c0.x + at.x - 5.5 * GRID, y: q.y - c0.y + at.y }));
  const flip = Math.random() < 0.5;
  const theta = pickRandom(flip ? [0, Math.PI / 2, -Math.PI / 2, Math.PI] : [Math.PI / 2, -Math.PI / 2, Math.PI]);
  return {
    kind,
    name: SYM_LIB[li].name,
    color,
    A,
    cong: { cB: { x: at.x + 5.5 * GRID, y: at.y }, theta, flip, scale: negative ? 1.35 : 1 },
    axisIdx: 0,
    t: 0,
    dir: 1,
    playing: false,
    negative,
  };
}

// ===== 문제 모드 — 랜덤 20문제 =====
type QuizKind = "rect" | "para" | "tri" | "trap" | "compound";
type QuizProblem = {
  id: string;
  kind: QuizKind;
  prompt: string;
  answer: number; // cm²
  build: (cx: number, cy: number) => Shape[];
};
type QuizState = {
  problems: QuizProblem[];
  index: number;
  score: number;
  answered: ("correct" | "wrong" | null)[];
  userAnswer: string;
  result: "idle" | "correct" | "wrong" | "shown"; // shown=막힘 시 답 공개(점수 미인정)
  attempts: number; // 현재 문제 오답 횟수
  origin: Shape[]; // 현재 문제의 원본 도형(되돌리기용)
};

const KIND_HINT: Record<QuizKind, string> = {
  rect: "가로 칸 수 × 세로 칸 수를 세어 보세요!",
  para: "밑변 × 높이! 높이는 모눈 칸으로 셀 수 있어요.",
  tri: "밑변 × 높이 ÷ 2 예요. 똑같은 삼각형 둘이면 평행사변형!",
  trap: "(윗변 + 아랫변) × 높이 ÷ 2 예요.",
  compound: "여러 직사각형으로 ✂️나눠 더하거나, 모눈 칸을 하나씩 세어 보세요.",
};

const KIND_LABEL: Record<QuizKind, string> = {
  rect: "직사각형",
  para: "평행사변형",
  tri: "삼각형",
  trap: "사다리꼴",
  compound: "합성 도형",
};

function randInt(lo: number, hi: number) {
  return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}
function pickColor(): string {
  return COLORS[Math.floor(Math.random() * COLORS.length)];
}

// 난이도(0=쉬움,1=보통,2=어려움)별 치수 범위
function makeQuizProblem(kind: QuizKind, lv: number): QuizProblem {
  if (kind === "rect") {
    const w = lv === 0 ? randInt(2, 5) : lv === 1 ? randInt(3, 9) : randInt(6, 12);
    const h = lv === 0 ? randInt(2, 4) : lv === 1 ? randInt(2, 6) : randInt(4, 8);
    const color = pickColor();
    return {
      id: uid(),
      kind,
      prompt: "이 직사각형의 넓이는 몇 cm²일까요?",
      answer: w * h,
      build: (cx, cy) => [withLabels(color, placeAtCenter(makeRectangle(0, 0, w * GRID, h * GRID), cx, cy), RECT_LABELS)],
    };
  }
  if (kind === "para") {
    const b = lv === 0 ? randInt(3, 5) : lv === 1 ? randInt(4, 8) : randInt(6, 10);
    const h = lv === 0 ? randInt(2, 3) : lv === 1 ? randInt(3, 5) : randInt(4, 6);
    const sk = randInt(1, 2);
    const color = pickColor();
    return {
      id: uid(),
      kind,
      prompt: "이 평행사변형의 넓이는 몇 cm²일까요?",
      answer: b * h,
      build: (cx, cy) => [withLabels(color, placeAtCenter(makeParallelogram(0, 0, b * GRID, h * GRID, sk * GRID), cx, cy), PARA_LABELS)],
    };
  }
  if (kind === "tri") {
    const all: [number, number][] = [
      [4, 3], [6, 4], [4, 5], [8, 3], [6, 5], [4, 6], [8, 5], [10, 4], [6, 6], [8, 6], [10, 6], [12, 5],
    ];
    const pool = all.filter(([b, h]) => (lv === 0 ? b * h <= 18 : lv === 1 ? b * h <= 48 : b * h >= 30));
    const [b, h] = (pool.length ? pool : all)[randInt(0, (pool.length ? pool : all).length - 1)];
    const color = pickColor();
    const useRight = Math.random() < 0.5;
    return {
      id: uid(),
      kind,
      prompt: `이 ${useRight ? "직각" : ""}삼각형의 넓이는 몇 cm²일까요?`,
      answer: (b * h) / 2,
      build: (cx, cy) => [
        withLabels(
          color,
          placeAtCenter(useRight ? makeRightTriangle(0, 0, b * GRID, h * GRID) : makeTriangle(0, 0, b * GRID, h * GRID), cx, cy),
          useRight ? RTRI_LABELS : TRI_LABELS
        ),
      ],
    };
  }
  if (kind === "trap") {
    const maxB = lv === 0 ? 5 : lv === 1 ? 8 : 10;
    const maxH = lv === 0 ? 3 : lv === 1 ? 6 : 6;
    const tries: [number, number, number][] = [];
    for (let t = 2; t <= maxB - 2; t++)
      for (let bv = t + 2; bv <= maxB; bv++)
        for (let hv = 2; hv <= maxH; hv++)
          if (((t + bv) * hv) % 2 === 0) tries.push([t, bv, hv]);
    const [t, b, h] = tries[randInt(0, tries.length - 1)];
    const color = pickColor();
    return {
      id: uid(),
      kind,
      prompt: "이 사다리꼴의 넓이는 몇 cm²일까요?",
      answer: ((t + b) * h) / 2,
      build: (cx, cy) => [
        withLabels(color, placeAtCenter(makeTrapezoid(0, 0, t * GRID, b * GRID, h * GRID), cx, cy), TRAP_LABELS),
      ],
    };
  }
  // compound: ㄴ자 또는 십자 (격자로 셀 수 있는 정수)
  const useL = Math.random() < 0.5;
  if (useL) {
    const W = lv === 0 ? randInt(3, 5) : lv === 1 ? randInt(4, 8) : randInt(6, 10);
    const H = lv === 0 ? randInt(3, 5) : lv === 1 ? randInt(4, 7) : randInt(5, 8);
    const cw = randInt(1, Math.max(1, W - 2));
    const ch = randInt(1, Math.max(1, H - 2));
    const area = W * H - cw * ch;
    const color = pickColor();
    return {
      id: uid(),
      kind: "compound",
      prompt: "이 ㄴ자 도형의 넓이는 몇 cm²일까요?",
      answer: area,
      build: (cx, cy) => [{ id: uid(), color, points: placeAtCenter(makeLShape(0, 0, W * GRID, H * GRID, cw * GRID, ch * GRID), cx, cy) }],
    };
  }
  // 십자: 가운데 정사각형(aCm) + 4팔(aCm × lCm)
  const armCells = lv === 2 ? randInt(1, 2) : 1;
  const armLenCells = lv === 0 ? randInt(1, 2) : lv === 1 ? randInt(2, 3) : randInt(2, 4);
  const aCm = armCells * 2;
  const lCm = armLenCells;
  const area = aCm * aCm + 4 * aCm * lCm;
  const color = pickColor();
  return {
    id: uid(),
    kind: "compound",
    prompt: "이 십자 도형의 넓이는 몇 cm²일까요?",
    answer: area,
    build: (cx, cy) => [{ id: uid(), color, points: placeAtCenter(makeCross(0, 0, aCm * GRID, lCm * GRID), cx, cy) }],
  };
}

type QuizConfig = { count: number; kinds: QuizKind[]; level: number };

function makeQuizSet(cfg: QuizConfig): QuizProblem[] {
  const kindsPool = cfg.kinds.length ? cfg.kinds : (["rect", "para", "tri", "trap", "compound"] as QuizKind[]);
  const seq: QuizKind[] = [];
  for (let i = 0; i < cfg.count; i++) seq.push(kindsPool[i % kindsPool.length]);
  for (let i = seq.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [seq[i], seq[j]] = [seq[j], seq[i]];
  }
  // 첫 문제는 쉬운 유형(직사각형>평행사변형)으로 워밍업 — 가능하면 앞으로 당김
  const easyIdx = seq.findIndex((k) => k === "rect");
  const warmIdx = easyIdx >= 0 ? easyIdx : seq.findIndex((k) => k === "para");
  if (warmIdx > 0) [seq[0], seq[warmIdx]] = [seq[warmIdx], seq[0]];
  return seq.map((k) => makeQuizProblem(k, cfg.level));
}

// ----- 합치기 후 변 라벨 추론: 원본 변이 결과 변과 같은 직선상에 겹치면 라벨을 결과 변에 부여 -----
// (collinear 합쳐진 경우에도 양쪽 라벨이 모두 잡혀 "윗변 + 아랫변" 같이 표시됨)
function edgeOverlapsResult(m1: Point, m2: Point, a: Point, b: Point, tol = 2): boolean {
  const dx = m2.x - m1.x;
  const dy = m2.y - m1.y;
  const L = Math.hypot(dx, dy);
  if (L < 1) return false;
  // a, b의 m1-m2 직선에 대한 수직 거리 (둘 다 직선 위에 있어야 collinear)
  const perpA = Math.abs((a.x - m1.x) * dy - (a.y - m1.y) * dx) / L;
  const perpB = Math.abs((b.x - m1.x) * dy - (b.y - m1.y) * dx) / L;
  if (perpA > tol || perpB > tol) return false;
  // 결과 변 길이 단위의 t값. [0,1]을 벗어나도 겹침만 있으면 OK
  const tA = ((a.x - m1.x) * dx + (a.y - m1.y) * dy) / (L * L);
  const tB = ((b.x - m1.x) * dx + (b.y - m1.y) * dy) / (L * L);
  const lo = Math.min(tA, tB);
  const hi = Math.max(tA, tB);
  return hi > 0.02 && lo < 0.98;
}
function inferEdgeLabels(merged: Point[], sources: Shape[]): string[] | undefined {
  if (!sources.some((s) => s.edgeLabels && s.edgeLabels.some(Boolean))) return undefined;
  const out: string[] = [];
  let any = false;
  for (let i = 0; i < merged.length; i++) {
    const m1 = merged[i];
    const m2 = merged[(i + 1) % merged.length];
    const labels = new Set<string>();
    for (const s of sources) {
      const ls = s.edgeLabels;
      if (!ls) continue;
      for (let k = 0; k < s.points.length; k++) {
        const a = s.points[k];
        const b = s.points[(k + 1) % s.points.length];
        if (ls[k] && edgeOverlapsResult(m1, m2, a, b)) labels.add(ls[k]);
      }
    }
    const joined = Array.from(labels).join(" + ");
    if (joined) any = true;
    out.push(joined);
  }
  return any ? out : undefined;
}

// 단축키는 왼손에 모이도록 배치: 주요 4도구는 홈행 A·S·D·F, 보조는 Q·W·E
const TOOL_META: { id: Tool; icon: string; label: string; key: string }[] = [
  { id: "select", icon: "🖱️", label: "선택·이동", key: "A" },
  { id: "draw", icon: "✏️", label: "그리기", key: "S" },
  { id: "cut", icon: "✂️", label: "자르기", key: "D" },
  { id: "merge", icon: "🔗", label: "합치기", key: "F" },
  { id: "measure", icon: "📏", label: "길이재기", key: "Q" },
  { id: "guide", icon: "📐", label: "가이드", key: "W" },
  { id: "text", icon: "📝", label: "글상자", key: "T" },
  { id: "delete", icon: "🗑️", label: "삭제", key: "E" },
];

// 선택 도형 변형/모드 단축키 (왼손 아래줄 Z·X·C·V + G)
const ACTION_KEYS = { rotL: "z", rotR: "x", flipH: "c", flipV: "v", gridCount: "g" } as const;

const TOOL_HINT: Record<Tool, string> = {
  select: "도형 눌러 선택 · Ctrl/Shift+클릭=여러 개 선택 · 드래그=이동 · 손잡이(초록)=회전(15°씩, Shift=자유) · 변 가운데 ➕=점 추가 · 꼭짓점 옆 ➖=점 삭제",
  draw: "빈 곳을 클릭해 꼭짓점을 찍어요. 첫 점을 다시 누르거나 Enter로 완성! 아래에서 🪞선대칭·🔃점대칭 그리기를 고르면 반쪽만 그려도 완성돼요",
  cut: "도형 위를 드래그해 잘라요. 가로·세로·대각선 모두 가능.",
  merge: "합칠 도형 두 개를 차례로 누르세요. 한 변이 맞붙어야 합쳐져요. (여러 개를 선택한 뒤 '합치기'를 누르면 한꺼번에!)",
  measure: "두 점을 드래그해 길이를 재요. 끝점·선을 잡아 옮기고, Delete로 지울 수 있어요.",
  guide: "점선 보조선을 그어요. 끝점·선을 잡아 옮기고 조절, Delete로 지우기. (자르기 전 ‘여기서 자를까?’)",
  text: "빈 곳을 눌러 글상자를 만들어요. 글상자를 드래그=이동 · 다시 탭=글자 수정 · 오른쪽 아래 손잡이=크기 조절 (Shift 누르면 격자 무시). 선택 도구에서도 똑같이 다룰 수 있어요!",
  delete: "지우고 싶은 도형이나 글상자를 누르세요.",
};

// =============================================================

type XY = { x: number; y: number };
// 오버레이(도구 패널)를 손잡이로 끌어 자유롭게 옮기는 훅
function useDraggable(onMove: (p: XY) => void) {
  const ref = useRef<HTMLDivElement>(null);
  const grab = useRef<{ ox: number; oy: number } | null>(null);
  const onPointerDown = (e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    grab.current = { ox: e.clientX - r.left, oy: e.clientY - r.top };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const g = grab.current;
    if (!g) return;
    const el = ref.current;
    const w = el?.offsetWidth ?? 100;
    const h = el?.offsetHeight ?? 100;
    const x = Math.max(2, Math.min(window.innerWidth - w - 2, e.clientX - g.ox));
    const y = Math.max(2, Math.min(window.innerHeight - h - 2, e.clientY - g.oy));
    onMove({ x, y });
  };
  const onPointerUp = () => {
    grab.current = null;
  };
  return { ref, handle: { onPointerDown, onPointerMove, onPointerUp } };
}

// 작은 드래그 손잡이 (점 6개) — 더블클릭 시 기본 위치로
function Grip({ handle, onReset, className }: { handle: object; onReset?: () => void; className?: string }) {
  return (
    <div
      {...handle}
      onDoubleClick={onReset}
      title="드래그해서 옮기기 · 더블클릭=기본 위치"
      className={`flex cursor-move touch-none items-center justify-center text-slate-300 hover:text-slate-500 ${className ?? ""}`}
    >
      <span className="text-xs tracking-tight">⠿⠿</span>
    </div>
  );
}

export default function PolygonCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [past, setPast] = useState<Snapshot[]>([]);
  const [future, setFuture] = useState<Snapshot[]>([]);
  // 다중 선택: 선택된 도형 id 집합(마지막이 '주 선택' = 꼭짓점 편집·회전 등 단일 대상)
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selectedId = selectedIds.length ? selectedIds[selectedIds.length - 1] : null;
  const setSelectedId = (id: string | null) => setSelectedIds(id ? [id] : []);
  const toggleSelect = (id: string) => setSelectedIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  const isSelected = (id: string) => selectedIds.includes(id);
  const [inspectId, setInspectId] = useState<string | null>(null); // 합쳐진 도형의 '조각 보기' 대상 id
  const [activeAux, setActiveAux] = useState<ActiveAux>(null);
  const [showAreaBadge, setShowAreaBadge] = useState(true);
  const [gridCountMode, setGridCountMode] = useState(false); // 칸세기 모드(어떤 도형이든 모눈 칸 표시)
  // ⬜ 무격자 모드: 모눈을 숨김 — 칸을 세지 않고 공식·표시된 길이만으로 넓이를 구하는 연습
  const [showGrid, setShowGrid] = useState(true);
  useEffect(() => {
    try { if (localStorage.getItem("showGrid") === "0") setShowGrid(false); } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem("showGrid", showGrid ? "1" : "0"); } catch {}
  }, [showGrid]);
  const [showAngles, setShowAngles] = useState(false); // 각도 표시(내각 + 내각의 합 유도)
  const [showSymmetry, setShowSymmetry] = useState(false); // 🪞 대칭축 표시(선대칭)
  const [showEdgeLen, setShowEdgeLen] = useState(true); // 변 길이(cm) 라벨 표시
  const [labelScale, setLabelScale] = useState(1); // 변·넓이 숫자 라벨 크기 배율 (수업용)
  // 원주율 어림값 모드 — 교과서에 따라 3 / 3.1 / 3.14 로 계산 (6학년 원 단원)
  const [piMode, setPiMode] = useState<3 | 3.1 | 3.14>(3.14);
  useEffect(() => {
    try {
      const v = localStorage.getItem("piMode");
      if (v === "3") setPiMode(3);
      else if (v === "3.1") setPiMode(3.1);
      else if (v === "3.14") setPiMode(3.14);
    } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem("piMode", String(piMode)); } catch {}
  }, [piMode]);
  const [mergeFirstId, setMergeFirstId] = useState<string | null>(null);
  const [tool, setToolState] = useState<Tool>("select");
  const [snapStep, setSnapStep] = useState<0 | 0.5 | 1>(0.5);
  // 자연수 모드: 모든 꼭짓점을 정수 cm(모눈 교차점)에 강제 스냅 — 기본값 ON
  const [integerMode, setIntegerMode] = useState(true);
  // 알파(딱맞춤) 모드: 등변/등각·프리셋 등으로 도형을 만들 때 넓이가 소수로 떨어지면
  //   모양을 최대한 유지하며 넓이가 딱 떨어지도록 자동 조정 (기본 OFF)
  const [alphaMode, setAlphaMode] = useState(false);
  // 🎓 학습모드: 자연수+딱맞춤을 강제하고, 회전은 90°씩, 도형을 만들거나 꼭짓점을
  //   놓을 때 변 길이·넓이가 '딱 떨어지는' 정합적인 값으로만 맞춰지도록 안내 (기본 OFF = 자유모드)
  const [learnMode, setLearnMode] = useState(false);
  useEffect(() => {
    try {
      const v = localStorage.getItem("integerMode");
      // "0"으로 명시적으로 꺼둔 사용자만 OFF 유지, 그 외(null·"1")는 ON
      if (v === "0") setIntegerMode(false);
      else setIntegerMode(true);
      if (localStorage.getItem("alphaMode") === "1") setAlphaMode(true);
      if (localStorage.getItem("learnMode") === "1") {
        setLearnMode(true);
        setIntegerMode(true);
        setAlphaMode(true);
      }
    } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem("alphaMode", alphaMode ? "1" : "0"); } catch {}
  }, [alphaMode]);
  useEffect(() => {
    try { localStorage.setItem("learnMode", learnMode ? "1" : "0"); } catch {}
  }, [learnMode]);
  function toggleLearnMode() {
    const next = !learnMode;
    setLearnMode(next);
    if (next) {
      setIntegerMode(true);
      setAlphaMode(true);
      setFlash("🎓 학습모드: 도형이 늘 격자에 딱 맞고, 변·넓이가 깔끔한 값으로 맞춰져요. 회전은 90°씩!");
    } else {
      setFlash("🕊️ 자유모드: 제한 없이 자유롭게 탐구할 수 있어요");
    }
  }
  useEffect(() => {
    try { localStorage.setItem("integerMode", integerMode ? "1" : "0"); } catch {}
    if (integerMode && snapStep !== 1) setSnapStep(1);
  }, [integerMode, snapStep]);
  // 자연수 모드가 켜질 때 기존 도형의 모든 꼭짓점을 정수 cm에 반올림 → "약" 흔적 즉시 제거
  useEffect(() => {
    if (!integerMode) return;
    setShapes((all) => {
      let changed = false;
      const next = all.map((s) => {
        // 정의 기반 도형(마름모·정n각형)은 정수 격자 강제 대신 정의(등변)를 유지 → 재구성
        if (s.defKind) {
          const rebuilt = reconstructDefShape(s.defKind, s.points, GRID);
          if (rebuilt) {
            changed = true;
            return { ...s, points: rebuilt, edgeLabels: undefined };
          }
          return s;
        }
        const pts = s.points.map((q) => {
          const nx = Math.round(q.x / GRID) * GRID;
          const ny = Math.round(q.y / GRID) * GRID;
          if (nx !== q.x || ny !== q.y) changed = true;
          return { x: nx, y: ny };
        });
        // 반올림해서 두 꼭짓점이 겹치면 원래대로 유지(도형 붕괴 방지)
        for (let i = 0; i < pts.length; i++) {
          for (let j = i + 1; j < pts.length; j++) {
            if (Math.abs(pts[i].x - pts[j].x) < 1e-6 && Math.abs(pts[i].y - pts[j].y) < 1e-6) {
              return s;
            }
          }
        }
        return changed ? { ...s, points: pts, edgeLabels: undefined } : s;
      });
      return changed ? next : all;
    });
  }, [integerMode]);
  const [magnetic, setMagnetic] = useState(true);
  const [draft, setDraft] = useState<Point[]>([]);
  // 🪞/🔃 대칭 그리기 모드 (그리기 도구 전용): 축·중심을 기준으로 반대쪽이 실시간 완성됨
  const [symMode, setSymMode] = useState<"none" | "line" | "point">("none");
  const [symAxisX, setSymAxisX] = useState<number | null>(null); // 선대칭 축(세로선)의 월드 x
  const [symCenter, setSymCenter] = useState<Point | null>(null); // 점대칭 중심
  const [hoverPt, setHoverPt] = useState<Point | null>(null);
  const [scenarioHint, setScenarioHint] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [guides, setGuides] = useState<Guide[]>([]);
  // 글상자(설명 메모)
  const [texts, setTexts] = useState<TextNote[]>([]);
  const [editingTextId, setEditingTextId] = useState<string | null>(null);
  const [activeTextId, setActiveTextId] = useState<string | null>(null);
  const textBoxRef = useRef<Map<string, { x: number; y: number; w: number; h: number }>>(new Map());
  const textAreaRef = useRef<HTMLTextAreaElement | null>(null);
  const justCreatedTextRef = useRef(false);
  // 꼭짓점 롱프레스(꾹 눌러 삭제) 타이머
  const holdVertexRef = useRef<{ timer: number; shapeId: string; vertexIndex: number; sx: number; sy: number } | null>(null);
  // 변·각 길게 누르기 → 등변/등각
  const holdEdgeRef = useRef<{ timer: number; shapeId: string; sx: number; sy: number } | null>(null);
  const holdAngleRef = useRef<{ timer: number; shapeId: string; sx: number; sy: number } | null>(null);
  // 도구모음(왼쪽 세로 막대) 접기 상태 — 저장은 세션 localStorage
  const [railCollapsed, setRailCollapsed] = useState(false);
  const [infoCollapsed, setInfoCollapsed] = useState(false);
  const [ctxCollapsed, setCtxCollapsed] = useState(false);
  useEffect(() => {
    try {
      if (localStorage.getItem("railCollapsed") === "1") setRailCollapsed(true);
      const savedInfo = localStorage.getItem("infoCollapsed");
      if (savedInfo === "1") setInfoCollapsed(true);
      // 스마트폰(폭 480px 미만)에선 정보 카드가 화면 중앙을 가리므로,
      // 사용자가 명시적으로 펴 둔 적 없으면 접힌 상태로 시작
      else if (savedInfo === null && window.innerWidth < 480) setInfoCollapsed(true);
      if (localStorage.getItem("ctxCollapsed") === "1") setCtxCollapsed(true);
    } catch {}
  }, []);
  useEffect(() => {
    try { localStorage.setItem("railCollapsed", railCollapsed ? "1" : "0"); } catch {}
  }, [railCollapsed]);
  useEffect(() => {
    try { localStorage.setItem("infoCollapsed", infoCollapsed ? "1" : "0"); } catch {}
  }, [infoCollapsed]);
  useEffect(() => {
    try { localStorage.setItem("ctxCollapsed", ctxCollapsed ? "1" : "0"); } catch {}
  }, [ctxCollapsed]);
  // 회전 중 각도 배지(돌린 양·스냅 여부·화면 위치)
  const [rotInfo, setRotInfo] = useState<{ deg: number; snapped: boolean; sx: number; sy: number } | null>(null);
  // 제출용 저장 대화상자
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveName, setSaveName] = useState("");
  const [saveTitle, setSaveTitle] = useState("");
  const [boardMode, setBoardMode] = useState(false);
  const [drawer, setDrawer] = useState<null | "shapes" | "scenarios">(null);
  const [lesson, setLesson] = useState<Lesson | null>(null);
  const [lessonStep, setLessonStep] = useState(0);
  const [showHint, setShowHint] = useState(false);
  const [lessonReference, setLessonReference] = useState<Shape[]>([]);
  // 🔍 대응 찾기 (대응점·대응변·대응각)
  const [showCorr, setShowCorr] = useState(false);
  const [corrTab, setCorrTab] = useState<CorrTab>("point");
  const [corrIdx, setCorrIdx] = useState(0); // -1 = 전체 보기
  const [corrBasisIdx, setCorrBasisIdx] = useState(0);
  const [corrPos, setCorrPos] = useState<{ x: number; y: number } | null>(null);
  const [quiz, setQuiz] = useState<QuizState | null>(null);
  const [symGame, setSymGame] = useState<SymGameState | null>(null); // 🔎 대칭 찾기 게임
  const [symDemo, setSymDemo] = useState<SymDemo | null>(null); // 🎬 대칭 실험실
  const [sheet, setSheet] = useState<SheetState | null>(null); // 📝 학습지 활동: 대칭인 도형 찾기
  const sheetRef = useRef<SheetState | null>(null);
  sheetRef.current = sheet;
  const quietShapes = !!symGame || !!sheet; // 게임·학습지 중엔 길이·각·넓이·대칭 힌트 숨김
  const demoCamRef = useRef<Camera | null>(null);
  const symDemoRef = useRef<SymDemo | null>(null);
  symDemoRef.current = symDemo;
  const [quizSetup, setQuizSetup] = useState(false);
  const [progress, setProgress] = useState<{ quizBestPct: number; lessonsDone: string[] }>({ quizBestPct: 0, lessonsDone: [] });
  const [muted, setMuted] = useState(false);

  const [cam, setCamState] = useState<Camera>({ scale: 1, tx: 0, ty: 0 });
  const camRef = useRef<Camera>({ scale: 1, tx: 0, ty: 0 });
  const setCam = useCallback((c: Camera) => {
    camRef.current = c;
    setCamState(c);
  }, []);

  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef({ w: 0, h: 0 });
  // 상단 바 실제 높이 — 좁은 화면(태블릿 세로 등)에서 줄바꿈돼도 패널이 겹치지 않게 동적 측정
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerH, setHeaderH] = useState(56);
  // 넓이/둘레 정보카드를 자유롭게 옮긴 위치(없으면 기본=헤더 아래 우측)
  const [infoPos, setInfoPos] = useState<{ x: number; y: number } | null>(null);
  // 도구 패널들 자유 이동 위치
  const [railPos, setRailPos] = useState<XY | null>(null);
  const [ctxPos, setCtxPos] = useState<XY | null>(null);
  const [zoomPos, setZoomPos] = useState<XY | null>(null);
  const railDrag = useDraggable(setRailPos);
  const zoomDrag = useDraggable(setZoomPos);
  const ctxDrag = useDraggable(setCtxPos);
  const corrDrag = useDraggable(setCorrPos);
  // 🧹 화면 정리: 옮겨 놓은 패널을 전부 기본 위치로 (스마트폰에서 패널이 겹쳐 엉킬 때 한 번에 복구)
  function resetPanelLayout() {
    setInfoPos(null);
    setRailPos(null);
    setCtxPos(null);
    setZoomPos(null);
    setCorrPos(null);
    setInfoCollapsed(false);
    setFlash("🧹 패널을 기본 위치로 정리했어요!");
  }
  // 화면 크기가 바뀌면(회전·키보드 등) 화면 밖에 남은 패널을 안으로 끌어옴
  useEffect(() => {
    const clampAll = () => {
      const W = window.innerWidth;
      const H = window.innerHeight;
      const fix = (p: XY | null): XY | null => {
        if (!p) return p;
        const x = Math.max(2, Math.min(W - 64, p.x));
        const y = Math.max(2, Math.min(H - 64, p.y));
        return x === p.x && y === p.y ? p : { x, y };
      };
      setInfoPos((p) => fix(p));
      setRailPos((p) => fix(p));
      setCtxPos((p) => fix(p));
      setZoomPos((p) => fix(p));
      setCorrPos((p) => fix(p));
    };
    window.addEventListener("resize", clampAll);
    return () => window.removeEventListener("resize", clampAll);
  }, []);

  const dragRef = useRef<DragMode>({ type: "none" });
  const clipboardRef = useRef<{ points: Point[]; color: string; ghosts?: Point[][]; edgeLabels?: string[]; defKind?: Shape["defKind"] }[] | null>(null);
  const alignGuidesRef = useRef<{ vx: number[]; hy: number[] }>({ vx: [], hy: [] });
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ startDist: number; startCam: Camera; startMid: { x: number; y: number } } | null>(null);
  const spaceRef = useRef(false);
  const colorIndexRef = useRef(0);
  const didInitRef = useRef(false);

  const selected = useMemo(() => shapes.find((s) => s.id === selectedId) ?? null, [shapes, selectedId]);

  // 🔍 대응 대상: 레슨이 지정하면 그 도형들, 아니면 선택한 도형(1개=대칭 / 2개=합동)
  const corrActive = (showCorr || !!lesson?.corrMode) && !symGame && !symDemo && !sheet;
  const corrState = useMemo(() => {
    if (!corrActive) return null;
    const isPoly = (s?: Shape) =>
      !!s && !(typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind) && s.points.length >= 3 && s.points.length < 20;
    let targets: Shape[] = [];
    const working = shapes.filter((s) => !s.isReference);
    if (lesson?.corrMode === "refPair") {
      if (lessonReference[0] && working[0]) targets = [lessonReference[0], working[0]];
    } else if (lesson?.corrMode === "single") {
      const sym = [...working].reverse().find((s) => isPoly(s) && symmetryInfo(s.points).axisAngles.length + (symmetryInfo(s.points).pointSym ? 1 : 0) > 0);
      if (sym) targets = [sym];
    } else {
      targets = shapes.filter((s) => selectedIds.includes(s.id));
    }
    if (!targets.length) {
      return { reason: lesson?.corrMode ? "도형을 완성하면 짝을 보여 줄게요" : "합동인 두 도형을 함께 고르거나(Ctrl/Shift+클릭), 대칭인 도형 하나를 골라 보세요" } as const;
    }
    if (!targets.every(isPoly)) return { reason: "원이나 곡선 도형은 꼭짓점이 없어서 대응점을 셀 수 없어요" } as const;
    const res = corrOptions(targets.map((s) => s.points), lesson?.corrMode === "refPair");
    if ("reason" in res) return { reason: res.reason } as const;
    const bi = Math.min(corrBasisIdx, res.length - 1);
    return { options: res, basisIdx: bi, corr: res[bi].corr } as const;
  }, [corrActive, shapes, selectedIds, lesson, lessonReference, corrBasisIdx]);
  const corr: Corr | null = corrState && "corr" in corrState ? corrState.corr ?? null : null;
  const corrList = useMemo(() => (corr ? corrItems(corr, corrTab) : []), [corr, corrTab]);
  // 합동인 두 도형이 대칭의 위치가 아닐 때(밀어서 옮긴 자리 등) — 이유를 알려 주고 대칭의 위치로 놓아 볼 수 있게
  const corrPairHint = useMemo(() => {
    if (!corr || corr.kind !== "pair" || lesson || selectedIds.length !== 2) return null;
    const opts = corrState && "options" in corrState && corrState.options ? corrState.options : [];
    const line = !opts.some((o) => o.label.includes("선대칭의 위치"));
    const point = !opts.some((o) => o.label.includes("점대칭의 위치"));
    return line || point ? { line, point } : null;
  }, [corr, corrState, lesson, selectedIds.length]);
  const corrBasisWantRef = useRef<string | null>(null);
  useEffect(() => {
    const want = corrBasisWantRef.current;
    if (!want || !corrState || !("options" in corrState) || !corrState.options) return;
    const i = corrState.options.findIndex((o) => o.label.includes(want));
    if (i >= 0) setCorrBasisIdx(i);
    corrBasisWantRef.current = null;
  }, [corrState]);
  function makePairSymmetric(kind: "line" | "point") {
    const A = shapes.find((x) => x.id === selectedIds[0]);
    const B = shapes.find((x) => x.id === selectedIds[1]);
    if (!A || !B) return;
    const cA = polygonCentroid(A.points);
    const cB = polygonCentroid(B.points);
    const dx = cB.x - cA.x;
    const dy = cB.y - cA.y;
    const L = Math.hypot(dx, dy);
    if (L < GRID * 0.5) {
      setFlash("두 도형이 너무 가까이 겹쳐 있어요. 조금 떨어뜨려 놓고 다시 눌러 보세요.");
      return;
    }
    const M = { x: (cA.x + cB.x) / 2, y: (cA.y + cB.y) / 2 };
    // 선대칭: 두 도형 사이 '세로'(위아래로 놓였으면 '가로') 거울선에 비친 모양 — 거울처럼 마주 보게
    // 점대칭: 두 도형 가운데 점을 중심으로 180° 돌린 모양 (자리는 그대로)
    const vertical = Math.abs(dx) >= Math.abs(dy);
    const pts =
      kind === "line"
        ? A.points.map((q) => (vertical ? { x: 2 * M.x - q.x, y: q.y } : { x: q.x, y: 2 * M.y - q.y })).reverse()
        : A.points.map((q) => ({ x: 2 * M.x - q.x, y: 2 * M.y - q.y }));
    commitHistory();
    setShapes((prev) => prev.map((x) => (x.id === B.id ? { ...x, points: pts, defKind: undefined, ghosts: undefined } : x)));
    const both = [A, { ...B, points: pts }];
    requestAnimationFrame(() => fitView(both, { topInset: headerH + 60, rightInset: sizeRef.current.w > 900 ? 340 : 0 }));
    corrBasisWantRef.current = kind === "line" ? "선대칭의 위치" : "점대칭의 위치";
    setShowSymmetry(true);
    setFlash(
      kind === "line"
        ? "🪞 거울에 비친 것처럼 뒤집어 놓았어요 — 두 도형 사이에 대칭축이 생겼어요! (↶ 되돌리기 가능)"
        : "🔃 180° 돌린 모양으로 놓았어요 — 두 도형 사이에 대칭의 중심이 생겼어요! (↶ 되돌리기 가능)"
    );
  }
  // 대상·탭이 바뀌면 첫 짝부터
  const corrKey = corr ? `${corr.kind}|${corr.A.length}|${corr.labelsA.join("")}|${selectedIds.join(",")}|${corrTab}` : "";
  useEffect(() => {
    setCorrIdx(0);
  }, [corrKey]);
  useEffect(() => {
    setCorrBasisIdx(0);
  }, [selectedIds.join(","), lesson?.id]);
  const selectedLiveRef = useRef<Shape | null>(null);
  selectedLiveRef.current = selected;
  // 최신 shapes와 함수들을 timer/rAF에서 stale-closure 없이 참조하기 위한 ref
  const shapesLiveRef = useRef<Shape[]>([]);
  shapesLiveRef.current = shapes;
  const equilateralizeShapeRef = useRef<(sid: string) => void>(() => {});
  const equiangularizeShapeRef = useRef<(sid: string) => void>(() => {});

  const setTool = useCallback((t: Tool) => {
    setToolState(t);
    setDraft([]);
    setMergeFirstId(null);
    dragRef.current = { type: "none" };
  }, []);

  // ----- 화면 크기 추적 -----
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      sizeRef.current = { w, h };
      setSize({ w, h });
    });
    ro.observe(el);
    const hel = headerRef.current;
    let hro: ResizeObserver | null = null;
    if (hel) {
      hro = new ResizeObserver(() => setHeaderH(hel.offsetHeight));
      hro.observe(hel);
      setHeaderH(hel.offsetHeight);
    }
    return () => {
      ro.disconnect();
      hro?.disconnect();
    };
  }, []);

  // 전자칠판을 껐다 켜면 헤더가 새로 마운트되므로 높이를 다시 측정·관찰 (스테일 방지)
  useEffect(() => {
    const hel = headerRef.current;
    if (!hel) return;
    const hro = new ResizeObserver(() => setHeaderH(hel.offsetHeight));
    hro.observe(hel);
    setHeaderH(hel.offsetHeight);
    return () => hro.disconnect();
  }, [boardMode]);

  // ----- 카메라 헬퍼 -----
  const toWorld = useCallback((sx: number, sy: number): Point => {
    const c = camRef.current;
    return { x: (sx - c.tx) / c.scale, y: (sy - c.ty) / c.scale };
  }, []);

  const gridSnap = useCallback(
    (p: Point): Point => {
      if (snapStep === 0) return p;
      const step = snapStep * GRID;
      return { x: Math.round(p.x / step) * step, y: Math.round(p.y / step) * step };
    },
    [snapStep]
  );

  const zoomAt = useCallback(
    (sx: number, sy: number, factor: number) => {
      const c = camRef.current;
      const ns = clamp(c.scale * factor, MIN_SCALE, MAX_SCALE);
      const wx = (sx - c.tx) / c.scale;
      const wy = (sy - c.ty) / c.scale;
      setCam({ scale: ns, tx: sx - wx * ns, ty: sy - wy * ns });
    },
    [setCam]
  );

  const zoomCenter = useCallback(
    (factor: number) => {
      const { w, h } = sizeRef.current;
      zoomAt(w / 2, h / 2, factor);
    },
    [zoomAt]
  );

  const fitView = useCallback(
    (list?: Shape[], opts?: { topInset?: number; bottomInset?: number; leftInset?: number; rightInset?: number; pad?: number }) => {
      const { w, h } = sizeRef.current;
      if (!w || !h) return;
      const src = list ?? shapes;
      let minX = 0,
        minY = 0,
        maxX = 16 * GRID,
        maxY = 10 * GRID;
      if (src.length) {
        minX = Infinity;
        minY = Infinity;
        maxX = -Infinity;
        maxY = -Infinity;
        for (const s of src)
          for (const p of s.points) {
            if (p.x < minX) minX = p.x;
            if (p.y < minY) minY = p.y;
            if (p.x > maxX) maxX = p.x;
            if (p.y > maxY) maxY = p.y;
          }
      }
      // 여백은 화면 크기에 비례 (폰에서 80px 고정은 과해서 도형이 지나치게 작아짐).
      // 최소 48px — 변 길이 라벨이 도형 바깥으로 나와도 잘리지 않을 만큼
      const pad = opts?.pad ?? Math.min(80, Math.max(48, w * 0.08));
      // 상단 문제 카드/하단 컨텍스트바를 가리지 않도록 위·아래 여백을 비워 그 사이에 도형 배치
      // 왼쪽 도구 레일(≈84px)에 도형이 가리지 않도록 왼쪽 여백도 기본으로 확보
      const topInset = opts?.topInset ?? 0;
      const bottomInset = opts?.bottomInset ?? 0;
      const leftInset = opts?.leftInset ?? 90;
      const availH = Math.max(GRID, h - topInset - bottomInset);
      const rightInset = opts?.rightInset ?? 0;
      const availW = Math.max(GRID, w - leftInset - rightInset);
      const bw = Math.max(GRID, maxX - minX);
      const bh = Math.max(GRID, maxY - minY);
      const s = clamp(Math.min((availW - pad * 2) / bw, (availH - pad * 2) / bh), MIN_SCALE, MAX_SCALE);
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      setCam({ scale: s, tx: leftInset + availW / 2 - cx * s, ty: topInset + availH / 2 - cy * s });
    },
    [shapes, setCam]
  );

  // 첫 렌더 시 기본 작업영역을 화면 중앙에 맞춤
  useEffect(() => {
    if (didInitRef.current) return;
    if (size.w > 0 && size.h > 0) {
      didInitRef.current = true;
      fitView([]);
    }
  }, [size, fitView]);

  // 현재 화면 중앙의 월드 좌표 (도형 생성 위치)
  const viewCenterWorld = useCallback((): Point => {
    const { w, h } = sizeRef.current;
    const p = toWorld(w / 2, h / 2);
    return { x: Math.round(p.x / GRID) * GRID, y: Math.round(p.y / GRID) * GRID };
  }, [toWorld]);

  // 🪞/🔃 대칭 그리기 모드 켜기 (칩·레슨 공용) — 축·중심이 없으면 화면 가운데에 만듦
  function enterSymMode(mode: "none" | "line" | "point", announce = false, recenter = false, at?: Point) {
    setSymMode(mode);
    const c = at ?? viewCenterWorld();
    if (mode === "line") {
      setSymAxisX((x) => (recenter ? c.x : x ?? c.x));
      if (announce) setFlash("🪞 선대칭 그리기: 축의 왼쪽(또는 오른쪽)에 반쪽만 그리면 반대쪽이 저절로 완성돼요! 시작·끝 점을 축 위에 찍으세요. 축은 위쪽 동그라미 손잡이로 옮길 수 있어요.");
    } else if (mode === "point") {
      setSymCenter((p) => (recenter ? c : p ?? c));
      if (announce) setFlash("🔃 점대칭 그리기: 중심의 한쪽에 반쪽만 그리면 180° 돌린 반대쪽이 저절로 완성돼요! 끝 점을 시작 점의 정반대편에 찍으세요. 중심은 잡아서 옮길 수 있어요.");
    }
  }

  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 3500);
    return () => clearTimeout(t);
  }, [flash]);

  // ----- 히스토리 (도형 + 측정선 + 가이드) -----
  const snapshot = useCallback(
    (): Snapshot => ({
      shapes: cloneShapes(shapes),
      measurements: cloneSegs(measurements),
      guides: cloneSegs(guides),
      texts: texts.map((t) => ({ ...t })),
    }),
    [shapes, measurements, guides, texts]
  );

  const commitHistory = useCallback(() => {
    setPast((p) => {
      const next = [...p, snapshot()];
      return next.length > HISTORY_LIMIT ? next.slice(next.length - HISTORY_LIMIT) : next;
    });
    setFuture([]);
  }, [snapshot]);

  const undo = useCallback(() => {
    if (past.length === 0) return;
    const prev = past[past.length - 1];
    setFuture((f) => [snapshot(), ...f]);
    setPast((p) => p.slice(0, -1));
    setShapes(prev.shapes);
    setMeasurements(prev.measurements);
    setGuides(prev.guides);
    setTexts(prev.texts ?? []);
    setActiveTextId(null);
    setEditingTextId(null);
    setSelectedIds((ids) => ids.filter((id) => prev.shapes.find((s) => s.id === id)));
    setActiveAux(null);
    setMergeFirstId(null);
    setDraft([]);
    dragRef.current = { type: "none" };
  }, [past, snapshot]);

  const redo = useCallback(() => {
    if (future.length === 0) return;
    const next = future[0];
    setPast((p) => [...p, snapshot()]);
    setFuture((f) => f.slice(1));
    setShapes(next.shapes);
    setMeasurements(next.measurements);
    setGuides(next.guides);
    setTexts(next.texts ?? []);
    setActiveTextId(null);
    setEditingTextId(null);
    setSelectedIds((ids) => ids.filter((id) => next.shapes.find((s) => s.id === id)));
    setActiveAux(null);
    setMergeFirstId(null);
  }, [future, snapshot]);

  // ----- 자석 스냅 -----
  const vertexSnap = useCallback(
    (p: Point, excludeShapeId: string | undefined, tol: number): Point => {
      if (!magnetic) return p;
      let bestD = tol;
      let best: Point | null = null;
      for (const s of shapes) {
        if (excludeShapeId && s.id === excludeShapeId) continue;
        for (const v of s.points) {
          const d = Math.hypot(p.x - v.x, p.y - v.y);
          if (d < bestD) {
            bestD = d;
            best = v;
          }
        }
      }
      return best ?? p;
    },
    [magnetic, shapes]
  );

  const magnetTranslate = useCallback(
    (pts: Point[], excludeShapeId: string, tol: number): { dx: number; dy: number } => {
      if (!magnetic) return { dx: 0, dy: 0 };
      let bestD = tol;
      let best = { dx: 0, dy: 0 };
      let found = false;
      for (const v of pts) {
        for (const s of shapes) {
          if (s.id === excludeShapeId) continue;
          for (const ov of s.points) {
            const d = Math.hypot(v.x - ov.x, v.y - ov.y);
            if (d < bestD) {
              bestD = d;
              best = { dx: ov.x - v.x, dy: ov.y - v.y };
              found = true;
            }
          }
        }
      }
      return found ? best : { dx: 0, dy: 0 };
    },
    [magnetic, shapes]
  );

  function nextColor() {
    const c = COLORS[colorIndexRef.current % COLORS.length];
    colorIndexRef.current += 1;
    return c;
  }

  function topShapeAt(p: Point): Shape | null {
    for (let i = shapes.length - 1; i >= 0; i--) {
      if (shapes[i].isReference) continue;
      if (pointInPolygon(p, shapes[i].points)) return shapes[i];
    }
    return null;
  }

  // 월드 좌표 p에 있는 글상자 id (렌더 시 저장한 bbox 사용)
  function textAt(p: Point): string | null {
    for (let i = texts.length - 1; i >= 0; i--) {
      const b = textBoxRef.current.get(texts[i].id);
      if (b && p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h) return texts[i].id;
    }
    return null;
  }
  function createTextAt(p: Point) {
    commitHistory();
    const id = uid();
    setTexts((t) => [...t, { id, x: p.x, y: p.y, text: "", color: "#78350f" }]);
    setActiveTextId(id);
    setEditingTextId(id);
    // 포인터 이벤트의 기본 포커스 동작과 경쟁하지 않도록, 잠깐 blur를 무시
    justCreatedTextRef.current = true;
    requestAnimationFrame(() => {
      textAreaRef.current?.focus();
      requestAnimationFrame(() => {
        justCreatedTextRef.current = false;
      });
    });
  }
  function updateText(id: string, text: string) {
    setTexts((t) => t.map((n) => (n.id === id ? { ...n, text } : n)));
  }
  function finishEditingText() {
    // 방금 생성돼 아직 포커스가 안정되지 않은 상태에서 온 blur는 무시(자동 포커스 경쟁 방지)
    if (justCreatedTextRef.current) {
      textAreaRef.current?.focus();
      return;
    }
    // 빈 글상자는 제거
    setTexts((t) => t.filter((n) => n.id !== editingTextId || n.text.trim().length > 0));
    setEditingTextId(null);
  }
  function deleteText(id: string) {
    commitHistory();
    setTexts((t) => t.filter((n) => n.id !== id));
    textBoxRef.current.delete(id);
    if (activeTextId === id) setActiveTextId(null);
    if (editingTextId === id) setEditingTextId(null);
  }

  function rotationHandle(s: Shape, k: number): Point {
    const c = polygonCentroid(s.points);
    const minY = Math.min(...s.points.map((q) => q.y));
    // 윗변 길이 라벨(≈ minY-30*k)을 가리지 않도록 충분히 위로 띄움
    return { x: c.x, y: minY - 56 * k };
  }

  // ----- 포인터 입력 -----
  function localXY(e: React.PointerEvent) {
    const rect = canvasRef.current!.getBoundingClientRect();
    return { sx: e.clientX - rect.left, sy: e.clientY - rect.top };
  }

  function doPinch() {
    const pts = [...pointersRef.current.values()];
    if (pts.length < 2) return;
    const rect = canvasRef.current!.getBoundingClientRect();
    const a = { x: pts[0].x - rect.left, y: pts[0].y - rect.top };
    const b = { x: pts[1].x - rect.left, y: pts[1].y - rect.top };
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    if (!pinchRef.current) {
      pinchRef.current = { startDist: dist, startCam: { ...camRef.current }, startMid: mid };
      return;
    }
    const pr = pinchRef.current;
    const f = dist / (pr.startDist || 1);
    const ns = clamp(pr.startCam.scale * f, MIN_SCALE, MAX_SCALE);
    const wx = (pr.startMid.x - pr.startCam.tx) / pr.startCam.scale;
    const wy = (pr.startMid.y - pr.startCam.ty) / pr.startCam.scale;
    setCam({ scale: ns, tx: mid.x - wx * ns, ty: mid.y - wy * ns });
  }

  function handlePointerDown(e: React.PointerEvent) {
    const c = canvasRef.current!;
    c.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) {
      pinchRef.current = null;
      dragRef.current = { type: "none" };
      return;
    }

    const { sx, sy } = localXY(e);
    const k0 = 1 / camRef.current.scale;
    // 손가락(터치)은 마우스보다 부정확 → 손잡이·꼭짓점 히트 영역을 1.5배로 (태블릿 조작성)
    const k = e.pointerType === "touch" ? k0 * 1.5 : k0;
    const raw = toWorld(sx, sy);
    const p = gridSnap(raw);

    // 화면 이동(팬): 스페이스, 가운데 버튼
    if (spaceRef.current || e.button === 1) {
      dragRef.current = { type: "pan", sx, sy, startCam: { ...camRef.current } };
      return;
    }
    if (e.button !== 0 && e.pointerType === "mouse") return;

    // 📝 학습지: 알약(선대칭도형·점대칭도형) 누르기 / 카드 고르기 / 고른 카드 위에서 끌면 대칭축, 콕 찍으면 대칭의 중심
    if (sheet) {
      const hitCell = sheet.cells.findIndex((c) => inRect(c, raw));
      if (hitCell >= 0) {
        const pills = sheetPills(sheet.cells[hitCell]);
        if (inRect(pills.line, raw) || inRect(pills.point, raw)) {
          sheetEdit(hitCell, (a) => (inRect(pills.line, raw) ? { ...a, line: !a.line } : { ...a, point: !a.point }));
          if (sheet.focus !== hitCell) sheetFocus(hitCell);
          return;
        }
        if (sheet.focus === hitCell && !sheet.ans[hitCell].checked) {
          dragRef.current = { type: "symLine", start: raw, current: raw };
          return;
        }
        if (sheet.focus !== hitCell) {
          sheetFocus(hitCell);
          return;
        }
      }
      dragRef.current = { type: "pan", sx, sy, startCam: { ...camRef.current } };
      return;
    }
    // 🎬 대칭 실험실: 화면 이동만
    if (symDemo) {
      dragRef.current = { type: "pan", sx, sy, startCam: { ...camRef.current } };
      return;
    }
    // 🔎 대칭 찾기 게임: 캔버스 입력을 게임용으로만 (도형 이동·편집 막음)
    if (symGame) {
      const task = symGame.tasks[symGame.index];
      if (task && symGame.status === "playing") {
        if (task.kind === "pick") {
          const hit = topShapeAt(raw);
          if (hit && symGame.shapeIds.includes(hit.id)) {
            symTogglePick(hit.id);
            return;
          }
        } else if (task.kind === "axis") {
          dragRef.current = { type: "symLine", start: raw, current: raw };
          return;
        } else {
          symTap(raw);
          return;
        }
      }
      dragRef.current = { type: "pan", sx, sy, startCam: { ...camRef.current } };
      return;
    }

    // 글상자(프레젠테이션식): 선택·글상자 도구 어디서든 자유롭게 이동·크기조절·편집
    //   손잡이 드래그=크기, 몸통 드래그=이동, 몸통 탭=편집, 빈 곳(글상자 도구)=새로 만들기
    if (tool === "select" || tool === "text") {
      // 1) 활성 글상자의 오른쪽 아래 손잡이 → 크기(글자) 조절
      if (activeTextId) {
        const b = textBoxRef.current.get(activeTextId);
        const note = texts.find((n) => n.id === activeTextId);
        if (b && note) {
          // 손잡이는 오른쪽 아래 '모서리'에 중심을 둠(절반은 상자 밖) → 작은 상자에서도 본문 탭을 가리지 않음
          const hs = 13 * k;
          const hcx = b.x + b.w;
          const hcy = b.y + b.h;
          if (Math.abs(raw.x - hcx) <= hs / 2 + 4 * k && Math.abs(raw.y - hcy) <= hs / 2 + 4 * k) {
            commitHistory();
            dragRef.current = { type: "textResize", id: activeTextId, startPointer: raw, startScale: note.scale ?? 1, startW: b.w, startH: b.h };
            return;
          }
        }
      }
      // 2) 글상자 몸통 → 드래그로 이동 / (거의 안 움직이면) 탭으로 편집
      const ht = textAt(raw);
      if (ht) {
        const note = texts.find((n) => n.id === ht)!;
        const wasActive = activeTextId === ht;
        setActiveTextId(ht);
        setSelectedIds([]);
        commitHistory();
        dragRef.current = { type: "textMove", id: ht, startPointer: raw, startX: note.x, startY: note.y, downSX: sx, downSY: sy, wasActive };
        return;
      }
    }

    if (tool === "draw") {
      // 🪞 선대칭: 축 위에도 점을 찍어야 하므로, 축 이동은 상단 '동그라미 손잡이'로만
      if (symMode === "line" && symAxisX != null) {
        const topWorldY = (0 - camRef.current.ty) / camRef.current.scale;
        const gripY = topWorldY + 205 * k0;
        if (Math.hypot(raw.x - symAxisX, raw.y - gripY) < 22 * k) {
          dragRef.current = { type: "symAxis" };
          return;
        }
      }
      // 🔃 점대칭: 대칭의 중심을 잡으면 옮기기
      if (symMode === "point" && symCenter && Math.hypot(raw.x - symCenter.x, raw.y - symCenter.y) < 16 * k) {
        dragRef.current = { type: "symCenter" };
        return;
      }
      if (draft.length >= 3) {
        const first = draft[0];
        if (Math.hypot(p.x - first.x, p.y - first.y) < 14 * k) {
          finishDraft();
          return;
        }
      }
      setDraft((d) => [...d, p]);
      return;
    }

    if (tool === "text") {
      // 글상자 히트는 위 통합 블록에서 처리됨 → 여기 오면 빈 곳 클릭 = 새 글상자 만들기(바로 편집)
      createTextAt(p);
      return;
    }

    if (tool === "delete") {
      const hitText = textAt(raw);
      if (hitText) {
        commitHistory();
        deleteText(hitText);
        return;
      }
      const target = topShapeAt(raw);
      if (target) {
        commitHistory();
        setShapes((all) => all.filter((s) => s.id !== target.id));
        setSelectedIds((ids) => ids.filter((id) => id !== target.id));
      }
      return;
    }

    if (tool === "cut") {
      const startPt = vertexSnap(p, undefined, 16 * k);
      dragRef.current = { type: "cut", start: startPt, current: startPt };
      return;
    }
    if (tool === "measure" || tool === "guide") {
      const kind: "measure" | "guide" = tool;
      const list = kind === "measure" ? measurements : guides;
      // 1) 기존 끝점 잡기 → 끝점 조절 (격자 스냅 오차를 고려해 넉넉한 허용오차)
      for (const seg of list) {
        const end = Math.hypot(raw.x - seg.a.x, raw.y - seg.a.y) < 18 * k ? "a" : Math.hypot(raw.x - seg.b.x, raw.y - seg.b.y) < 18 * k ? "b" : null;
        if (end) {
          commitHistory();
          setSelectedId(null);
          setActiveAux({ kind, id: seg.id });
          dragRef.current = { type: "auxEnd", kind, id: seg.id, end };
          return;
        }
      }
      // 2) 선분 몸통 잡기 → 전체 평행이동
      for (const seg of list) {
        if (distToSegment(raw, seg.a, seg.b) < 10 * k) {
          commitHistory();
          setSelectedId(null);
          setActiveAux({ kind, id: seg.id });
          dragRef.current = { type: "auxMove", kind, id: seg.id, startA: { ...seg.a }, startB: { ...seg.b }, startPointer: p };
          return;
        }
      }
      // 3) 빈 곳 → 새로 그리기
      const startPt = vertexSnap(p, undefined, 16 * k);
      setActiveAux(null);
      dragRef.current = { type: kind, start: startPt, current: startPt };
      return;
    }

    if (tool === "merge") {
      const hit = topShapeAt(raw);
      if (!hit) {
        setMergeFirstId(null);
        return;
      }
      if (!mergeFirstId) {
        setMergeFirstId(hit.id);
        return;
      }
      if (mergeFirstId === hit.id) return;
      const A = shapes.find((s) => s.id === mergeFirstId)!;
      const merged = mergePolygons(A.points, hit.points);
      if (!merged) {
        setFlash("두 도형의 한 변이 정확히 맞붙어 있어야 합쳐져요. 🧲 자석을 켜고 가까이 가져가 보세요!");
        return;
      }
      commitHistory();
      const ghosts = [...(A.ghosts ?? [A.points]), ...(hit.ghosts ?? [hit.points])];
      const edgeLabels = inferEdgeLabels(merged, [A, hit]);
      setShapes((all) => {
        const remaining = all.filter((s) => s.id !== A.id && s.id !== hit.id);
        return [...remaining, { id: uid(), color: A.color, points: merged, ghosts, edgeLabels }];
      });
      setMergeFirstId(null);
      setFlash("도형 두 개를 하나로 합쳤어요! 합쳐진 자국이 점선으로 보여요.");
      return;
    }

    // (글상자 이동·크기조절은 위쪽 통합 블록에서 처리)

    // 🔍 대응 찾기: ㄱㄴㄷ 이름표를 탭하면 그 꼭짓점이 들어 있는 짝으로 바로 이동
    if (tool === "select" && corrActive && corr) {
      const c = corr;
      const n = c.A.length;
      const posA = c.A.map((_, i) => corrLabelAt(c, i, 22 * k0));
      const hitA = posA.findIndex((q) => Math.hypot(raw.x - q.x, raw.y - q.y) < 13 * k);
      let hitB = -1;
      if (hitA < 0 && c.kind === "pair") {
        const posB = c.B.map((_, i) => {
          const q = corrLabelPos(c.B, i, 22 * k0);
          return posA.some((a) => Math.hypot(a.x - q.x, a.y - q.y) < 18 * k0) ? corrLabelPos(c.B, i, 44 * k0) : q;
        });
        hitB = posB.findIndex((q) => Math.hypot(raw.x - q.x, raw.y - q.y) < 13 * k);
      }
      if (hitA >= 0 || hitB >= 0) {
        const single = c.kind !== "pair";
        const has = (it: CorrItem) => {
          if (corrTab === "side") {
            const inA = (v: number) => v === it.a || v === (it.a + 1) % n;
            const inB = (v: number) => v === it.b || v === (it.b + 1) % n;
            return hitA >= 0 ? inA(hitA) || (single && inB(hitA)) : inB(hitB);
          }
          return hitA >= 0 ? it.a === hitA || (single && it.b === hitA) : it.b === hitB;
        };
        const found = corrList.findIndex(has);
        if (found >= 0) {
          setCorrIdx(found);
          return;
        }
      }
    }

    // select — 단일 선택일 때만 회전/꼭짓점/점추가 편집 허용
    if (selected && selectedIds.length === 1) {
      // 원: 테두리(경계선) 근처를 잡으면 반지름 조절 — 자연수 cm로 스냅
      const isCircle = typeof selected.defKind === "object" && selected.defKind !== null && "circle" in selected.defKind;
      if (isCircle) {
        const c = polygonCentroid(selected.points);
        const R = selected.points.reduce((sum, q) => sum + Math.hypot(q.x - c.x, q.y - c.y), 0) / selected.points.length;
        const dist = Math.hypot(raw.x - c.x, raw.y - c.y);
        if (Math.abs(dist - R) < 16 * k) {
          commitHistory();
          dragRef.current = { type: "circleResize", shapeId: selected.id, center: c };
          return;
        }
        // 원은 회전 손잡이·꼭짓점 편집 없음 → 아래 일반 로직(이동/선택)으로 진행
      } else {
      // 손잡이·꼭짓점 히트테스트는 격자 스냅된 p가 아니라 실제 포인터 raw로 —
      //   손잡이가 격자 사이에 있으면 스냅된 좌표가 멀어져 "잘 안 잡히는" 문제 방지
      const handle = rotationHandle(selected, k);
      if (Math.hypot(raw.x - handle.x, raw.y - handle.y) < 18 * k) {
        commitHistory();
        const center = polygonCentroid(selected.points);
        dragRef.current = {
          type: "rotate",
          shapeId: selected.id,
          center,
          startAngle: Math.atan2(raw.y - center.y, raw.x - center.x),
          startPoints: selected.points.map((q) => ({ ...q })),
          startGhosts: selected.ghosts?.map((g) => g.map((q) => ({ ...q }))),
        };
        return;
      }
      // 꼭짓점 삭제 배지(➖) — 각 꼭짓점 바깥쪽의 빨간 버튼을 '탭'하면 바로 삭제(꾹 누르기 없이)
      //   (🔍 대응 찾기 중에는 ㄱㄴㄷ 이름표와 겹치므로 편집 배지를 끔)
      if (selected.points.length > 3 && !corrActive) {
        const cen = polygonCentroid(selected.points);
        for (let i = 0; i < selected.points.length; i++) {
          const v = selected.points[i];
          const ox = v.x - cen.x, oy = v.y - cen.y;
          const ol = Math.hypot(ox, oy) || 1;
          const bx = v.x + (ox / ol) * 22 * k;
          const by = v.y + (oy / ol) * 22 * k;
          if (Math.hypot(raw.x - bx, raw.y - by) < 13 * k) {
            commitHistory();
            const np = selected.points.filter((_, j) => j !== i);
            // 꼭짓점 개수가 바뀌면 정의 도형 특성(마름모/정n각형) 소실
            setShapes((all) => all.map((s) => (s.id === selected.id ? { ...s, points: np, ghosts: undefined, edgeLabels: undefined, defKind: undefined } : s)));
            setFlash("꼭짓점을 지웠어요 ➖");
            dragRef.current = { type: "none" };
            return;
          }
        }
      }
      const vi = selected.points.findIndex((v) => Math.hypot(v.x - raw.x, v.y - raw.y) < 15 * k);
      if (vi !== -1) {
        commitHistory();
        // 정의 도형(마름모·정n각형)은 드래그 시작 시점의 중심 + 원본 포인트를 저장
        // → 매 프레임 원본에서 재구성해 누적 오차/폭주 방지
        const startCenter = selected.defKind ? polygonCentroid(selected.points) : undefined;
        const startPoints = selected.defKind ? selected.points.map((q) => ({ ...q })) : undefined;
        dragRef.current = { type: "vertex", shapeId: selected.id, vertexIndex: vi, startCenter, startPoints };
        // 꾹 누르기(0.6초, 거의 안 움직였을 때) → 꼭짓점 삭제
        if (holdVertexRef.current) window.clearTimeout(holdVertexRef.current.timer);
        const shapeId = selected.id;
        const timer = window.setTimeout(() => {
          const cur = shapes.find((s) => s.id === shapeId);
          if (!cur || cur.points.length <= 3) {
            setFlash("삼각형은 더 줄일 수 없어요 (점 3개 최소)");
            holdVertexRef.current = null;
            return;
          }
          const np = cur.points.filter((_, i) => i !== vi);
          // C3: 꼭짓점 개수가 바뀌면 정의 도형 특성 소실
          setShapes((all) => all.map((s) => (s.id === shapeId ? { ...s, points: np, ghosts: undefined, edgeLabels: undefined, defKind: undefined } : s)));
          setFlash("꼭짓점을 지웠어요! (꾹 누르기)");
          dragRef.current = { type: "none" };
          holdVertexRef.current = null;
        }, 600);
        holdVertexRef.current = { timer, shapeId, vertexIndex: vi, sx, sy };
        return;
      }
      // 변 가운데 '+' 핸들 → 점 추가 후 바로 끌기 · 꾹 누르면 등변화
      if (tool === "select" && selected.points.length < 16 && !corrActive) {
        for (let i = 0; i < selected.points.length; i++) {
          const a = selected.points[i];
          const b = selected.points[(i + 1) % selected.points.length];
          const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          if (Math.hypot(raw.x - m.x, raw.y - m.y) < 13 * k) {
            commitHistory();
            const np = [...selected.points];
            np.splice(i + 1, 0, { ...m });
            // C3: 정의 도형(마름모/정n각형)은 점 추가하면 정의가 깨지므로 defKind 클리어
            setShapes((all) => all.map((s) => (s.id === selected.id ? { ...s, points: np, ghosts: undefined, edgeLabels: undefined, defKind: undefined } : s)));
            dragRef.current = { type: "vertex", shapeId: selected.id, vertexIndex: i + 1, startCenter: undefined, startPoints: undefined };
            // 0.6초간 안 움직이면 → 방금 추가한 점 취소 후 등변화 (변을 꾹 눌러 모든 변 같게)
            if (holdEdgeRef.current) window.clearTimeout(holdEdgeRef.current.timer);
            const shapeId = selected.id;
            const timer = window.setTimeout(() => {
              // C5: 롱프레스 등변화의 히스토리 스택 정정
              //   1) ➕ 클릭 시 이미 commitHistory가 pre-add 상태를 저장했음
              //   2) 여기서 그 pre-add 스냅샷을 팝(해 실제로 "원래 상태 → 등변화" 한 단계로)
              //   3) 그 다음 점 추가를 취소하고 등변화 실행 → equilateralize 안에서 다시 commit
              setPast((p) => (p.length > 0 ? p.slice(0, -1) : p));
              setShapes((all) => all.map((s) => (s.id === shapeId ? { ...s, points: s.points.filter((_, j) => j !== i + 1) } : s)));
              requestAnimationFrame(() => {
                dragRef.current = { type: "none" };
                equilateralizeShapeRef.current(shapeId);
              });
              holdEdgeRef.current = null;
            }, 600);
            holdEdgeRef.current = { timer, shapeId, sx, sy };
            return;
          }
        }
      }
      // 각도(내각 라벨) 부근에서 시작: 각도 켜져 있을 때만 꼭짓점 근처를 꾹 눌러 등각화
      if (showAngles && tool === "select") {
        const vi = selected.points.findIndex((v) => Math.hypot(v.x - raw.x, v.y - raw.y) < 22 * k && Math.hypot(v.x - raw.x, v.y - raw.y) >= 14 * k);
        if (vi !== -1) {
          if (holdAngleRef.current) window.clearTimeout(holdAngleRef.current.timer);
          const shapeId = selected.id;
          const timer = window.setTimeout(() => {
            dragRef.current = { type: "none" };
            equiangularizeShapeRef.current(shapeId);
            holdAngleRef.current = null;
          }, 600);
          holdAngleRef.current = { timer, shapeId, sx, sy };
          return;
        }
      }
      } // end: 원이 아닌 도형의 회전/꼭짓점/점추가/각도 편집
    }
    const hit = topShapeAt(raw);
    if (hit) {
      const multi = e.ctrlKey || e.metaKey || e.shiftKey;
      if (multi) {
        // Ctrl/Shift+클릭 → 선택 토글(추가/제외), 이동 없음
        toggleSelect(hit.id);
        setActiveAux(null);
        setActiveTextId(null);
        dragRef.current = { type: "none" };
        return;
      }
      // 이미 선택된 그룹의 일부를 잡으면 그룹 전체를 함께 이동
      const inGroup = selectedIds.includes(hit.id) && selectedIds.length > 1;
      if (!inGroup) setSelectedId(hit.id);
      setActiveAux(null);
      setActiveTextId(null);
      commitHistory();
      const groupIds = inGroup ? selectedIds : [hit.id];
      const group = groupIds
        .map((id) => shapes.find((s) => s.id === id))
        .filter((s): s is Shape => !!s)
        .map((s) => ({ id: s.id, startPoints: s.points.map((q) => ({ ...q })), startGhosts: s.ghosts?.map((g) => g.map((q) => ({ ...q }))) }));
      dragRef.current = {
        type: "translate",
        shapeId: hit.id,
        startPointer: raw, // 격자 스냅 전 raw 좌표로 저장 → 이동은 연속, 자석 우선
        startPoints: hit.points.map((q) => ({ ...q })),
        startGhosts: hit.ghosts?.map((g) => g.map((q) => ({ ...q }))),
        group,
      };
    } else {
      // 빈 곳 → 화면 이동(팬). 움직이지 않으면 선택 해제.
      dragRef.current = { type: "pan", sx, sy, startCam: { ...camRef.current }, maybeDeselect: true };
    }
  }

  function handlePointerMove(e: React.PointerEvent) {
    if (pointersRef.current.has(e.pointerId)) pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size >= 2) {
      doPinch();
      return;
    }
    const { sx, sy } = localXY(e);
    const raw = toWorld(sx, sy);
    const p = gridSnap(raw);
    setHoverPt(p);
    const dm = dragRef.current;
    // 꾹 누르기 삭제 대기 중 조금이라도 움직이면 취소(=일반 드래그로 이동)
    if (holdVertexRef.current) {
      const h = holdVertexRef.current;
      if (Math.hypot(sx - h.sx, sy - h.sy) > 6) {
        window.clearTimeout(h.timer);
        holdVertexRef.current = null;
      }
    }
    if (holdEdgeRef.current) {
      const h = holdEdgeRef.current;
      if (Math.hypot(sx - h.sx, sy - h.sy) > 6) {
        window.clearTimeout(h.timer);
        holdEdgeRef.current = null;
      }
    }
    if (holdAngleRef.current) {
      const h = holdAngleRef.current;
      if (Math.hypot(sx - h.sx, sy - h.sy) > 6) {
        window.clearTimeout(h.timer);
        holdAngleRef.current = null;
      }
    }
    if (dm.type === "none") return;

    if (dm.type === "pan") {
      const dx = sx - dm.sx;
      const dy = sy - dm.sy;
      if (Math.hypot(dx, dy) > 3) dm.moved = true;
      setCam({ scale: dm.startCam.scale, tx: dm.startCam.tx + dx, ty: dm.startCam.ty + dy });
      return;
    }

    const k = 1 / camRef.current.scale;
    if (dm.type === "cut") {
      dragRef.current = { ...dm, current: vertexSnap(p, undefined, 16 * k) };
      return;
    }
    if (dm.type === "measure") {
      dragRef.current = { ...dm, current: vertexSnap(p, undefined, 16 * k) };
      return;
    }
    if (dm.type === "guide") {
      dragRef.current = { ...dm, current: vertexSnap(p, undefined, 16 * k) };
      return;
    }
    if (dm.type === "auxEnd") {
      const np = vertexSnap(p, undefined, 14 * k);
      const patch = (s: Segment): Segment => (s.id === dm.id ? { ...s, ...(dm.end === "a" ? { a: np } : { b: np }) } : s);
      if (dm.kind === "measure") setMeasurements((m) => m.map(patch));
      else setGuides((g) => g.map(patch));
      return;
    }
    if (dm.type === "auxMove") {
      const dx = p.x - dm.startPointer.x;
      const dy = p.y - dm.startPointer.y;
      const patch = (s: Segment): Segment =>
        s.id === dm.id
          ? { ...s, a: { x: dm.startA.x + dx, y: dm.startA.y + dy }, b: { x: dm.startB.x + dx, y: dm.startB.y + dy } }
          : s;
      if (dm.kind === "measure") setMeasurements((m) => m.map(patch));
      else setGuides((g) => g.map(patch));
      return;
    }
    if (dm.type === "textMove") {
      const dx = raw.x - dm.startPointer.x;
      const dy = raw.y - dm.startPointer.y;
      let nx = dm.startX + dx;
      let ny = dm.startY + dy;
      // Shift로 스냅 잠시 해제, 그 외에는 현재 격자 간격에 맞춰 스냅
      if (!e.shiftKey && snapStep > 0) {
        const step = snapStep * GRID;
        nx = Math.round(nx / step) * step;
        ny = Math.round(ny / step) * step;
      }
      setTexts((t) => t.map((n) => (n.id === dm.id ? { ...n, x: nx, y: ny } : n)));
      return;
    }
    if (dm.type === "textResize") {
      // 시작 상자 크기와 포인터 이동량으로 스케일 계산 (대각선 기준)
      const dx = raw.x - dm.startPointer.x;
      const dy = raw.y - dm.startPointer.y;
      const startD = Math.hypot(dm.startW, dm.startH);
      let newD = Math.hypot(dm.startW + dx, dm.startH + dy);
      // 격자 스냅: 새 대각선 길이를 격자 배수에 가깝게 맞춤
      if (!e.shiftKey && snapStep > 0) {
        const step = snapStep * GRID;
        const stepD = step * Math.SQRT2; // 대각선 상의 격자 단위
        newD = Math.max(stepD, Math.round(newD / stepD) * stepD);
      }
      const f = startD > 0 ? newD / startD : 1;
      const next = Math.max(0.5, Math.min(4, dm.startScale * f));
      setTexts((t) => t.map((n) => (n.id === dm.id ? { ...n, scale: next } : n)));
      return;
    }
    if (dm.type === "circleResize") {
      // 포인터-중심 거리 = 새 반지름. 자연수 모드(또는 격자 켬)면 정수/반정수 cm 스냅
      let rCm = Math.hypot(raw.x - dm.center.x, raw.y - dm.center.y) / GRID;
      if (!e.shiftKey) {
        if (integerMode) rCm = Math.max(1, Math.round(rCm));
        else if (snapStep > 0) rCm = Math.max(snapStep, Math.round(rCm / snapStep) * snapStep);
      }
      rCm = Math.max(0.5, Math.min(50, rCm));
      const newPts = makeCircle(dm.center.x, dm.center.y, rCm * GRID);
      setShapes((all) =>
        all.map((s) => (s.id === dm.shapeId ? { ...s, points: newPts, defKind: { circle: rCm } } : s))
      );
      return;
    }
    if (dm.type === "symAxis") {
      setSymAxisX(gridSnap(raw).x); // 대칭축은 격자에 맞춰 이동
      return;
    }
    if (dm.type === "symLine") {
      dragRef.current = { ...dm, current: raw };
      setHoverPt(raw); // 다시 그리기 트리거
      return;
    }
    if (dm.type === "symCenter") {
      setSymCenter(gridSnap(raw));
      return;
    }
    if (dm.type === "rotate") {
      // 회전 각도는 격자 스냅된 p가 아니라 실제 포인터(raw)로 계산
      const curAbs = Math.atan2(raw.y - dm.center.y, raw.x - dm.center.x);
      const rawAng = curAbs - dm.startAngle;
      // 초록 손잡이 회전은 '돌린 양' 기준 15° 단위로만 —
      //   0·15·30·…·90·180° 처럼 딱딱 끊어지고, 180° 돌리면 정확히 반대,
      //   같은 만큼 되돌리면 처음 위치로 정확히 돌아옴 (이상한 각도로 남지 않음)
      //   🎓 학습모드에서는 90° 단위로만 → 회전해도 격자에서 벗어나지 않음.
      //   Shift를 누르면 자유 회전.
      const STEP = learnMode ? Math.PI / 2 : Math.PI / 12;
      const isSnap = !e.shiftKey;
      const ang = isSnap ? Math.round(rawAng / STEP) * STEP : rawAng;
      // 돌린 양(도) 배지
      let deg = ((ang * 180) / Math.PI) % 360;
      if (deg > 180) deg -= 360;
      if (deg < -180) deg += 360;
      const cam = camRef.current;
      setRotInfo({ deg: Math.round(deg), snapped: isSnap, sx: dm.center.x * cam.scale + cam.tx, sy: dm.center.y * cam.scale + cam.ty });
      // 🎓 학습모드: 90° 회전 후 꼭짓점을 격자에 다시 딱 붙임(반정수 중심 보정).
      //   곡선형(원 조각, 꼭짓점 20개 이상)은 개별 반올림하면 톱니가 되므로 제외.
      const snapRot = (pts: Point[]) => {
        const r = rotatePoints(pts, dm.center, ang);
        return learnMode && !e.shiftKey && pts.length < 20
          ? r.map((q) => ({ x: Math.round(q.x / GRID) * GRID, y: Math.round(q.y / GRID) * GRID }))
          : r;
      };
      setShapes((all) =>
        all.map((s) =>
          s.id === dm.shapeId
            ? { ...s, points: snapRot(dm.startPoints), ghosts: dm.startGhosts?.map((g) => snapRot(g)) }
            : s
        )
      );
      return;
    }
    if (dm.type === "translate") {
      // 이동은 연속(raw) 좌표 기준 — 격자 스냅으로 양자화하지 않음
      const dx0 = raw.x - dm.startPointer.x;
      const dy0 = raw.y - dm.startPointer.y;
      const moved = dm.startPoints.map((q) => ({ x: q.x + dx0, y: q.y + dy0 }));
      // 자석 우선(주 선택 도형 기준): 꼭짓점 자석 → 모서리/중심 정렬
      const mag = magnetTranslate(moved, dm.shapeId, 20 * k);
      const afterMag = moved.map((q) => ({ x: q.x + mag.dx, y: q.y + mag.dy }));
      const al = magnetic ? alignSnap(afterMag, shapes, dm.shapeId, 8 * k) : { dx: 0, dy: 0, vx: [], hy: [] };
      alignGuidesRef.current = { vx: al.vx, hy: al.hy };
      const step = e.shiftKey ? 0 : (snapStep > 0 ? snapStep * GRID : 0);
      const engagedX = mag.dx !== 0 || al.dx !== 0;
      const engagedY = mag.dy !== 0 || al.dy !== 0;
      // 잡은 손잡이(=드래그 시작점에서 가장 가까운 꼭짓점)를 격자 교차점에 딱 붙임
      // → 어디를 잡든 그 꼭짓점이 항상 모눈 교차점 위에 놓임(도형이 rotated/off-grid여도)
      let anchor = dm.startPoints[0];
      let bestD = Infinity;
      for (const q of dm.startPoints) {
        const d = Math.hypot(q.x - dm.startPointer.x, q.y - dm.startPointer.y);
        if (d < bestD) { bestD = d; anchor = q; }
      }
      const tdx = engagedX
        ? mag.dx + al.dx
        : step
        ? Math.round((anchor.x + dx0) / step) * step - (anchor.x + dx0)
        : 0;
      const tdy = engagedY
        ? mag.dy + al.dy
        : step
        ? Math.round((anchor.y + dy0) / step) * step - (anchor.y + dy0)
        : 0;
      const Dx = dx0 + tdx;
      const Dy = dy0 + tdy;
      // 자연수 모드: 모든 꼭짓점을 정수 cm에 개별 반올림 (정의 기반 도형은 예외 — 정의 유지)
      const translated = (q: Point): Point => ({ x: q.x + Dx, y: q.y + Dy });
      const roundIfInt = (q: Point, preserveDef: boolean): Point =>
        integerMode && !e.shiftKey && !preserveDef
          ? { x: Math.round((q.x + Dx) / GRID) * GRID, y: Math.round((q.y + Dy) / GRID) * GRID }
          : translated(q);
      // 선택 그룹 전체를 같은 양만큼 이동
      const grp = dm.group ?? [{ id: dm.shapeId, startPoints: dm.startPoints, startGhosts: dm.startGhosts }];
      const startMap = new Map(grp.map((g) => [g.id, g]));
      setShapes((all) =>
        all.map((s) => {
          const st = startMap.get(s.id);
          if (!st) return s;
          // 개별 꼭짓점 반올림을 하지 않고 강체(rigid)로 이동해야 하는 경우 — 잡은 꼭짓점만 격자에 맞춤:
          //   1) 정의 기반 도형(defKind: 마름모·정n각형·원)
          //   2) 곡선형(원 조각 등, 꼭짓점이 아주 많음) — 호가 톱니로 깨지는 것 방지
          //   3) 이미 격자에서 벗어난 도형(회전 등) — 개별 반올림하면 모양이 찌그러짐
          const onGrid = st.startPoints.every(
            (q) =>
              Math.abs(q.x / GRID - Math.round(q.x / GRID)) < 1e-3 &&
              Math.abs(q.y / GRID - Math.round(q.y / GRID)) < 1e-3
          );
          const preserveDef = !!s.defKind || s.points.length >= 20 || !onGrid;
          return {
            ...s,
            points: st.startPoints.map((q) => roundIfInt(q, preserveDef)),
            ghosts: st.startGhosts?.map((g) => g.map((q) => roundIfInt(q, preserveDef))),
          };
        })
      );
      return;
    }
    setShapes((all) =>
      all.map((s) => {
        if (s.id !== dm.shapeId) return s;
        if (dm.type === "vertex") {
          // 자석 우선: 다른 도형 꼭짓점에 먼저 붙이고,
          // 없으면 정각(15°배수)·정수 변길이 스냅 → 그래도 없으면 격자 스냅.
          // Shift를 누르면 모든 스냅을 끄고 자유롭게 이동.
          const v = vertexSnap(raw, dm.shapeId, 16 * k);
          let snapped: Point;
          if (v.x !== raw.x || v.y !== raw.y) {
            snapped = v;
          } else if (e.shiftKey) {
            snapped = raw;
          } else if (integerMode) {
            // 자연수 모드: 무조건 정수 cm(모눈 교차점)에만
            snapped = { x: Math.round(raw.x / GRID) * GRID, y: Math.round(raw.y / GRID) * GRID };
          } else {
            const n = s.points.length;
            const P = s.points[(dm.vertexIndex - 1 + n) % n];
            const N = s.points[(dm.vertexIndex + 1) % n];
            const nice = snapVertexNice(raw, P, N, 12 * k);
            snapped = nice ?? gridSnap(raw);
          }
          // 정의 도형(defKind)은 스냅샷된 startPoints에서 앵커만 옮겨 매 프레임 재구성
          //   → s.points(이전 프레임 결과)에서 누적되는 오차를 원천 차단
          const basePoints = integerMode && s.defKind && dm.startPoints ? dm.startPoints : s.points;
          let newPoints = basePoints.map((q, i) => (i === dm.vertexIndex ? snapped : q));
          if (integerMode && s.defKind && !e.shiftKey) {
            const rebuilt = reconstructDefShape(s.defKind, newPoints, GRID, dm.vertexIndex, dm.startCenter);
            if (rebuilt) newPoints = rebuilt;
          }
          return {
            ...s,
            points: newPoints,
            ghosts: undefined,
          };
        }
        return s;
      })
    );
  }

  function handlePointerUp(e: React.PointerEvent) {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
    const dm = dragRef.current;
    const k = 1 / camRef.current.scale;
    if (dm.type === "rotate") setRotInfo(null);
    // 꾹 누르기 대기 취소(손을 뗀 경우)
    if (holdVertexRef.current) {
      window.clearTimeout(holdVertexRef.current.timer);
      holdVertexRef.current = null;
    }
    if (holdEdgeRef.current) {
      window.clearTimeout(holdEdgeRef.current.timer);
      holdEdgeRef.current = null;
    }
    if (holdAngleRef.current) {
      window.clearTimeout(holdAngleRef.current.timer);
      holdAngleRef.current = null;
    }
    if (dm.type === "pan") {
      if (dm.maybeDeselect && !dm.moved) {
        setSelectedId(null);
        setActiveTextId(null);
      }
    } else if (dm.type === "symLine") {
      if (sheet) sheetStroke(dm.start, dm.current);
      else symLineDrawn(dm.start, dm.current);
    } else if (dm.type === "textMove") {
      // 거의 안 움직였으면 '탭' (프레젠테이션 글상자처럼):
      //   - 처음 탭 = 선택(손잡이 표시)  - 이미 선택된 글상자를 다시 탭 = 글자 편집
      const { sx, sy } = localXY(e);
      if (Math.hypot(sx - dm.downSX, sy - dm.downSY) < 5 && dm.wasActive) {
        setEditingTextId(dm.id);
        justCreatedTextRef.current = true;
        requestAnimationFrame(() => {
          textAreaRef.current?.focus();
          requestAnimationFrame(() => {
            justCreatedTextRef.current = false;
          });
        });
      }
    } else if (dm.type === "cut") {
      const { sx, sy } = localXY(e);
      const b = vertexSnap(gridSnap(toWorld(sx, sy)), undefined, 16 * k);
      const a = dm.start;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 4 * k) applyCut(a, b);
    } else if (dm.type === "measure" || dm.type === "guide") {
      const { sx, sy } = localXY(e);
      const b = vertexSnap(gridSnap(toWorld(sx, sy)), undefined, 16 * k);
      const a = dm.start;
      if (Math.hypot(a.x - b.x, a.y - b.y) > 8 * k) {
        commitHistory();
        const seg = { id: uid(), a, b };
        if (dm.type === "measure") setMeasurements((m) => [...m, seg]);
        else setGuides((g) => [...g, seg]);
        setActiveAux({ kind: dm.type, id: seg.id });
      }
    } else if (dm.type === "auxEnd" || dm.type === "auxMove") {
      // 편집 후 길이가 거의 0이면 자동 제거
      const list = dm.kind === "measure" ? measurements : guides;
      const seg = list.find((s) => s.id === dm.id);
      if (seg && Math.hypot(seg.a.x - seg.b.x, seg.a.y - seg.b.y) < 6 * k) {
        if (dm.kind === "measure") setMeasurements((m) => m.filter((s) => s.id !== dm.id));
        else setGuides((g) => g.filter((s) => s.id !== dm.id));
        setActiveAux(null);
      }
    } else if (dm.type === "vertex" && learnMode) {
      // 🎓 학습모드: 꼭짓점을 놓는 순간, 근처에 '인접 두 변이 모두 정수 cm'가 되는
      //   격자점이 있으면 그리로 딱 맞춤 (예: 16·약16.1·약16.1 → 16·17·17)
      const s = shapesLiveRef.current.find((sh) => sh.id === dm.shapeId);
      if (s && !s.defKind && s.points.length >= 3 && s.points.length < 20) {
        const snapped = learnSnapVertex(s.points, dm.vertexIndex);
        if (snapped) {
          setShapes((all) => all.map((sh) => (sh.id === dm.shapeId ? { ...sh, points: snapped } : sh)));
          const n = s.points.length;
          const v = snapped[dm.vertexIndex];
          const l1 = Math.round(Math.hypot(v.x - snapped[(dm.vertexIndex - 1 + n) % n].x, v.y - snapped[(dm.vertexIndex - 1 + n) % n].y) / GRID);
          const l2 = Math.round(Math.hypot(v.x - snapped[(dm.vertexIndex + 1) % n].x, v.y - snapped[(dm.vertexIndex + 1) % n].y) / GRID);
          setFlash(`🎓 딱 맞췄어요! 변 ${l1}cm·${l2}cm`);
        }
      }
    }
    dragRef.current = { type: "none" };
    alignGuidesRef.current = { vx: [], hy: [] };
  }

  function finishDraft() {
    if (draft.length < 3) return;
    commitHistory();
    const color = nextColor();
    const tol = GRID * 0.4;
    // 🪞 선대칭 그리기: 시작·끝 점이 축 위에 있으면 거울상을 이어붙여 '하나의 선대칭도형' 완성.
    //   아니면 원본 + 거울상 = 서로 합동인 두 도형을 만듦.
    if (symMode === "line" && symAxisX != null) {
      const ax = symAxisX;
      const mirror = (q: Point) => ({ x: 2 * ax - q.x, y: q.y });
      const onAxis = (q: Point) => Math.abs(q.x - ax) < tol;
      if (onAxis(draft[0]) && onAxis(draft[draft.length - 1])) {
        const closedPts = [
          { ...draft[0], x: ax },
          ...draft.slice(1, -1),
          { ...draft[draft.length - 1], x: ax },
          ...draft.slice(1, -1).reverse().map(mirror),
        ];
        const s: Shape = { id: uid(), points: closedPts, color };
        setShapes((all) => [...all, s]);
        setSelectedId(s.id);
        setFlash("🪞 선대칭도형 완성! 축을 따라 접으면 완전히 겹쳐요");
      } else {
        const a: Shape = { id: uid(), points: draft, color };
        const b: Shape = { id: uid(), points: draft.map(mirror).reverse(), color };
        setShapes((all) => [...all, a, b]);
        setSelectedId(b.id);
        setFlash("🪞 거울상 완성! 두 도형은 서로 합동이에요 (시작·끝 점을 축 위에 두면 한 도형이 돼요)");
      }
      setDraft([]);
      setTool("select");
      return;
    }
    // 🔃 점대칭 그리기: 끝 점이 '시작 점의 180° 회전상'이면 하나의 점대칭도형 완성.
    //   아니면 원본 + 180° 회전상 = 서로 합동인 두 도형.
    if (symMode === "point" && symCenter) {
      const cc = symCenter;
      const rot = (q: Point) => ({ x: 2 * cc.x - q.x, y: 2 * cc.y - q.y });
      if (Math.hypot(draft[draft.length - 1].x - rot(draft[0]).x, draft[draft.length - 1].y - rot(draft[0]).y) < tol) {
        const closedPts = [...draft.slice(0, -1), rot(draft[0]), ...draft.slice(1, -1).map(rot)];
        const s: Shape = { id: uid(), points: closedPts, color };
        setShapes((all) => [...all, s]);
        setSelectedId(s.id);
        setFlash("🔃 점대칭도형 완성! 중심을 기준으로 180° 돌리면 자기 자신과 겹쳐요");
      } else {
        const a: Shape = { id: uid(), points: draft, color };
        const b: Shape = { id: uid(), points: draft.map(rot), color };
        setShapes((all) => [...all, a, b]);
        setSelectedId(b.id);
        setFlash("🔃 180° 회전상 완성! 두 도형은 서로 합동이에요 (끝 점을 시작 점의 반대편에 두면 한 도형이 돼요)");
      }
      setDraft([]);
      setTool("select");
      return;
    }
    const s: Shape = { id: uid(), points: draft, color };
    setShapes((all) => [...all, s]);
    setSelectedId(s.id);
    setDraft([]);
    setTool("select");
  }

  function applyCut(a: Point, b: Point) {
    const out: Shape[] = [];
    let didCut = false;
    for (const s of shapes) {
      const parts = splitPolygonByLine(s.points, a, b);
      if (parts) {
        didCut = true;
        parts.forEach((pts, i) => {
          out.push({ id: uid(), points: pts, color: i === 0 ? s.color : nextColor() });
        });
      } else {
        out.push(s);
      }
    }
    if (didCut) {
      commitHistory();
      setShapes(out);
      setSelectedId(null);
    }
  }

  // ----- 휠 줌 (비-passive 네이티브 리스너) -----
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const rect = c.getBoundingClientRect();
      const factor = Math.exp(-e.deltaY * 0.0015);
      zoomAt(e.clientX - rect.left, e.clientY - rect.top, factor);
    };
    c.addEventListener("wheel", onWheel, { passive: false });
    return () => c.removeEventListener("wheel", onWheel);
  }, [zoomAt]);

  // ----- 키보드 -----
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      const meta = e.ctrlKey || e.metaKey;
      if (e.code === "Space") {
        spaceRef.current = true;
        return;
      }
      // 🎬 대칭 실험실 중엔 도형 단축키를 막고 Esc로 닫기
      if (symDemoRef.current) {
        if (e.key === "Escape") closeSymDemo();
        return;
      }
      if (sheetRef.current) {
        if (e.key === "Escape" && sheetRef.current.focus != null) sheetFocus(null);
        return;
      }
      // 도구 단축키 (A/S/D/F/Q/W/E) — 수정키 없이
      if (!meta && !e.altKey) {
        const lk = e.key.toLowerCase();
        const tk = TOOL_META.find((t) => t.key.toLowerCase() === lk);
        if (tk) {
          activateTool(tk.id);
          return;
        }
        // 칸세기 모드 토글 (G)
        if (lk === ACTION_KEYS.gridCount) {
          setGridCountMode((v) => !v);
          return;
        }
        // 회전/뒤집기 (Z/X/C/V) — 선택 도형에 적용
        if (selectedId && (lk === ACTION_KEYS.rotL || lk === ACTION_KEYS.rotR || lk === ACTION_KEYS.flipH || lk === ACTION_KEYS.flipV)) {
          if (lk === ACTION_KEYS.rotL) transformSelected((pts, c) => rotatePoints(pts, c, -Math.PI / 2));
          else if (lk === ACTION_KEYS.rotR) transformSelected((pts, c) => rotatePoints(pts, c, Math.PI / 2));
          else if (lk === ACTION_KEYS.flipH) transformSelected((pts, c) => flipPoints(pts, c, "horizontal"));
          else transformSelected((pts, c) => flipPoints(pts, c, "vertical"));
          return;
        }
      }
      if (meta && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        undo();
        return;
      }
      if (meta && (e.key.toLowerCase() === "y" || (e.key.toLowerCase() === "z" && e.shiftKey))) {
        e.preventDefault();
        redo();
        return;
      }
      if (meta && e.key.toLowerCase() === "c") {
        if (selectedId) {
          e.preventDefault();
          copySelected();
        }
        return;
      }
      if (meta && e.key.toLowerCase() === "v") {
        if (clipboardRef.current) {
          e.preventDefault();
          pasteClipboard();
        }
        return;
      }
      if (meta && e.key.toLowerCase() === "d") {
        e.preventDefault();
        duplicateSelected();
        return;
      }
      if (e.key === "+" || e.key === "=") zoomCenter(1.2);
      else if (e.key === "-" || e.key === "_") zoomCenter(1 / 1.2);
      else if (e.key === "Escape") {
        setDraft([]);
        setMergeFirstId(null);
        setDrawer(null);
        dragRef.current = { type: "none" };
      } else if (e.key === "Enter" && tool === "draw" && draft.length >= 3) {
        finishDraft();
      } else if (e.key.startsWith("Arrow") && selectedIds.length) {
        e.preventDefault();
        const base = (snapStep > 0 ? snapStep : 0.5) * GRID;
        const step = e.shiftKey ? GRID : base;
        const dx = e.key === "ArrowLeft" ? -step : e.key === "ArrowRight" ? step : 0;
        const dy = e.key === "ArrowUp" ? -step : e.key === "ArrowDown" ? step : 0;
        if (dx || dy) {
          commitHistory();
          const ids = new Set(selectedIds);
          setShapes((all) =>
            all.map((s) =>
              ids.has(s.id)
                ? { ...s, points: translatePoints(s.points, dx, dy), ghosts: s.ghosts?.map((g) => translatePoints(g, dx, dy)) }
                : s
            )
          );
        }
      } else if (e.key === "Delete" || e.key === "Backspace") {
        if (selectedIds.length) {
          commitHistory();
          const ids = new Set(selectedIds);
          setShapes((all) => all.filter((s) => !ids.has(s.id)));
          setSelectedIds([]);
        } else if (activeTextId) {
          commitHistory();
          deleteText(activeTextId);
        } else if (activeAux) {
          commitHistory();
          if (activeAux.kind === "measure") setMeasurements((m) => m.filter((s) => s.id !== activeAux.id));
          else setGuides((g) => g.filter((s) => s.id !== activeAux.id));
          setActiveAux(null);
        }
      }
    }
    function onKeyUp(e: KeyboardEvent) {
      if (e.code === "Space") spaceRef.current = false;
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("keyup", onKeyUp);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool, draft.length, selectedIds, shapes, activeAux, activeTextId, snapStep, undo, redo, commitHistory, zoomCenter, setTool, transformSelected]);

  function transformSelected(fn: (pts: Point[], center: Point) => Point[]) {
    if (!selectedIds.length) return;
    commitHistory();
    const sel = shapes.filter((s) => selectedIds.includes(s.id));
    // 여러 개면 전체를 감싼 상자의 중심을 공통 회전/뒤집기 축으로
    let center: Point;
    if (sel.length <= 1) {
      center = sel[0] ? polygonCentroid(sel[0].points) : { x: 0, y: 0 };
    } else {
      const pts = sel.flatMap((s) => s.points);
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      center = { x: (Math.min(...xs) + Math.max(...xs)) / 2, y: (Math.min(...ys) + Math.max(...ys)) / 2 };
    }
    setShapes((all) =>
      all.map((s) => (selectedIds.includes(s.id) ? { ...s, points: fn(s.points, center), ghosts: s.ghosts?.map((g) => fn(g, center)) } : s))
    );
  }

  function duplicateSelected() {
    const sel = shapes.filter((s) => selectedIds.includes(s.id));
    if (!sel.length) return;
    commitHistory();
    const copies: Shape[] = sel.map((s) => ({
      id: uid(),
      color: sel.length === 1 ? nextColor() : s.color,
      points: translatePoints(s.points, GRID, GRID),
      ghosts: s.ghosts?.map((g) => translatePoints(g, GRID, GRID)),
      edgeLabels: s.edgeLabels ? [...s.edgeLabels] : undefined,
      defKind:
        typeof s.defKind === "object" && s.defKind !== null && "regular" in s.defKind
          ? { regular: s.defKind.regular }
          : s.defKind, // C2: 정의 도형 특성 유지
    }));
    setShapes((all) => [...all, ...copies]);
    setSelectedIds(copies.map((c) => c.id));
  }

  function deleteSelected() {
    if (!selectedIds.length) return;
    commitHistory();
    const ids = new Set(selectedIds);
    setShapes((all) => all.filter((s) => !ids.has(s.id)));
    setSelectedIds([]);
  }

  // 선택한 도형을 '정다각형'으로 반듯하게 맞추기 — 변 길이·내각을 딱 떨어지게
  // 특정 도형을 등변(모든 변 같음)으로 변환
  function equilateralizeShape(sid: string) {
    const s = shapesLiveRef.current.find((sh) => sh.id === sid);
    if (!s) return;
    // 원은 이미 '완벽한 등변' — 48각형으로 바뀌지 않도록 차단
    if (typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind) return;
    const n = s.points.length;
    if (n < 3) return;
    if (n === 4) {
      // 마름모: 대각선을 자연수(짝수) cm로 스냅 → 넓이 = 대각선×대각선÷2 관계가 깔끔하게 유지
      const rebuilt = reconstructDefShape("rhombus", s.points, GRID);
      if (rebuilt) {
        commitHistory();
        setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: rebuilt, defKind: "rhombus", ghosts: undefined, edgeLabels: undefined } : sh)));
        const dd1 = Math.round(Math.hypot(rebuilt[2].x - rebuilt[0].x, rebuilt[2].y - rebuilt[0].y) / GRID);
        const dd2 = Math.round(Math.hypot(rebuilt[3].x - rebuilt[1].x, rebuilt[3].y - rebuilt[1].y) / GRID);
        setFlash(`🔷 마름모! 대각선 ${dd1}×${dd2}cm → 넓이 ${(dd1 * dd2) / 2}cm² (둘러싼 직사각형의 절반)`);
      }
      return;
    }
    // 정n각형(=등변+등각)
    const c = polygonCentroid(s.points);
    const avgR = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / n;
    const curSide = 2 * avgR * Math.sin(Math.PI / n);
    const sideUnits = Math.max(1, Math.round(curSide / GRID));
    const R = (sideUnits * GRID) / (2 * Math.sin(Math.PI / n));
    const a0 = Math.atan2(s.points[0].y - c.y, s.points[0].x - c.x);
    const pts: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * 2 * Math.PI) / n;
      pts.push({ x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
    }
    commitHistory();
    // 알파(딱맞춤) 모드: 넓이가 소수로 떨어지면 모양을 살짝 조정해 딱 떨어지게
    let alphaSnap = alphaMode ? niceAreaSnap(pts) : null;
    // 🎓 학습모드: 삼각형은 가능하면 세 변까지 모두 정수 cm로 (예: 5·5·6)
    if (alphaSnap && learnMode) {
      const refined = learnRefineTriangle(alphaSnap);
      if (refined) alphaSnap = refined;
    }
    if (alphaSnap) {
      setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: alphaSnap, defKind: undefined, ghosts: undefined, edgeLabels: undefined } : sh)));
      setFlash(`🎯 격자에 딱 맞추고 넓이를 ${fmtArea(polygonArea(alphaSnap) / (GRID * GRID))}로 만들었어요!`);
    } else {
      setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: pts, defKind: { regular: n }, ghosts: undefined, edgeLabels: undefined } : sh)));
      setFlash(`🔷 등변으로 만들었어요! 모든 변이 ${sideUnits}cm`);
    }
  }
  equilateralizeShapeRef.current = equilateralizeShape;
  function equilateralizeSelected() {
    if (selectedIds.length === 1) equilateralizeShape(selectedIds[0]);
  }
  // 🎯 알파(딱맞춤): 선택 도형의 넓이를 딱 떨어지는 값으로 자동 조정
  function snapNiceAreaShape(sid: string, silent = false): boolean {
    const s = shapesLiveRef.current.find((sh) => sh.id === sid);
    if (!s) return false;
    // 원은 넓이가 반지름×반지름×π 라서 정수가 될 수 없음 → 제외
    if (typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind) {
      if (!silent) setFlash("원의 넓이는 반지름×반지름×π 라서 딱 떨어지지 않아요");
      return false;
    }
    const snapped = niceAreaSnap(s.points);
    if (!snapped) {
      if (!silent) setFlash("이미 넓이가 딱 떨어져요 👍");
      return false;
    }
    if (!silent) commitHistory();
    setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: snapped, defKind: undefined, ghosts: undefined, edgeLabels: undefined } : sh)));
    if (!silent) {
      const a = polygonArea(snapped) / (GRID * GRID);
      setFlash(`🎯 꼭짓점을 격자에 딱 맞추고 넓이를 ${fmtArea(a)}로 만들었어요!`);
    }
    return true;
  }
  function snapNiceAreaSelected() {
    if (selectedIds.length === 1) snapNiceAreaShape(selectedIds[0]);
  }
  // 특정 도형을 등각(모든 각 같음)으로 변환
  function equiangularizeShape(sid: string) {
    const s = shapesLiveRef.current.find((sh) => sh.id === sid);
    if (!s) return;
    // 원은 각 개념이 없음 — 정48각형으로 바뀌지 않도록 차단
    if (typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind) return;
    const n = s.points.length;
    if (n < 3) return;
    const c = polygonCentroid(s.points);
    if (n === 4) {
      // C1: 직사각형(모든 각 90°). bbox가 아니라 실제 인접 두 변 길이를 사용해
      //   회전된 사각형에서도 원래 가로/세로가 정확히 나옴.
      const p0 = s.points[0], p1 = s.points[1], p2 = s.points[2], p3 = s.points[3];
      // 대각선 방향이 아닌 두 이웃 쌍(0-1, 1-2)의 평균 → (0-1 & 2-3), (1-2 & 3-0)
      const side01 = Math.hypot(p1.x - p0.x, p1.y - p0.y);
      const side23 = Math.hypot(p3.x - p2.x, p3.y - p2.y);
      const side12 = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const side30 = Math.hypot(p0.x - p3.x, p0.y - p3.y);
      const w = ((side01 + side23) / 2) / GRID;
      const h = ((side12 + side30) / 2) / GRID;
      const wi = Math.max(1, Math.round(w)) * GRID;
      const hi = Math.max(1, Math.round(h)) * GRID;
      // 방향: 변 0-1의 각도를 그대로 사용해 원본 회전을 유지
      const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      const cosA = Math.cos(ang), sinA = Math.sin(ang);
      // 로컬 축(u = 변 0-1 방향, v = 그에 수직)
      const ux = cosA, uy = sinA;
      const vx = -sinA, vy = cosA;
      const pts = [
        { x: c.x - (wi / 2) * ux - (hi / 2) * vx, y: c.y - (wi / 2) * uy - (hi / 2) * vy },
        { x: c.x + (wi / 2) * ux - (hi / 2) * vx, y: c.y + (wi / 2) * uy - (hi / 2) * vy },
        { x: c.x + (wi / 2) * ux + (hi / 2) * vx, y: c.y + (wi / 2) * uy + (hi / 2) * vy },
        { x: c.x - (wi / 2) * ux + (hi / 2) * vx, y: c.y - (wi / 2) * uy + (hi / 2) * vy },
      ];
      commitHistory();
      setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: pts, defKind: undefined, ghosts: undefined, edgeLabels: undefined } : sh)));
      setFlash(`📐 등각으로 만들었어요! 모든 각이 90° (직사각형 ${Math.round(w)}×${Math.round(h)}cm)`);
      return;
    }
    // n≠4: 정n각형(등변+등각). 크기(반지름)는 유지 후 한 변을 자연수 cm로.
    const avgR = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / n;
    const curSide = 2 * avgR * Math.sin(Math.PI / n);
    const sideUnits = Math.max(1, Math.round(curSide / GRID));
    const R = (sideUnits * GRID) / (2 * Math.sin(Math.PI / n));
    const a0 = Math.atan2(s.points[0].y - c.y, s.points[0].x - c.x);
    const pts: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * 2 * Math.PI) / n;
      pts.push({ x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
    }
    commitHistory();
    let alphaSnap = alphaMode ? niceAreaSnap(pts) : null;
    if (alphaSnap && learnMode) {
      const refined = learnRefineTriangle(alphaSnap);
      if (refined) alphaSnap = refined;
    }
    if (alphaSnap) {
      setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: alphaSnap, defKind: undefined, ghosts: undefined, edgeLabels: undefined } : sh)));
      setFlash(`🎯 격자에 딱 맞추고 넓이를 ${fmtArea(polygonArea(alphaSnap) / (GRID * GRID))}로 만들었어요!`);
    } else {
      setShapes((all) => all.map((sh) => (sh.id === sid ? { ...sh, points: pts, defKind: { regular: n }, ghosts: undefined, edgeLabels: undefined } : sh)));
      const interior = Math.round(((n - 2) * 180) / n);
      setFlash(`📐 등각으로 만들었어요! 모든 각이 ${interior}° (정${n}각형)`);
    }
  }
  equiangularizeShapeRef.current = equiangularizeShape;
  function equiangularizeSelected() {
    if (selectedIds.length === 1) equiangularizeShape(selectedIds[0]);
  }
  function regularizeSelected() {
    const sel = shapes.filter((s) => selectedIds.includes(s.id));
    if (sel.length !== 1) return;
    const s = sel[0];
    const n = s.points.length;
    if (n < 3) return;
    const c = polygonCentroid(s.points);
    const avgR = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / n;
    const curSide = 2 * avgR * Math.sin(Math.PI / n);
    const sideUnits = Math.max(1, Math.round(curSide / GRID));
    const R = (sideUnits * GRID) / (2 * Math.sin(Math.PI / n));
    const a0 = Math.atan2(s.points[0].y - c.y, s.points[0].x - c.x); // 회전 유지
    const pts: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = a0 + (i * 2 * Math.PI) / n;
      pts.push({ x: c.x + R * Math.cos(a), y: c.y + R * Math.sin(a) });
    }
    commitHistory();
    setShapes((all) => all.map((sh) => (sh.id === s.id ? { ...sh, points: pts, ghosts: undefined, edgeLabels: undefined } : sh)));
    const interior = Math.round(((n - 2) * 180) / n);
    setFlash(`정다각형으로 반듯하게 맞췄어요! 한 변 ${sideUnits}cm · 내각 ${interior}°`);
  }

  // 단일 선택 도형이 '정다각형에 가까운지'(변 길이가 거의 같은지) — 맞추기 버튼 노출 조건
  const regularizable = (() => {
    if (selectedIds.length !== 1) return false;
    const s = shapes.find((x) => x.id === selectedIds[0]);
    if (!s || s.points.length < 3) return false;
    const lens = s.points.map((p, i) => {
      const q = s.points[(i + 1) % s.points.length];
      return Math.hypot(p.x - q.x, p.y - q.y);
    });
    const mn = Math.min(...lens);
    const mx = Math.max(...lens);
    return mn > 0 && mx / mn < 1.7;
  })();

  // 선택한 여러 도형을 한 번에 합치기 (맞붙은 변을 찾아 반복 병합)
  function mergeSelected(): boolean {
    const sel = shapes.filter((s) => selectedIds.includes(s.id));
    if (sel.length < 2) return false;
    // 작업용 목록: 병합 가능한 쌍을 찾을 때까지 반복
    let work: Shape[] = sel.map((s) => ({ ...s, ghosts: s.ghosts ?? [s.points] }));
    let progress = true;
    while (work.length > 1 && progress) {
      progress = false;
      outer: for (let i = 0; i < work.length; i++) {
        for (let j = i + 1; j < work.length; j++) {
          const merged = mergePolygons(work[i].points, work[j].points) || mergePolygons(work[j].points, work[i].points);
          if (merged) {
            const A = work[i];
            const B = work[j];
            const combined: Shape = {
              id: A.id,
              color: A.color,
              points: merged,
              ghosts: [...(A.ghosts ?? [A.points]), ...(B.ghosts ?? [B.points])],
              edgeLabels: inferEdgeLabels(merged, [A, B]),
            };
            work = work.filter((_, idx) => idx !== i && idx !== j);
            work.push(combined);
            progress = true;
            break outer;
          }
        }
      }
    }
    if (work.length === sel.length) {
      // 하나도 못 합침
      setFlash("합치려면 도형들이 한 변씩 정확히 맞붙어 있어야 해요. 🧲 자석을 켜고 붙여 보세요!");
      return false;
    }
    commitHistory();
    const removed = new Set(sel.map((s) => s.id));
    setShapes((all) => [...all.filter((s) => !removed.has(s.id)), ...work]);
    setSelectedIds(work.map((s) => s.id));
    if (work.length === 1) setFlash("선택한 도형들을 하나로 합쳤어요! 합쳐진 자국이 점선으로 보여요.");
    else setFlash(`맞붙은 것끼리 합쳐 ${work.length}개가 됐어요. 나머지는 변을 정확히 붙여 다시 합쳐 보세요.`);
    return true;
  }

  // 도구 선택: '합치기'는 여러 개가 선택돼 있으면 바로 합침(버튼·단축키 공통)
  function activateTool(id: Tool) {
    if (id === "merge" && selectedIds.length >= 2) {
      mergeSelected();
      return;
    }
    setTool(id);
  }

  // 더블클릭 → 글상자 편집
  function handleDoubleClick(e: React.MouseEvent) {
    if (symDemo || sheet) return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const w = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const ht = textAt(w);
    if (ht) {
      setActiveTextId(ht);
      setEditingTextId(ht);
    }
  }

  // 꼭짓점 우클릭 → 점 삭제 (3개보다 많을 때)
  function handleContextMenu(e: React.MouseEvent) {
    const sel = selectedLiveRef.current;
    if (!sel || tool !== "select") return;
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const w = toWorld(e.clientX - rect.left, e.clientY - rect.top);
    const k = 1 / camRef.current.scale;
    const vi = sel.points.findIndex((v) => Math.hypot(v.x - w.x, v.y - w.y) < 14 * k);
    if (vi !== -1) {
      e.preventDefault();
      if (sel.points.length <= 3) {
        setFlash("삼각형은 더 줄일 수 없어요 (점 3개 최소)");
        return;
      }
      commitHistory();
      const np = sel.points.filter((_, i) => i !== vi);
      // C3: 꼭짓점 개수가 바뀌면 정의 도형 특성 소실
      setShapes((all) => all.map((s) => (s.id === sel.id ? { ...s, points: np, ghosts: undefined, edgeLabels: undefined, defKind: undefined } : s)));
    }
  }

  // ----- 복사/붙여넣기 (Ctrl+C / Ctrl+V) — 여러 개 지원 -----
  function copySelected() {
    const sel = shapes.filter((s) => selectedIds.includes(s.id));
    if (!sel.length) return;
    clipboardRef.current = sel.map((s) => ({
      points: s.points.map((p) => ({ ...p })),
      color: s.color,
      ghosts: s.ghosts?.map((g) => g.map((p) => ({ ...p }))),
      edgeLabels: s.edgeLabels ? [...s.edgeLabels] : undefined,
      defKind:
        typeof s.defKind === "object" && s.defKind !== null && "regular" in s.defKind
          ? { regular: s.defKind.regular }
          : s.defKind,
    }));
    setFlash(`도형 ${sel.length}개를 복사했어요 (Ctrl+V로 붙여넣기) 📋`);
  }
  function pasteClipboard() {
    const c = clipboardRef.current;
    if (!c || !c.length) return;
    commitHistory();
    const pastes: Shape[] = c.map((it) => ({
      id: uid(),
      color: it.color,
      points: translatePoints(it.points, GRID, GRID),
      ghosts: it.ghosts?.map((g) => translatePoints(g, GRID, GRID)),
      edgeLabels: it.edgeLabels ? [...it.edgeLabels] : undefined,
      defKind: it.defKind, // C2: 정의 도형 특성 유지(마름모/정n각형)
    }));
    setShapes((all) => [...all, ...pastes]);
    setSelectedIds(pastes.map((p) => p.id));
    setTool("select");
  }

  // 합쳐진 도형: 조각 보기 토글 (각 원본 조각을 색으로 구분해 넓이와 함께 표시)
  function toggleInspect() {
    if (!selected) return;
    setInspectId((cur) => (cur === selected.id ? null : selected.id));
  }

  // 합쳐진 도형을 원본 조각들로 분리 (개별로 다시 다룰 수 있게)
  function splitSelected() {
    if (!selected || !selected.ghosts || selected.ghosts.length < 2) return;
    commitHistory();
    const pieces: Shape[] = selected.ghosts.map((g, i) => ({
      id: uid(),
      color: COLORS[i % COLORS.length],
      points: g.map((p) => ({ ...p })),
    }));
    setShapes((all) => [...all.filter((s) => s.id !== selected.id), ...pieces]);
    setInspectId(null);
    setSelectedId(pieces[0]?.id ?? null);
    setFlash(`조각 ${pieces.length}개로 분리했어요. 이제 하나씩 옮길 수 있어요!`);
  }

  // 선택이 바뀌면 조각 보기 해제
  useEffect(() => {
    if (inspectId && inspectId !== selectedId) setInspectId(null);
  }, [selectedId, inspectId]);

  function setSelectedColor(color: string) {
    if (!selectedIds.length) return;
    commitHistory();
    const ids = new Set(selectedIds);
    setShapes((all) => all.map((s) => (ids.has(s.id) ? { ...s, color } : s)));
  }

  function addPreset(pr: Preset) {
    commitHistory();
    const { x: cx, y: cy } = viewCenterWorld();
    let pts = placeAtCenter(pr.build(), cx, cy);
    let defKind = pr.defKind;
    // 🎓 학습모드: 만들어지는 도형은 항상 격자 위 + 딱 떨어지는 값
    if (learnMode) {
      if (typeof defKind === "object" && defKind !== null && "circle" in defKind) {
        // 원: 중심을 격자 교차점에 (반지름은 이미 정수 cm)
        const c = polygonCentroid(pts);
        const dx = Math.round(c.x / GRID) * GRID - c.x;
        const dy = Math.round(c.y / GRID) * GRID - c.y;
        pts = pts.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      } else {
        const snapped = niceAreaSnap(pts);
        if (snapped) {
          pts = snapped;
          // 정n각형은 격자 보정 후 더 이상 '정다각형'이 아님 → 정의 해제
          if (typeof defKind === "object" && defKind !== null && "regular" in defKind) defKind = undefined;
        }
        // 삼각형은 가능하면 세 변 모두 정수 cm(피타고라스 수)로 마무리
        if (pts.length === 3) {
          const refined = learnRefineTriangle(pts);
          if (refined) pts = refined;
        }
      }
    }
    const s: Shape = { id: uid(), color: nextColor(), points: pts, defKind };
    setShapes((all) => [...all, s]);
    setSelectedId(s.id);
    setTool("select");
    // 좁은 화면(스마트폰)에서는 드로어가 화면 대부분을 가리므로 도형을 추가하면 자동으로 닫음
    if (typeof window !== "undefined" && window.innerWidth < 640) setDrawer(null);
  }

  function loadScenario(sc: Scenario) {
    commitHistory();
    const { x: cx, y: cy } = viewCenterWorld();
    let built = sc.build(cx, cy);
    // 세로 화면: 나란한 예시 도형을 세로로 쌓아 크게 (겹쳐 놓은 도형은 묶음 유지)
    if (sizeRef.current.h > sizeRef.current.w) built = stackClustersForPortrait(built);
    setShapes(built);
    setSelectedId(null);
    setMergeFirstId(null);
    setDraft([]);
    setTool("select");
    setScenarioHint(sc.hint);
    setDrawer(null);
    requestAnimationFrame(() => fitView(built));
  }

  // ----- 탐구 레슨 -----
  // 세로(포트레이트) 화면: 가로로 나란히 배치된 도형들을 세로로 쌓아 더 크게 보이게.
  // 일부러 겹쳐 놓은 도형(예: 직사각형 안 마름모)은 '겹침 클러스터'로 묶어 함께 이동.
  function stackClustersForPortrait(shapesIn: Shape[]): Shape[] {
    const n = shapesIn.length;
    if (n < 2) return shapesIn;
    const boxes = shapesIn.map((s) => {
      const xs = s.points.map((p) => p.x);
      const ys = s.points.map((p) => p.y);
      return { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    });
    // 겹침(여유 0.5칸) 기준 연결 요소 찾기
    const parent = Array.from({ length: n }, (_, i) => i);
    const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
    const m = GRID * 0.5;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.minX < b.maxX + m && b.minX < a.maxX + m && a.minY < b.maxY + m && b.minY < a.maxY + m) parent[find(i)] = find(j);
      }
    const groups = new Map<number, number[]>();
    for (let i = 0; i < n; i++) {
      const r = find(i);
      if (!groups.has(r)) groups.set(r, []);
      groups.get(r)!.push(i);
    }
    if (groups.size < 2) return shapesIn; // 전부 한 덩어리면 그대로
    // 전체가 이미 세로형이면 그대로
    const totW = Math.max(...boxes.map((b) => b.maxX)) - Math.min(...boxes.map((b) => b.minX));
    const totH = Math.max(...boxes.map((b) => b.maxY)) - Math.min(...boxes.map((b) => b.minY));
    if (totH >= totW) return shapesIn;
    // 클러스터를 (위→아래, 왼→오른쪽) 순으로 세로 쌓기 — 이동량은 칸 단위로 반올림해 격자 유지
    const clusters = [...groups.values()].map((idxs) => {
      const bb = {
        minX: Math.min(...idxs.map((i) => boxes[i].minX)),
        maxX: Math.max(...idxs.map((i) => boxes[i].maxX)),
        minY: Math.min(...idxs.map((i) => boxes[i].minY)),
        maxY: Math.max(...idxs.map((i) => boxes[i].maxY)),
      };
      return { idxs, bb };
    });
    clusters.sort((a, b) => a.bb.minY - b.bb.minY || a.bb.minX - b.bb.minX);
    const cx = (Math.min(...boxes.map((b) => b.minX)) + Math.max(...boxes.map((b) => b.maxX))) / 2;
    let y = Math.min(...boxes.map((b) => b.minY));
    const out = shapesIn.map((s) => ({ ...s, points: s.points.map((p) => ({ ...p })) }));
    for (const cl of clusters) {
      const dx = Math.round((cx - (cl.bb.minX + cl.bb.maxX) / 2) / GRID) * GRID;
      const dy = Math.round((y - cl.bb.minY) / GRID) * GRID;
      for (const i of cl.idxs) out[i] = { ...out[i], points: translatePoints(out[i].points, dx, dy) };
      y += cl.bb.maxY - cl.bb.minY + GRID * 1.5;
    }
    return out;
  }

  // 레슨 화면 맞춤 여백 — 대칭 레슨은 위(레슨 패널)·오른쪽(🔍 대응 패널) 공간을 비워 도형이 가려지지 않게
  function lessonFitOpts(L: Lesson) {
    const wide = sizeRef.current.w > 900;
    return L.group === "sym"
      ? { topInset: headerH + 200, bottomInset: 90, rightInset: wide && L.corrMode ? 340 : 0 }
      : { topInset: headerH + 8, bottomInset: 90 };
  }

  function startLesson(L: Lesson) {
    commitHistory();
    setSymGame(null);
    setSheet(null);
    const { x: cx, y: cy } = viewCenterWorld();
    const built = L.build(cx, cy);
    let working = built.working;
    let reference = built.reference;
    // 세로 화면에서는 나란한 배치를 세로로 쌓아 도형이 크게 보이도록
    if (sizeRef.current.h > sizeRef.current.w) {
      const stacked = stackClustersForPortrait([...reference, ...working]);
      reference = stacked.slice(0, reference.length);
      working = stacked.slice(reference.length);
    }
    setShapes(working);
    setLessonReference(reference);
    setSelectedId(null);
    setMergeFirstId(null);
    setDraft([]);
    setMeasurements([]);
    setGuides([]);
    setScenarioHint(null);
    setTool(L.steps[0]?.tool ?? "select");
    setLesson(L);
    setLessonStep(0);
    setShowHint(false);
    setDrawer(null);
    if (L.setupSymmetry) setShowSymmetry(true);
    if (L.corrMode) {
      setCorrTab("point");
      setCorrIdx(0);
      setCorrPos(null);
    }
    const all = [...working, ...reference];
    // 빈 캔버스로 시작하는 레슨(그리기)은 기본 크기로 — 여백 계산으로 지나치게 작아지지 않게
    requestAnimationFrame(() => (all.length ? fitView(all, lessonFitOpts(L)) : fitView([])));
  }

  function restartLesson() {
    if (!lesson) return;
    const { x: cx, y: cy } = viewCenterWorld();
    const built = lesson.build(cx, cy);
    commitHistory();
    let working = built.working;
    let reference = built.reference;
    if (sizeRef.current.h > sizeRef.current.w) {
      const stacked = stackClustersForPortrait([...reference, ...working]);
      reference = stacked.slice(0, reference.length);
      working = stacked.slice(reference.length);
    }
    setShapes(working);
    setLessonReference(reference);
    setSelectedId(null);
    setMergeFirstId(null);
    setLessonStep(0);
    setShowHint(false);
    const all = [...working, ...reference];
    // 빈 캔버스로 시작하는 레슨(그리기)은 기본 크기로 — 여백 계산으로 지나치게 작아지지 않게
    requestAnimationFrame(() => (all.length ? fitView(all, lessonFitOpts(lesson)) : fitView([])));
  }

  function exitLesson() {
    if (lesson) setFlash("🧪 학습을 마쳤어요 — '학습 예시'에서 언제든 다시 시작할 수 있어요");
    if (lesson?.steps.some((st) => st.drawMode)) setSymMode("none");
    setLesson(null);
    setLessonStep(0);
    setShowHint(false);
    setLessonReference([]);
  }

  // ----- 문제 모드 -----
  // 현재 문제의 도형을 만들고, 되돌리기용 원본 스냅샷도 반환
  function buildQuizShapes(p: QuizProblem): Shape[] {
    const { x: cx, y: cy } = viewCenterWorld();
    return p.build(cx, cy);
  }
  function showQuizShapes(built: Shape[]) {
    setShapes(built);
    setSelectedId(null);
    setMergeFirstId(null);
    setDraft([]);
    setMeasurements([]);
    setGuides([]);
    setActiveAux(null);
    // 헤더(동적) + 문제 카드 높이만큼 위를, 하단 컨텍스트바만큼 아래를 비워 그 사이에 도형 배치
    requestAnimationFrame(() => fitView(built, { topInset: headerH + 180, bottomInset: 100 }));
  }

  function startQuiz(cfg: QuizConfig) {
    exitLesson();
    setQuizSetup(false);
    const problems = makeQuizSet(cfg);
    setQuizFromProblems(problems);
  }

  function setQuizFromProblems(problems: QuizProblem[]) {
    commitHistory(); // 학생이 그리던 캔버스가 대체되므로 ↶ 되돌리기로 복구 가능하게
    setSymGame(null);
    setSheet(null);
    const built = buildQuizShapes(problems[0]);
    setQuiz({
      problems,
      index: 0,
      score: 0,
      answered: problems.map(() => null),
      userAnswer: "",
      result: "idle",
      attempts: 0,
      origin: cloneShapes(built),
    });
    setTool("select");
    setDrawer(null);
    setScenarioHint(null);
    showQuizShapes(built);
  }

  // ===== 🔎 대칭 찾기 게임 =====
  const SYM_GAME_COLORS = ["#93c5fd", "#f9a8d4", "#86efac", "#fcd34d", "#c4b5fd", "#fdba74"];
  function buildSymTask(spec: SymTaskSpec): Shape[] {
    const base = viewCenterWorld();
    const make = (li: number, x: number, y: number, scale: number, ci: number): Shape => ({
      id: uid(),
      color: SYM_GAME_COLORS[ci % SYM_GAME_COLORS.length],
      points: SYM_LIB[li].pts().map((q) => ({ x: x + q.x * GRID * scale, y: y + q.y * GRID * scale })),
    });
    if (spec.kind === "pick") {
      // 가로 화면: 3열×2행 / 세로 화면(태블릿·폰): 2열×3행 — 도형이 최대한 크게 보이도록
      const portrait = sizeRef.current.h > sizeRef.current.w;
      const cols = portrait ? 2 : 3;
      const rows = 6 / cols;
      return spec.items.map((li, kk) => {
        const col = kk % cols;
        const row = Math.floor(kk / cols);
        return make(li, base.x + (col - (cols - 1) / 2) * 8 * GRID, base.y + (row - (rows - 1) / 2) * 8 * GRID, 1, kk);
      });
    }
    return [make(spec.item, base.x, base.y, 2, spec.item)];
  }
  function showSymTask(tasks: SymTaskSpec[], index: number, score: number, results: SymGameState["results"]) {
    if (index >= tasks.length) {
      setSymGame((g) => (g ? { ...g, index, score, results } : g));
      setShapes([]);
      return;
    }
    const built = buildSymTask(tasks[index]);
    setShapes(built);
    setSelectedIds([]);
    setMergeFirstId(null);
    setDraft([]);
    setSymGame({ tasks, index, score, results, shapeIds: built.map((b) => b.id), picked: [], found: [], lines: [], taps: [], status: "playing", feedback: null, correctNow: null });
    requestAnimationFrame(() => fitView(built, { topInset: headerH + 180, bottomInset: 24, pad: 44 }));
  }
  function startSymGame() {
    commitHistory();
    setSheet(null);
    exitLesson();
    setQuiz(null);
    setQuizSetup(false);
    setDrawer(null);
    setScenarioHint(null);
    setTool("select");
    setSymMode("none");
    const tasks = makeSymGame();
    showSymTask(tasks, 0, 0, tasks.map(() => null));
  }
  function exitSymGame() {
    if (symGame) {
      commitHistory(); // ↶로 게임 도형 복구 가능
      setShapes([]);
    }
    setSymGame(null);
  }
  function symTaskShape(): Shape | null {
    if (!symGame) return null;
    return shapesLiveRef.current.find((s) => s.id === symGame.shapeIds[0]) ?? null;
  }
  function symFinish(correct: boolean, feedback: string) {
    setSymGame((g) => {
      if (!g || g.status === "done") return g;
      const results = [...g.results];
      results[g.index] = correct ? "correct" : "wrong";
      return { ...g, status: "done", results, score: g.score + (correct ? 1 : 0), feedback, correctNow: correct };
    });
  }
  function symTogglePick(id: string) {
    setSymGame((g) => (g ? { ...g, picked: g.picked.includes(id) ? g.picked.filter((x) => x !== id) : [...g.picked, id] } : g));
  }
  function symCheckPick() {
    if (!symGame) return;
    const t = symGame.tasks[symGame.index];
    if (t.kind !== "pick") return;
    const answer = symGame.shapeIds.filter((id) => {
      const sh = shapesLiveRef.current.find((s) => s.id === id);
      if (!sh) return false;
      const info = symmetryInfo(sh.points);
      return t.target === "line" ? info.axisAngles.length > 0 : info.pointSym;
    });
    const ok = answer.length === symGame.picked.length && answer.every((id) => symGame.picked.includes(id));
    const word = t.target === "line" ? "선대칭도형" : "점대칭도형";
    symFinish(
      ok,
      ok
        ? `🎉 ${word}을 모두 맞혔어요! ${t.target === "line" ? "분홍 점선이 대칭축이에요." : "보라 ✚가 대칭의 중심이에요."}`
        : `아쉬워요! ${word}은 모두 ${answer.length}개예요. 초록 ✓ 맞힘 · 빨강 ✗ 아님 · 주황 ! 놓침을 확인해 보세요.`
    );
  }
  function symLineDrawn(a: Point, b: Point) {
    const sh = symTaskShape();
    if (!sh || !symGame) return;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < GRID * 1.5) return; // 너무 짧으면 무시(탭)
    const info = symmetryInfo(sh.points);
    const c = info.center;
    const dist = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / L;
    let ang = Math.atan2(b.y - a.y, b.x - a.x);
    if (ang < 0) ang += Math.PI;
    const angDiff = (x: number, y: number) => {
      const d = Math.abs(x - y) % Math.PI;
      return Math.min(d, Math.PI - d);
    };
    const hit = dist < GRID * 0.6 ? info.axisAngles.findIndex((ax) => angDiff(ax, ang) < (7 * Math.PI) / 180) : -1;
    if (hit >= 0 && symGame.found.includes(hit)) {
      setSymGame((g) => (g ? { ...g, feedback: "👍 이미 찾은 대칭축이에요. 다른 대칭축도 있을까요?" } : g));
      return;
    }
    if (hit >= 0) {
      const found = [...symGame.found, hit];
      setSymGame((g) => (g ? { ...g, found, lines: [...g.lines, { a, b, ok: true }], feedback: `✅ 대칭축 찾았어요! 이 선으로 접으면 완전히 겹쳐요. (찾은 축 ${found.length}개)` } : g));
      if (found.length === info.axisAngles.length) symFinish(true, `🎉 대칭축을 모두 찾았어요! 이 도형의 대칭축은 ${info.axisAngles.length}개예요.`);
      return;
    }
    setSymGame((g) => (g ? { ...g, lines: [...g.lines, { a, b, ok: false }], feedback: "❌ 이 선으로 접으면 두 쪽이 완전히 겹치지 않아요. 다시 그어 보세요!" } : g));
  }
  function symAxisDone() {
    const sh = symTaskShape();
    if (!sh || !symGame) return;
    const total = symmetryInfo(sh.points).axisAngles.length;
    const left = total - symGame.found.length;
    if (left <= 0) symFinish(true, `🎉 대칭축을 모두 찾았어요! (${total}개)`);
    else symFinish(false, `아쉬워요! 대칭축이 ${left}개 더 있어요 — 이 도형의 대칭축은 모두 ${total}개예요. 주황 점선을 확인해 보세요.`);
  }
  function symTap(p: Point) {
    const sh = symTaskShape();
    if (!sh || !symGame) return;
    const c = symmetryInfo(sh.points).center;
    if (Math.hypot(p.x - c.x, p.y - c.y) < GRID * 0.6) {
      setSymGame((g) => (g ? { ...g, taps: [...g.taps, { p: c, ok: true }] } : g));
      symFinish(true, "🎉 정답! 여기가 대칭의 중심이에요 — 대응점을 이은 선분이 모두 이 점을 지나요.");
      return;
    }
    const misses = symGame.taps.filter((t) => !t.ok).length + 1;
    setSymGame((g) => (g ? { ...g, taps: [...g.taps, { p, ok: false }] } : g));
    if (misses >= 3) symFinish(false, "아쉬워요! 보라 ✚가 대칭의 중심이에요. 마주 보는 꼭짓점끼리 이은 선분이 모두 만나는 점이랍니다.");
    else
      setSymGame((g) =>
        g ? { ...g, feedback: misses === 1 ? "❌ 조금 더 생각해 봐요! 💡 대칭의 중심은 서로 대응하는 꼭짓점을 이은 점선 위, 그 한가운데에 있어요." : "❌ 한 번 더! 점선 두 개가 만나는 점을 콕 찍어요." } : g
      );
  }
  function symReveal() {
    if (!symGame) return;
    const t = symGame.tasks[symGame.index];
    if (t.kind === "pick") return symCheckPick();
    if (t.kind === "axis") {
      const sh = symTaskShape();
      const total = sh ? symmetryInfo(sh.points).axisAngles.length : 0;
      return symFinish(false, `정답을 확인해요: 이 도형의 대칭축은 모두 ${total}개예요.`);
    }
    symFinish(false, "정답을 확인해요: 보라 ✚가 대칭의 중심이에요.");
  }
  function symNext() {
    if (!symGame) return;
    showSymTask(symGame.tasks, symGame.index + 1, symGame.score, symGame.results);
  }

  // ===== 📝 학습지 활동: 대칭인 도형 찾기 =====
  function sheetFit(st: SheetState, focus: number | null) {
    const rects = focus == null ? st.cells : [st.cells[focus]];
    const pts = rects.flatMap((c) => [{ x: c.x, y: c.y }, { x: c.x + c.w, y: c.y + c.h }]);
    // 위 패널·아래 질문 카드의 실제 크기를 재서 그 사이에 카드를 맞춤 (화면 크기와 무관하게)
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const wr = wrapRef.current?.getBoundingClientRect();
        const top = document.querySelector("[data-sheet-top]")?.getBoundingClientRect();
        const bot = document.querySelector("[data-sheet-bottom]")?.getBoundingClientRect();
        const topInset = wr && top ? top.bottom - wr.top + 6 : headerH + 220;
        const bottomInset = wr && bot ? wr.bottom - bot.top + 6 : 16;
        fitView([{ id: "sheet", color: "#000", points: pts }], { topInset, bottomInset, pad: 10 });
      })
    );
  }
  function openSheet() {
    commitHistory();
    if (lesson) exitLesson();
    if (symGame) setSymGame(null);
    setSymDemo(null);
    setQuiz(null);
    setQuizSetup(false);
    setDrawer(null);
    setScenarioHint(null);
    setTool("select");
    setSymMode("none");
    setSelectedIds([]);
    const base = viewCenterWorld();
    const portrait = sizeRef.current.h > sizeRef.current.w;
    const cols = portrait ? 3 : 6; // 세로 화면은 종이 학습지처럼 3열×4행, 가로 화면은 6열×2행
    const rows = 12 / cols;
    const gap = 0.5 * GRID;
    const cw = SHEET_CARD.w * GRID;
    const ch = SHEET_CARD.h * GRID;
    const totalW = cols * cw + (cols - 1) * gap;
    const totalH = rows * ch + (rows - 1) * gap;
    const cells: SheetCell[] = [];
    const made: Shape[] = SHEET_DEFS.map((d, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const cell = { x: base.x - totalW / 2 + col * (cw + gap), y: base.y - totalH / 2 + row * (ch + gap), w: cw, h: ch };
      cells.push(cell);
      const cx = cell.x + cw / 2;
      const cy = cell.y + (SHEET_CARD.head * GRID + (ch - SHEET_CARD.foot * GRID)) / 2;
      return { id: uid(), color: "#c7d2fe", points: d.pts.map((q) => ({ x: cx + q.x * GRID, y: cy + q.y * GRID })) };
    });
    setShapes(made);
    const st: SheetState = { ids: made.map((m) => m.id), cells, focus: null, ans: SHEET_DEFS.map(() => emptySheetAns()), both: [], none: [], finalChecked: false, showAll: false };
    setSheet(st);
    sheetFit(st, null);
  }
  function exitSheet() {
    commitHistory();
    setShapes([]);
    setSheet(null);
  }
  function sheetFocus(i: number | null) {
    setSheet((st) => {
      if (!st) return st;
      const next = { ...st, focus: i };
      sheetFit(next, i);
      return next;
    });
  }
  function sheetEdit(i: number, fn: (a: SheetAns) => SheetAns) {
    setSheet((st) => {
      if (!st || st.ans[i].checked) return st;
      const ans = [...st.ans];
      ans[i] = fn(ans[i]);
      return { ...st, ans };
    });
  }
  const sheetShape = (st: SheetState, i: number) => shapesLiveRef.current.find((x) => x.id === st.ids[i]) ?? null;
  // 끌기 = 대칭축 긋기, 거의 안 움직였으면 = 대칭의 중심 찍기
  function sheetStroke(a: Point, b: Point) {
    const st = sheetRef.current;
    if (!st || st.focus == null) return;
    const i = st.focus;
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L < GRID * 0.35) {
      sheetEdit(i, (x) => ({ ...x, center: a, point: true }));
      return;
    }
    if (L < GRID * 1.2) return;
    sheetEdit(i, (x) => ({ ...x, lines: [...x.lines, { a, b }], line: true }));
  }
  function sheetCheck(i: number) {
    const st = sheetRef.current;
    if (!st) return;
    const sh = sheetShape(st, i);
    if (!sh) return;
    const a = st.ans[i];
    const info = symmetryInfo(sh.points);
    const nAx = info.axisAngles.length;
    const isLine = nAx > 0;
    const isPoint = info.pointSym;
    const c = info.center;
    const detail: string[] = [];
    if (a.line === isLine) detail.push(isLine ? "✅ 선대칭도형 맞아요" : "✅ 선대칭도형이 아닌 것도 맞아요");
    else detail.push(isLine ? "❌ 선대칭도형이에요 — 접으면 완전히 겹치는 선이 있어요" : "❌ 선대칭도형이 아니에요 — 어느 선으로 접어도 완전히 겹치지 않아요");
    if (a.point === isPoint) detail.push(isPoint ? "✅ 점대칭도형 맞아요" : "✅ 점대칭도형이 아닌 것도 맞아요");
    else detail.push(isPoint ? "❌ 점대칭도형이에요 — 180° 돌리면 처음 모양과 완전히 겹쳐요" : "❌ 점대칭도형이 아니에요 — 180° 돌리면 겹치지 않아요");
    // 그은 선 채점: 중심을 지나고 방향이 대칭축과 같으면 그 축
    const found: number[] = [];
    const wrong: number[] = [];
    a.lines.forEach((ln, li) => {
      const L = Math.hypot(ln.b.x - ln.a.x, ln.b.y - ln.a.y) || 1;
      const dist = Math.abs((ln.b.x - ln.a.x) * (c.y - ln.a.y) - (ln.b.y - ln.a.y) * (c.x - ln.a.x)) / L;
      let ang = Math.atan2(ln.b.y - ln.a.y, ln.b.x - ln.a.x);
      if (ang < 0) ang += Math.PI;
      const hit = dist < GRID * 0.45 ? info.axisAngles.findIndex((ax) => angDiffPi(ax, ang) < (8 * Math.PI) / 180) : -1;
      if (hit >= 0) {
        if (!found.includes(hit)) found.push(hit);
      } else wrong.push(li);
    });
    let ok = a.line === isLine && a.point === isPoint;
    if (isLine && a.line) {
      const countOk = a.count === nAx;
      detail.push(countOk ? `✅ 대칭축 ${nAx}개 맞아요` : `❌ 대칭축은 모두 ${nAx}개예요 (쓴 답: ${a.count == null ? "없음" : a.count + "개"})`);
      const drawOk = found.length === nAx && wrong.length === 0;
      detail.push(
        drawOk
          ? "✅ 대칭축을 모두 바르게 그었어요"
          : `❌ 그은 대칭축 ${found.length}/${nAx}개${wrong.length ? ` · 대칭축이 아닌 선 ${wrong.length}개(빨강)` : ""}${found.length < nAx ? " — 못 찾은 축은 주황 점선" : ""}`
      );
      ok = ok && countOk && drawOk;
    }
    if (isPoint && a.point) {
      const cOk = !!a.center && Math.hypot(a.center.x - c.x, a.center.y - c.y) < GRID * 0.45;
      detail.push(cOk ? "✅ 대칭의 중심을 바르게 찍었어요" : a.center ? "❌ 대칭의 중심은 보라 ✚ 자리예요 — 대응점을 이은 선분들이 만나는 점" : "❌ 대칭의 중심을 찍지 않았어요 (보라 ✚)");
      ok = ok && cOk;
    }
    setSheet((cur) => {
      if (!cur) return cur;
      const ans = [...cur.ans];
      ans[i] = { ...ans[i], checked: true, correct: ok, detail, found, wrong };
      const next = { ...cur, ans };
      sheetFit(next, cur.focus);
      return next;
    });
    if (ok && !muted) playDing(1);
  }
  function sheetRetry(i: number) {
    setSheet((st) => {
      if (!st) return st;
      const ans = [...st.ans];
      ans[i] = { ...ans[i], checked: false, correct: false, detail: [], found: [], wrong: [] };
      return { ...st, ans };
    });
  }
  function sheetFinalCheck() {
    setSheet((st) => (st ? { ...st, finalChecked: true } : st));
  }
  const sheetKey = useMemo(() => {
    if (!sheet) return null;
    const both: number[] = [];
    const none: number[] = [];
    sheet.ids.forEach((id, i) => {
      const sh = shapes.find((x) => x.id === id);
      if (!sh) return;
      const info = symmetryInfo(sh.points);
      const L = info.axisAngles.length > 0;
      if (L && info.pointSym) both.push(i + 1);
      if (!L && !info.pointSym) none.push(i + 1);
    });
    return { both, none };
  }, [sheet?.ids, shapes]);

  // ===== 🎬 대칭 실험실 =====
  function fitDemo(d: SymDemo) {
    let pts: Point[] = d.A;
    if (d.kind === "point") {
      // 돌아가는 동안 쓸고 지나가는 원까지 보이게
      const c = polygonCentroid(d.A);
      const R = Math.max(...d.A.map((q) => Math.hypot(q.x - c.x, q.y - c.y)));
      pts = [{ x: c.x - R, y: c.y - R }, { x: c.x + R, y: c.y + R }];
    } else if (d.kind === "cong" && d.cong) pts = [...d.A, ...congPose(d.A, d.cong, 0)];
    requestAnimationFrame(() =>
      fitView([{ id: "demo", color: d.color, points: pts }], { topInset: headerH + 214, bottomInset: 150, pad: 52 })
    );
  }
  function openSymDemo(kind: SymDemoKind, from?: Shape | null) {
    if (sheet) exitSheet();
    if (!symDemo) demoCamRef.current = { ...camRef.current };
    if (lesson) exitLesson();
    if (symGame) exitSymGame();
    setQuiz(null);
    setQuizSetup(false);
    setDrawer(null);
    setScenarioHint(null);
    setTool("select");
    setSymMode("none");
    setSelectedIds([]);
    let d: SymDemo;
    if (from) {
      const info = symmetryInfo(from.points);
      d = {
        kind,
        name: "선택한 도형",
        color: from.color,
        A: from.points.map((q) => ({ ...q })),
        cong: null,
        axisIdx: 0,
        t: 0,
        dir: 1,
        playing: false,
        negative: kind === "line" ? info.axisAngles.length === 0 : !info.pointSym,
        srcId: from.id,
      };
    } else d = makeSymDemo(kind, false, viewCenterWorld());
    setSymDemo(d);
    fitDemo(d);
  }
  function demoSwitchKind(kind: SymDemoKind) {
    if (!symDemo || symDemo.kind === kind) return;
    // 내가 고른 도형은 접기↔돌리기를 오가며 그대로 실험, 합동은 새 두 도형으로
    if (symDemo.name === "선택한 도형" && kind !== "cong") {
      const info = symmetryInfo(symDemo.A);
      const d: SymDemo = { ...symDemo, kind, cong: null, axisIdx: 0, t: 0, dir: 1, playing: false, negative: kind === "line" ? info.axisAngles.length === 0 : !info.pointSym };
      setSymDemo(d);
      fitDemo(d);
      return;
    }
    const d = makeSymDemo(kind, false, viewCenterWorld());
    setSymDemo(d);
    fitDemo(d);
  }
  function demoNewShape(negative: boolean) {
    if (!symDemo) return;
    const d = makeSymDemo(symDemo.kind, negative, viewCenterWorld(), symDemo.name);
    setSymDemo(d);
    fitDemo(d);
  }
  function demoPlay() {
    setSymDemo((d) => {
      if (!d) return d;
      if (d.playing) return { ...d, playing: false };
      if (d.t >= 0.999) return { ...d, dir: -1, playing: true }; // 다 됐으면 되돌리기
      return { ...d, dir: 1, playing: true };
    });
  }
  function closeSymDemo() {
    setSymDemo(null);
    if (demoCamRef.current) setCam(demoCamRef.current);
    demoCamRef.current = null;
  }
  // 실험한 도형을 캔버스에 꺼내 🔍 대응 찾기로 이어서 공부
  function demoToCorr() {
    if (!symDemo) return;
    const d = symDemo;
    const src = d.srcId && d.kind !== "cong" ? shapes.find((x) => x.id === d.srcId) : null;
    if (src) {
      // 학생이 고른 도형 → 복제하지 않고 그 도형을 그대로 선택
      setSelectedIds([src.id]);
      setShowSymmetry(true);
      setShowCorr(true);
      setSymDemo(null);
      demoCamRef.current = null;
      requestAnimationFrame(() => fitView([src], { topInset: headerH + 20, rightInset: sizeRef.current.w > 900 ? 340 : 0 }));
      return;
    }
    commitHistory();
    const made: Shape[] = [{ id: uid(), color: d.color, points: d.A.map((q) => ({ ...q })) }];
    if (d.kind === "cong" && d.cong) made.push({ id: uid(), color: "#c4b5fd", points: congPose(d.A, d.cong, 0) });
    setShapes((prev) => [...prev, ...made]);
    setSelectedIds(made.map((m) => m.id));
    if (d.kind !== "cong") setShowSymmetry(true);
    setShowCorr(true);
    setSymDemo(null);
    demoCamRef.current = null;
    requestAnimationFrame(() => fitView(made, { topInset: headerH + 20, rightInset: sizeRef.current.w > 900 ? 340 : 0 }));
  }
  useEffect(() => {
    if (!symDemo?.playing) return;
    let raf = 0;
    let last = performance.now();
    // 접기·돌리기는 천천히 시작해 천천히 멈추게(가감속). 합동은 단계마다 congPose가 가감속
    const eased = symDemo.kind !== "cong";
    const inv = (y: number) => {
      let lo = 0;
      let hi = 1;
      for (let i = 0; i < 24; i++) {
        const mid = (lo + hi) / 2;
        if (easeIO(mid) < y) lo = mid;
        else hi = mid;
      }
      return (lo + hi) / 2;
    };
    let clock = eased ? inv(symDemo.t) : symDemo.t;
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setSymDemo((d) => {
        if (!d || !d.playing) return d;
        clock = Math.min(1, Math.max(0, clock + (d.dir * dt) / DEMO_DUR[d.kind]));
        const t = clock >= 1 ? 1 : clock <= 0 ? 0 : eased ? easeIO(clock) : clock;
        const end = d.dir > 0 ? t >= 1 : t <= 0;
        return { ...d, t, playing: !end, dir: end && d.dir < 0 ? 1 : d.dir };
      });
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symDemo?.playing]);

  function exitQuiz() {
    if (quiz) {
      // 문제 도형이 캔버스에 남아 정답이 노출된 채 어질러지지 않도록 정리 (↶로 복구 가능)
      commitHistory();
      setShapes([]);
      setSelectedId(null);
      setMergeFirstId(null);
    }
    setQuiz(null);
  }

  // 현재 문제 도형을 처음 상태로 복원 (자르기/합치기 등으로 망가졌을 때)
  function resetQuizShape() {
    if (!quiz) return;
    showQuizShapes(cloneShapes(quiz.origin));
  }

  function submitQuiz() {
    if (!quiz) return;
    // 빈칸·숫자 아닌 입력은 오답으로 세지 않고 친절히 안내
    if (!/[0-9]/.test(quiz.userAnswer)) {
      setFlash("답에 숫자를 입력해요 ✏️");
      return;
    }
    const v = parseFloat(quiz.userAnswer.replace(/[^0-9.\-]/g, ""));
    const target = quiz.problems[quiz.index].answer;
    if (!isNaN(v) && Math.abs(v - target) <= 0.001) {
      const answered = [...quiz.answered];
      const firstTry = answered[quiz.index] === null;
      if (firstTry) answered[quiz.index] = "correct";
      setQuiz({ ...quiz, result: "correct", score: firstTry ? quiz.score + 1 : quiz.score, answered });
    } else {
      const answered = [...quiz.answered];
      if (answered[quiz.index] === null) answered[quiz.index] = "wrong";
      setQuiz({ ...quiz, result: "wrong", answered, attempts: quiz.attempts + 1 });
    }
  }

  // 막힘 방지: 답을 확인하고 넘어가기 (점수 미인정)
  function giveUpQuiz() {
    if (!quiz) return;
    const answered = [...quiz.answered];
    if (answered[quiz.index] === null) answered[quiz.index] = "wrong";
    setQuiz({ ...quiz, result: "shown", answered });
  }

  function nextQuiz() {
    if (!quiz) return;
    const ni = quiz.index + 1;
    if (ni >= quiz.problems.length) {
      setQuiz({ ...quiz, index: ni, result: "idle", userAnswer: "" });
      return;
    }
    const built = buildQuizShapes(quiz.problems[ni]);
    setQuiz({ ...quiz, index: ni, result: "idle", userAnswer: "", attempts: 0, origin: cloneShapes(built) });
    showQuizShapes(built);
  }

  function restartQuiz() {
    if (!quiz) return;
    setQuizFromProblems(quiz.problems.map((pr) => makeQuizProblem(pr.kind, 1)));
  }

  // 오답 리뷰: 틀린(또는 답 본) 문제만 다시 풀기
  function retryWrong() {
    if (!quiz) return;
    const wrongs = quiz.problems.filter((_, i) => quiz.answered[i] !== "correct");
    if (!wrongs.length) return;
    setQuizFromProblems(wrongs);
  }

  // ----- 진도/점수 저장 (F) -----
  useEffect(() => {
    try {
      const raw = localStorage.getItem("studytool.progress");
      if (raw) setProgress(JSON.parse(raw));
      const m = localStorage.getItem("studytool.muted");
      if (m) setMuted(m === "1");
      const ls = localStorage.getItem("studytool.labelScale");
      if (ls) setLabelScale(Math.min(2.4, Math.max(1, parseFloat(ls) || 1)));
    } catch {}
  }, []);
  function persist(p: { quizBestPct: number; lessonsDone: string[] }) {
    setProgress(p);
    try {
      localStorage.setItem("studytool.progress", JSON.stringify(p));
    } catch {}
  }
  function toggleMuted() {
    setMuted((v) => {
      const nv = !v;
      try {
        localStorage.setItem("studytool.muted", nv ? "1" : "0");
      } catch {}
      return nv;
    });
  }
  // 라벨(변·넓이 숫자) 크기 단계 조절: 1 → 1.3 → 1.7 → 2.1 순환
  const LABEL_STEPS = [1, 1.3, 1.7, 2.1];
  function bumpLabelScale(dir: 1 | -1) {
    setLabelScale((cur) => {
      const i = LABEL_STEPS.reduce((best, v, idx) => (Math.abs(v - cur) < Math.abs(LABEL_STEPS[best] - cur) ? idx : best), 0);
      const ni = Math.min(LABEL_STEPS.length - 1, Math.max(0, i + dir));
      const nv = LABEL_STEPS[ni];
      try {
        localStorage.setItem("studytool.labelScale", String(nv));
      } catch {}
      return nv;
    });
  }
  // 레슨 완료 기록
  useEffect(() => {
    if (lesson && lesson.steps[lessonStep]?.final && !progress.lessonsDone.includes(lesson.id)) {
      persist({ ...progress, lessonsDone: [...progress.lessonsDone, lesson.id] });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson, lessonStep]);
  // 퀴즈 완주 시 최고 기록(%)
  useEffect(() => {
    if (quiz && quiz.index >= quiz.problems.length) {
      const pct = Math.round((quiz.score / quiz.problems.length) * 100);
      if (pct > progress.quizBestPct) persist({ ...progress, quizBestPct: pct });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz?.index]);

  function advanceLesson() {
    if (!lesson) return;
    setShowHint(false);
    setLessonStep((i) => Math.min(i + 1, lesson.steps.length - 1));
  }

  // 자동 감지: 현재 단계의 목표 상태가 달성되면 다음 단계로 (reference 제외)
  useEffect(() => {
    if (!lesson) return;
    const step = lesson.steps[lessonStep];
    if (!step || step.manual || !step.done) return;
    const working = shapes.filter((s) => !s.isReference);
    if (step.done(working, lessonReference)) {
      if (step.success) setFlash(step.success);
      setShowHint(false);
      setLessonStep((i) => Math.min(i + 1, lesson.steps.length - 1));
    }
  }, [shapes, lesson, lessonStep, lessonReference]);

  // 단계별 도구·대칭 그리기 모드 자동 전환 (예: 대칭 그리기 레슨)
  useEffect(() => {
    if (!lesson) return;
    const step = lesson.steps[lessonStep];
    if (!step) return;
    if (step.tool && lessonStep > 0) setTool(step.tool);
    if (step.drawMode) {
      const mode = step.drawMode;
      // 화면 맞춤(rAF) 이후의 화면 가운데에 축·중심을 놓기 위해 두 프레임 뒤에 적용
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          // 이미 그린 작품이 있으면 그 오른쪽 빈 곳에 새 축·중심을 두고, 둘 다 보이게 화면 맞춤
          const ws = shapesLiveRef.current.filter((sh) => !sh.isReference);
          if (!ws.length) {
            enterSymMode(mode, false, true);
            return;
          }
          const xs = ws.flatMap((sh) => sh.points.map((q) => q.x));
          const ys = ws.flatMap((sh) => sh.points.map((q) => q.y));
          const at = {
            x: Math.round((Math.max(...xs) + 6 * GRID) / GRID) * GRID,
            y: Math.round((Math.min(...ys) + Math.max(...ys)) / 2 / GRID) * GRID,
          };
          enterSymMode(mode, false, true, at);
          const box: Shape = {
            id: "fit-box",
            color: "#000",
            points: [
              { x: at.x - 4 * GRID, y: at.y - 4 * GRID },
              { x: at.x + 4 * GRID, y: at.y + 4 * GRID },
            ],
          };
          fitView([...ws, box], lessonFitOpts(lesson));
        })
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson, lessonStep]);

  function clearAll() {
    // 학생 기기에서 실수로 눌러 작업·학습이 통째로 날아가지 않도록 확인
    if (shapes.length > 0 || texts.length > 0 || lesson || quiz) {
      const msg = lesson
        ? "진행 중인 학습과 모든 도형이 지워져요. 정말 처음부터 시작할까요?"
        : "모든 도형과 글상자가 지워져요. 정말 전체 초기화할까요?";
      if (!window.confirm(msg)) return;
    }
    commitHistory();
    setShapes([]);
    setSelectedId(null);
    setMergeFirstId(null);
    setDraft([]);
    setScenarioHint(null);
    setMeasurements([]);
    setGuides([]);
    exitLesson();
    setQuiz(null); // exitQuiz의 캔버스 정리는 위에서 이미 수행 (중복 커밋 방지)
  }

  // 저장 버튼 → 제출용 대화상자 열기(입력창 포커스가 편집 중 글상자를 자동 확정)
  function openSaveDialog() {
    // 편집 중 글상자가 있다면 먼저 확정(내용을 손실하지 않도록)
    if (editingTextId) {
      const editing = texts.find((t) => t.id === editingTextId);
      // 편집 중인 노트가 비어 있으면 빈 채로라도 유지(자동 삭제 방지)
      if (editing && editing.text.length === 0) {
        setTexts((all) =>
          all.map((n) => (n.id === editingTextId ? { ...n, text: n.text || " " } : n))
        );
      }
      setEditingTextId(null);
    }
    // U2: 공용 iPad에서 이전 학생 이름 자동 채움을 없앰(사생활 보호)
    // 이름 필드는 매번 비운 상태로 열림. 원한다면 힌트만 title로.
    setSaveOpen(true);
  }

  // 이름·날짜 머리글을 붙인 '제출용' 이미지로 저장
  function exportSubmission(name: string, title: string) {
    const c = canvasRef.current;
    if (!c) return;
    try {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const H = Math.round(92 * dpr); // 머리글 높이
      const off = document.createElement("canvas");
      off.width = c.width;
      off.height = c.height + H;
      const g = off.getContext("2d");
      if (!g) return;
      // 배경 + 머리글 띠
      g.fillStyle = "#ffffff";
      g.fillRect(0, 0, off.width, off.height);
      g.fillStyle = "#eff6ff";
      g.fillRect(0, 0, off.width, H);
      g.fillStyle = "#bfdbfe";
      g.fillRect(0, H - Math.round(3 * dpr), off.width, Math.round(3 * dpr));
      const d = new Date();
      const dateStr = `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
      const pad = Math.round(26 * dpr);
      g.textBaseline = "middle";
      g.textAlign = "left";
      g.fillStyle = "#1e3a8a";
      g.font = `800 ${Math.round(30 * dpr)}px sans-serif`;
      g.fillText(name.trim() ? `이름: ${name.trim()}` : "이름:", pad, Math.round(H * 0.36));
      g.fillStyle = "#475569";
      g.font = `600 ${Math.round(20 * dpr)}px sans-serif`;
      g.fillText(title.trim() ? `${title.trim()}   ·   ${dateStr}` : dateStr, pad, Math.round(H * 0.72));
      g.textAlign = "right";
      g.fillStyle = "#60a5fa";
      g.font = `800 ${Math.round(19 * dpr)}px sans-serif`;
      g.fillText("임선생의 도형학습", off.width - pad, Math.round(H * 0.5));
      g.textAlign = "left";
      // 캔버스 스냅샷을 머리글 아래에 합성
      const img = new Image();
      img.onload = () => {
        g.drawImage(img, 0, H);
        const url = off.toDataURL("image/png");
        const a = document.createElement("a");
        const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(
          d.getHours()
        ).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
        const safe = (name.trim() || "도형학습").replace(/[\\/:*?"<>|\s]+/g, "_");
        a.href = url;
        a.download = `${safe}-${stamp}.png`;
        a.click();
        setFlash("제출용 이미지로 저장했어요! 이름·날짜와 설명 글상자가 함께 담겼어요. 📷");
      };
      img.onerror = () => setFlash("이미지 저장에 실패했어요. 다시 시도해 주세요.");
      img.src = c.toDataURL("image/png");
    } catch {
      setFlash("이미지 저장에 실패했어요. 다시 시도해 주세요.");
    }
  }

  function confirmSave() {
    try {
      localStorage.setItem("studentName", saveName.trim());
    } catch {}
    setSaveOpen(false);
    // 편집 중이던 글상자가 캔버스에 반영된 뒤 캡처(두 번의 rAF)
    requestAnimationFrame(() => requestAnimationFrame(() => exportSubmission(saveName, saveTitle)));
  }

  // ----- 파일로 저장·불러오기 (JSON) — 학생이 다음 시간에 이어서 작업할 수 있게 -----
  function exportSaveFile() {
    try {
      const payload = {
        app: "임선생의 도형학습",
        version: 1,
        savedAt: new Date().toISOString(),
        shapes: shapes.map((s) => ({ ...s })),
        texts: texts.map((t) => ({ ...t })),
        measurements: measurements.map((m) => ({ ...m })),
        guides: guides.map((g) => ({ ...g })),
        settings: { snapStep, magnetic, integerMode, showAngles, showEdgeLen, showSymmetry, labelScale },
      };
      const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const d = new Date();
      const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}-${String(d.getHours()).padStart(2, "0")}${String(d.getMinutes()).padStart(2, "0")}`;
      a.href = url;
      a.download = `도형학습-${stamp}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setFlash("작업 파일로 저장했어요! 다음 시간에 '📁 열기'로 이어서 작업할 수 있어요. 💾");
    } catch {
      setFlash("파일 저장에 실패했어요. 다시 시도해 주세요.");
    }
  }
  function importSaveFile(file: File) {
    const r = new FileReader();
    r.onload = () => {
      try {
        const data = JSON.parse(String(r.result));
        if (!data || !Array.isArray(data.shapes)) {
          setFlash("파일 형식이 맞지 않아요. '도형학습-….json' 파일인지 확인해 주세요.");
          return;
        }
        commitHistory();
        setShapes(data.shapes);
        setTexts(Array.isArray(data.texts) ? data.texts : []);
        setMeasurements(Array.isArray(data.measurements) ? data.measurements : []);
        setGuides(Array.isArray(data.guides) ? data.guides : []);
        setSelectedIds([]);
        setActiveTextId(null);
        setEditingTextId(null);
        const st = data.settings || {};
        if (st.snapStep !== undefined) setSnapStep(st.snapStep);
        if (typeof st.magnetic === "boolean") setMagnetic(st.magnetic);
        if (typeof st.integerMode === "boolean") setIntegerMode(st.integerMode);
        if (typeof st.showAngles === "boolean") setShowAngles(st.showAngles);
        if (typeof st.showEdgeLen === "boolean") setShowEdgeLen(st.showEdgeLen);
        if (typeof st.showSymmetry === "boolean") setShowSymmetry(st.showSymmetry);
        if (typeof st.labelScale === "number") setLabelScale(st.labelScale);
        setFlash("작업을 불러왔어요! 이어서 진행하세요. 📁");
      } catch {
        setFlash("파일을 읽을 수 없어요. 손상됐거나 다른 앱의 파일일 수 있어요.");
      }
    };
    r.readAsText(file);
  }

  // ----- 캔버스 렌더링 -----
  useEffect(() => {
    const c = canvasRef.current;
    if (!c) return;
    const { w: cw, h: ch } = sizeRef.current;
    if (!cw || !ch) return;
    const dpr = (typeof window !== "undefined" ? window.devicePixelRatio : 1) || 1;
    const needW = Math.round(cw * dpr);
    const needH = Math.round(ch * dpr);
    if (c.width !== needW) c.width = needW;
    if (c.height !== needH) c.height = needH;
    const ctx = c.getContext("2d")!;
    const camera = camRef.current;
    const k = 1 / camera.scale;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#fbfcfe";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr * camera.scale, 0, 0, dpr * camera.scale, dpr * camera.tx, dpr * camera.ty);

    // 보이는 월드 범위
    const x0 = (0 - camera.tx) / camera.scale;
    const x1 = (cw - camera.tx) / camera.scale;
    const y0 = (0 - camera.ty) / camera.scale;
    const y1 = (ch - camera.ty) / camera.scale;
    const gx0 = Math.floor(x0 / GRID) * GRID;
    const gy0 = Math.floor(y0 / GRID) * GRID;

    // ⬜ 무격자 모드가 아닐 때만 모눈을 그림
    const bx0 = Math.floor(x0 / (GRID * 5)) * GRID * 5;
    const by0 = Math.floor(y0 / (GRID * 5)) * GRID * 5;
    if (showGrid) {
      // 모눈 (얇은 선)
      ctx.strokeStyle = "#e6ebf2";
      ctx.lineWidth = 1 * k;
      ctx.beginPath();
      for (let x = gx0; x <= x1; x += GRID) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = gy0; y <= y1; y += GRID) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
      // 5cm 굵은 선
      ctx.strokeStyle = "#cdd7e5";
      ctx.lineWidth = 1.5 * k;
      ctx.beginPath();
      for (let x = bx0; x <= x1; x += GRID * 5) {
        ctx.moveTo(x, y0);
        ctx.lineTo(x, y1);
      }
      for (let y = by0; y <= y1; y += GRID * 5) {
        ctx.moveTo(x0, y);
        ctx.lineTo(x1, y);
      }
      ctx.stroke();
      // 원점 축 강조
      ctx.strokeStyle = "#bcd0ea";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      if (0 >= x0 && 0 <= x1) {
        ctx.moveTo(0, y0);
        ctx.lineTo(0, y1);
      }
      if (0 >= y0 && 0 <= y1) {
        ctx.moveTo(x0, 0);
        ctx.lineTo(x1, 0);
      }
      ctx.stroke();
    }

    // 🎬 대칭 실험실 중에는 실험 도형만 (작업 도형·메모는 잠시 숨김)
    if (symDemo) drawSymDemo(ctx, k);
    else {
    // 📝 학습지 카드(번호·이름·대칭축 __개·알약)는 도형 아래 레이어
    if (sheet) drawSheetCards(ctx, k);
    // reference (원본 박제) 먼저 — 작업 도형 아래 레이어
    for (const s of lessonReference) drawShape(ctx, s, false, false, k);
    for (const s of shapes) drawShape(ctx, s, isSelected(s.id), s.id === mergeFirstId, k);

    // 🪞🪞 두 도형을 선택하고 대칭이 켜져 있으면 — '두 도형 사이'의 대칭축·대칭의 중심 표시
    //   (선대칭·점대칭의 '위치' 개념: 축과 중심이 도형 밖에 있을 수 있음)
    if (showSymmetry && selectedIds.length === 2 && !(corrActive && corr && (corr.axis || corr.center))) {
      const A = shapes.find((s) => s.id === selectedIds[0]);
      const B = shapes.find((s) => s.id === selectedIds[1]);
      const isPoly = (s?: Shape) =>
        !!s && !(typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind) && s.points.length >= 3 && s.points.length < 20;
      if (isPoly(A) && isPoly(B)) {
        const info = pairSymmetryInfo(A!.points, B!.points);
        const allPts = [...A!.points, ...B!.points];
        if (info.lineSym) {
          const { m, dir } = info.lineSym;
          const half = Math.max(...allPts.map((p) => Math.hypot(p.x - m.x, p.y - m.y))) * 1.1 + 18 * k;
          ctx.save();
          ctx.setLineDash([9 * k, 6 * k]);
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          ctx.lineWidth = 5.5 * k;
          ctx.beginPath();
          ctx.moveTo(m.x - dir.x * half, m.y - dir.y * half);
          ctx.lineTo(m.x + dir.x * half, m.y + dir.y * half);
          ctx.stroke();
          ctx.strokeStyle = "#ec4899";
          ctx.lineWidth = 2.8 * k;
          ctx.beginPath();
          ctx.moveTo(m.x - dir.x * half, m.y - dir.y * half);
          ctx.lineTo(m.x + dir.x * half, m.y + dir.y * half);
          ctx.stroke();
          ctx.restore();
          const lbl = "대칭축";
          ctx.font = `bold ${12 * k}px sans-serif`;
          const lw = ctx.measureText(lbl).width;
          const lx = m.x + dir.x * half;
          const ly = m.y + dir.y * half;
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          ctx.fillRect(lx - lw / 2 - 4 * k, ly + 6 * k, lw + 8 * k, 16 * k);
          ctx.fillStyle = "#ec4899";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, lx, ly + 14 * k);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
        if (info.pointSym) {
          const m = info.pointSym;
          ctx.save();
          ctx.beginPath();
          ctx.arc(m.x, m.y, 12 * k, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(255,255,255,0.95)";
          ctx.fill();
          ctx.strokeStyle = "#7c3aed";
          ctx.lineWidth = 2 * k;
          ctx.stroke();
          ctx.fillStyle = "#7c3aed";
          ctx.beginPath();
          ctx.arc(m.x, m.y, 3.5 * k, 0, Math.PI * 2);
          ctx.fill();
          ctx.lineWidth = 2.2 * k;
          ctx.beginPath();
          ctx.moveTo(m.x - 9 * k, m.y);
          ctx.lineTo(m.x + 9 * k, m.y);
          ctx.moveTo(m.x, m.y - 9 * k);
          ctx.lineTo(m.x, m.y + 9 * k);
          ctx.stroke();
          const lbl = "대칭의 중심";
          ctx.font = `bold ${11 * k}px sans-serif`;
          const lw = ctx.measureText(lbl).width;
          ctx.fillStyle = "rgba(255,255,255,0.92)";
          ctx.fillRect(m.x - lw / 2 - 4 * k, m.y + 15 * k, lw + 8 * k, 15 * k);
          ctx.fillStyle = "#7c3aed";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(lbl, m.x, m.y + 22.5 * k);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
          ctx.restore();
        }
      }
    }

    // 🔍 대응점·대응변·대응각 (도형·대칭 표시 위에)
    if (corrActive && corr) drawCorrespondence(ctx, k);
    // 🔎 대칭 찾기 게임 표시
    if (symGame) drawSymGame(ctx, k);
    if (sheet) drawSheetOverlay(ctx, k);

    // 스마트 정렬 가이드 (도형 이동 중 모서리/중심 정렬)
    if (dragRef.current.type === "translate") {
      const ag = alignGuidesRef.current;
      if (ag.vx.length || ag.hy.length) {
        ctx.save();
        ctx.setLineDash([6 * k, 6 * k]);
        ctx.strokeStyle = "#ec4899";
        ctx.lineWidth = 1.5 * k;
        ctx.beginPath();
        for (const x of ag.vx) {
          ctx.moveTo(x, y0);
          ctx.lineTo(x, y1);
        }
        for (const y of ag.hy) {
          ctx.moveTo(x0, y);
          ctx.lineTo(x1, y);
        }
        ctx.stroke();
        ctx.restore();
      }
    }

    // 🪞/🔃 대칭 그리기: 축(세로 점선)·대칭의 중심 표시 (그리기 도구일 때)
    if (tool === "draw" && symMode === "line" && symAxisX != null) {
      ctx.save();
      ctx.setLineDash([10 * k, 6 * k]);
      ctx.strokeStyle = "#ec4899";
      ctx.lineWidth = 2.2 * k;
      ctx.beginPath();
      ctx.moveTo(symAxisX, y0);
      ctx.lineTo(symAxisX, y1);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#ec4899";
      ctx.font = `bold ${12 * k}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("🪞 대칭축", symAxisX, y0 + 180 * k);
      ctx.textAlign = "start";
      // 축 이동 손잡이 (동그라미) — 축 위에 점을 찍는 것과 겹치지 않게 손잡이로만 이동
      ctx.beginPath();
      ctx.arc(symAxisX, y0 + 205 * k, 8 * k, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = "#ec4899";
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();
    }
    if (tool === "draw" && symMode === "point" && symCenter) {
      ctx.save();
      ctx.strokeStyle = "#7c3aed";
      ctx.fillStyle = "#7c3aed";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.arc(symCenter.x, symCenter.y, 5 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(symCenter.x - 12 * k, symCenter.y);
      ctx.lineTo(symCenter.x + 12 * k, symCenter.y);
      ctx.moveTo(symCenter.x, symCenter.y - 12 * k);
      ctx.lineTo(symCenter.x, symCenter.y + 12 * k);
      ctx.stroke();
      ctx.font = `bold ${12 * k}px sans-serif`;
      ctx.textAlign = "center";
      ctx.fillText("🔃 대칭의 중심 (잡아서 이동)", symCenter.x, symCenter.y - 18 * k);
      ctx.textAlign = "start";
      ctx.restore();
    }

    // 그리는 중 도형
    if (draft.length > 0) {
      const liveDraft = hoverPt && tool === "draw" ? [...draft, hoverPt] : draft;
      ctx.strokeStyle = "#0ea5e9";
      ctx.lineWidth = 2.5 * k;
      ctx.beginPath();
      ctx.moveTo(draft[0].x, draft[0].y);
      for (let i = 1; i < draft.length; i++) ctx.lineTo(draft[i].x, draft[i].y);
      if (hoverPt && tool === "draw") ctx.lineTo(hoverPt.x, hoverPt.y);
      ctx.stroke();
      for (const v of draft) {
        ctx.fillStyle = "#0ea5e9";
        ctx.beginPath();
        ctx.arc(v.x, v.y, 5 * k, 0, Math.PI * 2);
        ctx.fill();
      }
      if (draft.length >= 3) {
        ctx.strokeStyle = "#0ea5e9";
        ctx.lineWidth = 2 * k;
        ctx.beginPath();
        ctx.arc(draft[0].x, draft[0].y, 10 * k, 0, Math.PI * 2);
        ctx.stroke();
      }
      // 🪞/🔃 반대쪽 실시간 미리보기 (반투명) — "거울처럼 따라 그려지는" 경험
      if (tool === "draw" && symMode !== "none") {
        const map =
          symMode === "line" && symAxisX != null
            ? (q: Point) => ({ x: 2 * symAxisX - q.x, y: q.y })
            : symMode === "point" && symCenter
            ? (q: Point) => ({ x: 2 * symCenter.x - q.x, y: 2 * symCenter.y - q.y })
            : null;
        if (map) {
          const mp = liveDraft.map(map);
          ctx.save();
          ctx.setLineDash([6 * k, 5 * k]);
          ctx.strokeStyle = symMode === "line" ? "#ec489988" : "#7c3aed88";
          ctx.lineWidth = 2.5 * k;
          ctx.beginPath();
          ctx.moveTo(mp[0].x, mp[0].y);
          for (let i = 1; i < mp.length; i++) ctx.lineTo(mp[i].x, mp[i].y);
          ctx.stroke();
          for (const v of mp) {
            ctx.fillStyle = symMode === "line" ? "#ec489988" : "#7c3aed88";
            ctx.beginPath();
            ctx.arc(v.x, v.y, 4 * k, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.restore();
        }
      }
    }

    // 자르기 미리보기
    const dm = dragRef.current;
    if (tool === "cut" && dm.type === "cut") {
      const a = dm.start;
      const b = dm.current;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const ex = (dx / len) * 4000;
      const ey = (dy / len) * 4000;
      ctx.save();
      ctx.setLineDash([8 * k, 6 * k]);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.moveTo(a.x - ex, a.y - ey);
      ctx.lineTo(a.x + ex, a.y + ey);
      ctx.stroke();
      ctx.restore();
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 3.5 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.fillStyle = "#dc2626";
      [a, b].forEach((q) => {
        ctx.beginPath();
        ctx.arc(q.x, q.y, 6 * k, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    // 측정선
    const drawRuler = (a: Point, b: Point, color: string, active = false) => {
      const dist = Math.hypot(b.x - a.x, b.y - a.y) / GRID;
      ctx.strokeStyle = color;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = Math.hypot(dx, dy) || 1;
      const tx = -dy / L;
      const ty = dx / L;
      const t = 9 * k;
      [a, b].forEach((q) => {
        ctx.beginPath();
        ctx.moveTo(q.x - tx * t, q.y - ty * t);
        ctx.lineTo(q.x + tx * t, q.y + ty * t);
        ctx.stroke();
      });
      const steps = Math.floor(L / GRID);
      ctx.lineWidth = 1.5 * k;
      for (let i = 1; i <= steps; i++) {
        const r = (i * GRID) / L;
        const px = a.x + dx * r;
        const py = a.y + dy * r;
        const small = 4 * k;
        ctx.beginPath();
        ctx.moveTo(px - tx * small, py - ty * small);
        ctx.lineTo(px + tx * small, py + ty * small);
        ctx.stroke();
      }
      const mx = (a.x + b.x) / 2 + tx * 22 * k;
      const my = (a.y + b.y) / 2 + ty * 22 * k;
      const text = fmtLen(dist);
      const f = boardMode ? 22 : 18;
      ctx.font = `bold ${f * k}px sans-serif`;
      const tw = ctx.measureText(text).width;
      const padH = 8 * k;
      const boxH = (f + 8) * k;
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.strokeStyle = color;
      ctx.lineWidth = 2 * k;
      ctx.fillRect(mx - tw / 2 - padH, my - boxH / 2, tw + padH * 2, boxH);
      ctx.strokeRect(mx - tw / 2 - padH, my - boxH / 2, tw + padH * 2, boxH);
      ctx.fillStyle = "#0f172a";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, mx, my);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
      if (active) {
        [a, b].forEach((q) => {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(q.x, q.y, 8 * k, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = color;
          ctx.lineWidth = 2.5 * k;
          ctx.stroke();
        });
      }
    };
    for (const m of measurements)
      drawRuler(m.a, m.b, "#7c3aed", activeAux?.kind === "measure" && activeAux.id === m.id);
    if (tool === "measure" && dm.type === "measure") drawRuler(dm.start, dm.current, "#a855f7");

    // 가이드선
    const drawGuide = (a: Point, b: Point, color: string, active = false) => {
      ctx.save();
      ctx.setLineDash([12 * k, 8 * k]);
      ctx.strokeStyle = active ? "#2563eb" : color;
      ctx.lineWidth = (active ? 4 : 3) * k;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const L = Math.hypot(dx, dy) || 1;
      const ex = (dx / L) * 14 * k;
      const ey = (dy / L) * 14 * k;
      ctx.beginPath();
      ctx.moveTo(a.x - ex, a.y - ey);
      ctx.lineTo(b.x + ex, b.y + ey);
      ctx.stroke();
      ctx.restore();
      [a, b].forEach((q) => {
        if (active) {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(q.x, q.y, 8 * k, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = "#2563eb";
          ctx.lineWidth = 2.5 * k;
          ctx.stroke();
        } else {
          ctx.fillStyle = color;
          ctx.beginPath();
          ctx.arc(q.x, q.y, 5 * k, 0, Math.PI * 2);
          ctx.fill();
        }
      });
    };
    for (const g of guides) drawGuide(g.a, g.b, "#0f172a", activeAux?.kind === "guide" && activeAux.id === g.id);
    if (tool === "guide" && dm.type === "guide") drawGuide(dm.start, dm.current, "#475569");

    // 글상자(설명 메모) — 화면 크기 고정(k), 월드 앵커. 편집 중인 것은 textarea로 대체
    textBoxRef.current.clear();
    {
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      for (const t of texts) {
        const sc = t.scale ?? 1;
        const FS = 15 * labelScale * sc;
        const padX = 9 * sc * k;
        const padY = 7 * sc * k;
        const lh = FS * 1.4 * k;
        const lines = t.text.length ? t.text.split("\n") : [""];
        ctx.font = `600 ${FS * k}px sans-serif`;
        let maxw = 0;
        for (const ln of lines) maxw = Math.max(maxw, ctx.measureText(ln || " ").width);
        const boxW = maxw + padX * 2;
        const boxH = lines.length * lh + padY * 2;
        textBoxRef.current.set(t.id, { x: t.x, y: t.y, w: boxW, h: boxH });
        if (t.id === editingTextId) continue; // 편집 중이면 textarea가 보여줌
        ctx.fillStyle = "rgba(254,249,231,0.97)";
        ctx.fillRect(t.x, t.y, boxW, boxH);
        ctx.strokeStyle = t.id === activeTextId ? "#f59e0b" : "#fcd34d";
        ctx.lineWidth = (t.id === activeTextId ? 2.5 : 1.4) * k;
        ctx.strokeRect(t.x, t.y, boxW, boxH);
        ctx.fillStyle = t.color;
        lines.forEach((ln, i) => ctx.fillText(ln, t.x + padX, t.y + padY + i * lh));
        // 선택된 글상자: 오른쪽 아래 크기 조절 손잡이 + 이동 안내
        if (t.id === activeTextId) {
          const hs = 13 * k; // 손잡이 크기
          // 오른쪽 아래 모서리에 중심을 둠(절반은 상자 밖) — 본문 글자를 가리지 않게
          const hx = t.x + boxW - hs / 2;
          const hy = t.y + boxH - hs / 2;
          ctx.fillStyle = "#f59e0b";
          ctx.beginPath();
          // 둥근 모서리 손잡이
          const r = 3 * k;
          ctx.moveTo(hx + r, hy);
          ctx.arcTo(hx + hs, hy, hx + hs, hy + hs, r);
          ctx.arcTo(hx + hs, hy + hs, hx, hy + hs, r);
          ctx.arcTo(hx, hy + hs, hx, hy, r);
          ctx.arcTo(hx, hy, hx + hs, hy, r);
          ctx.closePath();
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.6 * k;
          ctx.beginPath();
          ctx.moveTo(hx + hs * 0.28, hy + hs * 0.72);
          ctx.lineTo(hx + hs * 0.72, hy + hs * 0.28);
          ctx.moveTo(hx + hs * 0.5, hy + hs * 0.74);
          ctx.lineTo(hx + hs * 0.74, hy + hs * 0.5);
          ctx.stroke();
        }
      }
    }
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";

    }
    // 모눈 눈금 숫자 (화면 가장자리에 고정 = 자 느낌) — 무격자 모드에서는 숨김
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (showGrid) {
      ctx.fillStyle = "#94a3b8";
      ctx.font = `bold ${boardMode ? 14 : 12}px sans-serif`;
      ctx.textBaseline = "top";
      for (let x = bx0; x <= x1; x += GRID * 5) {
        const sx = x * camera.scale + camera.tx;
        if (sx >= 16 && sx <= cw - 4) ctx.fillText(`${Math.round(x / GRID)}`, sx + 3, 3);
      }
      ctx.textBaseline = "alphabetic";
      for (let y = by0; y <= y1; y += GRID * 5) {
        const sy = y * camera.scale + camera.ty;
        if (sy >= 14 && sy <= ch - 4) ctx.fillText(`${Math.round(y / GRID)}`, 4, sy + 4);
      }
    }
  }, [shapes, draft, hoverPt, selectedIds, inspectId, mergeFirstId, tool, cam, size, measurements, guides, texts, editingTextId, activeTextId, boardMode, activeAux, showAreaBadge, gridCountMode, showGrid, showAngles, showEdgeLen, showSymmetry, symMode, symAxisX, symCenter, labelScale, piMode, lessonReference, quiz, lesson, corrActive, corr, corrList, corrTab, corrIdx, symGame, symDemo, sheet, sheetKey]);

  // 선대칭도형의 대칭축을 도형 폭보다 조금 더 길게 점선으로 그림
  // 🔎 대칭 찾기 게임: 고른 도형 ✓, 그은 선, 찍은 점, 정답 공개
  // 📝 학습지 카드: 종이 학습지와 같은 모양 (번호·이름 / 대칭축 __개 / 선대칭도형·점대칭도형 알약)
  function drawSheetCards(ctx: CanvasRenderingContext2D, k: number) {
    const st = sheet;
    if (!st) return;
    const G = GRID;
    const truth = st.ids.map((id) => {
      const sh = shapes.find((x) => x.id === id);
      const info = sh ? symmetryInfo(sh.points) : null;
      return { axes: info?.axisAngles.length ?? 0, point: !!info?.pointSym };
    });
    const rr = (r: SheetCell, rad: number) => {
      ctx.beginPath();
      ctx.roundRect(r.x, r.y, r.w, r.h, rad);
    };
    st.cells.forEach((c, i) => {
      const a = st.ans[i];
      const t = truth[i];
      const focus = st.focus === i;
      ctx.save();
      ctx.shadowColor = "rgba(15,23,42,0.10)";
      ctx.shadowBlur = 12 * k;
      ctx.shadowOffsetY = 3 * k;
      rr(c, 0.35 * G);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.restore();
      rr(c, 0.35 * G);
      ctx.strokeStyle = focus ? "#6366f1" : a.checked ? (a.correct ? "#22c55e" : "#f43f5e") : "#cbd5e1";
      ctx.lineWidth = (focus ? 3.5 : a.checked ? 2.5 : 1.5) * k;
      ctx.stroke();
      const fs = 0.4 * G;
      // 번호(동그라미) · 이름
      ctx.beginPath();
      ctx.arc(c.x + 0.55 * G, c.y + 0.55 * G, 0.3 * G, 0, Math.PI * 2);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 0.05 * G;
      ctx.stroke();
      ctx.fillStyle = "#0f172a";
      ctx.font = `bold ${fs}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(i + 1), c.x + 0.55 * G, c.y + 0.57 * G);
      ctx.textAlign = "left";
      ctx.fillStyle = "#334155";
      ctx.fillText(SHEET_DEFS[i].name, c.x + 1.0 * G, c.y + 0.57 * G);
      // 대칭축 __개 (정답 보기면 초록으로 정답)
      ctx.textAlign = "right";
      const cnt = st.showAll ? String(t.axes) : a.count == null ? "__" : String(a.count);
      ctx.fillStyle = st.showAll ? "#16a34a" : a.checked && a.line && t.axes > 0 ? (a.count === t.axes ? "#16a34a" : "#dc2626") : "#334155";
      ctx.font = `bold ${fs * 0.9}px sans-serif`;
      ctx.fillText(`대칭축 ${cnt}개`, c.x + c.w - 0.35 * G, c.y + 0.57 * G);
      // 알약 두 개 — 고른 것은 '동그라미' (종이에 ○ 하듯)
      const pl = sheetPills(c);
      const pill = (r: SheetCell, label: string, picked: boolean, truthYes: boolean) => {
        rr(r, r.h / 2);
        ctx.fillStyle = picked ? "#eef2ff" : "#f8fafc";
        ctx.fill();
        ctx.strokeStyle = "#94a3b8";
        ctx.lineWidth = 0.035 * G;
        ctx.stroke();
        ctx.fillStyle = "#1e293b";
        ctx.font = `bold ${fs * 0.82}px sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(label, r.x + r.w / 2, r.y + r.h / 2 + 0.02 * G);
        const ring = (col: string, dash: number[]) => {
          ctx.save();
          ctx.setLineDash(dash);
          ctx.strokeStyle = col;
          ctx.lineWidth = 0.08 * G;
          ctx.beginPath();
          ctx.ellipse(r.x + r.w / 2, r.y + r.h / 2, r.w / 2 + 0.14 * G, r.h / 2 + 0.16 * G, -0.04, 0, Math.PI * 2);
          ctx.stroke();
          ctx.restore();
        };
        if (st.showAll) {
          if (truthYes) ring("#16a34a", []);
        } else if (a.checked) {
          if (picked) ring(truthYes ? "#16a34a" : "#dc2626", []);
          else if (truthYes) ring("#f59e0b", [0.18 * G, 0.12 * G]);
        } else if (picked) ring("#4f46e5", []);
      };
      pill(pl.line, "선대칭도형", a.line, t.axes > 0);
      pill(pl.point, "점대칭도형", a.point, t.point);
      // 채점 배지
      if (a.checked) {
        const bx = c.x + c.w - 0.05 * G;
        const by = c.y + 0.05 * G;
        ctx.beginPath();
        ctx.arc(bx, by, 0.36 * G, 0, Math.PI * 2);
        ctx.fillStyle = a.correct ? "#16a34a" : "#e11d48";
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = `bold ${fs}px sans-serif`;
        ctx.textAlign = "center";
        ctx.fillText(a.correct ? "✓" : "✗", bx, by + 0.02 * G);
      }
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    });
  }
  // 📝 학습지 위에 그은 선 · 찍은 점 · 정답 표시
  function drawSheetOverlay(ctx: CanvasRenderingContext2D, k: number) {
    const st = sheet;
    if (!st) return;
    const G = GRID;
    st.ids.forEach((id, i) => {
      const sh = shapes.find((x) => x.id === id);
      if (!sh) return;
      const a = st.ans[i];
      const info = symmetryInfo(sh.points);
      const ctr = info.center;
      const half = Math.max(...sh.points.map((q) => Math.hypot(q.x - ctr.x, q.y - ctr.y))) * 1.12;
      const axisLine = (ang: number, col: string, dash: number[]) => {
        ctx.save();
        ctx.setLineDash(dash);
        ctx.strokeStyle = col;
        ctx.lineWidth = 3 * k;
        ctx.beginPath();
        ctx.moveTo(ctr.x - Math.cos(ang) * half, ctr.y - Math.sin(ang) * half);
        ctx.lineTo(ctr.x + Math.cos(ang) * half, ctr.y + Math.sin(ang) * half);
        ctx.stroke();
        ctx.restore();
      };
      // 아이가 그은 선 (채점 뒤 맞은 선은 정답 축으로 바꿔 그림)
      a.lines.forEach((ln, li) => {
        const wrong = a.checked && a.wrong.includes(li);
        if (a.checked && !wrong) return;
        ctx.save();
        ctx.globalAlpha = wrong ? 0.65 : 1;
        ctx.strokeStyle = wrong ? "#dc2626" : "#0f172a";
        ctx.lineWidth = 3 * k;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(ln.a.x, ln.a.y);
        ctx.lineTo(ln.b.x, ln.b.y);
        ctx.stroke();
        ctx.restore();
      });
      if (st.showAll) info.axisAngles.forEach((ang) => axisLine(ang, "#ec4899", [9 * k, 6 * k]));
      else if (a.checked) {
        info.axisAngles.forEach((ang, ai) => {
          if (a.line && a.found.includes(ai)) axisLine(ang, "#ec4899", [9 * k, 6 * k]);
          else axisLine(ang, "#f59e0b", [5 * k, 5 * k]);
        });
      }
      // 찍은 대칭의 중심 (종이처럼 ●)
      if (a.center) {
        const good = Math.hypot(a.center.x - ctr.x, a.center.y - ctr.y) < G * 0.45;
        ctx.beginPath();
        ctx.arc(a.center.x, a.center.y, 6 * k, 0, Math.PI * 2);
        ctx.fillStyle = a.checked ? (good && info.pointSym ? "#16a34a" : "#dc2626") : "#0f172a";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 * k;
        ctx.stroke();
      }
      if (info.pointSym && (st.showAll || a.checked)) {
        ctx.beginPath();
        ctx.arc(ctr.x, ctr.y, 11 * k, 0, Math.PI * 2);
        ctx.strokeStyle = "#7c3aed";
        ctx.lineWidth = 2.5 * k;
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ctr.x - 8 * k, ctr.y);
        ctx.lineTo(ctr.x + 8 * k, ctr.y);
        ctx.moveTo(ctr.x, ctr.y - 8 * k);
        ctx.lineTo(ctr.x, ctr.y + 8 * k);
        ctx.stroke();
      }
    });
    const dm = dragRef.current;
    if (dm.type === "symLine") {
      ctx.save();
      ctx.setLineDash([6 * k, 5 * k]);
      ctx.strokeStyle = "#334155";
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.moveTo(dm.start.x, dm.start.y);
      ctx.lineTo(dm.current.x, dm.current.y);
      ctx.stroke();
      ctx.restore();
    }
  }

  // 🎬 대칭 실험실 그리기 — 접기(선대칭) · 180° 돌리기(점대칭) · 밀기·돌리기·뒤집기(합동)
  function drawSymDemo(ctx: CanvasRenderingContext2D, k: number) {
    const d = symDemo;
    if (!d) return;
    const A = d.A;
    const c = polygonCentroid(A);
    const e = d.t; // 재생 중 부드러운 가감속은 애니메이션 시계에서 처리 → 슬라이더 위치 = 접힌/돌린 정도
    const done = d.t >= 0.999;
    const match = demoMatch(d);
    const reveal = done && match;
    const pr = demoPairs(d);
    const poly = (pts: Point[], fill: string | null, stroke: string, o: { dash?: number[]; lw?: number; alpha?: number } = {}) => {
      if (pts.length < 2) return;
      ctx.save();
      ctx.beginPath();
      pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      if (fill) {
        ctx.globalAlpha = o.alpha ?? 1;
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.globalAlpha = 1;
      }
      ctx.shadowColor = "transparent";
      ctx.setLineDash(o.dash ?? []);
      ctx.lineJoin = "round";
      ctx.strokeStyle = stroke;
      ctx.lineWidth = (o.lw ?? 2.5) * k;
      ctx.stroke();
      ctx.restore();
    };
    const pill = (p: Point, text: string, bg: string, fg = "#ffffff") => {
      ctx.save();
      ctx.font = `bold ${15 * k}px sans-serif`;
      const w = ctx.measureText(text).width;
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(p.x - w / 2 - 6 * k, p.y - 11 * k, w + 12 * k, 22 * k, 11 * k);
      ctx.fill();
      if (bg === "#ffffff") {
        ctx.strokeStyle = "#cbd5e1";
        ctx.lineWidth = 1.2 * k;
        ctx.stroke();
      }
      ctx.fillStyle = fg;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, p.x, p.y + 1 * k);
      ctx.restore();
    };
    const dot = (p: Point, col: string, r = 5.5) => {
      ctx.beginPath();
      ctx.arc(p.x, p.y, r * k, 0, Math.PI * 2);
      ctx.fillStyle = col;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    };
    const away = (p: Point, from: Point, dist: number): Point => {
      const dx = p.x - from.x;
      const dy = p.y - from.y;
      const L = Math.hypot(dx, dy) || 1;
      return { x: p.x + (dx / L) * dist * k, y: p.y + (dy / L) * dist * k };
    };
    const connector = (a: Point, b: Point, col: string) => {
      ctx.save();
      ctx.setLineDash([7 * k, 5 * k]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4 * k;
      ctx.beginPath();
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();
      ctx.restore();
    };
    const lift = (on: boolean) => {
      // 종이를 들어 올린 듯한 그림자
      const h = Math.sin(Math.PI * Math.min(1, Math.max(0, e)));
      ctx.shadowColor = on && h > 0.01 ? "rgba(15,23,42,0.28)" : "transparent";
      ctx.shadowBlur = 22 * k * h;
      ctx.shadowOffsetY = 8 * k * h;
    };
    if (d.kind === "line") {
      const L = demoFoldLines(A)[d.axisIdx] ?? demoFoldLines(A)[0];
      const u = { x: Math.cos(L.ang), y: Math.sin(L.ang) };
      const nv = { x: -u.y, y: u.x };
      const keep = clipHalfPlane(A, c, nv, 1);
      const mov = clipHalfPlane(A, c, nv, -1);
      const cs = Math.cos(Math.PI * e);
      const fold = (p: Point): Point => {
        const dx = p.x - c.x;
        const dy = p.y - c.y;
        const a = dx * u.x + dy * u.y;
        const b = (dx * nv.x + dy * nv.y) * cs;
        return { x: c.x + a * u.x + b * nv.x, y: c.y + a * u.y + b * nv.y };
      };
      if (d.t > 0.001) poly(mov, "#e2e8f0", "#94a3b8", { dash: [6 * k, 5 * k], lw: 2, alpha: 0.35 }); // 접기 전 자리
      poly(keep, d.color, "#475569", { alpha: 0.9 });
      ctx.save();
      lift(true);
      ctx.beginPath();
      mov.map(fold).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.globalAlpha = cs >= 0 ? 0.92 : 0.6; // 뒷면이 보이면 반투명 → 아래와 겹치는지 보임
      ctx.fillStyle = d.color;
      ctx.fill();
      if (cs < 0) {
        ctx.globalAlpha = 0.25;
        ctx.fillStyle = "#ffffff";
        ctx.fill();
      }
      ctx.restore();
      poly(mov.map(fold), null, done && !match ? "#dc2626" : "#475569", { dash: done && !match ? [8 * k, 5 * k] : [], lw: done && !match ? 3 : 2.5 });
      // 접는 선 / 대칭축
      const proj = A.map((q) => (q.x - c.x) * u.x + (q.y - c.y) * u.y);
      const lo = Math.min(...proj) - 34 * k;
      const hi = Math.max(...proj) + 34 * k;
      const a0 = { x: c.x + u.x * lo, y: c.y + u.y * lo };
      const a1 = { x: c.x + u.x * hi, y: c.y + u.y * hi };
      ctx.save();
      ctx.setLineDash([10 * k, 7 * k]);
      ctx.strokeStyle = reveal ? "#ec4899" : "#64748b";
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.moveTo(a0.x, a0.y);
      ctx.lineTo(a1.x, a1.y);
      ctx.stroke();
      ctx.restore();
      // 이름표는 선 끝의 '옆'에 (위아래로 공간을 더 쓰지 않게)
      const tagAt = u.y > 0.3 ? a0 : u.y < -0.3 ? a1 : u.x > 0 ? a1 : a0;
      const sideDir = nv.x >= 0 ? 1 : -1;
      const tagText = reveal ? "대칭축" : "접는 선";
      ctx.font = `bold ${15 * k}px sans-serif`;
      const tw = ctx.measureText(tagText).width / 2 + 30 * k;
      pill({ x: tagAt.x + nv.x * sideDir * tw, y: tagAt.y + nv.y * sideDir * tw + 10 * k }, tagText, reveal ? "#ec4899" : "#64748b");
      // 꼭짓점
      const side = (p: Point) => (p.x - c.x) * nv.x + (p.y - c.y) * nv.y;
      if (reveal) {
        A.forEach((p, i) => {
          const j = pr.partner[i];
          if (j > i && side(p) > 1e-6) connector(p, A[j], pr.color[i]);
          if (j > i && side(p) < -1e-6) connector(A[j], p, pr.color[i]);
        });
      }
      A.forEach((p, i) => {
        const moving = side(p) < -1e-6;
        if (reveal && moving) {
          // 접기 전 자리(빈 동그라미) — 대응점을 이은 선분의 끝
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5 * k, 0, Math.PI * 2);
          ctx.fillStyle = "#ffffff";
          ctx.fill();
          ctx.strokeStyle = pr.color[i];
          ctx.lineWidth = 2.2 * k;
          ctx.stroke();
        }
        const pos = moving ? fold(p) : p;
        dot(pos, reveal ? pr.color[i] : moving ? "#7c3aed" : "#334155");
      });
      A.forEach((p, i) => {
        const moving = side(p) < -1e-6;
        if (reveal) {
          if (moving) return; // 접힌 점은 짝의 자리에 겹쳐 있음
          const j = pr.partner[i];
          pill(away(p, c, 24), j === i || j < 0 ? pr.names[i] : `${pr.names[i]}↔${pr.names[j]}`, pr.color[i]);
          return;
        }
        const pos = moving ? fold(p) : p;
        pill(away(pos, c, moving && done ? 44 : 22), pr.names[i], "#ffffff", moving ? "#7c3aed" : "#0f172a");
      });
      return;
    }

    if (d.kind === "point") {
      const ang = Math.PI * e;
      const co = Math.cos(ang);
      const si = Math.sin(ang);
      const rot = (p: Point): Point => ({ x: c.x + (p.x - c.x) * co - (p.y - c.y) * si, y: c.y + (p.x - c.x) * si + (p.y - c.y) * co });
      poly(A, d.color, "#475569", { alpha: 0.9 });
      if (reveal) {
        A.forEach((p, i) => {
          const j = pr.partner[i];
          if (j > i) connector(p, A[j], pr.color[i]);
        });
      }
      // 투명 종이에 따라 그린 도형 — 핀(대칭의 중심)을 꽂고 돌림
      ctx.save();
      lift(true);
      ctx.beginPath();
      A.map(rot).forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
      ctx.closePath();
      ctx.fillStyle = "rgba(196,181,253,0.38)";
      ctx.fill();
      ctx.restore();
      poly(A.map(rot), null, done && !match ? "#dc2626" : "#7c3aed", { dash: done && !match ? [8 * k, 5 * k] : [], lw: 3 });
      // 돌린 각도 호
      if (d.t > 0.001) {
        ctx.save();
        ctx.strokeStyle = "#7c3aed";
        ctx.lineWidth = 3 * k;
        ctx.beginPath();
        ctx.arc(c.x, c.y, 34 * k, -Math.PI / 2, -Math.PI / 2 + ang);
        ctx.stroke();
        const ex = { x: c.x + Math.cos(-Math.PI / 2 + ang) * 34 * k, y: c.y + Math.sin(-Math.PI / 2 + ang) * 34 * k };
        ctx.fillStyle = "#7c3aed";
        ctx.beginPath();
        ctx.arc(ex.x, ex.y, 4.5 * k, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
        pill({ x: c.x + 62 * k, y: c.y - 30 * k }, `${Math.round(180 * e)}°`, "#7c3aed");
      }
      // 핀
      ctx.beginPath();
      ctx.arc(c.x, c.y, 8 * k, 0, Math.PI * 2);
      ctx.fillStyle = reveal ? "#7c3aed" : "#334155";
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();
      pill({ x: c.x, y: c.y + 26 * k }, reveal ? "대칭의 중심" : "📌 핀", reveal ? "#7c3aed" : "#334155");
      A.forEach((p, i) => dot(p, reveal ? pr.color[i] : "#334155"));
      if (!reveal && d.t > 0.03) A.forEach((p) => dot(rot(p), "#7c3aed", 4.5));
      A.forEach((p, i) => {
        if (reveal) {
          const j = pr.partner[i];
          pill(away(p, c, 24), j >= 0 ? `${pr.names[i]}↔${pr.names[j]}` : pr.names[i], pr.color[i]);
          return;
        }
        pill(away(p, c, 22), pr.names[i], "#ffffff", "#0f172a");
        if (d.t > 0.03) pill(away(rot(p), c, 46), pr.names[i], "#ffffff", "#7c3aed");
      });
      return;
    }

    // 합동 — 밀기·돌리기·뒤집기로 포개기
    if (!d.cong) return;
    const B0 = congPose(A, d.cong, 0);
    const B = congPose(A, d.cong, d.t);
    const cB = polygonCentroid(B);
    if (d.t > 0.001) poly(B0, "#e2e8f0", "#94a3b8", { dash: [6 * k, 5 * k], lw: 2, alpha: 0.35 }); // 처음 자리
    poly(A, d.color, "#475569", { alpha: 0.9 });
    ctx.save();
    lift(d.t > 0.001 && d.t < 0.999);
    ctx.beginPath();
    B.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath();
    ctx.fillStyle = "rgba(196,181,253,0.55)";
    ctx.fill();
    ctx.restore();
    poly(B, null, done && !match ? "#dc2626" : "#7c3aed", { dash: done && !match ? [8 * k, 5 * k] : [], lw: 3 });
    A.forEach((p, i) => dot(p, reveal ? pr.color[i] : "#334155"));
    if (!reveal) B.forEach((p) => dot(p, "#7c3aed", 4.5));
    A.forEach((p, i) => {
      if (reveal) {
        pill(away(p, c, 24), `${pr.names[i]}↔${pr.namesB[i]}`, pr.color[i]);
        return;
      }
      pill(away(p, c, 22), pr.names[i], "#ffffff", "#0f172a");
      pill(away(B[i], cB, done ? 46 : 22), pr.namesB[i], "#ffffff", "#7c3aed");
    });
  }

  function drawSymGame(ctx: CanvasRenderingContext2D, k: number) {
    if (!symGame) return;
    const task = symGame.tasks[symGame.index];
    if (!task) return;
    const done = symGame.status === "done";
    const gShapes = symGame.shapeIds.map((id) => shapes.find((s) => s.id === id)).filter((s): s is Shape => !!s);
    const badge = (x: number, y: number, bg: string, text: string) => {
      ctx.beginPath();
      ctx.arc(x, y, 15 * k, 0, Math.PI * 2);
      ctx.fillStyle = bg;
      ctx.fill();
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 3 * k;
      ctx.stroke();
      ctx.fillStyle = "#ffffff";
      ctx.font = `bold ${17 * k}px sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y + 1 * k);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    };
    const nameTag = (s: Shape, text: string) => {
      const bb = boundsOf(s.points);
      ctx.font = `bold ${13 * k}px sans-serif`;
      const w = ctx.measureText(text).width;
      const x = (bb.minX + bb.maxX) / 2;
      const y = bb.maxY + 20 * k;
      ctx.fillStyle = "rgba(15,23,42,0.85)";
      ctx.beginPath();
      ctx.roundRect(x - w / 2 - 7 * k, y - 11 * k, w + 14 * k, 22 * k, 11 * k);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    };
    const longLine = (c: Point, ang: number, half: number, col: string, dash: number[]) => {
      ctx.save();
      ctx.setLineDash(dash);
      ctx.strokeStyle = col;
      ctx.lineWidth = 3 * k;
      ctx.beginPath();
      ctx.moveTo(c.x - Math.cos(ang) * half, c.y - Math.sin(ang) * half);
      ctx.lineTo(c.x + Math.cos(ang) * half, c.y + Math.sin(ang) * half);
      ctx.stroke();
      ctx.restore();
    };
    const centerMark = (c: Point, col: string) => {
      ctx.beginPath();
      ctx.arc(c.x, c.y, 13 * k, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.5 * k;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c.x - 9 * k, c.y);
      ctx.lineTo(c.x + 9 * k, c.y);
      ctx.moveTo(c.x, c.y - 9 * k);
      ctx.lineTo(c.x, c.y + 9 * k);
      ctx.stroke();
    };

    if (task.kind === "pick") {
      for (const s of gShapes) {
        const bb = boundsOf(s.points);
        const bx = bb.maxX + 6 * k;
        const by = bb.minY - 6 * k;
        const picked = symGame.picked.includes(s.id);
        if (!done) {
          if (picked) {
            ctx.save();
            ctx.strokeStyle = "#4f46e5";
            ctx.lineWidth = 4 * k;
            ctx.setLineDash([8 * k, 5 * k]);
            ctx.strokeRect(bb.minX - 10 * k, bb.minY - 10 * k, bb.maxX - bb.minX + 20 * k, bb.maxY - bb.minY + 20 * k);
            ctx.restore();
            badge(bx, by, "#4f46e5", "✓");
          }
          continue;
        }
        const info = symmetryInfo(s.points);
        const yes = task.target === "line" ? info.axisAngles.length > 0 : info.pointSym;
        if (picked && yes) badge(bx, by, "#16a34a", "✓");
        else if (picked && !yes) badge(bx, by, "#dc2626", "✗");
        else if (!picked && yes) badge(bx, by, "#f59e0b", "!");
        const li = symGame.tasks[symGame.index].kind === "pick" ? (task.items[gShapes.indexOf(s)] ?? -1) : -1;
        const nm = li >= 0 ? SYM_LIB[li].name : "";
        nameTag(s, `${nm} · ${task.target === "line" ? (info.axisAngles.length ? `축 ${info.axisAngles.length}개` : "선대칭 ✗") : info.pointSym ? "점대칭 ○" : "점대칭 ✗"}`);
      }
      return;
    }

    const s = gShapes[0];
    if (!s) return;
    const info = symmetryInfo(s.points);
    const c = info.center;
    const half = Math.max(...s.points.map((q) => Math.hypot(q.x - c.x, q.y - c.y))) * 1.3 + 20 * k;

    if (task.kind === "axis") {
      // 그은 선: 맞으면 대칭축 전체 길이로(분홍), 틀리면 그은 그대로(빨강, 흐리게)
      for (const ln of symGame.lines) {
        if (ln.ok) continue;
        ctx.save();
        ctx.globalAlpha = 0.55;
        ctx.strokeStyle = "#dc2626";
        ctx.lineWidth = 3 * k;
        ctx.beginPath();
        ctx.moveTo(ln.a.x, ln.a.y);
        ctx.lineTo(ln.b.x, ln.b.y);
        ctx.stroke();
        ctx.restore();
      }
      symGame.found.forEach((ai) => longLine(c, info.axisAngles[ai], half, "#ec4899", [10 * k, 6 * k]));
      if (done) {
        info.axisAngles.forEach((ang, ai) => {
          if (!symGame.found.includes(ai)) longLine(c, ang, half, "#f59e0b", [5 * k, 5 * k]);
        });
      }
      const dm = dragRef.current;
      if (dm.type === "symLine") {
        ctx.save();
        ctx.setLineDash([6 * k, 5 * k]);
        ctx.strokeStyle = "#334155";
        ctx.lineWidth = 3 * k;
        ctx.beginPath();
        ctx.moveTo(dm.start.x, dm.start.y);
        ctx.lineTo(dm.current.x, dm.current.y);
        ctx.stroke();
        ctx.restore();
      }
      return;
    }

    // 대칭의 중심 찾기
    const misses = symGame.taps.filter((t) => !t.ok);
    if (misses.length >= 1 || done) {
      // 힌트(단계적): 1번 틀리면 대응점끼리 이은 점선 1개 → 2번 틀리면 2개(만나는 점이 중심)
      const n = s.points.length;
      const want = done ? 2 : Math.min(2, misses.length);
      const pairs: [number, number][] = [];
      for (let i = 0; i < n && pairs.length < want; i++) {
        const j = nearestIndex(s.points, { x: 2 * c.x - s.points[i].x, y: 2 * c.y - s.points[i].y });
        if (j > i) pairs.push([i, j]);
      }
      ctx.save();
      ctx.setLineDash([6 * k, 5 * k]);
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 2.4 * k;
      for (const [i, j] of pairs) {
        ctx.beginPath();
        ctx.moveTo(s.points[i].x, s.points[i].y);
        ctx.lineTo(s.points[j].x, s.points[j].y);
        ctx.stroke();
      }
      ctx.restore();
    }
    for (const t of misses) {
      ctx.strokeStyle = "#dc2626";
      ctx.lineWidth = 3.5 * k;
      ctx.beginPath();
      ctx.moveTo(t.p.x - 8 * k, t.p.y - 8 * k);
      ctx.lineTo(t.p.x + 8 * k, t.p.y + 8 * k);
      ctx.moveTo(t.p.x + 8 * k, t.p.y - 8 * k);
      ctx.lineTo(t.p.x - 8 * k, t.p.y + 8 * k);
      ctx.stroke();
    }
    if (done) centerMark(c, "#7c3aed");
  }

  // 🔍 대응점·대응변·대응각 그리기 — 짝마다 같은 색, 꼭짓점에 ㄱㄴㄷ 이름표
  function drawCorrespondence(ctx: CanvasRenderingContext2D, k: number) {
    if (!corr) return;
    const c = corr;
    const n = c.A.length;
    const shown = corrIdx < 0 ? corrList.map((_, i) => i) : corrList[corrIdx] ? [corrIdx] : [];
    const colorOf = (idx: number) => CORR_COLORS[idx % CORR_COLORS.length];
    const angA = interiorAnglesDeg(c.A);
    const angB = interiorAnglesDeg(c.B);
    // 꼭짓점별 강조 색 (이름표 테두리에 사용)
    const hiA = new Map<number, string>();
    const hiB = new Map<number, string>();

    const pill = (text: string, x: number, y: number, bg: string) => {
      ctx.font = `bold ${12 * labelScale * k}px sans-serif`;
      const w = ctx.measureText(text).width;
      const h = 16 * labelScale * k;
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(x - w / 2 - 5 * k, y - h / 2, w + 10 * k, h, 5 * k);
      ctx.fill();
      ctx.fillStyle = "#ffffff";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text, x, y);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    };
    const tick = (p: Point, q: Point, col: string) => {
      // 선분 pq의 가운데에 '같은 길이' 눈금
      const mx = (p.x + q.x) / 2;
      const my = (p.y + q.y) / 2;
      const L = Math.hypot(q.x - p.x, q.y - p.y) || 1;
      const nx = -(q.y - p.y) / L;
      const ny = (q.x - p.x) / L;
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4 * k;
      ctx.beginPath();
      ctx.moveTo(mx - nx * 7 * k, my - ny * 7 * k);
      ctx.lineTo(mx + nx * 7 * k, my + ny * 7 * k);
      ctx.stroke();
    };
    const drawAngleWedge = (pts: Point[], i: number, deg: number, col: string) => {
      const m = pts.length;
      const cur = pts[i];
      const prev = pts[(i - 1 + m) % m];
      const next = pts[(i + 1) % m];
      const a1 = Math.atan2(prev.y - cur.y, prev.x - cur.x);
      const a2 = Math.atan2(next.y - cur.y, next.x - cur.x);
      const want = (deg * Math.PI) / 180;
      let s = (a2 - a1) % (Math.PI * 2);
      if (s < 0) s += Math.PI * 2;
      const ccw = Math.abs(s - want) > 0.02; // 증가 방향 호가 내각이 아니면 반대 방향
      const r = 26 * k;
      ctx.beginPath();
      ctx.moveTo(cur.x, cur.y);
      ctx.arc(cur.x, cur.y, r, a1, a2, ccw);
      ctx.closePath();
      ctx.fillStyle = col + "40";
      ctx.fill();
      ctx.strokeStyle = col;
      ctx.lineWidth = 2.4 * k;
      ctx.beginPath();
      ctx.arc(cur.x, cur.y, r, a1, a2, ccw);
      ctx.stroke();
      const mid = a1 + (ccw ? -1 : 1) * (want / 2);
      pill(fmtDeg(deg), cur.x + Math.cos(mid) * (r + 16 * k), cur.y + Math.sin(mid) * (r + 16 * k), col);
    };

    // 지금 기준인 대칭축 / 대칭의 중심을 또렷하게 (다른 축과 헷갈리지 않게)
    if (c.axis) {
      const { m, dir } = c.axis;
      const pts = c.kind === "pair" ? [...c.A, ...c.B] : c.A;
      const proj = pts.map((q) => (q.x - m.x) * dir.x + (q.y - m.y) * dir.y);
      const lo = Math.min(...proj) - 84 * k;
      const hi = Math.max(...proj) + 84 * k;
      const a0 = { x: m.x + dir.x * lo, y: m.y + dir.y * lo };
      const a1 = { x: m.x + dir.x * hi, y: m.y + dir.y * hi };
      ctx.save();
      ctx.lineCap = "round";
      // 도형 테두리를 지나는 곳(변 길이 이름표 자리)은 살짝 끊어 글자를 가리지 않게
      const gaps: [number, number][] = [];
      const shapesOn = c.kind === "pair" ? [c.A, c.B] : [c.src ?? c.A];
      for (const P of shapesOn) {
        const g = polygonCentroid(P);
        const tg = (g.x - m.x) * dir.x + (g.y - m.y) * dir.y;
        for (let i = 0; i < P.length; i++) {
          const p0 = P[i];
          const p1 = P[(i + 1) % P.length];
          const s0 = (p0.x - m.x) * -dir.y + (p0.y - m.y) * dir.x;
          const s1 = (p1.x - m.x) * -dir.y + (p1.y - m.y) * dir.x;
          if ((s0 > 1e-6 && s1 > 1e-6) || (s0 < -1e-6 && s1 < -1e-6) || Math.abs(s0 - s1) < 1e-9) continue;
          const u = s0 / (s0 - s1);
          if (u < 0.3 || u > 0.7) continue; // 변의 가운데쯤을 지날 때만(이름표 자리)
          const q = { x: p0.x + (p1.x - p0.x) * u, y: p0.y + (p1.y - p0.y) * u };
          const tq = (q.x - m.x) * dir.x + (q.y - m.y) * dir.y;
          gaps.push(tq > tg ? [tq - 8 * k, tq + 58 * k] : [tq - 58 * k, tq + 8 * k]);
        }
      }
      gaps.sort((x, y) => x[0] - y[0]);
      const segs: [number, number][] = [];
      let cur = lo;
      for (const [g0, g1] of gaps) {
        if (g0 > cur) segs.push([cur, Math.min(g0, hi)]);
        cur = Math.max(cur, g1);
      }
      if (cur < hi) segs.push([cur, hi]);
      ctx.strokeStyle = "rgba(255,255,255,0.95)";
      ctx.lineWidth = 8 * k;
      ctx.beginPath();
      for (const [t0, t1] of segs) {
        ctx.moveTo(m.x + dir.x * t0, m.y + dir.y * t0);
        ctx.lineTo(m.x + dir.x * t1, m.y + dir.y * t1);
      }
      ctx.stroke();
      ctx.strokeStyle = "#db2777";
      ctx.lineWidth = 4 * k;
      ctx.setLineDash([14 * k, 7 * k]);
      ctx.beginPath();
      for (const [t0, t1] of segs) {
        ctx.moveTo(m.x + dir.x * t0, m.y + dir.y * t0);
        ctx.lineTo(m.x + dir.x * t1, m.y + dir.y * t1);
      }
      ctx.stroke();
      ctx.restore();
      // '대칭축' 이름표: 위쪽 끝(가로면 오른쪽 끝)의 '옆'에 — 축 위 꼭짓점 이름표와 겹치지 않게
      const end = Math.abs(a0.y - a1.y) > 1e-6 ? (a0.y < a1.y ? a0 : a1) : a0.x > a1.x ? a0 : a1;
      let nx = -dir.y;
      let ny = dir.x;
      if (ny > 0.01 || (Math.abs(ny) <= 0.01 && nx < 0)) {
        nx = -nx;
        ny = -ny;
      }
      ctx.font = `bold ${12 * labelScale * k}px sans-serif`;
      const tw = ctx.measureText("대칭축").width;
      const off = tw / 2 + 16 * k;
      pill("대칭축", end.x + nx * off, end.y + ny * off, "#db2777");
    } else if (c.center) {
      const C = c.center;
      ctx.save();
      ctx.beginPath();
      ctx.arc(C.x, C.y, 13 * k, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.fill();
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 3 * k;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(C.x - 9 * k, C.y);
      ctx.lineTo(C.x + 9 * k, C.y);
      ctx.moveTo(C.x, C.y - 9 * k);
      ctx.lineTo(C.x, C.y + 9 * k);
      ctx.stroke();
      ctx.restore();
      pill("대칭의 중심", C.x, C.y + 26 * k, "#7c3aed");
    }

    ctx.save();
    for (const idx of shown) {
      const it = corrList[idx];
      const col = colorOf(idx);
      if (corrTab === "point") {
        const pa = c.A[it.a];
        const pb = c.B[it.b];
        hiA.set(it.a, col);
        hiB.set(it.b, col);
        if (it.self) {
          ctx.strokeStyle = col;
          ctx.lineWidth = 3 * k;
          ctx.beginPath();
          ctx.arc(pa.x, pa.y, 12 * k, 0, Math.PI * 2);
          ctx.stroke();
          if (c.extra?.[it.a] && c.axis && corrIdx >= 0) {
            // 대칭축이 변을 수직으로 똑같이 나눔: └ 표시 + 같은 길이 눈금 + 반쪽 길이
            const [e0, e1] = extraEnds(c, it.a);
            const P0 = c.A[e0];
            const P1 = c.A[e1];
            const L = Math.hypot(P1.x - pa.x, P1.y - pa.y) || 1;
            const ux = (P1.x - pa.x) / L;
            const uy = (P1.y - pa.y) / L;
            const g = polygonCentroid(c.src ?? c.A);
            let vx = -uy;
            let vy = ux;
            if ((g.x - pa.x) * vx + (g.y - pa.y) * vy < 0) {
              vx = -vx;
              vy = -vy;
            }
            const sq = 17 * k;
            ctx.strokeStyle = "#0f172a";
            ctx.lineWidth = 2 * k;
            ctx.beginPath();
            ctx.moveTo(pa.x + ux * sq, pa.y + uy * sq);
            ctx.lineTo(pa.x + ux * sq + vx * sq, pa.y + uy * sq + vy * sq);
            ctx.lineTo(pa.x + vx * sq, pa.y + vy * sq);
            ctx.stroke();
            tick(P0, pa, col);
            tick(pa, P1, col);
            const half = fmtLen(Math.hypot(P0.x - pa.x, P0.y - pa.y) / GRID);
            pill(half, (P0.x + pa.x) / 2 + vx * 16 * k, (P0.y + pa.y) / 2 + vy * 16 * k, col);
            pill(half, (P1.x + pa.x) / 2 + vx * 16 * k, (P1.y + pa.y) / 2 + vy * 16 * k, col);
          }
        } else {
          // 대응점을 이은 선분
          ctx.setLineDash([7 * k, 5 * k]);
          ctx.strokeStyle = col;
          ctx.lineWidth = 2.6 * k;
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
          ctx.setLineDash([]);
          // 성질 표시는 한 쌍씩 볼 때만 (전체 보기에서는 깔끔하게)
          if (corrIdx >= 0 && c.axis) {
            const { m, dir } = c.axis;
            const t = (pa.x - m.x) * dir.x + (pa.y - m.y) * dir.y;
            const F = { x: m.x + dir.x * t, y: m.y + dir.y * t }; // 대칭축과 만나는 점
            const vl = Math.hypot(pa.x - F.x, pa.y - F.y) || 1;
            const vx = (pa.x - F.x) / vl;
            const vy = (pa.y - F.y) / vl;
            const s = 10 * k;
            ctx.strokeStyle = "#0f172a";
            ctx.lineWidth = 2 * k;
            ctx.beginPath(); // 직각 표시 └
            ctx.moveTo(F.x + vx * s, F.y + vy * s);
            ctx.lineTo(F.x + vx * s + dir.x * s, F.y + vy * s + dir.y * s);
            ctx.lineTo(F.x + dir.x * s, F.y + dir.y * s);
            ctx.stroke();
            tick(pa, F, col);
            tick(F, pb, col);
            const half = fmtLen(vl / GRID);
            // 거리 표시는 도형 안쪽(무게중심)과 반대편으로 비켜서
            const gA = polygonCentroid(c.A);
            const sg = (gA.x - F.x) * dir.x + (gA.y - F.y) * dir.y > 0 ? -1 : 1;
            pill(half, (pa.x + F.x) / 2 + sg * dir.x * 18 * k, (pa.y + F.y) / 2 + sg * dir.y * 18 * k, col);
            pill(half, (pb.x + F.x) / 2 + sg * dir.x * 18 * k, (pb.y + F.y) / 2 + sg * dir.y * 18 * k, col);
          } else if (corrIdx >= 0 && c.center) {
            const C = c.center;
            tick(pa, C, col);
            tick(C, pb, col);
            const half = fmtLen(Math.hypot(pa.x - C.x, pa.y - C.y) / GRID);
            const L = Math.hypot(pb.x - pa.x, pb.y - pa.y) || 1;
            const nx = -(pb.y - pa.y) / L;
            const ny = (pb.x - pa.x) / L;
            pill(half, (pa.x + C.x) / 2 + nx * 16 * k, (pa.y + C.y) / 2 + ny * 16 * k, col);
            pill(half, (pb.x + C.x) / 2 + nx * 16 * k, (pb.y + C.y) / 2 + ny * 16 * k, col);
            ctx.fillStyle = "#7c3aed";
            ctx.beginPath();
            ctx.arc(C.x, C.y, 4 * k, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        for (const p of it.self ? [pa] : [pa, pb]) {
          ctx.fillStyle = col;
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 2 * k;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 7 * k, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (corrTab === "side") {
        const segs: [Point, Point][] = [[c.A[it.a], c.A[(it.a + 1) % n]]];
        if (!it.self) segs.push([c.B[it.b], c.B[(it.b + 1) % n]]);
        hiA.set(it.a, col).set((it.a + 1) % n, col);
        if (!it.self) hiB.set(it.b, col).set((it.b + 1) % n, col);
        for (const [p, q] of segs) {
          ctx.strokeStyle = col;
          ctx.lineWidth = 7 * k;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(p.x, p.y);
          ctx.lineTo(q.x, q.y);
          ctx.stroke();
          ctx.lineCap = "butt";
          pill(fmtLen(Math.hypot(q.x - p.x, q.y - p.y) / GRID), (p.x + q.x) / 2, (p.y + q.y) / 2, col);
        }
      } else {
        hiA.set(it.a, col);
        drawAngleWedge(c.A, it.a, angA[it.a], col);
        if (!it.self) {
          hiB.set(it.b, col);
          drawAngleWedge(c.B, it.b, angB[it.b], col);
        }
      }
    }
    // 꼭짓점 이름표 (두 도형이 겹치면 B 이름표를 더 바깥으로 비켜 줌)
    const drawLabels = (pts: Point[], labels: string[], hi: Map<number, string>, avoid: Point[], own = false) => {
      pts.forEach((_, i) => {
        let pos = own ? corrLabelAt(c, i, 22 * k) : corrLabelPos(pts, i, 22 * k);
        if (own && c.extra?.[i]) {
          // 축과 변이 만나는 점: 작은 점으로 표시
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, 4.5 * k, 0, Math.PI * 2);
          ctx.fillStyle = hi.get(i) ?? "#334155";
          ctx.fill();
          ctx.strokeStyle = "#ffffff";
          ctx.lineWidth = 1.5 * k;
          ctx.stroke();
        }
        if (avoid.some((q) => Math.hypot(q.x - pos.x, q.y - pos.y) < 18 * k)) pos = corrLabelPos(pts, i, 44 * k);
        const col = hi.get(i);
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, 11 * labelScale * k, 0, Math.PI * 2);
        ctx.fillStyle = col ?? "#ffffff";
        ctx.fill();
        ctx.strokeStyle = col ?? "#334155";
        ctx.lineWidth = 2 * k;
        ctx.stroke();
        ctx.fillStyle = col ? "#ffffff" : "#0f172a";
        ctx.font = `bold ${13 * labelScale * k}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(labels[i], pos.x, pos.y + 0.5 * k);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      });
    };
    const posA = c.A.map((_, i) => corrLabelAt(c, i, 22 * k));
    if (c.kind !== "pair") hiB.forEach((col, i) => hiA.set(i, col)); // 한 도형: 짝 꼭짓점도 같은 색
    drawLabels(c.A, c.labelsA, hiA, [], true);
    if (c.kind === "pair") drawLabels(c.B, c.labelsB, hiB, posA);
    ctx.restore();
  }

  function drawSymmetryAxes(
    ctx: CanvasRenderingContext2D,
    s: Shape,
    k: number,
    circleDef: { circle: number } | null,
    only?: "line" | "point"
  ) {
    const c = polygonCentroid(s.points);
    // 도형 바운딩 반지름 (표시 길이 결정) — 도형 밖까지 넉넉히 나가야 축이 눈에 띔
    const bbR = Math.max(...s.points.map((p) => Math.hypot(p.x - c.x, p.y - c.y))) * 1.3 + 14 * k;
    const drawLine = (angle: number) => {
      if (only === "point") return;
      const dx = Math.cos(angle) * bbR;
      const dy = Math.sin(angle) * bbR;
      // 흰 밑줄(casing) → 도형 색·배지 위에서도 또렷하게
      ctx.save();
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      ctx.lineWidth = 5.5 * k;
      ctx.beginPath();
      ctx.moveTo(c.x - dx, c.y - dy);
      ctx.lineTo(c.x + dx, c.y + dy);
      ctx.stroke();
      ctx.restore();
      ctx.beginPath();
      ctx.moveTo(c.x - dx, c.y - dy);
      ctx.lineTo(c.x + dx, c.y + dy);
      ctx.stroke();
    };
    ctx.save();
    ctx.setLineDash([9 * k, 6 * k]);
    ctx.strokeStyle = "#ec4899";
    ctx.lineWidth = 2.8 * k;
    let pointSym = false;
    if (circleDef) {
      // 원 — 대표 4개 대칭축(수직·수평·대각선 2) + 점대칭
      drawLine(0);
      drawLine(Math.PI / 2);
      drawLine(Math.PI / 4);
      drawLine(-Math.PI / 4);
      pointSym = true;
    } else if (s.points.length >= 3 && s.points.length < 20) {
      // 어떤 다각형이든(학생이 그린 도형 포함) 실제 대칭을 검사해 축을 그림
      const info = symmetryInfo(s.points);
      for (const ang of info.axisAngles) drawLine(ang);
      pointSym = info.pointSym;
    }
    // 🔃 점대칭이면 '대칭의 중심'을 표시 — 흰 배경 원 위에 보라 ✚, 라벨까지
    if (pointSym && only !== "line") {
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(c.x, c.y, 12 * k, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.95)";
      ctx.fill();
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 2 * k;
      ctx.stroke();
      ctx.fillStyle = "#7c3aed";
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3.5 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2.2 * k;
      ctx.beginPath();
      ctx.moveTo(c.x - 9 * k, c.y);
      ctx.lineTo(c.x + 9 * k, c.y);
      ctx.moveTo(c.x, c.y - 9 * k);
      ctx.lineTo(c.x, c.y + 9 * k);
      ctx.stroke();
      const lbl = "대칭의 중심";
      ctx.font = `bold ${11 * k}px sans-serif`;
      const lw = ctx.measureText(lbl).width;
      ctx.fillStyle = "rgba(255,255,255,0.92)";
      ctx.fillRect(c.x - lw / 2 - 4 * k, c.y + 15 * k, lw + 8 * k, 15 * k);
      ctx.fillStyle = "#7c3aed";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(lbl, c.x, c.y + 22.5 * k);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }
    ctx.restore();
  }
  function drawShape(
    ctx: CanvasRenderingContext2D,
    s: Shape,
    isSelected: boolean,
    isMergeFirst: boolean,
    k: number
  ) {
    if (s.points.length < 2) return;
    const isRef = !!s.isReference;
    // 원(defKind.circle)은 매끄러운 호로 렌더링 (다각형 근사 대신)
    const circleDef = typeof s.defKind === "object" && s.defKind !== null && "circle" in s.defKind ? s.defKind : null;
    // 곡선형 도형: 원이거나, 꼭짓점이 아주 많은 조각(원을 잘라 만든 반원 등)
    //   → 개별 꼭짓점 점·변 길이 라벨을 숨기고 매끄럽게 보이도록 처리
    const isCurvy = !!circleDef || s.points.length >= 20;
    if (circleDef) {
      const c = polygonCentroid(s.points);
      const R = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / s.points.length;
      ctx.beginPath();
      ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
      ctx.closePath();
    } else {
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
      ctx.closePath();
    }
    ctx.fillStyle = isMergeFirst ? "#f59e0b55" : isRef ? s.color + "22" : s.color + "55";
    ctx.fill();

    // 칸세기 모드: 어떤 도형이든 '꽉 찬 칸/걸친 칸'을 덮어 세기 쉽게 (넓이 어림)
    // 색칠은 도형 외곽선으로 클립해 '딱 도형만큼만' 칠해지도록 함
    const gcCells = gridCountMode && !isRef ? gridCountCells(s.points) : null;
    if (gcCells) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
      ctx.closePath();
      ctx.clip(); // 이후 칠·격자선은 도형 안쪽만 보임
      // 걸친 칸: 연한 색(도형 안쪽 부분만 칠해짐), 꽉 찬 칸: 진한 색
      ctx.fillStyle = s.color + "26";
      for (const c of gcCells.partial) ctx.fillRect(c.x, c.y, GRID, GRID);
      ctx.fillStyle = s.color + "66";
      for (const c of gcCells.full) ctx.fillRect(c.x, c.y, GRID, GRID);
      // 칸 격자선 (도형 안쪽만 보이도록 클립됨) — 세기 보조
      ctx.strokeStyle = s.color + "88";
      ctx.lineWidth = 1 * k;
      for (const c of gcCells.full) ctx.strokeRect(c.x, c.y, GRID, GRID);
      for (const c of gcCells.partial) ctx.strokeRect(c.x, c.y, GRID, GRID);
      ctx.restore();
    }

    // 격자 칸 채우기 시각화 (선택된 축평행 직각 다각형: 직사각형·ㄴ자·십자) — 넓이 = 칸 수
    const rectDims = !gridCountMode && isSelected && !isRef ? axisAlignedRect(s.points) : null;
    const cells = !gridCountMode && isSelected && !isRef ? gridCells(s.points) : null;
    let cellInfo: { cols: number; rows: number } | null = null;
    let cellCount: number | null = null;
    if (cells) {
      for (const c of cells) {
        const gi = Math.round(c.x / GRID);
        const gj = Math.round(c.y / GRID);
        ctx.fillStyle = (gi + gj) % 2 === 0 ? s.color + "33" : s.color + "1f";
        ctx.fillRect(c.x, c.y, GRID, GRID);
      }
      ctx.strokeStyle = s.color + "aa";
      ctx.lineWidth = 1 * k;
      for (const c of cells) ctx.strokeRect(c.x, c.y, GRID, GRID);
      cellCount = cells.length;
      if (rectDims) {
        const cols = Math.round(rectDims.w / GRID);
        const rows = Math.round(rectDims.h / GRID);
        if (cols * rows === cells.length) cellInfo = { cols, rows };
      }
    }

    if (s.ghosts && s.ghosts.length > 1) {
      ctx.save();
      ctx.setLineDash([7 * k, 5 * k]);
      ctx.strokeStyle = "rgba(15, 23, 42, 0.45)";
      ctx.lineWidth = 1.5 * k;
      for (const g of s.ghosts) {
        if (g.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(g[0].x, g[0].y);
        for (let i = 1; i < g.length; i++) ctx.lineTo(g[i].x, g[i].y);
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    ctx.beginPath();
    if (circleDef) {
      const c = polygonCentroid(s.points);
      const R = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / s.points.length;
      ctx.arc(c.x, c.y, R, 0, Math.PI * 2);
    } else {
      ctx.moveTo(s.points[0].x, s.points[0].y);
      for (let i = 1; i < s.points.length; i++) ctx.lineTo(s.points[i].x, s.points[i].y);
    }
    ctx.closePath();
    ctx.save();
    if (isRef) ctx.setLineDash([10 * k, 6 * k]);
    ctx.strokeStyle = isMergeFirst ? "#d97706" : isSelected ? "#0f172a" : isRef ? s.color + "cc" : s.color;
    ctx.lineWidth = (isMergeFirst || isSelected ? 3.5 : isRef ? 2 : 2.5) * k;
    ctx.stroke();
    ctx.restore();

    // 원본 박제 워터마크 라벨
    if (isRef) {
      ctx.font = `bold ${(boardMode ? 16 : 13) * k}px sans-serif`;
      ctx.fillStyle = "#64748b";
      ctx.textAlign = "center";
      const minY = Math.min(...s.points.map((p) => p.y));
      ctx.fillText(lesson?.refLabel ?? "💎 원본 (비교용)", polygonCentroid(s.points).x, minY - (lesson?.refLabel ? 44 : 12) * k);
      ctx.textAlign = "start";
    }

    // 원: 반지름 선 표시 + '반지름 Ncm' 라벨 (선택 시)
    if (isSelected && selectedIds.length === 1 && circleDef && !isRef) {
      const c = polygonCentroid(s.points);
      const R = s.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / s.points.length;
      ctx.save();
      ctx.setLineDash([6 * k, 4 * k]);
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.moveTo(c.x, c.y);
      ctx.lineTo(c.x + R, c.y);
      ctx.stroke();
      ctx.restore();
      // 중심점
      ctx.fillStyle = "#0f172a";
      ctx.beginPath();
      ctx.arc(c.x, c.y, 3 * k, 0, Math.PI * 2);
      ctx.fill();
      // 반지름 라벨
      const rText = fmtLen(R / GRID);
      const rf = (boardMode ? 16 : 13) * labelScale;
      ctx.font = `bold ${rf * k}px sans-serif`;
      const rtxt = `반지름 ${rText}`;
      const rw = ctx.measureText(rtxt).width;
      const rp = 5 * k;
      const rh = rf * k + 6 * k;
      const rlabX = c.x + R / 2;
      const rlabY = c.y - 12 * k;
      ctx.fillStyle = "rgba(255,255,255,0.96)";
      ctx.strokeStyle = "#0284c7";
      ctx.lineWidth = 1.4 * k;
      ctx.fillRect(rlabX - rw / 2 - rp, rlabY - rh / 2, rw + rp * 2, rh);
      ctx.strokeRect(rlabX - rw / 2 - rp, rlabY - rh / 2, rw + rp * 2, rh);
      ctx.fillStyle = "#075985";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(rtxt, rlabX, rlabY);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }

    // 마름모: 둘러싼 직사각형(두 변 = 두 대각선) + 두 대각선 표시
    //   → 마름모 넓이가 이 직사각형 넓이의 '절반'임을 눈으로 보여줌
    //   (넓이 모드가 켜진 단일 선택 마름모에서만)
    if (
      isSelected &&
      selectedIds.length === 1 &&
      s.defKind === "rhombus" &&
      s.points.length === 4 &&
      showAreaBadge &&
      !isRef
    ) {
      const c = polygonCentroid(s.points);
      const [p0, p1, p2, p3] = s.points;
      const d1x = p2.x - p0.x, d1y = p2.y - p0.y; // 대각선 1 (p0→p2)
      const d2x = p3.x - p1.x, d2y = p3.y - p1.y; // 대각선 2 (p1→p3)
      const len1 = Math.hypot(d1x, d1y);
      const len2 = Math.hypot(d2x, d2y);
      if (len1 > 1 && len2 > 1) {
        const u1x = d1x / len1, u1y = d1y / len1;
        const u2x = d2x / len2, u2y = d2y / len2;
        const h1 = len1 / 2, h2 = len2 / 2;
        // 직사각형 네 꼭짓점 = 중심 ± (h1·대각선1방향) ± (h2·대각선2방향)
        //   → 마름모 꼭짓점은 이 직사각형 각 변의 '중점'에 놓임
        const corners = [
          { x: c.x - h1 * u1x - h2 * u2x, y: c.y - h1 * u1y - h2 * u2y },
          { x: c.x + h1 * u1x - h2 * u2x, y: c.y + h1 * u1y - h2 * u2y },
          { x: c.x + h1 * u1x + h2 * u2x, y: c.y + h1 * u1y + h2 * u2y },
          { x: c.x - h1 * u1x + h2 * u2x, y: c.y - h1 * u1y + h2 * u2y },
        ];
        ctx.save();
        // 둘러싼 직사각형 (연보라 점선)
        ctx.setLineDash([7 * k, 5 * k]);
        ctx.strokeStyle = "#7c3aedcc";
        ctx.lineWidth = 1.8 * k;
        ctx.beginPath();
        ctx.moveTo(corners[0].x, corners[0].y);
        for (let i = 1; i < 4; i++) ctx.lineTo(corners[i].x, corners[i].y);
        ctx.closePath();
        ctx.stroke();
        // 두 대각선 (실선, 연보라)
        ctx.setLineDash([]);
        ctx.strokeStyle = "#7c3aed88";
        ctx.lineWidth = 1.4 * k;
        ctx.beginPath();
        ctx.moveTo(p0.x, p0.y); ctx.lineTo(p2.x, p2.y); ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y); ctx.lineTo(p3.x, p3.y); ctx.stroke();
        ctx.restore();
        // 두 변 라벨: 직사각형 변 = 대각선 길이
        const drawDiagLabel = (
          text: string,
          mx: number,
          my: number,
          nx: number,
          ny: number // 바깥쪽 방향(단위벡터)
        ) => {
          const f = (boardMode ? 15 : 12) * labelScale;
          ctx.font = `bold ${f * k}px sans-serif`;
          const w = ctx.measureText(text).width;
          const pad = 5 * k;
          const bh = f * k + 6 * k;
          const off = 14 * k;
          const lx = mx + nx * off;
          const ly = my + ny * off;
          ctx.fillStyle = "rgba(255,255,255,0.96)";
          ctx.strokeStyle = "#7c3aed";
          ctx.lineWidth = 1.3 * k;
          ctx.fillRect(lx - w / 2 - pad, ly - bh / 2, w + pad * 2, bh);
          ctx.strokeRect(lx - w / 2 - pad, ly - bh / 2, w + pad * 2, bh);
          ctx.fillStyle = "#6d28d9";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, lx, ly);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        };
        // 변 corners[0]-corners[1] (길이=대각선1), 중점=c-h2·u2, 바깥=-u2
        drawDiagLabel(
          `대각선 ${fmtLen(len1 / GRID)}`,
          c.x - h2 * u2x, c.y - h2 * u2y,
          -u2x, -u2y
        );
        // 변 corners[1]-corners[2] (길이=대각선2), 중점=c+h1·u1, 바깥=+u1
        drawDiagLabel(
          `대각선 ${fmtLen(len2 / GRID)}`,
          c.x + h1 * u1x, c.y + h1 * u1y,
          u1x, u1y
        );
      }
    }

    // 회전 손잡이(점선+초록 원) — 단일 선택일 때만 (원에는 표시 안 함)
    if (isSelected && selectedIds.length === 1 && !circleDef) {
      // 줄기는 도형 위쪽 끝에서부터만 — 도형 안을 가로지르면 대칭축으로 착각하기 쉬움
      const h = rotationHandle(s, k);
      const topY = Math.min(...s.points.map((q) => q.y));
      ctx.save();
      ctx.setLineDash([6 * k, 5 * k]);
      ctx.strokeStyle = "#64748b";
      ctx.lineWidth = 2 * k;
      ctx.beginPath();
      ctx.moveTo(h.x, topY);
      ctx.lineTo(h.x, h.y);
      ctx.stroke();
      ctx.restore();
      ctx.fillStyle = "#10b981";
      ctx.beginPath();
      ctx.arc(h.x, h.y, 12 * k, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#065f46";
      ctx.lineWidth = 2 * k;
      ctx.stroke();
    }

    // 변 길이 라벨 (labelScale = 수업용 글자 크기 배율). 원은 개별 변 없음
    const baseFont = (boardMode ? 20 : 16) * labelScale;
    ctx.font = `bold ${baseFont * k}px sans-serif`;
    const cx0 = polygonCentroid(s.points);
    for (let i = 0; i < s.points.length && !isCurvy; i++) {
      const a = s.points[i];
      const b = s.points[(i + 1) % s.points.length];
      const mx = (a.x + b.x) / 2;
      const my = (a.y + b.y) / 2;
      const ex = b.x - a.x;
      const ey = b.y - a.y;
      const L = Math.hypot(ex, ey) || 1;
      // 화면에서 변이 너무 짧으면(줌아웃·작은 도형) 라벨을 생략해 겹침 방지 — 줌인하면 다시 표시
      if (L / k < 40 * labelScale) continue;
      const nA = { x: -ey / L, y: ex / L };
      const nB = { x: ey / L, y: -ex / L };
      const toCx = { x: cx0.x - mx, y: cx0.y - my };
      const out = nA.x * toCx.x + nA.y * toCx.y > 0 ? nB : nA;
      const off = 18 * k;
      const tx0 = mx + out.x * off;
      const ty0 = my + out.y * off;
      const len = Math.hypot(b.x - a.x, b.y - a.y) / GRID;
      const text = fmtLen(len);
      const tw = ctx.measureText(text).width;
      const padH = 5 * k;
      const padV = 4 * k;
      const boxH = baseFont * k + padV * 2;
      // 변 길이(cm) 박스 — '변길이' 토글이 켜져 있고, 라벨이 변 길이 안에 '들어갈' 때만
      //   (줌아웃하면 자동으로 정돈되고, 줌인하면 다시 나타남 — 라벨 무더기 방지)
      const drawLenBox = showEdgeLen && !gridCountMode && !quietShapes && L >= (tw + 20 * k) * 1.5;
      if (drawLenBox) {
        ctx.fillStyle = "rgba(255,255,255,0.96)";
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 1.5 * k;
        ctx.fillRect(tx0 - tw / 2 - padH, ty0 - boxH / 2, tw + padH * 2, boxH);
        ctx.strokeRect(tx0 - tw / 2 - padH, ty0 - boxH / 2, tw + padH * 2, boxH);
        ctx.fillStyle = "#0f172a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, tx0, ty0);
      }

      // 의미 라벨 (학습 모드) — "윗변", "대각선 절반" 등.
      // 칸세기 모드에서는 cm 길이를 우선하고 의미 라벨은 숨겨 겹침을 줄임.
      const meaning = !gridCountMode ? s.edgeLabels?.[i] : undefined;
      if (meaning) {
        const mf = (boardMode ? 14 : 12) * labelScale * k;
        ctx.font = `bold ${mf}px sans-serif`;
        const mw = ctx.measureText(meaning).width;
        // 의미 라벨도 변 길이 안에 들어갈 때만 (줌아웃 시 겹침 방지)
        if (L >= (mw + 20 * k) * 1.5) {
          const mpx = 6 * k;
          const mpy = 3 * k;
          const mbh = mf + mpy * 2;
          const mty = drawLenBox ? ty0 + boxH / 2 + mbh / 2 + 3 * k : ty0;
          ctx.fillStyle = "#fef3c7";
          ctx.strokeStyle = "#f59e0b";
          ctx.lineWidth = 1.2 * k;
          ctx.fillRect(tx0 - mw / 2 - mpx, mty - mbh / 2, mw + mpx * 2, mbh);
          ctx.strokeRect(tx0 - mw / 2 - mpx, mty - mbh / 2, mw + mpx * 2, mbh);
          ctx.fillStyle = "#92400e";
          ctx.fillText(meaning, tx0, mty);
        }
        ctx.font = `bold ${baseFont * k}px sans-serif`;
      }
    }
    ctx.textAlign = "start";
    ctx.textBaseline = "alphabetic";

    // 곡선형(원·원 조각)은 꼭짓점 점을 표시하지 않음 — 톱니처럼 보이지 않게
    if (!isCurvy) {
      for (const v of s.points) {
        ctx.fillStyle = isMergeFirst ? "#d97706" : isSelected ? "#0f172a" : s.color;
        ctx.beginPath();
        ctx.arc(v.x, v.y, (isSelected || isMergeFirst ? 6 : 4) * k, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 점 추가 핸들: 단일 선택+선택도구일 때 각 변 가운데 '+' (눌러서 꼭짓점 추가)
    //   원은 꼭짓점이 없으므로 이 핸들을 표시하지 않음
    if (isSelected && selectedIds.length === 1 && !isRef && tool === "select" && s.points.length < 16 && !circleDef && !corrActive) {
      for (let i = 0; i < s.points.length; i++) {
        const a = s.points[i];
        const b = s.points[(i + 1) % s.points.length];
        if (Math.hypot(b.x - a.x, b.y - a.y) / k < 38) continue; // 너무 짧은 변은 생략
        const mx = (a.x + b.x) / 2;
        const my = (a.y + b.y) / 2;
        ctx.beginPath();
        ctx.arc(mx, my, 7 * k, 0, Math.PI * 2);
        ctx.fillStyle = "#10b981";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5 * k;
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.6 * k;
        ctx.beginPath();
        ctx.moveTo(mx - 3.5 * k, my);
        ctx.lineTo(mx + 3.5 * k, my);
        ctx.moveTo(mx, my - 3.5 * k);
        ctx.lineTo(mx, my + 3.5 * k);
        ctx.stroke();
      }
    }

    // 꼭짓점 삭제 배지: 단일 선택+선택도구, 점 4개 이상일 때 각 꼭짓점 바깥에 '➖'(탭하면 삭제)
    if (isSelected && selectedIds.length === 1 && !isRef && tool === "select" && !circleDef && s.points.length > 3 && !corrActive) {
      const cen = polygonCentroid(s.points);
      for (let i = 0; i < s.points.length; i++) {
        const v = s.points[i];
        const ox = v.x - cen.x, oy = v.y - cen.y;
        const ol = Math.hypot(ox, oy) || 1;
        const bx = v.x + (ox / ol) * 22 * k;
        const by = v.y + (oy / ol) * 22 * k;
        ctx.beginPath();
        ctx.arc(bx, by, 7 * k, 0, Math.PI * 2);
        ctx.fillStyle = "#ef4444";
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5 * k;
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.8 * k;
        ctx.beginPath();
        ctx.moveTo(bx - 3.5 * k, by);
        ctx.lineTo(bx + 3.5 * k, by);
        ctx.stroke();
      }
    }

    if (isMergeFirst) {
      ctx.fillStyle = "#d97706";
      ctx.font = `bold ${16 * k}px sans-serif`;
      ctx.fillText("1️⃣", s.points[0].x - 10 * k, s.points[0].y - 14 * k);
    }

    // 각도 표시: 내각 + (선택 시) 삼각형 분할로 내각의 합 유도 — 원은 제외
    if (showAngles && !isRef && s.points.length >= 3 && !circleDef && !quietShapes) {
      const pts = s.points;
      const n = pts.length;
      // 한 꼭짓점에서 대각선을 그어 (n-2)개 삼각형으로 분할 (선택된 도형만)
      if (isSelected && n >= 4) {
        ctx.save();
        ctx.setLineDash([5 * k, 4 * k]);
        ctx.strokeStyle = "#7c3aed88";
        ctx.lineWidth = 1.5 * k;
        for (let i = 2; i < n - 1; i++) {
          ctx.beginPath();
          ctx.moveTo(pts[0].x, pts[0].y);
          ctx.lineTo(pts[i].x, pts[i].y);
          ctx.stroke();
        }
        ctx.restore();
      }
      const angs = interiorAnglesDeg(pts);
      const cen = polygonCentroid(pts);
      for (let i = 0; i < n; i++) {
        const cur = pts[i];
        const prev = pts[(i - 1 + n) % n];
        const next = pts[(i + 1) % n];
        const d1 = { x: prev.x - cur.x, y: prev.y - cur.y };
        const d2 = { x: next.x - cur.x, y: next.y - cur.y };
        const l1 = Math.hypot(d1.x, d1.y) || 1;
        const l2 = Math.hypot(d2.x, d2.y) || 1;
        // 화면에서 두 변이 너무 짧으면 생략
        if (Math.min(l1, l2) / k < 34) continue;
        let bx = d1.x / l1 + d2.x / l2;
        let by = d1.y / l1 + d2.y / l2;
        let bl = Math.hypot(bx, by);
        if (bl < 1e-3) {
          bx = -d1.y / l1;
          by = d1.x / l1;
          bl = 1;
        }
        // 내부(중심) 방향으로
        const toC = { x: cen.x - cur.x, y: cen.y - cur.y };
        if (bx * toC.x + by * toC.y < 0) {
          bx = -bx;
          by = -by;
        }
        bx /= bl;
        by /= bl;
        // 작은 호
        const r = 16 * k;
        const a1 = Math.atan2(d1.y, d1.x);
        const a2 = Math.atan2(d2.y, d2.x);
        const bisA = Math.atan2(by, bx);
        const normA = (x: number) => {
          let v = x;
          while (v <= -Math.PI) v += 2 * Math.PI;
          while (v > Math.PI) v -= 2 * Math.PI;
          return v;
        };
        let dArc = normA(a2 - a1);
        const midCCW = a1 + dArc / 2;
        if (Math.abs(normA(midCCW - bisA)) > Math.PI / 2) dArc = dArc > 0 ? dArc - 2 * Math.PI : dArc + 2 * Math.PI;
        ctx.beginPath();
        ctx.arc(cur.x, cur.y, r, a1, a1 + dArc, dArc < 0);
        ctx.strokeStyle = "#7c3aed";
        ctx.lineWidth = 2 * k;
        ctx.stroke();
        // 각도 라벨
        const tx = cur.x + bx * 30 * k;
        const ty = cur.y + by * 30 * k;
        const txt = `${Math.round(angs[i])}°`;
        ctx.font = `bold ${12 * labelScale * k}px sans-serif`;
        const tw = ctx.measureText(txt).width;
        const ph = 4 * k;
        const bh = 12 * labelScale * k + ph * 2;
        ctx.fillStyle = "rgba(124,58,237,0.95)";
        ctx.fillRect(tx - tw / 2 - 4 * k, ty - bh / 2, tw + 8 * k, bh);
        ctx.fillStyle = "#fff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(txt, tx, ty);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      }
    }

    // 중앙 라벨: 칸 수(격자 시각화) 또는 넓이 배지 — 회전 점선 위에 그려 가독성 확보
    // ⚠️ 문제 모드(quizHiding)에서는 칸 수·넓이를 숨겨 직접 세도록 함(칸 채우기는 보조로 유지)
    const quizHiding = !!quiz && quiz.index < quiz.problems.length && quiz.result !== "correct" && quiz.result !== "shown";
    const inspecting = inspectId === s.id && !!s.ghosts && s.ghosts.length > 1;
    // 화면에서 도형이 너무 작으면 중앙 라벨(넓이·칸 수)을 생략해 겹침 방지 — 줌인하면 다시 표시
    const bb = boundsOf(s.points);
    const tooSmallForBadge = (bb.maxX - bb.minX) / k < 48 || (bb.maxY - bb.minY) / k < 34;
    // 칸세기 모드: 꽉 찬 칸/걸친 칸 개수를 보여줘 어림하게 (정확한 넓이는 숨김)
    const gcLabel = gcCells && !quizHiding ? `🟩 꽉 ${gcCells.full.length} · 걸친 ${gcCells.partial.length}칸` : null;
    const isCellLabel = !!cellInfo || cellCount != null || !!gcLabel;
    // 🔍 대응 찾기 대상 도형은 넓이·칸 수 대신 대응 표시에 집중 (축·중심과 겹치지 않게)
    const corrTarget = corrActive && !!corr && ((corr.src ?? corr.A) === s.points || corr.B === s.points);
    const centerLabel = tooSmallForBadge || corrTarget
      ? null
      : inspecting
      ? null
      : gcLabel
      ? gcLabel
      : quizHiding
      ? null
      : cellInfo
      ? `${cellInfo.cols} × ${cellInfo.rows} = ${cellInfo.cols * cellInfo.rows}칸`
      : cellCount != null
      ? `= ${cellCount}칸`
      : showAreaBadge && !quietShapes
      ? circleDef
        ? (() => {
            // 원: 다각형 근사값 대신 정확한 πr²로 표기(정보 카드와 일치)
            const cc = polygonCentroid(s.points);
            const rr = s.points.reduce((sum, q) => sum + Math.hypot(q.x - cc.x, q.y - cc.y), 0) / s.points.length / GRID;
            return fmtArea(piMode * rr * rr);
          })()
        : fmtArea(polygonArea(s.points) / (GRID * GRID))
      : null;
    if (centerLabel) {
      const lf = (isCellLabel ? (boardMode ? 19 : 16) : boardMode ? 17 : 14) * labelScale * k;
      ctx.font = `bold ${lf}px sans-serif`;
      const tw = ctx.measureText(centerLabel).width;
      const padH = 8 * k;
      const boxH = lf + 9 * k;
      // 🪞 대칭 표시 중에는 '대칭의 중심' 마커와 겹치지 않게 배지를 위로 비켜 그림
      const symShift = showSymmetry && !isRef ? -34 * k : 0;
      const bx = cx0.x - tw / 2 - padH;
      const by = cx0.y - boxH / 2 + symShift;
      const bw = tw + padH * 2;
      if (isCellLabel) {
        ctx.fillStyle = "rgba(255,255,255,0.96)";
        ctx.strokeStyle = s.color;
        ctx.lineWidth = 2 * k;
        ctx.fillRect(bx, by, bw, boxH);
        ctx.strokeRect(bx, by, bw, boxH);
        ctx.fillStyle = "#0f172a";
      } else {
        ctx.fillStyle = s.color;
        ctx.fillRect(bx, by, bw, boxH);
        ctx.fillStyle = "#ffffff";
      }
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(centerLabel, cx0.x, cx0.y + symShift);
      ctx.textAlign = "start";
      ctx.textBaseline = "alphabetic";
    }

    // 조각 보기: 합쳐진 도형 속 원본 조각들을 색으로 구분하고 번호·넓이를 표시
    if (inspecting && s.ghosts) {
      s.ghosts.forEach((g, gi) => {
        if (g.length < 3) return;
        const col = COLORS[gi % COLORS.length];
        ctx.beginPath();
        ctx.moveTo(g[0].x, g[0].y);
        for (let i = 1; i < g.length; i++) ctx.lineTo(g[i].x, g[i].y);
        ctx.closePath();
        ctx.fillStyle = col + "77";
        ctx.fill();
        ctx.setLineDash([]);
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.5 * k;
        ctx.stroke();
        const gc = polygonCentroid(g);
        const label = `${gi + 1} · ${fmtArea(polygonArea(g) / (GRID * GRID))}`;
        ctx.font = `bold ${(boardMode ? 16 : 13) * k}px sans-serif`;
        const tw = ctx.measureText(label).width;
        const padH = 7 * k;
        const boxH = (boardMode ? 16 : 13) * k + 8 * k;
        ctx.fillStyle = col;
        ctx.fillRect(gc.x - tw / 2 - padH, gc.y - boxH / 2, tw + padH * 2, boxH);
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(label, gc.x, gc.y);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      });
    }

    // 🪞 대칭 표시 — 넓이 배지·라벨보다 '위에' 그려 축과 대칭의 중심이 또렷이 보이게
    //   (🔎 대칭 찾기 게임 중엔 정답이 보이지 않게 숨기고, '고르기' 채점 후에만 공개)
    const gameTask = symGame?.tasks[symGame.index];
    const revealHere = !!symGame && symGame.status === "done" && gameTask?.kind === "pick" && symGame.shapeIds.includes(s.id);
    if ((showSymmetry && !isRef && !quietShapes) || revealHere) {
      // 🔍 대응 찾기가 이 도형의 '한 대칭축/중심'을 기준으로 보고 있으면 그 기준만 (drawCorrespondence에서 굵게)
      const corrHere = corrActive && !!corr && (corr.kind === "line" || corr.kind === "point") && (corr.src ?? corr.A) === s.points;
      if (!corrHere) drawSymmetryAxes(ctx, s, k, circleDef, revealHere && gameTask?.kind === "pick" ? gameTask.target : undefined);
    }
  }

  const totalArea = useMemo(
    () => shapes.filter((s) => !s.isReference).reduce((a, s) => a + polygonArea(s.points) / (GRID * GRID), 0),
    [shapes]
  );
  const totalPeri = useMemo(
    () => shapes.filter((s) => !s.isReference).reduce((a, s) => a + displayPerimeterCm(s.points), 0),
    [shapes]
  );

  const cursorClass =
    spaceRef.current
      ? "cursor-grab"
      : tool === "draw" || tool === "cut" || tool === "measure" || tool === "guide"
      ? "cursor-crosshair"
      : tool === "delete"
      ? "cursor-pointer"
      : "cursor-default";

  return (
    <div ref={wrapRef} className="relative h-full w-full select-none overflow-hidden bg-[#fbfcfe]">
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 h-full w-full ${cursorClass}`}
        style={{ touchAction: "none" }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onDoubleClick={handleDoubleClick}
        onContextMenu={handleContextMenu}
      />

      {/* 글상자 편집 (textarea 오버레이) */}
      {editingTextId &&
        (() => {
          const note = texts.find((n) => n.id === editingTextId);
          if (!note) return null;
          const sx = note.x * cam.scale + cam.tx;
          const sy = note.y * cam.scale + cam.ty;
          const fs = 15 * labelScale * (note.scale ?? 1);
          const lines = Math.max(1, note.text.split("\n").length);
          return (
            <textarea
              ref={textAreaRef}
              autoFocus
              value={note.text}
              onChange={(e) => updateText(editingTextId, e.target.value)}
              onBlur={finishEditingText}
              onFocus={(e) => e.currentTarget.setSelectionRange(e.currentTarget.value.length, e.currentTarget.value.length)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.currentTarget.blur();
                }
              }}
              rows={lines}
              placeholder="설명을 써요…"
              style={{
                position: "absolute",
                left: sx,
                top: sy,
                fontSize: fs,
                lineHeight: 1.4,
                width: "min(60vw, 260px)",
                fontWeight: 600,
              }}
              className="z-30 resize-none overflow-hidden rounded border-2 border-amber-400 bg-amber-50 px-[9px] py-[7px] text-amber-900 shadow-lg outline-none"
            />
          );
        })()}

      {/* 회전 각도 배지 */}
      {rotInfo && (
        <div
          className={`pointer-events-none absolute z-30 -translate-x-1/2 -translate-y-1/2 rounded-full px-2.5 py-1 text-sm font-extrabold shadow-lg ring-2 ${
            rotInfo.snapped ? "bg-emerald-500 text-white ring-emerald-200" : "bg-slate-800 text-white ring-slate-300"
          }`}
          style={{ left: rotInfo.sx, top: rotInfo.sy }}
        >
          {rotInfo.snapped ? "🧲 " : "↻ "}
          {Math.abs(rotInfo.deg)}°
        </div>
      )}

      {/* 제출용 저장 대화상자 */}
      {saveOpen && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-sm" onClick={() => setSaveOpen(false)}>
          <div className="w-[min(92vw,380px)] rounded-2xl border-2 border-sky-200 bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-1 text-base font-extrabold text-sky-700">📤 제출하기 (이미지로 저장)</div>
            <div className="mb-3 text-xs leading-relaxed text-slate-500">도형과 <b>글상자 설명</b>이 이미지 한 장에 담겨요. 이름을 적으면 위쪽에 함께 저장돼요.</div>
            <label className="mb-1 block text-xs font-bold text-slate-600">이름</label>
            <input
              autoFocus
              value={saveName}
              onChange={(e) => setSaveName(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") confirmSave();
              }}
              placeholder="예: 5학년 3반 임하준"
              className="mb-3 w-full rounded-lg border-2 border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-sky-500"
            />
            <label className="mb-1 block text-xs font-bold text-slate-600">제목·메모 <span className="font-normal text-slate-400">(선택)</span></label>
            <input
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              onKeyDown={(e) => {
                e.stopPropagation();
                if (e.key === "Enter") confirmSave();
              }}
              placeholder="예: 사다리꼴을 평행사변형으로 바꾸기"
              className="mb-4 w-full rounded-lg border-2 border-slate-300 px-3 py-2 text-sm font-semibold text-slate-900 outline-none focus:border-sky-500"
            />
            <div className="flex justify-end gap-2">
              <button onClick={() => setSaveOpen(false)} className="rounded-lg px-3 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100">취소</button>
              <button onClick={confirmSave} className="rounded-lg bg-sky-600 px-4 py-2 text-sm font-bold text-white shadow hover:bg-sky-700">💾 저장하기</button>
            </div>
          </div>
        </div>
      )}

      {/* 빈 화면 안내 — 좁은 화면에서는 왼쪽 도구 레일에 가리지 않게 오른쪽으로 비켜 배치.
          그리기·글상자 같은 만들기 도구를 고르면 카드가 클릭을 가로채지 않도록 숨김 */}
      {shapes.length === 0 && draft.length === 0 && texts.length === 0 && tool === "select" && !symGame && !symDemo && !sheet && !quiz && (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center pl-[84px] pr-2 sm:px-0">
          <div className="pointer-events-auto flex max-w-sm flex-col items-center gap-3 rounded-3xl border border-slate-200 bg-white/80 px-8 py-7 text-center shadow-xl backdrop-blur">
            <div className="text-4xl">📐✨</div>
            <div className="text-lg font-bold text-slate-800">다각형 체험을 시작해 볼까요?</div>
            <div className="text-sm leading-relaxed text-slate-500">
              왼쪽 <b>도구</b>로 직접 그리거나, 아래 버튼으로 기본 도형을 불러와요. 휠/손가락으로 자유롭게 확대·이동할 수 있어요.
            </div>
            <div className="mt-1 flex gap-2">
              <button
                onClick={() => setDrawer("shapes")}
                className="whitespace-nowrap rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-bold text-white shadow hover:bg-slate-800"
              >
                📐 도형 추가
              </button>
              <button
                onClick={() => setDrawer("scenarios")}
                className="whitespace-nowrap rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100"
              >
                📚 학습 예시
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 상단 바 */}
      {!boardMode && (
        <div ref={headerRef} className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-2 sm:p-3">
          <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-2.5 py-2 shadow-lg backdrop-blur sm:px-3">
            <span className="whitespace-nowrap text-base font-extrabold tracking-tight text-slate-800">📐 <span className="hidden sm:inline">임선생의 도형학습</span></span>
            <span className="hidden text-xs text-slate-400 xl:inline">초등 5학년 · 둘레와 넓이</span>
            <span className="mx-1 hidden h-5 w-px bg-slate-200 sm:block" />
            <DrawerToggle active={drawer === "shapes"} onClick={() => setDrawer(drawer === "shapes" ? null : "shapes")} icon="📐" label="도형 추가" />
            <DrawerToggle active={drawer === "scenarios"} onClick={() => setDrawer(drawer === "scenarios" ? null : "scenarios")} icon="📚" label="학습 예시" />
            <a
              href="/3d"
              title="입체도형(3D) 체험실로"
              className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1.5 text-xs font-bold text-indigo-700 transition hover:bg-indigo-100 sm:px-2.5"
            >
              🧊 <span className="hidden sm:inline">입체도형</span>
            </a>
          </div>

          <div className="pointer-events-auto flex max-w-full flex-wrap items-center justify-end gap-2">
            <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/90 px-2.5 py-2 shadow-lg backdrop-blur">
              <span className="hidden px-0.5 text-[11px] font-bold text-slate-400 lg:inline" title="모눈 칸 간격: 도형을 움직일 때 이 간격에 맞춰 딱 맞게 붙어요">격자</span>
              <div className="flex gap-0.5 rounded-lg bg-slate-100 p-0.5">
                {([1, 0.5, 0] as const).map((s) => (
                  <button
                    key={s}
                    onClick={() => setSnapStep(s)}
                    disabled={integerMode && s !== 1}
                    title={
                      integerMode && s !== 1
                        ? "자연수 모드에서는 1칸으로 고정돼요"
                        : s === 0
                        ? "격자 맞춤 끄기 (자유롭게 이동)"
                        : `${s}칸 단위로 딱 맞게 이동`
                    }
                    className={`rounded-md px-1.5 py-1 text-xs font-semibold transition ${
                      snapStep === s ? "bg-white text-slate-900 shadow" : "text-slate-500 hover:text-slate-800"
                    } ${integerMode && s !== 1 ? "opacity-40" : ""}`}
                  >
                    {s === 0 ? "끄기" : s}
                  </button>
                ))}
              </div>
              <Chip active={magnetic} onClick={() => setMagnetic(!magnetic)} icon="🧲" label="자석" title="자석: 도형 변·꼭짓점이 가까워지면 착 달라붙어요 (합치기에 편해요)" />
              <Chip
                active={integerMode}
                onClick={() => {
                  if (learnMode) { setFlash("🎓 학습모드에서는 자연수 모드가 항상 켜져 있어요"); return; }
                  setIntegerMode(!integerMode);
                }}
                icon="🔒"
                label="자연수"
                title="자연수 모드: 모든 꼭짓점이 모눈 교차점(정수 cm)에만 놓이도록 강제. 격자 1cm 고정."
              />
              <Chip
                active={alphaMode}
                onClick={() => {
                  if (learnMode) { setFlash("🎓 학습모드에서는 딱맞춤이 항상 켜져 있어요"); return; }
                  setAlphaMode(!alphaMode);
                }}
                icon="🎯"
                label="딱맞춤"
                title="딱맞춤(알파) 모드: 넓이가 소수로 떨어지는 도형을 초등 학습에 맞게 ①모든 꼭짓점을 격자 교차점에 올리고 ②넓이가 정수가 되도록 자동 보정해요. 등변·등각으로 만들 때 자동 적용되고, 도형을 고르면 넓이 옆 '🎯 넓이 딱 맞추기' 버튼으로 언제든 맞출 수 있어요."
              />
              <Chip
                active={learnMode}
                onClick={toggleLearnMode}
                icon="🎓"
                label="학습모드"
                tone="sky"
                title="학습모드: 정해진(정합적인) 값들로만 학습하도록 안내해요 — ①자연수·딱맞춤 항상 켜짐 ②회전은 90°씩(격자 유지) ③도형을 만들거나 꼭짓점을 놓으면 변 길이·넓이가 딱 떨어지는 모양으로 자동으로 맞춰져요(예: 밑변 16 삼각형 → 17·17·16). 끄면 자유모드!"
              />
              <Chip active={showAreaBadge} onClick={() => setShowAreaBadge(!showAreaBadge)} icon="🔢" label="넓이" title="넓이 표시: 도형 가운데에 넓이(cm²)를 보여줄지 켜고 끄기" />
              <Chip active={gridCountMode} onClick={() => setGridCountMode(!gridCountMode)} icon="▦" label="칸세기" title="칸세기 모드(G): 어떤 도형이든 모눈 칸을 덮어 꽉 찬 칸/걸친 칸으로 세기 쉽게" />
              <Chip
                active={!showGrid}
                onClick={() => {
                  const next = !showGrid;
                  setShowGrid(next);
                  setFlash(next ? "▦ 격자를 다시 보여줘요" : "⬜ 무격자 모드: 칸을 세지 말고, 공식과 변 길이로 넓이를 구해 보세요!");
                }}
                icon="⬜"
                label="무격자"
                title="무격자 모드: 모눈(격자)을 숨겨요 — 칸을 세지 않고 공식·표시된 길이만으로 넓이를 구하는 연습! (스냅·자연수 모드는 그대로 유지)"
              />
              <Chip active={showAngles} onClick={() => setShowAngles(!showAngles)} icon="📐" label="각도" title="각도: 각 꼭짓점의 내각을 표시하고, 도형을 선택하면 삼각형으로 나눠 내각의 합 (n-2)×180°를 보여줘요" />
              <Chip active={showSymmetry} onClick={() => setShowSymmetry(!showSymmetry)} icon="🪞" label="대칭" title="대칭 표시: 어떤 도형이든 실제로 검사해 선대칭이면 대칭축(분홍 점선)을, 점대칭이면 대칭의 중심(보라 ✚)을 보여줘요 — 직접 그린 도형도 판별됩니다" />
              <Chip
                active={showCorr}
                onClick={() => {
                  const next = !showCorr;
                  setShowCorr(next);
                  if (next) setFlash("🔍 대응 찾기: 합동인 두 도형을 함께 고르거나(Ctrl/Shift+클릭), 대칭인 도형 하나를 고르면 같은 색 짝으로 대응점·대응변·대응각을 보여 줘요!");
                }}
                icon="🔍"
                label="대응"
                title="대응 찾기: 합동인 두 도형(또는 선대칭·점대칭인 도형 하나)에서 대응점·대응변·대응각을 같은 색 짝과 ㄱㄴㄷ 이름으로 보여 주고, 한 쌍씩 설명해 줘요"
              />
              <Chip active={showEdgeLen} onClick={() => setShowEdgeLen(!showEdgeLen)} icon="📏" label="변길이" title="변 길이(cm) 라벨을 켜고 끄기" />
              <span className="hidden px-0.5 text-[11px] font-bold text-slate-400 lg:inline" title="변·넓이 숫자 크기 (수업용)">글자</span>
              <div className="flex items-center gap-0.5 rounded-lg bg-slate-100 p-0.5" title="변·넓이 숫자 크기 조절 (수업용)">
                <button
                  onClick={() => bumpLabelScale(-1)}
                  disabled={labelScale <= LABEL_STEPS[0]}
                  title="변·넓이 숫자 작게"
                  className="grid h-7 w-6 place-items-center rounded-md text-xs font-extrabold text-slate-500 hover:bg-white disabled:opacity-30"
                >
                  가<span className="text-[8px]">－</span>
                </button>
                <button
                  onClick={() => bumpLabelScale(1)}
                  disabled={labelScale >= LABEL_STEPS[LABEL_STEPS.length - 1]}
                  title="변·넓이 숫자 크게"
                  className="grid h-7 w-7 place-items-center rounded-md text-base font-extrabold text-slate-800 hover:bg-white disabled:opacity-30"
                >
                  가<span className="text-[10px]">＋</span>
                </button>
              </div>
            </div>

            <div className="flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/90 px-2.5 py-2 shadow-lg backdrop-blur">
              <IconBtn onClick={undo} disabled={past.length === 0} title="되돌리기 (Ctrl+Z)">
                ↶
              </IconBtn>
              <IconBtn onClick={redo} disabled={future.length === 0} title="다시하기 (Ctrl+Shift+Z)">
                ↷
              </IconBtn>
              <Chip active={boardMode} onClick={() => setBoardMode(true)} icon="📺" label="전자칠판" tone="sky" />
              <button
                onClick={exportSaveFile}
                className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 sm:px-2.5"
                title="작업을 파일(.json)로 저장 — 다음 시간에 이어서 작업할 수 있어요"
              >
                💾 <span className="hidden lg:inline">파일 저장</span>
              </button>
              <label
                className="flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 sm:px-2.5"
                title="저장된 작업 파일 불러오기"
              >
                📁 <span className="hidden lg:inline">열기</span>
                <input
                  type="file"
                  accept="application/json,.json"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) importSaveFile(f);
                    e.target.value = "";
                  }}
                />
              </label>
              <button
                onClick={openSaveDialog}
                className="flex items-center gap-1 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 sm:px-2.5"
                title="이름을 넣어 제출용 이미지로 저장"
              >
                📷 <span className="hidden lg:inline">제출</span>
              </button>
              <button
                onClick={resetPanelLayout}
                title="화면 정리: 옮겨 놓은 패널(도구·정보카드·줌·아래 메뉴)을 기본 위치로 되돌려요. 도형은 그대로!"
                className="whitespace-nowrap rounded-lg border border-sky-200 bg-sky-50 px-2 py-1.5 text-xs font-bold text-sky-700 hover:bg-sky-100 sm:px-2.5"
              >
                🧹 <span className="hidden lg:inline">화면 정리</span>
              </button>
              <button
                onClick={clearAll}
                title="전체 초기화"
                className="whitespace-nowrap rounded-lg border border-rose-200 bg-rose-50 px-2 py-1.5 text-xs font-bold text-rose-600 hover:bg-rose-100 sm:px-2.5"
              >
                <span className="lg:hidden">🗑</span><span className="hidden lg:inline">전체 초기화</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {boardMode && (
        <button
          onClick={() => setBoardMode(false)}
          className="absolute right-3 top-3 z-10 rounded-xl border border-slate-200 bg-white/90 px-3 py-2 text-sm font-bold text-slate-700 shadow-lg backdrop-blur hover:bg-white"
        >
          📺 전자칠판 끄기
        </button>
      )}

      {/* 왼쪽 도구 레일 (드래그 이동 가능) */}
      <div
        ref={railDrag.ref}
        style={railPos ? { left: railPos.x, top: railPos.y } : undefined}
        className={`absolute z-10 ${railPos ? "" : "left-3 top-1/2 -translate-y-1/2"}`}
      >
        <div className="flex flex-col gap-1.5 rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-xl backdrop-blur">
          <Grip handle={railDrag.handle} onReset={() => setRailPos(null)} className="h-3" />
          {/* 접기/펴기 토글 */}
          <button
            onClick={() => setRailCollapsed((v) => !v)}
            title={railCollapsed ? "도구모음 펴기" : "도구모음 접기"}
            aria-label={railCollapsed ? "도구모음 펴기" : "도구모음 접기"}
            className="grid h-8 w-14 place-items-center rounded-lg border border-slate-200 bg-slate-50 text-sm font-extrabold text-slate-500 hover:bg-slate-100"
          >
            {railCollapsed ? (
              <span className="flex items-center gap-1"><span>🧰</span><span className="text-[10px]">펴기</span></span>
            ) : (
              <span className="flex items-center gap-1"><span>◀</span><span className="text-[10px]">접기</span></span>
            )}
          </button>
          {!railCollapsed && TOOL_META.map((t) => {
            const active = tool === t.id;
            return (
              <button
                key={t.id}
                onClick={() => activateTool(t.id)}
                title={`${t.label} (단축키 ${t.key})`}
                className={`group relative flex h-14 w-14 flex-col items-center justify-center gap-0.5 rounded-xl transition ${
                  active ? "bg-slate-900 text-white shadow-md" : "text-slate-500 hover:bg-slate-100 hover:text-slate-800"
                }`}
              >
                <span
                  className={`absolute right-1 top-1 rounded px-1 text-[8px] font-bold leading-tight ${
                    active ? "bg-white/25 text-white" : "bg-slate-100 text-slate-400"
                  }`}
                >
                  {t.key}
                </span>
                <span className="text-lg leading-none">{t.icon}</span>
                <span className={`text-[9px] font-bold leading-none ${active ? "text-white" : "text-slate-400"}`}>{t.label}</span>
              </button>
            );
          })}
          {/* 접었을 때 현재 도구만 표시(간단 조회) */}
          {railCollapsed && (() => {
            const cur = TOOL_META.find((t) => t.id === tool)!;
            return (
              <div className="grid h-14 w-14 place-items-center rounded-xl bg-slate-100 text-slate-500" title={`현재 도구: ${cur.label}`}>
                <span className="text-lg leading-none">{cur.icon}</span>
                <span className="text-[9px] font-bold leading-none text-slate-400">{cur.label}</span>
              </div>
            );
          })()}
        </div>
      </div>

      {/* 줌 컨트롤 (좌하단, 드래그 이동 가능) */}
      <div
        ref={zoomDrag.ref}
        style={zoomPos ? { left: zoomPos.x, top: zoomPos.y } : undefined}
        className={`absolute z-10 flex items-center gap-1 rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-lg backdrop-blur ${zoomPos ? "" : "bottom-3 left-3"}`}
      >
        <Grip handle={zoomDrag.handle} onReset={() => setZoomPos(null)} className="w-3" />
        <IconBtn onClick={() => zoomCenter(1 / 1.2)} title="축소 ( − )">
          −
        </IconBtn>
        <button
          onClick={() => fitView()}
          className="min-w-[58px] rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
          title="전체 보기 (Fit)"
        >
          {Math.round(cam.scale * 100)}%
        </button>
        <IconBtn onClick={() => zoomCenter(1.2)} title="확대 ( + )">
          +
        </IconBtn>
        <span className="mx-0.5 h-5 w-px bg-slate-200" />
        <button
          onClick={() => fitView()}
          className="rounded-lg px-2 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-100"
          title="전체 보기"
        >
          ⤢ 맞춤
        </button>
      </div>

      {/* 정보 카드 (헤더 아래 우측 상단) — 퀴즈·레슨·🔍대응 찾기 중에는 전용 패널이 그 자리를 씀 */}
      {!quiz && !lesson && !corrActive && !symGame && !symDemo && !sheet && (
        <InfoCard
          selected={selectedIds.length > 1 ? null : selected}
          boardMode={boardMode}
          count={shapes.length}
          totalArea={totalArea}
          totalPeri={totalPeri}
          topPx={boardMode ? 64 : headerH + 8}
          pos={infoPos}
          onMove={setInfoPos}
          onResetPos={() => setInfoPos(null)}
          showAngles={showAngles}
          showSym={showSymmetry}
          multi={
            selectedIds.length > 1
              ? {
                  count: selectedIds.length,
                  area: shapes.filter((s) => selectedIds.includes(s.id)).reduce((a, s) => a + polygonArea(s.points) / (GRID * GRID), 0),
                  peri: shapes.filter((s) => selectedIds.includes(s.id)).reduce((a, s) => a + displayPerimeterCm(s.points), 0),
                  // 정확히 2개 선택 시: 두 도형 사이의 대칭·합동 관계 (5-2 합동과 대칭)
                  pair: (() => {
                    if (selectedIds.length !== 2 || !showSymmetry) return null;
                    const A = shapes.find((s) => s.id === selectedIds[0]);
                    const B = shapes.find((s) => s.id === selectedIds[1]);
                    const isPoly = (sh?: Shape) =>
                      !!sh && !(typeof sh.defKind === "object" && sh.defKind !== null && "circle" in sh.defKind) && sh.points.length >= 3 && sh.points.length < 20;
                    if (!isPoly(A) || !isPoly(B)) return null;
                    const info = pairSymmetryInfo(A!.points, B!.points);
                    return { line: !!info.lineSym, point: !!info.pointSym, congruent: polygonsCongruent(A!.points, B!.points) };
                  })(),
                }
              : null
          }
          collapsed={infoCollapsed}
          piMode={piMode}
          onPiMode={setPiMode}
          onToggleCollapsed={() => setInfoCollapsed((v) => !v)}
          onSnapArea={snapNiceAreaSelected}
        />
      )}

      {/* 측정/가이드 정리 (우하단, 정보카드 위) */}
      {(measurements.length > 0 || guides.length > 0) && (
        <div className="absolute bottom-3 left-1/2 z-10 flex -translate-x-1/2 gap-2">
          {measurements.length > 0 && (
            <button
              onClick={() => setMeasurements([])}
              className="rounded-xl border border-purple-200 bg-purple-50/95 px-3 py-2 text-xs font-bold text-purple-700 shadow-lg backdrop-blur hover:bg-purple-100"
            >
              📏 측정선 지우기 ({measurements.length})
            </button>
          )}
          {guides.length > 0 && (
            <button
              onClick={() => setGuides([])}
              className="rounded-xl border border-slate-200 bg-white/95 px-3 py-2 text-xs font-bold text-slate-600 shadow-lg backdrop-blur hover:bg-slate-100"
            >
              📐 가이드 지우기 ({guides.length})
            </button>
          )}
        </div>
      )}

      {/* 선택 도형 컨텍스트 액션 (하단 중앙) — 그리기 중엔 그리기 모드 버튼과 겹치지 않게 숨김 */}
      {selected && tool !== "draw" && !symDemo && (
        <ContextBar
          shape={selected}
          onRotate={(deg) => transformSelected((pts, c) => rotatePoints(pts, c, (deg * Math.PI) / 180))}
          onFlip={(axis) => transformSelected((pts, c) => flipPoints(pts, c, axis))}
          onScale={(f) =>
            transformSelected((pts, c) => {
              const scaled = scalePoints(pts, c, f, f);
              if (snapStep <= 0) return scaled;
              // 격자 정렬: 왼쪽·위 모서리를 격자 배수에 맞춤(모양은 유지)
              const step = snapStep * GRID;
              const minX = Math.min(...scaled.map((q) => q.x));
              const minY = Math.min(...scaled.map((q) => q.y));
              const dx = Math.round(minX / step) * step - minX;
              const dy = Math.round(minY / step) * step - minY;
              return scaled.map((q) => ({ x: q.x + dx, y: q.y + dy }));
            })
          }
          onColor={setSelectedColor}
          onDuplicate={duplicateSelected}
          onDelete={deleteSelected}
          merged={!!selected.ghosts && selected.ghosts.length > 1}
          inspecting={inspectId === selected.id}
          onToggleInspect={toggleInspect}
          onSplit={splitSelected}
          onEquilateralize={equilateralizeSelected}
          onEquiangularize={equiangularizeSelected}
          isCircle={typeof selected.defKind === "object" && selected.defKind !== null && "circle" in selected.defKind}
          dragRef={ctxDrag.ref}
          dragHandle={ctxDrag.handle}
          pos={ctxPos}
          onResetPos={() => setCtxPos(null)}
          collapsed={ctxCollapsed}
          onToggleCollapsed={() => setCtxCollapsed((v) => !v)}
          onSymDemo={
            selected.points.length >= 3 && selected.points.length < 20
              ? () => {
                  const info = symmetryInfo(selected.points);
                  openSymDemo(info.axisAngles.length === 0 && info.pointSym ? "point" : "line", selected);
                }
              : undefined
          }
        />
      )}

      {/* 도구 힌트 (하단 중앙, 컨텍스트바 없을 때) */}
      {!selected && !boardMode && !symGame && !symDemo && !sheet && shapes.length > 0 && (
        <div className="pointer-events-none absolute bottom-4 left-1/2 z-0 -translate-x-1/2 rounded-full border border-slate-200 bg-white/85 px-4 py-1.5 text-xs text-slate-500 shadow backdrop-blur">
          {TOOL_HINT[tool]}
        </div>
      )}

      {/* 🪞/🔃 대칭 그리기 모드 선택 (그리기 도구일 때, 하단 중앙) — 5-2 합동과 대칭 */}
      {tool === "draw" && !boardMode && (
        <div className="absolute bottom-14 left-1/2 z-20 flex -translate-x-1/2 items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/95 px-2.5 py-2 shadow-lg backdrop-blur">
          <span className="px-1 text-[11px] font-bold text-slate-400">그리기</span>
          <Chip active={symMode === "none"} onClick={() => setSymMode("none")} icon="✏️" label="일반" title="일반 그리기: 점을 찍어 자유롭게 다각형을 그려요" />
          <Chip
            active={symMode === "line"}
            onClick={() => enterSymMode("line", true)}
            icon="🪞"
            label="선대칭"
            tone="sky"
            title="선대칭 그리기: 세로 대칭축을 기준으로 반쪽만 그리면 거울처럼 반대쪽이 실시간 완성! 시작·끝 점을 축 위에 두면 하나의 선대칭도형이, 아니면 서로 합동인 두 도형이 만들어져요"
          />
          <Chip
            active={symMode === "point"}
            onClick={() => enterSymMode("point", true)}
            icon="🔃"
            label="점대칭"
            tone="sky"
            title="점대칭 그리기: 대칭의 중심을 기준으로 반쪽만 그리면 180° 회전한 반대쪽이 실시간 완성! 끝 점을 시작 점의 반대편(중심 대칭 위치)에 두면 하나의 점대칭도형이, 아니면 서로 합동인 두 도형이 만들어져요"
          />
        </div>
      )}

      {/* 토스트 (상단 중앙) */}
      <div style={{ top: headerH + 8 }} className="pointer-events-none absolute left-1/2 z-20 flex w-[min(92vw,640px)] -translate-x-1/2 flex-col gap-2">
        {flash && (
          <div className="pointer-events-auto rounded-2xl border border-sky-200 bg-sky-50/95 px-4 py-2.5 text-sm text-sky-900 shadow-lg backdrop-blur">
            {flash}
          </div>
        )}
        {scenarioHint && !lesson && (
          <div className="pointer-events-auto flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50/95 px-4 py-3 text-sm text-amber-900 shadow-lg backdrop-blur">
            <span>💡</span>
            <span className="flex-1">{scenarioHint}</span>
            <button className="shrink-0 text-xs font-bold text-amber-700 underline" onClick={() => setScenarioHint(null)}>
              닫기
            </button>
          </div>
        )}
      </div>

      {/* 🔍 대응 찾기 패널 (오른쪽 아래, 드래그 이동) */}
      {corrActive && !boardMode && !quiz && (
        <CorrPanel
          reason={corrState && "reason" in corrState ? corrState.reason ?? null : null}
          corr={corr}
          options={corrState && "options" in corrState && corrState.options ? corrState.options : []}
          basisIdx={corrState && "basisIdx" in corrState && corrState.basisIdx != null ? corrState.basisIdx : 0}
          onBasis={setCorrBasisIdx}
          list={corrList}
          tab={corrTab}
          onTab={setCorrTab}
          idx={corrIdx}
          onIdx={setCorrIdx}
          onClose={lesson?.corrMode ? undefined : () => setShowCorr(false)}
          pos={corrPos}
          dragRef={corrDrag.ref}
          dragHandle={corrDrag.handle}
          onResetPos={() => setCorrPos(null)}
          topPx={boardMode ? 64 : headerH + 8}
          pairHint={corrPairHint}
          onMakeSym={makePairSymmetric}
        />
      )}

      {/* 탐구 레슨 패널 (상단 중앙) */}
      {lesson && (
        <LessonPanel
          topPx={headerH + 8}
          lesson={lesson}
          stepIndex={lessonStep}
          showHint={showHint}
          onToggleHint={() => setShowHint((v) => !v)}
          onNext={advanceLesson}
          onRestart={restartLesson}
          onExit={exitLesson}
          refArea={lesson.hideAreaCompare ? 0 : lessonReference.reduce((a, s) => a + polygonArea(s.points) / (GRID * GRID), 0)}
          curArea={shapes.filter((s) => !s.isReference).reduce((a, s) => a + polygonArea(s.points) / (GRID * GRID), 0)}
        />
      )}

      {/* 📝 학습지 활동: 대칭인 도형 찾기 */}
      {sheet && (
        <SheetPanel
          st={sheet}
          answerKey={sheetKey}
          topPx={headerH + 8}
          onFocus={sheetFocus}
          onToggle={(i, kd) => sheetEdit(i, (a) => (kd === "line" ? { ...a, line: !a.line } : { ...a, point: !a.point }))}
          onCount={(i, n) => sheetEdit(i, (a) => ({ ...a, count: a.count === n ? null : n }))}
          onUndoLine={(i) => sheetEdit(i, (a) => ({ ...a, lines: a.lines.slice(0, -1) }))}
          onClear={(i) => sheetEdit(i, (a) => ({ ...a, lines: [], center: null, count: null }))}
          onCheck={sheetCheck}
          onRetry={sheetRetry}
          onFinal={(kd, n) =>
            setSheet((st) => {
              if (!st) return st;
              const arr = kd === "both" ? st.both : st.none;
              const next = arr.includes(n) ? arr.filter((x) => x !== n) : [...arr, n].sort((x, y) => x - y);
              return kd === "both" ? { ...st, both: next, finalChecked: false } : { ...st, none: next, finalChecked: false };
            })
          }
          onFinalCheck={sheetFinalCheck}
          onShowAll={() => setSheet((st) => (st ? { ...st, showAll: !st.showAll } : st))}
          onExit={exitSheet}
        />
      )}

      {/* 🎬 대칭 실험실 */}
      {symDemo && (
        <SymDemoPanel
          demo={symDemo}
          topPx={headerH + 8}
          muted={muted}
          onKind={demoSwitchKind}
          onNew={demoNewShape}
          onAxis={(i) => setSymDemo((d) => (d ? { ...d, axisIdx: i, t: 0, dir: 1, playing: false } : d))}
          onPlay={demoPlay}
          onScrub={(t) => setSymDemo((d) => (d ? { ...d, t, playing: false, dir: 1 } : d))}
          onToCorr={demoToCorr}
          onClose={closeSymDemo}
        />
      )}

      {/* 🔎 대칭 찾기 게임 패널 */}
      {symGame && (
        <SymGamePanel
          game={symGame}
          topPx={headerH + 8}
          muted={muted}
          onCheck={symCheckPick}
          onAxisDone={symAxisDone}
          onReveal={symReveal}
          onNext={symNext}
          onRestart={startSymGame}
          onExit={exitSymGame}
        />
      )}

      {/* 문제 구성 선택(G) */}
      {quizSetup && !quiz && (
        <QuizSetup topPx={headerH + 8} onStart={(cfg) => startQuiz(cfg)} onCancel={() => setQuizSetup(false)} bestPct={progress.quizBestPct} />
      )}

      {/* 문제 풀이 모드 패널 */}
      {quiz && (
        <QuizPanel
          topPx={headerH + 8}
          quiz={quiz}
          onChange={(s) => setQuiz(s)}
          onSubmit={submitQuiz}
          onNext={nextQuiz}
          onRestart={restartQuiz}
          onExit={exitQuiz}
          onReset={resetQuizShape}
          onGiveUp={giveUpQuiz}
          onRetryWrong={retryWrong}
          bestPct={progress.quizBestPct}
          muted={muted}
          onToggleMute={toggleMuted}
        />
      )}

      {/* 드로어 */}
      <Drawer side="left" open={drawer === "shapes"} title="📐 도형 추가" onClose={() => setDrawer(null)}>
        <div className="grid grid-cols-2 gap-2">
          {PRESETS.map((p) => (
            <ShapeThumb key={p.id} preset={p} onClick={() => addPreset(p)} />
          ))}
        </div>
      </Drawer>
      <Drawer side="right" open={drawer === "scenarios"} title="📚 학습 예시" onClose={() => setDrawer(null)}>
        <div className="flex flex-col gap-2">
          <div className="rounded-xl border-2 border-rose-300 bg-rose-50 p-3">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-sm font-extrabold text-rose-900">🎮 문제 풀이 모드</span>
              {progress.quizBestPct > 0 && (
                <span className="rounded-full bg-rose-200 px-2 py-0.5 text-[10px] font-bold text-rose-800">최고 {progress.quizBestPct}%</span>
              )}
            </div>
            <div className="mb-2 text-xs text-rose-700">도형을 조작하며 넓이를 알아내고 정답을 입력해요.</div>
            <button
              onClick={() => {
                setDrawer(null);
                setQuizSetup(true);
              }}
              className="w-full rounded-lg bg-rose-600 px-3 py-2.5 text-center text-sm font-bold text-white shadow hover:bg-rose-700"
            >
              ▶ 문제 풀기 시작
            </button>
          </div>
          <div className="rounded-xl border-2 border-violet-300 bg-violet-50 p-3">
            <div className="mb-1 text-sm font-extrabold text-violet-900">🪞 합동과 대칭 (5-2 3단원)</div>
            <div className="mb-2 text-xs text-violet-700">포개고, 접고, 돌려 보며 대응점·대응변·대응각을 찾아요.</div>
            {LESSONS.filter((L) => L.group === "sym").map((L) => (
              <button
                key={L.id}
                onClick={() => startLesson(L)}
                className="mb-1.5 flex w-full items-center gap-2 rounded-lg bg-violet-600 px-3 py-2.5 text-left text-sm font-bold text-white shadow hover:bg-violet-700"
              >
                <span className="flex-1">▶ {L.title}</span>
                {progress.lessonsDone.includes(L.id) && (
                  <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[10px] font-bold">✓ 완료</span>
                )}
              </button>
            ))}
            <div className="mb-1 mt-1 text-[11px] font-bold text-violet-600">🎬 대칭 실험실 — 도형이 저절로 만들어지고, 접고·돌리고·포개 봐요</div>
            <div className="mb-1.5 grid grid-cols-3 gap-1.5">
              {DEMO_TABS.map((tb) => (
                <button
                  key={tb.kind}
                  onClick={() => openSymDemo(tb.kind)}
                  className="flex flex-col items-center gap-0.5 rounded-lg border-2 border-violet-300 bg-white px-1 py-2 text-center text-[11px] font-bold leading-tight text-violet-800 shadow-sm hover:bg-violet-100"
                >
                  <span className="text-lg">{tb.icon}</span>
                  {tb.label}
                </button>
              ))}
            </div>
            <button
              onClick={openSheet}
              className="mb-1.5 flex w-full items-center gap-2 rounded-lg border-2 border-indigo-500 bg-white px-3 py-2.5 text-left text-sm font-bold text-indigo-700 shadow hover:bg-indigo-50"
            >
              <span className="flex-1">📝 학습지: 대칭인 도형 찾기 (12도형)</span>
              <span className="text-[10px] font-bold text-indigo-500">○ 하기·축 긋기·중심 찍기</span>
            </button>
            <button
              onClick={startSymGame}
              className="mt-0.5 flex w-full items-center gap-2 rounded-lg border-2 border-violet-500 bg-white px-3 py-2.5 text-left text-sm font-bold text-violet-700 shadow hover:bg-violet-100"
            >
              <span className="flex-1">🔎 대칭 찾기 게임 (10문제)</span>
              <span className="text-[10px] font-bold text-violet-500">찾기·축 긋기·중심 찍기</span>
            </button>
          </div>
          <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3">
            <div className="mb-1 text-sm font-extrabold text-amber-900">📦 직육면체 (5-2 5단원)</div>
            <div className="mb-2 text-xs text-amber-800">면·모서리·꼭짓점, 평행한 면·수직인 면, 겨냥도, 전개도 그리기까지 — 입체 화면에서 열려요.</div>
            <a
              href="/3d?lab=cuboid"
              className="flex w-full items-center gap-2 rounded-lg bg-amber-500 px-3 py-2.5 text-left text-sm font-bold text-white shadow hover:bg-amber-600"
            >
              <span className="flex-1">▶ 직육면체 학습실 열기 (①~⑥)</span>
            </a>
          </div>
          <div className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3">
            <div className="mb-1 text-sm font-extrabold text-emerald-900">🧪 직접 만드는 공식 (탐구)</div>
            <div className="mb-2 text-xs text-emerald-700">도형을 직접 돌리고 붙여 공식을 스스로 발견해요.</div>
            {LESSONS.filter((L) => L.group !== "sym").map((L) => (
              <button
                key={L.id}
                onClick={() => startLesson(L)}
                className="mb-1.5 flex w-full items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2.5 text-left text-sm font-bold text-white shadow hover:bg-emerald-700"
              >
                <span className="flex-1">▶ {L.title}</span>
                {progress.lessonsDone.includes(L.id) && (
                  <span className="rounded-full bg-white/25 px-1.5 py-0.5 text-[10px] font-bold">✓ 완료</span>
                )}
              </button>
            ))}
          </div>
          <div className="mt-1 px-0.5 text-[11px] font-bold uppercase tracking-wider text-slate-400">눈으로 보는 예시</div>
          {SCENARIO_GROUPS.map((g, gi) => (
            <details key={g.shape} open={gi === 0} className="rounded-xl border border-indigo-100 bg-indigo-50/50 px-3 py-2">
              <summary className="flex min-h-[36px] cursor-pointer items-center text-sm font-bold text-indigo-900 marker:text-indigo-400">
                {g.shape}
              </summary>
              <div className="mt-1 text-xs font-medium text-indigo-700">공식: {g.formula}</div>
              <div className="mt-2 flex flex-col gap-1.5">
                {g.scenarios.map((sc) => (
                  <button
                    key={sc.label}
                    onClick={() => loadScenario(sc)}
                    className="rounded-md border border-indigo-200 bg-white px-2.5 py-2 text-left text-[13px] text-indigo-900 hover:bg-indigo-100"
                  >
                    {sc.label}
                  </button>
                ))}
              </div>
            </details>
          ))}
        </div>
      </Drawer>
    </div>
  );
}

// ====================== UI 부품 ======================

function IconBtn({
  children,
  onClick,
  disabled,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className="grid h-8 w-8 place-items-center rounded-lg text-lg font-bold text-slate-600 transition hover:bg-slate-100 disabled:opacity-30"
    >
      {children}
    </button>
  );
}

function Chip({
  icon,
  label,
  active,
  onClick,
  tone,
  title,
}: {
  icon: string;
  label: string;
  active: boolean;
  onClick: () => void;
  tone?: "sky";
  title?: string;
}) {
  const activeCls = tone === "sky" ? "border-sky-600 bg-sky-600 text-white" : "border-slate-900 bg-slate-900 text-white";
  return (
    <button
      onClick={onClick}
      title={title ?? label}
      className={`flex items-center gap-1 whitespace-nowrap rounded-lg border px-2 py-1.5 text-xs font-semibold transition ${
        active ? activeCls : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
      }`}
    >
      <span>{icon}</span>
      <span className="hidden lg:inline">{label}</span>
    </button>
  );
}

function DrawerToggle({
  icon,
  label,
  active,
  onClick,
}: {
  icon: string;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      title={label}
      className={`flex items-center gap-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-bold transition sm:px-2.5 ${
        active ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"
      }`}
    >
      <span>{icon}</span>
      <span className="hidden sm:inline">{label}</span>
    </button>
  );
}

// 📝 학습지 활동 패널 — 위: 문제 풀기(고른 카드) 또는 안내(전체) / 아래: 마지막 두 질문
function SheetPanel({
  st,
  answerKey,
  topPx,
  onFocus,
  onToggle,
  onCount,
  onUndoLine,
  onClear,
  onCheck,
  onRetry,
  onFinal,
  onFinalCheck,
  onShowAll,
  onExit,
}: {
  st: SheetState;
  answerKey: { both: number[]; none: number[] } | null;
  topPx: number;
  onFocus: (i: number | null) => void;
  onToggle: (i: number, kind: "line" | "point") => void;
  onCount: (i: number, n: number) => void;
  onUndoLine: (i: number) => void;
  onClear: (i: number) => void;
  onCheck: (i: number) => void;
  onRetry: (i: number) => void;
  onFinal: (kind: "both" | "none", n: number) => void;
  onFinalCheck: () => void;
  onShowAll: () => void;
  onExit: () => void;
}) {
  const f = st.focus;
  const checkedN = st.ans.filter((a) => a.checked).length;
  const correctN = st.ans.filter((a) => a.checked && a.correct).length;
  const chip = (i: number) => {
    const a = st.ans[i];
    const touched = a.line || a.point || a.lines.length > 0 || !!a.center || a.count != null;
    return (
      <button
        key={i}
        onClick={() => onFocus(i)}
        title={`${i + 1}. ${SHEET_DEFS[i].name}`}
        className={`grid h-7 w-7 place-items-center rounded-full text-[11px] font-extrabold transition ${
          a.checked ? (a.correct ? "bg-emerald-500 text-white" : "bg-rose-500 text-white") : touched ? "bg-indigo-100 text-indigo-700" : "bg-slate-100 text-slate-500"
        } ${f === i ? "ring-2 ring-indigo-600 ring-offset-1" : ""}`}
      >
        {i + 1}
      </button>
    );
  };
  const sameSet = (x: number[], y: number[]) => x.length === y.length && x.every((v) => y.includes(v));
  const finalOk = answerKey ? { both: sameSet(st.both, answerKey.both), none: sameSet(st.none, answerKey.none) } : null;
  const btn = "rounded-lg px-3 py-2 text-xs font-bold transition";
  return (
    <>
      <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(96vw,660px)] -translate-x-1/2">
        <div data-sheet-top className="pointer-events-auto rounded-2xl border-2 border-indigo-300 bg-white/95 p-2.5 shadow-2xl backdrop-blur">
          <div className="mb-1.5 flex items-center gap-2">
            <span className="shrink-0 text-sm font-extrabold text-indigo-800">📝 대칭인 도형 찾기</span>
            <span className="truncate text-xs font-bold text-slate-500">선대칭도형 · 점대칭도형</span>
            <div className="ml-auto flex shrink-0 items-center gap-1.5">
              <button
                onClick={onShowAll}
                className={`${btn} px-2 py-1 ${st.showAll ? "bg-emerald-600 text-white" : "border border-emerald-300 bg-emerald-50 text-emerald-800 hover:bg-emerald-100"}`}
                title="모든 도형의 정답(대칭축·대칭의 중심·알맞은 동그라미)을 보여 줘요 — 종이 학습지 채점용"
              >
                {st.showAll ? "👩‍🏫 정답 숨기기" : "👩‍🏫 정답 모두 보기"}
              </button>
              <button
                onClick={() => {
                  if (window.confirm("학습지 활동을 그만둘까요? 표시한 답이 사라져요.")) onExit();
                }}
                className="text-xs font-bold text-slate-400 hover:text-slate-600"
              >
                그만두기 ✕
              </button>
            </div>
          </div>
          <div className="mb-1.5 flex flex-wrap items-center gap-1">
            <button onClick={() => onFocus(null)} className={`${btn} mr-1 px-2 py-1 ${f == null ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"}`}>
              ▦ 전체
            </button>
            {SHEET_DEFS.map((_, i) => chip(i))}
          </div>
          {f == null ? (
            <div className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] leading-snug text-slate-700">
              <div>
                <b>①</b> 알맞은 것에 ○(<b>선대칭도형 / 점대칭도형</b>, 둘 다·둘 다 아님도 있어요) <b>②</b> 선대칭도형은 <b className="text-rose-600">대칭축을 모두</b> 긋고 개수 고르기 <b>③</b> 점대칭도형은 <b className="text-rose-600">대칭의 중심</b> 콕(●)
              </div>
              <div className="mt-0.5 font-bold text-indigo-700">
                👆 도형 카드를 눌러 시작해요 · 확인 {checkedN}/12 · 맞힘 {correctN}
              </div>
            </div>
          ) : (
            (() => {
              const a = st.ans[f];
              const lock = a.checked;
              return (
                <div>
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-base font-extrabold text-slate-800">
                      {"①②③④⑤⑥⑦⑧⑨⑩⑪⑫"[f]} {SHEET_DEFS[f].name}
                    </span>
                    <div className="ml-auto flex gap-1">
                      <button disabled={f === 0} onClick={() => onFocus(f - 1)} className={`${btn} border border-slate-200 bg-white px-2 py-1 text-slate-600 disabled:opacity-30`}>
                        ◀
                      </button>
                      <button disabled={f === 11} onClick={() => onFocus(f + 1)} className={`${btn} border border-slate-200 bg-white px-2 py-1 text-slate-600 disabled:opacity-30`}>
                        ▶
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-bold text-slate-500">①</span>
                    {(["line", "point"] as const).map((kd) => (
                      <button
                        key={kd}
                        disabled={lock}
                        onClick={() => onToggle(f, kd)}
                        className={`${btn} border-2 ${
                          (kd === "line" ? a.line : a.point) ? "border-indigo-600 bg-indigo-50 text-indigo-800" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                        } disabled:cursor-default`}
                      >
                        {(kd === "line" ? a.line : a.point) ? "◯ " : ""}
                        {kd === "line" ? "선대칭도형" : "점대칭도형"}
                      </button>
                    ))}
                    <span className="text-[11px] text-slate-400">둘 다 아니면 비워 두세요</span>
                  </div>
                  {a.line && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-1">
                      <span className="text-[11px] font-bold text-slate-500">② 대칭축</span>
                      {[1, 2, 3, 4, 5, 6].map((n) => (
                        <button
                          key={n}
                          disabled={lock}
                          onClick={() => onCount(f, n)}
                          className={`grid h-7 w-7 place-items-center rounded-lg text-xs font-extrabold ${
                            a.count === n ? "bg-pink-600 text-white" : "bg-pink-50 text-pink-700 hover:bg-pink-100"
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                      <span className="text-[11px] font-bold text-slate-500">개</span>
                      <span className="ml-1 text-[11px] text-slate-500">✏️ 도형 위를 끌어서 대칭축을 모두 그어요 (그은 선 {a.lines.length}개)</span>
                    </div>
                  )}
                  {a.point && (
                    <div className="mt-1.5 text-[11px] text-slate-500">
                      <span className="font-bold">③ 대칭의 중심</span> — 도형 위를 콕 찍어요 {a.center ? <b className="text-emerald-600">● 찍었어요</b> : <b className="text-amber-600">아직이에요</b>}
                    </div>
                  )}
                  {a.checked && (
                    <div className={`mt-2 rounded-xl border px-3 py-1.5 text-xs font-semibold leading-relaxed ${a.correct ? "border-emerald-200 bg-emerald-50 text-emerald-900" : "border-amber-200 bg-amber-50 text-amber-900"}`}>
                      {a.correct && <div className="text-sm font-extrabold">🎉 모두 맞았어요!</div>}
                      <div className="grid gap-x-3 sm:grid-cols-2">
                        {a.detail.map((d) => (
                          <div key={d}>{d}</div>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="mt-2 flex flex-wrap items-center justify-end gap-1.5">
                    {!lock ? (
                      <>
                        <button disabled={!a.lines.length} onClick={() => onUndoLine(f)} className={`${btn} border border-slate-200 bg-white text-slate-600 disabled:opacity-30`}>
                          ⌫ 마지막 선 지우기
                        </button>
                        <button onClick={() => onClear(f)} className={`${btn} border border-slate-200 bg-white text-slate-600`}>
                          ↺ 모두 지우기
                        </button>
                        <button onClick={() => onCheck(f)} className={`${btn} bg-indigo-600 px-4 text-sm text-white shadow hover:bg-indigo-700`}>
                          ✓ 확인
                        </button>
                      </>
                    ) : (
                      <>
                        {!a.correct && (
                          <button onClick={() => onRetry(f)} className={`${btn} border border-slate-200 bg-white text-slate-600`}>
                            ✏️ 다시 해 보기
                          </button>
                        )}
                        <button onClick={() => onFocus(f < 11 ? f + 1 : null)} className={`${btn} bg-indigo-600 px-4 text-sm text-white shadow hover:bg-indigo-700`}>
                          {f < 11 ? "다음 ▶" : "▦ 전체 보기"}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })()
          )}
        </div>
      </div>
      {f == null && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 w-[min(96vw,660px)] -translate-x-1/2">
          <div data-sheet-bottom className="pointer-events-auto rounded-2xl border-2 border-dashed border-slate-300 bg-white/95 px-3 py-2 shadow-xl backdrop-blur">
            {(["both", "none"] as const).map((kd) => (
              <div key={kd} className="mb-1 flex flex-wrap items-center gap-1">
                <span className="mr-1 w-[168px] shrink-0 text-[11px] font-bold text-slate-700">
                  ◆ {kd === "both" ? "선대칭이면서 점대칭인 것" : "둘 다 아닌 것"}
                  {st.finalChecked && finalOk && <span className="ml-1">{finalOk[kd] ? "✅" : "❌"}</span>}
                </span>
                {SHEET_DEFS.map((_, i) => {
                  const on = (kd === "both" ? st.both : st.none).includes(i + 1);
                  const truth = (kd === "both" ? answerKey?.both : answerKey?.none)?.includes(i + 1);
                  const reveal = st.showAll || (st.finalChecked && finalOk && !finalOk[kd]);
                  return (
                    <button
                      key={i}
                      onClick={() => onFinal(kd, i + 1)}
                      className={`grid h-6 w-6 place-items-center rounded-full text-[10px] font-extrabold ${
                        on ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-500 hover:bg-slate-200"
                      } ${reveal && truth ? "ring-2 ring-emerald-500 ring-offset-1" : ""}`}
                    >
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            ))}
            <div className="flex items-center justify-between">
              <span className="text-[11px] text-slate-500">
                {st.finalChecked && finalOk
                  ? finalOk.both && finalOk.none
                    ? "🎉 두 문제 모두 맞았어요!"
                    : "초록 테두리가 정답이에요. 다시 골라 볼까요?"
                  : "번호를 눌러 골라요 (여러 개 가능)"}
              </span>
              <button onClick={onFinalCheck} className={`${btn} bg-slate-800 py-1 text-white hover:bg-slate-900`}>
                ✓ 확인
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

// 🎬 대칭 실험실 패널 — 위: 실험 고르기·조작 / 아래: 결과 설명
const DEMO_TABS: { kind: SymDemoKind; icon: string; label: string }[] = [
  { kind: "line", icon: "🪞", label: "선대칭 · 접기" },
  { kind: "point", icon: "🔃", label: "점대칭 · 돌리기" },
  { kind: "cong", icon: "🤝", label: "합동 · 포개기" },
];
const josa = (word: string, withBatchim: string, without: string) => {
  const ch = word.charCodeAt(word.length - 1);
  if (ch < 0xac00 || ch > 0xd7a3) return word + without;
  return word + ((ch - 0xac00) % 28 ? withBatchim : without);
};
function SymDemoPanel({
  demo,
  topPx,
  muted,
  onKind,
  onNew,
  onAxis,
  onPlay,
  onScrub,
  onToCorr,
  onClose,
}: {
  demo: SymDemo;
  topPx: number;
  muted: boolean;
  onKind: (k: SymDemoKind) => void;
  onNew: (negative: boolean) => void;
  onAxis: (i: number) => void;
  onPlay: () => void;
  onScrub: (t: number) => void;
  onToCorr: () => void;
  onClose: () => void;
}) {
  const d = demo;
  const done = d.t >= 0.999;
  const match = demoMatch(d);
  const lines = d.kind === "line" ? demoFoldLines(d.A) : [];
  const info = symmetryInfo(d.A);
  const pr = demoPairs(d);
  const isUser = d.name === "선택한 도형";

  useEffect(() => {
    if (done && match && d.dir === 1 && !muted) playDing(2);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const verb = d.kind === "line" ? "접어 보기" : d.kind === "point" ? "180° 돌려 보기" : "포개 보기";
  const back = d.kind === "line" ? "펼치기" : d.kind === "point" ? "되돌리기" : "제자리로";
  const playLabel = d.playing ? "⏸ 멈춤" : done ? `↩ ${back}` : d.t > 0.001 ? "▶ 계속" : `▶ ${verb}`;
  const negLabel = d.kind === "line" ? "🤔 선대칭이 아닌 도형" : d.kind === "point" ? "🤔 점대칭이 아닌 도형" : "🤔 크기가 다르면?";
  const question =
    d.kind === "line"
      ? "이 선을 따라 접으면 두 쪽이 완전히 겹칠까요? 예상해 보고 눌러 보세요!"
      : d.kind === "point"
      ? "📌 가운데에 핀을 꽂고 투명 종이를 180° 돌리면, 처음 도형과 완전히 겹칠까요?"
      : "보라색 도형을 밀고·돌리고·뒤집어서 왼쪽 도형에 완전히 포갤 수 있을까요?";
  const phases = d.cong ? congPhases(d.cong) : [];
  const PH_LABEL = { slide: "밀기", rotate: "돌리기", flip: "뒤집기" } as const;
  const curPhase = phases.length ? Math.min(phases.length - 1, Math.floor(d.t * phases.length - 1e-9)) : -1;

  // 결과 문장
  let resTitle = "";
  let resBody: string[] = [];
  if (done) {
    const nm = isUser ? "이 도형" : d.name;
    if (d.kind === "line") {
      if (match) {
        resTitle = `🎉 완전히 겹쳐요! 이 접는 선이 대칭축 → ${josa(nm, "은", "는")} 선대칭도형이에요.`;
        resBody = ["대응점을 이은 선분은 대칭축과 수직으로 만나고, 대칭축이 그 선분을 똑같이 둘로 나눠요."];
        if (info.axisAngles.length > 1) resBody.push(`💡 이 도형의 대칭축은 모두 ${info.axisAngles.length}개! 다른 접는 선으로도 접어 보세요.`);
      } else if (info.axisAngles.length > 0) {
        resTitle = "❌ 이 선으로 접으면 꼭 맞게 겹치지 않아요.";
        resBody = ["💡 다른 접는 선을 골라 다시 접어 보세요. 완전히 겹치는 선이 있어요!"];
      } else {
        resTitle = `❌ 겹치지 않아요. ${josa(nm, "은", "는")} 어느 선으로 접어도 완전히 겹치지 않아요 → 선대칭도형이 아니에요.`;
        if (info.pointSym) resBody = ["💡 그런데 180° 돌리면 겹쳐요! 위의 🔃 점대칭 · 돌리기로 확인해 보세요."];
      }
    } else if (d.kind === "point") {
      if (match) {
        resTitle = `🎉 180° 돌렸더니 처음 도형과 완전히 겹쳐요! 핀을 꽂은 점이 대칭의 중심 → ${josa(nm, "은", "는")} 점대칭도형이에요.`;
        resBody = ["대응점을 이은 선분은 모두 대칭의 중심을 지나고, 중심이 그 선분을 똑같이 둘로 나눠요."];
      } else {
        resTitle = `❌ 180° 돌리면 처음 도형과 겹치지 않아요 → ${josa(nm, "은", "는")} 점대칭도형이 아니에요.`;
        if (info.axisAngles.length > 0) resBody = ["💡 대신 선을 따라 접으면 겹쳐요! 위의 🪞 선대칭 · 접기로 확인해 보세요."];
      }
    } else {
      if (match) {
        resTitle = "🎉 밀고·돌리고·뒤집었더니 완전히 포개져요 → 두 도형은 서로 합동이에요.";
        resBody = ["합동인 두 도형은 대응변의 길이가 같고, 대응각의 크기도 같아요."];
      } else {
        resTitle = "❌ 모양은 같지만 크기가 달라서 완전히 포개지지 않아요 → 합동이 아니에요.";
        resBody = ["💡 합동은 모양과 크기가 모두 같아서 포개었을 때 완전히 겹치는 것이에요."];
      }
    }
  }
  const pairText = (() => {
    if (!done || !match) return "";
    const seen = new Set<number>();
    const parts: string[] = [];
    const onAxis: string[] = [];
    const order = labelOrder(d.A);
    for (const i of order) {
      const j = pr.partner[i];
      if (d.kind === "cong") {
        parts.push(`${pr.names[i]}↔${pr.namesB[i]}`);
        continue;
      }
      if (j < 0 || seen.has(i)) continue;
      seen.add(i);
      seen.add(j);
      if (j === i) onAxis.push(pr.names[i]);
      else parts.push(`${pr.names[i]}↔${pr.names[j]}`);
    }
    return `같은 색 점끼리 만나요 — 대응점 ${parts.join(", ")}${onAxis.length ? ` · 대칭축 위의 점 ${onAxis.join(", ")}` : ""}`;
  })();

  const btn = "rounded-lg px-2.5 py-1.5 text-xs font-bold transition";
  return (
    <>
      <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(96vw,640px)] -translate-x-1/2">
        <div className="pointer-events-auto rounded-2xl border-2 border-violet-300 bg-white/95 p-3 shadow-2xl backdrop-blur">
          <div className="mb-2 flex items-center gap-2">
            <span className="shrink-0 text-sm font-extrabold text-violet-700">🎬 대칭 실험실</span>
            <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto rounded-xl bg-violet-50 p-0.5">
              {DEMO_TABS.map((tb) => (
                <button
                  key={tb.kind}
                  onClick={() => onKind(tb.kind)}
                  className={`flex-1 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-bold transition ${
                    d.kind === tb.kind ? "bg-violet-600 text-white shadow" : "text-violet-700 hover:bg-violet-100"
                  }`}
                >
                  {tb.icon} {tb.label}
                </button>
              ))}
            </div>
            <button onClick={onClose} title="닫기 (Esc)" className="shrink-0 text-xs font-bold text-slate-400 hover:text-slate-600">
              닫기 ✕
            </button>
          </div>
          <div className="mb-2 flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-slate-100 px-2 py-1 text-xs font-extrabold text-slate-700">
              {d.kind === "cong" ? `${d.name} 두 개` : d.name}
            </span>
            <button onClick={() => onNew(false)} className={`${btn} border border-violet-200 bg-white text-violet-700 hover:bg-violet-50`}>
              🎲 다른 도형
            </button>
            <button onClick={() => onNew(true)} className={`${btn} border border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100`}>
              {negLabel}
            </button>
          </div>
          {d.kind === "line" && (
            <div className="mb-2 flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-[11px] font-bold text-slate-500">접는 선</span>
              {lines.map((L, i) => (
                <button
                  key={i}
                  onClick={() => onAxis(i)}
                  title="이 선을 따라 접어 봐요"
                  className={`grid h-8 w-9 place-items-center rounded-lg border transition ${
                    d.axisIdx === i ? "border-slate-800 bg-slate-800 text-white" : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <span className="block h-[3px] w-5 rounded-full bg-current" style={{ transform: `rotate(${(L.ang * 180) / Math.PI}deg)` }} />
                </button>
              ))}
            </div>
          )}
          <div className="flex items-center gap-2">
            <button
              onClick={onPlay}
              className="shrink-0 rounded-xl bg-violet-600 px-4 py-2.5 text-sm font-extrabold text-white shadow hover:bg-violet-700"
            >
              {playLabel}
            </button>
            <div className="min-w-0 flex-1">
              <input
                type="range"
                min={0}
                max={1000}
                value={Math.round(d.t * 1000)}
                onChange={(e) => onScrub(Number(e.target.value) / 1000)}
                aria-label="진행 정도"
                className="w-full accent-violet-600"
              />
              <div className="flex justify-between text-[10px] font-bold text-slate-400">
                {d.kind === "cong" ? (
                  phases.map((ph, i) => (
                    <span key={ph} className={i === curPhase && d.t > 0.001 ? "text-violet-700" : ""}>
                      {"①②③"[i]} {PH_LABEL[ph]}
                    </span>
                  ))
                ) : d.kind === "point" ? (
                  <>
                    <span>0°</span>
                    <span className="text-violet-700">{Math.round(180 * d.t)}° 돌림</span>
                    <span>180°</span>
                  </>
                ) : (
                  <>
                    <span>펼침</span>
                    <span>접힘</span>
                  </>
                )}
              </div>
            </div>
          </div>
          {d.t < 0.001 && !d.playing && <div className="mt-1.5 text-xs font-semibold text-slate-500">🤔 {question}</div>}
        </div>
      </div>
      {done && (
        <div className="pointer-events-none absolute bottom-3 left-1/2 z-30 w-[min(96vw,640px)] -translate-x-1/2">
          <div
            className={`pop-in pointer-events-auto rounded-2xl border-2 px-4 py-3 shadow-2xl backdrop-blur ${
              match ? "border-emerald-300 bg-emerald-50/95" : "border-amber-300 bg-amber-50/95"
            }`}
          >
            <div className={`text-sm font-extrabold leading-snug ${match ? "text-emerald-800" : "text-amber-900"}`}>{resTitle}</div>
            {pairText && <div className="mt-1 text-xs font-bold text-slate-700 sm:text-[13px]">{pairText}</div>}
            {resBody.map((b) => (
              <div key={b} className="mt-0.5 hidden text-xs leading-relaxed text-slate-600 sm:block">
                {b}
              </div>
            ))}
            {match && (
              <div className="mt-2 hidden justify-end sm:flex">
                <button onClick={onToCorr} className="rounded-lg bg-slate-800 px-3 py-1.5 text-xs font-bold text-white hover:bg-slate-900">
                  🔍 대응변·대응각까지 살펴보기
                </button>
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// 🔎 대칭 찾기 게임 패널 (상단 중앙)
const SYM_KIND_LABEL = { pick: "도형 찾기", axis: "대칭축 긋기", center: "대칭의 중심" } as const;
function SymGamePanel({
  game,
  topPx,
  muted,
  onCheck,
  onAxisDone,
  onReveal,
  onNext,
  onRestart,
  onExit,
}: {
  game: SymGameState;
  topPx: number;
  muted: boolean;
  onCheck: () => void;
  onAxisDone: () => void;
  onReveal: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
}) {
  const total = game.tasks.length;
  const finished = game.index >= total;
  const task = finished ? null : game.tasks[game.index];
  const done = game.status === "done";

  useEffect(() => {
    if (done && game.correctNow && !muted) playDing(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done, game.index]);

  if (finished) {
    const pct = Math.round((game.score / total) * 100);
    const stars = pct >= 90 ? "🏆" : pct >= 70 ? "🌟" : pct >= 50 ? "✨" : "🌱";
    return (
      <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,520px)] -translate-x-1/2">
        <div className="pointer-events-auto relative overflow-hidden rounded-2xl border-2 border-violet-300 bg-white/95 p-5 text-center shadow-2xl backdrop-blur">
          {pct >= 50 && (
            <div className="pointer-events-none absolute inset-0">
              {Array.from({ length: 18 }).map((_, i) => (
                <span key={i} className="confetti-piece" style={{ left: `${(i * 5.5 + 3) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }}>
                  {CONFETTI[i % CONFETTI.length]}
                </span>
              ))}
            </div>
          )}
          <div className="pop-in text-4xl">{stars}</div>
          <div className="mt-2 text-lg font-extrabold text-slate-800">대칭 찾기 완주!</div>
          <div className="mt-2 text-3xl font-extrabold text-violet-600">
            {game.score} <span className="text-lg text-slate-500">/ {total}</span>
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            {game.results.map((r, i) => (
              <span
                key={i}
                title={`${i + 1}번 ${SYM_KIND_LABEL[game.tasks[i].kind]}`}
                className={`grid h-6 w-6 place-items-center rounded-full text-[10px] font-bold ${
                  r === "correct" ? "bg-emerald-500 text-white" : r === "wrong" ? "bg-rose-400 text-white" : "bg-slate-200 text-slate-500"
                }`}
              >
                {i + 1}
              </span>
            ))}
          </div>
          <div className="mt-3 rounded-xl bg-violet-50 px-3 py-2 text-left text-xs leading-relaxed text-violet-900">
            <b>🪞 선대칭도형</b>: 한 직선(대칭축)을 따라 접으면 완전히 겹쳐요. 대칭축은 여러 개일 수도 있어요.
            <br />
            <b>🔃 점대칭도형</b>: 한 점(대칭의 중심)을 중심으로 180° 돌리면 완전히 겹쳐요. 대칭의 중심은 단 하나!
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <button onClick={onRestart} className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white hover:bg-violet-700">
              ↺ 새 문제로 다시
            </button>
            <button onClick={onExit} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
              종료
            </button>
          </div>
        </div>
      </div>
    );
  }

  const t = task!;
  const name = t.kind === "pick" ? "" : SYM_LIB[t.item].name;
  const prompt =
    t.kind === "pick"
      ? t.target === "line"
        ? "🪞 선대칭도형을 모두 찾아 눌러 보세요!"
        : "🔃 점대칭도형을 모두 찾아 눌러 보세요!"
      : t.kind === "axis"
      ? `✏️ ${name}의 대칭축을 모두 그어 보세요!`
      : `🎯 ${name}의 대칭의 중심을 콕 찍어 보세요!`;
  const sub =
    t.kind === "pick"
      ? t.target === "line"
        ? "한 직선을 따라 접었을 때 완전히 겹치는 도형이에요. 고른 뒤 ‘확인’을 눌러요."
        : "어떤 점을 중심으로 180° 돌렸을 때 처음 도형과 완전히 겹치는 도형이에요. 고른 뒤 ‘확인’을 눌러요."
      : t.kind === "axis"
      ? "도형 위를 손가락(마우스)으로 길게 끌어 선을 그어요. 다 찾았으면 ‘다 그었어요’를 눌러요."
      : "도형을 180° 돌려도 그 자리에 있는 점이에요. 그 점을 눌러요.";
  const good = done && game.correctNow;
  const fbTone = !game.feedback
    ? ""
    : done
    ? good
      ? "border-emerald-200 bg-emerald-50 text-emerald-800"
      : "border-amber-200 bg-amber-50 text-amber-900"
    : game.feedback.startsWith("✅") || game.feedback.startsWith("👍")
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : "border-rose-200 bg-rose-50 text-rose-800";

  return (
    <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,600px)] -translate-x-1/2">
      <div className="pointer-events-auto rounded-2xl border-2 border-violet-300 bg-white/95 p-3.5 shadow-2xl backdrop-blur">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-violet-700">
              🔎 대칭 찾기 {game.index + 1} / {total}
            </span>
            <span className="rounded-md bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">{SYM_KIND_LABEL[t.kind]}</span>
            <span className="text-xs font-bold text-slate-500">점수 {game.score}</span>
          </div>
          <button
            onClick={() => {
              if (window.confirm("대칭 찾기를 그만둘까요? 점수와 진행이 사라져요.")) onExit();
            }}
            className="shrink-0 text-xs font-bold text-slate-400 hover:text-slate-600"
          >
            그만두기 ✕
          </button>
        </div>
        <div className="mb-2 flex flex-wrap gap-0.5">
          {game.results.map((r, i) => (
            <span
              key={i}
              className={`h-1.5 w-4 rounded-full ${
                r === "correct" ? "bg-emerald-500" : r === "wrong" ? "bg-rose-400" : i === game.index ? "bg-violet-300" : "bg-slate-200"
              }`}
            />
          ))}
        </div>
        <div className="text-base font-extrabold leading-snug text-slate-800">{prompt}</div>
        {!done && !game.feedback && <div className="mt-0.5 text-xs leading-relaxed text-slate-500">{sub}</div>}
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {game.feedback ? (
            <div className={`min-w-[200px] flex-1 rounded-xl border px-3 py-1.5 text-[13px] font-bold leading-snug ${fbTone}`}>{game.feedback}</div>
          ) : (
            <span className="flex-1 text-xs font-bold text-slate-500">
              {t.kind === "pick" ? `고른 도형 ${game.picked.length}개` : t.kind === "axis" ? `찾은 대칭축 ${game.found.length}개` : ""}
            </span>
          )}
          <div className="ml-auto flex shrink-0 gap-2">
            {!done && t.kind === "pick" && (
              <button
                onClick={onCheck}
                disabled={game.picked.length === 0}
                className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white shadow hover:bg-violet-700 disabled:opacity-40"
              >
                ✓ 확인
              </button>
            )}
            {!done && t.kind !== "pick" && (
              <button onClick={onReveal} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
                정답 보기
              </button>
            )}
            {!done && t.kind === "axis" && (
              <button
                onClick={onAxisDone}
                disabled={game.found.length === 0}
                className="rounded-lg bg-violet-600 px-4 py-2 text-sm font-bold text-white shadow hover:bg-violet-700 disabled:opacity-40"
              >
                ✓ 다 그었어요
              </button>
            )}
            {done && (
              <button onClick={onNext} className="pop-in rounded-lg bg-violet-600 px-5 py-2 text-sm font-bold text-white shadow hover:bg-violet-700">
                {game.index + 1 >= total ? "🏁 결과 보기" : "다음 ▶"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// 🔍 대응 찾기 패널 — 탭(점·변·각) · 한 쌍씩 ◀ ▶ · 전체 보기 · 큰 문장 설명
function CorrPanel({
  reason,
  corr,
  options,
  basisIdx,
  onBasis,
  list,
  tab,
  onTab,
  idx,
  onIdx,
  onClose,
  pos,
  dragRef,
  dragHandle,
  onResetPos,
  topPx,
  pairHint,
  onMakeSym,
}: {
  pairHint?: { line: boolean; point: boolean } | null;
  onMakeSym?: (kind: "line" | "point") => void;
  reason: string | null;
  corr: Corr | null;
  options: { label: string }[];
  basisIdx: number;
  onBasis: (i: number) => void;
  list: CorrItem[];
  tab: CorrTab;
  onTab: (t: CorrTab) => void;
  idx: number;
  onIdx: (i: number) => void;
  onClose?: () => void;
  pos: { x: number; y: number } | null;
  dragRef: React.RefObject<HTMLDivElement>;
  dragHandle: object;
  onResetPos: () => void;
  topPx: number;
}) {
  const [collapsed, setCollapsed] = useState(false);
  const style: React.CSSProperties = pos ? { left: pos.x, top: pos.y } : { right: 12, top: topPx };
  const cur = corr && idx >= 0 && list[idx] ? corrDescribe(corr, tab, list[idx]) : null;
  const color = CORR_COLORS[(idx < 0 ? 0 : idx) % CORR_COLORS.length];
  const n = corr?.A.length ?? 0;
  const title = !corr
    ? "🔍 대응 찾기"
    : corr.kind === "pair"
    ? `🤝 합동 · ${n === 3 ? "삼각형" : n === 4 ? "사각형" : `${n}각형`} ${labelOrder(corr.A).map((i) => corr.labelsA[i]).join("")} ≡ ${labelOrder(corr.A).map((i) => corr.labelsB[corr.map[i]]).join("")}`
    : corr.kind === "line"
    ? "🪞 선대칭도형"
    : "🔃 점대칭도형";
  const rule = !corr
    ? ""
    : corr.kind === "pair"
    ? "합동인 두 도형은 대응변의 길이와 대응각의 크기가 각각 같아요."
    : corr.kind === "line"
    ? "선대칭도형은 대응변의 길이와 대응각의 크기가 각각 같고, 대응점을 이은 선분은 대칭축과 수직으로 만나며 대칭축이 그 선분을 똑같이 나눠요."
    : "점대칭도형은 대응변의 길이와 대응각의 크기가 각각 같고, 대응점을 이은 선분은 대칭의 중심을 지나며 중심이 그 선분을 똑같이 나눠요.";
  const nameA = corr ? labelOrder(corr.A).map((i) => corr.labelsA[i]).join("") : "";
  const nameB = corr ? labelOrder(corr.A).map((i) => corr.labelsB[corr.map[i]]).join("") : "";
  const tabs: { id: CorrTab; label: string; icon: string }[] = [
    { id: "point", label: "대응점", icon: "●" },
    { id: "side", label: "대응변", icon: "━" },
    { id: "angle", label: "대응각", icon: "∠" },
  ];
  return (
    <div ref={dragRef} style={style} className="absolute z-30 w-[min(92vw,320px)] rounded-2xl border-2 border-indigo-200 bg-white/97 shadow-2xl backdrop-blur">
      <div className="flex items-center gap-1 rounded-t-2xl border-b border-indigo-100 bg-indigo-50/80 px-2 py-1.5">
        <Grip handle={dragHandle} onReset={onResetPos} className="h-6 w-4" />
        <div className="min-w-0 flex-1 truncate text-sm font-extrabold text-indigo-900">{title}</div>
        <button
          onClick={() => setCollapsed((v) => !v)}
          title={collapsed ? "펼치기" : "접기"}
          className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700"
        >
          {collapsed ? "▸" : "▾"}
        </button>
        {onClose && (
          <button onClick={onClose} title="대응 찾기 끄기" className="grid h-8 w-8 place-items-center rounded-lg text-slate-400 hover:bg-white hover:text-slate-700">
            ✕
          </button>
        )}
      </div>
      {!collapsed && <div className="p-3">
        {!corr ? (
          <div className="rounded-xl bg-slate-50 px-3 py-3 text-sm font-semibold leading-relaxed text-slate-600">{reason}</div>
        ) : (
          <>
            {options.length > 1 && (
              <div className="mb-2 flex flex-wrap gap-1">
                {options.map((o, i) => (
                  <button
                    key={i}
                    onClick={() => onBasis(i)}
                    className={`rounded-full px-2.5 py-1 text-xs font-bold transition ${
                      i === basisIdx ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
                    }`}
                  >
                    {o.label}
                  </button>
                ))}
              </div>
            )}
            {pairHint && onMakeSym && (pairHint.line || pairHint.point) && (
              <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-2.5 py-2">
                <div className="text-xs font-semibold leading-snug text-amber-900">
                  {pairHint.line && pairHint.point
                    ? "💡 두 도형은 합동이지만, 그대로 밀어서 옮긴 자리라 두 도형 사이에 대칭축도 대칭의 중심도 없어요."
                    : pairHint.line
                    ? "💡 두 도형 사이에 대칭축은 없어요 (선대칭의 위치가 아니에요)."
                    : "💡 두 도형 사이에 대칭의 중심은 없어요 (점대칭의 위치가 아니에요)."}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1">
                  {pairHint.line && (
                    <button
                      onClick={() => onMakeSym("line")}
                      className="rounded-lg bg-pink-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-pink-700"
                      title={`도형 ${nameB}을 도형 ${nameA}의 거울상으로 바꿔요 (↶ 되돌리기 가능)`}
                    >
                      🪞 {nameB}을 뒤집어 선대칭의 위치로
                    </button>
                  )}
                  {pairHint.point && (
                    <button
                      onClick={() => onMakeSym("point")}
                      className="rounded-lg bg-violet-600 px-2 py-1 text-[11px] font-bold text-white hover:bg-violet-700"
                      title={`도형 ${nameB}을 도형 ${nameA}을 180° 돌린 모양으로 바꿔요 (↶ 되돌리기 가능)`}
                    >
                      🔃 {nameB}을 180° 돌려 점대칭의 위치로
                    </button>
                  )}
                </div>
              </div>
            )}
            <div className="mb-2.5 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  onClick={() => onTab(t.id)}
                  className={`flex min-h-[40px] items-center justify-center gap-1 rounded-lg text-sm font-extrabold transition ${
                    tab === t.id ? "bg-white text-slate-900 shadow" : "text-slate-500 hover:text-slate-800"
                  }`}
                >
                  <span className="text-xs">{t.icon}</span>
                  {t.label}
                </button>
              ))}
            </div>
            {cur ? (
              <div className="rounded-xl border-2 px-3 py-2.5" style={{ borderColor: color, background: color + "12" }}>
                <div className="text-lg font-extrabold leading-tight" style={{ color }}>
                  {cur.big}
                </div>
                <div className="mt-1 text-[13px] font-semibold leading-snug text-slate-700">{cur.text}</div>
                {cur.prop && <div className="mt-1.5 rounded-lg bg-white/80 px-2 py-1.5 text-xs font-bold leading-snug text-indigo-700">📐 {cur.prop}</div>}
              </div>
            ) : (
              <div className="rounded-xl bg-slate-50 px-3 py-2.5 text-[13px] font-semibold leading-snug text-slate-600">
                🌈 같은 색끼리 짝이에요! ◀ ▶로 한 쌍씩 살펴보세요.
              </div>
            )}
            <div className="mt-2.5 flex items-center gap-1.5">
              <button
                onClick={() => onIdx(idx <= 0 ? list.length - 1 : idx - 1)}
                className="grid h-11 w-11 place-items-center rounded-xl border border-slate-200 bg-white text-lg font-bold text-slate-700 hover:bg-slate-50"
                aria-label="이전 짝"
              >
                ◀
              </button>
              <div className="flex-1 text-center text-sm font-extrabold text-slate-700">{idx < 0 ? `전체 ${list.length}쌍` : `${idx + 1} / ${list.length}`}</div>
              <button
                onClick={() => onIdx(idx < 0 || idx >= list.length - 1 ? 0 : idx + 1)}
                className="grid h-11 w-11 place-items-center rounded-xl bg-indigo-600 text-lg font-bold text-white hover:bg-indigo-700"
                aria-label="다음 짝"
              >
                ▶
              </button>
              <button
                onClick={() => onIdx(idx < 0 ? 0 : -1)}
                className={`h-11 rounded-xl px-2.5 text-xs font-extrabold ${idx < 0 ? "bg-slate-900 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                전체
              </button>
            </div>
            {corr.kind === "pair" && (
              <div className="mt-2 text-center text-xs font-bold text-slate-500">
                대응점 {n}쌍 · 대응변 {n}쌍 · 대응각 {n}쌍
              </div>
            )}
            <div className="mt-2 rounded-lg bg-amber-50 px-2.5 py-2 text-xs font-semibold leading-snug text-amber-900">💡 {rule}</div>
          </>
        )}
      </div>}
    </div>
  );
}

function InfoCard({
  selected,
  boardMode,
  count,
  totalArea,
  totalPeri,
  hideArea,
  topPx,
  pos,
  onMove,
  onResetPos,
  showAngles,
  showSym,
  multi,
  collapsed,
  onToggleCollapsed,
  piMode,
  onPiMode,
  onSnapArea,
}: {
  selected: Shape | null;
  boardMode: boolean;
  count: number;
  totalArea: number;
  totalPeri: number;
  hideArea?: boolean;
  topPx: number;
  pos: { x: number; y: number } | null;
  onMove: (p: { x: number; y: number }) => void;
  onResetPos: () => void;
  showAngles?: boolean;
  showSym?: boolean;
  multi?: { count: number; area: number; peri: number; pair?: { line: boolean; point: boolean; congruent: boolean } | null } | null;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  piMode?: 3 | 3.1 | 3.14;
  onPiMode?: (v: 3 | 3.1 | 3.14) => void;
  onSnapArea?: () => void;
}) {
  const kind = useMemo(() => (selected ? detectShapeKind(selected.points) : null), [selected]);
  const cardRef = useRef<HTMLDivElement>(null);
  const grabRef = useRef<{ ox: number; oy: number } | null>(null);
  function onDownDrag(e: React.PointerEvent) {
    const el = cardRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    grabRef.current = { ox: e.clientX - r.left, oy: e.clientY - r.top };
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
  }
  function onMoveDrag(e: React.PointerEvent) {
    const g = grabRef.current;
    if (!g) return;
    const el = cardRef.current;
    const w = el?.offsetWidth ?? 300;
    const h = el?.offsetHeight ?? 120;
    const x = Math.max(4, Math.min(window.innerWidth - w - 4, e.clientX - g.ox));
    const y = Math.max(4, Math.min(window.innerHeight - h - 4, e.clientY - g.oy));
    onMove({ x, y });
  }
  function onUpDrag() {
    grabRef.current = null;
  }
  if (count === 0) return null;
  // 원(defKind.circle)이면 반지름 기반 원주율(piMode: 3/3.1/3.14) 공식으로 계산
  const circleDef = selected && typeof selected.defKind === "object" && selected.defKind !== null && "circle" in selected.defKind ? selected.defKind : null;
  const pi = piMode ?? 3.14;
  let area: number;
  let peri: number;
  let radiusCm: number | null = null;
  let rhombusDiag: { d1: number; d2: number } | null = null;
  if (circleDef) {
    const c = polygonCentroid(selected!.points);
    radiusCm = selected!.points.reduce((sum, p) => sum + Math.hypot(p.x - c.x, p.y - c.y), 0) / selected!.points.length / GRID;
    area = pi * radiusCm * radiusCm;
    peri = 2 * pi * radiusCm;
  } else {
    area = multi ? multi.area : selected ? polygonArea(selected.points) / (GRID * GRID) : totalArea;
    peri = multi ? multi.peri : selected ? displayPerimeterCm(selected.points) : totalPeri;
    // 마름모: 대각선 표시 → '대각선×대각선÷2 = 둘러싼 직사각형의 절반' 관계를 눈으로 확인
    if (selected && selected.defKind === "rhombus" && selected.points.length === 4) {
      const p = selected.points;
      rhombusDiag = {
        d1: Math.hypot(p[2].x - p[0].x, p[2].y - p[0].y) / GRID,
        d2: Math.hypot(p[3].x - p[1].x, p[3].y - p[1].y) / GRID,
      };
    }
  }
  const big = boardMode ? "text-4xl" : "text-2xl sm:text-3xl";
  if (collapsed) {
    return (
      <div
        ref={cardRef}
        style={pos ? { left: pos.x, top: pos.y } : { top: topPx }}
        className={`absolute z-10 rounded-full border border-slate-200 bg-white/95 shadow-xl backdrop-blur ${pos ? "" : "right-3"}`}
      >
        <div
          onPointerDown={onDownDrag}
          onPointerMove={onMoveDrag}
          onPointerUp={onUpDrag}
          className="flex cursor-move touch-none items-center gap-1 rounded-full px-2 py-1 text-slate-400"
          title="드래그해서 옮기기"
        >
          <span className="text-[10px] tracking-widest">⠿</span>
          <button
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onToggleCollapsed}
            className="rounded-full px-2 py-0.5 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
            title="넓이·둘레 카드 펴기"
          >
            📊 넓이·둘레 ▸
          </button>
        </div>
      </div>
    );
  }
  return (
    <div
      ref={cardRef}
      style={pos ? { left: pos.x, top: pos.y } : { top: topPx }}
      className={`absolute z-10 w-[min(64vw,300px)] rounded-2xl border border-slate-200 bg-white/95 shadow-xl backdrop-blur ${pos ? "" : "right-3"}`}
    >
      {/* 드래그 손잡이 */}
      <div
        onPointerDown={onDownDrag}
        onPointerMove={onMoveDrag}
        onPointerUp={onUpDrag}
        className="flex cursor-move touch-none items-center justify-between rounded-t-2xl px-2 py-1 text-slate-300 hover:bg-slate-50"
        title="드래그해서 옮기기"
      >
        <span className="text-xs tracking-widest">⠿⠿</span>
        <div className="flex items-center gap-1">
          {pos && (
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onResetPos}
              className="rounded px-1 text-[10px] font-bold text-slate-400 hover:text-slate-600"
              title="기본 위치로"
            >
              ↺ 위치
            </button>
          )}
          {onToggleCollapsed && (
            <button
              onPointerDown={(e) => e.stopPropagation()}
              onClick={onToggleCollapsed}
              className="rounded px-1 text-[11px] font-bold text-slate-400 hover:text-slate-600"
              title="넓이·둘레 카드 접기"
            >
              ▾
            </button>
          )}
        </div>
      </div>
      <div className="p-3 pt-1 sm:p-4 sm:pt-1">
      {multi ? (
        <>
        <div className="mb-3 text-base font-bold text-indigo-600">🧩 {multi.count}개 선택됨 · 합계</div>
        {multi.pair && (
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-pink-50 px-3.5 py-2.5 text-sm font-extrabold">
            <span className={multi.pair.line ? "text-pink-600" : "text-slate-400"}>🪞 선대칭의 위치 {multi.pair.line ? "○" : "✗"}</span>
            <span className={multi.pair.point ? "text-violet-600" : "text-slate-400"}>🔃 점대칭의 위치 {multi.pair.point ? "○" : "✗"}</span>
            <span className={multi.pair.congruent ? "text-emerald-600" : "text-slate-400"}>🤝 서로 합동 {multi.pair.congruent ? "○" : "✗"}</span>
          </div>
        )}
        </>
      ) : selected && kind ? (
        <div className="mb-3 flex items-center gap-2.5">
          <span className="h-8 w-8 shrink-0 rounded-lg ring-1 ring-black/5" style={{ backgroundColor: selected.color }} />
          <div className="leading-tight">
            <div className="text-lg font-extrabold text-slate-800">{circleDef ? "원" : selected.points.length >= 20 ? "곡선 도형" : kind.name}</div>
            <div className="text-xs font-medium text-amber-700">공식 · {circleDef ? `반지름 × 반지름 × ${pi}` : selected.points.length >= 20 ? "칸을 세어 어림해요" : kind.formula}</div>
          </div>
        </div>
      ) : (
        <div className="mb-3 text-base font-bold text-slate-500">📊 전체 도형 {count}개</div>
      )}
      {circleDef && radiusCm !== null && (
        <div className="mb-2 rounded-xl bg-sky-50 px-3.5 py-2 text-sm">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-semibold text-sky-500">반지름</div>
              <div className="text-xl font-extrabold text-sky-800">{fmtLen(radiusCm)}</div>
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-sky-500">원주율</div>
              <div className="flex gap-0.5 rounded-lg bg-white p-0.5">
                {([3, 3.1, 3.14] as const).map((v) => (
                  <button
                    key={v}
                    onClick={() => onPiMode?.(v)}
                    className={`rounded-md px-1.5 py-0.5 text-xs font-bold transition ${
                      pi === v ? "bg-sky-600 text-white" : "text-sky-600 hover:bg-sky-100"
                    }`}
                    title={`원주율을 ${v}(으)로 어림하여 계산`}
                  >
                    {v}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {rhombusDiag && (
        <div className="mb-2 rounded-xl bg-violet-50 px-3.5 py-2 text-sm">
          <div className="text-xs font-semibold text-violet-600">둘러싼 직사각형 (두 변 = 두 대각선)</div>
          <div className="text-xl font-extrabold text-violet-800">
            {fmtLen(rhombusDiag.d1).replace("cm", "")} × {fmtLen(rhombusDiag.d2)}
          </div>
          <div className="mt-0.5 text-xs font-medium text-violet-600">
            직사각형 넓이 {fmtArea(rhombusDiag.d1 * rhombusDiag.d2)} 의 <b>절반</b> = 마름모 넓이
          </div>
        </div>
      )}
      <div className="flex items-stretch gap-2.5">
        <div className="flex-1 rounded-xl bg-slate-50 px-3.5 py-2.5">
          <div className="text-xs font-semibold text-slate-400">넓이{circleDef ? ` (=r×r×${pi})` : rhombusDiag ? " (=대각선×대각선÷2)" : ""}</div>
          <div className={`font-extrabold leading-tight ${hideArea ? "text-slate-300" : "text-slate-900"} ${big}`}>
            {hideArea ? "?cm²" : fmtArea(area)}
          </div>
          {/* 넓이가 소수(무리수)로 떨어질 때 → 한 번에 딱 맞추기 */}
          {!hideArea && !circleDef && selected && selected.points.length >= 3 && !isAreaNice(area) && onSnapArea && (
            <button
              onClick={onSnapArea}
              title="도형을 살짝 조정해 넓이를 딱 떨어지는 값으로 자동으로 맞춰요"
              className="mt-1.5 w-full rounded-lg bg-amber-500 px-2 py-1.5 text-xs font-extrabold text-white shadow hover:bg-amber-600"
            >
              🎯 넓이 딱 맞추기
            </button>
          )}
        </div>
        <div className="flex-1 rounded-xl bg-slate-50 px-3.5 py-2.5">
          <div className="text-xs font-semibold text-slate-400">{circleDef ? `원주 (=지름×${pi})` : "둘레"}</div>
          <div className={`font-extrabold leading-tight text-slate-900 ${big}`}>{fmtLen(peri)}</div>
        </div>
      </div>
      {/* 🪞 대칭 판별 (대칭 토글이 켜져 있을 때) — 5-2 합동과 대칭 */}
      {showSym && selected && (circleDef || (selected.points.length >= 3 && selected.points.length < 20)) && (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl bg-pink-50 px-3.5 py-2.5 text-sm font-extrabold">
          {circleDef ? (
            <>
              <span className="text-pink-600">🪞 선대칭 · 축이 무수히 많아요</span>
              <span className="text-violet-600">🔃 점대칭 ○</span>
            </>
          ) : (
            (() => {
              const info = symmetryInfo(selected.points);
              return (
                <>
                  <span className={info.axisAngles.length ? "text-pink-600" : "text-slate-400"}>
                    🪞 선대칭 {info.axisAngles.length ? `○ · 축 ${info.axisAngles.length}개` : "✗"}
                  </span>
                  <span className={info.pointSym ? "text-violet-600" : "text-slate-400"}>🔃 점대칭 {info.pointSym ? "○" : "✗"}</span>
                </>
              );
            })()
          )}
        </div>
      )}
      {showAngles && selected && selected.points.length >= 3 && !circleDef && (
        <div className="mt-2.5 rounded-xl bg-violet-50 px-3.5 py-2.5">
          <div className="text-xs font-semibold text-violet-500">내각의 합</div>
          <div className="text-2xl font-extrabold text-violet-700">{(selected.points.length - 2) * 180}°</div>
          <div className="mt-0.5 text-xs font-medium text-violet-600">
            {selected.points.length}각형 → 삼각형 {selected.points.length - 2}개 × 180°
          </div>
        </div>
      )}
      </div>
    </div>
  );
}

function ContextBar({
  shape,
  onRotate,
  onFlip,
  onScale,
  onColor,
  onDuplicate,
  onDelete,
  merged,
  inspecting,
  onToggleInspect,
  onSplit,
  onEquilateralize,
  onEquiangularize,
  isCircle,
  dragRef,
  dragHandle,
  pos,
  onResetPos,
  collapsed,
  onToggleCollapsed,
  onSymDemo,
}: {
  shape: Shape;
  onRotate: (deg: number) => void;
  onFlip: (axis: "horizontal" | "vertical") => void;
  onScale: (f: number) => void;
  onColor: (color: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  merged: boolean;
  inspecting: boolean;
  onToggleInspect: () => void;
  onSplit: () => void;
  onEquilateralize: () => void;
  onEquiangularize: () => void;
  isCircle?: boolean;
  dragRef: React.RefObject<HTMLDivElement>;
  dragHandle: object;
  pos: XY | null;
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onResetPos: () => void;
  onSymDemo?: () => void;
}) {
  const mini =
    "grid h-9 min-w-[38px] place-items-center rounded-lg border border-slate-200 bg-white px-2 text-sm font-semibold text-slate-700 hover:bg-slate-50";
  if (collapsed) {
    return (
      <div
        ref={dragRef}
        style={pos ? { left: pos.x, top: pos.y } : undefined}
        className={`absolute z-10 ${pos ? "" : "bottom-[84px] left-1/2 -translate-x-1/2 sm:bottom-20"}`}
      >
        <div className="flex items-center gap-1 rounded-full border border-amber-200 bg-white/95 px-1 py-0.5 shadow-lg backdrop-blur">
          <Grip handle={dragHandle} onReset={onResetPos} className="h-6 w-3 self-center" />
          <button
            onClick={onToggleCollapsed}
            className="rounded-full px-2 py-1 text-[11px] font-bold text-slate-600 hover:bg-slate-100"
            title="색상·회전 도구 펴기"
          >
            🎨 도형 도구 ▸
          </button>
        </div>
      </div>
    );
  }
  return (
    <div
      ref={dragRef}
      style={pos ? { left: pos.x, top: pos.y } : undefined}
      className={`absolute z-10 max-w-[96vw] overflow-x-auto ${pos ? "" : "bottom-[84px] left-1/2 -translate-x-1/2 sm:bottom-20"}`}
    >
      <div className="flex w-max items-end gap-3 rounded-2xl border border-amber-200 bg-white/95 px-2 py-2 shadow-xl backdrop-blur">
        <Grip handle={dragHandle} onReset={onResetPos} className="h-9 w-3 self-center" />
        {onToggleCollapsed && (
          <button
            onClick={onToggleCollapsed}
            className="grid h-9 w-6 place-items-center self-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            title="색상·회전 도구 접기"
          >
            ▾
          </button>
        )}
        {merged && (
          <MiniGroup label="조각">
            <button
              className={`grid h-9 place-items-center gap-1 rounded-lg border px-2 text-sm font-semibold transition ${
                inspecting ? "border-violet-500 bg-violet-600 text-white" : "border-violet-200 bg-violet-50 text-violet-700 hover:bg-violet-100"
              }`}
              onClick={onToggleInspect}
              title="합쳐진 도형 속 조각들을 색으로 구분해 보기"
            >
              🧩 보기
            </button>
            <button
              className="grid h-9 place-items-center rounded-lg border border-amber-200 bg-amber-50 px-2 text-sm font-semibold text-amber-700 hover:bg-amber-100"
              onClick={onSplit}
              title="원본 조각들로 다시 분리하기"
            >
              ✂️ 분리
            </button>
          </MiniGroup>
        )}
        {!isCircle && (
          <MiniGroup label="맞추기">
            <button
              className="grid h-9 place-items-center rounded-lg border border-sky-200 bg-sky-50 px-2 text-sm font-semibold text-sky-700 hover:bg-sky-100"
              onClick={onEquilateralize}
              title="모든 변의 길이를 같게 (마름모 / 정다각형). 변을 꾹 눌러도 됩니다."
            >
              🔷 등변
            </button>
            <button
              className="grid h-9 place-items-center rounded-lg border border-violet-200 bg-violet-50 px-2 text-sm font-semibold text-violet-700 hover:bg-violet-100"
              onClick={onEquiangularize}
              title="모든 각을 같게 (직사각형 / 정다각형). 각 부근을 꾹 눌러도 됩니다."
            >
              📐 등각
            </button>
          </MiniGroup>
        )}
        {!isCircle && onSymDemo && (
          <MiniGroup label="대칭 실험">
            <button
              className="grid h-9 place-items-center rounded-lg border border-fuchsia-200 bg-fuchsia-50 px-2 text-sm font-semibold text-fuchsia-700 hover:bg-fuchsia-100"
              onClick={onSymDemo}
              title="이 도형을 직접 접어 보고(선대칭) 180° 돌려 보며(점대칭) 확인해요"
            >
              🎬 접기·돌리기
            </button>
          </MiniGroup>
        )}
        <MiniGroup label="색상">
          <div className="flex h-9 items-center gap-1">
            {COLORS.map((c) => (
              <button
                key={c}
                onClick={() => onColor(c)}
                title="색 바꾸기"
                className={`h-8 w-8 rounded-full ring-2 transition ${
                  shape.color === c ? "ring-slate-900" : "ring-transparent hover:ring-slate-300"
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
          </div>
        </MiniGroup>
        {!isCircle && (
          <MiniGroup label="회전">
            <button className={mini} onClick={() => onRotate(-90)} title="시계 반대 90° (Z)">
              ↶90°
            </button>
            <button className={mini} onClick={() => onRotate(90)} title="시계 90° (X)">
              ↷90°
            </button>
            <button className={mini} onClick={() => onRotate(180)} title="180°">
              180°
            </button>
          </MiniGroup>
        )}
        {!isCircle && (
          <MiniGroup label="뒤집기">
            <button className={mini} onClick={() => onFlip("horizontal")} title="좌우 뒤집기 (C)">
              ↔
            </button>
            <button className={mini} onClick={() => onFlip("vertical")} title="위아래 뒤집기 (V)">
              ↕
            </button>
          </MiniGroup>
        )}
        <MiniGroup label="크기">
          <button className={mini} onClick={() => onScale(0.5)} title="절반으로">
            ×½
          </button>
          <button className={mini} onClick={() => onScale(2)} title="2배로">
            ×2
          </button>
        </MiniGroup>
        <MiniGroup label="편집">
          <button className={mini} onClick={onDuplicate} title="복사">
            📋
          </button>
          <button
            className="grid h-9 min-w-[38px] place-items-center rounded-lg border border-rose-200 bg-rose-50 px-2 text-sm font-semibold text-rose-600 hover:bg-rose-100"
            onClick={onDelete}
            title="삭제 (Delete)"
          >
            🗑️
          </button>
        </MiniGroup>
      </div>
    </div>
  );
}

function MiniGroup({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{label}</span>
      <div className="flex gap-1">{children}</div>
    </div>
  );
}

function LessonPanel({
  lesson,
  stepIndex,
  showHint,
  onToggleHint,
  onNext,
  onRestart,
  onExit,
  refArea,
  curArea,
  topPx,
}: {
  lesson: Lesson;
  stepIndex: number;
  showHint: boolean;
  onToggleHint: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
  refArea: number;
  curArea: number;
  topPx: number;
}) {
  const conserved = refArea > 0 && Math.abs(refArea - curArea) < 0.5;
  const step = lesson.steps[stepIndex];
  const isFinal = !!step?.final;
  const fill = step?.fill;
  const challenge = step?.challenge;
  // 학생 기기에서 실수로 닫아 설명이 사라지지 않도록: 그만두기는 확인 후, 접기로 잠시 숨기기 가능
  const [collapsed, setCollapsed] = useState(false);
  function confirmExit() {
    if (isFinal || window.confirm("학습을 그만둘까요? 진행한 단계가 사라져요.")) onExit();
  }

  const [fillVals, setFillVals] = useState<(string | null)[]>([]);
  const [activeBlank, setActiveBlank] = useState(0);
  const [fillChecked, setFillChecked] = useState(false);
  const [ans, setAns] = useState("");
  const [chResult, setChResult] = useState<"idle" | "correct" | "wrong">("idle");
  const [revealed, setRevealed] = useState(false);

  useEffect(() => {
    setFillVals(fill ? fill.answers.map(() => null) : []);
    setActiveBlank(0);
    setFillChecked(false);
    setAns("");
    setChResult("idle");
    setRevealed(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepIndex, lesson.id]);

  const fillAllFilled = !!fill && fillVals.length === fill.answers.length && fillVals.every((v) => v !== null);
  const fillAllCorrect = !!fill && fillVals.length === fill.answers.length && fill.answers.every((a, i) => fillVals[i] === a);

  function pickChip(opt: string) {
    if (!fill) return;
    const next = [...fillVals];
    next[activeBlank] = opt;
    setFillVals(next);
    const empty = next.findIndex((v) => v === null);
    setActiveBlank(empty === -1 ? activeBlank : empty);
    setFillChecked(false);
  }
  function checkChallenge() {
    if (!challenge) return;
    const v = parseFloat(ans.replace(/[^0-9.\-]/g, ""));
    const tol = challenge.tolerance ?? 0.001;
    if (!isNaN(v) && Math.abs(v - challenge.answer) <= tol) {
      setChResult("correct");
      setRevealed(true);
    } else {
      setChResult("wrong");
    }
  }

  const blankCls = (i: number) => {
    if (fillVals[i] == null)
      return activeBlank === i ? "border-emerald-500 bg-emerald-50 text-emerald-700" : "border-dashed border-slate-300 text-slate-300";
    if (fillChecked)
      return fillVals[i] === fill!.answers[i] ? "border-emerald-500 bg-emerald-100 text-emerald-800" : "border-rose-400 bg-rose-50 text-rose-600";
    return activeBlank === i ? "border-emerald-500 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-white text-slate-800";
  };

  if (collapsed) {
    // 접힌 상태: 얇은 막대 — 제목 + 펼치기 (설명이 '사라진' 게 아니라 여기 있음이 보이게)
    return (
      <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,640px)] -translate-x-1/2">
        <button
          onClick={() => setCollapsed(false)}
          className="pointer-events-auto mx-auto flex items-center gap-2 rounded-full border-2 border-emerald-300 bg-white/95 px-4 py-2 text-sm font-extrabold text-emerald-800 shadow-xl backdrop-blur"
        >
          🧪 {lesson.title}
          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-700">▼ 설명 펼치기</span>
        </button>
      </div>
    );
  }
  return (
    <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,640px)] -translate-x-1/2">
      <div className="pointer-events-auto rounded-2xl border-2 border-emerald-300 bg-white/95 p-4 shadow-2xl backdrop-blur">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-emerald-800">🧪 {lesson.title}</span>
            <div className="flex gap-1">
              {lesson.steps.map((_, i) => (
                <span
                  key={i}
                  className={`h-2 w-2 rounded-full ${
                    i < stepIndex ? "bg-emerald-500" : i === stepIndex ? "bg-emerald-600 ring-2 ring-emerald-200" : "bg-slate-200"
                  }`}
                />
              ))}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => setCollapsed(true)}
              title="설명을 잠시 접어요 (도형이 잘 보이게)"
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
            >
              ▲ 접기
            </button>
            <button onClick={confirmExit} className="rounded-lg px-2 py-1 text-xs font-bold text-slate-400 hover:bg-slate-50 hover:text-slate-600">
              그만두기 ✕
            </button>
          </div>
        </div>

        {refArea > 0 && !fill && !challenge && (
          <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-xs">
            <span className="text-slate-400">💎 원본 넓이</span>
            <b className="text-slate-700">{fmtArea(refArea)}</b>
            <span className="text-slate-300">→</span>
            <span className="text-slate-400">현재</span>
            <b className="text-slate-900">{fmtArea(curArea)}</b>
            {conserved && <span className="ml-auto rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700">✓ 넓이 보존!</span>}
          </div>
        )}

        {isFinal ? (
          <div className="rounded-xl bg-emerald-50 p-3 text-center">
            <div className="text-sm font-bold text-emerald-700">🎉 직접 조작해서 알아냈어요!</div>
            <div className="mt-2 text-sm text-slate-600">{step?.prompt}</div>
            <div className="mt-2 rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xl font-extrabold text-slate-900">{lesson.formula}</div>
            <div className="mt-3 flex justify-center gap-2">
              <button onClick={onRestart} className="rounded-lg border border-emerald-300 bg-white px-3 py-2 text-sm font-bold text-emerald-700 hover:bg-emerald-50">
                ↺ 다시 해보기
              </button>
              <button onClick={onExit} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                완료
              </button>
            </div>
          </div>
        ) : fill ? (
          <>
            <div className="mb-2 text-sm font-bold text-emerald-800">🖊️ 빈칸을 채워 ‘내 말로’ 정리해 볼까요?</div>
            <div className="text-[15px] leading-loose text-slate-800">
              {fill.parts.map((part, i) => (
                <span key={i}>
                  {part}
                  {i < fill.answers.length && (
                    <button
                      onClick={() => setActiveBlank(i)}
                      className={`mx-0.5 inline-flex min-w-[46px] items-center justify-center rounded-md border px-2 py-0.5 align-middle text-sm font-bold ${blankCls(i)}`}
                    >
                      {fillVals[i] ?? "?"}
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {fill.options.map((opt) => (
                <button
                  key={opt}
                  onClick={() => pickChip(opt)}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-bold text-slate-700 transition hover:border-emerald-400 hover:bg-emerald-50"
                >
                  {opt}
                </button>
              ))}
            </div>
            {fillChecked && fillAllCorrect && <div className="mt-2 text-xs font-bold text-emerald-600">✓ 정확해요! 멋지게 정리했어요.</div>}
            {fillChecked && !fillAllCorrect && (
              <div className="mt-2 text-xs font-bold text-rose-600">빨간 칸을 다시 골라 볼까요? 칸을 눌러 바꿀 수 있어요.</div>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <button onClick={onRestart} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-50">
                ↺ 처음부터
              </button>
              {fillChecked && fillAllCorrect ? (
                <button onClick={onNext} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                  다음 ▶
                </button>
              ) : (
                <button
                  onClick={() => setFillChecked(true)}
                  disabled={!fillAllFilled}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-40"
                >
                  확인
                </button>
              )}
            </div>
          </>
        ) : challenge ? (
          <>
            <div className="mb-2 text-sm font-bold text-emerald-800">🎯 적용 챌린지 — 공식을 직접 써 봐요</div>
            <div className="text-[15px] text-slate-800">{challenge.question}</div>
            <div className="mt-3 flex items-center gap-2">
              <input
                value={ans}
                onChange={(e) => {
                  setAns(e.target.value);
                  setChResult("idle");
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") checkChallenge();
                }}
                inputMode="numeric"
                placeholder="답"
                className="w-24 rounded-lg border-2 border-slate-300 px-3 py-2 text-lg font-bold text-slate-900 outline-none focus:border-emerald-500"
              />
              <span className="text-sm font-medium text-slate-500">{challenge.unit}</span>
              {chResult !== "correct" && (
                <button onClick={checkChallenge} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                  확인
                </button>
              )}
            </div>
            {chResult === "correct" && <div className="mt-2 text-sm font-bold text-emerald-600">🎉 정답! {challenge.solution}</div>}
            {chResult === "wrong" && !revealed && <div className="mt-2 text-sm font-bold text-rose-600">아쉬워요! 다시 한 번 계산해 볼까요?</div>}
            {revealed && chResult !== "correct" && <div className="mt-2 text-sm text-slate-700">풀이: {challenge.solution}</div>}
            <div className="mt-3 flex items-center justify-between gap-2">
              <button onClick={onRestart} className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-50">
                ↺ 처음부터
              </button>
              <div className="flex gap-1.5">
                {chResult !== "correct" && !revealed && (
                  <button
                    onClick={() => setRevealed(true)}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
                  >
                    정답 보기
                  </button>
                )}
                {(chResult === "correct" || revealed) && (
                  <button onClick={onNext} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                    다음 ▶
                  </button>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="text-sm leading-relaxed text-slate-800">{step?.prompt}</div>
            {showHint && step?.hint && (
              <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-relaxed text-amber-800">💡 {step.hint}</div>
            )}
            <div className="mt-3 flex items-center justify-between gap-2">
              <div className="flex gap-1.5">
                {step?.hint && (
                  <button
                    onClick={onToggleHint}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
                  >
                    {showHint ? "힌트 숨기기" : "💡 힌트"}
                  </button>
                )}
                <button
                  onClick={onRestart}
                  className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:bg-slate-50"
                >
                  ↺ 처음부터
                </button>
              </div>
              {step?.manual ? (
                <button onClick={onNext} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-700">
                  다음 ▶
                </button>
              ) : (
                <span className="text-xs font-medium text-emerald-600">조작하면 자동으로 넘어가요 ✨</span>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// 정답 효과음 (WebAudio 2음 차임) — semi: 연속 정답일수록 음을 올려 신나게
function playDing(semi = 0) {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const a = new Ctx();
    const mult = Math.pow(2, semi / 12);
    [880 * mult, 1320 * mult].forEach((f, i) => {
      const o = a.createOscillator();
      const g = a.createGain();
      o.type = "sine";
      o.frequency.value = f;
      o.connect(g);
      g.connect(a.destination);
      const t0 = a.currentTime + i * 0.12;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
      o.start(t0);
      o.stop(t0 + 0.28);
    });
    setTimeout(() => a.close(), 700);
  } catch {}
}

const CONFETTI = ["🎉", "⭐", "✨", "🎊", "🌟", "💛", "💙", "💚"];

function QuizSetup({
  onStart,
  onCancel,
  bestPct,
  topPx,
}: {
  onStart: (cfg: QuizConfig) => void;
  onCancel: () => void;
  bestPct: number;
  topPx: number;
}) {
  const [count, setCount] = useState(20);
  const [level, setLevel] = useState(1);
  const [kinds, setKinds] = useState<QuizKind[]>(["rect", "para", "tri", "trap", "compound"]);
  const allKinds: QuizKind[] = ["rect", "para", "tri", "trap", "compound"];
  const toggleKind = (k: QuizKind) =>
    setKinds((cur) => (cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k]));
  const seg = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-bold transition ${active ? "bg-rose-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"}`;
  return (
    <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,520px)] -translate-x-1/2">
      <div className="pointer-events-auto rounded-2xl border-2 border-rose-300 bg-white/95 p-4 shadow-2xl backdrop-blur">
        <div className="mb-3 flex items-center justify-between">
          <span className="text-base font-extrabold text-rose-700">🎮 문제 풀기 설정</span>
          {bestPct > 0 && <span className="rounded-full bg-rose-100 px-2 py-0.5 text-xs font-bold text-rose-700">최고 {bestPct}%</span>}
        </div>
        <div className="mb-3">
          <div className="mb-1 text-xs font-bold text-slate-400">문항 수</div>
          <div className="flex gap-1.5">
            {[10, 20, 30].map((c) => (
              <button key={c} onClick={() => setCount(c)} className={seg(count === c)}>
                {c}문제
              </button>
            ))}
          </div>
        </div>
        <div className="mb-3">
          <div className="mb-1 text-xs font-bold text-slate-400">난이도</div>
          <div className="flex gap-1.5">
            {["쉬움", "보통", "어려움"].map((lbl, i) => (
              <button key={lbl} onClick={() => setLevel(i)} className={seg(level === i)}>
                {lbl}
              </button>
            ))}
          </div>
        </div>
        <div className="mb-4">
          <div className="mb-1 text-xs font-bold text-slate-400">유형 (탭하여 켜고 끄기)</div>
          <div className="flex flex-wrap gap-1.5">
            {allKinds.map((k) => (
              <button
                key={k}
                onClick={() => toggleKind(k)}
                className={`rounded-lg border px-2.5 py-1.5 text-xs font-bold transition ${
                  kinds.includes(k) ? "border-rose-400 bg-rose-50 text-rose-700" : "border-slate-200 bg-white text-slate-400"
                }`}
              >
                {KIND_LABEL[k]}
              </button>
            ))}
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onCancel} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50">
            취소
          </button>
          <button
            onClick={() => onStart({ count, level, kinds })}
            disabled={kinds.length === 0}
            className="rounded-lg bg-rose-600 px-5 py-2 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-40"
          >
            시작 ▶
          </button>
        </div>
      </div>
    </div>
  );
}

function QuizPanel({
  quiz,
  onChange,
  onSubmit,
  onNext,
  onRestart,
  onExit,
  onReset,
  onGiveUp,
  onRetryWrong,
  bestPct,
  muted,
  onToggleMute,
  topPx,
}: {
  quiz: QuizState;
  onChange: (s: QuizState) => void;
  onSubmit: () => void;
  onNext: () => void;
  onRestart: () => void;
  onExit: () => void;
  onReset: () => void;
  onGiveUp: () => void;
  onRetryWrong: () => void;
  bestPct: number;
  muted: boolean;
  onToggleMute: () => void;
  topPx: number;
}) {
  const total = quiz.problems.length;
  const done = quiz.index >= total;
  const p = !done ? quiz.problems[quiz.index] : null;
  const [showMethod, setShowMethod] = useState(false);

  // 문제가 바뀌면 '푸는 방법' 펼침 초기화
  useEffect(() => {
    setShowMethod(false);
  }, [quiz.index]);

  // 정답/답공개 시 잠깐 답을 보여준 뒤 자동으로 다음 문제로 + 정답이면 효과음
  useEffect(() => {
    if (quiz.result === "correct" && !muted) {
      let streak = 0;
      for (let i = quiz.index; i >= 0; i--) {
        if (quiz.answered[i] === "correct") streak++;
        else break;
      }
      playDing(Math.min(Math.max(streak - 1, 0), 6)); // 연속 정답 1→0반음, 7+→+6반음
    }
    if (quiz.result === "correct" || quiz.result === "shown") {
      const t = setTimeout(onNext, quiz.result === "shown" ? 2400 : 1600);
      return () => clearTimeout(t);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quiz.result, quiz.index]);

  if (done) {
    const pct = Math.round((quiz.score / total) * 100);
    const stars = pct >= 90 ? "🏆" : pct >= 70 ? "🌟" : pct >= 50 ? "✨" : "🌱";
    const wrongCount = quiz.answered.filter((a) => a !== "correct").length;
    const newBest = pct >= bestPct;
    return (
      <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,560px)] -translate-x-1/2">
        <div className="pointer-events-auto relative overflow-hidden rounded-2xl border-2 border-rose-300 bg-white/95 p-5 text-center shadow-2xl backdrop-blur">
          {pct >= 50 && (
            <div className="pointer-events-none absolute inset-0">
              {Array.from({ length: 18 }).map((_, i) => (
                <span
                  key={i}
                  className="confetti-piece"
                  style={{ left: `${(i * 5.5 + 3) % 100}%`, animationDelay: `${(i % 6) * 0.12}s` }}
                >
                  {CONFETTI[i % CONFETTI.length]}
                </span>
              ))}
            </div>
          )}
          <div className="pop-in text-4xl">{stars}</div>
          <div className="mt-2 text-lg font-extrabold text-slate-800">완주! 정말 잘했어요</div>
          <div className="mt-2 text-3xl font-extrabold text-rose-600">
            {quiz.score} <span className="text-lg text-slate-500">/ {total}</span>
            <span className="ml-2 text-base text-slate-500">({pct}%)</span>
          </div>
          {newBest && <div className="mt-1 text-xs font-bold text-amber-600">🎖️ 최고 기록 갱신!</div>}
          {!newBest && bestPct > 0 && <div className="mt-1 text-xs font-medium text-slate-400">최고 기록 {bestPct}%</div>}
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            {quiz.answered.map((a, i) => (
              <span
                key={i}
                className={`grid h-6 w-6 place-items-center rounded-full text-[10px] font-bold ${
                  a === "correct" ? "bg-emerald-500 text-white" : a === "wrong" ? "bg-rose-400 text-white" : "bg-slate-200 text-slate-500"
                }`}
                title={`${i + 1}번 ${KIND_LABEL[quiz.problems[i].kind]}: 정답 ${quiz.problems[i].answer}cm²`}
              >
                {i + 1}
              </span>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {wrongCount > 0 && (
              <button onClick={onRetryWrong} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-bold text-white hover:bg-amber-600">
                ✏️ 틀린 {wrongCount}문제 다시
              </button>
            )}
            <button onClick={onRestart} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700">
              ↺ 새 문제
            </button>
            <button onClick={onExit} className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-50">
              종료
            </button>
          </div>
        </div>
      </div>
    );
  }
  const correct = quiz.result === "correct";
  const wrong = quiz.result === "wrong";
  const shown = quiz.result === "shown";
  const reveal = correct || shown;
  const stuck = quiz.attempts >= 3; // 3회 이상 오답 → 도움 제공
  return (
    <div style={{ top: topPx }} className="pointer-events-none absolute left-1/2 z-30 w-[min(94vw,620px)] -translate-x-1/2">
      <div className="pointer-events-auto rounded-2xl border-2 border-rose-300 bg-white/95 p-4 shadow-2xl backdrop-blur">
        <div className="mb-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold text-rose-700">🎮 문제 {quiz.index + 1} / {total}</span>
            <span className="rounded-md bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700">{KIND_LABEL[p!.kind]}</span>
            <span className="text-xs font-bold text-slate-500">점수 {quiz.score}</span>
          </div>
          <div className="flex items-center gap-2">
            {!reveal && (
              <button
                onClick={onReset}
                title="도형을 처음 상태로"
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
              >
                ↺ 도형 되돌리기
              </button>
            )}
            <button
              onClick={onToggleMute}
              title={muted ? "소리 켜기" : "소리 끄기"}
              className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-500 hover:bg-slate-50"
            >
              {muted ? "🔇" : "🔊"}
            </button>
            <button
              onClick={() => {
                if (window.confirm("문제 풀기를 그만둘까요? 점수와 진행이 사라져요.")) onExit();
              }}
              className="shrink-0 text-xs font-bold text-slate-400 hover:text-slate-600"
            >
              그만두기 ✕
            </button>
          </div>
        </div>
        {/* 진행도 칩 */}
        <div className="mb-2 flex flex-wrap gap-0.5">
          {quiz.answered.map((a, i) => (
            <span
              key={i}
              className={`h-1.5 w-3 rounded-full ${
                a === "correct" ? "bg-emerald-500" : a === "wrong" ? "bg-rose-400" : i === quiz.index ? "bg-rose-300" : "bg-slate-200"
              }`}
            />
          ))}
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <div className="text-sm font-bold leading-relaxed text-slate-800">{p!.prompt}</div>
          {!reveal && (
            <button onClick={() => setShowMethod((v) => !v)} className="shrink-0 text-xs font-bold text-rose-500 hover:text-rose-700">
              {showMethod ? "방법 숨기기" : "💡 푸는 방법"}
            </button>
          )}
        </div>
        {!reveal && showMethod && (
          <div className="mt-1.5 rounded-lg bg-rose-50 px-3 py-2 text-xs font-medium text-rose-800">{KIND_HINT[p!.kind]}</div>
        )}
        {reveal ? (
          <div className={`relative mt-3 overflow-hidden rounded-xl px-4 py-3 text-center ${correct ? "bg-emerald-50" : "bg-amber-50"}`}>
            {correct && (
              <div className="pointer-events-none absolute inset-0">
                {Array.from({ length: 12 }).map((_, i) => (
                  <span key={i} className="confetti-piece" style={{ left: `${(i * 8.5 + 4) % 100}%`, animationDelay: `${(i % 5) * 0.1}s` }}>
                    {CONFETTI[i % CONFETTI.length]}
                  </span>
                ))}
              </div>
            )}
            <div className={`pop-in text-base font-extrabold ${correct ? "text-emerald-700" : "text-amber-700"}`}>
              {correct ? "🎉 정답!" : "답을 확인해요"}
            </div>
            <div className="mt-1 text-2xl font-extrabold text-slate-900">{p!.answer}cm²</div>
            <div className={`mt-1 text-xs font-medium ${correct ? "text-emerald-600" : "text-amber-600"}`}>
              {quiz.index + 1 < total ? "다음 문제로 넘어갈게요…" : "마지막 문제예요! 결과를 볼게요…"}
            </div>
          </div>
        ) : (
          <>
            <div className="mt-3 flex items-center gap-2">
              <input
                value={quiz.userAnswer}
                onChange={(e) => onChange({ ...quiz, userAnswer: e.target.value, result: "idle" })}
                onKeyDown={(e) => {
                  if (e.key === "Enter") onSubmit();
                }}
                inputMode="numeric"
                placeholder="답"
                className="w-28 rounded-lg border-2 border-slate-300 px-3 py-2 text-xl font-bold text-slate-900 outline-none focus:border-rose-500"
                autoFocus
              />
              <span className="text-sm font-medium text-slate-500">cm²</span>
              <button onClick={onSubmit} className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700">
                확인
              </button>
            </div>
            {wrong && !stuck && (
              <div className="mt-2 text-sm font-bold text-rose-600">아쉬워요! 도형을 ✂️잘라 보거나 모눈 칸을 세어 다시 풀어 볼까요?</div>
            )}
            {wrong && stuck && (
              <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2">
                <div className="text-xs font-bold text-amber-800">💡 힌트 · {KIND_HINT[p!.kind]}</div>
                <button
                  onClick={onGiveUp}
                  className="mt-2 rounded-lg border border-amber-300 bg-white px-2.5 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100"
                >
                  답 확인하고 넘어가기
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function Drawer({
  side,
  open,
  title,
  onClose,
  children,
}: {
  side: "left" | "right";
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <>
      {open && <div className="absolute inset-0 z-20 bg-slate-900/10" onClick={onClose} />}
      <div
        className={`absolute top-0 z-30 flex h-full w-[290px] max-w-[82vw] flex-col bg-white shadow-2xl transition-transform duration-200 ${
          side === "left" ? "left-0 border-r" : "right-0 border-l"
        } border-slate-200 ${open ? "translate-x-0" : side === "left" ? "-translate-x-full" : "translate-x-full"}`}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
          <span className="font-bold text-slate-700">{title}</span>
          <button onClick={onClose} className="grid h-7 w-7 place-items-center rounded-lg text-slate-400 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-3">{children}</div>
      </div>
    </>
  );
}

function ShapeThumb({ preset, onClick }: { preset: Preset; onClick: () => void }) {
  const W = 110,
    H = 80,
    PAD = 8;
  const pts = preset.build();
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const minX = Math.min(...xs),
    maxX = Math.max(...xs);
  const minY = Math.min(...ys),
    maxY = Math.max(...ys);
  const bw = Math.max(1, maxX - minX);
  const bh = Math.max(1, maxY - minY);
  const s = Math.min((W - PAD * 2) / bw, (H - PAD * 2) / bh);
  const tx = (W - bw * s) / 2 - minX * s;
  const ty = (H - bh * s) / 2 - minY * s;
  const ptsStr = pts.map((p) => `${(p.x * s + tx).toFixed(1)},${(p.y * s + ty).toFixed(1)}`).join(" ");
  const gridStep = Math.max(8, GRID * s);
  const patternId = `g-${preset.id}`;
  return (
    <button
      onClick={onClick}
      className="group flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white p-2 transition hover:border-sky-400 hover:bg-sky-50 active:bg-sky-100"
      title={preset.formula}
    >
      <svg width={W} height={H} className="overflow-hidden rounded-md">
        <defs>
          <pattern id={patternId} width={gridStep} height={gridStep} patternUnits="userSpaceOnUse">
            <path d={`M ${gridStep} 0 L 0 0 0 ${gridStep}`} stroke="#e2e8f0" strokeWidth="1" fill="none" />
          </pattern>
        </defs>
        <rect width={W} height={H} fill={`url(#${patternId})`} />
        <polygon points={ptsStr} fill="#60a5fa66" stroke="#0ea5e9" strokeWidth="1.8" />
      </svg>
      <div className="text-[13px] font-bold text-slate-700 group-hover:text-sky-700">{preset.label}</div>
      <div className="text-center text-[11px] leading-tight text-slate-500">{preset.formula}</div>
    </button>
  );
}
