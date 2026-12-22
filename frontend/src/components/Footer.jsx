import { Link } from "react-router-dom";
import { useGive } from "../context/giveContext";
import SocialLinks from "./SocialLinks";
import { site } from "../config/site";

const linkClass = "transition duration-150 hover:text-white";

export default function Footer() {
  const { open: openGive } = useGive();

  return (
    <footer className="mt-auto bg-[#330040] px-6 py-10 font-nunito text-gray-400 md:px-10">
      <div className="mx-auto w-full max-w-5xl">
        <SocialLinks className="justify-center border-b border-white/10 pb-8 md:justify-start" />

        <div className="grid grid-cols-2 gap-8 py-8 md:grid-cols-4">
          <nav className="flex flex-col gap-3">
            <h2 className="text-lg font-bold text-white">Explore</h2>
            <ul className="flex flex-col gap-3">
              <li>
                <Link to="/events" className={linkClass}>
                  Events Calendar
                </Link>
              </li>
              <li>
                <Link to="/sermons" className={linkClass}>
                  Sermons
                </Link>
              </li>
              <li>
                <Link to="/gallery" className={linkClass}>
                  Gallery
                </Link>
              </li>
              <li>
                <Link to="/stream" className={linkClass}>
                  Stream
                </Link>
              </li>
            </ul>
          </nav>

          <nav className="flex flex-col gap-3">
            <h2 className="text-lg font-bold text-white">Connect</h2>
            <ul className="flex flex-col gap-3">
              <li>
                <Link to="/about" className={linkClass}>
                  About
                </Link>
              </li>
              <li>
                <button
                  type="button"
                  onClick={openGive}
                  className={`${linkClass} text-left`}
                >
                  Give
                </button>
              </li>
              <li>
                <Link to="/connect" className={linkClass}>
                  Get Connected
                </Link>
              </li>
              <li>
                <Link to="/feedback" className={linkClass}>
                  Anonymous Feedback
                </Link>
              </li>
            </ul>
          </nav>

          <div className="col-span-2 flex flex-col gap-3 md:col-span-2">
            <h2 className="text-lg font-bold text-white">Visit Us</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              {site.locations.map((location) => (
                <address key={location.id} className="not-italic leading-relaxed">
                  <span className="block font-semibold text-white">{location.city}</span>
                  {location.address.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </address>
              ))}
            </div>
            <p className="text-sm text-gray-400">{site.oneFamily}</p>
          </div>
        </div>

        <p className="border-t border-white/10 pt-6 text-xs text-gray-400">
          &copy; {new Date().getFullYear()} Kretim Studios - {site.name}. All rights reserved.
        </p>
      </div>
    </footer>
  );
}
