import { getSql, type Sql } from "@/lib/db";

const CLASSIFIER_VERSION = "rules-v2";
const MAX_ATTEMPTS = 3;

type NewsCandidate = {
  id: number;
  title: string;
  summary: string | null;
  text_hash: string;
};

type CategoryRule = {
  id: string;
  patterns: RegExp[];
  strongPatterns?: RegExp[];
};

export type ClassifiedLabel = {
  categoryId: string;
  confidence: number;
};

const RULES: CategoryRule[] = [
  {
    id: "banks",
    patterns: [
      /банк\w*/iu,
      /банковск\w*/iu,
      /кредитн\w+ организац\w*/iu,
      /банковск\w+ сектор\w*/iu,
    ],
  },
  {
    id: "central-bank",
    patterns: [
      /центральн\w+ банк\w*/iu,
      /банк россии/iu,
      /ключев\w+ ставк\w*/iu,
      /денежно-кредитн\w*/iu,
      /совет директоров цб/iu,
      /регулятор\w*/iu,
    ],
    // Точные маркеры позволяют классифицировать короткие новости о ЦБ.
    strongPatterns: [
      /\bцб\b/iu,
      /банк россии/iu,
      /ключев\w+ ставк\w*/iu,
      /денежно-кредитн\w*/iu,
      /совет директоров цб/iu,
    ],
  },
  {
    id: "markets",
    patterns: [
      /мосбирж\w*/iu,
      /бирж\w*/iu,
      /котиров\w*/iu,
      /фондов\w+ рынок/iu,
      /индекс\w*/iu,
      /акци\w*/iu,
      /облигац\w*/iu,
      /торгов\w+ на рынк\w*/iu,
    ],
  },
  {
    id: "macroeconomics",
    patterns: [
      /инфляц\w*/iu,
      /валов\w+ внутренн\w+ продукт/iu,
      /\bввп\b/iu,
      /безработиц\w*/iu,
      /экономик\w*/iu,
      /государственн\w+ бюджет/iu,
      /бюджетн\w+ дефицит/iu,
      /промышленн\w+ производств\w*/iu,
      /рост цен/iu,
    ],
  },
  {
    id: "credit",
    patterns: [
      /ипотек\w*/iu,
      /кредит\w*/iu,
      /займ\w*/iu,
      /заемщик\w*/iu,
      /заёмщик\w*/iu,
      /долгов\w+ нагрузк\w*/iu,
      /потребительск\w+ кредит\w*/iu,
    ],
  },
  {
    id: "savings",
    patterns: [
      /вклад\w*/iu,
      /депозит\w*/iu,
      /накопительн\w+ счет\w*/iu,
      /накопительн\w+ сч[её]т\w*/iu,
      /сбережени\w*/iu,
      /процентн\w+ доход\w*/iu,
    ],
  },
  {
    id: "investments",
    patterns: [
      /инвестиц\w*/iu,
      /инвестор\w*/iu,
      /инвестиционн\w*/iu,
      /паев\w+ фонд\w*/iu,
      /дивиденд\w*/iu,
      /\bipo\b/iu,
      /портфел\w+ инвестиц\w*/iu,
    ],
  },
  {
    id: "fintech",
    patterns: [
      /финтех\w*/iu,
      /финансов\w+ технолог\w*/iu,
      /цифров\w+ рубл\w*/iu,
      /систем\w+ быстрых платеж\w*/iu,
      /\bсбп\b/iu,
      /платежн\w+ сервис\w*/iu,
      /блокчейн\w*/iu,
      /криптовалют\w*/iu,
      /искусственн\w+ интеллект\w*/iu,
    ],
  },
  {
    id: "international-finance",
    patterns: [
      /международн\w+ финанс\w*/iu,
      /международн\w+ рынк\w*/iu,
      /валютн\w+ рынок/iu,
      /доллар\w*/iu,
      /евро\w*/iu,
      /юан\w*/iu,
      /санкци\w*/iu,
      /экспорт\w*/iu,
      /импорт\w*/iu,
      /\bфрс\b/iu,
      /федеральн\w+ резервн\w+ систем\w*/iu,
    ],
  },
];

