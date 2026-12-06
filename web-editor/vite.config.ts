// Poetic(github:keroxp/poetic)のスタンザ(*.stanza.tsx)を使うための設定。
import { defineConfig } from "vite";
import { stanza } from "poetic/vite";

export default defineConfig({ plugins: [stanza()] });
