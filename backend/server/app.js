import "./env.js";
import express from "express";
import cors from "cors";
import path from "path";
import { fileURLToPath } from "url";
import { query, run, ensureSchema, isRemoteDatabase } from "./db.js";
import {
    issueToken,
    authenticate,
    changePassword,
    requireAuth,
    issueUploadGrant,
    verifyUploadGrant,
    verifySession,
    bearerToken,
    ensureAdminAccount,
    getAdminSetupStatus,
    isAuthDisabled,
} from "./auth.js";
import {
    createUpload,
    uploadField,
    isBlobStorage,
    isValidCategory,
    isSafeMediaUrl,
    isManagedMediaUrl,
    uploadLimits,
    blobStorageLimitBytes,
    blobStorageUsageBytes,
    storeUpload,
    discardUpload,
    removeStoredFile,
    ensureUploadsRoot,
    handleUploadError,
} from "./uploads.js";
import { rateLimit } from "./rateLimit.js";
import { ApiBibleError, apiBibleStatus, getApiBibleChapter, isApiBibleVersion } from "./apiBible.js";
import {
    listGalleryPhotos,
    listAudioMessages,
    getAudioFile,
    streamAudioRange,
    isStreamingConfigured,
    STREAM_CHUNK_BYTES,
} from "./telegram.js";
import {
    isTranscriptionConfigured,
    isValidCallbackSecret,
    listTranscriptions,
    getTranscription,
    startTranscription,
    applyReport,
    deleteTranscription,
} from "./transcriptions.js";
import nodemailer from "nodemailer";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.join(__dirname, "..");
const IS_PRODUCTION_LIKE = process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

// The church is in Ibadan, so "today" for a record with no date is the date
// there, not in UTC (which is still yesterday until 1am local time).
const SITE_TIME_ZONE = "Africa/Lagos";

const app = express();

// Set if database initialisation fails on cold start; surfaced by /api/health
// rather than thrown, so a bad deployment still serves its other routes.
let startupError = null;
let initPromise = null;

/**
 * Creates tables/indexes and the first admin account. Never throws: a failure
 * is recorded in `startupError` and the next request retries, so a database
 * blip during a cold start does not leave the instance broken until recycled.
 */
function initialise() {
    if (!initPromise) {
        initPromise = (async () => {
            await ensureSchema();
            await ensureAdminAccount();
            startupError = null;
        })().catch((error) => {
            initPromise = null;
            startupError = error;
            console.error("[startup] Database initialisation failed:", error);
        });
    }
    return initPromise;
}

app.disable("x-powered-by");

// The frontend is a separate app on a different origin, so CORS is required.
// ALLOWED_ORIGIN accepts a comma-separated list of exact origins. Bearer
// tokens are sent in the Authorization header rather than as cookies, so
// `credentials` is deliberately not enabled and no wildcard is used.
const allowedOrigins = (process.env.ALLOWED_ORIGIN || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);

if (allowedOrigins.length > 0) {
    app.use(
        cors({
            origin(origin, callback) {
                // Same-origin and non-browser callers send no Origin header.
                if (!origin || allowedOrigins.includes(origin)) {
                    return callback(null, true);
                }
                // Log it, but do not error: omitting the header is the standard
                // way to reject a cross-origin request, and the browser blocks
                // it. Throwing here would turn every stray call into a 500.
                console.warn(`[cors] blocked cross-origin request from ${origin}`);
                return callback(null, false);
            },
            methods: ["GET", "POST", "DELETE", "OPTIONS"],
            allowedHeaders: ["Content-Type", "Authorization"],
            maxAge: 86400,
        })
    );
} else if (IS_PRODUCTION_LIKE) {
    console.warn(
        "[cors] ALLOWED_ORIGIN is not set. The frontend is served from a different " +
            "origin, so the browser will block its API calls. Set ALLOWED_ORIGIN to " +
            "the frontend's URL."
    );
}

app.use(express.json({ limit: "1mb" }));

app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    next();
});

// Retry a failed cold-start initialisation before handling the request.
app.use(async (req, res, next) => {
    if (startupError) await initialise();
    next();
});

if (!isBlobStorage) {
    // Local development only: Vercel serves these from the CDN instead.
    app.use(
        express.static(path.join(projectRoot, "public"), {
            maxAge: "1d",
        })
    );
    ensureUploadsRoot();
}

const galleryUpload = createUpload("gallery");
const eventsUpload = createUpload("events");
const sermonsUpload = createUpload("sermons");
const birthdaysUpload = createUpload("birthdays");

const GALLERY_FIELD = uploadField("gallery");
const EVENTS_FIELD = uploadField("events");
const SERMONS_FIELD = uploadField("sermons");
const BIRTHDAYS_FIELD = uploadField("birthdays");

// Public endpoints that do real work per request get a per-IP budget. Without
// one, the admin password can be guessed indefinitely and the contact form
// can flood the church inbox and burn through Gmail's daily sending quota.
const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

const loginLimit = rateLimit(
    "login",
    { limit: 10, windowMs: FIFTEEN_MINUTES },
    "Too many sign-in attempts. Please wait 15 minutes and try again."
);
const passwordLimit = rateLimit(
    "password",
    { limit: 10, windowMs: FIFTEEN_MINUTES },
    "Too many attempts. Please wait 15 minutes and try again."
);
const contactLimit = rateLimit(
    "contact",
    { limit: 5, windowMs: ONE_HOUR },
    "You have sent several messages already. Please try again later, or email us directly."
);
// Keyed on a one-way daily code rather than the IP, so the anonymous feedback
// box stores nothing that could identify who used it.
const feedbackLimit = rateLimit(
    "feedback",
    { limit: 5, windowMs: ONE_HOUR, anonymous: true },
    "You have sent several pieces of feedback already. Please try again later."
);

