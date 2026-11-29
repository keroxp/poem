// 組み込みテーマ。テーマの JSON は src/themes/ に置き、読み込んだテーマと同じ形式で検証する。
import anoNatsu from "./themes/ano-natsu.json";
import bungo from "./themes/bungo.json";
import dark from "./themes/dark.json";
import eightBit from "./themes/eight-bit.json";
import kotatsu from "./themes/kotatsu.json";
import linen from "./themes/linen.json";
import midnight from "./themes/midnight.json";
import mode from "./themes/mode.json";
import nightReading from "./themes/night-reading.json";
import paper from "./themes/paper.json";
import ribbon from "./themes/ribbon.json";
import roseBath from "./themes/rose-bath.json";
import sepia from "./themes/sepia.json";

export const builtinThemes = {
  paper, sepia, midnight, dark, ribbon, linen, "rose-bath": roseBath, mode, kotatsu, "ano-natsu": anoNatsu,
  "eight-bit": eightBit, bungo, "night-reading": nightReading,
};
