// ペインのタブの並びとプレビューの状態遷移。DOM・エディタ・保存には触れない純粋関数だけを置く。
// workspace.ts はこれで新しい並びを求め、表示の切り替えや保存などの副作用を行う。

/** 1つのペインのタブ。preview は tabs のうちプレビュー中のもの(最大1つ)。 */
export interface TabList {
  readonly tabs: readonly string[];
  readonly preview?: string | undefined;
}

/** 並びを変えた結果。evicted は、置き換えられてタブから外れたプレビュー。 */
export interface TabChange {
  tabs: string[];
  preview: string | undefined;
  evicted?: string | undefined;
}

/**
 * 文書を表示したときのタブ。
 * - タブにない文書: プレビュー(mode が "preview")なら既存のプレビューを同じ位置で置き換え、そうでなければ末尾に足す。
 * - タブにある文書: mode が "pin" でプレビュー中なら固定にする。それ以外は変えない。
 */
export function addTab(list: TabList, id: string, mode?: "preview" | "pin"): TabChange {
  const tabs = [...list.tabs];
  if (tabs.includes(id)) {
    return { tabs, preview: mode === "pin" && list.preview === id ? undefined : list.preview };
  }
  const preview = mode === "preview";
  const old = preview ? list.preview : undefined;
  const at = old ? tabs.indexOf(old) : -1;
  if (at >= 0) tabs[at] = id;
  else tabs.push(id);
  return { tabs, preview: preview ? id : list.preview, evicted: at >= 0 ? old : undefined };
}

// target の前(after なら後ろ)の位置。target を省略したら fallback。target が rest にないときは -1。
function insertionPoint(rest: readonly string[], fallback: number, target?: string, after = false) {
  if (target === undefined) return fallback;
  const at = rest.indexOf(target);
  return at < 0 ? -1 : after ? at + 1 : at;
}

/**
 * 同じペインの中でタブ id を target の前(after なら後ろ)へ動かす。target を省略すると末尾。
 * 動かせないとき・並びが変わらないときは null。
 */
export function reorderTab(tabs: readonly string[], id: string, target?: string, after = false): string[] | null {
  if (!tabs.includes(id) || id === target) return null;
  const rest = tabs.filter(tab => tab !== id);
  const at = insertionPoint(rest, rest.length, target, after);
  if (at < 0) return null;
  rest.splice(at, 0, id);
  return rest.every((tab, i) => tab === tabs[i]) ? null : rest;
}

/**
 * 別のペインから来たタブ id を、受け取る側(to)の target の前(after なら後ろ)へ入れる。
 * target を省略したとき: すでに to にあればその位置、プレビューで来て to にプレビューがあればその位置、どちらでもなければ末尾。
 * プレビューで来たタブは to のプレビューを置き換え(置き換えた側は evicted)、固定タブはそのまま入る。
 * 入れられないとき(target が to にない)は null。
 */
export function receiveTab(to: TabList, id: string, asPreview: boolean, target?: string, after = false): TabChange | null {
  if (id === target) return null;
  const old = asPreview && to.preview && to.preview !== id ? to.preview : undefined;
  let rest = to.tabs.filter(tab => tab !== id);
  const had = to.tabs.indexOf(id);
  const at = insertionPoint(rest, had >= 0 ? had : old ? rest.indexOf(old) : rest.length, target, after);
  if (at < 0) return null;
  rest.splice(at, 0, id);
  if (old) rest = rest.filter(tab => tab !== old);
  const preview = asPreview ? id : to.preview === id ? undefined : to.preview;
  return { tabs: rest, preview, evicted: old };
}

/**
 * タブ id を閉じたあとに表示する、隣のタブ。tabs の並びで id があった位置(右隣)、右端なら左隣。
 * visible は実際に表示しているタブ(存在しない文書を除いたもの)。候補がなければ undefined。
 */
export function neighbourTab(tabs: readonly string[], visible: readonly string[], id: string) {
  const at = tabs.indexOf(id);
  const rest = visible.filter(tab => tab !== id);
  return rest[Math.min(Math.max(at, 0), rest.length - 1)];
}

/** タブを閉じたあとの並びとプレビュー。 */
export function removeTab(list: TabList, id: string): TabChange {
  return { tabs: list.tabs.filter(tab => tab !== id), preview: list.preview === id ? undefined : list.preview };
}

/** n 番目(1 始まり)のタブ。0 は右端のタブ。 */
export function tabAt(tabs: readonly string[], n: number) {
  return n === 0 ? tabs.at(-1) : tabs[n - 1];
}
