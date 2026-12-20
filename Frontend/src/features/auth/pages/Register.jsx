import React, { useState } from "react"
import { useNavigate, Link } from "react-router"
import { useAuth } from "../hooks/useAuth"
import { useTheme } from "../../theme/theme.context"
import { useToast } from "../../../components/Toast"
import { Mail, Lock, Eye, EyeOff, ArrowRight, Sun, Moon, ArrowLeft, KeyRound } from "lucide-react"
import StackMatchLogo from "../../../components/StackMatchLogo"
import GoogleSignInButton from "../components/GoogleSignInButton"

const Register = () => {
    const navigate = useNavigate()
    const { handleRegister, handleVerifyEmail, handleResendVerification, handleGoogleAuth } = useAuth()
    const { theme, toggleTheme } = useTheme()
    const { addToast } = useToast()

    const [email, setEmail] = useState("")
    const [password, setPassword] = useState("")
    const [showPassword, setShowPassword] = useState(false)
    const [submitting, setSubmitting] = useState(false)
    const [authError, setAuthError] = useState("")

    const [verifyStep, setVerifyStep] = useState(false)
    const [pendingEmail, setPendingEmail] = useState("")
    const [otp, setOtp] = useState("")
    const [resending, setResending] = useState(false)

    const handleSubmit = async (e) => {
        e.preventDefault()
        setAuthError("")

        if (!email.trim() || !password.trim()) {
            setAuthError("Please fill in all fields.")
            addToast("Please fill in all fields.", "warning")
            return
        }
        if (password.length < 6) {
            setAuthError("Password must be at least 6 characters.")
            addToast("Password must be at least 6 characters.", "warning")
            return
        }

        setSubmitting(true)
        const username = email.trim().split("@")[0] || "stackmatch-user"
        const result = await handleRegister({ username, email: email.trim(), password })
        setSubmitting(false)

        if (result?.success && result?.needsVerification) {
            setPendingEmail(result.email || email.trim())
            setVerifyStep(true)
            addToast("Verification code sent to your email.", "success")
        } else if (result?.success) {
            addToast("Account created successfully!", "success")
            navigate("/home")
        } else {
            setAuthError(result?.message || "Registration failed.")
            addToast(result?.message || "Registration failed. Please try again.", "error")
        }
    }

    const handleOtpSubmit = async (e) => {
        e.preventDefault()
        setAuthError("")

        if (otp.trim().length < 6) {
            setAuthError("Please enter the 6-digit verification code.")
            return
        }

        setSubmitting(true)
        const result = await handleVerifyEmail({ email: pendingEmail, otp: otp.trim() })
        setSubmitting(false)

        if (result?.success) {
            addToast("Email verified! Account activated.", "success")
            navigate("/home")
        } else {
            setAuthError(result?.message || "Verification failed.")
            addToast(result?.message || "Invalid or expired code.", "error")
        }
    }

    const handleResend = async () => {
        setResending(true)
        const result = await handleResendVerification({ email: pendingEmail })
        setResending(false)
        if (result?.success) {
            addToast(result.message, "success")
        } else {
            addToast(result?.message || "Could not resend code.", "error")
        }
    }

    const onGoogleCredential = async (credential) => {
        setAuthError("")
        setSubmitting(true)
        const result = await handleGoogleAuth(credential)
        setSubmitting(false)

        if (result?.success) {
            addToast("Signed in with Google!", "success")
            navigate("/home")
        } else {
            setAuthError(result?.message || "Google sign-in failed.")
            addToast(result?.message || "Google sign-in failed.", "error")
        }
    }

    return (
        <div className="auth-page">
            <div className="absolute top-6 right-6 z-20">
                <button
                    onClick={toggleTheme}
                    className="p-2.5 rounded-xl border border-zinc-200/80 dark:border-zinc-800/80 bg-white dark:bg-zinc-900 shadow-xs hover:bg-white dark:hover:bg-zinc-900 text-zinc-600 dark:text-zinc-300 transition-colors cursor-pointer"
                    title="Toggle Theme"
                    type="button"
                >
                    {theme === "dark" ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-zinc-700" />}
                </button>
            </div>

            <Link to="/" className="auth-back"><ArrowLeft size={16} /> Back to StackMatch</Link>

            <div className="relative z-10 w-full max-w-md">
                <div className="auth-card">
                    <div className="text-center space-y-2">
                        <StackMatchLogo compact />
                        <h1 className="text-2xl font-bold tracking-tight text-zinc-900 dark:text-zinc-50">
                            {verifyStep ? "Check your inbox" : "Create an account"}
                        </h1>
                        {verifyStep && (
                            <p className="text-xs text-zinc-500 dark:text-zinc-400">
                                We sent a 6-digit code to <span className="font-medium text-zinc-800 dark:text-zinc-200">{pendingEmail}</span>
                            </p>
                        )}
                    </div>

                    {verifyStep ? (
                        <form onSubmit={handleOtpSubmit} className="space-y-4">
                            {authError && <div className="auth-error-banner" role="alert">{authError}</div>}

                            <div className="space-y-1.5">
                                <label htmlFor="otp" className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                                    Verification Code
                                </label>
                                <div className="relative">
                                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-400 dark:text-zinc-500">
                                        <KeyRound className="w-4 h-4" />
                                    </div>
                                    <input
                                        id="otp"
                                        type="text"
                                        inputMode="numeric"
                                        maxLength={6}
                                        value={otp}
                                        onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))}
                                        placeholder="123456"
                                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-950 text-sm tracking-widest text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 transition-colors shadow-xs"
                                    />
                                </div>
                            </div>

                            <button type="submit" disabled={submitting} className="wise-primary-pill w-full">
                                {submitting ? "Verifying..." : "Verify & Continue"}
                            </button>

                            <div className="flex items-center justify-between text-xs pt-1">
                                <button
                                    type="button"
                                    onClick={handleResend}
                                    disabled={resending}
                                    className="font-medium text-zinc-700 dark:text-zinc-300 hover:underline cursor-pointer"
                                >
                                    {resending ? "Sending..." : "Resend code"}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => { setVerifyStep(false); setOtp(""); setAuthError("") }}
                                    className="text-zinc-500 hover:underline cursor-pointer"
                                >
                                    Change email
                                </button>
                            </div>
                        </form>
                    ) : (
                        <>
                            <form onSubmit={handleSubmit} className="space-y-4">
                                {authError && <div className="auth-error-banner" role="alert">{authError}</div>}

                                <div className="space-y-1.5">
                                    <label htmlFor="email" className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                                        Email Address
                                    </label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-400 dark:text-zinc-500">
                                            <Mail className="w-4 h-4" />
                                        </div>
                                        <input
                                            id="email"
                                            name="email"
                                            type="email"
                                            value={email}
                                            onChange={(e) => setEmail(e.target.value)}
                                            placeholder="you@example.com"
                                            className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 transition-colors shadow-xs"
                                            autoComplete="email"
                                        />
                                    </div>
                                </div>

                                <div className="space-y-1.5">
                                    <label htmlFor="password" className="text-xs font-medium text-zinc-700 dark:text-zinc-300 block">
                                        Password
                                    </label>
                                    <div className="relative">
                                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-zinc-400 dark:text-zinc-500">
                                            <Lock className="w-4 h-4" />
                                        </div>
                                        <input
                                            id="password"
                                            name="password"
                                            type={showPassword ? "text" : "password"}
                                            value={password}
                                            onChange={(e) => setPassword(e.target.value)}
                                            placeholder="At least 6 characters"
                                            className="w-full pl-10 pr-10 py-2.5 rounded-xl border border-zinc-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-950 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-400 dark:placeholder:text-zinc-600 focus:outline-none focus:ring-2 focus:ring-zinc-900 dark:focus:ring-zinc-100 transition-colors shadow-xs"
                                            autoComplete="new-password"
                                        />
                                        <button
                                            type="button"
                                            onClick={() => setShowPassword(!showPassword)}
                                            className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-zinc-400 hover:text-zinc-600 dark:hover:text-zinc-200 transition-colors cursor-pointer"
                                            tabIndex={-1}
                                        >
                                            {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                                        </button>
                                    </div>
                                </div>

                                <div className="pt-2">
                                    <button type="submit" disabled={submitting} className="wise-primary-pill w-full">
                                        {submitting ? (
                                            <>
                                                <div className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                                                <span>Creating account</span>
                                            </>
                                        ) : (
                                            <>
                                                <span>Create account</span>
                                                <ArrowRight className="w-4 h-4" />
                                            </>
                                        )}
                                    </button>
                                </div>
                            </form>

                            <GoogleSignInButton
                                onCredential={onGoogleCredential}
                                theme={theme}
                                text="signup_with"
                                disabled={submitting}
                            />
                        </>
                    )}

                    <div className="pt-2 border-t border-zinc-100/80 dark:border-zinc-800/80 text-center space-y-3">
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            Already have an account?{" "}
                            <Link to="/login" className="font-semibold text-zinc-900 dark:text-zinc-100 hover:underline transition-colors">
                                Sign in
                            </Link>
                        </p>
                    </div>
                </div>
            </div>
        </div>
    )
}

export default Register