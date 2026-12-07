// 画面の組み立てと操作。計算は scoring.js に置く。
import {
  diagnoseFollowers, diagnoseComments, fitScore, estimateReach, estimateEffect,
  COMMENT_SIGNALS, COMMENT_FLAG_SCORE, FIT_WEIGHTS,
} from "./scoring.js";
import { $, esc, fmt, BADGE, scoreBadge, meter, options, unique, kindTag, axesList, reasonColumns, trustLine } from "./ui.js";
import {
  ageLabel, axesFor, dataTrust, reasonsFor, followerSigns, salesDrivers,
  FOLLOWER_UNKNOWNS, FOLLOWER_CHECKS, COMMENT_UNKNOWNS,
} from "./evaluate.js";
import { createProjectView } from "./project.js";

const LANG = { ja: "日本語", en: "英語", ko: "韓国語", zh: "中国語" };
const FIT_LABEL = { genre: "ジャンル", audience: "視聴者層", region: "地域", engagement: "反応率", quality: "実在性" };
const MAX_COMPARE = 4;

const PRESETS = {
  game: {
    title: "ゲームのテストキー配布",
    question: "開発中のインディーゲームのキーを、誰に送る？",
    state: { majors: ["ゲーム"], categories: ["インディー", "ゲームレビュー", "ゲーム実況"], ages: ["18-24", "25-34"], excludeHigh: true },
  },
  facility: {
    title: "新施設のPR招待",
    question: "東海地方の新しい施設に、誰を呼ぶ？",
    state: {
      majors: ["おでかけ・旅行・グルメ", "音楽・お笑い・エンタメ"], categories: ["おでかけ", "施設レポート", "旅行", "イベント出演"],
      ages: ["25-34", "35-44"], region: "東海", excludeHigh: true,
    },
  },
};
// 層のボタンは視聴者の条件だけを入れ替え、分野の選択は残す
const SEGMENTS = {
  teen: { title: "10代", set: { ages: ["13-17"] } },
  youngWomen: { title: "20代〜30代前半の女性", set: { ages: ["18-24", "25-34"], gender: "female" } },
  workingMen: { title: "働く男性", set: { gender: "male", life: ["worker"] } },
  parents: { title: "子育て世帯", set: { life: ["parent"] } },
  senior: { title: "シニア寄り", set: { ages: ["45-54", "55+"], life: ["senior"] } },
  inbound: { title: "海外の人（訪日客）", set: { language: "foreign" } },
};
const emptyAudience = () => ({ ages: [], gender: "", life: [] });
const LANG_TABS = { "": "すべて", ja: "日本語圏", foreign: "海外すべて", en: "英語圏", ko: "韓国語圏", zh: "中国語圏" };
const emptyFilters = () => ({ keyword: "", platform: "", language: "", majors: [], categories: [], region: "", excludeHigh: false, ...emptyAudience() });
// 視聴者層マップの切り替え。steps は色の段の境目(%)
const MAP_VIEWS = {
  age: { title: "年齢", field: "ageEstimate", steps: [5, 10, 17, 24, 31, 38], sort: "18-24" },
  gender: { title: "性別", field: "genderEstimate", steps: [20, 30, 45, 55, 70, 80], sort: "female" },
  life: { title: "暮らし方", field: "lifeEstimate", steps: [5, 12, 22, 35, 48, 60], sort: "parent" },
};

const state = {
  filters: emptyFilters(),
  preset: "",
  segment: "",
  list: [],
  mapView: "age",
  mapSort: "18-24",
  dataset: "suspicious",
  onlyFlagged: false,
  trend: { date: "", platform: "", language: "" },
  effect: { subject: "facility", media: "brunch", person: "", announce: true, discount: true, values: {} },
};
let data;
let project; // 「案件」画面（project.js）

