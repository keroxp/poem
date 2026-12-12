import { jsx, type Child } from "poetic/jsx-runtime";
import { iconMarkup, type IconName } from "@/icons.ts";

const parser = new DOMParser();

function fromElement(item: Node, extra: object): Child {
  if (!(item instanceof Element)) return item.nodeType === Node.TEXT_NODE ? item.textContent : null;
  return jsx(item.localName, {
    ...Object.fromEntries([...item.attributes].map(a => [a.name, a.value])),
    children: [...item.childNodes].map(child => fromElement(child, {})),
    ...extra,
  });
}

/** icons.ts の定義から、スタンザの view に置く SVG を作る。 */
export function icon(name: IconName, extra: object = {}): Child {
  const svg = parser.parseFromString(iconMarkup(name), "text/html").querySelector("svg")!;
  return fromElement(svg, extra);
}
