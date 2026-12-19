// Which of the church's locations a visitor is nearest, and time-zone helpers.
//
// Both locations are always shown; the visitor's own city just comes first,
// and the Give window opens on its details. The choice is guessed from the
// browser's time zone and remembered once the visitor picks one themselves.

import { useSyncExternalStore } from "react";
// Imports carry ".js" so the unit tests can load this file in plain Node.
import { site, LOCATION_BY_ID } from "../config/site.js";

const STORAGE_KEY = "cac-location";
const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** The location whose time zone the browser is in; Ibadan otherwise. */
export function guessLocationId(timeZone = browserTimeZone()) {
  const match = site.locations.find((location) => location.timeZone === timeZone);
  return match ? match.id : site.locations[0].id;
}

function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

function readStored() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return LOCATION_BY_ID.has(stored) ? stored : null;
  } catch {
    return null;
  }
}

const listeners = new Set();
let current = typeof window === "undefined" ? site.locations[0].id : readStored() || guessLocationId();

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function getSnapshot() {
  return current;
}

/** Remembers the visitor's chosen location. */
export function setPreferredLocation(id) {
  if (!LOCATION_BY_ID.has(id) || id === current) return;
  current = id;
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Private mode: the choice lasts for this visit only.
  }
  for (const listener of listeners) listener();
}

/** The id of the visitor's location ("ibadan" or "scarborough"). */
export function usePreferredLocation() {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** All locations, the given one first. */
export function orderedLocations(firstId) {
  return [...site.locations].sort((a, b) => (a.id === firstId ? -1 : b.id === firstId ? 1 : 0));
}

/** A location's services grouped by day: [{ day, services: [{ name, time }] }]. */
export function servicesByDay(location) {
  const days = [];
  for (const service of location.services) {
    let group = days.find((entry) => entry.day === service.day);
    if (!group) {
      group = { day: service.day, services: [] };
      days.push(group);
    }
    group.services.push(service);
  }
  return days;
}

/** Minutes the zone is ahead of UTC at the given moment (e.g. 60 for Lagos). */
export function zoneOffsetMinutes(timeZone, at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value])
  );
  const asUtc = Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute);
  return Math.round((asUtc - Math.floor(at.getTime() / 60000) * 60000) / 60000);
}

/**
 * A weekly time ("Wednesday", "20:00") in one zone, as seen in another, using
 * the offsets in force at `at` (so the UK's summer time is handled).
 * Returns { day, time } with time as "HH:MM".
 */
export function convertWeeklyTime(day, time, fromZone, toZone, at = new Date()) {
  const [hours, minutes] = time.split(":").map(Number);
  const shift = zoneOffsetMinutes(toZone, at) - zoneOffsetMinutes(fromZone, at);
  let total = hours * 60 + minutes + shift;
  let dayIndex = DAYS.indexOf(day);
  while (total < 0) {
    total += 24 * 60;
    dayIndex -= 1;
  }
  while (total >= 24 * 60) {
    total -= 24 * 60;
    dayIndex += 1;
  }
  const pad = (value) => String(value).padStart(2, "0");
  return { day: DAYS[(dayIndex + 7) % 7], time: `${pad(Math.floor(total / 60))}:${pad(total % 60)}` };
}

/** "20:00" -> "8:00 PM". */
export function formatTime(value) {
  const [hours, minutes] = value.split(":").map(Number);
  return `${hours % 12 || 12}:${String(minutes).padStart(2, "0")} ${hours < 12 ? "AM" : "PM"}`;
}

/** A Google Maps search for a location's address. */
export function mapUrl(location) {
  const query = location.address.join(" ").replace(/,/g, "").replace(/\s+/g, " ");
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

/** "tel:+447549041124". */
export function telHref(phone) {
  return `tel:${phone.replace(/\s/g, "")}`;
}

const EVENT_PLACES = { ibadan: "Ibadan", scarborough: "Scarborough", online: "Online" };

/** Choices for an event's location in the admin form. "" means everyone. */
export const EVENT_LOCATION_OPTIONS = [
  { value: "", label: "Everyone (the whole church)" },
  { value: "ibadan", label: "Ibadan" },
  { value: "scarborough", label: "Scarborough" },
  { value: "online", label: "Online" },
];

/** "Scarborough", "Online", or null for an event for the whole church. */
export function eventLocationLabel(location) {
  return EVENT_PLACES[location] || null;
}
