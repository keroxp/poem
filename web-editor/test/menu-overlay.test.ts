import assert from "node:assert/strict";
import test from "node:test";
import { bindMenuDialog, syncMenuDialog, type MenuDialog } from "../src/menu-overlay.ts";

type Listener = (event: any) => void;

function fakeDialog(rect = { left: 10, right: 110, top: 10, bottom: 110 }) {
  const listeners = new Map<string, Listener>();
  const dialog = {
    open: false,
    calls: [] as string[],
    showModal() { this.open = true; this.calls.push("show"); },
    close() { this.open = false; this.calls.push("close"); },
    getBoundingClientRect: () => rect as DOMRect,
    addEventListener(type: string, listener: Listener) { listeners.set(type, listener); },
  };
  return { dialog: dialog satisfies MenuDialog, fire: (type: string, event: object) => listeners.get(type)!(event) };
}

test("syncMenuDialog は開閉の状態を合わせ、すでに合っていれば何もしない", () => {
  const { dialog } = fakeDialog();
  syncMenuDialog(dialog, false);
  syncMenuDialog(dialog, true);
  syncMenuDialog(dialog, true);
  syncMenuDialog(dialog, false);
  assert.deepEqual(dialog.calls, ["show", "close"]);
});

test("背面(dialog自身の矩形の外)のクリックだけ outside として通知する", () => {
  const { dialog, fire } = fakeDialog();
  const reasons: string[] = [];
  bindMenuDialog(dialog, reason => reasons.push(reason), new AbortController().signal);
  dialog.open = true;
  fire("click", { target: { localName: "dialog", open: true }, clientX: 5, clientY: 50 });
  fire("click", { target: { localName: "dialog", open: true }, clientX: 50, clientY: 50 });
  fire("click", { target: { localName: "button", open: undefined }, clientX: 5, clientY: 50 });
  fire("click", { target: { localName: "dialog", open: false }, clientX: 5, clientY: 50 });
  assert.deepEqual(reasons, ["outside"]);
});

test("cancel は既定の閉じ方を止めて escape を通知し、close は closed を通知する", () => {
  const { dialog, fire } = fakeDialog();
  const reasons: string[] = [];
  bindMenuDialog(dialog, reason => reasons.push(reason), new AbortController().signal);
  let prevented = false;
  fire("cancel", { preventDefault: () => { prevented = true; } });
  fire("close", {});
  assert.equal(prevented, true);
  assert.deepEqual(reasons, ["escape", "closed"]);
});

test("開き直したあとに遅れて届いた close は、新しく開いたメニューを閉じない", () => {
  const { dialog, fire } = fakeDialog();
  const reasons: string[] = [];
  bindMenuDialog(dialog, reason => reasons.push(reason), new AbortController().signal);
  dialog.open = true;
  fire("close", {});
  assert.deepEqual(reasons, []);
});
