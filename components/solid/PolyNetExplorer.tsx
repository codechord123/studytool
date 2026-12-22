"use client";

// 📄 각기둥·각뿔 전개도 탐구 — 직육면체 「전개도 탐구」와 같은 방법으로
//  · 꼭짓점 색 스티커 · 점이 지나는 길 · 모인 점 이름표
//  · 👆 알아보기(점·선·면) · ✋ 한 면씩 접기 · 🎯 맞히기 놀이
//  · 여러 가지 전개도, 밑면 한 변·높이 바꾸기, 구성 요소(면·모서리·꼭짓점 수)
import { useEffect, useMemo, useState } from "react";
import { SolidDef, validVariants, analyzePoly, solidName, makeSolid, fmtNum } from "@/lib/polynet";
import { josa } from "@/lib/cuboid";
import { FoldView3D, FOLD_VIEW, ZoomBar } from "@/components/cuboid/views";
import { Toggle, Goal, Card, Split, Pane, FoldControls, useFoldAngles, GROUP_COLORS, N_FACE_SEL, N_FACE_PAR, N_FACE_PERP } from "@/components/cuboid/ui";
import PolyNetView, { PPick, PolyThumb } from "@/components/solid/PolyNetView";

type Mode = "learn" | "fold1" | "guess";
type Guess = { p: number; picks: number[]; checked: boolean; score: number; round: number };
export const BASE_TINT = "#cfe3ff"; // 밑면
const KOR_N: Record<number, string> = { 3: "삼각형", 4: "사각형", 5: "오각형", 6: "육각형" };

