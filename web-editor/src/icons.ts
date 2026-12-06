// 操作用アイコン。フォントに依存しない24座標系・16px・線幅2。
const paths = {
  caseSensitive: '<path d="m2 18 5-12 5 12M4 14h6m5-3c5-3 7 0 7 3v4m0-4h-4a2 2 0 0 0 0 4c2 0 4-1 4-3"/>',
  wholeWord: '<path d="M3 5v14h18V5M7 9v6m0-3a2 2 0 1 1 0 2m7-6v7m0-3a2 2 0 1 1 0 2"/>',
  regexp: '<circle cx="5" cy="18" r="1"/><path d="M16 3v12m-5-9 10 6m-10 0 10-6"/>',
  chevronRight: '<path d="m9 6 6 6-6 6"/>',
  chevronLeft: '<path d="m15 6-6 6 6 6"/>',
  chevronDown: '<path d="m6 9 6 6 6-6"/>',
  arrowUp: '<path d="M12 20V4m-6 6 6-6 6 6"/>',
  arrowDown: '<path d="M12 4v16m-6-6 6 6 6-6"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  edit: '<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5"/>',
  // キー表示用。パス座標は5〜19の14×14に収め、線幅込みで4〜20の16×16にそろえる。
  keyCommand: '<path d="M9 9V7a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v10a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2V9"/>',
  keyOption: '<path d="M5 7h4l6 10h4M14 7h5"/>',
  keyShift: '<path d="M12 5 5 12h4v7h6v-7h4z"/>',
  keyCtrl: '<path d="m5 15.5 7-7 7 7"/>',
  keyArrowUp: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
  keyArrowDown: '<path d="M12 5v14m-6-6 6 6 6-6"/>',
  keyArrowLeft: '<path d="M19 12H5m6-6-6 6 6 6"/>',
  keyArrowRight: '<path d="M5 12h14m-6-6 6 6-6 6"/>',
  keyTab: '<path d="M5 12h10m-4-4 4 4-4 4M19 6v12"/>',
  keyEnter: '<path d="M19 6v5a3 3 0 0 1-3 3H5m4-4-4 4 4 4"/>',
  keyBackspace: '<path d="M19 6H9l-4 6 4 6h10zM12 10l4 4m0-4-4 4"/>',
  keyDelete: '<path d="M5 6h10l4 6-4 6H5zM8 10l4 4m0-4-4 4"/>',
  folderOpen: '<path d="M3 17V6h6l2 2h7v3M3 20h15l3-9H6z"/>',
} as const;

export type IconName = keyof typeof paths;
export const iconNames = Object.keys(paths) as IconName[];
export const iconMarkup = (name: IconName) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;

export function iconNode(name: IconName) {
  const template = document.createElement("template");
  template.innerHTML = iconMarkup(name);
  return template.content.firstElementChild!;
}
