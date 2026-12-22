'use strict';
// 通信は一切しない。保存先はこのブラウザの localStorage だけ。
//
// ふぁぼ数や返信は保存せず、「投稿からの経過時間」と「投稿ごとの乱数の種」から毎回計算する。
// だから閉じているあいだも勝手に伸びるし、再読み込みしても数字が戻らない。

const KEY = 'dopatter';
const BUZZ = 10000;
const OKU = 100000000;
const RARE = 0.25; // 2ch 由来の返信・名前が、それぞれ1投稿に1つ混ざる確率
const PO_RATE = 0.03; // 一人称が「ﾎﾟ」の人が、1投稿に1回だけ現れる確率
const COMBO_RATE = [0.05, 0.06]; // セットのミームが1投稿に1組だけ混ざる確率 [ちくわ大明神, それ以外の合計]
const REAL = { topic: 0.6, time: 0.3, past: 0.5, typo: 0.15 }; // 人が読んでいるように見せる返信が、それぞれ混ざる確率
const MORE = 30; // 「返信をもっと読む」1回で足す件数
const READ_MAX = 1000; // 1つの投稿で読める返信の上限
const FANS = [1000, 10000, 100000, 1000000, 10000000]; // フォロワーがこの人数を超えたら通知する
const FOLLOW_RATE = 0.07; // ふぁぼ1件あたりのフォロワー増
// 最終ふぁぼ数の抽選 [確率, 下限, 上限]。確率は合計 1 にする
const LUCK = [
  [0.70, 12000, 50000],
  [0.22, 50000, 300000],
  [0.07, 300000, 3000000],
  [0.01, 1.2 * OKU, 5 * OKU], // 激レアの億バズ
];
const END_EMPTY = 'まだ何もありません。何か書けば、必ずバズります。';
const END_TEXT = 'これで全部です。';
const $ = (s) => document.querySelector(s);

// ---------- 保存 ----------
const state = Object.assign(
  blank(),
  load(),
);
function blank() {
  return { posts: [], fans: [], readAt: 0, crew: 0, count: 0, me: { name: 'わたし', handle: 'you', color: 0 } };
}
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; }
}
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* 保存できなくても遊べる */ }
}

// 以前の版が自動で付けた ID は you に置き換える（自分で決めた ID はそのまま）
if (/^dopagakids_[0-9a-f]{3,4}$/.test(state.me.handle)) state.me.handle = blank().me.handle;

// ---------- 小道具 ----------
function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle(list, rand) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
// 数字は 1→8→13→50→77→100 のように、間を空けて飛び飛びに増やす。
// beat: 0.5〜1.2秒ごとにだけ更新する / step: ゆっくり伸びているときも、飛び飛びの値にする
function floorBy(gaps, n) { // gaps を繰り返し足していき、n 以下で最も近い所を返す
  const sum = gaps.reduce((a, b) => a + b);
  let at = Math.floor(n / sum) * sum;
  for (const g of gaps) {
    if (at + g > n) break;
    at += g;
  }
  return at;
}
const beat = (sec) => (sec <= 0 ? 0 : floorBy([700, 500, 1000, 600, 1200, 500, 900, 700, 1100, 600], sec * 1000) / 1000);
const step = (n) => (n < 1 ? 0 : 1 + floorBy([7, 5, 37, 27, 23, 9, 41, 14, 37], n - 1));
function fmt(n) {
  if (n < 10000) return n.toLocaleString('ja-JP');
  if (n >= OKU) return Math.floor(n / (OKU / 10)) / 10 + '億';
  const man = Math.floor(n / 1000) / 10;
  return (man >= 100 ? Math.floor(man).toLocaleString('ja-JP') : man) + '万';
}
function ago(ms) {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 5) return 'たった今';
  if (s < 60) return s + '秒';
  if (s < 3600) return Math.floor(s / 60) + '分';
  if (s < 86400) return Math.floor(s / 3600) + '時間';
  return Math.floor(s / 86400) + '日';
}
function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', '#i-' + name);
  svg.setAttribute('aria-hidden', 'true');
  svg.append(use);
  return svg;
}
// アイコンは白いシルエット＋背景色。自分はひびの入った卵、返信する人は動物
const COLORS = [
  ['紺', '#3f5aa6'], ['灰青', '#557a91'], ['青緑', '#26867a'], ['緑', '#55803a'], ['からし', '#a87a1f'],
  ['だいだい', '#c25f34'], ['赤', '#b94456'], ['赤紫', '#a34b8a'], ['紫', '#7657ad'], ['灰', '#686c79'],
];
// 自分以外の背景色。COLORS と同じ順で、彩度を落として白っぽくしたもの
const PALE = ['#96a0bd', '#95a4ad', '#6caca4', '#8fa880', '#b79e6c',
  '#be9989', '#be979d', '#b898af', '#a79cb9', '#9fa1a6'];
