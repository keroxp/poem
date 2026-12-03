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
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  trash: '<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7"/>',
  check: '<path d="m5 12 4 4L19 6"/>',
  more: '<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V4H4v12h4"/>',
  folderOpen: '<path d="M3 17V6h6l2 2h7v3M3 20h15l3-9H6z"/>',
} as const;

export type IconName = keyof typeof paths;
export const iconMarkup = (name: IconName) => `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${paths[name]}</svg>`;

export function iconNode(name: IconName) {
  const template = document.createElement("template");
  template.innerHTML = iconMarkup(name);
  return template.content.firstElementChild!;
}
