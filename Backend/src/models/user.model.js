const mongoose = require("mongoose")

const userSchema = new mongoose.Schema({
    username: {
        type: String,
        unique: [true, "username already taken"],
        required: true,
        trim: true
    },
    email: {
        type: String,
        unique: [true, "Account already exists with this email address"],
        required: true,
        lowercase: true,
        trim: true
    },
    password: {
        type: String,
        default: null
    },
    authProvider: {
        type: String,
        enum: ["local", "google"],
        default: "local"
    },
    googleId: {
        type: String,
        unique: true,
        sparse: true
    },
    avatar: {
        type: String,
        default: ""
    },
    isVerified: {
        type: Boolean,
        default: false
    },
    verificationOtpHash: {
        type: String,
        default: null
    },
    verificationOtpExpires: {
        type: Date,
        default: null
    }
}, { timestamps: true })

const userModel = mongoose.model("users", userSchema)

module.exports = userModel