"use client";

import { useEffect, useRef, useState } from "react";
import {
  V3,
  SolidSpec,
  rotate,
  cross,
  sub,
  norm,
  dot,
  cuboidFaces,
  cuboidNetFaces,
  prismNetFaces,
  pyramidNetFaces,
  buildSolid,
  sectionAtY,
  areaXZ,
  v,
  add,
} from "@/lib/solid3d";
import CubeNetQuiz from "@/components/CubeNetQuiz";
import SolidQuiz from "@/components/SolidQuiz";
import CuboidLab from "@/components/CuboidLab";
import NetExplorer from "@/components/cuboid/NetExplorer";
import { ZoomBar, clampZoom } from "@/components/cuboid/views";
import { useWide } from "@/components/cuboid/ui";

type Mode = "view" | "stack" | "net" | "section";

const COLORS = ["#60a5fa", "#f472b6", "#34d399", "#fbbf24", "#a78bfa", "#fb7185"];

const SOLIDS = [
  { id: "box", label: "직육면체", kind: "box" as const, n: 4 },
  { id: "prism3", label: "삼각기둥", kind: "prism" as const, n: 3 },
  { id: "prism5", label: "오각기둥", kind: "prism" as const, n: 5 },
  { id: "prism6", label: "육각기둥", kind: "prism" as const, n: 6 },
  { id: "pyr3", label: "삼각뿔", kind: "pyramid" as const, n: 3 },
  { id: "pyr4", label: "사각뿔", kind: "pyramid" as const, n: 4 },
  { id: "pyr5", label: "오각뿔", kind: "pyramid" as const, n: 5 },
];

function hexToRgb(hex: string) {
  const h = hex.replace("#", "");
  return { r: parseInt(h.slice(0, 2), 16), g: parseInt(h.slice(2, 4), 16), b: parseInt(h.slice(4, 6), 16) };
}
function shade(hex: string, f: number) {
  const { r, g, b } = hexToRgb(hex);
  const c = (x: number) => Math.max(0, Math.min(255, Math.round(x * f)));
  return `rgb(${c(r)},${c(g)},${c(b)})`;
}

