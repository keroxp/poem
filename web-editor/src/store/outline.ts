import { createStore } from "poetic";
import { dropPlan, rankOf } from "../outline-drop.ts";

interface OutlineRow {
  index: number;
  text: string;
  /** 開閉を覚えるための目印(段階・文字・同じ見出しの何番目か)。節を移しても、本文の上のほうを編集しても変わらない。 */
  key: string;
  level: number | null;
  current: string | null;
  /** 子の見出しを持つ行だけ "true"(開いている) か "false"(閉じている)。持たない行は null。 */
  expanded: string | null;
  /** 閉じた見出しの下にあって、いまは見えない行。 */
  hidden: boolean;
  /** 選んでいる見出し("true")。 */
  selected: string | null;
  /** ドラッグで持っている見出し。 */
  dragging: string | null;
  /** 落とす線を出す行で、線が行の上(before)か下(after)か。 */
  drop: string | null;
  /** 落とす線の位置での、落とした見出しの段階。線の字下げに使う。 */
  dropLevel: string | null;
  /** 名前を変更している行。 */
  editing: boolean;
  /** 行をドラッグで動かせるか("true" / "false")。名前の変更中は動かせない。 */
  draggable: string;
}

/** ドラッグ中の状態。gap は落とす位置(その番号の行の前。行数なら末尾)、level は落とした見出しの段階。 */
interface OutlineDrag { sources: number[]; gap: number | null; level: number }
const noDrag: OutlineDrag = { sources: [], gap: null, level: 1 };

interface OutlineState {
  rows: OutlineRow[];
  current: number;
  /** 閉じている見出しの目印(行の key)。 */
  collapsed: string[];
  drag: OutlineDrag;
  /** 見出しの段階を入れ子にできるか(文章モード)。 */
  nestable: boolean;
  /** 名前を変更している見出しの位置。 */
  renaming: number | null;
  /** 選んでいる見出しの位置と、範囲選択の起点。 */
  selection: number[];
  anchor: number | null;
}

/** 行の見た目を決める、一覧の状態。 */
type OutlineView = Pick<OutlineState, "collapsed" | "drag" | "nestable" | "renaming" | "selection">;

/** 各行に、開閉・選択・ドラッグ中の目印を付ける。変わらない行は前の行をそのまま使う。 */
function layout(rows: OutlineRow[], view: OutlineView): OutlineRow[] {
  const { collapsed, drag, nestable, renaming, selection } = view;
  let hiddenBelow = Infinity;
  const basics = rows.map((row, i) => {
    const rank = rankOf(row);
    if (rank <= hiddenBelow) hiddenBelow = Infinity;
    const hidden = hiddenBelow !== Infinity;
    const next = rows[i + 1];
    const parent = next !== undefined && rankOf(next) > rank;
    const closed = parent && collapsed.includes(row.key);
    if (closed && !hidden) hiddenBelow = rank;
    return { hidden, expanded: parent ? (closed ? "false" : "true") : null };
  });

  // 落とす線は、落とし先の行の上に出す。末尾なら、見えている最後の行の下に出す。
  let lineAt = -1, lineSide = "before";
  const plan = drag.sources.length && drag.gap !== null
    ? dropPlan(rows.map((row, i) => ({ ...row, hidden: basics[i]!.hidden })), nestable, drag.sources, drag.gap, drag.level) : null;
  if (plan) {
    let at = plan.gap;
    while (at < rows.length && basics[at]!.hidden) at++;
    if (at < rows.length) lineAt = at;
    else {
      lineAt = rows.length - 1;
      while (lineAt > 0 && basics[lineAt]!.hidden) lineAt--;
      lineSide = "after";
    }
  }
  return rows.map((row, i) => {
    const { hidden, expanded } = basics[i]!;
    const selected = selection.includes(row.index) ? "true" : null;
    const dragging = drag.sources.includes(row.index) ? "true" : null;
    const drop = i === lineAt ? lineSide : null;
    const dropLevel = i === lineAt && plan ? String(plan.level) : null;
    const editing = renaming === row.index;
    return row.expanded === expanded && row.hidden === hidden && row.selected === selected && row.dragging === dragging
      && row.drop === drop && row.dropLevel === dropLevel && row.editing === editing
      ? row : { ...row, expanded, hidden, selected, dragging, drop, dropLevel, editing, draggable: String(!editing) };
  });
}

/** 状態の一部を変え、行の見た目を付け直す。 */
const restyle = (state: OutlineState, patch: Partial<OutlineState>): OutlineState => {
  const next = { ...state, ...patch };
  return { ...next, rows: layout(next.rows, next) };
};

