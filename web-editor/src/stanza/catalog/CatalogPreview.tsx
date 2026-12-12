import { css, defineDerived, defineRef, defineState, html, type Props, type StanzaDefinition } from "poetic";
import type { Entry } from "@/catalog/entries.ts";
import { frameHtml } from "@/catalog/presentation.ts";

function measure(doc: Document, selector: string) {
  const sample =
    doc.querySelector(selector.split(" / ")[0]!) ?? doc.querySelector("button,input,.list-row,header,dialog");
  if (!sample) return "固定の寸法を持たない構成部品／環境依存";
  const rect = sample.getBoundingClientRect();
  if (!rect.width && !rect.height) return "見本は非表示状態。ダイアログを開くと計測します。";
  const style = doc.defaultView!.getComputedStyle(sample);
  return `見本内の計測：${sample.localName} ${rect.width.toFixed(1)} × ${rect.height.toFixed(1)}px · font ${style.fontSize} · radius ${style.borderRadius} · padding ${style.padding}`;
}

export const CatalogPreview = (
  props: Props<{ entry: Entry; theme: string; loaded: (markup: string) => void }>,
): StanzaDefinition => {
  const [size, actions] = defineState(
    { height: 135, label: "見本のCSS読込後に実寸を計測" },
    {
      resize: (_, height: number, label: string) => ({ height, label }),
    },
  );
  const preview = defineDerived(props, ({ entry, theme }) => ({
    title: entry.name + "の現行スタイル見本",
    srcdoc: frameHtml(entry, theme),
  }));
  const frame = defineRef("iframe");

  return {
    view: html(
      <div>
        <iframe
          ref={frame}
          loading="lazy"
          title={preview.bind.title}
          srcdoc={preview.bind.srcdoc}
          height={size.bind.height}
        />
        <div class="catalog-measured">{size.bind.label}</div>
      </div>,
    ),
    style: css`
      iframe {
        display: block;
        width: 100%;
        border: 0;
        border-block: 1px solid var(--catalog-border);
        background: var(--catalog-surface);
      }
      .catalog-measured {
        font:
          11px/1.6 ui-monospace,
          monospace;
        color: var(--catalog-muted);
        padding: 7px 18px;
        border-bottom: 1px solid var(--catalog-border);
      }
    `,
    connect: ({ use, unsafeElement, signal }) => {
      const iframe = unsafeElement(use(frame)) as HTMLIFrameElement;
      const { entry } = use(props);
      const minimum = entry.height ?? 135;
      const live = use(actions);
      let stop = () => {};
      use(frame).addEventListener(
        "load",
        () => {
          stop();
          const doc = iframe.contentDocument;
          if (!doc?.body.classList.contains("catalog-host")) return;
          const specimen = doc.querySelector(".specimen");
          if (!specimen) return;
          use(props).loaded(specimen.innerHTML.replace(/ data-(?:on|bind|ref|init)="[^"]*"/g, ""));
          const resize = () => {
            const dialogs = [...doc.querySelectorAll("dialog[open]:not(.specimen-dialog)")];
            const height = Math.max(
              Math.ceil(doc.body.getBoundingClientRect().height) + 1,
              ...dialogs.map((dialog) => dialog.scrollHeight + 64),
            );
            live.resize(Math.max(minimum, Math.min(height, 650)), measure(doc, entry.measure ?? entry.selector));
          };
          const body = new ResizeObserver(resize);
          const dialogs = new MutationObserver(resize);
          body.observe(doc.body);
          dialogs.observe(doc.body, {
            subtree: true,
            attributes: true,
            attributeFilter: ["open"],
            childList: true,
          });
          stop = () => {
            body.disconnect();
            dialogs.disconnect();
          };
          resize();
        },
        { signal },
      );
      signal.addEventListener("abort", () => stop(), { once: true });
    },
  };
};
