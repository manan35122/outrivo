import os

from dotenv import load_dotenv

load_dotenv()

PRIMARY_PROVIDER = os.getenv("PRIMARY_PROVIDER", "groq").strip().lower()
PRIMARY_MODEL = os.getenv("PRIMARY_MODEL", "openai/gpt-oss-120b").strip()
FALLBACK_PROVIDER = os.getenv("FALLBACK_PROVIDER", "openrouter").strip().lower()
FALLBACK_MODEL = os.getenv("FALLBACK_MODEL", "z-ai/glm-5.3:free").strip()
BACKUP_MODEL = os.getenv("BACKUP_MODEL", "qwen/qwen3.8-27b").strip()
BACKGROUND_MODEL = os.getenv("BACKGROUND_MODEL", "openai/gpt-oss-20b").strip()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
OPENROUTER_API_KEY = os.getenv("OPENROUTER_API_KEY", "").strip()
DATABASE_URL = os.getenv("DATABASE_URL", "")

# The fallback is a reasoning model: reserve room for its reasoning tokens as well
# as the visible answer or tool arguments.
MAX_OUTPUT_TOKENS = int(os.getenv("MAX_OUTPUT_TOKENS", "1200"))
FALLBACK_MAX_OUTPUT_TOKENS = int(os.getenv("FALLBACK_MAX_OUTPUT_TOKENS", "2500"))
CLASSIFIER_OUTPUT_TOKENS = 384
FALLBACK_CLASSIFIER_OUTPUT_TOKENS = 512
EXTRACTOR_OUTPUT_TOKENS = 768
FALLBACK_EXTRACTOR_OUTPUT_TOKENS = 1024
LLM_TIMEOUT_SECONDS = float(os.getenv("LLM_TIMEOUT_SECONDS", "15"))
FALLBACK_LLM_TIMEOUT_SECONDS = float(os.getenv("FALLBACK_LLM_TIMEOUT_SECONDS", "25"))

# Agent limits per chat turn
MAX_TOOL_CALLS_PER_TURN = int(os.getenv("MAX_TOOL_CALLS_PER_TURN", "8"))
MAX_HISTORY_MESSAGES = int(os.getenv("MAX_HISTORY_MESSAGES", "12"))
MAX_HISTORY_TOKENS = int(os.getenv("MAX_HISTORY_TOKENS", "4000"))

_temperature = os.getenv("TEMPERATURE", "").strip()
TEMPERATURE = float(_temperature) if _temperature else 0.2

# Sending remains simulated.
SEND_MODE = os.getenv("SEND_MODE", "simulate")

# Estimated prices in USD per million tokens. Defaults reflect free-tier usage;
# set actual Groq rates if its account is upgraded to a paid plan.
GROQ_PRICE_IN_PER_MTOK = float(os.getenv("GROQ_PRICE_IN_PER_MTOK", "0"))
GROQ_PRICE_OUT_PER_MTOK = float(os.getenv("GROQ_PRICE_OUT_PER_MTOK", "0"))
OPENROUTER_PRICE_IN_PER_MTOK = float(os.getenv("OPENROUTER_PRICE_IN_PER_MTOK", "0"))
OPENROUTER_PRICE_OUT_PER_MTOK = float(os.getenv("OPENROUTER_PRICE_OUT_PER_MTOK", "0"))

# A zero monetary cap disables the global spend check, not the per-user token cap.
# Historical Claude charges should not block new free-tier requests.
# If you enable paid inference, configure prices and a positive spending cap.
BUDGET_HARD_LIMIT_USD = float(os.getenv("BUDGET_HARD_LIMIT_USD", "0"))
USER_DAILY_TOKEN_CAP = int(os.getenv("USER_DAILY_TOKEN_CAP", "200000"))

RATE_LIMIT_USER_PER_MIN = int(os.getenv("RATE_LIMIT_USER_PER_MIN", "30"))
RATE_LIMIT_IP_PER_MIN = int(os.getenv("RATE_LIMIT_IP_PER_MIN", "300"))
MAX_MESSAGE_CHARS = int(os.getenv("MAX_MESSAGE_CHARS", "2000"))
MAX_BODY_BYTES = int(os.getenv("MAX_BODY_BYTES", "16384"))
