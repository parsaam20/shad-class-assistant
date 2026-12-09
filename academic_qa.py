"""ماژول فیلتر و پاسخگویی هوشمند فقط به سوالات درسی دانش‌آموزان."""

from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass

from config import AppConfig


@dataclass
class QADecision:
    is_academic: bool
    reason: str
    answer: str = ""


# عبارات غیر درسی رایج که بدون نیاز به فراخوانی هوش مصنوعی سریع فیلتر می‌شوند
NON_ACADEMIC_PATTERNS = [
    r"^(سلام|علیک|درود|خسته نباشید|صبح بخیر|عصر بخیر|شب بخیر|ممنون|مرسی|تشکر|باشه|چشم|اوکی|ok|hi|hello)[\s!؟.،]*$",
    r"^(حاضر|حاضرم|من هستم|اومدم|وارد شدم|حضور)[\s!؟.،]*$",
    r"(کی تعطیل|کلاس کی تموم|تموم نمیشه|خسته شدیم|آنتن|صدا قطع|تصویر قطع|لگ داره|کیفیت|لینک کلاس)",
]


class AcademicQAAssistant:
    """تشخیص سوالات درسی از پیام‌های متفرقه و تولید پاسخ دقیق و خلاصه."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._last_reply_by_student: dict[str, float] = {}
        self._answered_questions_cache: dict[str, str] = {}

    def _is_obviously_non_academic(self, text: str) -> tuple[bool, str]:
        cleaned = text.strip()
        if len(cleaned) < 4:
            return True, "پیام کوتاه/احوالپرسی"

        for pattern in NON_ACADEMIC_PATTERNS:
            if re.search(pattern, cleaned, flags=re.IGNORECASE):
                return True, "پیام غیر درسی یا حضور و غیاب"

        return False, ""

    def _check_cooldown(self, student_name: str) -> bool:
        now = time.time()
        last_ts = self._last_reply_by_student.get(student_name, 0.0)
        if now - last_ts < self.config.student_cooldown_seconds:
            return False
        return True

    def _mark_replied(self, student_name: str) -> None:
        self._last_reply_by_student[student_name] = time.time()

    def _build_system_prompt(self) -> str:
        return (
            f"تو دستیار آموزشی هوشمند دبیر در کلاس مجازی شاد برای درس «{self.config.subject_name}» "
            f"({self.config.grade_level}) هستی.\n"
            "وظیفه تو دو مرحله است:\n"
            "1. بررسی کن آیا پیام دانش‌آموز یک سوال علمی/درسی مرتبط با درس یا تکلیف است یا خیر.\n"
            "2. پیام‌های احوالپرسی، شوخی، مسائل فنی (قطع صدا/تصویر)، گلایه، پرسش درباره زمان پایان کلاس، "
            "یا موضوعات غیر درسی (فوتبال، بازی، فیلم و...) را غیر درسی تشخیص بده.\n"
            "3. اگر سوال درسی بود، به زبان فارسی ساده، دقیق، محترمانه و متناسب با سطح دانش‌آموز پاسخ بده "
            f"(حداکثر {self.config.max_reply_length} کاراکتر).\n"
            "خروجی را فقط به صورت JSON معتبر برگردان:\n"
            '{"is_academic": true/false, "reason": "دلیل کوتاه", "answer": "پاسخ درسی یا رشته خالی"}'
        )

    def evaluate_and_answer(self, student_name: str, message_text: str) -> QADecision:
        """بررسی پیام دانش‌آموز و تولید پاسخ در صورت درسی بودن."""
        text = message_text.strip()
        is_non_acad, reason = self._is_obviously_non_academic(text)
        if is_non_acad:
            return QADecision(is_academic=False, reason=reason, answer="")

        if not self._check_cooldown(student_name):
            return QADecision(
                is_academic=False,
                reason="محدودیت زمانی ارسال پاسخ متوالی (ضد اسپم)",
                answer="",
            )

        normalized_q = " ".join(text.lower().split())
        if normalized_q in self._answered_questions_cache:
            cached = self._answered_questions_cache[normalized_q]
            self._mark_replied(student_name)
            return QADecision(
                is_academic=True,
                reason="سوال درسی (پاسخ از حافظه جلسه)",
                answer=cached,
            )

        provider = self.config.llm_provider
        if provider == "gemini" and self.config.gemini_api_key:
            decision = self._call_gemini(text)
        elif provider == "openai" and self.config.openai_api_key:
            decision = self._call_openai(text)
        else:
            decision = self._offline_rule_based(text)

        if decision.is_academic and decision.answer:
            self._mark_replied(student_name)
            self._answered_questions_cache[normalized_q] = decision.answer
        return decision

    def _parse_json_response(self, raw: str) -> QADecision:
        cleaned = raw.strip()
        match = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if match:
            cleaned = match.group(0)
        try:
            data = json.loads(cleaned)
            is_acad = bool(data.get("is_academic", False))
            reason = str(data.get("reason", "تشخیص هوش مصنوعی"))
            answer = str(data.get("answer", "")).strip() if is_acad else ""
            if len(answer) > self.config.max_reply_length:
                answer = answer[: self.config.max_reply_length - 3] + "..."
            return QADecision(is_academic=is_acad, reason=reason, answer=answer)
        except json.JSONDecodeError:
            return QADecision(is_academic=False, reason="خطا در تحلیل خروجی مدل", answer="")

    def _call_gemini(self, question: str) -> QADecision:
        try:
            from google import genai

            client = genai.Client(api_key=self.config.gemini_api_key)
            prompt = f"{self._build_system_prompt()}\n\nپیام دانش‌آموز:\n{question}"
            response = client.models.generate_content(
                model=self.config.gemini_model,
                contents=prompt,
            )
            return self._parse_json_response(response.text or "")
        except Exception as exc:
            return QADecision(is_academic=False, reason=f"خطای Gemini: {exc}", answer="")

    def _call_openai(self, question: str) -> QADecision:
        try:
            from openai import OpenAI

            client = OpenAI(api_key=self.config.openai_api_key)
            resp = client.chat.completions.create(
                model=self.config.openai_model,
                messages=[
                    {"role": "system", "content": self._build_system_prompt()},
                    {"role": "user", "content": question},
                ],
                temperature=0.2,
            )
            content = resp.choices[0].message.content or ""
            return self._parse_json_response(content)
        except Exception as exc:
            return QADecision(is_academic=False, reason=f"خطای OpenAI: {exc}", answer="")

    def _offline_rule_based(self, question: str) -> QADecision:
        """حالت آفلاین/تستی برای زمانی که کلید API تنظیم نشده است."""
        academic_keywords = [
            "معادله", "فرمول", "تست", "تمرین", "صفحه", "فصل", "درس", "تکلیف",
            "مشتق", "انتگرال", "فیثاغورس", "مساحت", "حجم", "کسر", "عدد",
            "فیزیک", "شیمی", "زیست", "ادبیات", "عربی", "انگلیسی", "تاریخ",
            "چرا", "چطور", "چگونه", "توضیح", "مفهوم", "حل", "جواب", "سوال",
        ]
        if any(kw in question for kw in academic_keywords):
            return QADecision(
                is_academic=True,
                reason="تشخیص آفلاین سوال درسی (حالت آزمایشی بدون API)",
                answer=(
                    f"سوال درسی شما درباره «{self.config.subject_name}» ثبت شد. "
                    "برای دریافت پاسخ کامل و تشریحی، کلید API هوش مصنوعی را در تنظیمات وارد کنید."
                ),
            )
        return QADecision(
            is_academic=False,
            reason="موضوع غیر درسی (حالت آفلاین)",
            answer="",
        )
