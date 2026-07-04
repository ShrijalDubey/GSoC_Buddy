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
        Calls Groq chat completions.
        user_content should already be delimited as DATA (caller's responsibility — 7.3).
        """
        payload = {
            "model": model,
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
            resp.raise_for_status()
            data = resp.json()
            return data["choices"][0]["message"]["content"].strip()
        except requests.exceptions.HTTPError as e:
            logger.error(f"Groq HTTP error: {e.response.status_code} - {e.response.text}")
            raise GroqClientError(f"Groq API error: {e.response.status_code}")
        except requests.exceptions.RequestException as e:
            logger.error(f"Groq request failed: {e}")
            raise GroqClientError(f"Groq connection failed: {e}")