// Upper bounds for admin-entered text, so a bad request cannot store
// megabytes in a single row.
const TEXT_LIMITS = {
    title: 200,
    description: 5000,
    date: 100,
    time: 50,
    speaker: 120,
    body: 100000,
    name: 120,
    wishes: 2000,
    endDate: 100,
    location: 40,
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
// Where an event happens. No location (or "everyone") means the whole church.
const EVENT_LOCATIONS = new Set(["ibadan", "scarborough", "online"]);
const ISO_MONTH = /^\d{4}-\d{2}$/;

function badRequest(res, message) {
    return res.status(400).json({ error: message });
}

function serverError(res, err) {
    console.error(err);
    return res.status(500).json({ error: "Something went wrong. Please try again." });
}

/** A trimmed string field from the request body, or "" if absent/not a string. */
function textField(body, name) {
    const value = body?.[name];
    return typeof value === "string" ? value.trim() : "";
}

/** Returns an error message for the first field that exceeds its limit. */
function lengthError(fields) {
    for (const [name, value] of Object.entries(fields)) {
        if (value.length > TEXT_LIMITS[name]) {
            return `The ${name} is too long (maximum ${TEXT_LIMITS[name]} characters).`;
        }
    }
    return null;
}

function today() {
    // en-CA formats as YYYY-MM-DD.
    return new Intl.DateTimeFormat("en-CA", { timeZone: SITE_TIME_ZONE }).format(new Date());
}

/**
 * The blob client sends `clientPayload` as a JSON string. Dashboards built
 * before that was fixed sent a plain object, so both shapes are accepted.
 */
function parseClientPayload(raw) {
    if (raw && typeof raw === "object") return raw;
    if (typeof raw !== "string") return {};
    try {
        const value = JSON.parse(raw);
        return value && typeof value === "object" ? value : {};
    } catch {
        return {};
    }
}

// --- ROOT / HEALTH ENDPOINTS ---
app.get("/api", (req, res) => {
    res.json({ status: "ok", message: "CAC Possibility API is running." });
});

async function databaseStatus() {
    try {
        await query("SELECT 1");
        return { ok: true, error: null };
    } catch (error) {
        return { ok: false, error: error.message };
    }
}

// Public configuration check so a misconfigured deployment can be diagnosed
// from a browser. Reports booleans only: no error text, which can contain
// hostnames, and nothing about the admin password's strength, which would
// tell an attacker whether guessing it is worthwhile.
app.get("/api/health", async (req, res) => {
    const status = getAdminSetupStatus();
    const database = await databaseStatus();
    const authDisabled = isAuthDisabled();
    const ready = database.ok && (status.ok || authDisabled);

    res.status(ready ? 200 : 503).json({
        status: ready ? "ok" : "needs-attention",
        database: database.ok ? "ok" : "unreachable",
        startupFailed: Boolean(startupError),
        storage: isBlobStorage ? "vercel-blob" : "local-disk",
        authSecretConfigured: Boolean(process.env.AUTH_SECRET),
        authDisabled,
        adminAccount: status.ok ? "created" : "missing",
        adminProblem: status.problem,
        contactEmailConfigured: Boolean(process.env.EMAIL_USER && process.env.EMAIL_PASS),
    });
});

// The same check with the detail an administrator needs to fix a problem.
app.get("/api/health/details", requireAuth, async (req, res) => {
    const status = getAdminSetupStatus();
    const database = await databaseStatus();

    res.json({
        database: database.ok ? "ok" : `unreachable: ${database.error}`,
        startupError: startupError ? startupError.message : null,
        passwordWarning: status.passwordWarning,
    });
});

// Daily Vercel Cron check. Requires CRON_SECRET and never exposes usage data
// publicly. Capacity limits must match this project's actual plan allowances.
app.get("/api/maintenance/monitor", async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.get("authorization") !== `Bearer ${secret}`) {
        return res.sendStatus(401);
    }

    try {
        const database = await databaseStatus();
        const alerts = [];
        if (!database.ok) alerts.push("Turso database is unreachable.");
        if (!isRemoteDatabase) alerts.push("Production API is using local SQLite fallback.");
        else {
            const usage = await databaseStorageUsageBytes();
            const limit = tursoStorageLimitBytes();
            if (usage / limit >= 0.85) alerts.push(`Turso storage is at ${Math.round((usage / limit) * 100)}% (${usage} of ${limit} bytes).`);
        }
        if (!isBlobStorage) alerts.push("Vercel Blob is not configured.");
        else {
            const usage = await blobStorageUsageBytes();
            const limit = blobStorageLimitBytes();
            if (usage / limit >= 0.85) alerts.push(`Vercel Blob storage is at ${Math.round((usage / limit) * 100)}% (${usage} of ${limit} bytes).`);
        }
        const admin = getAdminSetupStatus();
        if (!admin.ok && !isAuthDisabled()) alerts.push(`Admin setup needs attention: ${admin.problem || "account missing"}.`);
        if (startupError) alerts.push("Database initialization previously failed on this instance.");

        if (alerts.length && process.env.EMAIL_USER?.trim() && process.env.EMAIL_PASS?.trim()) {
            const email = process.env.EMAIL_USER.trim();
            const transporter = nodemailer.createTransport({
                service: "gmail",
                auth: { user: email, pass: process.env.EMAIL_PASS.replace(/\s+/g, "") },
            });
            await transporter.sendMail({
                from: `"CAC Website Monitor" <${email}>`,
                to: (process.env.EMAIL_RECEIVER || email).trim(),
                subject: "CAC website maintenance alert",
                text: alerts.join("\n"),
            });
        }
        return res.json({ ok: alerts.length === 0, alerts });
    } catch (error) {
        console.error("[monitor] Daily check failed:", error);
        return res.status(503).json({ ok: false, alerts: ["Maintenance check failed; inspect Vercel logs."] });
    }
});

// Tells the admin dashboard which upload transport to use. Large files cannot
// travel through a serverless function body, so on Vercel the browser uploads
// straight to Vercel Blob and only sends the resulting URL here.
app.get("/api/config", (req, res) => {
    res.json({
        uploadMode: isBlobStorage ? "direct" : "server",
        authMode: isAuthDisabled() ? "disabled" : "required",
        maxBytes: {
            gallery: uploadLimits("gallery").maximumSizeInBytes,
            events: uploadLimits("events").maximumSizeInBytes,
            sermons: uploadLimits("sermons").maximumSizeInBytes,
            birthdays: uploadLimits("birthdays").maximumSizeInBytes,
        },
    });
});

