// 🎯 문제 풀기 — 스테이지와 문제 만들기 (화면과 떨어진 순수 계산)
// 스테이지마다 문제 수가 정해져 있고, 문제는 세 가지 방법으로 풀어요:
//   choice 글 보기 고르기 · pics 그림 보기 고르기 · tap 큰 그림에서 직접 누르기
import {
  Dims,
  NetFace,
  Rect,
  Rnd,
  Question,
  CFACES,
  CEDGES,
  CUBE_NETS,
  NOT_NETS,
  STATEMENTS,
  OX,
  STD_VIEW,
  analyzeNet,
  layoutCells,
  cleanLayout,
  cellVariants,
  randomNetCells,
  visibility,
  pick,
  shuffle,
  choicesOf,
  randDims,
  josa,
  qCount,
  qHidden,
  qParallel,
  qNotPerp,
  qEdgeLen,
  qEdgeSum,
} from "./cuboid";

export type QFig =
  | { kind: "cuboid"; dims: Dims; names?: boolean; dimLabels?: boolean; dimNames?: boolean; face?: number }
  // 겨냥도 그림: solid = 실선으로 잘못 그린 숨은 모서리, dashed = 점선으로 잘못 그린 보이는 모서리, omit = 빼먹은 모서리
  | { kind: "sketch"; dims: Dims; solid: number[]; dashed: number[]; omit: number[] }
  | { kind: "net"; faces: NetFace[]; ptNames?: boolean; faceNames?: boolean; grid?: boolean; face?: number; pt?: number; cut?: number }
  | { kind: "solid"; solid: "prism" | "pyramid"; n: number };

export type QAnswer =
  | { type: "choice"; choices: string[]; correct: number }
  | { type: "pics"; pics: QFig[]; correct: number }
  | { type: "tap"; what: "face" | "pt" | "cut"; correct: number[] };

export type Quest = {
  tag: string;
  prompt: string;
  fig?: QFig;
  ans: QAnswer;
  explain: string;
  fold?: NetFace[]; // 답을 확인한 뒤 접어서 보여 줄 전개도
};

export type Stage = {
  id: string;
  course: "g5" | "g6";
  icon: string;
  title: string;
  sub: string;
  count: number;
  make: (rnd?: Rnd) => Quest[];
};

// ---------- 공통 도구 ----------
const CUBE: Dims = { a: 1, b: 1, c: 1 };
const choice = (tag: string, prompt: string, correct: string, wrong: string[], rnd: Rnd, explain: string, fig?: QFig): Quest => {
  const { choices, answer } = choicesOf(correct, wrong, rnd);
  return { tag, prompt, fig, ans: { type: "choice", choices, correct: answer }, explain };
};
const ox = (tag: string, prompt: string, truth: boolean, explain: string, fig?: QFig, fold?: NetFace[]): Quest => ({
  tag,
  prompt,
  fig,
  ans: { type: "choice", choices: OX, correct: truth ? 0 : 1 },
  explain,
  fold,
});
// 이미 만든 확인 문제(글 보기)를 그대로 가져와요
function conv(q: Question): Quest {
  let fig: QFig | undefined;
  if (q.fig?.kind === "cuboid") fig = { kind: "cuboid", dims: q.fig.dims, names: q.fig.names, dimLabels: q.fig.dimLabels, face: q.fig.highlightFace };
  else if (q.fig?.kind === "net") fig = { kind: "net", faces: layoutCells(q.fig.cells, q.fig.dims)!, ptNames: q.fig.ptNames, faceNames: q.fig.faceNames };
  return { tag: q.tag, prompt: q.prompt, fig, ans: { type: "choice", choices: q.choices, correct: q.answer }, explain: q.explain };
}
export const questKey = (q: Quest) => `${q.prompt}|${JSON.stringify(q.fig ?? null)}|${q.ans.type === "pics" ? JSON.stringify(q.ans.pics) : ""}`;
// 같은 문제가 두 번 나오지 않게 차례로 만들어요
function build(gens: ((rnd: Rnd) => Quest)[], rnd: Rnd): Quest[] {
  const out: Quest[] = [];
  const seen = new Set<string>();
  const prompts = new Set<string>();
  for (const g of gens) {
    let q = g(rnd);
    // 먼저 글이 다른 문제를 찾아보고, 없으면 그림이라도 다른 문제로
    for (let k = 0; k < 60 && (seen.has(questKey(q)) || (k < 20 && prompts.has(q.prompt))); k++) q = g(rnd);
    seen.add(questKey(q));
    prompts.add(q.prompt);
    out.push(q);
  }
  return out;
}
const oneOf = (...gens: ((rnd: Rnd) => Quest)[]) => (rnd: Rnd) => pick(gens, rnd)(rnd);

