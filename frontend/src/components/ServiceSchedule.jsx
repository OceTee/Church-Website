import { MapPin, Phone, Globe } from "lucide-react";
import { site } from "../config/site";
import {
  convertWeeklyTime,
  formatTime,
  mapUrl,
  orderedLocations,
  servicesByDay,
  telHref,
  usePreferredLocation,
} from "../lib/locations";

const linkClass =
  "inline-flex items-center gap-1.5 text-[#ffd700] underline-offset-4 transition hover:text-[#fde68a] hover:underline";

function LocationColumn({ location }) {
  return (
    <div className="flex flex-col gap-4">
      <div>
        <h3 className="font-palatino text-2xl font-semibold md:text-3xl">{location.city}</h3>
        <p className="font-nunito text-xs uppercase tracking-[0.18em] text-white/75">
          {location.country}
        </p>
      </div>

      <div className="flex flex-col gap-3 font-nunito text-sm leading-relaxed text-gray-300 md:text-base">
        {servicesByDay(location).map(({ day, services }) => (
          <div key={day}>
            <p className="font-semibold text-white">{day}</p>
            {services.map((service) => (
              <p key={service.name}>
                {service.name} • {formatTime(service.time)}
              </p>
            ))}
          </div>
        ))}
        <p className="text-xs text-white/75">Times are {location.timeZoneLabel}.</p>
      </div>

      <address className="font-nunito text-sm not-italic leading-relaxed text-gray-300 md:text-base">
        {location.address.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </address>

      <div className="flex flex-wrap gap-x-5 gap-y-2 font-nunito text-sm">
        <a href={mapUrl(location)} target="_blank" rel="noopener noreferrer" className={linkClass}>
          <MapPin size={16} aria-hidden="true" /> Directions
        </a>
        <a href={telHref(location.phone)} className={linkClass}>
          <Phone size={16} aria-hidden="true" /> {location.phone}
        </a>
      </div>
    </div>
  );
}

/** "8:00 PM Nigeria time · 7:00 PM UK time" for a gathering everyone joins online. */
function onlineTimes(gathering) {
  return site.locations
    .map((location) => {
      const local = convertWeeklyTime(gathering.day, gathering.time, gathering.timeZone, location.timeZone);
      const dayNote = local.day === gathering.day ? "" : ` (${local.day})`;
      return `${formatTime(local.time)}${dayNote} ${location.timeZoneLabel}`;
    })
    .join(" · ");
}

/**
 * Where and when the church meets: both locations side by side as one
 * family, the visitor's nearest first, plus the gatherings held online.
 */
export default function ServiceSchedule() {
  const preferred = usePreferredLocation();
  const locations = orderedLocations(preferred);

  return (
    <div className="w-full pt-6">
      <h2 className="relative z-10 -mb-3 ml-4 w-fit rounded-full bg-[#ffd700] px-4 py-2 font-nunito text-sm font-bold tracking-wide text-[#28172e] shadow-sm">
        Where we meet
      </h2>
      <div className="flex flex-col gap-8 rounded-[1.5rem] bg-[#65007f] p-6 pt-8 text-white shadow-[0_18px_50px_rgba(54,8,67,0.16)] sm:p-8 sm:pt-9 md:p-10">
        <p className="font-nunito text-base text-white/80 md:text-lg">{site.oneFamily}</p>

        <div className="grid gap-8 md:grid-cols-2 md:gap-12">
          {locations.map((location, position) => (
            <div
              key={location.id}
              className={position > 0 ? "border-t border-white/15 pt-8 md:border-l md:border-t-0 md:pl-12 md:pt-0" : ""}
            >
              <LocationColumn location={location} />
            </div>
          ))}
        </div>

        {site.online.length > 0 && (
          <div className="flex flex-col gap-2 rounded-2xl bg-white/10 p-4 font-nunito text-sm sm:p-5 md:text-base">
            <p className="flex items-center gap-2 font-semibold text-white">
              <Globe size={18} aria-hidden="true" /> Online, for everyone
            </p>
            {site.online.map((gathering) => (
              <p key={gathering.name} className="text-gray-300">
                <span className="text-white">{gathering.name}</span> · {gathering.day} · {onlineTimes(gathering)}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
