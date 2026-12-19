import { defineContext, defineDerived, defineEach, defineHandler, defineRef, defineStore, html, type ElementHandle, type InputHandle, type Props, type StanzaDefinition } from "poetic";
import { appActionsContext } from "@/app-actions.context.ts";
import { libraryStore, type LibraryGroup, type LibraryNote } from "@/store/library.ts";
import { workspaceHooks, workspaceStore, type TabRow } from "@/store/workspace.ts";
import { icon } from "./icon.ts";

const dragType = "application/x-poem-note";

type RowKind = "note" | "group";
export interface LibraryRow {
  button: ElementHandle;
  add?: ElementHandle;
  input(): InputHandle;
}

// グループを移ると同じ文書 ID の行が別のスタンザに移る。古い行の破棄で新しい参照を消さない。
export function createLibraryRows() {
  const rows = { note: new Map<string, LibraryRow>(), group: new Map<string, LibraryRow>() };
  return {
    register(kind: RowKind, key: string, row: LibraryRow, signal: AbortSignal) {
      const map = rows[kind];
      map.set(key, row);
      signal.addEventListener("abort", () => {
        if (map.get(key) === row) map.delete(key);
      }, { once: true });
    },
    focus(kind: RowKind, key: string) {
      const row = rows[kind].get(key);
      row?.button.focus();
      return !!row;
    },
    preserveFocus(update: () => void) {
      const active = document.activeElement;
      if (active instanceof HTMLButtonElement) {
        for (const map of [rows.note, rows.group]) {
          for (const [key, row] of map) {
            const target = row.button.contains(active) ? "button" : row.add?.contains(active) ? "add" : null;
            if (!target) continue;
            update();
            map.get(key)?.[target]?.focus();
            return;
          }
        }
      }
      update();
    },
    startRename(kind: RowKind, key: string, initial: string) {
      const input = rows[kind].get(key)?.input();
      if (!input) return;
      input.value = initial;
      input.focus();
      input.select();
      return () => input.value;
    },
  };
}

export interface LibraryActions {
  register: ReturnType<typeof createLibraryRows>["register"];
  open(id: string, pin: boolean): void;
  select(name: string): void;
  add(name: string): void;
  toggle(name: string): void;
  command(action: string, id: string, arg?: string): void;
  menu(id?: string, group?: string): void;
  finish(accept: boolean, byKey: boolean): void;
}

type NoteActions = Pick<LibraryActions, "register" | "open" | "command" | "menu" | "finish">;

function noteActions({ register, open, command, menu, finish }: Props<NoteActions>) {
  return { register, open, command, menu, finish };
}

function renameEvents(props: Props<Pick<LibraryActions, "finish">>) {
  return {
    onClick: defineHandler((_, event) => event.stopPropagation()),
    onKeyDown: defineHandler<KeyboardEvent>(({ use }, event) => {
      event.stopPropagation();
      if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
      event.preventDefault();
      use(props).finish(event.key === "Enter", true);
    }),
    onKeyUp: defineHandler<KeyboardEvent>((_, event) => {
      event.stopPropagation();
      if (event.key === " ") event.preventDefault();
    }),
    onFocusOut: defineHandler(({ use }) => use(props).finish(true, false)),
  };
}

function rowEvents(props: Props<NoteActions & ({ note: LibraryNote } | { group: LibraryGroup })>) {
  const button = defineRef("button");
  const menu = defineHandler(({ use }, event) => {
    event.preventDefault();
    event.stopPropagation();
    use(button).focus();
    const p = use(props);
    if ("note" in p) p.menu(p.note.id);
    else p.menu(undefined, p.group.name);
  });
  const remove = defineHandler<KeyboardEvent>(({ use }, event) => {
    if (event.key !== "Delete" && event.key !== "Backspace") return;
    event.preventDefault();
    const p = use(props);
    if ("note" in p) p.command("trash-note", p.note.id);
    else p.command("delete-group", p.group.name);
  });
  return { ref: button, onContextMenu: menu, onKeyDown: remove };
}

const NoteRow = (props: Props<NoteActions & { note: LibraryNote }>): StanzaDefinition => {
  const note = props.bind.note.bind;
  const row = rowEvents(props);
  const input = defineRef("input");
  const open = defineHandler<MouseEvent>(({ use }, event) => {
    const p = use(props);
    p.open(p.note.id, event.detail >= 2);
  });
  const dragStart = defineHandler<DragEvent>(({ use }, event) => {
    const { note } = use(props);
    if (note.editing || !event.dataTransfer) return;
    event.dataTransfer.setData(dragType, note.id);
    event.dataTransfer.effectAllowed = "move";
  });
  return {
    view: html(
      <button type="button" class="list-row" data-note-id={note.id} aria-current={note.current} draggable={note.draggable}
        {...row} onClick={open} onDragStart={dragStart}>
        <span class="desktop-note-icon list-row-icon" aria-hidden="true">{icon("noteFile")}</span>
        <span present={note.editing.not()} class="desktop-note-title list-row-label">{note.label}</span>
        <input ref={input} present={note.editing} type="text" class="list-row-input" aria-label="名前" {...renameEvents(props)} />
      </button>,
    ),
    connect: ({ use, signal }) => {
      const { register, note } = use(props);
      register("note", note.id, { button: use(row.ref), input: () => use(input) }, signal);
    },
  };
};