const personById = (id) => data.influencers.find((p) => p.id === id);
const bullets = (items) => `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
// 実在の人でも、出典のある人数が 1 つも無ければ「実データ」と付けない
const sourceBadge = (p) => (p.kind !== "real" ? BADGE.syn : p.platforms.some((pl) => pl.followers) ? BADGE.real : "");
const followerLines = (p) =>
  p.platforms
    .map((pl) => `<div>${esc(pl.name)} <strong>${esc(pl.display ?? `${fmt(pl.followers)}人`)}</strong></div>`)
    .join("") + sourceBadge(p);

// ---- 検索・比較 ---------------------------------------------------------

// 大分類はどれかに当てはまればよい。小分類を選んだ大分類は、その小分類まで一致が必要
function matchesGenre(p, f) {
  if (!f.majors.length) return true;
  return f.majors.some((m) => {
    const subs = f.categories.filter((c) => data.meta.genres[m].includes(c));
    return subs.length ? subs.some((c) => p.categories.includes(c)) : p.majors.includes(m);
  });
}

function matches(p, f) {
  const words = f.keyword.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = [p.name, p.description, ...p.categories, ...p.regions].join(" ").toLowerCase();
  return (
    words.every((w) => haystack.includes(w)) &&
    (!f.platform || p.platforms.some((pl) => pl.name === f.platform)) &&
    (!f.language || (f.language === "foreign" ? p.language !== "ja" : p.language === f.language)) &&
    matchesGenre(p, f) &&
    (!f.excludeHigh || diagnoseFollowers(p.signals).level !== "high")
  );
}

function renderSearch() {
  const all = data.influencers;
  const f = state.filters;
  const single = (attr, value, label, pressed) =>
    `<button type="button" class="chip" ${attr}="${value}" aria-pressed="${pressed}">${esc(label)}</button>`;
  const chip = (group, value, label = value) =>
    `<button type="button" class="chip" data-chip="${group}" data-value="${esc(value)}" aria-pressed="${f[group].includes(value)}">${esc(label)}</button>`;

  $("#tab-search").innerHTML = `
    <div class="presets">
      ${Object.entries(PRESETS).map(([key, p]) => `
        <button type="button" class="preset" data-preset="${key}" aria-pressed="${state.preset === key}">
          <strong>${p.title}</strong><span>${p.question}</span>
        </button>`).join("")}
    </div>
    <div class="card filters">
      <fieldset class="first"><legend>発信する言語圏</legend>${Object.entries(LANG_TABS).map(([v, label]) => single("data-lang", v, label, f.language === v)).join("")}</fieldset>
      <fieldset><legend>分野（大分類）</legend>${Object.keys(data.meta.genres).map((m) => chip("majors", m)).join("")}</fieldset>
      ${f.majors.map((m) => `<fieldset class="sub-genres"><legend>${esc(m)}の細かい分野（選ばなければ全部）</legend>${data.meta.genres[m].map((c) => chip("categories", c)).join("")}</fieldset>`).join("")}
      <fieldset><legend>ターゲット層（まとめて指定）</legend>${Object.entries(SEGMENTS).map(([key, s]) => single("data-segment", key, s.title, state.segment === key)).join("")}</fieldset>
      <fieldset><legend>年齢（適合度に反映）</legend>${data.meta.ageBands.map((a) => chip("ages", a, ageLabel(a))).join("")}</fieldset>
      <fieldset><legend>暮らし方（適合度に反映）</legend>${Object.entries(data.meta.lifeStages).map(([k, label]) => chip("life", k, label)).join("")}</fieldset>
      <div class="row">
        <label>キーワード<input type="search" id="f-keyword" value="${esc(f.keyword)}" placeholder="名前・分野・地域"></label>
        <label>媒体<select id="f-platform">${options(unique(all.flatMap((p) => p.platforms.map((x) => x.name))), f.platform, "すべて")}</select></label>
        <label>狙う性別<select id="f-gender">${options(Object.keys(data.meta.genders), f.gender, "指定なし", (v) => data.meta.genders[v])}</select></label>
        <label>呼びたい地域<select id="f-region">${options(unique(all.flatMap((p) => p.regions).concat("東海")).filter((r) => r !== "全国"), f.region, "指定なし")}</select></label>
      </div>
      <div class="row between">
        <label class="check"><input type="checkbox" id="f-exclude"${f.excludeHigh ? " checked" : ""}> 要確認の兆候が多い人を除く（独自推定）</label>
        <button type="button" class="ghost" data-action="reset">条件をクリア</button>
      </div>
    </div>
    <div id="results"></div>
    <div id="compare"></div>`;
  renderResults();
  renderCompare();
}

const hasCriteria = (f) => Boolean(f.majors.length || f.ages.length || f.gender || f.life.length || f.region);

function renderResults() {
  const rows = data.influencers
    .filter((p) => matches(p, state.filters))
    .map((p) => ({ p, fit: fitScore(p, state.filters) }))
    .sort((a, b) => b.fit.score - a.fit.score);

  $("#results").innerHTML = `
    <h2>候補 <span class="count">${rows.length}件</span></h2>
    ${hasCriteria(state.filters) ? "" :
      '<p class="notice">分野・視聴者層・地域が未指定なので、適合度は反応率と実在性だけの点です。上の用途の例か、条件を選んでください。</p>'}
    <p class="hint">「案件に追加」の追加先: ${project.currentName() ? `<a href="#project">${esc(project.currentName())}</a>` : "押すと新しい案件を作ります。"}</p>
    <p class="hint">適合度の高い順。適合度と兆候のスコアは${BADGE.est}（デモ用）です。名前を押すと根拠が出ます。${data.influencers.some((p) => p.kind === "real") ? `実在の公人の反応率などは全員同じ${BADGE.assumed}なので、順位は実際の評価ではありません。` : ""}</p>
    ${rows.length === 0 ? '<p class="notice">条件に当てはまる人がいません。分野や媒体の条件を減らしてください。</p>' : `
    <div class="table-wrap"><table>
      <thead><tr><th>名前</th><th>フォロワー</th><th class="num">適合度</th><th>不自然な兆候</th><th>比較・案件</th></tr></thead>
      <tbody>${rows.map(({ p, fit }) => `
        <tr>
          <td>
            <button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button> ${kindTag(p)}
            <div class="muted">${p.categories.map(esc).join("・")}／${p.regions.map(esc).join("・")}</div>
          </td>
          <td>${followerLines(p)}</td>
          <td class="num">
            <strong class="big">${fit.score}</strong>
            <div class="muted nowrap" tabindex="0" data-tip="${esc(Object.entries(fit.parts).map(([k, v]) => `${FIT_LABEL[k]} ${Math.round(v * 100)}（重み${FIT_WEIGHTS[k]}）`).join("\n"))}">内訳</div>
            <div class="muted nowrap">信頼度: ${dataTrust(p).label}</div>
          </td>
          <td>${scoreBadge(fit.diagnosis)} <span class="muted">${fit.diagnosis.score}/100</span>${meter(fit.diagnosis.score, fit.diagnosis.level)}</td>
          <td class="actions"><button type="button" class="ghost" data-list="${p.id}" aria-pressed="${state.list.includes(p.id)}"
            ${!state.list.includes(p.id) && state.list.length >= MAX_COMPARE ? "disabled" : ""}>${state.list.includes(p.id) ? "比較中" : "比較に追加"}</button>
            <button type="button" class="ghost" data-add="${p.id}"${project.has(p.id) ? " disabled" : ""}>${project.has(p.id) ? "案件の候補" : "案件に追加"}</button></td>
        </tr>`).join("")}
      </tbody>
    </table></div>`}`;
}

function renderCompare() {
  const people = state.list.map(personById);
  if (!people.length) {
    $("#compare").innerHTML = `<h2>比較リスト</h2><p class="hint">表の「比較に追加」で、最大${MAX_COMPARE}人まで並べて比べられます。</p>`;
    return;
  }
  const fits = people.map((p) => fitScore(p, state.filters));
  const mark = (p) => (p.kind === "real" ? BADGE.assumed : BADGE.syn);
  const row = (label, cells) => `<tr><th scope="row">${label}</th>${cells.map((c) => `<td>${c}</td>`).join("")}</tr>`;
  const top = (estimate) => Object.entries(estimate).sort((a, b) => b[1] - a[1])[0];
  const axes = people.map((p) => axesFor(p, state.filters));
  const reasons = people.map((p) => reasonsFor(p, state.filters, data.meta));
  const list = (items) => `<ul class="compact">${items.map((r) => `<li>${esc(r.text)}</li>`).join("") || "<li>なし</li>"}</ul>`;

  $("#compare").innerHTML = `
    <h2>比較リスト <span class="count">${people.length}人</span></h2>
    <button type="button" class="ghost" data-action="add-compared">この比較リストを案件の候補に入れる</button>
    <div class="table-wrap"><table class="compare">
      <thead><tr><th></th>${people.map((p) => `<th><button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button>
        <button type="button" class="ghost small" data-list="${p.id}">外す</button></th>`).join("")}</tr></thead>
      <tbody>
        ${row("フォロワー", people.map(followerLines))}
        ${row(`適合度 ${BADGE.est}`, fits.map((f) => `<strong class="big">${f.score}</strong>`))}
        ${axes[0].slice(1).map((a, i) => row(`評価: ${a.label}`, axes.map((x) => (x[i + 1].value === null ? '<span class="muted">指定なし</span>' : `${x[i + 1].value} ${BADGE[x[i + 1].tag]}`)))).join("")}
        ${row("データ信頼度", people.map((p) => `<strong>${dataTrust(p).label}</strong>`))}
        ${row("推奨理由になりそうな点", reasons.map((r) => list(r.pros)))}
        ${row("懸念点・未確認", reasons.map((r) => list(r.cons)))}
        ${row(`不自然な兆候 ${BADGE.est}`, fits.map((f) => `${scoreBadge(f.diagnosis)} <span class="muted">${f.diagnosis.score}/100</span>`))}
        ${row("反応率", people.map((p) => `${p.signals.engagementRate}% ${mark(p)}`))}
        ${row(`最も多い年齢層 ${BADGE.est}`, people.map((p) => `${ageLabel(top(p.ageEstimate)[0])}（${top(p.ageEstimate)[1]}%）`))}
        ${row(`男女の割合 ${BADGE.est}`, people.map((p) => `女性${p.genderEstimate.female}%／男性${p.genderEstimate.male}%`))}
        ${row(`最も多い暮らし方 ${BADGE.est}`, people.map((p) => { const [k, v] = top(p.lifeEstimate); return `${data.meta.lifeStages[k]}（${v}%）`; }))}
        ${row("言語圏", people.map((p) => `${LANG[p.language]}圏`))}
        ${row("分野", people.map((p) => p.categories.map(esc).join("・")))}
        ${row("地域", people.map((p) => p.regions.map(esc).join("・")))}
      </tbody>
    </table></div>`;
}

// ---- 詳細 ---------------------------------------------------------------

// rows: [見出し, 割合%][]
const shareBars = (rows) => `<div class="bars">${rows.map(([label, v]) => `
  <div class="bar-row" tabindex="0" data-tip="${label}: ${v}%（独自推定）">
    <span>${label}</span><span class="track"><span class="bar" style="width:${v}%"></span></span><span class="num">${v}%</span>
  </div>`).join("")}</div>`;

function historyChart(history) {
  const W = 520, H = 160, L = 56, R = 12, T = 10, B = 22;
  const max = Math.max(...history) * 1.05;
  const x = (i) => L + (i * (W - L - R)) / (history.length - 1);
  const y = (v) => T + (H - T - B) * (1 - v / max);
  const label = (i) => (i === history.length - 1 ? "今月" : `${history.length - 1 - i}か月前`);
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="12か月のフォロワー数の推移（合成データ）">
    ${[0, 0.5, 1].map((r) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${y(max * r)}" y2="${y(max * r)}"/>
      <text x="${L - 6}" y="${y(max * r) + 4}" text-anchor="end">${fmt(Math.round(max * r))}</text>`).join("")}
    <polyline class="line" points="${history.map((v, i) => `${x(i)},${y(v)}`).join(" ")}"/>
    ${history.map((v, i) => `<circle class="dot" cx="${x(i)}" cy="${y(v)}" r="4"/>
      <circle class="hit" cx="${x(i)}" cy="${y(v)}" r="14" tabindex="0" data-tip="${label(i)}: ${fmt(v)}人"/>`).join("")}
    <text x="${L}" y="${H - 4}">11か月前</text><text x="${W - R}" y="${H - 4}" text-anchor="end">今月</text>
  </svg>`;
}

function openDetail(id) {
  const p = personById(id);
  const d = diagnoseFollowers(p.signals);
  const isReal = p.kind === "real";
  const fromProject = currentTab() === "project";
  const criteria = fromProject ? project.currentTarget() : state.filters;
  const { judgeable, signs } = followerSigns(p, d);
  const dialog = $("#detail");
  dialog.innerHTML = `
    <div class="dialog-head">
      <h2 id="detail-title">${esc(p.name)} ${kindTag(p)}</h2>
      <button type="button" class="ghost" data-action="close">閉じる</button>
    </div>
    <p>${esc(p.description)}</p>
    <button type="button" class="ghost" data-add="${p.id}"${project.has(p.id) ? " disabled" : ""}>${project.has(p.id) ? "案件の候補です" : "案件に追加"}</button>

    <h3>起用の評価 ${BADGE.est}</h3>
    <p class="muted">条件: ${fromProject ? "開いている案件のターゲット" : "検索画面の条件"}。指定していない軸は「指定なし」です。</p>
    ${axesList(axesFor(p, criteria))}
    ${trustLine(dataTrust(p))}
    ${reasonColumns(reasonsFor(p, criteria, data.meta))}

    <h3>公開情報 ${sourceBadge(p)}</h3>
    <ul>${p.platforms.map((pl) => `<li>${esc(pl.name)}: ${esc(pl.display ?? `${fmt(pl.followers)}人`)}</li>`).join("")}
      ${p.postsPerWeek ? `<li>投稿: 週${p.postsPerWeek}回／平均再生数: ${fmt(p.avgViews)}回</li>` : ""}</ul>
    ${isReal && !p.sources.length ? '<p class="muted">フォロワー数は、出典を確認できていないので載せていません。</p>' : ""}
    ${isReal && p.sources.length ? `<p class="muted">出典:</p><ul class="muted">${p.sources.map((s) =>
      `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>（${esc(s.asOf)}${s.note ? `、${esc(s.note)}` : ""}）</li>`).join("")}</ul>` : ""}

    <h3>視聴者の年齢層 ${BADGE.est}</h3>
    <p class="muted">本アプリ独自のモデルによる推定値（デモ用）です。公開 API では取得できません。</p>
    ${shareBars(data.meta.ageBands.map((a) => [ageLabel(a), p.ageEstimate[a]]))}
    <h3>男女の割合 ${BADGE.est}</h3>
    ${shareBars(Object.entries(data.meta.genders).map(([k, label]) => [label, p.genderEstimate[k]]))}
    <h3>暮らし方 ${BADGE.est}</h3>
    ${shareBars(Object.entries(data.meta.lifeStages).map(([k, label]) => [label, p.lifeEstimate[k]]))}

    <h3>フォロワー品質の確認 ${BADGE.est}</h3>
    <p>独自スコア: <strong class="big">${d.score}</strong>/100　${scoreBadge(d)}と推定されます（デモ用。最終判断には追加の確認が必要です）。</p>
    ${isReal ? `<p class="notice">この診断の入力値（反応率・伸び方など）は実測ではなく、実在の人に同じ値を置いた${BADGE.assumed}です。このアカウントの実際の評価ではありません。</p>`
      : `<p class="muted">入力値はすべて${BADGE.syn}です。</p>`}
    <h4>検出された兆候と根拠</h4>
    ${!judgeable ? "<p>入力値が仮定なので、このアカウントの兆候は判断できません。</p>"
      : signs.length ? bullets(signs.map((f) => `${f.label}: ${f.value}`))
      : `<p>大きな兆候はありません。${d.level === "low" ? "" : "小さな加点が重なっています。"}</p>`}
    <div class="table-wrap"><table>
      <thead><tr><th>見るところ</th><th>入力値</th><th class="num">加点</th></tr></thead>
      <tbody>${d.factors.map((f) => `<tr><td>${f.label}</td><td>${esc(f.value)}</td><td class="num">${Math.round(f.points)} / ${f.weight}</td></tr>`).join("")}</tbody>
    </table></div>
    <h4>判断できない点</h4>
    ${bullets(FOLLOWER_UNKNOWNS)}
    <h4>人による確認が必要です</h4>
    ${bullets(FOLLOWER_CHECKS)}
    ${isReal ? "" : `<h3>フォロワー数の推移 ${BADGE.syn}</h3>${historyChart(p.signals.followerHistory)}`}`;
  dialog.showModal();
  dialog.scrollTop = 0;
}

// ---- 視聴者層マップ -----------------------------------------------------

function renderAge() {
  const view = MAP_VIEWS[state.mapView];
  const columns = {
    age: data.meta.ageBands.map((a) => [a, ageLabel(a)]),
    gender: Object.entries(data.meta.genders),
    life: Object.entries(data.meta.lifeStages),
  }[state.mapView];
  const step = (v) => view.steps.filter((t) => v >= t).length;
  const people = [...data.influencers].sort((a, b) => b[view.field][state.mapSort] - a[view.field][state.mapSort]);

  $("#tab-age").innerHTML = `
    <h2>視聴者層マップ ${BADGE.est}</h2>
    <p class="hint">本アプリ独自のモデルによる推定値（デモ用）です。数字は視聴者全体に占める割合（%）。見出しを押すと、その層の割合が高い順に並びます。</p>
    <div>${Object.entries(MAP_VIEWS).map(([key, v]) => `<button type="button" class="chip" data-view="${key}" aria-pressed="${state.mapView === key}">${v.title}</button>`).join("")}</div>
    <div class="heat-legend" aria-hidden="true">少ない ${[0, 1, 2, 3, 4, 5, 6].map((i) => `<span class="swatch heat-${i}"></span>`).join("")} 多い</div>
    <div class="table-wrap"><table class="heat">
      <thead><tr><th>名前</th>${columns.map(([key, label]) => `<th class="num" aria-sort="${state.mapSort === key ? "descending" : "none"}">
        <button type="button" class="link" data-sort="${key}">${label}${state.mapSort === key ? " ▼" : ""}</button></th>`).join("")}</tr></thead>
      <tbody>${people.map((p) => `<tr>
        <th scope="row"><button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button> ${kindTag(p)}</th>
        ${columns.map(([key, label]) => `<td class="cell heat-${step(p[view.field][key])}" data-tip="${esc(p.name)}\n${label}: ${p[view.field][key]}%（独自推定）">${p[view.field][key]}</td>`).join("")}
      </tr>`).join("")}</tbody>
    </table></div>`;
}

// ---- 不自然な兆候チェック -----------------------------------------------

function renderBot() {
  const followers = data.influencers
    .map((p) => ({ p, d: diagnoseFollowers(p.signals) }))
    .sort((a, b) => b.d.score - a.d.score);
  const { reportedCases, datasets } = data.cases;
  const set = datasets.find((s) => s.id === state.dataset);
  const r = diagnoseComments(set.comments);
  const shown = state.onlyFlagged ? r.results.filter((c) => c.flagged) : r.results;

  $("#tab-bot").innerHTML = `
    <p class="notice">ここで分かるのは「確認が要る兆候」だけです。bot やサクラだと判定するものではありません。独自推定（デモ用）なので、最終判断には人による追加の確認が必要です。</p>
    <h2>a) フォロワー品質の確認 ${BADGE.est}</h2>
    <p class="hint">反応の少なさ(35)・フォロワーの急増(30)・定型コメント(20)・コメントの少なさ(15)を足した独自スコアです。名前を押すと内訳が出ます。兆候が多い例はすべて架空アカウントです。</p>
    <div class="table-wrap"><table>
      <thead><tr><th>名前</th><th class="num">独自スコア</th><th>兆候の推定</th><th>検出された兆候と根拠</th></tr></thead>
      <tbody>${followers.map(({ p, d }) => {
        const { judgeable, signs } = followerSigns(p, d);
        return `<tr>
        <td><button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button> ${kindTag(p)} ${p.kind === "real" ? `入力は${BADGE.assumed}` : ""}</td>
        <td class="num">${d.score}</td>
        <td>${scoreBadge(d)}${meter(d.score, d.level)}</td>
        <td class="muted">${!judgeable ? "判断できない（入力が仮定）" : signs.map((f) => `${esc(f.label)}: ${esc(f.value)} ${BADGE.syn}`).join("<br>") || "大きな兆候なし"}</td>
      </tr>`;
      }).join("")}</tbody>
    </table></div>
    <div class="why">
      <div><h4>判断できない点</h4>${bullets(FOLLOWER_UNKNOWNS)}</div>
      <div><h4>人による確認が必要です</h4>${bullets(FOLLOWER_CHECKS)}</div>
    </div>

    <h2>b) 広告・コメント欄の確認</h2>
    <h3>実際の事例 ${BADGE.real}</h3>
    <div class="cases">${reportedCases.map((c) => `<article class="card">
      <span class="tag">${esc(c.type)}</span>
      <p><strong>${esc(c.title)}</strong></p>
      <ul>${c.summary.map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
      ${c.takeaway ? `<p class="notice">本アプリの見方: ${esc(c.takeaway)}</p>` : ""}
      <p class="muted">出典: ${c.sources.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>`).join("／")}</p>
    </article>`).join("")}</div>

    <h3>検知ロジックのデモ ${BADGE.syn}</h3>
    <p class="notice">下のコメントは、すべてデモ用の合成データです。1つめの事例で報じられた特徴をまねたもので、実際のコメントではありません。</p>
    <div class="row">
      ${datasets.map((s) => `<button type="button" class="chip" data-dataset="${s.id}" aria-pressed="${s.id === set.id}">${esc(s.title)}</button>`).join("")}
      <label class="check"><input type="checkbox" id="only-flagged"${state.onlyFlagged ? " checked" : ""}> 要確認のコメントだけ表示</label>
    </div>
    <p class="muted">${esc(set.video)}</p>
    <div class="tiles">
      <div class="tile"><span>要確認のコメント ${BADGE.est}</span><strong>${Math.round(r.ratio * 100)}%</strong><span>${r.flagged} / ${r.total}件</span></div>
      <div class="tile"><span>このコメント欄の兆候</span><strong class="mid-size">${scoreBadge(r)}</strong><span>要確認が30%以上で「多い」、10%以上で「あり」</span></div>
    </div>
    <div class="why">
      <div><h4>判断できない点</h4>${bullets(COMMENT_UNKNOWNS)}</div>
      <div><h4>人による確認が必要です</h4>${bullets(["下の表の該当コメントを担当者が読む", "投稿の時期に、告知やキャンペーンがあったかを確かめる", "不審な点が残る場合は、運営会社や専門の調査に相談する"])}</div>
    </div>
    <div class="table-wrap"><table>
      <thead><tr><th>見るところ</th><th>条件</th><th class="num">点</th><th class="num">該当</th></tr></thead>
      <tbody>${COMMENT_SIGNALS.map((s) => `<tr><td>${s.label}</td><td>${s.rule}</td><td class="num">${s.weight}</td><td class="num">${r.signalCounts[s.key]}件</td></tr>`).join("")}</tbody>
    </table></div>
    <p class="hint">1件の合計が${COMMENT_FLAG_SCORE}点以上で「要確認」にします。1つの特徴だけでは要確認にしません。</p>
    <div class="table-wrap"><table>
      <thead><tr><th>アカウント／投稿</th><th>コメント</th><th>当てはまった特徴</th><th class="num">点</th></tr></thead>
      <tbody>${shown.map((c) => `<tr class="${c.flagged ? "flagged" : ""}">
        <td>${esc(c.user)}<div class="muted">投稿 ${esc(c.postedAt.slice(5, 16).replace("T", " "))}／作成 ${esc(c.accountCreatedAt)}</div></td>
        <td>${esc(c.text)}</td>
        <td>${COMMENT_SIGNALS.filter((s) => c.hits[s.key]).map((s) => `<span class="tag">${s.label}</span>`).join(" ") || '<span class="muted">なし</span>'}</td>
        <td class="num">${c.flagged ? '<span aria-label="要確認">！</span> ' : ""}${c.score}</td>
      </tr>`).join("") || '<tr><td colspan="4">要確認のコメントはありません。</td></tr>'}</tbody>
    </table></div>`;
}

