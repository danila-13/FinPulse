import { formatPct, formatPrice, sourceLabel } from "@/lib/finpulse/format";
import type { HistoryPoint, Quote } from "@/lib/finpulse/types";
import { cn } from "@/lib/utils";
import { Star } from "lucide-react";
import type { MouseEvent } from "react";
import { Sparkline } from "./sparkline";

export function QuoteRow({
  quote,
  history,
  onClick,
  active,
  watched,
  onToggleWatch,
}: {
  quote: Quote;
  history?: HistoryPoint[];
  onClick?: () => void;
  active?: boolean;
  watched?: boolean;
  onToggleWatch?: (symbol: string) => void;
}) {
  const up = (quote.changePct ?? 0) >= 0;
  function star(e: MouseEvent) {
    e.stopPropagation();
    onToggleWatch?.(quote.symbol);
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors duration-[var(--motion-quick)]",
        active ? "bg-elevated" : "hover:bg-elevated/70",
      )}
    >
      {onToggleWatch ? (
        <span
          role="button"
          aria-label={watched ? "Убрать из избранного" : "В избранное"}
          onClick={star}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-faint hover:text-accent"
        >
          <Star className={cn("size-4", watched && "fill-accent text-accent")} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline gap-2">
          <span className="font-mono text-sm font-medium tabular-nums text-fg">{quote.symbol}</span>
          <span className="truncate text-xs text-muted">{quote.name}</span>
        </div>
        <div className="mt-0.5 text-[11px] text-faint">{sourceLabel(quote.sourceId)}</div>
      </div>
      {history && history.length > 2 ? (
        <Sparkline data={history.map((h) => h.price)} />
      ) : null}
      <div className="text-right">
        <div className="font-mono text-sm tabular-nums text-fg">
          {formatPrice(quote.price, quote.currency)}
        </div>
        <div className={cn("font-mono text-xs tabular-nums", up ? "text-accent" : "text-down")}>
          {formatPct(quote.changePct)}
        </div>
      </div>
    </button>
  );
}
