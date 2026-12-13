import { createCommand, defineCommand, defineEach, defineRef, defineStore, html, type Props, type StanzaDefinition } from "poetic";
import { findingsStore } from "@/store/findings.ts";

const loadMore = createCommand("findings-more");

export const FindingsCount = (): StanzaDefinition => {
  const results = defineStore(findingsStore);
  return { view: html(<span id="notation-count" class="panel-count">{results.bind.count}</span>) };
};

export const FindingsList = (props: Props<{
  jump(index: number): void;
  fix(index: number): void;
  more(): void;
}>): StanzaDefinition => {
  const results = defineStore(findingsStore);
  const rows = defineEach(results, state => state.rows, row => row.key);
  const jump = defineRef("button");
  const more = defineCommand(loadMore);
  return {
    view: html(
      <div class="notation-body">
        <p id="notation-status" role="status">{results.bind.message}</p>
        <ul id="notation-findings" class="list-view">
          {rows.map(row => (
            <li class="list-row">
              <button ref={jump} type="button" class="notation-jump list-row-main" title={row.bind.text}
                onClick={props.jump.with(row.bind.index)}>
                <span class="list-row-label">{row.bind.text}</span>
                <span class="list-row-meta">{row.bind.location}</span>
              </button>
              <button type="button" class="notation-fix list-row-action" aria-label={row.bind.fixLabel}
                onClick={props.fix.with(row.bind.index)}>修正</button>
            </li>
          ))}
        </ul>
        <button type="button" id="notation-more" class="list-row list-row-more" hidden={results.bind.moreHidden}
          onClick={more.send}>もっと見る</button>
      </div>,
    ),
    connect: ({ use, signal }) => {
      use(more).handle(() => {
        const first = use(results).get().rows.length;
        use(props).more();
        const added = use(results).get().rows[first];
        if (added) use(rows).ref(added.key, jump)?.focus();
      }, { signal });
    },
  };
};