export const GroupRow = (props: Props<LibraryActions & { group: LibraryGroup }>): StanzaDefinition => {
  const group = props.bind.group.bind;
  const input = defineRef("input");
  const add = defineRef("button");
  const row = rowEvents(props);
  const items = defineDerived(props, p => ({ hidden: p.group.collapsed || !p.group.notes.length }));
  const notes = defineEach(props, p => p.group.notes, note => note.id);
  return {
    view: html(
      <div class="desktop-group" data-group={group.name} data-drop-target={group.drop}>
        <div class="desktop-group-head">
          <button type="button" class="list-row desktop-group-row" data-group-row={group.name}
            {...row} onFocusIn={props.select.with(group.name)} aria-expanded={group.collapsed.not()} onClick={props.toggle.with(group.name)}>
            <span class="desktop-group-icon list-row-icon" aria-hidden="true">
              {icon("folderClosed", { class: "folder-closed" })}
              {icon("folderOpen", { class: "folder-open" })}
            </span>
            <span present={group.editing.not()} class="list-row-label">{group.name}</span>
            <input ref={input} present={group.editing} type="text" class="list-row-input" aria-label="名前" {...renameEvents(props)} />
          </button>
          <button ref={add} type="button" class="panel-header-button bar-button desktop-group-add"
            title={group.addLabel} aria-label={group.addLabel} data-group-add={group.name}
            onClick={props.add.with(group.name)} onContextMenu={row.onContextMenu}>{icon("plus")}</button>
        </div>
        <div class="desktop-group-items list-view" hidden={items.bind.hidden}>
          {notes.map(note => <NoteRow note={note.value} {...noteActions(props)} />)}
        </div>
      </div>,
    ),
    connect: ({ use, signal }) => {
      const { register, group } = use(props);
      register("group", group.name, { button: use(row.ref), add: use(add), input: () => use(input) }, signal);
    },
  };
};

const ExternalList = (): StanzaDefinition => {
  const workspace = defineStore(workspaceStore);
  const files = defineEach(workspace, state => {
    const rows = new Map<string, TabRow>();
    for (const pane of Object.values(state.panes)) {
      for (const tab of pane.tabs) {
        if (tab.external && (pane.active || !rows.has(tab.id))) {
          rows.set(tab.id, { ...tab, selected: pane.active && tab.selected });
        }
      }
    }
    return Array.from(rows.values(), tab => ({ ...tab, closeLabel: `「${tab.title}」を閉じる` }));
  }, file => file.id);
  const open = defineHandler(({ use }, event) => {
    const id = use(files).keyOf(event);
    if (id !== undefined) workspaceHooks.openExternal(id);
  });
  const close = defineHandler(({ use }, event) => {
    const id = use(files).keyOf(event);
    if (id !== undefined) workspaceHooks.closeExternal(id);
  });
  return {
    view: html(
      <ul class="desktop-external-list list-view" aria-label="一時編集中のファイル">
        {files.map(file => (
          <li class="list-row" aria-current={file.bind.selected} data-dirty={file.bind.dirty}>
            <button type="button" class="list-row-main" title={file.bind.tooltip} onClick={open}>
              <span class="desktop-note-icon list-row-icon" aria-hidden="true">{icon("noteFile")}</span>
              <span class="list-row-label">
                <span>{file.bind.title}</span>
                <span class="desktop-tab-path list-row-meta"><bdi dir="ltr">{file.bind.tooltip}</bdi></span>
              </span>
              <span class="desktop-tab-dirty" aria-label="未保存" />
            </button>
            <button type="button" class="icon-button bar-button" title={file.bind.closeLabel} aria-label={file.bind.closeLabel} onClick={close}>{icon("close")}</button>
          </li>
        ))}
      </ul>,
    ),
  };
};

export const LibraryList = (): StanzaDefinition => {
  const actions = defineContext(appActionsContext);
  const library = defineStore(libraryStore);
  const groups = defineEach(library, state => state.groups, group => group.name);
  const notes = defineEach(library, state => state.notes, note => note.id);
  const list = defineRef("div");
  const dragOver = defineHandler<DragEvent>(({ use }, event) => {
    if (!event.dataTransfer?.types.includes(dragType)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    use(library).actions.mark(use(groups).keyOf(event) ?? "");
  });
  const dragLeave = defineHandler<DragEvent>(({ use }, event) => {
    if (event.relatedTarget && !use(list).contains(event.relatedTarget as Node)) use(library).actions.mark();
  });
  const dragEnd = defineHandler(({ use }) => use(library).actions.mark());
  const drop = defineHandler<DragEvent>(({ use }, event) => {
    const id = event.dataTransfer?.getData(dragType);
    use(library).actions.mark();
    if (!id) return;
    event.preventDefault();
    use(actions).command("move-note", id, use(groups).keyOf(event));
  });
  const forwarded = {
    register: actions.register, open: actions.open, command: actions.command, menu: actions.menu, finish: actions.finish,
  };
  return {
    view: html(
      <div ref={list} class="desktop-library list-view" data-drop-target={library.bind.drop}
        onDragOver={dragOver} onDragLeave={dragLeave} onDragEnd={dragEnd} onDrop={drop}>
        <ExternalList />
        <div class="library-section">
          {groups.map(group => (
            <GroupRow group={group.value} toggle={actions.toggle} select={actions.select} add={actions.add} {...forwarded} />
          ))}
        </div>
        <div class="library-section">{notes.map(note => <NoteRow note={note.value} {...forwarded} />)}</div>
      </div>,
    ),
  };
};
