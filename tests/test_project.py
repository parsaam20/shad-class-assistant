"""تست‌های خودکار پروژه برای اطمینان از صحت حضور و غیاب، خروجی اکسل و فیلتر سوالات درسی."""

from __future__ import annotations

import tempfile
import unittest
from datetime import timedelta
from pathlib import Path

import openpyxl

from academic_qa import AcademicQAAssistant
from attendance import AttendanceTracker, QALogEntry
from config import AppConfig


class TestShadAssistant(unittest.TestCase):
    def test_attendance_and_excel_export(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            roster_file = tmp_path / "roster.xlsx"
            wb_r = openpyxl.Workbook()
            ws_r = wb_r.active
            ws_r.append(["کد", "نام"])
            ws_r.append(["101", "علی محمدی"])
            ws_r.append(["102", "سارا احمدی"])
            ws_r.append(["103", "رضا کریمی"])
            wb_r.save(roster_file)

            tracker = AttendanceTracker(
                class_name="ریاضی نهم",
                subject_name="ریاضی",
                teacher_name="استاد رضایی",
                late_threshold_minutes=10,
                roster_path=roster_file,
            )
            start = tracker.class_start_time
            tracker.mark_seen("علی محمدی", timestamp=start + timedelta(minutes=2), from_message=True)
            tracker.mark_seen("سارا احمدی", timestamp=start + timedelta(minutes=15), from_message=True, is_academic_question=True)
            tracker.add_qa_log(
                QALogEntry(
                    timestamp=start + timedelta(minutes=15),
                    student_name="سارا احمدی",
                    question="فرمول دلتا چیست؟",
                    is_academic=True,
                    reason="سوال درسی",
                    reply="دلتا برابر b^2 - 4ac است.",
                    sent_to_chat=True,
                )
            )

            summary = tracker.get_summary()
            self.assertEqual(summary["present"], 1)
            self.assertEqual(summary["late"], 1)
            self.assertEqual(summary["absent"], 1)

            out_xlsx = tracker.export_excel(tmp_path / "reports")
            self.assertTrue(out_xlsx.exists())
            wb = openpyxl.load_workbook(out_xlsx)
            self.assertEqual(wb.sheetnames, ["حضور و غیاب", "پرسش و پاسخ درسی", "خلاصه جلسه"])
            self.assertTrue(wb["حضور و غیاب"].sheet_view.rightToLeft)

    def test_academic_only_filter_offline(self) -> None:
        cfg = AppConfig(llm_provider="offline", subject_name="ریاضی", auto_reply_enabled=True)
        self.assertTrue(cfg.auto_reply_enabled)
        qa = AcademicQAAssistant(cfg)

        non_acad = qa.evaluate_and_answer("علی", "سلام استاد حاضرم")
        self.assertFalse(non_acad.is_academic)

        off_topic = qa.evaluate_and_answer("رضا", "آقا بازی دیشب رو دیدی؟")
        self.assertFalse(off_topic.is_academic)

        acad = qa.evaluate_and_answer("سارا", "معادله درجه دوم چطور حل میشه؟")
        self.assertTrue(acad.is_academic)
        self.assertTrue(len(acad.answer) > 0)



    def test_ten_class_sheets_selection(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            roster_file = tmp_path / "students_roster.xlsx"
            wb = openpyxl.Workbook()
            for i in range(1, 11):
                ws = wb.active if i == 1 else wb.create_sheet()
                ws.title = f"کلاس {i}"
                ws.append(["کد", "نام"])
                ws.append([f"{i}01", f"دانش‌آموز کلاس {i}"])
            wb.save(roster_file)

            tracker = AttendanceTracker(
                class_name="کلاس ۷",
                subject_name="ریاضی",
                teacher_name="استاد رضایی",
                roster_path=roster_file,
                roster_sheet="کلاس ۷",
            )
            self.assertEqual(len(tracker.students), 1)
            self.assertIn("دانش‌آموز کلاس 7", [s.full_name for s in tracker.students.values()])


if __name__ == "__main__":
    unittest.main()