// ---------- 전개도 만들기 ----------
const SMALL_DIMS: [number, number, number][] = [
  [3, 2, 1],
  [4, 2, 1],
  [4, 3, 1],
  [4, 3, 2],
];
export function smallDims(rnd: Rnd): Dims {
  const [a, b, c] = shuffle(pick(SMALL_DIMS, rnd), rnd);
  return { a, b, c };
}
const spanW = (fs: Rect[]) => Math.max(...fs.map((f) => f.x + f.w));
const spanH = (fs: Rect[]) => Math.max(...fs.map((f) => f.y + f.h));
function normalize(fs: NetFace[]): NetFace[] {
  const mx = Math.min(...fs.map((f) => f.x));
  const my = Math.min(...fs.map((f) => f.y));
  return fs.map((f) => ({ ...f, x: f.x - mx, y: f.y - my }));
}
export function cubeNet(rnd: Rnd, valid = true): NetFace[] {
  return layoutCells(randomNetCells(rnd, valid), CUBE)!;
}
const MAX_WIDE = 3.2;
// 직육면체 전개도(valid) 또는 접으면 면이 겹치는 그림(!valid) — 가로로 긴 모양을 골라요
export function boxNet(rnd: Rnd, d: Dims, valid = true): NetFace[] {
  let spare: NetFace[] | null = null;
  for (let k = 0; k < 400; k++) {
    const cells = pick(cellVariants(pick(valid ? CUBE_NETS : NOT_NETS, rnd)), rnd);
    const faces = layoutCells(cells, d);
    if (!faces || analyzeNet(faces).valid !== valid) continue;
    const ratio = spanW(faces) / spanH(faces);
    if (ratio >= 1 && ratio <= MAX_WIDE) return faces; // 너무 길쭉하면 칸이 작아져서 보기 어려워요
    if (!spare || Math.abs(Math.log(ratio)) < Math.abs(Math.log(spanW(spare) / spanH(spare)))) spare = faces;
  }
  if (spare) return spare;
  throw new Error("boxNet: 전개도를 만들지 못했어요");
}
// 한 면의 크기만 바꿔 「모양과 크기가 같은 면 3쌍」이 깨진 그림
export function sizeBrokenNet(rnd: Rnd, d: Dims): NetFace[] {
  for (let k = 0; k < 60; k++) {
    const faces = boxNet(rnd, d, true);
    const leafs = faces.map((_, i) => i).filter((i) => faces[i].parent >= 0 && !faces.some((g) => g.parent === i));
    for (const i of shuffle(leafs, rnd)) {
      const f = faces[i];
      const horiz = f.side === "E" || f.side === "W";
      const cur = horiz ? f.w : f.h;
      for (const nv of shuffle([d.a, d.b, d.c].filter((x) => x !== cur), rnd)) {
        const g = faces.map((x) => ({ ...x }));
        const t = g[i];
        if (horiz) {
          if (t.side === "W") t.x += t.w - nv;
          t.w = nv;
        } else {
          if (t.side === "N") t.y += t.h - nv;
          t.h = nv;
        }
        const n = normalize(g);
        if (!cleanLayout(n) || analyzeNet(n).valid || spanW(n) / spanH(n) > MAX_WIDE + 0.6) continue;
        return n;
      }
    }
  }
  throw new Error("sizeBrokenNet: 그림을 만들지 못했어요");
}
const sortedDims = (d: Dims) => [d.a, d.b, d.c].sort((p, q) => p - q);
const dimsText = (v: number[]) => v.map((x) => `${x}cm`).join(" · ");

// ---------- ① 면·모서리·꼭짓점 ----------
const qSameEdges = (rnd: Rnd): Quest =>
  choice("길이가 같은 모서리", "직육면체에서 길이가 같은 모서리는 몇 개씩 있나요?", "4개씩", ["2개씩", "3개씩", "6개씩"], rnd, "직육면체의 모서리 12개는 길이가 같은 것끼리 4개씩 3묶음이에요.", {
    kind: "cuboid",
    dims: randDims(rnd),
    dimLabels: true,
  });
const qFaceShape = (rnd: Rnd): Quest => {
  const cube = rnd() < 0.5;
  const s = 2 + Math.floor(rnd() * 4);
  return choice(
    "면의 모양",
    cube ? "정육면체의 면은 모두 어떤 도형인가요?" : "직육면체의 면은 모두 어떤 도형인가요?",
    cube ? "정사각형" : "직사각형",
    ["삼각형", "원", "오각형"],
    rnd,
    cube ? "정육면체는 정사각형 6개로 둘러싸인 도형이에요." : "직육면체는 직사각형 6개로 둘러싸인 도형이에요.",
    { kind: "cuboid", dims: cube ? { a: s, b: s, c: s } : randDims(rnd) }
  );
};
const qVertexMeet = (rnd: Rnd): Quest => {
  const what = pick(["모서리", "면"], rnd);
  return choice("한 꼭짓점", `직육면체의 한 꼭짓점에서 만나는 ${josa(what, "은", "는")} 몇 개인가요?`, "3개", ["2개", "4개", "6개"], rnd, "한 꼭짓점에서 면 3개, 모서리 3개가 만나요.", {
    kind: "cuboid",
    dims: randDims(rnd),
  });
};
const qStatement = (idx: number[]) => (rnd: Rnd): Quest => {
  const [s, truth, why] = STATEMENTS[pick(idx, rnd)];
  return ox("맞나요 틀리나요", s, truth, why);
};

// ---------- ② 평행과 수직 ----------
const qPerpCount = (rnd: Rnd): Quest => {
  const fi = Math.floor(rnd() * 6);
  const perp = rnd() < 0.7;
  return choice(
    perp ? "수직인 면" : "평행한 면",
    `색칠한 면 ${CFACES[fi].name}과 ${perp ? "수직인" : "평행한"} 면은 모두 몇 개인가요?`,
    perp ? "4개" : "1개",
    ["1개", "2개", "3개", "4개", "5개"],
    rnd,
    perp ? "한 면과 수직인 면은 4개예요. 평행한(마주 보는) 면 1개만 빼고 모두 수직으로 만나요." : "한 면과 평행한 면은 마주 보는 면 1개뿐이에요.",
    { kind: "cuboid", dims: randDims(rnd), names: true, face: fi }
  );
};
const qParPairs = (rnd: Rnd): Quest =>
  choice("평행한 면", "직육면체에서 서로 평행한 면은 모두 몇 쌍인가요?", "3쌍", ["1쌍", "2쌍", "4쌍", "6쌍"], rnd, "위·아래, 앞·뒤, 왼쪽·오른쪽 — 서로 평행한 면은 3쌍이에요.", {
    kind: "cuboid",
    dims: randDims(rnd),
  });
const qFaceAngle = (rnd: Rnd): Quest => {
  const e = pick(CEDGES, rnd);
  const [fa, fb] = e.faces;
  return choice(
    "수직인 면",
    `면 ${CFACES[fa].name}과 면 ${CFACES[fb].name}이 만나서 이루는 각의 크기는 몇 도인가요?`,
    "90°",
    ["45°", "60°", "180°"],
    rnd,
    "직육면체에서 만나는 두 면은 항상 수직(90°)으로 만나요.",
    { kind: "cuboid", dims: randDims(rnd), names: true, face: fa }
  );
};

