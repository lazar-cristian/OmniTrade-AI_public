const root = "https://www.bls.gov/schedule/";
const primaryUrl = root + "news_release/bls.ics";
const months = "January February March April May June July August September October November December".split(" ");
const easternMonth = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/New_York", year: "numeric", month: "2-digit",
});

function monthKey(date: number): string {
  const values = Object.fromEntries(easternMonth.formatToParts(date).map(({ type, value }) => [type, value]));
  return values.year + values.month;
}

function calendarRows(html: string, key: string): string[] {
  const table = html.match(/<table\b[^>]*\bclass=["']release-list["'][^>]*>([\s\S]*?)<\/table>/i)?.[1];
  if (!table || !/times on calendar are Eastern Time/i.test(html)) throw new Error("BLS list markup not recognized");
  const rows: string[] = [];
  for (const match of table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)) {
    const row = match[1];
    const d = row.match(/class=["']date-cell["'][^>]*>\s*<p>\s*[A-Za-z]+, ([A-Za-z]+) (\d{1,2}), (\d{4})\s*<\/p>/i);
    const t = row.match(/class=["']time-cell["'][^>]*>\s*<p>\s*(\d{1,2}):(\d{2})\s*(AM|PM)\s*<\/p>/i);
    const label = row.match(/class=["']desc-cell["'][^>]*>\s*<p>\s*<strong>([\s\S]*?)<\/strong>/i)?.[1];
    const month = d ? months.indexOf(d[1]) + 1 : 0;
    if (!d || !t || !label || !month || +t[1] < 1 || +t[1] > 12 || +t[2] > 59) continue;
    const day = +d[2];
    if (d[3] + String(month).padStart(2, "0") !== key ||
      day < 1 || day > new Date(Date.UTC(+d[3], month, 0)).getUTCDate()) continue;
    const title = label.replace(/<[^>]*>/g, " ").replace(/&amp;/gi, "&")
      .replace(/&nbsp;/gi, " ").replace(/[\s\x00-\x1f]+/g, " ").trim();
    if (!title) continue;
    const hh = (+t[1] % 12) + (t[3].toUpperCase() === "PM" ? 12 : 0);
    const at = key + String(day).padStart(2, "0") + "T" + String(hh).padStart(2, "0") + t[2] + "00";
    const summary = title.slice(0, 200).replace(/[\\,;]/g, "\\$&");
    rows.push("BEGIN:VEVENT\r\nDTSTART;TZID=US-Eastern:" + at + "\r\nSUMMARY:" + summary + "\r\nEND:VEVENT");
  }
  if (!rows.length) throw new Error("BLS list has no readable timed releases");
  return rows;
}

async function getText(url: string, timeout: number, userAgent: string, fetcher: typeof fetch): Promise<string> {
  const response = await fetcher(url, { signal: AbortSignal.timeout(timeout), headers: { "User-Agent": userAgent } });
  if (!response.ok) throw new Error("BLS HTTP " + response.status);
  if (Number(response.headers.get("content-length")) > 2_000_000) throw new Error("BLS response too large");
  const body = await response.text();
  if (body.length > 2_000_000) throw new Error("BLS response too large");
  return body;
}

export async function fetchBlsCalendar(userAgent: string, now = Date.now(), fetcher = fetch) {
  const keys = [...new Set([monthKey(now), monthKey(now + 72 * 3_600_000)])];
  try {
    const body = await getText(primaryUrl, 2800, userAgent, fetcher);
    // The rolling feed can omit the next month around New Year. Never treat missing coverage as no releases.
    const dated = [...body.matchAll(/^DTSTART(?:;[^:\r\n]*)?:(\d{6})\d{2}T\d{6}Z?\r?$/gm)].map((m) => m[1]);
    if (/^BEGIN:VCALENDAR\r?$/m.test(body) && /\bBEGIN:VEVENT\b/.test(body) &&
      /\bEND:VCALENDAR\b/.test(body) && keys.every((key) => dated.includes(key))) return body;
  } catch {
    // The list view is a distinct, official BLS publication, not a third-party proxy.
  }
  const pages = await Promise.all(keys.map(async (key) => {
    const url = root + key.slice(0, 4) + "/" + key.slice(4) + "_sched_list.htm";
    return calendarRows(await getText(url, 3000, userAgent, fetcher), key);
  }));
  return ["BEGIN:VCALENDAR", "VERSION:2.0", "X-OMNITRADE-SOURCE:BLS-MONTHLY-LIST",
    ...new Set(pages.flat()), "END:VCALENDAR", ""].join("\r\n");
}
