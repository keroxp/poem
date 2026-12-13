import { createChannel, px } from "poetic";
import { devMenuStore } from "./store/dev-menu.ts";

export const devMenuChannel = createChannel("dev-menu", {
  left: px({ min: 0, max: 10000, default: 0 }),
  top: px({ min: 0, max: 10000, default: 0 }),
});
export const devMenuWrite = devMenuChannel.from(devMenuStore, state => ({ left: state.left, top: state.top }));