// ---------- ③ 겨냥도 ----------
const HIDDEN_EDGES = (() => {
  const vis = visibility(STD_VIEW.yaw, STD_VIEW.pitch);
  return { hid: CEDGES.map((_, i) => i).filter((i) => !vis.edge[i]), shown: CEDGES.map((_, i) => i).filter((i) => vis.edge[i]) };
})();
const goodSketch = (dims: Dims): QFig => ({ kind: "sketch", dims, solid: [], dashed: [], omit: [] });
export const sketchRight = (f: QFig) => f.kind === "sketch" && !f.solid.length && !f.dashed.length && !f.omit.length;
function badSketch(dims: Dims, how: number, rnd: Rnd): QFig {
  const { hid, shown } = HIDDEN_EDGES;
  const h = shuffle(hid, rnd);
  const s = pick(shown, rnd);
  switch (how) {
    case 0:
      return { kind: "sketch", dims, solid: [...hid], dashed: [], omit: [] }; // 모두 실선
    case 1:
      return { kind: "sketch", dims, solid: [], dashed: [], omit: [...hid] }; // 숨은 모서리를 안 그림
    case 2:
      return { kind: "sketch", dims, solid: [h[0]], dashed: [s], omit: [] }; // 실선·점선을 하나씩 바꿈
    case 3:
      return { kind: "sketch", dims, solid: [], dashed: [s], omit: [] }; // 보이는 모서리까지 점선
    default:
      return { kind: "sketch", dims, solid: [h[0]], dashed: [], omit: [] }; // 숨은 모서리 하나를 실선
  }
}
const SKETCH_RULE = "겨냥도는 보이는 모서리 9개를 실선으로, 보이지 않는 모서리 3개를 점선으로 그려요.";
const SKETCH_WRONG = [
  "보이지 않는 모서리 3개까지 실선으로 그렸어요",
  "보이지 않는 모서리 3개를 그리지 않았어요",
  "실선과 점선을 바꿔 그린 모서리가 있어요",
  "보이는 모서리 하나를 점선으로 그렸어요",
  "보이지 않는 모서리 하나를 실선으로 그렸어요",
];
function qSketchPick(rnd: Rnd): Quest {
  const findRight = rnd() < 0.6;
  let pics: QFig[];
  let correct: number;
  let how = 0;
  if (findRight) {
    const d = randDims(rnd);
    const wrong = shuffle([0, 1, 2, 3, 4], rnd).slice(0, 3).map((how) => badSketch(d, how, rnd));
    pics = shuffle([goodSketch(d), ...wrong], rnd);
    correct = pics.findIndex(sketchRight);
  } else {
    // 상자 네 개는 크기가 서로 달라요
    const ds: Dims[] = [];
    while (ds.length < 4) {
      const d = randDims(rnd);
      if (!ds.some((e) => e.a === d.a && e.b === d.b && e.c === d.c)) ds.push(d);
    }
    const bad = Math.floor(rnd() * 4);
    how = pick([0, 1, 2, 3, 4], rnd);
    pics = ds.map((d, i) => (i === bad ? badSketch(d, how, rnd) : goodSketch(d)));
    correct = bad;
  }
  return {
    tag: "겨냥도 고르기",
    prompt: findRight ? "직육면체의 겨냥도를 바르게 그린 것을 골라요." : "직육면체의 겨냥도를 잘못 그린 것을 골라요.",
    ans: { type: "pics", pics, correct },
    explain: findRight ? `${SKETCH_RULE} 나머지 그림은 실선과 점선이 틀렸거나 빠진 모서리가 있어요.` : `이 그림은 ${SKETCH_WRONG[how]}. ${SKETCH_RULE}`,
  };
}
const qHiddenSketch = (rnd: Rnd): Quest => {
  const q = conv(qHidden(rnd));
  return { ...q, fig: q.fig?.kind === "cuboid" ? goodSketch(q.fig.dims) : q.fig };
};
const qDashCount = (rnd: Rnd): Quest => {
  const dash = rnd() < 0.5;
  return choice(
    "겨냥도",
    dash ? "직육면체의 겨냥도에서 점선으로 그리는 모서리는 몇 개인가요?" : "직육면체의 겨냥도에서 실선으로 그리는 모서리는 몇 개인가요?",
    dash ? "3개" : "9개",
    ["3개", "6개", "9개", "12개", "4개"],
    rnd,
    SKETCH_RULE,
    goodSketch(randDims(rnd))
  );
};

// ---------- ④ 정육면체의 전개도 ----------
const CUBE_YES = "접으면 정사각형 6개가 겹치지 않고 정육면체가 돼요.";
const CUBE_NO = "접으면 겹치는 면이 생겨서 정육면체가 되지 않아요.";
const qCubeNetOX = (valid: boolean) => (rnd: Rnd): Quest => {
  const faces = cubeNet(rnd, valid);
  return ox("정육면체의 전개도", "이 그림은 정육면체의 전개도인가요?", valid, valid ? CUBE_YES : CUBE_NO, { kind: "net", faces }, faces);
};
function qCubeNetPick(rnd: Rnd): Quest {
  const findNet = rnd() < 0.5;
  const used = new Set<string>();
  const take = (valid: boolean) => {
    for (;;) {
      const faces = cubeNet(rnd, valid);
      const key = JSON.stringify(faces.map((f) => [f.x, f.y]));
      if (used.has(key)) continue;
      used.add(key);
      return faces;
    }
  };
  const nets = findNet ? [take(true), take(false), take(false), take(false)] : [take(false), take(true), take(true), take(true)];
  const order = shuffle([0, 1, 2, 3], rnd);
  return {
    tag: "전개도 고르기",
    prompt: findNet ? "정육면체의 전개도를 골라요. (하나뿐이에요)" : "정육면체의 전개도가 아닌 것을 골라요. (하나뿐이에요)",
    ans: { type: "pics", pics: order.map((i) => ({ kind: "net", faces: nets[i] }) as QFig), correct: order.indexOf(0) },
    explain: findNet ? `고른 그림을 접어 보세요. ${CUBE_YES} 나머지는 접으면 면이 겹쳐요.` : `고른 그림을 접어 보세요. ${CUBE_NO}`,
    fold: nets[0],
  };
}

