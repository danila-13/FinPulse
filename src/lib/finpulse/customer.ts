import { z } from "zod";
export const criteria = [
  "Обслуживание",
  "Решение проблем",
  "Приложение",
  "Поддержка",
  "Прозрачность условий",
  "Общее впечатление",
];
export const reasons = [
  "Спам",
  "Оскорбление",
  "Персональные данные",
  "Недостоверная информация",
] as const;
const id = z.string().min(1).max(100);
const version = z.object({ id, revision: z.number().int().positive() });
export const command = z.discriminatedUnion("action", [
  z.object({ action: z.literal("mine"), bank: id }),
  z.object({
    action: z.literal("submit"),
    bank: id,
    revision: z.number().int().min(0),
    stars: z.array(z.number().int().min(1).max(5)).length(6),
    body: z
      .string()
      .trim()
      .max(400)
      .regex(/^[а-яА-ЯёЁ .,!?—-]*$/),
  }),
  version.extend({ action: z.literal("flag"), reason: z.enum(reasons) }),
  version.extend({ action: z.enum(["approve", "remove", "dismiss"]) }),
  z.object({ action: z.literal("confirm"), id }),
  z.object({ action: z.literal("source"), id, paused: z.boolean() }),
  z.object({ action: z.literal("admin") }),
]);
export type Command = z.infer<typeof command>;
export type Vote = { stars: number[]; published: string; bank: string; user: string };
export function pilotN(rows: Vote[], key: string, now: number) {
  const unique = new Map<string, Vote>();
  for (const r of rows) {
    const age = (now - Date.parse(r.published)) / 86400000;
    if (
      !(age >= 0 && age <= 365) ||
      r.stars.length !== 6 ||
      !r.stars.every((v) => Number.isInteger(v) && v >= 1 && v <= 5)
    )
      continue;
    const k = r.bank + "|" + r.user;
    if (!unique.has(k) || Date.parse(unique.get(k)!.published) < Date.parse(r.published))
      unique.set(k, r);
  }
  const sample = [...unique.values()].map((r) => ({
    ...r,
    w: 2 ** (-(now - Date.parse(r.published)) / 86400000 / 90),
    x: (r.stars.reduce((s, v) => s + v - 1, 0) * 100) / 24,
  }));
  const own = sample.filter((r) => r.bank === key);
  const total = (a: typeof sample) => a.reduce((s, v) => s + v.w, 0);
  const sum = (a: typeof sample) => a.reduce((s, v) => s + v.w * v.x, 0);
  if (
    own.length < 30 ||
    total(own) < 10 ||
    sample.length < 100 ||
    new Set(sample.map((v) => v.bank)).size < 5
  )
    return null;
  return (
    Math.round((100 * (sum(own) + (10 * sum(sample)) / total(sample))) / (total(own) + 10)) / 100
  );
}
export function distribution(stars: number[][]) {
  const categories = criteria.map((_, i) =>
    stars.length ? stars.reduce((s, x) => s + x[i], 0) / stars.length : null,
  );
  return {
    count: stars.length,
    categories,
    mean: stars.length ? categories.reduce<number>((s, v) => s + v!, 0) / 6 : null,
    histogram: [1, 2, 3, 4, 5].map((v) => stars.filter((r) => r[5] === v).length),
  };
}
