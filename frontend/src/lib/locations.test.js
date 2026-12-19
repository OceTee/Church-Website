// Run with: npm run test:unit (from frontend/).
import { test } from "node:test";
import assert from "node:assert/strict";
import { convertWeeklyTime, guessLocationId, orderedLocations, servicesByDay, zoneOffsetMinutes } from "./locations.js";
import { LOCATION_BY_ID } from "../config/site.js";

const WINTER = new Date("2026-12-16T12:00:00Z");
const SUMMER = new Date("2026-07-15T12:00:00Z");

test("Nigeria is an hour ahead of the UK in winter and level in summer", () => {
  assert.equal(zoneOffsetMinutes("Africa/Lagos", WINTER), 60);
  assert.equal(zoneOffsetMinutes("Europe/London", WINTER), 0);
  assert.equal(zoneOffsetMinutes("Europe/London", SUMMER), 60);
  assert.deepEqual(convertWeeklyTime("Wednesday", "20:00", "Africa/Lagos", "Europe/London", WINTER), {
    day: "Wednesday",
    time: "19:00",
  });
  assert.deepEqual(convertWeeklyTime("Wednesday", "20:00", "Africa/Lagos", "Europe/London", SUMMER), {
    day: "Wednesday",
    time: "20:00",
  });
});

test("a converted time can move to the day before", () => {
  assert.deepEqual(convertWeeklyTime("Sunday", "00:30", "Africa/Lagos", "Europe/London", WINTER), {
    day: "Saturday",
    time: "23:30",
  });
});

test("the visitor's city is guessed from the time zone and listed first", () => {
  assert.equal(guessLocationId("Europe/London"), "scarborough");
  assert.equal(guessLocationId("Africa/Lagos"), "ibadan");
  assert.equal(guessLocationId("America/New_York"), "ibadan");
  assert.deepEqual(orderedLocations("scarborough").map((location) => location.id), ["scarborough", "ibadan"]);
  assert.deepEqual(orderedLocations("ibadan").map((location) => location.id), ["ibadan", "scarborough"]);
});

test("services are grouped by day", () => {
  assert.deepEqual(
    servicesByDay(LOCATION_BY_ID.get("ibadan")).map(({ day, services }) => [day, services.length]),
    [["Sunday", 2], ["Wednesday", 1]]
  );
});

test("times read the way the church writes them", async () => {
  const { formatTime } = await import("./locations.js");
  assert.equal(formatTime("08:00"), "8:00 AM");
  assert.equal(formatTime("14:00"), "2:00 PM");
  assert.equal(formatTime("17:30"), "5:30 PM");
  assert.equal(formatTime("00:15"), "12:15 AM");
});