// --- AUTH ENDPOINTS ---
app.post("/api/auth/login", loginLimit, async (req, res) => {
    const { password } = req.body || {};
    const admin = await authenticate(password);

    if (!admin) {
        const status = getAdminSetupStatus();
        if (!status.ok) {
            // Distinguish "the deployment is misconfigured" from "wrong
            // password", otherwise this looks like a failed login forever.
            return res.status(503).json({
                error:
                    status.problem ||
                    "The server is still starting up. Please try again in a moment.",
                code: "ADMIN_NOT_CONFIGURED",
            });
        }
        return res.status(401).json({ error: "Incorrect password" });
    }
    return res.json({ token: issueToken(admin.version) });
});

app.get("/api/auth/session", requireAuth, (req, res) => {
    res.json({ authenticated: true });
});

// Changing the password retires every existing session, including this one, so
// the response carries a freshly signed token for the new version.
app.post("/api/auth/password", requireAuth, passwordLimit, async (req, res) => {
    const { currentPassword, newPassword } = req.body || {};

    const result = await changePassword(currentPassword, newPassword);
    if (result.error) {
        return res.status(400).json({ error: result.error });
    }

    res.json({ token: issueToken(result.version) });
});

// --- DIRECT-TO-BLOB UPLOAD ---
// The Vercel blob client cannot attach the admin bearer token to its own
// request, so the dashboard first exchanges its session for a short-lived,
// single-category upload grant which is passed as a query parameter.
app.post("/api/uploads/grant", requireAuth, (req, res) => {
    const { category } = req.body || {};
    if (!isValidCategory(category)) {
        return badRequest(res, "Unknown upload category.");
    }
    res.json({ grant: issueUploadGrant(category) });
});

app.post("/api/blob-upload", async (req, res) => {
    if (!isBlobStorage) {
        return badRequest(res, "Direct uploads are only available on Vercel Blob storage.");
    }

    // The Vercel Blob client talks to this endpoint using an event envelope,
    // never a plain form body:
    //   { type: "blob.generate-client-token", payload: { pathname, clientPayload } }
    //   { type: "blob.upload-completed",    payload: { ... } }
    // Anything else is not a valid upload request.
    const body = req.body || {};
    const type = body.type;
    if (type !== "blob.generate-client-token" && type !== "blob.upload-completed") {
        return res.status(400).json({ error: "Invalid upload request." });
    }

    try {
        // The blob client cannot send the admin bearer token, so the dashboard
        // first exchanges its session for a short-lived single-category grant
        // and passes it as a query parameter instead. A bearer token is still
        // accepted, but only if it survives a password change like any other.
        if (type === "blob.generate-client-token") {
            const { category } = parseClientPayload(body.payload?.clientPayload);
            const grant = String(req.query.grant || "");
            const authorized =
                (await verifySession(bearerToken(req))) ||
                (grant ? verifyUploadGrant(grant, category) : null);
            if (!authorized) {
                return res.status(401).json({ error: "Authentication required" });
            }
        }

        const request = new Request(`https://${req.headers.host}${req.originalUrl}`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify(body),
        });

        const { handleUpload } = await import("@vercel/blob/client");

        const result = await handleUpload({
            body,
            request,
            onBeforeGenerateToken: async (pathname, clientPayload) => {
                const { category } = parseClientPayload(clientPayload);
                if (!isValidCategory(category)) {
                    throw new Error("Unknown upload category.");
                }
                return {
                    // Phones name every photo IMG_0001.jpg or image.jpg, and
                    // Vercel Blob refuses to overwrite an existing pathname,
                    // so every upload gets a unique suffix.
                    addRandomSuffix: true,
                    ...uploadLimits(category),
                };
            },
        });

        // handleUpload returns a plain object ({ type, clientToken } or
        // { type, response: "ok" }), not a Response, so send it directly.
        res.type("application/json").send(JSON.stringify(result));
    } catch (error) {
        serverError(res, error);
    }
});

// --- GALLERY ENDPOINTS ---
function isDatabaseFullError(error) {
    const details = `${error?.code || ""} ${error?.message || ""} ${error?.cause?.message || ""}`;
    return /SQLITE_FULL|database or disk is full|database.{0,20}full|storage.{0,20}(limit|full|exceed)/i.test(
        details
    );
}

// Turso's storage allowance is plan-level and can differ by account. Set
// TURSO_STORAGE_LIMIT_BYTES to this database's practical share of that limit.
const DEFAULT_TURSO_STORAGE_LIMIT_BYTES = 5 * 1024 * 1024 * 1024;

function tursoStorageLimitBytes() {
    const configured = Number(process.env.TURSO_STORAGE_LIMIT_BYTES);
    return Number.isSafeInteger(configured) && configured > 0
        ? configured
        : DEFAULT_TURSO_STORAGE_LIMIT_BYTES;
}

async function databaseStorageUsageBytes() {
    const [pageCount, freePages, pageSize] = await Promise.all([
        query("PRAGMA page_count"),
        query("PRAGMA freelist_count"),
        query("PRAGMA page_size"),
    ]);
    const allocatedPages = Number(pageCount[0]?.page_count);
    const reusablePages = Number(freePages[0]?.freelist_count ?? 0);
    const bytesPerPage = Number(pageSize[0]?.page_size);
    if (![allocatedPages, reusablePages, bytesPerPage].every(Number.isFinite)) {
        throw new Error("Could not read database storage usage.");
    }
    // Deleted rows can leave reusable SQLite pages even when the file itself
    // does not shrink. Count only pages still holding live data.
    return Math.max(0, allocatedPages - reusablePages) * bytesPerPage;
}

async function prepareDatabaseCapacity() {
    if (!isRemoteDatabase) return 0;

    const threshold = Math.floor(tursoStorageLimitBytes() * 0.85);
    let usage = await databaseStorageUsageBytes();
    let removedPhotos = 0;
    // Reserve one page for the new photo record. Its metadata is small, but
    // this also covers an insert that crosses a page boundary.
    while (usage + 4096 > threshold) {
        const removed = await deleteOldestGalleryPhoto({ databaseFirst: true });
        if (!removed) {
            throw Object.assign(
                new Error("Turso storage is at its 85% safety threshold, and no older gallery photos remain to remove."),
                { status: 409 }
            );
        }
        removedPhotos += 1;
        const updatedUsage = await databaseStorageUsageBytes();
        if (updatedUsage >= usage) {
            throw Object.assign(
                new Error("An older photo was removed, but database storage usage did not decrease yet. Please retry shortly."),
                { status: 503 }
            );
        }
        usage = updatedUsage;
    }
    return removedPhotos;
}

