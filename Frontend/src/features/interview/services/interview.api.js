import { api } from "../../../lib/axios"
import axios from "axios"

export const BYOK_STORAGE_KEY = "byok_ai_config"

export const getStoredByokConfig = () => {
    try {
        const raw = localStorage.getItem(BYOK_STORAGE_KEY)
        if (raw) return JSON.parse(raw)
    } catch (e) {
        console.error("Failed to parse BYOK config:", e)
    }
    return {
        provider: "default",
        apiKey: "",
        model: "",
        endpoint: "http://localhost:11434"
    }
}

export const saveByokConfig = (config) => {
    localStorage.setItem(BYOK_STORAGE_KEY, JSON.stringify(config))
}

api.interceptors.request.use((config) => {
    try {
        const byok = getStoredByokConfig()
        if (byok && byok.provider && byok.provider !== "default") {
            config.headers["x-ai-provider"] = byok.provider
            if (byok.apiKey) config.headers["x-ai-api-key"] = byok.apiKey
            if (byok.model) config.headers["x-ai-model"] = byok.model
            if (byok.provider === "ollama" && byok.endpoint) {
                config.headers["x-ai-base-url"] = byok.endpoint
            }
        }
    } catch (err) {
        console.error("Interceptor failed to attach BYOK headers:", err)
    }
    return config
})

// Client-side Ollama fallback when deployed on cloud (cloud backend cannot reach user's localhost)
async function generateViaOllama({ jobDescription, byokConfig }) {
    const endpoint = (byokConfig.endpoint || "http://localhost:11434").replace(/\/$/, "")
    const model = byokConfig.model || "qwen3:8b"

    const prompt = `Analyze the target job description and return ONLY valid JSON (no markdown fences):
Target Job Description:
${jobDescription || "Full Stack Software Engineer"}

Schema:
{
  "title": "Target Role Title",
  "matchScore": 80,
  "jdKeywords": ["string"],
  "tailoredResume": {
    "name": "Candidate name",
    "contact": {"email": "", "phone": "", "location": "", "linkedin": "", "website": ""},
    "summary": "Targeted summary",
    "education": [],
    "experience": [],
    "projects": [],
    "skills": []
  },
  "technicalQuestions": [{ "question": "string", "intention": "string", "answer": "string" }],
  "behavioralQuestions": [{ "question": "string", "intention": "string", "answer": "string" }],
  "skillGaps": [{ "skill": "string", "severity": "low | medium | high" }],
  "preparationPlan": [{ "day": 1, "focus": "string", "tasks": ["string"] }]
}`

    const ollamaResponse = await axios.post(`${endpoint}/api/generate`, {
        model,
        prompt,
        format: "json",
        stream: false
    })

    if (!ollamaResponse.data?.response) {
        throw new Error(`Ollama returned an empty response. Verify model via 'ollama pull ${model}'.`)
    }

    let parsed
    try {
        parsed = JSON.parse(ollamaResponse.data.response)
    } catch {
        const cleaned = ollamaResponse.data.response.replace(/```json|```/gi, "").trim()
        parsed = JSON.parse(cleaned)
    }

    const localReport = {
        _id: "local-ollama-" + Date.now(),
        title: parsed.title || "Target Position (Local AI)",
        createdAt: new Date().toISOString(),
        matchScore: typeof parsed.matchScore === "number" ? parsed.matchScore : 80,
        jobDescription: jobDescription || "",
        jdKeywords: Array.isArray(parsed.jdKeywords) ? parsed.jdKeywords : [],
        tailoredResume: parsed.tailoredResume || null,
        technicalQuestions: Array.isArray(parsed.technicalQuestions) ? parsed.technicalQuestions : [],
        behavioralQuestions: Array.isArray(parsed.behavioralQuestions) ? parsed.behavioralQuestions : [],
        skillGaps: Array.isArray(parsed.skillGaps) ? parsed.skillGaps : [],
        preparationPlan: Array.isArray(parsed.preparationPlan) ? parsed.preparationPlan : []
    }

    localStorage.setItem("local_report_" + localReport._id, JSON.stringify(localReport))

    return {
        message: "Interview report generated locally via Ollama.",
        interviewReport: localReport
    }
}

