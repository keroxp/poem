import type { InputHandle } from "poetic";

/** 同じファイルを続けて選べるよう、読み込みを始める前に選択を解除する。キャンセル時は何もしない。 */
export function readFileInput(input: InputHandle, read: (file: File) => Promise<void>) {
  const file = input.files?.[0];
  input.value = "";
  if (file) void read(file).catch(console.error);
}

/** 複数選択のファイル入力から一覧を取り出して渡す。 */
export function readFileInputs(input: InputHandle, read: (files: File[]) => Promise<void>) {
  const files = input.files ? Array.from(input.files) : [];
  input.value = "";
  if (files.length) void read(files).catch(console.error);
}
