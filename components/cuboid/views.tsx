"use client";

// 직육면체 단원용 그림들 — 돌려 보는 직육면체 · 펼친 전개도 · 접히는 전개도 · 모눈 전개도 그리기
import { useEffect, useRef, useState } from "react";
import { V3, v, rotate, cross, sub, dot, norm } from "@/lib/solid3d";
import {
  Dims,
  CFACES,
  CEDGES,
  VNAMES,
  DIM_LABEL_EDGES,
  AXIS_WORD,
  Axis,
  axisLen,
  cuboidVerts,
  faceNormal,
  visibility,
  NetFace,
  NetInfo,
  Rect,
  foldFace,
  foldPoint,
  rectCorners,
  Cell,
} from "@/lib/cuboid";
import { PolyNet, foldPolyFace, foldPoint as polyFoldPoint } from "@/lib/polynet";
import { AXIS_COLOR } from "@/components/cuboid/ui";
import { toLocal, usePresentScale } from "@/lib/present";

// ---------- 공용 ----------
export function shade(hex: string, f: number) {
  const h = hex.replace("#", "");
  const c = (i: number) => Math.max(0, Math.min(255, Math.round(parseInt(h.slice(i, i + 2), 16) * f)));
  return `rgb(${c(0)},${c(2)},${c(4)})`;
}
export function alphaHex(hex: string, a: number) {
  const h = hex.replace("#", "");
  return `rgba(${parseInt(h.slice(0, 2), 16)},${parseInt(h.slice(2, 4), 16)},${parseInt(h.slice(4, 6), 16)},${a})`;
}
// 부모 크기에 맞춘 고해상도 캔버스
export function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const zoomed = usePresentScale(); // 수업 화면으로 키웠을 때도 또렷하게
  useEffect(() => {
    const el = ref.current?.parentElement;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !size.w || !size.h) return;
    const dpr = Math.min((window.devicePixelRatio || 1) * zoomed, 3);
    cv.width = Math.round(size.w * dpr);
    cv.height = Math.round(size.h * dpr);
    const ctx = cv.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    draw(ctx, size.w, size.h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size, zoomed, ...deps]);
  return { ref, size };
}
// 끌기(돌리기·옮기기) · 탭(누르기) · 두 손가락 벌리기/휠(확대·축소)을 구분
export function useDragTap(opts: {
  onDrag?: (dx: number, dy: number) => void;
  onTap?: (x: number, y: number) => void;
  onHover?: (x: number, y: number) => void;
  onZoom?: (factor: number) => void;
  slop?: number; // 이만큼(px)까지는 손이 떨려도 '누르기'로 쳐요
}) {
  const st = useRef<{ x: number; y: number; lx: number; ly: number; moved: boolean } | null>(null);
  const pts = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<number | null>(null);
  const local = (e: React.PointerEvent) => toLocal(e, e.currentTarget as HTMLElement);
  const pairDist = () => {
    const [a, b] = [...pts.current.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  };
  const end = (e: React.PointerEvent, tap: boolean) => {
    pts.current.delete(e.pointerId);
    if (pinch.current != null) {
      if (pts.current.size < 2) pinch.current = null;
      st.current = null;
      return;
    }
    const s = st.current;
    st.current = null;
    if (tap && s && !s.moved) {
      const p = local(e);
      opts.onTap?.(p.x, p.y);
    }
  };
  return {
    onPointerDown: (e: React.PointerEvent) => {
      (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
      const p = local(e);
      pts.current.set(e.pointerId, p);
      if (pts.current.size >= 2) {
        pinch.current = pairDist();
        st.current = null;
        return;
      }
      st.current = { x: p.x, y: p.y, lx: p.x, ly: p.y, moved: false };
    },
    onPointerMove: (e: React.PointerEvent) => {
      const p = local(e);
      if (pts.current.has(e.pointerId)) pts.current.set(e.pointerId, p);
      if (pinch.current != null && pts.current.size >= 2) {
        const d = pairDist();
        if (opts.onZoom && pinch.current > 0) opts.onZoom(d / pinch.current);
        pinch.current = d;
        return;
      }
      const s = st.current;
      if (!s) {
        opts.onHover?.(p.x, p.y);
        return;
      }
      if (!s.moved && Math.hypot(p.x - s.x, p.y - s.y) > (opts.slop ?? 6)) s.moved = true;
      if (s.moved && opts.onDrag) opts.onDrag(p.x - s.lx, p.y - s.ly);
      s.lx = p.x;
      s.ly = p.y;
    },
    onPointerUp: (e: React.PointerEvent) => end(e, true),
    onPointerCancel: (e: React.PointerEvent) => end(e, false),
    onPointerLeave: () => {
      if (!st.current) opts.onHover?.(-1, -1);
    },
    onWheel: (e: React.WheelEvent) => {
      if (opts.onZoom) opts.onZoom(e.deltaY < 0 ? 1.12 : 1 / 1.12);
    },
  };
}
export const clampZoom = (z: number) => Math.max(0.4, Math.min(3, z));
// 확대·축소 버튼 (− 100% +) — 가운데 숫자를 누르면 화면에 맞춰요
export function ZoomBar({ zoom, set, className = "absolute bottom-2 right-2 z-10" }: { zoom: number; set: (z: number) => void; className?: string }) {
  const btn = "grid h-8 w-8 place-items-center rounded-lg text-lg font-extrabold text-slate-600 hover:bg-slate-100 active:bg-slate-200";
  return (
    <div className={`${className} flex items-center gap-0.5 rounded-xl border border-slate-200 bg-white/95 p-0.5 shadow`}>
      <button onClick={() => set(clampZoom(zoom / 1.25))} className={btn} aria-label="작게 보기" title="작게 보기">
        −
      </button>
      <button onClick={() => set(1)} className="min-w-[40px] rounded-lg px-1 py-1.5 text-[11px] font-bold text-slate-500 hover:bg-slate-100" title="화면에 맞추기">
        {Math.round(zoom * 100)}%
      </button>
      <button onClick={() => set(clampZoom(zoom * 1.25))} className={btn} aria-label="크게 보기" title="크게 보기">
        +
      </button>
    </div>
  );
}
export const segDist = (px: number, py: number, ax: number, ay: number, bx: number, by: number) => {
  const dx = bx - ax;
  const dy = by - ay;
  const L2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / L2));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
};
export const inPoly = (x: number, y: number, P: { x: number; y: number }[]) => {
  let inside = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    if (P[i].y > y !== P[j].y > y && x < ((P[j].x - P[i].x) * (y - P[i].y)) / (P[j].y - P[i].y) + P[i].x) inside = !inside;
  }
  return inside;
};
export function pill(ctx: CanvasRenderingContext2D, x: number, y: number, text: string, bg: string, fg = "#ffffff", size = 13) {
  ctx.font = `bold ${size}px sans-serif`;
  const w = ctx.measureText(text).width;
  ctx.fillStyle = bg;
  ctx.beginPath();
  ctx.roundRect(x - w / 2 - 6, y - size * 0.8, w + 12, size * 1.6, size * 0.8);
  ctx.fill();
  if (bg === "#ffffff") {
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y + 0.5);
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";
}

