const express = require("express")
const { authUser } = require("../middlewares/auth.middleware")
const upload = require("../middlewares/file.middleware")
const { aiScraperLimiter } = require("../middlewares/rateLimit.middleware")
const {
    auditResumeController,
    enhanceBulletController,
    tailorResumeController
} = require("../controllers/resumeLab.controller")

const resumeLabRouter = express.Router()

resumeLabRouter.post("/audit", authUser, aiScraperLimiter, upload.single("resume"), auditResumeController)
resumeLabRouter.post("/enhance-bullet", authUser, aiScraperLimiter, enhanceBulletController)
resumeLabRouter.post("/tailor", authUser, aiScraperLimiter, upload.single("resume"), tailorResumeController)

module.exports = resumeLabRouter