// ---- 日次トレンド -------------------------------------------------------

function renderTrend() {
  const t = state.trend;
  const day = data.trending.days.find((d) => d.date === t.date);
  const items = day.items
    .filter((i) => (!t.platform || i.platform === t.platform) && (!t.language || i.language === t.language))
    .sort((a, b) => b.change - a.change);
  const all = data.trending.days.flatMap((d) => d.items);
  const max = Math.max(...all.map((i) => i.change));

  $("#tab-trend").innerHTML = `
    <h2>日次トレンド ${BADGE.syn}</h2>
    <p class="hint">${esc(data.trending.note)}伸び率は直近7日の反応の増加（%）という設定です。</p>
    <div class="row">
      <label>日付<select id="t-date">${data.trending.days.map((d) => `<option${d.date === t.date ? " selected" : ""}>${esc(d.date)}</option>`).join("")}</select></label>
      <label>媒体<select id="t-platform">${options(unique(all.map((i) => i.platform)), t.platform, "すべて")}</select></label>
      <label>言語圏<select id="t-language">${options(unique(all.map((i) => i.language)), t.language, "すべて", (v) => LANG[v])}</select></label>
    </div>
    ${items.length === 0 ? '<p class="notice">この日の、その条件のトレンドはありません。</p>' : `
    <ol class="trend">${items.map((i) => `<li class="card">
      <div><strong>${esc(i.name)}</strong> <span class="tag">${esc(i.platform)}</span> <span class="tag">${LANG[i.language]}</span> <span class="tag">${esc(i.category)}</span>
        <div class="muted">${esc(i.topic)}</div></div>
      <div class="bar-row" tabindex="0" data-tip="${esc(i.name)}\n伸び率 +${i.change}%（合成）">
        <span class="track"><span class="bar" style="width:${(i.change / max) * 100}%"></span></span><span class="num">+${i.change}%</span>
      </div>
    </li>`).join("")}</ol>`}`;
}

