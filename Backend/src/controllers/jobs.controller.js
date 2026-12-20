const { ApifyClient } = require("apify-client")
const CachedJobs = require("../models/cachedJobs.model")

const sanitizeStr = (val) => (typeof val === "string" ? val.trim() : "")
const isInvalidType = (val) => val !== undefined && val !== null && typeof val !== "string"

const apifyClient = new ApifyClient({
    token: process.env.APIFY_API_TOKEN
})

const ACTORS = {
    linkedin: "curious_coder/linkedin-jobs-scraper",
    naukri: "bebity/naukri-jobs-scraper"
}

const ACTIVE_ACTOR = "linkedin"

const SENIOR_TITLE_REGEX = /\b(senior|sr\.?|staff|principal|lead|architect|manager|director|vp|vice president|head of|chief|cxo|cto|iii|iv|v|sde[\s-]*3|l5|l6)\b/i
const ENTRY_KEYWORD_REGEX = /\b(intern|internship|fresher|junior|jr\.?|entry|trainee|graduate|associate)\b/i

function generateQueryKey(keywords, filters = {}) {
    const kwSegment = keywords
        .map((k) => String(k).trim().toLowerCase().replace(/\s+/g, "-"))
        .filter(Boolean)
        .sort()
        .join("+")

    const loc = (filters.location || "india").trim().toLowerCase().replace(/\s+/g, "-")
    const exp = (filters.experience || "any").trim().toLowerCase()
    const type = (filters.type || "any").trim().toLowerCase()

    return `${kwSegment}::${loc}::${exp}::${type}`
}

function generateLegacyCacheKey(keywords) {
    return keywords
        .map((k) => String(k).trim().toLowerCase())
        .filter(Boolean)
        .sort()
        .join("::")
}

function normaliseJob(item) {
    return {
        title: item.title || item.jobTitle || item.positionName || "N/A",
        company: item.companyName || item.company || item.organization || "N/A",
        location: item.location || item.jobLocation || "N/A",
        url: item.link || item.applyUrl || item.url || item.jobUrl || "#",
        description: item.descriptionText || item.description || item.descriptionHtml || item.jobDescription || item.snippet || ""
    }
}

function buildLinkedInUrl(keyword, filters = {}) {
    const base = "https://www.linkedin.com/jobs/search/"
    const params = new URLSearchParams()
    params.set("keywords", keyword)

    if (filters.location && filters.location.toLowerCase() !== "any") {
        params.set("location", filters.location)
    }

    const expMap = {
        fresher: "1,2",
        mid: "2,3",
        senior: "4,5"
    }
    if (filters.experience && expMap[filters.experience]) {
        params.set("f_E", expMap[filters.experience])
    }

    const typeMap = {
        "full-time": "F",
        "internship": "I",
        "contract": "C",
        "part-time": "P"
    }
    if (filters.type && typeMap[filters.type]) {
        params.set("f_JT", typeMap[filters.type])
    }

    return `${base}?${params.toString()}`
}

// Strip senior/lead titles when fresher filter or entry-level keywords are active
function filterBySeniority(jobs, keywords, filters) {
    const isEntryIntent =
        filters.experience === "fresher" ||
        filters.type === "internship" ||
        keywords.some((k) => ENTRY_KEYWORD_REGEX.test(k))

    if (!isEntryIntent) return jobs

    const filtered = jobs.filter((job) => !SENIOR_TITLE_REGEX.test(job.title || ""))
    return filtered.length > 0 ? filtered : jobs
}

