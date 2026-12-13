import { createChannel, px } from "poetic";
import { radioMenuStore } from "./store/radio-menu.ts";

/** ラジオメニューの位置。`--radio-menu-left` / `--radio-menu-top`。 */
export const radioMenuChannel = createChannel("radio-menu", {
  left: px({ min: 0, max: 10000, default: 8 }),
  top: px({ min: 0, max: 10000, default: 8 }),
});

export const radioMenuWrite = radioMenuChannel.from(radioMenuStore, state => ({ left: state.left, top: state.top }));
