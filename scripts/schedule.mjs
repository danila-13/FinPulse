export function slot(cadence, now = Date.now(), time = "03:00") {
  if (cadence === "quarter") return Math.floor(now / 900000) * 900000;
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error("Expected HH:mm");
  const [h, m] = time.split(":").map(Number);
  const d = new Date(now + 10800000);
  if (d.setUTCHours(h, m, 0, 0) > now + 10800000) d.setUTCDate(d.getUTCDate() - 1);
  if (cadence === "weekly") d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  if (cadence === "monthly") d.setUTCDate(1);
  return d.getTime() - 10800000;
}
export function due(job, at, now) {
  return (
    job.status === "running" ||
    Boolean(job.requested_at) ||
    !job.slot ||
    +job.slot < at ||
    (job.status !== "ok" && job.attempts < 3 && (!job.retry_at || +job.retry_at <= now))
  );
}
