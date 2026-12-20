const MODEST_VERBS = [
    "assisted", "helped", "supported", "participated", "contributed",
    "aided", "collaborated", "worked", "shadowed", "observed", "learned"
]

const INFLATED_VERBS = [
    "architected", "spearheaded", "led", "owned", "directed", "pioneered",
    "orchestrated", "founded", "headed", "championed", "established", "drove"
]

const KNOWN_SKILLS = [
    "javascript", "typescript", "python", "java", "c++", "c#", "go", "golang", "rust", "ruby", "php", "swift", "kotlin", "scala", "r", "matlab",
    "react", "reactjs", "next.js", "nextjs", "angular", "vue", "svelte", "node.js", "nodejs", "express", "nestjs", "django", "flask", "fastapi", "spring", "spring boot",
    "html", "css", "tailwind", "sass", "bootstrap", "redux", "graphql", "rest", "restful", "grpc", "websockets",
    "sql", "mysql", "postgresql", "postgres", "mongodb", "redis", "elasticsearch", "cassandra", "dynamodb", "sqlite", "oracle", "firebase", "supabase", "prisma", "mongoose",
    "aws", "azure", "gcp", "google cloud", "docker", "kubernetes", "k8s", "terraform", "ansible", "jenkins", "github actions", "ci/cd", "linux", "nginx", "apache", "kafka", "rabbitmq",
    "tensorflow", "pytorch", "scikit-learn", "sklearn", "pandas", "numpy", "opencv", "langchain", "hugging face", "transformers", "llm", "rag", "nlp", "computer vision",
    "git", "github", "gitlab", "jira", "figma", "tableau", "power bi", "excel", "spark", "hadoop", "airflow", "snowflake", "databricks", "dbt",
    "agile", "scrum", "microservices", "system design", "unit testing", "jest", "cypress", "playwright", "selenium", "pytest", "oauth", "jwt"
]

const METRIC_REGEX = /(?:[$€£₹]\s*\d[\d,.]*(?:\s*[kmbKMB]\+?)?|\d[\d,.]*\s*(?:%|x\b|ms\b|s\b|sec\b|secs\b|seconds?\b|mins?\b|minutes?\b|hrs?\b|hours?\b|days?\b|weeks?\b|months?\b|years?\b|yrs?\b|gb\b|mb\b|tb\b|kb\b|qps\b|rps\b|tps\b|users?\b|clients?\b|customers?\b|requests?\b|records?\b|endpoints?\b|services?\b|pipelines?\b|models?\b|projects?\b|teams?\b|engineers?\b|k\+?\b|m\+?\b|b\+?\b|million\b|billion\b|thousand\b))/gi

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function normalizeToken(val) {
    return String(val || "").toLowerCase().replace(/\s+/g, " ").trim()
}

function hasWord(text, term) {
    const escaped = escapeRegex(term)
    const regex = new RegExp(`(?:^|[^a-z0-9+#.])${escaped}(?:$|[^a-z0-9+#.])`, "i")
    return regex.test(text)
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
    const lower = String(text || "").toLowerCase()
    const pool = Array.from(new Set([
        ...KNOWN_SKILLS,
        ...extraSkills.map((s) => normalizeToken(s)).filter((s) => s.length >= 2)
    ]))
    return pool.filter((skill) => hasWord(lower, skill))
}

function partitionJdSkills(resumeText, jdText, explicitJdSkills = []) {
    const jdSkills = extractSkills(jdText, explicitJdSkills)
    const resumeSkillsSet = new Set(extractSkills(resumeText, jdSkills))

    const matchedSkills = jdSkills.filter((s) => resumeSkillsSet.has(s))
    const missingSkills = jdSkills.filter((s) => !resumeSkillsSet.has(s))

    return { jdSkills, matchedSkills, missingSkills }
}

function extractResumeBullets(resumeText) {
    const lines = String(resumeText || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean)

    const bulletLines = lines
        .filter((l) => /^([•●▪◦\-*]|\d+\.)\s+/.test(l))
        .map((l) => l.replace(/^([•●▪◦\-*]|\d+\.)\s+/, "").trim())
        .filter((l) => l.length >= 20 && l.split(/\s+/).length >= 4)

    if (bulletLines.length >= 3) return bulletLines.slice(0, 25)

    return lines
        .filter((l) => l.length >= 35 && l.length <= 260 && l.split(/\s+/).length >= 6)
        .filter((l) => !/@|http|linkedin\.com|github\.com/i.test(l))
        .slice(0, 15)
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

    const leakedSkills = missingSkills.filter((skill) => hasWord(rewLower, skill) && !hasWord(fullSource.toLowerCase(), skill))
    const l3 = leakedSkills.length > 0

    const origTools = extractSkills(orig)
    const droppedTools = origTools.filter((tool) => !hasWord(rewLower, tool))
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