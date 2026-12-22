"use client";

// 각기둥·각뿔(다각형 면) 전개도를 펼친 그림 — 점·실선(자른 모서리)·점선(접는 선)·면을 누를 수 있어요
import { useEffect, useState } from "react";
import { PolyInfo, P2, fmtNum } from "@/lib/polynet";
import { useCanvas, useDragTap, segDist, inPoly, clampZoom, NET_BASE } from "@/components/cuboid/views";

export type PPick = { kind: "pt" | "cut" | "hinge" | "face"; i: number };

function fit(info: PolyInfo, w: number, h: number, pad: number, zoom: number, pan: P2) {
  const W = Math.max(...info.pts.map((p) => p.x));
  const H = Math.max(...info.pts.map((p) => p.y));
  const s = Math.min((w - pad * 2) / Math.max(W, 0.1), (h - pad * 2) / Math.max(H, 0.1)) * zoom;
  const ox = (w - W * s) / 2 + pan.x;
  const oy = (h - H * s) / 2 + pan.y;
  return { s, P: (p: P2) => ({ x: ox + p.x * s, y: oy + p.y * s }) };
}
const cen = (P: P2[]) => ({ x: P.reduce((a, p) => a + p.x, 0) / P.length, y: P.reduce((a, p) => a + p.y, 0) / P.length });

