// Telegram channels as content sources.
//
// Two public channels feed the site:
//   - the gallery channel's photos, read from Telegram's public web preview
//     (https://t.me/s/<channel>), which carries direct image URLs;
//   - the sermon channel's audio, which that preview only lists ("Audio", no
//     file). Those posts are listed from the preview and then streamed over
//     MTProto as a bot. MTProto has no 20 MB cap (the Bot HTTP API does), so
//     long recordings of 50 MB+ play, and they are served in byte ranges so
//     the browser streams them instead of downloading the whole file first.
//
// Streaming needs TELEGRAM_API_ID, TELEGRAM_API_HASH and TELEGRAM_BOT_TOKEN
// (see .env.example). Without them the audio list still works and each item
// links to its Telegram post instead of playing here.

import { TelegramClient, Api } from "telegram";
import { StringSession } from "telegram/sessions/index.js";
import crypto from "crypto";
import bigInt from "big-integer";
import { query, run } from "./db.js";

export const GALLERY_CHANNEL = process.env.TELEGRAM_GALLERY_CHANNEL || "PossibilityAssemblyMedia";
export const AUDIO_CHANNEL = process.env.TELEGRAM_AUDIO_CHANNEL || "PossibilityAssemblyNation";

const SITE_TIME_ZONE = "Africa/Lagos";
const PAGE_CACHE_MS = 10 * 60 * 1000;
const META_CACHE_MS = 30 * 60 * 1000;
const FETCH_TIMEOUT_MS = 10_000;

// upload.getFile limits: a request may be at most 512 KB, and an offset that
// is a multiple of 512 KB never crosses the 1 MB boundary Telegram forbids.
const PART_SIZE = 512 * 1024;
// Bytes served per range response. Browsers accept a shorter 206 than they
// asked for and request the next range, so a long recording plays as a chain
// of small requests, each well inside a serverless function's limits.
export const STREAM_CHUNK_BYTES = 4 * PART_SIZE;


// ---------------------------------------------------------------------------
// Public web preview scraping
// ---------------------------------------------------------------------------

const pageCache = new Map();

function decodeEntities(text) {
    return text
        .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
        .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)))
        .replace(/&quot;/g, '"')
        .replace(/&#39;|&apos;/g, "'")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&");
}

function htmlToText(html) {
    return decodeEntities(
        html
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, "")
    ).trim();
}

/** "2026-11-01T11:16:01+00:00" -> "2026-11-01", as the date in Ibadan. */
export function localDate(isoDateTime) {
    const date = new Date(isoDateTime);
    if (Number.isNaN(date.getTime())) return null;
    return date.toLocaleDateString("en-CA", { timeZone: SITE_TIME_ZONE });
}

/**
 * Parses one page of https://t.me/s/<channel> into posts, oldest first (the
 * order Telegram renders them). Exported for tests.
 */
export function parseChannelPage(html, channel) {
    const posts = [];
    const blocks = html.split('<div class="tgme_widget_message_wrap').slice(1);
    const postPattern = new RegExp(`data-post="${channel}/(\\d+)"`, "i");

    for (const block of blocks) {
        const idMatch = postPattern.exec(block);
        if (!idMatch) continue;
        const id = Number(idMatch[1]);
        const datetime = /<time datetime="([^"]+)"/.exec(block)?.[1] || null;
        const textHtml = /<div class="tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/.exec(block)?.[1];

        const photos = [];
        for (const [tag] of block.matchAll(/<a class="tgme_widget_message_photo_wrap[^>]*>/g)) {
            const imageUrl = /background-image:url\('([^']+)'\)/.exec(tag)?.[1];
            if (!imageUrl) continue;
            const href = /href="([^"]+)"/.exec(tag)?.[1] || "";
            const photoId = Number(/\/(\d+)(?:\?|$)/.exec(href)?.[1]) || id;
            photos.push({ id: photoId, imageUrl: decodeEntities(imageUrl) });
        }

        posts.push({
            id,
            datetime,
            date: datetime ? localDate(datetime) : null,
            text: textHtml ? htmlToText(textHtml) : "",
            photos,
            isAudio: /tgme_widget_message_document_icon[^"]*\baudio\b/.test(block) ||
                /tgme_widget_message_voice/.test(block),
        });
    }

    const before = /data-before="(\d+)"/.exec(html)?.[1];
    return { posts, nextBefore: before ? Number(before) : null };
}

