import { jsx, type Child } from "poetic/jsx-runtime";
import { iconAttributes, paths, type IconName } from "@/icons.ts";

export function iconShapes(name: IconName) {
  return paths[name].map(({ tag, attrs }) => jsx(tag, attrs));
}

export function icon(name: IconName, extra: object = {}): Child {
  return jsx("svg", { ...iconAttributes, children: iconShapes(name), ...extra });
}
