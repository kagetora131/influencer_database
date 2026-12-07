// 「案件」画面。案件の情報、候補者の判断、社内共有用の出力。
import { diagnoseFollowers } from "./scoring.js";
import { $, esc, BADGE, LEVEL, options, unique, kindTag, scoreBadge, axesList, reasonColumns, trustLine } from "./ui.js";
import { ageLabel, OBJECTIVES, STATUSES, axesFor, dataTrust, reasonsFor, hasCriteria, targetText, toCsv } from "./evaluate.js";
import { STORAGE_KEY, newProject, newCandidate, emptyTarget, loadDb, saveDb } from "./store.js";

const UNTITLED = "名称未設定の案件";
const yenInput = (v) => (v === null ? "未入力" : `${v.toLocaleString("ja-JP")}円`);

/** getSearchFilters / searchWithTarget は検索画面との受け渡し。announce は画面下のお知らせ */
export function createProjectView({ data, getSearchFilters, searchWithTarget, announce }) {
  const root = $("#tab-project");
  const report = $("#report");
  let { db, warning } = loadDb(window.localStorage);
  let pending = ""; // 2 回押しで実行する削除（"project" か候補者 ID）
  let targetOpen = null; // ターゲット欄の開閉。null は自動

  const current = () => db.projects.find((p) => p.id === db.currentId) ?? db.projects[0] ?? null;
  const person = (id) => data.influencers.find((p) => p.id === id);
  const nameOf = (project) => project.name.trim() || UNTITLED;
  const candidateName = (c) => person(c.id)?.name ?? `このデータに無い候補（${c.id}）`;

  function save() {
    const project = current();
    if (project) project.updatedAt = new Date().toISOString();
    const ok = saveDb(window.localStorage, db);
    const el = $("#p-saved");
    if (el) el.textContent = ok ? `保存しました（${new Date().toLocaleTimeString("ja-JP")}）` : "保存できませんでした。";
  }

  function create(name = "") {
    const project = newProject(name);
    db.projects.push(project);
    db.currentId = project.id;
    pending = "";
    targetOpen = null;
    save();
    return project;
  }

  /** 候補に追加する。案件が無ければ作る */
  function add(ids) {
    const project = current() ?? create(UNTITLED);
    const fresh = ids.filter((id) => !project.candidates.some((c) => c.id === id));
    project.candidates.push(...fresh.map(newCandidate));
    save();
    announce(fresh.length
      ? `${fresh.map((id) => person(id).name).join("、")} を案件「${nameOf(project)}」の候補に追加しました。`
      : `すでに案件「${nameOf(project)}」の候補です。`);
  }
  const has = (id) => Boolean(current()?.candidates.some((c) => c.id === id));

  // ---- 画面 -------------------------------------------------------------

  function nextStep(project) {
    if (!project) return "「新しい案件」を押して、案件名を入れます。";
    if (!project.name.trim() || !project.objective) return "案件名と施策の目的を入れます。";
    if (!hasCriteria(project.target)) return "ターゲットを指定します。指定すると、候補ごとの適合度と根拠が出ます。";
    if (!project.candidates.length) return "「この条件で候補を探す」を押して、検索画面の「案件に追加」で候補を集めます。";
    const open = project.candidates.filter((c) => c.status === "review" || c.status === "check").length;
    if (open) return `まだ判断していない候補が${open}人います。根拠を読んで、推奨か見送りを決めます。`;
    if (project.candidates.some((c) => c.status === "recommend" && !c.reason.trim())) return "推奨にした候補の「選定理由」を書きます。";
    return "下の「社内共有用の出力」で、CSVか印刷用の画面を出します。";
  }

  function targetFields(project) {
    const t = project.target;
    const chip = (group, value, label = value) =>
      `<button type="button" class="chip" data-tchip="${group}" data-value="${esc(value)}" aria-pressed="${t[group].includes(value)}">${esc(label)}</button>`;
    const regions = unique(data.influencers.flatMap((p) => p.regions).concat("東海")).filter((r) => r !== "全国");
    return `
      <details id="p-target"${targetOpen ?? !hasCriteria(t) ? " open" : ""}>
        <summary>ターゲット: <span id="p-target-text">${esc(targetText(t, data.meta))}</span></summary>
        <fieldset><legend>分野（大分類）</legend>${Object.keys(data.meta.genres).map((m) => chip("majors", m)).join("")}</fieldset>
        ${t.majors.map((m) => `<fieldset class="sub-genres"><legend>${esc(m)}の細かい分野（選ばなければ全部）</legend>${data.meta.genres[m].map((c) => chip("categories", c)).join("")}</fieldset>`).join("")}
        <fieldset><legend>年齢</legend>${data.meta.ageBands.map((a) => chip("ages", a, ageLabel(a))).join("")}</fieldset>
        <fieldset><legend>暮らし方</legend>${Object.entries(data.meta.lifeStages).map(([k, label]) => chip("life", k, label)).join("")}</fieldset>
        <div class="row">
          <label>性別<select id="p-gender">${options(Object.keys(data.meta.genders), t.gender, "指定なし", (v) => data.meta.genders[v])}</select></label>
          <label>地域<select id="p-region">${options(regions, t.region, "指定なし")}</select></label>
          <label class="grow">ターゲットの補足<input type="text" id="p-note" data-tfield="note" value="${esc(t.note)}" placeholder="例: 週末に家族で出かける人"></label>
        </div>
        <button type="button" class="ghost" data-paction="from-search">検索画面の条件を取り込む</button>
      </details>`;
  }

  function candidateCard(project, c) {
    const p = person(c.id);
    const removeLabel = pending === c.id ? "本当に外す（メモも消えます）" : "案件から外す";
    const text = (field, label, placeholder) =>
      `<label>${label}<textarea id="c-${field}-${esc(c.id)}" data-cid="${esc(c.id)}" data-cfield="${field}" rows="3" placeholder="${placeholder}">${esc(c[field])}</textarea></label>`;
    return `<article class="card candidate">
      <div class="row between">
        <h4 class="name">${p ? `<button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button> ${kindTag(p)}` : esc(candidateName(c))}</h4>
        <label>ステータス<select id="c-status-${esc(c.id)}" data-cid="${esc(c.id)}" data-cfield="status">${Object.entries(STATUSES)
          .map(([k, label]) => `<option value="${k}"${c.status === k ? " selected" : ""}>${label}</option>`).join("")}</select></label>
      </div>
      ${p ? `${axesList(axesFor(p, project.target))}
        ${trustLine(dataTrust(p))}
        ${reasonColumns(reasonsFor(p, project.target, data.meta))}`
        : '<p class="notice">この版のデータに無い候補です。保存した内容は残しています。</p>'}
      <div class="notes">
        ${text("reason", "選定理由", "社内に説明する起用の理由")}
        ${text("concern", "懸念点", "起用の前に確かめること")}
        ${text("memo", "社内メモ", "連絡の状況、担当者など")}
      </div>
      <button type="button" class="ghost small" data-premove="${esc(c.id)}">${removeLabel}</button>
    </article>`;
  }

  function decisionTable(project) {
    const count = (status) => project.candidates.filter((c) => c.status === status).length;
    return `
      <p class="counts">${["recommend", "check", "review", "drop"].map((s) => `<span class="tag">${STATUSES[s]} ${count(s)}人</span>`).join(" ")}</p>
      <div class="table-wrap"><table>
        <thead><tr><th>候補者</th><th>ステータス（人の判断）</th><th class="num">適合度 ${BADGE.est}</th><th>不自然な兆候 ${BADGE.est}</th><th>データ信頼度</th></tr></thead>
        <tbody>${project.candidates.map((c) => {
          const p = person(c.id);
          if (!p) return `<tr><td>${esc(candidateName(c))}</td><td>${STATUSES[c.status]}</td><td colspan="3" class="muted">計算できません</td></tr>`;
          const fit = axesFor(p, project.target)[0].value;
          return `<tr><td><button type="button" class="link" data-detail="${p.id}">${esc(p.name)}</button></td>
            <td><span class="status ${c.status}">${STATUSES[c.status]}</span></td>
            <td class="num">${fit ?? '<span class="muted">未指定</span>'}</td>
            <td>${p.kind === "real" ? '<span class="muted">判断できない（入力が仮定）</span>' : scoreBadge(diagnoseFollowers(p.signals))}</td>
            <td>${dataTrust(p).label}</td></tr>`;
        }).join("")}</tbody>
      </table></div>`;
  }

  function render() {
    const project = current();
    if (project) db.currentId = project.id;
    root.innerHTML = `
      <h2>案件</h2>
      ${warning ? `<p class="notice error">${esc(warning)}</p>` : ""}
      <p class="notice next" id="p-next">次にすること: ${nextStep(project)}</p>
      <div class="row">
        ${project ? `<label>開いている案件<select id="p-select">${db.projects.map((p) =>
          `<option value="${esc(p.id)}"${p.id === project.id ? " selected" : ""}>${esc(nameOf(p))}</option>`).join("")}</select></label>` : ""}
        <button type="button" class="ghost" data-paction="new">新しい案件</button>
        ${project ? `<button type="button" class="ghost" data-paction="delete">${pending === "project" ? "本当に削除する（候補とメモも消えます）" : "この案件を削除"}</button>` : ""}
        <span class="muted" id="p-saved" role="status">入力はこのブラウザに自動で保存します。</span>
      </div>
      ${project ? `
      <div class="card project-form">
        <div class="row">
          <label class="grow">案件名<input type="text" id="p-name" data-pfield="name" value="${esc(project.name)}" placeholder="例: 新施設オープンのPR"></label>
          <label>施策の目的<select id="p-objective">${options(Object.keys(OBJECTIVES), project.objective, "未選択", (k) => OBJECTIVES[k])}</select></label>
          <label>予算（円）<input type="number" id="p-budget" data-pfield="budget" min="0" step="100000" value="${project.budget ?? ""}"></label>
          <label class="grow">KPI<input type="text" id="p-kpi" data-pfield="kpi" value="${esc(project.kpi)}" placeholder="例: 公開2週間で予約200件"></label>
        </div>
        ${targetFields(project)}
        <label class="block">社内メモ<textarea id="p-memo" data-pfield="memo" rows="2">${esc(project.memo)}</textarea></label>
        <button type="button" class="ghost" data-paction="search">この条件で候補を探す</button>
      </div>

      <h3>候補者の判断 <span class="count">${project.candidates.length}人</span></h3>
      ${project.candidates.length ? `
        <p class="hint">適合度だけで決めず、根拠・兆候・データ信頼度を読んで、ステータスは担当者が決めます。</p>
        ${decisionTable(project)}
        <div class="candidates">${project.candidates.map((c) => candidateCard(project, c)).join("")}</div>`
        : '<p class="notice">候補はまだいません。「検索・比較」や詳細画面の「案件に追加」で入れます。</p>'}

      <h3>社内共有用の出力</h3>
      <div class="row">
        <button type="button" class="ghost" data-paction="csv"${project.candidates.length ? "" : " disabled"}>候補者リストをCSVで保存</button>
        <button type="button" class="ghost" data-paction="report"${project.candidates.length ? "" : " disabled"}>印刷用の画面を開く</button>
      </div>
      <p class="hint">出力には社内メモも入ります。社外に渡す前に中身を確かめてください。</p>` : `
      <div class="card">
        <p>起用の理由を、根拠つきで社内に説明するための画面です。</p>
        <ol><li>案件名・目的・ターゲットを入れる</li><li>検索して候補を集める</li><li>根拠を読んで判断し、CSVや印刷で共有する</li></ol>
      </div>`}`;
  }

  // 文字の入力中は画面を作り直さず、案内の文だけ直す
  const refreshNext = () => {
    const el = $("#p-next");
    if (el) el.textContent = `次にすること: ${nextStep(current())}`;
  };
  const rerender = (focus) => {
    render();
    if (focus) $(focus, root)?.focus();
  };

  // ---- 出力 -------------------------------------------------------------

  const NOTE = "適合度と兆候は本アプリ独自の推定（デモ用）です。合成・仮定の値を含むため、最終判断には追加の確認が必要です。";

  function rowsFor(project) {
    return project.candidates.map((c) => {
      const p = person(c.id);
      const reasons = p ? reasonsFor(p, project.target, data.meta) : { pros: [], cons: [] };
      const d = p ? diagnoseFollowers(p.signals) : null;
      return {
        c, p, reasons,
        name: candidateName(c),
        kind: p ? (p.kind === "real" ? "実在の公人" : "架空") : "不明",
        fit: p ? axesFor(p, project.target)[0].value ?? "未指定" : "不明",
        trust: p ? `${dataTrust(p).label}（${dataTrust(p).note}）` : "不明",
        sign: !p ? "不明" : p.kind === "real" ? "判断できない（入力が仮定）" : `${LEVEL[d.level].label}（独自スコア${d.score}/100）`,
        status: STATUSES[c.status],
      };
    });
  }

  function csvText(project, now = new Date()) {
    const header = ["案件名", "目的", "ターゲット", "予算", "KPI", "案件の社内メモ", "候補者名", "区分", "適合度（独自推定）",
      "データ信頼度", "不自然な兆候（独自推定）", "ステータス", "選定理由", "懸念点", "候補の社内メモ",
      "自動の根拠: 良い点", "自動の根拠: 懸念・未確認", "出力日時", "注意"];
    const common = [nameOf(project), OBJECTIVES[project.objective] ?? "未選択", targetText(project.target, data.meta),
      yenInput(project.budget), project.kpi, project.memo];
    return toCsv([header, ...rowsFor(project).map((r) => [
      ...common, r.name, r.kind, r.fit, r.trust, r.sign, r.status, r.c.reason, r.c.concern, r.c.memo,
      r.reasons.pros.map((x) => x.text).join("／"), r.reasons.cons.map((x) => x.text).join("／"),
      now.toLocaleString("ja-JP"), NOTE,
    ])]);
  }

  function downloadCsv(project) {
    const url = URL.createObjectURL(new Blob([csvText(project)], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${nameOf(project).replace(/[\\/:*?"<>|]/g, "_")}_候補者.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function openReport(project) {
    const rows = rowsFor(project);
    const block = (label, text) => `<tr><th scope="row">${label}</th><td class="pre">${esc(text || "（未記入）")}</td></tr>`;
    report.innerHTML = `
      <div class="toolbar row">
        <button type="button" class="ghost" data-paction="print">印刷する（PDFでの保存もできます）</button>
        <button type="button" class="ghost" data-paction="report-close">案件の画面に戻る</button>
      </div>
      <h2>インフルエンサー起用の検討: ${esc(nameOf(project))}</h2>
      <p class="muted">出力日時: ${new Date().toLocaleString("ja-JP")}</p>
      <p class="notice">${NOTE}</p>
      <table><tbody>
        ${block("目的", OBJECTIVES[project.objective] ?? "未選択")}
        ${block("ターゲット", targetText(project.target, data.meta))}
        ${block("予算", yenInput(project.budget))}
        ${block("KPI", project.kpi)}
        ${block("社内メモ", project.memo)}
      </tbody></table>
      <h3>候補者一覧</h3>
      <table>
        <thead><tr><th>候補者</th><th class="num">適合度 ${BADGE.est}</th><th>データ信頼度</th><th>ステータス</th></tr></thead>
        <tbody>${rows.map((r) => `<tr><td>${esc(r.name)}（${r.kind}）</td><td class="num">${r.fit}</td><td>${r.p ? dataTrust(r.p).label : "不明"}</td><td>${r.status}</td></tr>`).join("")}</tbody>
      </table>
      ${rows.map((r) => `<section class="report-candidate">
        <h3>${esc(r.name)} <span class="tag">${r.status}</span></h3>
        ${r.p ? `${axesList(axesFor(r.p, project.target))}${trustLine(dataTrust(r.p))}` : ""}
        <p>不自然な兆候: ${esc(r.sign)}</p>
        <table><tbody>${block("選定理由", r.c.reason)}${block("懸念点", r.c.concern)}${block("社内メモ", r.c.memo)}</tbody></table>
        ${r.p ? reasonColumns(r.reasons) : ""}
      </section>`).join("")}`;
    report.hidden = false;
    document.body.classList.add("report-open");
    scrollTo(0, 0);
    $("button", report).focus();
  }

  function closeReport() {
    if (report.hidden) return;
    report.hidden = true;
    document.body.classList.remove("report-open");
  }

  // ---- 操作 -------------------------------------------------------------

  function onClick(e) {
    const el = e.target.closest("button");
    if (!el) return;
    const { paction, tchip, value, premove } = el.dataset;
    if (!paction && !tchip && !premove) return;
    const project = current();
    const was = pending;
    pending = "";

    if (paction === "new") {
      create();
      rerender("#p-name");
    } else if (paction === "delete") {
      if (was !== "project") {
        pending = "project";
        rerender('[data-paction="delete"]');
        return;
      }
      db.projects = db.projects.filter((p) => p.id !== project.id);
      db.currentId = db.projects[0]?.id ?? "";
      save();
      announce(`案件「${nameOf(project)}」を削除しました。`);
      rerender('[data-paction="new"]');
    } else if (premove) {
      const c = project.candidates.find((x) => x.id === premove);
      const written = c.reason || c.concern || c.memo || c.status !== "review";
      if (written && was !== premove) {
        pending = premove;
        rerender(`[data-premove="${CSS.escape(premove)}"]`);
        return;
      }
      project.candidates = project.candidates.filter((x) => x.id !== premove);
      save();
      rerender();
    } else if (tchip) {
      const t = project.target;
      t[tchip] = t[tchip].includes(value) ? t[tchip].filter((v) => v !== value) : [...t[tchip], value];
      if (tchip === "majors") t.categories = t.categories.filter((c) => t.majors.some((m) => data.meta.genres[m].includes(c)));
      targetOpen = true;
      save();
      rerender(`[data-tchip="${tchip}"][data-value="${CSS.escape(value)}"]`);
    } else if (paction === "from-search") {
      const f = getSearchFilters();
      const picked = Object.fromEntries(Object.keys(emptyTarget()).filter((k) => k !== "note").map((k) => [k, structuredClone(f[k])]));
      Object.assign(project.target, picked);
      targetOpen = true;
      save();
      announce(hasCriteria(f) ? "検索画面の条件を取り込みました。" : "検索画面で条件が選ばれていないので、ターゲットは空になりました。");
      rerender('[data-paction="from-search"]');
    } else if (paction === "search") {
      searchWithTarget(structuredClone(project.target));
    } else if (paction === "csv") {
      downloadCsv(project);
      announce("CSVを作りました。ブラウザの保存先を確かめてください。");
    } else if (paction === "report") {
      openReport(project);
    } else if (paction === "report-close") {
      closeReport();
      $('[data-paction="report"]', root)?.focus();
    } else if (paction === "print") {
      window.print();
    }
  }
  root.addEventListener("click", onClick);
  report.addEventListener("click", onClick);

  root.addEventListener("input", (e) => {
    const { pfield, tfield, cfield, cid } = e.target.dataset;
    const project = current();
    const { value } = e.target;
    if (pfield) project[pfield] = pfield === "budget" ? (value === "" ? null : Math.max(0, Number(value) || 0)) : value;
    else if (tfield) {
      project.target[tfield] = value;
      $("#p-target-text").textContent = targetText(project.target, data.meta);
    } else if (cfield && cfield !== "status") project.candidates.find((c) => c.id === cid)[cfield] = value;
    else return;
    save();
    refreshNext();
    if (pfield === "name") {
      const option = $("#p-select").selectedOptions[0];
      option.textContent = nameOf(project);
    }
  });

  root.addEventListener("change", (e) => {
    const { id, value, dataset } = e.target;
    const project = current();
    if (id === "p-select") {
      db.currentId = value;
      pending = "";
      targetOpen = null;
      save();
    } else if (id === "p-objective") {
      project.objective = value;
      save();
    } else if (id === "p-gender" || id === "p-region") {
      project.target[id.slice(2)] = value;
      targetOpen = true;
      save();
    } else if (dataset.cfield === "status") {
      project.candidates.find((c) => c.id === dataset.cid).status = value;
      save();
    } else return;
    rerender(`#${CSS.escape(id)}`);
  });

  root.addEventListener("toggle", (e) => {
    if (e.target.id === "p-target") targetOpen = e.target.open;
  }, true);

  // 別のタブで保存した内容を、上書きで消さないように読み直す
  addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    ({ db, warning } = loadDb(window.localStorage));
    if (!root.hidden) render();
  });

  return {
    render, add, has, closeReport, csvText,
    currentName: () => (current() ? nameOf(current()) : ""),
    currentTarget: () => current()?.target ?? emptyTarget(),
  };
}
