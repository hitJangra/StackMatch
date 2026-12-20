import { api } from "../../../lib/axios"

export async function register({ username, email, password }) {
    const response = await api.post("/api/auth/register", { username, email, password })
    return response.data
}

export async function verifyEmail({ email, otp }) {
    const response = await api.post("/api/auth/verify-email", { email, otp })
    return response.data
}

export async function resendVerification({ email }) {
    const response = await api.post("/api/auth/resend-verification", { email })
    return response.data
}

export async function login({ email, password }) {
    const response = await api.post("/api/auth/login", { email, password })
    return response.data
}

export async function googleAuth({ credential }) {
    const response = await api.post("/api/auth/google", { credential })
    return response.data
}

export async function logout() {
    const response = await api.get("/api/auth/logout")
    return response.data
}

export async function getMe() {
    const response = await api.get("/api/auth/get-me")
    return response.data
}

export async function updatePassword({ currentPassword, newPassword }) {
    const response = await api.put("/api/auth/update-password", { currentPassword, newPassword })
    return response.data
}

export async function deleteAccount() {
    const response = await api.delete("/api/auth/account")
    return response.data
}