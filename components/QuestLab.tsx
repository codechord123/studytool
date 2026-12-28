"use client";

// 🎯 문제 풀기 — 스테이지를 고르면 정해진 수의 문제를 큰 그림으로 풀어요.
//   · 스테이지 지도: 몇 문제인지, 별을 몇 개 모았는지 한눈에
//   · 문제 화면: 「문제 2 / 5」와 진행 점, 큰 그림, 고르고 → ✓ 확인
//   · 전개도 문제는 답을 확인한 뒤 저절로 접어서 보여 줘요
import { useEffect, useMemo, useRef, useState } from "react";
import { STAGES, COURSES, Stage, Quest, QFig, starsOf, tapRight } from "@/lib/quest";
import { analyzeNet, CFACES, CEDGES, STD_VIEW, NetFace, NetInfo } from "@/lib/cuboid";
import { buildSolid, rotate, cross, sub, norm, dot, v, V3 } from "@/lib/solid3d";
import { CuboidView, NetView2D, FoldView3D, FOLD_VIEW, EdgeStyle, NPick, useCanvas, useDragTap } from "@/components/cuboid/views";
import { useWide, useFold } from "@/components/cuboid/ui";
import { PresentButton } from "@/components/Present";

// ---------- 기록 (이 기기에만 저장) ----------
const KEY = "studytool.quest.v1";
type Rec = { best: number; total: number; plays: number };
type Book = Record<string, Rec>;
function loadBook(): Book {
  try {
    const b = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return b && typeof b === "object" ? (b as Book) : {};
  } catch {
    return {};
  }
}
function saveBook(b: Book) {
  try {
    localStorage.setItem(KEY, JSON.stringify(b));
  } catch {
    /* 저장할 수 없는 곳에서는 그냥 넘어가요 */
  }
}
const starsFor = (r?: Rec) => (r ? starsOf(r.best, r.total) : 0);

// ---------- 색 ----------
const C_MARK = "#f59e0b"; // 문제에서 색칠한 것
const C_PICK = "#4f46e5"; // 내가 고른 것
const C_RIGHT = "#059669";
const C_WRONG = "#e11d48";
const F_MARK = "#fcd34d";
const F_PICK = "#a5b4fc";
const F_RIGHT = "#6ee7b7";
const F_WRONG = "#fda4af";
const NUM = ["①", "②", "③", "④"];

function Stars({ n, size = "text-base" }: { n: number; size?: string }) {
  return (
    <span className={`whitespace-nowrap leading-none ${size}`} aria-label={`별 ${n}개`}>
      {[0, 1, 2].map((k) => (
        <span key={k} className={k < n ? "text-amber-400" : "text-slate-200"}>
          ★
        </span>
      ))}
    </span>
  );
}

