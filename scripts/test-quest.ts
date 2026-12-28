// 🎯 문제 풀기(스테이지·문제 만들기) 테스트 — npx tsx scripts/test-quest.ts
import { STAGES, COURSES, Quest, QFig, questKey, boxNet, sizeBrokenNet, cubeNet, smallDims, sketchRight, solidName, solidCounts, starsOf, tapRight } from "../lib/quest";
import { analyzeNet, cleanLayout, NetFace } from "../lib/cuboid";
import { buildSolid } from "../lib/solid3d";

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
// 씨앗으로 늘 같은 난수
function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const SEEDS = Array.from({ length: 80 }, (_, i) => i * 7919 + 13);
const boxOf = (faces: NetFace[]) => [...analyzeNet(faces).box].map((x) => Math.round(x)).sort((p, q) => p - q).join("x");
const netValid = (f: QFig) => f.kind === "net" && analyzeNet(f.faces).valid;
const dimsIn = (prompt: string) => {
  const m = prompt.match(/가로 (\d+)cm, 세로 (\d+)cm, 높이 (\d+)cm/);
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
};

// 문제 하나가 스스로 앞뒤가 맞는지
function sound(q: Quest): string | null {
  if (!q.prompt || !q.explain || !q.tag) return "글이 비었어요";
  if (/undefined|NaN|null/.test(q.prompt + q.explain)) return `글에 빈 값이 들어갔어요: ${q.prompt}`;
  if (q.fig?.kind === "net" && (q.fig.faces.length !== 6 || !cleanLayout(q.fig.faces))) return "전개도 그림이 겹치거나 면이 6개가 아니에요";
  const a = q.ans;
  if (a.type === "choice") {
    if (a.choices.length < 2 || a.choices.length > 4) return `보기 수가 이상해요 (${a.choices.length})`;
    if (new Set(a.choices).size !== a.choices.length) return `같은 보기가 있어요: ${a.choices.join(" / ")}`;
    if (a.correct < 0 || a.correct >= a.choices.length) return "정답 번호가 보기 밖이에요";
    const right = a.choices[a.correct];
    if (q.fig?.kind === "net" && q.prompt.includes("전개도인가요")) {
      if (netValid(q.fig) !== (a.correct === 0)) return "전개도 ⭕❌ 정답이 실제와 달라요";
      if (!q.fold) return "접어 볼 전개도가 없어요";
    }
    if (q.fig?.kind === "net" && q.prompt.includes("어떤 직육면체")) {
      const want = boxOf(q.fig.faces).split("x").map((x) => `${x}cm`).join(" · ");
      if (right !== want) return `전개도로 만든 상자 크기가 달라요 (${right} ≠ ${want})`;
    }
    const d = dimsIn(q.prompt);
    if (d && q.prompt.includes("부피는")) {
      if (right !== `${d[0] * d[1] * d[2]}cm³`) return "부피 정답이 달라요";
    }
    if (d && q.prompt.includes("겉넓이는")) {
      if (right !== `${2 * (d[0] * d[1] + d[1] * d[2] + d[0] * d[2])}cm²`) return "겉넓이 정답이 달라요";
    }
    if (d && q.prompt.includes("모서리의 길이의 합")) {
      if (right !== `${4 * (d[0] + d[1] + d[2])}cm`) return "모서리 길이의 합이 달라요";
    }
    if (q.fig?.kind === "net" && q.prompt.includes("겉넓이는")) {
      const area = q.fig.faces.reduce((s, f) => s + f.w * f.h, 0);
      if (right !== `${area}cm²`) return "전개도 겉넓이 정답이 달라요";
    }
    if (q.fig?.kind === "solid") {
      const data = buildSolid({ kind: q.fig.solid, n: q.fig.n, a: 0, b: 0, c: 0, R: 3, h: 4 }, "#fff");
      if (q.prompt.includes("이름은") && right !== data.name) return `입체 이름이 달라요 (${right} ≠ ${data.name})`;
      const m = q.prompt.match(/의 (면|모서리|꼭짓점)[은는] 모두 몇 개/);
      if (m) {
        const n = m[1] === "면" ? data.counts.faces : m[1] === "모서리" ? data.counts.edges : data.counts.verts;
        if (right !== `${n}개`) return `${data.name}의 ${m[1]} 수가 달라요 (${right} ≠ ${n}개)`;
      }
    }
  } else if (a.type === "pics") {
    if (a.pics.length !== 4) return "그림 보기는 4개여야 해요";
    if (a.correct < 0 || a.correct > 3) return "정답 번호가 보기 밖이에요";
    if (new Set(a.pics.map((p) => JSON.stringify(p))).size !== 4) return "같은 그림 보기가 있어요";
    if (a.pics.some((p) => p.kind === "net" && (p.faces.length !== 6 || !cleanLayout(p.faces)))) return "그림 보기의 전개도가 겹쳐요";
    if (a.pics[0].kind === "sketch") {
      const right = a.pics.map(sketchRight);
      const wantRight = !q.prompt.includes("잘못");
      if (right.filter((r) => r === wantRight).length !== 1 || right[a.correct] !== wantRight) return "겨냥도 그림 보기의 정답이 하나가 아니에요";
    } else if (q.fig?.kind === "cuboid") {
      const want = [q.fig.dims.a, q.fig.dims.b, q.fig.dims.c].sort((p, q2) => p - q2).join("x");
      const ok = a.pics.map((p) => p.kind === "net" && netValid(p) && boxOf(p.faces) === want);
      if (ok.filter(Boolean).length !== 1 || !ok[a.correct]) return "상자에 맞는 전개도가 하나가 아니에요";
    } else {
      const wantValid = !q.prompt.includes("아닌");
      const ok = a.pics.map((p) => netValid(p) === wantValid);
      if (ok.filter(Boolean).length !== 1 || !ok[a.correct]) return "전개도 그림 보기의 정답이 하나가 아니에요";
    }
    const fp = a.pics[a.correct];
    if (fp.kind === "net" && JSON.stringify(q.fold) !== JSON.stringify(fp.faces)) return "접어 볼 전개도가 정답 그림과 달라요";
  } else {
    if (q.fig?.kind !== "net") return "눌러 푸는 문제에 전개도가 없어요";
    const info = analyzeNet(q.fig.faces);
    if (!info.valid) return "눌러 푸는 문제의 전개도가 접히지 않아요";
    if (!a.correct.length || new Set(a.correct).size !== a.correct.length) return "정답이 없거나 겹쳐요";
    if (a.what === "face") {
      const fi = q.fig.face;
      if (fi == null) return "색칠한 면이 없어요";
      const par = info.parallel[fi];
      if (a.correct.length === 1 ? a.correct[0] !== par : a.correct.length !== 4 || a.correct.includes(fi) || a.correct.includes(par)) return "면 정답이 달라요";
      if (q.prompt.includes("모양과 크기")) {
        const same = info.faces.map((f, j) => j).filter((j) => j !== fi && [info.faces[j].w, info.faces[j].h].sort().join() === [info.faces[fi].w, info.faces[fi].h].sort().join());
        if (same.length !== 1 || same[0] !== par) return "모양과 크기가 같은 면이 하나가 아니에요";
      }
    } else if (a.what === "pt") {
      const p = q.fig.pt;
      if (p == null) return "색칠한 점이 없어요";
      if (!tapRight(info.meet[p], a.correct) || a.correct.includes(p)) return "만나는 점 정답이 달라요";
      if (!q.prompt.includes(`(${a.correct.length}개)`)) return "만나는 점의 수를 잘못 알려 줘요";
    } else {
      const e = q.fig.cut;
      if (e == null) return "색칠한 선분이 없어요";
      if (a.correct.length !== 1 || info.cuts[e].mate !== a.correct[0] || a.correct[0] === e) return "겹치는 선분 정답이 달라요";
    }
    if (!q.fold) return "접어 볼 전개도가 없어요";
  }
  return null;
}

