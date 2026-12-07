// 評価の根拠・データ信頼度・兆候の説明・出力用の整形。DOM に触れない純粋な関数だけを置く。
// 点数の計算式は scoring.js のものをそのまま使い、ここでは説明の組み立てだけをする。
import { diagnoseFollowers, fitScore, estimateReach, estimateEffect } from "./scoring.js";

export const ageLabel = (a) => (a.endsWith("+") ? `${a.slice(0, -1)}歳以上` : `${a}歳`);

export const OBJECTIVES = { awareness: "認知", interest: "興味喚起", click: "クリック", purchase: "購入・予約" };
export const STATUSES = { review: "検討中", check: "要確認", recommend: "推奨", drop: "見送り" };

export const hasCriteria = (c) => Boolean(c.majors.length || c.ages.length || c.gender || c.life.length || c.region);

/** 登録した値の種類。実在の人の入力値は仮定、架空の人は合成 */
const baseTag = (p) => (p.kind === "real" ? "assumed" : "syn");

/** 評価軸ごとの 0〜100。条件を指定していない軸は null */
export function axesFor(p, criteria) {
  const { score, parts } = fitScore(p, criteria);
  const pct = (v) => (v === undefined ? null : Math.round(v * 100));
  const base = baseTag(p);
  return [
    { key: "target", label: "ターゲット適合度（総合）", value: hasCriteria(criteria) ? score : null, tag: "est" },
    { key: "audience", label: "視聴者層", value: pct(parts.audience), tag: "est" },
    { key: "genre", label: "ジャンル適合度", value: pct(parts.genre), tag: base },
    { key: "region", label: "地域適合度", value: pct(parts.region), tag: base },
    { key: "engagement", label: "反応率", value: pct(parts.engagement), tag: base },
    { key: "quality", label: "フォロワー品質", value: pct(parts.quality), tag: p.kind === "real" ? "assumed" : "est" },
  ];
}

/**
 * データ信頼度。「高」は、フォロワー数の出典に加えて反応率や視聴者層も実測の場合だけ。
 * このデモには実測値が無いので、「高」にはならない。
 */
export function dataTrust(p) {
  const sourced = p.kind === "real" && p.sources?.length > 0 && p.platforms.some((pl) => pl.followers);
  if (sourced && p.measuredSignals && p.measuredAudience) {
    return { level: "high", label: "高", note: "フォロワー数・反応・視聴者層に根拠があります。" };
  }
  if (sourced) return { level: "mid", label: "中", note: "出典があるのはフォロワー数だけです。反応率と視聴者層は実測ではありません。" };
  if (p.kind === "real") return { level: "low", label: "低", note: "フォロワー数の出典が未確認で、反応率と視聴者層も実測ではありません。" };
  return { level: "low", label: "低", note: "架空アカウントで、値はすべてデモ用の合成です。" };
}

/** 推奨理由と懸念点を分ける境目（視聴者に占める割合%）。このアプリの仮定 */
export const REASON_LEVELS = { age: { good: 50, poor: 30 }, gender: { good: 60, poor: 40 }, life: { good: 35, poor: 15 } };

export function reasonsFor(p, criteria, meta) {
  const pros = [];
  const cons = [];
  const base = baseTag(p);
  const add = (list, text, tag) => list.push({ text, tag });

  const share = (kind, label, value) => {
    const { good, poor } = REASON_LEVELS[kind];
    if (value >= good) add(pros, `${label}の視聴者の割合が高い（${value}%）`, "est");
    else if (value < poor) add(cons, `${label}の視聴者の割合が低い（${value}%）`, "est");
  };
  const sum = (estimate, keys) => keys.reduce((s, k) => s + (estimate[k] ?? 0), 0);
  if (criteria.ages.length) share("age", criteria.ages.map(ageLabel).join("・"), sum(p.ageEstimate, criteria.ages));
  if (criteria.gender) share("gender", meta.genders[criteria.gender], p.genderEstimate[criteria.gender]);
  if (criteria.life.length) share("life", criteria.life.map((k) => meta.lifeStages[k]).join("・"), sum(p.lifeEstimate, criteria.life));

  if (criteria.categories.length || criteria.majors.length) {
    const wanted = criteria.categories.length ? criteria.categories : criteria.majors;
    const own = criteria.categories.length ? p.categories : p.majors;
    const hit = wanted.filter((c) => own.includes(c));
    if (hit.length) add(pros, `指定ジャンルと一致（${hit.join("・")}）`, base);
    else add(cons, "指定ジャンルと一致しない", base);
  }
  if (criteria.region) {
    if (p.regions.includes(criteria.region)) add(pros, `${criteria.region}で活動している`, base);
    else if (p.regions.includes("全国")) add(cons, `全国向けで、${criteria.region}に特化していない`, base);
    else add(cons, `${criteria.region}での活動が登録されていない`, base);
  }

  const d = diagnoseFollowers(p.signals);
  // 実在の人は入力値が仮定なので、反応率や兆候を理由にしない
  if (p.kind === "real") {
    add(cons, "診断の入力（反応率・伸び方など）が仮定値", "assumed");
  } else {
    const rate = p.signals.engagementRate;
    if (rate >= d.expected) add(pros, `反応率が同じ規模の想定以上（${rate}%／想定${d.expected}%）`, "syn");
    else if (rate < d.expected * 0.6) add(cons, `反応率が同じ規模の想定より低い（${rate}%／想定${d.expected}%）`, "syn");
    if (d.level === "low") add(pros, `要確認の兆候は少ない（独自スコア${d.score}/100）`, "est");
    else add(cons, `要確認の兆候がある（独自スコア${d.score}/100）`, "est");
  }

  if (!p.platforms.some((pl) => pl.followers) || (p.kind === "real" && !p.sources?.length)) {
    add(cons, "フォロワー数の出典が未確認", "assumed");
  } else if (p.kind !== "real") {
    add(cons, "架空アカウントのため、実際の起用判断には使えない", "syn");
  }
  return { pros, cons };
}