async function fetchChannelPage(channel, before) {
    const key = `${channel}:${before ?? "latest"}`;
    const cached = pageCache.get(key);
    if (cached && Date.now() - cached.at < PAGE_CACHE_MS) return cached.value;

    const url = new URL(`https://t.me/s/${encodeURIComponent(channel)}`);
    if (before) url.searchParams.set("before", String(before));
    const response = await fetch(url, {
        headers: { "User-Agent": "Mozilla/5.0 (compatible; ChurchWebsite/1.0)" },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Telegram preview returned ${response.status} for ${channel}`);
    const value = parseChannelPage(await response.text(), channel);

    pageCache.set(key, { at: Date.now(), value });
    if (pageCache.size > 200) pageCache.delete(pageCache.keys().next().value);
    return value;
}

/**
 * Walks back through the channel from `before` (or the newest post) until at
 * least `minItems` posts pass `pick`, or `maxPages` pages have been read.
 * Returns the picked posts newest first, plus the cursor for the next call.
 */
async function collectPosts(channel, { before, minItems, maxPages, pick }) {
    const picked = [];
    let cursor = before ?? null;
    let nextBefore = null;

    for (let page = 0; page < maxPages; page += 1) {
        const { posts, nextBefore: older } = await fetchChannelPage(channel, cursor);
        const fresh = posts.filter((post) => (cursor ? post.id < cursor : true) && pick(post));
        picked.push(...fresh.reverse());
        nextBefore = older;
        if (!older || picked.length >= minItems) break;
        cursor = older;
    }

    return { posts: picked, nextBefore };
}

export async function listGalleryPhotos(before) {
    const { posts, nextBefore } = await collectPosts(GALLERY_CHANNEL, {
        before,
        minItems: 24,
        maxPages: 8,
        pick: (post) => post.photos.length > 0,
    });

    const photos = posts.flatMap((post) =>
        post.photos.map((photo, index) => ({
            id: `${post.id}-${index}`,
            imageUrl: photo.imageUrl,
            date: post.date,
            caption: post.text,
            postUrl: `https://t.me/${GALLERY_CHANNEL}/${photo.id}`,
        }))
    );
    return { photos, nextBefore, channelUrl: `https://t.me/${GALLERY_CHANNEL}` };
}

// ---------------------------------------------------------------------------
// MTProto client (bot account)
// ---------------------------------------------------------------------------

export function isStreamingConfigured() {
    return Boolean(
        process.env.TELEGRAM_API_ID && process.env.TELEGRAM_API_HASH && process.env.TELEGRAM_BOT_TOKEN
    );
}

// Telegram cancels a login session ("AUTH_KEY_DUPLICATED") the moment it is
// used from two connections at once, and Vercel runs several copies of this
// API in parallel. So sessions are never shared: they sit in a small pool in
// the database, each request leases a free one, connects, does its work,
// disconnects and hands it back. A new session (one bot login) is only made
// when every existing one is in use, which keeps logins rare enough to stay
// clear of Telegram's flood limits.
const LEASE_MS = 10 * 60 * 1000; // longer than any request may run on Vercel
const MAX_SESSIONS = 8;
const LEASE_WAIT_MS = 500;
const LEASE_ATTEMPTS = 30;
const DEAD_SESSION = /AUTH_KEY_(DUPLICATED|UNREGISTERED|INVALID)|SESSION_(REVOKED|EXPIRED)|USER_DEACTIVATED/;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function isDeadSessionError(error) {
    return DEAD_SESSION.test(error?.errorMessage || error?.message || "");
}

