import { defineDerived, defineEach, defineRef, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { libraryStore, type LibraryGroup, type LibraryNote } from "@/store/library.ts";
import { icon } from "./icon.ts";

const dragType = "application/x-poem-note";

const NoteRow = (props: Props<{ note: LibraryNote }>): StanzaDefinition => {
  const note = props.bind.note.bind;
  return {
    view: html(
      <button type="button" class="list-row" data-note-id={note.id} aria-current={note.current} draggable={note.draggable}>
        <span class="desktop-note-icon list-row-icon" aria-hidden="true">{icon("noteFile")}</span>
        <span present={note.editing.not()} class="desktop-note-title list-row-label">{note.label}</span>
        <input present={note.editing} type="text" class="list-row-input" aria-label="名前" />
      </button>,
    ),
  };
};

export const GroupRow = (props: Props<{ group: LibraryGroup; toggle(name: string): void }>): StanzaDefinition => {
  const group = props.bind.group.bind;
  const items = defineDerived(props, p => ({ hidden: p.group.collapsed || !p.group.notes.length }));
  const notes = defineEach(props, p => p.group.notes, note => note.id);
  return {
    view: html(
      <div class="desktop-group" data-group={group.name} data-drop-target={group.drop}>
        <div class="desktop-group-head">
          <button type="button" class="list-row desktop-group-row" data-group-row={group.name}
            aria-expanded={group.collapsed.not()} onClick={props.toggle.with(group.name)}>
            <span class="desktop-group-icon list-row-icon" aria-hidden="true">
              {icon("folderClosed", { class: "folder-closed" })}
              {icon("folderOpen", { class: "folder-open" })}
            </span>
            <span present={group.editing.not()} class="list-row-label">{group.name}</span>
            <input present={group.editing} type="text" class="list-row-input" aria-label="名前" />
          </button>
          <button type="button" class="panel-header-button bar-button desktop-group-add"
            title={group.addLabel} aria-label={group.addLabel} data-group-add={group.name}>{icon("plus")}</button>
        </div>
        <div class="desktop-group-items list-view" hidden={items.bind.hidden}>
          {notes.map(note => <NoteRow note={note.value} />)}
        </div>
      </div>,
    ),
  };
};

interface LibraryActions {
  open(id: string, pin: boolean): void;
  select(name: string): void;
  add(name: string): void;
  toggle(name: string): void;
  command(action: string, id: string, arg?: string): void;
  menu(id?: string, group?: string): void;
  finish(accept: boolean, byKey: boolean): void;
}

export const LibraryList = (props: Props<LibraryActions>): StanzaDefinition => {
  const library = defineStore(libraryStore);
  const groups = defineEach(library, state => state.groups, group => group.name);
  const notes = defineEach(library, state => state.notes, note => note.id);
  const list = defineRef("div");
  return {
    view: html(
      <div ref={list} class="desktop-library list-view" data-drop-target={library.bind.drop}>
        <div class="library-section">{groups.map(group => <GroupRow group={group.value} toggle={props.toggle} />)}</div>
        <div class="library-section">{notes.map(note => <NoteRow note={note.value} />)}</div>
      </div>,
    ),
    connect: ({ use, signal }) => {
      const host = use(list);
      const row = (event: Event) => (event.target as Element).closest("button");
      const folder = (event: Event) => (event.target as Element).closest<HTMLElement>("[data-group]")?.dataset.group;
      host.addEventListener("click", event => {
        if (event.target instanceof HTMLInputElement) { event.stopPropagation(); return; }
        const data = row(event)?.dataset;
        if (data?.noteId) use(props).open(data.noteId, event.detail >= 2);
        if (data?.groupAdd) use(props).add(data.groupAdd);
      }, { signal });
      host.addEventListener("focusin", event => {
        const name = row(event)?.dataset.groupRow;
        if (name) use(props).select(name);
      }, { signal });
      host.addEventListener("contextmenu", event => {
        const button = row(event);
        if (!button) return;
        event.preventDefault();
        event.stopPropagation();
        const group = folder(event);
        (button.dataset.groupAdd ? button.parentElement?.querySelector("button") : button)?.focus();
        use(props).menu(button.dataset.noteId, group);
      }, { signal });
      host.addEventListener("keydown", event => {
        if (event.target instanceof HTMLInputElement) {
          event.stopPropagation();
          if (event.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return;
          event.preventDefault();
          use(props).finish(event.key === "Enter", true);
          return;
        }
        if (event.key !== "Delete" && event.key !== "Backspace") return;
        const data = row(event)?.dataset;
        if (!data?.noteId && !data?.groupRow) return;
        event.preventDefault();
        if (data.noteId) use(props).command("trash-note", data.noteId);
        else if (data.groupRow) use(props).command("delete-group", data.groupRow);
      }, { signal });
      host.addEventListener("keyup", event => {
        if (!(event.target instanceof HTMLInputElement)) return;
        event.stopPropagation();
        if (event.key === " ") event.preventDefault();
      }, { signal });
      host.addEventListener("focusout", event => {
        if (event.target instanceof HTMLInputElement) use(props).finish(true, false);
      }, { signal });

      let target: string | undefined;
      function mark(name?: string) {
        if (target === name) return;
        target = name;
        use(library).actions.mark(name);
      }
      host.addEventListener("dragstart", event => {
        const button = row(event);
        if (!button?.draggable || !button.dataset.noteId || !event.dataTransfer) return;
        event.dataTransfer.setData(dragType, button.dataset.noteId);
        event.dataTransfer.effectAllowed = "move";
      }, { signal });
      host.addEventListener("dragover", event => {
        if (!event.dataTransfer?.types.includes(dragType)) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        mark(folder(event) ?? "");
      }, { signal });
      host.addEventListener("dragleave", event => {
        if (event.relatedTarget && !host.contains(event.relatedTarget as Node)) mark();
      }, { signal });
      host.addEventListener("dragend", () => mark(), { signal });
      host.addEventListener("drop", event => {
        const id = event.dataTransfer?.getData(dragType);
        mark();
        if (!id) return;
        event.preventDefault();
        use(props).command("move-note", id, folder(event));
      }, { signal });
    },
  };
};