group("전개도 만들기", () => {
  let ok = true;
  let wide = 0;
  for (const s of SEEDS) {
    const r = seeded(s);
    const d = smallDims(r);
    const v = boxNet(r, d, true);
    const o = boxNet(r, d, false);
    const z = sizeBrokenNet(r, d);
    const want = [d.a, d.b, d.c].sort((p, q) => p - q).join("x");
    if (!(analyzeNet(v).valid && boxOf(v) === want && !analyzeNet(o).valid && analyzeNet(o).overlap.length > 0 && !analyzeNet(z).valid && cleanLayout(z) && z.length === 6)) ok = false;
    if (Math.max(...v.map((f) => f.x + f.w)) >= Math.max(...v.map((f) => f.y + f.h))) wide++;
    if (!analyzeNet(cubeNet(r, true)).valid || analyzeNet(cubeNet(r, false)).valid) ok = false;
  }
  assert(ok, "직육면체 전개도는 접히고, 겹치는 그림·크기가 틀린 그림은 접히지 않아요");
  assert(wide === SEEDS.length, "전개도는 가로로 긴 모양으로 나와요");
  let slim = 0;
  for (const s of SEEDS) {
    const r = seeded(s + 1);
    const d = smallDims(r);
    for (const f of [boxNet(r, d, true), boxNet(r, d, false), sizeBrokenNet(r, d)]) if (Math.max(...f.map((x) => x.x + x.w)) / Math.max(...f.map((x) => x.y + x.h)) > 3.9) slim++;
  }
  assert(slim === 0, "칸을 세기 어려울 만큼 길쭉한 그림은 나오지 않아요");
  const r = seeded(5);
  const d = smallDims(r);
  const z = sizeBrokenNet(r, d);
  const areas = z.map((f) => [f.w, f.h].sort().join("x")).sort();
  const pairs = areas.filter((x, i) => areas.indexOf(x) !== i).length;
  assert(analyzeNet(z).overlap.length === 0 && pairs < 3 + 1, "크기가 틀린 그림은 겹치는 면 없이 짝만 안 맞아요");
});