/** Leases a free session from the pool, adding one if all are busy. */
async function leaseSession() {
    const token = crypto.randomUUID();
    for (let attempt = 0; attempt < LEASE_ATTEMPTS; attempt += 1) {
        const now = Date.now();
        // One statement, so two copies can never lease the same row.
        const rows = await query(
            `UPDATE telegram_sessions SET leasedBy = ?, leasedUntil = ?
             WHERE id = (SELECT id FROM telegram_sessions WHERE leasedUntil < ? ORDER BY lastUsed DESC LIMIT 1)
             RETURNING id, session`,
            [token, now + LEASE_MS, now]
        );
        if (rows[0]) return { id: Number(rows[0].id), session: rows[0].session || "", token };

        const [{ count }] = await query("SELECT COUNT(*) AS count FROM telegram_sessions");
        if (Number(count) < MAX_SESSIONS) {
            const { lastID } = await run(
                "INSERT INTO telegram_sessions (session, leasedBy, leasedUntil) VALUES ('', ?, ?)",
                [token, now + LEASE_MS]
            );
            return { id: lastID, session: "", token };
        }
        await sleep(LEASE_WAIT_MS);
    }
    throw new Error("All Telegram connections are busy. Please try again shortly.");
}

async function releaseSession(lease) {
    await run(
        "UPDATE telegram_sessions SET leasedBy = NULL, leasedUntil = 0, lastUsed = ? WHERE id = ? AND leasedBy = ?",
        [Date.now(), lease.id, lease.token]
    ).catch((error) => console.warn("[telegram] Could not release a session:", error.message));
}

async function discardSession(lease) {
    await run("DELETE FROM telegram_sessions WHERE id = ?", [lease.id]).catch(() => {});
}

async function closeClient(client) {
    // destroy() closes every connection, including ones to other data
    // centres. Bounded, because a hung close must not hold the request open.
    await Promise.race([client.destroy().catch(() => {}), sleep(5000)]);
}

/**
 * Runs `fn(client)` with a connected client on a session no one else is
 * using. If Telegram has cancelled the session, it is thrown away and `fn`
 * retried once on another, as long as `canRetry()` says nothing has been sent
 * to the visitor yet.
 */
async function withTelegram(fn, { canRetry = () => true } = {}) {
    for (let attempt = 0; ; attempt += 1) {
        const lease = await leaseSession();
        const client = new TelegramClient(
            new StringSession(lease.session),
            Number(process.env.TELEGRAM_API_ID),
            process.env.TELEGRAM_API_HASH,
            { connectionRetries: 2, autoReconnect: false }
        );
        client.setLogLevel("error");
        let loggedIn = Boolean(lease.session);
        let dead = false;
        try {
            if (lease.session) {
                await client.connect();
            } else {
                await client.start({ botAuthToken: process.env.TELEGRAM_BOT_TOKEN });
                await run("UPDATE telegram_sessions SET session = ? WHERE id = ?", [client.session.save(), lease.id]);
                loggedIn = true;
                console.log(`[telegram] Logged in a new session (#${lease.id}).`);
            }
            return await fn(client);
        } catch (error) {
            dead = isDeadSessionError(error);
            if (dead) console.warn(`[telegram] Session #${lease.id} was cancelled by Telegram; discarding it.`);
            if (!dead || attempt >= 1 || !canRetry()) throw error;
        } finally {
            await closeClient(client);
            if (dead || !loggedIn) await discardSession(lease);
            else await releaseSession(lease);
        }
    }
}

const messageCache = new Map();

function audioDetails(message) {
    const document = message?.media?.document;
    if (!(document instanceof Api.Document)) return null;
    const audio = document.attributes.find((attr) => attr instanceof Api.DocumentAttributeAudio);
    const fileName = document.attributes.find((attr) => attr instanceof Api.DocumentAttributeFilename)?.fileName;
    const mimeType = document.mimeType || "";
    if (!audio && !mimeType.startsWith("audio/")) return null;

    return {
        document,
        mimeType: mimeType || "audio/mpeg",
        size: Number(document.size),
        title: audio?.title || (fileName ? fileName.replace(/\.[^.]+$/, "").replace(/[_]+/g, " ") : ""),
        performer: audio?.performer || "",
        duration: audio?.duration || null,
        caption: message.message || "",
    };
}

