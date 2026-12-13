import { createChannel, num } from "poetic";
import { arrange, toolNames } from "./tool-layout.ts";
import { toolsStore } from "./store/tools.ts";

const grow = () => num({ min: 0, max: 1, default: 1 });

/** 2つ並んだ道具の flex-grow。CSS 変数 `--tool-layout-<道具>-grow` として <html> に書く。 */
export const toolLayoutChannel = createChannel("tool-layout", {
  libraryGrow: grow(),
  outlineGrow: grow(),
  notationGrow: grow(),
});

export const toolLayoutWrite = toolLayoutChannel.from(toolsStore, state => {
  const { tools } = arrange(state);
  return Object.fromEntries(toolNames.map(name => [`${name}Grow`, tools[name].grow])) as Record<`${typeof toolNames[number]}Grow`, number>;
});
