import { EditorView } from "@codemirror/view";
import { Island, defineRef, html, type Props, type StanzaDefinition } from "poetic";
import { root } from "../src/poetic-root.ts";

const Pair = (): StanzaDefinition => {
  const left = defineRef(Island);
  const right = defineRef(Island);
  return { view: html(<div class="pair"><Island ref={left} /><Island ref={right} /></div>) };
};

const Pane = (props: Props<{ title: string }>): StanzaDefinition => {
  const body = defineRef(Island);
  return { view: html(<section><header>{props.bind.title}</header><Island ref={body} /></section>) };
};

const main = document.querySelector("main")!;
const doc = Array.from({ length: 1000 }, (_, i) => "行 " + i).join("\n");
const listeners = new Set<(title: string) => void>();
let title = "開始";
const label = {
  get: () => title,
  subscribe(listener: (title: string) => void) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },
};

function pane(parent: Element) {
  // イベント委譲先もビューと一緒に移す。
  const host = document.createElement("div");
  parent.append(host);
  const mounted = root.mount(Pane, host, { props: { title: label } });
  const view = new EditorView({ doc, parent: mounted.element.querySelector("[data-island]")! });
  return { host, view, close() {
    view.destroy();
    mounted.stop();
    host.remove();
  } };
}

const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
function check(ok: boolean, message: string) {
  if (!ok) throw new Error(message);
}

async function run() {
  const a = pane(main);
  const view = a.view;
  view.focus();
  const anchor = view.state.doc.line(500).from;
  view.dispatch({ selection: { anchor, head: anchor + 2 }, scrollIntoView: true });
  await frame();
  const top = view.scrollDOM.scrollTop;
  const selection = view.state.selection;
  check(top > 0 && view.hasFocus && listeners.size === 1, "開始状態");
  const results = [];
  for (const method of ["append", "moveBefore", "fixed"] as const) {
    if (method === "moveBefore" && !main.moveBefore) continue;
    let lostFocus = 0;
    let lostScroll = 0;
    let lostSelection = 0;
    async function move(target: Element) {
      if (method === "append") target.append(a.host);
      else if (method === "moveBefore") target.moveBefore(a.host, null);
      else main.classList.toggle("fixed", target !== main);
      await frame();
      check(EditorView.findFromDOM(main.querySelector(".cm-content")!) === view, "EditorView が変化");
      if (!view.state.selection.eq(selection)) lostSelection++;
      if (!view.hasFocus) lostFocus++;
      if (view.scrollDOM.scrollTop !== top) lostScroll++;
      if (!view.hasFocus || !view.state.selection.eq(selection) || view.scrollDOM.scrollTop !== top) {
        view.focus();
        view.dispatch({ selection });
        view.scrollDOM.scrollTop = top;
        await frame();
      }
      check(view.hasFocus && view.state.selection.eq(selection) && view.scrollDOM.scrollTop === top, "復元失敗");
    }
    for (let i = 0; i < 10; i++) {
      const pair = root.mount(Pair, main);
      const [left, right] = pair.element.children;
      const b = pane(right!);
      check(listeners.size === 2, "分割時の購読数");
      await move(left!);
      title = method + i;
      for (const update of listeners) update(title);
      await frame();
      check(a.host.querySelector("header")?.textContent === title && view.hasFocus, "見出し更新");
      b.close();
      check(listeners.size === 1, "閉じた後の購読数");
      await move(main);
      pair.stop();
    }
    results.push({ method, moves: 20, lostFocus, lostScroll, lostSelection });
    if (method === "fixed") check(!lostFocus && !lostScroll && !lostSelection, "固定配置で状態が変化");
  }
  a.close();
  check(!listeners.size && !main.childElementCount, "終了時の購読または DOM が残存");
  return results;
}

document.querySelector("pre")!.textContent = JSON.stringify(await run(), null, 2);