/**
 * Removes one oldest gallery photo owned by this app. A database-first delete
 * is used when an insert fails from SQLITE_FULL so its freed pages can be
 * reused before we retry the insert.
 */
async function deleteOldestGalleryPhoto({ databaseFirst = false } = {}) {
    const photos = await query(
        "SELECT id, imageUrl FROM gallery ORDER BY createdAt ASC, id ASC"
    );

    for (const photo of photos) {
        if (!isManagedMediaUrl(photo.imageUrl)) continue;

        if (databaseFirst) {
            const result = await run("DELETE FROM gallery WHERE id = ?", [photo.id]);
            if (result.changes === 0) continue;
            await removeStoredFile(photo.imageUrl);
            return photo;
        }

        // For a Blob quota error, delete the object first so the next upload
        // retry has a chance to reclaim storage. Keep the database row if the
        // object could not be removed.
        if (!(await removeStoredFile(photo.imageUrl))) continue;
        await run("DELETE FROM gallery WHERE id = ?", [photo.id]);
        return photo;
    }

    return null;
}

async function insertGalleryWithRecovery(imageUrl, date) {
    while (true) {
        try {
            return await run("INSERT INTO gallery (imageUrl, date) VALUES (?, ?)", [imageUrl, date]);
        } catch (error) {
            if (!isDatabaseFullError(error)) throw error;

            const removed = await deleteOldestGalleryPhoto({ databaseFirst: true });
            if (!removed) {
                // Avoid leaving the just-uploaded object orphaned when there
                // are no older managed gallery photos left to clean up.
                await removeStoredFile(imageUrl);
                throw error;
            }
            console.warn(`[gallery] Database full; removed oldest photo ${removed.id} and retrying.`);
        }
    }
}

// --- TELEGRAM CHANNELS (public gallery photos and sermon audio) ---

function beforeCursor(req) {
    const before = Number(req.query.before);
    return Number.isInteger(before) && before > 0 ? before : undefined;
}

app.get("/api/telegram/gallery", async (req, res) => {
    try {
        res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600");
        res.json(await listGalleryPhotos(beforeCursor(req)));
    } catch (err) {
        console.error("[telegram] Gallery fetch failed:", err);
        res.status(502).json({ error: "The Telegram gallery could not be loaded just now." });
    }
});

app.get("/api/telegram/audio", async (req, res) => {
    try {
        res.setHeader("Cache-Control", "public, max-age=300, s-maxage=600");
        res.json(await listAudioMessages(beforeCursor(req)));
    } catch (err) {
        console.error("[telegram] Audio list failed:", err);
        res.status(502).json({ error: "The audio messages could not be loaded just now." });
    }
});

// Serves one byte range of a Telegram audio post. Always answers 206 with at
// most STREAM_CHUNK_BYTES, which audio elements handle by requesting the
// next range, so long recordings play without the whole file being fetched.
app.get("/api/telegram/audio/:id/stream", async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) return badRequest(res, "Invalid audio id.");
    if (!isStreamingConfigured()) {
        return res.status(503).json({ error: "Audio streaming is not set up on this server." });
    }

    let file;
    try {
        file = await getAudioFile(id);
    } catch (err) {
        console.error("[telegram] Audio lookup failed:", err);
        return res.status(502).json({ error: "The audio could not be loaded just now." });
    }
    if (!file) return res.status(404).json({ error: "Audio not found." });

    const { size, mimeType } = file;
    const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || "");
    let start = 0;
    let end = size - 1;
    if (range) {
        if (range[1] === "" && range[2] !== "") {
            start = Math.max(size - Number(range[2]), 0); // suffix: last N bytes
        } else {
            start = Number(range[1] || 0);
            if (range[2] !== "") end = Math.min(Number(range[2]), size - 1);
        }
    }
    if (start >= size || start > end) {
        res.setHeader("Content-Range", `bytes */${size}`);
        return res.status(416).end();
    }
    end = Math.min(end, start + STREAM_CHUNK_BYTES - 1);

    res.status(206);
    res.setHeader("Accept-Ranges", "bytes");
    res.setHeader("Content-Type", mimeType);
    res.setHeader("Content-Length", String(end - start + 1));
    res.setHeader("Content-Range", `bytes ${start}-${end}/${size}`);
    res.setHeader("Cache-Control", "public, max-age=86400");
    if (req.method === "HEAD") return res.end();

    const aborted = new AbortController();
    res.on("close", () => aborted.abort());
    try {
        await streamAudioRange(
            id,
            start,
            end,
            (chunk) =>
                new Promise((resolve) => {
                    if (res.destroyed || res.write(chunk)) return resolve();
                    const done = () => {
                        res.off("drain", done);
                        res.off("close", done);
                        resolve();
                    };
                    res.once("drain", done);
                    res.once("close", done);
                }),
            aborted.signal
        );
        res.end();
    } catch (err) {
        console.error(`[telegram] Streaming audio ${id} failed:`, err);
        // Headers are already sent; cutting the response tells the player to retry.
        res.destroy(err);
    }
});

// --- SERMON TRANSCRIPTION (runs on GitHub Actions; see transcriptions.js) ---

function jobId(req) {
    const id = Number(req.params.id);
    return Number.isInteger(id) && id > 0 ? id : null;
}

app.get("/api/transcriptions", requireAuth, async (req, res) => {
    try {
        res.json({ configured: isTranscriptionConfigured(), jobs: await listTranscriptions() });
    } catch (err) {
        serverError(res, err);
    }
});

app.get("/api/transcriptions/:id", requireAuth, async (req, res) => {
    const id = jobId(req);
    if (!id) return badRequest(res, "Invalid job id.");
    try {
        const job = await getTranscription(id);
        if (!job) return res.status(404).json({ error: "Transcription not found." });
        res.json(job);
    } catch (err) {
        serverError(res, err);
    }
});

