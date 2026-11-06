"""
Groq API Client (PRD Section 6.1)
===================================
Thin wrapper over Groq's chat completions API.
All untrusted content is delimited as DATA in the prompt (7.3).
"""
import logging
import requests
from typing import Optional
from backend.config import settings

logger = logging.getLogger("gsoc_buddy.groq_client")

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = getattr(settings, "groq_model", "openai/gpt-oss-120b")
FALLBACK_MODEL = getattr(settings, "groq_fallback_model", "openai/gpt-oss-20b")
MAX_TOKENS = 1500
TIMEOUT_SECONDS = 30


class GroqClientError(Exception):
    pass


class GroqClient:

    def __init__(self):
        self.api_key = settings.groq_api_key

    def _get_headers(self):
        if not self.api_key:
            raise GroqClientError("GROQ_API_KEY is not configured in backend/.env")
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    def complete(
        self,
        system_prompt: str,
        user_content: str,
        model: str = None,
        max_tokens: int = MAX_TOKENS,
        response_format: dict = None,
    ) -> str:
        """
        Calls Groq chat completions with automatic retry (exponential backoff)
        and model fallback on 429 Rate Limit error or 404 model not found error.
        user_content should already be delimited as DATA (caller's responsibility — 7.3).
        """
        import time
        import random

        primary_model = model or getattr(settings, "groq_model", DEFAULT_MODEL)
        fallback_model = getattr(settings, "groq_fallback_model", FALLBACK_MODEL)
        current_model = primary_model

        max_retries = 3
        base_delay = 1.0

        for attempt in range(max_retries):
            payload = {
                "model": current_model,
                "messages": [
                    {"role": "system", "content": system_prompt},
                    {"role": "user", "content": user_content},
                ],
                "max_tokens": max_tokens,
                "temperature": 0.3,
            }
            if response_format:
                payload["response_format"] = response_format

            try:
                resp = requests.post(
                    GROQ_API_URL,
                    headers=self._get_headers(),
                    json=payload,
                    timeout=TIMEOUT_SECONDS,
                )

                if resp.status_code == 429:
                    logger.warning(
                        f"Groq 429 Rate Limit on model {current_model} (attempt {attempt + 1}/{max_retries})."
                    )

                    # Immediately try fallback model if on primary model to avoid long rate limit waits
                    if current_model != fallback_model:
                        current_model = fallback_model
                        logger.info(f"Switched immediately to fallback model {current_model}.")
                        time.sleep(0.5)
                        continue

                    retry_after = resp.headers.get("Retry-After")
                    try:
                        delay = min(float(retry_after) if retry_after else base_delay * (2 ** attempt) + random.uniform(0.1, 0.5), 10.0)
                    except ValueError:
                        delay = min(base_delay * (2 ** attempt) + random.uniform(0.1, 0.5), 10.0)

                    time.sleep(delay)
                    continue

                if resp.status_code == 404 and current_model != fallback_model:
                    logger.warning(f"Groq model {current_model} not found (404). Falling back to {fallback_model}.")
                    current_model = fallback_model
                    continue

                resp.raise_for_status()
                data = resp.json()
                return data["choices"][0]["message"]["content"].strip()

            except requests.exceptions.HTTPError as e:
                if e.response is not None and e.response.status_code == 429:
                    continue
                error_detail = ""
                if e.response is not None:
                    try:
                        err_json = e.response.json()
                        error_detail = err_json.get("error", {}).get("message", e.response.text)
                    except Exception:
                        error_detail = e.response.text
                status_code = e.response.status_code if e.response is not None else "unknown"
                logger.error(f"Groq HTTP error: {status_code} - {error_detail}")
                raise GroqClientError(f"Groq API error ({status_code}): {error_detail or str(e)}")

            except requests.exceptions.RequestException as e:
                # Retry on connection timeouts/network errors
                delay = base_delay * (2 ** attempt) + random.uniform(0.1, 0.5)
                logger.warning(f"Groq request failed: {e}. Retrying in {delay:.2f}s...")
                time.sleep(delay)

        raise GroqClientError("Groq call failed: rate limited or network issues persisted after retries.")