// ---- 施策効果の試算 -----------------------------------------------------

const yen = (n) => (n >= 1e8 ? `${(n / 1e8).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}億円` : `${fmt(Math.round(n / 1e3) * 1e3)}円`);
const headcount = (n) => `${fmt(n >= 10_000 ? Math.round(n / 1000) * 1000 : Math.round(n))}人`;
const times = (n) => (n === null ? "—" : `${n.toLocaleString("ja-JP", { maximumFractionDigits: 1 })}倍`);
// 紹介する人のフォロワー数は、重なりを避けて一番多い媒体の数を使う
const followersOf = (p) => (p ? Math.max(0, ...p.platforms.map((pl) => pl.followers ?? 0)) || null : null);
const currentSubject = () => data.media.subjects.find((s) => s.id === state.effect.subject);

function initEffectValues() {
  const { defaults, perRatingPoint, media } = data.media;
  state.effect.values = {
    cost: defaults.cost, snsReach: defaults.snsReach, announceReach: defaults.announceReach,
    adTv: defaults.adYen.tv, adWeb: defaults.adYen.web, adSns: defaults.adYen.sns,
    perPoint: perRatingPoint.people,
    ...Object.fromEntries(media.filter((m) => m.type === "tv").map((m) => [`rating-${m.id}`, m.rating])),
    views: media.find((m) => m.type === "web").views,
  };
  applySubjectDefaults();
}
function applySubjectDefaults() {
  const { price, interest, action, spill } = currentSubject();
  Object.assign(state.effect.values, { price, interest, action, spill });
}

