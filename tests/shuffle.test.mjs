import assert from "node:assert/strict";
import { CATEGORIES, CATEGORY_NAMES, createWordStream } from "../js/shuffle-words.js";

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

console.log("shuffle: すべてのテストが通りました");
