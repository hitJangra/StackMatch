const crypto = require("crypto")
const bcrypt = require("bcryptjs")
const jwt = require("jsonwebtoken")
const { OAuth2Client } = require("google-auth-library")
const userModel = require("../models/user.model")
const tokenBlacklistModel = require("../models/blacklist.model")
const savedJobModel = require("../models/savedJob.model")
const interviewReportModel = require("../models/interviewReport.model")
const { sendVerificationOtpEmail } = require("../services/email.service")

const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID)

const BLOCKED_EMAIL_DOMAINS = new Set([
    "test.com", "example.com", "example.org", "example.net", "localhost",
    "mailinator.com", "yopmail.com", "guerrillamail.com", "guerrillamailblock.com",
    "10minutemail.com", "temp-mail.org", "tempmail.com", "throwawaymail.com",
    "trashmail.com", "sharklasers.com", "getnada.com", "dispostable.com", "fakeinbox.com"
])

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function isSecureCookie(req) {
    return process.env.NODE_ENV === "production" || req.secure || req.headers["x-forwarded-proto"] === "https"
}

function setAuthCookie(req, res, user) {
    const token = jwt.sign(
        { id: user._id, username: user.username },
        process.env.JWT_SECRET,
        { expiresIn: "1d" }
    )
    res.cookie("token", token, {
        httpOnly: true,
        secure: isSecureCookie(req),
        sameSite: "lax",
        maxAge: 24 * 60 * 60 * 1000
    })
}

function clearAuthCookie(req, res) {
    res.clearCookie("token", {
        httpOnly: true,
        secure: isSecureCookie(req),
        sameSite: "lax"
    })
}

function serializeUser(user) {
    return {
        id: user._id,
        username: user.username,
        email: user.email,
        authProvider: user.authProvider || "local",
        avatar: user.avatar || "",
        isVerified: Boolean(user.isVerified)
    }
}

function generateOtp() {
    const otp = String(crypto.randomInt(100000, 1000000))
    const hash = crypto.createHash("sha256").update(otp).digest("hex")
    const expires = new Date(Date.now() + 15 * 60 * 1000)
    return { otp, hash, expires }
}

function isBlockedEmail(email) {
    const domain = email.split("@")[1]?.toLowerCase() || ""
    return BLOCKED_EMAIL_DOMAINS.has(domain)
}

async function createUniqueUsername(base) {
    const cleaned = String(base || "user").toLowerCase().replace(/[^a-z0-9_]/g, "").slice(0, 20) || "user"
    const exists = await userModel.findOne({ username: cleaned })
    if (!exists) return cleaned
    return `${cleaned}_${crypto.randomBytes(2).toString("hex")}`
}

async function registerUserController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const username = typeof body.username === "string" ? body.username.trim() : ""
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
        const password = typeof body.password === "string" ? body.password : ""

        if (!username || !email || !password) {
            return res.status(400).json({ message: "Please provide username, email and password." })
        }
        if (!EMAIL_REGEX.test(email)) {
            return res.status(400).json({ message: "Please provide a valid email address." })
        }
        if (isBlockedEmail(email)) {
            return res.status(400).json({ message: "Temporary or test email addresses are not allowed." })
        }
        if (password.length < 6) {
            return res.status(400).json({ message: "Password must be at least 6 characters long." })
        }

        const existingByEmail = await userModel.findOne({ email })
        if (existingByEmail && existingByEmail.isVerified) {
            return res.status(400).json({ message: "Account already exists with this email address." })
        }

        const existingByUsername = await userModel.findOne({
            username,
            ...(existingByEmail ? { _id: { $ne: existingByEmail._id } } : {})
        })
        if (existingByUsername) {
            return res.status(400).json({ message: "Username is already taken." })
        }

        const hash = await bcrypt.hash(password, 10)
        const { otp, hash: otpHash, expires } = generateOtp()

        if (existingByEmail) {
            existingByEmail.username = username
            existingByEmail.password = hash
            existingByEmail.verificationOtpHash = otpHash
            existingByEmail.verificationOtpExpires = expires
            await existingByEmail.save()
        } else {
            await userModel.create({
                username,
                email,
                password: hash,
                authProvider: "local",
                isVerified: false,
                verificationOtpHash: otpHash,
                verificationOtpExpires: expires
            })
        }

        await sendVerificationOtpEmail({ to: email, username, otp })

        return res.status(201).json({
            message: "Verification code sent to your email. Please verify to continue.",
            needsVerification: true,
            email
        })
    } catch (err) {
        next(err)
    }
}