export default function PolyNetExplorer({ wide, kind, n, side = 2, height = 3, extra }: { wide: boolean; kind: "prism" | "pyramid"; n: number; side?: number; height?: number; extra?: React.ReactNode }) {
  const [a, setA] = useState(Math.max(1, Math.min(5, side)));
  const [h, setH] = useState(Math.max(1, Math.min(6, height)));
  const def: SolidDef = { kind, n, a, b: a, h };
  const name = solidName(def);
  const variants = useMemo(() => validVariants(def), [kind, n, a, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const [idx, setIdx] = useState(0);
  const cur = variants[Math.min(idx, variants.length - 1)];
  const info = useMemo(() => analyzePoly(cur.net), [cur]);
  const infos = useMemo(() => variants.map((x) => analyzePoly(x.net)), [variants]);
  const solid = useMemo(() => makeSolid(def), [kind, n, a, h]); // eslint-disable-line react-hooks/exhaustive-deps
  const V = solid.verts.length;
  const F = solid.faces.length;
  const E = kind === "prism" ? 3 * n : 2 * n;

  const [mode, setMode] = useState<Mode>("learn");
  const [sel, setSel] = useState<PPick | null>(null);
  const [stickers, setStickers] = useState(true);
  const [roles, setRoles] = useState(true);
  const [trails, setTrails] = useState(true);
  const [ptNames, setPtNames] = useState(true);
  const [faceNames, setFaceNames] = useState(true);
  const [lengths, setLengths] = useState(false);
  const [z2, setZ2] = useState(1);
  const [z3, setZ3] = useState(1);
  const [fv, setFv] = useState(FOLD_VIEW);
  const [guess, setGuess] = useState<Guess | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const netKey = `${kind}|${n}|${idx}|${a},${h}`;
  const fold = useFoldAngles(netKey, info.faceCorner.length);
  const root = info.net.faces.findIndex((f) => f.parent < 0);
  const nonRoot = fold.ang.filter((_, i) => i !== root);
  const tMin = nonRoot.length ? Math.min(...nonRoot) : 0;
  const tMax = nonRoot.length ? Math.max(...nonRoot) : 0;
  useEffect(() => {
    setSel(null);
    setNote(null);
    setGuess((g) => (g ? newGuessFor(g.score, g.round) : g));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info]);

  const role = (fi: number) => info.net.faces[fi].role;
  const isBase = (fi: number) => role(fi) !== "side";
  const faceOf = (pt: number) => info.faceCorner.findIndex((c) => c.includes(pt));
  const colorOfGroup = (pt: number) => GROUP_COLORS[info.group[pt] % GROUP_COLORS.length];
  const apexV = kind === "pyramid" ? n : -1; // 각뿔의 꼭짓점(입체의 꼭짓점 번호)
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
      fold.setAll(0);
      setGuess(newGuessFor(0, 1));
    } else setGuess(null);
    if (m === "fold1") fold.setAll(0);
  }

  // ---------- 무엇을 어떻게 칠할지 ----------
  const faceFill: (string | null)[] = info.faceCorner.map((_, fi) => (roles && isBase(fi) ? BASE_TINT : null));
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
  const tagGroups = (pts: number[]) => {
    const seen = new Set<number>();
    pts.forEach((i) => {
      if (seen.has(info.group[i])) return;
      seen.add(info.group[i]);
      const g = info.pts.map((_, k) => k).filter((k) => info.group[k] === info.group[i]);
      tags3.push({ fi: faceOf(i), x: info.pts[i].x, y: info.pts[i].y, text: g.map((k) => info.ptName[k]).join("·"), color: colorOfGroup(i) });
    });
  };
  const ptList = (ps: number[]) => ps.map((g) => `점 ${info.ptName[g]}`).join(", ");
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
    const grp = [sel.i, ...info.meet[sel.i]];
    showGroup(grp, () => colorOfGroup(sel.i));
    if (tMin > 0.95) tagGroups([sel.i]);
    const apex = info.solidVert[sel.i] === apexV;
    text = info.meet[sel.i].length ? (
      <>
        접었을 때 <b style={{ color: colorOfGroup(sel.i) }}>점 {info.ptName[sel.i]}</b>과 만나는 점: <b style={{ color: colorOfGroup(sel.i) }}>{ptList(info.meet[sel.i])}</b>
        {apex && (
          <div className="mt-1 font-bold text-rose-600">
            ⛰ 이 {grp.length}개의 점이 모여 <u>각뿔의 꼭짓점</u>이 돼요 — 옆면이 모두 만나는 점이에요.
          </div>
        )}
        <div className="mt-1 text-[12px] text-slate-500">▶ 모두 접기를 눌러 점들이 점선을 따라 한 꼭짓점으로 날아가 모이는 걸 보세요.</div>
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
    const segOf = (x: { p: number; q: number; fi: number }) => ({ fi: x.fi, a: info.pts[x.p], b: info.pts[x.q] });
    segs3.push({ ...segOf(e), color: "#7c3aed" });
    if (e.mate >= 0) {
      cutColor[e.mate] = "#c026d3";
      segs3.push({ ...segOf(info.cuts[e.mate]), color: "#c026d3" });
    }
    text =
      e.mate >= 0 ? (
        <>
          접었을 때 <b className="text-violet-700">{nm(e)}</b>과 겹치는 선분: <b className="text-fuchsia-700">{nm(info.cuts[e.mate])}</b>
          <div className="mt-1 text-[12px] text-slate-500">
            두 선분은 길이가 {fmtNum(e.len)}cm로 같고, 접으면 한 모서리가 돼요. 잘린 모서리라 <b>실선</b>으로 그려요.
          </div>
        </>
      ) : (
        <>{nm(e)}과 겹치는 선분이 없어요.</>
      );
  } else if (mode === "learn" && sel?.kind === "hinge") {
    hingeColor[sel.i] = "#f59e0b";
    text = (
      <>
        <b className="text-amber-600">접는 선</b>이에요. 잘리지 않은 모서리라 전개도에서 <b>점선</b>으로 그려요. 접으면 이 선이 그대로 모서리가 돼요.
      </>
    );
  } else if (mode === "learn" && sel?.kind === "face") {
    const fi = sel.i;
    const sides = info.faceCorner.map((_, j) => j).filter((j) => !isBase(j));
    const bases = info.faceCorner.map((_, j) => j).filter((j) => isBase(j));
    const fn = (j: number) => `면 ${info.faceName[j]}`;
    faceFill[fi] = N_FACE_SEL;
    if (kind === "prism" && isBase(fi)) {
      const other = bases.find((j) => j !== fi)!;
      faceFill[other] = N_FACE_PAR;
      sides.forEach((j) => (faceFill[j] = N_FACE_PERP));
      text = (
        <>
          <b className="text-blue-700">{fn(fi)}</b>는 <b>밑면</b>이에요. 다른 밑면은 <b className="text-sky-600">{fn(other)}</b> — 두 밑면은 서로 <b>평행</b>하고 <b>합동</b>인 {KOR_N[n]}이에요.
          <br />
          옆면 <b className="text-emerald-700">{sides.length}개</b>는 모두 밑면과 <b>수직</b>이에요.
        </>
      );
    } else if (kind === "prism") {
      const par = info.parallel[fi];
      bases.forEach((j) => (faceFill[j] = N_FACE_PERP));
      if (par >= 0) faceFill[par] = N_FACE_PAR;
      text = (
        <>
          <b className="text-blue-700">{fn(fi)}</b>는 <b>옆면</b>이에요. 각기둥의 옆면은 모두 <b>직사각형</b>이고, 밑면의 변 수만큼 <b>{n}개</b>예요.
          <br />
          두 밑면(<b className="text-emerald-700">{bases.map(fn).join(", ")}</b>)과 수직이에요.{par >= 0 && <> 마주 보는 <b className="text-sky-600">{fn(par)}</b>와는 평행해요.</>}
        </>
      );
    } else if (isBase(fi)) {
      sides.forEach((j) => (faceFill[j] = N_FACE_PERP));
      text = (
        <>
          <b className="text-blue-700">{fn(fi)}</b>는 <b>밑면</b>이에요. 각뿔의 밑면은 <b>1개</b>이고 {KOR_N[n]}이에요.
          <br />
          옆면 <b className="text-emerald-700">{sides.length}개</b>는 모두 <b>삼각형</b>이에요.
        </>
      );
    } else {
      // 옆면의 꼭대기(각뿔의 꼭짓점이 될 점)
      const top = info.faceCorner[fi].find((k) => info.solidVert[k] === apexV);
      const apexPts = info.pts.map((_, k) => k).filter((k) => info.solidVert[k] === apexV);
      if (top != null) showGroup(apexPts, () => "#e11d48");
      text = (
        <>
          <b className="text-blue-700">{fn(fi)}</b>는 <b>옆면</b>이에요. 각뿔의 옆면은 모두 <b>삼각형</b>이고, 밑면의 변 수만큼 <b>{n}개</b>예요.
          <div className="mt-1 text-[12px] text-slate-500">
            빨간 점({ptList(apexPts)})이 모두 모여 <b className="text-rose-600">각뿔의 꼭짓점</b>이 돼요.
          </div>
        </>
      );
    }
  }
  if (mode === "fold1" && root >= 0) faceFill[root] = "#fde68a";
  if (!trails || tMin > 0.97) trails3 = [];
  if (mode === "guess" && !guess?.checked) {
    points3 = [];
    trails3 = [];
    tags3 = [];
  }

  function onPick(p: PPick | null) {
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

  const sliders = (
    <details className="mb-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs">
      <summary className="cursor-pointer font-bold text-slate-600">
        📏 크기 (밑면 한 변 {a}cm · 높이 {h}cm)
      </summary>
      <div className="mt-2">
        {(
          [
            ["밑면 한 변", a, setA, 5],
            ["높이", h, setH, 6],
          ] as const
        ).map(([lbl, val, set, max]) => (
          <div key={lbl} className="mb-1 flex items-center gap-2">
            <span className="w-16 font-bold text-slate-500">{lbl}</span>
            <input type="range" min={1} max={max} value={val} onChange={(e) => (set(parseInt(e.target.value)), setIdx(0))} className="flex-1 accent-indigo-600" />
            <span className="w-6 text-right text-sm font-extrabold text-slate-800">{val}</span>
          </div>
        ))}
      </div>
    </details>
  );

  return (
    <Split
      wide={wide}
      sideOnPhone
      a={
        <Pane title={`📄 ${name}의 전개도`} hint={mode === "fold1" ? "면을 누르면 접히고, 다시 누르면 펴져요" : mode === "guess" ? "만날 것 같은 점을 눌러 골라요" : "점·선·면을 눌러 봐요 · 끌면 옮겨져요"}>
          <PolyNetView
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
            poly={info.net}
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
            zoom={z3}
            onZoom={setZ3}
          />
          <ZoomBar zoom={z3} set={setZ3} />
        </Pane>
      }
      panel={
        <>
          <Goal>
            {name}의 모서리를 잘라서 펼친 그림이 {name}의 전개도예요. 접으면 점들이 어디서 만나는지 살펴봐요.
          </Goal>
          {sliders}
          <div className="mb-2.5 flex flex-wrap items-center gap-1">
            {variants.map((x, i) => (
              <button
                key={x.variant.label}
                onClick={() => setIdx(i)}
                title={x.variant.label}
                className={`rounded-lg border-2 p-0.5 ${i === Math.min(idx, variants.length - 1) ? "border-indigo-500 bg-indigo-50" : "border-transparent bg-slate-50 hover:border-slate-300"}`}
              >
                <PolyThumb info={infos[i]} size={44} />
              </button>
            ))}
            <span className="ml-1 text-[11px] font-bold text-slate-400">{cur.variant.label}</span>
          </div>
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
          <FoldControls t={tMin} setT={(x) => fold.setAll(x)} play={(dd) => fold.playAll(dd > 0 ? 1 : 0)} playing={fold.moving} labels={["모두 펴기", "모두 접기"]} />
          {mode === "fold1" && (
            <Card tone="amber" title="✋ 한 면씩 접기">
              펼친 그림에서 면을 누르면 그 면이 접혀 올라가요. 다시 누르면 펴져요. <b>노란 면</b>은 바닥이라 그대로 있어요.
              {tMax > 0 && tMin < 1 && <div className="mt-1 text-[12px] text-slate-500">💡 마지막 면을 접기 전에 어느 모서리에 닿을지 예상해 보세요!</div>}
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
                  <div className="mt-1 text-[12px] text-slate-500">고른 점: {guess.picks.length ? ptList(guess.picks) : "아직 없어요"}</div>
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
                    {guessResult?.ok ? "🎉 맞아요! " : "아쉬워요. "}점 {info.ptName[guess.p]}과 만나는 점은 <b>{ptList(guessResult?.mates ?? [])}</b>이에요. 오른쪽에서 점들이 날아가 모이는 걸 보세요.
                  </div>
                  <button
                    onClick={() => {
                      fold.setAll(0);
                      const nxt = Math.floor(Math.random() * variants.length);
                      if (nxt !== idx) {
                        setIdx(nxt);
                        setGuess({ ...guess, round: guess.round + 1 });
                      } else setGuess(newGuessFor(guess.score, guess.round + 1));
                    }}
                    className="mt-2 w-full rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    다음 문제 ▶
                  </button>
                </>
              )}
            </Card>
          )}
          {mode === "learn" && (
            <Card tone={sel ? "sky" : "slate"} title={sel ? undefined : stickers ? "🎨 같은 색 점끼리 만나요" : "👆 전개도를 눌러 보세요"}>
              {text ??
                (stickers ? (
                  <>
                    접으면 같은 색 점끼리 모여 한 꼭짓점이 돼요. <b>모두 접기 ▶</b>를 누르면 점들이 점선을 따라 날아가 모이고, 꼭짓점마다 모인 점의 이름이 나와요. 점·실선·면을 누르면 하나씩 자세히 알려
                    줘요.
                  </>
                ) : (
                  <>
                    점을 누르면 <b>만나는 점</b>, 실선을 누르면 <b>겹치는 선분</b>, 면을 누르면 <b>밑면·옆면</b>을 알려 줘요.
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
            <Card tone="emerald">
              🎉 접으니 {josa(name, "이", "가")} 됐어요! 꼭짓점 {V}개에 점들이 모였어요.
            </Card>
          )}
          <div className="mb-2 flex flex-wrap gap-1">
            <Toggle on={stickers} set={(x) => (setStickers(x), setSel(null))}>
              🎨 꼭짓점 색
            </Toggle>
            <Toggle on={roles} set={setRoles}>
              🟦 밑면 색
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
          <Card tone="sky" title={`🔢 ${name}의 구성 요소`}>
            <div className="grid grid-cols-3 gap-1 text-center">
              {(
                [
                  ["면", F, kind === "prism" ? `${n} + 2` : `${n} + 1`],
                  ["모서리", E, kind === "prism" ? `${n} × 3` : `${n} × 2`],
                  ["꼭짓점", V, kind === "prism" ? `${n} × 2` : `${n} + 1`],
                ] as const
              ).map(([k, val, f]) => (
                <div key={k} className="rounded-lg bg-white px-1 py-1.5">
                  <div className="text-[11px] font-bold text-slate-400">{k}</div>
                  <div className="text-lg font-extrabold text-slate-800">{val}개</div>
                  <div className="text-[10px] font-bold text-sky-600">{f}</div>
                </div>
              ))}
            </div>
            <div className="mt-1 text-[11px] text-slate-500">밑면의 변의 수({n})로 구할 수 있어요.</div>
          </Card>
          <Card tone="amber" title="전개도 그리는 방법">
            · 잘린 모서리는 <b>실선</b>, 접는 모서리는 <b>점선</b>
            {kind === "prism" ? (
              <>
                <br />· 합동인 <b>밑면 2개</b>가 옆면의 위아래에 붙어요
                <br />· 옆면(직사각형) {n}개를 이으면 큰 직사각형 — 가로는 <b>밑면의 둘레</b>
              </>
            ) : (
              <>
                <br />· <b>밑면 1개</b>, 옆면(삼각형)은 밑면의 변 수만큼 {n}개
                <br />· 옆면의 꼭대기 점이 모두 모여 <b>각뿔의 꼭짓점</b>
              </>
            )}
            <br />· 접었을 때 만나는 선분은 길이가 같아요
          </Card>
        </>
      }
    />
  );
}
