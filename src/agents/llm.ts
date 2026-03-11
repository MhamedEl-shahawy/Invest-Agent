import { ChatGoogleGenerativeAI } from "@langchain/google-genai";

const apiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
if (!apiKey) throw new Error("GEMINI_API_KEY or GOOGLE_API_KEY must be set");

/** Shared Gemini model for all agents. Override with GEMINI_MODEL (e.g. gemini-2.5-flash). */
export const llm = new ChatGoogleGenerativeAI({
  model: process.env.GEMINI_MODEL ?? "gemini-2.5-flash-lite",
  apiKey,
  temperature: 0.2,
});
