"use client";

// ✏️ 점종이·모눈종이 — 점에서 점까지 끌어 선(실선·점선)을 긋고, 지우개로 문질러 지워요
import { useState } from "react";
import { Pt, Seg } from "@/lib/drawcheck";
import { useCanvas } from "@/components/cuboid/views";

export type DrawTool = "solid" | "dash" | "erase";
const INK = "#1d4ed8"; // 내가 그린 선 (파란 색연필)
const GIVEN = "#0f172a"; // 미리 그려 둔 선
const BAD = "#ef4444";
const GOOD = "#059669";

export function DrawBoard(props: {
  cols: number;
  rows: number;
  paper: "dots" | "grid"; // 점종이: 점과 점을 자유롭게 · 모눈종이: 모눈 선을 따라 가로·세로로만
  segs: Seg[];
  guide?: Seg[]; // 밑그림 (흐리게)
  tool: DrawTool;
  onLine: (a: Pt, b: Pt) => void;
  onErase: (x: number, y: number) => void; // 지우개가 지나간 자리 (칸 단위)
  bad?: Seg[];
  done?: boolean; // 맞았어요 → 초록
  polys?: { pts: Pt[]; color: string }[]; // 면 색칠 (겨냥도의 보이는 면)
  cells?: {
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    label?: string;
  }[]; // 칸 색칠 (전개도의 면)
  locked?: boolean;
}) {
  const { cols, rows, paper } = props;
  const [drag, setDrag] = useState<{ a: Pt; b: Pt } | null>(null);
  const [hover, setHover] = useState<Pt | null>(null);
  const [rub, setRub] = useState<{ x: number; y: number } | null>(null);
  // 위쪽은 창 이름, 아래쪽은 도구 막대 자리
  const fit = (w: number, h: number) => {
    const padX = Math.max(14, Math.min(28, w * 0.04));
    const top = 34;
    const bottom = 62;
    const s = Math.max(8, Math.min((w - padX * 2) / cols, (h - top - bottom) / rows, 64));
    return {
      s,
      ox: (w - s * cols) / 2,
      oy: top + (h - top - bottom - s * rows) / 2,
    };
  };
  const { ref, size } = useCanvas(
    (ctx, w, h) => {
      const { s, ox, oy } = fit(w, h);
      const X = (p: Pt) => ox + p.x * s;
      const Y = (p: Pt) => oy + p.y * s;
      // 종이
      const m = paper === "dots" ? s * 0.5 : 0;
      ctx.fillStyle = "#fffdf6";
      ctx.strokeStyle = "#e7e2d3";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(ox - m, oy - m, s * cols + m * 2, s * rows + m * 2, paper === "dots" ? 12 : 2);
      ctx.fill();
      ctx.stroke();
      if (paper === "grid") {
        ctx.strokeStyle = "#dbe4f0";
        for (let i = 0; i <= cols; i++) {
          ctx.beginPath();
          ctx.moveTo(Math.round(ox + i * s) + 0.5, oy);
          ctx.lineTo(Math.round(ox + i * s) + 0.5, oy + s * rows);
          ctx.stroke();
        }
        for (let j = 0; j <= rows; j++) {
          ctx.beginPath();
          ctx.moveTo(ox, Math.round(oy + j * s) + 0.5);
          ctx.lineTo(ox + s * cols, Math.round(oy + j * s) + 0.5);
          ctx.stroke();
        }
      }
      // 면 색칠
      for (const c of props.cells ?? []) {
        ctx.fillStyle = c.color;
        ctx.fillRect(ox + c.x * s, oy + c.y * s, c.w * s, c.h * s);
      }
      for (const pg of props.polys ?? []) {
        ctx.fillStyle = pg.color;
        ctx.beginPath();
        pg.pts.forEach((p, i) => (i ? ctx.lineTo(X(p), Y(p)) : ctx.moveTo(X(p), Y(p))));
        ctx.closePath();
        ctx.fill();
      }
      // 점
      const dotR = paper === "dots" ? Math.max(1.8, Math.min(3, s * 0.07)) : Math.max(1.2, Math.min(2, s * 0.05));
      ctx.fillStyle = paper === "dots" ? "#94a3b8" : "#b6c2d2";
      for (let i = 0; i <= cols; i++)
        for (let j = 0; j <= rows; j++) {
          ctx.beginPath();
          ctx.arc(ox + i * s, oy + j * s, dotR, 0, Math.PI * 2);
          ctx.fill();
        }
      const lw = Math.max(2.5, Math.min(4, s * 0.085));
      const dash = [Math.max(6, s * 0.24), Math.max(5, s * 0.2)];
      const stroke = (sg: Seg, color: string, width: number, alpha = 1) => {
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = sg.dash ? "butt" : "round";
        ctx.setLineDash(sg.dash ? dash : []);
        ctx.beginPath();
        ctx.moveTo(X(sg.a), Y(sg.a));
        ctx.lineTo(X(sg.b), Y(sg.b));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = "butt";
        ctx.globalAlpha = 1;
      };
      // 밑그림
      for (const g of props.guide ?? []) stroke(g, "#a5b4fc", lw + 3, 0.45);
      // 선
      for (const sg of props.segs) stroke(sg, props.done ? GOOD : sg.locked ? GIVEN : INK, lw);
      // 다시 볼 선: 빨간 형광펜을 깔고 빨갛게 (긴 선의 한 부분만 틀렸을 수도 있어요)
      for (const bd of props.bad ?? []) {
        stroke({ ...bd, dash: false }, "#fecaca", lw + 8);
        stroke(bd, BAD, lw);
      }
      // 선의 끝점 (점종이: 꼭짓점이 또렷하게)
      if (paper === "dots") {
        const seen = new Set<string>();
        for (const sg of props.segs)
          for (const p of [sg.a, sg.b]) {
            const k = `${p.x},${p.y}`;
            if (seen.has(k)) continue;
            seen.add(k);
            ctx.fillStyle = props.done ? GOOD : sg.locked ? GIVEN : INK;
            ctx.beginPath();
            ctx.arc(X(p), Y(p), lw * 0.95, 0, Math.PI * 2);
            ctx.fill();
          }
      }
      // 면 이름
      for (const c of props.cells ?? []) {
        if (!c.label) continue;
        ctx.font = `bold ${Math.max(12, Math.min(18, s * 0.6))}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillStyle = "#1e293b";
        ctx.fillText(c.label, ox + (c.x + c.w / 2) * s, oy + (c.y + c.h / 2) * s);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      }
      // 긋는 중인 선
      const ring = (p: Pt, color: string, r: number) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(X(p), Y(p), r, 0, Math.PI * 2);
        ctx.stroke();
      };
      if (drag) {
        stroke({ a: drag.a, b: drag.b, dash: props.tool === "dash" }, INK, lw, 0.75);
        ring(drag.a, INK, Math.max(6, s * 0.2));
        ring(drag.b, INK, Math.max(6, s * 0.2));
        // 몇 칸인지
        const dx = Math.abs(drag.b.x - drag.a.x);
        const dy = Math.abs(drag.b.y - drag.a.y);
        if (dx + dy > 0) {
          const text = dy === 0 ? `${dx}칸` : dx === 0 ? `${dy}칸` : `→${dx} ↕${dy}`;
          ctx.font = "bold 12px sans-serif";
          const tw = ctx.measureText(text).width;
          const bx = Math.max(tw / 2 + 8, Math.min(w - tw / 2 - 8, X(drag.b)));
          const by = Math.max(14, Y(drag.b) - Math.max(26, s * 0.75));
          ctx.fillStyle = "rgba(30,41,59,0.92)";
          ctx.beginPath();
          ctx.roundRect(bx - tw / 2 - 7, by - 10, tw + 14, 20, 10);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(text, bx, by + 0.5);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      } else if (hover && props.tool !== "erase" && !props.locked) ring(hover, "#818cf8", Math.max(5, s * 0.16));
      if (rub) {
        ctx.fillStyle = "rgba(244,114,182,0.25)";
        ctx.strokeStyle = "#f472b6";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(ox + rub.x * s, oy + rub.y * s, Math.max(8, s * 0.35), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }
    },
    [cols, rows, paper, props.segs, props.guide, props.tool, props.bad, props.done, props.polys, props.cells, props.locked, drag, hover, rub],
  );
  // 화면 좌표 → 칸 좌표
  const at = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const { s, ox, oy } = fit(size.w, size.h);
    return {
      x: (e.clientX - r.left - ox) / s,
      y: (e.clientY - r.top - oy) / s,
    };
  };
  const clamp = (v: number, hi: number) => Math.max(0, Math.min(hi, Math.round(v)));
  const snap = (g: { x: number; y: number }): Pt => ({
    x: clamp(g.x, cols),
    y: clamp(g.y, rows),
  });
  // 모눈종이는 시작점에서 가로나 세로로만
  const snapEnd = (a: Pt, g: { x: number; y: number }): Pt => (paper === "grid" ? (Math.abs(g.x - a.x) >= Math.abs(g.y - a.y) ? { x: clamp(g.x, cols), y: a.y } : { x: a.x, y: clamp(g.y, rows) }) : snap(g));
  const near = (g: { x: number; y: number }) => g.x > -0.8 && g.y > -0.8 && g.x < cols + 0.8 && g.y < rows + 0.8;
  return (
    <canvas
      ref={ref}
      className="absolute inset-0 h-full w-full"
      role="img"
      aria-label={paper === "dots" ? "점종이 — 점에서 점까지 끌어 선을 그어요" : "모눈종이 — 모눈 선을 따라 끌어 선을 그어요"}
      style={{
        touchAction: "none",
        cursor: props.locked ? "default" : props.tool === "erase" ? "cell" : "crosshair",
      }}
      onPointerDown={(e) => {
        if (props.locked || !e.isPrimary) return;
        const g = at(e);
        if (!near(g)) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        if (props.tool === "erase") {
          setRub(g);
          props.onErase(g.x, g.y);
        } else {
          const a = snap(g);
          setDrag({ a, b: a });
        }
        setHover(null);
      }}
      onPointerMove={(e) => {
        if (props.locked || !e.isPrimary) return;
        const g = at(e);
        if (rub) {
          setRub(g);
          props.onErase(g.x, g.y);
        } else if (drag) {
          const b = snapEnd(drag.a, g);
          if (b.x !== drag.b.x || b.y !== drag.b.y) setDrag({ a: drag.a, b });
        } else if (e.pointerType === "mouse") {
          const p = near(g) ? snap(g) : null;
          if ((p?.x ?? -1) !== (hover?.x ?? -1) || (p?.y ?? -1) !== (hover?.y ?? -1)) setHover(p);
        }
      }}
      onPointerUp={() => {
        if (drag && (drag.a.x !== drag.b.x || drag.a.y !== drag.b.y)) props.onLine(drag.a, drag.b);
        setDrag(null);
        setRub(null);
      }}
      onPointerCancel={() => {
        setDrag(null);
        setRub(null);
      }}
      onPointerLeave={() => setHover(null)}
    />
  );
}

// 도구 막대: 실선 · 점선 · 지우개 │ 되돌리기 · 모두 지우기
function LineIcon({ dash }: { dash?: boolean }) {
  return (
    <svg width="26" height="10" viewBox="0 0 26 10" aria-hidden>
      <line x1="2" y1="5" x2="24" y2="5" stroke="currentColor" strokeWidth="3" strokeLinecap={dash ? "butt" : "round"} strokeDasharray={dash ? "5 4" : undefined} />
    </svg>
  );
}
export function DrawTools(props: { tool: DrawTool; setTool: (t: DrawTool) => void; onUndo: () => void; canUndo: boolean; onClear: () => void; canClear: boolean; onCheck: () => void; canCheck: boolean; disabled?: boolean }) {
  const btn = (on: boolean) => `flex h-11 min-w-[46px] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 text-[11px] font-extrabold transition sm:min-w-[52px] sm:px-2 ${on ? "bg-indigo-600 text-white shadow" : "text-slate-600 hover:bg-slate-100"}`;
  const plain = "flex h-11 min-w-[40px] flex-col items-center justify-center gap-0.5 rounded-xl px-1.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100 disabled:opacity-30";
  return (
    <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex justify-center px-1">
      <div className={`flex items-center gap-0.5 whitespace-nowrap rounded-2xl border border-slate-200 bg-white/95 p-1 shadow-md ${props.disabled ? "opacity-40" : "pointer-events-auto"}`}>
        <button className={btn(props.tool === "solid")} onClick={() => props.setTool("solid")} aria-pressed={props.tool === "solid"}>
          <LineIcon />
          실선
        </button>
        <button className={btn(props.tool === "dash")} onClick={() => props.setTool("dash")} aria-pressed={props.tool === "dash"}>
          <LineIcon dash />
          점선
        </button>
        <button className={btn(props.tool === "erase")} onClick={() => props.setTool("erase")} aria-pressed={props.tool === "erase"}>
          <span className="text-sm leading-none">🧽</span>
          지우개
        </button>
        <span className="mx-0.5 h-7 w-px bg-slate-200" />
        <button className={plain} onClick={props.onUndo} disabled={!props.canUndo} title="방금 한 것을 되돌려요" aria-label="되돌리기">
          <span className="text-sm leading-none">↶</span>
          되돌리기
        </button>
        <button className={plain} onClick={props.onClear} disabled={!props.canClear} title="내가 그린 선을 모두 지워요" aria-label="모두 지우기">
          <span className="text-sm leading-none">🗑</span>
          모두
        </button>
        <span className="mx-0.5 h-7 w-px bg-slate-200" />
        <button className="flex h-11 items-center justify-center rounded-xl bg-emerald-600 px-3 text-[13px] font-extrabold text-white shadow disabled:opacity-40" onClick={props.onCheck} disabled={!props.canCheck}>
          ✓ 확인
        </button>
      </div>
    </div>
  );
}
