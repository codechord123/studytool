"use client";

// 📐 겉넓이·부피 — 직육면체(6-1)부터 각기둥·각뿔(중학교 미리보기)까지
//  · 📦 부피: 쌓기나무로 한 줄 → 한 층 → 높이만큼 채우기 / 밑면을 한 층씩 쌓기 / 각뿔로 물 붓기(3번)
//  · 🎁 겉넓이: 전개도 면마다 넓이, 눌러서 더하기, 교과서의 여러 방법, 접어서 확인
//  · ✏️ 문제: 그림을 보고 풀고 바로 채점·풀이
import { useEffect, useMemo, useRef, useState } from "react";
import { SolidDef, basePolygon, measures, validVariants, analyzePoly, solidName, fmtNum, approx, isExact, shown, len2, fmtLen, triShown, P2 } from "@/lib/polynet";
import { josa } from "@/lib/cuboid";
import { v, V3 } from "@/lib/solid3d";
import { FoldView3D, ZoomBar } from "@/components/cuboid/views";
import { Card, Goal, Split, Pane, FoldControls, useFoldAngles, AXIS_COLOR } from "@/components/cuboid/ui";
import PolyNetView from "@/components/solid/PolyNetView";
import Scene3D, { Poly3, Line3, Label3, boxFaces, prismPolys, pyramidPolys } from "@/components/solid/Scene3D";

type Tab = "volume" | "surface" | "quiz";
let lastTab: Tab = "volume";
type Kind = "box" | "prism" | "pyramid";
const LAYER = ["#60a5fa", "#34d399", "#fbbf24", "#f472b6", "#a78bfa", "#fb923c", "#2dd4bf", "#f87171"];
const VIEW0 = { yaw: -0.6, pitch: 0.5 };
const C_BASE = "#bfdbfe";
const C_P1 = "#fbcfe8";
const C_P2 = "#bbf7d0";
const C_SIDE = "#fde68a";
const C_SLANT = "#7c3aed"; // 옆면 삼각형의 높이
// 슬라이더와 같은 색: 가로 빨강 · 세로 초록 · 높이 파랑
const DIM_COLOR = { a: AXIS_COLOR[0], b: AXIS_COLOR[2], h: AXIS_COLOR[1] };
const DIM_NAME = { a: "가로", b: "세로", h: "높이" };
const C_PICK = "#a7f3d0";
const KOR_N: Record<number, string> = { 3: "삼각형", 4: "사각형", 5: "오각형", 6: "육각형" };
const f1 = fmtNum;
const ap = (x: number) => `${approx(x)}${f1(x)}`;
// 어림한 값(밑넓이 등)으로 계산한 결과: 식과 답이 맞아 보이도록 보이는 값끼리 계산하고, 어림이 섞였으면 「약」
const apx = (x: number, exact: boolean) => `${exact ? "" : "약 "}${f1(Math.round(x * 100) / 100)}`;

// 값을 부드럽게 바꿔 가는 숫자 (쌓기나무 수, 물 높이)
function useTween(initial: number) {
  const [val, setVal] = useState(initial);
  const cur = useRef(initial);
  const raf = useRef(0);
  const [moving, setMoving] = useState(false);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  return {
    val,
    moving,
    set: (x: number) => {
      cancelAnimationFrame(raf.current);
      cur.current = x;
      setVal(x);
      setMoving(false);
    },
    go: (to: number, dur: number) => {
      cancelAnimationFrame(raf.current);
      const from = cur.current;
      const t0 = performance.now();
      setMoving(true);
      const step = (now: number) => {
        const u = Math.min(1, (now - t0) / (dur * 1000));
        cur.current = from + (to - from) * u;
        setVal(cur.current);
        if (u < 1) raf.current = requestAnimationFrame(step);
        else setMoving(false);
      };
      raf.current = requestAnimationFrame(step);
    },
  };
}

const edgesOf = (pts: V3[][]): Line3[] => {
  const seen = new Set<string>();
  const out: Line3[] = [];
  const k = (p: V3) => `${p.x.toFixed(3)},${p.y.toFixed(3)},${p.z.toFixed(3)}`;
  for (const P of pts)
    P.forEach((a, i) => {
      const b = P[(i + 1) % P.length];
      const key = [k(a), k(b)].sort().join("|");
      if (seen.has(key)) return;
      seen.add(key);
      out.push({ a, b, color: "#64748b", lw: 1.5, dash: [5, 4], under: true });
    });
  return out;
};
const shift = (P: V3[], dx: number): V3[] => P.map((p) => v(p.x + dx, p.y, p.z));
// 상자(가로 a → x, 세로 b → z, 높이 c → y)의 세 길이 이름표 — 돌려도 바깥 모서리에
function boxLabels(a: number, b: number, c: number, ta: string, tb: string, tc: string): Label3[] {
  return [
    { p: [v(a / 2, 0, 0), v(a / 2, 0, b)], prefer: "bottom", text: ta, color: AXIS_COLOR[0] },
    { p: [v(0, 0, b / 2), v(a, 0, b / 2)], prefer: "right", text: tb, color: AXIS_COLOR[2] },
    { p: [v(0, c / 2, 0), v(a, c / 2, 0), v(0, c / 2, b), v(a, c / 2, b)], prefer: "right", text: tc, color: AXIS_COLOR[1] },
  ];
}

