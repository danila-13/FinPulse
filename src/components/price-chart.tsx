import { formatDay, formatPrice } from "@/lib/finpulse/format";
import type { HistoryPoint, Quote } from "@/lib/finpulse/types";
import { Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

export function PriceChart({ quote, history }: { quote: Quote; history: HistoryPoint[] }) {
  const up = (quote.changePct ?? 0) >= 0;
  const color = up ? "var(--color-accent)" : "var(--color-down)";
  const data = history.map((h) => ({ ...h, label: formatDay(h.asOf) }));
  return (
    <div className="rounded-2xl bg-surface p-4 shadow-[var(--shadow-border)]">
      <div className="mb-3 flex items-end justify-between gap-3">
        <div>
          <p className="text-xs text-muted">{quote.name}</p>
          <p className="font-mono text-xl font-medium tabular-nums text-fg">
            {formatPrice(quote.price, quote.currency)}
          </p>
        </div>
        <p className="text-xs text-faint">{history.length} точек истории</p>
      </div>
      <div className="h-44">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 6, right: 4, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id={`fill-${quote.symbol}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={color} stopOpacity={0.28} />
                <stop offset="100%" stopColor={color} stopOpacity={0} />
              </linearGradient>
            </defs>
            <XAxis
              dataKey="label"
              tick={{ fill: "var(--color-faint)", fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              minTickGap={28}
            />
            <YAxis
              domain={["auto", "auto"]}
              tick={{ fill: "var(--color-faint)", fontSize: 10 }}
              axisLine={false}
              tickLine={false}
              width={52}
              tickFormatter={(v) =>
                Number(v).toLocaleString("ru-RU", { maximumFractionDigits: 1 })
              }
            />
            <Tooltip
              contentStyle={{
                background: "var(--color-elevated)",
                border: "1px solid var(--color-border)",
                borderRadius: 12,
                color: "var(--color-fg)",
                fontSize: 12,
              }}
              formatter={(value) => [
                formatPrice(Number(value), quote.currency),
                quote.symbol,
              ]}
            />
            <Area
              type="monotone"
              dataKey="price"
              stroke={color}
              fill={`url(#fill-${quote.symbol})`}
              strokeWidth={1.8}
              isAnimationActive={false}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
