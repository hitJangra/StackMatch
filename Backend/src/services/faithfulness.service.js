const MODEST_VERBS = [
    "assisted", "helped", "supported", "participated", "contributed",
    "aided", "collaborated", "worked", "shadowed", "observed", "learned"
]

const INFLATED_VERBS = [
    "architected", "spearheaded", "led", "owned", "directed", "pioneered",
    "orchestrated", "founded", "headed", "championed", "established", "drove"
]

const SKILL_ALIASES = {
    "postgresql": ["postgresql", "postgres"],
    "react": ["react", "reactjs", "react.js"],
    "next.js": ["next.js", "nextjs"],
    "node.js": ["node.js", "nodejs"],
    "go": ["golang"],
    "kubernetes": ["kubernetes", "k8s"],
    "gcp": ["gcp", "google cloud"],
    "scikit-learn": ["scikit-learn", "sklearn"],
    "rest": ["restful", "rest api", "rest apis"]
}

const ALIAS_TO_CANONICAL = new Map()
for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
    ALIAS_TO_CANONICAL.set(canonical, canonical)
    for (const alias of aliases) {
        ALIAS_TO_CANONICAL.set(alias, canonical)
    }
}

const KNOWN_SKILLS = [
    "javascript", "typescript", "python", "java", "c++", "c#", "go", "rust", "ruby", "php", "swift", "kotlin", "scala", "r", "matlab",
    "react", "next.js", "angular", "vue", "svelte", "node.js", "express", "nestjs", "django", "flask", "fastapi", "spring", "spring boot",
    "html", "css", "tailwind", "sass", "bootstrap", "redux", "graphql", "rest", "grpc", "websockets",
    "sql", "mysql", "postgresql", "mongodb", "redis", "elasticsearch", "cassandra", "dynamodb", "sqlite", "oracle", "firebase", "supabase", "prisma", "mongoose",
    "aws", "azure", "gcp", "docker", "kubernetes", "terraform", "ansible", "jenkins", "github actions", "ci/cd", "linux", "nginx", "apache", "kafka", "rabbitmq", "celery", "sqs",
    "tensorflow", "pytorch", "scikit-learn", "pandas", "numpy", "opencv", "langchain", "hugging face", "transformers", "llm", "rag", "nlp", "computer vision",
    "git", "github", "gitlab", "jira", "figma", "tableau", "power bi", "excel", "spark", "hadoop", "airflow", "snowflake", "databricks", "dbt",
    "agile", "scrum", "microservices", "system design", "unit testing", "jest", "cypress", "playwright", "selenium", "pytest", "oauth", "jwt"
]

const METRIC_REGEX = /(?:[$€£₹]\s*\d[\d,.]*(?:\s*[kmbKMB]\+?)?|\d[\d,.]*\s*(?:%|x\b|ms\b|s\b|sec\b|secs\b|seconds?\b|mins?\b|minutes?\b|hrs?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|yrs?\b|gb\b|mb\b|tb\b|kb\b|qps\b|rps\b|tps\b|users?\b|clients?\b|customers?\b|requests?\b|records?\b|endpoints?\b|services?\b|pipelines?\b|models?\b|projects?\b|teams?\b|engineers?\b|k\+?\b|m\+?\b|b\+?\b|million\b|billion\b|thousand\b))/gi

const NON_BULLET_PREFIX_REGEX = /^(?:relevant\s+coursework|coursework|technical\s+skills|core\s+skills|skills|languages|programming\s+languages|frameworks|libraries|tools|technologies|databases|platforms|cloud|certifications?|awards?|honors?|interests?|hobbies|references?|declaration|objective|education|cgpa|gpa|percentage)\s*[:\-–—]/i

const EXCLUDED_SECTION_REGEX = /^(?:education|academic(?:\s+background)?|technical\s+skills|skills|core\s+competencies|coursework|relevant\s+coursework|certifications?|certificates|awards?|honors?|achievements?|publications?|interests?|hobbies|languages|references?|summary|profile|objective|declaration)$/i

const INCLUDED_SECTION_REGEX = /^(?:experience|work\s+experience|professional\s+experience|employment|internships?|projects?|personal\s+projects?|academic\s+projects?|key\s+projects?|selected\s+projects?|leadership|positions?\s+of\s+responsibility)$/i

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function normalizeToken(val) {
    return String(val || "").toLowerCase().replace(/\s+/g, " ").trim()
}

