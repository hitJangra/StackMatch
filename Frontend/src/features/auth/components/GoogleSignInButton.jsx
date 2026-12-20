import React, { useEffect, useRef } from "react"

const GSI_SCRIPT_ID = "google-gsi-client"

const GoogleSignInButton = ({ onCredential, theme = "light", text = "continue_with", disabled = false }) => {
    const buttonRef = useRef(null)
    const callbackRef = useRef(onCredential)
    const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID

    useEffect(() => {
        callbackRef.current = onCredential
    }, [onCredential])

    useEffect(() => {
        if (!clientId || !buttonRef.current) return

        const renderGoogleButton = () => {
            if (!window.google?.accounts?.id || !buttonRef.current) return
            window.google.accounts.id.initialize({
                client_id: clientId,
                callback: (response) => {
                    if (response?.credential) callbackRef.current?.(response.credential)
                }
            })
            buttonRef.current.innerHTML = ""
            window.google.accounts.id.renderButton(buttonRef.current, {
                theme: theme === "dark" ? "filled_black" : "outline",
                size: "large",
                shape: "pill",
                text,
                width: Math.min(buttonRef.current.offsetWidth || 360, 380)
            })
        }

        if (window.google?.accounts?.id) {
            renderGoogleButton()
            return
        }

        let script = document.getElementById(GSI_SCRIPT_ID)
        if (!script) {
            script = document.createElement("script")
            script.id = GSI_SCRIPT_ID
            script.src = "https://accounts.google.com/gsi/client"
            script.async = true
            script.defer = true
            document.head.appendChild(script)
        }
        script.addEventListener("load", renderGoogleButton)
        return () => script.removeEventListener("load", renderGoogleButton)
    }, [clientId, theme, text])

    if (!clientId) return null

    return (
        <div className={disabled ? "pointer-events-none opacity-60" : ""}>
            <div className="relative my-4 flex items-center justify-center">
                <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
                <span className="px-3 text-xs text-zinc-400 dark:text-zinc-500 bg-white dark:bg-zinc-900">or</span>
                <div className="w-full border-t border-zinc-200 dark:border-zinc-800" />
            </div>
            <div ref={buttonRef} className="w-full flex justify-center min-h-[42px]" />
        </div>
    )
}

export default GoogleSignInButton