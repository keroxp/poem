import { defineConfig } from "vite";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  // 遅延読込やカタログの iframe で初めて JSX を使う際の再最適化を防ぐ。
  optimizeDeps: { include: ["poetic", "poetic/jsx-runtime", "poetic/jsx-dev-runtime"] },
});
