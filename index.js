const express = require("express");
const dotenv = require("dotenv");
const cors = require("cors");
const pdfParse = require("pdf-parse");
dotenv.config();

const app = express();
app.use(cors());
app.use(express.json({ limit: "50mb" }));
const port = 4000;

// ---- Config ----
const GOOGLE_API_KEY = process.env.GOOGLE_API_KEY || process.env.GEMINI_API_KEY;
if (!GOOGLE_API_KEY) {
  console.warn("⚠️  Set GOOGLE_API_KEY or GEMINI_API_KEY in your .env");
}

// Pick a current model (fast & cheap). You can switch to "gemini-2.5-pro" for higher quality.
const GEMINI_MODEL = "gemini-2.5-flash";

// ---- Prompt ----
const aiPrompt = `You are an AI health assistant. A user has provided the text from their medical report. Your task is to:
1. Read the text.
2. Highlight abnormal values (e.g., WBC high, Hb low).
3. Provide a simple summary in both English and Roman Urdu.
4. Suggest 3-5 questions to ask their doctor.
5. Suggest foods to avoid or better food to eat.
6. Suggest home remedies, if applicable.
7. IMPORTANT: End with the disclaimer: 'Always consult your doctor before making any decision. This AI is for understanding only, not for medical advice.'
8. Format your entire response in Markdown for easy reading.`;

// ---- Helpers ----
async function callGemini(fullPrompt) {
  const url = `https://generativelanguage.googleapis.com/v1/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GOOGLE_API_KEY)}`;

  const body = {
    contents: [
      {
        role: "user",
        parts: [{ text: fullPrompt }],
      },
    ],
  };

  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => "");
    const msg = `Gemini API error (${resp.status} ${resp.statusText}) ${text}`;
    throw new Error(msg);
  }

  const json = await resp.json();

  // Safely extract text from response
  const candidates = json?.candidates || [];
  const parts = candidates[0]?.content?.parts || [];
  const text =
    parts
      .map((p) => p.text)
      .filter(Boolean)
      .join("\n")
      .trim() || "";

  if (!text) throw new Error("Empty response from model.");
  return text;
}

// ---- Routes ----
app.post("/api/summarize", async (req, res) => {
  console.log("Received a request to /api/summarize");
  try {
    const { fileData, fileType } = req.body;

    if (!fileData || fileType !== "application/pdf") {
      return res.status(400).json({ error: "Please upload a PDF file." });
    }
    if (!GOOGLE_API_KEY) {
      return res
        .status(500)
        .json({ error: "Missing GOOGLE_API_KEY in server." });
    }

    // Base64 -> Buffer
    const fileBuffer = Buffer.from(fileData, "base64");

    // Parse text using pdf-parse (function, not a class)
    const parsed = await pdfParse(fileBuffer);
    const pdfText = parsed.text?.trim();

    if (!pdfText) {
      return res.status(400).json({
        error:
          "Could not read text from PDF. It might be a scanned image (try OCR).",
      });
    }

    const fullPrompt = `${aiPrompt}\n\nHere is the medical report text:\n\n${pdfText}`;

    const summary = await callGemini(fullPrompt);

    res.json({ summary });
  } catch (error) {
    console.error("Error in /api/summarize:", error);
    const message =
      typeof error?.message === "string"
        ? error.message
        : "Failed to generate summary.";
    res.status(500).json({ error: message });
  }
});

// ---- Start ----
app.listen(port, () => {
  console.log(`Backend server listening on http://localhost:${port}`);
});