export type { OutlineDrag };
export const outlineStore = createStore({
  initial: { rows: [], current: -1, collapsed: [], drag: noDrag, nestable: false, renaming: null, selection: [], anchor: null } as OutlineState,
  actions: {
    sync(state, headings: readonly { text: string; level: number }[], current: number, nestable = false) {
      let changed = headings.length !== state.rows.length || nestable !== state.nestable;
      const seen = new Map<string, number>();
      const base = headings.map(({ text, level }, index) => {
        const previous = state.rows[index];
        const depth = level > 1 ? level : null;
        const selected = index === current ? "true" : null;
        const label = `${level}:${text}`;
        const nth = seen.get(label) ?? 0;
        seen.set(label, nth + 1);
        const key = `${label}#${nth}`;
        if (previous?.text === text && previous.level === depth && previous.current === selected && previous.key === key) return previous;
        changed = true;
        return {
          index, text, key, level: depth, current: selected, expanded: null, hidden: false, selected: null, dragging: null, drop: null,
          dropLevel: null, editing: false, draggable: "true",
        };
      });
      if (!changed) return state;
      const keys = new Set(base.map(row => row.key));
      const collapsed = state.collapsed.filter(key => keys.has(key));
      return restyle({ ...state, rows: base }, { current, collapsed, drag: noDrag, nestable, renaming: null, selection: [], anchor: null });
    },
    select(state, current: number) {
      if (current === state.current) return state;
      const rows = state.rows.slice();
      if (rows[state.current]) rows[state.current] = { ...rows[state.current], current: null };
      if (rows[current]) rows[current] = { ...rows[current], current: "true" };
      return { ...state, rows, current };
    },
    toggle(state, index: number) {
      const key = state.rows[index]?.key;
      if (key === undefined) return state;
      const collapsed = state.collapsed.includes(key) ? state.collapsed.filter(k => k !== key) : [...state.collapsed, key];
      const next = restyle(state, { collapsed });
      // 閉じた節の中に隠れた見出しは、選びから外す(見えないまま一緒に動かさない)。
      const selection = next.selection.filter(i => !next.rows[i]?.hidden);
      return selection.length === next.selection.length ? next : restyle(next, { selection });
    },
    /** 見出し index の名前の変更を始める(null で終える)。 */
    edit(state, renaming: number | null) {
      return renaming === state.renaming ? state : restyle(state, { renaming });
    },
    /**
     * 見出しを選ぶ。set は1つだけ、toggle は足す・外す、range は起点から index までを選ぶ(閉じた節の中の行は含めない)。
     * 選んだ節の中の見出しは節ごと動くので、ここでは数えない。
     */
    choose(state, index: number, mode: "set" | "toggle" | "range") {
      if (!state.rows[index]) return state;
      let selection: number[];
      let anchor = state.anchor;
      // 起点は、最後にクリックして選んだ見出し。まだなければ、いまカーソルのある見出し。
      const start = state.anchor ?? (state.current >= 0 ? state.current : null);
      if (mode === "range" && start !== null && state.rows[start]) {
        const [from, to] = start < index ? [start, index] : [index, start];
        selection = state.rows.filter(row => row.index >= from && row.index <= to && !row.hidden).map(row => row.index);
      } else if (mode === "toggle") {
        selection = state.selection.includes(index) ? state.selection.filter(i => i !== index) : [...state.selection, index].sort((a, b) => a - b);
        anchor = index;
      } else {
        selection = [index];
        anchor = index;
      }
      return restyle(state, { selection, anchor });
    },
    /** 選びを外す。 */
    clearSelection(state) {
      return state.selection.length || state.anchor !== null ? restyle(state, { selection: [], anchor: null }) : state;
    },
    /** ドラッグの状態を更新する。落とせない位置は gap を外し、段階は落とせる範囲に収める。 */
    drag(state, requested: OutlineDrag) {
      let drag = requested;
      if (requested.sources.length && requested.gap !== null) {
        const plan = dropPlan(state.rows, state.nestable, requested.sources, requested.gap, requested.level);
        drag = plan ? { sources: requested.sources, gap: plan.gap, level: plan.level } : { sources: requested.sources, gap: null, level: 1 };
      }
      const same = drag.gap === state.drag.gap && drag.level === state.drag.level
        && drag.sources.length === state.drag.sources.length && drag.sources.every((source, i) => source === state.drag.sources[i]);
      return same ? state : restyle(state, { drag });
    },
  },
});
