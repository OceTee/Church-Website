// Central place for the church's details, so they can be updated in one spot.
//
// The church is one family that meets in two places. Everything shared
// (name, sermons, socials, the online Bible study) lives once at the top; only
// the practical details a visitor needs to turn up (address, service times,
// phone, giving) are listed per location. Neither location is the "main" one:
// they are shown side by side, nearest first.

export const site = {
  name: "CAC Possibility Assembly Nation",
  shortName: "CAC Possibility",
  tagline: "We are excited to welcome you home as part of our church family!",
  oneFamily: "One family, meeting in Ibadan and Scarborough.",
  youtube: {
    channelId: "UCtVJZfShbwIz2dUNgcvIA0g",
    handle: "@cacpossibilityassembly881",
    url: "https://www.youtube.com/@cacpossibilityassembly881",
  },
  contact: {
    email: "cacpossibilityassembly@gmail.com",
  },

  // Service times are 24-hour "HH:MM" in that location's own time zone.
  locations: [
    {
      id: "ibadan",
      city: "Ibadan",
      country: "Nigeria",
      timeZone: "Africa/Lagos",
      timeZoneLabel: "Nigeria time",
      address: ["3 Fatokun Street, Oremeta,", "Aba Apanu, Ologuneru Road,", "Ibadan, Oyo State, Nigeria"],
      phone: "+234 803 835 0175",
      services: [
        { day: "Sunday", name: "First Service", time: "08:00" },
        { day: "Sunday", name: "Second Service", time: "10:00" },
        { day: "Wednesday", name: "Mid Week Service", time: "17:30" },
      ],
      giving: {
        currency: "Naira",
        accountNumber: "0094737421",
        accountName: "CAC POSSIBILITY ASSEMBLY",
        bank: "Access Bank PLC",
      },
    },
    {
      id: "scarborough",
      city: "Scarborough",
      country: "United Kingdom",
      timeZone: "Europe/London",
      timeZoneLabel: "UK time",
      address: ["116 Coldyhill Lane,", "Scarborough,", "YO12 6SD, United Kingdom"],
      phone: "+44 7549 041124",
      services: [{ day: "Sunday", name: "Sunday Service", time: "14:00" }],
      // No UK account yet: the Give window asks UK givers to get in touch.
      // Add { currency, accountNumber or sortCode, accountName, bank } here.
      giving: null,
    },
  ],

  // Gatherings everyone joins online, wherever they are. The time is given in
  // `timeZone` and also shown converted for the other location.
  online: [{ day: "Wednesday", name: "Global Bible Study", time: "20:00", timeZone: "Africa/Lagos" }],

  // Add Instagram/TikTok here once the church has profile URLs (icons
  // "camera" and "music"). They were removed rather than left pointing at the
  // Connect page, which made them look like broken links.
  socials: [
    { label: "CAC Possibility Assembly", icon: "globe", href: "/" },
    { label: "Generational Blessing Mandate", icon: "send", href: "https://t.me/PossibilityAssemblyMedia" },
    { label: "Possibility Assembly Nation Messages", icon: "send", href: "https://t.me/PossibilityAssemblyNation" },
    { label: "Possibility Members", icon: "message-circle", href: "https://chat.whatsapp.com/FHGa9V7QRV09yA8vG2vUKO" },
  ],
};

export const LOCATION_BY_ID = new Map(site.locations.map((location) => [location.id, location]));
