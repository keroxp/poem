import { createRoot } from "poetic";
import { devMenuWrite } from "./dev-menu.channel.ts";
import { radioMenuWrite } from "./radio-menu.channel.ts";
import { toolLayoutWrite } from "./tool-layout.channel.ts";

type Root = ReturnType<typeof createRoot>;

let created: Root | undefined;
// ルートは最初の mount で作る。DOM のない環境でも、スタンザのモジュールを読み込める。
export const root: Pick<Root, "mount"> = {
  mount: ((...args: Parameters<Root["mount"]>) => (created ??= createRoot({ channels: [toolLayoutWrite, radioMenuWrite, devMenuWrite] })).mount(...args)) as Root["mount"],
};