function reachInputFor(media) {
  const e = state.effect;
  const v = e.values;
  const person = personById(e.person);
  return {
    type: media.type, rating: v[`rating-${media.id}`], perPoint: v.perPoint, views: v.views,
    followers: followersOf(person), botScore: person ? diagnoseFollowers(person.signals).score : 0,
    discountBots: e.discount, announce: e.announce, snsReach: v.snsReach, announceReach: v.announceReach,
  };
}
function effectInputFor(media) {
  const v = state.effect.values;
  return {
    interest: v.interest, action: v.action, price: v.price, spill: v.spill, cost: v.cost,
    adYen: v[{ tv: "adTv", web: "adWeb", sns: "adSns" }[media.type]],
  };
}

function effectFor(media) {
  const reach = estimateReach(reachInputFor(media));
  if (reach === null) return null;
  const input = { reach, ...effectInputFor(media) };
  return Object.fromEntries(data.media.scenarios.map((s) => [s.id, estimateEffect(input, s.factor)]));
}

// 標準の売上に効いている入力と、その値の出どころ
function driversSection(media) {
  const subject = currentSubject();
  const v = state.effect.values;
  const { defaults, perRatingPoint } = data.media;
  const reachInput = reachInputFor(media);
  const announcing = state.effect.announce && reachInput.followers;
  // [入力欄のキー, 計算の引数名, 渡し先, 表示名, 初期値, 出典]
  const inputs = [
    ["interest", "interest", "effect", "興味を持つ割合", subject.interest],
    ["action", "action", "effect", `${subject.people}の割合`, subject.action],
    ["price", "price", "effect", subject.priceLabel, subject.price],
    ...(media.type === "tv" ? [
      [`rating-${media.id}`, "rating", "reach", "個人視聴率", media.rating, media.source],
      ["perPoint", "perPoint", "reach", "視聴率1%あたりの人数", perRatingPoint.people, perRatingPoint.source],
    ] : []),
    ...(media.type === "web" ? [["views", "views", "reach", "記事が読まれる数", media.views]] : []),
    ...(media.type === "sns" ? [["snsReach", "snsReach", "reach", "投稿がフォロワーに届く割合", defaults.snsReach]]
      : announcing ? [["announceReach", "announceReach", "reach", "告知がフォロワーに届く割合", defaults.announceReach]] : []),
  ];
  const drivers = salesDrivers(reachInput, effectInputFor(media), inputs.map(([key, name, where]) => [key, name, where]));
  if (!drivers.length) return '<p class="notice">どれかの値が0なので、影響の大きさは出せません。</p>';

  const rows = drivers.map(({ key, change }) => {
    const [, , , label, initial, source] = inputs.find((i) => i[0] === key);
    const origin = v[key] !== initial ? "画面で入力した値" : source ? `${BADGE.real} 出典あり（${esc(source.asOf)}）` : `${BADGE.assumed}`;
    return { label, change, origin, assumed: v[key] === initial && !source };
  });
  const biggest = rows.filter((r) => r.change === rows[0].change);
  const unsourced = biggest.filter((r) => r.assumed);
  return `
    <p><strong>${biggest.length === rows.length ? "表のどの入力も、売上に同じだけ効きます（掛け算の試算のため）" : `売上への影響が最も大きい入力: ${biggest.map((r) => esc(r.label)).join("・")}`}</strong>
      （どれか1つを2割増やすと、売上は+${rows[0].change}%）${unsourced.length ? `<br>このうち${unsourced.map((r) => `「${esc(r.label)}」`).join("")}は、出典のない仮定のままです。` : ""}</p>
    <div class="table-wrap"><table>
      <thead><tr><th>入力値</th><th class="num">2割増やしたときの売上</th><th>値の出どころ</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.label)}</td><td class="num">+${r.change}%</td><td>${r.origin}</td></tr>`).join("")}</tbody>
    </table></div>`;
}

const numberField = (key, label, step = 1) =>
  `<label>${label}<input type="number" id="e-${key}" data-value-key="${key}" min="0" step="${step}" value="${state.effect.values[key]}"></label>`;

function renderEffect() {
  const e = state.effect;
  const subject = currentSubject();
  const media = data.media.media.find((m) => m.id === e.media);
  const { perRatingPoint } = data.media;
  const brunch = data.media.media.find((m) => m.id === "brunch");
  const link = (s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>（${esc(s.asOf)}）`;

  $("#tab-effect").innerHTML = `
    <h2>施策効果の試算（シナリオ比較） ${BADGE.est}</h2>
    <div class="notice">
      <ul class="compact">
        <li><strong>予測値ではなく、仮定にもとづく試算</strong>です。</li>
        <li><strong>売上と利益は違います。</strong>原価・人件費などは引いていません。</li>
        <li>入力値を変えると、結果は大きく変わります。</li>
        <li>実際の実績データは取り込んでいません。</li>
      </ul>
    </div>
    <div class="card">
      <fieldset class="first"><legend>紹介されるもの</legend>${data.media.subjects.map((s) =>
        `<button type="button" class="chip" data-subject="${s.id}" aria-pressed="${s.id === e.subject}">${esc(s.name)}</button>`).join("")}</fieldset>
      <div class="row">
        <label>紹介される場<select id="e-media">${data.media.media.map((m) => `<option value="${m.id}"${m.id === e.media ? " selected" : ""}>${esc(m.name)}</option>`).join("")}</select></label>
        <label>紹介する人<select id="e-person">${options(data.influencers.map((p) => p.id), e.person, "指定しない", (id) => personById(id).name)}</select></label>
        ${numberField("price", subject.priceLabel, 100)}
        ${numberField("cost", "かかる費用の合計（円）", 100000)}
      </div>
      <div class="row">
        <label class="check"><input type="checkbox" id="e-announce"${e.announce ? " checked" : ""}> 紹介する人がSNSで告知する</label>
        <label class="check"><input type="checkbox" id="e-discount"${e.discount ? " checked" : ""}> 兆候スコアの分だけフォロワーを割り引く（スコア30なら30%減）</label>
      </div>
      <details>
        <summary>前提の値を変える</summary>
        <div class="row">
          ${numberField("interest", "届いた人のうち興味を持つ割合（%）", 0.5)}
          ${numberField("action", `興味を持った人のうち${subject.people}の割合（%）`, 0.5)}
          ${numberField("spill", "周りで使われるお金（売上に対して%）", 5)}
          ${media.type === "tv" ? numberField(`rating-${media.id}`, "この番組の個人視聴率（%）", 0.1) + numberField("perPoint", "視聴率1%あたりの人数", 10000) : ""}
          ${media.type === "web" ? numberField("views", "記事が読まれる数", 10000) : ""}
          ${media.type === "sns" ? numberField("snsReach", "投稿がフォロワーに届く割合（%）", 1) : numberField("announceReach", "告知がフォロワーに届く割合（%）", 1)}
          ${numberField({ tv: "adTv", web: "adWeb", sns: "adSns" }[media.type], "広告で1人に届ける費用（円）", 0.5)}
        </div>
        <button type="button" class="ghost" data-action="effect-reset">前提を初期値に戻す</button>
      </details>
    </div>
    <div id="effect-results"></div>
    <h3>初期値の出どころ</h3>
    <ul class="muted">
      <li>王様のブランチの視聴率 ${brunch.rating}%: ${link(brunch.source)}。1回分の古い値で、今の視聴率ではありません。関東だけの数字です。</li>
      <li>視聴率1%あたり約${fmt(perRatingPoint.people)}人: ${link(perRatingPoint.source)}</li>
      <li>ほかの値（興味を持つ割合、単価、広告の費用、「想定」の番組など）は、すべてデモ用の仮定です。</li>
    </ul>
    <p class="muted">番組で取り上げるかどうかは番組側が決めます。お金を払って紹介してもらう投稿には「PR」などの表示が必要です（景品表示法のステルスマーケティング規制）。</p>`;
  renderEffectResults();
}