// ---------- 그림 ----------
function CuboidFig({ fig, still }: { fig: Extract<QFig, { kind: "cuboid" }>; still?: boolean }) {
  const [view, setView] = useState(STD_VIEW);
  const sketchy = !fig.dimNames; // 길이 이름표(가로·세로·높이)가 있으면 색칠 모형, 아니면 숨은 모서리까지 보이는 겨냥도
  const faceFill = useMemo(() => CFACES.map((_, i) => (i === fig.face ? F_MARK : null)), [fig.face]);
  return (
    <CuboidView
      dims={fig.dims}
      yaw={view.yaw}
      pitch={view.pitch}
      onView={still ? undefined : (yaw, pitch) => setView({ yaw, pitch })}
      look={sketchy ? "sketch" : "solid"}
      names={fig.names}
      dots={fig.names}
      dimLabels={fig.dimLabels}
      dimNames={fig.dimNames}
      faceFill={faceFill}
      fit="tight"
    />
  );
}
function SketchFig({ fig }: { fig: Extract<QFig, { kind: "sketch" }> }) {
  const edgeStyle = useMemo<EdgeStyle[]>(
    () =>
      CEDGES.map((_, i) =>
        fig.omit.includes(i)
          ? { color: "rgba(0,0,0,0)" }
          : fig.solid.includes(i)
            ? { color: "#0f172a", width: 2.6, dash: [] }
            : fig.dashed.includes(i)
              ? { color: "#0f172a", width: 2.6, dash: [7, 6] }
              : null
      ),
    [fig]
  );
  return <CuboidView dims={fig.dims} yaw={STD_VIEW.yaw} pitch={STD_VIEW.pitch} look="sketch" edgeStyle={edgeStyle} fit="tight" />;
}
// 각기둥·각뿔: 보이는 모서리는 실선, 보이지 않는 모서리는 점선 (끌면 돌아가요)
function SolidFig({ fig, still }: { fig: Extract<QFig, { kind: "solid" }>; still?: boolean }) {
  const [view, setView] = useState({ yaw: -0.42, pitch: 0.36 });
  const data = useMemo(() => buildSolid({ kind: fig.solid, n: fig.n, a: 0, b: 0, c: 0, R: 3, h: fig.solid === "prism" ? 4.6 : 5 }, "#93c5fd"), [fig.solid, fig.n]);
  const { ref } = useCanvas(
    (ctx, w, h) => {
      const sc = Math.min(w / 8.2, h / 8.6);
      const proj = (p: V3) => {
        const r = rotate(p, view.yaw, view.pitch);
        return { x: w / 2 + r.x * sc, y: h / 2 - r.y * sc };
      };
      const L = norm(v(-0.4, 0.7, 0.6));
      const faces = data.faces.map((fc) => {
        const nr = rotate(norm(cross(sub(fc.pts[1], fc.pts[0]), sub(fc.pts[2], fc.pts[0]))), view.yaw, view.pitch);
        return { fc, front: nr.z > 1e-6, bright: 0.72 + 0.3 * Math.abs(dot(nr, L)) };
      });
      for (const f of faces) {
        if (!f.front) continue;
        const pr = f.fc.pts.map(proj);
        ctx.beginPath();
        pr.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        const c = Math.min(255, Math.round(232 * f.bright));
        ctx.fillStyle = `rgb(${Math.round(c * 0.82)},${Math.round(c * 0.92)},255)`;
        ctx.fill();
      }
      const same = (a: V3, b: V3) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) < 1e-6;
      const lw = Math.max(2.2, Math.min(3.4, sc * 0.05));
      const stroke = (hidden: boolean) => {
        for (const [a, b] of data.edges) {
          const seen = faces.some((f) => f.front && f.fc.pts.some((p) => same(p, a)) && f.fc.pts.some((p) => same(p, b)));
          if (seen === hidden) continue;
          const pa = proj(a);
          const pb = proj(b);
          ctx.setLineDash(hidden ? [8, 7] : []);
          ctx.strokeStyle = hidden ? "#64748b" : "#0f172a";
          ctx.lineWidth = hidden ? lw * 0.8 : lw;
          ctx.lineCap = "round";
          ctx.beginPath();
          ctx.moveTo(pa.x, pa.y);
          ctx.lineTo(pb.x, pb.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
      };
      stroke(true);
      stroke(false);
    },
    [data, view]
  );
  const handlers = useDragTap({
    onDrag: (dx, dy) => (still ? undefined : setView((s) => ({ yaw: s.yaw + dx * 0.01, pitch: Math.max(-1.2, Math.min(1.2, s.pitch + dy * 0.01)) }))),
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: still ? "auto" : "none", cursor: still ? "default" : "grab" }} />;
}

type NetColors = { faceFill?: (string | null)[]; ptColor?: (string | null)[]; cutColor?: (string | null)[] };
function NetFig({ fig, info, colors, kinds, onPick }: { fig: Extract<QFig, { kind: "net" }>; info: NetInfo; colors?: NetColors; kinds?: NPick["kind"][]; onPick?: (p: NPick | null) => void }) {
  return (
    <NetView2D
      info={info}
      ptNames={fig.ptNames}
      faceNames={fig.faceNames}
      grid={fig.grid}
      big
      fixed
      faceFill={colors?.faceFill}
      ptColor={colors?.ptColor}
      cutColor={colors?.cutColor}
      pickKinds={kinds}
      onPick={onPick}
    />
  );
}
// 그림 보기·작은 그림용 (누를 수 없는 그림)
function StillFig({ fig }: { fig: QFig }) {
  const info = useMemo(() => (fig.kind === "net" ? analyzeNet(fig.faces) : null), [fig]);
  if (fig.kind === "cuboid") return <CuboidFig fig={fig} still />;
  if (fig.kind === "sketch") return <SketchFig fig={fig} />;
  if (fig.kind === "solid") return <SolidFig fig={fig} still />;
  return <NetFig fig={fig} info={info!} />;
}

// ---------- 접어서 확인 ----------
type FoldMarks = {
  faceFill?: (string | null)[];
  faceName?: string[];
  points?: { fi: number; x: number; y: number; color: string }[];
  segs?: { fi: number; a: { x: number; y: number }; b: { x: number; y: number }; color: string }[];
  tag?: { fi: number; x: number; y: number; text: string; color: string }; // 다 접었을 때 한 꼭짓점에 모인 점 이름
  see?: boolean; // 뒤쪽 면·선도 비쳐 보이게
};
function FoldCheck({ faces, marks }: { faces: NetFace[]; marks?: FoldMarks }) {
  const info = useMemo(() => analyzeNet(faces), [faces]);
  const fold = useFold(2.4);
  const [view, setView] = useState(FOLD_VIEW);
  const play = fold.play;
  useEffect(() => {
    const id = setTimeout(() => play(1), 450);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [faces]);
  const folded = fold.t > 0.97;
  const red = folded && !info.valid ? [...new Set(info.overlap.flat())] : [];
  const verdict = !folded ? null : info.valid ? "✅ 접으니 상자가 됐어요" : info.overlap.length ? "❌ 접으면 면이 겹쳐요 (빨간 면)" : "❌ 접어도 변이 꼭 맞지 않아요";
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="relative min-h-0 flex-1">
        <div className="pointer-events-none absolute left-2 top-2 z-10 flex flex-col items-start gap-1">
          <span className="rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-slate-500">📦 접어서 확인 · 끌면 돌아가요</span>
          {verdict && <span className={`rounded-full px-2.5 py-1 text-xs font-extrabold ${info.valid ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>{verdict}</span>}
        </div>
        <FoldView3D
          faces={faces}
          t={fold.t}
          yaw={view.yaw}
          pitch={view.pitch}
          onView={(yaw, pitch) => setView({ yaw, pitch })}
          faceFill={marks?.faceFill}
          faceName={marks?.faceName}
          points={marks?.points}
          segs={marks?.segs}
          cornerTags={folded && marks?.tag ? [marks.tag] : undefined}
          faceAlpha={marks?.see ? 0.74 : undefined}
          red={red}
          zoom={0.86}
          big
        />
      </div>
      <div className="flex shrink-0 items-center gap-1.5 border-t border-slate-100 bg-slate-50/80 px-2 py-1.5">
        <button onClick={() => fold.play(-1)} disabled={fold.playing || fold.t <= 0} className="whitespace-nowrap rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-indigo-700 ring-1 ring-indigo-200 disabled:opacity-40">
          ◀ 펼치기
        </button>
        <input type="range" min={0} max={100} value={Math.round(fold.t * 100)} onChange={(e) => fold.setT(Number(e.target.value) / 100)} className="min-w-0 flex-1 accent-indigo-600" aria-label="접은 정도" />
        <button onClick={() => fold.play(1)} disabled={fold.playing || fold.t >= 1} className="whitespace-nowrap rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-40">
          접기 ▶
        </button>
      </div>
    </div>
  );
}

// ---------- 문제 화면 ----------
function Play({ stage, next, onBack, onDone, embedded }: { stage: Stage; next: Stage | null; onBack: () => void; onDone: (score: number, total: number) => void; embedded?: boolean; }) {
  const wide = useWide();
  const [round, setRound] = useState(0);
  const qs = useMemo<Quest[]>(() => stage.make(), [stage, round]); // eslint-disable-line react-hooks/exhaustive-deps
  const [i, setI] = useState(0);
  const [sel, setSel] = useState<number[]>([]);
  const [judged, setJudged] = useState<boolean | null>(null);
  const [results, setResults] = useState<boolean[]>([]);
  const finished = i >= qs.length;
  const q = qs[Math.min(i, qs.length - 1)];
  const a = q.ans;
  const need = a.type === "tap" ? a.correct.length : 1;
  const info = useMemo(() => (q.fig?.kind === "net" ? analyzeNet(q.fig.faces) : null), [q]);
  const score = results.filter(Boolean).length;
  const panelRef = useRef<HTMLDivElement>(null);
  // 개발 중 자동 점검용: 지금 문제를 들여다볼 수 있게 (배포판에는 들어가지 않아요)
  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    (window as unknown as { __quest?: unknown }).__quest = { q, info };
  }, [q, info]);

  const restart = () => {
    setRound((r) => r + 1);
    setI(0);
    setSel([]);
    setJudged(null);
    setResults([]);
  };
  const choose = (k: number) => {
    if (judged != null) return;
    if (a.type === "tap" && q.fig?.kind === "net" && k === (a.what === "face" ? q.fig.face : a.what === "pt" ? q.fig.pt : q.fig.cut)) return; // 문제에서 색칠한 것은 답이 아니에요
    if (a.type !== "tap" || need === 1) return setSel([k]);
    setSel((s) => (s.includes(k) ? s.filter((x) => x !== k) : [...s, k].slice(-need)));
  };
  const ready = judged == null && sel.length === need;
  const check = () => {
    if (!ready) return;
    const ok = a.type === "tap" ? tapRight(a.correct, sel) : sel[0] === a.correct;
    setJudged(ok);
    setResults((r) => [...r, ok]);
    requestAnimationFrame(() => panelRef.current?.scrollTo({ top: 0, behavior: "smooth" }));
  };
  const goNext = () => {
    if (judged == null) return;
    const last = i + 1 >= qs.length;
    if (last) onDone(score, qs.length);
    setI(i + 1);
    setSel([]);
    setJudged(null);
  };
  // 자판: 1~4 보기 고르기 · Enter 확인/다음
  const keyRef = useRef({ choose, check, goNext, judged, finished, a });
  keyRef.current = { choose, check, goNext, judged, finished, a };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = keyRef.current;
      if (s.finished || (e.target as HTMLElement)?.tagName === "INPUT") return;
      if (e.key === "Enter") {
        e.preventDefault();
        if (s.judged == null) s.check();
        else s.goNext();
      } else if (/^[1-4]$/.test(e.key) && s.a.type !== "tap") {
        const k = Number(e.key) - 1;
        if (k < (s.a.type === "choice" ? s.a.choices.length : s.a.pics.length)) s.choose(k);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ----- 머리줄: 스테이지 · 문제 n / N · 진행 점 -----
  const header = (
    <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white/95 px-2 py-2 shadow-sm sm:gap-3 sm:px-3">
      <button onClick={onBack} className="shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800" title="스테이지 고르기로">
        ← <span className="hidden sm:inline">스테이지</span>
      </button>
      <span className="min-w-0 truncate text-base font-extrabold text-slate-800">
        {stage.icon} <span className="hidden md:inline">{stage.title}</span>
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-2 sm:gap-3">
        {!finished && (
          <span className="whitespace-nowrap rounded-xl bg-indigo-600 px-3 py-1 text-base font-extrabold text-white shadow sm:text-lg" data-testid="quest-count">
            문제 {i + 1} <span className="text-indigo-200">/ {qs.length}</span>
          </span>
        )}
        <span className="flex items-center gap-1" aria-hidden>
          {qs.map((_, k) => {
            const r = results[k];
            const cur = k === i && !finished;
            return (
              <span
                key={k}
                className={`grid place-items-center rounded-full text-[10px] font-black leading-none text-white ${qs.length > 5 ? "h-3.5 w-3.5 sm:h-5 sm:w-5" : "h-5 w-5"} ${
                  r === true ? "bg-emerald-500" : r === false ? "bg-rose-500" : cur ? "bg-white ring-[3px] ring-indigo-500" : "bg-slate-200"
                }`}
              >
                <span className={qs.length > 5 ? "hidden sm:inline" : ""}>{r === true ? "✓" : r === false ? "✕" : ""}</span>
              </span>
            );
          })}
        </span>
        <span className="hidden whitespace-nowrap text-sm font-extrabold text-emerald-700 sm:inline">맞힌 문제 {score}</span>
        {!embedded && <PresentButton />}
      </div>
    </header>
  );

  // ----- 결과 -----
  if (finished) {
    const stars = starsOf(score, qs.length);
    const msg = stars === 3 ? "완벽해요! 모두 맞혔어요 🎉" : stars === 2 ? "참 잘했어요! 조금만 더 하면 별 3개예요" : stars === 1 ? "좋아요! 한 번 더 하면 더 잘할 수 있어요" : "괜찮아요! 틀린 문제를 살펴보고 다시 도전해요";
    return (
      <>
        {header}
        <div className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-4">
          <div className="w-[min(94vw,560px)] rounded-3xl border-2 border-indigo-200 bg-white p-6 text-center shadow-xl" data-testid="quest-result">
            <div className="text-sm font-extrabold text-slate-500">
              {stage.icon} {stage.title}
            </div>
            <div className="mt-2 animate-[pulse_1.6s_ease-in-out_2]">
              <Stars n={stars} size="text-6xl" />
            </div>
            <div className="mt-3 text-5xl font-extrabold text-indigo-600">
              {score} <span className="text-2xl text-slate-400">/ {qs.length} 문제</span>
            </div>
            <div className="mt-2 text-base font-bold text-slate-700">{msg}</div>
            <div className="mt-4 flex flex-wrap justify-center gap-1.5">
              {qs.map((x, k) => (
                <span key={k} className={`rounded-full px-2.5 py-1 text-xs font-bold ${results[k] ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800"}`}>
                  {results[k] ? "✓" : "✕"} {k + 1}. {x.tag}
                </span>
              ))}
            </div>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button onClick={restart} className="rounded-xl border-2 border-indigo-200 bg-white px-4 py-2.5 text-base font-extrabold text-indigo-700 hover:bg-indigo-50">
                🔁 다시 도전 (새 문제)
              </button>
              {next && (
                <button onClick={() => onDone(-1, 0)} className="rounded-xl bg-indigo-600 px-4 py-2.5 text-base font-extrabold text-white shadow hover:bg-indigo-700">
                  다음 스테이지 ▶ {next.icon} {next.title}
                </button>
              )}
              <button onClick={onBack} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-base font-bold text-slate-600 hover:bg-slate-50">
                스테이지 고르기
              </button>
            </div>
          </div>
        </div>
      </>
    );
  }

  // ----- 그림 색칠: 문제에서 색칠한 것 · 내가 고른 것 · 정답 -----
  const net = q.fig?.kind === "net" ? q.fig : null;
  const colors: NetColors = {};
  const marks: FoldMarks = {};
  if (net && info) {
    const tapWhat = a.type === "tap" ? a.what : null;
    const state = (what: "face" | "pt" | "cut", k: number): "right" | "wrong" | "pick" | null => {
      if (tapWhat !== what || a.type !== "tap") return null;
      if (judged != null) return a.correct.includes(k) ? "right" : sel.includes(k) ? "wrong" : null;
      return sel.includes(k) ? "pick" : null;
    };
    colors.faceFill = info.faces.map((_, k) => {
      const s = state("face", k);
      return s === "right" ? F_RIGHT : s === "wrong" ? F_WRONG : s === "pick" ? F_PICK : k === net.face ? F_MARK : null;
    });
    const col = (s: ReturnType<typeof state>, marked: boolean) => (s === "right" ? C_RIGHT : s === "wrong" ? C_WRONG : s === "pick" ? C_PICK : marked ? C_MARK : null);
    colors.ptColor = info.pts.map((_, k) => col(state("pt", k), k === net.pt));
    colors.cutColor = info.cuts.map((_, k) => col(state("cut", k), k === net.cut));
    marks.faceFill = colors.faceFill;
    // 비쳐 보이는 상자에서는 색칠한 면의 이름만 (뒤쪽 이름이 겹쳐 보이지 않게)
    marks.faceName = !net.faceNames ? undefined : a.type === "tap" ? info.faceName.map((n, k) => (colors.faceFill![k] ? n : "")) : info.faceName;
    marks.points = info.pts
      .map((p, k) => ({ fi: info.faceCorner.findIndex((c) => c.includes(k)), x: p.x, y: p.y, color: colors.ptColor![k] }))
      .filter((p): p is { fi: number; x: number; y: number; color: string } => !!p.color && p.fi >= 0);
    marks.segs = info.cuts
      .map((e, k) => ({ fi: info.faceCorner.findIndex((c) => c.includes(e.p) && c.includes(e.q)), a: info.pts[e.p], b: info.pts[e.q], color: colors.cutColor![k] }))
      .filter((s): s is { fi: number; a: { x: number; y: number }; b: { x: number; y: number }; color: string } => !!s.color && s.fi >= 0);
    marks.see = a.type === "tap";
    if (a.type === "tap" && a.what === "pt" && net.pt != null) {
      const k = net.pt;
      marks.tag = { fi: info.faceCorner.findIndex((c) => c.includes(k)), x: info.pts[k].x, y: info.pts[k].y, text: [k, ...a.correct].map((j) => info.ptName[j]).join(" · "), color: C_RIGHT };
    }
    if (a.type === "tap" && a.what === "cut" && net.cut != null) {
      // 겹친 두 선분은 한 모서리가 되므로, 그 모서리 가운데에 두 이름을 함께 적어요
      const e = info.cuts[net.cut];
      const nm = (c: { p: number; q: number }) => info.ptName[c.p] + info.ptName[c.q];
      marks.tag = { fi: info.faceCorner.findIndex((c) => c.includes(e.p) && c.includes(e.q)), x: (info.pts[e.p].x + info.pts[e.q].x) / 2, y: (info.pts[e.p].y + info.pts[e.q].y) / 2, text: [e, ...a.correct.map((k) => info.cuts[k])].map(nm).join(" = "), color: C_RIGHT };
    }
    if (marks.tag && marks.tag.fi < 0) marks.tag = undefined;
  }
  const showFold = judged != null && !!q.fold;
  const tapName = (k: number) => (a.type !== "tap" || !info ? "" : a.what === "face" ? `면 ${info.faceName[k]}` : a.what === "pt" ? `점 ${info.ptName[k]}` : `선분 ${info.ptName[info.cuts[k].p]}${info.ptName[info.cuts[k].q]}`);
  const rightText = a.type === "choice" ? a.choices[a.correct] : a.type === "pics" ? `${NUM[a.correct]}번 그림` : a.correct.map(tapName).join(", ");

  // ----- 그림 자리 -----
  const paneCls = "relative min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm";
  let figure: React.ReactNode = null;
  if (a.type === "pics") {
    figure = (
      <div className="grid h-full min-h-0 grid-cols-2 grid-rows-2 gap-2">
        {a.pics.map((p, k) => {
          const on = sel[0] === k;
          const st = judged == null ? (on ? "pick" : "idle") : k === a.correct ? "right" : on ? "wrong" : "dim";
          const ring = { pick: "border-indigo-500 bg-indigo-50 ring-4 ring-indigo-200", idle: "border-slate-200 bg-white hover:border-indigo-300", right: "border-emerald-500 bg-emerald-50 ring-4 ring-emerald-200", wrong: "border-rose-500 bg-rose-50 ring-4 ring-rose-200", dim: "border-slate-200 bg-white opacity-55" }[st];
          const badge = { pick: "bg-indigo-600 text-white", idle: "bg-slate-100 text-slate-600", right: "bg-emerald-600 text-white", wrong: "bg-rose-600 text-white", dim: "bg-slate-100 text-slate-500" }[st];
          return (
            <button key={k} onClick={() => choose(k)} disabled={judged != null} data-testid={`quest-pic-${k}`} className={`relative min-h-0 overflow-hidden rounded-2xl border-2 text-left shadow-sm transition ${ring}`}>
              <span className={`absolute left-2 top-2 z-10 rounded-full px-2.5 py-0.5 text-lg font-black leading-tight ${badge}`}>
                {NUM[k]}
                {st === "right" ? " 정답" : st === "wrong" ? " 내 답" : ""}
              </span>
              <span className="pointer-events-none absolute inset-x-2 bottom-2 top-9 block">
                <StillFig fig={p} />
              </span>
            </button>
          );
        })}
      </div>
    );
  } else if (q.fig) {
    const main =
      net && info ? (
        <NetFig fig={net} info={info} colors={colors} kinds={a.type === "tap" && judged == null ? [a.what] : undefined} onPick={a.type === "tap" && judged == null ? (p) => p && p.kind === a.what && choose(p.i) : undefined} />
      ) : q.fig.kind === "cuboid" ? (
        <CuboidFig fig={q.fig} />
      ) : q.fig.kind === "sketch" ? (
        <SketchFig fig={q.fig} />
      ) : q.fig.kind === "solid" ? (
        <SolidFig fig={q.fig} />
      ) : null;
    const hint = a.type === "tap" && judged == null ? `👆 그림에서 ${a.what === "face" ? "면" : a.what === "pt" ? "점" : "선분"}을 직접 눌러요` : q.fig.kind === "solid" || q.fig.kind === "cuboid" ? "끌면 돌아가요" : net?.grid ? "모눈 한 칸 = 1cm" : null;
    figure = (
      <div className={`grid h-full min-h-0 gap-2 ${showFold ? "grid-cols-1 grid-rows-2 sm:grid-cols-2 sm:grid-rows-1" : "grid-cols-1 grid-rows-1"}`}>
        <div className={paneCls} data-testid="quest-figure">
          <div className={`absolute ${net ? "inset-1 sm:inset-3" : "inset-4 sm:inset-10"}`}>{main}</div>
          {hint && <div className="pointer-events-none absolute bottom-2 left-3 z-10 rounded-full bg-white/90 px-2 py-0.5 text-xs font-extrabold text-slate-500">{hint}</div>}
        </div>
        {showFold && <FoldCheck faces={q.fold!} marks={marks} />}
      </div>
    );
  }

  // ----- 답하는 자리 -----
  const solo = !figure; // 그림이 없는 문제는 가운데에 크게
  const shortChoices = a.type === "choice" && a.choices.every((c) => c.length <= 9);
  const answerArea =
    a.type === "choice" ? (
      <div className={`grid gap-2 ${shortChoices ? "grid-cols-2" : "grid-cols-1"}`}>
        {a.choices.map((c, k) => {
          const on = sel[0] === k;
          const st = judged == null ? (on ? "pick" : "idle") : k === a.correct ? "right" : on ? "wrong" : "dim";
          const cls = { pick: "border-indigo-500 bg-indigo-50 text-indigo-900 ring-4 ring-indigo-200", idle: "border-slate-200 bg-white text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40", right: "border-emerald-500 bg-emerald-50 text-emerald-900", wrong: "border-rose-500 bg-rose-50 text-rose-900", dim: "border-slate-200 bg-white text-slate-400" }[st];
          return (
            <button key={k} onClick={() => choose(k)} disabled={judged != null} data-testid={`quest-choice-${k}`} className={`relative flex items-center gap-2 rounded-2xl border-2 px-3 text-left font-extrabold transition ${solo ? "min-h-[72px] py-3.5 text-2xl" : "min-h-[56px] py-2.5 text-lg"} ${cls}`}>
              <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-black ${st === "pick" ? "bg-indigo-600 text-white" : st === "right" ? "bg-emerald-600 text-white" : st === "wrong" ? "bg-rose-600 text-white" : "bg-slate-100 text-slate-500"}`}>{k + 1}</span>
              <span className="min-w-0 flex-1 leading-snug">{c}</span>
              {st === "right" && <span className="absolute -top-2.5 right-2 whitespace-nowrap rounded-full bg-emerald-600 px-2 py-0.5 text-xs font-black text-white shadow">정답</span>}
              {st === "wrong" && <span className="absolute -top-2.5 right-2 whitespace-nowrap rounded-full bg-rose-600 px-2 py-0.5 text-xs font-black text-white shadow">내 답</span>}
            </button>
          );
        })}
      </div>
    ) : a.type === "pics" ? (
      <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-center text-base font-bold text-slate-600">
        {sel.length ? (
          <>
            고른 그림 <span className="text-2xl font-black text-indigo-700">{NUM[sel[0]]}</span>
          </>
        ) : (
          "👆 그림 ①~④ 가운데 하나를 눌러요"
        )}
      </div>
    ) : (
      <div className="rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50 px-3 py-3 text-center text-base font-bold text-slate-600">
        {sel.length ? (
          <>
            고른 것: <span className="text-lg font-black text-indigo-700">{sel.map(tapName).join(", ")}</span>
            {need > 1 && (
              <span className="ml-1 text-sm text-slate-500">
                ({sel.length} / {need}개)
              </span>
            )}
          </>
        ) : (
          `👆 그림에서 ${a.what === "face" ? "면" : a.what === "pt" ? "점" : "선분"}을 ${need > 1 ? `${need}개 ` : ""}눌러요`
        )}
      </div>
    );

  const feedback = judged != null && (
    <div className={`rounded-2xl border-2 p-3 ${judged ? "border-emerald-300 bg-emerald-50" : "border-rose-300 bg-rose-50"}`} data-testid="quest-feedback">
      <div className={`text-xl font-extrabold ${judged ? "text-emerald-800" : "text-rose-800"}`}>{judged ? "🎉 정답이에요!" : "🤔 아쉬워요!"}</div>
      {!judged && (
        <div className="mt-1 text-base font-bold text-slate-800">
          정답은 <span className="font-black text-emerald-700">{rightText}</span>
        </div>
      )}
      <div className="mt-1 text-[15px] font-semibold leading-relaxed text-slate-700">{q.explain}</div>
    </div>
  );
  const action =
    judged == null ? (
      <button onClick={check} disabled={!ready} data-testid="quest-check" className="w-full rounded-2xl bg-emerald-600 px-4 py-3.5 text-xl font-extrabold text-white shadow-lg transition hover:bg-emerald-700 disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none">
        ✓ 확인
      </button>
    ) : (
      <button onClick={goNext} data-testid="quest-next" className="w-full rounded-2xl bg-indigo-600 px-4 py-3.5 text-xl font-extrabold text-white shadow-lg transition hover:bg-indigo-700">
        {i + 1 >= qs.length ? "결과 보기 🏁" : "다음 문제 ▶"}
      </button>
    );
  const smallFig = a.type === "pics" && q.fig && (
    <div className="relative h-[190px] overflow-hidden rounded-2xl border border-slate-200 bg-white">
      <div className="pointer-events-none absolute inset-2">
        <StillFig fig={q.fig} />
      </div>
    </div>
  );
  const panel = (
    <div className="flex flex-col gap-3">
      {feedback}
      <div>
        <span className="rounded-full bg-indigo-100 px-2.5 py-1 text-xs font-extrabold text-indigo-700">
          문제 {i + 1} · {q.tag}
        </span>
        <div className={`mt-2 font-extrabold leading-snug text-slate-900 ${solo ? "text-2xl sm:text-3xl" : "text-xl sm:text-[22px]"}`} data-testid="quest-prompt">
          {q.prompt}
        </div>
      </div>
      {smallFig}
      {answerArea}
      {showFold && a.type === "pics" && (
        <div className="h-[260px]">
          <FoldCheck faces={q.fold!} />
        </div>
      )}
      <div className="sticky bottom-0 z-10 -mx-1 -mb-1 bg-gradient-to-t from-white from-70% to-white/0 px-1 pb-1 pt-3">{action}</div>
    </div>
  );

  return (
    <>
      {header}
      {figure ? (
        <div className={`flex min-h-0 flex-1 ${wide ? "flex-row" : "flex-col"}`}>
          <div className={`min-h-0 flex-1 p-2 ${wide ? "" : showFold && a.type !== "pics" ? "min-h-[58%]" : "min-h-[40%]"}`}>{figure}</div>
          <aside ref={panelRef} className={`${wide ? "w-[420px] border-l" : showFold && a.type !== "pics" ? "max-h-[42%] border-t" : "max-h-[52%] border-t"} shrink-0 overflow-y-auto border-slate-200 bg-white/95 p-3`} data-testid="quest-panel">
            {panel}
          </aside>
        </div>
      ) : (
        <div ref={panelRef} className="grid min-h-0 flex-1 place-items-center overflow-y-auto p-3 sm:p-6" data-testid="quest-panel">
          <div className="w-full max-w-3xl rounded-3xl border border-slate-200 bg-white p-4 shadow-sm sm:p-8">{panel}</div>
        </div>
      )}
    </>
  );
}

// ---------- 스테이지 지도 ----------
function StageMap({ book, focus, onPick, onClose, embedded }: { book: Book; focus?: Stage["course"]; onPick: (s: Stage) => void; onClose?: () => void; embedded?: boolean }) {
  const total = STAGES.reduce((s, st) => s + starsFor(book[st.id]), 0);
  const focusRef = useRef<HTMLElement>(null);
  useEffect(() => {
    if (focus && focus !== COURSES[0].id) focusRef.current?.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <>
      <header className="flex shrink-0 items-center gap-2 border-b border-slate-200 bg-white/95 px-3 py-2 shadow-sm">
        {onClose && (
          <button onClick={onClose} className="shrink-0 whitespace-nowrap rounded-lg px-2 py-1.5 text-sm font-bold text-slate-500 hover:bg-slate-100 hover:text-slate-800">
            ← 닫기
          </button>
        )}
        <span className="whitespace-nowrap text-base font-extrabold text-slate-800">🎯 문제 풀기</span>
        <span className="hidden min-w-0 truncate text-xs font-semibold text-slate-500 md:inline">스테이지를 고르면 정해진 수만큼 문제가 나와요</span>
        <span className="ml-auto whitespace-nowrap rounded-full bg-amber-50 px-3 py-1 text-sm font-extrabold text-amber-700 ring-1 ring-amber-200">
          ★ {total} <span className="text-amber-400">/ {STAGES.length * 3}</span>
        </span>
        {!embedded && <PresentButton />}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3 sm:p-5">
        <div className="mx-auto flex max-w-6xl flex-col gap-6">
          {COURSES.map((c) => {
            const list = STAGES.filter((s) => s.course === c.id);
            const nextUp = list.find((s) => !book[s.id]);
            return (
              <section key={c.id} ref={c.id === focus ? focusRef : undefined} className="scroll-mt-3">
                <div className="mb-2 flex flex-wrap items-baseline gap-x-2">
                  <h2 className="text-lg font-extrabold text-slate-800">{c.title}</h2>
                  <span className="text-sm font-bold text-slate-400">{c.sub}</span>
                  <span className="ml-auto text-xs font-bold text-slate-400">
                    스테이지 {list.length}개 · 별 {list.reduce((s, st) => s + starsFor(book[st.id]), 0)} / {list.length * 3}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
                  {list.map((s, k) => {
                    const r = book[s.id];
                    const st = starsFor(r);
                    const tone = st === 3 ? "border-emerald-300 bg-emerald-50/60" : r ? "border-indigo-200 bg-white" : s === nextUp ? "border-indigo-400 bg-indigo-50/50 ring-2 ring-indigo-200" : "border-slate-200 bg-white";
                    return (
                      <button key={s.id} onClick={() => onPick(s)} data-testid={`quest-stage-${s.id}`} className={`group flex flex-col rounded-2xl border-2 p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-indigo-400 hover:shadow-md ${tone}`}>
                        <div className="flex items-center justify-between gap-1">
                          <span className="whitespace-nowrap rounded-full bg-slate-800 px-2 py-0.5 text-[11px] font-black text-white">스테이지 {k + 1}</span>
                          <Stars n={st} size="text-lg" />
                        </div>
                        <div className="mt-2 text-4xl leading-none">{s.icon}</div>
                        <div className="mt-2 text-base font-extrabold leading-tight text-slate-900">{s.title}</div>
                        <div className="mt-0.5 text-xs font-semibold leading-snug text-slate-500">{s.sub}</div>
                        <div className="mt-auto flex items-center justify-between gap-1 pt-3">
                          <span className="whitespace-nowrap rounded-lg bg-indigo-100 px-2 py-1 text-sm font-extrabold text-indigo-700">{s.count}문제</span>
                          <span className="whitespace-nowrap text-xs font-bold text-slate-500">{r ? `최고 ${r.best} / ${r.total}` : s === nextUp ? "👉 여기부터" : "처음이에요"}</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
          <p className="pb-2 text-center text-xs font-semibold text-slate-400">별은 이 기기에 저장돼요 · 다 맞히면 ★★★, 80% 이상 ★★, 60% 이상 ★ · 문제는 할 때마다 새로 나와요</p>
        </div>
      </div>
    </>
  );
}

export default function QuestLab({ onClose, course, stageId, embedded }: { onClose?: () => void; course?: Stage["course"]; stageId?: string; embedded?: boolean }) {
  const [book, setBook] = useState<Book>({});
  const [stage, setStage] = useState<Stage | null>(() => STAGES.find((s) => s.id === stageId) ?? null);
  const [run, setRun] = useState(0);
  useEffect(() => setBook(loadBook()), []);
  const nextOf = (s: Stage) => {
    const list = STAGES.filter((x) => x.course === s.course);
    return list[list.indexOf(s) + 1] ?? null;
  };
  const record = (s: Stage, score: number, total: number) => {
    setBook((b) => {
      const prev = b[s.id];
      const better = !prev || score / total > prev.best / prev.total;
      const nb = { ...b, [s.id]: { best: better ? score : prev.best, total: better ? total : prev.total, plays: (prev?.plays ?? 0) + 1 } };
      saveBook(nb);
      return nb;
    });
  };
  const open = (s: Stage | null) => {
    setStage(s);
    setRun((r) => r + 1);
  };
  return (
    <div className={`${embedded ? "absolute inset-0" : "absolute inset-0 z-50"} flex flex-col bg-slate-50`} data-testid="quest-lab">
      {stage ? (
        <Play
          key={`${stage.id}-${run}`}
          stage={stage}
          next={nextOf(stage)}
          embedded={embedded}
          onBack={() => open(null)}
          onDone={(score, total) => {
            if (score < 0) open(nextOf(stage));
            else record(stage, score, total);
          }}
        />
      ) : (
        <StageMap book={book} focus={course} onPick={open} onClose={onClose} embedded={embedded} />
      )}
    </div>
  );
}
