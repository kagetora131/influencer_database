// 本アプリ独自のスコアリングモデル（デモ用）。DOM に触れない純粋な関数だけを置く。
// ここの基準値・重みは公開された業界標準ではなく、このアプリの仮定。

const clamp = (v) => Math.min(1, Math.max(0, v));
const median = (arr) => {
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

// ---- フォロワー品質診断 -------------------------------------------------

/** フォロワー規模ごとの想定エンゲージメント率(%) */
export const ER_BENCHMARK = [
  { under: 100_000, rate: 5 },
  { under: 1_000_000, rate: 3 },
  { under: 5_000_000, rate: 2 },
  { under: Infinity, rate: 1.5 },
];
export const expectedEngagement = (followers) => ER_BENCHMARK.find((b) => followers < b.under).rate;

export const FOLLOWER_LEVELS = { high: 55, mid: 25 };

export function monthlyGrowth(history) {
  return history.slice(1).map((v, i) => ((v - history[i]) / history[i]) * 100);
}

export function diagnoseFollowers(signals) {
  const followers = signals.followerHistory.at(-1);
  const expected = expectedEngagement(followers);
  const growth = monthlyGrowth(signals.followerHistory);
  const typical = Math.max(median(growth), 0.5);
  const spike = Math.max(...growth) / typical;

  const factors = [
    {
      key: "engagement", label: "反応の少なさ", weight: 35,
      value: `反応率 ${signals.engagementRate}%（同じ規模の想定 ${expected}%）`,
      // 想定の 20% 以下で最大
      risk: clamp((1 - signals.engagementRate / expected) / 0.8),
    },
    {
      key: "spike", label: "フォロワーの急増", weight: 30,
      value: `最大の月の伸びは、ふだんの ${spike.toFixed(1)} 倍`,
      // 3 倍までは企画の当たりとみなし、15 倍以上で最大
      risk: clamp((spike - 3) / 12),
    },
    {
      key: "comment", label: "コメントの少なさ", weight: 15,
      value: `コメント数 ÷ いいね数 = ${(signals.commentLikeRatio * 100).toFixed(1)}%`,
      risk: clamp((0.02 - signals.commentLikeRatio) / 0.02),
    },
    {
      key: "duplicate", label: "定型コメントの多さ", weight: 20,
      value: `似た文のコメントが ${Math.round(signals.duplicateCommentRate * 100)}%`,
      risk: clamp(signals.duplicateCommentRate / 0.5),
    },
  ].map((f) => ({ ...f, points: f.risk * f.weight }));

  const score = Math.round(factors.reduce((sum, f) => sum + f.points, 0));
  const level = score >= FOLLOWER_LEVELS.high ? "high" : score >= FOLLOWER_LEVELS.mid ? "mid" : "low";
  return { score, level, factors, expected, growth };
}

// ---- コメント欄診断 -----------------------------------------------------

export const COMMENT_SIGNALS = [
  { key: "similar", label: "似た文", weight: 35, rule: "別のコメントと文字の並びが半分以上重なる" },
  { key: "burst", label: "短時間に集中", weight: 20, rule: "前後 5 分以内の投稿が自分を含め 5 件以上" },
  { key: "newAccount", label: "新しいアカウント", weight: 20, rule: "作成から 90 日以内に投稿" },
  { key: "cluster", label: "作成日が近い", weight: 15, rule: "前後 3 日以内に作られたアカウントが自分を含め 4 件以上" },
  { key: "namePattern", label: "定型の名前", weight: 10, rule: "名前＋名字＋4 桁の数字" },
];
export const COMMENT_FLAG_SCORE = 55;
export const SIMILARITY_THRESHOLD = 0.5;

function bigrams(text) {
  const t = text.toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
  const set = new Set();
  for (let i = 0; i < t.length - 1; i++) set.add(t.slice(i, i + 2));
  return set;
}

export function similarity(a, b) {
  const x = bigrams(a);
  const y = bigrams(b);
  if (!x.size || !y.size) return 0;
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return common / (x.size + y.size - common);
}

export function diagnoseComments(comments) {
  const MIN = 60_000;
  const DAY = 86_400_000;
  const posted = comments.map((c) => Date.parse(c.postedAt));
  const created = comments.map((c) => Date.parse(c.accountCreatedAt));

  const results = comments.map((c, i) => {
    const hits = {
      similar: comments.some((o, j) => j !== i && similarity(c.text, o.text) >= SIMILARITY_THRESHOLD),
      burst: posted.filter((t) => Math.abs(t - posted[i]) <= 5 * MIN).length >= 5,
      newAccount: posted[i] - created[i] <= 90 * DAY,
      cluster: created.filter((t) => Math.abs(t - created[i]) <= 3 * DAY).length >= 4,
      namePattern: /^[A-Z][a-z]+[A-Z][a-z]+\d{4}$/.test(c.user),
    };
    const score = COMMENT_SIGNALS.reduce((sum, s) => sum + (hits[s.key] ? s.weight : 0), 0);
    return { ...c, hits, score, flagged: score >= COMMENT_FLAG_SCORE };
  });

  const flagged = results.filter((r) => r.flagged).length;
  const ratio = results.length ? flagged / results.length : 0;
  const level = ratio >= 0.3 ? "high" : ratio >= 0.1 ? "mid" : "low";
  const signalCounts = Object.fromEntries(
    COMMENT_SIGNALS.map((s) => [s.key, results.filter((r) => r.hits[s.key]).length]),
  );
  return { results, flagged, total: results.length, ratio, level, signalCounts };
}

// ---- 起用の適合度 -------------------------------------------------------

/** 狙う層が視聴者のこの割合(%)以上なら満点 */
export const AUDIENCE_FULL = { age: 70, gender: 70, life: 50 };

export const FIT_WEIGHTS = { genre: 30, audience: 25, region: 20, engagement: 10, quality: 15 };

/**
 * criteria: { majors: string[], categories: string[], ages: string[], gender: string, life: string[], region: string }
 * person.majors は読み込み時に分野の一覧から付ける。
 * 指定されていない条件は計算から外し、残りの重みで 100 点満点にする。
 */
export function fitScore(person, criteria) {
  const d = diagnoseFollowers(person.signals);
  const parts = {};
  // 小分類を選んでいれば当てはまった割合、大分類だけなら当てはまるかどうか
  if (criteria.categories.length) {
    parts.genre = criteria.categories.filter((c) => person.categories.includes(c)).length / criteria.categories.length;
  } else if (criteria.majors.length) {
    parts.genre = criteria.majors.some((m) => person.majors.includes(m)) ? 1 : 0;
  }
  // 年齢・性別・暮らし方のうち、指定したものの平均
  const sumOf = (estimate, keys) => keys.reduce((sum, k) => sum + (estimate[k] ?? 0), 0);
  const audience = [];
  if (criteria.ages.length) audience.push(clamp(sumOf(person.ageEstimate, criteria.ages) / AUDIENCE_FULL.age));
  if (criteria.gender) audience.push(clamp(person.genderEstimate[criteria.gender] / AUDIENCE_FULL.gender));
  if (criteria.life.length) audience.push(clamp(sumOf(person.lifeEstimate, criteria.life) / AUDIENCE_FULL.life));
  if (audience.length) parts.audience = audience.reduce((a, b) => a + b, 0) / audience.length;
  if (criteria.region) {
    parts.region = person.regions.includes(criteria.region) ? 1 : person.regions.includes("全国") ? 0.5 : 0;
  }
  parts.engagement = clamp(person.signals.engagementRate / d.expected / 1.5);
  parts.quality = (100 - d.score) / 100;

  const keys = Object.keys(parts);
  const totalWeight = keys.reduce((sum, k) => sum + FIT_WEIGHTS[k], 0);
  const score = Math.round((keys.reduce((sum, k) => sum + parts[k] * FIT_WEIGHTS[k], 0) / totalWeight) * 100);
  return { score, parts, diagnosis: d };
}

// ---- 経済効果の推測 -----------------------------------------------------

/**
 * 紹介が届く人数。media.type は tv / web / sns。
 * followers が分からない人は null。sns はそのとき計算できないので null を返す。
 */
export function estimateReach({ type, rating, perPoint, views, followers, botScore, discountBots, announce, snsReach, announceReach }) {
  const fans = followers ? followers * (discountBots ? 1 - botScore / 100 : 1) : null;
  if (type === "sns") return fans === null ? null : fans * (snsReach / 100);
  const base = type === "tv" ? rating * perPoint : views;
  // 番組とSNSの両方で見た人の重なりは引いていない
  return base + (announce && fans !== null ? fans * (announceReach / 100) : 0);
}

/** factor は「興味を持つ割合」を何倍にするか（低め 0.5・標準 1・高め 2） */
export function estimateEffect({ reach, interest, action, price, spill, adYen, cost }, factor = 1) {
  const interested = reach * clamp((interest / 100) * factor);
  const people = interested * clamp(action / 100);
  const sales = people * price;
  return {
    reach,
    interested,
    people,
    sales,
    total: sales * (1 + spill / 100),
    adValue: reach * adYen,
    // 売上が費用の何倍か（利益ではない）
    perCost: cost > 0 ? sales / cost : null,
  };
}