export default function SolidCanvas() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  const [mode, setMode] = useState<Mode>("view");
  const [solidId, setSolidId] = useState("box");
  const [a, setA] = useState(4);
  const [b, setB] = useState(3);
  const [c, setC] = useState(2);
  const [cube, setCube] = useState(false);
  const [yaw, setYaw] = useState(-0.6);
  const [pitch, setPitch] = useState(0.5);
  const [auto, setAuto] = useState(true);
  const [zoom, setZoom] = useState(1); // 확대·축소 (버튼·휠·두 손가락)
  const wide = useWide();
  const [foldT, setFoldT] = useState(0);
  const [showFaces, setShowFaces] = useState(true);
  const [showEdges, setShowEdges] = useState(true);
  const [showVerts, setShowVerts] = useState(true);
  const [showNames, setShowNames] = useState(true);
  // 쌓기나무 높이맵 (a×b 칸, 각 칸의 쌓은 높이 0..6)
  const [heights, setHeights] = useState<number[][]>(() => Array.from({ length: 4 }, () => Array(3).fill(1)));
  const [netQuiz, setNetQuiz] = useState(false);
  const [cutY, setCutY] = useState(0); // 단면 자르기 높이(-1..1 비율)
  const [solidQuiz, setSolidQuiz] = useState(false);
  const [lab, setLab] = useState(false); // 📦 5-2 직육면체 학습실
  // /3d?lab=cuboid 로 바로 열기 (평면 화면의 학습 예시에서 연결)
  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("lab") === "cuboid") {
      setLab(true);
      setAuto(false);
    }
  }, []);

  const color = COLORS[0];
  const solid = SOLIDS.find((s) => s.id === solidId)!;
  const isBox = solid.kind === "box";
  // 직육면체 전개도는 「전개도 탐구」 화면(학습실 ④와 같은 것)으로 보여 줘요
  const boxNet = mode === "net" && isBox;
  useEffect(() => {
    if (boxNet) setAuto(false);
  }, [boxNet]);
  // 전개도 탐구 화면은 위쪽 버튼 줄(입체 종류) 바로 아래부터 — 화면 폭에 따라 줄 수가 달라서 재요
  const rootRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const [netTop, setNetTop] = useState(112);
  useEffect(() => {
    const root = rootRef.current;
    const tabs = tabsRef.current;
    if (!root || !tabs || !boxNet) return;
    const on = () => setNetTop(Math.round(tabs.getBoundingClientRect().bottom - root.getBoundingClientRect().top + 8));
    on();
    const ro = new ResizeObserver(on);
    ro.observe(root);
    ro.observe(tabs);
    return () => ro.disconnect();
  }, [boxNet]);

  // 현재 입체 사양 (각기둥·각뿔은 a=밑면 크기, c=높이)
  const spec: SolidSpec = isBox
    ? { kind: "box", n: 4, a, b, c, R: 0, h: 0 }
    : { kind: solid.kind, n: solid.n, a: 0, b: 0, c: 0, R: a, h: c };
  const data = buildSolid(spec, color);
  const yHalf = Math.max(0.5, ...data.corners.map((p) => Math.abs(p.y)));
  const cutWorldY = cutY * (yHalf - 0.02);
  const sectionPoly = mode === "section" ? sectionAtY(data.faces, cutWorldY) : [];
  const sectionArea = sectionPoly.length >= 3 ? Math.round(areaXZ(sectionPoly) * 10) / 10 : 0;

  function setDim(which: "a" | "b" | "c", val: number) {
    if (cube && isBox) {
      setA(val);
      setB(val);
      setC(val);
      return;
    }
    if (which === "a") setA(val);
    else if (which === "b") setB(val);
    else setC(val);
  }
  function toggleCube() {
    setCube((on) => {
      if (!on) {
        const m = Math.round((a + b + c) / 3);
        setA(m);
        setB(m);
        setC(m);
      }
      return !on;
    });
  }

  // 가로(a)·세로(b)가 바뀌면 높이맵 크기 맞춤(기존 값 유지)
  useEffect(() => {
    setHeights((prev) => Array.from({ length: a }, (_, i) => Array.from({ length: b }, (_, j) => prev[i]?.[j] ?? 1)));
  }, [a, b]);

  const stackVolume = heights.reduce((s, col) => s + col.reduce((t, h) => t + h, 0), 0);
  const stackMaxH = Math.max(1, ...heights.flat());
  const frontMax = Array.from({ length: a }, (_, i) => Math.max(0, ...(heights[i] ?? []).map((h) => h)));
  const sideMax = Array.from({ length: b }, (_, j) => Math.max(0, ...heights.map((col) => col[j] ?? 0)));
  function bumpCell(i: number, j: number, dir: 1 | -1) {
    setHeights((prev) => prev.map((col, ci) => (ci === i ? col.map((h, cj) => (cj === j ? Math.max(0, Math.min(6, h + dir)) : h)) : col)));
  }
  // 쌓기나무: ➕ 쌓기 / ➖ 빼기 (태블릿에는 우클릭이 없어서 버튼으로 고름)
  const [stackTool, setStackTool] = useState<"add" | "remove">("add");
  // 3D 그림에서 누른 쌓기나무 면 찾기용 (마지막으로 그린 면들)
  const stackHitRef = useRef<{ poly: { x: number; y: number }[]; i: number; j: number; label?: string }[]>([]);
  // 쌓기나무로 바꾸면 자동회전을 멈추고 '앞·오른쪽·위'가 보이는 방향으로
  useEffect(() => {
    if (mode !== "stack") return;
    setAuto(false);
    setYaw(-0.6);
    setPitch(0.55);
  }, [mode]);
  function stackTap(x: number, y: number) {
    const hits = stackHitRef.current;
    const inside = (P: { x: number; y: number }[]) => {
      let c = false;
      for (let k = 0, m = P.length - 1; k < P.length; m = k++) {
        if (P[k].y > y !== P[m].y > y && x < ((P[m].x - P[k].x) * (y - P[k].y)) / (P[m].y - P[k].y) + P[k].x) c = !c;
      }
      return c;
    };
    for (let k = hits.length - 1; k >= 0; k--) {
      const h = hits[k];
      if (!inside(h.poly)) continue;
      if (stackTool === "remove") {
        if (h.label !== "바닥") bumpCell(h.i, h.j, -1);
        return;
      }
      // 윗면 → 그 위에, 옆면 → 그 옆 칸에, 빈 바닥 → 그 칸에
      const d: Record<string, [number, number]> = { 앞: [0, 1], 뒤: [0, -1], 오른쪽: [1, 0], 왼쪽: [-1, 0] };
      const [di, dj] = d[h.label ?? ""] ?? [0, 0];
      const ni = h.i + di;
      const nj = h.j + dj;
      if (ni < 0 || nj < 0 || ni >= a || nj >= b) return;
      bumpCell(ni, nj, 1);
      return;
    }
  }

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (!auto) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setYaw((y) => y + dt * 0.5);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [auto]);

  const dragRef = useRef<{ x: number; y: number; yaw: number; pitch: number; moved: boolean } | null>(null);
  const ptrs = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<number | null>(null);
  const pairDist = () => {
    const [p, q] = [...ptrs.current.values()];
    return Math.hypot(p.x - q.x, p.y - q.y);
  };
  function onDown(e: React.PointerEvent) {
    (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
    ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAuto(false);
    if (ptrs.current.size >= 2) {
      // 두 손가락: 벌리면 크게, 오므리면 작게
      pinchRef.current = pairDist();
      dragRef.current = null;
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY, yaw, pitch, moved: false };
  }
  function onMove(e: React.PointerEvent) {
    if (ptrs.current.has(e.pointerId)) ptrs.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchRef.current != null && ptrs.current.size >= 2) {
      const d0 = pinchRef.current;
      const d1 = pairDist();
      if (d0 > 0) setZoom((z) => clampZoom((z * d1) / d0));
      pinchRef.current = d1;
      return;
    }
    const d = dragRef.current;
    if (!d) return;
    if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < 6) return; // 살짝 누른 것은 '누르기'
    d.moved = true;
    setYaw(d.yaw + (e.clientX - d.x) * 0.01);
    setPitch(Math.max(-1.4, Math.min(1.4, d.pitch + (e.clientY - d.y) * 0.01)));
  }
  function onUp(e: React.PointerEvent) {
    ptrs.current.delete(e.pointerId);
    if (pinchRef.current != null) {
      if (ptrs.current.size < 2) pinchRef.current = null;
      dragRef.current = null;
      return;
    }
    const d = dragRef.current;
    dragRef.current = null;
    if (d && !d.moved && mode === "stack" && isBox) {
      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
      stackTap(e.clientX - r.left, e.clientY - r.top);
    }
  }

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !size.w || !size.h) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = size.w * dpr;
    canvas.height = size.h * dpr;
    const ctx = canvas.getContext("2d")!;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, size.w, size.h);
    if (mode === "net" && isBox) return; // 직육면체 전개도는 「전개도 탐구」 화면이 그려요

    const cx = size.w / 2;
    const cy = size.h / 2;
    const stackBox = mode === "stack" && isBox;
    const stackMaxH = Math.max(1, ...heights.flat());
    const maxDim = Math.max(a, b, stackBox ? stackMaxH : c, isBox ? 3 : a + 2, 3);
    let baseScale = (Math.min(size.w, size.h) / (maxDim * (stackBox ? 2.3 : 2.9))) * zoom;
    const L = norm(v(-0.4, 0.7, 0.6));

    const project = (p: V3) => {
      const r = rotate(p, yaw, pitch);
      const f = 9;
      const persp = f / (f - r.z / maxDim);
      return { x: cx + r.x * baseScale * persp, y: cy - r.y * baseScale * persp, depth: r.z };
    };
    const faceNormalRot = (pts: V3[]) => {
      if (pts.length < 3) return v(0, 0, 1);
      return rotate(norm(cross(sub(pts[1], pts[0]), sub(pts[2], pts[0]))), yaw, pitch);
    };

    type Draw = { pts: V3[]; color: string; label?: string; twoSided: boolean; cell?: [number, number] };
    let faces: Draw[] = [];
    const isNet = mode === "net";
    const isSection = mode === "section";
    if (mode === "view" || (mode === "stack" && !isBox) || isSection) {
      faces = data.faces.map((f) => ({ ...f, twoSided: isSection }));
    } else if (isNet) {
      if (isBox) faces = cuboidNetFaces(a, b, c, foldT, color).map((f) => ({ ...f, twoSided: true }));
      else if (solid.kind === "prism") faces = prismNetFaces(solid.n, a, c, color).map((f) => ({ ...f, twoSided: true }));
      else faces = pyramidNetFaces(solid.n, a, c, color).map((f) => ({ ...f, twoSided: true }));
      // 펼친 그림이 화면 밖으로 나가지 않게: 가운데로 옮기고 크기를 맞춰요
      const all = faces.flatMap((f) => f.pts);
      if (all.length) {
        const lo = v(Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.min(...all.map((p) => p.z)));
        const hi = v(Math.max(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y)), Math.max(...all.map((p) => p.z)));
        const mid = v((lo.x + hi.x) / 2, (lo.y + hi.y) / 2, (lo.z + hi.z) / 2);
        faces = faces.map((f) => ({ ...f, pts: f.pts.map((p) => sub(p, mid)) }));
        const R = Math.max(...all.map((p) => Math.hypot(p.x - mid.x, p.y - mid.y, p.z - mid.z)), 0.1);
        baseScale = Math.min(baseScale, ((Math.min(size.w, size.h) * 0.42) / R) * zoom);
      }
    } else if (stackBox) {
      // 바닥에 놓인 칸(가로 i → x, 세로 j → 앞뒤 z, 아래 줄일수록 앞) 위로 높이만큼(y) 쌓아요
      const hx = a / 2;
      const hy = b / 2;
      const maxH = Math.max(1, ...heights.flat());
      const hz = maxH / 2;
      for (let i = 0; i < a; i++)
        for (let j = 0; j < b; j++) {
          const col = heights[i]?.[j] ?? 0;
          for (let kk = 0; kk < col; kk++) {
            const o = v(i - hx, kk - hz, j - hy);
            cuboidFaces(1, 1, 1, color).forEach((f) =>
              faces.push({ pts: f.pts.map((p) => add(p, add(o, v(0.5, 0.5, 0.5)))), color, label: f.label, twoSided: false, cell: [i, j] })
            );
          }
        }
    }

    const drawList = faces
      .map((f) => {
        const nr = faceNormalRot(f.pts);
        const proj = f.pts.map(project);
        const depth = proj.reduce((s, p) => s + p.depth, 0) / proj.length;
        const facing = nr.z > 0;
        const bright = 0.55 + 0.5 * Math.abs(dot(nr, L));
        return { f, proj, depth, facing, bright };
      })
      .filter((d) => d.f.twoSided || d.facing)
      .sort((x, y) => x.depth - y.depth);

    // 쌓기나무: 바닥 칸과 '앞' 표시 (위에서 본 칸과 같은 배치)
    const stackHits: { poly: { x: number; y: number }[]; i: number; j: number; label?: string }[] = [];
    if (stackBox) {
      const hx = a / 2;
      const hy = b / 2;
      const fy = -Math.max(1, ...heights.flat()) / 2;
      for (let i = 0; i < a; i++)
        for (let j = 0; j < b; j++) {
          const q = [v(i - hx, fy, j - hy), v(i + 1 - hx, fy, j - hy), v(i + 1 - hx, fy, j + 1 - hy), v(i - hx, fy, j + 1 - hy)].map(project);
          ctx.beginPath();
          q.forEach((p, k) => (k ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.fillStyle = "rgba(148,163,184,0.16)";
          ctx.fill();
          ctx.strokeStyle = "rgba(100,116,139,0.45)";
          ctx.lineWidth = 1;
          ctx.stroke();
          stackHits.push({ poly: q, i, j, label: "바닥" });
        }
      const tag = (p: V3, text: string) => {
        const s = project(p);
        ctx.font = "bold 13px sans-serif";
        const w = ctx.measureText(text).width;
        ctx.fillStyle = "rgba(15,23,42,0.75)";
        ctx.beginPath();
        ctx.roundRect(s.x - w / 2 - 7, s.y - 10, w + 14, 20, 10);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, s.x, s.y + 0.5);
        ctx.textAlign = "start";
        ctx.textBaseline = "alphabetic";
      };
      tag(v(0, fy, hy + 0.75), "앞");
    }

    if (showFaces || mode !== "view") {
      for (const d of drawList) {
        if (stackBox && d.f.cell) stackHits.push({ poly: d.proj, i: d.f.cell[0], j: d.f.cell[1], label: d.f.label });
        ctx.beginPath();
        ctx.moveTo(d.proj[0].x, d.proj[0].y);
        for (let i = 1; i < d.proj.length; i++) ctx.lineTo(d.proj[i].x, d.proj[i].y);
        ctx.closePath();
        ctx.fillStyle = shade(d.f.color, Math.min(1.15, d.bright));
        ctx.globalAlpha = isSection ? 0.22 : isNet ? 0.92 : 1;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = isSection ? "rgba(15,23,42,0.25)" : "rgba(15,23,42,0.55)";
        ctx.lineWidth = 1;
        ctx.stroke();
        if (showNames && !isSection && !stackBox && d.f.label && (d.facing || isNet)) {
          const ccx = d.proj.reduce((s, p) => s + p.x, 0) / d.proj.length;
          const ccy = d.proj.reduce((s, p) => s + p.y, 0) / d.proj.length;
          ctx.font = "bold 12px sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const tw = ctx.measureText(d.f.label).width;
          ctx.fillStyle = "rgba(15,23,42,0.6)";
          ctx.fillRect(ccx - tw / 2 - 5, ccy - 9, tw + 10, 18);
          ctx.fillStyle = "#fff";
          ctx.fillText(d.f.label, ccx, ccy);
          ctx.textAlign = "start";
          ctx.textBaseline = "alphabetic";
        }
      }
    }

    if (mode === "view") {
      if (showEdges) {
        ctx.strokeStyle = "#0f172a";
        ctx.lineWidth = 2.5;
        for (const [p1, p2] of data.edges) {
          const s1 = project(p1);
          const s2 = project(p2);
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
        }
      }
      if (showVerts) {
        for (const corner of data.corners) {
          const s = project(corner);
          ctx.beginPath();
          ctx.arc(s.x, s.y, 5, 0, Math.PI * 2);
          ctx.fillStyle = "#f59e0b";
          ctx.fill();
          ctx.strokeStyle = "#92400e";
          ctx.lineWidth = 1.5;
          ctx.stroke();
        }
      }
    }

    if (isSection) {
      // 자르는 평면(반투명 사각형) + 단면 다각형(굵은 외곽 + 채움)
      const xs = data.corners.map((p) => p.x);
      const zs = data.corners.map((p) => p.z);
      const minX = Math.min(...xs) - 0.2;
      const maxX = Math.max(...xs) + 0.2;
      const minZ = Math.min(...zs) - 0.2;
      const maxZ = Math.max(...zs) + 0.2;
      const plane = [v(minX, cutWorldY, minZ), v(maxX, cutWorldY, minZ), v(maxX, cutWorldY, maxZ), v(minX, cutWorldY, maxZ)].map(project);
      ctx.beginPath();
      ctx.moveTo(plane[0].x, plane[0].y);
      for (let i = 1; i < plane.length; i++) ctx.lineTo(plane[i].x, plane[i].y);
      ctx.closePath();
      ctx.fillStyle = "rgba(148,163,184,0.18)";
      ctx.fill();
      ctx.strokeStyle = "rgba(100,116,139,0.5)";
      ctx.setLineDash([6, 4]);
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.setLineDash([]);
      if (sectionPoly.length >= 3) {
        const sp = sectionPoly.map(project);
        ctx.beginPath();
        ctx.moveTo(sp[0].x, sp[0].y);
        for (let i = 1; i < sp.length; i++) ctx.lineTo(sp[i].x, sp[i].y);
        ctx.closePath();
        ctx.fillStyle = "rgba(244,63,94,0.5)";
        ctx.fill();
        ctx.strokeStyle = "#e11d48";
        ctx.lineWidth = 3;
        ctx.stroke();
      }
    }
    stackHitRef.current = stackHits;
  }, [size, mode, solidId, a, b, c, yaw, pitch, foldT, showFaces, showEdges, showVerts, showNames, color, isBox, solid.kind, solid.n, data, heights, cutY, cutWorldY, sectionPoly, zoom]);

  const seg = (active: boolean) =>
    `rounded-lg px-3 py-1.5 text-sm font-bold transition ${active ? "bg-indigo-600 text-white" : "bg-white text-slate-600 hover:bg-slate-50 border border-slate-200"}`;

  return (
    <div ref={rootRef} className="relative h-full w-full overflow-hidden bg-gradient-to-b from-slate-50 to-slate-100">
      <div ref={wrapRef} className="absolute inset-0" style={{ touchAction: "none", cursor: dragRef.current ? "grabbing" : "grab" }}>
        <canvas
          ref={canvasRef}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onWheel={(e) => setZoom((z) => clampZoom(z * (e.deltaY < 0 ? 1.12 : 1 / 1.12)))}
          className="h-full w-full"
        />
      </div>
      {!boxNet && <ZoomBar zoom={zoom} set={setZoom} className="absolute right-3 top-1/2 z-10 -translate-y-1/2 sm:top-[45%]" />}

      {boxNet && (
        <div className="absolute inset-x-0 bottom-0 z-[5] border-t border-slate-200 bg-slate-50" style={{ top: netTop }}>
          <NetExplorer
            key={`${a}-${b}-${c}`}
            wide={wide}
            initialDims={{ a, b, c }}
            extra={
              <button onClick={() => setNetQuiz(true)} className="mb-2 w-full rounded-xl bg-indigo-600 px-3 py-2.5 text-sm font-bold text-white hover:bg-indigo-700">
                🧩 정육면체 전개도 맞추기 퀴즈 (11가지)
              </button>
            }
          />
        </div>
      )}

      {/* 상단 바 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl border border-slate-200 bg-white/90 px-3 py-2 shadow-lg backdrop-blur">
          <a href="/" className="whitespace-nowrap text-sm font-bold text-slate-400 hover:text-slate-700" title="평면 도형 학습으로">← 평면</a>
          <span className="mx-1 h-5 w-px bg-slate-200" />
          <span className="whitespace-nowrap text-base font-extrabold text-slate-800">🧊 <span className="hidden sm:inline">임선생의 도형학습 · </span>입체</span>
        </div>
        <div className="pointer-events-auto flex max-w-full flex-wrap items-center gap-1.5 rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-lg backdrop-blur">
          <button onClick={() => setMode("view")} className={seg(mode === "view")} title="입체보기">📦<span className="hidden sm:inline"> 입체보기</span></button>
          <button onClick={() => setMode("stack")} className={seg(mode === "stack")} title="쌓기나무">🧊<span className="hidden sm:inline"> 쌓기나무</span></button>
          <button onClick={() => setMode("net")} className={seg(mode === "net")} title="전개도">📄<span className="hidden sm:inline"> 전개도</span></button>
          <button onClick={() => setMode("section")} className={seg(mode === "section")} title="단면">✂️<span className="hidden sm:inline"> 단면</span></button>
          <button
            onClick={() => {
              setLab(true);
              setAuto(false);
            }}
            className="rounded-lg bg-amber-500 px-3 py-1.5 text-sm font-bold text-white shadow hover:bg-amber-600"
            title="5학년 2학기 「직육면체」 단원 학습실"
          >
            📦<span className="hidden sm:inline"> 직육면체 단원</span>
          </button>
          <button onClick={() => setSolidQuiz(true)} className="rounded-lg bg-rose-500 px-3 py-1.5 text-sm font-bold text-white hover:bg-rose-600" title="퀴즈">❓<span className="hidden sm:inline"> 퀴즈</span></button>
        </div>
      </div>

      {/* 입체 종류 선택 (상단 중앙) */}
      <div ref={tabsRef} className="pointer-events-auto absolute left-1/2 top-28 z-10 flex max-w-[94vw] -translate-x-1/2 flex-wrap justify-center gap-1 rounded-2xl border border-slate-200 bg-white/90 p-1.5 shadow-lg backdrop-blur sm:top-16">
        {SOLIDS.map((s) => (
          <button
            key={s.id}
            onClick={() => {
              setSolidId(s.id);
              if (s.id !== "box") setCube(false);
            }}
            className={`rounded-lg px-2.5 py-1 text-xs font-bold transition ${solidId === s.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
          >
            {s.label}
          </button>
        ))}
      </div>

      {!boxNet && (
        <>
      {/* 좌하단: 크기 조절 */}
      <div className="pointer-events-auto absolute bottom-3 left-3 w-[min(45vw,300px)] rounded-2xl border border-slate-200 bg-white/95 p-2.5 shadow-xl backdrop-blur sm:w-[min(86vw,300px)] sm:p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-sm font-extrabold text-slate-700">📏 크기 (cm)</span>
          {isBox && (
            <button onClick={toggleCube} className={`rounded-lg px-2 py-1 text-xs font-bold ${cube ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>
              정육면체 {cube ? "ON" : "OFF"}
            </button>
          )}
        </div>
        {(isBox
          ? mode === "stack"
            ? ([["가로", a, "a"], ["세로", b, "b"]] as const)
            : ([["가로", a, "a"], ["세로", b, "b"], ["높이", c, "c"]] as const)
          : ([["밑면 크기", a, "a"], ["높이", c, "c"]] as const)
        ).map(([lbl, val, key]) => (
          <div key={key} className="mb-1.5 flex items-center gap-2">
            <span className="w-16 text-xs font-bold text-slate-500">{lbl}</span>
            <input type="range" min={1} max={6} value={val} onChange={(e) => setDim(key, parseInt(e.target.value))} className="flex-1 accent-indigo-600" />
            <span className="w-8 text-right text-sm font-extrabold text-slate-800">{val}</span>
          </div>
        ))}
        {mode === "stack" && isBox && (
          <div className="mt-1 rounded-xl bg-slate-50 p-2">
            <div className="mb-1.5 flex gap-1">
              <button onClick={() => setStackTool("add")} className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${stackTool === "add" ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>
                ➕ 쌓기
              </button>
              <button onClick={() => setStackTool("remove")} className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${stackTool === "remove" ? "bg-rose-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>
                ➖ 빼기
              </button>
            </div>
            <div className="mb-1 text-[11px] font-bold leading-snug text-slate-500">위에서 본 칸 — 칸을 누르면 그 자리에 {stackTool === "add" ? "하나 더 쌓아요" : "하나 빼요"}. 그림의 쌓기나무를 눌러도 돼요.</div>
            <div className="text-center text-[10px] font-bold text-slate-400">↑ 뒤</div>
            <div className="inline-grid gap-0.5" style={{ gridTemplateColumns: `repeat(${a}, minmax(0,1fr))` }}>
              {Array.from({ length: b }).map((_, j) =>
                Array.from({ length: a }).map((__, i) => {
                  const h = heights[i]?.[j] ?? 0;
                  return (
                    <button
                      key={`${i}-${j}`}
                      onClick={() => bumpCell(i, j, stackTool === "add" ? 1 : -1)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        bumpCell(i, j, -1);
                      }}
                      className="grid h-7 w-7 place-items-center rounded text-xs font-extrabold"
                      style={{ backgroundColor: h ? `rgba(96,165,250,${0.25 + h * 0.12})` : "#e2e8f0", color: h ? "#1e3a8a" : "#94a3b8" }}
                    >
                      {h || ""}
                    </button>
                  );
                })
              )}
            </div>
            <div className="text-center text-[10px] font-bold text-indigo-500">앞 ↓ (그림에서 앞쪽 줄)</div>
          </div>
        )}
        <div className="mt-2 flex items-center gap-2">
          <button onClick={() => setAuto((v) => !v)} className={`flex-1 rounded-lg px-2 py-1.5 text-xs font-bold ${auto ? "bg-indigo-600 text-white" : "border border-slate-200 bg-white text-slate-600"}`}>
            {auto ? "⏸ 자동회전 끄기" : "▶ 자동회전"}
          </button>
          <span className="text-[11px] text-slate-400">드래그=돌리기</span>
        </div>
      </div>

      {/* 우하단: 정보/도구 */}
      <div className="pointer-events-auto absolute bottom-3 right-3 w-[min(45vw,300px)] rounded-2xl border border-slate-200 bg-white/95 p-2.5 shadow-xl backdrop-blur sm:w-[min(86vw,300px)] sm:p-3">
        {mode === "net" ? (
          <>
            <div className="mb-2 text-sm font-extrabold text-slate-700">📄 {data.name} 전개도</div>
            {isBox ? (
              <>
                <input type="range" min={0} max={100} value={Math.round(foldT * 100)} onChange={(e) => setFoldT(parseInt(e.target.value) / 100)} className="w-full accent-indigo-600" />
                <div className="mt-1 flex justify-between text-xs font-bold text-slate-500">
                  <button onClick={() => setFoldT(0)} className="hover:text-indigo-600">펼치기</button>
                  <span>{Math.round(foldT * 100)}%</span>
                  <button onClick={() => setFoldT(1)} className="hover:text-indigo-600">접기 ▶</button>
                </div>
                <div className="mt-2 text-xs leading-relaxed text-slate-500">슬라이더로 전개도가 상자로 접히는 걸 관찰해요. 면 {data.counts.faces}개가 어떻게 모이는지 보세요!</div>
                <button
                  onClick={() => setNetQuiz(true)}
                  className="mt-2 w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white hover:bg-indigo-700"
                >
                  🧩 전개도 맞추기 퀴즈 (11가지)
                </button>
              </>
            ) : (
              <div className="text-xs leading-relaxed text-slate-500">
                펼친 전개도예요. 옆면 <b className="text-slate-800">{solid.n}개</b> + 밑면이 모여 {data.name}을 만들어요. <span className="text-slate-400">(접기 애니메이션은 직육면체에서)</span>
              </div>
            )}
          </>
        ) : mode === "section" ? (
          <>
            <div className="mb-2 text-sm font-extrabold text-slate-700">✂️ 단면 (수평으로 자르기)</div>
            <input type="range" min={-95} max={95} value={Math.round(cutY * 100)} onChange={(e) => setCutY(parseInt(e.target.value) / 100)} className="w-full accent-rose-500" />
            <div className="mt-1 flex justify-between text-[11px] font-bold text-slate-400"><span>아래</span><span>가운데</span><span>위</span></div>
            <div className="mt-2 flex items-center gap-3">
              <div className="rounded-xl border border-slate-200 bg-white p-1">
                <SectionShape poly={sectionPoly} />
              </div>
              <div>
                <div className="text-[10px] font-semibold text-slate-400">단면 넓이</div>
                <div className="text-xl font-extrabold text-rose-600">{sectionArea}cm²</div>
              </div>
            </div>
            <div className="mt-2 text-[11px] leading-relaxed text-slate-400">
              {solid.kind === "pyramid" ? "뿔은 위로 갈수록 단면이 작아져요." : isBox || solid.kind === "prism" ? "기둥은 어디를 잘라도 단면이 똑같아요!" : ""}
            </div>
          </>
        ) : mode === "stack" && isBox ? (
          <>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-700">🧊 쌓기나무</span>
              <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700">부피 = 쌓은 칸 수</span>
            </div>
            <Stat label="쌓은 쌓기나무(부피)" value={`${stackVolume}개 = ${stackVolume}cm³`} big />
            <div className="mt-2 text-[11px] font-bold text-slate-500">세 방향에서 본 모양</div>
            <div className="mt-1 flex gap-2">
              <ViewBox title="위에서">
                <NumGrid cols={a} rows={b} val={(i, j) => heights[i]?.[j] ?? 0} />
              </ViewBox>
              <ViewBox title="앞에서">
                <SilGrid cols={a} maxH={stackMaxH} colH={(i) => frontMax[i]} />
              </ViewBox>
              <ViewBox title="오른쪽 옆에서">
                <SilGrid cols={b} maxH={stackMaxH} colH={(k) => sideMax[b - 1 - k]} />
              </ViewBox>
            </div>
            <div className="mt-2 text-[11px] leading-relaxed text-slate-400">칸이나 그림의 쌓기나무를 눌러 쌓고, 세 방향에서 본 모양이 어떻게 바뀌는지 보세요!</div>
          </>
        ) : (
          <>
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-extrabold text-slate-700">{data.name}</span>
              {mode === "stack" && !isBox && <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700">쌓기나무는 직육면체</span>}
            </div>
            <div className="grid grid-cols-3 gap-1.5 text-center">
              <Stat label="면" value={`${data.counts.faces}`} />
              <Stat label="모서리" value={`${data.counts.edges}`} />
              <Stat label="꼭짓점" value={`${data.counts.verts}`} />
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-1.5">
              <Stat label="겉넓이" value={data.surfaceText} big />
              <Stat label="부피" value={data.volumeText} big />
            </div>
            {mode === "view" && (
              <div className="mt-2 flex flex-wrap gap-1">
                <Toggle on={showFaces} set={setShowFaces} label="면" />
                <Toggle on={showEdges} set={setShowEdges} label="모서리" />
                <Toggle on={showVerts} set={setShowVerts} label="꼭짓점" />
                <Toggle on={showNames} set={setShowNames} label="이름" />
              </div>
            )}
          </>
        )}
      </div>
        </>
      )}

      {netQuiz && <CubeNetQuiz onClose={() => setNetQuiz(false)} />}
      {solidQuiz && <SolidQuiz onClose={() => setSolidQuiz(false)} />}
      {lab && (
        <CuboidLab
          onExit={() => {
            setLab(false);
            if (window.location.search) window.history.replaceState(null, "", "/3d");
          }}
        />
      )}
    </div>
  );
}

function Stat({ label, value, big }: { label: string; value: string; big?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-1.5">
      <div className="text-[10px] font-semibold text-slate-400">{label}</div>
      <div className={`font-extrabold text-slate-900 ${big ? "text-lg" : "text-base"}`}>{value}</div>
    </div>
  );
}

function SectionShape({ poly }: { poly: { x: number; z: number }[] }) {
  const S = 70;
  if (poly.length < 3) return <div className="grid h-[70px] w-[70px] place-items-center text-[10px] text-slate-300">없음</div>;
  const xs = poly.map((p) => p.x);
  const zs = poly.map((p) => p.z);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const w = Math.max(0.5, maxX - minX);
  const h = Math.max(0.5, maxZ - minZ);
  const sc = (S - 12) / Math.max(w, h);
  const pts = poly.map((p) => `${6 + (p.x - minX) * sc},${6 + (p.z - minZ) * sc}`).join(" ");
  return (
    <svg width={S} height={S}>
      <polygon points={pts} fill="rgba(244,63,94,0.4)" stroke="#e11d48" strokeWidth="2" />
    </svg>
  );
}

function ViewBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-1">
      <span className="text-[10px] font-bold text-slate-500">{title}</span>
      <div className="rounded-lg border border-slate-200 bg-white p-1">{children}</div>
    </div>
  );
}

