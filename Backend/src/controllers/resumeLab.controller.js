const { extractTextFromPdfBuffer } = require("../services/pdf.service")
const {
    auditResumeContent,
    enhanceBulletContent,
    tailorResumeBullets
} = require("../services/ai.service")
const {
    extractResumeBullets,
    partitionJdSkills,
    findUnquantifiedBullets
} = require("../services/faithfulness.service")
const {
    computeHybridATS,
    computeSemanticPreservation
} = require("../services/ats.service")

const VALID_MODES = new Set(["C0", "C1", "C2", "C3"])

const sanitizeStr = (val) => (typeof val === "string" ? val.trim() : "")
const isInvalidType = (val) => val !== undefined && val !== null && typeof val !== "string"

function normalizeMode(mode) {
    const upper = String(mode || "C3").trim().toUpperCase()
    return VALID_MODES.has(upper) ? upper : "C3"
}

function parseJsonField(val, fallback) {
    if (val === undefined || val === null || val === "") return fallback
    if (typeof val !== "string") return val
    try {
        return JSON.parse(val)
    } catch {
        return fallback
    }
}

function getProviderConfig(req) {
    return {
        customApiKey: req.headers["x-ai-api-key"],
        aiProvider: req.headers["x-ai-provider"] || "default",
        aiModel: req.headers["x-ai-model"],
        baseUrl: req.headers["x-ai-base-url"]
    }
}

async function extractResumeFromRequest(req) {
    if (req.file && req.file.buffer) {
        try {
            return await extractTextFromPdfBuffer(req.file.buffer)
        } catch {
            const err = new Error("Unable to parse uploaded PDF. Please upload a valid text-based PDF.")
            err.status = 400
            throw err
        }
    }
    return sanitizeStr(req.body?.resumeText)
}

async function auditResumeController(req, res, next) {
    try {
        if (req.body && isInvalidType(req.body.resumeText)) {
            return res.status(400).json({ message: "resumeText must be a string." })
        }

        const resumeText = await extractResumeFromRequest(req)
        if (!resumeText || resumeText.length < 50) {
            return res.status(400).json({
                message: "Please upload a valid text-based PDF resume or supply at least 50 characters of resume text."
            })
        }

        const providerConfig = getProviderConfig(req)
        const audit = await auditResumeContent({ resumeText, ...providerConfig })

        return res.status(200).json({ success: true, audit })
    } catch (err) {
        next(err)
    }
}

async function enhanceBulletController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const { bullet, targetRole, resumeText, jobDescription, confirmedMetric, mode } = body

        if (!bullet || typeof bullet !== "string" || bullet.trim().length < 5) {
            return res.status(400).json({
                message: "Please provide a bullet point with at least 5 characters to enhance."
            })
        }
        if (isInvalidType(targetRole) || isInvalidType(resumeText) || isInvalidType(jobDescription) || isInvalidType(confirmedMetric)) {
            return res.status(400).json({ message: "Invalid input type provided." })
        }

        const cleanResume = sanitizeStr(resumeText)
        const cleanJd = sanitizeStr(jobDescription)
        const { missingSkills } = cleanJd
            ? partitionJdSkills(cleanResume || bullet, cleanJd)
            : { missingSkills: [] }

        const providerConfig = getProviderConfig(req)
        const result = await enhanceBulletContent({
            bullet: bullet.trim(),
            targetRole: sanitizeStr(targetRole),
            resumeText: cleanResume,
            missingSkills,
            confirmedMetric: sanitizeStr(confirmedMetric),
            mode: normalizeMode(mode),
            ...providerConfig
        })

        return res.status(200).json({
            success: true,
            rewrites: result.rewrites || [],
            verification: result.verification
        })
    } catch (err) {
        next(err)
    }
}

