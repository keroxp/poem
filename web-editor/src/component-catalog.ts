import { root } from "@/poetic-root.ts";
import { Catalog } from "@/stanza/catalog/Catalog.tsx";
import { Dialogs } from "@/stanza/Dialogs.tsx";
import { RadioMenu } from "@/stanza/RadioMenu.tsx";
import "./component-catalog.css";

root.mount(Catalog, document.body);
// 見本から開く共通ダイアログとメニューの置き場。
root.mount(Dialogs, document.body);
root.mount(RadioMenu, document.body);