export default function MeasureLab({ wide, kind, n, init }: { wide: boolean; kind: Kind; n: number; init?: { a: number; b: number; c: number } }) {
  const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(x)));
  const [A, setA] = useState(kind === "box" ? clamp(init?.a ?? 4, 1, 6) : kind === "prism" ? 2 : 3);
  const [B, setB] = useState(kind === "box" ? clamp(init?.b ?? 3, 1, 6) : 2);
  // 사각뿔은 밑변 3·높이 2 → 옆면 삼각형의 높이가 2.5로 딱 떨어져요
  const [C, setC] = useState(kind === "box" ? clamp(init?.c ?? 2, 1, 6) : kind === "prism" ? 4 : n === 4 ? 2 : 3);
  const [tab, setTabState] = useState<Tab>(lastTab); // 입체를 바꿔도 보던 탭(부피·겉넓이·문제)을 그대로
  const setTab = (t: Tab) => {
    lastTab = t;
    setTabState(t);
  };
  const [view, setView] = useState(VIEW0);
  const [zoom, setZoom] = useState(1);
  const def: SolidDef = kind === "box" ? { kind, n: 4, a: A, b: B, h: C } : { kind, n, a: A, b: A, h: C };
  const name = solidName(def);
  const m = useMemo(() => measures(def), [kind, n, A, B, C]); // eslint-disable-line react-hooks/exhaustive-deps
  const base = useMemo(() => basePolygon(def), [kind, n, A, B]); // eslint-disable-line react-hooks/exhaustive-deps
  const isCube = kind === "box" && A === B && B === C;

  const tabs = (
    <div className="mb-2.5 grid grid-cols-3 gap-1">
      {(
        [
          ["volume", "📦 부피"],
          ["surface", "🎁 겉넓이"],
          ["quiz", "✏️ 문제"],
        ] as [Tab, string][]
      ).map(([t, label]) => (
        <button
          key={t}
          onClick={() => setTab(t)}
          className={`rounded-xl px-1.5 py-2 text-[13px] font-extrabold transition ${tab === t ? "bg-indigo-600 text-white shadow" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
  const sliders = (
    <div className="mb-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
      <div className="mb-1 flex items-center justify-between">
        <span className="font-extrabold text-slate-600">📏 크기 (cm)</span>
        {kind === "box" && (
          <button
            onClick={() => (isCube ? (setB(Math.max(1, A - 1)), setC(Math.max(1, A - 2) || 1)) : (setB(A), setC(A)))}
            className={`rounded-lg px-2 py-0.5 text-[11px] font-bold ${isCube ? "bg-indigo-600 text-white" : "border border-slate-200 text-slate-500"}`}
          >
            정육면체 {isCube ? "ON" : "OFF"}
          </button>
        )}
      </div>
      {(kind === "box"
        ? ([
            ["가로", A, setA, AXIS_COLOR[0]],
            ["세로", B, setB, AXIS_COLOR[2]],
            ["높이", C, setC, AXIS_COLOR[1]],
          ] as const)
        : ([
            ["밑면 한 변", A, setA, "#475569"],
            ["높이", C, setC, AXIS_COLOR[1]],
          ] as const)
      ).map(([lbl, val, set, col]) => (
        <div key={lbl} className="mb-0.5 flex items-center gap-2">
          <span className="w-16 font-bold" style={{ color: col }}>
            {lbl}
          </span>
          <input
            type="range"
            min={1}
            max={kind !== "box" && lbl === "밑면 한 변" ? 5 : 6}
            value={val}
            onChange={(e) => {
              const x = parseInt(e.target.value);
              if (isCube) {
                setA(x);
                setB(x);
                setC(x);
              } else set(x);
            }}
            className="flex-1 accent-indigo-600"
          />
          <span className="w-6 text-right text-sm font-extrabold text-slate-800">{val}</span>
        </div>
      ))}
    </div>
  );

  const head = (
    <>
      <Goal>
        {tab === "volume" ? (
          <>
            <b>부피</b>는 입체가 차지하는 공간의 크기예요. {kind === "box" ? "쌓기나무(1 cm³)로 빈틈없이 채워 몇 개인지 세어 봐요." : kind === "prism" ? "밑면을 한 층씩 쌓아 올려 봐요." : "같은 밑면·높이의 각기둥에 물을 부어 비교해 봐요."}
          </>
        ) : tab === "surface" ? (
          <>
            <b>겉넓이</b>는 입체의 겉면 전체의 넓이 — 상자를 빈틈없이 감싸는 <b>포장지의 넓이</b>예요. 펼친 전개도의 넓이와 같아요.
          </>
        ) : (
          <>그림을 보고 {name}의 부피와 겉넓이를 구해요. 틀리면 풀이를 보여 줘요.</>
        )}
      </Goal>
      {tabs}
    </>
  );

  if (tab === "volume")
    return <VolumeView wide={wide} kind={kind} n={n} A={A} B={B} C={C} base={base} m={m} name={name} isCube={isCube} head={head} sliders={sliders} view={view} setView={setView} zoom={zoom} setZoom={setZoom} />;
  if (tab === "surface") return <SurfaceView wide={wide} def={def} name={name} m={m} isCube={isCube} head={head} sliders={sliders} />;
  return <QuizView wide={wide} kind={kind} n={n} name={name} head={head} />;
}

type M = ReturnType<typeof measures>;

// ================= 📦 부피 =================
function VolumeView(props: {
  wide: boolean;
  kind: Kind;
  n: number;
  A: number;
  B: number;
  C: number;
  base: { x: number; y: number }[];
  m: M;
  name: string;
  isCube: boolean;
  head: React.ReactNode;
  sliders: React.ReactNode;
  view: { yaw: number; pitch: number };
  setView: (x: { yaw: number; pitch: number }) => void;
  zoom: number;
  setZoom: (z: number) => void;
}) {
  const { kind, A, B, C, base, m, name } = props;
  const tw = useTween(0);
  const [big, setBig] = useState(false);
  useEffect(() => tw.set(0), [kind, A, B, C]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = (to: number) => {
    const diff = Math.abs(to - tw.val);
    if (kind === "box") tw.go(to, Math.max(0.5, Math.min(2.4, diff * 0.09)));
    else tw.go(to, Math.max(0.5, Math.min(2, diff * (kind === "pyramid" ? 0.9 : 0.45))));
  };
  const k = kind === "box" ? Math.floor(tw.val + 1e-6) : tw.val;

  const scene = useMemo(() => {
    const polys: Poly3[] = [];
    let lines: Line3[] = [];
    const labels: Label3[] = [];
    let fit: V3[] = [];
    if (kind === "box") {
      // 앞쪽 줄부터, 왼쪽부터 한 줄 → 한 층 → 위층
      const idxOf = (x: number, y: number, z: number) => y * A * B + (B - 1 - z) * A + x;
      const filled = (x: number, y: number, z: number) => x >= 0 && y >= 0 && z >= 0 && x < A && y < C && z < B && idxOf(x, y, z) < k;
      for (let y = 0; y < C; y++)
        for (let z = 0; z < B; z++)
          for (let x = 0; x < A; x++) {
            if (!filled(x, y, z)) continue;
            const F = boxFaces(x, y, z, x + 1, y + 1, z + 1);
            const col = LAYER[y % LAYER.length];
            const nb: [keyof typeof F, number, number, number][] = [
              ["bottom", x, y - 1, z],
              ["top", x, y + 1, z],
              ["back", x, y, z - 1],
              ["front", x, y, z + 1],
              ["left", x - 1, y, z],
              ["right", x + 1, y, z],
            ];
            for (const [f, nx, ny, nz] of nb) if (!filled(nx, ny, nz)) polys.push({ pts: F[f], fill: col, cull: true, stroke: "rgba(15,23,42,0.5)" });
          }
      const O = boxFaces(0, 0, 0, A, C, B);
      lines = edgesOf(Object.values(O));
      fit = Object.values(O).flat();
      labels.push(...boxLabels(A, B, C, `가로 ${A}cm`, `세로 ${B}cm`, `높이 ${C}cm`));
      if (k >= 1 && k <= A) labels.push({ p: v(0.5, 1, B - 0.5), text: "1cm³", color: "#ffffff", bg: "#1e293b", push: 26 });
    } else if (kind === "prism") {
      for (let i = 0; i < Math.ceil(k - 1e-6); i++) {
        const y1 = Math.min(i + 1, k);
        prismPolys(base, i, y1).forEach((pts) => polys.push({ pts, fill: LAYER[i % LAYER.length], cull: true, stroke: "rgba(15,23,42,0.5)" }));
      }
      const O = prismPolys(base, 0, C);
      lines = edgesOf(O);
      fit = O.flat();
      labels.push({ p: base.map((q) => v(q.x, C / 2, q.y)), prefer: "right", text: `높이 ${C}cm`, color: AXIS_COLOR[1] });
      labels.push({ p: base.map((q) => v(q.x, 0, q.y)), prefer: "bottom", text: `밑넓이 ${ap(m.baseArea)}cm²`, color: "#1d4ed8", push: 24 });
    } else {
      const R = Math.max(...base.map((p) => Math.hypot(p.x, p.y)));
      const d = R + 0.7;
      const pyr = pyramidPolys(base, C).map((P) => shift(P, -d));
      pyr.forEach((pts) => polys.push({ pts, fill: "#38bdf8", alpha: 0.55, stroke: "#0369a1", lw: 1.5 }));
      const box = prismPolys(base, 0, C).map((P) => shift(P, d));
      box.forEach((pts) => polys.push({ pts, fill: "#e2e8f0", alpha: 0.12, stroke: "#475569", lw: 1.5 }));
      const wl = (k / 3) * C;
      if (wl > 0.001) prismPolys(base, 0, wl).forEach((pts) => polys.push({ pts: shift(pts, d), fill: "#38bdf8", alpha: 0.5, stroke: "rgba(3,105,161,0.6)" }));
      lines = [{ a: v(-d, C, 0), b: v(-d, 0, 0), color: AXIS_COLOR[1], lw: 2, dash: [4, 4] }];
      fit = [...pyr.flat(), ...box.flat()];
      labels.push({ p: v(-d, C, 0), text: "각뿔", color: "#0369a1", push: 22 });
      labels.push({ p: v(d, C, 0), text: "각기둥", color: "#475569", push: 22 });
      labels.push({ p: v(-d, C / 2, 0), text: `높이 ${C}cm`, color: AXIS_COLOR[1], push: 0 });
    }
    return { polys, lines, labels, fit };
  }, [kind, A, B, C, k, base, m.baseArea]);

  // ---------- 설명 ----------
  let panel: React.ReactNode;
  if (kind === "box") {
    const AB = A * B;
    const V = AB * C;
    const step = (on: boolean, children: React.ReactNode) => (
      <div className={`flex items-center gap-2 rounded-lg px-2 py-1 transition ${on ? "bg-white font-bold text-slate-800" : "text-slate-400"}`}>
        <span>{on ? "✅" : "⬜"}</span>
        <span>{children}</span>
      </div>
    );
    panel = (
      <>
        <div className="mb-2 grid grid-cols-3 gap-1">
          {(
            [
              ["① 한 줄", A],
              ["② 한 층", AB],
              ["③ 가득", V],
            ] as const
          ).map(([lbl, to]) => (
            <button key={lbl} onClick={() => go(to)} disabled={tw.moving} className="rounded-xl bg-indigo-600 px-1 py-2 text-[12px] font-extrabold text-white shadow disabled:opacity-50">
              {lbl} 채우기
            </button>
          ))}
        </div>
        <div className="mb-2 flex items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50/60 px-3 py-1.5">
          <input type="range" min={0} max={V} value={k} onChange={(e) => tw.set(parseInt(e.target.value))} className="min-w-0 flex-1 accent-indigo-600" aria-label="쌓기나무 수" />
          <span className="whitespace-nowrap text-sm font-extrabold text-indigo-700">
            {k}개 = {k}cm³
          </span>
          <button onClick={() => tw.set(0)} className="text-[11px] font-bold text-slate-400 underline">
            비우기
          </button>
        </div>
        <Card tone="sky" title="🧊 몇 개일까? 차례로 세어 봐요">
          <div className="space-y-0.5 text-[13px]">
            {step(k >= A, <>가로 한 줄 → 쌓기나무 <b style={{ color: AXIS_COLOR[0] }}>{A}</b>개</>)}
            {step(
              k >= AB,
              <>
                세로로 <b style={{ color: AXIS_COLOR[2] }}>{B}</b>줄 → 한 층에 {A} × {B} = <b>{AB}</b>개
              </>
            )}
            {step(
              k >= V,
              <>
                높이만큼 <b style={{ color: AXIS_COLOR[1] }}>{C}</b>층 → {AB} × {C} = <b>{V}</b>개
              </>
            )}
          </div>
        </Card>
        <Card tone={k >= V ? "emerald" : "slate"} title={`📐 ${props.isCube ? "정육면체" : "직육면체"}의 부피`}>
          {props.isCube ? (
            <>
              <b>한 모서리 × 한 모서리 × 한 모서리</b>
              <div className="mt-0.5 text-base font-extrabold text-slate-800">
                {A} × {A} × {A} = {V} cm³
              </div>
            </>
          ) : (
            <>
              <b>
                <span style={{ color: AXIS_COLOR[0] }}>가로</span> × <span style={{ color: AXIS_COLOR[2] }}>세로</span> × <span style={{ color: AXIS_COLOR[1] }}>높이</span>
              </b>{" "}
              <span className="text-[12px] text-slate-500">(= 한 층의 개수 × 층수)</span>
              <div className="mt-0.5 text-base font-extrabold text-slate-800">
                {A} × {B} × {C} = {V} cm³
              </div>
            </>
          )}
          <div className="mt-1 text-[12px] text-slate-500">가로 × 세로는 밑면의 넓이(밑넓이)예요 → 부피 = 밑넓이 × 높이</div>
        </Card>
        <Card tone="amber" title="📏 부피의 단위">
          <b>1 cm³</b>(1 세제곱센티미터): 한 모서리가 1cm인 정육면체의 부피 — 쌓기나무 1개
          <button onClick={() => setBig((x) => !x)} className="mt-1 block text-[12px] font-bold text-amber-700 underline">
            {big ? "▲ 접기" : "▼ 더 큰 단위 1 m³는?"}
          </button>
          {big && (
            <div className="mt-1 text-[12px]">
              <b>1 m³</b>: 한 모서리가 1m(=100cm)인 정육면체의 부피
              <br />= 100 × 100 × 100 = <b>1000000 cm³</b> (백만 cm³)
              <br />
              <span className="text-slate-500">쌓기나무가 한 줄에 100개, 한 층에 10000개, 100층!</span>
            </div>
          )}
        </Card>
      </>
    );
  } else if (kind === "prism") {
    const layers = Math.round(k * 10) / 10;
    panel = (
      <>
        <div className="mb-2 grid grid-cols-3 gap-1">
          <button onClick={() => go(Math.min(C, Math.floor(k + 1e-6) + 1))} disabled={tw.moving || k >= C} className="rounded-xl bg-indigo-600 px-1 py-2 text-[12px] font-extrabold text-white shadow disabled:opacity-50">
            한 층 쌓기 +1
          </button>
          <button onClick={() => go(C)} disabled={tw.moving || k >= C} className="rounded-xl bg-indigo-600 px-1 py-2 text-[12px] font-extrabold text-white shadow disabled:opacity-50">
            끝까지 쌓기
          </button>
          <button onClick={() => tw.set(0)} className="rounded-xl border border-slate-200 bg-white px-1 py-2 text-[12px] font-extrabold text-slate-600">
            ↺ 비우기
          </button>
        </div>
        <Card tone="sky" title="🥞 밑면을 한 층씩 쌓아요">
          두께 1cm로 자른 한 층의 부피 = 밑넓이 × 1 = <b>{ap(m.baseArea)} cm³</b>
          <div className="mt-1">
            지금 <b>{f1(layers)}층</b> → {ap(m.baseArea)} × {f1(layers)} = <b>{apx(shown(m.baseArea) * layers, isExact(m.baseArea))} cm³</b>
          </div>
        </Card>
        <Card tone={k >= C ? "emerald" : "slate"} title="📐 각기둥의 부피">
          <b>밑넓이 × 높이</b> <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">중학교 미리보기</span>
          <div className="mt-0.5 text-base font-extrabold text-slate-800">
            {ap(m.baseArea)} × {C} = {apx(shown(m.baseArea) * C, isExact(m.baseArea))} cm³
          </div>
          <div className="mt-1 text-[12px] text-slate-500">
            직육면체도 기둥이에요: 가로 × 세로(밑넓이) × 높이. 밑면이 정{KOR_N[props.n]}인 {name}의 밑넓이는 {ap(m.baseArea)} cm²예요.
          </div>
        </Card>
      </>
    );
  } else {
    const pours = Math.round(k * 100) / 100;
    const done = Math.floor(pours + 1e-6);
    panel = (
      <>
        <div className="mb-2 grid grid-cols-3 gap-1">
          <button onClick={() => go(Math.min(3, done + 1))} disabled={tw.moving || done >= 3} className="col-span-2 rounded-xl bg-sky-600 px-1 py-2 text-[13px] font-extrabold text-white shadow disabled:opacity-50">
            🫗 각뿔로 물 붓기 ({done}/3)
          </button>
          <button onClick={() => tw.set(0)} className="rounded-xl border border-slate-200 bg-white px-1 py-2 text-[12px] font-extrabold text-slate-600">
            ↺ 비우기
          </button>
        </div>
        <Card tone={done >= 3 ? "emerald" : "sky"} title="💧 몇 번 부으면 가득 찰까?">
          {done === 0 && <>각뿔과 각기둥은 밑면과 높이가 같아요. 각뿔에 물을 가득 담아 각기둥에 부으면 몇 번 만에 가득 찰까요? 먼저 예상해 보세요!</>}
          {done === 1 && <>한 번 부으니 각기둥의 <b>3분의 1</b>만큼 찼어요.</>}
          {done === 2 && <>두 번 → <b>3분의 2</b>. 한 번 더 부으면?</>}
          {done >= 3 && (
            <>
              🎉 <b>세 번</b> 만에 가득 찼어요! 각뿔의 부피는 밑면·높이가 같은 각기둥의 <b>3분의 1</b>이에요.
            </>
          )}
        </Card>
        <Card tone={done >= 3 ? "emerald" : "slate"} title="📐 각뿔의 부피">
          <b>밑넓이 × 높이 ÷ 3</b> <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-bold text-violet-700">중학교 미리보기</span>
          <div className="mt-0.5 text-base font-extrabold text-slate-800">
            {ap(m.baseArea)} × {C} ÷ 3 = {apx((shown(m.baseArea) * C) / 3, isExact(m.baseArea) && isExact((m.baseArea * C) / 3))} cm³
          </div>
          <div className="mt-1 text-[12px] text-slate-500">각기둥의 부피 {apx(shown(m.baseArea) * C, isExact(m.baseArea))} cm³의 3분의 1</div>
        </Card>
      </>
    );
  }

  return (
    <Split
      wide={props.wide}
      a={
        <Pane title={`📦 ${name}의 부피`} hint="끌면 돌아가요 · 두 손가락·휠로 크게">
          <Scene3D {...scene} yaw={props.view.yaw} pitch={props.view.pitch} onView={(yaw, pitch) => props.setView({ yaw, pitch })} zoom={props.zoom} onZoom={props.setZoom} />
          <ZoomBar zoom={props.zoom} set={props.setZoom} />
        </Pane>
      }
      panel={
        <>
          {props.head}
          {props.sliders}
          {panel}
        </>
      }
    />
  );
}

// ================= 🎁 겉넓이 =================
type Method = "all" | "pairs" | "sides";
function SurfaceView(props: { wide: boolean; def: SolidDef; name: string; m: M; isCube: boolean; head: React.ReactNode; sliders: React.ReactNode }) {
  const { def, m, name } = props;
  const kind = def.kind;
  const variants = useMemo(() => validVariants(def), [def.kind, def.n, def.a, def.b, def.h]); // eslint-disable-line react-hooks/exhaustive-deps
  const [vi, setVi] = useState(0);
  const cur = variants[vi % variants.length];
  const info = useMemo(() => analyzePoly(cur.net), [cur]);
  const N = info.faceCorner.length;
  const [method, setMethod] = useState<Method>(kind === "box" ? "pairs" : "sides");
  const [picked, setPicked] = useState<number[]>([]);
  const [z2, setZ2] = useState(1);
  const [z3, setZ3] = useState(1);
  const [fv, setFv] = useState({ yaw: -0.55, pitch: 0.7 });
  const fold = useFoldAngles(`${def.kind}${def.n}${def.a}${def.b}${def.h}${vi}`, N);
  useEffect(() => setPicked([]), [info]);
  const nonRoot = fold.ang.filter((_, i) => info.net.faces[i].parent >= 0);
  const tMin = nonRoot.length ? Math.min(...nonRoot) : 0;

  const role = (fi: number) => info.net.faces[fi].role;
  const sideIdx = (fi: number) => (kind === "pyramid" ? fi - 1 : fi - 2);
  const edge = (fi: number, k: number) => {
    const c = info.faceCorner[fi];
    const p = info.pts[c[k]];
    const q = info.pts[c[(k + 1) % c.length]];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  const triBase = kind !== "box" && def.n === 3; // 밑면이 정삼각형
  // 화면에 보이는 넓이 (식과 합이 맞게) — 삼각형은 적힌 높이로 계산한 값
  const area = info.area.map((x, fi) => {
    const r = info.net.faces[fi].role;
    if (kind === "pyramid" && r === "side") return triShown(def.a, m.slant);
    if (triBase && r !== "side") return triShown(def.a, m.baseH);
    return shown(x);
  });
  const triA = kind === "pyramid" ? `${approx(m.triArea)}${f1(triShown(def.a, m.slant))}` : "";
  const exact = info.area.every(isExact);
  const S = Math.round(area.reduce((s, x) => s + x, 0) * 100) / 100;
  // 면마다 넓이 식 — 삼각형도 직사각형처럼 「밑변 × 높이 ÷ 2」
  const faceLabel = info.faceCorner.map((c, fi) => {
    if (kind === "box" || (kind === "prism" && role(fi) === "side")) return `${f1(edge(fi, 0))}×${f1(edge(fi, 1))}\n=${f1(area[fi])}`;
    const A = `${approx(info.area[fi])}${f1(area[fi])}`; // 어림한 넓이에는 「약」
    if (kind === "pyramid" && role(fi) === "side") return `${def.a}×${len2(m.slant)}÷2\n=${A}`;
    if (triBase) return `${def.a}×${len2(m.baseH)}÷2\n=${A}`;
    return `밑면\n${A}`;
  });
  // 넓이를 구하는 데 필요한 삼각형의 높이를 전개도에 그려요 (같은 삼각형은 하나에만)
  const heights = useMemo(() => {
    const P = (i: number) => info.pts[i];
    const footOf = (t: P2, a: P2, b: P2) => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const k = ((t.x - a.x) * dx + (t.y - a.y) * dy) / (dx * dx + dy * dy);
      return { x: a.x + dx * k, y: a.y + dy * k };
    };
    const out: { top: P2; foot: P2; label: string; color: string; base?: string }[] = [];
    const isHinge = (i: number, j: number) => info.hinges.some((e) => (e.p === i && e.q === j) || (e.p === j && e.q === i));
    // 밑변이 접는 선이면 길이가 안 적혀 있어요 → 밑변 길이도 함께
    const baseOf = (i: number, j: number) => (isHinge(i, j) ? `${def.a}` : undefined);
    let used: [number, number] | null = null;
    if (kind === "pyramid") {
      // 화면 맨 위에 있는 옆면 삼각형: 각뿔의 꼭짓점 → 밑면과 닿는 변
      const cy = (fi: number) => info.faceCorner[fi].reduce((s2, i) => s2 + P(i).y, 0) / info.faceCorner[fi].length;
      const sideF = info.faceCorner.map((_, fi) => fi).filter((fi) => info.net.faces[fi].role === "side");
      const fi = sideF.reduce((b, f) => (cy(f) < cy(b) ? f : b), sideF[0]);
      const c = info.faceCorner[fi];
      const k = c.findIndex((i) => info.solidVert[i] === def.n);
      if (k >= 0) {
        const t = P(c[k]);
        const [i, j] = [c[(k + 1) % 3], c[(k + 2) % 3]];
        used = [i, j];
        out.push({ top: t, foot: footOf(t, P(i), P(j)), label: `높이 ${fmtLen(m.slant)}`, color: C_SLANT, base: baseOf(i, j) });
      }
    }
    if (triBase) {
      // 아래 밑면: 화면에서 가장 눕혀진 변을 밑변으로
      const c = info.faceCorner[0];
      let kb = 0;
      let best = Infinity;
      for (let k = 0; k < 3; k++) {
        const [i, j] = [c[k], c[(k + 1) % 3]];
        if (used && ((used[0] === i && used[1] === j) || (used[0] === j && used[1] === i))) continue; // 옆면의 높이와 같은 변이면 겹쳐요
        const a = P(i);
        const b = P(j);
        const tilt = Math.abs(b.y - a.y) / (Math.hypot(b.x - a.x, b.y - a.y) || 1);
        if (tilt < best - 1e-6) {
          best = tilt;
          kb = k;
        }
      }
      const t = P(c[(kb + 2) % 3]);
      out.push({ top: t, foot: footOf(t, P(c[kb]), P(c[(kb + 1) % 3])), label: `높이 ${fmtLen(m.baseH)}`, color: "#1d4ed8", base: baseOf(c[kb], c[(kb + 1) % 3]) });
    }
    return out;
  }, [info, kind, triBase, def.n, def.a, m.slant, m.baseH]);
  // 자른 모서리를 가로·세로·높이 색으로 — 각 길이마다 한 곳에는 이름도 (넓이 식의 숫자가 어느 길이인지)
  const cutTag = useMemo(() => {
    if (kind === "pyramid") return undefined;
    const nb = kind === "box" ? 4 : def.n;
    const axisOf = (p: number, q: number): "a" | "b" | "h" | null => {
      const s = info.solidVert[p];
      const t = info.solidVert[q];
      if (Math.abs(s - t) === nb) return "h"; // 아래 밑면의 꼭짓점 ↔ 바로 위 꼭짓점
      if (kind !== "box") return null;
      const [i, j] = [s % nb, t % nb].sort((x, y) => x - y);
      const k = i === 0 && j === nb - 1 ? nb - 1 : i; // 밑면의 k번째 변 (짝수 = 가로, 홀수 = 세로)
      return k % 2 === 0 ? "a" : "b";
    };
    const mid = (e: { p: number; q: number }) => ({ x: (info.pts[e.p].x + info.pts[e.q].x) / 2, y: (info.pts[e.p].y + info.pts[e.q].y) / 2 });
    const ax = info.cuts.map((e) => axisOf(e.p, e.q));
    const tags: ({ color: string; name?: string } | null)[] = ax.map((k) => (k ? { color: DIM_COLOR[k] } : null));
    // 높이: 옆면 띠의 왼쪽 끝 · 가로·세로: 위쪽 밑면
    const pick = (k: "a" | "b" | "h", score: (i: number) => number) => {
      const c = ax.map((x, i) => (x === k ? i : -1)).filter((i) => i >= 0);
      if (!c.length) return;
      const best = c.reduce((b, i) => (score(i) < score(b) - 1e-9 ? i : b), c[0]);
      tags[best] = { color: DIM_COLOR[k], name: DIM_NAME[k] };
    };
    pick("h", (i) => mid(info.cuts[i]).x * 100 + mid(info.cuts[i]).y);
    const onBase = (i: number) => (info.net.faces[info.cuts[i].fi].role === "side" ? 1e6 : 0);
    pick("a", (i) => onBase(i) + mid(info.cuts[i]).y * 100 + mid(info.cuts[i]).x);
    pick("b", (i) => onBase(i) + mid(info.cuts[i]).y * 100 + mid(info.cuts[i]).x);
    return tags;
  }, [info, kind, def.n]);
  // 밑넓이를 구하는 식
  const baseHow =
    kind === "box"
      ? null
      : def.n === 4
        ? `밑면(정사각형) = ${def.a} × ${def.a} = ${def.a * def.a}cm²`
        : triBase
          ? `밑면(정삼각형) = 밑변 × 높이 ÷ 2 = ${def.a} × ${len2(m.baseH)} ÷ 2 = ${ap(m.baseArea)}cm²`
          : `밑면(정${KOR_N[def.n]})의 넓이 ${ap(m.baseArea)}cm²는 계산해 두었어요 — 구하는 방법은 중학교에서 배워요.`;
  const fill: (string | null)[] = info.faceCorner.map((_, fi) => {
    if (method === "all") return picked.includes(fi) ? C_PICK : null;
    if (role(fi) !== "side") return C_BASE;
    if (method === "pairs") return sideIdx(fi) % 2 === 0 ? C_P1 : C_P2;
    return C_SIDE;
  });
  const mark = info.faceCorner.map((_, fi) => (method === "all" && picked.includes(fi) ? "✓" : null));
  const sides = info.faceCorner.map((_, fi) => fi).filter((fi) => role(fi) === "side");
  // 각기둥·직육면체 전개도는 옆면이 한 줄로 이어져 있어요 → 옆면 전체를 큰 직사각형 틀로
  const frame =
    method === "sides" && kind !== "pyramid"
      ? { faces: sides, color: "#d97706", label: `옆면 전체: 둘레 ${f1(m.perim)} × 높이 ${def.h} = ${f1(m.sideArea)}` }
      : null;

  const sum = picked.reduce((s, fi) => s + area[fi], 0);
  let formula: React.ReactNode = null;
  if (kind === "box") {
    const [a, b, c] = [def.a, def.b, def.h];
    const AB = a * b;
    const AC = a * c;
    const BC = b * c;
    if (method === "all")
      formula = (
        <>
          <b>여섯 면의 넓이를 모두 더해요</b>
          <div className="mt-0.5 font-extrabold text-slate-800">
            {AB} + {AB} + {AC} + {AC} + {BC} + {BC} = {S} cm²
          </div>
        </>
      );
    else if (method === "pairs")
      formula = (
        <>
          <b>합동인 면이 3쌍 → 한 쌍씩 더해서 × 2</b>
          <div className="mt-0.5 font-extrabold text-slate-800">
            (<span className="rounded bg-blue-100 px-1">{AB}</span> + <span className="rounded bg-pink-100 px-1">{AC}</span> + <span className="rounded bg-green-100 px-1">{BC}</span>) × 2 = {S} cm²
          </div>
          <div className="mt-1 text-[12px] text-slate-500">같은 색 면끼리 모양과 크기가 같아요. 접어 보면 서로 마주 봐요.</div>
          <div className="mt-1 text-[12px] text-slate-500">
            전개도의 길이는 <b style={{ color: DIM_COLOR.a }}>가로</b> · <b style={{ color: DIM_COLOR.b }}>세로</b> · <b style={{ color: DIM_COLOR.h }}>높이</b> 색으로 적었어요.
          </div>
        </>
      );
    else
      formula = (
        <>
          <b>두 밑면 + 옆면(밑면의 둘레 × 높이)</b>
          <div className="mt-0.5 font-extrabold text-slate-800">
            {AB} × 2 + ({a} + {b} + {a} + {b}) × {c} = {AB * 2} + {m.sideArea} = {S} cm²
          </div>
          <div className="mt-1 text-[12px] text-slate-500">
            옆면 4개를 이어 붙이면 가로가 밑면의 둘레({m.perim}cm), 세로가 <b style={{ color: DIM_COLOR.h }}>높이({c}cm)</b>인 큰 직사각형이 돼요.
          </div>
        </>
      );
  } else if (kind === "prism") {
    if (method === "all")
      formula = (
        <>
          <b>밑면 2개 + 옆면 {def.n}개를 모두 더해요</b>
          <div className="mt-0.5 font-extrabold text-slate-800">
            {ap(m.baseArea)} × 2 + {def.a * def.h} × {def.n} = {apx(S, exact)} cm²
          </div>
          <div className="mt-1 text-[12px] text-slate-500">{baseHow}</div>
        </>
      );
    else
      formula = (
        <>
          <b>밑넓이 × 2 + 옆넓이(밑면의 둘레 × 높이)</b>
          <div className="mt-0.5 font-extrabold text-slate-800">
            {ap(m.baseArea)} × 2 + {f1(m.perim)} × {def.h} = {apx(S, exact)} cm²
          </div>
          <div className="mt-1 text-[12px] text-slate-500">옆면 {def.n}개를 이으면 가로가 밑면의 둘레({f1(m.perim)}cm), 세로가 높이인 큰 직사각형!</div>
          <div className="mt-1 text-[12px] text-slate-500">{baseHow}</div>
        </>
      );
  } else {
    formula = (
      <>
        <b>밑넓이 + 옆면(삼각형) {def.n}개</b>
        <div className="mt-0.5 font-extrabold text-slate-800">
          {ap(m.baseArea)} + {triA} × {def.n} = {apx(S, exact)} cm²
        </div>
        <div className="mt-1 text-[12px] text-slate-600">
          옆면은 모두 합동인 이등변삼각형 — 밑변 {def.a}cm, <b style={{ color: C_SLANT }}>높이 {fmtLen(m.slant)}cm</b> → 한 개의 넓이 {def.a} × {len2(m.slant)} ÷ 2 = {triA}cm²
        </div>
        <div className="mt-1 text-[12px] text-slate-500">{baseHow}</div>
        <div className="mt-1.5 rounded-lg bg-violet-50 px-2 py-1 text-[12px] text-violet-800">
          ⚠️ <b>옆면 삼각형의 높이 {fmtLen(m.slant)}cm</b>는 <b>각뿔의 높이 {def.h}cm</b>와 달라요. 각뿔의 높이는 꼭짓점에서 밑면까지 곧게 내린 길이(부피에 써요), 옆면 삼각형의 높이는 삼각형 안에서 밑변까지의 길이(겉넓이에 써요)예요.
        </div>
      </>
    );
  }
  const methods: [Method, string][] =
    kind === "box"
      ? [
          ["pairs", "🎨 3쌍 × 2"],
          ["sides", "🟨 밑면+옆면"],
          ["all", "👆 하나씩 더하기"],
        ]
      : kind === "prism"
        ? [
            ["sides", "🟨 밑면+옆면"],
            ["all", "👆 하나씩 더하기"],
          ]
        : [
            ["sides", "🔺 밑면+옆면"],
            ["all", "👆 하나씩 더하기"],
          ];

  return (
    <Split
      wide={props.wide}
      sideOnPhone
      a={
        <Pane title="📄 전개도 (면마다 넓이)" hint={method === "all" ? "면을 눌러 넓이를 더해요" : "끌면 옮겨져요"}>
          <PolyNetView
            info={info}
            faceLabel={faceLabel}
            faceFill={fill}
            faceMark={mark}
            lengths="exact"
            frame={frame}
            heights={heights}
            cutTag={cutTag}
            onPick={(p) => {
              if (!p || p.kind !== "face") return;
              setMethod("all");
              setPicked((s) => (method !== "all" ? [p.i] : s.includes(p.i) ? s.filter((x) => x !== p.i) : [...s, p.i]));
            }}
            pickFacesOnly
            zoom={z2}
            onZoom={setZ2}
          />
          <ZoomBar zoom={z2} set={setZ2} />
        </Pane>
      }
      b={
        <Pane title="🎁 접어서 포장해 보기" hint="끌면 돌아가요">
          <FoldView3D poly={info.net} t={fold.ang} yaw={fv.yaw} pitch={fv.pitch} onView={(yaw, pitch) => setFv({ yaw, pitch })} faceFill={fill} faceName={area.map((x) => f1(x))} zoom={z3} onZoom={setZ3} />
          <ZoomBar zoom={z3} set={setZ3} />
        </Pane>
      }
      panel={
        <>
          {props.head}
          {props.sliders}
          <div className="mb-2 flex flex-wrap gap-1">
            {methods.map(([k, label]) => (
              <button
                key={k}
                onClick={() => (setMethod(k), setPicked([]))}
                className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${method === k ? "bg-amber-500 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
          {method === "all" ? (
            <Card tone={picked.length === N ? "emerald" : "sky"} title={`👆 면을 눌러 넓이를 더해요 (${picked.length}/${N})`}>
              {picked.length === 0 ? (
                <>전개도의 면을 하나씩 눌러 보세요. 누른 면의 넓이가 더해져요.</>
              ) : (
                <div className="font-extrabold text-slate-800">
                  {picked.map((fi) => f1(area[fi])).join(" + ")} = {apx(sum, picked.every((fi) => isExact(info.area[fi])))}
                </div>
              )}
              {picked.length === N ? (
                <div className="mt-1 font-bold text-emerald-700">
                  🎉 모든 면을 더했어요! {name}의 겉넓이 = {apx(S, exact)} cm²
                </div>
              ) : (
                picked.length > 0 && <div className="mt-1 text-[12px] text-slate-500">남은 면 {N - picked.length}개</div>
              )}
              <div className="mt-1.5 flex gap-2 text-[12px] font-bold">
                <button onClick={() => setPicked(info.faceCorner.map((_, i) => i))} className="text-indigo-600 underline">
                  모두 더하기
                </button>
                <button onClick={() => setPicked([])} className="text-slate-400 underline">
                  다시
                </button>
              </div>
            </Card>
          ) : null}
          <Card tone="emerald" title={`🎁 ${name}의 겉넓이`}>
            {formula}
          </Card>
          <FoldControls t={tMin} setT={(x) => fold.setAll(x)} play={(d) => fold.playAll(d > 0 ? 1 : 0)} playing={fold.moving} labels={["펴기", "포장하기"]} />
          {variants.length > 1 && (
            <button onClick={() => setVi((x) => (x + 1) % variants.length)} className="mb-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50">
              🔄 다른 모양의 전개도로 보기 ({(vi % variants.length) + 1}/{variants.length})
            </button>
          )}
          <Card tone="amber">
            💡 전개도 모양이 달라도 면은 그대로라서 <b>겉넓이는 같아요</b>.{kind !== "box" && <> 밑넓이처럼 정확히 구하기 어려운 값은 「약」을 붙여 소수 첫째 자리까지 나타냈어요.</>}
          </Card>
        </>
      }
    />
  );
}

// ================= ✏️ 문제 =================
type Fig =
  | { kind: "box"; a: number; b: number; c: number; unit: string; hide?: "c"; cube?: boolean }
  | { kind: "prism" | "pyramid"; n: number; side: number; h: number; baseText: string; hText: string; slant?: string };
type Q = { text: string; answer: number; unit: string; solve: string; fig: Fig };
const rnd = (lo: number, hi: number) => lo + Math.floor(Math.random() * (hi - lo + 1));
const pick = <T,>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];

function makeQ(kind: Kind, n: number, name: string): Q {
  if (kind === "box") {
    const t = pick(["vol", "vol", "surf", "surf", "cubeV", "cubeS", "height", "m3", "edge"]);
    const a = rnd(2, 9);
    const b = rnd(2, 8);
    const c = rnd(2, 7);
    const s = rnd(2, 10);
    if (t === "vol") return { text: `가로 ${a}cm, 세로 ${b}cm, 높이 ${c}cm인 직육면체의 부피는 몇 cm³일까요?`, answer: a * b * c, unit: "cm³", solve: `가로 × 세로 × 높이 = ${a} × ${b} × ${c} = ${a * b * c}`, fig: { kind: "box", a, b, c, unit: "cm" } };
    if (t === "surf")
      return {
        text: `가로 ${a}cm, 세로 ${b}cm, 높이 ${c}cm인 직육면체의 겉넓이는 몇 cm²일까요?`,
        answer: 2 * (a * b + b * c + a * c),
        unit: "cm²",
        solve: `(${a}×${b} + ${a}×${c} + ${b}×${c}) × 2 = (${a * b} + ${a * c} + ${b * c}) × 2 = ${2 * (a * b + b * c + a * c)}`,
        fig: { kind: "box", a, b, c, unit: "cm" },
      };
    if (t === "cubeV") return { text: `한 모서리가 ${s}cm인 정육면체의 부피는 몇 cm³일까요?`, answer: s ** 3, unit: "cm³", solve: `한 모서리 × 한 모서리 × 한 모서리 = ${s} × ${s} × ${s} = ${s ** 3}`, fig: { kind: "box", a: s, b: s, c: s, unit: "cm", cube: true } };
    if (t === "cubeS") return { text: `한 모서리가 ${s}cm인 정육면체의 겉넓이는 몇 cm²일까요?`, answer: 6 * s * s, unit: "cm²", solve: `한 면의 넓이 × 6 = ${s} × ${s} × 6 = ${6 * s * s}`, fig: { kind: "box", a: s, b: s, c: s, unit: "cm", cube: true } };
    if (t === "height")
      return { text: `부피가 ${a * b * c}cm³이고 가로 ${a}cm, 세로 ${b}cm인 직육면체의 높이는 몇 cm일까요?`, answer: c, unit: "cm", solve: `부피 ÷ (가로 × 세로) = ${a * b * c} ÷ ${a * b} = ${c}`, fig: { kind: "box", a, b, c, unit: "cm", hide: "c" } };
    if (t === "edge") {
      const e = rnd(2, 9);
      return { text: `겉넓이가 ${6 * e * e}cm²인 정육면체의 한 모서리는 몇 cm일까요?`, answer: e, unit: "cm", solve: `한 면의 넓이 = ${6 * e * e} ÷ 6 = ${e * e} → ${e} × ${e} = ${e * e} 이므로 ${e}cm`, fig: { kind: "box", a: e, b: e, c: e, unit: "cm", cube: true, hide: "c" } };
    }
    const x = rnd(1, 4);
    const y = rnd(1, 3);
    const z = rnd(1, 3);
    if (Math.random() < 0.5) return { text: `가로 ${x}m, 세로 ${y}m, 높이 ${z}m인 직육면체의 부피는 몇 m³일까요?`, answer: x * y * z, unit: "m³", solve: `${x} × ${y} × ${z} = ${x * y * z} (m³)`, fig: { kind: "box", a: x, b: y, c: z, unit: "m" } };
    return { text: `${x * y * z} m³는 몇 cm³일까요?`, answer: x * y * z * 1000000, unit: "cm³", solve: `1 m³ = 1000000 cm³ 이므로 ${x * y * z} × 1000000 = ${x * y * z * 1000000}`, fig: { kind: "box", a: x, b: y, c: z, unit: "m" } };
  }
  const side = rnd(2, 6);
  const h = rnd(3, 9);
  const shape = josa(`밑면이 정${KOR_N[n]}인 ${name}`, "이", "가");
  if (kind === "prism") {
    const Bv = Math.round(measures({ kind, n, a: side, b: side, h }).baseArea * 10) / 10;
    const P = n * side;
    const t = pick(["vol", "surf", "side"]);
    const fig: Fig = { kind, n, side, h, baseText: `밑넓이 ${f1(Bv)}cm²`, hText: `높이 ${h}cm` };
    if (t === "vol") return { text: `밑넓이가 ${f1(Bv)}cm², 높이가 ${h}cm인 ${name}의 부피는 몇 cm³일까요?`, answer: Bv * h, unit: "cm³", solve: `밑넓이 × 높이 = ${f1(Bv)} × ${h} = ${f1(Bv * h)}`, fig };
    if (t === "side") return { text: `${shape} 있어요. 밑면의 한 변이 ${side}cm, 높이가 ${h}cm일 때 옆면 전체의 넓이(옆넓이)는 몇 cm²일까요?`, answer: P * h, unit: "cm²", solve: `밑면의 둘레 × 높이 = (${side} × ${n}) × ${h} = ${P} × ${h} = ${P * h}`, fig: { ...fig, baseText: `한 변 ${side}cm` } };
    return {
      text: `${shape} 있어요. 밑넓이가 ${f1(Bv)}cm², 밑면의 한 변이 ${side}cm, 높이가 ${h}cm일 때 겉넓이는 몇 cm²일까요?`,
      answer: Bv * 2 + P * h,
      unit: "cm²",
      solve: `밑넓이 × 2 + 밑면의 둘레 × 높이 = ${f1(Bv)} × 2 + ${P} × ${h} = ${f1(Bv * 2)} + ${P * h} = ${f1(Bv * 2 + P * h)}`,
      fig,
    };
  }
  const t = pick(["vol", "surf", "fromPrism"]);
  if (t === "surf") {
    const s2 = n === 4 ? rnd(2, 6) : side;
    // 옆면 삼각형의 높이는 밑면 가운데~변 거리보다 길어야 실제로 접혀요
    const l = rnd(Math.max(3, Math.ceil(s2 / (2 * Math.tan(Math.PI / n)) + 1)), 9);
    const Bv = n === 4 ? s2 * s2 : Math.round(measures({ kind, n, a: s2, b: s2, h }).baseArea * 10) / 10;
    const tri = (s2 * l) / 2;
    const apo = s2 / (2 * Math.tan(Math.PI / n));
    const Hf = Math.sqrt(l * l - apo * apo); // 옆면 높이가 l이 되는 각뿔의 높이 (그림 비율을 맞춰요)
    return {
      text: `밑면이 정${KOR_N[n]}인 ${name}의 밑넓이가 ${f1(Bv)}cm²이고, 옆면은 밑변 ${s2}cm, 높이 ${l}cm인 삼각형 ${n}개예요. 겉넓이는 몇 cm²일까요?`,
      answer: Bv + tri * n,
      unit: "cm²",
      solve: `밑넓이 + 옆면 ${n}개 = ${f1(Bv)} + ${s2} × ${l} ÷ 2 × ${n} = ${f1(Bv)} + ${f1(tri * n)} = ${f1(Bv + tri * n)}`,
      fig: { kind, n, side: s2, h: Hf, baseText: `밑넓이 ${f1(Bv)}cm²`, hText: `밑변 ${s2}cm`, slant: `옆면의 높이 ${l}cm` },
    };
  }
  let Bv = rnd(3, 20);
  let hh = rnd(2, 9);
  while ((Bv * hh) % 3) hh = rnd(2, 9);
  if (t === "fromPrism") {
    const V = Bv * hh;
    return {
      text: `밑면과 높이가 같은 각기둥의 부피가 ${V}cm³예요. 이 ${name}의 부피는 몇 cm³일까요?`,
      answer: V / 3,
      unit: "cm³",
      solve: `각뿔의 부피는 각기둥의 3분의 1 → ${V} ÷ 3 = ${V / 3}`,
      fig: { kind, n, side, h: hh, baseText: `각기둥 ${V}cm³`, hText: `높이 ${hh}cm` },
    };
  }
  Bv = Bv || 3;
  return { text: `밑넓이가 ${Bv}cm², 높이가 ${hh}cm인 ${name}의 부피는 몇 cm³일까요?`, answer: (Bv * hh) / 3, unit: "cm³", solve: `밑넓이 × 높이 ÷ 3 = ${Bv} × ${hh} ÷ 3 = ${(Bv * hh) / 3}`, fig: { kind, n, side, h: hh, baseText: `밑넓이 ${Bv}cm²`, hText: `높이 ${hh}cm` } };
}

function figScene(fig: Fig) {
  const polys: Poly3[] = [];
  const labels: Label3[] = [];
  let lines: Line3[] = [];
  if (fig.kind === "box") {
    const k = 6 / Math.max(fig.a, fig.b, fig.c, 1); // 그림 크기 맞추기 (비율은 그대로)
    const [a, b, c] = [fig.a * k, fig.b * k, fig.c * k];
    Object.values(boxFaces(0, 0, 0, a, c, b)).forEach((pts) => polys.push({ pts, fill: "#f6deb0", cull: true, stroke: "rgba(15,23,42,0.7)", lw: 1.6 }));
    const [la, lb, lc] = boxLabels(a, b, c, `${fig.a}${fig.unit}`, `${fig.b}${fig.unit}`, fig.hide === "c" ? `? ${fig.unit}` : `${fig.c}${fig.unit}`);
    if (fig.hide) lc.color = "#e11d48";
    labels.push(la);
    if (!fig.cube) labels.push(lb);
    if (!fig.cube || fig.hide) labels.push(lc);
    return { polys, labels, lines };
  }
  const k = 6 / Math.max(fig.side * 1.6, fig.h, 1);
  const base = basePolygon({ kind: fig.kind, n: fig.n, a: fig.side * k, b: 0, h: 0 });
  const H = fig.h * k;
  const P = fig.kind === "prism" ? prismPolys(base, 0, H) : pyramidPolys(base, H);
  P.forEach((pts, i) => polys.push({ pts, fill: i === 0 ? "#bfdbfe" : "#f6deb0", cull: true, stroke: "rgba(15,23,42,0.7)", lw: 1.6 }));
  // 밑면은 그림에서 거의 안 보여요 → 밑넓이는 그림 아래에 (옆면 위에 쓰면 옆면의 넓이로 헷갈려요)
  labels.push({ p: base.map((q) => v(q.x, 0, q.y)), prefer: "bottom", text: fig.baseText, color: "#1d4ed8", push: 30 });
  if (fig.kind === "pyramid" && fig.slant) {
    // 겉넓이 문제: 앞쪽 옆면 삼각형에 그 높이(꼭짓점 → 밑변 가운데)를 그려요 — 각뿔의 높이와 헷갈리지 않게
    const m0 = v((base[0].x + base[1].x) / 2, 0, (base[0].y + base[1].y) / 2);
    lines = [{ a: v(0, H, 0), b: m0, color: C_SLANT, lw: 2.5, dash: [5, 4] }];
    labels.push({ p: v(m0.x * 0.45, H * 0.55, m0.z * 0.45), text: fig.slant, color: C_SLANT, push: 0 });
    labels.push({ p: m0, text: fig.hText, color: "#475569", push: 18 });
    return { polys, labels, lines };
  }
  if (fig.kind === "pyramid") lines = [{ a: v(0, H, 0), b: v(0, 0, 0), color: AXIS_COLOR[1], lw: 2, dash: [4, 4] }];
  labels.push(fig.kind === "prism" ? { p: base.map((q) => v(q.x, H / 2, q.y)), prefer: "right", text: fig.hText, color: AXIS_COLOR[1] } : { p: v(0, H * 0.6, 0), text: fig.hText, color: AXIS_COLOR[1], push: 0 });
  return { polys, labels, lines };
}

function QuizView(props: { wide: boolean; kind: Kind; n: number; name: string; head: React.ReactNode }) {
  const { kind, n, name } = props;
  const [q, setQ] = useState<Q | null>(null);
  const [ans, setAns] = useState("");
  const [res, setRes] = useState<null | boolean>(null);
  const [score, setScore] = useState({ ok: 0, all: 0 });
  const [view, setView] = useState(VIEW0);
  const [zoom, setZoom] = useState(1);
  useEffect(() => {
    setQ(makeQ(kind, n, name));
    setAns("");
    setRes(null);
  }, [kind, n, name]);
  const scene = useMemo(() => (q ? figScene(q.fig) : { polys: [], labels: [], lines: [] }), [q]);
  if (!q) return null;
  const check = () => {
    const x = parseFloat(ans.replace(/[,\s]/g, ""));
    if (!Number.isFinite(x) || res !== null) return;
    const ok = Math.abs(x - q.answer) < 0.051;
    setRes(ok);
    setScore((s) => ({ ok: s.ok + (ok ? 1 : 0), all: s.all + 1 }));
  };
  const next = () => {
    let nq = makeQ(kind, n, name);
    for (let i = 0; i < 6 && nq.text === q.text; i++) nq = makeQ(kind, n, name); // 같은 문제가 바로 또 나오지 않게
    setQ(nq);
    setAns("");
    setRes(null);
  };
  return (
    <Split
      wide={props.wide}
      a={
        <Pane title="✏️ 문제 그림" hint="끌면 돌아가요">
          <Scene3D {...scene} yaw={view.yaw} pitch={view.pitch} onView={(yaw, pitch) => setView({ yaw, pitch })} zoom={zoom} onZoom={setZoom} />
          <ZoomBar zoom={zoom} set={setZoom} />
        </Pane>
      }
      panel={
        <>
          {props.head}
          <Card tone={res === null ? "sky" : res ? "emerald" : "rose"} title={`✏️ ${score.all + (res === null ? 1 : 0)}번째 문제 · 맞힌 문제 ${score.ok}`}>
            <div className="text-[15px] font-bold leading-snug text-slate-800">{q.text}</div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (res === null) check();
                else next();
              }}
              className="mt-2 flex items-center gap-1.5"
            >
              <input
                value={ans}
                onChange={(e) => setAns(e.target.value)}
                inputMode="decimal"
                disabled={res !== null}
                placeholder="답"
                className="w-28 min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-right text-lg font-extrabold text-slate-800 outline-none focus:border-indigo-500"
                aria-label="답"
              />
              <span className="text-sm font-bold text-slate-500">{q.unit}</span>
              {res === null ? (
                <button type="submit" disabled={!ans.trim()} className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white disabled:opacity-40">
                  확인
                </button>
              ) : (
                <button type="submit" className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-bold text-white">
                  다음 ▶
                </button>
              )}
            </form>
            {res !== null && (
              <div className="mt-2 text-[13px]">
                <div className={`font-extrabold ${res ? "text-emerald-700" : "text-rose-700"}`}>{res ? "🎉 정답이에요!" : `아쉬워요. 정답은 ${f1(q.answer)}${q.unit}예요.`}</div>
                <div className="mt-0.5 text-slate-600">풀이: {q.solve}</div>
              </div>
            )}
          </Card>
          <Card tone="amber" title="📐 기억해요">
            {kind === "box" ? (
              <>
                · 직육면체의 부피 = 가로 × 세로 × 높이
                <br />· 정육면체의 부피 = 한 모서리 × 한 모서리 × 한 모서리
                <br />· 직육면체의 겉넓이 = (세 면의 넓이의 합) × 2
                <br />· 정육면체의 겉넓이 = 한 면의 넓이 × 6
                <br />· 1 m³ = 1000000 cm³
              </>
            ) : kind === "prism" ? (
              <>
                · 각기둥의 부피 = 밑넓이 × 높이
                <br />· 각기둥의 겉넓이 = 밑넓이 × 2 + 옆넓이
                <br />· 옆넓이 = 밑면의 둘레 × 높이
              </>
            ) : (
              <>
                · 각뿔의 부피 = 밑넓이 × 높이 ÷ 3
                <br />· 각뿔의 겉넓이 = 밑넓이 + 옆면(삼각형)의 넓이의 합
              </>
            )}
          </Card>
          {kind !== "box" && <div className="px-1 text-[11px] text-slate-400">{josa(name, "은", "는")} 중학교 1학년에서 자세히 배워요. 직육면체 문제는 「직육면체」를 골라요.</div>}
        </>
      }
    />
  );
}
