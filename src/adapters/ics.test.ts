import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  eventsOnDay,
  inspectFeedUrl,
  loadCalendarAppointments,
  parseIcs,
  toAppointments,
  unfoldIcs,
} from "../../scripts/ics.mjs";

const TODAY = "2026-12-02";

describe("ics parser", () => {
  it("returns nothing for an empty feed", () => {
    expect(parseIcs("")).toEqual([]);
    expect(parseIcs("BEGIN:VCALENDAR\nEND:VCALENDAR\n")).toEqual([]);
    expect(toAppointments([])).toEqual([]);
  });

  it("joins folded lines before reading the summary", () => {
    const lines = unfoldIcs("SUMMARY:Video demo with \n Harborlight HVAC\n");
    expect(lines[0]).toBe("SUMMARY:Video demo with Harborlight HVAC");
    const events = parseIcs(`BEGIN:VEVENT
UID:fold-1
SUMMARY:Video demo with 
 Harborlight HVAC
DTSTART:20261202T183000Z
END:VEVENT
`);
    expect(events[0]?.summary).toBe("Video demo with Harborlight HVAC");
  });

  it("keeps UTC instants on the Pacific day they occupy", () => {
    const events = parseIcs(`BEGIN:VEVENT
UID:utc-morning
SUMMARY:Phone check-in
DTSTART:20261202T183000Z
DTEND:20261202T190000Z
END:VEVENT
BEGIN:VEVENT
UID:utc-late
SUMMARY:Late call
DTSTART:20261203T073000Z
END:VEVENT
BEGIN:VEVENT
UID:utc-next
SUMMARY:After midnight
DTSTART:20261203T083000Z
END:VEVENT
`);
    const today = eventsOnDay(events, TODAY).map((event) => event.uid);
    expect(today).toEqual(["utc-morning", "utc-late"]);
    expect(eventsOnDay(events, "2026-12-03").map((event) => event.uid)).toEqual(["utc-next"]);
  });

  it("converts a named time zone onto the desk day", () => {
    const events = parseIcs(`BEGIN:VEVENT
UID:ny-afternoon
SUMMARY:Setup call
DTSTART;TZID=America/New_York:20261202T140000
END:VEVENT
BEGIN:VEVENT
UID:all-day
SUMMARY:Hold
DTSTART;VALUE=DATE:20261202
END:VEVENT
BEGIN:VEVENT
UID:other-day
SUMMARY:Hold
DTSTART;VALUE=DATE:20261201
END:VEVENT
`);
    expect(eventsOnDay(events, TODAY).map((event) => event.uid)).toEqual(["ny-afternoon", "all-day"]);
  });

  it("skips a call with no start and still reads a call with no summary", () => {
    const events = parseIcs(`BEGIN:VEVENT
UID:no-start
SUMMARY:Nowhere
END:VEVENT
BEGIN:VEVENT
UID:no-summary
DTSTART:20261202T200000Z
LOCATION:Phone
END:VEVENT
`);
    expect(events.map((event) => event.uid)).toEqual(["no-summary"]);
    const [call] = toAppointments(eventsOnDay(events, TODAY));
    expect(call?.summary).toBe("Appointment");
    expect(call?.channel).toBe("Phone");
    expect(call?.purpose).toBe("Check-in");
    expect(call?.guest).toBe("");
  });

  it("maps a remote video demo and drops an in-person visit", () => {
    const events = parseIcs(`BEGIN:VEVENT
UID:demo-1
SUMMARY:Video demo with Harborlight
DESCRIPTION:Contact: Morgan Hale\\nellen@harborlight.example
LOCATION:Zoom
DTSTART:20261202T220000Z
DTEND:20261202T223000Z
END:VEVENT
BEGIN:VEVENT
UID:shop-visit
SUMMARY:Shop visit
LOCATION:On site
DTSTART:20261202T180000Z
END:VEVENT
`);
    const calls = toAppointments(eventsOnDay(events, TODAY));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      channel: "Video",
      purpose: "Demo",
      leadId: "ellen@harborlight.example",
      guest: "Morgan Hale",
      summary: "Video demo with Harborlight",
      botId: null,
    });
    expect(calls[0]?.at).toBe("2026-12-02T22:00:00.000Z");
  });

  it("rejects unsafe feed URLs without repeating them", () => {
    const secret = "https://user:s3cret@feeds.example/private/token.ics";
    const http = inspectFeedUrl("http://feeds.example/private/token.ics");
    const local = inspectFeedUrl("https://127.0.0.1/latest.ics");
    const meta = inspectFeedUrl("https://169.254.169.254/latest/meta-data");
    const creds = inspectFeedUrl(secret);
    for (const result of [http, local, meta, creds]) {
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.warning).not.toContain("token");
        expect(result.warning).not.toContain("s3cret");
        expect(result.warning).not.toContain("feeds.example");
        expect(result.warning).not.toContain("169.254.169.254");
      }
    }
  });

  it("returns an empty list when the feed is unset or the fetch fails", async () => {
    expect((await loadCalendarAppointments({ feedUrl: "", today: TODAY })).appointments).toEqual([]);
    let sawGuard = false;
    const failed = await loadCalendarAppointments({
      feedUrl: "https://calendar.example/feed.ics",
      today: TODAY,
      fetchImpl: async (_url, init) => {
        sawGuard = init?.redirect === "error" && init.signal instanceof AbortSignal;
        throw new Error("https://calendar.example/feed.ics");
      },
    });
    expect(sawGuard).toBe(true);
    expect(failed.appointments).toEqual([]);
    expect(failed.warnings).toEqual(["Calendar feed could not be read."]);
    expect(JSON.stringify(failed)).not.toContain("calendar.example");
  });

  it("keeps .env files out of git except the example", () => {
    const gitignore = readFileSync(new URL("../../.gitignore", import.meta.url), "utf8");
    expect(gitignore).toMatch(/^\.env$/m);
    expect(gitignore).toMatch(/^\.env\.\*$/m);
    expect(gitignore).toMatch(/^!\.env\.example$/m);
    const example = readFileSync(new URL("../../.env.example", import.meta.url), "utf8");
    expect(example).toContain("CALENDAR_ICS_URL=");
    expect(example).toContain("BRIDGE_PORT=");
    expect(example).toContain("OUTREACH_DB_PATH=");
    expect(example).not.toMatch(/https:\/\/\S+/);
  });
});
