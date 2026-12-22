// 직접 그린 겨냥도·전개도 확인 테스트 — npx tsx scripts/test-drawcheck.ts
import { checkSketch, sketchTarget, mergeSegs, checkNetDrawing, rectsToEdges, unitKeys, edgeSegs, Seg, EdgeMap, hKey, vKey, pickSeg, pickUnit, makeSketchProblem, standardNetRects, sameSeg } from "../lib/drawcheck";
import { CUBE_NETS, NOT_NETS, layoutCells, Rect } from "../lib/cuboid";

let pass = 0;
let fail = 0;
function assert(cond: boolean, msg: string) {
  if (cond) pass++;
  else fail++;
  console.log(`  ${cond ? "✓" : "✗"} ${msg}`);
}
function group(name: string, fn: () => void) {
  console.log(`\n▶ ${name}`);
  fn();
}
const S = (x1: number, y1: number, x2: number, y2: number, dash = false): Seg => ({ a: { x: x1, y: y1 }, b: { x: x2, y: y2 }, dash });

group("선 잇기", () => {
  const m = mergeSegs([S(0, 0, 2, 0), S(2, 0, 5, 0), S(5, 0, 5, 3)]);
  assert(m.length === 2 && m.some((s) => s.a.x === 0 && s.b.x === 5 && s.a.y === 0 && s.b.y === 0), "한 줄로 나눠 그린 선은 하나의 모서리가 돼요");
  assert(mergeSegs([S(0, 0, 2, 0), S(2, 0, 5, 0, true)]).length === 2, "실선과 점선은 이어 붙이지 않아요");
  assert(mergeSegs([S(0, 0, 3, 0), S(1, 0, 2, 0)]).length === 1, "겹쳐 그린 선은 하나로");
  assert(mergeSegs([S(4, 4, 4, 4)]).length === 0, "점 하나는 선이 아니에요");
});

group("겨냥도 — 바르게 그린 것", () => {
  const t = sketchTarget(2, 4, 4, 3, 2, 2);
  const r = checkSketch(t);
  assert(r.ok && r.solid === 9 && r.dashed === 3, "오른쪽 위로 비스듬한 겨냥도: 실선 9 · 점선 3");
  assert(!!r.hidden && r.hidden.x === 4 && r.hidden.y === 5, "보이지 않는 꼭짓점 = 뒤 왼쪽 아래");
  assert(r.faces?.length === 3 && r.size?.w === 4 && r.size?.h === 3, "보이는 면 3개, 앞면 가로 4칸·높이 3칸");
  assert(checkSketch(sketchTarget(6, 5, 3, 2, -2, 1)).ok, "왼쪽 위로 비스듬해도 돼요");
  assert(checkSketch(t, { w: 4, h: 3 }).ok, "주어진 크기(가로 4·높이 3)와 같아요");
  // 반대쪽에서 본 그림: 앞쪽 꼭짓점의 모서리 3개를 점선으로 → 이것도 바른 겨냥도
  const flip = t.map((s) => ({ ...s, dash: [s.a, s.b].some((p) => p.x === 6 && p.y === 4) }));
  assert(checkSketch(flip).ok, "아래에서 올려다본 겨냥도(안쪽의 다른 꼭짓점이 숨음)도 맞아요");
  // 모서리를 두 번에 나눠 그리기
  const split = [...t.filter((s) => !(s.a.x === 2 && s.a.y === 7 && s.b.x === 6)), S(2, 7, 4, 7), S(4, 7, 6, 7)];
  assert(checkSketch(split).ok, "모서리를 나눠 그려도 맞아요");
  // 앞면이 비스듬한 그림(세 방향이 모두 기울어짐)
  const iso: Seg[] = [];
  const o = { x: 6, y: 9 };
  const U = [3, -1];
  const V = [-2, -1];
  const T = [0, -4];
  const c = (i: number, j: number, k: number) => ({ x: o.x + U[0] * i + V[0] * j + T[0] * k, y: o.y + U[1] * i + V[1] * j + T[1] * k });
  // 숨은 꼭짓점: 아래 뒤 = c(1,1,0)
  const E: [number[], number[]][] = [];
  for (const i of [0, 1]) for (const j of [0, 1]) for (const k of [0, 1]) {
    if (i === 0) E.push([[0, j, k], [1, j, k]]);
    if (j === 0) E.push([[i, 0, k], [i, 1, k]]);
    if (k === 0) E.push([[i, j, 0], [i, j, 1]]);
  }
  for (const [p, q] of E) iso.push({ a: c(p[0], p[1], p[2]), b: c(q[0], q[1], q[2]), dash: [p, q].some((w) => w.join() === "1,1,0") });
  const ri = checkSketch(iso);
  assert(ri.ok && ri.size === null, "모서리 쪽에서 본 겨냥도(세 방향 모두 비스듬)도 맞아요");
});

