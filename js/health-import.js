/**
 * ヘルスケア（Apple Health）の睡眠サンプルを、睡眠ログの1日分に変換する。
 *
 * Huawei Health → ヘルスケア → iOS ショートカット → このアプリ、という経路の
 * 最後の段。ショートカットには「睡眠サンプルを1行ずつ並べて渡す」ことだけを
 * させ、就床・入眠・中途覚醒の計算はすべてここで行う。実機でしか動かせない
 * ショートカット側に処理を置くと、壊れたときに直しようがないため。
 *
 * 受け付ける書式（1行または「;」区切りで1区間）:
 *
 *   開始,終了,種類
 *   2026-12-14T23:41:00+09:00,2026-12-15T02:10:00+09:00,コア
 *
 * ショートカットで「繰り返し」を使わず、一覧の変数をそのままテキストに入れると、
 * 開始日だけ・終了日だけ・種類だけが縦に並び、それがカンマでつながった
 * 「列ごと」の形になる。こちらのほうが作るのが簡単なので、これも受け付ける:
 *
 *   開始1
 *   開始2,終了1
 *   終了2,種類1
 *   種類2
 *
 * 種類は省略可（省略時は「眠っていた」扱い）。英語・日本語どちらの表記でも
 * 「ベッド」「覚醒」を含むかどうかで判定し、それ以外（コア・深い・レム・睡眠中…）
 * はすべて「眠っていた」とみなす。
 *
 * DOM に触れない純関数なので Node からテストできる。
 */

import { toHHMM, todayISO } from "./util.js";

/** これより長く途切れたら別の睡眠（昼寝など）とみなす。 */
export const EPISODE_GAP_MIN = 120;

/** 一晩の睡眠としてこれより短ければ、取り込み範囲を疑うよう知らせる。 */
export const SHORT_NIGHT_MIN = 180;

/* ---------- 文字列 → 区間 ---------- */

/**
 * 日時文字列を Date にする。ISO 8601（時差あり・なし）と、ショートカットが
 * 既定で出しがちな「2026/12/15 7:00」「2026年12月15日 7:00」を受け付ける。
 * 時差の書かれていないものは端末の現地時刻として扱う。
 */
