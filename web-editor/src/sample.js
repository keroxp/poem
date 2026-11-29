import { plain } from "./note.js";

const text = (text, depth = 0) => ({ text, style: depth ? { ...plain, depth } : plain });
const block = (text, kind, depth = 0) => ({ text, style: { kind, depth } });
const formatted = (value, ...marks) => ({
  ...text(value, 1),
  spans: marks.map(([mark, excerpt]) => ({ mark, from: value.indexOf(excerpt),
    to: value.indexOf(excerpt) + excerpt.length, value: true })),
});

export const shortSample = [
  text("朝の散歩"),
  text(""),
  text("川沿いで見たもの"),
  text("雨が上がった朝、いつもより少し早く家を出た。川沿いはまだ静かで、橋のたもとに昨晩の雨が小さく残っていた。水たまりに映る空は、歩くたびにかたちを変えた。", 1),
  text("橋の下で羽を休めていた白い鳥", 1),
  text("開店前のパン屋から流れてきた、焼きたての匂い", 1),
  text("次は、店が開く時間に合わせて歩いてみよう。", 2),
  text("水たまりをよけずに歩いていった子ども", 1),
  text(""),
  block("いつもの道でも、歩く時間を少し変えると、見慣れた景色に新しいものが混じる。", "quote"),
  text(""),
  text("次の散歩"),
  formatted("次はカメラを持たずに歩いてみる。目に留まったものを、その場で写真にする代わりに、家に帰ってから一文だけ書いてみたい。", ["bold", "一文だけ"]),
  formatted("散歩の経路は walk.txt に残す。", ["code", "walk.txt"]),
  block("home → riverside → bakery → home", "code", 1),
  text(""),
  text("明日はもう一本、川下の橋まで。"),
];

const longSampleLines = 100_000;

export function makeLongSample() {
  const rows = [text("川沿いの観察ノート"), text("")];
  const sectionRows = [
    text("川沿いを歩きながら、水の流れと光の変化を記録する。橋を渡ると風向きが変わり、遠くで自転車のベルが聞こえた。帰りには新しい雲が出て、日差しが少しやわらいでいた。", 1),
    text("水位は昨日とほぼ同じ。岸に残った雨の跡を確認する。", 1),
    text("雨のあとに流れ着いた小枝が、橋脚のそばに集まっていた。", 2),
    text("次回は同じ場所を対岸から見る。", 3),
    text("木陰に入ると、足元の石にまだ湿り気があった。", 1),
    block("同じ時刻に歩いても、前日と同じ景色にはならない。", "quote", 1),
    formatted("次回は光が当たる側を先に歩く。観察時刻は log.txt に記録する。", ["bold", "光が当たる側"], ["code", "log.txt"]),
    text(""),
  ];
  for (let section = 1; rows.length < longSampleLines; section++) {
    rows.push(text(`観察記録 ${section}`), ...sectionRows);
  }
  rows.length = longSampleLines;
  return rows;
}
