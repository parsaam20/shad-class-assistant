"""ماژول مدیریت حضور و غیاب و تولید گزارش اکسل حرفه‌ای (RTL) در پایان کلاس."""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime
from pathlib import Path
from typing import Iterable

import openpyxl
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

try:
    import jdatetime
except ImportError:
    jdatetime = None


def format_jalali_date(dt: datetime) -> str:
    if jdatetime is not None:
        jdt = jdatetime.datetime.fromgregorian(datetime=dt)
        return jdt.strftime("%Y/%m/%d")
    return dt.strftime("%Y-%m-%d")


def format_time(dt: datetime | None) -> str:
    if dt is None:
        return "-"
    return dt.strftime("%H:%M:%S")


def normalize_persian_name(name: str) -> str:
    """یکسان‌سازی حروف عربی/فارسی و فاصله‌های اضافی برای تطبیق دقیق نام دانش‌آموز."""
    cleaned = " ".join(name.strip().split())
    replacements = {
        "ي": "ی",
        "ك": "ک",
        "ة": "ه",
        "ؤ": "و",
        "إ": "ا",
        "أ": "ا",
        "\u200c": " ",
    }
    for src, dst in replacements.items():
        cleaned = cleaned.replace(src, dst)
    return " ".join(cleaned.split())


@dataclass
class StudentRecord:
    full_name: str
    student_id: str = "-"
    first_seen: datetime | None = None
    last_seen: datetime | None = None
    message_count: int = 0
    academic_questions: int = 0
    status: str = "غایب"  # حاضر | تاخیر | غایب
    note: str = ""


@dataclass
class QALogEntry:
    timestamp: datetime
    student_name: str
    question: str
    is_academic: bool
    reason: str
    reply: str = ""
    sent_to_chat: bool = False


