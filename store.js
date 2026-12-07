// 案件と候補者リストを、ブラウザの localStorage に保存する。DOM に触れない。

export const STORAGE_KEY = "influencer-analysis-demo:v1";

export const emptyTarget = () => ({ majors: [], categories: [], ages: [], gender: "", life: [], region: "", note: "" });

const newId = () => `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const newProject = (name = "") => ({
  id: newId(), name, objective: "", target: emptyTarget(), budget: null, kpi: "", memo: "",
  candidates: [], updatedAt: new Date().toISOString(),
});

export const newCandidate = (id) => ({ id, status: "review", memo: "", reason: "", concern: "" });

const emptyDb = () => ({ version: 1, currentId: "", projects: [] });

// 保存した形が足りなくても画面が止まらないように、初期値で埋める
const fill = (p) => ({
  ...newProject(),
  ...p,
  target: { ...emptyTarget(), ...p.target },
  candidates: (p.candidates ?? []).map((c) => ({ ...newCandidate(c.id), ...c })),
});

/** 返り値の warning は、保存データを読めなかったときの説明 */
export function loadDb(storage) {
  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return { db: emptyDb(), warning: "このブラウザでは保存を使えません。再読み込みすると内容は消えます。" };
  }
  if (raw === null) return { db: emptyDb(), warning: "" };
  try {
    const db = JSON.parse(raw);
    return { db: { ...emptyDb(), ...db, projects: db.projects.map(fill) }, warning: "" };
  } catch {
    // 壊れた内容は消さずに、別の名前で残してから新しく始める
    const keep = `${STORAGE_KEY}:broken-${Date.now()}`;
    try {
      storage.setItem(keep, raw);
    } catch { /* 残せなくても画面は動かす */ }
    return { db: emptyDb(), warning: `保存データを読めませんでした。元の内容は「${keep}」に残しています。` };
  }
}

export function saveDb(storage, db) {
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify(db));
    return true;
  } catch {
    return false;
  }
}
