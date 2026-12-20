import { useContext } from "react"
import { useNavigate } from "react-router"
import { AuthContext } from "../auth.context"
import {
    login,
    logout,
    register,
    verifyEmail,
    resendVerification,
    googleAuth,
    deleteAccount
} from "../services/auth.api"

export function clearUserSpecificState() {
    try {
        const theme = localStorage.getItem("theme")
        const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
        keys.forEach((key) => {
            if (key && key !== "theme") localStorage.removeItem(key)
        })
        if (theme) localStorage.setItem("theme", theme)
        sessionStorage.clear()
        window.dispatchEvent(new Event("stackmatch-clear-resume"))
    } catch (error) {
        console.error("Failed to clear user-specific state:", error)
    }
}

export const useAuth = () => {
    const context = useContext(AuthContext)
    const navigate = useNavigate()

    if (!context) {
        throw new Error("useAuth must be used within an AuthProvider")
    }

    const { user, setUser, loading, setLoading, setLoggingOut } = context

    const handleLogin = async ({ email, password }) => {
        setLoading(true)
        try {
            const data = await login({ email, password })
            if (data?.user) {
                clearUserSpecificState()
                setUser(data.user)
                return { success: true }
            }
            return { success: false, message: data?.message || "Login failed" }
        } catch (err) {
            const status = err?.response?.status
            const resData = err?.response?.data
            if (status === 403 && resData?.needsVerification) {
                return {
                    success: false,
                    needsVerification: true,
                    email: resData.email || email,
                    message: resData.message || "Please verify your email first."
                }
            }
            const message = status === 429
                ? "Too many login attempts. Please try again after 15 minutes."
                : resData?.message || "Login failed"
            return { success: false, message }
        } finally {
            setLoading(false)
        }
    }

    const handleRegister = async ({ username, email, password }) => {
        setLoading(true)
        try {
            const data = await register({ username, email, password })
            if (data?.needsVerification) {
                return {
                    success: true,
                    needsVerification: true,
                    email: data.email || email,
                    message: data.message
                }
            }
            if (data?.user) {
                clearUserSpecificState()
                setUser(data.user)
                return { success: true }
            }
            return { success: false, message: data?.message || "Registration failed" }
        } catch (err) {
            const status = err?.response?.status
            const message = status === 429
                ? "Too many registration attempts. Please try again later."
                : err?.response?.data?.message || "Registration failed"
            return { success: false, message }
        } finally {
            setLoading(false)
        }
    }

    const handleVerifyEmail = async ({ email, otp }) => {
        setLoading(true)
        try {
            const data = await verifyEmail({ email, otp })
            if (data?.user) {
                clearUserSpecificState()
                setUser(data.user)
                return { success: true, message: data.message }
            }
            return { success: false, message: data?.message || "Verification failed" }
        } catch (err) {
            return {
                success: false,
                message: err?.response?.data?.message || "Invalid or expired verification code."
            }
        } finally {
            setLoading(false)
        }
    }

    const handleResendVerification = async ({ email }) => {
        try {
            const data = await resendVerification({ email })
            return { success: true, message: data?.message || "Verification code resent." }
        } catch (err) {
            return {
                success: false,
                message: err?.response?.data?.message || "Could not resend verification code."
            }
        }
    }

    const handleGoogleAuth = async (credential) => {
        setLoading(true)
        try {
            const data = await googleAuth({ credential })
            if (data?.user) {
                clearUserSpecificState()
                setUser(data.user)
                return { success: true }
            }
            return { success: false, message: data?.message || "Google sign-in failed" }
        } catch (err) {
            return {
                success: false,
                message: err?.response?.data?.message || "Google sign-in failed"
            }
        } finally {
            setLoading(false)
        }
    }

    const handleLogout = async () => {
        setLoggingOut?.(true)
        try {
            await logout()
        } finally {
            navigate("/", { replace: true })
            clearUserSpecificState()
            window.setTimeout(() => setUser(null), 50)
            window.setTimeout(() => setLoggingOut?.(false), 250)
        }
    }

    const handleDeleteAccount = async () => {
        setLoggingOut?.(true)
        try {
            await deleteAccount()
            navigate("/", { replace: true })
            clearUserSpecificState()
            window.setTimeout(() => setUser(null), 50)
            window.setTimeout(() => setLoggingOut?.(false), 250)
            return { success: true }
        } catch (err) {
            setLoggingOut?.(false)
            return {
                success: false,
                message: err?.response?.data?.message || "Could not delete account."
            }
        }
    }

    return {
        user,
        loading,
        handleLogin,
        handleRegister,
        handleVerifyEmail,
        handleResendVerification,
        handleGoogleAuth,
        handleLogout,
        handleDeleteAccount
    }
}