export const generateInterviewReport = async ({ jobDescription, resumeFile }) => {
    const byok = getStoredByokConfig()

    if (byok && byok.provider === "ollama" && import.meta.env.MODE === "production") {
        return await generateViaOllama({ jobDescription, byokConfig: byok })
    }

    const formData = new FormData()
    formData.append("jobDescription", jobDescription)
    if (resumeFile) formData.append("resume", resumeFile)

    const response = await api.post("/api/interview/", formData, {
        headers: { "Content-Type": "multipart/form-data" }
    })
    return response.data
}

export const getInterviewReportById = async (interviewId) => {
    if (interviewId && interviewId.startsWith("local-")) {
        const stored = localStorage.getItem("local_report_" + interviewId)
        if (stored) return { interviewReport: JSON.parse(stored) }
    }
    const response = await api.get(`/api/interview/report/${interviewId}`)
    return response.data
}

export const getAllInterviewReports = async () => {
    const response = await api.get("/api/interview/")
    return response.data
}

export const generateResumePdf = async ({ interviewReportId, reportData }) => {
    let report = reportData
    if (!report && interviewReportId) {
        const res = await getInterviewReportById(interviewReportId)
        report = res?.interviewReport
    }
    const { downloadClientResumePdf } = await import("../components/ResumePdfDocument")
    return await downloadClientResumePdf(report)
}

export const getRecommendedJobs = async (keywords, filters = {}) => {
    const params = new URLSearchParams()
    if (filters.location && filters.location !== "any") params.append("location", filters.location)
    if (filters.experience && filters.experience !== "any") params.append("exp", filters.experience)
    if (filters.type && filters.type !== "any") params.append("type", filters.type)

    const queryString = params.toString()
    const url = queryString ? `/api/jobs/recommend?${queryString}` : "/api/jobs/recommend"
    const response = await api.post(url, { keywords })
    return response.data
}

export const PAST_JOBS_STORAGE_KEY = "past_recommended_jobs"

export const getLocalPastJobs = () => {
    try {
        const raw = localStorage.getItem(PAST_JOBS_STORAGE_KEY)
        if (raw) return JSON.parse(raw)
    } catch (e) {
        console.error("Failed to read past recommended jobs:", e)
    }
    return []
}

export const saveLocalPastJobs = (newJobs) => {
    if (!Array.isArray(newJobs) || newJobs.length === 0) return
    try {
        const existing = getLocalPastJobs()
        const seen = new Set()
        const merged = []

        for (const job of [...newJobs, ...existing]) {
            if (!job || !job.title || job.title === "N/A") continue
            const key = (job.url && job.url !== "#") ? job.url : `${job.title}::${job.company || ""}`
            if (!seen.has(key)) {
                seen.add(key)
                merged.push(job)
            }
        }
        localStorage.setItem(PAST_JOBS_STORAGE_KEY, JSON.stringify(merged.slice(0, 100)))
    } catch (e) {
        console.error("Failed to persist past recommended jobs:", e)
    }
}

export const getPastRecommendations = async () => {
    try {
        const response = await api.get("/api/jobs/past-recommendations")
        return response.data
    } catch {
        return { success: false, jobs: [] }
    }
}

export async function getSavedJobs() {
    const response = await api.get("/api/saved-jobs")
    return response.data
}

export async function createSavedJob(job) {
    const response = await api.post("/api/saved-jobs", job)
    return response.data
}

export async function updateSavedJob(id, updates) {
    const response = await api.patch(`/api/saved-jobs/${id}`, updates)
    return response.data
}

export async function deleteSavedJob(id) {
    const response = await api.delete(`/api/saved-jobs/${id}`)
    return response.data
}

export async function generateOutreach(payload) {
    const response = await api.post("/api/outreach/generate", payload)
    return response.data
}

export async function auditResume({ resumeFile, resumeText }) {
    if (resumeFile) {
        const formData = new FormData()
        formData.append("resume", resumeFile)
        const response = await api.post("/api/resume-lab/audit", formData, {
            headers: { "Content-Type": "multipart/form-data" }
        })
        return response.data
    }
    const response = await api.post("/api/resume-lab/audit", { resumeText })
    return response.data
}

export async function enhanceResumeBullet({ bullet, targetRole, confirmedMetric = "", mode = "C3" }) {
    const response = await api.post("/api/resume-lab/enhance-bullet", {
        bullet,
        targetRole,
        confirmedMetric,
        mode
    })
    return response.data
}

export async function evaluateAnswer({ question, userAnswer, role }) {
    const response = await api.post("/api/interview/evaluate-answer", { question, userAnswer, role })
    return response.data
}