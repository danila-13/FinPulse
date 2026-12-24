import { useEffect, useRef, useState } from "react";
import type { Dashboard } from "@/lib/finpulse/types";
import { findBanks, normalizeBank } from "@/lib/finpulse/bank-search";
function Highlight({ text, q }: { text: string; q: string }) {
  const query = normalizeBank(q),
    start = normalizeBank(text).indexOf(query);
  const positions = [...text].flatMap((ch, i) => (normalizeBank(ch) ? [i] : []));
  if (start < 0 || !query) return <>{text}</>;
  const a = positions[start],
    b = positions[start + query.length - 1] + 1;
  return (
    <>
      {text.slice(0, a)}
      <mark className="rounded bg-accent/20 text-accent">{text.slice(a, b)}</mark>
      {text.slice(b)}
    </>
  );
}
export function BankSearch({ data, onSearch }: { data: Dashboard; onSearch: (q: string) => void }) {
  const [value, set] = useState(""),
    [query, commit] = useState(""),
    [open, show] = useState(false),
    [active, select] = useState(-1),
    [online, network] = useState(true);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const update = () => network(navigator.onLine);
    const close = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) show(false);
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    document.addEventListener("pointerdown", close);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      document.removeEventListener("pointerdown", close);
    };
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      commit(value);
      onSearch(value);
    }, 180);
    return () => clearTimeout(timer);
  }, [value, onSearch]);
  useEffect(() => {
    if (active >= 0)
      document.getElementById("choice-" + active)?.scrollIntoView({ block: "nearest" });
  }, [active]);
  const pending = value !== query,
    visible = open && !!value.trim();
  const matches = pending ? [] : findBanks(data.directory, query).slice(0, 10);
  return (
    <div
      ref={root}
      className="relative z-20"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <input
        aria-label="Поиск банка"
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={visible}
        aria-controls="bank-choices"
        aria-activedescendant={active >= 0 ? "choice-" + active : undefined}
        className="w-full rounded-xl border border-muted/30 bg-elevated px-4 py-3 text-base focus:border-accent focus:outline-none"
        placeholder="Название банка или номер ЦБ"
        value={value}
        autoComplete="off"
        onChange={(e) => {
          set(e.target.value);
          show(true);
          select(-1);
        }}
        onFocus={() => show(true)}
        onClick={() => show(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            show(false);
            select(-1);
          }
          if (!matches.length) return;
          if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            show(true);
            select(
              e.key === "ArrowDown"
                ? (active + 1) % matches.length
                : active <= 0
                  ? matches.length - 1
                  : active - 1,
            );
          }
          if (e.key === "Enter" && visible) {
            e.preventDefault();
            location.assign("/rating?bank=" + matches[Math.max(0, active)].bank.id);
          }
        }}
      />
      {!online && <p role="status">Нет соединения. Поиск по загруженному справочнику.</p>}
      {!data.directory.some((x) => x.status === "Действующая") && (
        <p role="alert">Не удалось загрузить справочник банков.</p>
      )}
      {visible && (
        <div
          role="listbox"
          id="bank-choices"
          aria-label="Найденные банки"
          className="absolute inset-x-0 top-full mt-1 max-h-[44vh] overflow-y-auto rounded-xl border border-muted/30 bg-surface p-1 shadow-xl"
        >
          {pending ? (
            <p className="p-3">Поиск…</p>
          ) : !matches.length ? (
            <p className="p-3">
              Банк не найден. Проверьте название или попробуйте другое написание
            </p>
          ) : (
            matches.map(({ bank: b, match }, i) => (
              <a
                role="option"
                aria-selected={i === active}
                key={b.id}
                id={"choice-" + i}
                href={"/rating?bank=" + b.id}
                className={
                  "block rounded-lg p-3 hover:bg-elevated " + (active === i ? "bg-accent/15" : "")
                }
              >
                <strong>
                  <Highlight text={b.name} q={query} />
                </strong>
                {match !== b.name && match !== b.reg && (
                  <span className="ml-2 text-sm">
                    <Highlight text={match} q={query} />
                  </span>
                )}
                <span className="block text-xs text-muted">
                  № <Highlight text={b.reg!} q={query} /> · Лицензия действует ·{" "}
                  {data.profiles[b.id]?.reports.length
                    ? "Есть отчётность"
                    : b.gross
                      ? "Есть активы"
                      : "Нет отчётности"}
                </span>
              </a>
            ))
          )}
        </div>
      )}
    </div>
  );
}
