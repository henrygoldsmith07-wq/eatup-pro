#!/usr/bin/env python3
"""Regression tests for IntegrationHub cleanup accounting and achievements."""

import unittest
import tempfile
from datetime import datetime
from pathlib import Path
from unittest.mock import Mock

from integration_hub import UltimateIntegrationHub


def make_bare_hub():
    """Real hub instance without running __init__ (skips module auto-loading)."""
    hub = UltimateIntegrationHub.__new__(UltimateIntegrationHub)
    hub.neural_cleaner = None
    hub.predictive_analytics = None
    hub.cleaner = None
    hub.gamification = None
    return hub


class TestIntegrationHubCleanup(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name)
        self.hub = make_bare_hub()

    def tearDown(self):
        self.tmp.cleanup()

    def test_execute_cleanup_deletes_files_and_counts_bytes(self):
        file1 = self.root / "a.tmp"
        file2 = self.root / "b.tmp"
        file1.write_bytes(b"x" * 100)
        file2.write_bytes(b"y" * 250)

        freed = UltimateIntegrationHub._execute_cleanup(self.hub, [str(file1), str(file2)])

        self.assertEqual(freed, 350)
        self.assertFalse(file1.exists())
        self.assertFalse(file2.exists())

    def test_execute_cleanup_deletes_directory_tree_and_counts_all_bytes(self):
        folder = self.root / "cache"
        sub = folder / "nested"
        sub.mkdir(parents=True)
        (folder / "one.log").write_bytes(b"a" * 64)
        (sub / "two.log").write_bytes(b"b" * 128)

        freed = UltimateIntegrationHub._execute_cleanup(self.hub, [str(folder)])

        self.assertEqual(freed, 192)
        self.assertFalse(folder.exists())

    def test_execute_cleanup_skips_missing_paths(self):
        missing = self.root / "gone.tmp"
        freed = UltimateIntegrationHub._execute_cleanup(self.hub, [str(missing)])
        self.assertEqual(freed, 0)

    def test_update_models_passes_unlock_time_to_achievement(self):
        hub = make_bare_hub()
        hub.gamification = Mock()
        hub.gamification.unlock_achievement = Mock()

        UltimateIntegrationHub._update_models(hub, 2 * 1024**3)

        hub.gamification.unlock_achievement.assert_called_once()
        args = hub.gamification.unlock_achievement.call_args[0]
        self.assertEqual(args[0], "gigabyte_hero")
        self.assertIsInstance(args[1], datetime)

    def test_update_models_no_award_below_threshold(self):
        hub = make_bare_hub()
        hub.gamification = Mock()
        UltimateIntegrationHub._update_models(hub, 1024**3)
        hub.gamification.unlock_achievement.assert_not_called()


if __name__ == "__main__":
    unittest.main()
