// 設定ダイアログの各タブで、画面の操作（ボタン・欄）をスタンザの connect に届ける命令。
// 送る側はどのスタンザが受けるかを知らない。値は欄が持つので、欄の値は送る側がイベント時に読んで渡す。
import { createCommand } from "poetic";

export const proofreadingCommands = {
  filter: createCommand("proofreading-filter"),
  add: createCommand("proofreading-add"),
  importFile: createCommand("proofreading-import"),
  remove: createCommand<{ key: string }>("proofreading-remove"),
  more: createCommand("proofreading-more"),
  clear: createCommand("proofreading-clear"),
};

export const shortcutCommands = {
  start: createCommand<{ id: string }>("shortcut-start"),
  act: createCommand<{ id: string }>("shortcut-act"),
  resetAll: createCommand("shortcut-reset-all"),
};

export const designCommands = {
  undoDelete: createCommand("design-undo-delete"),
  deleteTheme: createCommand<{ id: string }>("design-delete-theme"),
  resetColors: createCommand("design-reset-colors"),
  resetShape: createCommand("design-reset-shape"),
  resetMetrics: createCommand("design-reset-metrics"),
  colorInput: createCommand<{ color: string; value: string }>("design-color-input"),
  shapeInput: createCommand<{ key: string; value: number }>("design-shape-input"),
  settingChange: createCommand<{ key: string; text: string; number: number }>("design-setting-change"),
  fieldCommit: createCommand("design-field-commit"),
};

export const windowCommands = {
  select: createCommand<{ id: string }>("window-select"),
  prev: createCommand("window-prev"),
  next: createCommand("window-next"),
  remove: createCommand("window-remove"),
  center: createCommand("window-center"),
};

export const integrationsCommands = {
  install: createCommand("integrations-install"),
  uninstall: createCommand("integrations-uninstall"),
};