app.post("/api/transcriptions", requireAuth, async (req, res) => {
    const audioId = Number(req.body?.audioId);
    if (!Number.isInteger(audioId) || audioId <= 0) return badRequest(res, "Choose a recording.");
    if (!isTranscriptionConfigured()) {
        return res.status(503).json({ error: "Transcription is not set up on the server yet." });
    }
    const title = typeof req.body.title === "string" ? req.body.title.slice(0, 200) : null;
    const date = typeof req.body.date === "string" && ISO_DATE.test(req.body.date) ? req.body.date : null;
    try {
        res.status(201).json(await startTranscription({ audioId, title, date }));
    } catch (err) {
        console.error("[transcribe] Could not start the job:", err);
        res.status(502).json({ error: err.message || "Could not start the transcription." });
    }
});

// Called by the GitHub Actions job, authenticated by the shared secret.
app.post("/api/transcriptions/:id/report", async (req, res) => {
    if (!isValidCallbackSecret(req.get("X-Transcribe-Secret"))) {
        return res.status(401).json({ error: "Unauthorised." });
    }
    const id = jobId(req);
    if (!id) return badRequest(res, "Invalid job id.");
    try {
        const result = await applyReport(id, req.body || {});
        res.status(result.status).json(result.error ? { error: result.error } : { ok: true });
    } catch (err) {
        serverError(res, err);
    }
});

app.delete("/api/transcriptions/:id", requireAuth, async (req, res) => {
    const id = jobId(req);
    if (!id) return badRequest(res, "Invalid job id.");
    try {
        if (!(await deleteTranscription(id))) return res.status(404).json({ error: "Transcription not found." });
        res.json({ message: "Deleted" });
    } catch (err) {
        serverError(res, err);
    }
});

app.get("/api/gallery", async (req, res) => {
    try {
        // Newest photo first, by the date it was taken. Older photos carry a
        // free-text date ("June 2026") that cannot be sorted, so they are
        // placed by the day they were uploaded instead.
        const photos = await query(
            `SELECT * FROM gallery
             ORDER BY CASE
                 WHEN date GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]' THEN date
                 ELSE substr(createdAt, 1, 10)
             END DESC, createdAt DESC, id DESC`
        );
        res.json(photos);
    } catch (err) {
        serverError(res, err);
    }
});

app.post(
    "/api/gallery",
    requireAuth,
    galleryUpload.single(GALLERY_FIELD),
    async (req, res) => {
        try {
            const date = textField(req.body, "date");
            const existingUrl = textField(req.body, "imageUrl");

            // The browser may have uploaded straight to blob already, in which
            // case the dashboard sends a JSON body with the URL and no file.
            // Accept either, but never insert without an image.
            if (!req.file && !existingUrl) {
                return badRequest(res, "No image uploaded");
            }

            const problem =
                lengthError({ date }) ||
                (existingUrl && !isSafeMediaUrl(existingUrl) ? "Invalid image URL." : null);
            if (problem) {
                discardUpload(req.file);
                return badRequest(res, problem);
            }

            const imageUrl = existingUrl || (await storeUpload("gallery", req.file));
            const photoDate = date || today();

            const result = await insertGalleryWithRecovery(imageUrl, photoDate);

            res.status(201).json({ id: result.lastID, imageUrl, date: photoDate });
        } catch (err) {
            serverError(res, err);
        }
    }
);

// Called only after an authenticated admin's direct Blob upload fails with a
// quota/capacity error. Each call removes one oldest managed photo; the client
// retries and asks again only if the Blob store still rejects the upload.
app.post("/api/gallery/cleanup-oldest", requireAuth, async (req, res) => {
    try {
        const removed = await deleteOldestGalleryPhoto();
        if (!removed) {
            return res.status(409).json({
                error: "No older gallery photos are available to clear storage.",
            });
        }
        res.json({ deleted: true, id: removed.id });
    } catch (err) {
        serverError(res, err);
    }
});

// Proactive guard for direct uploads. Vercel Blob usage is discovered by
// listing the store, then oldest gallery objects are removed until the next
// upload keeps total storage at or below 85% of the configured ceiling.
app.post("/api/gallery/prepare-upload", requireAuth, async (req, res) => {
    const incomingBytes = Number(req.body?.sizeBytes);
    if (
        !Number.isSafeInteger(incomingBytes) ||
        incomingBytes < 1 ||
        incomingBytes > uploadLimits("gallery").maximumSizeInBytes
    ) {
        return badRequest(res, "Invalid gallery photo size.");
    }

    try {
        const removedDatabasePhotos = await prepareDatabaseCapacity();
        if (!isBlobStorage) {
            return res.json({ thresholdPercent: 85, removedPhotos: 0, removedDatabasePhotos });
        }

        const limit = blobStorageLimitBytes();
        const threshold = Math.floor(limit * 0.85);
        let usage = await blobStorageUsageBytes();
        let removedPhotos = 0;

        while (usage + incomingBytes > threshold) {
            const removed = await deleteOldestGalleryPhoto();
            if (!removed) {
                return res.status(409).json({
                    error:
                        "Blob storage is at its 85% safety threshold, and no more app-managed gallery photos are available to remove.",
                });
            }

            removedPhotos += 1;
            const updatedUsage = await blobStorageUsageBytes();
            if (updatedUsage >= usage) {
                return res.status(503).json({
                    error:
                        "An older gallery photo was removed, but Vercel has not reported lower Blob usage yet. Please retry shortly.",
                });
            }
            usage = updatedUsage;
        }

        res.json({ thresholdPercent: 85, removedPhotos, removedDatabasePhotos });
    } catch (err) {
        if (err.status === 409 || err.status === 503) {
            return res.status(err.status).json({ error: err.message });
        }
        serverError(res, err);
    }
});

app.delete("/api/gallery/:id", requireAuth, async (req, res) => {
    try {
        const photos = await query("SELECT * FROM gallery WHERE id = ?", [req.params.id]);
        if (photos.length > 0) {
            await removeStoredFile(photos[0].imageUrl);
            await run("DELETE FROM gallery WHERE id = ?", [req.params.id]);
        }
        res.json({ message: "Deleted successfully" });
    } catch (err) {
        serverError(res, err);
    }
});

