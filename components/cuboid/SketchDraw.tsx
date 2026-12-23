"use client";

// ✏️ 겨냥도 직접 그리기 — 점종이에 점과 점을 이어 직육면체의 겨냥도를 그려요
//  ① 점선 긋기(보이지 않는 모서리 3개) → ② 이어 그리기(앞면만 주어짐) → ③ 보고 그리기(빈 점종이) → ④ 내 마음대로
import { useEffect, useRef, useState } from "react";
import { STD_VIEW } from "@/lib/cuboid";
import { Pt, Seg, SketchCheck, SketchProblem, checkSketch, makeSketchProblem, mergeSegs, orient, pickSeg, sameSeg } from "@/lib/drawcheck";
import { CuboidView } from "@/components/cuboid/views";
import { Chip, Card, Toggle, Split, Pane, AXIS_COLOR } from "@/components/cuboid/ui";
import { DrawBoard, DrawTools, DrawTool } from "@/components/cuboid/DrawBoard";

const COLS = 12;
const ROWS = 9;
type Level = 1 | 2 | 3 | 4;
const LEVELS: { id: Level; label: string }[] = [
  { id: 1, label: "① 점선 긋기" },
  { id: 2, label: "② 이어 그리기" },
  { id: 3, label: "③ 보고 그리기" },
  { id: 4, label: "④ 내 마음대로" },
];
const FACE_TINT = ["rgba(96,165,250,0.30)", "rgba(52,211,153,0.30)", "rgba(251,191,36,0.32)"];