// ---------- ⑤ 마주 보는 면 · ⑥ 만나는 점 · ⑦ 겹치는 선분 (그림을 직접 눌러요) ----------
const netOf = (rnd: Rnd, cube: boolean) => (cube ? cubeNet(rnd) : boxNet(rnd, smallDims(rnd)));
const solidWord = (cube: boolean) => (cube ? "정육면체" : "직육면체");
const qNetFaceTap = (cube: boolean, perp = false) => (rnd: Rnd): Quest => {
  const faces = netOf(rnd, cube);
  const info = analyzeNet(faces);
  const fi = Math.floor(rnd() * 6);
  const par = info.parallel[fi];
  const name = info.faceName[fi];
  const perps = info.faces.map((_, j) => j).filter((j) => j !== fi && j !== par);
  return {
    tag: perp ? "전개도 · 수직인 면" : "전개도 · 평행한 면",
    prompt: perp
      ? `전개도를 접어 ${josa(solidWord(cube), "을", "를")} 만들 때, 색칠한 면 ${josa(name, "과", "와")} 수직인 면을 모두 눌러요. (4개)`
      : `전개도를 접어 ${josa(solidWord(cube), "을", "를")} 만들 때, 색칠한 면 ${josa(name, "과", "와")} 평행한(마주 보는) 면을 눌러요.`,
    fig: { kind: "net", faces, faceNames: true, face: fi },
    ans: { type: "tap", what: "face", correct: perp ? perps : [par] },
    explain: perp
      ? `면 ${josa(name, "과", "와")} 평행한 면 ${info.faceName[par]}만 빼고, 나머지 면 4개(${perps.map((j) => info.faceName[j]).join(", ")})는 모두 수직으로 만나요.`
      : `접으면 면 ${josa(name, "과", "와")} 면 ${josa(info.faceName[par], "이", "가")} 서로 마주 봐요. 마주 보는 두 면은 평행하고, 모양과 크기가 같아요.`,
    fold: faces,
  };
};
const qNetPtTap = (cube: boolean, want?: number) => (rnd: Rnd): Quest => {
  for (let k = 0; ; k++) {
    const faces = netOf(rnd, cube);
    const info = analyzeNet(faces);
    const cand = info.pts.map((_, i) => i).filter((i) => info.meet[i].length > 0 && (k > 30 || want == null || info.meet[i].length === want));
    if (!cand.length) continue;
    const p = pick(cand, rnd);
    const n = info.meet[p].length;
    return {
      tag: "전개도 · 만나는 점",
      prompt: `전개도를 접어 ${josa(solidWord(cube), "을", "를")} 만들 때, 색칠한 점 ${info.ptName[p]}과 만나는 점을 ${n > 1 ? "모두 " : ""}눌러요. (${n}개)`,
      fig: { kind: "net", faces, ptNames: true, pt: p },
      ans: { type: "tap", what: "pt", correct: [...info.meet[p]] },
      explain: `접으면 점 ${info.ptName[p]}과 ${info.meet[p].map((i) => `점 ${info.ptName[i]}`).join(", ")}이 한 꼭짓점에서 만나요.`,
      fold: faces,
    };
  }
};
const qNetCutTap = (cube: boolean) => (rnd: Rnd): Quest => {
  const faces = netOf(rnd, cube);
  const info = analyzeNet(faces);
  const ei = pick(info.cuts.map((_, i) => i).filter((i) => info.cuts[i].mate >= 0), rnd);
  const e = info.cuts[ei];
  const m = info.cuts[e.mate];
  const nm = (x: { p: number; q: number }) => `선분 ${info.ptName[x.p]}${info.ptName[x.q]}`;
  return {
    tag: "전개도 · 겹치는 선분",
    prompt: `전개도를 접어 ${josa(solidWord(cube), "을", "를")} 만들 때, 색칠한 ${nm(e)}과 겹치는 선분을 눌러요.`,
    fig: { kind: "net", faces, ptNames: true, cut: ei },
    ans: { type: "tap", what: "cut", correct: [e.mate] },
    explain: `접으면 ${nm(e)}과 ${nm(m)}이 만나 한 모서리가 돼요. 겹치는 두 선분은 길이가 같아요.`,
    fold: faces,
  };
};