// --- BIBLE TEXT FOR THE SCRIPTURE DISPLAY ---
// Which copyrighted versions this server can provide ({ nlt: true, niv: true, msg: true }).
app.get("/api/bible/status", async (req, res) => {
    try {
        res.json({ versions: await apiBibleStatus() });
    } catch (err) {
        console.error("[bible]", err.message);
        res.json({ versions: {} });
    }
});

// One chapter of a copyrighted version, for the media team only (it uses up
// the church's monthly API.Bible allowance). :book is 1-66.
app.get("/api/bible/:version/:book/:chapter", requireAuth, async (req, res) => {
    const version = req.params.version;
    const book = Number(req.params.book);
    const chapter = Number(req.params.chapter);
    if (!isApiBibleVersion(version) || !Number.isInteger(book) || !Number.isInteger(chapter)) {
        return res.status(404).json({ error: "Unknown chapter." });
    }
    try {
        res.set("Cache-Control", "private, max-age=86400");
        res.json(await getApiBibleChapter(version, book, chapter));
    } catch (err) {
        if (err instanceof ApiBibleError) return res.status(err.status).json({ error: err.message });
        console.error("[bible]", err.message);
        res.status(502).json({ error: "Could not get the text from API.Bible just now." });
    }
});

// --- EVENTS ENDPOINTS ---
app.get("/api/events", async (req, res) => {
    try {
        const events = await query("SELECT * FROM events ORDER BY date ASC, time ASC, id ASC");
        res.json(events);
    } catch (err) {
        serverError(res, err);
    }
});

app.post(
    "/api/events",
    requireAuth,
    eventsUpload.single(EVENTS_FIELD),
    async (req, res) => {
        try {
            const fields = {
                title: textField(req.body, "title"),
                description: textField(req.body, "description"),
                date: textField(req.body, "date"),
                endDate: textField(req.body, "endDate"),
                time: textField(req.body, "time"),
                location: textField(req.body, "location"),
            };
            const existingUrl = textField(req.body, "flyerUrl");

            // An event is a single day unless an end date after the start is
            // given, in which case it runs over every day between the two.
            const multiDay = Boolean(fields.endDate) && fields.endDate !== fields.date;

            const problem =
                (!fields.title || !fields.date || !fields.time
                    ? "Title, date and time are required"
                    : null) ||
                lengthError(fields) ||
                (multiDay && !(ISO_DATE.test(fields.date) && ISO_DATE.test(fields.endDate))
                    ? "Start and end dates must both be real dates."
                    : null) ||
                (multiDay && fields.endDate < fields.date
                    ? "The end date cannot be before the start date."
                    : null) ||
                (fields.location && fields.location !== "everyone" && !EVENT_LOCATIONS.has(fields.location)
                    ? "Unknown event location."
                    : null) ||
                (existingUrl && !isSafeMediaUrl(existingUrl) ? "Invalid flyer URL." : null);
            if (problem) {
                discardUpload(req.file);
                return badRequest(res, problem);
            }

            const flyerUrl = existingUrl
                ? existingUrl
                : req.file
                  ? await storeUpload("events", req.file)
                  : null;

            const { title, description, date, time } = fields;
            const endDate = multiDay ? fields.endDate : null;
            const location = EVENT_LOCATIONS.has(fields.location) ? fields.location : null;
            const result = await run(
                "INSERT INTO events (title, description, date, endDate, time, flyerUrl, location) VALUES (?, ?, ?, ?, ?, ?, ?)",
                [title, description, date, endDate, time, flyerUrl, location]
            );

            res.status(201).json({
                id: result.lastID,
                title,
                description,
                date,
                endDate,
                time,
                flyerUrl,
                location,
            });
        } catch (err) {
            serverError(res, err);
        }
    }
);

app.delete("/api/events/:id", requireAuth, async (req, res) => {
    try {
        const events = await query("SELECT * FROM events WHERE id = ?", [req.params.id]);
        if (events.length > 0 && events[0].flyerUrl) {
            await removeStoredFile(events[0].flyerUrl);
        }
        await run("DELETE FROM events WHERE id = ?", [req.params.id]);
        res.json({ message: "Deleted successfully" });
    } catch (err) {
        serverError(res, err);
    }
});

// --- SERMONS ENDPOINTS ---
// Sermons are written text. The list leaves out the body, which can be tens of
// kilobytes each; the full text comes from GET /api/sermons/:id.
app.get("/api/sermons", async (req, res) => {
    try {
        const sermons = await query(
            `SELECT id, title, speaker, speakerImageUrl, date, createdAt
             FROM sermons ORDER BY date DESC, createdAt DESC, id DESC`
        );
        res.json(sermons);
    } catch (err) {
        serverError(res, err);
    }
});

app.get("/api/sermons/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id < 1) {
            return res.status(404).json({ error: "Sermon not found" });
        }
        const sermons = await query("SELECT * FROM sermons WHERE id = ?", [id]);
        if (sermons.length === 0) {
            return res.status(404).json({ error: "Sermon not found" });
        }
        res.json(sermons[0]);
    } catch (err) {
        serverError(res, err);
    }
});

app.post(
    "/api/sermons",
    requireAuth,
    sermonsUpload.single(SERMONS_FIELD),
    async (req, res) => {
        try {
            const fields = {
                title: textField(req.body, "title"),
                speaker: textField(req.body, "speaker"),
                body: textField(req.body, "body"),
                date: textField(req.body, "date"),
            };
            const existingUrl = textField(req.body, "speakerImageUrl");

            // The speaker photo is optional: without one the site shows the
            // speaker's initials instead.
            const problem =
                (!fields.title || !fields.speaker || !fields.body
                    ? "Title, speaker and sermon text are required"
                    : null) ||
                lengthError(fields) ||
                (existingUrl && !isSafeMediaUrl(existingUrl) ? "Invalid speaker photo URL." : null);
            if (problem) {
                discardUpload(req.file);
                return badRequest(res, problem);
            }

            const speakerImageUrl = existingUrl
                ? existingUrl
                : req.file
                  ? await storeUpload("sermons", req.file)
                  : null;
            const { title, speaker, body } = fields;
            const date = fields.date || today();

            const result = await run(
                "INSERT INTO sermons (title, speaker, speakerImageUrl, body, date) VALUES (?, ?, ?, ?, ?)",
                [title, speaker, speakerImageUrl, body, date]
            );

            res.status(201).json({ id: result.lastID, title, speaker, speakerImageUrl, body, date });
        } catch (err) {
            serverError(res, err);
        }
    }
);

