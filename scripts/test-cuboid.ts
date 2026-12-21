// 직육면체 단원 계산 테스트 — npx tsx scripts/test-cuboid.ts
import {
  CFACES,
  CEDGES,
  VERT_FACES,
  VERT_EDGES,
  parallelFace,
  perpFaces,
  sameLengthEdges,
  visibility,
  visibleCounts,
  STD_VIEW,
  CUBE_NETS,
  NOT_NETS,
  layoutCells,
  analyzeNet,
  rectsToNet,
  canonicalRects,
  canonicalCells,
  makeCuboidQuiz,
  Cell,
} from "../lib/cuboid";
import { foldsToCube } from "../lib/solid3d";

let pass = 0;
let fail = 0;
function assert(cond: boolean, msg: string) {
  if (cond) {
    pass++;
    console.log("  ✓", msg);
  } else {
    fail++;
    console.log("  ✗ FAIL:", msg);
  }
}
function group(name: string, fn: () => void) {
  console.log("\n▶", name);
  fn();
}

group("직육면체 구성 요소", () => {
  assert(CFACES.length === 6 && CEDGES.length === 12 && VERT_FACES.length === 8, "면 6 · 모서리 12 · 꼭짓점 8");
  assert(CFACES[0].name === "ㄱㄴㄷㄹ" && CFACES[1].name === "ㅁㅂㅅㅇ", `위·아래 면 이름 (${CFACES[0].name}, ${CFACES[1].name})`);
  assert(CFACES.map((f) => f.name).join(",") === "ㄱㄴㄷㄹ,ㅁㅂㅅㅇ,ㄱㄴㅂㅁ,ㄷㄹㅇㅅ,ㄴㄷㅅㅂ,ㄱㄹㅇㅁ", "여섯 면 이름");
  assert(CEDGES.every((e) => e.faces.length === 2), "모서리마다 면 2개가 만나요");
  assert(VERT_FACES.every((f) => f.length === 3) && VERT_EDGES.every((e) => e.length === 3), "꼭짓점마다 면 3개·모서리 3개");
  assert(CFACES.every((_, i) => perpFaces(i).length === 4 && parallelFace(i) >= 0), "한 면에 평행한 면 1개, 수직인 면 4개");
  assert(CEDGES.every((_, i) => sameLengthEdges(i).length === 3), "길이가 같은 모서리 4개씩 3묶음");
});

group("겨냥도 (교과서 방향)", () => {
  const vc = visibleCounts(visibility(STD_VIEW.yaw, STD_VIEW.pitch));
  assert(vc.faces[0] === 3 && vc.faces[1] === 3, `보이는 면 3 · 보이지 않는 면 3 (got ${vc.faces})`);
  assert(vc.edges[0] === 9 && vc.edges[1] === 3, `보이는 모서리 9 · 점선 3 (got ${vc.edges})`);
  assert(vc.verts[0] === 7 && vc.verts[1] === 1, `보이는 꼭짓점 7 · 보이지 않는 꼭짓점 1 (got ${vc.verts})`);
  const vis = visibility(STD_VIEW.yaw, STD_VIEW.pitch);
  assert(!vis.vert[7], "보이지 않는 꼭짓점은 ㅇ");
  const hidden = CEDGES.filter((_, i) => !vis.edge[i]).map((e) => e.name).sort().join(",");
  assert(hidden === "ㄹㅇ,ㅁㅇ,ㅅㅇ", `점선 모서리 ㄹㅇ·ㅁㅇ·ㅅㅇ (got ${hidden})`);
});

group("정육면체 전개도 11가지", () => {
  assert(CUBE_NETS.length === 11, `정육면체 전개도는 11가지 (got ${CUBE_NETS.length})`);
  assert(new Set(CUBE_NETS.map(canonicalCells)).size === 11, "11가지가 모두 다른 모양");
  assert(NOT_NETS.length >= 4 && NOT_NETS.every((c) => !foldsToCube(c)), `전개도가 아닌 예시 ${NOT_NETS.length}개`);
  for (const [i, cells] of CUBE_NETS.entries()) {
    const faces = layoutCells(cells, { a: 1, b: 1, c: 1 });
    const info = faces ? analyzeNet(faces) : null;
    const ok =
      !!info &&
      info.valid &&
      info.pts.length === 14 &&
      info.hinges.length === 5 &&
      info.cuts.length === 14 &&
      info.cuts.every((e) => e.mate >= 0) &&
      info.parallel.every((p) => p >= 0) &&
      info.meet.every((m) => m.length <= 2);
    assert(ok, `전개도 ${i + 1}: 접으면 정육면체 · 점 14개 · 접는 선 5 · 자르는 선 14(7쌍)`);
  }
  for (const [i, cells] of NOT_NETS.entries()) {
    const faces = layoutCells(cells, { a: 1, b: 1, c: 1 });
    const info = faces ? analyzeNet(faces) : null;
    assert(!!info && !info.valid && !!info.problem, `아닌 것 ${i + 1}: 접으면 겹쳐요 (${info?.problem})`);
  }
});

