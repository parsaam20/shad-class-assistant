"""رابط اتصال به نسخه وب شاد (web.shad.ir) و کلاینت شبیه‌ساز برای آزمایش."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

from config import AppConfig


@dataclass
class ChatMessage:
    message_id: str
    sender_name: str
    text: str
    timestamp: datetime


class BaseShadClient(Protocol):
    def connect(self) -> None: ...
    def fetch_new_messages(self) -> list[ChatMessage]: ...
    def fetch_active_participants(self) -> list[str]: ...
    def send_message(self, text: str) -> bool: ...
    def close(self) -> None: ...


class PlaywrightShadClient:
    """اتصال خودکار به نسخه وب شاد با ذخیره نشست کاربر."""

    def __init__(self, config: AppConfig) -> None:
        self.config = config
        self._playwright = None
        self._context = None
        self._page = None
        self._seen_ids: set[str] = set()

    def connect(self) -> None:
        from playwright.sync_api import sync_playwright

        self._playwright = sync_playwright().start()
        self._context = self._playwright.chromium.launch_persistent_context(
            user_data_dir=self.config.browser_user_data_dir,
            headless=False,
            viewport={"width": 1280, "height": 840},
        )
        self._page = self._context.pages[0] if self._context.pages else self._context.new_page()
        self._page.goto(self.config.shad_web_url, wait_until="domcontentloaded")
        print("\n[شاد] مرورگر باز شد. در صورت نیاز وارد حساب کاربری خود شوید و گروه/کلاس درس را باز کنید.")

    def fetch_new_messages(self) -> list[ChatMessage]:
        if not self._page:
            return []

        results: list[ChatMessage] = []
        items = self._page.query_selector_all(self.config.selectors["chat_message_item"])
        for idx, item in enumerate(items[-30:]):
            try:
                msg_id = item.get_attribute("data-mid") or f"msg_{idx}_{hash(item.inner_text())}"
                if msg_id in self._seen_ids:
                    continue

                sender_el = item.query_selector(self.config.selectors["sender_name"])
                text_el = item.query_selector(self.config.selectors["message_text"])
                sender = sender_el.inner_text().strip() if sender_el else "دانش‌آموز"
                text = text_el.inner_text().strip() if text_el else item.inner_text().strip()

                self._seen_ids.add(msg_id)
                if text:
                    results.append(
                        ChatMessage(
                            message_id=msg_id,
                            sender_name=sender,
                            text=text,
                            timestamp=datetime.now(),
                        )
                    )
            except Exception:
                continue
        return results

    def fetch_active_participants(self) -> list[str]:
        if not self._page:
            return []
        names: list[str] = []
        elements = self._page.query_selector_all(self.config.selectors["participants_list"])
        for el in elements:
            try:
                name = el.inner_text().strip()
                if name:
                    names.append(name)
            except Exception:
                continue
        return names

    def send_message(self, text: str) -> bool:
        if not self._page:
            return False
        if self.config.dry_run:
            print(f"[DRY-RUN] پیام در شاد ارسال نشد: {text}")
            return False

        try:
            input_box = self._page.query_selector(self.config.selectors["chat_input"])
            if not input_box:
                return False
            input_box.click()
            input_box.fill(text)
            send_btn = self._page.query_selector(self.config.selectors["send_button"])
            if send_btn:
                send_btn.click()
            else:
                self._page.keyboard.press("Enter")
            return True
        except Exception as exc:
            print(f"[خطا در ارسال پیام به شاد]: {exc}")
            return False

    def close(self) -> None:
        try:
            if self._context:
                self._context.close()
            if self._playwright:
                self._playwright.stop()
        except Exception:
            pass


class MockShadClient:
    """کلاینت شبیه‌ساز کلاس شاد برای آزمایش و دموی پروژه بدون نیاز به اینترنت."""

    def __init__(self) -> None:
        self._step = 0
        self._batches = [
            [
                ChatMessage("1", "علی محمدی", "سلام استاد حاضر", datetime.now()),
                ChatMessage("2", "سارا احمدی", "سلام خسته نباشید، معادله درجه دوم چطور حل میشه؟", datetime.now()),
                ChatMessage("3", "رضا کریمی", "آقا بازی دیشب استقلال رو دیدی؟", datetime.now()),
            ],
            [
                ChatMessage("4", "فاطمه حسینی", "استاد فرمول دلتا در معادله درجه دوم چیه؟", datetime.now()),
                ChatMessage("5", "علی محمدی", "کلاس کی تموم میشه؟", datetime.now()),
                ChatMessage("6", "امیرحسین رضایی", "حاضرم استاد", datetime.now()),
            ],
        ]

    def connect(self) -> None:
        print("[دمو] اتصال شبیه‌سازی‌شده به کلاس شاد برقرار شد.")

    def fetch_new_messages(self) -> list[ChatMessage]:
        if self._step < len(self._batches):
            batch = self._batches[self._step]
            self._step += 1
            return batch
        return []

    def fetch_active_participants(self) -> list[str]:
        return ["علی محمدی", "سارا احمدی", "فاطمه حسینی", "امیرحسین رضایی", "رضا کریمی"]

    def send_message(self, text: str) -> bool:
        print(f"[پاسخ ارسالی در چت شاد]: {text}")
        return True

    def close(self) -> None:
        print("[دمو] جلسه شبیه‌سازی‌شده بسته شد.")
