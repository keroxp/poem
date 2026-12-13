import { createStore } from "poetic";

export interface LibraryNote {
  id: string;
  label: string;
  current: string | null;
  editing: boolean;
  draggable: string;
}
export interface LibraryGroup {
  name: string;
  addLabel: string;
  collapsed: boolean;
  editing: boolean;
  drop: string | null;
  notes: LibraryNote[];
}

type State = { groups: LibraryGroup[]; notes: LibraryNote[]; drop: string | null };
type Summary = { id: string; group: string; label: string };

// 同じ行やグループには元の参照を返し、選択やタイトルの変更を該当行に絞る。
function mapChanged<T>(items: T[], update: (item: T) => T) {
  const next = items.map(update);
  return next.some((item, index) => item !== items[index]) ? next : items;
}

function mapNotes(state: State, update: (note: LibraryNote) => LibraryNote) {
  const notes = mapChanged(state.notes, update);
  const groups = mapChanged(state.groups, group => {
    const members = mapChanged(group.notes, update);
    return members === group.notes ? group : { ...group, notes: members };
  });
  return notes === state.notes && groups === state.groups ? state : { ...state, notes, groups };
}

export const libraryStore = createStore({
  initial: { groups: [], notes: [], drop: null } as State,
  actions: {
    sync(_state, names: string[], collapsed: Set<string>, items: Summary[], current: string) {
      const groups = names.map((name): LibraryGroup => ({
        name, addLabel: `「${name}」に新規メモ`, collapsed: collapsed.has(name), editing: false, drop: null, notes: [],
      }));
      const members = new Map(groups.map(group => [group.name, group.notes]));
      const notes: LibraryNote[] = [];
      for (const { id, group, label } of items) {
        (members.get(group) ?? notes).push({ id, label, current: id === current ? "page" : null, editing: false, draggable: "true" });
      }
      return { groups, notes, drop: null };
    },
    select(state, id: string) {
      return mapNotes(state, note => {
        const current = note.id === id ? "page" : null;
        return current === note.current ? note : { ...note, current };
      });
    },
    label(state, id: string, label: string) {
      return mapNotes(state, note => note.id === id && note.label !== label ? { ...note, label } : note);
    },
    edit(state, kind: "note" | "group", key: string, editing: boolean) {
      if (kind === "note") return mapNotes(state, note => note.id === key ? { ...note, editing, draggable: String(!editing) } : note);
      return { ...state, groups: state.groups.map(group => group.name === key ? { ...group, editing } : group) };
    },
    collapse(state, name: string, collapsed: boolean) {
      return { ...state, groups: state.groups.map(group => group.name === name ? { ...group, collapsed } : group) };
    },
    mark(state, name?: string) {
      const drop = name === "" ? "" : null;
      const groups = mapChanged(state.groups, group => {
        const drop = group.name === name ? "" : null;
        return drop === group.drop ? group : { ...group, drop };
      });
      return drop === state.drop && groups === state.groups ? state : { ...state, drop, groups };
    },
  },
});
