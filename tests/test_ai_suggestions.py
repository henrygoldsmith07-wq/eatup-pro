import os
import time
from pathlib import PureWindowsPath

import ai_suggestions
from ai_suggestions import AIFeature, AISuggestionEngine


def feature(**kwargs):
    defaults = dict(
        file_age_days=400,
        file_size_mb=5,
        ext_entropy=1.0,
        path_depth=3,
        access_frequency=0.0,
        is_temp_like=True,
        category_risk=0.1,
    )
    defaults.update(kwargs)
    return AIFeature(**defaults)


def test_score_is_normalised_and_delete_is_reachable():
    engine = AISuggestionEngine()
    features = feature()
    score = engine._calculate_safety_score(features)
    assert 0.0 <= score <= 1.0
    assert score > 0.8  # the old average-by-count could never exceed ~0.435

    rec = engine._generate_recommendation(score, features)
    assert rec.action == 'delete'
    assert rec.risk_level == 'safe'


def test_high_scoring_user_document_is_only_reviewed():
    engine = AISuggestionEngine()
    features = feature(is_temp_like=False, category_risk=0.6)
    score = engine._calculate_safety_score(features)
    assert score > 0.8

    rec = engine._generate_recommendation(score, features)
    assert rec.action == 'review'
    assert rec.risk_level == 'risky'


def test_protected_file_is_never_a_delete_candidate():
    engine = AISuggestionEngine()
    features = feature(is_temp_like=False, category_risk=0.9, ext_entropy=1.0)
    rec = engine._generate_recommendation(engine._calculate_safety_score(features), features)
    assert rec.action != 'delete'


def test_feedback_threshold_is_used():
    engine = AISuggestionEngine()
    engine.model_weights['review_threshold'] = 0.4
    features = feature(is_temp_like=False, category_risk=0.6, access_frequency=0.9)
    rec = engine._generate_recommendation(0.45, features)
    assert rec.action == 'review'


def test_prediction_without_history_says_unavailable():
    engine = AISuggestionEngine()
    summary = engine.get_prediction_summary({'data_points': 1})
    assert summary['available'] is False
    assert summary['success_rate'] is None
    assert 'average_daily_growth_mb' not in summary  # no invented growth figure


def test_prediction_uses_supplied_trends():
    engine = AISuggestionEngine()
    summary = engine.get_prediction_summary(
        {'data_points': 5, 'daily_growth_mb': 100, 'trend_direction': 'increasing'},
        available_bytes=10 * 1024 ** 3,
    )
    assert summary['available'] is True
    assert summary['average_daily_growth_mb'] == 100
    assert summary['risk_assessment'] == 'moderate'
    assert 'predicted_full_date' in summary


def test_stale_paths_do_not_break_recommendations():
    engine = AISuggestionEngine()
    stale = [{'path': '/no/such/file.tmp', 'name': 'gone.tmp', 'size': 10}]
    assert engine.generate_smart_recommendations({'temp_files': stale}) == []
    assert engine.generate_smart_recommendations({'large_files': stale}) == []
    assert 'error' in engine.analyze_file_for_safety(stale[0]['path'], {'size': 10})


def test_analyze_file_for_safety_uses_real_stats(tmp_path):
    path = tmp_path / 'old.tmp'
    path.write_bytes(b'x' * 1024)
    old = time.time() - 400 * 86400
    os.utime(path, (old, old))

    result = AISuggestionEngine().analyze_file_for_safety(str(path), {'size': path.stat().st_size})
    assert 0.0 <= result['safety_score'] <= 1.0
    assert result['recommendation'].action == 'delete'


def test_system_and_program_paths_are_high_risk_regardless_of_extension():
    engine = AISuggestionEngine()
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Windows\System32\driver.tmp"), ".tmp") == 0.9
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Program Files\App\cache.log"), ".log") == 0.9
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Users\bob\AppData\Roaming\app\data.tmp"), ".tmp") == 0.9
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\$Recycle.Bin\S-1-5\$R123.tmp"), ".tmp") == 0.9


def test_temp_locations_stay_low_risk():
    engine = AISuggestionEngine()
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Users\bob\AppData\Local\Temp\old.tmp"), ".tmp") == 0.1
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Windows\Temp\setup.log"), ".log") == 0.1
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Temp\stuff.bin"), ".bin") == 0.1


def test_path_components_do_not_match_substrings():
    engine = AISuggestionEngine()
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Users\bob\Documents\windows-notes.txt"), ".txt") == 0.6
    assert engine._calculate_category_risk(
        PureWindowsPath(r"C:\Users\Tempest\Music\song.mp3"), ".mp3") == 0.6


def test_temp_like_suffix_does_not_override_high_risk_category():
    engine = AISuggestionEngine()
    features = feature(is_temp_like=True, category_risk=0.9)
    score = engine._calculate_safety_score(features)
    assert score > 0.8
    rec = engine._generate_recommendation(score, features)
    assert rec.action == 'review'
    assert rec.risk_level == 'risky'


def test_system_temp_file_is_not_recommended_for_deletion(tmp_path, monkeypatch):
    monkeypatch.setattr(ai_suggestions, "TEMP_LOCATIONS", ())
    monkeypatch.setattr(ai_suggestions, "ROOT_TEMP_DIRS", set())
    system_file = tmp_path / "Windows" / "System32" / "driver.tmp"
    system_file.parent.mkdir(parents=True)
    system_file.write_bytes(b"x" * 1024)
    old = time.time() - 400 * 86400
    os.utime(system_file, (old, old))

    engine = AISuggestionEngine()
    analysis = engine.analyze_file_for_safety(str(system_file), {"size": 1024})
    assert analysis["recommendation"].action == "review"
    assert analysis["recommendation"].risk_level == "risky"
    assert engine.generate_smart_recommendations({
        "temp_files": [{"path": str(system_file), "name": "driver.tmp", "size": 1024}]
    }) == []


def test_old_temp_file_is_still_recommended_for_deletion(tmp_path):
    temp_file = tmp_path / "work" / "old.tmp"
    temp_file.parent.mkdir(parents=True)
    temp_file.write_bytes(b"x" * 1024)
    old = time.time() - 400 * 86400
    os.utime(temp_file, (old, old))

    engine = AISuggestionEngine()
    recs = engine.generate_smart_recommendations({
        "temp_files": [{"path": str(temp_file), "name": "old.tmp", "size": 1024}]
    })
    assert len(recs) == 1
    assert recs[0].action == "delete" and recs[0].risk_level == "safe"