// ---------- ⑧ 직육면체의 전개도 ----------
const BOX_YES = "접으면 면 6개가 겹치지 않고, 맞닿는 변의 길이도 같아서 직육면체가 돼요.";
const BOX_OVERLAP = "접으면 겹치는 면이 생겨서 직육면체가 되지 않아요.";
const BOX_SIZE = "모양과 크기가 같은 면이 3쌍이어야 하는데 짝이 맞지 않는 면이 있어요. 접으면 맞닿는 변의 길이가 달라요.";
type BoxKind = "valid" | "overlap" | "size";
const boxFig = (rnd: Rnd, d: Dims, kind: BoxKind) => (kind === "valid" ? boxNet(rnd, d) : kind === "overlap" ? boxNet(rnd, d, false) : sizeBrokenNet(rnd, d));
const qBoxNetOX = (kind?: BoxKind) => (rnd: Rnd): Quest => {
  const k = kind ?? pick<BoxKind>(["overlap", "size"], rnd);
  const faces = boxFig(rnd, smallDims(rnd), k);
  return ox(
    "직육면체의 전개도",
    "이 그림은 직육면체의 전개도인가요? (모눈 한 칸은 1cm)",
    k === "valid",
    k === "valid" ? BOX_YES : k === "overlap" ? BOX_OVERLAP : BOX_SIZE,
    { kind: "net", faces, grid: true },
    faces
  );
};
function qBoxNetPick(rnd: Rnd): Quest {
  const d = smallDims(rnd);
  const v = sortedDims(d);
  // 크기가 다른 상자의 전개도 (한 길이만 달라요)
  const other = (() => {
    for (;;) {
      const w = [...v];
      const i = Math.floor(rnd() * 3);
      w[i] += rnd() < 0.5 ? 1 : -1;
      if (w[i] < 1 || w[i] > 5) continue;
      const [a, b, c] = shuffle(w, rnd);
      return boxNet(rnd, { a, b, c });
    }
  })();
  const nets = [boxNet(rnd, d), other, boxNet(rnd, d, false), sizeBrokenNet(rnd, d)];
  const order = shuffle([0, 1, 2, 3], rnd);
  return {
    tag: "전개도 고르기",
    prompt: `가로 ${d.a}cm, 세로 ${d.b}cm, 높이 ${d.c}cm인 직육면체의 전개도를 골라요. (모눈 한 칸은 1cm)`,
    fig: { kind: "cuboid", dims: d, dimNames: true },
    ans: { type: "pics", pics: order.map((i) => ({ kind: "net", faces: nets[i], grid: true }) as QFig), correct: order.indexOf(0) },
    explain: `${d.a}×${d.b}, ${d.b}×${d.c}, ${d.a}×${d.c}인 직사각형이 2개씩 있고, 접었을 때 겹치는 면이 없어야 해요.`,
    fold: nets[0],
  };
}
function qBoxNetDims(rnd: Rnd): Quest {
  const d = smallDims(rnd);
  const v = sortedDims(d);
  const faces = boxNet(rnd, d);
  const wrong = [
    [v[0], v[1], v[2] + 1],
    [v[0] + 1, v[1] + 1, v[2]],
    [v[0], v[1] + 1, v[2] + 1],
    [v[0] + 1, v[1], v[2] + 1],
    [v[0], v[0], v[2]],
    [v[0], v[2], v[2]],
  ].map((w) => dimsText([...w].sort((p, q) => p - q)));
  return {
    ...choice(
      "전개도로 만든 상자",
      "이 전개도를 접으면 어떤 직육면체가 되나요? 세 모서리의 길이를 골라요. (모눈 한 칸은 1cm)",
      dimsText(v),
      wrong,
      rnd,
      `면의 크기를 세어 보면 ${v[0]}×${v[1]}, ${v[1]}×${v[2]}, ${v[0]}×${v[2]}인 직사각형이 2개씩이에요. 그래서 세 모서리는 ${dimsText(v)}예요.`,
      { kind: "net", faces, grid: true }
    ),
    fold: faces,
  };
}
function qBoxNetSame(rnd: Rnd): Quest {
  const faces = boxNet(rnd, smallDims(rnd));
  const info = analyzeNet(faces);
  const fi = Math.floor(rnd() * 6);
  const par = info.parallel[fi];
  return {
    tag: "모양과 크기가 같은 면",
    prompt: `직육면체의 전개도예요. 색칠한 면 ${josa(info.faceName[fi], "과", "와")} 모양과 크기가 같은 면을 눌러요. (모눈 한 칸은 1cm)`,
    fig: { kind: "net", faces, faceNames: true, grid: true, face: fi },
    ans: { type: "tap", what: "face", correct: [par] },
    explain: `접었을 때 마주 보는 면 ${josa(info.faceName[fi], "과", "와")} 면 ${josa(info.faceName[par], "은", "는")} 모양과 크기가 같아요. 직육면체에는 이런 면이 3쌍 있어요.`,
    fold: faces,
  };
}

// ---------- 6학년: 각기둥과 각뿔 ----------
type SolidKind = "prism" | "pyramid";
const NGON: Record<number, string> = { 3: "삼각", 4: "사각", 5: "오각", 6: "육각" };
export const solidName = (solid: SolidKind, n: number) => `${NGON[n]}${solid === "prism" ? "기둥" : "뿔"}`;
export const solidCounts = (solid: SolidKind, n: number): Record<string, number> =>
  solid === "prism" ? { 면: n + 2, 모서리: 3 * n, 꼭짓점: 2 * n } : { 면: n + 1, 모서리: 2 * n, 꼭짓점: n + 1 };
