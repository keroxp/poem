import type { Mark, MarkValue, Row, RowKind } from "./note.ts";
import { plain } from "./note.ts";
import { serializeNote } from "./note-format.ts";

const text = (text: string, depth = 0): Row => ({ text, style: depth ? { ...plain, depth } : plain });
const block = (text: string, kind: RowKind, depth = 0): Row => ({ text, style: { kind, depth } });
// marks は [装飾, 対象の文字列, 値] の並び。値はルビの読みとリンクの URL で、ほかは省略する。
const formatted = (value: string, ...marks: [Mark, string, MarkValue?][]): Row => ({
  ...text(value, 1),
  spans: marks.map(([mark, excerpt, data = true]) => ({ mark, from: value.indexOf(excerpt),
    to: value.indexOf(excerpt) + excerpt.length, value: data })),
});

// 校正の動作確認のため、表記ゆれ（initial-notation-rules.tsv の語）をわざと含める。
// 本文の行では指摘され、ルビ・コード・リンク・引用の中では指摘されない。
export const shortSample = [
  text("朝の散歩"),
  text(""),
  text("川沿いで見たもの"),
  formatted("雨が上がった朝、いつもより少し早く家を出た。川沿いはまだ静かで、橋のたもとに昨晩の雨が小さく残っていた。水たまりに映る空は、歩くたびにかたちを変えた。",
    ["italic", "いつもより少し早く"], ["ruby", "昨晩", "ゆうべ"], ["emphasis", "かたち"]),
  formatted("橋の下で羽を休めていた白鷺", ["ruby", "白鷺", "しらさぎ"]),
  formatted("開店前のパン屋から流れてきた、焼きたての匂い", ["underline", "焼きたての匂い"]),
  text("次は、店が開く時間に合わせて歩いてみよう。", 2),
  text("水たまりをよけずに歩いていった子供", 1),
  text(""),
  block("いつもの道でも、歩く時間を少し変えると、見慣れた景色に新しいものが混じる。", "quote"),
  block("子供の足でも、橋まではすぐだった。", "quote"),
  text(""),
  text("次の散歩"),
  formatted("次はカメラを持たずに歩いてみる。目に留まったものを、その場で写真にする代わりに、家に帰ってから一文だけ書いてみたい。", ["bold", "一文だけ"]),
  text("子供のころに通った道も、写真に撮って子供たちに見せたい。", 1),
  formatted("駄菓子屋の前で、子供が手を振っていた。", ["ruby", "子供", "こども"]),
  formatted("地図アプリの案内ページは、設定の ウェブサイト一覧 で確かめる。", ["code", "ウェブサイト一覧"]),
  formatted("持ち物は地図とメモ帳。カメラは置いていく。", ["strike", "カメラ"]),
  formatted("散歩の経路は walk.txt に残す。", ["code", "walk.txt"]),
  formatted("川の水位は川の防災情報で確かめてから出る。", ["link", "川の防災情報", "https://www.river.go.jp/"]),
  formatted("公園のウェブサイトと、川の防災情報のウェブサイトを見比べる。",
    ["link", "川の防災情報のウェブサイト", "https://www.river.go.jp/"]),
  block("home → riverside → bakery → home", "code", 1),
  text(""),
  text("明日はもう一本、川下の橋まで。"),
];

const longSampleLines = 100_000;

const code = (lang: string | undefined, depth: number, ...lines: string[]): Row[] =>
  lines.map(line => ({ text: line, style: lang ? { kind: "code", depth, lang } : { kind: "code", depth } }));

// ハイライトの負荷を確かめるため、節ごとに言語を替えたコードブロックを入れる。節の番号を含め、中身は節ごとに違える。
// 校正の語(initial-notation-rules.tsv)は入れない。
const sectionCode = (section: number): Row[] => [
  () => code("javascript", 1,
    `const section = ${section};`,
    "const levels = records.map(record => record.level ?? 0); // 水位",
    "console.log(`section ${section}:`, Math.max(...levels));"),
  () => code("python", 1,
    `def summarize_${section}(records):`,
    "    levels = [r[\"level\"] for r in records if r.get(\"level\") is not None]",
    "    return max(levels, default=0)  # 水位"),
  () => code("typescript", 1,
    `interface Record${section} { time: string; level: number }`,
    `export const latest${section} = (records: Record${section}[]): number =>`,
    "  records.reduce((max, record) => Math.max(max, record.level), 0);"),
  () => code(undefined, 1,
    `section ${section}: home → riverside → bakery → home`,
    "levels: 1.2 1.3 1.1"),
][section % 4]!();

export function makeLongSample() {
  // 校正の負荷を確かめるため、節ごとに指摘される語を2つ、引用の中に指摘されない語を1つ含める。
  const rows = [text("10万行サンプル"), text("")];
  const sectionRows = (section: number) => [
    text("川沿いを歩きながら、水の流れと光の変化を記録する。橋を渡ると風向きが変わり、遠くで自転車のベルが聞こえた。帰りには新しい雲が出て、日差しが少しやわらいでいた。", 1),
    text("水位は昨日とほぼ同じ。岸に残った雨の跡を確認する。", 1),
    text("雨のあとに流れ着いた小枝を、子供たちが橋脚のそばに集めていた。", 2),
    text("次回は同じ場所を対岸から見る。", 3),
    text("木陰に入ると、足元の石にまだ湿り気があった。", 1),
    block("子供のころと同じ時刻に歩いても、同じ景色にはならない。", "quote", 1),
    formatted("次回は光が当たる側を先に歩く。観察時刻はウェブサイトと log.txt に記録する。", ["bold", "光が当たる側"], ["code", "log.txt"]),
    formatted("川面に映る欄干の影が、風が止むと一瞬だけまっすぐになった。", ["ruby", "欄干", "らんかん"], ["emphasis", "まっすぐ"], ["underline", "一瞬だけ"]),
    ...sectionCode(section),
    text(""),
  ];
  for (let section = 1; rows.length < longSampleLines; section++) {
    rows.push(text(`観察記録 ${section}`), ...sectionRows(section));
  }
  rows.length = longSampleLines;
  return rows;
}

const serialize = ([title, ...rows]: Row[]) => serializeNote({ header: [], title: title!.text, rows });

/** 開発時だけ、保存先が空のときに最初に書き出す動作確認用のメモ。最後のメモが最新になり、最初に開く。 */
export const sampleNotes = () => [makeLongSample(), shortSample].map(serialize);
