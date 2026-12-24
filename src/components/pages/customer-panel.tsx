import {Choice} from "@/components/ui/choice"
import { useState, useEffect } from "react";
import { authClient, signOut } from "@/lib/auth/client";
import { criteria, reasons, type Command } from "@/lib/finpulse/customer";
import { publicReviews, reviewAction } from "@/lib/finpulse/reviews";
type Result = Awaited<ReturnType<typeof reviewAction>>;
const button = "min-h-11 rounded-xl bg-accent/15 px-3 text-accent hover:bg-accent/25";
const field = "w-full rounded-xl bg-surface p-3";
const line = "space-y-2 border-t border-muted/25 py-3 break-words";
export function Login() {
  const [create, toggle] = useState(false),
    [note, say] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        const input = { email: String(f.get("email")), password: String(f.get("pass")) };
        say("Подождите…");
        try {
          const r = create
            ? await authClient.signUp.email({ ...input, name: "Участник" })
            : await authClient.signIn.email(input);
          if (r.error) throw Error();
          location.reload();
        } catch {
          say("Войти или зарегистрироваться не удалось. Проверьте данные.");
        }
      }}
    >
      <p>
        Учётная запись FinPulse. Используйте отдельный пароль. Для публикации отзывов требуется подтверждение аккаунта.
      </p>
      <input
        name="email"
        className={field}
        type="email"
        placeholder="Электронная почта"
        autoComplete="email"
        required
      />
      <input
        name="pass"
        className={field}
        type="password"
        minLength={8}
        maxLength={128}
        placeholder="Пароль FinPulse · от 8 символов"
        autoComplete={create ? "new-password" : "current-password"}
        required
      />
      <button className={button}>{create ? "Зарегистрироваться" : "Войти"}</button>
      <button type="button" className="ml-3 text-accent" onClick={() => toggle(!create)}>
        {create ? "Уже есть аккаунт" : "Регистрация"}
      </button>
      <p role="status">{note}</p>
    </form>
  );
}
function Admin({
  data,
  run,
}: {
  data: Extract<Result, { kind: "admin" }>["data"];
  run: (c: Command) => void;
}) {
  return (
    <section className="space-y-2">
      <h3 className="font-semibold">Администрирование</h3>
      <p>
        Ожидают проверки · {data.reviews.filter((r) => r.status === "pending").length} · Жалоб ·{" "}
        {data.flags.length}
      </p>
      <details>
        <summary className="py-2">Подтверждение аккаунтов</summary>
        <p>Подтверждайте только после независимой проверки владельца адреса.</p>
        {data.pending.map((u) => (
          <div className={line} key={u.id}>
            {u.email}{" "}
            <button className={button} onClick={() => run({ action: "confirm", id: u.id })}>
              Подтвердить
            </button>
          </div>
        ))}
      </details>
      {data.reviews.map((r) => {
        const ref = { id: r.id, revision: r.revision };
        const flags = data.flags.filter((f) => f.id === r.id);
        return (
          <div className={line} key={r.id}>
            <b>
              {r.name} · {r.status === "pending" ? "На проверке" : "Опубликован"}
            </b>
            <p>
              {r.stars.join(" / ")} · {r.body}
            </p>
            {flags.length > 0 && <p>Жалобы · {flags.map((f) => f.reason).join(", ")}</p>}
            <div className="flex flex-wrap gap-2">
              {r.status === "pending" && (
                <button className={button} onClick={() => run({ ...ref, action: "approve" })}>
                  Опубликовать
                </button>
              )}
              <button
                className={button}
                onClick={() => {
                  if (confirm("Удалить текст и исключить оценку из статистики?"))
                    run({ ...ref, action: "remove" });
                }}
              >
                Удалить отзыв
              </button>
              {flags.length > 0 && (
                <button className={button} onClick={() => run({ ...ref, action: "dismiss" })}>
                  Отклонить жалобы
                </button>
              )}
            </div>
          </div>
        );
      })}
      <details>
        <summary className="py-2">Статистика за год</summary>
        {data.stats.map((x) => (
          <p key={x.name}>
            {x.name} · {x.count} · средняя {x.mean?.toFixed(2)} · экспериментальная N{" "}
            {x.pilot ?? "—"}
          </p>
        ))}
      </details>
      <details>
        <summary className="py-2">Источники RSS</summary>
        {data.sources.map((s) => (
          <div className={line} key={s.id}>
            {s.name}{" "}
            <button
              className={button}
              onClick={() => run({ action: "source", id: s.id, paused: !s.paused })}
            >
              {s.paused ? "Возобновить" : "Приостановить"}
            </button>
          </div>
        ))}
      </details>
      <details>
        <summary className="py-2">Журнал действий</summary>
        {data.log.map((x, i) => (
          <p key={i} className="text-xs break-all">
            {x.created} · {x.actor} · {x.action} · {x.target}
          </p>
        ))}
      </details>
    </section>
  );
}
export function CustomerPanel({ bank }: { bank: string }) {
  const session = authClient.useSession();
  const [stats, set] = useState<Awaited<ReturnType<typeof publicReviews>>>();
  const [mine, own] = useState<Extract<Result, { kind: "mine" }>>(),
    [admin, manage] = useState<Extract<Result, { kind: "admin" }>>();
  const [show, toggle] = useState(false),
    [note, say] = useState(""),
    [counter, refresh] = useState(0);
  const [stars, rate] = useState<number[]>(Array(6).fill(0)),
    [body, write] = useState("");
  const user = session.data?.user.id;
  useEffect(() => {
    let active = true;
    publicReviews({ data: bank })
      .then((x) => {
        if (active) set(x);
      })
      .catch(() => say("Отзывы временно недоступны"));
    if (user)
      reviewAction({ data: { action: "mine", bank } })
        .then((x) => {
          if (active && x.kind === "mine") {
            own(x);
            if (x.review) {
              rate(x.review.stars);
              write(x.review.body);
            }
          }
        })
        .catch(() => say("Не удалось получить статус аккаунта"));
    return () => {
      active = false;
    };
  }, [bank, user, counter]);
  async function run(c: Command) {
    try {
      const r = await reviewAction({ data: c });
      if (r.kind === "admin") {
        manage(r);
        return;
      }
      say(c.action === "submit" ? "Оценка отправлена на модерацию" : "Сохранено");
      if (c.action === "submit") toggle(false);
      refresh((x) => x + 1);
      if (admin) {
        const a = await reviewAction({ data: { action: "admin" } });
        if (a.kind === "admin") manage(a);
      }
    } catch {
      say("Действие недоступно. Проверьте права, версию отзыва и лимит отправок.");
    }
  }
  return (
    <section className="space-y-3 rounded-xl bg-elevated p-4">
      <h2 className="text-lg font-medium">Оценка клиентов</h2>
      {stats && (
        <>
          <p>
            Средняя · {stats.mean?.toFixed(2) ?? "—"} / 5 · Отзывов {stats.count}
          </p>
          <p className="text-xs text-muted">
            Последняя публикация · {stats.latest[0]?.published?.slice(0, 10) ?? "—"} · FinPulse
          </p>
          {!stats.count ? (
            <p>Пока недостаточно клиентских оценок для формирования рейтинга</p>
          ) : (
            <>
              <p>Общее впечатление</p>
              {stats.histogram.map((n, i) => (
                <div key={i} className="flex items-center gap-3">
                  <span>{i + 1} ★</span>
                  <progress
                    className="min-w-0 flex-1 accent-emerald-400"
                    max={stats.count}
                    value={n}
                  />
                  {n}
                </div>
              ))}
              {criteria.map((label, i) => (
                <p key={label}>
                  {label} · {stats.categories[i]?.toFixed(2)}
                </p>
              ))}
              <p>Показаны оценки после модерации. Методика N проходит проверку.</p>
              {stats.latest.map((r) => (
                <div className={line} key={r.id}>
                  {r.published?.slice(0, 10)} · {r.stars[5]} ★<p>{r.body}</p>
                  {mine?.confirmed && mine.review?.id !== r.id && (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        run({
                          action: "flag",
                          reason: new FormData(e.currentTarget).get(
                            "reason",
                          ) as (typeof reasons)[number],
                          id: r.id,
                          revision: r.revision,
                        });
                      }}
                    >
                      <Choice aria-label="Причина жалобы" name="reason" className={field}>
                        {reasons.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </Choice>
                      <button className={button}>Пожаловаться</button>
                    </form>
                  )}
                </div>
              ))}
            </>
          )}
        </>
      )}
      {mine?.review && (
        <p>
          Ваш отзыв ·{" "}
          {
            { approved: "опубликован", pending: "на модерации", removed: "удалён" }[
              mine.review.status
            ]
          }
        </p>
      )}
      <button className={button} onClick={() => toggle(!show)}>
        {show ? "Закрыть" : mine?.review ? "Изменить оценку" : "Оценить банк"}
      </button>
      {user && (
        <button
          className="ml-3 text-muted"
          onClick={() => signOut(location.pathname + location.search)}
        >
          Выйти
        </button>
      )}
      {show &&
        (!user ? (
          <Login />
        ) : !mine?.confirmed ? (
          <p>Ожидается подтверждение аккаунта администратором.</p>
        ) : (
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run({ action: "submit", stars, body, bank, revision: mine.review?.revision ?? 0 });
            }}
          >
            {criteria.map((label, i) => (
              <fieldset key={label}>
                <legend>{label}</legend>
                <div className="grid grid-cols-5 gap-1">
                  {[1, 2, 3, 4, 5].map((x) => (
                    <button
                      type="button"
                      aria-pressed={stars[i] === x}
                      className={
                        "min-h-11 rounded-lg " +
                        (stars[i] === x ? "bg-accent text-black" : "bg-surface")
                      }
                      key={x}
                      onClick={() => rate(stars.map((s, j) => (j === i ? x : s)))}
                    >
                      {x}
                    </button>
                  ))}
                </div>
              </fieldset>
            ))}
            <label>
              Отзыв по желанию. Только русские буквы и простая пунктуация. Не указывайте личные или
              банковские данные.
              <textarea
                className={field}
                value={body}
                onChange={(e) => write(e.target.value)}
                maxLength={400}
              />
            </label>
            <p className="text-xs">
              После изменения отзыв снова проходит модерацию. До пяти отправок за сутки.
            </p>
            <button
              disabled={stars.includes(0) || !/^[а-яА-ЯёЁ .,!?—-]*$/.test(body)}
              className={button + " disabled:opacity-40"}
            >
              Отправить оценку
            </button>
          </form>
        ))}
      <p role="status">{note}</p>
      {mine?.admin && (
        <button
          className={button}
          onClick={() => (admin ? manage(undefined) : run({ action: "admin" }))}
        >
          {admin ? "Закрыть управление" : "Управление"}
        </button>
      )}
      {admin && <Admin data={admin.data} run={run} />}
    </section>
  );
}
