const crypto = require("crypto")
const mongoose = require("mongoose")
const { extractTextFromPdfBuffer } = require("../services/pdf.service")
const { generateInterviewReport, generateJobKeywords, evaluateAnswerContent } = require("../services/ai.service")
const { computeHybridATS } = require("../services/ats.service")
const interviewReportModel = require("../models/interviewReport.model")
const CachedScores = require("../models/cachedScores.model")

const sanitizeStr = (val) => (typeof val === "string" ? val.trim() : "")

function getProviderConfig(req) {
    return {
        customApiKey: req.headers["x-ai-api-key"] || req.headers["x-api-key"] || null,
        aiProvider: (req.headers["x-ai-provider"] || "default").toLowerCase(),
        aiModel: req.headers["x-ai-model"] || null,
        baseUrl: req.headers["x-ai-base-url"] || null
    }
}

function generateScoreCacheKey({ resumeText, jobDescription, aiProvider = "default", aiModel = "default" }) {
    const normResume = (resumeText || "").trim().replace(/\r\n/g, "\n")
    const normJob = (jobDescription || "").trim().replace(/\r\n/g, "\n")
    const normProvider = (aiProvider || "default").toLowerCase().trim()
    const normModel = (aiModel || "default").toLowerCase().trim()
    const payload = `${normResume}:::${normJob}:::${normProvider}:::${normModel}`
    return crypto.createHash("sha256").update(payload).digest("hex")
}

async function generateInterViewReportController(req, res, next) {
    try {
        if (!req.file || !req.file.buffer) {
            return res.status(400).json({ message: "Resume PDF file is required." })
        }

        let resumeText = ""
        try {
            resumeText = await extractTextFromPdfBuffer(req.file.buffer)
        } catch {
            return res.status(400).json({ message: "Unable to read the uploaded PDF. Please upload a valid text-based PDF." })
        }

        if (resumeText.length < 50) {
            return res.status(400).json({
                message: "This PDF appears to be a scanned image with no selectable text. Please upload a text-based PDF resume (exported from Word, Google Docs, or Overleaf)."
            })
        }

        const { jobDescription } = req.body || {}
        if (jobDescription !== undefined && jobDescription !== null && typeof jobDescription !== "string") {
            return res.status(400).json({ message: "Job description must be a string." })
        }

        const providerConfig = getProviderConfig(req)

        if (!jobDescription || !jobDescription.trim()) {
            const recommendedJobKeywords = await generateJobKeywords({
                resume: resumeText,
                ...providerConfig
            })

            return res.status(200).json({
                mode: "keyword_recommendation",
                recommendedJobKeywords
            })
        }

        const cleanJd = jobDescription.trim()
        const cacheKey = generateScoreCacheKey({
            resumeText,
            jobDescription: cleanJd,
            aiProvider: providerConfig.aiProvider,
            aiModel: providerConfig.aiModel
        })

        let interViewReportByAi
        let isCached = false
        let atsBreakdown = null

        const cachedScore = await CachedScores.findOne({ cacheKey })

        if (cachedScore) {
            isCached = true
            interViewReportByAi = {
                matchScore: cachedScore.matchScore,
                title: cachedScore.title,
                jdKeywords: cachedScore.jdKeywords || [],
                tailoredResume: cachedScore.tailoredResume,
                technicalQuestions: cachedScore.technicalQuestions,
                behavioralQuestions: cachedScore.behavioralQuestions,
                skillGaps: cachedScore.skillGaps,
                preparationPlan: cachedScore.preparationPlan
            }
        } else {
            interViewReportByAi = await generateInterviewReport({
                resume: resumeText,
                jobDescription: cleanJd,
                ...providerConfig
            })

            // Override LLM-guessed matchScore with deterministic Hybrid ATS Eq. (1)
            atsBreakdown = await computeHybridATS({
                resumeText,
                jobDescription: cleanJd,
                explicitJdSkills: interViewReportByAi.jdKeywords || [],
                providerOptions: providerConfig
            })
            interViewReportByAi.matchScore = Math.round(atsBreakdown.atsScore)

            try {
                await CachedScores.findOneAndUpdate(
                    { cacheKey },
                    {
                        cacheKey,
                        matchScore: interViewReportByAi.matchScore,
                        title: interViewReportByAi.title,
                        jdKeywords: interViewReportByAi.jdKeywords || [],
                        tailoredResume: interViewReportByAi.tailoredResume,
                        technicalQuestions: interViewReportByAi.technicalQuestions,
                        behavioralQuestions: interViewReportByAi.behavioralQuestions,
                        skillGaps: interViewReportByAi.skillGaps,
                        preparationPlan: interViewReportByAi.preparationPlan,
                        createdAt: new Date()
                    },
                    { upsert: true, new: true, setDefaultsOnInsert: true }
                )
            } catch (cacheErr) {
                console.error("[interview/report] Failed to cache ATS score:", cacheErr.message)
            }
        }

        const interviewReport = await interviewReportModel.create({
            user: req.user.id,
            resume: resumeText,
            jobDescription: cleanJd,
            ...interViewReportByAi
        })

        res.status(201).json({
            message: "Interview report generated successfully.",
            interviewReport,
            atsBreakdown,
            cached: isCached
        })
    } catch (err) {
        next(err)
    }
}

async function getInterviewReportByIdController(req, res, next) {
    try {
        const { interviewId } = req.params
        if (!mongoose.Types.ObjectId.isValid(interviewId)) {
            return res.status(400).json({ message: "Invalid interview report ID." })
        }

        const interviewReport = await interviewReportModel.findOne({ _id: interviewId, user: req.user.id })
        if (!interviewReport) {
            return res.status(404).json({ message: "Interview report not found." })
        }

        res.status(200).json({
            message: "Interview report fetched successfully.",
            interviewReport
        })
    } catch (err) {
        next(err)
    }
}

async function getAllInterviewReportsController(req, res, next) {
    try {
        const interviewReports = await interviewReportModel.find({ user: req.user.id })
            .sort({ createdAt: -1 })
            .select("-resume -jobDescription -__v -technicalQuestions -behavioralQuestions -skillGaps -preparationPlan")

        res.status(200).json({
            message: "Interview reports fetched successfully.",
            interviewReports
        })
    } catch (err) {
        next(err)
    }
}

async function evaluateAnswerController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const { question, userAnswer, role } = body

        if (!question || typeof question !== "string") {
            return res.status(400).json({ message: "Interview question is required." })
        }
        if (!userAnswer || typeof userAnswer !== "string" || userAnswer.trim().length < 5) {
            return res.status(400).json({ message: "Please write at least a brief answer to evaluate." })
        }
        if (role !== undefined && role !== null && typeof role !== "string") {
            return res.status(400).json({ message: "role must be a string." })
        }

        const evaluation = await evaluateAnswerContent({
            question: question.trim(),
            userAnswer: userAnswer.trim(),
            role: sanitizeStr(role),
            ...getProviderConfig(req)
        })

        return res.status(200).json({
            success: true,
            data: evaluation,
            evaluation
        })
    } catch (err) {
        next(err)
    }
}

module.exports = {
    generateInterViewReportController,
    getInterviewReportByIdController,
    getAllInterviewReportsController,
    evaluateAnswerController
}