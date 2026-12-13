// 画面の部品を探さずに、フォーカスを移すための登録簿。部品のスタンザが接続時に自分の取っ手を入れる。
const targets = new Map<string, { focus(): void }>();

export const focusTargets = {
  set(name: string, target: { focus(): void }, signal: AbortSignal) {
    targets.set(name, target);
    signal.addEventListener("abort", () => { if (targets.get(name) === target) targets.delete(name); }, { once: true });
  },
  focus(name: string) {
    targets.get(name)?.focus();
    return targets.has(name);
  },
};