async function verifyEmailController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
        const otp = typeof body.otp === "string" ? body.otp.trim() : ""

        if (!email || !otp) {
            return res.status(400).json({ message: "Email and verification code are required." })
        }

        const user = await userModel.findOne({ email })
        if (!user) {
            return res.status(404).json({ message: "Account not found." })
        }
        if (user.isVerified) {
            setAuthCookie(req, res, user)
            return res.status(200).json({ message: "Email is already verified.", user: serializeUser(user) })
        }

        const incomingHash = crypto.createHash("sha256").update(otp).digest("hex")
        const isExpired = !user.verificationOtpExpires || user.verificationOtpExpires.getTime() < Date.now()

        if (isExpired || user.verificationOtpHash !== incomingHash) {
            return res.status(400).json({ message: "Invalid or expired verification code." })
        }

        user.isVerified = true
        user.verificationOtpHash = null
        user.verificationOtpExpires = null
        await user.save()

        setAuthCookie(req, res, user)

        return res.status(200).json({
            message: "Email verified successfully.",
            user: serializeUser(user)
        })
    } catch (err) {
        next(err)
    }
}

async function resendVerificationController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""

        if (!email || !EMAIL_REGEX.test(email)) {
            return res.status(400).json({ message: "Valid email is required." })
        }

        const user = await userModel.findOne({ email })
        if (!user) {
            return res.status(404).json({ message: "Account not found." })
        }
        if (user.isVerified) {
            return res.status(400).json({ message: "Account is already verified. Please log in." })
        }

        const { otp, hash: otpHash, expires } = generateOtp()
        user.verificationOtpHash = otpHash
        user.verificationOtpExpires = expires
        await user.save()

        await sendVerificationOtpEmail({ to: email, username: user.username, otp })

        return res.status(200).json({ message: "A new verification code has been sent to your email." })
    } catch (err) {
        next(err)
    }
}

async function loginUserController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : ""
        const password = typeof body.password === "string" ? body.password : ""

        if (!email || !password) {
            return res.status(400).json({ message: "Valid email and password are required." })
        }

        const user = await userModel.findOne({ email })
        if (!user) {
            return res.status(400).json({ message: "Invalid email or password." })
        }

        if (!user.password) {
            return res.status(400).json({ message: "This account uses Google Sign-In. Please continue with Google." })
        }

        const isPasswordValid = await bcrypt.compare(password, user.password)
        if (!isPasswordValid) {
            return res.status(400).json({ message: "Invalid email or password." })
        }

        if (!user.isVerified) {
            return res.status(403).json({
                message: "Please verify your email before logging in.",
                needsVerification: true,
                email: user.email
            })
        }

        setAuthCookie(req, res, user)

        return res.status(200).json({
            message: "User logged in successfully.",
            user: serializeUser(user)
        })
    } catch (err) {
        next(err)
    }
}

