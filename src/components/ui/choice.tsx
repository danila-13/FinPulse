import {
  Children,
  isValidElement,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type ComponentProps,
  type ChangeEvent,
} from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";
type Item = { value: string; label: string; disabled?: boolean; group?: string };
function flatten(nodes: ReactNode, group = ""): Item[] {
  return Children.toArray(nodes).flatMap((n) => {
    if (
      !isValidElement<{
        value?: unknown;
        label?: string;
        disabled?: boolean;
        children?: ReactNode;
      }>(n)
    )
      return [];
    const p = n.props;
    if (n.type !== "option") return flatten(p.children, p.label || group);
    const label = Children.toArray(p.children).join("");
    return [{ value: String(p.value ?? label), label, disabled: p.disabled, group }];
  });
}
export function Choice({
  children,
  onChange,
  name,
  value,
  defaultValue,
  className,
  disabled,
  ...rest
}: ComponentProps<"select">) {
  const [local, set] = useState(String(defaultValue ?? "")),
    [open, show] = useState(false),
    [text, search] = useState(""),
    [index, focus] = useState(0);
  const id = useId(),
    button = useRef<HTMLButtonElement>(null),
    panel = useRef<HTMLDivElement>(null),
    searchBox = useRef<HTMLInputElement>(null);
  const options = flatten(children),
    item = options.find((x) => x.value === String(value ?? local)) ?? options[0];
  const list = options.filter((x) =>
    (x.label + " " + x.group).toLowerCase().includes(text.trim().toLowerCase()),
  );
  function close(restore = true) {
    show(false);
    search("");
    if (restore) button.current?.focus();
  }
  function pick(o?: Item) {
    if (!o || o.disabled) return;
    set(o.value);
    const target = { name, value: o.value };
    onChange?.({ target, currentTarget: target } as ChangeEvent<HTMLSelectElement>);
    close();
  }
  useEffect(() => {
    if (!open) return;
    const position = () => {
      const b = button.current?.getBoundingClientRect(),
        p = panel.current;
      if (!b || !p) return;
      const width = Math.min(innerWidth - 20, Math.max(b.width, 250)),
        below = innerHeight - b.bottom - 12,
        above = b.top - 12,
        up = below < 260 && above > below;
      Object.assign(p.style, {
        left: Math.max(10, Math.min(innerWidth - width - 10, b.left)) + "px",
        width: width + "px",
        top: up ? "auto" : b.bottom + 5 + "px",
        bottom: up ? innerHeight - b.top + 5 + "px" : "auto",
        maxHeight: Math.max(100, Math.min(400, up ? above : below)) + "px",
      });
    };
    position();
    searchBox.current?.focus({ preventScroll: true });
    const outside = (e: Event) => {
      if (!panel.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node))
        close(false);
    };
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open]);
  useEffect(() => {
    if (open) document.getElementById(id + "-" + index)?.scrollIntoView({ block: "nearest" });
  }, [index, open]);
  return (
    <>
      {name && <input type="hidden" name={name} value={item?.value ?? ""} />}
      <button
        type="button"
        id={rest.id}
        ref={button}
        aria-label={rest["aria-label"]}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        className={className + " fp-choice"}
        onClick={() => {
          focus(Math.max(0, options.indexOf(item)));
          show(!open);
        }}
        onKeyDown={(e) => {
          if (e.key.startsWith("Arrow")) {
            e.preventDefault();
            show(true);
            focus(Math.max(0, options.indexOf(item)));
          }
        }}
      >
        <span>{item?.label || "Выбрать"}</span>
        <ChevronDown size={16} />
      </button>
      {open &&
        createPortal(
          <div
            className="fp-menu"
            ref={panel}
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
            }}
            onKeyDown={(e) => {
              if (e.key === "Tab") {
                close();
                return;
              }
              if (e.key === "Escape") {
                e.preventDefault();
                close();
              }
              if (e.key === "Enter") {
                e.preventDefault();
                pick(list[index]);
              }
              if (["ArrowUp", "ArrowDown"].includes(e.key)) {
                e.preventDefault();
                focus((index + (e.key === "ArrowUp" ? -1 : 1) + list.length) % (list.length || 1));
              }
            }}
          >
            <input
              ref={searchBox}
              className="px-3 py-2 m-1 rounded-xl bg-elevated"
              role="combobox"
              aria-label="Поиск в списке"
              aria-controls={id}
              aria-expanded
              aria-activedescendant={list[index] ? id + "-" + index : undefined}
              placeholder="Поиск"
              value={text}
              onChange={(e) => {
                search(e.target.value);
                focus(0);
              }}
            />
            <div id={id} role="listbox" aria-label="Варианты" className="overflow-y-auto">
              {!list.length && <p className="p-3 text-muted">Ничего не найдено</p>}
              {list.map((o, i) => (
                <div key={i}>
                  {o.group && o.group !== list[i - 1]?.group && (
                    <p className="px-3 pt-2 text-xs text-muted">{o.group}</p>
                  )}
                  <button
                    id={id + "-" + i}
                    type="button"
                    disabled={o.disabled}
                    tabIndex={-1}
                    role="option"
                    aria-selected={o.value === item?.value}
                    data-active={index === i}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => pick(o)}
                  >
                    {o.label}
                    {o.value === item?.value && <Check size={16} />}
                  </button>
                </div>
              ))}
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
