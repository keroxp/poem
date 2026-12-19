import { createStore } from "poetic";
import { dropPlan, rankOf } from "../outline-drop.ts";

interface OutlineRow {
  index: number;
  text: string;
  level: number | null;
  current: string | null;
  /** 子の見出しを持つ行だけ "true"(開いている) か "false"(閉じている)。持たない行は null。 */
  expanded: string | null;
  /** 閉じた見出しの下にあって、いまは見えない行。 */
  hidden: boolean;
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
interface OutlineDrag { source: number | null; gap: number | null; level: number }
const noDrag: OutlineDrag = { source: null, gap: null, level: 1 };

interface OutlineState {
  rows: OutlineRow[];
  current: number;
  /** 閉じている見出しの位置。 */
  collapsed: number[];
  drag: OutlineDrag;
  /** 見出しの段階を入れ子にできるか(文章モード)。 */
  nestable: boolean;
  /** 名前を変更している見出しの位置。 */
  renaming: number | null;
}

/** 各行に、開閉の状態と、閉じた見出しの下で隠れているか、ドラッグ中の目印を付ける。変わらない行は前の行をそのまま使う。 */
function layout(rows: OutlineRow[], collapsed: readonly number[], drag: OutlineDrag, nestable: boolean, renaming: number | null): OutlineRow[] {
  let hiddenBelow = Infinity;
  const basics = rows.map((row, i) => {
    const rank = rankOf(row);
    if (rank <= hiddenBelow) hiddenBelow = Infinity;
    const hidden = hiddenBelow !== Infinity;
    const next = rows[i + 1];
    const parent = next !== undefined && rankOf(next) > rank;
    const closed = parent && collapsed.includes(row.index);
    if (closed && !hidden) hiddenBelow = rank;
    return { hidden, expanded: parent ? (closed ? "false" : "true") : null };
  });

  // 落とす線は、落とし先の行の上に出す。末尾なら、見えている最後の行の下に出す。
  let lineAt = -1, lineSide = "before";
  const plan = drag.source !== null && drag.gap !== null ? dropPlan(rows, nestable, drag.source, drag.gap, drag.level) : null;
  if (plan && drag.source !== null) {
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
    const dragging = drag.source === row.index ? "true" : null;
    const drop = i === lineAt ? lineSide : null;
    const dropLevel = i === lineAt && plan ? String(plan.level) : null;
    const editing = renaming === row.index;
    return row.expanded === expanded && row.hidden === hidden && row.dragging === dragging && row.drop === drop
      && row.dropLevel === dropLevel && row.editing === editing
      ? row : { ...row, expanded, hidden, dragging, drop, dropLevel, editing, draggable: String(!editing) };
  });
}

export type { OutlineDrag };
export const outlineStore = createStore({
  initial: { rows: [], current: -1, collapsed: [], drag: noDrag, nestable: false, renaming: null } as OutlineState,
  actions: {
    sync(state, headings: readonly { text: string; level: number }[], current: number, nestable = false) {
      let changed = headings.length !== state.rows.length || nestable !== state.nestable;
      const base = headings.map(({ text, level }, index) => {
        const previous = state.rows[index];
        const depth = level > 1 ? level : null;
        const selected = index === current ? "true" : null;
        if (previous?.text === text && previous.level === depth && previous.current === selected) return previous;
        changed = true;
        return { index, text, level: depth, current: selected, expanded: null, hidden: false, dragging: null, drop: null, dropLevel: null, editing: false, draggable: "true" };
      });
      if (!changed) return state;
      const collapsed = state.collapsed.filter(index => index < base.length);
      return { rows: layout(base, collapsed, noDrag, nestable, null), current, collapsed, drag: noDrag, nestable, renaming: null };
    },
    select(state, current: number) {
      if (current === state.current) return state;
      const rows = state.rows.slice();
      if (rows[state.current]) rows[state.current] = { ...rows[state.current], current: null };
      if (rows[current]) rows[current] = { ...rows[current], current: "true" };
      return { ...state, rows, current };
    },
    toggle(state, index: number) {
      const collapsed = state.collapsed.includes(index) ? state.collapsed.filter(i => i !== index) : [...state.collapsed, index];
      return { ...state, rows: layout(state.rows, collapsed, state.drag, state.nestable, state.renaming), collapsed };
    },
    /** 見出し index の名前の変更を始める(null で終える)。 */
    edit(state, renaming: number | null) {
      if (renaming === state.renaming) return state;
      return { ...state, rows: layout(state.rows, state.collapsed, state.drag, state.nestable, renaming), renaming };
    },
    /** ドラッグの状態を更新する。落とせない位置は gap を外し、段階は落とせる範囲に収める。 */
    drag(state, requested: OutlineDrag) {
      let drag = requested;
      if (requested.source !== null && requested.gap !== null) {
        const plan = dropPlan(state.rows, state.nestable, requested.source, requested.gap, requested.level);
        drag = plan ? { source: requested.source, gap: plan.gap, level: plan.level } : { source: requested.source, gap: null, level: 1 };
      }
      if (drag.source === state.drag.source && drag.gap === state.drag.gap && drag.level === state.drag.level) return state;
      return { ...state, rows: layout(state.rows, state.collapsed, drag, state.nestable, state.renaming), drag };
    },
  },
});

