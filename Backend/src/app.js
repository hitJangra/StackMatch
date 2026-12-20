const express = require("express")
const cookieParser = require("cookie-parser")
const cors = require("cors")
const helmet = require("helmet")

const app = express()
app.set("trust proxy", 1)
app.disable("x-powered-by")
app.use(helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
    crossOriginOpenerPolicy: { policy: "same-origin-allow-popups" }
}))

const allowedOrigins = [
    "http://localhost:5173",
    "http://localhost:5174",
    "http://localhost",
    ...(process.env.CLIENT_URL ? process.env.CLIENT_URL.split(",").map((u) => u.trim()).filter(Boolean) : [])
]

app.use(cors({
    origin(origin, callback) {
        if (!origin || allowedOrigins.includes(origin)) {
            callback(null, true)
        } else {
            const err = new Error("Not allowed by CORS")
            err.status = 403
            callback(err)
        }
    },
    credentials: true
}))

app.use(express.json({ limit: "2mb" }))
app.use(cookieParser())

const authRouter = require("./routes/auth.routes")
const interviewRouter = require("./routes/interview.routes")
const jobsRouter = require("./routes/jobs.routes")
const resumeRouter = require("./routes/resumeRoutes")
const savedJobsRouter = require("./routes/savedJobs.routes")
const outreachRouter = require("./routes/outreach.routes")
const resumeLabRouter = require("./routes/resumeLab.routes")

app.get("/api/health", (req, res) => {
    res.status(200).json({ status: "ok" })
})

app.use("/api/auth", authRouter)
app.use("/api/interview", interviewRouter)
app.use("/api/jobs", jobsRouter)
app.use("/api", resumeRouter)
app.use("/api/saved-jobs", savedJobsRouter)
app.use("/api/outreach", outreachRouter)
app.use("/api/resume-lab", resumeLabRouter)

app.use((err, req, res, next) => {
    console.error(err.stack)
    const statusCode = err.status || err.statusCode || 500
    const isProd = process.env.NODE_ENV === "production"

    const message = (isProd && statusCode >= 500 && statusCode !== 503)
        ? "Internal Server Error"
        : (err.message || "Internal Server Error")

    res.status(statusCode).json({ message })
})

module.exports = app