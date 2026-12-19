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
export interface HeadingMenuContext { rename: boolean; up: boolean; down: boolean; promote: boolean; demote: boolean }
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

export interface CliRequest {
  command: string;
  args?: Record<string, unknown>;
}

export interface CliResponse {
  ok: boolean;
  result?: unknown;
  error?: string;
  problems?: string[];
}

export interface CliInstallStatus {
  available: boolean;
  installed: boolean;
  state: "installed" | "other-poem" | "conflict" | "not-installed" | "unavailable";
  targetPath: string;
  sourcePath: string;
  currentTarget: string | null;
  reason?: string;
}

export interface PoemDesktop {
  onUpdateStatus?(listener: (status: UpdateStatus) => void): void;
  updateAction?(phase: UpdateStatus["phase"]): void;
  platform: string;
  cli?(command: "status" | "install" | "uninstall"): Promise<CliInstallStatus>;
  onCliRequest?(handler: (request: CliRequest) => Promise<CliResponse> | CliResponse): void;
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