export default function PolyNetView(props: {
  info: PolyInfo;
  ptNames?: boolean;
  faceNames?: boolean;
  faceLabel?: (string | null)[]; // 면 이름 대신 쓸 글 (넓이 식 등, 줄바꿈 \n)
  lengths?: boolean;
  faceFill?: (string | null)[];
  faceMark?: (string | null)[]; // 면 가운데 작은 표시 (✓ 등)
  ptColor?: (string | null)[];
  cutColor?: (string | null)[];
  hingeColor?: (string | null)[];
  frame?: { faces: number[]; color: string; label?: string } | null; // 여러 면을 감싼 큰 틀 (옆면 전체 = 직사각형)
  onPick?: (p: PPick | null) => void;
  pickFacesOnly?: boolean;
  zoom?: number;
  onZoom?: (z: number) => void;
}) {
  const { info } = props;
  const zoom = props.zoom ?? 1;
  const [pan, setPan] = useState({ x: 0, y: 0 });
  useEffect(() => setPan({ x: 0, y: 0 }), [info, zoom === 1]); // eslint-disable-line react-hooks/exhaustive-deps
  const padOf = (w: number, h: number) => Math.min(38, Math.max(26, Math.min(w, h) * 0.1));
  const corners = (fi: number) => info.faceCorner[fi].map((k) => info.pts[k]);
  const { ref, size } = useCanvas(
    (ctx, w, h) => {
      const { P, s: unit } = fit(info, w, h, padOf(w, h), zoom, pan);
      const dotR = Math.max(4, Math.min(7, unit * 0.16));
      const faceFont = Math.round(Math.max(11, Math.min(17, unit * 0.45)));
      info.faceCorner.forEach((_, fi) => {
        const Q = corners(fi).map(P);
        ctx.beginPath();
        Q.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
        ctx.closePath();
        ctx.fillStyle = props.faceFill?.[fi] ?? NET_BASE;
        ctx.fill();
        const c = cen(Q);
        const label = props.faceLabel?.[fi] ?? (props.faceNames ? info.faceName[fi] : null);
        if (label) {
          let lines = label.split("\n");
          const small = lines.length > 1 || label.length > 3;
          const fs = small ? Math.max(10, faceFont - 3) : faceFont;
          ctx.font = `bold ${fs}px sans-serif`;
          const lh = fs * 1.2;
          // 면이 작아서(휴대폰) 두 줄이 안 들어가면 마지막 줄(넓이)만
          const fw = Math.max(...Q.map((q) => q.x)) - Math.min(...Q.map((q) => q.x));
          const fh = Math.max(...Q.map((q) => q.y)) - Math.min(...Q.map((q) => q.y));
          const fits = (ls: string[]) => ls.length * lh <= fh * 0.85 && Math.max(...ls.map((ln) => ctx.measureText(ln).width)) <= fw * 0.85;
          if (lines.length > 1 && !fits(lines)) lines = [lines[lines.length - 1].replace(/^=/, "")];
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = "#1e293b";
          lines.forEach((ln, k) => ctx.fillText(ln, c.x, c.y + (k - (lines.length - 1) / 2) * lh));
        }
        const mark = props.faceMark?.[fi];
        if (mark) {
          ctx.font = "bold 16px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(mark, c.x, c.y + (label ? -faceFont * 1.3 : 0));
        }
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      });
      // 접는 선(점선)
      info.hinges.forEach((e, i) => {
        const a = P(info.pts[e.p]);
        const b = P(info.pts[e.q]);
        const col = props.hingeColor?.[i] ?? null;
        ctx.setLineDash([7, 6]);
        ctx.strokeStyle = col ?? "#64748b";
        ctx.lineWidth = col ? 5 : 2;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
      });
      // 자른 모서리(실선)
      info.cuts.forEach((e, i) => {
        const a = P(info.pts[e.p]);
        const b = P(info.pts[e.q]);
        const col = props.cutColor?.[i] ?? null;
        ctx.strokeStyle = col ?? "#0f172a";
        ctx.lineWidth = col ? 6 : 2.5;
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.lineCap = "butt";
        if (props.lengths && !col && unit >= 16) {
          // 면 바깥쪽에 길이
          const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const fc = cen(corners(e.fi).map(P));
          let nx = -(b.y - a.y);
          let ny = b.x - a.x;
          const L = Math.hypot(nx, ny) || 1;
          nx /= L;
          ny /= L;
          if ((m.x - fc.x) * nx + (m.y - fc.y) * ny < 0) {
            nx = -nx;
            ny = -ny;
          }
          ctx.font = "bold 11px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.lineWidth = 3;
          ctx.strokeStyle = "rgba(255,255,255,0.9)";
          const txt = fmtNum(e.len);
          ctx.strokeText(txt, m.x + nx * 10, m.y + ny * 10);
          ctx.fillStyle = "#475569";
          ctx.fillText(txt, m.x + nx * 10, m.y + ny * 10);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      });
      // 여러 면을 감싼 틀 (예: 옆면을 모두 모은 큰 직사각형)
      if (props.frame && props.frame.faces.length) {
        const Q = props.frame.faces.flatMap((fi) => corners(fi)).map(P);
        const x0 = Math.min(...Q.map((q) => q.x));
        const x1 = Math.max(...Q.map((q) => q.x));
        const y0 = Math.min(...Q.map((q) => q.y));
        const y1 = Math.max(...Q.map((q) => q.y));
        ctx.strokeStyle = props.frame.color;
        ctx.lineWidth = 4;
        ctx.setLineDash([10, 5]);
        ctx.strokeRect(x0 - 3, y0 - 3, x1 - x0 + 6, y1 - y0 + 6);
        ctx.setLineDash([]);
        if (props.frame.label) {
          ctx.font = "bold 12px sans-serif";
          const tw = ctx.measureText(props.frame.label).width;
          const lx = Math.max(tw / 2 + 8, Math.min(w - tw / 2 - 8, x0 + tw / 2 + 4)); // 왼쪽 끝에 (가운데엔 밑면이 붙어 있어서)
          const ly = y0 - 16 < 12 ? y1 + 18 : y0 - 16;
          ctx.fillStyle = props.frame.color;
          ctx.beginPath();
          ctx.roundRect(lx - tw / 2 - 7, ly - 10, tw + 14, 20, 10);
          ctx.fill();
          ctx.fillStyle = "#ffffff";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(props.frame.label, lx, ly + 0.5);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      }
      // 점과 이름 (점을 품은 면들의 가운데에서 바깥쪽으로)
      info.pts.forEach((pt, i) => {
        const p = P(pt);
        const col = props.ptColor?.[i] ?? null;
        if (col || props.ptNames) {
          ctx.beginPath();
          ctx.arc(p.x, p.y, col ? dotR : 3.5, 0, Math.PI * 2);
          ctx.fillStyle = col ?? "#0f172a";
          ctx.fill();
          if (col) {
            ctx.strokeStyle = "#ffffff";
            ctx.lineWidth = 2;
            ctx.stroke();
          }
        }
        if (!props.ptNames) return;
        const owners = info.faceCorner.map((c, fi) => (c.includes(i) ? fi : -1)).filter((fi) => fi >= 0);
        const cs = owners.map((fi) => cen(corners(fi)));
        const c = cs.length ? cen(cs) : pt;
        let dx = pt.x - c.x;
        let dy = pt.y - c.y;
        const L = Math.hypot(dx, dy) || 1;
        dx /= L;
        dy /= L;
        const x = p.x + dx * 14;
        const y = p.y + dy * 14;
        ctx.font = "bold 14px sans-serif";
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
    [info, props.ptNames, props.faceNames, props.faceLabel, props.faceMark, props.lengths, props.faceFill, props.ptColor, props.cutColor, props.hingeColor, props.frame, zoom, pan]
  );
  const handlers = useDragTap({
    onDrag: (dx, dy) => setPan((p) => ({ x: p.x + dx, y: p.y + dy })),
    onZoom: props.onZoom ? (f) => props.onZoom!(clampZoom(zoom * f)) : undefined,
    onTap: (x, y) => {
      if (!props.onPick) return;
      const { P } = fit(info, size.w, size.h, padOf(size.w, size.h), zoom, pan);
      let best: PPick | null = null;
      let bd = props.pickFacesOnly ? -1 : 16;
      info.pts.forEach((pt, i) => {
        const p = P(pt);
        const dd = Math.hypot(p.x - x, p.y - y);
        if (dd < bd) {
          bd = dd;
          best = { kind: "pt", i };
        }
      });
      if (best) return props.onPick(best);
      bd = props.pickFacesOnly ? -1 : 12;
      info.cuts.forEach((e, i) => {
        const a = P(info.pts[e.p]);
        const b = P(info.pts[e.q]);
        const dd = segDist(x, y, a.x, a.y, b.x, b.y);
        if (dd < bd) {
          bd = dd;
          best = { kind: "cut", i };
        }
      });
      info.hinges.forEach((e, i) => {
        const a = P(info.pts[e.p]);
        const b = P(info.pts[e.q]);
        const dd = segDist(x, y, a.x, a.y, b.x, b.y);
        if (dd < bd) {
          bd = dd;
          best = { kind: "hinge", i };
        }
      });
      if (best) return props.onPick(best);
      const fi = info.faceCorner.findIndex((_, k) => inPoly(x, y, corners(k).map(P)));
      props.onPick(fi >= 0 ? { kind: "face", i: fi } : null);
    },
  });
  return <canvas ref={ref} {...handlers} className="absolute inset-0 h-full w-full" style={{ touchAction: "none", cursor: props.onPick ? "pointer" : "grab" }} />;
}

// 작은 전개도 그림 (고르기 버튼용)
export function PolyThumb({ info, size = 44, color = "#6366f1" }: { info: PolyInfo; size?: number; color?: string }) {
  const W = Math.max(...info.pts.map((p) => p.x));
  const H = Math.max(...info.pts.map((p) => p.y));
  const s = (size - 4) / Math.max(W, H);
  const ox = (size - W * s) / 2;
  const oy = (size - H * s) / 2;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      {info.faceCorner.map((c, fi) => (
        <polygon
          key={fi}
          points={c.map((k) => `${ox + info.pts[k].x * s},${oy + info.pts[k].y * s}`).join(" ")}
          fill={info.net.faces[fi].role === "side" ? `${color}33` : `${color}88`}
          stroke={color}
          strokeWidth={1}
        />
      ))}
    </svg>
  );
}