const famWord = (solid: SolidKind) => (solid === "prism" ? "각기둥" : "각뿔");
const randN = (rnd: Rnd) => 3 + Math.floor(rnd() * 4);
const COUNT_WHY = (solid: SolidKind, n: number) => {
  const c = solidCounts(solid, n);
  return solid === "prism"
    ? `${solidName(solid, n)}: 면 ${n}+2=${c.면}개, 모서리 ${n}×3=${c.모서리}개, 꼭짓점 ${n}×2=${c.꼭짓점}개예요. (밑면의 변이 ${n}개)`
    : `${solidName(solid, n)}: 면 ${n}+1=${c.면}개, 모서리 ${n}×2=${c.모서리}개, 꼭짓점 ${n}+1=${c.꼭짓점}개예요. (밑면의 변이 ${n}개)`;
};
const qSolidName = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const n = randN(rnd);
  const other: SolidKind = solid === "prism" ? "pyramid" : "prism";
  const wrong = [3, 4, 5, 6].filter((m) => m !== n).map((m) => solidName(solid, m));
  return choice(
    "이름",
    "이 입체도형의 이름은 무엇인가요?",
    solidName(solid, n),
    [...shuffle(wrong, rnd).slice(0, 2), solidName(other, n)],
    rnd,
    solid === "prism" ? `밑면이 ${NGON[n]}형인 각기둥이라 ${solidName(solid, n)}이에요. 각기둥의 이름은 밑면의 모양으로 정해요.` : `밑면이 ${NGON[n]}형인 각뿔이라 ${solidName(solid, n)}이에요. 각뿔의 이름은 밑면의 모양으로 정해요.`,
    { kind: "solid", solid, n }
  );
};
const qSolidCount = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const n = randN(rnd);
  const c = solidCounts(solid, n);
  const what = pick(Object.keys(c), rnd);
  const ans = c[what];
  return choice(
    "면·모서리·꼭짓점",
    `${solidName(solid, n)}의 ${josa(what, "은", "는")} 모두 몇 개인가요?`,
    `${ans}개`,
    [...Object.values(c), ans + 1, ans - 1, ans + 2].map((x) => `${x}개`),
    rnd,
    COUNT_WHY(solid, n),
    { kind: "solid", solid, n }
  );
};
const qBaseShape = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const n = randN(rnd);
  return choice(
    "밑면의 모양",
    `${solidName(solid, n)}의 밑면은 어떤 도형인가요?`,
    `${NGON[n]}형`,
    [3, 4, 5, 6].map((m) => `${NGON[m]}형`),
    rnd,
    `${solidName(solid, n)}의 이름 앞부분이 밑면의 모양이에요 → ${NGON[n]}형.`,
    { kind: "solid", solid, n }
  );
};
const qSideFaces = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const n = randN(rnd);
  const shape = rnd() < 0.5;
  if (shape)
    return choice(
      "옆면",
      `${famWord(solid)}의 옆면은 모두 어떤 도형인가요?`,
      solid === "prism" ? "직사각형" : "삼각형",
      ["직사각형", "삼각형", "원", "오각형"],
      rnd,
      solid === "prism" ? "각기둥의 옆면은 모두 직사각형이에요." : "각뿔의 옆면은 모두 삼각형이에요.",
      { kind: "solid", solid, n }
    );
  return choice(
    "옆면",
    `${solidName(solid, n)}의 옆면은 모두 몇 개인가요?`,
    `${n}개`,
    [n - 1, n + 1, n + 2, n * 2].map((x) => `${x}개`),
    rnd,
    `옆면의 수는 밑면의 변의 수와 같아요 → ${n}개.`,
    { kind: "solid", solid, n }
  );
};
const qWhichSolid = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const n = randN(rnd);
  const c = solidCounts(solid, n);
  const what = pick(Object.keys(c), rnd);
  return choice(
    "거꾸로 생각하기",
    `${josa(what, "이", "가")} ${c[what]}개인 ${josa(famWord(solid), "은", "는")} 무엇인가요?`,
    solidName(solid, n),
    [3, 4, 5, 6].map((m) => solidName(solid, m)),
    rnd,
    COUNT_WHY(solid, n)
  );
};
const SOLID_FACTS: Record<SolidKind, [string, boolean, string][]> = {
  prism: [
    ["각기둥의 두 밑면은 서로 평행하고 합동이에요.", true, "각기둥에서 서로 평행하고 합동인 두 면을 밑면이라고 해요."],
    ["각기둥의 옆면은 모두 삼각형이에요.", false, "각기둥의 옆면은 모두 직사각형이에요."],
    ["각기둥의 밑면은 2개예요.", true, "각기둥의 밑면은 위와 아래에 2개 있어요."],
    ["각기둥의 높이는 두 밑면 사이의 거리예요.", true, "두 밑면 사이의 거리를 높이라고 해요."],
    ["삼각기둥의 모서리는 6개예요.", false, "삼각기둥의 모서리는 3×3=9개예요."],
    ["각기둥의 옆면은 밑면과 수직으로 만나요.", true, "각기둥의 옆면은 두 밑면과 수직으로 만나요."],
  ],
  pyramid: [
    ["각뿔의 밑면은 1개예요.", true, "각뿔의 밑면은 1개이고, 나머지 면은 모두 옆면이에요."],
    ["각뿔의 옆면은 모두 삼각형이에요.", true, "각뿔의 옆면은 모두 삼각형이에요."],
    ["각뿔의 옆면은 모두 직사각형이에요.", false, "각뿔의 옆면은 모두 삼각형이에요."],
    ["각뿔에서 옆면이 모두 만나는 점을 각뿔의 꼭짓점이라고 해요.", true, "옆면이 모두 만나는 점이 각뿔의 꼭짓점이에요."],
    ["사각뿔의 꼭짓점은 4개예요.", false, "사각뿔의 꼭짓점은 4+1=5개예요."],
    ["각뿔의 꼭짓점에서 밑면에 수직으로 그은 선분의 길이가 높이예요.", true, "각뿔의 꼭짓점에서 밑면에 수직인 선분의 길이를 높이라고 해요."],
  ],
};
const qSolidFact = (solid: SolidKind) => (rnd: Rnd): Quest => {
  const [s, truth, why] = pick(SOLID_FACTS[solid], rnd);
  return ox("맞나요 틀리나요", s, truth, why);
};

