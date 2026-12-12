import { groups, shapeFields, type ListedTheme } from "./theme.ts";

/** エディタータブの入力欄1つ分。種類ごとに使う属性だけ入っていて、使わないものは空文字。 */
export interface FieldRow {
  key: string;
  label: string;
  kind: "color" | "number" | "text" | "shape";
  /** input の type。 */
  inputType: "color" | "number" | "text";
  /** フォント欄の候補（datalist の id）。ほかは空。 */
  list: string;
  /** 色の項目が指すテーマの色名。 */
  color: string;
  min: string;
  max: string;
  step: string;
  /** フォント欄の薄い字（テーマが使うフォント）。 */
  placeholder: string;
}

export interface FieldGroup { name: string; fields: FieldRow[] }

const blank = { color: "", min: "", max: "", step: "", placeholder: "", list: "" };

/** 設定項目の定義から、グループごとの入力欄を作る。 */
export function fieldGroups(placeholders: Readonly<Record<string, string>> = {}): FieldGroup[] {
  return Object.entries(groups).map(([name, fields]) => ({
    name,
    fields: Object.entries(fields).map(([key, field]): FieldRow => {
      const row = { ...blank, key, label: field.label };
      if (field.type === "color") return { ...row, kind: "color", inputType: "color", color: field.key };
      if (field.type === "number") return { ...row, kind: "number", inputType: "number", min: String(field.min), max: String(field.max), step: String(field.step) };
      return { ...row, kind: "text", inputType: "text", list: "editor-font-suggestions", placeholder: placeholders[key] ?? field.placeholder };
    }),
  }));
}

/** 角丸・余白・枠線の入力欄。旧テーマの互換キー（分割境界の余白）は表示しない。 */
export function shapeRows(): FieldRow[] {
  return Object.entries(shapeFields).filter(([key]) => key !== "explorerSplitGap").map(([key, field]): FieldRow => ({
    ...blank, key, label: field.label, kind: "shape", inputType: "number", min: String(field.min), max: String(field.max),
  }));
}

export interface ThemeOption { id: string; name: string }
export interface UserThemeRow { id: string; name: string; typeText: string; label: string }

/** テーマ一覧を、選択欄の組み込み・読み込み済みと、読み込んだテーマの行に分ける。 */
export function themeListState(themes: readonly ListedTheme[]) {
  const installed = themes.filter(theme => !theme.builtin);
  return {
    builtin: themes.filter(theme => theme.builtin).map((theme): ThemeOption => ({ id: theme.id, name: theme.name })),
    installed: installed.map((theme): ThemeOption => ({ id: theme.id, name: theme.name })),
    installedHidden: installed.length === 0,
    userThemes: installed.map((theme): UserThemeRow => ({
      id: theme.id, name: theme.name, typeText: theme.type === "dark" ? "ダーク" : "ライト", label: `「${theme.name}」を削除`,
    })),
    emptyHidden: installed.length > 0,
  };
}

/** 入力欄をグループに並べる。配色と形は専用の欄（リセットボタン付き）に置くので、残りを返す。 */
export function designFields(placeholders: Readonly<Record<string, string>> = {}) {
  const all = fieldGroups(placeholders);
  return {
    colors: all.find(group => group.name === "配色")?.fields ?? [],
    shapes: shapeRows(),
    groups: all.filter(group => group.name !== "配色"),
  };
}

export interface DesignState {
  colors: FieldRow[];
  shapes: FieldRow[];
  groups: FieldGroup[];
  builtin: ThemeOption[];
  installed: ThemeOption[];
  installedHidden: boolean;
  userThemes: UserThemeRow[];
  emptyHidden: boolean;
  status: string;
  failed: boolean;
  statusHidden: boolean;
  undoHidden: boolean;
  resetColorsDisabled: boolean;
  resetShapeDisabled: boolean;
  /** 選択中のテーマ。 */
  selected: string;
  /** 設定の項目名ごとの、いま入力欄に入れる値。入力欄の値は欄が持つので、描き直す必要があるときだけ更新する。 */
  values: Record<string, string>;
  /** 形の項目名ごとの値。 */
  shapeValues: Record<string, string>;
  /** 値を入力欄へ入れ直す合図。増えるたびに、各欄が値を書き込む。 */
  revision: number;
}

export const initialDesignState = (): DesignState => ({
  ...designFields(), ...themeListState([]),
  status: "", failed: false, statusHidden: true, undoHidden: true, resetColorsDisabled: true, resetShapeDisabled: true,
  selected: "", values: {}, shapeValues: {}, revision: 0,
});
