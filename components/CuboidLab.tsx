"use client";

// 📦 직육면체 학습실 — 5학년 2학기 「직육면체」 단원을 차시 순서대로
//  ① 직육면체와 정육면체 ② 평행한 면·수직인 면 ③ 겨냥도 ④ 전개도 ⑤ 전개도 그리기 ⑥ 확인 문제
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Dims,
  CFACES,
  CEDGES,
  VNAMES,
  VERT_FACES,
  VERT_EDGES,
  AXIS_WORD,
  STD_VIEW,
  axisLen,
  isCubeDims,
  faceSides,
  parallelFace,
  perpFaces,
  sameLengthEdges,
  visibility,
  visibleCounts,
  CUBE_NETS,
  NOT_NETS,
  layoutCells,
  analyzeNet,
  rectsToNet,
  canonicalRects,
  makeCuboidQuiz,
  Question,
  Rect,
  Cell,
  FOLDED_LABEL,
  josa,
} from "@/lib/cuboid";
import {
  CuboidView,
  CPick,
  EdgeStyle,
  elementCenter,
  NetView2D,
  NPick,
  FoldView3D,
  FOLD_VIEW,
  GridEditor,
  CellsThumb,
  RectsThumb,
} from "@/components/cuboid/views";

type Tab = "parts" | "props" | "sketch" | "net" | "draw" | "quiz";
const TABS: { id: Tab; no: string; label: string }[] = [
  { id: "parts", no: "①", label: "직육면체와 정육면체" },
  { id: "props", no: "②", label: "평행한 면·수직인 면" },
  { id: "sketch", no: "③", label: "겨냥도" },
  { id: "net", no: "④", label: "전개도" },
  { id: "draw", no: "⑤", label: "전개도 그리기" },
  { id: "quiz", no: "⑥", label: "확인 문제" },
];
// 색: 고른 것·평행 = 파랑, 수직 = 초록, 같은 길이 모서리 = 빨강
const C_SEL = "#2563eb";
const C_PAR = "#60a5fa";
const C_PERP = "#34d399";
const C_EDGE = "#e11d48";
const AXIS_COLOR = ["#e11d48", "#2563eb", "#059669"]; // 가로·높이·세로
const PAIR_COLOR = ["#f472b6", "#60a5fa", "#34d399"]; // 축별 평행한 면 쌍 (왼오·위아래·앞뒤)
const GROUP_COLORS = ["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d"];
const N_FACE_SEL = "#60a5fa";
const N_FACE_PAR = "#93c5fd";
const N_FACE_PERP = "#86efac";

