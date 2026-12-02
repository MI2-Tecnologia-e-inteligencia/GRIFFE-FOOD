import { operationalSignals, recurringHypothesis } from '../opening.mjs';

const clock = new Intl.DateTimeFormat('en', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

export function localClock(now) {
  const parts = Object.fromEntries(clock.formatToParts(now).map(({ type, value }) => [type, value]));
  return { date: [parts.year, parts.month, parts.day].join('-'), minute: +parts.hour * 60 + +parts.minute };
}

function offsetDate(date, days) {
  const day = new Date(date + 'T00:00:00Z');
  day.setUTCDate(day.getUTCDate() + days);
  return day.toISOString().slice(0, 10);
}

export async function missingChecks(db, now, days, brandId = null) {
  const today = localClock(now).date;
  const dates = Array.from({ length: days }, (_, i) => offsetDate(today, i - days));
  const { results } = await db.prepare(`SELECT b.id, b.name
    FROM brands b
    WHERE b.active=1 AND (? IS NULL OR b.id = ?) AND NOT EXISTS (
      SELECT 1 FROM opening_checks c
      WHERE c.brand_id = b.id AND c.business_date BETWEEN ? AND ?
    )
    ORDER BY b.name, b.id`).bind(brandId, brandId, dates[0], dates.at(-1)).all();
  return { dates, brands: results, status: 'sem_registro', impliesLateness: false };
}

function pending(answers) {
  return JSON.parse(answers).filter(item => item.answer === 'pending');
}

export async function runOpeningCycle(db, now) {
  const { date, minute } = localClock(now);
  const { results } = await db.prepare(`WITH ranked AS (
    SELECT brand_id, business_date, submitted_at, answers,
      ROW_NUMBER() OVER (
        PARTITION BY brand_id, business_date ORDER BY submitted_at DESC, rowid DESC
      ) AS position
    FROM opening_checks WHERE business_date BETWEEN ? AND ?
      AND brand_id IN (SELECT id FROM brands WHERE active=1)
  )
  SELECT r.brand_id, r.business_date, r.submitted_at, r.answers, s.deadline_minute
    FROM ranked r LEFT JOIN opening_schedule s
      ON s.brand_id = r.brand_id
      AND s.weekday = CAST(strftime('%w', r.business_date) AS INTEGER)
    WHERE r.position = 1
    ORDER BY r.business_date DESC`).bind(offsetDate(date, -14), date).all();
  const { results: schedule } = await db.prepare(`SELECT brand_id, deadline_minute
    FROM opening_schedule WHERE weekday = CAST(strftime('%w', ?) AS INTEGER)
      AND brand_id IN (SELECT id FROM brands WHERE active=1)`).bind(date).all();
  const current = new Map();
  const history = new Map();
  for (const row of results) {
    const entries = row.business_date === date ? current : history;
    if (entries === current) {
      current.set(row.brand_id, { pending: pending(row.answers) });
    } else if (row.deadline_minute !== null) {
      const previous = history.get(row.brand_id) ?? [];
      previous.push({
        deadline: row.deadline_minute,
        minute: localClock(new Date(row.submitted_at)).minute,
        pending: pending(row.answers),
      });
      history.set(row.brand_id, previous);
    }
  }
  const alerts = [];
  const add = (id, kind, message) => alerts.push({ id, kind, message });
  for (const [id, record] of current) {
    if (record.pending.some(item => item.critical)) add(id, 'critical', 'Há item crítico pendente.');
  }
  for (const { brand_id: id, deadline_minute: deadline } of schedule) {
    if (current.has(id)) continue;
    const comparable = (history.get(id) ?? []).filter(entry => entry.deadline === deadline);
    if (minute >= deadline) {
      add(id, 'missing', 'Checklist sem registro após o limite configurado.');
      const hypothesis = recurringHypothesis(comparable, deadline);
      if (hypothesis) add(id, 'hypothesis', hypothesis);
    } else {
      const [risk] = operationalSignals(null, minute, deadline, comparable);
      if (risk) add(id, 'risk', risk);
    }
  }
  const desired = new Set(alerts.map(a=>JSON.stringify([a.id,a.kind])));
  const {results: previous} = await db.prepare('SELECT brand_id,kind FROM opening_alerts WHERE business_date=? AND resolved_at IS NULL').bind(date).all();
  const changes = previous.filter(a=>!desired.has(JSON.stringify([a.brand_id,a.kind]))).map(a=>
    db.prepare('UPDATE opening_alerts SET resolved_at=? WHERE brand_id=? AND business_date=? AND kind=? AND resolved_at IS NULL')
      .bind(now.toISOString(),a.brand_id,date,a.kind));
  for (const {id,kind,message} of alerts) changes.push(
    db.prepare(`INSERT INTO opening_alerts(brand_id,business_date,kind,message,detected_at,resolved_at)
      VALUES(?,?,?,?,?,NULL) ON CONFLICT(brand_id,business_date,kind) DO UPDATE SET
      message=excluded.message,detected_at=CASE WHEN opening_alerts.resolved_at IS NULL
      THEN opening_alerts.detected_at ELSE excluded.detected_at END,resolved_at=NULL`)
      .bind(id,date,kind,message,now.toISOString()));
  if (changes.length) await db.batch(changes);
}

export async function openingAlerts(db, now) {
  const date = localClock(now).date;
  const { results } = await db.prepare(`SELECT a.brand_id, b.name, a.kind, a.message, a.detected_at
    FROM opening_alerts a JOIN brands b ON b.id = a.brand_id WHERE a.business_date = ?
      AND a.resolved_at IS NULL AND b.active=1
    ORDER BY a.detected_at DESC, a.brand_id, a.kind`).bind(date).all();
  return { date, alerts: results };
}