function paint(node, color, list = COLORS.map((x) => x[1])) {
  const c = list[color] || list[0];
  node.style.background = c;
  node.style.setProperty('--egg-bg', c); // 卵のひびは背景と同じ色で描く
}
function avatar(color) {
  const a = el('div', 'avatar');
  a.append(icon('egg'));
  paint(a, color);
  return a;
}
// ふぁぼを押したときだけ出る紙吹雪
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const PAPER = ['#ff4d6d', '#ffb703', '#2ec4b6', '#4d7cff', '#9b5de5', '#7ac74f', '#ff7f3f'];
function confetti(from) {
  if (calm.matches) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < 44; i++) {
    const bit = el('i', 'paper');
    bit.style.left = r.left + r.width / 2 + 'px';
    bit.style.top = r.top + r.height / 2 + 'px';
    bit.style.background = PAPER[i % PAPER.length];
    if (i % 3 === 0) bit.style.borderRadius = '50%';
    document.body.append(bit);
    const angle = Math.random() * Math.PI * 2, power = 50 + Math.random() * 110;
    const x = Math.cos(angle) * power, y = Math.sin(angle) * power - 50;
    const spin = (Math.random() - 0.5) * 900;
    bit.animate([
      { transform: 'translate(0, 0) scale(.4)', opacity: 1, easing: 'cubic-bezier(.1, .8, .3, 1)' },
      { transform: `translate(${x}px, ${y}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.4, easing: 'ease-in' },
      { transform: `translate(${x * 1.25}px, ${y + 170}px) rotate(${spin}deg)`, opacity: 0 },
    ], { duration: 1000 + Math.random() * 600, fill: 'forwards' });
    setTimeout(() => bit.remove(), 1700);
  }
}

// 動物は CSS スプライト。1枚の画像（animals.png）をずらして1匹だけ見せる
const SPRITE_COLS = 6;
const SPRITE_ROWS = Math.ceil(window.ANIMALS.length / SPRITE_COLS);
// 自分の色は自分だけのもの。同じ色になる人は、残りの色に振り分ける
function colorOf(i) {
  const mine = state.me.color || 0, n = COLORS.length, c = i % n;
  return c === mine ? (mine + 1 + Math.floor(i / n) % (n - 1)) % n : c;
}
function animalAvatar(who) {
  const a = el('div', 'avatar');
  const face = el('span', 'sprite');
  const at = Math.max(0, window.ANIMALS.indexOf(who.animal));
  const col = at % SPRITE_COLS, row = Math.floor(at / SPRITE_COLS);
  face.style.backgroundSize = `${SPRITE_COLS * 100}% ${SPRITE_ROWS * 100}%`;
  face.style.backgroundPosition = `${(col / (SPRITE_COLS - 1)) * 100}% ${(row / (SPRITE_ROWS - 1)) * 100}%`;
  a.append(face);
  a.dataset.who = window.PEOPLE.indexOf(who);
  paint(a, colorOf(a.dataset.who), PALE);
  return a;
}
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

// 返信に混ぜる単語を、投稿文の先頭から取り出す。同じ投稿への返信では、いつも同じ単語になる
// 1. 空白・句読点・記号・助詞の「を」があれば、そこで必ず区切る
// 2. その先頭の単語が、漢字・カタカナ・英数字だけなら、それを使う（プリン食べた → プリン）
// 3. ひらがな混じりで区切りがはっきりしないときは、短ければ全部、長ければ先頭から2〜6文字（投稿ごとにランダム）
function pickWord(post) {
  const parts = post.text.replace(/https?:\/\/\S+/g, ' ')
    .split(/[\s$、。，．,!?！？…:：;；/／|｜「」『』（）()【】［］\[\]〈〉《》"“”#＃@＠を]+/) // $ は replaceAll で特別な意味を持つので、必ず除く
    .filter(Boolean);
  const part = parts.find((x) => cut(x).length > 1) || parts[0]; // 「あ、プリン」のような1文字だけの出だしは飛ばす
  if (!part || window.HEAVY.test(post.text)) return 'これ';
  let word = '';
  for (const w of cut(part, 'word')) { // 「お」「寿司」のように1文字で切れたら、次とつなげる
    word += w;
    if (cut(word).length > 1) break;
  }
  const run = part.match(/^(?:[ァ-ヺー・]+|[ｦ-ﾟ]+|[a-zA-Z0-9-]+|[一-龠](?=[はがのにもでと]))/); // カタカナと英数字は、続いているかぎり1つの単語とみなす。漢字1文字＋助詞（猫が好き）は、その漢字だけ
  if (run && (run[0].length > word.length || run[0].length === 1)) word = run[0];
  const chars = cut(part);
  const clear = !/[ぁ-ん]/.test(word.replace(/^[おご](?=.)/, ''));
  if (clear && cut(word).length <= 16) return word;
  if (chars.length <= 6) return part;
  if (/^[一-龠々].*[ぁ-ん]$/.test(word)) return word; // 新しい、など
  return chars.slice(0, 2 + Math.floor(rng(post.seed ^ 0x3c6ef372)() * 5)).join('');
}
function cut(text, by = 'grapheme') { // 見た目の1文字ずつ、または単語ごとに分ける
  return 'Segmenter' in Intl ? [...new Intl.Segmenter('ja', { granularity: by }).segment(text)].map((x) => x.segment) : [...text];
}

// ---------- バズの計算 ----------
const cache = new Map();
function drawGoal(rand) {
  let r = rand();
  const [, min, max] = LUCK.find(([p]) => (r -= p) < 0) || LUCK[0];
  return Math.round(min * Math.pow(max / min, rand())); // 幅の中では少ないほうが出やすい
}
function buzzOf(post) {
  if (cache.has(post.id)) return cache.get(post.id);
  const rand = rng(post.seed);
  const goal = drawGoal(rand);
  const pace = 0.85 + rand() * 0.3;
  // [秒, ふぁぼ]。最初の数秒は静かで、1分前後で必ず1万を超える。
  // そこから先は goal まで倍々で伸び、5分ほどでほぼ伸びきる（億バズもその間に1億を超える）
  const after = (f) => 10800 * Math.pow(goal / 10800, f);
  const curve = [
    [0, 0], [3, 0], [5, 1], [10, 9], [18, 80], [32, 1100], [46, 5200], [60, 10800],
    [100, after(0.5)], [180, after(0.82)], [300, after(0.985)], [86400, goal],
  ].map(([t, n]) => [t * pace, n]);

  const likesAt = (sec) => {
    if (sec <= 0) return 0;
    for (let i = 1; i < curve.length; i++) {
      const [t1, n1] = curve[i];
      if (sec >= t1) continue;
      const [t0, n0] = curve[i - 1];
      const k = (sec - t0) / (t1 - t0);
      return Math.floor(Math.expm1(Math.log1p(n0) + (Math.log1p(n1) - Math.log1p(n0)) * k) + 1e-6);
    }
    return Math.round(goal);
  };
  const timeOf = (likes) => { // likesAt の逆算
    let lo = 0, hi = 86400 * pace;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      if (likesAt(mid) >= likes) hi = mid; else lo = mid;
    }
    return hi;
  };

  const word = pickWord(post);
  const R = window.REPLIES;
  const crew = crewOf(post);
  const people = shuffle(window.PEOPLE.filter((p) => !p.rare && !crew.includes(p)), rand);
  if (rand() < RARE) people.splice(Math.floor(rand() * 10), 0, shuffle(window.PEOPLE.filter((p) => p.rare && p !== window.PO), rand)[0]);
  // 読める返信は30〜150件。最終ふぁぼ数が多いほど増える（桁で比例）。表示の件数は statsOf で別に決める
  const size = Math.log(goal / LUCK[0][1]) / Math.log(LUCK[LUCK.length - 1][2] / LUCK[0][1]);
  const total = Math.max(30, Math.min(150, Math.round((30 + 120 * size) * (0.85 + rand() * 0.3))));
  const pool = { early: shuffle(R.early, rand), middle: shuffle(R.middle, rand), late: shuffle(R.late, rand) };
  const oku = goal >= OKU ? shuffle(R.oku, rand).slice(0, 14) : []; // 億バズ専用。1億を超えた直後に続けて来る
  const count = total - oku.length;
  const replies = [];
  for (let i = 0; i < count; i++) {
    const at = 5 + 290 * Math.pow(i / (count - 1), 1.5) + rand();
    const phase = at < 25 ? 'early' : at < 60 ? 'middle' : 'late';
    const list = [pool[phase], pool.middle, pool.late, pool.early].find((l) => l.length); // 使い切ったらほかから借りる
    replies.push({ at: at * pace, text: list.pop() });
  }
  oku.forEach((text, i) => replies.push({ at: timeOf(OKU) + 2 + i * 4, text, fixed: true }));
  if (rand() < RARE) {
    const r = replies[Math.floor(rand() * replies.length)], sec = r.at / pace;
    const phase = oku.includes(r.text) ? 'oku' : sec < 25 ? 'early' : sec < 60 ? 'middle' : 'late';
    r.text = shuffle(window.RARE_REPLIES[phase], rand)[0];
    r.fixed = true; // ほかの仕掛けで上書きしない
  }
  if (post.prev) { // 2回目以降は常連が混ざる
    const lines = shuffle(R.regular.filter((t) => post.prev !== 'これ' || !t.includes('{p}')), rand);
    shuffle([...Array(count).keys()], rand).slice(0, count < 60 || crew.length ? 2 : 4).forEach((i, k) => {
      replies[i].text = lines[k].replaceAll('{p}', post.prev);
      replies[i].fixed = true;
      if (crew.length) replies[i].who = crew[k];
    });
  }
  if (rand() < PO_RATE) { // 一人称が「ﾎﾟ」の人
    const r = replies[Math.floor(rand() * count)];
    r.who = window.PO;
    r.fixed = true;
    r.text = shuffle(window.PO_LINES, rand)[0];
  }
  replies.sort((a, b) => a.at - b.at);
  const chance = rng(post.seed ^ 0x1b873593); // ほかの抽選の結果を変えないよう、別の乱数を使う
  const lineUp = (texts, first) => { // 続けて置ける場所に並べる。first なら一番早い場所、そうでなければランダム
    const spots = replies.map((_, i) => i).filter((i) => texts.every((_, k) => replies[i + k] && !replies[i + k].fixed));
    if (!spots.length) return false;
    const at = first ? spots[0] : spots[Math.floor(chance() * spots.length)];
    texts.forEach((text, k) => Object.assign(replies[at + k], { text, fixed: true }));
    return true;
  };
  const luck = chance();
  const combo = window.COMBOS.find(([, re]) => re.test(post.text));
  if (combo) { // 自分が呼びかけを投稿した。答えが5〜8件並ぶ
    const [, , answers] = combo;
    for (let n = 5 + Math.floor(chance() * 4); n > 0; n--) {
      if (lineUp(Array.from({ length: n }, (_, k) => answers[k] || answers[0]), true)) break;
    }
  } else if (luck < COMBO_RATE[0] + COMBO_RATE[1]) {
    const [call, , [answer]] = luck < COMBO_RATE[0] ? window.COMBOS[0] : window.COMBOS[1 + Math.floor(chance() * (window.COMBOS.length - 1))];
    lineUp([call, answer]);
  }
  replies.forEach((r, i) => {
    r.who ||= people[i % people.length];
    r.text = r.text.replaceAll('{w}', word);
  });
  const heavy = window.HEAVY.test(post.text);
  if (heavy) {
    const calmLines = shuffle(window.QUIET, rng(post.seed));
    replies.forEach((r, i) => { r.text = calmLines[i % calmLines.length]; if (r.who === window.PO) r.who = people[i % people.length]; });
  } else if (post.past) humanize(post, replies, pace, word, crew);
  const rtRate = 0.15 + rand() * 0.2;
  // 最初に届いた2〜3件は「プチバズ」。数百ふぁぼまで伸びる（先に届いたほうが多い）
  replies.slice(0, rand() < 0.5 ? 2 : 3).forEach((r, i) => {
    r.hot = { goal: [520, 280, 130][i] * (1 + rand() * 0.7), rt: 0.06 + rand() * 0.1, reply: 0.005 + rand() * 0.015 };
  });
  const replyRate = 0.006 + rand() * 0.006; // ふぁぼ1万につき返信60〜120件

  // 通知。ふぁぼ・リドパート・フォローは「前の通知からの増加分」を1件にまとめる（◯◯さん、他N人が〜）。
  // 伸びている5分間は数秒おき、その後はだんだん間隔が空く
  const notices = replies.map((r, no) => ({ kind: 'reply', no, at: post.at + r.at * 1000, people: [r.who], text: r.text, post }));
  const group = (kind, countAt, slow) => {
    let seen = 0;
    for (let t = 3; t < 86400;) {
      t += (t < 20 ? 1.5 : t < 60 ? 2.5 : t < 300 ? 4 : 20 + (t - 300) * 0.1) * slow * (0.6 + rand() * 0.8);
      const n = countAt(t) - seen;
      if (n <= 0) continue;
      seen += n;
      const from = Math.floor(rand() * people.length);
      const faces = Array.from({ length: Math.min(n, 8) }, (_, i) => people[(from + i) % people.length]);
      notices.push({ kind, at: post.at + t * 1000, people: faces, n, post });
    }
  };
  group('heart', likesAt, 1);
  group('rt', (t) => Math.floor(likesAt(t) * rtRate), 2.5);
  group('user', (t) => Math.floor(likesAt(t) * FOLLOW_RATE), 3.5);
  notices.sort((a, b) => a.at - b.at);

  // 「返信をもっと読む」の続き。押されたときに初めて作る。まず未使用の文面、使い切ったら短い返信の繰り返し
  let extra;
  const extraReplies = () => {
    if (extra) return extra;
    const rand2 = rng(post.seed ^ 0x5bd1e995);
    const used = new Set(replies.map((r) => r.text));
    const fill = (t) => t.replaceAll('{w}', word);
    const texts = heavy ? [] : shuffle([...R.early, ...R.middle, ...R.late].map(fill).filter((t) => !used.has(t)), rand2);
    const short = heavy ? window.QUIET : window.SHORT.map(fill);
    const folks = shuffle(window.PEOPLE.filter((p) => !p.rare), rand2);
    while (texts.length < READ_MAX - replies.length) {
      const next = shuffle(short, rand2);
      if (next[0] === texts.at(-1)) next.push(next.shift());
      texts.push(...next);
    }
    extra = texts.slice(0, READ_MAX - replies.length).map((text, i) => ({ text, who: folks[i % folks.length] }));
    return extra;
  };

  const b = { likesAt, replies, extraReplies, notices, rtRate, replyRate };
  cache.set(post.id, b);
  return b;
}
// いつも来る3人。最初の投稿のときに決めて、ずっと同じ顔ぶれにする
function crewOf(post) {
  return post.past ? shuffle(window.PEOPLE.filter((p) => !p.rare), rng(post.past.crew)).slice(0, 3) : [];
}
// 投稿したときに、前回までとの関係を記録しておく（あとで投稿を消しても、返信が変わらないように）
function pastOf(text, at) {
  const plain = (t) => t.replace(/\s/g, '');
  const day = (t) => new Date(t).setHours(0, 0, 0, 0);
  const last = state.posts.at(-1), me = { text, seed: 0 }, word = pickWord(me);
  state.crew ||= 1 + Math.floor(Math.random() * 2 ** 31);
  state.count = Math.max(state.count || 0, state.posts.length) + 1;
  const twin = state.posts.findLast((p) => plain(p.text) === plain(text));
  const k = word === 'これ' ? 0 : state.posts.filter((p) => pickWord({ text: p.text, seed: 0 }) === word).length + 1;
  const d = last ? Math.round((day(at) - day(last.at)) / 86400000) : 0;
  const t = state.posts.filter((p) => day(p.at) === day(at)).length + 1;
  const knows = last && pickWord(last) !== 'これ';
  const kind = state.count === 1 ? 'first'
    : twin ? (at - twin.at < 3600000 ? 'same' : 'again')
      : state.count % 10 === 0 ? 'round'
        : k > 1 ? 'word'
          : d >= 2 ? 'back'
            : d === 1 && knows ? 'yesterday'
              : last && at - last.at < 1800000 && knows ? 'soon'
                : t > 1 ? 'today' : '';
  return { crew: state.crew, kind, n: state.count, t, d, k };
}
// 投稿の内容・時刻・履歴に反応する返信と、誤字の訂正を混ぜる
function humanize(post, replies, pace, word, crew) {
  const rand = rng(post.seed ^ 0x2545f491);
  const put = (texts, limit, who) => { // limit 秒までに届く返信のどこかと差し替える。texts が2つなら続けて置く
    const spots = replies.map((_, i) => i).filter((i) => texts.every((_, k) => replies[i + k] && !replies[i + k].fixed && replies[i + k].at < limit * pace));
    if (!spots.length) return;
    const at = spots[Math.floor(rand() * spots.length)];
    texts.forEach((text, k) => Object.assign(replies[at + k], { text, fixed: true, who: who || replies[at].who }));
  };
  const topic = !window.COMBOS.some(([, re]) => re.test(post.text)) && window.TOPICS.find(([re]) => re.test(post.text));
  if (rand() < REAL.topic && topic) {
    const lines = shuffle(topic[1], rand);
    put([lines[0]], 15);
    lines.slice(1, rand() < 0.5 ? 2 : 3).forEach((t) => put([t], 60));
  }
  if (rand() < REAL.time) {
    const d = new Date(post.at);
    const lines = window.TIMES.find(([when]) => when(d))[1];
    put([shuffle(lines, rand)[0].replace('{h}', d.getHours()).replace('{y}', '日月火水木金土'[d.getDay()])], 45);
  }
  const { kind, ...n } = post.past;
  if (rand() < REAL.past && kind) {
    const line = shuffle(window.PAST[kind], rand)[0];
    put([line.replace(/\{([ntdkwp])\}/g, (_, x) => ({ ...n, w: word, p: post.prev })[x])], 45, crew[2]);
  }
  if (rand() < REAL.typo) put(shuffle(window.TYPOS, rand)[0], 120);
}
function statsOf(post, now) {
  const sec = (now - post.at) / 1000;
  const b = buzzOf(post);
  const likes = step(b.likesAt(beat(sec)));
  const later = b.likesAt(beat(sec - 0.4)); // リドパートと返信数は、ふぁぼと同時に動かないよう少しずらす
  const shown = b.replies.filter((r) => r.at <= sec);
  return {
    likes: likes + (post.liked ? 1 : 0),
    raw: likes,
    rts: step(Math.floor(later * b.rtRate)),
    replyCount: step(Math.max(b.replies.filter((r) => r.at <= beat(sec - 0.4)).length, Math.floor(later * b.replyRate))),
    shown,
  };
}

// アプリ内の確認ダイアログ。「はい」なら true
function ask(message, yes) {
  return new Promise((done) => {
    const box = el('dialog');
    const ok = el('button', 'danger', yes), no = el('button', 'quiet', 'やめる');
    ok.type = no.type = 'button';
    const finish = (answer) => { box.remove(); done(answer); };
    ok.onclick = () => finish(true);
    no.onclick = () => finish(false);
    box.onclose = () => finish(false); // Esc で閉じたとき
    const foot = el('div', 'dialog-foot');
    foot.append(no, ok);
    box.append(el('p', 'text', message), foot);
    document.body.append(box);
    box.showModal();
    no.focus();
  });
}

// ---------- 他人の投稿 ----------
// 自分が1つ投稿するたびに、バズを狙って0ふぁぼの投稿が2〜3件、その下に並ぶ
function addBelow(post) {
  const used = state.posts.flatMap((p) => p.below || []).map((o) => o.key || o.text);
  const fresh = (list, key) => { // 最近出ていないものから選ぶ
    const unused = list.filter((x) => !used.includes(key(x)));
    return shuffle(unused.length >= 3 ? unused : list.filter((x) => !used.slice(-20).includes(key(x))), Math.random);
  };
  const texts = fresh(window.BAIT, (x) => x);
  const people = shuffle(window.PEOPLE.filter((p) => !p.rare), Math.random);
  const prev = state.posts[state.posts.indexOf(post) - 1];
  const gap = Math.min(prev ? post.at - prev.at : Infinity, 6 * 60000); // 時刻は前の自分の投稿より後にする
  const n = 2 + Math.floor(Math.random() * 2);
  post.below = Array.from({ length: n }, (_, i) => ({ id: people[i].id, text: texts[i], at: post.at - Math.floor(gap * (i + 0.3 + Math.random() * 0.6) / n) }));
  if (window.HEAVY.test(post.text)) return; // つらい話には乗っからない
  // 1件は自分の投稿がらみにする。前回が万バズ済みなら嫉妬、まだなら「先に同じ話をしていた人」
  const envy = prev && !window.HEAVY.test(prev.text) && buzzOf(prev).likesAt((post.at - prev.at) / 1000) >= BUZZ;
  const [key] = fresh(envy ? window.JEALOUS : window.RIVAL, (x) => x);
  Object.assign(post.below[Math.floor(Math.random() * n)], { key, text: key.replaceAll('{w}', pickWord(envy ? prev : post)) });
}
// 他人の投稿と返信のハート。プチバズの返信以外は、自分の1件だけが付く
function heartButton(label, on, change) {
  let base = 0; // 自分以外からのふぁぼ
  const b = el('button', 'act-heart'), n = el('span', 'num');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.append(icon('heart'), n);
  const draw = () => {
    n.textContent = fmt(base + (on ? 1 : 0));
    b.setAttribute('aria-pressed', String(on));
  };
  b.onclick = () => {
    on = !on;
    if (on) confetti(b.firstChild);
    change(on);
    save();
    draw();
  };
  b.setBase = (v) => { if (v !== base) { base = v; draw(); } };
  draw();
  return b;
}
// 他人の投稿と返信のアイコン3つ。返信とリドパートは飾りで、押せるのはふぁぼだけ
function miniBar(label, on, change) {
  const bar = el('div', 'bar');
  for (const [name, text] of [['reply', '返信'], ['rt', 'リドパート']]) {
    const c = el('span', 'count');
    c.setAttribute('aria-label', text + ' 0');
    c.append(icon(name), el('span', 'num', '0'));
    bar.append(c);
  }
  const heart = heartButton(label, on, change);
  bar.append(heart);
  bar.setCounts = (reply, rt, likes) => {
    [['返信', reply], ['リドパート', rt]].forEach(([text, v], i) => {
      const c = bar.children[i], shown = fmt(v);
      if (c.lastChild.textContent === shown) return;
      c.lastChild.textContent = shown;
      c.setAttribute('aria-label', `${text} ${shown}`);
    });
    heart.setBase(likes);
  };
  return bar;
}
function makeReply(post, r, no) {
  const line = el('div', 'reply');
  const box = el('div', 'post-body');
  const h = el('div', 'post-head');
  const key = `${no}:${r.who.id}:${r.text}`;
  let shown = 0; // いま見えているふぁぼ数（自分の分を除く）
  h.append(el('b', '', r.who.name), el('span', 'sub', '@' + r.who.id));
  const bar = miniBar('この返信をふぁぼ', (post.hearts || []).includes(key), (on) => {
    post.hearts = (post.hearts || []).filter((k) => k !== key);
    post.boost = (post.boost || []).filter((x) => x.key !== key);
    if (on) {
      post.hearts.push(key);
      post.boost.push({ key, at: Date.now(), from: shown, goal: Math.max(shown, boostGoal(post)) });
    } else if (shown) {
      post.boost.push({ key, stop: shown }); // 取り消しても減らさず、伸びるのを止めるだけ
    }
    line.grow(Date.now());
  });
  box.append(h, el('p', 'text', r.text), bar);
  line.append(animalAvatar(r.who), box);
  line.key = key;
  line.hot = !!r.hot;
  // 自分以外からのふぁぼ数。プチバズの分に、自分がふぁぼしたあとの伸びを足す
  const grown = (now) => {
    const sec = beat((now - post.at) / 1000 - r.at || 0);
    const own = r.hot ? r.hot.goal * (1 - Math.exp(-((sec / 90) ** 2))) : 0; // 出だしはゆっくり。元の投稿を追い越さない
    const up = (post.boost || []).find((x) => x.key === key);
    if (!up) return own;
    if (up.stop !== undefined) return Math.max(own, up.stop);
    const from = up.from || 0;
    return Math.max(own, from + (up.goal - from) * (1 - Math.exp(-((beat((now - up.at) / 1000) / 30) ** 2))));
  };
  line.value = (now) => step(Math.floor(Math.min(grown(now), buzzOf(post).likesAt((now - post.at) / 1000) / 2)));
  line.grow = (now) => {
    const likes = line.value(now);
    const rate = r.hot || { reply: 0.01, rt: 0.09 };
    shown = likes;
    bar.setCounts(Math.floor(likes * rate.reply), Math.floor(likes * rate.rt), likes);
  };
  return line;
}
// 今いちばん伸びる予定の返信を、少しだけ上回る目標。元の投稿の半分は超えない
function boostGoal(post) {
  const b = buzzOf(post);
  const top = Math.max(0, ...b.replies.filter((r) => r.hot).map((r) => r.hot.goal), ...post.boost.map((x) => x.stop ?? x.goal));
  return top + Math.min(80 + Math.random() * 170, Math.max(1, (b.likesAt(1e9) / 2 - top) * 0.1));
}
function makeOther(o) {
  const who = window.PEOPLE.find((p) => p.id === o.id) || window.PEOPLE[0];
  const root = el('article', 'post other');
  const row = el('div', 'post-row'), body = el('div', 'post-body'), head = el('div', 'post-head');
  const bar = miniBar('ふぁぼ', !!o.liked, (on) => { o.liked = on; });
  const time = el('span', 'sub');
  head.append(el('b', '', who.name), el('span', 'sub', '@' + who.id), time);
  body.append(head, el('p', 'text', o.text.replaceAll('フォボ', 'ふぁぼ')), bar);
  row.append(animalAvatar(who), body);
  root.append(row);
  return { root, time, at: o.at };
}

// ---------- 投稿の表示 ----------
const cards = new Map();

function makeCard(post) {
  const root = el('article', 'post');
  const body = el('div', 'post-body');
  const head = el('div', 'post-head');
  const name = el('b'), handle = el('span', 'sub'), time = el('span', 'sub');
  const del = el('button', 'del', '削除');
  del.type = 'button';
  del.onclick = async () => {
    if (!await ask('このドパートを削除しますか？\nふぁぼも消えます。', '削除する')) return;
    state.posts = state.posts.filter((p) => p.id !== post.id);
    cards.delete(post.id);
    cache.delete(post.id);
    root.remove();
    others.forEach((o) => o.root.remove());
    save();
    if (openId === post.id) goBack(); else tick();
  };
  head.append(name, handle, time, del);

  const bar = el('div', 'bar');
  const action = (name, label) => {
    const b = el('button', 'act-' + name);
    b.type = 'button';
    b.setAttribute('aria-label', label);
    const n = el('span', 'num', '0');
    b.append(icon(name), n);
    bar.append(b);
    return { b, n, i: b.firstChild };
  };
  const reply = action('reply', '返信を見る');
  const rt = action('rt', 'リドパート');
  const like = action('heart', 'ふぁぼ');
  rt.b.disabled = true;

  // 返信欄。投稿を開いた画面でだけ見せる
  const thread = el('div', 'thread');
  const replies = el('div', 'replies');
  const rest = el('p', 'rest');
  const more = el('button', 'quiet more', '返信をもっと読む');
  more.type = 'button';
  let read = 0; // 「もっと読む」で足した件数
  const rows = new Map(); // 番号（返信は 0〜、もっと読む分は x0〜）→ 行
  const addRow = (r, no) => {
    const line = rows.get(no) || makeReply(post, r, no);
    rows.set(no, line);
    return line.parentNode ? null : line; // ふぁぼして先に一番上へ出ている返信は、二重に出さない
  };
  const boostedRows = () => (post.boost || []).map(({ key }) => {
    const no = key.slice(0, key.indexOf(':'));
    if (!rows.has(no) && no[0] === 'x') { // 開き直したあと、まだ読み込んでいない続きの返信
      const r = buzzOf(post).extraReplies()[no.slice(1)];
      if (r && `${no}:${r.who.id}:${r.text}` === key) addRow(r, no);
    }
    const line = rows.get(no);
    return line && line.key === key ? line : null;
  }).filter(Boolean);
  // 自分がふぁぼして、プチバズの返信を上回ったものを一番上に置く。
  // 見ている途中で順番が変わると不自然なので、ページを読み込んで最初に開いたときに1回だけ行う
  const arrange = (now) => {
    const mine = boostedRows();
    const top = Math.max(0, ...growing.filter((l) => !mine.includes(l)).map((l) => l.value(now)));
    replies.prepend(...mine.filter((l) => l.value(now) > top).sort((a, b) => b.value(now) - a.value(now)));
  };
  more.onclick = () => {
    const s = statsOf(post, Date.now());
    const n = Math.min(MORE, s.replyCount - s.shown.length - read, READ_MAX - s.shown.length - read);
    if (n > 0) replies.append(...buzzOf(post).extraReplies().slice(read, read + n).map((r, i) => addRow(r, 'x' + (read + i))).filter(Boolean));
    read += Math.max(0, n);
    tick();
  };
  thread.append(el('p', 'thread-title', '返信'), replies, more, rest);
  const open = () => {
    if (openId === post.id) return;
    homeScroll = scrollY;
    go('#post/' + post.id);
  };
  reply.b.onclick = open;
  like.b.onclick = () => {
    post.liked = !post.liked;
    if (post.liked) confetti(like.i);
    save();
    tick();
  };

  body.append(head, el('p', 'text', post.text), bar);
  const row = el('div', 'post-row');
  const face = avatar(state.me.color);
  row.append(face, body);
  row.onclick = (e) => {
    if (e.target.closest('button') || String(getSelection())) return; // ボタンと文字選択は邪魔しない
    open();
  };
  root.append(row, thread);

  if (!post.below) { addBelow(post); save(); }
  const others = post.below.map(makeOther);

  const set = (node, v) => { if (node.textContent !== v) node.textContent = v; };
  let drawn = 0;
  const growing = []; // プチバズの返信
  return {
    root,
    others,
    reveal(no) { // 通知から来たとき、その返信まで動かして、しばらく色を付ける
      const line = rows.get(String(no));
      if (!line) return;
      line.scrollIntoView({ block: 'center' });
      line.classList.add('target');
      setTimeout(() => line.classList.remove('target'), 2500);
    },
    update(s, now) {
      for (const o of others) set(o.time, '・' + ago(now - o.at));
      paint(face, state.me.color);
      set(name, state.me.name);
      set(handle, '@' + state.me.handle);
      set(time, '・' + ago(now - post.at));
      set(reply.n, fmt(s.replyCount));
      set(rt.n, fmt(s.rts));
      set(like.n, fmt(s.likes));
      like.b.setAttribute('aria-pressed', String(!!post.liked));
      if (openId !== post.id) return; // 返信は、投稿を開いているときだけ描く
      // 新しい返信は一番下に足す。すでに出ている返信の位置は動かさない
      const first = !drawn;
      const live = !first && s.shown.length - drawn <= 3; // 開いた直後のまとめ描きには動きを付けない
      for (; drawn < s.shown.length; drawn++) {
        const line = addRow(s.shown[drawn], String(drawn));
        if (live) {
          line.classList.add('new');
          line.onanimationend = () => line.classList.remove('new');
        }
        if (line.hot) growing.push(line);
        replies.append(line);
      }
      if (first && drawn) arrange(now);
      for (const line of growing) line.grow(now);
      for (const { key } of post.boost || []) {
        const line = rows.get(key.slice(0, key.indexOf(':')));
        if (line && line.key === key) line.grow(now);
      }
      const hidden = Math.max(0, s.replyCount - drawn - read);
      const full = drawn + read >= READ_MAX;
      more.hidden = !hidden || full || s.raw < BUZZ; // 続きには万バズ後の返信が混ざるので、1万を超えてから
      set(rest, full ? `ここまで読んだあなたがいちばんすごい。\nほか${fmt(hidden)}件は読み込めません`
        : hidden ? `ほか${fmt(hidden)}件の返信があります`
          : read ? 'これで全部です。' : '');
    },
  };
}

// ---------- 通知 ----------
const NOTICE_MAX = 100; // 一覧に出す件数
const DID = { heart: 'があなたのドパートをふぁぼしました', rt: 'があなたのドパートをリドパートしました', user: 'にフォローされました' };

// 新しい順の通知と、未読の件数（100で数えるのをやめる。表示は 99+ なので）
function noticesUntil(now) {
  const list = [...state.fans];
  let unread = list.filter((n) => n.at > state.readAt).length;
  for (const post of state.posts) {
    const all = buzzOf(post).notices;
    let i = all.length - 1;
    while (i >= 0 && all[i].at > now) i--;
    for (let k = 0; i >= 0 && k < NOTICE_MAX; i--, k++) {
      list.push(all[i]);
      if (all[i].at > state.readAt) unread++;
    }
  }
  return { list: list.sort((a, b) => b.at - a.at).slice(0, NOTICE_MAX), unread };
}

const fansText = (n) => `フォロワーが${fmt(n.n)}人を超えました`;
const whoText = (n) => `${n.people[0].name}さん` + (n.n > 1 ? `、他${fmt(n.n - 1)}人` : '');
function noticeMark(n) {
  if (n.kind === 'reply') return animalAvatar(n.people[0]);
  const mark = el('span', 'notice-ico is-' + n.kind);
  mark.append(icon(n.kind === 'fans' ? 'user' : n.kind));
  return mark;
}

function makeNotice(n) {
  const root = el('div', 'notice');
  const box = el('div');
  const time = el('span', 'sub time');
  if (n.kind === 'reply') {
    const head = el('div', 'post-head');
    head.append(el('b', '', n.people[0].name), el('span', 'sub', '@' + n.people[0].id));
    box.append(head, el('p', 'text', n.text));
  } else if (n.kind === 'fans') {
    const line = el('p', 'text');
    line.append(el('b', '', fansText(n)));
    box.append(line);
  } else {
    const faces = el('div', 'faces');
    const etc = el('span', 'etc', '…'); // 並べきれない人がいるときだけ見せる
    etc.setAttribute('aria-hidden', 'true');
    if (n.n > n.people.length) faces.classList.add('over');
    faces.append(...n.people.map(animalAvatar), etc);
    const line = el('p', 'text');
    line.append(el('b', '', whoText(n)), DID[n.kind]);
    box.append(faces, line);
    if (n.kind !== 'user') box.append(el('p', 'sub clip', n.post.text));
  }
  if (n.kind !== 'user') {
    const open = el('button', 'notice-open');
    open.type = 'button';
    open.setAttribute('aria-label', n.kind === 'fans' ? 'プロフィールを開く' : n.kind === 'reply' ? 'この返信を開く' : 'ドパートを開く');
    open.onclick = () => {
      go(n.kind === 'fans' ? '#me' : '#post/' + n.post.id);
      if (n.kind === 'reply') cards.get(n.post.id).reveal(n.no);
    };
    root.append(open);
  }
  root.append(noticeMark(n), box, time);
  return { root, time };
}

// 新しい通知だけを上に足す（毎回作り直さない）
const noticeRows = new Map();
function drawNotices(list, now) {
  const box = $('#notices');
  const first = !noticeRows.size;
  const keep = new Set(list);
  for (const [n, row] of noticeRows) {
    if (!keep.has(n)) { row.root.remove(); noticeRows.delete(n); }
  }
  $('#no-notice').hidden = list.length > 0;
  list.forEach((n, i) => {
    let row = noticeRows.get(n);
    if (!row) {
      row = makeNotice(n);
      noticeRows.set(n, row);
      if (!first) {
        row.root.classList.add('new');
        row.root.onanimationend = () => row.root.classList.remove('new');
      }
    }
    if (box.children[i] !== row.root) box.insertBefore(row.root, box.children[i] || null);
    const t = ago(now - n.at);
    if (row.time.textContent !== t) row.time.textContent = t;
  });
}

function toast(n) {
  const t = el('div', 'toast');
  const line = n.kind === 'reply' ? `${whoText(n)}「${n.text}」`
    : n.kind === 'fans' ? fansText(n)
      : whoText(n) + DID[n.kind].replace('あなたのドパートを', '');
  t.append(noticeMark(n), el('span', 'clip', line));
  const box = $('#toasts');
  box.append(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => t.remove(), 3200);
}

// ---------- 毎回の更新 ----------
let tab = 'home';
let openId = ''; // 開いている投稿の ID。一覧を見ているときは空
let homeScroll = 0;
let lastTick = Date.now(); // これより新しい通知だけをトーストに出す
function tick() {
  const now = Date.now();
  let total = 0, buzzed = 0;
  for (const post of state.posts) {
    let card = cards.get(post.id);
    if (!card) {
      card = makeCard(post);
      cards.set(post.id, card);
      $('#timeline').prepend(card.root, ...card.others.map((o) => o.root));
    }
    const s = statsOf(post, now);
    card.update(s, now);
    total += s.raw;
    if (s.raw >= BUZZ) buzzed++;
  }

  const followers = 3 + step(Math.floor(total * FOLLOW_RATE));
  const mark = FANS.filter((n) => n <= followers).at(-1);
  if (mark > Math.max(0, ...state.fans.map((f) => f.n))) {
    state.fans.push({ kind: 'fans', n: mark, at: now });
    save();
  }

  let { list, unread } = noticesUntil(now);
  if (tab === 'notice') {
    if (list[0] && list[0].at > state.readAt) { state.readAt = now; save(); }
    unread = 0;
    drawNotices(list, now);
  } else if (!openId) { // 投稿を開いているあいだは、返信に重なるので出さない
    list.filter((n) => n.at > lastTick).slice(0, 3).reverse().forEach(toast);
  }
  lastTick = now;
  $('#badge').hidden = !unread;
  $('#badge').textContent = unread > 99 ? '99+' : unread;
  document.title = (unread ? `(${unread > 99 ? '99+' : unread}) ` : '') + 'ドパッター';

  $('#end').textContent = state.posts.length ? END_TEXT : END_EMPTY;
  $('#followers').textContent = fmt(followers);
  $('#sum-posts').textContent = fmt(state.posts.length);
  $('#sum-likes').textContent = fmt(total);
  $('#sum-buzz').textContent = buzzed + '回';
}

// ---------- 操作 ----------
const text = $('#text');
function syncComposer() {
  $('#left').textContent = 140 - text.value.length;
  $('#send').disabled = !text.value.trim();
  text.style.height = 'auto';
  if (text.scrollHeight) text.style.height = text.scrollHeight + 'px'; // 隠れているあいだは測れない
}
text.addEventListener('input', syncComposer);
addEventListener('pageshow', syncComposer); // 再読み込みでブラウザが書きかけを復元したとき
text.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) $('#composer').requestSubmit();
});
$('#composer').addEventListener('submit', (e) => {
  e.preventDefault();
  const value = text.value.trim();
  if (!value) return;
  const at = Date.now();
  const last = state.posts.at(-1);
  const past = pastOf(value, at);
  state.posts.push({ past, prev: last && pickWord(last), id: `${at}-${Math.random().toString(36).slice(2, 8)}`, at, seed: Math.floor(Math.random() * 2 ** 32), text: value });
  text.value = '';
  syncComposer();
  tick(); // 保存もここで行う（makeCard が、下に並ぶ他人の投稿を決めてから1回だけ保存する）
});

// ---------- 画面の切り替え ----------
// URL の # で画面を表す（空=ホーム、#notice、#me、#post/ID）。ブラウザの「戻る」も効く
const NAMES = { home: 'ホーム', notice: '通知', me: 'プロフィール' };
history.scrollRestoration = 'manual';

function go(hash) {
  if (location.hash !== hash) history.pushState({ inApp: true }, '', hash || '#');
  route();
}
function goBack() {
  if (history.state && history.state.inApp) { history.back(); return; }
  history.replaceState(null, '', '#'); // 投稿の画面を直接開いたときは、戻り先がないのでホームへ
  route();
}
function route() {
  const hash = location.hash.slice(1);
  const id = hash.startsWith('post/') ? hash.slice(5) : '';
  openId = state.posts.some((p) => p.id === id) ? id : ''; // 削除済みならホームを出す
  tab = Object.hasOwn(NAMES, hash) ? hash : 'home';
  tick();
  if (openId || tab === 'notice') $('#toasts').replaceChildren();
  $('#title').textContent = openId ? 'ドパート' : NAMES[tab];
  $('#back').hidden = !openId;
  $('#view-home').classList.toggle('detail', !!openId);
  for (const [key, card] of cards) card.root.classList.toggle('open', key === openId);
  for (const k of Object.keys(NAMES)) $('#view-' + k).hidden = k !== tab;
  document.querySelectorAll('#tabs [data-tab]').forEach((b) => {
    if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  scrollTo(0, tab === 'home' && !openId ? homeScroll : 0); // 一覧に戻ったら、元の位置から続きを見られる
}
function show(next) {
  homeScroll = 0;
  go(next === 'home' ? '' : '#' + next);
}
addEventListener('popstate', route);
$('#back').onclick = goBack;

// 一番上に戻るボタン。下のほうまで読んだときだけ出す。右下の通知はその上によける
addEventListener('scroll', () => {
  const far = scrollY > 600;
  $('#to-top').hidden = !far;
  $('#toasts').classList.toggle('raised', far);
}, { passive: true });
$('#to-top').onclick = () => scrollTo({ top: 0, behavior: calm.matches ? 'auto' : 'smooth' });
document.querySelectorAll('#tabs [data-tab]').forEach((b) => { b.onclick = () => show(b.dataset.tab); });
$('#go-post').onclick = () => { show('home'); text.focus(); };

function drawMe() {
  document.querySelectorAll('[data-who]').forEach((a) => paint(a, colorOf(a.dataset.who), PALE));
  document.querySelectorAll('[data-my-avatar]').forEach((a) => {
    if (!a.firstChild) a.append(icon('egg'));
    paint(a, state.me.color);
  });
  document.querySelectorAll('#colors button').forEach((b, i) => b.setAttribute('aria-pressed', String(i === (state.me.color || 0))));
}
for (const [k, fallback] of [['name', 'わたし'], ['handle', 'you']]) {
  const input = $('#' + k);
  input.value = state.me[k];
  input.addEventListener('change', () => {
    state.me[k] = input.value.trim().replace(k === 'handle' ? /[^\w]/g : /$^/, '') || fallback;
    input.value = state.me[k];
    save();
    drawMe();
    tick();
  });
}

COLORS.forEach(([label], i) => {
  const b = el('button');
  b.type = 'button';
  b.setAttribute('aria-label', label);
  b.title = label;
  paint(b, i);
  b.onclick = () => { state.me.color = i; save(); drawMe(); tick(); };
  $('#colors').append(b);
});

// 投稿の一覧とプロフィールを、いまの state から作り直す
function redraw() {
  cards.clear();
  $('#timeline').replaceChildren();
  $('#name').value = state.me.name;
  $('#handle').value = state.me.handle;
  drawMe();
}
// 別のタブで投稿などをしたら取り込む。取り込まないと、あとから保存したタブが相手の投稿を消してしまう
addEventListener('storage', (e) => {
  if (e.key !== KEY && e.key !== null) return;
  const next = Object.assign(blank(), load());
  const same = JSON.stringify([next.posts, next.me]) === JSON.stringify([state.posts, state.me]);
  if (same) { state.readAt = next.readAt; state.fans = next.fans; return; } // 既読が付いただけなら描き直さない
  Object.assign(state, next);
  const y = scrollY;
  redraw();
  route();
  scrollTo(0, y);
});

// 初期化。投稿・通知・プロフィールをすべて消して、最初の状態に戻す
$('#reset').onclick = async () => {
  if (!await ask('すべて初期化しますか？\n投稿も通知もプロフィールも消えて、元に戻せません。', '初期化する')) return;
  Object.assign(state, blank());
  save();
  cache.clear();
  $('#toasts').replaceChildren();
  text.value = '';
  redraw();
  show('home');
  syncComposer(); // 高さを測るので、ホームを表示してから呼ぶ
};

drawMe();
route();
setInterval(tick, 200);
// 伸びている最中の投稿だけ、数字が変わる間隔（beat）どおりに見えるよう細かく更新する
setInterval(() => {
  if (tab !== 'home' || document.hidden) return;
  const now = Date.now();
  for (const post of state.posts) {
    if (now - post.at < 600000 && cards.has(post.id)) cards.get(post.id).update(statsOf(post, now), now);
  }
}, 50);
