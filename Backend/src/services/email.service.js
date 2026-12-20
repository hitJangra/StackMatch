const nodemailer = require("nodemailer")

let transporter = null

function getTransporter() {
    if (transporter) return transporter

    if (!process.env.SMTP_USER || !process.env.SMTP_PASS) {
        return null
    }

    transporter = nodemailer.createTransport({
        host: process.env.SMTP_HOST || "smtp.gmail.com",
        port: Number(process.env.SMTP_PORT || 587),
        secure: Number(process.env.SMTP_PORT) === 465,
        auth: {
            user: process.env.SMTP_USER,
            pass: process.env.SMTP_PASS
        }
    })

    return transporter
}

async function sendVerificationOtpEmail({ to, username, otp }) {
    const mailer = getTransporter()
    if (!mailer) {
        if (process.env.NODE_ENV !== "production") {
            console.log(`[Email Dev Fallback] OTP for ${to}: ${otp}`)
            return
        }
        throw new Error("Email service is not configured. Set SMTP_USER and SMTP_PASS.")
    }

    await mailer.sendMail({
        from: process.env.SMTP_FROM || `"StackMatch" <${process.env.SMTP_USER}>`,
        to,
        subject: "Verify your StackMatch account",
        text: `Hi ${username},\n\nYour StackMatch verification code is: ${otp}\n\nThis code expires in 15 minutes.`,
        html: `
            <div style="font-family: Arial, sans-serif; max-width: 480px; margin: 0 auto; padding: 20px;">
                <h2 style="margin-bottom: 8px;">Verify your StackMatch email</h2>
                <p>Hi ${username}, use the code below to activate your account:</p>
                <div style="font-size: 28px; font-weight: bold; letter-spacing: 6px; padding: 14px 20px; background: #f4f4f5; border-radius: 8px; text-align: center; margin: 20px 0;">
                    ${otp}
                </div>
                <p style="color: #666; font-size: 13px;">This code expires in 15 minutes. If you did not sign up, ignore this email.</p>
            </div>
        `
    })
}

module.exports = { sendVerificationOtpEmail }