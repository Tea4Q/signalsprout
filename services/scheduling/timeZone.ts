export interface WallTime {
  date: string;
  time: string;
}

export function deviceTimeZone(): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function partsAt(instant: Date, timeZone: string): WallTime {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(instant);
  const value = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${value("year")}-${value("month")}-${value("day")}`,
    time: `${value("hour")}:${value("minute")}`,
  };
}

export function wallTimeFromInstant(instant: Date, timeZone: string): WallTime {
  return partsAt(instant, timeZone);
}

export function defaultWallTime(): WallTime {
  const tomorrow = new Date();
  tomorrow.setDate(tomorrow.getDate() + 1);
  tomorrow.setHours(10, 0, 0, 0);
  return partsAt(tomorrow, deviceTimeZone());
}

export function wallTimeToUtc(value: WallTime, timeZone: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value.date) || !/^\d{2}:\d{2}$/.test(value.time)) {
    throw new Error("Enter a valid date and time.");
  }
  const nominal = Date.parse(`${value.date}T${value.time}:00Z`);
  if (!Number.isFinite(nominal) || new Date(nominal).toISOString().slice(0, 16) !== `${value.date}T${value.time}`) {
    throw new Error("Enter a valid date and time.");
  }
  try {
    new Intl.DateTimeFormat("en-US", { timeZone }).format();
  } catch {
    throw new Error("Enter a valid IANA timezone, such as America/New_York.");
  }

  const offsets = new Set<number>();
  for (let hours = -48; hours <= 48; hours += 6) {
    const sample = nominal + hours * 3600000;
    const local = partsAt(new Date(sample), timeZone);
    offsets.add(Date.parse(`${local.date}T${local.time}:00Z`) - sample);
  }
  const matches = [...offsets]
    .map((offset) => nominal - offset)
    .filter((instant) => {
      const local = partsAt(new Date(instant), timeZone);
      return local.date === value.date && local.time === value.time;
    });
  if (matches.length !== 1) {
    throw new Error("This local time is nonexistent or occurs twice due to a timezone change. Choose a different time.");
  }
  return new Date(matches[0]).toISOString();
}

export function futureSchedule(value: WallTime, timeZone: string, now = new Date()): string {
  const instant = wallTimeToUtc(value, timeZone);
  if (new Date(instant) <= now) throw new Error("Scheduled time must be in the future.");
  return instant;
}