/** Fetches audio details for the given post ids, from cache where fresh. */
async function getAudioMessages(ids, { refresh = false, client = null } = {}) {
    const result = new Map();
    const missing = [];
    for (const id of ids) {
        const cached = messageCache.get(id);
        if (!refresh && cached && Date.now() - cached.at < META_CACHE_MS) result.set(id, cached.value);
        else missing.push(id);
    }

    if (missing.length > 0) {
        const fetchMessages = (c) => c.getMessages(AUDIO_CHANNEL, { ids: missing });
        const messages = client ? await fetchMessages(client) : await withTelegram(fetchMessages);
        missing.forEach((id, index) => {
            const value = audioDetails(messages[index]);
            messageCache.set(id, { at: Date.now(), value });
            result.set(id, value);
        });
        if (messageCache.size > 500) messageCache.delete(messageCache.keys().next().value);
    }
    return result;
}

export async function listAudioMessages(before) {
    const { posts, nextBefore } = await collectPosts(AUDIO_CHANNEL, {
        before,
        minItems: 12,
        maxPages: 4,
        pick: (post) => post.isAudio,
    });

    const streaming = isStreamingConfigured();
    let details = new Map();
    if (streaming && posts.length > 0) {
        try {
            details = await getAudioMessages(posts.map((post) => post.id));
        } catch (error) {
            console.error("[telegram] Could not read audio details:", error);
        }
    }

    const items = posts.map((post) => {
        const detail = details.get(post.id);
        const caption = detail?.caption || post.text;
        return {
            id: post.id,
            date: post.date,
            title: detail?.title || caption.split("\n")[0].slice(0, 140) || "",
            performer: detail?.performer || "",
            caption,
            duration: detail?.duration ?? null,
            size: detail?.size ?? null,
            postUrl: `https://t.me/${AUDIO_CHANNEL}/${post.id}`,
            streamable: Boolean(detail),
        };
    });

    return { items, nextBefore, streaming, channelUrl: `https://t.me/${AUDIO_CHANNEL}` };
}

/** Details needed to answer a range request, or null if the post has no audio. */
export async function getAudioFile(id) {
    const details = await getAudioMessages([id]);
    const detail = details.get(id);
    return detail ? { size: detail.size, mimeType: detail.mimeType } : null;
}

function isFileReferenceError(error) {
    return /FILE_REFERENCE_(EXPIRED|INVALID)/.test(error?.errorMessage || error?.message || "");
}

/**
 * Writes bytes [start, end] (inclusive) of the post's audio to `onChunk`, in
 * order. Stops early when `signal` aborts (the listener went away).
 */
export async function streamAudioRange(id, start, end, onChunk, signal) {
    let sent = false;
    const send = async (chunk) => {
        sent = true;
        await onChunk(chunk);
    };
    await withTelegram((client) => streamWithClient(client, id, start, end, send, signal), {
        canRetry: () => !sent,
    });
}

async function streamWithClient(client, id, start, end, onChunk, signal) {
    let detail = (await getAudioMessages([id], { client })).get(id);
    if (!detail) throw new Error("Not an audio post");

    let offset = Math.floor(start / PART_SIZE) * PART_SIZE;
    let dcId = detail.document.dcId;
    let refreshed = false;

    while (offset <= end && !signal?.aborted) {
        const document = detail.document;
        const request = new Api.upload.GetFile({
            location: new Api.InputDocumentFileLocation({
                id: document.id,
                accessHash: document.accessHash,
                fileReference: document.fileReference,
                thumbSize: "",
            }),
            offset: bigInt(offset),
            limit: PART_SIZE,
            precise: false,
        });

        let result;
        try {
            const sender = await client.getSender(dcId);
            result = await client.invokeWithSender(request, sender);
        } catch (error) {
            if (error?.newDc) {
                dcId = error.newDc;
                continue;
            }
            if (isFileReferenceError(error) && !refreshed) {
                // File references expire after a while; a fresh copy of the
                // message carries a new one.
                refreshed = true;
                detail = (await getAudioMessages([id], { refresh: true, client })).get(id);
                if (!detail) throw error;
                continue;
            }
            throw error;
        }

        const bytes = result.bytes;
        if (!bytes || bytes.length === 0) break;
        const sliceStart = Math.max(start - offset, 0);
        const sliceEnd = Math.min(end - offset + 1, bytes.length);
        if (sliceEnd > sliceStart) await onChunk(bytes.subarray(sliceStart, sliceEnd));
        if (bytes.length < PART_SIZE) break;
        offset += PART_SIZE;
    }
}