app.delete("/api/sermons/:id", requireAuth, async (req, res) => {
    try {
        const sermons = await query("SELECT * FROM sermons WHERE id = ?", [req.params.id]);
        if (sermons.length > 0) {
            await removeStoredFile(sermons[0].speakerImageUrl);
            await run("DELETE FROM sermons WHERE id = ?", [req.params.id]);
        }
        res.json({ message: "Deleted successfully" });
    } catch (err) {
        serverError(res, err);
    }
});

// --- BIRTHDAYS ENDPOINTS ---
// A birthday is celebrated on the home page on its date, then deleted along
// with its photo. "Today" here is the date in the UK, the westernmost of the
// church's two locations: it is never ahead of Ibadan, so a birthday is only
// removed once it is over in both places.

function earliestChurchToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London" }).format(new Date());
}

/**
 * Deletes birthdays whose date has passed, and their photos. Run before every
 * read, so expired rows never reach a visitor and need no scheduled job.
 */
async function purgePastBirthdays() {
    const expired = await query("SELECT id, photoUrl FROM birthdays WHERE date < ?", [
        earliestChurchToday(),
    ]);
    for (const birthday of expired) {
        await removeStoredFile(birthday.photoUrl);
        await run("DELETE FROM birthdays WHERE id = ?", [birthday.id]);
    }
}

// Public: `?month=YYYY-MM` returns that month's birthdays, which the home page
// requests for the current month. Without it, every upcoming birthday is
// returned for the admin panel.
app.get("/api/birthdays", async (req, res) => {
    try {
        await purgePastBirthdays();

        const month = String(req.query.month || "");
        if (month && !ISO_MONTH.test(month)) {
            return badRequest(res, "month must be YYYY-MM.");
        }

        const birthdays = month
            ? await query(
                  "SELECT * FROM birthdays WHERE substr(date, 1, 7) = ? ORDER BY date ASC, id ASC",
                  [month]
              )
            : await query("SELECT * FROM birthdays ORDER BY date ASC, id ASC");
        res.json(birthdays);
    } catch (err) {
        serverError(res, err);
    }
});

app.post(
    "/api/birthdays",
    requireAuth,
    birthdaysUpload.single(BIRTHDAYS_FIELD),
    async (req, res) => {
        try {
            const fields = {
                name: textField(req.body, "name"),
                wishes: textField(req.body, "wishes"),
                date: textField(req.body, "date"),
            };
            const existingUrl = textField(req.body, "photoUrl");

            const problem =
                (!fields.name || !fields.wishes || !fields.date
                    ? "The celebrant's name, birthday and wishes are required"
                    : null) ||
                (!req.file && !existingUrl ? "The celebrant's photo is required" : null) ||
                lengthError(fields) ||
                (!ISO_DATE.test(fields.date) ? "The birthday must be a date (YYYY-MM-DD)." : null) ||
                (fields.date < earliestChurchToday() ? "That birthday has already passed." : null) ||
                // The photo is always uploaded through the dashboard, so only
                // a file in this site's own storage is accepted.
                (existingUrl && !isManagedMediaUrl(existingUrl) ? "Invalid photo URL." : null);
            if (problem) {
                discardUpload(req.file);
                return badRequest(res, problem);
            }

            const photoUrl = existingUrl || (await storeUpload("birthdays", req.file));
            const { name, wishes, date } = fields;
            const result = await run(
                "INSERT INTO birthdays (name, wishes, photoUrl, date) VALUES (?, ?, ?, ?)",
                [name, wishes, photoUrl, date]
            );

            res.status(201).json({ id: result.lastID, name, wishes, photoUrl, date });
        } catch (err) {
            serverError(res, err);
        }
    }
);

app.delete("/api/birthdays/:id", requireAuth, async (req, res) => {
    try {
        const birthdays = await query("SELECT * FROM birthdays WHERE id = ?", [req.params.id]);
        if (birthdays.length > 0) {
            await removeStoredFile(birthdays[0].photoUrl);
            await run("DELETE FROM birthdays WHERE id = ?", [req.params.id]);
        }
        res.json({ message: "Deleted successfully" });
    } catch (err) {
        serverError(res, err);
    }
});

