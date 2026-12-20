const { Router } = require("express")
const authController = require("../controllers/auth.controller")
const authMiddleware = require("../middlewares/auth.middleware")
const { loginLimiter } = require("../middlewares/rateLimit.middleware")

const authRouter = Router()

authRouter.post("/register", loginLimiter, authController.registerUserController)
authRouter.post("/verify-email", loginLimiter, authController.verifyEmailController)
authRouter.post("/resend-verification", loginLimiter, authController.resendVerificationController)
authRouter.post("/login", loginLimiter, authController.loginUserController)
authRouter.post("/google", loginLimiter, authController.googleAuthController)
authRouter.get("/logout", authController.logoutUserController)
authRouter.get("/get-me", authMiddleware.authUser, authController.getMeController)
authRouter.put("/update-password", authMiddleware.authUser, authController.updatePasswordController)
authRouter.delete("/account", authMiddleware.authUser, authController.deleteAccountController)

module.exports = authRouter