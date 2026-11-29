// 組み込みテーマ。テーマの JSON は src/themes/ に置き、読み込んだテーマと同じ形式で検証する。
import dark from "./themes/dark.json";
import midnight from "./themes/midnight.json";
import paper from "./themes/paper.json";
import sepia from "./themes/sepia.json";

export const builtinThemes = { paper, sepia, midnight, dark };
