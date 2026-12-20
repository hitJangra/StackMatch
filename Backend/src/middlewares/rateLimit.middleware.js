const rateLimit = require("express-rate-limit")

const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 25,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Too many authentication attempts from this IP. Please try again after 15 minutes."
    }
})

const aiScraperLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        message: "Rate limit exceeded. Maximum 30 AI analyses or scraping requests per hour."
    }
})

module.exports = {
    loginLimiter,
    aiScraperLimiter
}