class AttendanceTracker:
    """ردیابی لحظه‌ای حضور و غیاب دانش‌آموزان و خروجی اکسل چندبرگی."""

    def __init__(
        self,
        class_name: str,
        subject_name: str,
        teacher_name: str,
        late_threshold_minutes: int = 10,
        roster_path: str | Path | None = None,
        roster_sheet: str | None = None,
    ) -> None:
        self.class_name = class_name
        self.subject_name = subject_name
        self.teacher_name = teacher_name
        self.late_threshold_minutes = late_threshold_minutes
        self.class_start_time: datetime = datetime.now()
        self.class_end_time: datetime | None = None

        self.students: dict[str, StudentRecord] = {}
        self.qa_logs: list[QALogEntry] = []

        if roster_path:
            self.load_roster(Path(roster_path), sheet_name=roster_sheet)

    def load_roster(self, path: Path, sheet_name: str | None = None) -> int:
        """بارگذاری لیست رسمی دانش‌آموزان از فایل و برگه انتخاب‌شده اکسل."""
        if not path.exists():
            return 0

        wb = openpyxl.load_workbook(path, data_only=True)
        ws = wb.active
        if sheet_name:
            if sheet_name in wb.sheetnames:
                ws = wb[sheet_name]
            else:
                norm_digits = str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789")
                target = normalize_persian_name(sheet_name).translate(norm_digits)
                for sname in wb.sheetnames:
                    if normalize_persian_name(sname).translate(norm_digits) == target:
                        ws = wb[sname]
                        break
        loaded = 0
        for row_idx, row in enumerate(ws.iter_rows(values_only=True), start=1):
            if row_idx == 1:
                continue  # ردیف سرستون
            if not row or not any(row):
                continue
            # پشتیبانی از فرمت (کد دانش‌آموزی، نام و نام خانوادگی) یا تک‌ستونه
            if len(row) >= 2 and row[1]:
                student_id = str(row[0] or "-").strip()
                full_name = str(row[1]).strip()
            else:
                student_id = str(loaded + 1)
                full_name = str(row[0]).strip()

            key = normalize_persian_name(full_name)
            if key and key not in self.students:
                self.students[key] = StudentRecord(
                    full_name=full_name,
                    student_id=student_id,
                    status="غایب",
                )
                loaded += 1
        return loaded

    def mark_seen(
        self,
        student_name: str,
        timestamp: datetime | None = None,
        from_message: bool = False,
        is_academic_question: bool = False,
    ) -> StudentRecord:
        """ثبت یا به‌روزرسانی حضور دانش‌آموز."""
        now = timestamp or datetime.now()
        key = normalize_persian_name(student_name)

        if key not in self.students:
            self.students[key] = StudentRecord(
                full_name=student_name.strip(),
                student_id="مهمان/خارج از لیست",
            )

        record = self.students[key]
        if record.first_seen is None:
            record.first_seen = now
            delay_minutes = (now - self.class_start_time).total_seconds() / 60.0
            if delay_minutes > self.late_threshold_minutes:
                record.status = "تاخیر"
                record.note = f"ورود با {int(delay_minutes)} دقیقه تاخیر"
            else:
                record.status = "حاضر"

        record.last_seen = now
        if from_message:
            record.message_count += 1
        if is_academic_question:
            record.academic_questions += 1

        return record

    def mark_participants_batch(
        self, names: Iterable[str], timestamp: datetime | None = None
    ) -> None:
        for name in names:
            if name and name.strip():
                self.mark_seen(name, timestamp=timestamp, from_message=False)

    def add_qa_log(self, entry: QALogEntry) -> None:
        self.qa_logs.append(entry)

    def get_summary(self) -> dict[str, int | float | str]:
        total = len(self.students)
        present = sum(1 for s in self.students.values() if s.status == "حاضر")
        late = sum(1 for s in self.students.values() if s.status == "تاخیر")
        absent = sum(1 for s in self.students.values() if s.status == "غایب")
        attended = present + late
        rate = round((attended / total) * 100, 1) if total > 0 else 0.0
        academic_q = sum(1 for q in self.qa_logs if q.is_academic)
        ignored_q = sum(1 for q in self.qa_logs if not q.is_academic)
        return {
            "total": total,
            "present": present,
            "late": late,
            "absent": absent,
            "attendance_rate": rate,
            "academic_questions": academic_q,
            "ignored_messages": ignored_q,
        }

    def export_excel(self, output_dir: str | Path = "reports") -> Path:
        """تولید فایل اکسل ۳ برگی، راست‌به‌چپ و فرمت‌بندی‌شده برای دبیر."""
        self.class_end_time = self.class_end_time or datetime.now()
        out_path = Path(output_dir)
        out_path.mkdir(parents=True, exist_ok=True)

        safe_class = "".join(
            ch if ch.isalnum() or ch in (" ", "_", "-") else "_"
            for ch in self.class_name
        ).strip()
        filename = f"attendance_{safe_class}_{self.class_start_time.strftime('%Y%m%d_%H%M')}.xlsx"
        file_path = out_path / filename

        wb = openpyxl.Workbook()

        # استایل‌های مشترک
        font_header = Font(name="Tahoma", size=11, bold=True, color="FFFFFF")
        font_title = Font(name="Tahoma", size=14, bold=True, color="1E3A5F")
        font_body = Font(name="Tahoma", size=10, color="1F2937")
        font_bold = Font(name="Tahoma", size=10, bold=True, color="111827")

        fill_header = PatternFill("solid", fgColor="1E3A5F")
        fill_zebra = PatternFill("solid", fgColor="F8FAFC")
        fill_present = PatternFill("solid", fgColor="DCFCE7")
        fill_late = PatternFill("solid", fgColor="FEF3C7")
        fill_absent = PatternFill("solid", fgColor="FEE2E2")
        fill_summary = PatternFill("solid", fgColor="EFF6FF")

        thin_side = Side(style="thin", color="CBD5E1")
        border_cell = Border(left=thin_side, right=thin_side, top=thin_side, bottom=thin_side)

        align_center = Alignment(horizontal="center", vertical="center", wrap_text=True)
        align_right = Alignment(horizontal="right", vertical="center", wrap_text=True)

        # =========================================================
        # برگه ۱: لیست حضور و غیاب
        # =========================================================
        ws1 = wb.active
        ws1.title = "حضور و غیاب"
        ws1.sheet_view.rightToLeft = True

        ws1.merge_cells("A1:I1")
        ws1["A1"] = f"گزارش حضور و غیاب {self.class_name} ({self.subject_name}) - تاریخ {format_jalali_date(self.class_start_time)}"
        ws1["A1"].font = font_title
        ws1["A1"].alignment = align_center
        ws1.row_dimensions[1].height = 30

        headers = [
            "ردیف",
            "کد دانش‌آموزی",
            "نام و نام خانوادگی",
            "وضعیت حضور",
            "ساعت ورود",
            "آخرین فعالیت",
            "مدت حضور (دقیقه)",
            "تعداد پیام",
            "توضیحات",
        ]
        ws1.row_dimensions[3].height = 26
        for col_idx, text in enumerate(headers, start=1):
            cell = ws1.cell(row=3, column=col_idx, value=text)
            cell.font = font_header
            cell.fill = fill_header
            cell.alignment = align_center
            cell.border = border_cell

        sorted_students = sorted(
            self.students.values(),
            key=lambda s: ({"حاضر": 0, "تاخیر": 1, "غایب": 2}.get(s.status, 3), s.full_name),
        )

        start_row = 4
        for idx, student in enumerate(sorted_students, start=1):
            row_num = start_row + idx - 1
            ws1.row_dimensions[row_num].height = 22

            if student.first_seen and student.last_seen:
                duration_min = max(
                    1, int((student.last_seen - student.first_seen).total_seconds() // 60)
                )
            else:
                duration_min = 0

            row_values = [
                idx,
                student.student_id,
                student.full_name,
                student.status,
                format_time(student.first_seen),
                format_time(student.last_seen),
                duration_min,
                student.message_count,
                student.note or "-",
            ]
            for col_idx, val in enumerate(row_values, start=1):
                cell = ws1.cell(row=row_num, column=col_idx, value=val)
                cell.font = font_body
                cell.border = border_cell
                cell.alignment = align_right if col_idx in (3, 9) else align_center
                if idx % 2 == 0:
                    cell.fill = fill_zebra

            status_cell = ws1.cell(row=row_num, column=4)
            status_cell.font = font_bold
            if student.status == "حاضر":
                status_cell.fill = fill_present
            elif student.status == "تاخیر":
                status_cell.fill = fill_late
            else:
                status_cell.fill = fill_absent

        end_row = max(start_row, start_row + len(sorted_students) - 1)
        summary_row = end_row + 2
        ws1.cell(row=summary_row, column=2, value="تعداد حاضرین:").font = font_bold
        ws1.cell(row=summary_row, column=3, value=f'=COUNTIF(D{start_row}:D{end_row},"حاضر")').fill = fill_present
        ws1.cell(row=summary_row, column=4, value="تعداد تاخیر:").font = font_bold
        ws1.cell(row=summary_row, column=5, value=f'=COUNTIF(D{start_row}:D{end_row},"تاخیر")').fill = fill_late
        ws1.cell(row=summary_row, column=6, value="تعداد غایبین:").font = font_bold
        ws1.cell(row=summary_row, column=7, value=f'=COUNTIF(D{start_row}:D{end_row},"غایب")').fill = fill_absent

        col_widths_1 = [8, 18, 28, 15, 14, 14, 18, 12, 28]
        for idx, width in enumerate(col_widths_1, start=1):
            ws1.column_dimensions[get_column_letter(idx)].width = width
        ws1.freeze_panes = "A4"

        # =========================================================
        # برگه ۲: گزارش پرسش و پاسخ درسی
        # =========================================================
        ws2 = wb.create_sheet(title="پرسش و پاسخ درسی")
        ws2.sheet_view.rightToLeft = True

        qa_headers = [
            "ردیف",
            "ساعت",
            "نام دانش‌آموز",
            "متن پیام / سوال",
            "نوع پیام",
            "پاسخ هوشمند دبیر",
            "وضعیت ارسال",
        ]
        ws2.row_dimensions[1].height = 26
        for col_idx, text in enumerate(qa_headers, start=1):
            cell = ws2.cell(row=1, column=col_idx, value=text)
            cell.font = font_header
            cell.fill = fill_header
            cell.alignment = align_center
            cell.border = border_cell

        for idx, log in enumerate(self.qa_logs, start=1):
            row_num = idx + 1
            ws2.row_dimensions[row_num].height = 36
            vals = [
                idx,
                format_time(log.timestamp),
                log.student_name,
                log.question,
                "سوال درسی" if log.is_academic else f"غیر درسی ({log.reason})",
                log.reply or "-",
                "ارسال شد" if log.sent_to_chat else "نادیده گرفته شد / پیش‌نویس",
            ]
            for col_idx, val in enumerate(vals, start=1):
                cell = ws2.cell(row=row_num, column=col_idx, value=val)
                cell.font = font_body
                cell.border = border_cell
                cell.alignment = align_right if col_idx in (3, 4, 6) else align_center
                if log.is_academic and col_idx == 5:
                    cell.fill = fill_present
                elif not log.is_academic and col_idx == 5:
                    cell.fill = fill_late

        col_widths_2 = [8, 12, 22, 38, 22, 48, 20]
        for idx, width in enumerate(col_widths_2, start=1):
            ws2.column_dimensions[get_column_letter(idx)].width = width
        ws2.freeze_panes = "A2"

        # =========================================================
        # برگه ۳: خلاصه جلسه
        # =========================================================
        ws3 = wb.create_sheet(title="خلاصه جلسه")
        ws3.sheet_view.rightToLeft = True
        summary = self.get_summary()
        meta_rows = [
            ("نام کلاس", self.class_name),
            ("نام درس", self.subject_name),
            ("نام دبیر", self.teacher_name),
            ("تاریخ شمسی", format_jalali_date(self.class_start_time)),
            ("ساعت شروع کلاس", format_time(self.class_start_time)),
            ("ساعت پایان کلاس", format_time(self.class_end_time)),
            ("کل دانش‌آموزان", summary["total"]),
            ("حاضر", summary["present"]),
            ("با تاخیر", summary["late"]),
            ("غایب", summary["absent"]),
            ("درصد حضور (%)", summary["attendance_rate"]),
            ("سوالات درسی پاسخ‌داده‌شده", summary["academic_questions"]),
            ("پیام‌های غیردرسی نادیده‌گرفته‌شده", summary["ignored_messages"]),
        ]
        for idx, (label, val) in enumerate(meta_rows, start=1):
            c1 = ws3.cell(row=idx, column=1, value=label)
            c2 = ws3.cell(row=idx, column=2, value=val)
            c1.font = font_bold
            c2.font = font_body
            c1.fill = fill_summary
            c1.alignment = align_right
            c2.alignment = align_center
            c1.border = border_cell
            c2.border = border_cell
            ws3.row_dimensions[idx].height = 22

        ws3.column_dimensions["A"].width = 32
        ws3.column_dimensions["B"].width = 28

        wb.save(file_path)
        return file_path


def list_available_rosters(data_dir: Path) -> list[dict[str, str]]:
    """شناسایی تمام فایل‌های اکسل و برگه‌های کلاس در پوشه data."""
    rosters: list[dict[str, str]] = []
    if not data_dir.exists():
        return rosters
    for xlsx_path in sorted(data_dir.glob("*.xlsx")):
        try:
            wb = openpyxl.load_workbook(xlsx_path, read_only=True)
            for sheet in wb.sheetnames:
                rosters.append(
                    {
                        "id": f"data/{xlsx_path.name}::{sheet}",
                        "path": f"data/{xlsx_path.name}",
                        "sheet": sheet,
                        "label": f"{xlsx_path.name}  ←  {sheet}",
                    }
                )
            wb.close()
        except Exception:
            continue
    return rosters
