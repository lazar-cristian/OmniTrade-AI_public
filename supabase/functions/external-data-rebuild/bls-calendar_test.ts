import { fetchBlsCalendar } from "./bls-calendar.ts";

const t = Date.parse("2026-12-09T12:00:00Z");
const doc = "https://www.bls.gov/schedule/news_release/bls.ics";
const monthly = "https://www.bls.gov/schedule/2026/12_sched_list.htm";
const january = "https://www.bls.gov/schedule/2027/01_sched_list.htm";
const event = "BEGIN:VCALENDAR\nBEGIN:VEVENT\nDTSTART;TZID=US-Eastern:20261210T083000\nSUMMARY:Consumer Price Index\nEND:VEVENT\nEND:VCALENDAR";
const list = (date: string, title = "Consumer Price Index") => `
<table class="release-list"><tr>
<td class="date-cell"><p>${date}</p></td>
<td class="time-cell"><p>08:30 AM</p></td>
<td class="desc-cell"><p><strong>${title}</strong> for November 2026</p></td>
</tr><tr>
<td class="date-cell"><p>Friday, December 25, 2026</p></td>
<td class="time-cell"><p>&nbsp;</p></td>
<td class="desc-cell"><p><strong>Christmas Day</strong></p></td></tr></table>
<p><strong>NOTE: All times on calendar are Eastern Time.</strong></p>`;
function mock(routes: Record<string, string | number>) {
  const calls: string[] = [];
  const fn: typeof fetch = (input) => {
    const url = String(input);
    calls.push(url);
    const v = routes[url] ?? 404;
    return Promise.resolve(typeof v === "number" ? new Response("", { status: v }) : new Response(v));
  };
  return { calls, fn };
}
function equal(a: unknown, b: unknown) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(JSON.stringify({ actual: a, expected: b }));
}
Deno.test("official ICS is preferred when it covers the window", async () => {
  const { calls, fn } = mock({ [doc]: event });
  equal(await fetchBlsCalendar("test", t, fn), event);
  equal(calls, [doc]);
});
Deno.test("HTTP 403 falls back to the official monthly list without holidays", async () => {
  const { calls, fn } = mock({ [doc]: 403, [monthly]: list("Thursday, December 10, 2026") });
  const result = await fetchBlsCalendar("test", t, fn);
  equal(calls, [doc, monthly]);
  equal(result.includes("X-OMNITRADE-SOURCE:BLS-MONTHLY-LIST"), true);
  equal(result.includes("DTSTART;TZID=US-Eastern:20261210T083000"), true);
  equal(result.includes("Christmas Day"), false);
});
Deno.test("missing ICS coverage over a year boundary requests both Eastern months", async () => {
  const { calls, fn } = mock({
    [doc]: event, [monthly]: list("Thursday, December 31, 2026"),
    [january]: list("Monday, January 04, 2027"),
  });
  const result = await fetchBlsCalendar("test", Date.parse("2026-12-31T23:00:00Z"), fn);
  equal(calls, [doc, monthly, january]);
  equal(result.includes("20270104T083000"), true);
});
Deno.test("failure of both official views is not an empty calendar", async () => {
  const { fn } = mock({ [doc]: 403, [monthly]: "<html>format changed</html>" });
  try {
    await fetchBlsCalendar("test", t, fn);
  } catch {
    return;
  }
  throw new Error("expected failure");
});
