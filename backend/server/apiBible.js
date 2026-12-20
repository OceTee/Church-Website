// Copyrighted Bible versions (NLT, NIV, MSG) for the scripture display, through
// API.Bible (https://api.bible). Their free Starter plan allows non-commercial
// use such as a church website: up to 3 copyrighted Bibles and 5,000 requests
// a month, with the key kept on the server (never in the browser).
//
// Each chapter is fetched once and kept in the database, so a whole service
// costs a handful of requests. API.Bible's terms say cached text must be
// refreshed from them at least every 30 days, so older copies are fetched
// again. Their terms also require the website to report each view through
// FUMS (their fair-use counter): the token for that is passed to the browser,
// which reports it when the text is shown.

import { query, run } from "./db.js";

const API_BASE = "https://rest.api.bible/v1";
const TIMEOUT_MS = 10000;
const REFRESH_MS = 30 * 24 * 60 * 60 * 1000;
// Slightly under 30 days, so a copy is never served past the limit.
const MAX_AGE_MS = REFRESH_MS - 24 * 60 * 60 * 1000;

// The versions this server can provide, by the id the website uses.
// The Starter plan allows three copyrighted Bibles per key: these three.
const VERSIONS = {
    nlt: { abbreviation: "NLT", idVariable: "API_BIBLE_NLT_ID" },
    niv: { abbreviation: "NIV", idVariable: "API_BIBLE_NIV_ID" },
    msg: { abbreviation: "MSG", idVariable: "API_BIBLE_MSG_ID" },
};
const LIST_TTL_MS = 6 * 60 * 60 * 1000;

// USFM book codes, 1 = Genesis … 66 = Revelation (API.Bible chapter ids are "JHN.3").
export const USFM_BOOKS = (
    "GEN,EXO,LEV,NUM,DEU,JOS,JDG,RUT,1SA,2SA,1KI,2KI,1CH,2CH,EZR,NEH,EST,JOB,PSA,PRO,ECC,SNG,ISA,JER,LAM,EZK," +
    "DAN,HOS,JOL,AMO,OBA,JON,MIC,NAM,HAB,ZEP,HAG,ZEC,MAL,MAT,MRK,LUK,JHN,ACT,ROM,1CO,2CO,GAL,EPH,PHP,COL,1TH," +
    "2TH,1TI,2TI,TIT,PHM,HEB,JAS,1PE,2PE,1JN,2JN,3JN,JUD,REV"
).split(",");

export class ApiBibleError extends Error {
    constructor(message, status = 502) {
        super(message);
        this.status = status;
    }
}

function apiKey() {
    return (process.env.API_BIBLE_KEY || "").trim();
}

/**
 * Which versions can be shown: { nlt: true, niv: true, msg: false }. A
 * version counts once the key is set and API.Bible lists it for that key.
 */
export async function apiBibleStatus() {
    const ids = Object.keys(VERSIONS);
    if (!apiKey()) return Object.fromEntries(ids.map((id) => [id, false]));
    const found = await Promise.all(ids.map((id) => bibleId(id).then(() => true, () => false)));
    return Object.fromEntries(ids.map((id, i) => [id, found[i]]));
}

export function isApiBibleVersion(id) {
    return Object.hasOwn(VERSIONS, id);
}