// --- CONTACT ENDPOINT ---
function escapeHtml(value) {
    return String(value).replace(
        /[&<>"']/g,
        (character) =>
            ({
                "&": "&amp;",
                "<": "&lt;",
                ">": "&gt;",
                '"': "&quot;",
                "'": "&#39;",
            })[character]
    );
}

// Bounds for an endpoint anyone on the internet can call. Without a cap this is
// an open relay pointed at the church's Gmail, and it can also be used to burn
// through the account's daily sending quota. 300/254/5000 comfortably covers a
// real enquiry.
const NAME_MAX = 300;
const EMAIL_MAX = 254;
const MESSAGE_MAX = 5000;

app.post("/api/contact", contactLimit, async (req, res) => {
    const { name, email, message, website } = req.body || {};

    // Honeypot: `website` is a field hidden from people but filled in by most
    // spam bots. Report success so the bot moves on, and send nothing.
    if (typeof website === "string" && website.trim() !== "") {
        return res.json({ message: "Thanks — your message has been sent." });
    }

    const senderName = typeof name === "string" ? name.trim() : "";
    const senderEmail = typeof email === "string" ? email.trim() : "";
    const body = typeof message === "string" ? message.trim() : "";

    if (!senderName || !senderEmail || !body) {
        return badRequest(res, "Name, email, and message are required.");
    }

    if (
        senderName.length > NAME_MAX ||
        senderEmail.length > EMAIL_MAX ||
        body.length > MESSAGE_MAX
    ) {
        return badRequest(res, "That message is too long to send.");
    }

    const { EMAIL_USER, EMAIL_PASS, EMAIL_RECEIVER } = process.env;

    if (!EMAIL_USER?.trim() || !EMAIL_PASS?.trim()) {
        console.error(
            "[contact] EMAIL_USER/EMAIL_PASS are not set. The contact form is " +
                "disabled until they are configured -- see backend/.env.example."
        );
        // 503, not 500: nothing is broken, the feature simply is not switched on.
        return res.status(503).json({
            error: "The contact form is not available at the moment. Please email us directly.",
        });
    }

    // A newline inside a header value is header injection. The subject and the
    // display name are built from user input, so strip CR/LF before they reach
    // the transport. Gmail app passwords are displayed in groups of four and
    // usually get copied with the spaces still in them.
    const headerName = senderName.replace(/[\r\n]+/g, " ").slice(0, 200);
    const headerEmail = senderEmail.replace(/[\r\n]+/g, "").slice(0, EMAIL_MAX);
    const appPassword = EMAIL_PASS.replace(/\s+/g, "");

    try {
        const { default: nodemailer } = await import("nodemailer");

        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: { user: EMAIL_USER.trim(), pass: appPassword },
        });

        await transporter.sendMail({
            from: `"CAC Possibility Website" <${EMAIL_USER.trim()}>`,
            replyTo: headerEmail,
            to: (EMAIL_RECEIVER || EMAIL_USER).trim(),
            subject: `New contact message from ${headerName}`,
            text: `New message from the website contact form:\n\nName: ${senderName}\nEmail: ${senderEmail}\n\nMessage:\n${body}`,
            // Escaped: this body is attacker-controlled and lands in a mailbox.
            html: `<p>New message from the website contact form:</p>
                   <p><strong>Name:</strong> ${escapeHtml(senderName)}<br/>
                   <strong>Email:</strong> ${escapeHtml(senderEmail)}</p>
                   <p><strong>Message:</strong></p>
                   <p>${escapeHtml(body).replace(/\n/g, "<br/>")}</p>`,
        });

        res.json({ message: "Thanks — your message has been sent." });
    } catch (err) {
        // Nearly always a credential problem: 2FA not enabled, app password
        // revoked or mistyped, quota exhausted. Log the code so it is
        // diagnosable from the Vercel logs, but do not hand SMTP detail to the
        // sender.
        console.error(
            `[contact] send failed: code=${err?.code ?? "?"} status=${err?.responseCode ?? "?"} ${err?.message ?? ""}`.trim()
        );
        res.status(502).json({
            error: "Your message could not be sent just now. Please try again, or email us directly.",
        });
    }
});

// --- ANONYMOUS FEEDBACK ---
// A suggestion box for the church. It asks for no name or email, sends the
// email without a reply-to address, stores nothing in the database, and its
// rate limit keeps only a one-way daily code (see anonymousClientKey), so the
// church receives the words and nothing about who wrote them. The message is
// never logged.
const FEEDBACK_TOPICS = {
    worship: "Worship and services",
    teaching: "Preaching and teaching",
    welcome: "Welcome and fellowship",
    children: "Children and youth",
    media: "Media, sound and livestream",
    facilities: "Building and facilities",
    idea: "An idea or suggestion",
    other: "Something else",
};
const FEEDBACK_PLACES = { ibadan: "Ibadan", scarborough: "Scarborough", online: "Online" };

app.post("/api/feedback", feedbackLimit, async (req, res) => {
    const { message, topic, location, website } = req.body || {};

    // Honeypot, as on the contact form.
    if (typeof website === "string" && website.trim() !== "") {
        return res.json({ message: "Thank you. Your feedback has been sent anonymously." });
    }

    const body = typeof message === "string" ? message.trim() : "";
    if (!body) return badRequest(res, "Please write your feedback before sending.");
    if (body.length > MESSAGE_MAX) return badRequest(res, "That feedback is too long to send.");

    const topicLabel = FEEDBACK_TOPICS[topic] || "Not given";
    const placeLabel = FEEDBACK_PLACES[location] || "Not given";

    const { EMAIL_USER, EMAIL_PASS, EMAIL_RECEIVER } = process.env;
    if (!EMAIL_USER?.trim() || !EMAIL_PASS?.trim()) {
        console.error("[feedback] EMAIL_USER/EMAIL_PASS are not set, so feedback cannot be sent.");
        return res.status(503).json({ error: "The feedback box is not available at the moment. Please try again later." });
    }

    try {
        const { default: nodemailer } = await import("nodemailer");
        const transporter = nodemailer.createTransport({
            service: "gmail",
            auth: { user: EMAIL_USER.trim(), pass: EMAIL_PASS.replace(/\s+/g, "") },
        });
        const note =
            "Sent anonymously through the website's feedback box. The website did not ask for a name or " +
            "email, keeps no copy, and did not record who sent it.";
        await transporter.sendMail({
            from: `"CAC Possibility Feedback" <${EMAIL_USER.trim()}>`,
            // Deliberately no replyTo: there is no one to reply to.
            to: (EMAIL_RECEIVER || EMAIL_USER).trim(),
            subject: `Anonymous feedback: ${topicLabel}`,
            text: `${note}\n\nTopic: ${topicLabel}\nAbout: ${placeLabel}\n\nFeedback:\n${body}`,
            html: `<p><em>${escapeHtml(note)}</em></p>
                   <p><strong>Topic:</strong> ${escapeHtml(topicLabel)}<br/>
                   <strong>About:</strong> ${escapeHtml(placeLabel)}</p>
                   <p><strong>Feedback:</strong></p>
                   <p>${escapeHtml(body).replace(/\n/g, "<br/>")}</p>`,
        });
        res.json({ message: "Thank you. Your feedback has been sent anonymously." });
    } catch (err) {
        // The error code only: never the feedback itself.
        console.error(`[feedback] send failed: code=${err?.code ?? "?"} status=${err?.responseCode ?? "?"}`);
        res.status(502).json({ error: "Your feedback could not be sent just now. Please try again in a few minutes." });
    }
});

app.use(handleUploadError);

// Unknown API routes should answer with JSON, not an HTML stack trace.
app.use("/api", (req, res) => {
    res.status(404).json({ error: "Not found" });
});

// Fallback error handler (4 args are required for Express to treat it as
// an error handler, even though `_next` is unused here).
app.use((err, req, res, _next) => {
    serverError(res, err);
});

// Create tables/indexes and the first admin account on cold start, so a fresh
// database just works. This never throws: on Vercel a throw here means the
// function never finishes booting, which takes down every route. A failure is
// reported through `/api/health` and retried on the next request instead.
await initialise();

export default app;