function useWide() {
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const on = () => setWide(window.innerWidth >= 900 && window.innerWidth > window.innerHeight * 1.05);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, []);
  return wide;
}
// t를 0↔1로 부드럽게 움직이는 접기 애니메이션
function useFold(dur = 1.8) {
  const [t, setT] = useState(0);
  const [dir, setDir] = useState<0 | 1 | -1>(0);
  useEffect(() => {
    if (!dir) return;
    let raf = 0;
    let last = performance.now();
    const step = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      let stop = false;
      setT((x) => {
        const n = Math.max(0, Math.min(1, x + (dir * dt) / dur));
        if ((dir > 0 && n >= 1) || (dir < 0 && n <= 0)) stop = true;
        return n;
      });
      if (stop) setDir(0);
      else raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [dir, dur]);
  return { t, setT: (x: number) => (setDir(0), setT(x)), play: (d: 1 | -1) => setDir(d), playing: dir !== 0 };
}
const pickKey = (p: CPick) => `${p.kind}${p.i}`;

// ---------- 작은 UI 조각 ----------
function Chip({ on, onClick, children, tone = "indigo" }: { on: boolean; onClick: () => void; children: React.ReactNode; tone?: "indigo" | "rose" | "emerald" | "amber" }) {
  const onCls = { indigo: "bg-indigo-600 text-white", rose: "bg-rose-600 text-white", emerald: "bg-emerald-600 text-white", amber: "bg-amber-500 text-white" }[tone];
  return (
    <button onClick={onClick} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${on ? onCls : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
      {children}
    </button>
  );
}
function Toggle({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button onClick={() => set(!on)} className={`rounded-lg border px-2 py-1 text-xs font-bold ${on ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-400"}`}>
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}
function Goal({ children }: { children: React.ReactNode }) {
  return <div className="mb-2.5 rounded-xl bg-indigo-50 px-3 py-2 text-[13px] font-bold leading-snug text-indigo-900">🎯 {children}</div>;
}
function Card({ title, children, tone = "slate" }: { title?: string; children: React.ReactNode; tone?: "slate" | "amber" | "emerald" | "sky" | "rose" }) {
  const cls = { slate: "border-slate-200 bg-white", amber: "border-amber-200 bg-amber-50", emerald: "border-emerald-200 bg-emerald-50", sky: "border-sky-200 bg-sky-50", rose: "border-rose-200 bg-rose-50" }[tone];
  return (
    <div className={`mb-2.5 rounded-xl border px-3 py-2 text-[13px] leading-relaxed text-slate-700 ${cls}`}>
      {title && <div className="mb-1 text-[13px] font-extrabold text-slate-800">{title}</div>}
      {children}
    </div>
  );
}
function DimSliders({ dims, set }: { dims: Dims; set: (d: Dims) => void }) {
  const row = (label: string, key: keyof Dims, color: string) => (
    <div className="mb-1 flex items-center gap-2" key={key}>
      <span className="w-9 text-xs font-bold" style={{ color }}>
        {label}
      </span>
      <input type="range" min={1} max={6} value={dims[key]} onChange={(e) => set({ ...dims, [key]: Number(e.target.value) })} className="flex-1 accent-indigo-600" aria-label={label} />
      <span className="w-10 text-right text-sm font-extrabold text-slate-800">{dims[key]}cm</span>
    </div>
  );
  return (
    <div>
      {row("가로", "a", AXIS_COLOR[0])}
      {row("세로", "b", AXIS_COLOR[2])}
      {row("높이", "c", AXIS_COLOR[1])}
    </div>
  );
}

export default function CuboidLab({ onExit }: { onExit: () => void }) {
  const wide = useWide();
  const [tab, setTab] = useState<Tab>("parts");
  const [dims, setDims] = useState<Dims>({ a: 4, b: 3, c: 2 });
  const [view, setView] = useState(STD_VIEW);
  const onView = (yaw: number, pitch: number) => setView({ yaw, pitch });
  const vis = useMemo(() => visibility(view.yaw, view.pitch), [view]);

  // ① 직육면체와 정육면체
  const [partsMode, setPartsMode] = useState<"look" | "count" | "compare">("look");
  const [lookPick, setLookPick] = useState<CPick | null>(null);
  const [names, setNames] = useState(true);
  const [dimLabels, setDimLabels] = useState(true);
  const [showHidden, setShowHidden] = useState(false);
  const [countKind, setCountKind] = useState<CPick["kind"]>("edge");
  const [counted, setCounted] = useState<CPick[]>([]);
  const [ox, setOx] = useState<Record<string, boolean>>({});
  // ② 평행·수직
  const [propSel, setPropSel] = useState<CPick | null>(null);
  const [allPairs, setAllPairs] = useState(false);
  const [extend, setExtend] = useState(false);
  const [game, setGame] = useState<{ round: number; ask: "par" | "perp"; target: number; score: number; fb: string | null; ok: boolean | null } | null>(null);
  // ③ 겨냥도
  const [sketchMode, setSketchMode] = useState<"see" | "make">("see");
  const [mk, setMk] = useState<{ dims: Dims; yaw: number; pitch: number; given: boolean[]; marks: number[]; checked: boolean } | null>(null);

  const switchTab = (t: Tab) => {
    setTab(t);
    setLookPick(null);
    setPropSel(null);
    setGame(null);
  };

  // ---------- ① 그림 설정 ----------
  const partsView = (() => {
    const faceFill: (string | null)[] = CFACES.map(() => null);
    const edgeStyle: EdgeStyle[] = CEDGES.map(() => null);
    const vertColor: (string | null)[] = VNAMES.map(() => null);
    let badges: { at: ReturnType<typeof elementCenter>; text: string; color: string }[] = [];
    const kindColor = { face: C_SEL, edge: "#db2777", vert: "#d97706" };
    if (partsMode === "look" && lookPick) {
      if (lookPick.kind === "face") faceFill[lookPick.i] = "#93c5fd";
      if (lookPick.kind === "edge") edgeStyle[lookPick.i] = { color: C_EDGE, width: 6 };
      if (lookPick.kind === "vert") vertColor[lookPick.i] = C_EDGE;
    }
    if (partsMode === "count") {
      counted.forEach((p) => {
        if (p.kind === "face") faceFill[p.i] = "#93c5fd";
        if (p.kind === "edge") edgeStyle[p.i] = { color: kindColor.edge, width: 5 };
        if (p.kind === "vert") vertColor[p.i] = kindColor.vert;
      });
      badges = counted.map((p, k) => ({ at: elementCenter(dims, p), text: String(k + 1), color: kindColor[p.kind] }));
    }
    if (partsMode === "compare") CEDGES.forEach((e, i) => (edgeStyle[i] = { color: AXIS_COLOR[e.axis], width: 4, dash: vis.edge[i] ? [] : [7, 6] }));
    return { faceFill, edgeStyle, vertColor, badges };
  })();
  const countTotal = { face: 6, edge: 12, vert: 8 }[countKind];
  const countWord = { face: "면", edge: "모서리", vert: "꼭짓점" }[countKind];
  const visibleOfKind = (countKind === "face" ? vis.face : countKind === "edge" ? vis.edge : vis.vert).map((b, i) => (b ? i : -1)).filter((i) => i >= 0);
  const visibleLeft = visibleOfKind.filter((i) => !counted.some((p) => p.kind === countKind && p.i === i)).length;

  // ---------- ② 그림 설정 ----------
  const propsView = (() => {
    const faceFill: (string | null)[] = CFACES.map(() => null);
    const edgeStyle: EdgeStyle[] = CEDGES.map(() => null);
    const vertColor: (string | null)[] = VNAMES.map(() => null);
    let rightAngles: [number, number][] = [];
    let ext: number[] = [];
    if (allPairs) CFACES.forEach((f, i) => (faceFill[i] = PAIR_COLOR[f.axis]));
    const sel = game ? ({ kind: "face", i: game.target } as CPick) : propSel;
    if (sel?.kind === "face") {
      const par = parallelFace(sel.i);
      faceFill[sel.i] = C_SEL;
      if (!game || game.fb) {
        faceFill[par] = C_PAR;
        if (!game || game.ask === "perp") perpFaces(sel.i).forEach((g) => (faceFill[g] = C_PERP));
      }
      if (extend && !game) ext = [sel.i, par];
    }
    if (sel?.kind === "edge") {
      edgeStyle[sel.i] = { color: C_EDGE, width: 7 };
      sameLengthEdges(sel.i).forEach((k) => (edgeStyle[k] = { color: "#fb7185", width: 5, dash: vis.edge[k] ? [] : [7, 6] }));
    }
    if (sel?.kind === "vert") {
      vertColor[sel.i] = C_EDGE;
      VERT_FACES[sel.i].forEach((fi, k) => (faceFill[fi] = [C_PAR, C_PERP, "#f9a8d4"][k]));
      VERT_EDGES[sel.i].forEach((ei) => (edgeStyle[ei] = { color: C_EDGE, width: 5, dash: vis.edge[ei] ? [] : [7, 6] }));
    }
    // 뒤쪽(보이지 않는) 면에 색이 있으면 이름표로 알려 줘요
    const faceTags = CFACES.map((_, fi) => fi)
      .filter((fi) => faceFill[fi] && !vis.face[fi])
      .map((fi) => ({
        fi,
        color: faceFill[fi]!,
        text:
          sel?.kind === "face" && fi === sel.i
            ? "이 면 · 뒤쪽"
            : sel?.kind === "face" && fi === parallelFace(sel.i)
            ? "평행 · 뒤쪽"
            : sel?.kind === "face"
            ? "수직 · 뒤쪽"
            : `${CFACES[fi].label} · 뒤쪽`,
      }));
    void rightAngles;
    return { faceFill, edgeStyle, vertColor, rightAngles, ext, faceTags, translucent: !!sel || allPairs };
  })();
  function newGameRound(round: number, score: number) {
    if (round >= 6) {
      setGame({ round, ask: "par", target: 0, score, fb: `🏁 끝! 6문제 중 ${score}문제를 맞혔어요.`, ok: null });
      return;
    }
    setGame({ round, ask: round % 2 === 0 ? "par" : "perp", target: Math.floor(Math.random() * 6), score, fb: null, ok: null });
  }
  function gamePick(p: CPick | null) {
    if (!game || game.fb || !p || p.kind !== "face") return;
    const par = parallelFace(game.target);
    const ok = game.ask === "par" ? p.i === par : perpFaces(game.target).includes(p.i);
    if (p.i === game.target) return;
    setGame({
      ...game,
      score: game.score + (ok ? 1 : 0),
      ok,
      fb: ok
        ? game.ask === "par"
          ? `🎉 맞아요! 면 ${CFACES[p.i].name}은 면 ${CFACES[game.target].name}과 마주 보는 평행한 면이에요.`
          : `🎉 맞아요! 면 ${CFACES[p.i].name}은 면 ${CFACES[game.target].name}과 수직이에요. (수직인 면은 모두 4개 — 초록)`
        : game.ask === "par"
        ? `아쉬워요. 면 ${CFACES[p.i].name}은 수직인 면이에요. 평행한 면은 마주 보는 면 ${CFACES[par].name}(하늘색)이에요.`
        : `아쉬워요. 면 ${CFACES[p.i].name}은 마주 보는 평행한 면이에요. 수직인 면은 초록색 4개예요.`,
    });
  }

  // ---------- ③ 겨냥도 만들기 ----------
  function newSketchProblem() {
    const pool: Dims[] = [
      { a: 4, b: 3, c: 2 },
      { a: 3, b: 2, c: 4 },
      { a: 5, b: 2, c: 3 },
      { a: 3, b: 3, c: 3 },
      { a: 4, b: 2, c: 2 },
    ];
    const views = [STD_VIEW, { yaw: 0.6, pitch: 0.48 }, { yaw: -0.85, pitch: 0.4 }, { yaw: 0.8, pitch: 0.42 }];
    const d = pool[Math.floor(Math.random() * pool.length)];
    const vw = views[Math.floor(Math.random() * views.length)];
    const order = CEDGES.map((_, i) => i).sort(() => Math.random() - 0.5);
    const given = CEDGES.map((_, i) => order.indexOf(i) < 4);
    setMk({ dims: d, yaw: vw.yaw, pitch: vw.pitch, given, marks: CEDGES.map(() => 0), checked: false });
  }
  const mkVis = mk ? visibility(mk.yaw, mk.pitch) : null;
  const mkEdgeStyle: EdgeStyle[] = mk && mkVis
    ? CEDGES.map((_, i) => {
        const want = mkVis.edge[i] ? 1 : 2;
        const mark = mk.given[i] ? want : mk.marks[i];
        const styleOf = (m: number, col?: string): EdgeStyle =>
          m === 1 ? { color: col ?? "#0f172a", width: 3, dash: [] } : m === 2 ? { color: col ?? "#475569", width: 2.4, dash: [7, 6] } : null;
        if (mk.checked && !mk.given[i]) {
          const ok = mark === want;
          return ok ? styleOf(mark, "#059669") : mark ? styleOf(mark, "#dc2626") : { color: "#f87171", width: 2, dash: [2, 4] };
        }
        return styleOf(mark);
      })
    : [];
  const mkResult = mk && mkVis ? CEDGES.filter((_, i) => !mk.given[i] && mk.marks[i] === (mkVis.edge[i] ? 1 : 2)).length : 0;
  const mkTotal = mk ? mk.given.filter((g) => !g).length : 0;

  // ---------- 화면 ----------
  const stage = (() => {
    if (tab === "parts")
      return (
        <CuboidView
          dims={dims}
          yaw={view.yaw}
          pitch={view.pitch}
          onView={onView}
          look="solid"
          names={names}
          dimLabels={dimLabels}
          showHidden={showHidden || partsMode === "count"}
          dots={partsMode !== "compare"}
          faceFill={partsView.faceFill}
          edgeStyle={partsView.edgeStyle}
          vertColor={partsView.vertColor}
          badges={partsView.badges}
          translucent={partsMode === "count" && countKind === "face"}
          pickKinds={partsMode === "count" ? [countKind] : partsMode === "look" ? ["vert", "edge", "face"] : []}
          onPick={(p) => {
            if (partsMode === "look") setLookPick(p);
            if (partsMode === "count" && p)
              setCounted((cs) => (cs.some((c) => pickKey(c) === pickKey(p)) ? cs.filter((c) => pickKey(c) !== pickKey(p)) : [...cs, p]));
          }}
        />
      );
    if (tab === "props")
      return (
        <CuboidView
          dims={dims}
          yaw={view.yaw}
          pitch={view.pitch}
          onView={onView}
          look="solid"
          names
          showHidden
          dots
          faceFill={propsView.faceFill}
          edgeStyle={propsView.edgeStyle}
          vertColor={propsView.vertColor}
          extend={propsView.ext}
          faceTags={propsView.faceTags}
          translucent={propsView.translucent}
          pickKinds={game ? ["face"] : ["vert", "edge", "face"]}
          onPick={(p) => (game ? gamePick(p) : (setPropSel(p), setAllPairs(false)))}
          zoom={extend ? 0.72 : 1}
        />
      );
    if (tab === "sketch") {
      if (sketchMode === "make" && mk)
        return (
          <CuboidView
            dims={mk.dims}
            yaw={mk.yaw}
            pitch={mk.pitch}
            look="wire"
            names
            edgeStyle={mkEdgeStyle}
            pickKinds={mk.checked ? [] : ["edge"]}
            onPick={(p) => {
              if (!p || mk.given[p.i] || mk.checked) return;
              setMk({ ...mk, marks: mk.marks.map((m, i) => (i === p.i ? (m + 1) % 3 : m)) });
            }}
          />
        );
      return <CuboidView dims={dims} yaw={view.yaw} pitch={view.pitch} onView={onView} look="sketch" names={names} dimLabels={dimLabels} dots />;
    }
    if (tab === "net") return <NetStage wide={wide} />;
    if (tab === "draw") return <DrawStage wide={wide} />;
    return <QuizStage />;
  })();

  // 전개도·그리기·문제 탭은 자기 패널을 함께 그려요 (NetStage 등)
  const selfPanel = tab === "net" || tab === "draw" || tab === "quiz";

  const panel = (() => {
    if (tab === "parts") {
      const isCube = isCubeDims(dims);
      return (
        <>
          <Goal>직육면체와 정육면체를 알아보고, 면·모서리·꼭짓점을 찾아봐요.</Goal>
          <div className="mb-2.5 flex flex-wrap gap-1">
            <Chip on={partsMode === "look"} onClick={() => setPartsMode("look")}>
              👀 알아보기
            </Chip>
            <Chip on={partsMode === "count"} onClick={() => (setPartsMode("count"), setCounted([]))}>
              🔢 세어 보기
            </Chip>
            <Chip on={partsMode === "compare"} onClick={() => setPartsMode("compare")}>
              ⚖️ 직육면체 vs 정육면체
            </Chip>
          </div>
          {partsMode === "look" && (
            <>
              <Card title="📦 직육면체">직사각형 6개로 둘러싸인 도형을 직육면체라고 해요.</Card>
              <div className="mb-2.5 grid grid-cols-3 gap-1.5 text-center text-[12px]">
                <div className="rounded-xl bg-sky-50 px-1.5 py-2">
                  <div className="text-sm font-extrabold text-sky-800">면</div>
                  <div className="leading-snug text-slate-600">선분으로 둘러싸인 부분</div>
                </div>
                <div className="rounded-xl bg-rose-50 px-1.5 py-2">
                  <div className="text-sm font-extrabold text-rose-800">모서리</div>
                  <div className="leading-snug text-slate-600">면과 면이 만나는 선분</div>
                </div>
                <div className="rounded-xl bg-amber-50 px-1.5 py-2">
                  <div className="text-sm font-extrabold text-amber-800">꼭짓점</div>
                  <div className="leading-snug text-slate-600">모서리와 모서리가 만나는 점</div>
                </div>
              </div>
              <Card tone={lookPick ? "sky" : "slate"} title={lookPick ? undefined : "👆 모형을 눌러 보세요"}>
                {!lookPick && "면·모서리·꼭짓점을 누르면 이름과 설명이 나와요. 손가락으로 끌면 모형이 돌아가요."}
                {lookPick?.kind === "face" &&
                  (() => {
                    const [p, q] = faceSides(dims, lookPick.i);
                    return (
                      <>
                        <b>면 {CFACES[lookPick.i].name}</b> — {p}cm × {q}cm {p === q ? "정사각형" : "직사각형"}이에요. 선분으로 둘러싸인 부분을 <b>면</b>이라고 해요.
                      </>
                    );
                  })()}
                {lookPick?.kind === "edge" &&
                  (() => {
                    const e = CEDGES[lookPick.i];
                    return (
                      <>
                        <b>모서리 {e.name}</b> — 길이 {axisLen(dims, e.axis)}cm. 면 {CFACES[e.faces[0]].name}과 면 {CFACES[e.faces[1]].name}이 만나는 선분이에요.
                      </>
                    );
                  })()}
                {lookPick?.kind === "vert" && (
                  <>
                    <b>꼭짓점 {VNAMES[lookPick.i]}</b> — 모서리 {VERT_EDGES[lookPick.i].map((k) => CEDGES[k].name).join(", ")}이 만나는 점이에요.
                  </>
                )}
              </Card>
              <div className="mb-2 flex flex-wrap gap-1">
                <Toggle on={names} set={setNames}>
                  꼭짓점 이름
                </Toggle>
                <Toggle on={dimLabels} set={setDimLabels}>
                  길이
                </Toggle>
                <Toggle on={showHidden} set={setShowHidden}>
                  보이지 않는 모서리
                </Toggle>
              </div>
            </>
          )}
          {partsMode === "count" && (
            <>
              <div className="mb-2 flex gap-1">
                {(["face", "edge", "vert"] as const).map((k) => (
                  <Chip key={k} on={countKind === k} onClick={() => (setCountKind(k), setCounted([]))} tone="amber">
                    {{ face: "면", edge: "모서리", vert: "꼭짓점" }[k]}
                  </Chip>
                ))}
              </div>
              <Card tone={counted.length === countTotal ? "emerald" : "slate"}>
                <div className="text-[13px]">모형에서 {josa(countWord, "을", "를")} 하나씩 눌러 세어요. 한 번 더 누르면 취소돼요.</div>
                <div className="mt-1 text-2xl font-extrabold text-slate-800">
                  센 {countWord} <span className="text-amber-600">{counted.length}</span>개
                </div>
                {counted.length === countTotal ? (
                  <div className="mt-1 font-bold text-emerald-800">
                    🎉 다 셌어요! 직육면체의 {josa(countWord, "은", "는")} 모두 {countTotal}개예요.
                  </div>
                ) : visibleLeft === 0 && counted.length > 0 ? (
                  <div className="mt-1 font-bold text-amber-700">👀 보이지 않는 곳에도 {josa(countWord, "이", "가")} 있어요! 모형을 손가락으로 끌어 돌려 보세요.</div>
                ) : null}
              </Card>
              <button onClick={() => setCounted([])} className="mb-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600">
                ↺ 다시 세기
              </button>
              <Card tone="amber">
                💡 직육면체: 면 <b>6</b>개 · 모서리 <b>12</b>개 · 꼭짓점 <b>8</b>개 — 정육면체도 똑같아요.
              </Card>
            </>
          )}
          {partsMode === "compare" && (
            <>
              <Card tone={isCube ? "emerald" : "sky"} title={isCube ? "지금 모양: 정육면체 🎲" : "지금 모양: 직육면체 📦"}>
                <DimSliders dims={dims} set={setDims} />
                <div className="mt-1 flex gap-1">
                  <button onClick={() => setDims({ a: 3, b: 3, c: 3 })} className="flex-1 rounded-lg bg-emerald-600 px-2 py-1.5 text-xs font-bold text-white">
                    🎲 정육면체로
                  </button>
                  <button onClick={() => setDims({ a: 4, b: 3, c: 2 })} className="flex-1 rounded-lg bg-sky-600 px-2 py-1.5 text-xs font-bold text-white">
                    📦 직육면체로
                  </button>
                </div>
              </Card>
              <div className="mb-2 overflow-hidden rounded-xl border border-slate-200 text-[12px]">
                <table className="w-full text-center">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="py-1.5"></th>
                      <th className="py-1.5">직육면체</th>
                      <th className="py-1.5">정육면체</th>
                    </tr>
                  </thead>
                  <tbody className="font-semibold text-slate-700">
                    {[
                      ["면의 모양", "직사각형", "정사각형"],
                      ["면의 수", "6", "6"],
                      ["모서리의 수", "12", "12"],
                      ["꼭짓점의 수", "8", "8"],
                      ["모서리의 길이", "4개씩 같아요", "모두 같아요"],
                    ].map(([k, x, y]) => (
                      <tr key={k} className="border-t border-slate-100">
                        <td className="py-1 text-slate-500">{k}</td>
                        <td className={`py-1 ${!isCube ? "bg-sky-50" : ""}`}>{x}</td>
                        <td className={`py-1 ${isCube ? "bg-emerald-50" : ""}`}>{y}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Card>
                같은 색 모서리는 길이가 같아요: <b style={{ color: AXIS_COLOR[0] }}>가로 {dims.a}cm</b> · <b style={{ color: AXIS_COLOR[2] }}>세로 {dims.b}cm</b> ·{" "}
                <b style={{ color: AXIS_COLOR[1] }}>높이 {dims.c}cm</b> — 4개씩!
              </Card>
              {[
                { k: "q1", q: "정육면체는 직육면체라고 할 수 있을까요?", a: true, why: "정사각형도 직사각형이에요. 그래서 정육면체는 직육면체라고 할 수 있어요." },
                { k: "q2", q: "직육면체는 정육면체라고 할 수 있을까요?", a: false, why: "직육면체의 면은 정사각형이 아닐 수 있어요. 그래서 직육면체를 정육면체라고 할 수는 없어요." },
              ].map(({ k, q, a, why }) => (
                <Card key={k} tone={ox[k] === undefined ? "slate" : ox[k] === a ? "emerald" : "rose"}>
                  <div className="font-bold text-slate-800">🤔 {q}</div>
                  <div className="mt-1.5 flex gap-1.5">
                    {[true, false].map((val) => (
                      <button
                        key={String(val)}
                        onClick={() => setOx({ ...ox, [k]: val })}
                        className={`flex-1 rounded-lg border-2 px-2 py-1.5 text-sm font-extrabold ${ox[k] === val ? "border-indigo-500 bg-white" : "border-slate-200 bg-white/70"}`}
                      >
                        {val ? "⭕ 네" : "❌ 아니요"}
                      </button>
                    ))}
                  </div>
                  {ox[k] !== undefined && (
                    <div className="mt-1.5 text-[12px] font-semibold">
                      {ox[k] === a ? "🎉 맞아요! " : "다시 생각해 봐요. "}
                      {why}
                    </div>
                  )}
                </Card>
              ))}
            </>
          )}
          <ViewReset onReset={() => setView(STD_VIEW)} />
        </>
      );
    }
    if (tab === "props") {
      const sel = propSel;
      return (
        <>
          <Goal>직육면체에서 평행한 면, 수직인 면, 길이가 같은 모서리를 찾아봐요.</Goal>
          {!game ? (
            <>
              {!sel && !allPairs && (
                <Card title="👆 면·모서리·꼭짓점을 눌러 보세요">
                  면을 누르면 <b style={{ color: C_PAR }}>평행한 면</b>과 <b style={{ color: "#059669" }}>수직인 면</b>을, 모서리를 누르면 <b style={{ color: C_EDGE }}>길이가 같은 모서리</b>를 보여 줘요. 모형을
                  끌어 돌리면 뒤쪽 면도 볼 수 있어요.
                </Card>
              )}
              {sel?.kind === "face" &&
                (() => {
                  const par = parallelFace(sel.i);
                  return (
                    <>
                      <Card tone="sky" title={`면 ${CFACES[sel.i].name}과 평행한 면`}>
                        <b style={{ color: C_SEL }}>면 {CFACES[par].name}</b> — 마주 보는 두 면은 계속 늘여도 만나지 않아요. 이런 두 면을 <b>서로 평행하다</b>고 하고, 직육면체의
                        <b> 밑면</b>이라고 해요.
                        <button onClick={() => setExtend((x) => !x)} className={`mt-1.5 block w-full rounded-lg px-2 py-1.5 text-xs font-bold ${extend ? "bg-sky-700 text-white" : "bg-white text-sky-800 ring-1 ring-sky-300"}`}>
                          {extend ? "✓ 늘여 보는 중 — 두 면이 만나지 않아요" : "↔ 두 면을 늘여 보기"}
                        </button>
                      </Card>
                      <Card tone="emerald" title={`면 ${CFACES[sel.i].name}과 수직인 면 (4개)`}>
                        {perpFaces(sel.i)
                          .map((g) => `면 ${CFACES[g].name}`)
                          .join(", ")}
                        <div className="mt-1">
                          두 면이 만나는 모서리에서 <b className="text-red-700">직각(└)</b>을 이뤄요. 밑면과 수직인 면을 <b>옆면</b>이라고 해요.
                        </div>
                      </Card>
                    </>
                  );
                })()}
              {sel?.kind === "edge" &&
                (() => {
                  const e = CEDGES[sel.i];
                  return (
                    <Card tone="rose" title={`모서리 ${e.name} (${axisLen(dims, e.axis)}cm)`}>
                      길이가 같은 모서리: <b>{sameLengthEdges(sel.i).map((k) => CEDGES[k].name).join(", ")}</b>
                      <div className="mt-1">서로 평행한 모서리 4개는 길이가 같아요. 직육면체에는 이런 묶음이 3개 있어요 ({AXIS_WORD[0]}·{AXIS_WORD[2]}·{AXIS_WORD[1]}).</div>
                    </Card>
                  );
                })()}
              {sel?.kind === "vert" && (
                <Card tone="amber" title={`꼭짓점 ${VNAMES[sel.i]}`}>
                  면 3개({VERT_FACES[sel.i].map((f) => CFACES[f].name).join(", ")})와 모서리 3개({VERT_EDGES[sel.i].map((k) => CEDGES[k].name).join(", ")})가 만나요. 세 면은 서로
                  수직이에요.
                </Card>
              )}
              {allPairs && (
                <Card title="평행한 면은 모두 3쌍">
                  <b style={{ color: PAIR_COLOR[1] }}>위·아래</b>, <b style={{ color: PAIR_COLOR[2] }}>앞·뒤</b>, <b style={{ color: PAIR_COLOR[0] }}>왼쪽·오른쪽</b> — 같은 색끼리 평행해요. 평행한 두 면은
                  모양과 크기가 같아요.
                </Card>
              )}
              <div className="mb-2 flex flex-wrap gap-1">
                <Chip on={allPairs} onClick={() => (setAllPairs(!allPairs), setPropSel(null))} tone="emerald">
                  🎨 평행한 면 3쌍 모두 보기
                </Chip>
                <Chip on={false} onClick={() => (setPropSel(null), setAllPairs(false), newGameRound(0, 0))} tone="amber">
                  🎯 찾기 놀이 (6문제)
                </Chip>
              </div>
            </>
          ) : (
            <Card tone={game.ok === null ? "amber" : game.ok ? "emerald" : "rose"} title={game.round < 6 ? `🎯 찾기 놀이 ${game.round + 1} / 6 · 점수 ${game.score}` : "🎯 찾기 놀이"}>
              {game.round < 6 && (
                <div className="text-[14px] font-bold text-slate-800">
                  파란 면 <b style={{ color: C_SEL }}>{CFACES[game.target].name}</b>과 {game.ask === "par" ? "평행한 면" : "수직인 면 하나"}를 눌러요!
                </div>
              )}
              {game.fb && <div className="mt-1 font-semibold">{game.fb}</div>}
              <div className="mt-2 flex gap-1.5">
                {game.fb && game.round < 6 && (
                  <button onClick={() => newGameRound(game.round + 1, game.score)} className="flex-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">
                    다음 ▶
                  </button>
                )}
                {game.round >= 6 && (
                  <button onClick={() => newGameRound(0, 0)} className="flex-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white">
                    ↺ 다시 하기
                  </button>
                )}
                <button onClick={() => setGame(null)} className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600">
                  그만하기
                </button>
              </div>
              {!game.fb && <div className="mt-1.5 text-[11px] text-slate-500">💡 뒤쪽 면은 모형을 끌어 돌려서 찾아요.</div>}
            </Card>
          )}
          <details className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
            <summary className="cursor-pointer font-bold text-slate-600">📏 크기 바꾸기</summary>
            <div className="mt-2">
              <DimSliders dims={dims} set={setDims} />
            </div>
          </details>
          <ViewReset onReset={() => setView(STD_VIEW)} />
        </>
      );
    }
    if (tab === "sketch") {
      const vc = visibleCounts(vis);
      const hiddenVert = vis.vert.findIndex((b) => !b);
      return (
        <>
          <Goal>직육면체의 모양을 잘 알 수 있도록 나타낸 그림을 겨냥도라고 해요.</Goal>
          <div className="mb-2.5 flex gap-1">
            <Chip on={sketchMode === "see"} onClick={() => setSketchMode("see")}>
              👀 겨냥도 보기
            </Chip>
            <Chip
              on={sketchMode === "make"}
              onClick={() => {
                setSketchMode("make");
                if (!mk) newSketchProblem();
              }}
            >
              ✏️ 겨냥도 완성하기
            </Chip>
          </div>
          <Card tone="amber" title="겨냥도 그리는 방법">
            ① 보이는 모서리는 <b>실선</b>으로 그려요.
            <br />② 보이지 않는 모서리는 <b>점선</b>으로 그려요.
            <br />③ 평행한 모서리는 평행하게 그려요.
          </Card>
          {sketchMode === "see" ? (
            <>
              <div className="mb-2 overflow-hidden rounded-xl border border-slate-200 text-[13px]">
                <table className="w-full text-center">
                  <thead className="bg-slate-50 text-[12px] text-slate-500">
                    <tr>
                      <th className="py-1.5"></th>
                      <th className="py-1.5">면</th>
                      <th className="py-1.5">모서리</th>
                      <th className="py-1.5">꼭짓점</th>
                    </tr>
                  </thead>
                  <tbody className="font-extrabold">
                    <tr className="border-t border-slate-100">
                      <td className="py-1.5 text-[12px] font-bold text-slate-500">보이는 것</td>
                      <td>{vc.faces[0]}개</td>
                      <td>{vc.edges[0]}개</td>
                      <td>{vc.verts[0]}개</td>
                    </tr>
                    <tr className="border-t border-slate-100 text-slate-500">
                      <td className="py-1.5 text-[12px] font-bold">보이지 않는 것</td>
                      <td>{vc.faces[1]}개</td>
                      <td>{vc.edges[1]}개</td>
                      <td>{vc.verts[1]}개</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {vc.faces[0] === 3 && hiddenVert >= 0 ? (
                <Card tone="sky">
                  💡 점선 모서리 3개는 모두 보이지 않는 꼭짓점 <b>{VNAMES[hiddenVert]}</b>에서 만나요. 모형을 돌려 보며 보이는 것과 보이지 않는 것이 어떻게 바뀌는지 살펴보세요.
                </Card>
              ) : (
                <Card tone="sky">💡 지금은 면이 똑바로 보여서 보이는 면이 {vc.faces[0]}개예요. 교과서의 겨냥도처럼 보려면 아래 버튼을 눌러요.</Card>
              )}
              <div className="mb-2 flex flex-wrap gap-1">
                <Toggle on={names} set={setNames}>
                  꼭짓점 이름
                </Toggle>
                <Toggle on={dimLabels} set={setDimLabels}>
                  길이
                </Toggle>
              </div>
              <ViewReset onReset={() => setView(STD_VIEW)} label="📐 교과서 겨냥도처럼 보기" />
            </>
          ) : mk ? (
            <>
              <Card tone={mk.checked ? (mkResult === mkTotal ? "emerald" : "rose") : "slate"} title="모서리를 눌러 실선·점선으로 그려요">
                한 번 누르면 <b>실선</b>, 두 번 누르면 <b>점선</b>, 세 번 누르면 지워져요. 진하게 그려진 모서리 {mk.given.filter(Boolean).length}개는 미리 그려 둔 거예요.
                {mk.checked && (
                  <div className="mt-1.5 font-bold">
                    {mkResult === mkTotal ? "🎉 겨냥도를 바르게 완성했어요!" : `${mkTotal}개 중 ${mkResult}개를 맞혔어요. 초록은 맞힘, 빨강은 다시 생각해 볼 모서리예요.`}
                  </div>
                )}
              </Card>
              <div className="mb-2 flex gap-1.5">
                {!mk.checked ? (
                  <button onClick={() => setMk({ ...mk, checked: true })} className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white">
                    ✓ 확인
                  </button>
                ) : (
                  <button onClick={() => setMk({ ...mk, checked: false })} className="flex-1 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-600">
                    ✏️ 고치기
                  </button>
                )}
                <button onClick={newSketchProblem} className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-sm font-bold text-white">
                  🔄 새 문제
                </button>
              </div>
            </>
          ) : null}
        </>
      );
    }
    return null;
  })();

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-slate-50">
      <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 shadow-sm">
        <button onClick={onExit} className="shrink-0 rounded-lg px-2 py-1 text-sm font-bold text-slate-400 hover:bg-slate-100 hover:text-slate-700" title="입체도형 화면으로">
          ← 입체
        </button>
        <span className="shrink-0 text-base font-extrabold text-slate-800">
          📦 직육면체 <span className="hidden text-xs font-bold text-slate-400 sm:inline">5학년 2학기</span>
        </span>
        <nav className="ml-1 flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => switchTab(t.id)}
              className={`shrink-0 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${tab === t.id ? "bg-indigo-600 text-white shadow" : "text-slate-600 hover:bg-slate-100"}`}
            >
              {t.no} {t.label}
            </button>
          ))}
        </nav>
      </header>
      {selfPanel ? (
        <div className="relative min-h-0 flex-1">{stage}</div>
      ) : (
        <div className={`flex min-h-0 flex-1 ${wide ? "flex-row" : "flex-col"}`}>
          <div className="relative min-h-0 flex-1">
            {stage}
            <div className="pointer-events-none absolute bottom-2 left-3 text-[11px] font-semibold text-slate-400">
              {tab === "sketch" && sketchMode === "make" ? "모서리를 눌러 실선·점선을 정해요" : "손가락으로 끌면 돌아가요 · 누르면 알아봐요"}
            </div>
          </div>
          <aside className={`${wide ? "w-[360px] border-l" : "max-h-[46%] border-t"} shrink-0 overflow-y-auto border-slate-200 bg-white/95 p-3`}>{panel}</aside>
        </div>
      )}
    </div>
  );
}

function ViewReset({ onReset, label = "↺ 처음 방향으로" }: { onReset: () => void; label?: string }) {
  return (
    <button onClick={onReset} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
      {label}
    </button>
  );
}

// 두 칸 배치(펼친 그림 · 접히는 그림) + 패널
function Split({ wide, a, b, panel }: { wide: boolean; a: React.ReactNode; b: React.ReactNode; panel: React.ReactNode }) {
  return (
    <div className={`flex h-full min-h-0 ${wide ? "flex-row" : "flex-col"}`}>
      <div className="grid min-h-0 flex-1 grid-cols-1 grid-rows-2 gap-2 p-2 sm:grid-cols-2 sm:grid-rows-1">
        {a}
        {b}
      </div>
      <aside className={`${wide ? "w-[360px] border-l" : "max-h-[50%] border-t"} shrink-0 overflow-y-auto border-slate-200 bg-white/95 p-3`}>{panel}</aside>
    </div>
  );
}
function Pane({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="relative min-h-[180px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="pointer-events-none absolute left-3 top-2 z-10 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-slate-500">{title}</div>
      {hint && <div className="pointer-events-none absolute bottom-2 left-3 z-10 text-[11px] font-semibold text-slate-400">{hint}</div>}
      {children}
    </div>
  );
}
function FoldControls({ t, setT, play, playing, labels = ["펼치기", "접기"] }: { t: number; setT: (x: number) => void; play: (d: 1 | -1) => void; playing: boolean; labels?: [string, string] }) {
  return (
    <div className="mb-2.5 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-2">
      <div className="flex items-center gap-1.5">
        <button onClick={() => play(-1)} disabled={playing || t <= 0} className="rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-700 ring-1 ring-indigo-200 disabled:opacity-40">
          ◀ {labels[0]}
        </button>
        <input type="range" min={0} max={100} value={Math.round(t * 100)} onChange={(e) => setT(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-indigo-600" aria-label="접은 정도" />
        <button onClick={() => play(1)} disabled={playing || t >= 1} className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-40">
          {labels[1]} ▶
        </button>
      </div>
      <div className="mt-0.5 text-center text-[11px] font-bold text-indigo-500">{Math.round(t * 100)}% 접음</div>
    </div>
  );
}

// ---------- ④ 전개도 ----------
function NetStage({ wide }: { wide: boolean }) {
  const [kind, setKind] = useState<"cube" | "cuboid">("cube");
  const [set, setSet] = useState<"nets" | "not">("nets");
  const [idx, setIdx] = useState(0);
  const [nd, setNd] = useState<Dims>({ a: 4, b: 2, c: 3 });
  const [sel, setSel] = useState<NPick | null>(null);
  const [meetAll, setMeetAll] = useState(false);
  const [ptNames, setPtNames] = useState(true);
  const [faceNames, setFaceNames] = useState(true);
  const [lengths, setLengths] = useState(false);
  const [fv, setFv] = useState(FOLD_VIEW);
  const fold = useFold();
  const d: Dims = kind === "cube" ? { a: 2, b: 2, c: 2 } : nd;
  const list: Cell[][] = useMemo(
    () => (kind === "cube" ? (set === "nets" ? CUBE_NETS : NOT_NETS) : CUBE_NETS.filter((c) => !!layoutCells(c, nd))),
    [kind, set, nd]
  );
  const cells = list[Math.min(idx, list.length - 1)] ?? CUBE_NETS[0];
  const info = useMemo(() => analyzeNet(layoutCells(cells, d) ?? layoutCells(CUBE_NETS[0], d)!), [cells, d.a, d.b, d.c]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setSel(null), [info]);
  const faceOf = (pt: number) => info.faceCorner.findIndex((c) => c.includes(pt));
  // 강조
  const faceFill: (string | null)[] = info.faces.map(() => null);
  const ptColor: (string | null)[] = info.pts.map(() => null);
  const cutColor: (string | null)[] = info.cuts.map(() => null);
  const hingeColor: (string | null)[] = info.hinges.map(() => null);
  const points3: { fi: number; x: number; y: number; color: string }[] = [];
  const segs3: { fi: number; a: { x: number; y: number }; b: { x: number; y: number }; color: string }[] = [];
  let text: React.ReactNode = null;
  if (meetAll) {
    const keys = [...new Set(info.folded.map((p) => `${Math.round(p.x * 100)},${Math.round(p.y * 100)},${Math.round(p.z * 100)}`))];
    info.pts.forEach((p, i) => {
      const k = keys.indexOf(`${Math.round(info.folded[i].x * 100)},${Math.round(info.folded[i].y * 100)},${Math.round(info.folded[i].z * 100)}`);
      ptColor[i] = GROUP_COLORS[k % GROUP_COLORS.length];
      points3.push({ fi: faceOf(i), x: p.x, y: p.y, color: ptColor[i]! });
    });
  } else if (sel?.kind === "pt") {
    const group = [sel.i, ...info.meet[sel.i]];
    group.forEach((g, k) => {
      ptColor[g] = k === 0 ? "#e11d48" : "#f97316";
      points3.push({ fi: faceOf(g), x: info.pts[g].x, y: info.pts[g].y, color: ptColor[g]! });
    });
    text = info.meet[sel.i].length ? (
      <>
        접었을 때 <b className="text-rose-600">점 {info.ptName[sel.i]}</b>과 만나는 점: <b className="text-orange-600">{info.meet[sel.i].map((g) => `점 ${info.ptName[g]}`).join(", ")}</b>
        <div className="mt-1 text-[12px] text-slate-500">▶ 접기를 눌러 세 점이 한 꼭짓점으로 모이는 걸 보세요.</div>
      </>
    ) : (
      <>
        점 {info.ptName[sel.i]}과 만나는 다른 점은 없어요 — 접었을 때 이 점 혼자 꼭짓점이 돼요.
      </>
    );
  } else if (sel?.kind === "cut") {
    const e = info.cuts[sel.i];
    cutColor[sel.i] = "#7c3aed";
    const nm = (x: { p: number; q: number }) => `선분 ${info.ptName[x.p]}${info.ptName[x.q]}`;
    const segOf = (x: { p: number; q: number }) => {
      const fi = info.faceCorner.findIndex((c) => c.includes(x.p) && c.includes(x.q));
      return { fi, a: info.pts[x.p], b: info.pts[x.q] };
    };
    segs3.push({ ...segOf(e), color: "#7c3aed" });
    if (e.mate >= 0) {
      cutColor[e.mate] = "#c026d3";
      segs3.push({ ...segOf(info.cuts[e.mate]), color: "#c026d3" });
    }
    text =
      e.mate >= 0 ? (
        <>
          접었을 때 <b className="text-violet-700">{nm(e)}</b>과 겹치는 선분: <b className="text-fuchsia-700">{nm(info.cuts[e.mate])}</b>
          <div className="mt-1 text-[12px] text-slate-500">
            두 선분은 길이가 {Math.round(e.len * 10) / 10}cm로 같고, 접으면 직육면체의 한 모서리가 돼요. 전개도에서 잘린 모서리라 <b>실선</b>으로 그려요.
          </div>
        </>
      ) : (
        <>{nm(e)}과 겹치는 선분이 없어요 — 접어도 맞물리지 않아요.</>
      );
  } else if (sel?.kind === "hinge") {
    hingeColor[sel.i] = "#f59e0b";
    text = (
      <>
        <b className="text-amber-600">접는 선</b>이에요. 잘리지 않은 모서리라 전개도에서 <b>점선</b>으로 그려요. 접으면 이 선이 직육면체의 모서리가 돼요.
      </>
    );
  } else if (sel?.kind === "face") {
    const par = info.parallel[sel.i];
    faceFill[sel.i] = N_FACE_SEL;
    if (par >= 0) faceFill[par] = N_FACE_PAR;
    const perps = info.faces.map((_, j) => j).filter((j) => j !== sel.i && j !== par && info.slot[j] !== "?" && info.slot[j] !== info.slot[sel.i]);
    if (par >= 0) perps.forEach((j) => (faceFill[j] = N_FACE_PERP));
    text =
      par >= 0 ? (
        <>
          <b className="text-blue-700">면 {josa(info.faceName[sel.i], "과", "와")}</b> 평행한 면: <b className="text-sky-600">면 {info.faceName[par]}</b> (접으면 마주 봐요)
          <br />
          수직인 면: <b className="text-emerald-700">{perps.map((j) => `면 ${info.faceName[j]}`).join(", ")}</b> (4개)
          {kind === "cuboid" && (
            <div className="mt-1 text-[12px] text-slate-500">
              평행한 두 면은 모양과 크기가 같아요 ({info.faces[sel.i].w}cm × {info.faces[sel.i].h}cm). 접으면 「{FOLDED_LABEL[info.slot[sel.i]] ?? ""}」 면이 돼요.
            </div>
          )}
        </>
      ) : (
        <>면 {info.faceName[sel.i]} — 이 그림은 접으면 겹치는 면이 있어서 평행한 면을 정할 수 없어요.</>
      );
  }
  const red = fold.t > 0.97 && !info.valid ? [...new Set(info.overlap.flat())] : [];
  return (
    <Split
      wide={wide}
      a={
        <Pane title="📄 펼친 그림 (전개도)" hint="점·선·면을 눌러 봐요">
          <NetView2D info={info} ptNames={ptNames} faceNames={faceNames} lengths={lengths} faceFill={faceFill} ptColor={ptColor} cutColor={cutColor} hingeColor={hingeColor} onPick={(p) => (setMeetAll(false), setSel(p))} />
        </Pane>
      }
      b={
        <Pane title="📦 접어 보기" hint="끌면 돌아가요">
          <FoldView3D faces={info.faces} t={fold.t} yaw={fv.yaw} pitch={fv.pitch} onView={(yaw, pitch) => setFv({ yaw, pitch })} faceFill={faceFill} faceName={faceNames ? info.faceName : undefined} points={points3} segs={segs3} red={red} />
        </Pane>
      }
      panel={
        <>
          <Goal>직육면체의 모서리를 잘라서 펼친 그림을 전개도라고 해요.</Goal>
          <div className="mb-2 flex flex-wrap gap-1">
            <Chip on={kind === "cube"} onClick={() => (setKind("cube"), setIdx(0), fold.setT(0))}>
              🎲 정육면체
            </Chip>
            <Chip on={kind === "cuboid"} onClick={() => (setKind("cuboid"), setSet("nets"), setIdx(0), fold.setT(0))}>
              📦 직육면체
            </Chip>
            {kind === "cube" && (
              <>
                <Chip on={set === "nets"} onClick={() => (setSet("nets"), setIdx(0), fold.setT(0))} tone="emerald">
                  전개도 11가지
                </Chip>
                <Chip on={set === "not"} onClick={() => (setSet("not"), setIdx(0), fold.setT(0))} tone="rose">
                  전개도가 아닌 것
                </Chip>
              </>
            )}
          </div>
          {kind === "cuboid" && (
            <details className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs" open>
              <summary className="cursor-pointer font-bold text-slate-600">📏 직육면체 크기 (가로 {nd.a} · 세로 {nd.b} · 높이 {nd.c})</summary>
              <div className="mt-2">
                <DimSliders dims={nd} set={(x) => (setNd(x), setIdx(0), fold.setT(0))} />
              </div>
            </details>
          )}
          <div className="mb-2.5 flex flex-wrap gap-1">
            {list.map((c, i) => (
              <button
                key={i}
                onClick={() => (setIdx(i), fold.setT(0))}
                title={`${i + 1}번`}
                className={`rounded-lg border-2 p-0.5 ${i === Math.min(idx, list.length - 1) ? (set === "not" && kind === "cube" ? "border-rose-500 bg-rose-50" : "border-indigo-500 bg-indigo-50") : "border-transparent bg-slate-50 hover:border-slate-300"}`}
              >
                <CellsThumb cells={c} size={42} color={set === "not" && kind === "cube" ? "#f43f5e" : "#6366f1"} />
              </button>
            ))}
          </div>
          <FoldControls {...fold} />
          {fold.t > 0.97 && (
            <Card tone={info.valid ? "emerald" : "rose"}>
              {info.valid ? `🎉 접으니 ${kind === "cube" ? "정육면체" : "직육면체"}가 됐어요!` : `❌ ${info.problem ?? "접으면 겹치는 면이 있어요"} → ${kind === "cube" ? "정육면체" : "직육면체"}의 전개도가 아니에요.`}
            </Card>
          )}
          <Card tone={sel || meetAll ? "sky" : "slate"} title={sel || meetAll ? undefined : "👆 전개도를 눌러 보세요"}>
            {meetAll ? <>같은 색 점끼리 접었을 때 만나요. {kind === "cube" ? "정육면체" : "직육면체"}의 꼭짓점은 8개라서 색도 8가지예요.</> : text ?? <>점을 누르면 <b>만나는 점</b>, 실선을 누르면 <b>겹치는 선분</b>, 면을 누르면 <b>평행한 면·수직인 면</b>을 보여 줘요.</>}
          </Card>
          <div className="mb-2 flex flex-wrap gap-1">
            <Toggle on={meetAll} set={(x) => (setMeetAll(x), setSel(null))}>
              만나는 점 모두
            </Toggle>
            <Toggle on={ptNames} set={setPtNames}>
              점 이름
            </Toggle>
            <Toggle on={faceNames} set={setFaceNames}>
              면 이름
            </Toggle>
            <Toggle on={lengths} set={setLengths}>
              길이
            </Toggle>
          </div>
          <Card tone="amber" title="전개도 그리는 방법">
            · 잘린 모서리는 <b>실선</b>, 잘리지 않은(접는) 모서리는 <b>점선</b>
            <br />· 접었을 때 겹치는 면이 없어야 해요
            <br />· 마주 보는 면 3쌍은 모양과 크기가 같아요
            <br />· 접었을 때 만나는 선분은 길이가 같아요
          </Card>
        </>
      }
    />
  );
}

// ---------- ⑤ 전개도 그리기 ----------
const DRAW_TARGETS: { label: string; d: Dims }[] = [
  { label: "🎲 정육면체 (한 모서리 2cm)", d: { a: 2, b: 2, c: 2 } },
  { label: "📦 직육면체 (3cm·2cm·1cm)", d: { a: 3, b: 2, c: 1 } },
  { label: "📦 직육면체 (4cm·2cm·3cm)", d: { a: 4, b: 2, c: 3 } },
];
function DrawStage({ wide }: { wide: boolean }) {
  const [ti, setTi] = useState(0);
  const target = DRAW_TARGETS[ti].d;
  const pieces = useMemo(() => {
    const raw: [number, number][] = [
      [target.a, target.b],
      [target.a, target.c],
      [target.b, target.c],
    ];
    const seen = new Set<string>();
    return raw.filter(([w, h]) => {
      const k = [w, h].sort().join("x");
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }, [target]);
  const [pi, setPi] = useState(0);
  const [rot, setRot] = useState(false);
  const [rects, setRects] = useState<Rect[]>([]);
  const [checked, setChecked] = useState<{ valid: boolean; problem: string | null; isNew: boolean } | null>(null);
  const [found, setFound] = useState<Record<number, Record<string, Rect[]>>>({});
  const [flash, setFlash] = useState<string | null>(null);
  const [fv, setFv] = useState(FOLD_VIEW);
  const fold = useFold();
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (m: string) => {
    setFlash(m);
    if (flashTimer.current) clearTimeout(flashTimer.current);
    flashTimer.current = setTimeout(() => setFlash(null), 2200);
  };
  const piece = pieces[Math.min(pi, pieces.length - 1)];
  const cur = piece ? (rot ? { w: piece[1], h: piece[0] } : { w: piece[0], h: piece[1] }) : null;
  const net = useMemo(() => rectsToNet(rects), [rects]);
  const info = useMemo(() => (rects.length ? analyzeNet(net.faces) : null), [net, rects.length]);
  const COLS = 16;
  const ROWS = 11;
  function reset() {
    setRects([]);
    setChecked(null);
    fold.setT(0);
  }
  function check() {
    if (!info) return;
    const box = [...info.box].map((x) => Math.round(x * 1000) / 1000).sort((p, q) => p - q);
    const want = [target.a, target.b, target.c].sort((p, q) => p - q);
    let problem = info.problem;
    if (!problem && box.join() !== want.join()) problem = `접으니 ${box.join("·")}cm 상자가 돼요 — 만들려는 크기(${want.join("·")}cm)와 달라요`;
    const valid = !problem && info.valid;
    let isNew = false;
    if (valid) {
      const key = canonicalRects(rects);
      const mine = found[ti] ?? {};
      isNew = !mine[key];
      if (isNew) setFound({ ...found, [ti]: { ...mine, [key]: rects } });
    }
    setChecked({ valid, problem, isNew });
    fold.setT(0);
    setTimeout(() => fold.play(1), 60);
  }
  const foundList = Object.values(found[ti] ?? {});
  const isCube = isCubeDims(target);
  const red = checked && !checked.valid && fold.t > 0.97 && info ? [...new Set(info.overlap.flat())] : [];
  return (
    <Split
      wide={wide}
      a={
        <Pane title="✏️ 모눈 (한 칸 = 1cm)" hint="빈 칸을 누르면 면을 놓고, 놓은 면을 누르면 지워요">
          <GridEditor
            cols={COLS}
            rows={ROWS}
            rects={rects}
            piece={cur}
            names={checked && info ? info.faceName : undefined}
            fills={red.length ? rects.map((_, i) => (red.includes(i) ? "#fca5a5" : "#bae6fd")) : undefined}
            onPlace={(r) => {
              if (rects.length >= 6) return say("면은 6개면 충분해요! 이제 📦 접어 보기를 눌러요.");
              if (rects.some((q) => q.x < r.x + r.w && r.x < q.x + q.w && q.y < r.y + r.h && r.y < q.y + q.h)) return say("다른 면과 겹쳐요 — 빈 곳에 놓아요.");
              setRects([...rects, r]);
              setChecked(null);
              fold.setT(0);
            }}
            onRemove={(i) => {
              setRects(rects.filter((_, k) => k !== i));
              setChecked(null);
              fold.setT(0);
            }}
          />
          {flash && <div className="pointer-events-none absolute inset-x-3 top-9 z-10 rounded-xl bg-amber-100 px-3 py-2 text-center text-xs font-bold text-amber-900 shadow">{flash}</div>}
        </Pane>
      }
      b={
        <Pane title="📦 접어 보기" hint="끌면 돌아가요">
          {rects.length ? (
            <FoldView3D faces={net.faces} t={fold.t} yaw={fv.yaw} pitch={fv.pitch} onView={(yaw, pitch) => setFv({ yaw, pitch })} faceName={checked && info ? info.faceName : undefined} red={red} />
          ) : (
            <div className="grid h-full place-items-center p-6 text-center text-sm font-semibold text-slate-400">왼쪽 모눈에 면을 놓으면 여기에서 접어 볼 수 있어요.</div>
          )}
        </Pane>
      }
      panel={
        <>
          <Goal>모눈 위에 면을 놓아 전개도를 그리고, 접어서 확인해요.</Goal>
          <div className="mb-2 flex flex-col gap-1">
            {DRAW_TARGETS.map((t, i) => (
              <Chip key={i} on={ti === i} onClick={() => (setTi(i), setPi(0), setRot(false), reset())}>
                {t.label}
              </Chip>
            ))}
          </div>
          <Card title="① 놓을 면 고르기">
            <div className="flex flex-wrap items-end gap-1.5">
              {pieces.map(([w, h], i) => {
                const pw = rot && pi === i ? h : w;
                const ph = rot && pi === i ? w : h;
                return (
                  <button key={i} onClick={() => setPi(i)} className={`flex flex-col items-center rounded-lg border-2 px-2 py-1 ${pi === i ? "border-indigo-500 bg-indigo-50" : "border-slate-200 bg-white"}`}>
                    <span className="block bg-sky-300 ring-1 ring-slate-700" style={{ width: pw * 12, height: ph * 12 }} />
                    <span className="mt-0.5 text-[11px] font-bold text-slate-600">
                      {pw}×{ph}
                    </span>
                  </button>
                );
              })}
              {!isCube && (
                <button onClick={() => setRot(!rot)} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-xs font-bold text-slate-600">
                  ↻ 돌리기
                </button>
              )}
            </div>
            <div className="mt-1.5 text-[12px] text-slate-500">② 모눈의 빈 칸을 누르면 그 칸을 왼쪽 위 모서리로 면이 놓여요. 놓은 면 {rects.length} / 6</div>
          </Card>
          <div className="mb-2 flex gap-1.5">
            <button onClick={check} disabled={!rects.length} className="flex-1 rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40">
              📦 접어 보기
            </button>
            <button onClick={() => (setRects(rects.slice(0, -1)), setChecked(null), fold.setT(0))} disabled={!rects.length} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">
              ⌫
            </button>
            <button onClick={reset} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600">
              ↺ 모두 지우기
            </button>
          </div>
          {checked && (
            <>
              <FoldControls {...fold} />
              <Card tone={checked.valid ? "emerald" : "rose"}>
                {checked.valid ? (
                  <>
                    🎉 {isCube ? "정육면체" : "직육면체"}가 됐어요! {checked.isNew ? "새로 찾은 전개도예요." : "이미 찾은 모양이에요 — 다른 모양도 찾아볼까요?"}
                  </>
                ) : (
                  <>❌ {checked.problem}</>
                )}
              </Card>
            </>
          )}
          <Card tone="sky" title={isCube ? `🏆 찾은 정육면체 전개도 ${foundList.length} / 11` : `🏆 찾은 전개도 ${foundList.length}가지`}>
            {foundList.length ? (
              <div className="flex flex-wrap gap-1">
                {foundList.map((rs, i) => (
                  <span key={i} className="rounded-md bg-white p-0.5 ring-1 ring-sky-200">
                    <RectsThumb rects={rs} size={40} />
                  </span>
                ))}
              </div>
            ) : (
              <span className="text-[12px] text-slate-500">{isCube ? "정육면체의 전개도는 모두 11가지예요. 몇 가지를 찾을 수 있을까요?" : "여러 가지 모양의 전개도를 그려 보세요."}</span>
            )}
          </Card>
          <Card tone="amber" title="💡 그릴 때 생각해요">
            마주 보는 면은 모양과 크기가 같아요. 맞닿는 두 면의 변의 길이는 같아야 해요. 네 면이 정사각형 모양(2×2)으로 모이면 접을 때 겹쳐요.
          </Card>
        </>
      }
    />
  );
}

// ---------- ⑥ 확인 문제 ----------
function QuizFigure({ q }: { q: Question }) {
  const fig = q.fig;
  if (!fig) return <div className="grid h-full place-items-center text-6xl">🤔</div>;
  if (fig.kind === "cuboid") {
    const faceFill = CFACES.map((_, i) => (i === fig.highlightFace ? "#93c5fd" : null));
    return <CuboidView dims={fig.dims} yaw={STD_VIEW.yaw} pitch={STD_VIEW.pitch} look="sketch" names={fig.names} dimLabels={fig.dimLabels} faceFill={faceFill} dots={fig.names} />;
  }
  const faces = layoutCells(fig.cells, fig.dims);
  if (!faces) return null;
  return <NetView2D info={analyzeNet(faces)} ptNames={fig.ptNames} faceNames={fig.faceNames} />;
}
function QuizStage() {
  const [qs, setQs] = useState<Question[]>(() => makeCuboidQuiz());
  const [i, setI] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [results, setResults] = useState<boolean[]>([]);
  const done = i >= qs.length;
  const score = results.filter(Boolean).length;
  const restart = () => {
    setQs(makeCuboidQuiz());
    setI(0);
    setPicked(null);
    setResults([]);
  };
  if (done) {
    const stars = score >= 9 ? "🏆" : score >= 7 ? "🌟" : score >= 5 ? "✨" : "🌱";
    return (
      <div className="grid h-full place-items-center overflow-y-auto p-4">
        <div className="w-[min(94vw,520px)] rounded-2xl border-2 border-indigo-200 bg-white p-6 text-center shadow-xl">
          <div className="text-5xl">{stars}</div>
          <div className="mt-2 text-lg font-extrabold text-slate-800">확인 문제 끝!</div>
          <div className="mt-1 text-4xl font-extrabold text-indigo-600">
            {score} <span className="text-xl text-slate-400">/ {qs.length}</span>
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-1">
            {qs.map((q, k) => (
              <span key={k} title={q.tag} className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${results[k] ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                {k + 1}. {q.tag}
              </span>
            ))}
          </div>
          <button onClick={restart} className="mt-4 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-bold text-white">
            ↺ 새 문제로 다시
          </button>
        </div>
      </div>
    );
  }
  const q = qs[i];
  const answered = picked !== null;
  return (
    <div className="h-full overflow-y-auto p-3 sm:p-5">
      <div className="mx-auto flex max-w-[980px] flex-col gap-3 md:flex-row">
        <div className="relative h-[260px] shrink-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm md:h-[420px] md:w-[440px]">
          <QuizFigure q={q} />
        </div>
        <div className="flex-1 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="mb-1 flex items-center justify-between">
            <span className="text-sm font-extrabold text-indigo-700">
              문제 {i + 1} / {qs.length} <span className="ml-1 rounded-md bg-indigo-50 px-1.5 py-0.5 text-[11px]">{q.tag}</span>
            </span>
            <span className="text-xs font-bold text-slate-400">맞힌 문제 {score}</span>
          </div>
          <div className="mb-1 flex gap-0.5">
            {qs.map((_, k) => (
              <span key={k} className={`h-1.5 flex-1 rounded-full ${k < results.length ? (results[k] ? "bg-emerald-500" : "bg-rose-400") : k === i ? "bg-indigo-300" : "bg-slate-200"}`} />
            ))}
          </div>
          <div className="my-3 text-lg font-extrabold leading-snug text-slate-800">{q.prompt}</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {q.choices.map((c, k) => {
              const isAns = k === q.answer;
              const cls = !answered
                ? "border-slate-200 bg-white hover:border-indigo-400 hover:bg-indigo-50"
                : isAns
                ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                : k === picked
                ? "border-rose-400 bg-rose-50 text-rose-900"
                : "border-slate-200 bg-white opacity-60";
              return (
                <button
                  key={k}
                  disabled={answered}
                  onClick={() => {
                    setPicked(k);
                    setResults([...results, k === q.answer]);
                  }}
                  className={`rounded-xl border-2 px-3 py-3 text-left text-base font-extrabold transition ${cls}`}
                >
                  <span className="mr-2 text-slate-400">{"①②③④"[k]}</span>
                  {c}
                </button>
              );
            })}
          </div>
          {answered && (
            <div className={`mt-3 rounded-xl px-3 py-2.5 text-sm font-semibold leading-relaxed ${picked === q.answer ? "bg-emerald-50 text-emerald-900" : "bg-amber-50 text-amber-900"}`}>
              {picked === q.answer ? "🎉 정답! " : `정답은 ${"①②③④"[q.answer]} ${q.choices[q.answer]} — `}
              {q.explain}
            </div>
          )}
          {answered && (
            <button onClick={() => (setI(i + 1), setPicked(null))} className="mt-3 w-full rounded-xl bg-indigo-600 py-2.5 text-sm font-bold text-white">
              {i + 1 >= qs.length ? "🏁 결과 보기" : "다음 문제 ▶"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
