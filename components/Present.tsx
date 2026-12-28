"use client";

// 🖥️ 수업 화면 — 화면 전체를 키우는 틀과 켜고 끄는 버튼
import { useEffect, useState } from "react";
import { PRESENT_STEPS, initPresent, presentDefault, setPresent, usePresent } from "@/lib/present";

export function PresentRoot({ children }: { children: React.ReactNode }) {
  const { scale } = usePresent();
  useEffect(() => initPresent(), []);
  const style = scale === 1 ? undefined : { width: `${100 / scale}%`, height: `calc(100dvh / ${scale})`, transform: `scale(${scale})`, transformOrigin: "0 0" };
  return (
    <main className="h-[100dvh] w-full overflow-hidden" style={style}>
      {children}
    </main>
  );
}

// 머리줄에 넣는 버튼: 끄면 「🖥️ 수업 화면」, 켜면 배율(− 150% +)과 전체 화면 버튼이 함께 보여요
export function PresentButton({ className = "" }: { className?: string }) {
  const { scale, want, max } = usePresent();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    on();
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  if (max < 1.2 && want <= 1) return null; // 작은 화면(휴대폰 등)에서는 키울 자리가 없어요
  const on = want > 1;
  const steps = PRESENT_STEPS.filter((s) => s <= max + 1e-6);
  const down = [...steps].reverse().find((s) => s < scale - 1e-6);
  const up = steps.find((s) => s > scale + 1e-6);
  const toggleFull = () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const sm = "grid h-7 min-w-[28px] place-items-center rounded-md px-1 text-sm font-extrabold text-indigo-700 hover:bg-indigo-100 disabled:opacity-30";
  return (
    <span className={`inline-flex items-center gap-0.5 whitespace-nowrap rounded-lg ${on ? "bg-indigo-50 p-0.5 ring-1 ring-indigo-200" : ""} ${className}`}>
      <button
        onClick={() => setPresent(on ? 1 : presentDefault())}
        aria-pressed={on}
        title="수업 화면: 교실 큰 화면에서 잘 보이도록 도형과 글자를 크게 보여 줘요"
        className={`rounded-md px-2 py-1 text-sm font-bold ${on ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
      >
        🖥️<span className="hidden sm:inline"> 수업 화면</span>
      </button>
      {on && (
        <>
          <button className={sm} onClick={() => setPresent(down ?? 1)} title="조금 작게" aria-label="조금 작게">
            −
          </button>
          <span className="min-w-[40px] text-center text-xs font-extrabold text-indigo-700">{Math.round(scale * 100)}%</span>
          <button className={sm} onClick={() => up && setPresent(up)} disabled={!up} title="더 크게" aria-label="더 크게">
            +
          </button>
          <button className={sm} onClick={toggleFull} title={full ? "전체 화면 끝내기" : "전체 화면으로 보기"} aria-label="전체 화면">
            {full ? "🗗" : "⛶"}
          </button>
        </>
      )}
    </span>
  );
}