async function apiGet(path) {
    const response = await fetch(`${API_BASE}${path}`, {
        headers: { "api-key": apiKey(), accept: "application/json" },
        signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (response.status === 401 || response.status === 403) {
        throw new ApiBibleError("API.Bible refused the key. Check API_BIBLE_KEY and that the NLT is enabled for it.", 503);
    }
    if (response.status === 429) {
        throw new ApiBibleError("This month's API.Bible allowance is used up.", 503);
    }
    if (!response.ok) throw new ApiBibleError(`API.Bible answered ${response.status}.`);
    return response.json();
}

// The English Bibles this key can use, fetched in one request and kept a while.
let bibleList = null; // { at, request }

function englishBibles() {
    if (!bibleList || Date.now() - bibleList.at > LIST_TTL_MS) {
        const request = apiGet("/bibles?language=eng").then(({ data = [] }) => data);
        bibleList = { at: Date.now(), request };
        request.catch(() => {
            if (bibleList?.request === request) bibleList = null; // retry next time
        });
    }
    return bibleList.request;
}

/** The API.Bible id of a version: from its environment variable, or looked up. */
async function bibleId(versionId) {
    const version = VERSIONS[versionId];
    const fixed = (process.env[version.idVariable] || "").trim();
    if (fixed) return fixed;
    const wanted = version.abbreviation.toLowerCase();
    // Matched on the short name people know ("NIV"), not variants such as "NLTUK".
    const match = (await englishBibles()).find(
        (bible) => String(bible.abbreviationLocal || "").toLowerCase() === wanted
    );
    if (!match) {
        throw new ApiBibleError(`The ${version.abbreviation} is not enabled for this API.Bible key.`, 503);
    }
    return match.id;
}

const tidy = (text) =>
    String(text)
        .replace(/\s+/g, " ")
        .replace(/\s+([,.;:!?’”)])/g, "$1")
        // Text pieces are joined with spaces; NLT dashes are closed ("memorials—one").
        .replace(/\s*—\s*/g, "—")
        .trim();

/**
 * Splits API.Bible chapter content into [{ verse, text }], or
 * { verse, through, text } where a version joins verses into one (The Message
 * prints Psalm 23:1-3 as one block: verse 1 through 3). The JSON form is a
 * tree of paragraphs whose text pieces carry the verse they belong to
 * (attrs.verseId "JHN.3.16", or "PSA.23.1-PSA.23.3" for a joined block);
 * verse-number markers are left out. The plain text form ("[16] For God so
 * loved…") is handled as a fallback.
 */
export function versesFromContent(content) {
    const byVerse = new Map();
    const through = new Map();

    const walk = (node) => {
        if (Array.isArray(node)) {
            node.forEach(walk);
            return;
        }
        if (!node || typeof node !== "object") return;
        // The printed verse number, not part of the text.
        if (node.name === "verse" || node.attrs?.style === "v") return;
        const verseId = node.attrs?.verseId;
        if (node.type === "text" && typeof node.text === "string" && verseId) {
            const [first, last = first] = String(verseId).split("-");
            const number = Number(first.split(".").pop());
            const end = Number(last.split(".").pop());
            if (Number.isInteger(number)) {
                byVerse.set(number, `${byVerse.get(number) || ""} ${node.text}`);
                if (Number.isInteger(end) && end > number) through.set(number, end);
            }
        }
        if (node.items) walk(node.items);
    };

    if (typeof content === "string") {
        const parts = content.split(/\[(\d+)\]/);
        for (let i = 1; i < parts.length; i += 2) {
            byVerse.set(Number(parts[i]), `${byVerse.get(Number(parts[i])) || ""} ${parts[i + 1] || ""}`);
        }
    } else {
        walk(content);
    }

    return [...byVerse.entries()]
        .sort((a, b) => a[0] - b[0])
        .map(([verse, text]) => (through.has(verse) ? { verse, through: through.get(verse), text: tidy(text) } : { verse, text: tidy(text) }))
        .filter((verse) => verse.text);
}

async function fetchChapter(versionId, chapterId) {
    const id = await bibleId(versionId);
    const params = new URLSearchParams({
        "content-type": "json",
        "include-verse-numbers": "true",
        "include-titles": "false",
        "include-notes": "false",
        "include-chapter-numbers": "false",
    });
    const body = await apiGet(`/bibles/${encodeURIComponent(id)}/chapters/${encodeURIComponent(chapterId)}?${params}`);
    const verses = versesFromContent(body.data?.content);
    if (!verses.length) throw new ApiBibleError("API.Bible sent a chapter with no verses in it.");
    return {
        verses,
        copyright: tidy(body.data?.copyright || ""),
        fumsToken: body.meta?.fumsToken || "",
    };
}

/**
 * One chapter of a version: { verses: [{ verse, text }], copyright, fumsToken }.
 * Served from the database when the copy is under 30 days old.
 */
export async function getApiBibleChapter(versionId, bookNr, chapter) {
    if (!isApiBibleVersion(versionId)) throw new ApiBibleError("Unknown version.", 404);
    if (!apiKey()) throw new ApiBibleError(`The ${VERSIONS[versionId].abbreviation} is not set up on this server yet.`, 503);
    const book = USFM_BOOKS[bookNr - 1];
    if (!book || !Number.isInteger(chapter) || chapter < 1 || chapter > 150) {
        throw new ApiBibleError("Unknown chapter.", 404);
    }
    const chapterId = `${book}.${chapter}`;

    const [cached] = await query(
        "SELECT verses, copyright, fumsToken, fetchedAt FROM bible_chapters WHERE version = ? AND chapterId = ?",
        [versionId, chapterId]
    );
    if (cached && Date.now() - Number(cached.fetchedAt) < MAX_AGE_MS) {
        return { verses: JSON.parse(cached.verses), copyright: cached.copyright || "", fumsToken: cached.fumsToken || "" };
    }

    try {
        const fresh = await fetchChapter(versionId, chapterId);
        await run(
            `INSERT INTO bible_chapters (version, chapterId, verses, copyright, fumsToken, fetchedAt)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(version, chapterId) DO UPDATE SET
               verses = excluded.verses, copyright = excluded.copyright,
               fumsToken = excluded.fumsToken, fetchedAt = excluded.fetchedAt`,
            [versionId, chapterId, JSON.stringify(fresh.verses), fresh.copyright, fresh.fumsToken, Date.now()]
        );
        return fresh;
    } catch (error) {
        // API.Bible unreachable for a moment: a copy that is only just past
        // its refresh date is better than nothing during a service.
        if (cached && Date.now() - Number(cached.fetchedAt) < REFRESH_MS) {
            return { verses: JSON.parse(cached.verses), copyright: cached.copyright || "", fumsToken: cached.fumsToken || "" };
        }
        throw error;
    }
}
