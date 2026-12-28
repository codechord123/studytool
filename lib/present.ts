"use client";

// 🖥️ 수업 화면 — 교실 큰 화면(TV·전자칠판)에서 도형과 글자가 크게 보이도록 화면 전체를 키워요.
//  화면 전체를 같은 비율로 키우기 때문에(브라우저 '확대'와 같은 효과) 도형·글자·버튼이 모두 커져요.
//  키운 만큼 그림을 그리는 좌표도 달라지므로, 누른 자리를 구할 때는 반드시 toLocal()/presentScale()을 써요.
import { useSyncExternalStore } from "react";

const KEY = "studytool.present.v1";
export const PRESENT_STEPS = [1.25, 1.5, 1.75, 2];
// 키운 뒤에도 화면 구성이 무너지지 않게: 키운 화면이 이 크기보다 작아지지 않을 만큼만 키워요
const MIN_W = 960;
const MIN_H = 540;

let want = 1; // 고른 배율 (1 = 끔)
let last = 1.5; // 마지막으로 켰던 배율
let max = 1; // 지금 창에서 쓸 수 있는 가장 큰 배율
let scale = 1; // 실제로 쓰는 배율
let ready = false;
const subs = new Set<() => void>();

function calcMax() {
  if (typeof window === "undefined") return 1;
  return Math.max(1, Math.min(2, window.innerWidth / MIN_W, window.innerHeight / MIN_H));
}
function refresh() {
  max = calcMax();
  const next = want <= 1 ? 1 : Math.max(1, Math.floor(Math.min(want, max) * 20 + 1e-6) / 20);
  const changed = next !== scale;
  scale = next;
  snap = { scale, want, max };
  subs.forEach((f) => f());
  return changed;
}
let snap = { scale, want, max };
const SERVER = { scale: 1, want: 1, max: 1 };

// 처음 한 번: 저장해 둔 배율을 읽고 창 크기 변화를 따라가요
export function initPresent() {
  if (ready || typeof window === "undefined") return;
  ready = true;
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? "null");
    if (raw && typeof raw.want === "number") want = Math.max(1, Math.min(2, raw.want));
    if (raw && typeof raw.last === "number") last = Math.max(1.25, Math.min(2, raw.last));
  } catch {}
  window.addEventListener("resize", refresh);
  refresh();
}
export function setPresent(z: number) {
  want = Math.max(1, Math.min(2, z));
  if (want > 1) last = want;
  try {
    window.localStorage.setItem(KEY, JSON.stringify({ want, last }));
  } catch {}
  refresh();
}
// 켜기: 마지막으로 쓰던 배율(없으면 150%)을 창에 맞게
export const presentDefault = () => Math.min(last, Math.max(1.25, Math.floor(calcMax() * 4) / 4));

export function usePresent() {
  return useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => subs.delete(f);
    },
    () => snap,
    () => SERVER
  );
}
export const usePresentScale = () => usePresent().scale;
// 키운 화면 기준의 창 너비 — 창 크기나 배율이 바뀌면 다시 그려요 (Tailwind의 sm:/lg:는 배율을 모르기 때문에 이걸 써요)
export function useViewW() {
  const sc = usePresent().scale;
  return useSyncExternalStore(
    (f) => {
      window.addEventListener("resize", f);
      return () => window.removeEventListener("resize", f);
    },
    () => Math.round(window.innerWidth / sc),
    () => 1280
  );
}
// 훅 밖(누르기 처리 등)에서 지금 배율
export const presentScale = () => scale;
// 키운 화면 기준의 창 크기 (window.innerWidth 대신)
export const viewW = () => (typeof window === "undefined" ? 1280 : window.innerWidth / scale);
export const viewH = () => (typeof window === "undefined" ? 720 : window.innerHeight / scale);
// 누른 자리를 그 요소 안의 좌표로 (배율을 되돌려서)
export function toLocal(e: { clientX: number; clientY: number }, el: Element) {
  const r = el.getBoundingClientRect();
  return { x: (e.clientX - r.left) / scale, y: (e.clientY - r.top) / scale };
}
