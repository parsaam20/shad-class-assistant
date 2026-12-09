"""نقطه ورود اصلی دستیار هوشمند کلاس مجازی شاد."""

from __future__ import annotations

import argparse
import time
from pathlib import Path

from academic_qa import AcademicQAAssistant
from attendance import AttendanceTracker, QALogEntry
from config import BASE_DIR, AppConfig
from dashboard import run_dashboard
from shad_client import MockShadClient, PlaywrightShadClient


def run_cli_session(config: AppConfig, demo: bool = False, cycles: int | None = None) -> Path:
    roster = BASE_DIR / config.roster_path
    tracker = AttendanceTracker(
        class_name=config.class_name,
        subject_name=config.subject_name,
        teacher_name=config.teacher_name,
        late_threshold_minutes=config.late_threshold_minutes,
        roster_path=roster if roster.exists() else None,
        roster_sheet=config.roster_sheet or None,
    )
    qa = AcademicQAAssistant(config)
    client = MockShadClient() if demo else PlaywrightShadClient(config)
    client.connect()

    step = 0
    try:
        while True:
            participants = client.fetch_active_participants()
            tracker.mark_participants_batch(participants)

            for msg in client.fetch_new_messages():
                if msg.sender_name.strip() == config.teacher_name.strip():
                    continue
                if msg.text.strip() in {"/پایان", "/توقف", "/end"}:
                    raise KeyboardInterrupt

                sent = False
                reply_text = ""
                if config.auto_reply_enabled:
                    decision = qa.evaluate_and_answer(msg.sender_name, msg.text)
                    is_acad = decision.is_academic
                    reason = decision.reason
                    if decision.is_academic and decision.answer:
                        reply_text = f"پاسخ به {msg.sender_name}:\n{decision.answer}"
                        sent = client.send_message(reply_text)
                    else:
                        print(f"[نادیده گرفته شد - {msg.sender_name}]: {msg.text} ({reason})")
                else:
                    is_acad = False
                    reason = "پاسخگویی خودکار توسط دبیر خاموش است"

                tracker.mark_seen(
                    msg.sender_name,
                    timestamp=msg.timestamp,
                    from_message=True,
                    is_academic_question=is_acad,
                )
                tracker.add_qa_log(
                    QALogEntry(
                        timestamp=msg.timestamp,
                        student_name=msg.sender_name,
                        question=msg.text,
                        is_academic=is_acad,
                        reason=reason,
                        reply=reply_text,
                        sent_to_chat=sent,
                    )
                )

            step += 1
            if cycles is not None and step >= cycles:
                break
            time.sleep(max(1, config.poll_interval_seconds) if not demo else 0.2)
    except KeyboardInterrupt:
        print("\n[پایان کلاس] در حال تولید فایل اکسل حضور و غیاب...")
    finally:
        client.close()

    output_file = tracker.export_excel(BASE_DIR / config.output_dir)
    print(f"[موفق] گزارش اکسل ذخیره شد: {output_file}")
    return output_file


def main() -> None:
    parser = argparse.ArgumentParser(description="دستیار هوشمند حضور و غیاب و پرسش و پاسخ درسی شاد")
    parser.add_argument("--mode", choices=["dashboard", "live", "demo"], default="dashboard")
    parser.add_argument("--no-browser", action="store_true", help="عدم باز کردن خودکار مرورگر در حالت داشبورد")
    args = parser.parse_args()

    config = AppConfig.from_env()
    if args.mode == "dashboard":
        run_dashboard(config, open_browser=not args.no_browser)
    elif args.mode == "demo":
        run_cli_session(config, demo=True, cycles=2)
    else:
        run_cli_session(config, demo=False)


if __name__ == "__main__":
    main()