group("겨냥도 — 틀린 곳 찾기", () => {
  const t = sketchTarget(2, 4, 4, 3, 2, 2);
  assert(/12개/.test(checkSketch(t.slice(0, 7)).msg), "모서리가 모자라면 12개라고 알려 줘요");
  const nine = t.filter((s) => !s.dash);
  assert(/점선/.test(checkSketch(nine).msg) && !checkSketch(nine).ok, "실선 9개만 그리면 점선 3개를 그리라고 해요");
  assert(/남는 선/.test(checkSketch([...t, S(0, 0, 1, 1)]).msg), "선이 13개면 남는 선을 지우라고 해요");
  const allSolid = t.map((s) => ({ ...s, dash: false }));
  const r1 = checkSketch(allSolid);
  assert(!r1.ok && /점선/.test(r1.msg) && r1.bad.length === 3, "모두 실선이면 점선이어야 할 3개를 짚어 줘요");
  // 점선을 엉뚱한 모서리에
  const wrongDash = t.map((s, i) => ({ ...s, dash: i === 0 || i === 3 || i === 6 }));
  const r2 = checkSketch(wrongDash);
  assert(!r2.ok && r2.bad.length > 0, "점선 3개가 한 꼭짓점에서 만나지 않으면 틀려요");
  const four = t.map((s, i) => ({ ...s, dash: s.dash || i === 0 }));
  assert(/지금 4개/.test(checkSketch(four).msg), "점선이 4개면 개수를 알려 줘요");
  // 비스듬한 모서리 하나만 길게
  const bent = t.map((s) => (s.a.x === 6 && s.a.y === 4 && s.b.x === 8 && s.b.y === 2 ? S(6, 4, 9, 1) : s));
  const r3 = checkSketch(bent);
  assert(!r3.ok && /평행/.test(r3.msg) && r3.bad.length > 0, "평행한 모서리의 길이가 다르면 알려 줘요");
  const r4 = checkSketch(t, { w: 5, h: 3 });
  assert(!r4.ok && /가로가 4칸/.test(r4.msg) && r4.bad.length === 4, "가로 칸 수가 다르면 알려 줘요");
  assert(/높이가 3칸/.test(checkSketch(t, { w: 4, h: 2 }).msg), "높이 칸 수가 다르면 알려 줘요");
  // 앞면의 대각선만큼 비스듬히 → 뒤 꼭짓점이 앞 꼭짓점과 겹쳐요
  const over = sketchTarget(2, 6, 3, 3, 3, 3);
  assert(!checkSketch(over).ok, "꼭짓점이 겹치는 그림은 틀려요");
  // 보이는 모서리 9개가 미리 그려진 문제: 실선 3개를 더 그리면 그 3개를 점선으로 고치라고 해요
  const given = t.map((s) => (s.dash ? { ...s, dash: false } : { ...s, locked: true }));
  const rg = checkSketch(given);
  assert(!rg.ok && rg.bad.length === 3 && rg.bad.every((s) => !s.locked), "미리 그려 둔 실선은 그대로 두고 내가 그린 3개를 짚어 줘요");
  // 납작하게 겹친 그림: 비스듬한 모서리를 가로로
  const flat = sketchTarget(2, 4, 4, 3, 2, 0);
  assert(!checkSketch(flat).ok, "비스듬한 모서리를 가로로 그리면 겹쳐서 틀려요");
});

