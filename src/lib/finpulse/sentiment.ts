import snowball from "snowball-stemmers";
import tones from "./tones.json";
import topics from "./topics.json";
const stemmer = snowball.newStemmer("russian");
export const normalize = (text: string) =>
  (
    text
      .toLowerCase()
      .replaceAll("ё", "е")
      .match(/[a-zа-я0-9]+/g) ?? []
  )
    .map((x) => stemmer.stem(x))
    .join(" ");
const dictionary = new Map(tones.map((x) => [normalize(x.phrase), x]));
const vocabulary = new Map(
  Object.entries(topics).flatMap(([topic, a]) => a.map((p) => [normalize(p), topic] as const)),
);
export const sentimentVersion = "4.2";
export function analyze(title: string, summary = "") {
  const matches: { phrase: string; points: number }[] = [],
    seen = new Set<string>(),
    labels = new Set<string>();
  for (const [text, factor] of [
    [title, 2],
    [summary, 1],
  ] as const) {
    for (const sentence of text.split(/[.!?;,\n]/)) {
      const a = normalize(sentence).split(" ");
      let covered = 0;
      for (let i = 0; i < a.length; i++) {
        for (let n = Math.min(6, a.length - i); n; n--) {
          const k = a.slice(i, i + n).join(" "),
            topic = vocabulary.get(k);
          if (topic) labels.add(topic);
          const item = dictionary.get(k);
          if (!item || i < covered) continue;
          covered = i + n;
          labels.add(item.topic);
          const event = /инфляция замедлилась|замедление инфляции/.test(item.phrase)
            ? "disinflation"
            : item.phrase;
          if (!seen.has(event)) {
            seen.add(event);
            matches.push({
              phrase: item.phrase,
              points: item.weight * factor * (["не", "нет", "без"].includes(a[i - 1]) ? -1 : 1),
            });
          }
        }
      }
    }
  }
  const score = matches.reduce((v, x) => v + x.points, 0);
  const sentiment: "pos" | "neg" | "neu" = score >= 3 ? "pos" : score <= -3 ? "neg" : "neu";
  return { version: sentimentVersion, matches, score, sentiment, topics: [...labels] };
}
export const scoreSentiment = (t: string, s = "") => analyze(t, s).sentiment;
export function isFinancialNews(t: string, s = "") {
  const text = t + " " + s;
  if (
    /обстрел|ракетн|ранен|погиб|беспилотник/i.test(text) &&
    !/банк|рубл|акци[яию]|инфляц|бюджет/i.test(text)
  )
    return false;
  return (
    analyze(t, s).topics.length > 0 ||
    /банковск|финанс|инвест|биржев|кредит|экономич|вклад|ипотек|налог|рубл/i.test(text)
  );
}
export function mood(items: { sentiment: string }[]) {
  if (!items.length) return null;
  const pos = items.filter((n) => n.sentiment === "pos").length,
    neg = items.filter((n) => n.sentiment === "neg").length;
  const index = (100 * (pos - neg)) / items.length;
  return {
    pos,
    neg,
    neu: items.length - pos - neg,
    index,
    label:
      index <= -60
        ? "Резко негативный"
        : index <= -20
          ? "Негативный"
          : index < 20
            ? "Нейтральный"
            : index < 60
              ? "Позитивный"
              : "Резко позитивный",
  };
}
