import { useState } from "react";
import { MapPin, Mail, Phone, MessageSquareHeart } from "lucide-react";
import { Link } from "react-router-dom";
import Header from "../components/Header";
import ServiceSchedule from "../components/ServiceSchedule";
import SocialLinks from "../components/SocialLinks";
import { site } from "../config/site";
import { apiJson } from "../lib/api";
import { telHref } from "../lib/locations";

// `website` is a honeypot: hidden from people, filled in by spam bots, and
// used by the API to drop the message silently.
const EMPTY_FORM = { name: "", email: "", message: "", website: "" };

export default function Connect() {
  const [form, setForm] = useState(EMPTY_FORM);
  const [submitted, setSubmitted] = useState(false);

  const [error, setError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleChange = (event) => {
    setForm({ ...form, [event.target.name]: event.target.value });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setIsSubmitting(true);
    setError(null);
    try {
      await apiJson("/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });

      setSubmitted(true);
    } catch (err) {
      setError(err.message);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 pt-28 pb-16 sm:px-6 sm:pt-32 sm:pb-20">
      <div className="flex w-full max-w-4xl flex-col gap-10">
        <Header
          main="Get Connected"
          sub="We would love to hear from you, in Ibadan, in Scarborough or online. Plan a visit, reach out, or follow us."
        />

        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <div className="surface-card flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
            <MapPin className="text-[#65007f]" size={24} />
            <h3 className="font-palatino text-xl font-semibold text-[#330040]">
              Visit Us
            </h3>
            <div className="flex flex-col gap-3 font-nunito text-sm leading-relaxed text-gray-600">
              {site.locations.map((location) => (
                <p key={location.id}>
                  <span className="block font-semibold text-[#330040]">{location.city}</span>
                  {location.address.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </p>
              ))}
            </div>
          </div>

          <div className="surface-card flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
            <Mail className="text-[#65007f]" size={24} />
            <h3 className="font-palatino text-xl font-semibold text-[#330040]">
              Email
            </h3>
            <a
              href={`mailto:${site.contact.email}`}
              className="break-all font-nunito text-sm text-gray-600 hover:text-[#65007f]"
            >
              {site.contact.email}
            </a>
          </div>

          <div className="surface-card flex flex-col gap-3 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-6">
            <Phone className="text-[#65007f]" size={24} />
            <h3 className="font-palatino text-xl font-semibold text-[#330040]">
              Call Us
            </h3>
            {site.locations.map((location) => (
              <a
                key={location.id}
                href={telHref(location.phone)}
                className="font-nunito text-sm text-gray-600 hover:text-[#65007f]"
              >
                <span className="font-semibold text-[#330040]">{location.city}:</span> {location.phone}
              </a>
            ))}
          </div>
        </div>

        <div className="surface-card rounded-2xl border border-gray-100 bg-white p-5 shadow-sm sm:p-8">
          <h3 className="mb-4 font-palatino text-2xl font-semibold text-[#330040]">
            Send us a message
          </h3>

          {submitted ? (
            <p className="rounded-xl bg-green-50 px-4 py-6 text-center font-nunito text-green-700">
              Thank you, {form.name || "friend"}! We have received your message and
              will get back to you soon.
            </p>
          ) : (
            <form onSubmit={handleSubmit} className="flex flex-col gap-4">
              <div aria-hidden="true" className="absolute left-[-9999px] h-px w-px overflow-hidden">
                <label>
                  Website
                  <input
                    name="website"
                    tabIndex={-1}
                    autoComplete="off"
                    value={form.website}
                    onChange={handleChange}
                  />
                </label>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <input
                  name="name"
                  value={form.name}
                  onChange={handleChange}
                  required
                  placeholder="Your name"
                  className="w-full rounded-xl border border-gray-200 bg-white p-3 font-nunito transition focus:border-[#9550a7] focus:outline-none focus:ring-4 focus:ring-[#65007f]/10"
                />
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={handleChange}
                  required
                  placeholder="Your email"
                  className="w-full rounded-xl border border-gray-200 bg-white p-3 font-nunito transition focus:border-[#9550a7] focus:outline-none focus:ring-4 focus:ring-[#65007f]/10"
                />
              </div>
              <textarea
                name="message"
                value={form.message}
                onChange={handleChange}
                required
                rows={5}
                placeholder="How can we help?"
                className="w-full rounded-xl border border-gray-200 bg-white p-3 font-nunito transition focus:border-[#9550a7] focus:outline-none focus:ring-4 focus:ring-[#65007f]/10"
              />
              <div className="flex flex-col gap-2">
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="min-h-11 self-start rounded-full bg-[#65007f] px-6 py-3 font-nunito font-semibold text-white shadow-sm transition duration-200 hover:-translate-y-0.5 hover:bg-[#500066] hover:shadow-md disabled:opacity-70"
                >
                  {isSubmitting ? "Sending..." : "Send Message"}
                </button>
                {error && <p className="text-red-500 font-nunito text-sm">{error}</p>}
              </div>
            </form>
          )}
        </div>

        <Link
          to="/feedback"
          className="surface-card flex items-center gap-4 rounded-2xl border border-gray-100 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md sm:p-6"
        >
          <MessageSquareHeart className="shrink-0 text-[#65007f]" size={28} aria-hidden="true" />
          <span className="flex flex-col gap-1">
            <span className="font-palatino text-xl font-semibold text-[#330040]">Anonymous feedback</span>
            <span className="font-nunito text-sm text-gray-600">
              Something we could do better, or an idea? Tell us without giving your name.
            </span>
          </span>
        </Link>

        <div className="rounded-2xl bg-[#330040] p-6 sm:p-8">
          <h3 className="mb-4 font-palatino text-2xl font-semibold text-white">
            Follow Us
          </h3>
          <SocialLinks />
        </div>

        <ServiceSchedule />
      </div>
    </div>
  );
}