group("전개도 — 선으로 그리기", () => {
  const cross: Rect[] = [
    { x: 3, y: 1, w: 2, h: 2 },
    { x: 1, y: 3, w: 2, h: 2 },
    { x: 3, y: 3, w: 2, h: 2 },
    { x: 5, y: 3, w: 2, h: 2 },
    { x: 7, y: 3, w: 2, h: 2 },
    { x: 3, y: 5, w: 2, h: 2 },
  ];
  const E = rectsToEdges(cross);
  const r = checkNetDrawing(E, 16, 11, { a: 2, b: 2, c: 2 });
  assert(r.ok && r.rects.length === 6, "십자 모양 정육면체 전개도 (한 모서리 2cm)");
  assert(Object.values(E).filter((s) => s === "dash").length === 10 && edgeSegs(E).filter((s) => s.dash).length === 5, "접는 선 5개(한 칸 선 10개)는 점선");
  assert(/크기/.test(checkNetDrawing(E, 16, 11, { a: 3, b: 2, c: 1 }).msg), "다른 크기의 상자를 그리면 알려 줘요");
  // 정육면체 전개도 11가지 모두
  let ok = 0;
  for (const cells of CUBE_NETS) {
    const faces = layoutCells(cells, { a: 1, b: 1, c: 1 })!;
    const rects = faces.map((f) => ({ x: f.x + 2, y: f.y + 2, w: f.w, h: f.h }));
    if (checkNetDrawing(rectsToEdges(rects), 16, 11, { a: 1, b: 1, c: 1 }).ok) ok++;
  }
  assert(ok === 11, `정육면체 전개도 11가지를 선으로 그리면 모두 맞아요 (${ok})`);
  let bad = 0;
  for (const cells of NOT_NETS) {
    const rects = cells.map(([cx, cy]) => ({ x: cx + 2, y: cy + 2, w: 1, h: 1 }));
    if (!checkNetDrawing(rectsToEdges(rects), 16, 11, { a: 1, b: 1, c: 1 }).ok) bad++;
  }
  assert(bad === NOT_NETS.length, `전개도가 아닌 모양 ${NOT_NETS.length}가지는 모두 틀려요`);
  // 직육면체 4·2·3
  const box: Rect[] = [
    { x: 3, y: 1, w: 4, h: 2 },
    { x: 1, y: 3, w: 2, h: 3 },
    { x: 3, y: 3, w: 4, h: 3 },
    { x: 7, y: 3, w: 2, h: 3 },
    { x: 9, y: 3, w: 4, h: 3 },
    { x: 3, y: 6, w: 4, h: 2 },
  ];
  assert(checkNetDrawing(rectsToEdges(box), 16, 11, { a: 4, b: 2, c: 3 }).ok, "직육면체(4·2·3cm) 전개도");
});

group("전개도 — 틀린 곳 찾기", () => {
  const cross: Rect[] = [
    { x: 3, y: 1, w: 2, h: 2 },
    { x: 1, y: 3, w: 2, h: 2 },
    { x: 3, y: 3, w: 2, h: 2 },
    { x: 5, y: 3, w: 2, h: 2 },
    { x: 7, y: 3, w: 2, h: 2 },
    { x: 3, y: 5, w: 2, h: 2 },
  ];
  const E = rectsToEdges(cross);
  const without = (m: EdgeMap, ks: string[]) => Object.fromEntries(Object.entries(m).filter(([k]) => !ks.includes(k))) as EdgeMap;
  const open = checkNetDrawing(without(E, [hKey(3, 1)]), 16, 11);
  assert(!open.ok && /닫히지/.test(open.msg) && open.bad.length === 2, "테두리가 끊기면 끊긴 곳을 짚어 줘요");
  const none = checkNetDrawing({ [hKey(2, 2)]: "solid", [hKey(3, 2)]: "solid" }, 16, 11);
  assert(!none.ok && /닫힌 면이 없어요/.test(none.msg), "선만 있고 닫힌 면이 없으면 알려 줘요");
  const allSolid = Object.fromEntries(Object.keys(E).map((k) => [k, "solid"])) as EdgeMap;
  const r1 = checkNetDrawing(allSolid, 16, 11);
  assert(!r1.ok && /점선/.test(r1.msg) && r1.bad.length > 0, "접는 선을 실선으로 그리면 점선으로 고치라고 해요");
  const rimDash = { ...E, [hKey(3, 1)]: "dash" } as EdgeMap;
  const r2 = checkNetDrawing(rimDash, 16, 11);
  assert(!r2.ok && /테두리/.test(r2.msg) && r2.bad.join() === hKey(3, 1), "테두리를 점선으로 그리면 실선으로 고치라고 해요");
  const noFold = without(E, unitKeys({ x: 3, y: 3 }, { x: 5, y: 3 }));
  const r3 = checkNetDrawing(noFold, 16, 11);
  assert(!r3.ok && /면이 5개/.test(r3.msg) && !!r3.net, "접는 선을 빼먹으면 면이 5개라고 알려 줘요 (접어 볼 수는 있어요)");
  const noFold2 = without(E, [...unitKeys({ x: 3, y: 3 }, { x: 5, y: 3 }), ...unitKeys({ x: 3, y: 3 }, { x: 3, y: 5 })]);
  const r5 = checkNetDrawing(noFold2, 16, 11);
  assert(!r5.ok && /직사각형이 아닌/.test(r5.msg) && r5.badCells.length === 12, "ㄱ자 모양 면은 접는 선으로 나누라고 해요");
  // 두 면이 변의 일부만 닿은 곳을 점선으로
  const part: Rect[] = [
    { x: 1, y: 1, w: 3, h: 1 },
    { x: 1, y: 2, w: 2, h: 1 },
  ];
  const pe = { ...rectsToEdges(part), [hKey(1, 2)]: "dash", [hKey(2, 2)]: "dash" } as EdgeMap;
  assert(rectsToEdges(part)[hKey(1, 2)] === "solid", "길이가 다른 두 면 사이는 잘린 선(실선)");
  assert(/면이 2개/.test(checkNetDrawing(pe, 16, 11).msg), "면이 2개뿐이면 먼저 면의 수를 알려 줘요");
  const spur = { ...E, [hKey(9, 3)]: "solid" } as EdgeMap;
  const r6 = checkNetDrawing(spur, 16, 11);
  assert(!r6.ok && /닫히지 않은/.test(r6.msg) && r6.bad.join() === hKey(9, 3), "테두리 밖으로 삐져나온 선을 짚어 줘요");
  const stray = { ...E, [hKey(12, 9)]: "solid" } as EdgeMap;
  assert(/밖에 남는/.test(checkNetDrawing(stray, 16, 11).msg), "전개도 밖의 선은 지우라고 해요");
  const half = { ...E, [hKey(3, 4)]: "dash" } as EdgeMap;
  assert(/끊긴 선/.test(checkNetDrawing(half, 16, 11).msg), "면 안에서 끊긴 선을 알려 줘요");
  assert(!checkNetDrawing({}, 16, 11).ok, "아무것도 안 그리면 안내해요");
  // 면 5개
  const five = rectsToEdges(cross.slice(0, 5));
  assert(/6개/.test(checkNetDrawing(five, 16, 11).msg), "면이 5개면 6개여야 한다고 해요");
});

