import datetime as dt
from decimal import Decimal as D

import pytest

from apps.billing import services as billing
from apps.core.dates import local_today
from apps.inventory import services as inventory
from apps.inventory.models import StockItem, StockKind, StockUnit
from apps.reports.insights import insights

pytestmark = pytest.mark.django_db


def test_insights_reconcile_with_orders_and_payments(make_order, desk, customer):
    order = make_order(confirm=True, items=[(D("10"), D("4"), 2)])
    billing.issue_invoice(order=order, user=desk)
    billing.receive_payment(user=desk, customer=customer, order=order, amount=D("500"), mode="cash")
    today = local_today()

    data = insights(today - dt.timedelta(days=6), today)
    assert data["summary"]["work_done"] == order.total
    assert data["summary"]["invoiced"] == order.total
    assert data["summary"]["collected"] == D("500.00")
    assert data["summary"]["orders"] == 1
    assert data["granularity"] == "day"
    assert len(data["trend"]) == 7
    assert data["trend"][-1]["work_done"] == float(order.total)
    assert data["top_items"][0]["name"] == "Star Flex"
    assert data["top_items"][0]["sqft"] == D("80.00")
    assert data["top_customers"][0]["name"] == customer.name
    assert data["payment_modes"] == [{"mode": "Cash", "amount": D("500.00"), "count": 1}]
    assert data["dues_total"] == order.total - D("500.00")
    assert data["aging"][0] == {"label": "0-30", "amount": order.total - D("500.00")}


def test_long_periods_are_grouped_by_bs_month():
    today = local_today()
    data = insights(today - dt.timedelta(days=120), today)
    assert data["granularity"] == "month"
    assert 4 <= len(data["trend"]) <= 6
    assert data["trend"][0]["date_from"] == (today - dt.timedelta(days=120)).isoformat()


def test_insights_api_is_owner_only(api, owner, desk):
    response = api(owner).get("/api/v1/insights/")
    assert response.status_code == 200
    assert {"summary", "trend", "production"} <= set(response.json())
    assert api(desk).get("/api/v1/insights/").status_code == 403


def test_front_desk_dashboard_lists_dues_to_follow_up(api, make_order, desk, customer):
    order = make_order(confirm=True)
    billing.issue_invoice(order=order, user=desk)
    rows = api(desk).get("/api/v1/dashboard/").json()["dues_follow_up"]
    assert rows[0]["name"] == customer.name
    assert rows[0]["balance"] == f"{order.total:.2f}"


def test_owner_dashboard_has_this_months_mix(api, make_order, desk, owner, customer):
    order = make_order(confirm=True)
    billing.issue_invoice(order=order, user=desk)
    billing.receive_payment(user=desk, customer=customer, order=order, amount=D("300"), mode="cash")
    month = api(owner).get("/api/v1/dashboard/").json()["month"]
    assert month["payment_modes"] == [{"mode": "Cash", "amount": "300.00", "count": 1}]
    confirmed = next(s for s in month["orders_by_status"] if s["status"] == "confirmed")
    assert confirmed["count"] == 1
    assert month["dues_by_age"][0] == {"label": "0-30", "amount": f"{order.total - D('300'):.2f}"}
    assert "month" not in api(desk).get("/api/v1/dashboard/").json()


def test_nav_counts_follow_permissions(api, make_order, owner, operator):
    make_order(confirm=True)
    make_order(confirm=False)  # a quotation is not open work
    low = sum(1 for item in StockItem.objects.all() if item.is_low)
    owner_counts = api(owner).get("/api/v1/nav-counts/").json()
    assert owner_counts["orders_open"] == 1
    assert owner_counts["low_stock"] == low
    assert owner_counts["backup_stale"] in (0, 1)
    # An operator cannot open orders, so is not told how many there are.
    assert api(operator).get("/api/v1/nav-counts/").json() == {"low_stock": low}


def test_dashboard_month_so_far_and_trend(api, make_order, desk, owner, customer):
    order = make_order(confirm=True)
    billing.issue_invoice(order=order, user=desk)
    billing.receive_payment(user=desk, customer=customer, order=order, amount=D("300"), mode="cash")
    month = api(owner).get("/api/v1/dashboard/").json()["month"]
    assert month["sales"] == f"{order.total:.2f}"
    assert month["collected"] == "300.00"
    assert month["daily"][-1]["sales"] == float(order.total)
    assert month["daily"][-1]["collected"] == 300.0
    assert {"total", "items", "by_kind"} <= set(month["stock_value"])

    for period, count in (("weeks", 12), ("months", 6)):
        points = api(owner).get(f"/api/v1/dashboard/trend/?period={period}").json()["points"]
        assert len(points) == count
        assert points[-1]["billed"] == float(order.total)
        assert points[-1]["collected"] == 300.0
    year = api(owner).get("/api/v1/dashboard/trend/?period=year").json()["points"]
    assert 1 <= len(year) <= 12
    assert api(desk).get("/api/v1/dashboard/trend/").status_code == 403


def test_stock_value_uses_latest_purchase_rate(star_flex_rolls):
    from apps.reports.dashboard import stock_value

    value = stock_value()
    assert float(value["total"]) > 0
    assert value["by_kind"][0]["kind"] == "roll_media"
    assert value["by_kind"][0]["label"] == "Roll media (flex, vinyl)"


def test_stock_value_ignores_cancelled_purchase_rate(owner, supplier):
    from apps.reports.dashboard import stock_value

    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    today = local_today()
    inventory.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=today - dt.timedelta(days=1),
        lines=[{"stock_item": ink, "quantity": D("1"), "amount": D("100")}],
    )
    latest = inventory.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=today,
        lines=[{"stock_item": ink, "quantity": D("1"), "amount": D("200")}],
    )

    inventory.cancel_purchase(user=owner, purchase=latest)

    assert stock_value()["total"] == "100.00"
