// 日本時間で検証する（現地時刻への変換を含むため）
process.env.TZ = "Asia/Tokyo";

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  parseDateTime, kindOf, parseSegments, mergeIntervals, entryFromSegments, importFromText,
  SHORT_NIGHT_MIN,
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

/* ---------- 「列ごと」の形（繰り返しを使わないショートカット） ---------- */

{
  // 実際に iPhone のショートカットから届いた出力（制限 5 件・新しい順）
  const real = readFileSync(new URL("./fixtures/shortcut-columns-limit5.txt", import.meta.url), "utf8");
  const p = parseSegments(real);
  assert.equal(p.format, "columns");
  assert.equal(p.segments.length, 5);
  assert.equal(p.skipped, 0);
  // 隙間なく 05:34〜06:34 がつながる＝開始と終了の対応を取り違えていない
  for (let i = 1; i < p.segments.length; i++) {
    assert.equal(+p.segments[i].start, +p.segments[i - 1].end, `${i}番目がつながっていない`);
  }

  const r = importFromText(real);
  assert.equal(r.entry.bedtime, "05:34");
  assert.equal(r.entry.wake, "06:34");
  assert.ok(r.stats.asleepMinutes < SHORT_NIGHT_MIN);
  assert.ok(r.notes.some((n) => n.includes("制限")), "短すぎる夜は「制限」を疑うよう知らせる");
  assert.ok(!r.notes.some((n) => n.includes("読み取れなかった")), "列ごとの形を読めない行として数えない");
}

{
  // 一晩ぶん・新しい順・途中に覚醒あり。種類がどの区間に付くかを確かめる
  const starts = ["2026-12-16T02:20:00+09:00", "2026-12-16T02:00:00+09:00", "2026-12-15T23:00:00+09:00"];
  const ends = ["2026-12-16T07:00:00+09:00", "2026-12-16T02:20:00+09:00", "2026-12-16T02:00:00+09:00"];
  const kinds = ["Deep", "Awake", "Core"];
  const r = importFromText(`${starts.join("\n")},${ends.join("\n")},${kinds.join("\n")}`);
  assert.equal(r.entry.bedtime, "23:00");
  assert.equal(r.entry.wake, "07:00");
  assert.equal(r.entry.awake, 20, "「覚醒」が正しく 02:00〜02:20 に付いている");
  assert.ok(!r.notes.some((n) => n.includes("制限")), "8時間の夜では警告しない");
}

{
  // 種類の数が合わないときは種類を捨てる（取り違えるよりよい）
  const t = "2026-12-15T23:00+09:00\n2026-12-16T03:00+09:00,2026-12-16T03:00+09:00\n2026-12-16T07:00+09:00,In Bed";
  const r = importFromText(t);
  assert.equal(r.ok, true);
  assert.equal(r.stats.asleepMinutes, 480);
  assert.ok(r.notes.some((n) => n.includes("種類は使わず")));
}

{
  // 種類の列がない（開始,終了 だけ）列ごとの形
  const t = "2026-12-15T23:00+09:00\n2026-12-16T03:00+09:00,2026-12-16T03:00+09:00\n2026-12-16T07:00+09:00";
  assert.equal(importFromText(t).stats.asleepMinutes, 480);
}

{
  // 2行2列の行の形を、列ごとの形と取り違えない
  const t = "2026-12-15T23:00+09:00,2026-12-16T03:00+09:00\n2026-12-16T03:30+09:00,2026-12-16T07:00+09:00";
  const p = parseSegments(t);
  assert.equal(p.format, "rows");
  assert.equal(importFromText(t).entry.awake, 30);
}

/* ---------- 前の晩まで入ってきたとき（「過去1日」で2晩ぶん届いた実例） ---------- */

{
  const real = readFileSync(new URL("./fixtures/shortcut-columns-two-nights.txt", import.meta.url), "utf8");
  const p = parseSegments(real);
  assert.equal(p.format, "columns");
  assert.equal(p.segments.length, 73);
  assert.equal(p.skipped, 0);

  const r = importFromText(real);
  assert.deepEqual(r.entry, {
    date: "2026-12-16", bedtime: "23:34", wake: "06:34", outOfBed: "06:34",
    latency: 0, awake: 12, quality: 3,
  });
  assert.equal(r.stats.asleepMinutes, 408);
  assert.equal(r.stats.asleepMinutes + r.entry.awake, 420, "眠っていた＋起きていた＝寝ついてから起きるまで");
  assert.ok(r.notes.some((n) => n.includes("12/16 の朝に終わった睡眠だけ")));
  assert.ok(!r.notes.some((n) => n.includes("制限")), "一晩ぶん取れていれば制限の警告は出さない");
}

{
  // 前の晩のほうが長くても、直近の夜を取る
  const longer = "2026-12-14T22:00+09:00,2026-12-15T07:00+09:00,Core";   // 9時間
  const recent = "2026-12-16T00:00+09:00,2026-12-16T05:00+09:00,Core";   // 5時間
  const r = importFromText(`${recent}\n${longer}`);
  assert.equal(r.entry.date, "2026-12-16");
  assert.equal(r.entry.wake, "05:00");
}

{
  // 夜のあとに昼寝をしていても、夜のほうを取る
  const night = "2026-12-15T23:00+09:00,2026-12-16T07:00+09:00,Core";
  const nap = "2026-12-16T13:00+09:00,2026-12-16T13:40+09:00,Core";
  const r = importFromText(`${night}\n${nap}`);
  assert.equal(r.entry.wake, "07:00");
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