// ---------- 6학년: 직육면체의 부피와 겉넓이 ----------
const ri = (rnd: Rnd, lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1));
const boxDims = (rnd: Rnd): Dims => ({ a: ri(rnd, 3, 9), b: ri(rnd, 2, 7), c: ri(rnd, 2, 6) });
const surf = (d: Dims) => 2 * (d.a * d.b + d.b * d.c + d.a * d.c);
const nums = (xs: number[], unit: string) => xs.filter((x) => x > 0).map((x) => `${x}${unit}`);
function qVolBox(rnd: Rnd): Quest {
  const d = boxDims(rnd);
  const V = d.a * d.b * d.c;
  return choice(
    "직육면체의 부피",
    `가로 ${d.a}cm, 세로 ${d.b}cm, 높이 ${d.c}cm인 직육면체의 부피는 몇 cm³인가요?`,
    `${V}cm³`,
    nums([surf(d), d.a * d.b + d.c, V + d.a * d.b, V - d.a * d.b, 4 * (d.a + d.b + d.c)], "cm³"),
    rnd,
    `(직육면체의 부피) = 가로 × 세로 × 높이 = ${d.a} × ${d.b} × ${d.c} = ${V}cm³`,
    { kind: "cuboid", dims: d, dimNames: true }
  );
}
function qVolCube(rnd: Rnd): Quest {
  const s = ri(rnd, 2, 9);
  return choice(
    "정육면체의 부피",
    `한 모서리의 길이가 ${s}cm인 정육면체의 부피는 몇 cm³인가요?`,
    `${s * s * s}cm³`,
    nums([s * s, 6 * s * s, 3 * s, 12 * s, s * s * s + s * s], "cm³"),
    rnd,
    `(정육면체의 부피) = 한 모서리 × 한 모서리 × 한 모서리 = ${s} × ${s} × ${s} = ${s * s * s}cm³`,
    { kind: "cuboid", dims: { a: s, b: s, c: s }, dimLabels: true }
  );
}
function qVolFind(rnd: Rnd): Quest {
  const d = boxDims(rnd);
  const V = d.a * d.b * d.c;
  return choice(
    "부피로 높이 구하기",
    `부피가 ${V}cm³이고 가로 ${d.a}cm, 세로 ${d.b}cm인 직육면체의 높이는 몇 cm인가요?`,
    `${d.c}cm`,
    nums([d.c + 1, d.c - 1, d.c + 2, d.c * 2, d.a], "cm"),
    rnd,
    `높이 = 부피 ÷ (가로 × 세로) = ${V} ÷ (${d.a} × ${d.b}) = ${V} ÷ ${d.a * d.b} = ${d.c}cm`
  );
}
function qVolCubes(rnd: Rnd): Quest {
  const d = { a: ri(rnd, 2, 5), b: ri(rnd, 2, 4), c: ri(rnd, 2, 4) };
  const V = d.a * d.b * d.c;
  return choice(
    "쌓기나무로 부피 재기",
    `부피가 1cm³인 쌓기나무를 가로 ${d.a}개, 세로 ${d.b}개씩 ${d.c}층으로 쌓았어요. 이 직육면체의 부피는 몇 cm³인가요?`,
    `${V}cm³`,
    nums([d.a * d.b, d.a + d.b + d.c, V + d.a, V - d.b, surf(d)], "cm³"),
    rnd,
    `한 층에 ${d.a} × ${d.b} = ${d.a * d.b}개, ${d.c}층이니까 ${d.a * d.b} × ${d.c} = ${V}개 → ${V}cm³`,
    { kind: "cuboid", dims: d, dimNames: true }
  );
}
function qVolUnit(rnd: Rnd): Quest {
  const k = ri(rnd, 1, 9);
  const toCm = rnd() < 0.5;
  return toCm
    ? choice("부피의 단위", `${k}m³는 몇 cm³인가요?`, `${k}000000cm³`, [`${k}00cm³`, `${k}000cm³`, `${k}0000cm³`, `${k}00000cm³`], rnd, `1m³ = 1000000cm³ (100 × 100 × 100) → ${k}m³ = ${k}000000cm³`)
    : choice("부피의 단위", `${k}000000cm³는 몇 m³인가요?`, `${k}m³`, [`${k}0m³`, `${k}00m³`, `${k}000m³`], rnd, `1000000cm³ = 1m³ → ${k}000000cm³ = ${k}m³`);
}
function qSurfBox(rnd: Rnd): Quest {
  const d = boxDims(rnd);
  const S = surf(d);
  return choice(
    "직육면체의 겉넓이",
    `가로 ${d.a}cm, 세로 ${d.b}cm, 높이 ${d.c}cm인 직육면체의 겉넓이는 몇 cm²인가요?`,
    `${S}cm²`,
    nums([S / 2, d.a * d.b * d.c, S + 2 * d.a * d.b, S - 2 * d.b * d.c, 4 * (d.a + d.b + d.c)], "cm²"),
    rnd,
    `서로 다른 세 면의 넓이의 합 × 2 = (${d.a * d.b} + ${d.b * d.c} + ${d.a * d.c}) × 2 = ${S}cm²`,
    { kind: "cuboid", dims: d, dimNames: true }
  );
}
function qSurfCube(rnd: Rnd): Quest {
  const s = ri(rnd, 2, 9);
  return choice(
    "정육면체의 겉넓이",
    `한 모서리의 길이가 ${s}cm인 정육면체의 겉넓이는 몇 cm²인가요?`,
    `${6 * s * s}cm²`,
    nums([s * s, 4 * s * s, s * s * s, 12 * s, 6 * s], "cm²"),
    rnd,
    `(정육면체의 겉넓이) = 한 면의 넓이 × 6 = ${s} × ${s} × 6 = ${6 * s * s}cm²`,
    { kind: "cuboid", dims: { a: s, b: s, c: s }, dimLabels: true }
  );
}
function qSurfNet(rnd: Rnd): Quest {
  const d = smallDims(rnd);
  const S = surf(d);
  const faces = boxNet(rnd, d);
  return {
    ...choice(
      "전개도로 겉넓이 구하기",
      "이 전개도를 접어 만든 직육면체의 겉넓이는 몇 cm²인가요? (모눈 한 칸은 1cm²)",
      `${S}cm²`,
      nums([S / 2, d.a * d.b * d.c, S + 2, S - 2, S + 4, S + 6], "cm²"),
      rnd,
      `겉넓이는 전개도의 넓이와 같아요. 면 6개의 넓이를 모두 더하면 (${d.a * d.b} + ${d.b * d.c} + ${d.a * d.c}) × 2 = ${S}cm²`,
      { kind: "net", faces, grid: true }
    ),
    fold: faces,
  };
}
function qSurfThree(rnd: Rnd): Quest {
  const d = boxDims(rnd);
  const [x, y, z] = [d.a * d.b, d.b * d.c, d.a * d.c];
  const S = 2 * (x + y + z);
  return choice(
    "세 면으로 겉넓이 구하기",
    `직육면체에서 한 꼭짓점에서 만나는 세 면의 넓이가 ${x}cm², ${y}cm², ${z}cm²예요. 겉넓이는 몇 cm²인가요?`,
    `${S}cm²`,
    nums([x + y + z, 3 * (x + y + z), S + x, S - y, 4 * (x + y + z)], "cm²"),
    rnd,
    `마주 보는 면끼리 넓이가 같으니까 (${x} + ${y} + ${z}) × 2 = ${S}cm²`
  );
}

