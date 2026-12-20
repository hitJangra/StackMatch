import React, { useState, useRef } from "react"
import {
    FlaskConical,
    UploadCloud,
    CheckCircle2,
    AlertTriangle,
    PenLine,
    Copy,
    Check,
    Loader2,
    ShieldCheck,
    Zap,
    Hash,
    RefreshCw,
    X,
    FileCheck,
    FileText
} from "lucide-react"
import { useToast } from "../../../components/Toast"
import { api } from "../../../lib/axios"
import { auditResume, getStoredByokConfig } from "../../interview/services/interview.api"

function buildAiHeaders() {
    const cfg = getStoredByokConfig()
    const headers = {}
    if (cfg?.provider && cfg.provider !== "default") headers["x-ai-provider"] = cfg.provider
    if (cfg?.apiKey) headers["x-ai-api-key"] = cfg.apiKey
    if (cfg?.model) headers["x-ai-model"] = cfg.model
    if (cfg?.provider === "ollama" && cfg?.endpoint) headers["x-ai-base-url"] = cfg.endpoint
    return headers
}

export const ResumeLab = () => {
    const { addToast } = useToast()
    const auditFileRef = useRef(null)
    const tailorFileRef = useRef(null)

    const [tailorFile, setTailorFile] = useState(null)
    const [tailorJd, setTailorJd] = useState("")
    const [tailorMode, setTailorMode] = useState("C3")
    const [tailorLoading, setTailorLoading] = useState(false)
    const [tailorResult, setTailorResult] = useState(null)
    const [confirmedSkills, setConfirmedSkills] = useState([])
    const [confirmedMetrics, setConfirmedMetrics] = useState({})
    const [copiedTailorIdx, setCopiedTailorIdx] = useState(null)

    const [auditFile, setAuditFile] = useState(null)
    const [isDragging, setIsDragging] = useState(false)
    const [auditLoading, setAuditLoading] = useState(false)
    const [auditResult, setAuditResult] = useState(null)

    const [bulletInput, setBulletInput] = useState("")
    const [targetRole, setTargetRole] = useState("")
    const [bulletMetric, setBulletMetric] = useState("")
    const [enhanceLoading, setEnhanceLoading] = useState(false)
    const [rewrites, setRewrites] = useState([])
    const [enhanceVerification, setEnhanceVerification] = useState(null)
    const [copiedIndex, setCopiedIndex] = useState(null)

    const runTailor = async ({ skillsOverride, metricsOverride, modeOverride } = {}) => {
        if (!tailorFile) {
            addToast("Upload a resume PDF first.", "warning")
            return
        }
        if (tailorJd.trim().length < 30) {
            addToast("Paste a target job description (at least 30 characters).", "warning")
            return
        }

        const activeMode = modeOverride ?? tailorMode
        const isC3 = activeMode === "C3"
        const skillsToSend = isC3 ? (skillsOverride ?? confirmedSkills) : []
        const metricsToSend = isC3 ? (metricsOverride ?? confirmedMetrics) : {}

        if (!isC3) {
            setConfirmedSkills([])
            setConfirmedMetrics({})
        }

        setTailorLoading(true)
        try {
            const formData = new FormData()
            formData.append("resume", tailorFile)
            formData.append("jobDescription", tailorJd.trim())
            formData.append("mode", activeMode)

            if (skillsToSend.length > 0) {
                formData.append("confirmedSkills", JSON.stringify(skillsToSend))
            }
            const cleanMetrics = Object.fromEntries(
                Object.entries(metricsToSend).filter(([, v]) => String(v || "").trim().length > 0)
            )
            if (Object.keys(cleanMetrics).length > 0) {
                formData.append("confirmedMetrics", JSON.stringify(cleanMetrics))
            }

            const res = await api.post("/api/resume-lab/tailor", formData, {
                headers: buildAiHeaders()
            })

            setTailorResult(res.data)
            addToast(`Done (${res.data.mode} · ${res.data.verification?.anyViolationRate ?? 0}% violations).`, "success")
        } catch (err) {
            addToast(err?.response?.data?.message || "Failed to tailor resume.", "error")
        } finally {
            setTailorLoading(false)
        }
    }

    const toggleConfirmedSkill = (skill) => {
        setConfirmedSkills((prev) =>
            prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
        )
    }

    const handleDragOver = (e) => {
        e.preventDefault()
        setIsDragging(true)
    }

    const handleDragLeave = () => setIsDragging(false)

    const handleDrop = (e) => {
        e.preventDefault()
        setIsDragging(false)
        const file = e.dataTransfer?.files?.[0]
        if (file && file.type === "application/pdf") {
            setAuditFile(file)
        } else {
            addToast("Please upload a valid PDF document.", "warning")
        }
    }

    const handleAuditFileChange = (e) => {
        const file = e.target.files?.[0]
        if (file) {
            if (file.type !== "application/pdf") {
                addToast("Only PDF files are supported.", "warning")
                return
            }
            setAuditFile(file)
        }
    }

    const handleTailorFileChange = (e) => {
        const file = e.target.files?.[0]
        if (file) {
            if (file.type !== "application/pdf") {
                addToast("Only PDF files are supported.", "warning")
                return
            }
            setTailorFile(file)
            setTailorResult(null)
            setConfirmedSkills([])
            setConfirmedMetrics({})
        }
    }

    const handleRunAudit = async () => {
        if (!auditFile) {
            addToast("Please select or drop a resume PDF first.", "warning")
            return
        }

        setAuditLoading(true)
        try {
            const data = await auditResume({ resumeFile: auditFile })
            if (data?.audit) {
                setAuditResult(data.audit)
                addToast("Audit complete.", "success")
            }
        } catch (err) {
            addToast(err?.response?.data?.message || "Failed to audit resume.", "error")
        } finally {
            setAuditLoading(false)
        }
    }

    const handleEnhanceBullet = async (e) => {
        e?.preventDefault()
        if (!bulletInput.trim() || bulletInput.trim().length < 5) {
            addToast("Enter a bullet first.", "warning")
            return
        }

        setEnhanceLoading(true)
        try {
            const res = await api.post(
                "/api/resume-lab/enhance-bullet",
                {
                    bullet: bulletInput.trim(),
                    targetRole: targetRole.trim(),
                    confirmedMetric: bulletMetric.trim(),
                    mode: "C3"
                },
                { headers: buildAiHeaders() }
            )

            if (Array.isArray(res.data?.rewrites)) {
                setRewrites(res.data.rewrites)
                setEnhanceVerification(res.data.verification || null)
                addToast("Rewrites generated.", "success")
            }
        } catch (err) {
            addToast(err?.response?.data?.message || "Failed to enhance bullet point.", "error")
        } finally {
            setEnhanceLoading(false)
        }
    }

    const handleCopy = (text, setter, idx) => {
        navigator.clipboard?.writeText(text)
        setter(idx)
        addToast("Copied to clipboard.", "success")
        setTimeout(() => setter(null), 2000)
    }

    const isC3Result = tailorResult?.mode === "C3"

    return (
        <div className="space-y-10 max-w-7xl mx-auto animate-in fade-in duration-300 pb-12">
            <div className="wise-page-header">
                <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-zinc-900 dark:text-zinc-50 flex items-center gap-2.5">
                    <FlaskConical className="w-5 h-5 text-[#163300] dark:text-[#9FE870]" />
                    <span>Resume Lab</span>
                </h1>
            </div>

            {/* Section 1: Resume Tailor */}
            <section className="space-y-6" aria-labelledby="tailor-heading">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2">
                        <FileText className="w-4 h-4 text-[#163300] dark:text-[#9FE870]" />
                        <h2 id="tailor-heading" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                            Resume Tailor
                        </h2>
                    </div>
                    <span className="text-[11px] font-mono text-zinc-500 dark:text-zinc-400">
                        L1–L4 Verification
                    </span>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs space-y-4">
                        <div
                            onClick={() => tailorFileRef.current?.click()}
                            className={`p-5 rounded-xl border-2 border-dashed text-center transition-all cursor-pointer ${
                                tailorFile
                                    ? "border-emerald-500/40 bg-emerald-50/20 dark:bg-emerald-950/20"
                                    : "border-zinc-300 dark:border-zinc-700 hover:border-zinc-400"
                            }`}
                        >
                            <input
                                ref={tailorFileRef}
                                type="file"
                                accept=".pdf,application/pdf"
                                onChange={handleTailorFileChange}
                                className="hidden"
                            />
                            {tailorFile ? (
                                <div className="flex items-center justify-between gap-2 text-left">
                                    <div className="flex items-center gap-2.5 min-w-0">
                                        <FileCheck className="w-5 h-5 text-emerald-600 dark:text-[#9FE870] flex-shrink-0" />
                                        <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                                            {tailorFile.name}
                                        </span>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation()
                                            setTailorFile(null)
                                            setTailorResult(null)
                                            setConfirmedSkills([])
                                            setConfirmedMetrics({})
                                        }}
                                        className="text-zinc-400 hover:text-red-500 cursor-pointer"
                                    >
                                        <X className="w-4 h-4" />
                                    </button>
                                </div>
                            ) : (
                                <div className="space-y-1">
                                    <UploadCloud className="w-6 h-6 mx-auto text-[#163300] dark:text-[#9FE870]" />
                                    <p className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                        Upload Resume PDF
                                    </p>
                                </div>
                            )}
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                                Target Job Description *
                            </label>
                            <textarea
                                rows={5}
                                value={tailorJd}
                                onChange={(e) => setTailorJd(e.target.value)}
                                placeholder="Paste the job description here..."
                                className="w-full text-xs p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#9FE870] resize-none leading-relaxed"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                Mode
                            </label>
                            <select
                                value={tailorMode}
                                onChange={(e) => setTailorMode(e.target.value)}
                                className="w-full text-xs px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none cursor-pointer"
                            >
                                <option value="C3">C3 — StackMatch (Hard-Gated)</option>
                                <option value="C2">C2 — Evidence-Grounded</option>
                                <option value="C1">C1 — Impact / XYZ</option>
                                <option value="C0">C0 — Naive ATS</option>
                            </select>
                        </div>

                        <button
                            type="button"
                            onClick={() => runTailor({ skillsOverride: [], metricsOverride: {} })}
                            disabled={tailorLoading || !tailorFile || tailorJd.trim().length < 30}
                            className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-full bg-[#9FE870] hover:bg-[#8dd461] disabled:opacity-50 text-[#163300] font-bold text-xs sm:text-sm transition-all shadow-xs cursor-pointer"
                        >
                            {tailorLoading ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Tailoring...</span>
                                </>
                            ) : (
                                <>
                                    <ShieldCheck className="w-4 h-4" />
                                    <span>Tailor Resume</span>
                                </>
                            )}
                        </button>
                    </div>

                    <div className="lg:col-span-7 space-y-4">
                        {tailorLoading ? (
                            <div className="min-h-[340px] p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-col items-center justify-center text-center space-y-3">
                                <Loader2 className="w-8 h-8 text-[#163300] dark:text-[#9FE870] animate-spin" />
                                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                    Running L1–L4 checks and ATS scoring...
                                </p>
                            </div>
                        ) : tailorResult ? (
                            <div className="space-y-4 animate-in fade-in duration-200">
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                                    <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                                        <span className="text-[10px] font-mono uppercase text-zinc-400 block">ATS Score</span>
                                        <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                                            {tailorResult.ats?.after}
                                        </span>
                                        <span className={`ml-1.5 text-xs font-mono font-semibold ${
                                            (tailorResult.ats?.deltaATS || 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600"
                                        }`}>
                                            {tailorResult.ats?.deltaATS >= 0 ? "+" : ""}{tailorResult.ats?.deltaATS}
                                        </span>
                                    </div>

                                    <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                                        <span className="text-[10px] font-mono uppercase text-zinc-400 block">Violations</span>
                                        <span className={`text-lg font-bold ${
                                            tailorResult.verification?.anyViolationRate === 0
                                                ? "text-emerald-600 dark:text-emerald-400"
                                                : "text-red-500"
                                        }`}>
                                            {tailorResult.verification?.anyViolationRate}%
                                        </span>
                                        {isC3Result ? (
                                            <span className="block text-[10px] text-zinc-400">
                                                Repaired: {tailorResult.diagnostics?.repairedBullets ?? 0} · Fallback: {tailorResult.diagnostics?.fallbacks ?? 0}
                                            </span>
                                        ) : (
                                            <span className="block text-[10px] text-zinc-400">
                                                Mode: {tailorResult.mode}
                                            </span>
                                        )}
                                    </div>

                                    <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                                        <span className="text-[10px] font-mono uppercase text-zinc-400 block">Skill Cov.</span>
                                        <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                                            {tailorResult.ats?.skillCovAfter}%
                                        </span>
                                        <span className="block text-[10px] text-zinc-400">
                                            Δ {tailorResult.ats?.deltaSkillCov >= 0 ? "+" : ""}{tailorResult.ats?.deltaSkillCov}%
                                        </span>
                                    </div>

                                    <div className="p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                                        <span className="text-[10px] font-mono uppercase text-zinc-400 block">Sem. Pres.</span>
                                        <span className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                                            {tailorResult.semanticPreservation}
                                        </span>
                                        <span className="block text-[10px] text-zinc-400">
                                            Cosine similarity
                                        </span>
                                    </div>
                                </div>

                                {/* Human-in-the-Loop Confirmation Panel — strictly C3 only */}
                                {isC3Result &&
                                    ((tailorResult.humanInTheLoop?.missingSkills?.length > 0) ||
                                        (tailorResult.humanInTheLoop?.unquantifiedBullets?.length > 0) ||
                                        confirmedSkills.length > 0) && (
                                    <div className="p-4 rounded-2xl border border-[#9FE870]/40 bg-[#9FE870]/10 space-y-4">
                                        <div>
                                            <h3 className="text-xs font-bold text-[#163300] dark:text-[#9FE870]">
                                                Confirm Skills & Metrics
                                            </h3>
                                            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 mt-0.5">
                                                Select missing JD skills you have or add real numbers, then re-tailor.
                                            </p>
                                        </div>

                                        {(tailorResult.humanInTheLoop?.missingSkills?.length > 0 || confirmedSkills.length > 0) && (
                                            <div className="space-y-1.5">
                                                <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 block">
                                                    Missing JD skills
                                                </span>
                                                <div className="flex flex-wrap gap-1.5">
                                                    {Array.from(new Set([
                                                        ...confirmedSkills,
                                                        ...(tailorResult.humanInTheLoop?.missingSkills || [])
                                                    ])).map((skill) => {
                                                        const active = confirmedSkills.includes(skill)
                                                        return (
                                                            <button
                                                                key={skill}
                                                                type="button"
                                                                onClick={() => toggleConfirmedSkill(skill)}
                                                                className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors cursor-pointer ${
                                                                    active
                                                                        ? "bg-[#163300] text-[#9FE870] border-[#163300] dark:bg-[#9FE870] dark:text-[#163300]"
                                                                        : "bg-white dark:bg-zinc-900 text-zinc-700 dark:text-zinc-300 border-zinc-300 dark:border-zinc-700"
                                                                }`}
                                                            >
                                                                {active ? "✓ " : "+ "}{skill}
                                                            </button>
                                                        )
                                                    })}
                                                </div>
                                            </div>
                                        )}

                                        {tailorResult.humanInTheLoop?.unquantifiedBullets?.length > 0 && (
                                            <div className="space-y-2">
                                                <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 block">
                                                    Add metrics to bullets (optional)
                                                </span>
                                                <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                                                    {tailorResult.humanInTheLoop.unquantifiedBullets.slice(0, 5).map(({ index, bullet }) => (
                                                        <div key={index} className="space-y-1 bg-white/80 dark:bg-zinc-900/70 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800">
                                                            <p className="text-[11px] text-zinc-600 dark:text-zinc-300 line-clamp-2">
                                                                <span className="font-mono text-zinc-400">#{index + 1}</span> {bullet}
                                                            </p>
                                                            <input
                                                                type="text"
                                                                value={confirmedMetrics[index] || ""}
                                                                onChange={(e) =>
                                                                    setConfirmedMetrics((prev) => ({
                                                                        ...prev,
                                                                        [index]: e.target.value
                                                                    }))
                                                                }
                                                                placeholder="e.g. cut latency by 30%, served 5k users"
                                                                className="w-full text-[11px] px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#9FE870]"
                                                            />
                                                        </div>
                                                    ))}
                                                </div>
                                            </div>
                                        )}

                                        <button
                                            type="button"
                                            onClick={() => runTailor({ modeOverride: "C3" })}
                                            disabled={tailorLoading}
                                            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full bg-[#163300] text-[#9FE870] dark:bg-[#9FE870] dark:text-[#163300] text-xs font-bold cursor-pointer disabled:opacity-50"
                                        >
                                            <RefreshCw className="w-3.5 h-3.5" />
                                            <span>Confirm & Re-Tailor</span>
                                        </button>
                                    </div>
                                )}

                                <div className="space-y-2.5 max-h-[420px] overflow-y-auto pr-1">
                                    {tailorResult.bullets?.map((item) => (
                                        <div
                                            key={item.index}
                                            className="p-4 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-2"
                                        >
                                            <div className="flex items-center justify-between gap-2">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-[10px] font-mono text-zinc-400">
                                                        #{item.index + 1}
                                                    </span>
                                                    {item.fallbackUsed ? (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300">
                                                            Fallback
                                                        </span>
                                                    ) : item.repaired ? (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-800 dark:bg-indigo-900/40 dark:text-indigo-300">
                                                            Repaired
                                                        </span>
                                                    ) : item.verification?.passed ? (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300">
                                                            Verified
                                                        </span>
                                                    ) : (
                                                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300">
                                                            Flagged
                                                        </span>
                                                    )}
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => handleCopy(item.rewritten, setCopiedTailorIdx, item.index)}
                                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 dark:bg-zinc-800 hover:bg-[#9FE870] hover:text-[#163300] text-[11px] font-semibold cursor-pointer transition-colors"
                                                >
                                                    {copiedTailorIdx === item.index ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                                                    <span>{copiedTailorIdx === item.index ? "Copied" : "Copy"}</span>
                                                </button>
                                            </div>

                                            <p className="text-xs text-zinc-900 dark:text-zinc-100 leading-relaxed pl-2 border-l-2 border-[#9FE870]">
                                                {item.rewritten}
                                            </p>
                                            <p className="text-[11px] text-zinc-400 leading-snug">
                                                Original: {item.original}
                                            </p>
                                            {!item.verification?.passed && item.verification?.diagnostics?.length > 0 && (
                                                <p className="text-[11px] text-red-500">
                                                    {item.verification.diagnostics.join(" · ")}
                                                </p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        ) : (
                            <div className="min-h-[340px] p-8 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 flex flex-col items-center justify-center text-center space-y-2">
                                <div className="p-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400">
                                    <ShieldCheck className="w-6 h-6 text-[#163300] dark:text-[#9FE870]" />
                                </div>
                                <p className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                                    Upload a resume PDF and paste a JD to tailor
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* Section 2: Standalone ATS Audit */}
            <section className="space-y-6 pt-4 border-t border-zinc-200 dark:border-zinc-800" aria-labelledby="audit-heading">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#163300] dark:text-[#9FE870]" />
                        <h2 id="audit-heading" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                            Resume Audit
                        </h2>
                    </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-5 space-y-4">
                        <div
                            onDragOver={handleDragOver}
                            onDragLeave={handleDragLeave}
                            onDrop={handleDrop}
                            onClick={() => auditFileRef.current?.click()}
                            className={`p-6 sm:p-8 rounded-2xl border-2 border-dashed text-center transition-all cursor-pointer ${
                                isDragging
                                    ? "border-[#9FE870] bg-[#9FE870]/10 scale-[1.01]"
                                    : auditFile
                                        ? "border-emerald-500/40 bg-emerald-50/20 dark:bg-emerald-950/20"
                                        : "border-zinc-300 dark:border-zinc-700 hover:border-zinc-400 dark:hover:border-zinc-600 bg-white dark:bg-zinc-900/60"
                            }`}
                        >
                            <input
                                ref={auditFileRef}
                                type="file"
                                accept=".pdf,application/pdf"
                                onChange={handleAuditFileChange}
                                className="hidden"
                            />

                            <div className="flex flex-col items-center justify-center space-y-3">
                                {auditFile ? (
                                    <>
                                        <div className="p-3 rounded-2xl bg-[#9FE870] text-[#163300]">
                                            <FileCheck className="w-8 h-8" />
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-sm font-bold text-zinc-900 dark:text-zinc-100 truncate max-w-xs">
                                                {auditFile.name}
                                            </p>
                                            <p className="text-xs text-zinc-500 font-mono">
                                                {(auditFile.size / (1024 * 1024)).toFixed(2)} MB · PDF
                                            </p>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={(e) => {
                                                e.stopPropagation()
                                                setAuditFile(null)
                                                setAuditResult(null)
                                            }}
                                            className="text-xs text-zinc-400 hover:text-red-500 transition-colors inline-flex items-center gap-1 cursor-pointer"
                                        >
                                            <X className="w-3.5 h-3.5" />
                                            <span>Remove file</span>
                                        </button>
                                    </>
                                ) : (
                                    <>
                                        <div className="p-3.5 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-500 dark:text-zinc-400">
                                            <UploadCloud className="w-8 h-8 text-[#163300] dark:text-[#9FE870]" />
                                        </div>
                                        <div className="space-y-1">
                                            <p className="text-xs sm:text-sm font-bold text-zinc-900 dark:text-zinc-100">
                                                Upload or drop your resume PDF
                                            </p>
                                            <p className="text-xs text-zinc-400">PDF up to 3MB</p>
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>

                        <button
                            type="button"
                            onClick={handleRunAudit}
                            disabled={auditLoading || !auditFile}
                            className="w-full flex items-center justify-center gap-2 py-3 px-6 rounded-full bg-[#9FE870] hover:bg-[#8dd461] disabled:opacity-50 text-[#163300] font-bold text-xs sm:text-sm transition-all shadow-xs cursor-pointer"
                        >
                            {auditLoading ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Scanning resume...</span>
                                </>
                            ) : (
                                <>
                                    <FileCheck className="w-4 h-4" />
                                    <span>Run Resume Audit</span>
                                </>
                            )}
                        </button>
                    </div>

                    <div className="lg:col-span-7">
                        {auditLoading ? (
                            <div className="min-h-[340px] p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs flex flex-col items-center justify-center text-center space-y-3">
                                <Loader2 className="w-8 h-8 text-[#163300] dark:text-[#9FE870] animate-spin" />
                                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                    Reading layout, verbs, and metrics...
                                </p>
                            </div>
                        ) : auditResult ? (
                            <div className="p-6 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs space-y-5 animate-in fade-in duration-200">
                                <div className="flex items-center justify-between pb-4 border-b border-zinc-100 dark:border-zinc-800">
                                    <div>
                                        <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-400 font-semibold block">
                                            ATS Score
                                        </span>
                                        <h3 className="text-lg font-bold text-zinc-900 dark:text-zinc-50">
                                            {auditResult.overallScore >= 85
                                                ? "Strong resume"
                                                : auditResult.overallScore >= 70
                                                    ? "Needs fixes"
                                                    : "Major fixes needed"}
                                        </h3>
                                    </div>

                                    <div className="flex items-center gap-3 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 rounded-xl px-3.5 py-2">
                                        <div className="relative w-11 h-11 flex items-center justify-center">
                                            <svg className="w-11 h-11 -rotate-90" viewBox="0 0 36 36">
                                                <path
                                                    className="text-zinc-200 dark:text-zinc-700"
                                                    strokeWidth="3.2"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                                <path
                                                    className="text-[#163300] dark:text-[#9FE870] transition-all duration-700"
                                                    strokeDasharray={`${auditResult.overallScore}, 100`}
                                                    strokeWidth="3.2"
                                                    strokeLinecap="round"
                                                    stroke="currentColor"
                                                    fill="none"
                                                    d="M18 2.0845 a 15.9155 15.9155 0 0 1 0 31.831 a 15.9155 15.9155 0 0 1 0 -31.831"
                                                />
                                            </svg>
                                            <span className="absolute text-xs font-bold font-mono text-zinc-900 dark:text-zinc-100">
                                                {auditResult.overallScore}
                                            </span>
                                        </div>
                                        <div>
                                            <span className="text-[10px] font-mono text-zinc-400 block uppercase">Score</span>
                                            <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400">/ 100 pts</span>
                                        </div>
                                    </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                                    <div className="p-4 rounded-xl bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-500/20 space-y-2">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                                            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
                                            <span>Strengths</span>
                                        </div>
                                        <ul className="space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                                            {auditResult.strengths?.map((s, i) => (
                                                <li key={i} className="flex items-start gap-1.5 leading-snug">
                                                    <span className="text-emerald-500 font-bold">•</span>
                                                    <span>{s}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>

                                    <div className="p-4 rounded-xl bg-amber-50/50 dark:bg-amber-950/20 border border-amber-500/20 space-y-2">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
                                            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
                                            <span>Weak verbs</span>
                                        </div>
                                        <ul className="space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                                            {auditResult.weakVerbs?.map((v, i) => (
                                                <li key={i} className="flex items-start gap-1.5 leading-snug">
                                                    <span className="text-amber-500 font-bold">•</span>
                                                    <span>{v}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>

                                    <div className="p-4 rounded-xl bg-zinc-50 dark:bg-zinc-800/40 border border-zinc-200 dark:border-zinc-800 space-y-2">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-zinc-800 dark:text-zinc-200">
                                            <Hash className="w-4 h-4 text-indigo-500 flex-shrink-0" />
                                            <span>Missing metrics</span>
                                        </div>
                                        <ul className="space-y-1.5 text-xs text-zinc-600 dark:text-zinc-300">
                                            {auditResult.missingMetrics?.map((m, i) => (
                                                <li key={i} className="flex items-start gap-1.5 leading-snug">
                                                    <span className="text-indigo-400 font-bold">•</span>
                                                    <span>{m}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>

                                    <div className="p-4 rounded-xl bg-[#9FE870]/10 border border-[#9FE870]/30 space-y-2">
                                        <div className="flex items-center gap-1.5 text-xs font-bold text-[#163300] dark:text-[#9FE870]">
                                            <Zap className="w-4 h-4 flex-shrink-0" />
                                            <span>Quick wins</span>
                                        </div>
                                        <ul className="space-y-1.5 text-xs text-zinc-700 dark:text-zinc-300">
                                            {auditResult.quickWins?.map((w, i) => (
                                                <li key={i} className="flex items-start gap-1.5 leading-snug">
                                                    <span className="text-[#163300] dark:text-[#9FE870] font-bold">✓</span>
                                                    <span>{w}</span>
                                                </li>
                                            ))}
                                        </ul>
                                    </div>
                                </div>
                            </div>
                        ) : (
                            <div className="min-h-[340px] p-8 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 flex flex-col items-center justify-center text-center space-y-2">
                                <div className="p-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400">
                                    <FileCheck className="w-6 h-6 text-[#163300] dark:text-[#9FE870]" />
                                </div>
                                <p className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                                    Upload a PDF to run an audit
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </section>

            {/* Section 3: Bullet Enhancer */}
            <section className="space-y-6 pt-4 border-t border-zinc-200 dark:border-zinc-800" aria-labelledby="enhancer-heading">
                <div className="flex items-center justify-between pb-2 border-b border-zinc-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2">
                        <PenLine className="w-4 h-4 text-[#163300] dark:text-[#9FE870]" />
                        <h2 id="enhancer-heading" className="text-sm font-semibold text-zinc-800 dark:text-zinc-200">
                            Bullet Enhancer
                        </h2>
                    </div>
                    {enhanceVerification && (
                        <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                            0% Violations · Repaired: {enhanceVerification.repairedCount}
                        </span>
                    )}
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <form onSubmit={handleEnhanceBullet} className="lg:col-span-5 p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs space-y-4">
                        <div className="space-y-1">
                            <label className="text-xs font-bold text-zinc-800 dark:text-zinc-200">
                                Resume bullet *
                            </label>
                            <textarea
                                rows={4}
                                required
                                value={bulletInput}
                                onChange={(e) => setBulletInput(e.target.value)}
                                placeholder="e.g. Assisted with building the payment checkout page in React and fixed conversion bugs."
                                className="w-full text-xs p-3.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#9FE870] resize-none leading-relaxed"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                Target role (optional)
                            </label>
                            <input
                                type="text"
                                value={targetRole}
                                onChange={(e) => setTargetRole(e.target.value)}
                                placeholder="e.g. Full-Stack Engineer"
                                className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#9FE870]"
                            />
                        </div>

                        <div className="space-y-1">
                            <label className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                                Real metric (optional)
                            </label>
                            <input
                                type="text"
                                value={bulletMetric}
                                onChange={(e) => setBulletMetric(e.target.value)}
                                placeholder="e.g. improved checkout speed by 25%"
                                className="w-full text-xs px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-800/50 text-zinc-900 dark:text-zinc-100 focus:outline-none focus:ring-1 focus:ring-[#9FE870]"
                            />
                        </div>

                        <button
                            type="submit"
                            disabled={enhanceLoading || !bulletInput.trim()}
                            className="w-full flex items-center justify-center gap-2 py-3 px-5 rounded-full bg-[#163300] text-[#9FE870] hover:bg-[#204a00] dark:bg-[#9FE870] dark:text-[#163300] dark:hover:bg-[#8dd461] disabled:opacity-50 font-bold text-xs sm:text-sm transition-all shadow-xs cursor-pointer"
                        >
                            {enhanceLoading ? (
                                <>
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                    <span>Enhancing...</span>
                                </>
                            ) : (
                                <>
                                    <Zap className="w-4 h-4" />
                                    <span>Enhance Bullet</span>
                                </>
                            )}
                        </button>
                    </form>

                    <div className="lg:col-span-7 space-y-3">
                        {enhanceLoading ? (
                            <div className="min-h-[260px] p-8 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs flex flex-col items-center justify-center text-center space-y-3">
                                <Loader2 className="w-8 h-8 text-[#163300] dark:text-[#9FE870] animate-spin" />
                                <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                                    Rewriting and verifying...
                                </p>
                            </div>
                        ) : rewrites.length > 0 ? (
                            rewrites.map((rewrite, idx) => {
                                const titles = ["Concise & Direct", "Technical Clarity", "Outcome-Oriented"]
                                const isCopied = copiedIndex === idx

                                return (
                                    <div
                                        key={idx}
                                        className="p-4 sm:p-5 rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-xs space-y-3 hover:border-[#9FE870]/60 transition-colors"
                                    >
                                        <div className="flex items-center justify-between text-xs">
                                            <div className="flex items-center gap-2">
                                                <span className="font-mono text-[10px] uppercase font-bold text-zinc-400">
                                                    Option {idx + 1}
                                                </span>
                                                <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                                                    {titles[idx] || `Variation ${idx + 1}`}
                                                </span>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleCopy(rewrite, setCopiedIndex, idx)}
                                                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#9FE870] hover:bg-[#8dd461] text-[#163300] text-xs font-bold transition-all shadow-xs cursor-pointer"
                                            >
                                                {isCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                                                <span>{isCopied ? "Copied" : "Copy"}</span>
                                            </button>
                                        </div>

                                        <p className="text-xs sm:text-sm text-zinc-800 dark:text-zinc-100 font-sans leading-relaxed pl-2 border-l-2 border-[#9FE870]">
                                            {rewrite}
                                        </p>
                                    </div>
                                )
                            })
                        ) : (
                            <div className="min-h-[240px] p-6 rounded-2xl border border-dashed border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900/40 flex flex-col items-center justify-center text-center space-y-2">
                                <div className="p-3 rounded-2xl bg-zinc-100 dark:bg-zinc-800 text-zinc-400">
                                    <PenLine className="w-6 h-6 text-[#163300] dark:text-[#9FE870]" />
                                </div>
                                <p className="text-xs sm:text-sm font-medium text-zinc-500 dark:text-zinc-400">
                                    Paste a bullet to generate rewrites
                                </p>
                            </div>
                        )}
                    </div>
                </div>
            </section>
        </div>
    )
}

export default ResumeLab