export default function SketchDraw({ wide, head }: { wide: boolean; head: React.ReactNode }) {
  const [level, setLevel] = useState<Level>(1);
  const [prob, setProb] = useState<SketchProblem | null>(() => makeSketchProblem(1));
  const [mine, setMine] = useState<Seg[]>([]);
  const [hist, setHist] = useState<Seg[][]>([]);
  const [tool, setTool] = useState<DrawTool>("dash");
  const [res, setRes] = useState<SketchCheck | null>(null);
  const [guide, setGuide] = useState(false);
  const [stars, setStars] = useState(0);
  const [view, setView] = useState(STD_VIEW);
  const [note, setNote] = useState<string | null>(null);
  const noteTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const say = (m: string) => {
    setNote(m);
    if (noteTimer.current) clearTimeout(noteTimer.current);
    noteTimer.current = setTimeout(() => setNote(null), 2000);
  };
  // 확인하면 결과가 보이게 (휴대폰에서는 설명 칸이 그림 아래에 있어요)
  const resRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (res) resRef.current?.scrollIntoView({ block: "nearest" });
  }, [res]);
  const given = prob?.given ?? [];
  const all = [...given, ...mine];
  const solved = !!res?.ok;

  function start(lv: Level) {
    setLevel(lv);
    setProb(lv === 4 ? null : makeSketchProblem(lv));
    setMine([]);
    setHist([]);
    setRes(null);
    setGuide(false);
    setTool(lv === 1 ? "dash" : "solid");
    setView(STD_VIEW);
  }
  function apply(next: Seg[]) {
    setHist([...hist, mine].slice(-80));
    setMine(next);
    setRes(null);
  }
  function onLine(a: Pt, b: Pt) {
    const s = orient({ a, b, dash: tool === "dash" });
    if (given.some((g) => sameSeg(g, s))) return say("이미 그려져 있는 모서리예요.");
    const i = mine.findIndex((m) => sameSeg(m, s));
    if (i >= 0) {
      if (mine[i].dash !== s.dash) apply(mine.map((m, k) => (k === i ? s : m))); // 같은 자리에 다시 그으면 실선 ↔ 점선
    } else apply([...mine, s]);
  }
  function onErase(x: number, y: number) {
    const i = pickSeg(mine, x, y);
    if (i >= 0) apply(mine.filter((_, k) => k !== i));
    else if (
      pickSeg(
        given.map((g) => ({ ...g, locked: false })),
        x,
        y,
        0.2,
      ) >= 0
    )
      say("미리 그려 둔 선은 지울 수 없어요.");
  }
  function check() {
    const r = checkSketch(all, prob?.want);
    setRes(r);
    if (r.ok) setStars((n) => n + 1);
  }
  const merged = mergeSegs(all);
  const nSolid = merged.filter((s) => !s.dash).length;
  const nDash = merged.length - nSolid;

  const mission =
    level === 1 ? (
      <>
        보이는 모서리 9개는 그려 두었어요. <b>보이지 않는 모서리 3개</b>를 <b>점선</b>으로 그어 겨냥도를 완성해요.
      </>
    ) : level === 2 ? (
      <>
        앞면과 안쪽으로 들어가는 모서리 하나만 그려 두었어요. <b>나머지 모서리 7개</b>를 그려요 — 보이는 모서리는 실선, 보이지 않는 모서리는 점선!
      </>
    ) : level === 3 && prob?.want ? (
      <>
        아래 상자의 겨냥도를 그려요. 앞면은 <b style={{ color: AXIS_COLOR[0] }}>가로 {prob.want.w}칸</b> · <b style={{ color: AXIS_COLOR[1] }}>높이 {prob.want.h}칸</b>
        (한 칸 = 1cm)으로, 안쪽으로 들어가는 <b style={{ color: AXIS_COLOR[2] }}>세로</b> 모서리는 비스듬히 그려요.
      </>
    ) : (
      <>크기와 모양을 마음대로 정해서 직육면체의 겨냥도를 그려요. 정육면체도 좋아요!</>
    );

  return (
    <Split
      wide={wide}
      a={
        <Pane title="✏️ 점종이 (점 사이 한 칸 = 1cm)">
          {level === 3 && prob?.want && (
            <div className="pointer-events-none absolute right-3 top-2 z-10 whitespace-nowrap rounded-full bg-white/90 px-2 py-0.5 text-[11px] font-extrabold">
              <span style={{ color: AXIS_COLOR[0] }}>가로 {prob.want.w}칸</span> <span className="text-slate-300">·</span> <span style={{ color: AXIS_COLOR[1] }}>높이 {prob.want.h}칸</span>
            </div>
          )}
          <DrawBoard
            cols={COLS}
            rows={ROWS}
            paper="dots"
            segs={all}
            guide={guide && prob ? prob.answer : undefined}
            tool={tool}
            onLine={onLine}
            onErase={onErase}
            bad={res && !res.ok ? res.bad : undefined}
            done={solved}
            polys={
              solved
                ? res!.faces?.map((pts, i) => ({
                    pts,
                    color: FACE_TINT[i % 3],
                  }))
                : undefined
            }
            locked={solved}
          />
          {note && <div className="pointer-events-none absolute inset-x-3 top-9 z-10 mx-auto max-w-sm rounded-xl bg-amber-100 px-3 py-2 text-center text-xs font-bold text-amber-900 shadow">{note}</div>}
          <DrawTools
            tool={tool}
            setTool={setTool}
            onUndo={() => {
              if (!hist.length) return;
              setMine(hist[hist.length - 1]);
              setHist(hist.slice(0, -1));
              setRes(null);
            }}
            canUndo={hist.length > 0}
            onClear={() => mine.length && apply([])}
            canClear={mine.length > 0}
            onCheck={check}
            canCheck={mine.length > 0}
            disabled={solved}
          />
        </Pane>
      }
      panel={
        <>
          <div ref={resRef}>
            {res && (
              <Card tone={res.ok ? "emerald" : "rose"}>
                {res.ok ? (
                  <>
                    🎉 <b>겨냥도를 바르게 그렸어요!</b> 보이는 모서리 9개는 실선, 보이지 않는 모서리 3개는 점선 — 점선 3개는 보이지 않는 꼭짓점 한 곳에서 만나요.
                    {level === 4 && res.size && (
                      <div className="mt-1">
                        앞면이 가로 {res.size.w}칸 · 높이 {res.size.h}칸인 {res.size.w === res.size.h ? "상자" : "직육면체"}예요.
                      </div>
                    )}
                    <div className="mt-2 flex gap-1.5">
                      {level < 4 && (
                        <button onClick={() => start((level + 1) as Level)} className="flex-1 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-bold text-white">
                          다음 단계 ▶
                        </button>
                      )}
                      <button onClick={() => start(level)} className="flex-1 rounded-lg bg-slate-800 px-3 py-2 text-sm font-bold text-white">
                        {level === 4 ? "🔄 또 그리기" : "🔄 새 문제"}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    🤔 <b>{res.msg}</b>
                    {res.bad.length > 0 && <div className="mt-1 text-[12px] font-bold text-rose-700">빨갛게 칠한 선을 살펴보세요.</div>}
                  </>
                )}
              </Card>
            )}
          </div>
          {head}
          <div className="mb-2 flex flex-wrap gap-1">
            {LEVELS.map((l) => (
              <Chip key={l.id} on={level === l.id} onClick={() => start(l.id)} tone="emerald">
                {l.label}
              </Chip>
            ))}
          </div>
          <Card title="🎯 할 일">
            {mission}
            <div className="mt-1 text-[12px] text-slate-500">
              다 그리면 그림 아래의 <b className="text-emerald-700">✓ 확인</b>을 눌러요.
            </div>
          </Card>
          {prob && (
            <div className="mb-2.5 overflow-hidden rounded-xl border border-slate-200 bg-slate-50">
              <div className="px-3 pt-2 text-[12px] font-extrabold text-slate-600">
                📦 이 상자를 그려요 <span className="font-semibold text-slate-400">· 끌어서 돌려 봐요</span>
              </div>
              <div className={`relative ${level === 3 ? "h-[230px]" : "h-[170px]"}`}>
                <CuboidView dims={prob.dims} yaw={view.yaw} pitch={view.pitch} onView={(yaw, pitch) => setView({ yaw, pitch })} look="solid" dimNames={level === 3} fit="tight" />
              </div>
              {level === 3 && prob.want && (
                <div className="grid grid-cols-3 gap-1 px-2 pb-2 text-center text-[12px] font-extrabold leading-tight">
                  {(
                    [
                      [AXIS_COLOR[0], `가로 ${prob.dims.a}cm`, `옆으로 ${prob.want.w}칸`],
                      [AXIS_COLOR[1], `높이 ${prob.dims.c}cm`, `위로 ${prob.want.h}칸`],
                      [AXIS_COLOR[2], `세로 ${prob.dims.b}cm`, "비스듬히 안쪽으로"],
                    ] as const
                  ).map(([color, name, how]) => (
                    <div key={name} className="rounded-lg bg-white px-1 py-1.5 ring-1 ring-slate-200">
                      <div style={{ color }}>{name}</div>
                      <div className="mt-0.5 text-[11px] font-semibold text-slate-500">{how}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[12px] font-bold text-slate-500">
            <span className="whitespace-nowrap">
              ✏️ 모서리 {merged.length} / 12{" "}
              <span className="font-semibold text-slate-400">
                (실선 {nSolid} · 점선 {nDash})
              </span>
            </span>
            <span className="flex items-center gap-2 whitespace-nowrap">
              {stars > 0 && <span className="text-amber-600">⭐ 완성 {stars}개</span>}
              {level < 4 && !solved && (
                <button onClick={() => start(level)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs font-bold text-slate-600">
                  🔄 새 문제
                </button>
              )}
            </span>
          </div>
          {prob && !solved && (
            <div className="mb-2">
              <Toggle on={guide} set={setGuide}>
                💡 밑그림 보기 (따라 그리기)
              </Toggle>
            </div>
          )}
          <Card tone="amber" title="겨냥도 그리는 순서">
            ① 앞면(직사각형)을 그려요.
            <br />② 네 꼭짓점에서 <b>같은 방향·같은 길이</b>로 비스듬한 모서리를 그려요.
            <br />③ 끝점을 이어 뒷면을 그려요.
            <br />④ 보이지 않는 모서리 3개는 <b>점선</b>으로!
          </Card>
          <Card tone="sky" title="그리는 방법">
            점에서 점까지 <b>끌면</b> 선이 그어져요. 같은 자리에 다른 선으로 다시 그으면 실선 ↔ 점선이 바뀌고, 🧽 지우개로 문지르면 지워져요.
          </Card>
        </>
      }
    />
  );
}
