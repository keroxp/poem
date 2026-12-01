// 保存ファイルの形式と、Electron の preload が公開する window.poemDesktop の型。

export interface NoteRun {
  text: string;
  decorations?: string[];
  ruby?: string;
  link?: string;
  linkMode?: "suppressed" | "automatic";
}

export interface NoteNode {
  runs?: NoteRun[];
  children?: NoteNode[];
  kind?: string;
  code?: boolean;
  quote?: boolean;
  number?: number;
  extraIndent?: number;
}

export interface NoteContent { roots: NoteNode[] }
export interface NoteBody { id: string; title: string; content: NoteContent; modified: number }
export interface NoteFile { version: number; note: NoteBody }

// 一覧用の要約。
// group は所属するグループ(ディレクトリ)名。最上位は空文字。
export interface NoteSummary { id: string; title: string; modified: number; preview: string; group: string }
export interface NoteListResult { notes: NoteSummary[]; groups: string[]; skipped: number }
export interface NoteMenuContext { group?: string; groups?: string[] }

export interface ViewMenuState { checked: Record<string, boolean>; shortcuts: Record<string, string> }

export interface PoemDesktop {
  platform: string;
  wallpaper?(command: "read" | "save" | "remove", bytes?: Uint8Array, type?: string): Promise<string | null>;
  setAppearance(source: string, background?: string): void;
  setWindowTransparency?(enabled: boolean): void;
  setOutlineShortcuts?(shortcuts: unknown): void;
  setViewMenu?(state: ViewMenuState): void;
  notes?(command: string, ...args: any[]): Promise<any>;
  showNoteMenu(id?: string, context?: NoteMenuContext): void;
  onEditCommand(listener: (command: string, id?: string, arg?: string) => void): void;
  onFlushNotes(listener: () => unknown): void;
}

declare global {
  interface Window { poemDesktop?: PoemDesktop }
}
