/**
 * 「言葉あそび」で思い浮かべる言葉の一覧。
 *
 * 選定の条件は3つある。
 *
 * 1. 具体的で、すぐ絵が浮かぶこと。抽象語（自由・努力）は像を結ばないので使わない。
 * 2. 感情的に中立であること。仕事・期限・病気・人間関係に結びつく語は、
 *    止めたいはずの反芻をかえって呼び込むので入れない。
 * 3. 連続する語が物語にならないこと。筋の通った思考を途切れさせるのが
 *    この手法の作用機序なので、隣り合う語は別のカテゴリから引く。
 */

export const CATEGORIES = {
  動物: ["ねこ", "きりん", "ペンギン", "かえる", "りす", "くじら", "てんとうむし",
    "うさぎ", "かめ", "ふくろう", "いるか", "ひつじ", "こうもり", "らくだ"],

  植物: ["たんぽぽ", "ひまわり", "まつぼっくり", "どんぐり", "すいれん", "たけ",
    "さぼてん", "こけ", "いちょう", "つくし", "あじさい", "わらび", "やなぎ"],

  食べもの: ["おにぎり", "いちご", "たまご", "とうふ", "みかん", "ぶどう", "もち",
    "はちみつ", "くるみ", "ようかん", "とうもろこし", "さつまいも", "ゼリー"],

  台所: ["やかん", "おたま", "すりばち", "ざる", "まないた", "きゅうす", "さら",
    "はし", "なべ", "ふきん", "とっくり", "せいろ"],

  道具: ["はさみ", "じょうぎ", "けしごむ", "ねじ", "かなづち", "じょうろ", "ほうき",
    "むしめがね", "コンパス", "はしご", "まきじゃく", "といし"],

  衣類: ["てぶくろ", "マフラー", "ながぐつ", "ぼうし", "エプロン", "げた", "かさ",
    "くつした", "ゆかた", "セーター", "リュック", "めがね"],

  乗りもの: ["じてんしゃ", "きかんしゃ", "ヨット", "ききゅう", "ロープウェイ",
    "いかだ", "そり", "トラクター", "ふね", "かんらんしゃ", "バス"],

  建物: ["とうだい", "こや", "いしだたみ", "ふうしゃ", "とりい", "いど", "テント",
    "かいだん", "えんとつ", "ろうか", "やねうら", "えんがわ"],

  自然: ["ゆき", "きり", "にじ", "いなずま", "つらら", "かざん", "さきゅう",
    "たきび", "おちば", "しも", "あらし", "どうくつ"],

  水辺: ["なみ", "かいがら", "さんご", "うきわ", "みずたまり", "たき", "こおり",
    "あわ", "かわらいし", "しおだまり", "すなはま"],

  音のもの: ["すず", "たいこ", "ふえ", "ハーモニカ", "かざぐるま", "おるごーる",
    "ふうりん", "てっきん", "ラッパ", "かね"],

  家のもの: ["まくら", "ざぶとん", "ランプ", "かがみ", "ほんだな", "とけい",
    "はぶらし", "ひきだし", "カーテン", "まど", "たたみ", "ゆかいた"],

  空: ["つき", "ほし", "くも", "ながれぼし", "ゆうやけ", "きんせい", "たいよう",
    "ひこうきぐも", "あまのがわ", "げっしょく"],

  遊び: ["しゃぼんだま", "おりがみ", "ビー玉", "けんだま", "つみき", "ブランコ",
    "すなば", "たこあげ", "こま", "まりつき"],
};

/** 全カテゴリ名。順番は固定しない（毎回シャッフルして使う）。 */
export const CATEGORY_NAMES = Object.keys(CATEGORIES);

/**
 * 連続する語が同じカテゴリから出ないように words を取り出す無限の列を作る。
 *
 * ここが手法の肝。似た語が続くと頭が勝手に筋を作ってしまい、
 * 断ち切りたい連想がかえって強まる。
 *
 * @param {() => number} random 0以上1未満を返す乱数（テストで差し替えられるように）
 */
export function createWordStream(random = Math.random) {
  const pools = new Map();
  for (const name of CATEGORY_NAMES) pools.set(name, shuffled(CATEGORIES[name], random));

  let lastCategory = null;

  return function next() {
    const choices = CATEGORY_NAMES.filter((name) => name !== lastCategory);
    const category = choices[Math.floor(random() * choices.length)];

    let pool = pools.get(category);
    if (!pool.length) {
      // 使い切ったら並べ直す。同じ周回で同じ語が二度出ないようにするため。
      pool = shuffled(CATEGORIES[category], random);
      pools.set(category, pool);
    }

    lastCategory = category;
    return { word: pool.pop(), category };
  };
}

function shuffled(items, random) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

/* ---------- 自分で思い浮かべるモード（本来の SDIT） ---------- */

/**
 * その文字で始まる言葉がほとんどないので、お題として出さないかな。
 * 小さいかなや「ん」「っ」で止まると、思い浮かべるものがなくて焦り、かえって目が覚める。
 */
const UNUSABLE_KANA = new Set([..."んっゃゅょぁぃぅぇぉゎをぢづゐゑゔー"]);

const isHiragana = (word) => /^[ぁ-ゖー]+$/.test(word);

/**
 * お題の言葉から、思い浮かべに使うかなを順に取り出す（同じかなが続けば1回にまとめる）。
 * pos はお題の中での位置。画面で今の文字に印をつけるのに使う。
 */
export function usableKanaPositions(word) {
  const out = [];
  [...word].forEach((kana, pos) => {
    if (UNUSABLE_KANA.has(kana)) return;
    if (out.length && out[out.length - 1].kana === kana) return;
    out.push({ kana, pos });
  });
  return out;
}

export function usableKana(word) {
  return usableKanaPositions(word).map((k) => k.kana);
}

/** お題にできる言葉: ひらがなだけで書け、使えるかなを2つ以上含むもの。 */
export const SEED_WORDS = Object.fromEntries(
  CATEGORY_NAMES.map((name) => [name, CATEGORIES[name].filter((w) => isHiragana(w) && usableKana(w).length >= 2)]),
);

/**
 * お題の言葉を選び、そのかなを1つずつ出す無限の列。言葉を使い切ったら次のお題へ。
 * お題も「言葉あそび」と同じく、直前と別のカテゴリから選ぶ。
 *
 * @returns {() => {seed: string, kana: string, index: number, total: number}}
 */
export function createKanaStream(random = Math.random) {
  const names = CATEGORY_NAMES.filter((name) => SEED_WORDS[name].length);
  let lastCategory = null;
  let seed = null;
  let kanas = [];
  let index = 0;

  function nextSeed() {
    const choices = names.filter((name) => name !== lastCategory);
    const category = choices[Math.floor(random() * choices.length)];
    const pool = SEED_WORDS[category];
    seed = pool[Math.floor(random() * pool.length)];
    lastCategory = category;
    kanas = usableKana(seed);
    index = 0;
  }

  return function next() {
    if (!seed || index >= kanas.length) nextSeed();
    const item = { seed, kana: kanas[index], index, total: kanas.length };
    index += 1;
    return item;
  };
}