function renderEffectResults() {
  const e = state.effect;
  const subject = currentSubject();
  const media = data.media.media.find((m) => m.id === e.media);
  const person = personById(e.person);
  const result = effectFor(media);
  const all = data.media.media.map((m) => ({ m, r: effectFor(m) }));
  const max = Math.max(1, ...all.map(({ r }) => r?.mid.sales ?? 0));
  const missing = person && !followersOf(person);

  const rows = [
    ["紹介が届く人", (r) => headcount(r.reach)],
    ["興味を持つ人", (r) => headcount(r.interested)],
    [subject.people, (r) => headcount(r.people)],
    ["売上", (r) => yen(r.sales)],
    ["周りの消費も含めた効果（波及の目安）", (r) => yen(r.total)],
    ["宣伝の価値（広告で届けた場合の費用）", (r) => yen(r.adValue)],
    ["売上は費用の何倍か", (r) => times(r.perCost)],
  ];
  const tile = (title, key, format) => `<div class="tile"><span>${title}</span><strong>${format(result.mid[key])}</strong>
    <span>${format(result.low[key])} 〜 ${format(result.high[key])}</span></div>`;

  $("#effect-results").innerHTML = `
    ${missing ? `<p class="notice">${esc(person.name)} はフォロワー数が未登録なので、SNSの分は計算に入りません。</p>` : ""}
    ${!person && media.type === "sns" ? '<p class="notice">SNS投稿を計算するには、「紹介する人」を選んでください。</p>' : ""}
    <h3>${esc(media.name)}で紹介された場合</h3>
    ${result ? `
    <div class="tiles">
      ${tile("売上の試算", "sales", yen)}
      ${tile(subject.people, "people", headcount)}
      ${tile("波及の目安", "total", yen)}
      ${tile("宣伝の価値", "adValue", yen)}
      ${tile("売上は費用の", "perCost", times)}
    </div>
    <p class="hint">大きい数字が標準、下が低め〜高め（興味を持つ割合を半分〜2倍にした場合）です。売上は利益ではありません。波及の目安は、産業連関表を使った本格的な経済波及効果ではありません。</p>
    <div class="table-wrap"><table>
      <thead><tr><th></th>${data.media.scenarios.map((s) => `<th class="num">${s.name}</th>`).join("")}</tr></thead>
      <tbody>${rows.map(([label, format]) => `<tr><th scope="row">${label}</th>${data.media.scenarios.map((s) => `<td class="num">${format(result[s.id])}</td>`).join("")}</tr>`).join("")}</tbody>
    </table></div>
    <h3>結果に影響している入力値（標準の場合）</h3>
    ${driversSection(media)}` : '<p class="notice">この条件では計算できません。</p>'}
    <h3>紹介される場の比較（標準）</h3>
    <div class="table-wrap"><table>
      <thead><tr><th>場</th><th class="num">届く人</th><th class="num">${subject.people}</th><th>売上の試算</th><th class="num">費用の何倍</th></tr></thead>
      <tbody>${all.map(({ m, r }) => `<tr class="${m.id === e.media ? "selected" : ""}">
        <td>${esc(m.name)}</td>
        ${r ? `<td class="num">${headcount(r.mid.reach)}</td><td class="num">${headcount(r.mid.people)}</td>
          <td><div class="bar-row sales"><span class="track"><span class="bar" style="width:${(r.mid.sales / max) * 100}%"></span></span><span class="num">${yen(r.mid.sales)}</span></div></td>
          <td class="num">${times(r.mid.perCost)}</td>`
        : '<td colspan="4" class="muted">紹介する人（フォロワー数が登録済み）を選ぶと計算します</td>'}
      </tr>`).join("")}</tbody>
    </table></div>
    <p class="hint">比較は、どの場も同じ費用（${yen(e.values.cost)}）をかけた場合です。実際の費用は場によって大きく違います。</p>`;
}

