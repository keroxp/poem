// 操作用アイコン。フォントに依存しない24座標系・16px・線幅2。
const path = (d: string) => ({ tag: "path", attrs: { d } });
export const paths = {
  link: [path("M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7l-2 2"), path("M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2")],
  bulletList: [path("M9 6h11M9 12h11M9 18h11M4 6h.01M4 12h.01M4 18h.01")],
  numberedList: [path("M10 6h11M10 12h11M10 18h11M4 6h1v4M4 10h2M6 18H4c0-1 2-2 2-3s-1-1.5-2-1")],
  quote: [path("M16 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z"), path("M5 3a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2 1 1 0 0 1 1 1v1a2 2 0 0 1-2 2 1 1 0 0 0-1 1v2a1 1 0 0 0 1 1 6 6 0 0 0 6-6V5a2 2 0 0 0-2-2z")],
  codeBlock: [path("m10 9-3 3 3 3"), path("m14 15 3-3-3-3"), { tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }],
  bottomPanel: [{ tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }, path("M3 15h18")],
  backdrop: [{ tag: "rect", attrs: { x: 3, y: 4, width: 18, height: 16, rx: 2 } },
    { tag: "circle", attrs: { cx: 8.5, cy: 9.5, r: 1.5 } }, path("M3.5 18.5l6-5.5 4 3.5 3-2.5 4 3.5")],
  outlineMode: [path("M4 6h.01M8 6h12M8 12h.01M12 12h8M8 18h.01M12 18h8")],
  caseSensitive: [path("m2 18 5-12 5 12M4 14h6m5-3c5-3 7 0 7 3v4m0-4h-4a2 2 0 0 0 0 4c2 0 4-1 4-3")],
  wholeWord: [path("M3 5v14h18V5M7 9v6m0-3a2 2 0 1 1 0 2m7-6v7m0-3a2 2 0 1 1 0 2")],
  regexp: [{ tag: "circle", attrs: { cx: 5, cy: 18, r: 1 } }, path("M16 3v12m-5-9 10 6m-10 0 10-6")],
  chevronRight: [path("m9 6 6 6-6 6")],
  chevronLeft: [path("m15 6-6 6 6 6")],
  chevronDown: [path("m6 9 6 6 6-6")],
  arrowUp: [path("M12 20V4m-6 6 6-6 6 6")],
  download: [path("M12 3v12m-5-5 5 5 5-5M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4")],
  arrowDown: [path("M12 4v16m-6-6 6 6 6-6")],
  plus: [path("M12 5v14M5 12h14")],
  splitRight: [{ tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }, path("M12 3v18")],
  splitDown: [{ tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }, path("M3 12h18")],
  sidebarLeft: [{ tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }, path("M9 3v18")],
  sidebarRight: [{ tag: "rect", attrs: { x: 3, y: 3, width: 18, height: 18, rx: 2 } }, path("M15 3v18")],
  newGroup: [path("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"), path("M12 11v5"), path("M9.5 13.5h5")],
  settings: [path("M4 7h9"), path("M17 7h3"), { tag: "circle", attrs: { cx: 15, cy: 7, r: 2 } }, path("M4 17h3"), path("M11 17h9"), { tag: "circle", attrs: { cx: 9, cy: 17, r: 2 } }],
  close: [path("m6 6 12 12M18 6 6 18")],
  trash: [path("M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7")],
  check: [path("m5 12 4 4L19 6")],
  more: [{ tag: "circle", attrs: { cx: 5, cy: 12, r: 1 } }, { tag: "circle", attrs: { cx: 12, cy: 12, r: 1 } }, { tag: "circle", attrs: { cx: 19, cy: 12, r: 1 } }],
  copy: [{ tag: "rect", attrs: { x: 8, y: 8, width: 12, height: 12, rx: 2 } }, path("M16 8V4H4v12h4")],
  edit: [path("M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z")],
  reset: [path("M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5")],
  // キー表示用。パス座標は5〜19の14×14に収め、線幅込みで4〜20の16×16にそろえる。
  keyCommand: [path("M9 9V7a2 2 0 1 0-2 2h10a2 2 0 1 0-2-2v10a2 2 0 1 0 2-2H7a2 2 0 1 0 2 2V9")],
  keyOption: [path("M5 7h4l6 10h4M14 7h5")],
  keyShift: [path("M12 5 5 12h4v7h6v-7h4z")],
  keyCtrl: [path("m5 15.5 7-7 7 7")],
  keyArrowUp: [path("M12 19V5m-6 6 6-6 6 6")],
  keyArrowDown: [path("M12 5v14m-6-6 6 6 6-6")],
  keyArrowLeft: [path("M19 12H5m6-6-6 6 6 6")],
  keyArrowRight: [path("M5 12h14m-6-6 6 6-6 6")],
  keyTab: [path("M5 12h10m-4-4 4 4-4 4M19 6v12")],
  keyEnter: [path("M19 6v5a3 3 0 0 1-3 3H5m4-4-4 4 4 4")],
  keyBackspace: [path("M19 6H9l-4 6 4 6h10zM12 10l4 4m0-4-4 4")],
  keyDelete: [path("M5 6h10l4 6-4 6H5zM8 10l4 4m0-4-4 4")],
  noteFile: [path("M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"), path("M14 3v5h5")],
  folderClosed: [path("M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z")],
  folderOpen: [path("M3 17V6a1 1 0 0 1 1-1h5l2 2h7a1 1 0 0 1 1 1v2"), path("M3.5 19h14.2a1 1 0 0 0 1-.7l2.2-7a1 1 0 0 0-1-1.3H6.2a1 1 0 0 0-1 .7z")],
} as const;

export type IconName = keyof typeof paths;
export const iconNames = Object.keys(paths) as IconName[];
export const iconAttributes = {
  viewBox: "0 0 24 24", width: 16, height: 16, fill: "none", stroke: "currentColor",
  "stroke-width": 2, "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true", focusable: "false",
};

function attributes(values: Record<string, string | number>) {
  return Object.entries(values).map(([key, value]) => `${key}="${value}"`).join(" ");
}

export function iconMarkup(name: IconName) {
  const body = paths[name].map(({ tag, attrs }) => `<${tag} ${attributes(attrs)}/>`).join("");
  return `<svg ${attributes(iconAttributes)}>${body}</svg>`;
}