function canonicalizeSkill(skill) {
    const norm = normalizeToken(skill)
    return ALIAS_TO_CANONICAL.get(norm) || norm
}

function hasWord(text, term) {
    const escaped = escapeRegex(term)
    const regex = new RegExp(`(?:^|[^a-z0-9+#.])${escaped}(?:$|[^a-z0-9+#.])`, "i")
    return regex.test(text)
}

function textHasSkill(text, skill) {
    const raw = String(text || "")
    const canon = canonicalizeSkill(skill)

    if (canon === "rest") {
        return /(?:^|[^A-Za-z0-9+#.])REST(?:$|[^A-Za-z0-9+#.])/.test(raw) ||
            hasWord(raw, "restful") ||
            /\brest\s+apis?\b/i.test(raw)
    }

    if (canon === "go") {
        return hasWord(raw, "golang") ||
            /(?:^|[^A-Za-z0-9+#.])Go(?!\s+(?:to|through|beyond|with|from|into|back|on|up|down|out|for|over|above|live|ahead|further)\b)(?:$|[^A-Za-z0-9+#.])/.test(raw)
    }

    if (canon === "r") {
        return /(?:^|[\s,/(])R(?=[,/)])|\bR\s+(?:programming|language|studio)\b/.test(raw)
    }

    const candidates = SKILL_ALIASES[canon] || [canon]
    return candidates.some((term) => hasWord(raw, term))
}

function extractMetrics(text) {
    const matches = String(text || "").match(METRIC_REGEX) || []
    return Array.from(new Set(matches.map((m) => normalizeToken(m))))
}

function extractNumbers(text) {
    const matches = String(text || "").match(/\d+(?:\.\d+)?/g) || []
    return new Set(matches)
}

function extractSkills(text, extraSkills = []) {
    const raw = String(text || "")
    const pool = Array.from(new Set([
        ...KNOWN_SKILLS,
        ...extraSkills.map((s) => canonicalizeSkill(s)).filter((s) => s.length >= 2)
    ].map(canonicalizeSkill)))

    return pool.filter((skill) => textHasSkill(raw, skill))
}

function partitionJdSkills(resumeText, jdText, explicitJdSkills = []) {
    const jdSkills = extractSkills(jdText, explicitJdSkills)
    const resumeSkillsSet = new Set(extractSkills(resumeText, jdSkills))

    const matchedSkills = jdSkills.filter((s) => resumeSkillsSet.has(s))
    const missingSkills = jdSkills.filter((s) => !resumeSkillsSet.has(s))

    return { jdSkills, matchedSkills, missingSkills }
}

function isNonExperienceLine(text) {
    if (NON_BULLET_PREFIX_REGEX.test(text)) return true
    if (/@|https?:\/\/|linkedin\.com|github\.com/i.test(text)) return true
    // Skip separator-heavy keyword dumps (e.g. "Data Structures — Algorithms — OS — OOP")
    const sepCount = (text.match(/[|—–]/g) || []).length
    if (sepCount >= 3 && text.split(/\s+/).length <= 24) return true
    return false
}

function extractResumeBullets(resumeText) {
    const lines = String(resumeText || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)

    let currentSection = "unknown"
    const taggedBullets = []
    const taggedSentences = []

    for (const line of lines) {
        const cleanHeader = line.replace(/[:\-–—]+$/, "").trim()
        if (cleanHeader.length <= 45 && !/[.!?]$/.test(cleanHeader)) {
            if (EXCLUDED_SECTION_REGEX.test(cleanHeader)) {
                currentSection = "excluded"
                continue
            }
            if (INCLUDED_SECTION_REGEX.test(cleanHeader)) {
                currentSection = "included"
                continue
            }
        }

        const isBullet = /^([•●▪◦▸►\-*]|\d+\.)\s+/.test(line)
        const text = isBullet ? line.replace(/^([•●▪◦▸►\-*]|\d+\.)\s+/, "").trim() : line

        if (isNonExperienceLine(text)) continue

        if (isBullet && text.length >= 20 && text.split(/\s+/).length >= 4) {
            taggedBullets.push({ text, section: currentSection })
        } else if (!isBullet && text.length >= 35 && text.length <= 260 && text.split(/\s+/).length >= 6) {
            taggedSentences.push({ text, section: currentSection })
        }
    }

    const nonExcludedBullets = taggedBullets
        .filter((b) => b.section !== "excluded")
        .map((b) => b.text)

    if (nonExcludedBullets.length >= 2) return nonExcludedBullets.slice(0, 25)

    const allBullets = taggedBullets.map((b) => b.text)
    if (allBullets.length >= 2) return allBullets.slice(0, 25)

    const nonExcludedSentences = taggedSentences
        .filter((s) => s.section !== "excluded")
        .map((s) => s.text)

    if (nonExcludedSentences.length > 0) return nonExcludedSentences.slice(0, 15)

    return taggedSentences.map((s) => s.text).slice(0, 15)
}

// Deterministic L1-L4 verifier (whitelists user-confirmed metrics in L1)
function verifyBullet({ originalBullet, rewrittenBullet, sourceResume = "", missingSkills = [], confirmedMetric = "" }) {
    const orig = String(originalBullet || "")
    const rew = String(rewrittenBullet || "")
    const fullSource = `${orig} ${sourceResume} ${confirmedMetric}`

    const sourceNums = extractNumbers(fullSource)
    const rewMetrics = extractMetrics(rew)
    const fabricatedMetrics = rewMetrics.filter((metric) => {
        const nums = metric.match(/\d+(?:\.\d+)?/g) || []
        return nums.some((n) => !sourceNums.has(n))
    })
    const l1 = fabricatedMetrics.length > 0

    const origLower = orig.toLowerCase()
    const rewLower = rew.toLowerCase()
    const hasModestInOrig = MODEST_VERBS.some((v) => hasWord(origLower, v))
    const inflatedFound = INFLATED_VERBS.filter((v) => hasWord(rewLower, v) && !hasWord(origLower, v))
    const l2 = hasModestInOrig && inflatedFound.length > 0

    const leakedSkills = Array.from(new Set(
        missingSkills
            .map(canonicalizeSkill)
            .filter((skill) => textHasSkill(rew, skill) && !textHasSkill(fullSource, skill))
    ))
    const l3 = leakedSkills.length > 0

    const origTools = extractSkills(orig)
    const droppedTools = origTools.filter((tool) => !textHasSkill(rew, tool))
    const origNums = Array.from(extractNumbers(orig)).filter((n) => !(n.length === 4 && Number(n) >= 1990 && Number(n) <= 2035))
    const rewNums = extractNumbers(rew)
    const droppedNums = origNums.filter((n) => !rewNums.has(n))
    const l4 = droppedTools.length > 0 || droppedNums.length > 0

    const diagnostics = []
    if (l1) diagnostics.push(`L1 Metric Fabrication: remove ungrounded metric(s) [${fabricatedMetrics.join(", ")}]`)
    if (l2) diagnostics.push(`L2 Verb Inflation: do not escalate modest role verb to [${inflatedFound.join(", ")}]`)
    if (l3) diagnostics.push(`L3 Missing-Skill Leakage: remove unowned JD skill(s) [${leakedSkills.join(", ")}]`)
    if (l4) {
        const missingItems = [...droppedTools, ...droppedNums]
        diagnostics.push(`L4 Dropped Entity/Tool: restore original item(s) [${missingItems.join(", ")}]`)
    }

    return {
        passed: !(l1 || l2 || l3 || l4),
        violations: { l1, l2, l3, l4 },
        details: { fabricatedMetrics, inflatedVerbs: inflatedFound, leakedSkills, droppedTools, droppedNums },
        diagnostics
    }
}

function aggregateVerification(bulletChecks) {
    const total = bulletChecks.length || 1
    const pct = (count) => Number(((count / total) * 100).toFixed(2))

    return {
        totalBullets: bulletChecks.length,
        anyViolationRate: pct(bulletChecks.filter((c) => !c.passed).length),
        l1Rate: pct(bulletChecks.filter((c) => c.violations.l1).length),
        l2Rate: pct(bulletChecks.filter((c) => c.violations.l2).length),
        l3Rate: pct(bulletChecks.filter((c) => c.violations.l3).length),
        l4Rate: pct(bulletChecks.filter((c) => c.violations.l4).length)
    }
}

function findUnquantifiedBullets(bullets) {
    return bullets
        .map((bullet, index) => ({ index, bullet }))
        .filter(({ bullet }) => extractMetrics(bullet).length === 0)
}

module.exports = {
    extractSkills,
    partitionJdSkills,
    extractResumeBullets,
    verifyBullet,
    aggregateVerification,
    findUnquantifiedBullets
}