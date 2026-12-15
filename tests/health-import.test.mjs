// 日本時間で検証する（現地時刻への変換を含むため）
process.env.TZ = "Asia/Tokyo";

import assert from "node:assert/strict";
import {
  parseDateTime, kindOf, parseSegments, mergeIntervals, entryFromSegments, importFromText,
} from "../js/health-import.js";
import { metricsFor } from "../js/sleep-math.js";

const hhmm = (d) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/* ---------- 日時の書式 ---------- */

assert.equal(hhmm(parseDateTime("2026-12-15T07:00:00+09:00")), "07:00");
assert.equal(hhmm(parseDateTime("2026-12-14T22:00:00Z")), "07:00", "UTC表記も日本時間に直る");
assert.equal(hhmm(parseDateTime("2026-12-15T07:00")), "07:00", "時差なしは現地時刻");
assert.equal(hhmm(parseDateTime("2026-12-15 07:00")), "07:00");
assert.equal(hhmm(parseDateTime("2026/12/15 7:05")), "07:05", "ショートカットの既定書式");
assert.equal(hhmm(parseDateTime("2026年12月15日 7:05")), "07:05", "日本語の日付書式");
assert.equal(hhmm(parseDateTime("2026-12-15T07:00:00.000+0900")), "07:00", "ミリ秒と区切りなしの時差");
assert.equal(parseDateTime("きのう"), null);
assert.equal(parseDateTime(""), null);

/* ---------- 種類の判定（英語・日本語） ---------- */

for (const [label, kind] of [
  ["In Bed", "inbed"], ["ベッド内", "inbed"], ["ベッドにいる", "inbed"],
  ["Awake", "awake"], ["覚醒", "awake"], ["覚醒時間", "awake"],
  ["Asleep", "asleep"], ["Core", "asleep"], ["Deep", "asleep"], ["REM", "asleep"],
  ["コア", "asleep"], ["深い", "asleep"], ["レム", "asleep"], ["睡眠中", "asleep"], ["", "asleep"],
  // HealthKit の内部値で渡された場合
  ["0", "inbed"], ["1", "asleep"], ["2", "awake"], ["3", "asleep"], ["4", "asleep"], ["5", "asleep"],
]) {
  assert.equal(kindOf(label), kind, `${label} → ${kind}`);
}

/* ---------- 典型的な一晩（Huawei のステージつき・途中で15分起きた） ---------- */

const NIGHT = [
  "2026-12-14T23:41:00+09:00,2026-12-15T02:10:00+09:00,コア",
  "2026-12-15T02:10:00+09:00,2026-12-15T02:25:00+09:00,覚醒",
  "2026-12-15T02:25:00+09:00,2026-12-15T05:00:00+09:00,深い",
  "2026-12-15T05:00:00+09:00,2026-12-15T06:52:00+09:00,レム",
].join("\n");

{
  const r = importFromText(NIGHT);
  assert.equal(r.ok, true);
  assert.deepEqual(r.entry, {
    date: "2026-12-15", bedtime: "23:41", wake: "06:52", outOfBed: "06:52",
    latency: 0, awake: 15, quality: 3,
  });
  assert.ok(r.notes.some((n) => n.includes("就床は寝ついた時刻")), "就床が推定であることを知らせる");

  // そのまま睡眠ログの計算に乗ること
  const m = metricsFor(r.entry);
  assert.equal(m.timeInBed, 431);
  assert.equal(m.totalSleep, 416);
}

/* ---------- iPhone の「ベッド内」がある夜: 就床と寝つくまでが分かる ---------- */

{
  const r = importFromText(NIGHT + "\n2026-12-14T23:20:00+09:00,2026-12-15T07:05:00+09:00,ベッド内");
  assert.equal(r.entry.bedtime, "23:20");
  assert.equal(r.entry.latency, 21);
  assert.equal(r.entry.outOfBed, "07:05");
  assert.equal(r.entry.wake, "06:52");
  assert.ok(!r.notes.some((n) => n.includes("就床は寝ついた時刻")), "就床が分かるときは注意を出さない");
}

/* ---------- 同じ区間を2つのソースが書いても二重に数えない ---------- */

{
  const dup = "2026-12-14T23:00+09:00,2026-12-15T07:00+09:00,Asleep\n2026-12-14T23:00+09:00,2026-12-15T07:00+09:00,睡眠中";
  const r = importFromText(dup);
  assert.equal(r.stats.asleepMinutes, 480);
  assert.equal(r.entry.awake, 0);
}

/* ---------- 「覚醒」が書かれていない隙間も中途覚醒に数える ---------- */

{
  const gap = "2026-12-14T23:00+09:00,2026-12-15T02:00+09:00\n2026-12-15T02:30+09:00,2026-12-15T07:00+09:00";
  assert.equal(importFromText(gap).entry.awake, 30);
}

/* ---------- 昼寝は除き、いちばん長い睡眠を取る ---------- */

{
  const r = importFromText("2026-12-14T13:00+09:00,2026-12-14T13:30+09:00,Asleep\n" + NIGHT);
  assert.equal(r.entry.bedtime, "23:41");
  assert.equal(r.stats.episodes, 2);
  assert.ok(r.notes.some((n) => n.includes("昼寝")));
}

/* ---------- URL で渡すときの「;」区切りと見出し行 ---------- */

{
  const r = importFromText("start,end,value;" + NIGHT.split("\n").join(";"));
  assert.equal(r.ok, true);
  assert.equal(r.entry.wake, "06:52");
  assert.ok(r.notes.some((n) => n.includes("読み取れなかった行が 1 行")));
}

/* ---------- 使えない入力 ---------- */

assert.equal(importFromText("").ok, false);
assert.equal(importFromText("こんにちは").ok, false);
assert.equal(importFromText("2026-12-14T23:00+09:00,2026-12-15T07:00+09:00,In Bed").ok, false,
  "ベッドにいた時間しかなければ睡眠とはみなさない");
assert.equal(importFromText("2026-12-15T07:00+09:00,2026-12-14T23:00+09:00").ok, false, "終わりが始まりより前");

/* ---------- 区間の結合 ---------- */

{
  const d = (h) => new Date(2026, 11, 15, h);
  const merged = mergeIntervals([{ start: d(1), end: d(3) }, { start: d(2), end: d(4) }, { start: d(5), end: d(6) }]);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].end.getHours(), 4);
}

console.log("health-import: すべてのテストが通りました");
