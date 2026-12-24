import { cn } from "@/lib/utils";

export function Sparkline({
  data,
  className,
}: {
  data: number[];
  className?: string;
}) {
  if (data.length < 2) {
    return <div className={cn("h-8 w-16", className)} />;
  }
  const min = Math.min(...data);
  const max = Math.max(...data);
  const span = max - min || 1;
  const pts = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * 100;
      const y = 26 - ((v - min) / span) * 24;
      return `${x},${y}`;
    })
    .join(" ");
  const up = data[data.length - 1] >= data[0];
  return (
    <svg viewBox="0 0 100 28" className={cn("h-8 w-[4.5rem]", className)} aria-hidden="true">
      <polyline
        fill="none"
        points={pts}
        className={up ? "stroke-accent" : "stroke-down"}
        strokeWidth="1.7"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </svg>
  );
}
