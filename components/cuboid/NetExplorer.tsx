"use client";

// 📄 전개도 탐구 — 펼친 그림과 접히는 상자를 나란히 보며
//  · 꼭짓점 색 스티커: 접으면 같은 꼭짓점이 되는 점끼리 같은 색 (점이 지나는 길도 함께)
//  · 👆 알아보기: 점 → 만나는 점, 실선 → 겹치는 선분, 면 → 평행한 면·수직인 면
//  · ✋ 한 면씩 접기: 면을 눌러 종이처럼 하나씩 접었다 폈다
//  · 🎯 만나는 점 맞히기: 예상해서 고르고 → 접어서 확인
// 직육면체 학습실 ④ 탭과 입체 화면의 「전개도」 모드에서 함께 써요.
import { useEffect, useMemo, useState } from "react";
import { Dims, CUBE_NETS, NOT_NETS, layoutCells, analyzeNet, cornerGroups, josa, FOLDED_LABEL, Cell } from "@/lib/cuboid";
import { NetView2D, NPick, FoldView3D, FOLD_VIEW, CellsThumb, ZoomBar } from "@/components/cuboid/views";
import { Chip, Toggle, Goal, Card, DimSliders, Split, Pane, FoldControls, useFoldAngles, GROUP_COLORS, N_FACE_SEL, N_FACE_PAR, N_FACE_PERP } from "@/components/cuboid/ui";

type Mode = "learn" | "fold1" | "guess";
type Guess = { p: number; picks: number[]; checked: boolean; score: number; round: number };

