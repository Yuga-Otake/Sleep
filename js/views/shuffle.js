/**
 * 言葉あそびの画面。
 *
 * 出ているのは「いまの言葉」ひとつだけ。得点も残り時間も進捗バーも置かない。
 * 終わりが見えると時計を気にしてしまい、眠るための道具として逆に働くため。
 */

import { el, toast } from "../util.js";
import { shuffleSession, speechSupported, LENGTHS, MODES } from "../shuffle-session.js";
import { usableKanaPositions } from "../shuffle-words.js";

export function render(root) {
  const prefs = shuffleSession.prefs;

  const seedText = el("div", { class: "shuffle-seed", "aria-hidden": "true" });
  const wordText = el("div", { class: "shuffle-word", "aria-live": "polite" });
  const skipBtn = el("button", {
    class: "btn btn-ghost btn-sm", type: "button", hidden: true,
    onclick: () => shuffleSession.skip(),
  }, ["次の文字へ"]);
  const modeChips = el("div", { class: "chips", role: "group", "aria-label": "あそび方" });
  const modeNote = el("p", { class: "muted", style: "margin-top:10px" });
  const hintText = el("div", { class: "shuffle-hint" });
  const startBtn = el("button", { class: "btn btn-block", type: "button" });
  const lengthChips = el("div", { class: "chips", role: "group", "aria-label": "長さ" });

  const voiceToggle = el("button", {
    class: "chip", type: "button", role: "switch",
    "aria-checked": String(prefs.voice && speechSupported),
    disabled: !speechSupported,
    text: speechSupported ? "音声で読み上げ" : "読み上げ非対応",
  });

  function paintModes() {
    modeChips.replaceChildren();
    for (const [id, spec] of Object.entries(MODES)) {
      modeChips.append(el("button", {
        class: "chip", type: "button", "aria-pressed": String(id === prefs.mode),
        onclick: () => { shuffleSession.setMode(id); paintModes(); },
      }, [spec.label]));
    }
    modeNote.textContent = MODES[prefs.mode].note;
  }

  /** お題の言葉を、今の文字だけ強調して並べる。 */
  function paintSeed(seed, index) {
    if (!seed) { seedText.replaceChildren(); return; }
    const target = usableKanaPositions(seed)[index]?.pos;
    seedText.replaceChildren(...[...seed].map((ch, pos) =>
      el("span", { class: pos === target ? "is-current" : null }, [ch])));
  }

  function paintLengths() {
    lengthChips.replaceChildren();
    for (const [id, spec] of Object.entries(LENGTHS)) {
      lengthChips.append(el("button", {
        class: "chip", type: "button", "aria-pressed": String(id === prefs.length),
        onclick: () => { shuffleSession.setLength(id); paintLengths(); },
      }, [spec.label]));
    }
  }

  /** 同じ要素のまま文字だけ替えるとアニメーションが再生されないので作り直す。 */
  function showWord(text) {
    if (wordText.textContent === text) return;
    wordText.textContent = text;
    wordText.classList.remove("is-in");
    void wordText.offsetWidth;   // リフローを挟んでアニメーションを貼り直す
    wordText.classList.add("is-in");
  }

  function paint(snap) {
    const running = snap.state === "running";
    const self = snap.mode === "self";
    skipBtn.hidden = !(running && self);

    if (running && self) {
      paintSeed(snap.seed, snap.index);
      showWord(snap.kana ?? "…");
      hintText.textContent = snap.kana
        ? `「${snap.kana}」で始まるものを、ひとつずつ思い浮かべます。浮かばなくなったら、そのまま待てば次の文字に進みます`
        : "";
    } else if (running) {
      paintSeed(null);
      showWord(snap.word ?? "…");
      hintText.textContent = "この言葉を、ただ思い浮かべます";
    } else {
      paintSeed(null);
      showWord(snap.state === "done" ? "おやすみなさい" : "");
      hintText.textContent = snap.state === "done" ? ""
        : self
          ? "目を閉じて、出てくる文字で始まるものを自分で思い浮かべます"
          : "目を閉じて、出てくる言葉をひとつずつ思い浮かべるだけです";
    }
    startBtn.textContent = running ? "やめる" : "はじめる";
    startBtn.classList.toggle("btn-primary", !running);
  }

  startBtn.addEventListener("click", () => shuffleSession.toggle());
  voiceToggle.addEventListener("click", () => {
    const next = !prefs.voice;
    shuffleSession.setVoice(next);
    voiceToggle.setAttribute("aria-checked", String(next));
  });

  paintModes();
  paintLengths();
  shuffleSession.setFinishHandler(() => toast("言葉あそびが終わりました"));

  root.replaceChildren(
    el("h2", { id: "h-shuffle", text: "言葉あそび" }),
    el("p", { class: "lede", text: "関係のない言葉やものを次々に思い浮かべて、考えごとの筋を途切れさせます。" }),
    el("div", { class: "card shuffle-stage" }, [seedText, wordText, hintText, skipBtn]),
    el("div", { class: "card" }, [startBtn]),
    el("div", { class: "card" }, [
      el("h3", { text: "あそび方" }),
      modeChips,
      modeNote,
    ]),
    el("div", { class: "card" }, [
      el("h3", { text: "長さ" }),
      lengthChips,
      el("p", { class: "muted", style: "margin-top:10px" },
        ["時間が経つほど間隔が延び（聞くモードは6→13秒、自分でモードは1文字40→70秒）、声も小さくなります。残り時間は出しません（時計を気にすると眠りにくくなるため）。"]),
    ]),
    el("div", { class: "card" }, [
      el("div", { class: "row" }, [
        el("span", { class: "muted", text: speechSupported ? "目を閉じたまま使えます" : "この端末は音声合成に対応していません" }),
        voiceToggle,
      ]),
      el("p", { class: "muted", style: "margin-top:12px" },
        ["うまくいかない言葉（嫌な連想が湧くもの）は、飛ばして次を待って構いません。"]),
    ]),
    el("details", { class: "disclosure" }, [
      el("summary", { text: "なぜこれで眠くなるのか" }),
      el("p", { class: "muted" }, [
        "眠れないときは、筋の通った考えごとが続いていることが多い。",
        "互いに関係のない具体物を次々に思い浮かべると、その筋が途切れます。",
        "得点も目標も置いていないのは、達成感が覚醒を上げてしまうためです。",
      ]),
    ]),
  );

  shuffleSession.bind(paint);
  return () => shuffleSession.unbind(paint);
}