export function parseDateTime(raw) {
  const s = String(raw ?? "").trim()
    .replace(/年|\//g, "-").replace(/月/g, "-").replace(/日/g, "");
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*(Z|[+-]\d{2}:?\d{2})?$/.exec(s);
  if (!m) return null;

  const [, y, mo, d, h, mi, sec = "0", tz] = m;
  if (tz) {
    const pad = (v) => String(v).padStart(2, "0");
    const offset = tz === "Z" ? "Z" : tz.replace(/^([+-]\d{2}):?(\d{2})$/, "$1:$2");
    const date = new Date(`${y}-${pad(mo)}-${pad(d)}T${pad(h)}:${mi}:${pad(sec)}${offset}`);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const date = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(sec));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * HealthKit の睡眠分析の内部値（HKCategoryValueSleepAnalysis）。
 * ショートカットの設定によっては表記ではなくこの数字が出てくる。
 * 0 = ベッド内、1 = 睡眠（区別なし）、2 = 覚醒、3 = コア、4 = 深い、5 = レム。
 */
const RAW_KIND = { 0: "inbed", 2: "awake" };

/** 種類の表記を3つに寄せる。 */
export function kindOf(label) {
  const s = String(label ?? "").trim().toLowerCase();
  if (/^\d+$/.test(s)) return RAW_KIND[Number(s)] ?? "asleep";
  if (/bed|ベッド|就床/.test(s)) return "inbed";
  if (/awake|覚醒|起きて|目覚め/.test(s)) return "awake";
  return "asleep";
}

/**
 * テキストを区間の列にする。読めない行は数えて飛ばす（見出し行や空行のため）。
 * @returns {{segments: {start: Date, end: Date, kind: string}[], skipped: number}}
 */
export function parseSegments(text) {
  const raw = String(text ?? "");
  const columns = columnsToRows(raw);
  const rows = columns
    ? columns.rows
    : raw.split(/[\r\n;]+/).filter((l) => l.trim()).map((l) => l.split(/[,\t|]/));

  const segments = [];
  let skipped = 0;
  for (const [a, b, label] of rows) {
    const start = parseDateTime(a);
    const end = parseDateTime(b);
    if (!start || !end || end <= start) { skipped += 1; continue; }
    segments.push({ start, end, kind: kindOf(label?.trim()) });
  }
  segments.sort((x, y) => x.start - y.start);
  return {
    segments,
    skipped,
    format: columns ? "columns" : "rows",
    kindsDropped: Boolean(columns?.kindsDropped),
  };
}

/**
 * 「列ごと」の形なら行の形に組み直す。そうでなければ null。
 *
 * 見分け方: カンマで切ると 2〜3 個に分かれ、最初の2つがどちらも同じ数（2以上）の
 * 日時の縦並びになっていること。行の形は、2行以上あればカンマで切った数が
 * 3 を超えるか、最初の塊が1行になるので、取り違えない。
 */
function columnsToRows(text) {
  const parts = text.split(",");
  if (parts.length !== 2 && parts.length !== 3) return null;
  const cols = parts.map((p) => p.split(/\r?\n/).map((v) => v.trim()).filter(Boolean));
  const n = cols[0].length;
  if (n < 2 || cols[1].length !== n) return null;
  if (!cols[0].every(parseDateTime) || !cols[1].every(parseDateTime)) return null;

  // 種類の数が合わないときは、どれがどれか分からないので使わない
  const kinds = cols[2]?.length === n ? cols[2] : null;
  return {
    rows: cols[0].map((start, i) => [start, cols[1][i], kinds ? kinds[i] : ""]),
    kindsDropped: cols.length === 3 && !kinds,
  };
}

/* ---------- 区間 → 睡眠ログ ---------- */

const minutes = (ms) => ms / 60000;

/** 重なった区間をまとめる。複数のソース（ウォッチと iPhone）が同じ時間を書くことがあるため。 */
export function mergeIntervals(intervals) {
  const sorted = [...intervals].sort((a, b) => a.start - b.start);
  const merged = [];
  for (const { start, end } of sorted) {
    const last = merged[merged.length - 1];
    if (last && start <= last.end) {
      if (end > last.end) last.end = end;
    } else {
      merged.push({ start, end });
    }
  }
  return merged;
}

/** 途切れ目で睡眠のまとまりに分ける。 */
function splitEpisodes(segments) {
  const episodes = [];
  let current = null;
  let currentEnd = 0;
  for (const seg of segments) {
    if (!current || minutes(seg.start - currentEnd) > EPISODE_GAP_MIN) {
      current = [];
      episodes.push(current);
      currentEnd = seg.end;
    }
    current.push(seg);
    if (seg.end > currentEnd) currentEnd = seg.end;
  }
  return episodes;
}

function asleepMinutes(episode) {
  return mergeIntervals(episode.filter((s) => s.kind === "asleep"))
    .reduce((sum, iv) => sum + minutes(iv.end - iv.start), 0);
}

/**
 * どの睡眠を取り込むか。
 *
 * 「いちばん長いもの」では足りない。ショートカットの「過去 1 日」は前の晩まで
 * 含めて返してくることがあり（実際に2晩ぶん届いた）、前の晩のほうが長い日には
 * 前の晩を取り込んでしまう。そこで「一晩らしい長さ（3時間以上）があるもののうち、
 * いちばん新しいもの」を選ぶ。昼寝は短いので自然に外れる。該当がなければ
 * （制限で数件しか取れなかったときなど）いちばん長いものにする。
 */
function pickMainSleep(scored) {
  const nights = scored.filter((s) => s.asleep >= SHORT_NIGHT_MIN);
  if (nights.length) {
    const lastEnd = (s) => Math.max(...s.ep.map((seg) => seg.end));
    return nights.reduce((a, b) => (lastEnd(b) > lastEnd(a) ? b : a));
  }
  return scored.reduce((a, b) => (b.asleep > a.asleep ? b : a));
}

/**
 * 区間の列から、直近の夜の睡眠を1日分の記録にする。
 *
 * - 寝ついた時刻 = 最初に「眠っていた」区間が始まった時刻
 * - 起床        = 最後に「眠っていた」区間が終わった時刻
 * - 就床        = 「ベッド」区間があればその始まり、なければ寝ついた時刻
 * - 中途覚醒    = 寝ついてから起きるまでのうち、眠っていなかった時間の合計
 *
 * @returns {{ok: true, entry: object, notes: string[], stats: object}
 *          | {ok: false, reason: string}}
 */
export function entryFromSegments(segments) {
  if (!segments.length) return { ok: false, reason: "読み取れる睡眠の区間がありませんでした。" };

  const episodes = splitEpisodes(segments);
  const scored = episodes.map((ep) => ({ ep, asleep: asleepMinutes(ep) }));
  const best = pickMainSleep(scored);
  if (best.asleep <= 0) return { ok: false, reason: "「眠っていた」区間が見つかりませんでした（ベッドにいた時間しかない可能性があります）。" };

  const asleep = mergeIntervals(best.ep.filter((s) => s.kind === "asleep"));
  const inBed = best.ep.filter((s) => s.kind === "inbed");

  const onset = asleep[0].start;
  const finalWake = asleep[asleep.length - 1].end;
  const bedStart = inBed.length ? new Date(Math.min(onset, ...inBed.map((s) => s.start))) : onset;
  const outOfBed = inBed.length ? new Date(Math.max(finalWake, ...inBed.map((s) => s.end))) : finalWake;

  const span = minutes(finalWake - onset);
  const latency = Math.round(minutes(onset - bedStart));
  const awake = Math.max(0, Math.round(span - best.asleep));

  const local = (d) => toHHMM(d.getHours() * 60 + d.getMinutes());

  const entry = {
    date: todayISO(finalWake),
    bedtime: local(bedStart),
    wake: local(finalWake),
    outOfBed: local(outOfBed),
    latency,
    awake,
    quality: 3,
  };

  const notes = [];
  if (!inBed.length) {
    notes.push("ウォッチは「布団に入った時刻」を記録しないため、就床は寝ついた時刻と同じにしてあり、寝つくまでの時間は0分になっています。覚えていれば直してください。");
  }
  if (episodes.length > 1) {
    const [, m, d] = entry.date.split("-").map(Number);
    notes.push(`別の時間帯の睡眠（前の晩や昼寝など ${episodes.length - 1}件）は除き、${m}/${d} の朝に終わった睡眠だけを取り込みました。`);
  }
  // 一晩としては短すぎる。ショートカットの「制限」が残っていて、
  // 新しい数件しか取れていないことが多い（実際に 5 件・1 時間だけ届いた例があった）。
  if (best.asleep < SHORT_NIGHT_MIN) {
    notes.push(`眠っていた時間が ${Math.round(best.asleep)} 分しかありません。ショートカットの「ヘルスケアサンプルを検索」で「制限」がオンになっていると、最新の数件しか取れません。制限をオフにしてやり直してください。`);
  }
  if (span > 16 * 60) notes.push("寝ついてから起きるまでが16時間を超えています。複数の夜が混ざっている可能性があります。");

  return {
    ok: true,
    entry,
    notes,
    stats: { asleepMinutes: Math.round(best.asleep), episodes: episodes.length, segments: best.ep.length },
  };
}

/** テキストから一気に変換する。画面側はこれだけ呼べばよい。 */
export function importFromText(text) {
  const { segments, skipped, kindsDropped } = parseSegments(text);
  const result = entryFromSegments(segments);
  if (result.ok && skipped) {
    result.notes.push(`読み取れなかった行が ${skipped} 行ありました（見出し行などは無視しています）。`);
  }
  if (result.ok && kindsDropped) {
    result.notes.push("種類（コア・覚醒など）の数が日時の数と合わなかったため、種類は使わず、すべて「眠っていた」として扱いました。");
  }
  return result;
}
