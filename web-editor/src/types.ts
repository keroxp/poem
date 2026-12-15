// メモの一覧と、Electron の preload が公開する window.poemDesktop の型。

// 一覧用の要約。
// group は所属するグループ(ディレクトリ)名。最上位は空文字。modified はファイルの更新日時(ミリ秒)。
// preview はタイトルが空のメモだけに付ける、本文の最初の行。
export interface NoteSummary { id: string; title: string; modified: number; preview?: string; group: string }
// 開いたメモ。text はファイルの中身(NOTE_FORMAT.md)。
export interface NoteFile extends NoteSummary { text: string }
// バックエンドの一覧。タイトルが空のメモには、プレビューを作るための text が付く。
export interface NoteListEntry extends NoteSummary { text?: string }
export interface NoteListResult { notes: NoteListEntry[]; groups: string[]; skipped: number; empty?: boolean }
export interface NoteMenuContext { group?: string; groups?: string[] }

export interface ViewMenuState { checked: Record<string, boolean>; shortcuts: Record<string, string> }

export interface UpdateStatus {
  phase: "idle" | "available" | "downloading" | "ready" | "installing"
    | "downloadFailed" | "restartFailed";
  version: string;
}

export interface PoemDesktop {
  onUpdateStatus?(listener: (status: UpdateStatus) => void): void;
  updateAction?(phase: UpdateStatus["phase"]): void;
  platform: string;
  wallpaper?(command: "read" | "save" | "remove", bytes?: Uint8Array, type?: string): Promise<string | null>;
  setAppearance(source: string, background?: string): void;
  setOutlineShortcuts?(shortcuts: unknown): void;
  setViewMenu?(state: ViewMenuState): void;
  notes?(command: string, ...args: any[]): Promise<any>;
  showNoteMenu(id?: string, context?: NoteMenuContext): void;
  showBackdropMenu?(): void;
  onEditCommand(listener: (command: string, id?: string, arg?: string) => void): void;
  onFlushNotes(listener: () => unknown): void;
}

declare global {
  interface Window { poemDesktop?: PoemDesktop }
}