group("스테이지 구성", () => {
  assert(STAGES.length === 14 && new Set(STAGES.map((s) => s.id)).size === STAGES.length, "스테이지 14개, 이름표가 겹치지 않아요");
  assert(COURSES.every((c) => STAGES.some((s) => s.course === c.id)) && STAGES.filter((s) => s.course === "g5").length === 9, "5학년 9개 · 6학년 5개");
  assert(STAGES.every((s) => s.count === 5 || s.count === 10), "스테이지마다 5문제(종합 도전은 10문제)");
  assert(STAGES.every((s) => s.make().length === s.count), "난수를 주지 않아도 문제가 만들어져요");
});

for (const st of STAGES)
  group(`스테이지 ${st.id} — ${st.icon} ${st.title}`, () => {
    let bad: string | null = null;
    let dup = 0;
    let n = 0;
    const kinds = new Set<string>();
    const keys = new Set<string>();
    for (const seed of SEEDS) {
      const qs = st.make(seeded(seed));
      if (qs.length !== st.count) bad = bad ?? `문제 수가 ${qs.length}개예요`;
      if (new Set(qs.map(questKey)).size !== qs.length) dup++;
      for (const q of qs) {
        n++;
        kinds.add(q.ans.type);
        keys.add(questKey(q));
        bad = bad ?? sound(q);
      }
    }
    assert(!bad, bad ?? `문제 ${n}개가 모두 앞뒤가 맞아요 (정답·그림·풀이)`);
    assert(dup === 0, "한 판에 같은 문제가 두 번 나오지 않아요");
    assert(keys.size >= st.count * 4, `할 때마다 다른 문제가 나와요 (서로 다른 문제 ${keys.size}개)`);
    if (["c5", "c6", "c7"].includes(st.id)) assert(kinds.size === 1 && kinds.has("tap"), "모두 그림을 직접 눌러 풀어요");
    if (["c3", "c4", "c8", "c9"].includes(st.id)) assert(kinds.has("pics"), "그림 보기 문제가 들어 있어요");
  });

group("같은 씨앗이면 같은 문제", () => {
  assert(STAGES.every((s) => JSON.stringify(s.make(seeded(42))) === JSON.stringify(s.make(seeded(42)))), "씨앗이 같으면 문제도 같아요");
});

group("각기둥·각뿔 이름과 개수", () => {
  let ok = true;
  for (const solid of ["prism", "pyramid"] as const)
    for (const n of [3, 4, 5, 6]) {
      const data = buildSolid({ kind: solid, n, a: 0, b: 0, c: 0, R: 3, h: 4 }, "#fff");
      const c = solidCounts(solid, n);
      if (data.name !== solidName(solid, n) || c.면 !== data.counts.faces || c.모서리 !== data.counts.edges || c.꼭짓점 !== data.counts.verts) ok = false;
    }
  assert(ok, "입체 모형(3D)의 이름·면·모서리·꼭짓점 수와 같아요");
});

group("채점", () => {
  assert(starsOf(5, 5) === 3 && starsOf(4, 5) === 2 && starsOf(3, 5) === 1 && starsOf(2, 5) === 0, "5문제: 5개 ⭐⭐⭐ · 4개 ⭐⭐ · 3개 ⭐");
  assert(starsOf(10, 10) === 3 && starsOf(9, 10) === 2 && starsOf(8, 10) === 2 && starsOf(7, 10) === 1 && starsOf(6, 10) === 1 && starsOf(5, 10) === 0, "10문제: 10개 ⭐⭐⭐ · 8~9개 ⭐⭐ · 6~7개 ⭐");
  assert(starsOf(0, 0) === 0, "문제가 없으면 별도 없어요");
  assert(tapRight([2, 5], [5, 2]) && !tapRight([2, 5], [2]) && !tapRight([2], [2, 5]) && !tapRight([2, 5], [2, 4]), "눌러 고른 답은 순서와 상관없이 꼭 같아야 정답");
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
