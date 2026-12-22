import pytest

from app import config, usage


@pytest.fixture
def paid_prices(monkeypatch):
    monkeypatch.setattr(config, "GROQ_PRICE_IN_PER_MTOK", 1.0)
    monkeypatch.setattr(config, "GROQ_PRICE_OUT_PER_MTOK", 2.0)
    monkeypatch.setattr(config, "OPENROUTER_PRICE_IN_PER_MTOK", 0.5)
    monkeypatch.setattr(config, "OPENROUTER_PRICE_OUT_PER_MTOK", 0.75)


def test_estimate_cost_uses_provider_prices(paid_prices):
    assert usage.estimate_cost(100_000, 0, "groq") == pytest.approx(0.1)
    assert usage.estimate_cost(0, 1_000_000, "groq") == pytest.approx(2.0)
    assert usage.estimate_cost(100_000, 100_000, "openrouter") == pytest.approx(0.125)


def test_free_tier_cost_is_zero(monkeypatch):
    for key in ("GROQ_PRICE_IN_PER_MTOK", "GROQ_PRICE_OUT_PER_MTOK",
                "OPENROUTER_PRICE_IN_PER_MTOK", "OPENROUTER_PRICE_OUT_PER_MTOK"):
        monkeypatch.setattr(config, key, 0)
    assert usage.estimate_cost(100_001, 1000, "groq") == 0
    assert usage.estimate_cost(100_001, 1000, "openrouter") == 0


@pytest.mark.usefixtures("clean_db")
class TestWithDatabase:
    def test_record_and_summarise(self, paid_prices):
        cost = usage.record_usage("alice", "t1", 1000, 200)
        assert cost == pytest.approx(usage.estimate_cost(1000, 200, config.PRIMARY_PROVIDER))
        usage.record_usage("bob", "t1", 500, 100)
        s = usage.spend_summary()
        assert (s["tokens_in"], s["tokens_out"], s["chats"]) == (1500, 300, 2)
        assert s["spent_usd"] > 0

    def test_per_model_breakdown(self, paid_prices):
        from app.db import get_pool
        calls = [
            {"provider": "groq", "model": "qwen", "tokens_in": 100, "tokens_out": 20, "status": "returned"},
            {"provider": "openrouter", "model": "gpt-oss", "tokens_in": 200, "tokens_out": 40, "status": "returned"},
        ]
        cost = usage.record_usage("alice", "t1", 300, 60, calls)
        assert cost == pytest.approx(0.00027)
        with get_pool().connection() as conn:
            row = conn.execute("SELECT model_usage FROM usage_log WHERE user_id = %s", ("alice",)).fetchone()
        assert row["model_usage"] == calls

    def test_budget_ok_when_nothing_spent(self):
        assert usage.check_budget("alice") is None

    def test_user_daily_cap_is_per_user(self, monkeypatch):
        usage.record_usage("alice", "t1", 900, 200)
        monkeypatch.setattr(usage, "USER_DAILY_TOKEN_CAP", 1000)
        assert usage.check_budget("alice") == "user_daily_cap"
        assert usage.check_budget("bob") is None

    def test_global_budget_stops_everyone(self, monkeypatch, paid_prices):
        usage.record_usage("alice", "t1", 1_000_000, 0)
        monkeypatch.setattr(usage, "BUDGET_HARD_LIMIT_USD", 0.05)
        assert usage.check_budget("alice") == "global_budget"

    def test_disabled_global_cap_ignores_historical_paid_spend(self, monkeypatch, paid_prices):
        usage.record_usage("alice", "t1", 1_000_000, 0)
        monkeypatch.setattr(usage, "BUDGET_HARD_LIMIT_USD", 0)
        assert usage.check_budget("bob") is None