function normalizeText(value: string): string {
  return value
    .toLocaleLowerCase("ru-RU")
    .replace(/ё/g, "е")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classifyNews(
  title: string,
  summary: string | null,
): ClassifiedLabel[] {
  const text = normalizeText(`${title} ${summary ?? ""}`);

  if (!text) return [];

  const labels: ClassifiedLabel[] = [];

  for (const rule of RULES) {
    let score = 0;

    for (const pattern of rule.patterns) {
      if (pattern.test(text)) score += 1;
    }

    const strongMatch =
      rule.strongPatterns?.some((pattern) => pattern.test(text)) ?? false;

    // Слабые общие совпадения требуют минимум двух маркеров.
    // Точный сильный маркер может классифицировать новость самостоятельно.
    if (!strongMatch && score < 2) continue;

    // Эвристическая оценка, не вероятность ML-модели.
    const confidence = strongMatch
      ? Math.max(0.82, Math.min(0.95, 0.5 + score * 0.08))
      : Math.min(0.95, 0.5 + score * 0.08);

    labels.push({
      categoryId: rule.id,
      confidence: Number(confidence.toFixed(4)),
    });
  }

  return labels.sort((a, b) => b.confidence - a.confidence);
}

export type ClassificationBatchResult = {
  claimed: number;
  processed: number;
  failed: number;
  labeled: number;
};

export async function classifyNewsBatch(
  batchSize = 50,
): Promise<ClassificationBatchResult> {
  const sql = await getSql();

  const limit = Math.max(1, Math.min(200, Math.floor(batchSize)));

  // Забираем новые новости, изменившиеся тексты и записи,
  // которым требуется повторная обработка.
  const candidates = await claimBatch(sql, limit);

  let processed = 0;
  let failed = 0;
  let labeled = 0;

  for (const news of candidates) {
    try {
      const labels = classifyNews(news.title, news.summary);

      await sql.transaction(async (tx) => {
        await tx.query(
          "delete from news_classification_labels where news_id = $1",
          [news.id],
        );

        for (const label of labels) {
          await tx.query(
            `insert into news_classification_labels
              (news_id, category_id, confidence)
             values ($1, $2, $3)
             on conflict (news_id, category_id)
             do update set confidence = excluded.confidence`,
            [news.id, label.categoryId, label.confidence],
          );
        }

        await tx.query(
          `update news_classifications
           set status = 'completed',
               error = null,
               locked_at = null,
               processed_at = now(),
               updated_at = now()
           where news_id = $1`,
          [news.id],
        );
      });

      processed += 1;
      labeled += labels.length;
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 2000);

      await sql.query(
        `update news_classifications
         set status = 'failed',
             error = $2,
             locked_at = null,
             updated_at = now()
         where news_id = $1`,
        [news.id, message],
      );

      failed += 1;
    }
  }

  return {
    claimed: candidates.length,
    processed,
    failed,
    labeled,
  };
}

async function claimBatch(
  sql: Sql,
  limit: number,
): Promise<NewsCandidate[]> {
  return sql.transaction(async (tx) => {
    const candidates = await tx.query<NewsCandidate>(
      `select
         n.id,
         n.title,
         n.summary,
         md5(coalesce(n.title, '') || chr(10) || coalesce(n.summary, '')) as text_hash
       from news_items n
       left join news_classifications c on c.news_id = n.id
       where
         c.news_id is null
         or c.text_hash is distinct from
           md5(coalesce(n.title, '') || chr(10) || coalesce(n.summary, ''))
         or c.classifier_version is distinct from $1
         or (c.status = 'failed' and c.attempts < $2)
         or (
           c.status = 'processing'
           and c.updated_at < now() - interval '10 minutes'
         )
       order by n.published_at desc nulls last, n.id desc
       limit $3
       for update of n skip locked`,
      [CLASSIFIER_VERSION, MAX_ATTEMPTS, limit],
    );

    for (const news of candidates) {
      await tx.query(
        `insert into news_classifications (
           news_id,
           text_hash,
           classifier_version,
           status,
           attempts,
           error,
           locked_at,
           processed_at,
           updated_at
         )
         values ($1, $2, $3, 'processing', 1, null, now(), null, now())
         on conflict (news_id) do update set
           text_hash = excluded.text_hash,
           classifier_version = excluded.classifier_version,
           status = 'processing',
           attempts = case
             when news_classifications.text_hash is distinct from excluded.text_hash
               or news_classifications.classifier_version is distinct from excluded.classifier_version
             then 1
             else news_classifications.attempts + 1
           end,
           error = null,
           locked_at = now(),
           processed_at = null,
           updated_at = now()`,
        [news.id, news.text_hash, CLASSIFIER_VERSION],
      );
    }

    return candidates;
  });
}