export default function NetExplorer({ wide, initialDims, goal = true, extra }: { wide: boolean; initialDims?: Dims; goal?: boolean; extra?: React.ReactNode }) {
  const startCube = !initialDims || (initialDims.a === initialDims.b && initialDims.b === initialDims.c);
  const [kind, setKind] = useState<"cube" | "cuboid">(startCube ? "cube" : "cuboid");
  const [set, setSet] = useState<"nets" | "not">("nets");
  const [idx, setIdx] = useState(0);
  const [nd, setNd] = useState<Dims>(initialDims && !startCube ? initialDims : { a: 4, b: 2, c: 3 });
  const [mode, setMode] = useState<Mode>("learn");
  const [sel, setSel] = useState<NPick | null>(null);
  const [stickers, setStickers] = useState(true);
  const [trails, setTrails] = useState(true);
  const [ptNames, setPtNames] = useState(true);
  const [faceNames, setFaceNames] = useState(true);
  const [lengths, setLengths] = useState(false);
  const [z2, setZ2] = useState(1);
  const [z3, setZ3] = useState(1);
  const [fv, setFv] = useState(FOLD_VIEW);
  const [guess, setGuess] = useState<Guess | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const side = startCube && initialDims ? initialDims.a : 2; // 정육면체 한 모서리
  const d: Dims = kind === "cube" ? { a: side, b: side, c: side } : nd;
  const list: Cell[][] = useMemo(() => (kind === "cube" ? (set === "nets" ? CUBE_NETS : NOT_NETS) : CUBE_NETS.filter((c) => !!layoutCells(c, nd))), [kind, set, nd]);
  const cells = list[Math.min(idx, list.length - 1)] ?? CUBE_NETS[0];
  const info = useMemo(() => analyzeNet(layoutCells(cells, d) ?? layoutCells(CUBE_NETS[0], d)!), [cells, d.a, d.b, d.c]); // eslint-disable-line react-hooks/exhaustive-deps
  const groups = useMemo(() => cornerGroups(info), [info]);
  const netKey = `${kind}|${set}|${idx}|${d.a},${d.b},${d.c}`;
  const fold = useFoldAngles(netKey, info.faces.length);
  const root = info.faces.findIndex((f) => f.parent < 0);
  const nonRoot = fold.ang.filter((_, i) => i !== root);
  const tMin = nonRoot.length ? Math.min(...nonRoot) : 0;
  const tMax = nonRoot.length ? Math.max(...nonRoot) : 0;
  useEffect(() => {
    setSel(null);
    setNote(null);
    setGuess((g) => (g ? newGuessFor(g.score, g.round) : g));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  const faceOf = (pt: number) => info.faceCorner.findIndex((c) => c.includes(pt));
  const groupOf = (pt: number) => [pt, ...info.meet[pt]];
  const colorOfGroup = (pt: number) => GROUP_COLORS[groups[pt] % GROUP_COLORS.length];
  function newGuessFor(score: number, round: number): Guess | null {
    const cand = info.pts.map((_, i) => i).filter((i) => info.meet[i].length > 0);
    if (!cand.length) return null;
    return { p: cand[Math.floor(Math.random() * cand.length)], picks: [], checked: false, score, round };
  }
  function startMode(m: Mode) {
    setMode(m);
    setSel(null);
    setNote(null);
    if (m === "guess") {
      if (set === "not") setSet("nets");
      fold.setAll(0);
      setGuess(newGuessFor(0, 1));
    } else setGuess(null);
    if (m === "fold1") fold.setAll(0);
  }

  // ---------- 무엇을 어떻게 칠할지 ----------
  const faceFill: (string | null)[] = info.faces.map(() => null);
  const ptColor: (string | null)[] = info.pts.map(() => null);
  const cutColor: (string | null)[] = info.cuts.map(() => null);
  const hingeColor: (string | null)[] = info.hinges.map(() => null);
  let points3: { fi: number; x: number; y: number; color: string }[] = [];
  let trails3: { fi: number; x: number; y: number; color: string }[] = [];
  let tags3: { fi: number; x: number; y: number; text: string; color: string }[] = [];
  const segs3: { fi: number; a: { x: number; y: number }; b: { x: number; y: number }; color: string }[] = [];
  const showGroup = (pts: number[], colorFor: (i: number) => string) => {
    pts.forEach((i) => {
      ptColor[i] = colorFor(i);
      points3.push({ fi: faceOf(i), x: info.pts[i].x, y: info.pts[i].y, color: colorFor(i) });
      if (trails) trails3.push({ fi: faceOf(i), x: info.pts[i].x, y: info.pts[i].y, color: colorFor(i) });
    });
  };
  // 꼭짓점마다 모인 점 이름표 (다 접었을 때)
  const tagGroups = (pts: number[]) => {
    const seen = new Set<number>();
    pts.forEach((i) => {
      if (seen.has(groups[i])) return;
      seen.add(groups[i]);
      const g = info.pts.map((_, k) => k).filter((k) => groups[k] === groups[i]);
      tags3.push({ fi: faceOf(i), x: info.pts[i].x, y: info.pts[i].y, text: g.map((k) => info.ptName[k]).join("·"), color: colorOfGroup(i) });
    });
  };
  let text: React.ReactNode = null;

  if (mode === "guess" && guess) {
    const mates = info.meet[guess.p];
    ptColor[guess.p] = "#e11d48";
    guess.picks.forEach((i) => (ptColor[i] = guess.checked ? (mates.includes(i) ? "#16a34a" : "#94a3b8") : "#f59e0b"));
    if (guess.checked) {
      mates.forEach((i) => (ptColor[i] = "#16a34a"));
      showGroup([guess.p, ...mates], (i) => (i === guess.p ? "#e11d48" : "#16a34a"));
      if (tMin > 0.95) tagGroups([guess.p]);
    }
  } else if (sel?.kind === "pt" && mode === "learn") {
    showGroup(groupOf(sel.i), () => colorOfGroup(sel.i));
    if (tMin > 0.95) tagGroups([sel.i]);
    text = info.meet[sel.i].length ? (
      <>
        접었을 때 <b style={{ color: colorOfGroup(sel.i) }}>점 {info.ptName[sel.i]}</b>과 만나는 점: <b style={{ color: colorOfGroup(sel.i) }}>{info.meet[sel.i].map((g) => `점 ${info.ptName[g]}`).join(", ")}</b>
        <div className="mt-1 text-[12px] text-slate-500">▶ 접기를 눌러 {info.meet[sel.i].length + 1}개의 점이 한 꼭짓점으로 날아가 모이는 걸 보세요. 점선은 점이 지나가는 길이에요.</div>
      </>
    ) : (
      <>점 {info.ptName[sel.i]}과 만나는 다른 점은 없어요 — 접었을 때 이 점 혼자 꼭짓점이 돼요.</>
    );
  } else if (stickers && mode !== "guess") {
    showGroup(
      info.pts.map((_, i) => i),
      (i) => colorOfGroup(i)
    );
    if (tMin > 0.95) tagGroups(info.pts.map((_, i) => i));
  }
  if (mode === "learn" && sel?.kind === "cut") {
    const e = info.cuts[sel.i];
    cutColor[sel.i] = "#7c3aed";
    const nm = (x: { p: number; q: number }) => `선분 ${info.ptName[x.p]}${info.ptName[x.q]}`;
    const segOf = (x: { p: number; q: number }) => ({ fi: info.faceCorner.findIndex((c) => c.includes(x.p) && c.includes(x.q)), a: info.pts[x.p], b: info.pts[x.q] });
    segs3.push({ ...segOf(e), color: "#7c3aed" });
    if (e.mate >= 0) {
      cutColor[e.mate] = "#c026d3";
      segs3.push({ ...segOf(info.cuts[e.mate]), color: "#c026d3" });
    }
    text =
      e.mate >= 0 ? (
        <>
          접었을 때 <b className="text-violet-700">{nm(e)}</b>과 겹치는 선분: <b className="text-fuchsia-700">{nm(info.cuts[e.mate])}</b>
          <div className="mt-1 text-[12px] text-slate-500">두 선분은 길이가 {Math.round(e.len * 10) / 10}cm로 같고, 접으면 한 모서리가 돼요. 잘린 모서리라 전개도에서 <b>실선</b>으로 그려요.</div>
        </>
      ) : (
        <>{nm(e)}과 겹치는 선분이 없어요 — 접어도 맞물리지 않아요.</>
      );
  } else if (mode === "learn" && sel?.kind === "hinge") {
    hingeColor[sel.i] = "#f59e0b";
    text = (
      <>
        <b className="text-amber-600">접는 선</b>이에요. 잘리지 않은 모서리라 전개도에서 <b>점선</b>으로 그려요. 접으면 이 선이 그대로 모서리가 돼요.
      </>
    );
  } else if (mode === "learn" && sel?.kind === "face") {
    const par = info.parallel[sel.i];
    faceFill[sel.i] = N_FACE_SEL;
    if (par >= 0) faceFill[par] = N_FACE_PAR;
    const perps = info.faces.map((_, j) => j).filter((j) => j !== sel.i && j !== par && info.slot[j] !== "?" && info.slot[j] !== info.slot[sel.i]);
    if (par >= 0) perps.forEach((j) => (faceFill[j] = N_FACE_PERP));
    text =
      par >= 0 ? (
        <>
          <b className="text-blue-700">면 {josa(info.faceName[sel.i], "과", "와")}</b> 평행한 면: <b className="text-sky-600">면 {info.faceName[par]}</b> (접으면 마주 봐요)
          <br />
          수직인 면: <b className="text-emerald-700">{perps.map((j) => `면 ${info.faceName[j]}`).join(", ")}</b> (4개)
          {kind === "cuboid" && (
            <div className="mt-1 text-[12px] text-slate-500">
              평행한 두 면은 모양과 크기가 같아요 ({info.faces[sel.i].w}cm × {info.faces[sel.i].h}cm). 접으면 「{FOLDED_LABEL[info.slot[sel.i]] ?? ""}」 면이 돼요.
            </div>
          )}
        </>
      ) : (
        <>면 {info.faceName[sel.i]} — 이 그림은 접으면 겹치는 면이 있어서 평행한 면을 정할 수 없어요.</>
      );
  }
  if (mode === "fold1" && root >= 0) faceFill[root] = "#fde68a";
  if (!trails || tMin > 0.97) trails3 = []; // 다 접은 뒤엔 길이 화면 밖으로 뻗어 어지러우니 숨겨요
  if (mode === "guess" && !guess?.checked) {
    points3 = [];
    trails3 = [];
    tags3 = [];
  }
  const red = tMin > 0.97 && !info.valid ? [...new Set(info.overlap.flat())] : [];

  function onPick(p: NPick | null) {
    if (mode === "learn") {
      setSel(p);
      return;
    }
    if (mode === "fold1") {
      if (!p || p.kind !== "face") return;
      if (p.i === root) {
        setNote("노란 면은 바닥에 붙어 있어서 그대로 있어요. 다른 면을 눌러 접어 보세요.");
        return;
      }
      setNote(null);
      fold.toggle(p.i);
      return;
    }
    if (mode === "guess" && guess && !guess.checked && p?.kind === "pt" && p.i !== guess.p) {
      setGuess({ ...guess, picks: guess.picks.includes(p.i) ? guess.picks.filter((x) => x !== p.i) : [...guess.picks, p.i] });
    }
  }
  const guessResult = (() => {
    if (!guess || !guess.checked) return null;
    const mates = info.meet[guess.p];
    const ok = guess.picks.length === mates.length && mates.every((m) => guess.picks.includes(m));
    return { ok, mates };
  })();

  const header = (
    <>
      {goal && <Goal>직육면체의 모서리를 잘라서 펼친 그림을 전개도라고 해요. 접으면 점들이 어디서 만나는지 살펴봐요.</Goal>}
      <div className="mb-2 flex flex-wrap gap-1">
        <Chip on={kind === "cube"} onClick={() => (setKind("cube"), setIdx(0))}>
          🎲 정육면체
        </Chip>
        <Chip on={kind === "cuboid"} onClick={() => (setKind("cuboid"), setSet("nets"), setIdx(0))}>
          📦 직육면체
        </Chip>
        {kind === "cube" && mode !== "guess" && (
          <>
            <Chip on={set === "nets"} onClick={() => (setSet("nets"), setIdx(0))} tone="emerald">
              전개도 11가지
            </Chip>
            <Chip on={set === "not"} onClick={() => (setSet("not"), setIdx(0))} tone="rose">
              전개도가 아닌 것
            </Chip>
          </>
        )}
      </div>
      {kind === "cuboid" && (
        <details className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
          <summary className="cursor-pointer font-bold text-slate-600">
            📏 직육면체 크기 (가로 {nd.a} · 세로 {nd.b} · 높이 {nd.c})
          </summary>
          <div className="mt-2">
            <DimSliders dims={nd} set={(x) => (setNd(x), setIdx(0))} />
          </div>
        </details>
      )}
      <div className="mb-2.5 flex flex-wrap gap-1">
        {list.map((c, i) => (
          <button
            key={i}
            onClick={() => setIdx(i)}
            title={`${i + 1}번`}
            className={`rounded-lg border-2 p-0.5 ${
              i === Math.min(idx, list.length - 1) ? (set === "not" && kind === "cube" ? "border-rose-500 bg-rose-50" : "border-indigo-500 bg-indigo-50") : "border-transparent bg-slate-50 hover:border-slate-300"
            }`}
          >
            <CellsThumb cells={c} size={40} color={set === "not" && kind === "cube" ? "#f43f5e" : "#6366f1"} />
          </button>
        ))}
      </div>
    </>
  );

  return (
    <Split
      wide={wide}
      sideOnPhone
      a={
        <Pane title="📄 펼친 그림 (전개도)" hint={mode === "fold1" ? "면을 누르면 접히고, 다시 누르면 펴져요" : mode === "guess" ? "만날 것 같은 점을 눌러 골라요" : "점·선·면을 눌러 봐요 · 끌면 옮겨져요"}>
          <NetView2D
            info={info}
            ptNames={ptNames || mode === "guess"}
            faceNames={faceNames}
            lengths={lengths}
            faceFill={faceFill}
            ptColor={ptColor}
            cutColor={cutColor}
            hingeColor={hingeColor}
            onPick={onPick}
            pickFacesOnly={mode === "fold1"}
            zoom={z2}
            onZoom={setZ2}
          />
          <ZoomBar zoom={z2} set={setZ2} />
        </Pane>
      }
      b={
        <Pane title="📦 접어 보기" hint="끌면 돌아가요 · 두 손가락·휠로 크게">
          <FoldView3D
            faces={info.faces}
            t={fold.ang}
            yaw={fv.yaw}
            pitch={fv.pitch}
            onView={(yaw, pitch) => setFv({ yaw, pitch })}
            faceFill={faceFill}
            faceName={faceNames ? info.faceName : undefined}
            points={points3}
            trails={trails3}
            cornerTags={tags3}
            segs={segs3}
            red={red}
            zoom={z3}
            onZoom={setZ3}
          />
          <ZoomBar zoom={z3} set={setZ3} />
        </Pane>
      }
      panel={
        <>
          {header}
          <div className="mb-2 grid grid-cols-3 gap-1">
            {(
              [
                ["learn", "👆 알아보기"],
                ["fold1", "✋ 한 면씩 접기"],
                ["guess", "🎯 맞히기 놀이"],
              ] as [Mode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => startMode(m)}
                className={`rounded-xl px-1.5 py-2 text-[12px] font-extrabold leading-tight transition ${mode === m ? "bg-indigo-600 text-white shadow" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <FoldControls
            t={tMin}
            setT={(x) => fold.setAll(x)}
            play={(dd) => fold.playAll(dd > 0 ? 1 : 0)}
            playing={fold.moving}
            labels={["모두 펴기", "모두 접기"]}
          />
          {mode === "fold1" && (
            <Card tone="amber" title="✋ 한 면씩 접기">
              펼친 그림에서 면을 누르면 그 면이 접혀 올라가요. 다시 누르면 펴져요. <b>노란 면</b>은 바닥이라 그대로 있어요.
              {tMax > 0 && tMin < 1 && <div className="mt-1 text-[12px] text-slate-500">💡 어느 면부터 접어도 결국 같은 상자가 돼요. 마지막 면을 접기 전에 어디에 닿을지 예상해 보세요!</div>}
              {note && <div className="mt-1 font-bold text-amber-800">{note}</div>}
            </Card>
          )}
          {mode === "guess" && guess && (
            <Card tone={!guess.checked ? "sky" : guessResult?.ok ? "emerald" : "rose"} title={`🎯 ${guess.round}번째 · 맞힌 문제 ${guess.score}`}>
              <div className="text-[14px] font-bold text-slate-800">
                접으면 <b className="text-rose-600">점 {info.ptName[guess.p]}</b>과 만나는 점을 모두 골라요 ({info.meet[guess.p].length}개)
              </div>
              {!guess.checked ? (
                <>
                  <div className="mt-1 text-[12px] text-slate-500">고른 점: {guess.picks.length ? guess.picks.map((i) => `점 ${info.ptName[i]}`).join(", ") : "아직 없어요"}</div>
                  <button
                    disabled={!guess.picks.length}
                    onClick={() => {
                      const mates = info.meet[guess.p];
                      const ok = guess.picks.length === mates.length && mates.every((m) => guess.picks.includes(m));
                      setGuess({ ...guess, checked: true, score: guess.score + (ok ? 1 : 0) });
                      fold.setAll(0);
                      setTimeout(() => fold.playAll(1), 50);
                    }}
                    className="mt-2 w-full rounded-lg bg-indigo-600 px-3 py-2 text-sm font-bold text-white disabled:opacity-40"
                  >
                    📦 접어서 확인하기
                  </button>
                </>
              ) : (
                <>
                  <div className="mt-1 font-semibold">
                    {guessResult?.ok ? "🎉 맞아요! " : "아쉬워요. "}점 {info.ptName[guess.p]}과 만나는 점은 <b>{guessResult?.mates.map((i) => `점 ${info.ptName[i]}`).join(", ")}</b>이에요. 오른쪽에서 점들이 날아가 모이는 걸 보세요.
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <button
                      onClick={() => {
                        fold.setAll(0);
                        const nxt = Math.floor(Math.random() * list.length);
                        if (nxt !== idx) {
                          setIdx(nxt);
                          setGuess({ ...guess, round: guess.round + 1 });
                        } else setGuess(newGuessFor(guess.score, guess.round + 1));
                      }}
                      className="flex-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                    >
                      다음 문제 ▶
                    </button>
                  </div>
                </>
              )}
            </Card>
          )}
          {mode === "learn" && (
            <Card tone={sel ? "sky" : "slate"} title={sel ? undefined : stickers ? "🎨 같은 색 점끼리 만나요" : "👆 전개도를 눌러 보세요"}>
              {text ??
                (stickers ? (
                  <>
                    접으면 같은 색 점끼리 모여 한 꼭짓점이 돼요. <b>모두 접기 ▶</b>를 누르면 점들이 점선을 따라 날아가 모이고, 상자의 꼭짓점마다 모인 점의 이름이 나와요. 점·실선·면을 누르면 하나씩 자세히
                    알려 줘요.
                  </>
                ) : (
                  <>
                    점을 누르면 <b>만나는 점</b>, 실선을 누르면 <b>겹치는 선분</b>, 면을 누르면 <b>평행한 면·수직인 면</b>을 보여 줘요.
                  </>
                ))}
              {sel && (
                <button onClick={() => setSel(null)} className="mt-1.5 block text-[11px] font-bold text-slate-400 underline">
                  선택 지우기
                </button>
              )}
            </Card>
          )}
          {tMin > 0.97 && (
            <Card tone={info.valid ? "emerald" : "rose"}>
              {info.valid
                ? `🎉 접으니 ${kind === "cube" ? "정육면체" : "직육면체"}가 됐어요! 꼭짓점 8개에 점들이 모였어요.`
                : `❌ ${info.problem ?? "접으면 겹치는 면이 있어요"} → ${kind === "cube" ? "정육면체" : "직육면체"}의 전개도가 아니에요.`}
            </Card>
          )}
          <div className="mb-2 flex flex-wrap gap-1">
            <Toggle on={stickers} set={(x) => (setStickers(x), setSel(null))}>
              🎨 꼭짓점 색
            </Toggle>
            <Toggle on={trails} set={setTrails}>
              〰 점이 지나는 길
            </Toggle>
            <Toggle on={ptNames} set={setPtNames}>
              점 이름
            </Toggle>
            <Toggle on={faceNames} set={setFaceNames}>
              면 이름
            </Toggle>
            <Toggle on={lengths} set={setLengths}>
              길이
            </Toggle>
          </div>
          {extra}
          <Card tone="amber" title="전개도 그리는 방법">
            · 잘린 모서리는 <b>실선</b>, 잘리지 않은(접는) 모서리는 <b>점선</b>
            <br />· 접었을 때 겹치는 면이 없어야 해요
            <br />· 마주 보는 면 3쌍은 모양과 크기가 같아요
            <br />· 접었을 때 만나는 선분은 길이가 같아요
          </Card>
        </>
      }
    />
  );
}
