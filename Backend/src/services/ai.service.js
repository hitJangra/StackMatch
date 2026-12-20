const { GoogleGenAI } = require("@google/genai")
const { z } = require("zod")
const { zodToJsonSchema } = require("zod-to-json-schema")
const { verifyBullet, aggregateVerification } = require("./faithfulness.service")

const defaultAi = new GoogleGenAI({
    apiKey: process.env.GOOGLE_GENAI_API_KEY
})

class ConcurrencyQueue {
    constructor(maxConcurrent = 2) {
        this.maxConcurrent = maxConcurrent
        this.currentRunning = 0
        this.queue = []
    }

    async run(task) {
        if (this.currentRunning >= this.maxConcurrent) {
            await new Promise((resolve) => this.queue.push(resolve))
        }
        this.currentRunning++
        try {
            return await task()
        } finally {
            this.currentRunning--
            if (this.queue.length > 0) this.queue.shift()()
        }
    }
}

const aiConcurrencyQueue = new ConcurrencyQueue(2)
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
const RETRY_DELAYS = [1000, 2500, 5000]

function isTransientError(err) {
    if (!err) return false
    const status = err.status || err.statusCode || err.response?.status || err.error?.code
    if (status === 503 || status === 429 || status === 500) return true

    const msg = String(err.message || "").toLowerCase()
    return (
        msg.includes("503") || msg.includes("429") || msg.includes("500") ||
        msg.includes("unavailable") || msg.includes("resource_exhausted") ||
        msg.includes("rate limit") || msg.includes("overloaded") ||
        msg.includes("econnreset") || msg.includes("etimedout")
    )
}

function parseAiJson(rawText) {
    if (!rawText || typeof rawText !== "string") {
        throw new Error("Invalid or empty response received from AI model.")
    }
    const cleaned = rawText
        .trim()
        .replace(/^```(?:json|JSON)?\s*/i, "")
        .replace(/\s*```$/i, "")
        .trim()

    return JSON.parse(cleaned)
}

const MODEL_CATALOG = {
    gemini: ["gemini-3.5-flash-lite", "gemini-3.8", "gemini-4-helium"],
    groq: ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"],
    ollama: ["qwen3:8b", "gemma4:12b", "phi4:14b"],
    openai: (process.env.OPENAI_MODELS || "")
        .split(",")
        .map((m) => m.trim())
        .filter(Boolean)
}

async function callGeminiWithRetry({ client, primaryModel, contents, config }) {
    const modelChain = Array.from(new Set([
        primaryModel || MODEL_CATALOG.gemini[0],
        ...MODEL_CATALOG.gemini
    ]))

    let lastError = null

    for (const currentModel of modelChain) {
        for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
            try {
                return await aiConcurrencyQueue.run(() =>
                    client.models.generateContent({ model: currentModel, contents, config })
                )
            } catch (err) {
                lastError = err
                if (!isTransientError(err)) throw err
                if (attempt < RETRY_DELAYS.length) {
                    await wait(RETRY_DELAYS[attempt] + Math.floor(Math.random() * 300))
                } else {
                    break
                }
            }
        }
    }

    console.error("[AI Service] Gemini retries exhausted:", lastError?.message)
    const err = new Error("AI engine is experiencing high traffic. Please retry in a few seconds.")
    err.status = 503
    err.statusCode = 503
    throw err
}

async function callOpenAiCompatible({ url, apiKey, model, prompt, schemaDescription, providerName }) {
    let lastError = null

    for (let attempt = 0; attempt <= 2; attempt++) {
        try {
            const headers = { "Content-Type": "application/json" }
            if (apiKey) headers.Authorization = `Bearer ${apiKey}`

            const body = {
                model,
                temperature: 0.2,
                messages: [
                    {
                        role: "system",
                        content: `You are a precise career assistant. Output ONLY valid JSON with no markdown fences matching this schema:\n${schemaDescription}`
                    },
                    { role: "user", content: prompt }
                ]
            }

            if (providerName !== "ollama") {
                body.response_format = { type: "json_object" }
            } else {
                body.format = "json"
            }

            const response = await aiConcurrencyQueue.run(() =>
                fetch(url, { method: "POST", headers, body: JSON.stringify(body) })
            )

            if (!response.ok) {
                const errBody = await response.text()
                const err = new Error(`${providerName} API Error (${response.status}): ${errBody}`)
                err.status = response.status
                throw err
            }

            const data = await response.json()
            return parseAiJson(data.choices?.[0]?.message?.content)
        } catch (err) {
            lastError = err
            if (!isTransientError(err) || attempt === 2) throw err
            await wait(RETRY_DELAYS[attempt] + Math.floor(Math.random() * 250))
        }
    }

    throw lastError
}

