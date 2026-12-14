"""Merging duplicate customers and deleting customers added by mistake."""

import datetime as dt
from decimal import Decimal as D

import pytest

from apps.billing import services as billing
from apps.billing.selectors import customer_balance
from apps.core.models import ActivityLog
from apps.customers.models import Customer

pytestmark = pytest.mark.django_db


@pytest.fixture
def duplicate(owner, make_order):
    dup = Customer.objects.create(
        name="hotel kalpana", phone="9800000001", address="Dhangadhi", notes="Old record"
    )
    make_order(customer=dup)
    billing.post_opening_balance(
        customer=dup, amount=D("500"), user=owner, as_of=dt.date(2026, 7, 1)
    )
    billing.receive_payment(
        user=owner, customer=dup, amount=D("200"), mode="cash", payment_date=dt.date(2026, 9, 1)
    )
    return dup


def test_merge_moves_everything_and_removes_the_duplicate(api, owner, customer, duplicate):
    before = customer_balance(customer) + customer_balance(duplicate)
    response = api(owner).post(
        f"/api/v1/customers/{customer.pk}/merge/", {"duplicate": duplicate.pk}, format="json"
    )
    assert response.status_code == 200, response.json()
    body = response.json()
    assert body["moved"] == {"orders": 1, "invoices": 0, "payments": 1, "ledger_entries": 3}
    assert not Customer.objects.filter(pk=duplicate.pk).exists()

    customer.refresh_from_db()
    assert customer_balance(customer) == before
    assert customer.orders.count() == 1
    # Kept details stay; missing ones come from the duplicate.
    assert customer.phone == "9858020005"
    assert customer.alt_phone == "9800000001"
    assert customer.address == "Dhangadhi"
    assert "Old record" in customer.notes
    assert ActivityLog.objects.filter(action="customer.merged").count() == 1


def test_merge_into_itself_is_refused(api, owner, customer):
    response = api(owner).post(
        f"/api/v1/customers/{customer.pk}/merge/", {"duplicate": customer.pk}, format="json"
    )
    assert response.status_code == 400


def test_delete_only_without_records(api, owner, customer, duplicate):
    assert api(owner).get(f"/api/v1/customers/{duplicate.pk}/usage/").json()["can_delete"] is False
    assert api(owner).delete(f"/api/v1/customers/{duplicate.pk}/").status_code == 400
    assert Customer.objects.filter(pk=duplicate.pk).exists()

    stray = Customer.objects.create(name="Typo customer")
    assert api(owner).get(f"/api/v1/customers/{stray.pk}/usage/").json()["can_delete"] is True
    assert api(owner).delete(f"/api/v1/customers/{stray.pk}/").status_code == 204
    assert not Customer.objects.filter(pk=stray.pk).exists()


def test_duplicates_are_grouped_by_name(api, owner, customer, duplicate):
    Customer.objects.create(name="Someone Else")
    groups = api(owner).get("/api/v1/customers/duplicates/").json()
    assert len(groups) == 1
    assert {c["id"] for c in groups[0]["customers"]} == {customer.pk, duplicate.pk}
    # The one with the most records is listed first.
    assert groups[0]["customers"][0]["id"] == duplicate.pk


def test_only_owner_and_finance_can_merge_or_delete(api, desk, finance, customer):
    stray = Customer.objects.create(name="Typo customer")
    assert api(desk).delete(f"/api/v1/customers/{stray.pk}/").status_code == 403
    assert api(desk).get("/api/v1/customers/duplicates/").status_code == 403
    assert (
        api(desk)
        .post(f"/api/v1/customers/{customer.pk}/merge/", {"duplicate": stray.pk}, format="json")
        .status_code
        == 403
    )
    assert api(finance).delete(f"/api/v1/customers/{stray.pk}/").status_code == 204