group("그리기 화면에서 쓰는 것", () => {
  // 지우개
  const segs = [S(0, 0, 4, 0), { ...S(0, 2, 4, 2), locked: true }, S(1, 1, 3, 3)];
  assert(pickSeg(segs, 2, 0.2) === 0 && pickSeg(segs, 2, 1.9) === 2 && pickSeg(segs, 0.5, 2.1) === -1, "지우개: 가까운 내 선을 골라요 (미리 그려 둔 선은 못 지워요)");
  assert(pickSeg(segs, 8, 8) === -1, "지우개: 선이 없는 곳에서는 아무것도 안 지워요");
  const E: EdgeMap = { [hKey(2, 3)]: "solid", [vKey(3, 3)]: "dash" };
  assert(pickUnit(E, 2.4, 3.1) === hKey(2, 3) && pickUnit(E, 3.1, 3.6) === vKey(3, 3) && pickUnit(E, 5, 5) === null, "지우개: 모눈의 한 칸짜리 선을 골라요");
  // 문제: 답은 항상 바른 겨냥도, 점종이 안, 미리 그린 선은 답의 일부
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
  let good = 0;
  let total = 0;
  for (const level of [1, 2, 3] as const)
    for (let k = 0; k < 60; k++) {
      total++;
      const p = makeSketchProblem(level, rnd);
      const inside = p.answer.every((s) => [s.a, s.b].every((q) => q.x >= 0 && q.x <= 12 && q.y >= 0 && q.y <= 9));
      const r = checkSketch(p.answer, p.want);
      const sub = p.given.every((g) => p.answer.some((s) => sameSeg(s, g) && s.dash === g.dash)) && p.given.every((g) => g.locked);
      const n = p.given.length === (level === 1 ? 9 : level === 2 ? 5 : 0);
      // 미리 그린 선에 나머지를 실선으로만 더하면 「점선으로」 안내가 나와요
      const lazy = checkSketch([...p.given, ...p.answer.filter((s) => !p.given.some((g) => sameSeg(s, g))).map((s) => ({ ...s, dash: false }))], p.want);
      if (inside && r.ok && sub && n && !lazy.ok && lazy.bad.length === 3 && lazy.bad.every((s) => !s.locked)) good++;
    }
  assert(good === total, `겨냥도 문제 ${total}개: 답이 바르고, 점종이 안에 있고, 틀리면 점선 3개를 짚어 줘요 (${good})`);
  const p3 = makeSketchProblem(3, rnd);
  assert(p3.want!.w === p3.dims.a && p3.want!.h === p3.dims.c, "보고 그리기: 앞면은 가로 × 높이 칸");
  // 전개도 밑그림
  const targets = [
    { a: 2, b: 2, c: 2 },
    { a: 3, b: 2, c: 1 },
    { a: 4, b: 2, c: 3 },
  ];
  assert(
    targets.every((d) => {
      const rs = standardNetRects(d, 16, 11);
      return rs.every((r) => r.x >= 0 && r.y >= 0 && r.x + r.w <= 16 && r.y + r.h <= 11) && checkNetDrawing(rectsToEdges(rs), 16, 11, d).ok;
    }),
    "전개도 밑그림은 모눈 안에 들어가고 접으면 그 상자가 돼요"
  );
});

console.log(`\n결과: ${pass} 통과, ${fail} 실패`);
if (fail) process.exit(1);
