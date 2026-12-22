import { useState } from "react";
import { Link } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import Header from "../components/Header";
import { apiJson } from "../lib/api";

// Kept in step with FEEDBACK_TOPICS / FEEDBACK_PLACES in backend/server/app.js.
const TOPICS = [
  ["", "Choose a topic (optional)"],
  ["worship", "Worship and services"],
  ["teaching", "Preaching and teaching"],
  ["welcome", "Welcome and fellowship"],
  ["children", "Children and youth"],
  ["media", "Media, sound and livestream"],
  ["facilities", "Building and facilities"],
  ["idea", "An idea or suggestion"],
  ["other", "Something else"],
];
const PLACES = [
  ["", "Any / not specific"],
  ["ibadan", "Ibadan"],
  ["scarborough", "Scarborough"],
  ["online", "Online"],
];

const MESSAGE_MAX = 5000;
// `website` is a honeypot, as on the contact form.
const EMPTY_FORM = { message: "", topic: "", location: "", website: "" };

const fieldClass =
  "w-full rounded-xl border border-gray-200 bg-white p-3 font-nunito transition focus:border-[#9550a7] focus:outline-none focus:ring-4 focus:ring-[#65007f]/10";

/**
 * An anonymous suggestion box. It asks for nothing about the sender, and the
 * API passes the words on by email without keeping them or recording who
 * sent them.
 */
export default function Feedback() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);

  const update = (event) => setForm({ ...form, [event.target.name]: event.target.value });

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSending(true);
    setError("");
    try {
      await apiJson("/feedback", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      setSent(true);
      setForm(EMPTY_FORM);
    } catch (err) {
      setError(err.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pb-16 pt-28 sm:px-6 sm:pb-20 sm:pt-32">
      <div className="flex w-full max-w-3xl flex-col gap-8">
        <Header
          main="Anonymous Feedback"
          sub="Help us grow as a church. Tell us what is going well, what could be better, or an idea you have."
        />

        <div className="surface-card flex gap-4 rounded-2xl border border-emerald-100 bg-emerald-50/60 p-5 font-nunito text-sm leading-relaxed text-gray-700 sm:p-6">
          <ShieldCheck className="mt-0.5 shrink-0 text-emerald-700" size={24} aria-hidden="true" />
          <div className="flex flex-col gap-2">
            <p className="font-semibold text-gray-900">Your feedback is anonymous.</p>
            <ul className="list-disc space-y-1 pl-5">
              <li>We don&apos;t ask for your name, email or phone number.</li>
              <li>The church receives only the words you write, the topic and the place you choose.</li>
              <li>The website doesn&apos;t keep a copy, and doesn&apos;t record who sent it.</li>
            </ul>
            <p className="text-gray-600">
              Please leave out details that would identify you, unless you want us to know. Like any website, our
              hosting provider keeps short-lived technical logs of visits; the church doesn&apos;t see them. If you
              would like a reply, use the{" "}
              <Link to="/connect" className="font-semibold text-[#65007f] underline-offset-4 hover:underline">
                contact form
              </Link>{" "}
              instead.
            </p>
          </div>
        </div>

        <div className="surface-card rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-8">
          {sent ? (
            <div className="flex flex-col items-center gap-4 py-6 text-center font-nunito">
              <p className="text-lg font-semibold text-green-700">Thank you. Your feedback has been sent anonymously.</p>
              <p className="text-gray-600">God bless you for helping us grow.</p>
              <button
                type="button"
                onClick={() => setSent(false)}
                className="min-h-11 rounded-full border-2 border-[#65007f] px-6 font-semibold text-[#65007f] transition hover:bg-[#65007f] hover:text-white"
              >
                Send more feedback
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
                <label>
                  Website
                  <input name="website" tabIndex={-1} autoComplete="off" value={form.website} onChange={update} />
                </label>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="feedback-topic" className="mb-1 block font-nunito text-sm font-semibold text-gray-700">
                    Topic
                  </label>
                  <select id="feedback-topic" name="topic" value={form.topic} onChange={update} className={fieldClass}>
                    {TOPICS.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="feedback-location" className="mb-1 block font-nunito text-sm font-semibold text-gray-700">
                    About
                  </label>
                  <select id="feedback-location" name="location" value={form.location} onChange={update} className={fieldClass}>
                    {PLACES.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="feedback-message" className="mb-1 block font-nunito text-sm font-semibold text-gray-700">
                  Your feedback
                </label>
                <textarea
                  id="feedback-message"
                  name="message"
                  value={form.message}
                  onChange={update}
                  required
                  rows={7}
                  maxLength={MESSAGE_MAX}
                  placeholder="What would you like the church to know?"
                  className={fieldClass}
                />
                <p className="mt-1 text-right font-nunito text-xs text-gray-600">
                  {form.message.length} / {MESSAGE_MAX}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={sending}
                  className="min-h-11 self-start rounded-full bg-[#65007f] px-6 py-3 font-nunito font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-[#500066] hover:shadow-md disabled:opacity-70"
                >
                  {sending ? "Sending..." : "Send anonymously"}
                </button>
                {error && <p className="font-nunito text-sm text-red-600">{error}</p>}
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
