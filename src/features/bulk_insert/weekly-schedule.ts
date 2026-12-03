export const DEFAULT_SESSION_COUNT = 12;
const MAX_SESSION_COUNT = 24;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const PERIOD_PATTERN = /^(\d{4}-\d{2}-\d{2})\s+((?:[01]\d|2[0-3]):[0-5]\d)\s*[-–]\s*((?:[01]\d|2[0-3]):[0-5]\d)$/;

export type WeeklySchedule = { startsAt: string; endsAt: string; count: number };

export function parseSessionPeriod(period: string) {
  const match = PERIOD_PATTERN.exec(period.trim());
  if (!match) return null;
  const [, date, startTime, endTime] = match;
  return { date, startTime, endTime };
}

export function validateWeeklySchedule(period: string, countInput: string, now = Date.now()):
  { schedule: WeeklySchedule } | { error: string } {
  const parsed = parseSessionPeriod(period);
  if (!parsed) return { error: 'Isi Periode Sesi dengan format YYYY-MM-DD HH:mm-HH:mm (WIB).' };

  const { date, startTime, endTime } = parsed;
  const calendarDate = new Date(`${date}T00:00:00Z`);
  if (!Number.isFinite(calendarDate.getTime()) || calendarDate.toISOString().slice(0, 10) !== date) {
    return { error: 'Tanggal sesi pertama tidak valid.' };
  }
  if ([0, 6].includes(calendarDate.getUTCDay())) {
    return { error: 'Jadwal praktikum harus dimulai pada hari Senin sampai Jumat.' };
  }
  const start = new Date(`${date}T${startTime}:00+07:00`);
  const end = new Date(`${date}T${endTime}:00+07:00`);
  if (end <= start) return { error: 'Jam selesai harus lebih lambat dari jam mulai.' };
  if (start.getTime() < now - 5 * 60 * 1000) return { error: 'Waktu mulai sesi pertama sudah lewat.' };

  const countText = countInput.trim() || String(DEFAULT_SESSION_COUNT);
  const count = Number(countText);
  if (!/^\d+$/.test(countText) || count < 1 || count > MAX_SESSION_COUNT) {
    return { error: `Jumlah Sesi harus berupa bilangan bulat antara 1 dan ${MAX_SESSION_COUNT}.` };
  }
  if (new Date(end.getTime() + (count - 1) * WEEK_MS).getUTCFullYear() > 9999) {
    return { error: 'Tanggal sesi terakhir di luar rentang jadwal yang didukung.' };
  }
  return { schedule: { startsAt: start.toISOString(), endsAt: end.toISOString(), count } };
}

export function weeklySessionTimes({ startsAt, endsAt, count }: WeeklySchedule) {
  const start = Date.parse(startsAt);
  const end = Date.parse(endsAt);
  return Array.from({ length: count }, (_, index) => ({
    startsAt: new Date(start + index * WEEK_MS).toISOString(),
    endsAt: new Date(end + index * WEEK_MS).toISOString(),
  }));
}