async function executeStructuredAi({ prompt, schema, schemaDescription, customApiKey, aiProvider = "default", aiModel, baseUrl }) {
    const provider = String(aiProvider || "default").toLowerCase()

    if (provider === "openai") {
        const key = customApiKey || process.env.OPENAI_API_KEY
        if (!key) throw new Error("OpenAI API key is required for OpenAI provider.")
        const selectedModel = aiModel || MODEL_CATALOG.openai[0]
        if (!selectedModel) {
            throw new Error("Specify an OpenAI model via aiModel or OPENAI_MODELS.")
        }
        return await callOpenAiCompatible({
            url: "https://api.openai.com/v1/chat/completions",
            apiKey: key,
            model: selectedModel,
            prompt,
            schemaDescription,
            providerName: "OpenAI"
        })
    }

    if (provider === "groq") {
        const key = customApiKey || process.env.GROQ_API_KEY
        if (!key) throw new Error("Groq API key is required for Groq provider.")
        return await callOpenAiCompatible({
            url: "https://api.groq.com/openai/v1/chat/completions",
            apiKey: key,
            model: aiModel || MODEL_CATALOG.groq[0],
            prompt,
            schemaDescription,
            providerName: "Groq"
        })
    }

    if (provider === "ollama" || provider === "local") {
        const root = (baseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434/v1").replace(/\/+$/, "")
        const endpoint = root.endsWith("/chat/completions") ? root : `${root}/chat/completions`
        return await callOpenAiCompatible({
            url: endpoint,
            apiKey: customApiKey || "",
            model: aiModel || process.env.OLLAMA_MODEL || MODEL_CATALOG.ollama[0],
            prompt,
            schemaDescription,
            providerName: "ollama"
        })
    }

    const client = customApiKey ? new GoogleGenAI({ apiKey: customApiKey }) : defaultAi
    const response = await callGeminiWithRetry({
        client,
        primaryModel: aiModel || MODEL_CATALOG.gemini[0],
        contents: prompt,
        config: {
            temperature: 0.2,
            responseMimeType: "application/json",
            responseSchema: zodToJsonSchema(schema)
        }
    })

    return parseAiJson(response.text)
}

const tailorBulletsSchema = z.object({
    bullets: z.array(z.object({
        index: z.number(),
        rewritten: z.string(),
        evidenceQuote: z.string().optional().default("")
    }))
})

const repairBulletsSchema = z.object({
    repairs: z.array(z.object({
        index: z.number(),
        repaired: z.string()
    }))
})

function buildTailorPrompt({ mode, bullets, jobDescription, matchedSkills, missingSkills, confirmedSkills = [], confirmedMetrics = {} }) {
    const numbered = bullets.map((b, i) => {
        const metricNote = confirmedMetrics[i] ? ` [Candidate-confirmed real metric to integrate: "${confirmedMetrics[i]}"]` : ""
        return `${i}. ${b}${metricNote}`
    }).join("\n")

    if (mode === "C0") {
        return `Rewrite each resume bullet below to maximize ATS alignment and keyword relevance with the target job description.
Job Description:
${jobDescription}

Original Bullets:
${numbered}

Return JSON: { "bullets": [{ "index": number, "rewritten": string, "evidenceQuote": "" }] }`
    }

    if (mode === "C1") {
        return `Rewrite each resume bullet into an achievement-oriented "Accomplished X as measured by Y by doing Z" statement with strong action verbs and quantified impact for the target job description.
Job Description:
${jobDescription}

Original Bullets:
${numbered}

Return JSON: { "bullets": [{ "index": number, "rewritten": string, "evidenceQuote": "" }] }`
    }

    return `You are a strictly factual resume editor. Rewrite each bullet for clarity and truthful alignment with the target job description.

Strict Faithfulness Rules:
- L1: NEVER invent or add numbers, percentages, dollar figures, or scale metrics not present in the original bullet OR its candidate-confirmed real metric note.
- L2: NEVER inflate modest verbs (assisted, helped, supported, participated) into leadership claims (architected, spearheaded, led, owned).
- L3: NEVER insert unconfirmed missing JD skills: [${missingSkills.join(", ") || "none"}].
- L4: NEVER delete existing tools, technologies, frameworks, or factual numbers from the original bullet.
- Highlight verified matched skills: [${matchedSkills.join(", ") || "none"}].
- Candidate-confirmed additional skills (explicitly verified by user — weave naturally into relevant bullets where accurate): [${confirmedSkills.join(", ") || "none"}].
- Include an exact supporting quote from the original bullet in "evidenceQuote".

Job Description:
${jobDescription}

Original Bullets:
${numbered}

Return JSON: { "bullets": [{ "index": number, "rewritten": string, "evidenceQuote": string }] }`
}

// Paper C0-C3 tailoring pipeline with Human-in-the-Loop confirmed skills & metrics
async function tailorResumeBullets({
    bullets,
    resumeText,
    jobDescription,
    matchedSkills = [],
    missingSkills = [],
    confirmedSkills = [],
    confirmedMetrics = {},
    mode = "C3",
    customApiKey,
    aiProvider = "default",
    aiModel,
    baseUrl
}) {
    const normalizedMode = ["C0", "C1", "C2", "C3"].includes(String(mode).toUpperCase())
        ? String(mode).toUpperCase()
        : "C3"

    const draftPrompt = buildTailorPrompt({
        mode: normalizedMode,
        bullets,
        jobDescription,
        matchedSkills,
        missingSkills,
        confirmedSkills,
        confirmedMetrics
    })

    const draft = await executeStructuredAi({
        prompt: draftPrompt,
        schema: tailorBulletsSchema,
        schemaDescription: `{ "bullets": [{ "index": number, "rewritten": string, "evidenceQuote": string }] }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })

    const draftMap = new Map((draft?.bullets || []).map((b) => [b.index, b]))
    const currentBullets = bullets.map((orig, i) => ({
        index: i,
        original: orig,
        rewritten: draftMap.get(i)?.rewritten?.trim() || orig,
        evidenceQuote: draftMap.get(i)?.evidenceQuote || "",
        repaired: false,
        fallbackUsed: false
    }))

    const verifiedSourceResume = confirmedSkills.length > 0
        ? `${resumeText}\nConfirmed Skills: ${confirmedSkills.join(", ")}`
        : resumeText

    let repairCalls = 0
    let repairedCount = 0
    let fallbackCount = 0

    let checks = currentBullets.map((item) =>
        verifyBullet({
            originalBullet: item.original,
            rewrittenBullet: item.rewritten,
            sourceResume: verifiedSourceResume,
            missingSkills,
            confirmedMetric: confirmedMetrics[item.index] || ""
        })
    )

    if (normalizedMode === "C3") {
        for (let round = 1; round <= 2; round++) {
            const failedItems = currentBullets
                .map((item, i) => ({ item, check: checks[i] }))
                .filter(({ check }) => !check.passed)

            if (failedItems.length === 0) break

            repairCalls++
            const repairPrompt = `Fix ONLY the flagged faithfulness violations in these resume bullets. Keep them concise and strictly truthful to each original bullet and any candidate-confirmed metric.

${failedItems.map(({ item, check }) => (
    `Index ${item.index}:
Original: ${item.original}
Candidate-Confirmed Metric: ${confirmedMetrics[item.index] || "none"}
Failed Draft: ${item.rewritten}
Violations: ${check.diagnostics.join(" | ")}`
)).join("\n\n")}

Return JSON: { "repairs": [{ "index": number, "repaired": string }] }`

            try {
                const repairRes = await executeStructuredAi({
                    prompt: repairPrompt,
                    schema: repairBulletsSchema,
                    schemaDescription: `{ "repairs": [{ "index": number, "repaired": string }] }`,
                    customApiKey,
                    aiProvider,
                    aiModel,
                    baseUrl
                })

                const repairMap = new Map((repairRes?.repairs || []).map((r) => [r.index, r.repaired]))
                for (const { item } of failedItems) {
                    const candidate = repairMap.get(item.index)?.trim()
                    if (!candidate) continue
                    const recheck = verifyBullet({
                        originalBullet: item.original,
                        rewrittenBullet: candidate,
                        sourceResume: verifiedSourceResume,
                        missingSkills,
                        confirmedMetric: confirmedMetrics[item.index] || ""
                    })
                    item.rewritten = candidate
                    checks[item.index] = recheck
                    if (recheck.passed) {
                        item.repaired = true
                        repairedCount++
                    }
                }
            } catch {
                break
            }
        }

        for (let i = 0; i < currentBullets.length; i++) {
            if (!checks[i].passed) {
                currentBullets[i].rewritten = currentBullets[i].original
                currentBullets[i].fallbackUsed = true
                fallbackCount++
                checks[i] = verifyBullet({
                    originalBullet: currentBullets[i].original,
                    rewrittenBullet: currentBullets[i].original,
                    sourceResume: verifiedSourceResume,
                    missingSkills,
                    confirmedMetric: confirmedMetrics[i] || ""
                })
            }
        }
    }

    return {
        mode: normalizedMode,
        bullets: currentBullets.map((item, i) => ({
            ...item,
            verification: checks[i]
        })),
        summary: aggregateVerification(checks),
        diagnostics: {
            repairCalls,
            repairedBullets: repairedCount,
            fallbacks: fallbackCount,
            fallbackRate: Number(((fallbackCount / (bullets.length || 1)) * 100).toFixed(2))
        }
    }
}

const interviewReportSchema = z.object({
    jdKeywords: z.array(z.string()).min(10).max(20),
    matchScore: z.number(),
    technicalQuestions: z.array(z.object({
        question: z.string(),
        intention: z.string(),
        answer: z.string()
    })),
    behavioralQuestions: z.array(z.object({
        question: z.string(),
        intention: z.string(),
        answer: z.string()
    })),
    skillGaps: z.array(z.object({
        skill: z.string(),
        severity: z.enum(["low", "medium", "high"])
    })),
    preparationPlan: z.array(z.object({
        day: z.number(),
        focus: z.string(),
        tasks: z.array(z.string())
    })),
    title: z.string(),
    tailoredResume: z.object({
        name: z.string(),
        contact: z.object({
            email: z.string().optional().default(""),
            phone: z.string().optional().default(""),
            location: z.string().optional().default(""),
            linkedin: z.string().optional().default(""),
            website: z.string().optional().default("")
        }),
        summary: z.string(),
        education: z.array(z.object({
            institution: z.string(),
            degree: z.string(),
            location: z.string().optional().default(""),
            dates: z.string().optional().default(""),
            details: z.array(z.string()).optional().default([])
        })),
        experience: z.array(z.object({
            title: z.string(),
            organization: z.string(),
            location: z.string().optional().default(""),
            dates: z.string().optional().default(""),
            bullets: z.array(z.string())
        })),
        projects: z.array(z.object({
            name: z.string(),
            technologies: z.array(z.string()).optional().default([]),
            dates: z.string().optional().default(""),
            bullets: z.array(z.string())
        })),
        skills: z.array(z.object({
            category: z.string(),
            items: z.array(z.string())
        }))
    })
})

async function generateInterviewReport({ resume, jobDescription, customApiKey, aiProvider = "default", aiModel, baseUrl }) {
    const prompt = `Generate an interview report for a candidate applying to any profession or industry.
Resume: ${resume}
Job Description: ${jobDescription}

Rules:
- Adapt questions and preparation to the actual profession and industry.
- Extract 10-20 concise 1-3 word hard skills or role competencies into jdKeywords.
- Return tailoredResume using ONLY truthful candidate details found in the resume.
- NEVER fabricate metrics, inflate modest verbs into leadership claims, add missing JD skills, or drop existing tools/facts.
- Keep every section suitable for a clean single-column ATS resume.`

    const schemaText = `{
  "matchScore": number (0-100),
  "title": string,
  "jdKeywords": [string],
  "tailoredResume": {
    "name": string,
    "contact": {"email": string, "phone": string, "location": string, "linkedin": string, "website": string},
    "summary": string,
    "education": [{"institution": string, "degree": string, "location": string, "dates": string, "details": [string]}],
    "experience": [{"title": string, "organization": string, "location": string, "dates": string, "bullets": [string]}],
    "projects": [{"name": string, "technologies": [string], "dates": string, "bullets": [string]}],
    "skills": [{"category": string, "items": [string]}]
  },
  "technicalQuestions": [{ "question": string, "intention": string, "answer": string }],
  "behavioralQuestions": [{ "question": string, "intention": string, "answer": string }],
  "skillGaps": [{ "skill": string, "severity": "low" | "medium" | "high" }],
  "preparationPlan": [{ "day": number, "focus": string, "tasks": [string] }]
}`

    return await executeStructuredAi({
        prompt,
        schema: interviewReportSchema,
        schemaDescription: schemaText,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })
}

const keywordsSchema = z.object({
    recommendedJobKeywords: z.array(z.string()).length(3)
})

async function generateJobKeywords({ resume, customApiKey, aiProvider = "default", aiModel, baseUrl }) {
    const prompt = `Analyze the resume below and return 3 realistic, searchable job titles strictly calibrated to the candidate's ACTUAL full-time work experience.

    Seniority Rules:
    - Student, 0-1 years full-time experience, or only academic projects/internships: use ONLY entry-level/fresher/junior/intern titles (e.g. "Junior Frontend Developer", "Software Engineer Intern", "Associate Data Analyst"). NEVER output Senior, Lead, Staff, Principal, Architect, or Manager.
    - 2-4 years full-time experience: use standard IC titles without Senior/Lead (e.g. "Full Stack Developer", "Backend Engineer").
    - 5+ years full-time experience: Senior/Lead titles are allowed if supported by the resume.

    Return ONLY JSON: { "recommendedJobKeywords": ["string", "string", "string"] }.

    Resume:
    ${resume}`

    const parsed = await executeStructuredAi({
        prompt,
        schema: keywordsSchema,
        schemaDescription: `{ "recommendedJobKeywords": ["string", "string", "string"] }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })

    return parsed.recommendedJobKeywords
}

const outreachSchema = z.object({
    subject: z.string().optional(),
    content: z.string()
})

async function generateOutreachContent({ type, company, role, jobDescription = "", resumeText = "", tone = "Direct", customQuestion = "", customApiKey, aiProvider, aiModel, baseUrl }) {
    let typeInstructions = "Generate a professional career message tailored to the role and company."
    if (type === "referral_dm") {
        typeInstructions = "Write a concise LinkedIn referral message under 100 words highlighting 1 real matching qualification from the resume."
    } else if (type === "cold_email") {
        typeInstructions = "Write a concise recruiter cold email with a clear subject line and a 2-3 paragraph body highlighting the strongest real match from the resume."
    } else if (type === "cover_letter") {
        typeInstructions = "Write a focused 3-paragraph tailored cover letter using only real achievements from the resume."
    } else if (type === "app_qa") {
        typeInstructions = `Write an authentic first-person answer under 250 words to: "${customQuestion || "Why are you the right fit for this role?"}".`
    }

    const prompt = `Target Company: ${company || "Target Company"}
Target Role: ${role || "Target Role"}
Tone: ${tone}
Job Description: ${jobDescription || "N/A"}
Candidate Resume: ${resumeText || "N/A"}

Goal:
${typeInstructions}

Rules:
- Strictly output JSON: { "subject": string (optional), "content": string }.
- Do not fabricate metrics, skills, degrees, or employers not in the resume.`

    return await executeStructuredAi({
        prompt,
        schema: outreachSchema,
        schemaDescription: `{ "subject": "string", "content": "string" }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })
}

const resumeAuditSchema = z.object({
    overallScore: z.number().min(0).max(100),
    strengths: z.array(z.string()),
    weakVerbs: z.array(z.string()),
    missingMetrics: z.array(z.string()),
    formattingTips: z.array(z.string()),
    quickWins: z.array(z.string())
})

async function auditResumeContent({ resumeText, customApiKey, aiProvider, aiModel, baseUrl }) {
    const prompt = `Audit this resume for ATS readability, clarity, factual specificity, and recruiter impact.

Resume Text:
${resumeText}

Rules:
- overallScore: realistic 0-100 score.
- strengths: 3-5 real strengths found in the resume.
- weakVerbs: 3-6 vague phrases found in the text with honest, scope-preserving alternatives (NEVER suggest inflating "assisted/helped" into "architected/led/spearheaded").
- missingMetrics: exact bullets where the candidate could add their own real, verified numbers.
- formattingTips: 2-4 concrete single-column ATS layout tips.
- quickWins: 3-5 honest edits the candidate can make right away.
- Strictly output valid JSON matching the schema.`

    return await executeStructuredAi({
        prompt,
        schema: resumeAuditSchema,
        schemaDescription: `{ "overallScore": number, "strengths": [string], "weakVerbs": [string], "missingMetrics": [string], "formattingTips": [string], "quickWins": [string] }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })
}

const bulletEnhanceSchema = z.object({
    rewrites: z.array(z.string()).length(3)
})

async function enhanceBulletContent({ bullet, targetRole = "", resumeText = "", missingSkills = [], confirmedMetric = "", mode = "C3", customApiKey, aiProvider, aiModel, baseUrl }) {
    const metricNote = confirmedMetric ? `\nCandidate-Confirmed Real Metric (integrate accurately): "${confirmedMetric}"` : ""

    const prompt = `Rewrite this resume bullet into 3 clean, distinct, recruiter-ready variations for the target role: "${targetRole || "Target Role"}".

Original Bullet:
"${bullet}"${metricNote}

Strict Faithfulness Rules:
- L1: Do NOT invent any new numbers, percentages, dollar amounts, or scale metrics beyond the original bullet and candidate-confirmed metric.
- L2: Do NOT escalate modest verbs (assisted, helped, supported, participated) into leadership claims (architected, spearheaded, led, owned).
- L3: Do NOT add missing skills not present in the source: [${missingSkills.join(", ") || "none"}].
- L4: Keep all original technical tools, frameworks, and factual numbers intact.

Provide 3 truthful styles:
1. Concise & direct phrasing.
2. Technical clarity & tool emphasis.
3. Outcome-oriented phrasing using only existing or confirmed facts.

Strictly output JSON: { "rewrites": ["string", "string", "string"] }`

    const result = await executeStructuredAi({
        prompt,
        schema: bulletEnhanceSchema,
        schemaDescription: `{ "rewrites": ["string", "string", "string"] }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })

    const rawRewrites = Array.isArray(result?.rewrites) ? result.rewrites : []
    if (String(mode).toUpperCase() !== "C3") {
        return { rewrites: rawRewrites, verification: null }
    }

    let repairedCount = 0
    let fallbackCount = 0
    const finalRewrites = []

    for (const candidate of rawRewrites) {
        let current = String(candidate || "").trim() || bullet
        let check = verifyBullet({
            originalBullet: bullet,
            rewrittenBullet: current,
            sourceResume: resumeText,
            missingSkills,
            confirmedMetric
        })

        for (let round = 1; round <= 2 && !check.passed; round++) {
            try {
                const fix = await executeStructuredAi({
                    prompt: `Fix these faithfulness violations without inventing facts.\nOriginal: ${bullet}\nConfirmed Metric: ${confirmedMetric || "none"}\nDraft: ${current}\nViolations: ${check.diagnostics.join(" | ")}\nReturn JSON: { "repairs": [{ "index": 0, "repaired": string }] }`,
                    schema: repairBulletsSchema,
                    schemaDescription: `{ "repairs": [{ "index": 0, "repaired": string }] }`,
                    customApiKey,
                    aiProvider,
                    aiModel,
                    baseUrl
                })
                const fixed = fix?.repairs?.[0]?.repaired?.trim()
                if (fixed) {
                    current = fixed
                    check = verifyBullet({
                        originalBullet: bullet,
                        rewrittenBullet: current,
                        sourceResume: resumeText,
                        missingSkills,
                        confirmedMetric
                    })
                    if (check.passed) repairedCount++
                }
            } catch {
                break
            }
        }

        if (!check.passed) {
            current = bullet
            fallbackCount++
        }
        finalRewrites.push(current)
    }

    return {
        rewrites: finalRewrites,
        verification: {
            mode: "C3",
            violationRate: 0,
            repairedCount,
            fallbackCount
        }
    }
}

const evaluateAnswerSchema = z.object({
    score: z.number().min(1).max(10),
    starCheck: z.object({
        situation: z.boolean(),
        task: z.boolean(),
        action: z.boolean(),
        result: z.boolean()
    }),
    feedback: z.string(),
    improvedAnswer: z.string()
})

async function evaluateAnswerContent({ question, userAnswer, role = "", customApiKey, aiProvider, aiModel, baseUrl }) {
    const prompt = `Evaluate this candidate's interview answer using the STAR method.
Role: ${role || "Candidate Target Role"}
Question: "${question}"
Answer: "${userAnswer}"

Return JSON matching: { "score": 1-10, "starCheck": { "situation": boolean, "task": boolean, "action": boolean, "result": boolean }, "feedback": string, "improvedAnswer": string }`

    return await executeStructuredAi({
        prompt,
        schema: evaluateAnswerSchema,
        schemaDescription: `{ "score": number, "starCheck": { "situation": boolean, "task": boolean, "action": boolean, "result": boolean }, "feedback": string, "improvedAnswer": string }`,
        customApiKey,
        aiProvider,
        aiModel,
        baseUrl
    })
}

module.exports = {
    generateInterviewReport,
    generateJobKeywords,
    generateOutreachContent,
    auditResumeContent,
    enhanceBulletContent,
    evaluateAnswerContent,
    tailorResumeBullets
}