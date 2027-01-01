"""Editing an expense through the API.

Needs a PostgreSQL database. Point TEST_DATABASE_URL at an empty one, e.g.
  TEST_DATABASE_URL=postgresql+asyncpg://postgres:password@localhost/wealthyfy_test \
    uv run python -m unittest discover -s tests
The tables are created and dropped by the test.
"""

import os
import sys
import unittest
import uuid

TEST_DATABASE_URL = os.getenv("TEST_DATABASE_URL")
if TEST_DATABASE_URL:
    os.environ["DATABASE_URL"] = TEST_DATABASE_URL

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import httpx  # noqa: E402

from auth import User, get_current_user  # noqa: E402
from database import Base, engine  # noqa: E402
from main import app  # noqa: E402
from models.models import LookupValue  # noqa: E402

USER_ID = "test-user"


@unittest.skipUnless(TEST_DATABASE_URL, "set TEST_DATABASE_URL to run database tests")
class ExpenseUpdateTest(unittest.IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        engine.echo = False
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
            await conn.run_sync(Base.metadata.create_all)

        self.category_id = uuid.uuid4()
        self.account_id = uuid.uuid4()
        async with engine.begin() as conn:
            await conn.execute(
                LookupValue.__table__.insert(),
                [
                    {"id": self.category_id, "user_id": USER_ID, "type": "category", "value": "Food"},
                    {"id": self.account_id, "user_id": USER_ID, "type": "account", "value": "Cash"},
                ],
            )

        app.dependency_overrides[get_current_user] = lambda: User(id=USER_ID)
        self.client = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )

    async def asyncTearDown(self):
        await self.client.aclose()
        app.dependency_overrides.clear()
        async with engine.begin() as conn:
            await conn.run_sync(Base.metadata.drop_all)
        await engine.dispose()

    def _payload(self, **changes):
        # Same shape the Expenses page sends for a solo expense.
        payload = {
            "purchase_date": "2027-01-01",
            "item": "Lunch",
            "category_id": str(self.category_id),
            "account_id": str(self.account_id),
            "notes": "",
            "amount": 250,
            "total_amount": 250,
            "who_paid": "me",
            "split_type": "none",
            "friend_id": None,
            "friend_share": 0,
        }
        payload.update(changes)
        return payload

    async def _create(self):
        res = await self.client.post("/expenses/", json=self._payload())
        self.assertEqual(res.status_code, 201, res.text)
        return res.json()["id"]

    async def test_edit_solo_expense(self):
        expense_id = await self._create()

        res = await self.client.put(
            f"/expenses/{expense_id}",
            json=self._payload(item="Dinner", amount=400, total_amount=400, notes="with team"),
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["item"], "Dinner")
        self.assertEqual(float(body["amount"]), 400)
        self.assertEqual(body["notes"], "with team")

        res = await self.client.get(f"/expenses/{expense_id}")
        self.assertEqual(res.json()["item"], "Dinner")

    async def test_edit_with_split_fields(self):
        expense_id = await self._create()

        res = await self.client.put(
            f"/expenses/{expense_id}",
            json=self._payload(
                amount=150,
                total_amount=300,
                split_type="split",
                splits=[{"friend_id": str(uuid.uuid4()), "friend_share": 150}],
            ),
        )
        self.assertEqual(res.status_code, 200, res.text)
        self.assertEqual(float(res.json()["amount"]), 150)


if __name__ == "__main__":
    unittest.main()
