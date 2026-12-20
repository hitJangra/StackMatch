const { GoogleGenAI } = require("@google/genai")
const { partitionJdSkills } = require("./faithfulness.service")

const STOP_WORDS = new Set([
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from", "has", "have",
    "in", "is", "it", "its", "of", "on", "or", "that", "the", "to", "was", "were", "will",
    "with", "we", "you", "your", "our", "their", "this", "these", "those", "can", "should"
])

function tokenize(text) {
    return String(text || "")
        .toLowerCase()
        .replace(/[^a-z0-9+#.\s]/g, " ")
        .split(/\s+/)
        .filter((t) => t.length >= 2 && !STOP_WORDS.has(t))
}

function buildTfVector(tokens) {
    const counts = new Map()
    for (const t of tokens) counts.set(t, (counts.get(t) || 0) + 1)
    const len = tokens.length || 1
    const tf = new Map()
    for (const [k, v] of counts) tf.set(k, v / len)
    return tf
}

function cosineMap(mapA, mapB) {
    let dot = 0
    let normA = 0
    let normB = 0
    for (const v of mapA.values()) normA += v * v
    for (const v of mapB.values()) normB += v * v
    for (const [k, v] of mapA) {
        if (mapB.has(k)) dot += v * mapB.get(k)
    }
    if (normA === 0 || normB === 0) return 0
    return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))))
}

function cosineArray(vecA, vecB) {
    if (!vecA || !vecB || vecA.length !== vecB.length || vecA.length === 0) return 0
    let dot = 0
    let normA = 0
    let normB = 0
    for (let i = 0; i < vecA.length; i++) {
        dot += vecA[i] * vecB[i]
        normA += vecA[i] * vecA[i]
        normB += vecB[i] * vecB[i]
    }
    if (normA === 0 || normB === 0) return 0
    return Math.max(0, Math.min(1, dot / (Math.sqrt(normA) * Math.sqrt(normB))))
}

function computeTfIdfCosine(textA, textB) {
    const tokensA = tokenize(textA)
    const tokensB = tokenize(textB)
    const tfA = buildTfVector(tokensA)
    const tfB = buildTfVector(tokensB)

    const vocab = new Set([...tfA.keys(), ...tfB.keys()])
    const vecA = new Map()
    const vecB = new Map()

    for (const term of vocab) {
        const df = (tfA.has(term) ? 1 : 0) + (tfB.has(term) ? 1 : 0)
        const idf = Math.log((2 + 1) / (df + 1)) + 1
        if (tfA.has(term)) vecA.set(term, tfA.get(term) * idf)
        if (tfB.has(term)) vecB.set(term, tfB.get(term) * idf)
    }

    return cosineMap(vecA, vecB)
}

function fallbackSemanticCosine(textA, textB) {
    const buildGrams = (str) => {
        const clean = String(str || "").toLowerCase().replace(/\s+/g, " ").trim()
        const map = new Map()
        for (const t of tokenize(clean)) map.set(`w:${t}`, (map.get(`w:${t}`) || 0) + 2)
        for (let i = 0; i <= clean.length - 3; i++) {
            const g = clean.slice(i, i + 3)
            map.set(`c:${g}`, (map.get(`c:${g}`) || 0) + 1)
        }
        return map
    }
    return cosineMap(buildGrams(textA), buildGrams(textB))
}

async function getDenseEmbeddings(texts, { aiProvider = "default", customApiKey, baseUrl } = {}) {
    const truncated = texts.map((t) => String(t || "").slice(0, 4000))

    try {
        if (aiProvider === "openai" && (customApiKey || process.env.OPENAI_API_KEY)) {
            const res = await fetch("https://api.openai.com/v1/embeddings", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${customApiKey || process.env.OPENAI_API_KEY}`
                },
                body: JSON.stringify({ model: "text-embedding-3-small", input: truncated })
            })
            if (res.ok) {
                const data = await res.json()
                return data.data.map((d) => d.embedding)
            }
        }

        if (aiProvider === "ollama" || aiProvider === "local") {
            const root = (baseUrl || process.env.OLLAMA_BASE_URL || "http://localhost:11434").replace(/\/v1\/?$/, "")
            const res = await fetch(`${root}/api/embed`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ model: process.env.OLLAMA_EMBED_MODEL || "nomic-embed-text", input: truncated })
            })
            if (res.ok) {
                const data = await res.json()
                if (Array.isArray(data.embeddings)) return data.embeddings
            }
        }

        const geminiKey = aiProvider === "default" || aiProvider === "gemini"
            ? (customApiKey || process.env.GOOGLE_GENAI_API_KEY)
            : process.env.GOOGLE_GENAI_API_KEY

        if (geminiKey) {
            const client = new GoogleGenAI({ apiKey: geminiKey })
            const embedModels = ["gemini-embedding-001", "text-embedding-004"]

            for (const model of embedModels) {
                try {
                    const response = await client.models.embedContent({
                        model,
                        contents: truncated
                    })
                    if (Array.isArray(response?.embeddings) && response.embeddings.length === truncated.length) {
                        return response.embeddings.map((e) => e.values)
                    }
                } catch {
                    continue
                }
            }
        }
    } catch {
        return null
    }

    return null
}

// Hybrid ATS: ATS(R, J) = 100 * (0.45 * SkillCov + 0.25 * TFIDF_cos + 0.30 * SemSim)
async function computeHybridATS({ resumeText, jobDescription, explicitJdSkills = [], providerOptions = {} }) {
    const { jdSkills, matchedSkills, missingSkills } = partitionJdSkills(resumeText, jobDescription, explicitJdSkills)
    const skillCov = jdSkills.length > 0 ? matchedSkills.length / jdSkills.length : 0
    const tfidfCos = computeTfIdfCosine(resumeText, jobDescription)

    const embeddings = await getDenseEmbeddings([resumeText, jobDescription], providerOptions)
    const semSim = embeddings
        ? cosineArray(embeddings[0], embeddings[1])
        : fallbackSemanticCosine(resumeText, jobDescription)

    const atsScore = 100 * (0.45 * skillCov + 0.25 * tfidfCos + 0.30 * semSim)

    return {
        atsScore: Number(atsScore.toFixed(2)),
        skillCov: Number((skillCov * 100).toFixed(2)),
        tfidfCos: Number(tfidfCos.toFixed(4)),
        semSim: Number(semSim.toFixed(4)),
        embeddingSource: embeddings ? "dense" : "lexical-fallback",
        jdSkills,
        matchedSkills,
        missingSkills
    }
}

async function computeSemanticPreservation(originalBullets, rewrittenBullets, providerOptions = {}) {
    if (!originalBullets.length || originalBullets.length !== rewrittenBullets.length) return 1

    const embeddings = await getDenseEmbeddings([...originalBullets, ...rewrittenBullets], providerOptions)
    const n = originalBullets.length
    let sum = 0

    for (let i = 0; i < n; i++) {
        const sim = embeddings
            ? cosineArray(embeddings[i], embeddings[n + i])
            : fallbackSemanticCosine(originalBullets[i], rewrittenBullets[i])
        sum += sim
    }

    return Number((sum / n).toFixed(4))
}

module.exports = {
    computeHybridATS,
    computeSemanticPreservation
}