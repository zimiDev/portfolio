"""Offline regression coverage for API throttling and snapshot safety."""

import io
import json
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from email.utils import format_datetime
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

from scripts import refresh_leetcode as refresh


VALID = {"solvedProblem": 6, "easySolved": 3, "mediumSolved": 2, "hardSolved": 1}


def response(data):
    return io.BytesIO(json.dumps(data).encode())


def http_error(status, retry_after=None):
    headers = {} if retry_after is None else {"Retry-After": retry_after}
    return HTTPError(refresh.ENDPOINT, status, "test failure", headers, None)


class RefreshTests(unittest.TestCase):
    @patch.object(refresh.time, "sleep")
    @patch.object(refresh, "urlopen")
    def test_rate_limit_retries_and_honors_delay(self, opener, sleep):
        opener.side_effect = [http_error(429, "20"), response(VALID)]
        self.assertEqual(refresh.fetch_stats(), VALID)
        sleep.assert_called_once_with(20)
        self.assertEqual(opener.call_count, 2)

    @patch.object(refresh.time, "sleep")
    @patch.object(refresh, "urlopen")
    def test_persistent_error_stops_and_preserves_snapshot(self, opener, sleep):
        opener.side_effect = http_error(503)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "leetcode.json"
            original = json.dumps({**VALID, "checkedAt": "2026-01-01T00:00:00Z"})
            path.write_text(original)
            with self.assertRaises(HTTPError):
                refresh.refresh(path)
            self.assertEqual(path.read_text(), original)
        self.assertEqual(opener.call_count, 3)
        self.assertEqual([call.args[0] for call in sleep.call_args_list], [5, 10])

    @patch.object(refresh.time, "sleep")
    @patch.object(refresh, "urlopen")
    def test_long_retry_after_does_not_retry_early(self, opener, sleep):
        opener.side_effect = http_error(429, "120")
        with self.assertRaises(HTTPError):
            refresh.fetch_stats()
        opener.assert_called_once()
        sleep.assert_not_called()

    def test_http_date_retry_after(self):
        until = datetime.now(timezone.utc) + timedelta(seconds=30)
        delay = refresh.retry_delay(http_error(429, format_datetime(until)), 0)
        self.assertGreater(delay, 28)
        self.assertLessEqual(delay, 30)

    @patch.object(refresh.time, "sleep")
    @patch.object(refresh, "urlopen")
    def test_nontransient_error_is_not_retried(self, opener, sleep):
        opener.side_effect = http_error(404)
        with self.assertRaises(HTTPError):
            refresh.fetch_stats()
        opener.assert_called_once()
        sleep.assert_not_called()

    @patch.object(refresh, "urlopen")
    def test_invalid_stats_never_replace_snapshot(self, opener):
        opener.return_value = response({**VALID, "solvedProblem": 99})
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "leetcode.json"
            original = json.dumps({**VALID, "checkedAt": "2026-01-01T00:00:00Z"})
            path.write_text(original)
            with self.assertRaises(ValueError):
                refresh.refresh(path)
            self.assertEqual(path.read_text(), original)

    @patch.object(refresh, "urlopen")
    def test_valid_snapshot_is_updated(self, opener):
        opener.return_value = response(VALID)
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "leetcode.json"
            path.write_text(json.dumps({**VALID, "checkedAt": "2026-01-01T00:00:00Z"}))
            refresh.refresh(path)
            saved = json.loads(path.read_text())
            self.assertEqual({key: saved[key] for key in VALID}, VALID)
            self.assertNotEqual(saved["checkedAt"], "2026-01-01T00:00:00Z")
