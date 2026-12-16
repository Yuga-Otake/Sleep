import assert from "node:assert/strict";
import {
  CATEGORIES, CATEGORY_NAMES, createWordStream,
  SEED_WORDS, usableKana, usableKanaPositions, createKanaStream,
} from "../js/shuffle-words.js";

/* ---------- 語の一覧そのものの条件 ---------- */

const all = Object.values(CATEGORIES).flat();

assert.ok(all.length >= 150, `語数が少なすぎる: ${all.length}`);
assert.equal(new Set(all).size, all.length, "重複した語がある");
assert.ok(all.every((w) => w.length >= 2), "一文字の語は像を結びにくい");
assert.ok(all.every((w) => !/\s/.test(w)), "空白を含む語がある");
assert.ok(CATEGORY_NAMES.length >= 10, "カテゴリが少ないと連続回避が効かない");

// 反芻を呼びやすい語を入れていないこと（設計条件そのもののテスト）
const AVOID = ["しごと", "かいぎ", "しめきり", "びょういん", "しけん", "おかね", "でんわ", "メール"];
for (const bad of AVOID) {
  assert.ok(!all.includes(bad), `反芻を呼びやすい語が入っている: ${bad}`);
}

/* ---------- 連続して同じカテゴリを出さない ---------- */

{
  const next = createWordStream();
  let prev = null;
  for (let i = 0; i < 2000; i++) {
    const item = next();
    assert.ok(item.word, "語が空");
    assert.notEqual(item.category, prev, `${i}番目で同じカテゴリが連続した`);
    prev = item.category;
  }
}

/* ---------- 同じ周回で同じ語を繰り返さない ---------- */

{
  // カテゴリを1つに絞れないので、特定カテゴリに絞って出現を追う
  const next = createWordStream();
  const seen = new Map();   // カテゴリ → その周回で出た語
  for (let i = 0; i < 400; i++) {
    const { word, category } = next();
    const bag = seen.get(category) ?? new Set();
    if (bag.has(word)) {
      // 使い切って並べ直した合図。袋を空にして続ける
      assert.equal(bag.size, CATEGORIES[category].length,
        `${category}: 使い切る前に ${word} が再出現した（${bag.size}/${CATEGORIES[category].length}）`);
      bag.clear();
    }
    bag.add(word);
    seen.set(category, bag);
  }
}

/* ---------- 乱数を差し替えても壊れない ---------- */

{
  const next = createWordStream(() => 0);   // 常に0を返す極端な乱数
  let prev = null;
  for (let i = 0; i < 50; i++) {
    const item = next();
    assert.ok(item.word, "語が空になった");
    assert.notEqual(item.category, prev, "偏った乱数でも連続は避ける");
    prev = item.category;
  }
}

/* ---------- 自分で思い浮かべるモード: お題と文字 ---------- */

const UNUSABLE = [..."んっゃゅょぁぃぅぇぉゎをぢづゐゑゔー"];

// 始まる言葉がない文字は飛ばし、同じ文字の連続は1回にする
assert.deepEqual(usableKana("きゅうす"), ["き", "う", "す"]);
assert.deepEqual(usableKana("しゃぼんだま"), ["し", "ぼ", "だ", "ま"]);
assert.deepEqual(usableKana("たたみ"), ["た", "み"]);
// 画面で印をつける位置がお題の中の正しい文字を指す
assert.deepEqual(usableKanaPositions("きゅうす").map((k) => k.pos), [0, 2, 3]);

{
  const seeds = Object.values(SEED_WORDS).flat();
  assert.ok(seeds.length >= 100, `お題が少なすぎる: ${seeds.length}`);
  assert.ok(seeds.every((w) => /^[\u3041-\u3096ー]+$/.test(w)), "お題はひらがなだけ");
  assert.ok(seeds.every((w) => usableKana(w).length >= 2), "お題は使える文字を2つ以上持つ");
  // お題は語彙一覧から取っている（反芻を呼ぶ語を入れない条件をそのまま引き継ぐ）
  const all = new Set(Object.values(CATEGORIES).flat());
  assert.ok(seeds.every((w) => all.has(w)));
}

{
  const next = createKanaStream();
  let prevSeed = null;
  let prevCategorySeed = null;
  let expected = [];
  for (let i = 0; i < 3000; i++) {
    const item = next();
    assert.ok(!UNUSABLE.includes(item.kana), `使えない文字が出た: ${item.kana}`);
    if (item.index === 0) {
      // 前のお題を最後の文字まで出し切ってから次へ進んでいる
      assert.equal(expected.length, 0, `${prevSeed} の途中で次のお題に移った`);
      const cat = CATEGORY_NAMES.find((c) => SEED_WORDS[c].includes(item.seed));
      assert.notEqual(cat, prevCategorySeed, "お題が同じカテゴリから続いた");
      prevCategorySeed = cat;
      prevSeed = item.seed;
      expected = usableKana(item.seed);
    }
    assert.equal(item.seed, prevSeed);
    assert.equal(item.kana, expected.shift(), "お題の文字を順番どおりに出していない");
    assert.equal(item.total, usableKana(item.seed).length);
  }
}

console.log("shuffle: すべてのテストが通りました");