async function googleAuthController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const idToken = typeof body.credential === "string" ? body.credential.trim() : ""

        if (!idToken) {
            return res.status(400).json({ message: "Google credential token is required." })
        }
        if (!process.env.GOOGLE_CLIENT_ID) {
            return res.status(500).json({ message: "Google Sign-In is not configured on the server." })
        }

        const ticket = await googleClient.verifyIdToken({
            idToken,
            audience: process.env.GOOGLE_CLIENT_ID
        })
        const payload = ticket.getPayload()

        if (!payload?.email || !payload.email_verified) {
            return res.status(400).json({ message: "Google account email is not verified." })
        }

        const email = payload.email.toLowerCase()
        const googleId = payload.sub
        const avatar = payload.picture || ""

        let user = await userModel.findOne({ $or: [{ googleId }, { email }] })

        if (user) {
            let changed = false
            if (!user.googleId) { user.googleId = googleId; changed = true }
            if (!user.isVerified) { user.isVerified = true; user.verificationOtpHash = null; user.verificationOtpExpires = null; changed = true }
            if (avatar && !user.avatar) { user.avatar = avatar; changed = true }
            if (changed) await user.save()
        } else {
            const username = await createUniqueUsername(payload.name || email.split("@")[0])
            user = await userModel.create({
                username,
                email,
                googleId,
                avatar,
                authProvider: "google",
                isVerified: true
            })
        }

        setAuthCookie(req, res, user)

        return res.status(200).json({
            message: "Signed in with Google successfully.",
            user: serializeUser(user)
        })
    } catch (err) {
        if (String(err.message || "").toLowerCase().includes("token")) {
            return res.status(401).json({ message: "Invalid Google sign-in token." })
        }
        next(err)
    }
}

async function logoutUserController(req, res, next) {
    try {
        const token = req.cookies.token
        if (token) {
            await tokenBlacklistModel.findOneAndUpdate(
                { token },
                { $setOnInsert: { token } },
                { upsert: true }
            )
        }
        clearAuthCookie(req, res)
        return res.status(200).json({ message: "User logged out successfully." })
    } catch (err) {
        next(err)
    }
}

async function getMeController(req, res, next) {
    try {
        const user = await userModel.findById(req.user.id)
        if (!user) {
            return res.status(404).json({ message: "User not found." })
        }
        return res.status(200).json({
            message: "User details fetched successfully.",
            user: serializeUser(user)
        })
    } catch (err) {
        next(err)
    }
}

async function updatePasswordController(req, res, next) {
    try {
        const body = req.body && typeof req.body === "object" ? req.body : {}
        const currentPassword = typeof body.currentPassword === "string" ? body.currentPassword : ""
        const newPassword = typeof body.newPassword === "string" ? body.newPassword : ""

        if (!currentPassword || !newPassword) {
            return res.status(400).json({ message: "Please provide both current password and new password." })
        }
        if (newPassword.length < 6) {
            return res.status(400).json({ message: "New password must be at least 6 characters long." })
        }

        const user = await userModel.findById(req.user.id)
        if (!user) {
            return res.status(404).json({ message: "User not found." })
        }
        if (!user.password) {
            return res.status(400).json({ message: "Password cannot be changed for Google-only accounts." })
        }

        const isPasswordValid = await bcrypt.compare(currentPassword, user.password)
        if (!isPasswordValid) {
            return res.status(400).json({ message: "Current password is incorrect." })
        }

        user.password = await bcrypt.hash(newPassword, 10)
        await user.save()

        return res.status(200).json({ message: "Password updated successfully." })
    } catch (err) {
        next(err)
    }
}

async function deleteAccountController(req, res, next) {
    try {
        const userId = req.user.id
        const token = req.cookies.token

        await Promise.all([
            savedJobModel.deleteMany({ userId }),
            interviewReportModel.deleteMany({ user: userId }),
            userModel.findByIdAndDelete(userId)
        ])

        if (token) {
            await tokenBlacklistModel.findOneAndUpdate(
                { token },
                { $setOnInsert: { token } },
                { upsert: true }
            )
        }

        clearAuthCookie(req, res)
        return res.status(200).json({ message: "Account deleted successfully." })
    } catch (err) {
        next(err)
    }
}

module.exports = {
    registerUserController,
    verifyEmailController,
    resendVerificationController,
    loginUserController,
    googleAuthController,
    logoutUserController,
    getMeController,
    updatePasswordController,
    deleteAccountController
}