// ---------- 스테이지 ----------
const R = (rnd?: Rnd) => rnd ?? Math.random;
export const STAGES: Stage[] = [
  {
    id: "c1",
    course: "g5",
    icon: "🧱",
    title: "면·모서리·꼭짓점",
    sub: "직육면체의 생김새",
    count: 5,
    make: (rnd) => build([(r) => conv(qCount(r)), oneOf(qFaceShape, qVertexMeet), (r) => conv(qEdgeLen(r)), oneOf(qSameEdges, (r) => conv(qCount(r))), (r) => conv(qEdgeSum(r))], R(rnd)),
  },
  {
    id: "c2",
    course: "g5",
    icon: "🔁",
    title: "평행과 수직",
    sub: "마주 보는 면 · 만나는 면",
    count: 5,
    make: (rnd) => build([(r) => conv(qParallel(r)), qPerpCount, (r) => conv(qNotPerp(r)), oneOf(qParPairs, qFaceAngle), qStatement([3, 4, 5])], R(rnd)),
  },
  {
    id: "c3",
    course: "g5",
    icon: "👀",
    title: "겨냥도",
    sub: "실선과 점선",
    count: 5,
    make: (rnd) => build([qHiddenSketch, qSketchPick, qHiddenSketch, qDashCount, qSketchPick], R(rnd)),
  },
  {
    id: "c4",
    course: "g5",
    icon: "🎲",
    title: "정육면체의 전개도",
    sub: "접으면 정육면체가 될까?",
    count: 5,
    make: (rnd) => {
      const r = R(rnd);
      const [x, y, z] = shuffle([true, false, r() < 0.5], r);
      return build([qCubeNetOX(x), qCubeNetOX(y), qCubeNetPick, qCubeNetOX(z), qCubeNetPick], r);
    },
  },
  {
    id: "c5",
    course: "g5",
    icon: "🪞",
    title: "마주 보는 면 찾기",
    sub: "전개도에서 평행한 면·수직인 면",
    count: 5,
    make: (rnd) => build([qNetFaceTap(true), qNetFaceTap(true), qNetFaceTap(false), qNetFaceTap(true, true), qNetFaceTap(false)], R(rnd)),
  },
  {
    id: "c6",
    course: "g5",
    icon: "📍",
    title: "만나는 점 찾기",
    sub: "접으면 어느 점과 만날까?",
    count: 5,
    make: (rnd) => build([qNetPtTap(true, 1), qNetPtTap(true, 2), qNetPtTap(true), qNetPtTap(false, 1), qNetPtTap(false)], R(rnd)),
  },
  {
    id: "c7",
    course: "g5",
    icon: "✂️",
    title: "겹치는 선분 찾기",
    sub: "접으면 어느 선분과 겹칠까?",
    count: 5,
    make: (rnd) => build([qNetCutTap(true), qNetCutTap(true), qNetCutTap(true), qNetCutTap(false), qNetCutTap(false)], R(rnd)),
  },
  {
    id: "c8",
    course: "g5",
    icon: "📦",
    title: "직육면체의 전개도",
    sub: "모눈을 세어 확인해요",
    count: 5,
    make: (rnd) => {
      const r = R(rnd);
      const [x, y] = shuffle<BoxKind | undefined>(["valid", undefined], r);
      return build([qBoxNetOX(x), qBoxNetSame, qBoxNetOX(y), qBoxNetDims, qBoxNetPick], r);
    },
  },
  {
    id: "c9",
    course: "g5",
    icon: "🏆",
    title: "종합 도전",
    sub: "단원 마무리 10문제",
    count: 10,
    make: (rnd) => {
      const r = R(rnd);
      return build(
        [
          oneOf((q) => conv(qCount(q)), qSameEdges, (q) => conv(qEdgeSum(q))),
          oneOf((q) => conv(qParallel(q)), qPerpCount, (q) => conv(qNotPerp(q))),
          qHiddenSketch,
          qSketchPick,
          qCubeNetOX(r() < 0.5),
          qCubeNetPick,
          qNetFaceTap(r() < 0.5),
          qNetPtTap(r() < 0.6),
          qNetCutTap(r() < 0.6),
          oneOf(qBoxNetOX(), qBoxNetOX("valid"), qBoxNetPick, qBoxNetDims),
        ],
        r
      );
    },
  },
  {
    id: "p1",
    course: "g6",
    icon: "🏛️",
    title: "각기둥",
    sub: "이름 · 밑면과 옆면 · 구성 요소",
    count: 5,
    make: (rnd) => build([qSolidName("prism"), qBaseShape("prism"), qSolidCount("prism"), oneOf(qSideFaces("prism"), qSolidFact("prism")), qWhichSolid("prism")], R(rnd)),
  },
  {
    id: "p2",
    course: "g6",
    icon: "⛺",
    title: "각뿔",
    sub: "이름 · 밑면과 옆면 · 구성 요소",
    count: 5,
    make: (rnd) => build([qSolidName("pyramid"), qBaseShape("pyramid"), qSolidCount("pyramid"), oneOf(qSideFaces("pyramid"), qSolidFact("pyramid")), qWhichSolid("pyramid")], R(rnd)),
  },
  {
    id: "p3",
    course: "g6",
    icon: "🧊",
    title: "직육면체의 부피",
    sub: "가로 × 세로 × 높이",
    count: 5,
    make: (rnd) => build([qVolCubes, qVolBox, qVolCube, qVolFind, qVolUnit], R(rnd)),
  },
  {
    id: "p4",
    course: "g6",
    icon: "🎁",
    title: "직육면체의 겉넓이",
    sub: "여섯 면의 넓이의 합",
    count: 5,
    make: (rnd) => build([qSurfBox, qSurfCube, qSurfNet, qSurfThree, qSurfBox], R(rnd)),
  },
  {
    id: "p5",
    course: "g6",
    icon: "🏆",
    title: "종합 도전",
    sub: "각기둥·각뿔·부피·겉넓이 10문제",
    count: 10,
    make: (rnd) =>
      build(
        [
          qSolidName("prism"),
          qSolidCount("prism"),
          qSolidName("pyramid"),
          qSolidCount("pyramid"),
          oneOf(qWhichSolid("prism"), qWhichSolid("pyramid")),
          oneOf(qSolidFact("prism"), qSolidFact("pyramid")),
          qVolBox,
          oneOf(qVolFind, qVolCube),
          qSurfBox,
          oneOf(qSurfNet, qSurfThree, qSurfCube),
        ],
        R(rnd)
      ),
  },
];
export const COURSES: { id: Stage["course"]; title: string; sub: string }[] = [
  { id: "g5", title: "직육면체", sub: "5학년 2학기" },
  { id: "g6", title: "각기둥과 각뿔 · 부피와 겉넓이", sub: "6학년 1학기" },
];

// ---------- 채점 ----------
// 별: 다 맞으면 3개, 80% 이상 2개, 60% 이상 1개
export function starsOf(score: number, total: number): number {
  if (total <= 0) return 0;
  const r = score / total;
  return r >= 1 ? 3 : r >= 0.8 ? 2 : r >= 0.6 ? 1 : 0;
}
// 그림을 눌러 고른 답이 맞는지 (순서와 상관없이 꼭 같은 것들)
export function tapRight(correct: number[], picked: number[]): boolean {
  return correct.length === picked.length && correct.every((c) => picked.includes(c));
}
