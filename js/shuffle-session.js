/**
 * 言葉あそび（認知シャッフル）のセッション。
 *
 * 関係のない具体的な言葉を次々に差し出し、ひとつずつ思い浮かべてもらう。
 * 筋の通った思考が続かなくなるので、寝つきを妨げる反芻が止まる。
 *
 * 「ゲームにしない」ことが設計条件になっている。得点も、達成も、連続記録も
 * 置かない。それらは「もう一回」を生んで覚醒を上げるため、眠るための道具
 * としては逆向きに働く。進捗バーと残り時間も出していない（終わりが見えると
 * 時計を気にしてしまう）。
 *
 * 他のセッションと同じく表示から切り離してあり、画面を離れても続く。
 */

import { createWakeLock } from "./util.js";
import { setNarrationActive } from "./audio.js";
import { load, save } from "./store.js";
import { createWordStream, createKanaStream } from "./shuffle-words.js";

const PREF_KEY = "shuffle-prefs";

/** 語と語の間隔（秒）。進むにつれて延び、思考がほどけていく速さに合わせる。 */
const INTERVAL_START = 6;
const INTERVAL_END = 13;
const RAMP_SECONDS = 10 * 60;   // この時間をかけて最長まで延ばす

/**
 * 自分で思い浮かべるモードの、1文字あたりの時間（秒）。
 * その文字で始まるものを5〜10個思い浮かべられる長さから始め、だんだん延ばす。
 * 目を閉じたまま使えるよう、ボタンを押さなくても次の文字へ進む。
 */
const SELF_START = 40;
const SELF_END = 70;

/** 読み上げの音量も少しずつ下げる。 */
const VOLUME_START = 0.85;
const VOLUME_END = 0.5;

export const MODES = {
  listen: { label: "聞いて思い浮かべる", note: "読み上げられる言葉を、ひとつずつ思い浮かべます。" },
  self: { label: "自分で思い浮かべる", note: "出てきた文字で始まるものを、自分で次々に思い浮かべます。元の研究の形です。" },
};

export const LENGTHS = {
  short: { label: "15分", minutes: 15 },
  long: { label: "30分", minutes: 30 },
  open: { label: "眠るまで", minutes: 60 },
};

const prefs = load(PREF_KEY, { length: "long", voice: true, mode: "listen" });
if (!LENGTHS[prefs.length]) prefs.length = "long";
if (!MODES[prefs.mode]) prefs.mode = "listen";

export const speechSupported = "speechSynthesis" in window;

const wakeLock = createWakeLock();

let state = "idle";     // idle | running | done
let startedAt = 0;
let timer = 0;
let nextWord = null;
let current = null;
let nextAt = 0;
let listener = null;
let onFinish = null;

const totalSeconds = () => LENGTHS[prefs.length].minutes * 60;

function elapsed() {
  return state === "running" ? (Date.now() - startedAt) / 1000 : 0;
}

/** 0（開始直後）〜1（ランプ終わり）の進み具合。 */
function ramp(time) {
  return Math.min(1, time / RAMP_SECONDS);
}

function intervalAt(time) {
  return INTERVAL_START + (INTERVAL_END - INTERVAL_START) * ramp(time);
}

function selfIntervalAt(time) {
  return SELF_START + (SELF_END - SELF_START) * ramp(time);
}

function volumeAt(time) {
  return VOLUME_START + (VOLUME_END - VOLUME_START) * ramp(time);
}

function speak(word, time) {
  if (!prefs.voice || !speechSupported) return;
  const utterance = new SpeechSynthesisUtterance(word);
  utterance.lang = "ja-JP";
  utterance.rate = 0.8;
  utterance.pitch = 0.95;
  utterance.volume = volumeAt(time);
  const jaVoice = speechSynthesis.getVoices().find((v) => v.lang?.startsWith("ja"));
  if (jaVoice) utterance.voice = jaVoice;

  // 喋っている間は呼吸ガイドの合図音を控えさせる（NSDR と同じ扱い）。
  utterance.onstart = () => setNarrationActive(true);
  utterance.onend = () => setNarrationActive(false);
  utterance.onerror = () => setNarrationActive(false);

  speechSynthesis.speak(utterance);
}

function snapshot() {
  const active = state !== "idle" && current;
  return {
    state,
    mode: prefs.mode,
    length: LENGTHS[prefs.length],
    word: active ? current.word ?? null : null,
    seed: active ? current.seed ?? null : null,
    kana: active ? current.kana ?? null : null,
    index: active ? current.index ?? 0 : 0,
  };
}

function emit() {
  listener?.(snapshot());
}

function tick() {
  if (state !== "running") return;
  const time = elapsed();

  if (time >= totalSeconds()) return finish();

  if (time >= nextAt) advance(time);
}

function advance(time) {
  current = nextWord();
  if (current.kana) {
    // 新しいお題に入ったときだけお題の言葉を言い、あとは文字だけを言う
    speak(current.index === 0 ? `${current.seed}。${current.kana}` : current.kana, time);
    nextAt = time + selfIntervalAt(time);
  } else {
    speak(current.word, time);
    nextAt = time + intervalAt(time);
  }
  emit();
}

function halt(nextState) {
  state = nextState;
  clearInterval(timer);
  timer = 0;
  if (speechSupported) speechSynthesis.cancel();
  setNarrationActive(false);
  wakeLock.release();
}

function finish() {
  halt("done");
  current = null;
  emit();
  onFinish?.();
}

export const shuffleSession = {
  prefs,
  LENGTHS,

  get running() { return state === "running"; },
  get state() { return state; },

  savePrefs() { save(PREF_KEY, prefs); },

  setLength(id) {
    if (!LENGTHS[id]) return;
    if (state === "running") this.stop();
    prefs.length = id;
    this.savePrefs();
    emit();
  },

  setMode(id) {
    if (!MODES[id]) return;
    if (state === "running") this.stop();
    prefs.mode = id;
    this.savePrefs();
    emit();
  },

  /** 自分で思い浮かべるモードで、待たずに次の文字へ進む（目を開けているとき用）。 */
  skip() {
    if (state !== "running") return;
    advance(elapsed());
  },

  setVoice(enabled) {
    prefs.voice = enabled;
    this.savePrefs();
    if (!enabled && speechSupported) {
      speechSynthesis.cancel();
      setNarrationActive(false);
    }
  },

  start() {
    state = "running";
    startedAt = Date.now();
    nextWord = prefs.mode === "self" ? createKanaStream() : createWordStream();
    current = null;
    nextAt = 0;
    wakeLock.acquire();
    tick();
    timer = setInterval(tick, 250);
  },

  stop() {
    halt("idle");
    current = null;
    emit();
  },

  toggle() {
    if (state === "running") this.stop(); else this.start();
  },

  setFinishHandler(fn) { onFinish = fn; },

  bind(fn) {
    listener = fn;
    emit();
  },

  unbind(fn) {
    if (listener === fn) listener = null;
  },

  snapshot,

  /** テストと検証用。時間に対する間隔と音量の設計値を外から確かめられるように。 */
  pacing: { intervalAt, selfIntervalAt, volumeAt, INTERVAL_START, INTERVAL_END, SELF_START, SELF_END, RAMP_SECONDS },
};
