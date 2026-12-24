import { sourceLabel, formatWhen, cleanHtml } from "@/lib/finpulse/format";
import type { NewsItem } from "@/lib/finpulse/types";
import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";

export function NewsCard({ item }: { item: NewsItem }) {
  const tone = item.sentiment === "pos" ? "up" : item.sentiment === "neg" ? "down" : "neutral";
  const label = item.sentiment === "pos" ? "позитив" : item.sentiment === "neg" ? "негатив" : "нейтр.";
  const inner = (
    <>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wider text-faint">
          {sourceLabel(item.sourceId)}
        </span>
        <Badge tone={tone}>{label}</Badge>
      </div>
      <h3 className="text-sm font-medium leading-snug text-pretty text-fg">{cleanHtml(item.title)}</h3>
      {item.summary ? (
        <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-pretty text-muted">
          {cleanHtml(item.summary)}
        </p>
      ) : null}
      {item.categories.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1">
          {item.categories.map((category) => (
            <span
              key={category.id}
              className="rounded-full bg-elevated px-2 py-1 text-[10px] text-muted"
            >
              {category.title}
            </span>
          ))}
        </div>
      ) : null}
      <p className="mt-2 text-[11px] text-faint">{formatWhen(item.publishedAt)}</p>
    </>
  );
  if (item.url && /^https?:\/\//i.test(item.url)) {
    return (
      <a
        href={item.url}
        target="_blank"
        rel="noreferrer"
        className={cn(
          "block rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)] transition-colors duration-[var(--motion-quick)] hover:bg-elevated",
        )}
      >
        {inner}
      </a>
    );
  }
  return <article className="rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]">{inner}</article>;
}
