// 각기둥·각뿔 전개도와 겉넓이·부피 테스트 — npx tsx scripts/test-polynet.ts
import { makeSolid, netVariants, buildNet, netOverlaps, analyzePoly, foldPolyFace, validVariants, measures, overlapArea, solidName, SolidDef, len2, fmtLen, shown, isExact, triShown } from "../lib/polynet";

let pass = 0;
let fail = 0;
function assert(cond: boolean, msg: string) {
  if (cond) {
    pass++;
    console.log("  ✓", msg);
  } else {
    fail++;
    console.log("  ✗", msg);
  }
}
function group(name: string, fn: () => void) {
  console.log(`\n▶ ${name}`);
  fn();
}
const near = (a: number, b: number, e = 1e-6) => Math.abs(a - b) < e;

const DEFS: SolidDef[] = [
  { kind: "box", n: 4, a: 4, b: 3, h: 2 },
  { kind: "box", n: 4, a: 2, b: 2, h: 2 },
  { kind: "prism", n: 3, a: 3, b: 3, h: 4 },
  { kind: "prism", n: 5, a: 2, b: 2, h: 4 },
  { kind: "prism", n: 6, a: 2, b: 2, h: 3 },
  { kind: "pyramid", n: 3, a: 3, b: 3, h: 3 },
  { kind: "pyramid", n: 4, a: 3, b: 3, h: 3 },
  { kind: "pyramid", n: 5, a: 2, b: 2, h: 3 },
];

group("구성 요소 (꼭짓점·면 수)", () => {
  for (const d of DEFS) {
    const S = makeSolid(d);
    const n = d.kind === "box" ? 4 : d.n;
    const V = d.kind === "pyramid" ? n + 1 : 2 * n;
    const F = d.kind === "pyramid" ? n + 1 : n + 2;
    assert(S.verts.length === V && S.faces.length === F, `${solidName(d)}: 꼭짓점 ${V}개, 면 ${F}개`);
  }
});

group("전개도를 접으면 입체가 돼요", () => {
  for (const d of DEFS) {
    const S = makeSolid(d);
    const vs = validVariants(d);
    assert(vs.length >= 3, `${solidName(d)}: 겹치지 않는 전개도 ${vs.length}가지`);
    let ok = true;
    let above = true;
    for (const { net } of vs) {
      const info = analyzePoly(net);
      if (info.vertexCount !== S.verts.length) ok = false;
      if (info.cuts.some((c) => c.mate < 0)) ok = false;
      net.faces.forEach((f, fi) => {
        const P = foldPolyFace(net, fi, 1);
        f.vi.forEach((vi, k) =>
          f.vi.forEach((vj, l) => {
            const a = P[k], b = P[l], A = S.verts[vi], B = S.verts[vj];
            if (!near(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z), Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z), 1e-6)) ok = false;
          })
        );
        if (P.some((p) => p.y < -1e-6)) above = false;
      });
    }
    assert(ok, `${solidName(d)}: 접으면 꼭짓점이 ${S.verts.length}개로 모이고 잘린 선분은 모두 짝이 있어요`);
    assert(above, `${solidName(d)}: 바닥 면은 그대로, 나머지 면은 위로 접혀요`);
  }
});

group("겹침 검사", () => {
  const sq = (x: number, y: number) => [{ x, y }, { x: x + 2, y }, { x: x + 2, y: y + 2 }, { x, y: y + 2 }];
  assert(near(overlapArea(sq(0, 0), sq(1, 1)), 1), "겹친 두 정사각형의 겹친 넓이 1");
  assert(near(overlapArea(sq(0, 0), sq(2, 0)), 0), "변만 닿은 두 정사각형은 겹치지 않아요");
  const fine = DEFS.every((d) => netVariants(d).every((v) => netOverlaps(buildNet(d, v)).length === 0));
  assert(fine, "보여 주는 전개도는 모두 겹치지 않아요");
});

group("겉넓이·부피", () => {
  const box = measures({ kind: "box", n: 4, a: 4, b: 3, h: 2 });
  assert(near(box.surface, 52) && near(box.volume, 24), "직육면체 4×3×2: 겉넓이 52, 부피 24");
  assert(near(box.sideArea, 28) && near(box.perim, 14), "직육면체 옆넓이 = 밑면 둘레 14 × 높이 2 = 28");
  const cube = measures({ kind: "box", n: 4, a: 3, b: 3, h: 3 });
  assert(near(cube.surface, 54) && near(cube.volume, 27), "정육면체 한 모서리 3: 겉넓이 54, 부피 27");
  const sq = measures({ kind: "pyramid", n: 4, a: 6, b: 6, h: 4 });
  assert(near(sq.slant, 5) && near(sq.surface, 36 + 60) && near(sq.volume, 48), "사각뿔 밑변 6·높이 4: 옆면 높이 5, 겉넓이 96, 부피 48");
  const p3 = measures({ kind: "prism", n: 3, a: 2, b: 2, h: 5 });
  assert(near(p3.surface, 2 * Math.sqrt(3) + 30) && near(p3.volume, Math.sqrt(3) * 5), "삼각기둥: 겉넓이 = 밑넓이×2 + 둘레×높이");
});

const r1 = (x: number) => Math.round(x * 10 + 1e-9) / 10;
group("넓이를 구하는 높이 (화면에 적는 값)", () => {
  const sq = measures({ kind: "pyramid", n: 4, a: 3, b: 3, h: 2 });
  assert(fmtLen(sq.slant) === "2.5" && shown(sq.triArea) === 3.75, "사각뿔 밑변 3·높이 2: 옆면 삼각형의 높이 2.5, 넓이 3 × 2.5 ÷ 2 = 3.75");
  assert(!near(sq.slant, 2), "옆면 삼각형의 높이(2.5)는 각뿔의 높이(2)와 달라요");
  // 밑변 × (적힌 높이) ÷ 2 를 소수 첫째 자리로 어림하면 적힌 넓이와 같아야 해요
  let bad = 0;
  for (const n of [3, 4, 5, 6])
    for (let a = 1; a <= 5; a++)
      for (let h = 1; h <= 6; h++) {
        const m = measures({ kind: "pyramid", n, a, b: a, h });
        // 적힌 넓이 = 적힌 높이로 계산한 값(어림), 실제 넓이와도 0.06 안쪽
        const ok = (shownA: number, calc: number, real: number) => Math.abs(shownA - real) < 0.06 && (isExact(real) ? near(shownA, real) : shownA === r1(calc));
        if (!ok(triShown(a, m.slant), (a * len2(m.slant)) / 2, m.triArea)) bad++;
        // 정삼각형 밑넓이는 부피 화면(소수 첫째 자리 어림)과도 같아야 해요
        if (n === 3 && (!ok(triShown(a, m.baseH), (a * len2(m.baseH)) / 2, m.baseArea) || triShown(a, m.baseH) !== shown(m.baseArea))) bad++;
      }
  assert(bad === 0, `모든 크기에서 「밑변 × 높이 ÷ 2」 식과 적힌 넓이가 맞아요 (어긋난 수 ${bad})`);
  const t3 = measures({ kind: "prism", n: 3, a: 3, b: 3, h: 4 });
  assert(fmtLen(t3.baseH) === "약 2.6" && !isExact(t3.baseArea) && shown(t3.baseArea) === 3.9, "정삼각형 밑면(한 변 3): 높이 약 2.6, 넓이 약 3.9");
});

console.log(`\n결과: ${pass} 통과, ${fail} 실패`);
if (fail) process.exit(1);