function NumGrid({ cols, rows, val }: { cols: number; rows: number; val: (i: number, j: number) => number }) {
  return (
    <div className="inline-grid gap-px" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
      {Array.from({ length: rows }).map((_, j) =>
        Array.from({ length: cols }).map((__, i) => {
          const h = val(i, j);
          return (
            <div
              key={`${i}-${j}`}
              className="grid h-4 w-4 place-items-center rounded-[2px] text-[9px] font-bold"
              style={{ backgroundColor: h ? `rgba(96,165,250,${0.3 + h * 0.1})` : "#f1f5f9", color: h ? "#1e3a8a" : "#cbd5e1" }}
            >
              {h || ""}
            </div>
          );
        })
      )}
    </div>
  );
}

function SilGrid({ cols, maxH, colH }: { cols: number; maxH: number; colH: (i: number) => number }) {
  return (
    <div className="inline-grid gap-px" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0,1fr))` }}>
      {Array.from({ length: maxH }).map((_, r) =>
        Array.from({ length: cols }).map((__, i) => {
          const fromBottom = maxH - 1 - r; // 위에서부터 그리되 아래가 채워지도록
          const filled = fromBottom < colH(i);
          return (
            <div
              key={`${i}-${r}`}
              className="h-4 w-4 rounded-[2px]"
              style={{ backgroundColor: filled ? "#60a5fa" : "#f1f5f9" }}
            />
          );
        })
      )}
    </div>
  );
}

function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <button onClick={() => set(!on)} className={`rounded-lg border px-2 py-1 text-xs font-bold ${on ? "border-indigo-400 bg-indigo-50 text-indigo-700" : "border-slate-200 bg-white text-slate-400"}`}>
      {label}
    </button>
  );
}