// ---- 操作 ---------------------------------------------------------------

const RENDER = { project: () => project.render(), search: renderSearch, age: renderAge, bot: renderBot, trend: renderTrend, effect: renderEffect };
const currentTab = () => (RENDER[location.hash.slice(1)] ? location.hash.slice(1) : "project");

// 画面下の短いお知らせ（読み上げ対応）
let toastTimer;
function announce(text) {
  const el = $("#status");
  el.textContent = text;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.textContent = ""), 5000);
}

// 案件のターゲットを検索条件にして、検索画面へ移る
function searchWithTarget({ note, ...target }) {
  state.filters = { ...emptyFilters(), ...target };
  state.preset = "";
  state.segment = "";
  location.hash = "search";
}

// 追加のあと、開いている画面の「案件の候補」表示を直す
function addToProject(ids) {
  project.add(ids);
  document.querySelectorAll("#detail [data-add]").forEach((b) => {
    b.disabled = project.has(b.dataset.add);
    if (b.disabled) b.textContent = "案件の候補です";
  });
  if (currentTab() === "search") {
    renderResults();
    renderCompare();
  } else if (currentTab() === "project") {
    project.render();
  }
}

function showTab() {
  const tab = currentTab();
  project.closeReport();
  for (const key of Object.keys(RENDER)) $(`#tab-${key}`).hidden = key !== tab;
  document.querySelectorAll(".tabs a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.tab === tab));
  hideTip();
  RENDER[tab]();
}

document.addEventListener("click", (e) => {
  const el = e.target.closest("button");
  if (!el) return;
  const { preset, chip, value, detail, list, add, lang, segment, view, sort, subject, dataset, action } = el.dataset;
  if (add) {
    addToProject([add]);
  } else if (action === "add-compared") {
    addToProject(state.list);
  } else if (preset) {
    state.filters = { ...emptyFilters(), ...structuredClone(PRESETS[preset].state) };
    state.preset = preset;
    state.segment = "";
    renderSearch();
    $(`[data-preset="${preset}"]`).focus();
  } else if (chip) {
    const arr = state.filters[chip];
    state.filters[chip] = arr.includes(value) ? arr.filter((v) => v !== value) : [...arr, value];
    // 外した大分類の小分類は残さない
    if (chip === "majors") {
      state.filters.categories = state.filters.categories.filter((c) => state.filters.majors.some((m) => data.meta.genres[m].includes(c)));
    }
    if (chip === "ages" || chip === "life") state.segment = "";
    state.preset = "";
    renderSearch();
    $(`[data-chip="${chip}"][data-value="${CSS.escape(value)}"]`).focus();
  } else if (detail) {
    hideTip();
    openDetail(detail);
  } else if (list) {
    state.list = state.list.includes(list) ? state.list.filter((v) => v !== list) : [...state.list, list].slice(0, MAX_COMPARE);
    renderResults();
    renderCompare();
  } else if (lang !== undefined) {
    state.filters.language = lang;
    state.preset = "";
    state.segment = "";
    renderSearch();
    $(`[data-lang="${lang}"]`).focus();
  } else if (segment) {
    // もう一度押すと解除。言語圏は「訪日客」を出入りするときだけ変える
    const off = state.segment === segment;
    const keepLanguage = state.segment === "inbound" ? "" : state.filters.language;
    Object.assign(state.filters, emptyAudience(), { language: keepLanguage }, off ? {} : structuredClone(SEGMENTS[segment].set));
    state.segment = off ? "" : segment;
    state.preset = "";
    renderSearch();
    $(`[data-segment="${segment}"]`).focus();
  } else if (view) {
    state.mapView = view;
    state.mapSort = MAP_VIEWS[view].sort;
    renderAge();
  } else if (sort) {
    state.mapSort = sort;
    renderAge();
  } else if (subject) {
    state.effect.subject = subject;
    applySubjectDefaults();
    renderEffect();
    $(`[data-subject="${subject}"]`).focus();
  } else if (action === "effect-reset") {
    initEffectValues();
    renderEffect();
  } else if (dataset) {
    state.dataset = dataset;
    renderBot();
  } else if (action === "reset") {
    state.filters = emptyFilters();
    state.preset = "";
    state.segment = "";
    renderSearch();
  } else if (action === "close") {
    $("#detail").close();
  }
});

// キーワードと数値は入力のたびに結果だけを描き直す（入力欄のフォーカスを保つ）
document.addEventListener("input", (e) => {
  const { valueKey } = e.target.dataset;
  if (valueKey) {
    state.effect.values[valueKey] = Math.max(0, Number(e.target.value) || 0);
    renderEffectResults();
    return;
  }
  if (e.target.id !== "f-keyword") return;
  state.filters.keyword = e.target.value;
  renderResults();
  renderCompare();
});

document.addEventListener("change", (e) => {
  const { id, value, checked } = e.target;
  const filterKey = { "f-platform": "platform", "f-gender": "gender", "f-region": "region", "f-exclude": "excludeHigh" }[id];
  if (filterKey) {
    state.filters[filterKey] = id === "f-exclude" ? checked : value;
    if (id === "f-gender") state.segment = "";
    state.preset = "";
    renderSearch();
    $(`#${id}`).focus();
  } else if (id === "only-flagged") {
    state.onlyFlagged = checked;
    renderBot();
  } else if (["e-media", "e-person", "e-announce", "e-discount"].includes(id)) {
    const key = id.slice(2);
    state.effect[key] = key === "announce" || key === "discount" ? checked : value;
    const open = $("#tab-effect details").open;
    renderEffect();
    $("#tab-effect details").open = open;
    $(`#${id}`).focus();
  } else if (id.startsWith("t-")) {
    state.trend[id.slice(2)] = value;
    renderTrend();
    $(`#${id}`).focus();
  }
});

const tip = $("#tooltip");
function showTip(target, x, y) {
  // dialog は最前面の層に出るので、開いている間は中に入れる
  const host = target.closest("dialog") ?? document.body;
  if (tip.parentElement !== host) host.append(tip);
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  tip.style.left = `${Math.min(x + 12, innerWidth - tip.offsetWidth - 8)}px`;
  tip.style.top = `${Math.min(y + 12, innerHeight - tip.offsetHeight - 8)}px`;
}
function hideTip() {
  tip.hidden = true;
}
document.addEventListener("pointermove", (e) => {
  const t = e.target.closest?.("[data-tip]");
  if (t) showTip(t, e.clientX, e.clientY);
  else hideTip();
});
document.addEventListener("focusin", (e) => {
  const t = e.target.closest?.("[data-tip]");
  if (!t) return hideTip();
  const box = t.getBoundingClientRect();
  showTip(t, box.left, box.bottom);
});
$("#detail").addEventListener("close", hideTip);

async function loadJson(path) {
  const res = await fetch(path);
  if (!res.ok) throw new Error(`${path}（${res.status}）`);
  return res.json();
}

async function init() {
  try {
    const [inf, trending, cases, media] = await Promise.all(
      ["data/influencers.json", "data/trending.json", "data/ad-bot-cases.json", "data/media.json"].map(loadJson),
    );
    for (const p of inf.influencers) {
      p.majors = Object.keys(inf.meta.genres).filter((m) => inf.meta.genres[m].some((c) => p.categories.includes(c)));
    }
    data = { ...inf, trending, cases, media };
  } catch (err) {
    const el = $("#load-error");
    el.hidden = false;
    el.textContent = `データを読み込めませんでした: ${err.message}`;
    return;
  }
  state.trend.date = data.trending.days[0].date;
  initEffectValues();
  project = createProjectView({ data, getSearchFilters: () => state.filters, searchWithTarget, announce });
  addEventListener("hashchange", showTab);
  showTab();
}

if (location.protocol !== "file:") init();
