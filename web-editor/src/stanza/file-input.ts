import type { InputHandle } from "poetic";

/** 同じファイルを続けて選べるよう、読み込みを始める前に選択を解除する。キャンセル時は何もしない。 */
export function onFile(input: InputHandle, signal: AbortSignal, read: (file: File) => Promise<void>) {
  input.addEventListener("change", () => {
    const file = input.files?.[0];
    input.value = "";
    if (file) void read(file).catch(console.error);
  }, { signal });
}
