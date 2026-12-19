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
/** アウトラインの見出しの右クリックメニューで、できる操作。 */
export interface HeadingMenuContext { up: boolean; down: boolean; promote: boolean; demote: boolean }
export interface NoteMenuContext { group?: string; groups?: string[] }

export interface ViewMenuState { checked: Record<string, boolean>; shortcuts: Record<string, string> }

export interface UpdateStatus {
  phase: "idle" | "available" | "downloading" | "ready" | "installing"
    | "downloadFailed" | "restartFailed";
  version: string;
}

export interface WallpaperItem { id: string; name: string; url: string }
export interface WallpaperCollection { items: WallpaperItem[]; active: string | null }
export interface BackdropMenuContext {
  items: { id: string; label: string }[];
  active: string | null;
  slideshow: boolean;
}

export interface ExternalFileEntry {
  id: string;
  name: string;
  path: string;
  text: string;
}

export interface ExternalSaveResult {
  saved?: boolean;
  conflict?: boolean;
  canceled?: boolean;
  name?: string;
  path?: string;
}

export interface SettingsFileSlot {
  exists: boolean;
  text: string | null;
}

export interface SettingsThemeEntry {
  file: string;
  id: string;
  size: number;
  text: string;
}

export interface SettingsSnapshot {
  settings: SettingsFileSlot;
  keybindings: SettingsFileSlot;
  notationRules: SettingsFileSlot;
  themes: SettingsThemeEntry[];
}

export interface SettingsFileStatus {
  ok: boolean;
  problems: string[];
}

export interface SettingsThemeStatus extends SettingsFileStatus {
  id: string;
}

export interface SettingsStatusPayload {
  ok: boolean;
  files: {
    "settings.json": SettingsFileStatus;
    "keybindings.json": SettingsFileStatus;
    "notation-rules.json": SettingsFileStatus;
    themes: Record<string, SettingsThemeStatus>;
  };
}

export interface PoemDesktop {
  onUpdateStatus?(listener: (status: UpdateStatus) => void): void;
  updateAction?(phase: UpdateStatus["phase"]): void;
  platform: string;
  settings?(command: "load"): Promise<SettingsSnapshot>;
  settings?(command: "saveFile", kind: "settings" | "keybindings" | "notationRules", text: string): Promise<boolean>;
  settings?(command: "saveTheme", id: string, source: string): Promise<{ file: string; id: string }>;
  settings?(command: "deleteTheme", id: string): Promise<boolean>;
  settings?(command: "writeStatus", status: SettingsStatusPayload): Promise<boolean>;
  settings?(command: string, ...args: unknown[]): Promise<unknown>;
  onSettingsChanged?(listener: (snapshot: SettingsSnapshot) => void): void;
  wallpaper?(command: "list"): Promise<WallpaperCollection>;
  wallpaper?(command: "add", bytes: Uint8Array, type: string, name: string): Promise<WallpaperItem>;
  wallpaper?(command: "select", id: string): Promise<string | null>;
  wallpaper?(command: "reorder", ids: string[]): Promise<string[]>;
  wallpaper?(command: "remove", id?: string): Promise<{ active: string | null }>;
  wallpaper?(command: "list" | "add" | "select" | "reorder" | "remove", ...args: unknown[]): Promise<unknown>;
  setAppearance(source: string, background?: string): void;
  setOutlineShortcuts?(shortcuts: unknown): void;
  setViewMenu?(state: ViewMenuState): void;
  notes?(command: string, ...args: any[]): Promise<any>;
  externalFiles?(command: string, ...args: any[]): Promise<any>;
  openDroppedFile?(file: File): Promise<ExternalFileEntry | null>;
  onOpenExternalEntry?(listener: (entry: ExternalFileEntry) => void): void;
  showNoteMenu(id?: string, context?: NoteMenuContext): void;
  showBackdropMenu?(context?: BackdropMenuContext): void;
  showHeadingMenu?(index: number, context: HeadingMenuContext): void;
  showWallpaperItemMenu?(id: string, context?: { active?: boolean }): void;
  onEditCommand(listener: (command: string, id?: string, arg?: string) => void): void;
  onFlushNotes(listener: () => unknown): void;
}

declare global {
  interface Window { poemDesktop?: PoemDesktop }
}
