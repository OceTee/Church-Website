import { useCallback, useEffect, useRef, useState } from "react";
import { X, Copy, Check } from "lucide-react";
import { site, LOCATION_BY_ID } from "../config/site";
import { setPreferredLocation, telHref, usePreferredLocation } from "../lib/locations";

export default function GiveOverlay({ isOpen, onClose }) {
  const [copied, setCopied] = useState(null);
  const copiedTimer = useRef(null);
  const locationId = usePreferredLocation();
  const location = LOCATION_BY_ID.get(locationId);

  const handleClose = useCallback(() => {
    clearTimeout(copiedTimer.current);
    setCopied(null);
    onClose();
  }, [onClose]);

  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape") handleClose();
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, handleClose]);

  if (!isOpen) return null;

  const giving = location.giving;
  const details = giving
    ? [
        { label: "Account Number", value: giving.accountNumber },
        { label: "Account Name", value: giving.accountName },
        { label: "Bank", value: giving.bank },
      ].filter(({ value }) => value)
    : [];

  const handleCopy = async (value, key) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 2000);
    } catch {
      setCopied(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={handleClose}
      role="dialog"
      aria-modal="true"
      aria-label="Give"
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

      <div
        className="relative w-full max-w-md rounded-2xl bg-white p-6 font-nunito shadow-2xl sm:p-8"
        onClick={(event) => event.stopPropagation()}
      >
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          className="absolute right-4 top-4 text-gray-400 transition hover:text-gray-700"
        >
          <X size={22} />
        </button>

        <div className="mb-6 text-center">
          <h2 className="font-palatino text-3xl font-bold text-[#330040]">Give</h2>
          <p className="mt-2 text-sm text-gray-500">
            Thank you for supporting the work of the ministry.
          </p>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-1 rounded-full bg-gray-100 p-1" role="group" aria-label="Where are you giving from?">
          {site.locations.map((place) => (
            <button
              key={place.id}
              type="button"
              onClick={() => setPreferredLocation(place.id)}
              aria-pressed={place.id === locationId}
              className={`min-h-10 rounded-full px-4 text-sm font-semibold transition ${
                place.id === locationId ? "bg-[#65007f] text-white shadow-sm" : "text-gray-600 hover:text-[#330040]"
              }`}
            >
              {place.city}
            </button>
          ))}
        </div>

        {giving && (
          <p className="mb-3 text-center text-xs uppercase tracking-wide text-gray-400">{giving.currency} account</p>
        )}

        {!giving && (
          <div className="rounded-xl border border-gray-200 bg-gray-50 p-5 text-center text-sm leading-relaxed text-gray-600">
            <p>Online giving details for {location.city} are coming soon.</p>
            <p className="mt-2">
              To give in the meantime, call{" "}
              <a href={telHref(location.phone)} className="font-semibold text-[#65007f] hover:underline">
                {location.phone}
              </a>{" "}
              or email{" "}
              <a href={`mailto:${site.contact.email}`} className="break-all font-semibold text-[#65007f] hover:underline">
                {site.contact.email}
              </a>
              .
            </p>
          </div>
        )}

        <div className="flex flex-col gap-4">
          {details.map(({ label, value }) => (
            <div
              key={label}
              className="flex items-center justify-between gap-4 rounded-xl border border-gray-200 bg-gray-50 p-5"
            >
              <div className="min-w-0">
                <p className="mb-1 text-xs uppercase tracking-wide text-gray-400">
                  {label}
                </p>
                <p className="truncate text-lg font-semibold text-[#330040]">
                  {value}
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy(value, label)}
                className="shrink-0 text-[#65007f] transition hover:text-[#330040]"
                title={`Copy ${label.toLowerCase()}`}
                aria-label={`Copy ${label.toLowerCase()}`}
              >
                {copied === label ? <Check size={18} /> : <Copy size={18} />}
              </button>
            </div>
          ))}
        </div>

        <p className="mt-6 text-center text-xs text-gray-400">
          God bless you for your generosity.
        </p>
      </div>
    </div>
  );
}
