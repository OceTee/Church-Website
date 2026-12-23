import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { BookOpenText, ChevronRight, LogOut, ShieldAlert } from "lucide-react";
import Header from "../components/Header";
import EventManager from "../components/admin/EventManager";
import SermonManager from "../components/admin/SermonManager";
import PasswordManager from "../components/admin/PasswordManager";
import BirthdayManager from "../components/admin/BirthdayManager";
import { apiFetch } from "../lib/api";
import { getAuthMode, isAuthenticated, logout } from "../lib/auth";

export default function Dashboard() {
  const navigate = useNavigate();
  const [events, setEvents] = useState([]);
  const [sermons, setSermons] = useState([]);
  const [birthdays, setBirthdays] = useState([]);
  const [error, setError] = useState("");
  const [authDisabled, setAuthDisabled] = useState(false);

  useEffect(() => {
    let active = true;
    getAuthMode().then((mode) => {
      if (active) setAuthDisabled(mode === "disabled");
    });
    return () => {
      active = false;
    };
  }, []);

  const handleError = useCallback(
    (err) => {
      if (!isAuthenticated()) {
        navigate("/admin/login", { replace: true });
        return;
      }
      setError(err?.message || "Something went wrong. Please try again.");
    },
    [navigate]
  );

  const loadContent = useCallback(async () => {
    try {
      const responses = await Promise.all([
        apiFetch("/events"),
        apiFetch("/sermons"),
        apiFetch("/birthdays"),
      ]);

      if (responses.some((response) => !response.ok)) {
        throw new Error("Failed to load dashboard content.");
      }

      const [eventsData, sermonsData, birthdaysData] = await Promise.all(
        responses.map((response) => response.json())
      );

      setEvents(eventsData);
      setSermons(sermonsData);
      setBirthdays(birthdaysData);
      setError("");
    } catch (err) {
      handleError(err);
    }
  }, [handleError]);

  useEffect(() => {
    // Called through a queued microtask so the initial fetch is not treated as
    // a synchronous state update during the commit phase.
    queueMicrotask(() => {
      loadContent();
    });
  }, [loadContent]);

  const handleSignOut = () => {
    logout();
    navigate("/admin/login", { replace: true });
  };

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pb-16 pt-28 sm:px-6 sm:pb-20 sm:pt-32">
      <div className="flex w-full max-w-4xl flex-col gap-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <Header
            main="Admin Dashboard"
            sub="Manage sermons, events and birthdays. Gallery photos and audio messages come from Telegram."
          />
          <button
            type="button"
            onClick={handleSignOut}
            className="flex shrink-0 items-center gap-2 rounded-full border border-[#65007f] px-4 py-2 font-nunito text-sm text-[#65007f] transition hover:bg-[#65007f] hover:text-white"
          >
            <LogOut size={16} />
            Sign out
          </button>
        </div>

        {authDisabled && (
          <p className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 font-nunito text-sm text-amber-800">
            <ShieldAlert size={18} className="mt-0.5 shrink-0" />
            <span>
              Authentication is disabled on this server (<code>AUTH_DISABLED</code>),
              so this panel is open to anyone — including the delete buttons
              below. Never leave this switched on for a public deployment.
            </span>
          </p>
        )}

        {error && (
          <p className="rounded-lg bg-red-50 px-4 py-3 font-nunito text-sm text-red-600">
            {error}
          </p>
        )}

        {/* A full page load, not an in-app switch: a dashboard left open since
            before a deploy would otherwise open the old version of the page.
            It also gives the page the /admin security policy its built-in
            speech recogniser needs. */}
        <Link
          to="/admin/scripture"
          reloadDocument
          className="flex items-center gap-4 rounded-2xl border border-[#65007f]/20 bg-[#65007f]/[0.04] p-4 transition hover:bg-[#65007f]/[0.08] sm:p-5"
        >
          <BookOpenText size={28} className="shrink-0 text-[#65007f]" aria-hidden="true" />
          <span className="flex-1 font-nunito">
            <span className="block font-semibold text-[#330040]">Scripture display</span>
            <span className="block text-sm text-gray-600">
              Put Bible passages on the projector during service, suggested from what the preacher says.
            </span>
          </span>
          <ChevronRight size={20} className="shrink-0 text-[#65007f]" aria-hidden="true" />
        </Link>

        {!authDisabled && <PasswordManager />}
        <EventManager events={events} onChanged={loadContent} onError={handleError} />
        <SermonManager sermons={sermons} onChanged={loadContent} onError={handleError} />
        <BirthdayManager birthdays={birthdays} onChanged={loadContent} onError={handleError} />
      </div>
    </div>
  );
}
