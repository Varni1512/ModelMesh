import dotenv from "dotenv";

dotenv.config();

const parsedPort = Number(process.env.PORT ?? 5001);
if (!Number.isInteger(parsedPort) || parsedPort <= 0 || parsedPort > 65535) {
  throw new Error("Invalid environment variable: PORT");
}

const parsedTimeout = Number(process.env.PROVIDER_TIMEOUT_MS ?? 30000);
const providerTimeoutMs =
  Number.isFinite(parsedTimeout) && parsedTimeout > 0 ? parsedTimeout : 30000;

export const env = {
  port: parsedPort,
  nodeEnv: process.env.NODE_ENV || "development",
  groqApiKey: process.env.GROQ_API_KEY?.trim() || "",
  groqDefaultModel: process.env.GROQ_DEFAULT_MODEL?.trim() || "",
  openaiApiKey: process.env.OPENAI_API_KEY?.trim() || "",
  geminiApiKey: process.env.GEMINI_API_KEY?.trim() || "",
  providerTimeoutMs,
};