async function recommendJobsController(req, res, next) {
    try {
        const { keywords } = req.body || {}

        if (!keywords || !Array.isArray(keywords) || keywords.length === 0 || !keywords.every((k) => typeof k === "string" && k.trim())) {
            return res.status(400).json({ message: "keywords must be a non-empty array of strings." })
        }

        const rawLoc = req.query.location !== undefined ? req.query.location : req.body?.location
        const rawExp = req.query.exp !== undefined ? req.query.exp : req.body?.exp
        const rawType = req.query.type !== undefined ? req.query.type : req.body?.type

        if (isInvalidType(rawLoc) || isInvalidType(rawExp) || isInvalidType(rawType)) {
            return res.status(400).json({ message: "Filter parameters (location, exp, type) must be strings." })
        }

        const safeKeywords = keywords.slice(0, 3)
        const inferredExp = safeKeywords.some((k) => ENTRY_KEYWORD_REGEX.test(k)) ? "fresher" : "any"

        const filters = {
            location: sanitizeStr(rawLoc) || "India",
            experience: sanitizeStr(rawExp) || inferredExp,
            type: sanitizeStr(rawType) || "any"
        }

        const queryKey = generateQueryKey(safeKeywords, filters)
        const cacheKey = generateLegacyCacheKey(safeKeywords)

        const cachedEntry = await CachedJobs.findOne({ queryKey })
        if (cachedEntry && cachedEntry.jobs && cachedEntry.jobs.length > 0) {
            const userId = req.user?.id || req.user?._id
            if (userId) {
                try {
                    await CachedJobs.updateOne({ _id: cachedEntry._id }, { $addToSet: { users: userId } })
                } catch (updateErr) {
                    console.error("[jobs/recommend] Failed to associate user with cached entry:", updateErr.message)
                }
            }

            return res.status(200).json({
                message: "Job recommendations fetched successfully.",
                jobs: filterBySeniority(cachedEntry.jobs, safeKeywords, filters),
                cached: true,
                queryKey
            })
        }

        const scrapeResults = await Promise.allSettled(
            safeKeywords.map((keyword) =>
                apifyClient.actor(ACTORS[ACTIVE_ACTOR]).call(
                    {
                        urls: [buildLinkedInUrl(keyword, filters)],
                        count: 8
                    },
                    { waitSecs: 90 }
                )
            )
        )

        const allJobs = []
        for (const result of scrapeResults) {
            if (result.status !== "fulfilled") {
                console.error("[jobs/recommend] Apify actor call failed:", result.reason)
                continue
            }

            const { defaultDatasetId } = result.value
            const { items } = await apifyClient.dataset(defaultDatasetId).listItems({ limit: 8 })

            for (const item of items) {
                if (item && !item.error && (item.title || item.link)) {
                    allJobs.push(normaliseJob(item))
                }
            }
        }

        const seen = new Set()
        const deduped = []
        for (const job of allJobs) {
            if (!seen.has(job.url)) {
                seen.add(job.url)
                deduped.push(job)
            }
        }

        const jobs = filterBySeniority(deduped, safeKeywords, filters).slice(0, 15)

        if (jobs.length > 0) {
            try {
                const userId = req.user?.id || req.user?._id
                await CachedJobs.findOneAndUpdate(
                    { queryKey },
                    {
                        $setOnInsert: {
                            queryKey,
                            cacheKey,
                            keywords: safeKeywords,
                            filters,
                            createdAt: new Date()
                        },
                        $set: { jobs },
                        ...(userId ? { $addToSet: { users: userId } } : {})
                    },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            } catch (cacheErr) {
                console.error("[jobs/recommend] Failed to cache Apify results:", cacheErr.message)
            }
        }

        res.status(200).json({
            message: "Job recommendations fetched successfully.",
            jobs,
            cached: false,
            queryKey
        })
    } catch (err) {
        next(err)
    }
}

async function getPastRecommendationsController(req, res, next) {
    try {
        const userId = req.user?.id || req.user?._id
        let entries = []

        if (userId) {
            entries = await CachedJobs.find({
                $or: [{ users: userId }, { user: userId }]
            }).sort({ createdAt: -1 }).limit(30)
        }

        const seen = new Set()
        const pastJobs = []

        for (const entry of entries) {
            if (!Array.isArray(entry.jobs)) continue
            for (const job of entry.jobs) {
                if (!job || !job.title || job.title === "N/A") continue
                const key = (job.url && job.url !== "#") ? job.url : `${job.title}::${job.company}`
                if (!seen.has(key)) {
                    seen.add(key)
                    pastJobs.push({
                        title: job.title,
                        company: job.company,
                        location: job.location,
                        url: job.url,
                        description: job.description,
                        createdAt: entry.createdAt,
                        keywords: entry.keywords
                    })
                }
            }
        }

        res.status(200).json({
            success: true,
            count: pastJobs.length,
            jobs: pastJobs
        })
    } catch (err) {
        next(err)
    }
}

module.exports = { recommendJobsController, getPastRecommendationsController }