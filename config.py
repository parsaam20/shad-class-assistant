"""تنظیمات مرکزی دستیار هوشمند کلاس مجازی شاد."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from dotenv import load_dotenv


BASE_DIR = Path(__file__).resolve().parent


def _str_to_bool(value: str | None, default: bool = False) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on", "بله"}


@dataclass
class AppConfig:
    class_name: str = "کلاس ریاضی نهم"
    subject_name: str = "ریاضی"
    grade_level: str = "پایه نهم"
    teacher_name: str = "دبیر محترم"

    late_threshold_minutes: int = 10
    roster_path: str = "data/students_roster.xlsx"
    roster_sheet: str = ""
    output_dir: str = "reports"
    poll_interval_seconds: int = 5

    # کلید کنترل پاسخگویی خودکار هوش مصنوعی به سوالات درسی توسط دبیر
    auto_reply_enabled: bool = True

    llm_provider: str = "gemini"  # gemini | openai | offline
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"

    dry_run: bool = False
    student_cooldown_seconds: int = 30
    max_reply_length: int = 600

    browser_user_data_dir: str = ".shad_session"
    shad_web_url: str = "https://web.shad.ir/"
    dashboard_port: int = 8765

    # انتخابگرهای قابل تنظیم برای نسخه وب شاد
    selectors: dict[str, str] = field(
        default_factory=lambda: {
            "chat_message_item": ".message-item, .bubble-content-wrapper, [data-mid]",
            "sender_name": ".message-sender, .peer-title, .sender-name",
            "message_text": ".message-text, .text-content, .translatable-message",
            "chat_input": "div[contenteditable='true'], textarea.input-message-input",
            "send_button": "button.send, button[aria-label*='ارسال'], .btn-send",
            "participants_list": ".participants-list .participant-name, .chat-info .member-name",
        }
    )

    @classmethod
    def from_env(cls, env_path: Path | None = None) -> "AppConfig":
        target_env = env_path or (BASE_DIR / ".env")
        if target_env.exists():
            load_dotenv(target_env, override=True)

        return cls(
            class_name=os.getenv("CLASS_NAME", "کلاس ریاضی نهم"),
            subject_name=os.getenv("SUBJECT_NAME", "ریاضی"),
            grade_level=os.getenv("GRADE_LEVEL", "پایه نهم"),
            teacher_name=os.getenv("TEACHER_NAME", "دبیر محترم"),
            late_threshold_minutes=int(os.getenv("LATE_THRESHOLD_MINUTES", "10")),
            roster_path=os.getenv("ROSTER_PATH", "data/students_roster.xlsx"),
            roster_sheet=os.getenv("ROSTER_SHEET", "").strip(),
            output_dir=os.getenv("OUTPUT_DIR", "reports"),
            poll_interval_seconds=int(os.getenv("POLL_INTERVAL_SECONDS", "5")),
            auto_reply_enabled=_str_to_bool(os.getenv("AUTO_REPLY_ENABLED"), True),
            llm_provider=os.getenv("LLM_PROVIDER", "gemini").strip().lower(),
            gemini_api_key=os.getenv("GEMINI_API_KEY", "").strip(),
            gemini_model=os.getenv("GEMINI_MODEL", "gemini-2.5-flash").strip(),
            openai_api_key=os.getenv("OPENAI_API_KEY", "").strip(),
            openai_model=os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip(),
            dry_run=_str_to_bool(os.getenv("DRY_RUN"), False),
            student_cooldown_seconds=int(os.getenv("STUDENT_COOLDOWN_SECONDS", "30")),
            max_reply_length=int(os.getenv("MAX_REPLY_LENGTH", "600")),
            browser_user_data_dir=os.getenv("BROWSER_USER_DATA_DIR", ".shad_session"),
            shad_web_url=os.getenv("SHAD_WEB_URL", "https://web.shad.ir/"),
            dashboard_port=int(os.getenv("DASHBOARD_PORT", "8765")),
        )

    def save_to_env(self, env_path: Path | None = None) -> None:
        target_env = env_path or (BASE_DIR / ".env")
        lines = [
            f"CLASS_NAME={self.class_name}",
            f"SUBJECT_NAME={self.subject_name}",
            f"GRADE_LEVEL={self.grade_level}",
            f"TEACHER_NAME={self.teacher_name}",
            f"LATE_THRESHOLD_MINUTES={self.late_threshold_minutes}",
            f"ROSTER_PATH={self.roster_path}",
            f"ROSTER_SHEET={self.roster_sheet}",
            f"OUTPUT_DIR={self.output_dir}",
            f"POLL_INTERVAL_SECONDS={self.poll_interval_seconds}",
            f"AUTO_REPLY_ENABLED={'true' if self.auto_reply_enabled else 'false'}",
            f"LLM_PROVIDER={self.llm_provider}",
            f"GEMINI_API_KEY={self.gemini_api_key}",
            f"GEMINI_MODEL={self.gemini_model}",
            f"OPENAI_API_KEY={self.openai_api_key}",
            f"OPENAI_MODEL={self.openai_model}",
            f"DRY_RUN={'true' if self.dry_run else 'false'}",
            f"STUDENT_COOLDOWN_SECONDS={self.student_cooldown_seconds}",
            f"MAX_REPLY_LENGTH={self.max_reply_length}",
            f"BROWSER_USER_DATA_DIR={self.browser_user_data_dir}",
            f"SHAD_WEB_URL={self.shad_web_url}",
            f"DASHBOARD_PORT={self.dashboard_port}",
        ]
        target_env.write_text("\n".join(lines) + "\n", encoding="utf-8")