group("직육면체 전개도 (가로 4 · 세로 2 · 높이 3)", () => {
  const d = { a: 4, b: 2, c: 3 };
  let usable = 0;
  for (const cells of CUBE_NETS) {
    const faces = layoutCells(cells, d);
    if (!faces) continue;
    usable++;
    const info = analyzeNet(faces);
    const dims = [...info.box].map((x) => Math.round(x * 1000) / 1000).sort((p, q) => p - q).join(",");
    assert(info.valid && dims === "2,3,4", `전개도 → 4×2×3 상자 (box ${dims})`);
    // 겹치는 선분은 길이가 같아요
    assert(info.cuts.every((e) => e.mate >= 0 && Math.abs(info.cuts[e.mate].len - e.len) < 1e-9), "겹치는 선분끼리 길이가 같아요");
    // 평행한 면은 크기가 같아요
    assert(
      info.faces.every((f, i) => {
        const g = info.faces[info.parallel[i]];
        return Math.abs(f.w * f.h - g.w * g.h) < 1e-9;
      }),
      "평행한 면끼리 크기가 같아요"
    );
  }
  assert(usable >= 6, `깔끔하게 놓이는 직육면체 전개도 ${usable}가지`);
});

group("그린 전개도 판정", () => {
  // 십자 모양 정육면체 (한 변 2)
  const s = 2;
  const cross: Cell[] = [[1, 0], [0, 1], [1, 1], [2, 1], [3, 1], [1, 2]];
  const rects = cross.map(([x, y]) => ({ x: x * s, y: y * s, w: s, h: s }));
  const net = rectsToNet(rects);
  const info = analyzeNet(net.faces);
  assert(net.connected && info.valid, "십자 모양: 정육면체가 돼요");
  // 아래 칸을 위로 옮겨 위쪽에 두 칸이 나란히 (1-4-1이 아님) → 겹쳐요
  const bad = rects.map((r, i) => (i === 5 ? { ...r, x: 2 * s, y: 0 } : r));
  const binfo = analyzeNet(rectsToNet(bad).faces);
  assert(!binfo.valid && !!binfo.problem, `칸을 옮기면 겹쳐요 (${binfo.problem})`);
  // 떨어진 면
  const apart = rects.map((r, i) => (i === 5 ? { ...r, x: 8 * s, y: 5 * s } : r));
  const a2 = rectsToNet(apart);
  assert(!a2.connected && !analyzeNet(a2.faces).valid, "떨어진 면이 있으면 전개도가 아니에요");
  // 면이 5개
  const five = analyzeNet(rectsToNet(rects.slice(0, 5)).faces);
  assert(!five.valid && /6개/.test(five.problem ?? ""), `면이 5개면 안 돼요 (${five.problem})`);
  // 돌려도 같은 모양
  const rotated = cross.map(([x, y]) => ({ x: -y * s, y: x * s, w: s, h: s }));
  assert(canonicalRects(rects) === canonicalRects(rotated), "돌린 전개도는 같은 것으로 세요");
  // 직육면체 3×2×1: 크기가 다른 면을 붙이면 '꼭 맞지 않아요'
  const d = { a: 3, b: 2, c: 1 };
  const good = layoutCells(CUBE_NETS[0], d)!;
  assert(analyzeNet(rectsToNet(good).faces).valid, "직육면체 전개도를 다시 읽어도 직육면체");
  const wrongSize = good.map((r, i) => (i === good.length - 1 ? { ...r, w: r.w + 1 } : r));
  const ws = analyzeNet(rectsToNet(wrongSize).faces);
  assert(!ws.valid, `크기가 맞지 않는 면이 있으면 안 돼요 (${ws.problem})`);
});

group("확인 문제", () => {
  let seed = 7;
  const rnd = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  for (let r = 0; r < 30; r++) {
    const qs = makeCuboidQuiz(rnd);
    const ok = qs.length === 10 && qs.every((q) => q.answer >= 0 && q.answer < q.choices.length && new Set(q.choices).size === q.choices.length);
    if (!ok) {
      assert(false, `퀴즈 ${r}: 정답·보기 오류 ${JSON.stringify(qs.find((q) => !(q.answer >= 0 && q.answer < q.choices.length)))}`);
      return;
    }
  }
  assert(true, "퀴즈 30세트: 모두 10문제, 정답이 보기에 있고 보기가 겹치지 않아요");
});

console.log(`\n결과: ${pass} 통과, ${fail} 실패`);
if (fail) process.exit(1);
