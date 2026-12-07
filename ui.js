// 複数の画面で使う、表示の小さな部品。

export const $ = (sel, root = document) => root.querySelector(sel);
export const esc = (v) => String(v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const fmt = (n) => (n >= 10_000 ? `${(n / 10_000).toLocaleString("ja-JP", { maximumFractionDigits: 1 })}万` : n.toLocaleString("ja-JP"));

export const BADGE = {
  real: '<span class="badge real">実データ</span>',
  est: '<span class="badge est">独自推定</span>',
  syn: '<span class="badge syn">合成</span>',
  assumed: '<span class="badge syn">仮定</span>',
};
// 「不正である」とは言わず、確認が要る兆候の多さだけを示す
export const LEVEL = {
  low: { icon: "✓", label: "兆候は少ない" },
  mid: { icon: "▲", label: "要確認の兆候あり" },
  high: { icon: "！", label: "要確認の兆候が多い" },
};

export const scoreBadge = (d) =>
  `<span class="level ${d.level}"><span aria-hidden="true">${LEVEL[d.level].icon}</span> ${LEVEL[d.level].label}</span>`;
export const meter = (score, level) =>
  `<span class="meter" aria-hidden="true"><span class="fill ${level}" style="width:${Math.max(score, 2)}%"></span></span>`;
export const options = (values, selected, all, label = (v) => v) =>
  `<option value="">${all}</option>` +
  values.map((v) => `<option value="${esc(v)}"${v === selected ? " selected" : ""}>${esc(label(v))}</option>`).join("");
export const unique = (arr) => [...new Set(arr)];
export const kindTag = (p) => (p.kind === "real" ? '<span class="tag">実在の公人</span>' : '<span class="tag">架空</span>');

// ---- 評価の表示 ---------------------------------------------------------

export const axesList = (axes) => `<dl class="axes">${axes.map((a) => `
  <div><dt>${a.label}</dt><dd>${a.value === null ? '<span class="muted">指定なし</span>' : `<strong>${a.value}</strong> ${BADGE[a.tag]}`}</dd></div>`).join("")}</dl>`;

const reasonItems = (items) =>
  items.length ? items.map((r) => `<li>${esc(r.text)} ${BADGE[r.tag] ?? ""}</li>`).join("") : '<li class="muted">なし</li>';

export const reasonColumns = ({ pros, cons }) => `<div class="why">
  <div><h4>推奨理由になりそうな点</h4><ul>${reasonItems(pros)}</ul></div>
  <div><h4>懸念点・未確認の点</h4><ul>${reasonItems(cons)}</ul></div>
</div>`;

export const trustLine = (trust) => `<p class="trust">データ信頼度: <strong>${trust.label}</strong> <span class="muted">${trust.note}</span></p>`;