// ---- 不自然な兆候 -------------------------------------------------------

export const FOLLOWER_UNKNOWNS = [
  "この数値だけでは、bot や不正かどうかは分かりません。",
  "急な増加は、テレビ出演や話題になった投稿でも起きます。",
  "コメントの少なさや似た文は、投稿の内容や媒体の違いでも起きます。",
  "入力値は合成・仮定で、実際のアカウントは調べていません。",
];
export const FOLLOWER_CHECKS = [
  "本人に、公式の分析画面（インサイト）の資料を出してもらう",
  "急に増えた時期に何があったかを確かめる",
  "最近の投稿のコメント欄を、担当者が読んで確かめる",
];
export const COMMENT_UNKNOWNS = [
  "似た文は、合言葉を使うキャンペーンや、ファンの決まった応援でも起きます。",
  "投稿の集中は、公開直後や配信の告知の直後にも起きます。",
  "誰が投稿させたのか（会社が頼んだのかどうか）は、コメントからは分かりません。",
];

/** 加点が大きい項目（重みの半分以上）を「検出した兆候」にする。実在の人は判断しない */
export function followerSigns(p, d = diagnoseFollowers(p.signals)) {
  if (p.kind === "real") return { judgeable: false, signs: [] };
  return { judgeable: true, signs: d.factors.filter((f) => f.risk >= 0.5) };
}

// ---- 効果試算で効いている入力 -------------------------------------------

/**
 * 各入力を 2 割増やしたとき、標準の売上が何%増えるかを大きい順に返す。
 * reachInput と effectInput は estimateReach / estimateEffect にそのまま渡す値。
 * keys は [画面の入力キー, 引数名, 渡し先("reach" | "effect")] の一覧。
 */
export function salesDrivers(reachInput, effectInput, keys) {
  const sales = (r, e) => estimateEffect({ ...e, reach: estimateReach(r) }).sales;
  const base = sales(reachInput, effectInput);
  if (!base) return [];
  return keys
    .map(([key, name, where]) => {
      const r = where === "reach" ? { ...reachInput, [name]: reachInput[name] * 1.2 } : reachInput;
      const e = where === "effect" ? { ...effectInput, [name]: effectInput[name] * 1.2 } : effectInput;
      return { key, change: Math.round((sales(r, e) / base - 1) * 1000) / 10 };
    })
    .sort((a, b) => b.change - a.change);
}

// ---- 出力 ---------------------------------------------------------------

export function targetText(t, meta) {
  const parts = [];
  if (t.majors.length) parts.push(`分野: ${(t.categories.length ? t.categories : t.majors).join("・")}`);
  if (t.ages.length) parts.push(`年齢: ${t.ages.map(ageLabel).join("・")}`);
  if (t.gender) parts.push(`性別: ${meta.genders[t.gender]}`);
  if (t.life.length) parts.push(`暮らし方: ${t.life.map((k) => meta.lifeStages[k]).join("・")}`);
  if (t.region) parts.push(`地域: ${t.region}`);
  if (t.note) parts.push(`補足: ${t.note}`);
  return parts.join("／") || "未指定";
}

/** Excel で開けるように BOM を付ける。式として実行される書き出しは ' で止める */
export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? "");
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
    return `"${s.replace(/"/g, '""')}"`;
  };
  return `﻿${rows.map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}
