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

logger = logging.getLogger("meridian.groq_client")

GROQ_API_URL = "https://api.groq.com/openai/v1/chat/completions"
DEFAULT_MODEL = "llama-3.3-70b-versatile"
MAX_TOKENS = 512
TIMEOUT_SECONDS = 20


class GroqClientError(Exception):
    pass


class GroqClient:

    def __init__(self):
        self.api_key = settings.groq_api_key

    def _get_headers(self):
        if not self.api_key:
            raise GroqClientError("GROQ_API_KEY is not configured.")
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    def complete(self, system_prompt: str, user_content: str, model: str = DEFAULT_MODEL, max_tokens: int = MAX_TOKENS, response_format: dict = None) -> str:
        """
        Calls Groq chat completions with automatic retry (exponential backoff)
        and model fallback on 429 Rate Limit error.
        user_content should already be delimited as DATA (caller's responsibility — 7.3).
        """
        import time
        import random

        max_retries = 5
        base_delay = 2.0
        current_model = model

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
                    retry_after = resp.headers.get("Retry-After")
                    try:
                        delay = float(retry_after) if retry_after else base_delay * (2 ** attempt) + random.uniform(0.1, 1.0)
                    except ValueError:
                        delay = base_delay * (2 ** attempt) + random.uniform(0.1, 1.0)

                    logger.warning(
                        f"Groq 429 Rate Limit on model {current_model}. "
                        f"Retrying in {delay:.2f}s (attempt {attempt + 1}/{max_retries})..."
                    )

                    # If we keep getting rate limited, fall back to a smaller, faster model
                    if attempt >= 1 and current_model == DEFAULT_MODEL:
                        current_model = "llama-3.1-8b-instant"
                        logger.info(f"Fallback to model {current_model} to avoid rate limits.")

                    time.sleep(delay)
                    continue

                resp.raise_for_status()
                data = resp.json()
                return data["choices"][0]["message"]["content"].strip()

            except requests.exceptions.HTTPError as e:
                if e.response is not None and e.response.status_code == 429:
                    continue
                logger.error(f"Groq HTTP error: {e.response.status_code if e.response is not None else 'unknown'} - {e.response.text if e.response is not None else str(e)}")
                raise GroqClientError(f"Groq API error: {e.response.status_code if e.response is not None else 'unknown'}")
            except requests.exceptions.RequestException as e:
                # Retry on connection timeouts/network errors
                delay = base_delay * (2 ** attempt) + random.uniform(0.1, 1.0)
                logger.warning(f"Groq request failed: {e}. Retrying in {delay:.2f}s...")
                time.sleep(delay)

        raise GroqClientError("Groq call failed: rate limited or connection issues persisted after retries.")