async function tailorResumeController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const { jobDescription } = body
        const mode = normalizeMode(body.mode)
        const isC3 = mode === "C3"

        if (!jobDescription || typeof jobDescription !== "string" || jobDescription.trim().length < 30) {
            return res.status(400).json({
                message: "Please provide a target job description (at least 30 characters)."
            })
        }

        const resumeText = await extractResumeFromRequest(req)
        if (!resumeText || resumeText.length < 50) {
            return res.status(400).json({
                message: "Please upload a valid PDF resume or provide at least 50 characters of resume text."
            })
        }

        const rawBullets = parseJsonField(body.bullets, null)
        const bullets = Array.isArray(rawBullets) && rawBullets.length > 0
            ? rawBullets.map(sanitizeStr).filter((b) => b.length >= 10)
            : extractResumeBullets(resumeText)

        if (bullets.length === 0) {
            return res.status(400).json({
                message: "Could not extract work-experience bullets from the resume."
            })
        }

        // Human-in-the-loop inputs apply strictly to C3 mode
        const rawConfirmedSkills = isC3 ? parseJsonField(body.confirmedSkills, []) : []
        const confirmedSkills = Array.isArray(rawConfirmedSkills)
            ? Array.from(new Set(rawConfirmedSkills.map((s) => sanitizeStr(s).toLowerCase()).filter(Boolean)))
            : []

        const rawConfirmedMetrics = isC3 ? parseJsonField(body.confirmedMetrics, {}) : {}
        const confirmedMetrics = {}
        if (Array.isArray(rawConfirmedMetrics)) {
            for (const entry of rawConfirmedMetrics) {
                const idx = Number(entry?.index)
                const metric = sanitizeStr(entry?.metric)
                if (Number.isInteger(idx) && idx >= 0 && metric) confirmedMetrics[idx] = metric
            }
        } else if (rawConfirmedMetrics && typeof rawConfirmedMetrics === "object") {
            for (const [k, v] of Object.entries(rawConfirmedMetrics)) {
                const idx = Number(k)
                const metric = sanitizeStr(v)
                if (Number.isInteger(idx) && idx >= 0 && metric) confirmedMetrics[idx] = metric
            }
        }

        const cleanJd = jobDescription.trim()
        const providerConfig = getProviderConfig(req)

        const beforeAts = await computeHybridATS({
            resumeText,
            jobDescription: cleanJd,
            providerOptions: providerConfig
        })

        const confirmedSet = new Set(confirmedSkills)
        const effectiveMatchedSkills = Array.from(new Set([...beforeAts.matchedSkills, ...confirmedSkills]))
        const effectiveMissingSkills = beforeAts.missingSkills.filter((s) => !confirmedSet.has(s.toLowerCase()))

        const tailorResult = await tailorResumeBullets({
            bullets,
            resumeText,
            jobDescription: cleanJd,
            matchedSkills: effectiveMatchedSkills,
            missingSkills: effectiveMissingSkills,
            confirmedSkills,
            confirmedMetrics,
            mode,
            ...providerConfig
        })

        let rewrittenResumeText = resumeText
        for (const item of tailorResult.bullets) {
            rewrittenResumeText = rewrittenResumeText.replace(item.original, item.rewritten)
        }
        if (isC3 && confirmedSkills.length > 0) {
            rewrittenResumeText += `\nAdditional Verified Skills: ${confirmedSkills.join(", ")}`
        }

        const [afterAts, semanticPreservation] = await Promise.all([
            computeHybridATS({
                resumeText: rewrittenResumeText,
                jobDescription: cleanJd,
                explicitJdSkills: beforeAts.jdSkills,
                providerOptions: providerConfig
            }),
            computeSemanticPreservation(
                tailorResult.bullets.map((b) => b.original),
                tailorResult.bullets.map((b) => b.rewritten),
                providerConfig
            )
        ])

        return res.status(200).json({
            success: true,
            mode: tailorResult.mode,
            ats: {
                before: beforeAts.atsScore,
                after: afterAts.atsScore,
                deltaATS: Number((afterAts.atsScore - beforeAts.atsScore).toFixed(2)),
                skillCovBefore: beforeAts.skillCov,
                skillCovAfter: afterAts.skillCov,
                deltaSkillCov: Number((afterAts.skillCov - beforeAts.skillCov).toFixed(2)),
                tfidfBefore: beforeAts.tfidfCos,
                tfidfAfter: afterAts.tfidfCos,
                semSimBefore: beforeAts.semSim,
                semSimAfter: afterAts.semSim,
                embeddingSource: afterAts.embeddingSource
            },
            semanticPreservation,
            verification: tailorResult.summary,
            diagnostics: tailorResult.diagnostics,
            bullets: tailorResult.bullets,
            humanInTheLoop: tailorResult.mode === "C3"
                ? {
                    missingSkills: effectiveMissingSkills,
                    confirmedSkills,
                    unquantifiedBullets: findUnquantifiedBullets(bullets),
                    confirmedMetrics
                }
                : null
        })
    } catch (err) {
        next(err)
    }
}

module.exports = {
    auditResumeController,
    enhanceBulletController,
    tailorResumeController
}