// ---------- 돌려 보는 직육면체 ----------
export type CPick = { kind: "face" | "edge" | "vert"; i: number };
export type EdgeStyle = { color: string; width?: number; dash?: number[] } | null;
const AXIS_SHADE = [0.86, 1.06, 0.96]; // 옆·위·앞 밝기(돌려도 일정한 만화풍 음영)
export const BASE_FACE = "#f6deb0"; // 상자(골판지) 느낌

type Fit = { s: number; cx: number; cy: number };
function projectCuboid(d: Dims, yaw: number, pitch: number, w: number, h: number, zoom = 1, fit?: Fit | null) {
  const V = cuboidVerts(d);
  const diag = Math.hypot(d.a, d.b, d.c);
  const s = fit ? fit.s : (Math.min(w, h) / (diag * 1.32)) * zoom;
  const cx = fit ? fit.cx : w / 2;
  const cy = fit ? fit.cy : h / 2;
  const proj = (p: V3) => {
    const r = rotate(p, yaw, pitch);
    return { x: cx + r.x * s, y: cy - r.y * s, z: r.z };
  };
  return { V, P: V.map(proj), proj, s, cx, cy };
}
// 길이 이름표(가로 6cm · 세로 3cm · 높이 3cm)를 붙일 모서리와 놓을 자리
//  축마다 윤곽선에 있는 모서리(붙은 두 면 가운데 하나만 보이는 모서리)를 골라 그림 바깥쪽에 붙여요.
//  가로·세로는 아래쪽, 높이는 왼쪽 모서리 — 어느 쪽으로 돌려도 이름표가 그림을 가리지 않아요.
type DimTag = { ei: number; axis: Axis; text: string; mx: number; my: number; nx: number; ny: number; off: number; hw: number; hh: number };
const DIM_TAG_SIZE = 13;
function dimTags(ctx: CanvasRenderingContext2D, d: Dims, yaw: number, pitch: number): DimTag[] {
  const R = cuboidVerts(d).map((p) => rotate(p, yaw, pitch));
  const vis = visibility(yaw, pitch);
  ctx.font = `bold ${DIM_TAG_SIZE}px sans-serif`;
  return ([0, 2, 1] as Axis[]).map((axis) => {
    const all = CEDGES.map((_, i) => i).filter((i) => CEDGES[i].axis === axis);
    const rim = all.filter((i) => CEDGES[i].faces.filter((fi) => vis.face[fi]).length === 1);
    const pool = rim.length ? rim : all.filter((i) => vis.edge[i]);
    const mid = (i: number) => ({ x: (R[CEDGES[i].i].x + R[CEDGES[i].j].x) / 2, y: -(R[CEDGES[i].i].y + R[CEDGES[i].j].y) / 2 });
    const key = (i: number) => (axis === 1 ? mid(i).x : -mid(i).y); // 높이는 왼쪽, 가로·세로는 아래쪽
    const ei = (pool.length ? pool : all).slice().sort((p, q) => key(p) - key(q))[0];
    const e = CEDGES[ei];
    const m = mid(ei);
    let nx = R[e.j].y - R[e.i].y; // 화면 좌표(y 아래)에서 모서리에 수직인 방향
    let ny = R[e.j].x - R[e.i].x;
    const L = Math.hypot(nx, ny) || 1;
    nx /= L;
    ny /= L;
    if (m.x * nx + m.y * ny < 0) {
      nx = -nx;
      ny = -ny;
    }
    const text = `${AXIS_WORD[axis]} ${axisLen(d, axis)}cm`;
    const hw = ctx.measureText(text).width / 2 + 7;
    const hh = DIM_TAG_SIZE * 0.85;
    return { ei, axis, text, mx: m.x, my: m.y, nx, ny, off: 7 + Math.abs(nx) * hw + Math.abs(ny) * hh, hw, hh };
  });
}
// 그림(과 이름표)이 칸에 꽉 차게: 지금 보는 방향에서 차지하는 크기에 맞춰요
function tightFit(d: Dims, yaw: number, pitch: number, w: number, h: number, zoom: number, tags: DimTag[]): Fit {
  const R = cuboidVerts(d).map((p) => rotate(p, yaw, pitch));
  const box = (sc: number) => {
    let x0 = Infinity;
    let x1 = -Infinity;
    let y0 = Infinity;
    let y1 = -Infinity;
    const add = (x: number, y: number) => {
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    };
    for (const r of R) add(r.x * sc, -r.y * sc);
    for (const t of tags) {
      const cx = t.mx * sc + t.nx * t.off;
      const cy = t.my * sc + t.ny * t.off;
      add(cx - t.hw, cy - t.hh);
      add(cx + t.hw, cy + t.hh);
    }
    return { x0, x1, y0, y1 };
  };
  const pad = 10;
  let lo = 1;
  let hi = 600;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    const b = box(m);
    if (b.x1 - b.x0 <= w - pad * 2 && b.y1 - b.y0 <= h - pad * 2) lo = m;
    else hi = m;
  }
  const sc = lo * zoom;
  const b = box(sc);
  return { s: sc, cx: w / 2 - (b.x0 + b.x1) / 2, cy: h / 2 - (b.y0 + b.y1) / 2 };
}
export function pickCuboid(d: Dims, yaw: number, pitch: number, w: number, h: number, x: number, y: number, kinds: CPick["kind"][], zoom = 1, fit?: Fit | null): CPick | null {
  const { P } = projectCuboid(d, yaw, pitch, w, h, zoom, fit);
  const vis = visibility(yaw, pitch);
  if (kinds.includes("vert")) {
    let best = -1;
    let bd = 18;
    P.forEach((p, i) => {
      const dd = Math.hypot(p.x - x, p.y - y) + (vis.vert[i] ? 0 : 6);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    if (best >= 0) return { kind: "vert", i: best };
  }
  if (kinds.includes("edge")) {
    let best = -1;
    let bd = 13;
    CEDGES.forEach((e, i) => {
      const dd = segDist(x, y, P[e.i].x, P[e.i].y, P[e.j].x, P[e.j].y) + (vis.edge[i] ? 0 : 5);
      if (dd < bd) {
        bd = dd;
        best = i;
      }
    });
    if (best >= 0) return { kind: "edge", i: best };
  }
  if (kinds.includes("face")) {
    const hit = CFACES.map((f, i) => ({ i, z: f.vi.reduce((s, k) => s + P[k].z, 0) / 4, inside: vis.face[i] && inPoly(x, y, f.vi.map((k) => P[k])) }))
      .filter((q) => q.inside)
      .sort((p, q) => q.z - p.z)[0];
    if (hit) return { kind: "face", i: hit.i };
  }
  return null;
}

export type CuboidViewProps = {
  dims: Dims;
  yaw: number;
  pitch: number;
  onView?: (yaw: number, pitch: number) => void;
  look: "solid" | "sketch" | "wire"; // 색칠 모형 · 겨냥도 · 겨냥도 완성하기(모서리만)
  names?: boolean;
  dimLabels?: boolean;
  dimNames?: boolean; // 「가로 6cm · 세로 3cm · 높이 3cm」 — 이름과 색으로 구분해서
  fit?: "tight"; // 칸에 꽉 차게 (작은 보기 그림용)
  showHidden?: boolean;
  dots?: boolean;
  faceFill?: (string | null)[];
  translucent?: boolean;
  edgeStyle?: EdgeStyle[];
  vertColor?: (string | null)[];
  badges?: { at: V3; text: string; color: string }[];
  extend?: number[];
  rightAngles?: [number, number][];
  faceTags?: { fi: number; text: string; color: string }[];
  pickKinds?: CPick["kind"][];
  onPick?: (p: CPick | null) => void;
  zoom?: number;
  onZoom?: (z: number) => void;
};
export function CuboidView(props: CuboidViewProps) {
  const { dims, yaw, pitch, look } = props;
  const fitRef = useRef<Fit | null>(null);
  const { ref, size } = useCanvas(
    (ctx, w, h) => {
      const tags = props.dimNames ? dimTags(ctx, dims, yaw, pitch) : [];
      fitRef.current = props.fit === "tight" ? tightFit(dims, yaw, pitch, w, h, props.zoom ?? 1, tags) : null;
      const { V, P, proj, s } = projectCuboid(dims, yaw, pitch, w, h, props.zoom, fitRef.current);
      const vis = visibility(yaw, pitch);
      const C = proj(v(0, 0, 0));
      const polyPath = (pts: { x: number; y: number }[]) => {
        ctx.beginPath();
        pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
      };
      // 면: 보이는 면은 불투명하게. 색이 칠해진 '보이지 않는 면'은 뒤에서 섞이지 않도록
      // 나중에 옅은 색 + 굵은 점선 테두리로 위에 얹어 보여 줘요
      const hiddenMarks: number[] = [];
      for (let fi = 0; fi < CFACES.length; fi++) {
        const f = CFACES[fi];
        const over = props.faceFill?.[fi] ?? null;
        const pts = f.vi.map((k) => P[k]);
        if (look === "wire") continue;
        if (!vis.face[fi]) {
          if (over && (props.translucent || look === "sketch")) hiddenMarks.push(fi);
          continue;
        }
        polyPath(pts);
        ctx.fillStyle = look === "sketch" ? (over ? alphaHex(over, 0.55) : "rgba(255,255,255,0.92)") : shade(over ?? BASE_FACE, AXIS_SHADE[f.axis]);
        ctx.fill();
      }
      for (const fi of hiddenMarks) {
        const over = props.faceFill![fi]!;
        polyPath(CFACES[fi].vi.map((k) => P[k]));
        ctx.fillStyle = alphaHex(over, 0.2);
        ctx.fill();
        ctx.setLineDash([9, 6]);
        ctx.strokeStyle = over;
        ctx.lineWidth = 3.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 늘여 보기: 면을 그 평면에서 크게 늘인 모습
      for (const fi of props.extend ?? []) {
        const f = CFACES[fi];
        const cen = f.vi.reduce((acc, k) => v(acc.x + V[k].x / 4, acc.y + V[k].y / 4, acc.z + V[k].z / 4), v(0, 0, 0));
        const big = f.vi.map((k) => proj(v(cen.x + (V[k].x - cen.x) * 2.6, cen.y + (V[k].y - cen.y) * 2.6, cen.z + (V[k].z - cen.z) * 2.6)));
        polyPath(big);
        ctx.fillStyle = "rgba(37,99,235,0.10)";
        ctx.fill();
        ctx.setLineDash([7, 5]);
        ctx.strokeStyle = "rgba(37,99,235,0.55)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      }
      // 모서리
      CEDGES.forEach((e, i) => {
        const a = P[e.i];
        const b = P[e.j];
        const o = props.edgeStyle?.[i] ?? null;
        let color = "#0f172a";
        let width = 2.6;
        let dash: number[] = [];
        if (look === "wire") {
          color = "#cbd5e1";
          width = 2;
          dash = [3, 4];
        } else if (!vis.edge[i]) {
          if (!(props.showHidden || look === "sketch")) {
            if (!o) return;
          }
          color = "#64748b";
          width = 2;
          dash = [7, 6];
        }
        if (o) {
          color = o.color;
          width = o.width ?? width;
          dash = o.dash ?? dash;
        }
        ctx.setLineDash(dash);
        ctx.strokeStyle = color;
        ctx.lineWidth = width;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.lineCap = "butt";
      });
      // 직각 표시 (두 면이 만나는 모서리 가운데)
      for (const [fa, fb] of props.rightAngles ?? []) {
        const ei = CEDGES.findIndex((e) => e.faces.includes(fa) && e.faces.includes(fb));
        if (ei < 0 || !vis.face[fa] || !vis.face[fb]) continue; // 두 면이 다 보일 때만 └ 표시
        const e = CEDGES[ei];
        const M = v((V[e.i].x + V[e.j].x) / 2, (V[e.i].y + V[e.j].y) / 2, (V[e.i].z + V[e.j].z) / 2);
        const ctr = (fi: number) => CFACES[fi].vi.reduce((acc, k) => v(acc.x + V[k].x / 4, acc.y + V[k].y / 4, acc.z + V[k].z / 4), v(0, 0, 0));
        const L = Math.min(dims.a, dims.b, dims.c) * 0.22;
        const da = norm(sub(ctr(fa), M));
        const db = norm(sub(ctr(fb), M));
        const p1 = proj(v(M.x + da.x * L, M.y + da.y * L, M.z + da.z * L));
        const p2 = proj(v(M.x + (da.x + db.x) * L, M.y + (da.y + db.y) * L, M.z + (da.z + db.z) * L));
        const p3 = proj(v(M.x + db.x * L, M.y + db.y * L, M.z + db.z * L));
        ctx.strokeStyle = vis.edge[ei] ? "#b91c1c" : "rgba(185,28,28,0.55)";
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.lineTo(p3.x, p3.y);
        ctx.stroke();
      }
      // 꼭짓점
      P.forEach((p, i) => {
        const col = props.vertColor?.[i] ?? null;
        if (!col && !props.dots) return;
        if (!col && !vis.vert[i] && !(props.showHidden || look === "sketch")) return;
        ctx.beginPath();
        ctx.arc(p.x, p.y, col ? 7 : 4.5, 0, Math.PI * 2);
        ctx.fillStyle = col ?? (vis.vert[i] ? "#0f172a" : "#94a3b8");
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 1.5;
        ctx.stroke();
      });
      // 꼭짓점 이름
      if (props.names) {
        P.forEach((p, i) => {
          const dx = p.x - C.x;
          const dy = p.y - C.y;
          const L = Math.hypot(dx, dy) || 1;
          const x = p.x + (dx / L) * 17;
          const y = p.y + (dy / L) * 17;
          ctx.font = "bold 16px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 4;
          ctx.strokeStyle = "rgba(255,255,255,0.95)";
          ctx.strokeText(VNAMES[i], x, y);
          ctx.fillStyle = props.vertColor?.[i] ?? (vis.vert[i] ? "#0f172a" : "#94a3b8");
          ctx.fillText(VNAMES[i], x, y);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        });
      }
      // 길이를 이름·색과 함께: 모서리를 굵게 칠하고 바깥쪽에 「높이 3cm」
      for (const t of tags) {
        const e = CEDGES[t.ei];
        ctx.setLineDash([]);
        ctx.lineCap = "round";
        ctx.strokeStyle = AXIS_COLOR[t.axis];
        ctx.lineWidth = 5;
        ctx.beginPath();
        ctx.moveTo(P[e.i].x, P[e.i].y);
        ctx.lineTo(P[e.j].x, P[e.j].y);
        ctx.stroke();
      }
      for (const t of tags) {
        const e = CEDGES[t.ei];
        const x = (P[e.i].x + P[e.j].x) / 2 + t.nx * t.off;
        const y = (P[e.i].y + P[e.j].y) / 2 + t.ny * t.off;
        pill(ctx, Math.max(t.hw + 2, Math.min(w - t.hw - 2, x)), Math.max(t.hh + 2, Math.min(h - t.hh - 2, y)), t.text, AXIS_COLOR[t.axis], "#ffffff", DIM_TAG_SIZE);
      }
      // 길이 (가로 ㅁㅂ · 세로 ㅂㅅ · 높이 ㄴㅂ)
      if (props.dimLabels && !props.dimNames) {
        DIM_LABEL_EDGES.forEach((ei) => {
          const e = CEDGES[ei];
          const a = P[e.i];
          const b = P[e.j];
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          let nx = -(b.y - a.y);
          let ny = b.x - a.x;
          const L = Math.hypot(nx, ny) || 1;
          nx /= L;
          ny /= L;
          if ((mx - C.x) * nx + (my - C.y) * ny < 0) {
            nx = -nx;
            ny = -ny;
          }
          pill(ctx, mx + nx * 20, my + ny * 20, `${axisLen(dims, e.axis)}cm`, "#ffffff", "#0f172a", 14);
        });
      }
      for (const tg of props.faceTags ?? []) {
        const f = CFACES[tg.fi];
        const c3 = f.vi.reduce((acc, k) => v(acc.x + V[k].x / 4, acc.y + V[k].y / 4, acc.z + V[k].z / 4), v(0, 0, 0));
        const pc = proj(c3);
        pill(ctx, pc.x, pc.y, tg.text, tg.color, "#ffffff", 13);
      }
      for (const bd of props.badges ?? []) {
        const p = proj(bd.at);
        ctx.beginPath();
        ctx.arc(p.x, p.y, 12, 0, Math.PI * 2);
        ctx.fillStyle = bd.color;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(bd.text, p.x, p.y + 0.5);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      }
      void s;
    },
    [dims, yaw, pitch, look, props.names, props.dimLabels, props.dimNames, props.fit, props.showHidden, props.dots, props.faceFill, props.translucent, props.edgeStyle, props.vertColor, props.badges, props.extend, props.rightAngles, props.faceTags, props.zoom]
  );
  const handlers = useDragTap({
    onDrag: props.onView ? (dx, dy) => props.onView!(yaw + dx * 0.01, Math.max(-1.45, Math.min(1.45, pitch + dy * 0.01))) : undefined,
    onTap: (x, y) => props.onPick?.(pickCuboid(dims, yaw, pitch, size.w, size.h, x, y, props.pickKinds ?? [], props.zoom, fitRef.current)),
    onZoom: props.onZoom ? (f) => props.onZoom!(clampZoom((props.zoom ?? 1) * f)) : undefined,
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: "none", cursor: props.onView ? "grab" : props.onPick ? "pointer" : "default" }} />;
}
// 3D 위치: 면 가운데 · 모서리 가운데 · 꼭짓점 (세어 보기 배지용)
export function elementCenter(d: Dims, p: CPick): V3 {
  const V = cuboidVerts(d);
  if (p.kind === "vert") return V[p.i];
  if (p.kind === "edge") {
    const e = CEDGES[p.i];
    return v((V[e.i].x + V[e.j].x) / 2, (V[e.i].y + V[e.j].y) / 2, (V[e.i].z + V[e.j].z) / 2);
  }
  const f = CFACES[p.i];
  const n = faceNormal(f);
  const c = f.vi.reduce((acc, k) => v(acc.x + V[k].x / 4, acc.y + V[k].y / 4, acc.z + V[k].z / 4), v(0, 0, 0));
  return v(c.x + n.x * 0.01, c.y + n.y * 0.01, c.z + n.z * 0.01);
}

// ---------- 펼친 전개도 (종이처럼) ----------
export type NPick = { kind: "pt" | "cut" | "hinge" | "face"; i: number };
export const NET_BASE = "#fdf6e3"; // 종이 느낌
function netFit(info: { faces: Rect[] }, w: number, h: number, pad = 36, zoom = 1, pan = { x: 0, y: 0 }) {
  const W = Math.max(...info.faces.map((f) => f.x + f.w));
  const H = Math.max(...info.faces.map((f) => f.y + f.h));
  const s = Math.min((w - pad * 2) / Math.max(W, 0.1), (h - pad * 2) / Math.max(H, 0.1)) * zoom;
  const ox = (w - W * s) / 2 + pan.x;
  const oy = (h - H * s) / 2 + pan.y;
  return { s, P: (x: number, y: number) => ({ x: ox + x * s, y: oy + y * s }) };
}
export function NetView2D(props: {
  info: NetInfo;
  ptNames?: boolean;
  faceNames?: boolean;
  lengths?: boolean;
  faceFill?: (string | null)[];
  ptColor?: (string | null)[];
  cutColor?: (string | null)[];
  hingeColor?: (string | null)[];
  onPick?: (p: NPick | null) => void;
  pickFacesOnly?: boolean; // 한 면씩 접기: 점·선 대신 면만 골라요
  pickKinds?: NPick["kind"][]; // 누를 수 있는 것만 (문제 풀기: 점만 · 선분만 · 면만) — 누르는 자리도 넉넉하게
  grid?: boolean; // 면 안에 1cm 모눈 (칸을 세어 길이를 알 수 있게)
  big?: boolean; // 문제 풀기 화면: 점·선·이름을 크게
  fixed?: boolean; // 끌어도 움직이지 않게
  zoom?: number;
  onZoom?: (z: number) => void;
}) {
  const { info } = props;
  const big = !!props.big;
  const zoom = props.zoom ?? 1;
  const [pan, setPan] = useState({ x: 0, y: 0 });
  useEffect(() => setPan({ x: 0, y: 0 }), [info, zoom === 1]); // eslint-disable-line react-hooks/exhaustive-deps
  const { ref, size } = useCanvas(
    (ctx, w, h) => {
      const pad = Math.min(36, Math.max(24, Math.min(w, h) * 0.1)); // 좁은 휴대폰 화면에선 여백을 줄여요 (점 이름이 잘리지 않을 만큼은 남겨요)
      const { P, s: unit } = netFit(info, w, h, pad, zoom, pan);
      const dotR = big ? Math.max(6, Math.min(11, unit * 0.2)) : Math.max(4, Math.min(7, unit * 0.16)); // 칸이 작으면 점도 작게
      const faceFont = Math.round(Math.max(11, Math.min(big ? 30 : 18, unit * 0.5)));
      const ptFont = big ? Math.round(Math.max(15, Math.min(22, unit * 0.34))) : 14;
      info.faces.forEach((f, fi) => {
        const a = P(f.x, f.y);
        const b = P(f.x + f.w, f.y + f.h);
        ctx.fillStyle = props.faceFill?.[fi] ?? NET_BASE;
        ctx.fillRect(a.x, a.y, b.x - a.x, b.y - a.y);
        if (props.faceNames) {
          ctx.font = `bold ${faceFont}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = props.faceFill?.[fi] ? "#0f172a" : "#334155";
          ctx.fillText(info.faceName[fi], (a.x + b.x) / 2, (a.y + b.y) / 2);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      });
      // 1cm 모눈 — 면 안쪽에만 옅게
      if (props.grid && unit >= 7) {
        ctx.strokeStyle = "rgba(100,116,139,0.34)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        info.faces.forEach((f) => {
          for (let k = 1; k < f.w - 1e-6; k++) {
            const a = P(f.x + k, f.y);
            const b = P(f.x + k, f.y + f.h);
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
          for (let k = 1; k < f.h - 1e-6; k++) {
            const a = P(f.x, f.y + k);
            const b = P(f.x + f.w, f.y + k);
            ctx.moveTo(a.x, a.y);
            ctx.lineTo(b.x, b.y);
          }
        });
        ctx.stroke();
      }
      // 접는 선(점선) · 자르는 선(실선)
      info.hinges.forEach(([p, q], i) => {
        const a = P(info.pts[p].x, info.pts[p].y);
        const b = P(info.pts[q].x, info.pts[q].y);
        const col = props.hingeColor?.[i] ?? null;
        ctx.setLineDash([7, 6]);
        ctx.strokeStyle = col ?? "#64748b";
        ctx.lineWidth = col ? 5 : big ? 2.5 : 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      info.cuts.forEach((e, i) => {
        const a = P(info.pts[e.p].x, info.pts[e.p].y);
        const b = P(info.pts[e.q].x, info.pts[e.q].y);
        const col = props.cutColor?.[i] ?? null;
        ctx.strokeStyle = col ?? "#0f172a";
        ctx.lineWidth = col ? (big ? 9 : 6) : big ? 3.2 : 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.lineCap = "butt";
        if (props.lengths && !col) {
          // 바깥쪽에 길이
          const mx = (a.x + b.x) / 2;
          const my = (a.y + b.y) / 2;
          const nx = -(b.y - a.y);
          const ny = b.x - a.x;
          const L = Math.hypot(nx, ny) || 1;
          const inside = info.faces.some((f) => {
            const fa = P(f.x, f.y);
            const fb = P(f.x + f.w, f.y + f.h);
            const tx = mx + (nx / L) * 6;
            const ty = my + (ny / L) * 6;
            return tx > fa.x && tx < fb.x && ty > fa.y && ty < fb.y;
          });
          const sg = inside ? -1 : 1;
          ctx.font = "bold 11px sans-serif";
          ctx.fillStyle = "#475569";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`${Math.round(e.len * 10) / 10}`, mx + (nx / L) * 11 * sg, my + (ny / L) * 11 * sg);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      });
      // 점과 이름 (점을 품은 면들의 가운데에서 바깥쪽으로)
      info.pts.forEach((pt, i) => {
        const p = P(pt.x, pt.y);
        const col = props.ptColor?.[i] ?? null;
        if (col || props.ptNames) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, col ? dotR : big ? 5 : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = col ?? "#0f172a";
          ctx.fill();
          if (col) {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
        if (!props.ptNames) return;
        const owners = info.faces.filter((f) => pt.x >= f.x - 1e-6 && pt.x <= f.x + f.w + 1e-6 && pt.y >= f.y - 1e-6 && pt.y <= f.y + f.h + 1e-6);
        let cx = 0;
        let cy = 0;
        owners.forEach((f) => {
          cx += f.x + f.w / 2;
          cy += f.y + f.h / 2;
        });
        cx /= owners.length || 1;
        cy /= owners.length || 1;
        let dx = pt.x - cx;
        let dy = pt.y - cy;
        const L = Math.hypot(dx, dy) || 1;
        dx /= L;
        dy /= L;
        const off = big ? ptFont * 0.95 + 3 : 14;
        const x = p.x + dx * off;
        const y = p.y + dy * off;
        ctx.font = `bold ${ptFont}px sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.lineWidth = 4;
        ctx.strokeStyle = "rgba(255,255,255,0.95)";
        ctx.strokeText(info.ptName[i], x, y);
        ctx.fillStyle = col ?? "#0f172a";
        ctx.fillText(info.ptName[i], x, y);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      });
    },
    [info, props.ptNames, props.faceNames, props.lengths, props.faceFill, props.ptColor, props.cutColor, props.hingeColor, props.grid, big, zoom, pan]
  );
  const kinds: NPick["kind"][] = props.pickKinds ?? (props.pickFacesOnly ? ["face"] : ["pt", "cut", "hinge", "face"]);
  const only = kinds.length === 1 ? kinds[0] : null;
  const handlers = useDragTap({
    slop: props.fixed ? 22 : undefined, // 움직이지 않는 그림은 손이 조금 미끄러져도 누른 것으로
    onDrag: (dx, dy) => (props.fixed ? undefined : setPan((p) => ({ x: p.x + dx, y: p.y + dy }))),
    onZoom: props.onZoom ? (f) => props.onZoom!(clampZoom(zoom * f)) : undefined,
    onTap: (x, y) => {
      if (!props.onPick) return;
      const { P } = netFit(info, size.w, size.h, Math.min(36, Math.max(24, Math.min(size.w, size.h) * 0.1)), zoom, pan);
      let best: NPick | null = null;
      let bd = !kinds.includes("pt") ? -1 : only === "pt" ? 34 : 16;
      info.pts.forEach((pt, i) => {
        const p = P(pt.x, pt.y);
        const dd = Math.hypot(p.x - x, p.y - y);
        if (dd < bd) {
          bd = dd;
          best = { kind: "pt", i };
        }
      });
      if (best) return props.onPick(best);
      bd = only === "cut" ? 26 : 12;
      if (kinds.includes("cut"))
        info.cuts.forEach((e, i) => {
        const a = P(info.pts[e.p].x, info.pts[e.p].y);
        const b = P(info.pts[e.q].x, info.pts[e.q].y);
          const dd = segDist(x, y, a.x, a.y, b.x, b.y);
          if (dd < bd) {
            bd = dd;
            best = { kind: "cut", i };
          }
        });
      if (kinds.includes("hinge"))
        info.hinges.forEach(([p, q], i) => {
        const a = P(info.pts[p].x, info.pts[p].y);
        const b = P(info.pts[q].x, info.pts[q].y);
          const dd = segDist(x, y, a.x, a.y, b.x, b.y);
          if (dd < bd) {
            bd = dd;
            best = { kind: "hinge", i };
          }
        });
      if (best) return props.onPick(best);
      if (!kinds.includes("face")) return props.onPick(null);
      const fi = info.faces.findIndex((f) => {
        const a = P(f.x, f.y);
        const b = P(f.x + f.w, f.y + f.h);
        return x > a.x && x < b.x && y > a.y && y < b.y;
      });
      props.onPick(fi >= 0 ? { kind: "face", i: fi } : null);
    },
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: props.fixed && !props.onPick ? "auto" : "none", cursor: props.onPick ? "pointer" : props.fixed ? "default" : "grab" }} />;
}

// ---------- 접히는 전개도 (3D) ----------
export const FOLD_VIEW = { yaw: -0.55, pitch: 0.82 };
export function FoldView3D(props: {
  faces?: NetFace[]; // 직육면체 전개도(직사각형 면)
  poly?: PolyNet; // 각기둥·각뿔 전개도(다각형 면) — faces 대신
  faceAlpha?: number; // 1보다 작으면 비쳐 보여요
  t: number | number[]; // 배열이면 면마다 접은 정도
  zoom?: number;
  onZoom?: (z: number) => void;
  trails?: { fi: number; x: number; y: number; color: string }[]; // 점이 지나온 길
  cornerTags?: { fi: number; x: number; y: number; text: string; color: string }[]; // 접힌 꼭짓점에 모인 점 이름
  yaw: number;
  pitch: number;
  onView?: (yaw: number, pitch: number) => void;
  faceFill?: (string | null)[];
  faceName?: string[];
  points?: { fi: number; x: number; y: number; color: string }[];
  segs?: { fi: number; a: { x: number; y: number }; b: { x: number; y: number }; color: string }[];
  red?: number[];
  big?: boolean; // 문제 풀기 화면: 면 이름·꼬리표를 크게
}) {
  const { t, yaw, pitch, poly } = props;
  const faces = props.faces ?? [];
  // 직사각형 면(직육면체)과 다각형 면(각기둥·각뿔)을 같은 방법으로 접어요
  const nF = poly ? poly.faces.length : faces.length;
  const parentOf = (fi: number) => (poly ? poly.faces[fi].parent : faces[fi].parent);
  const faceAt = (fi: number, tt: number | number[]) => (poly ? foldPolyFace(poly, fi, tt) : foldFace(faces, fi, tt));
  const ptAt = (fi: number, x: number, y: number, tt: number | number[]) => (poly ? polyFoldPoint(poly, fi, x, y, tt) : foldPoint(faces, fi, x, y, tt));
  const { ref } = useCanvas(
    (ctx, w, h) => {
      if (!nF) return;
      const idx = Array.from({ length: nF }, (_, i) => i);
      const F0 = idx.map((fi) => faceAt(fi, 0)); // 펼친 자리
      const flat = F0.flat();
      const W = Math.max(...flat.map((p) => p.x)) - Math.min(...flat.map((p) => p.x));
      const H = Math.max(...flat.map((p) => p.z)) - Math.min(...flat.map((p) => p.z));
      // 펼쳤을 땐 종이 전체, 다 접으면 상자가 화면에 꽉 차게 — 접는 동안 부드럽게 확대
      const done = idx.flatMap((fi) => faceAt(fi, 1));
      const ext = (k: "x" | "y" | "z") => Math.max(...done.map((p) => p[k])) - Math.min(...done.map((p) => p[k]));
      const s0 = Math.min(w, h) / (Math.max(W, H) * 1.45);
      const s1 = Math.min(w, h) / (Math.hypot(ext("x"), ext("y"), ext("z")) * 1.35);
      const others = idx.map((i) => (parentOf(i) >= 0 ? (Array.isArray(t) ? t[i] ?? 0 : t) : null)).filter((x): x is number => x != null);
      const tMin = others.length ? Math.min(...others) : 0;
      const tMax = others.length ? Math.max(...others) : 0;
      // 접는 동안은 펼친 종이가 다 보이는 크기 그대로, 거의 다 접혔을 때(70%~) 상자 크기로 부드럽게 확대
      const u = Math.max(0, Math.min(1, (tMin - 0.7) / 0.3));
      const e = u * u * (3 - 2 * u);
      const s = (s0 + (Math.max(s0, s1) - s0) * e) * (props.zoom ?? 1);
      const F = idx.map((fi) => faceAt(fi, t));
      const all = F.flat();
      const bboxMid = (P: V3[]) =>
        v(
          (Math.min(...P.map((p) => p.x)) + Math.max(...P.map((p) => p.x))) / 2,
          (Math.min(...P.map((p) => p.y)) + Math.max(...P.map((p) => p.y))) / 2,
          (Math.min(...P.map((p) => p.z)) + Math.max(...P.map((p) => p.z))) / 2
        );
      const mA = bboxMid([...all, ...flat]); // 펼친 종이와 접는 중인 모양이 함께 보이게
      const mB = bboxMid(all);
      const mid = v(mA.x + (mB.x - mA.x) * e, mA.y + (mB.y - mA.y) * e, mA.z + (mB.z - mA.z) * e);
      const proj = (p: V3) => {
        const r = rotate(v(p.x - mid.x, p.y - mid.y, p.z - mid.z), yaw, pitch);
        return { x: w / 2 + r.x * s, y: h / 2 - r.y * s, z: r.z };
      };
      // 바닥 그림자(펼친 종이가 놓인 책상)
      const L = norm(v(-0.3, 0.8, 0.5));
      const closed = !!poly && tMin > 0.999; // 다 접은 볼록 입체는 뒤쪽 면을 빼면 정확히 그려져요
      const list = F.map((pts, fi) => {
        const n = norm(cross(sub(pts[pts.length - 1], pts[0]), sub(pts[1], pts[0])));
        const nr = rotate(n, yaw, pitch);
        const pr = pts.map(proj);
        return { fi, pr, z: pr.reduce((acc, p) => acc + p.z, 0) / pr.length, front: nr.z < 0, light: 0.8 + 0.25 * Math.abs(dot(n, L)) };
      })
        .filter((d) => !closed || props.faceAlpha != null || d.front)
        .sort((p, q) => p.z - q.z);
      // 책상 위에 남은 펼친 종이 자리(흐린 점선) — 점이 지나는 길이 여기서 출발해요
      const ghostA = tMax > 0.01 ? 1 - e : 0;
      if (ghostA > 0.02) {
        ctx.save();
        ctx.globalAlpha = ghostA;
        ctx.setLineDash([5, 5]);
        for (const pts of F0) {
          const pr = pts.map(proj);
          ctx.beginPath();
          pr.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fillStyle = "rgba(148,163,184,0.10)";
          ctx.fill();
          ctx.strokeStyle = "rgba(100,116,139,0.55)";
          ctx.lineWidth = 1.2;
          ctx.stroke();
        }
        ctx.restore();
      }
      const red = new Set(props.red ?? []);
      for (const d of list) {
        ctx.beginPath();
        d.pr.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
        ctx.closePath();
        const base = red.has(d.fi) ? "#fca5a5" : props.faceFill?.[d.fi] ?? NET_BASE;
        // 종이 양쪽에 같은 그림이 있다고 보고 앞뒤 구분 없이 칠해요 (위로 접으면 바깥쪽이 종이 뒷면이라서)
        ctx.fillStyle = shade(base.startsWith("#") ? base : NET_BASE, d.light);
        if (props.faceAlpha != null) ctx.globalAlpha = props.faceAlpha;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = red.has(d.fi) ? "#dc2626" : "rgba(15,23,42,0.75)";
        ctx.lineWidth = red.has(d.fi) ? 2.5 : 1.6;
        ctx.stroke();
        // 비스듬히 누워 얇게 보이는 면은 이름이 삐져나와 옆 면에 반쯤 가려지니 쓰지 않아요
        const fs = props.big ? Math.round(Math.max(13, Math.min(26, Math.min(w, h) / 13))) : Math.round(Math.max(10, Math.min(15, Math.min(w, h) / 16))); // 휴대폰에선 작게
        const sArea = Math.abs(d.pr.reduce((acc, p, i) => { const q = d.pr[(i + 1) % d.pr.length]; return acc + p.x * q.y - q.x * p.y; }, 0)) / 2;
        if (props.faceName && sArea > fs * fs * 2.2) {
          // 먼 면부터 칠하니 가려진 면의 이름은 앞 면에 덮여요
          const cx = d.pr.reduce((acc, p) => acc + p.x, 0) / d.pr.length;
          const cy = d.pr.reduce((acc, p) => acc + p.y, 0) / d.pr.length;
          ctx.font = `bold ${fs}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#1e293b";
          ctx.fillText(props.faceName[d.fi], cx, cy);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      }
      // 점이 지나온 길 (펼친 자리 → 지금 자리)
      for (const tr of props.trails ?? []) {
        const path: { x: number; y: number }[] = [];
        for (let k = 0; k <= 24; k++) {
          const f = k / 24;
          const tk = Array.isArray(t) ? t.map((x) => x * f) : t * f;
          path.push(proj(ptAt(tr.fi, tr.x, tr.y, tk)));
        }
        if (Math.hypot(path[0].x - path[24].x, path[0].y - path[24].y) < 3) continue;
        ctx.save();
        ctx.setLineDash([3, 5]);
        ctx.strokeStyle = tr.color;
        ctx.globalAlpha = 0.75;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        path.forEach((q, k) => (k ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(path[0].x, path[0].y, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = tr.color;
        ctx.fill();
        ctx.restore();
      }
      for (const sg of props.segs ?? []) {
        const a = proj(ptAt(sg.fi, sg.a.x, sg.a.y, t));
        const b = proj(ptAt(sg.fi, sg.b.x, sg.b.y, t));
        ctx.strokeStyle = sg.color;
        ctx.lineWidth = 5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.lineCap = "butt";
      }
      // 모서리 끝(꼭짓점)마다 모인 점 이름 — 상자 가운데에서 바깥쪽으로, 뒤쪽은 흐리게
      const center = proj(mid);
      for (const tg of props.cornerTags ?? []) {
        const p = proj(ptAt(tg.fi, tg.x, tg.y, t));
        const dx = p.x - center.x;
        const dy = p.y - center.y;
        const L = Math.hypot(dx, dy) || 1;
        const tf = props.big ? 17 : 13;
        const x = p.x + (dx / L) * (tf * 2);
        const y = p.y + (dy / L) * (tf * 2);
        ctx.save();
        ctx.globalAlpha = !props.big && p.z < center.z - 0.05 ? 0.45 : 1;
        ctx.font = `bold ${tf}px sans-serif`;
        const tw = ctx.measureText(tg.text).width;
        ctx.fillStyle = tg.color;
        ctx.beginPath();
        ctx.roundRect(x - tw / 2 - tf * 0.5, y - tf * 0.85, tw + tf, tf * 1.7, tf * 0.85);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(tg.text, x, y + 0.5);
        ctx.restore();
      }
      for (const pt of props.points ?? []) {
        const p = proj(ptAt(pt.fi, pt.x, pt.y, t));
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(4, Math.min(7, Math.min(w, h) / 45)), 0, Math.PI * 2);
        ctx.fillStyle = pt.color;
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }
    },
    [faces, poly, t, yaw, pitch, props.faceAlpha, props.faceFill, props.faceName, props.points, props.segs, props.red, props.zoom, props.trails, props.cornerTags, props.big]
  );
  const handlers = useDragTap({
    onDrag: props.onView ? (dx, dy) => props.onView!(yaw + dx * 0.01, Math.max(-1.45, Math.min(1.45, pitch + dy * 0.01))) : undefined,
    onZoom: props.onZoom ? (f) => props.onZoom!(clampZoom((props.zoom ?? 1) * f)) : undefined,
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: "none", cursor: props.onView ? "grab" : "default" }} />;
}

// ---------- 모눈 위에 전개도 그리기 ----------
export function GridEditor(props: {
  cols: number;
  rows: number;
  rects: Rect[];
  piece: { w: number; h: number } | null;
  fills?: string[];
  names?: string[];
  onPlace: (r: Rect) => void;
  onRemove: (i: number) => void;
}) {
  const [hover, setHover] = useState<{ x: number; y: number } | null>(null);
  const fit = (w: number, h: number) => {
    const pad = 14;
    const s = Math.floor(Math.min((w - pad * 2) / props.cols, (h - pad * 2) / props.rows));
    const ox = Math.round((w - s * props.cols) / 2);
    const oy = Math.round((h - s * props.rows) / 2);
    return { s, ox, oy };
  };
  const cellAt = (w: number, h: number, x: number, y: number) => {
    const { s, ox, oy } = fit(w, h);
    const cx = Math.floor((x - ox) / s);
    const cy = Math.floor((y - oy) / s);
    if (cx < 0 || cy < 0 || cx >= props.cols || cy >= props.rows) return null;
    return { x: cx, y: cy };
  };
  const ghostAt = (c: { x: number; y: number }) =>
    props.piece ? { x: Math.min(c.x, props.cols - props.piece.w), y: Math.min(c.y, props.rows - props.piece.h), w: props.piece.w, h: props.piece.h } : null;
  const { ref, size } = useCanvas(
    (ctx, w, h) => {
      const { s, ox, oy } = fit(w, h);
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(ox, oy, s * props.cols, s * props.rows);
      ctx.strokeStyle = "#e2e8f0";
      ctx.lineWidth = 1;
      for (let i = 0; i <= props.cols; i++) {
        ctx.beginPath();
        ctx.moveTo(ox + i * s + 0.5, oy);
        ctx.lineTo(ox + i * s + 0.5, oy + s * props.rows);
        ctx.stroke();
      }
      for (let j = 0; j <= props.rows; j++) {
        ctx.beginPath();
        ctx.moveTo(ox, oy + j * s + 0.5);
        ctx.lineTo(ox + s * props.cols, oy + j * s + 0.5);
        ctx.stroke();
      }
      props.rects.forEach((r, i) => {
        ctx.fillStyle = props.fills?.[i] ?? "#bae6fd";
        ctx.fillRect(ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2;
        ctx.strokeRect(ox + r.x * s, oy + r.y * s, r.w * s, r.h * s);
        if (props.names?.[i]) {
          ctx.font = `bold ${Math.max(12, Math.min(18, s * 0.6))}px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#1e293b";
          ctx.fillText(props.names[i], ox + (r.x + r.w / 2) * s, oy + (r.y + r.h / 2) * s);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      });
      const g = hover ? ghostAt(hover) : null;
      if (g && !props.rects.some((r) => r.x <= hover!.x && hover!.x < r.x + r.w && r.y <= hover!.y && hover!.y < r.y + r.h)) {
        ctx.fillStyle = "rgba(99,102,241,0.25)";
        ctx.fillRect(ox + g.x * s, oy + g.y * s, g.w * s, g.h * s);
        ctx.setLineDash([5, 4]);
        ctx.strokeStyle = "#6366f1";
        ctx.lineWidth = 2;
        ctx.strokeRect(ox + g.x * s, oy + g.y * s, g.w * s, g.h * s);
        ctx.setLineDash([]);
      }
    },
    [props.cols, props.rows, props.rects, props.piece, props.fills, props.names, hover]
  );
  const handlers = useDragTap({
    onHover: (x, y) => setHover(x < 0 ? null : cellAt(size.w, size.h, x, y)),
    onTap: (x, y) => {
      const c = cellAt(size.w, size.h, x, y);
      if (!c) return;
      const hit = props.rects.findIndex((r) => r.x <= c.x && c.x < r.x + r.w && r.y <= c.y && c.y < r.y + r.h);
      if (hit >= 0) return props.onRemove(hit);
      const g = ghostAt(c);
      if (g) props.onPlace(g);
    },
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: "none", cursor: "crosshair" }} />;
}

// ---------- 작은 그림 (전개도 고르기·찾은 전개도) ----------
export function CellsThumb({ cells, size = 54, color = "#6366f1" }: { cells: Cell[]; size?: number; color?: string }) {
  const W = Math.max(...cells.map((c) => c[0])) + 1;
  const H = Math.max(...cells.map((c) => c[1])) + 1;
  const s = Math.min((size - 4) / W, (size - 4) / H);
  const ox = (size - W * s) / 2;
  const oy = (size - H * s) / 2;
  return (
    <svg width={size} height={size} aria-hidden>
      {cells.map(([x, y], i) => (
        <rect key={i} x={ox + x * s} y={oy + y * s} width={s - 1} height={s - 1} rx={1} fill={color} />
      ))}
    </svg>
  );
}
export function RectsThumb({ rects, size = 54, color = "#10b981" }: { rects: Rect[]; size?: number; color?: string }) {
  const minX = Math.min(...rects.map((r) => r.x));
  const minY = Math.min(...rects.map((r) => r.y));
  const W = Math.max(...rects.map((r) => r.x + r.w)) - minX;
  const H = Math.max(...rects.map((r) => r.y + r.h)) - minY;
  const s = Math.min((size - 4) / W, (size - 4) / H);
  const ox = (size - W * s) / 2;
  const oy = (size - H * s) / 2;
  return (
    <svg width={size} height={size} aria-hidden>
      {rects.map((r, i) => (
        <rect key={i} x={ox + (r.x - minX) * s} y={oy + (r.y - minY) * s} width={r.w * s - 1} height={r.h * s - 1} rx={1} fill={color} />
      ))}
    </svg>
  );
}
export { rectCorners };
