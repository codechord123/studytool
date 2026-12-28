"use client";

// 직육면체 학습실 공용 UI 조각 (버튼·카드·두 칸 배치·접기 조절)
import { useEffect, useRef, useState } from "react";
import { Dims } from "@/lib/cuboid";
import { usePresentScale } from "@/lib/present";

export const AXIS_COLOR = ["#e11d48", "#2563eb", "#059669"]; // 가로·높이·세로
export const GROUP_COLORS = ["#e11d48", "#2563eb", "#059669", "#d97706", "#7c3aed", "#0891b2", "#db2777", "#65a30d"];
export const N_FACE_SEL = "#60a5fa";
export const N_FACE_PAR = "#93c5fd";
export const N_FACE_PERP = "#86efac";

export function useWide() {
  const [wide, setWide] = useState(true);
  const zoomed = usePresentScale(); // 수업 화면으로 키우면 그만큼 좁은 화면처럼 배치해요
  useEffect(() => {
    const on = () => setWide(window.innerWidth / zoomed >= 900 && window.innerWidth > window.innerHeight * 1.05);
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
  }, [zoomed]);
  return wide;
}
// t를 0↔1로 부드럽게 움직이는 접기 애니메이션
export function useFold(dur = 1.8) {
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
// ---------- 작은 UI 조각 ----------
export function Chip({ on, onClick, children, tone = "indigo" }: { on: boolean; onClick: () => void; children: React.ReactNode; tone?: "indigo" | "rose" | "emerald" | "amber" }) {
  const onCls = { indigo: "bg-indigo-600 text-white", rose: "bg-rose-600 text-white", emerald: "bg-emerald-600 text-white", amber: "bg-amber-500 text-white" }[tone];
  return (
    <button onClick={onClick} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${on ? onCls : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
      {children}
    </button>
  );
}
export function Toggle({ on, set, children }: { on: boolean; set: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <button onClick={() => set(!on)} className={`rounded-lg border px-2 py-1 text-xs font-bold ${on ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-400"}`}>
      {on ? "✓ " : ""}
      {children}
    </button>
  );
}
export function Goal({ children }: { children: React.ReactNode }) {
  return <div className="mb-2.5 rounded-xl bg-indigo-50 px-3 py-2 text-[13px] font-bold leading-snug text-indigo-900">🎯 {children}</div>;
}
export function Card({ title, children, tone = "slate" }: { title?: string; children: React.ReactNode; tone?: "slate" | "amber" | "emerald" | "sky" | "rose" }) {
  const cls = { slate: "border-slate-200 bg-white", amber: "border-amber-200 bg-amber-50", emerald: "border-emerald-200 bg-emerald-50", sky: "border-sky-200 bg-sky-50", rose: "border-rose-200 bg-rose-50" }[tone];
  return (
    <div className={`mb-2.5 rounded-xl border px-3 py-2 text-[13px] leading-relaxed text-slate-700 ${cls}`}>
      {title && <div className="mb-1 text-[13px] font-extrabold text-slate-800">{title}</div>}
      {children}
    </div>
  );
}
export function DimSliders({ dims, set }: { dims: Dims; set: (d: Dims) => void }) {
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

export function ViewReset({ onReset, label = "↺ 처음 방향으로" }: { onReset: () => void; label?: string }) {
  return (
    <button onClick={onReset} className="mt-1 w-full rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50">
      {label}
    </button>
  );
}

// 두 칸 배치(펼친 그림 · 접히는 그림) + 패널
// 두 그림 + 설명 패널. sideOnPhone: 좁은 휴대폰에서도 두 그림을 나란히 (위아래로 놓으면 너무 납작해져서)
export function Split({ wide, a, b, panel, sideOnPhone = false }: { wide: boolean; a: React.ReactNode; b?: React.ReactNode; panel: React.ReactNode; sideOnPhone?: boolean }) {
  // b가 없으면 그림 하나를 크게
  const grid = !b ? "grid-cols-1 grid-rows-1" : sideOnPhone ? "grid-cols-2 grid-rows-1" : "grid-cols-1 grid-rows-2 sm:grid-cols-2 sm:grid-rows-1";
  return (
    <div className={`flex h-full min-h-0 ${wide ? "flex-row" : "flex-col"}`}>
      <div className={`grid min-h-0 flex-1 gap-2 p-2 ${grid}`}>
        {a}
        {b}
      </div>
      <aside className={`${wide ? "w-[360px] border-l" : "max-h-[45%] border-t"} shrink-0 overflow-y-auto border-slate-200 bg-white/95 p-3`}>{panel}</aside>
    </div>
  );
}
export function Pane({ title, children, hint }: { title: string; children: React.ReactNode; hint?: string }) {
  return (
    <div className="relative min-h-0 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <div className="pointer-events-none absolute left-3 top-2 z-10 rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-extrabold text-slate-500">{title}</div>
      {hint && <div className="pointer-events-none absolute bottom-2 left-3 z-10 hidden max-w-[calc(100%-150px)] text-[11px] font-semibold leading-tight text-slate-400 sm:block">{hint}</div>}
      {children}
    </div>
  );
}
export function FoldControls({ t, setT, play, playing, labels = ["펼치기", "접기"] }: { t: number; setT: (x: number) => void; play: (d: 1 | -1) => void; playing: boolean; labels?: [string, string] }) {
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


// 면마다 따로 접기(0=펼침, 1=다 접음) — 목표값을 정하면 부드럽게 따라가요
export function useFoldAngles(key: string, n: number, dur = 1.4) {
  const [ang, setAng] = useState<number[]>(() => Array(n).fill(0));
  const tgt = useRef<number[]>(Array(n).fill(0));
  const cur = useRef<number[]>(Array(n).fill(0));
  const raf = useRef(0);
  const [moving, setMoving] = useState(false);
  useEffect(() => {
    cancelAnimationFrame(raf.current);
    tgt.current = Array(n).fill(0);
    cur.current = Array(n).fill(0);
    setAng(cur.current);
    setMoving(false);
  }, [key, n]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);
  const run = () => {
    cancelAnimationFrame(raf.current);
    setMoving(true);
    let last = performance.now();
    const step = (now: number) => {
      const st = Math.min(0.05, (now - last) / 1000) / dur;
      last = now;
      let still = false;
      cur.current = cur.current.map((a, i) => {
        const d = tgt.current[i] - a;
        if (Math.abs(d) <= st) return tgt.current[i];
        still = true;
        return a + Math.sign(d) * st;
      });
      setAng(cur.current);
      if (still) raf.current = requestAnimationFrame(step);
      else setMoving(false);
    };
    raf.current = requestAnimationFrame(step);
  };
  return {
    ang,
    moving,
    target: (i: number) => tgt.current[i] ?? 0,
    // 한꺼번에: 바로 정하기(슬라이더) / 움직여 가기(버튼)
    setAll: (x: number) => {
      cancelAnimationFrame(raf.current);
      setMoving(false);
      tgt.current = Array(n).fill(x);
      cur.current = Array(n).fill(x);
      setAng(cur.current);
    },
    playAll: (x: 0 | 1) => {
      tgt.current = Array(n).fill(x);
      run();
    },
    // 한 면만 접었다 폈다
    toggle: (i: number) => {
      tgt.current = tgt.current.map((v, k) => (k === i ? (v > 0.5 ? 0 : 1) : v));
      run();
    },
  };
}
