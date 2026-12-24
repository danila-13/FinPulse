import { useId, useState, useRef, useEffect } from "react";
import { findBanks, normalizeBank } from "@/lib/finpulse/bank-search";
import type { Dashboard } from "@/lib/finpulse/types";

export function BankPicker({
  data,
  options,
  value,
  onChange,
}: {
  data: Dashboard;
  options: [string, string][];
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId(),
    input = useRef<HTMLInputElement>(null);
  const [text, set] = useState(""),
    [open, show] = useState(false),
    [active, focus] = useState(-1);
  const [up, flip] = useState(false);
  useEffect(() => {
    if (!open) return;
    function adjust() {
      const rect = input.current?.getBoundingClientRect();
      if (rect) flip(rect.top > (window.visualViewport?.height ?? innerHeight) * 0.5);
    }
    adjust();
    window.addEventListener("scroll", adjust, true);
    window.visualViewport?.addEventListener("resize", adjust);
    return () => {
      window.removeEventListener("scroll", adjust, true);
      window.visualViewport?.removeEventListener("resize", adjust);
    };
  }, [open]);
  const q = normalizeBank(text);
  const found = findBanks(data.directory, text);
  const visible = options
    .flatMap(([key, name]) => {
      const rank = found.findIndex(
        ({ bank: b }) =>
          b.id === key ||
          (key === name &&
            [b.name, b.short, ...b.aliases].some(
              (v) => v && normalizeBank(v) === normalizeBank(name),
            )),
      );
      if (q && rank < 0 && !normalizeBank(name).includes(q)) return [];
      return [{ key, name, rank: rank < 0 ? 999 : rank }];
    })
    .sort((a, b) => a.rank - b.rank || a.name.localeCompare(b.name, "ru"));
  const items = q ? visible : [{ key: "", name: "Все банки" }, ...visible];
  function pick(key: string) {
    onChange(key);
    set("");
    focus(-1);
    show(false);
  }
  useEffect(() => {
    if (open && active >= 0)
      document.getElementById(id + active)?.scrollIntoView({ block: "nearest" });
  }, [active, id, open]);
  return (
    <div
      className="relative min-w-0"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          show(false);
          set("");
          focus(-1);
        }
      }}
    >
      <label htmlFor={id}>Банк</label>
      <div className="fp-bank flex items-center rounded-xl bg-elevated text-fg">
        <input
          ref={input}
          id={id}
          role="combobox"
          aria-controls={id + "list"}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-activedescendant={open && items[active] ? id + active : undefined}
          className="min-w-0 w-full h-11 px-3 text-base"
          autoComplete="off"
          placeholder={value ? options.find((o) => o[0] === value)?.[1] : "Все банки"}
          value={open ? text : (options.find((o) => o[0] === value)?.[1] ?? "")}
          onFocus={() => show(true)}
          onClick={() => show(true)}
          onChange={(e) => {
            set(e.target.value);
            show(true);
            focus(-1);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              set("");
              focus(-1);
              show(false);

              return;
            }
            if (e.key === "Enter" && open) {
              e.preventDefault();
              const o = items[Math.max(active, 0)];
              if (o) pick(o.key);
            }
            if ((e.key === "ArrowDown" || e.key === "ArrowUp") && items.length) {
              e.preventDefault();
              show(true);
              focus(
                e.key === "ArrowDown"
                  ? (active + 1) % items.length
                  : active <= 0
                    ? items.length - 1
                    : active - 1,
              );
            }
          }}
        />
        <button
          type="button"
          className="w-11 shrink-0 h-11"
          aria-label={value || text ? "Очистить банк" : "Показать банки"}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => (value || text ? pick("") : (show(true), input.current?.focus()))}
        >
          {value || text ? "×" : "⌄"}
        </button>
      </div>
      {open && (
        <div
          id={id + "list"}
          role="listbox"
          style={up ? { bottom: 48 } : { top: "100%" }}
          className="fp-bank-menu absolute z-30 inset-x-0 max-h-[42vh] overflow-y-auto rounded-xl border border-muted/30 bg-surface shadow-xl"
        >
          {!items.length && (
            <p className="p-3 text-sm">Банк не найден. Попробуйте другое написание</p>
          )}
          {items.map(({ key, name }, i) => (
            <button
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={value === key}
              key={key}
              id={id + i}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(key)}
              className={
                "block w-full text-left min-h-11 px-3 py-2 text-sm hover:bg-elevated " +
                (active === i ? "bg-elevated text-accent" : "")
              }
            >
              {value === key ? "✓ " : ""}
              {name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
