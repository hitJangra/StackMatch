const { PDFParse } = require("pdf-parse")

// Uses Artifex MuPDF, with pdf-parse fallback
async function extractTextFromPdfBuffer(buffer) {
    try {
        const mupdf = await import("mupdf")
        const doc = mupdf.Document.openDocument(buffer, "application/pdf")
        const pages = []

        for (let i = 0; i < doc.countPages(); i++) {
            const page = doc.loadPage(i)
            const text = page.toStructuredText("preserve-whitespace").asText()
            if (text) pages.push(text)
        }

        const combined = pages.join("\n").trim()
        if (combined.length > 0) return combined
    } catch {
        // fallback to pdf-parse below
    }

    const parser = new PDFParse({ data: buffer })
    const parsed = await parser.getText()
    await parser.destroy()
    return typeof parsed?.text === "string" ? parsed.text.trim() : ""
}

module.exports = { extractTextFromPdfBuffer }