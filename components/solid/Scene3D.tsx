"use client";

// 돌려 보는 3D 장면 — 다각형(면)·선·이름표를 그려요 (쌓기나무로 채우기, 물 붓기, 문제 그림)
import { V3, v, rotate, cross, sub, dot, norm } from "@/lib/solid3d";
import { useCanvas, useDragTap, clampZoom, shade } from "@/components/cuboid/views";

export type Poly3 = { pts: V3[]; fill: string; alpha?: number; stroke?: string; lw?: number; cull?: boolean };
export type Line3 = { a: V3; b: V3; color: string; lw?: number; dash?: number[]; under?: boolean }; // under: 면보다 먼저(가려지게) 그려요
// p가 여러 개면 화면에서 prefer 쪽(가장 오른쪽·아래…)에 있는 자리를 골라요 — 돌려도 이름표가 바깥 모서리에 붙어 있게
export type Label3 = { p: V3 | V3[]; prefer?: "right" | "left" | "bottom" | "top"; text: string; color?: string; bg?: string; push?: number };

const L = norm(v(-0.35, 0.85, 0.45));

export default function Scene3D(props: {
  polys: Poly3[];
  lines?: Line3[];
  labels?: Label3[];
  fit?: V3[]; // 이 점들이 화면에 꽉 차게 (없으면 모든 면)
  yaw: number;
  pitch: number;
  onView?: (yaw: number, pitch: number) => void;
  zoom?: number;
  onZoom?: (z: number) => void;
}) {
  const { yaw, pitch } = props;
  const { ref } = useCanvas(
    (ctx, w, h) => {
      const fitPts = props.fit?.length ? props.fit : props.polys.flatMap((p) => p.pts);
      if (!fitPts.length) return;
      const mn = (k: "x" | "y" | "z") => Math.min(...fitPts.map((p) => p[k]));
      const mx = (k: "x" | "y" | "z") => Math.max(...fitPts.map((p) => p[k]));
      const mid = v((mn("x") + mx("x")) / 2, (mn("y") + mx("y")) / 2, (mn("z") + mx("z")) / 2);
      const R = Math.max(0.5, ...fitPts.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y, p.z - mid.z)));
      const s = (Math.min(w, h) / (R * 2.3)) * (props.zoom ?? 1);
      const proj = (p: V3) => {
        const r = rotate(v(p.x - mid.x, p.y - mid.y, p.z - mid.z), yaw, pitch);
        return { x: w / 2 + r.x * s, y: h / 2 - r.y * s, z: r.z };
      };
      const list = props.polys
        .map((p) => {
          const n = norm(cross(sub(p.pts[1], p.pts[0]), sub(p.pts[2], p.pts[0])));
          const nr = rotate(n, yaw, pitch);
          const pr = p.pts.map(proj);
          return { p, pr, z: pr.reduce((a, q) => a + q.z, 0) / pr.length, vis: nr.z > 0, light: 0.8 + 0.24 * Math.max(0, dot(n, L)) + 0.06 * Math.abs(dot(n, L)) };
        })
        .filter((d) => !d.p.cull || d.vis)
        .sort((a, b) => a.z - b.z);
      const drawLine = (ln: Line3) => {
        const a = proj(ln.a);
        const b = proj(ln.b);
        ctx.strokeStyle = ln.color;
        ctx.lineWidth = ln.lw ?? 1.5;
        ctx.setLineDash(ln.dash ?? []);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      (props.lines ?? []).filter((ln) => ln.under).forEach(drawLine);
      for (const d of list) {
        ctx.beginPath();
        d.pr.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.globalAlpha = d.p.alpha ?? 1;
        ctx.fillStyle = d.p.fill.startsWith("#") ? shade(d.p.fill, d.light) : d.p.fill;
        ctx.fill();
        ctx.globalAlpha = Math.min(1, (d.p.alpha ?? 1) + 0.35);
        if (d.p.stroke !== "none") {
          ctx.strokeStyle = d.p.stroke ?? "rgba(15,23,42,0.55)";
          ctx.lineWidth = d.p.lw ?? 1;
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }
      (props.lines ?? []).filter((ln) => !ln.under).forEach(drawLine);
      // 이름표: 장면 가운데에서 바깥쪽으로 조금 밀어 놓아요
      const c0 = proj(mid);
      for (const lb of props.labels ?? []) {
        const cands = (Array.isArray(lb.p) ? lb.p : [lb.p]).map(proj);
        const score = (q: { x: number; y: number }) => (lb.prefer === "left" ? -q.x : lb.prefer === "bottom" ? q.y : lb.prefer === "top" ? -q.y : q.x);
        const p = cands.reduce((best, q) => (score(q) > score(best) + 0.5 ? q : best), cands[0]);
        const dx = p.x - c0.x;
        const dy = p.y - c0.y;
        const Ld = Math.hypot(dx, dy) || 1;
        const push = lb.push ?? 18;
        const x = Math.max(30, Math.min(w - 30, p.x + (dx / Ld) * push));
        const y = Math.max(14, Math.min(h - 14, p.y + (dy / Ld) * push));
        ctx.font = "bold 13px sans-serif";
        const tw = ctx.measureText(lb.text).width;
        ctx.fillStyle = lb.bg ?? "#ffffff";
        ctx.beginPath();
        ctx.roundRect(x - tw / 2 - 6, y - 11, tw + 12, 22, 11);
        ctx.fill();
        if (!lb.bg) {
          ctx.strokeStyle = "#cbd5e1";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.fillStyle = lb.color ?? "#0f172a";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(lb.text, x, y + 0.5);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      }
    },
    [props.polys, props.lines, props.labels, props.fit, yaw, pitch, props.zoom]
  );
  const handlers = useDragTap({
    onDrag: props.onView ? (dx, dy) => props.onView!(yaw + dx * 0.01, Math.max(-1.45, Math.min(1.45, pitch + dy * 0.01))) : undefined,
    onZoom: props.onZoom ? (f) => props.onZoom!(clampZoom((props.zoom ?? 1) * f)) : undefined,
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: "none", cursor: props.onView ? "grab" : "default" }} />;
}

// ---------- 모양 만들기 ----------
// 상자 (x0..x1, y0..y1, z0..z1) 의 면 — 바깥쪽 법선(오른손)
export function boxFaces(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) {
  const P = (x: number, y: number, z: number) => v(x, y, z);
  return {
    bottom: [P(x0, y0, z0), P(x1, y0, z0), P(x1, y0, z1), P(x0, y0, z1)],
    top: [P(x0, y1, z0), P(x0, y1, z1), P(x1, y1, z1), P(x1, y1, z0)],
    back: [P(x0, y0, z0), P(x0, y1, z0), P(x1, y1, z0), P(x1, y0, z0)],
    front: [P(x0, y0, z1), P(x1, y0, z1), P(x1, y1, z1), P(x0, y1, z1)],
    left: [P(x0, y0, z0), P(x0, y0, z1), P(x0, y1, z1), P(x0, y1, z0)],
    right: [P(x1, y0, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, y0, z1)],
  };
}
// 밑면 다각형(x-z, 반시계)을 y0..y1 로 세운 기둥 — 바깥쪽 법선
export function prismPolys(base: { x: number; y: number }[], y0: number, y1: number): V3[][] {
  const B = base.map((p) => v(p.x, y0, p.y));
  const T = base.map((p) => v(p.x, y1, p.y));
  const n = base.length;
  const out: V3[][] = [];
  const C = v(0, (y0 + y1) / 2, 0);
  const orient = (pts: V3[]) => {
    const fc = pts.reduce((a, p) => v(a.x + p.x / pts.length, a.y + p.y / pts.length, a.z + p.z / pts.length), v(0, 0, 0));
    const nn = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
    return dot(nn, sub(fc, C)) < 0 ? [...pts].reverse() : pts;
  };
  out.push(orient(B), orient(T));
  for (let i = 0; i < n; i++) out.push(orient([B[i], B[(i + 1) % n], T[(i + 1) % n], T[i]]));
  return out;
}
export function pyramidPolys(base: { x: number; y: number }[], h: number): V3[][] {
  const B = base.map((p) => v(p.x, 0, p.y));
  const A = v(0, h, 0);
  const C = v(0, h / 4, 0);
  const orient = (pts: V3[]) => {
    const fc = pts.reduce((a, p) => v(a.x + p.x / pts.length, a.y + p.y / pts.length, a.z + p.z / pts.length), v(0, 0, 0));
    const nn = cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]));
    return dot(nn, sub(fc, C)) < 0 ? [...pts].reverse() : pts;
  };
  const out = [orient(B)];
  for (let i = 0; i < B.length; i++) out.push(orient([B[i], B[(i + 1) % B.length], A]));
  return out;
}
