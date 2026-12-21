"""Figures for the owner's dashboard: this BS month so far, and billed vs collected
over time. Kept apart from the views so they can be tested directly."""

from __future__ import annotations

import datetime as dt
from decimal import Decimal
from typing import Any

from django.db.models import Sum

from apps.billing.models import Invoice, InvoiceStatus, Payment, PaymentStatus
from apps.core.dates import (
    BS_MONTHS,
    bs_month_range,
    bs_string,
    fiscal_year_for,
    fiscal_year_range,
    to_bs,
)
from apps.core.money import ZERO, q2
from apps.inventory.models import PurchaseLine, PurchaseStatus, StockItem

TREND_PERIODS = ("weeks", "months", "year")


def _money(value: Decimal | None) -> str:
    """Money as text with paise, like the rest of the dashboard."""
    return f"{q2(value or ZERO):.2f}"


def _issued(start: dt.date, end: dt.date):
    return Invoice.objects.filter(
        status=InvoiceStatus.ISSUED, invoice_date__gte=start, invoice_date__lte=end
    )


def _paid(start: dt.date, end: dt.date):
    return Payment.objects.filter(
        status=PaymentStatus.VALID, payment_date__gte=start, payment_date__lte=end
    )


def _per_day(qs, field: str, amount: str) -> dict[dt.date, Decimal]:
    return {row[field]: row["t"] for row in qs.values(field).annotate(t=Sum(amount))}


def month_name(value: dt.date) -> str:
    return BS_MONTHS[to_bs(value).month - 1]


def month_so_far(today: dt.date) -> dict[str, Any]:
    """Sales and collections this BS month to date, against the same number of
    days of last month, with a figure per day for the small charts."""
    start, _ = bs_month_range(today)
    prev_start, prev_end = bs_month_range(start - dt.timedelta(days=1))
    days = (today - start).days
    prev_to = min(prev_start + dt.timedelta(days=days), prev_end)

    sales_by_day = _per_day(_issued(start, today), "invoice_date", "total")
    paid_by_day = _per_day(_paid(start, today), "payment_date", "amount")
    sales = sum(sales_by_day.values(), ZERO)
    previous = _issued(prev_start, prev_to).aggregate(s=Sum("total"))["s"] or ZERO
    dates = [start + dt.timedelta(days=i) for i in range(days + 1)]
    return {
        "sales": _money(sales),
        "sales_previous": _money(previous),
        "previous_month": month_name(prev_start),
        "collected": _money(sum(paid_by_day.values(), ZERO)),
        "daily": [
            {
                "date": d.isoformat(),
                "date_bs": bs_string(d),
                "sales": float(sales_by_day.get(d, ZERO)),
                "collected": float(paid_by_day.get(d, ZERO)),
            }
            for d in dates
        ],
    }


def stock_value() -> dict[str, Any]:
    """What the stock on hand cost, at each item's latest buying rate, by kind.
    Items never bought through Purchases have no rate and are counted apart."""
    latest_rate: dict[int, Decimal] = {}
    for item_id, rate in (
        PurchaseLine.objects.filter(purchase__status=PurchaseStatus.ITEMIZED, is_reversed=False)
        .order_by("stock_item_id", "-purchase__purchase_date", "-id")
        .values_list("stock_item_id", "rate")
    ):
        latest_rate.setdefault(item_id, rate)
    by_kind: dict[str, Decimal] = {}
    labels: dict[str, str] = {}
    items = unpriced = 0
    for item in StockItem.objects.filter(is_active=True):
        items += 1
        rate = latest_rate.get(item.pk)
        if rate is None:
            unpriced += 1
            continue
        labels[item.kind] = item.get_kind_display()
        by_kind[item.kind] = by_kind.get(item.kind, ZERO) + item.on_hand * rate
    return {
        "total": _money(sum(by_kind.values(), ZERO)),
        "items": items,
        "unpriced_items": unpriced,
        "by_kind": [
            {"kind": k, "label": labels[k], "value": _money(v)}
            for k, v in sorted(by_kind.items(), key=lambda kv: -kv[1])
            if v > 0
        ],
    }


def _week_buckets(today: dt.date, count: int = 12) -> list[tuple[str, dt.date, dt.date]]:
    """Sunday-to-Saturday weeks (the Nepali working week), this one last."""
    this_sunday = today - dt.timedelta(days=(today.weekday() + 1) % 7)
    out = []
    for i in range(count - 1, -1, -1):
        start = this_sunday - dt.timedelta(weeks=i)
        bs = to_bs(start)
        out.append(
            (f"{BS_MONTHS[bs.month - 1]} {bs.day}", start, min(start + dt.timedelta(days=6), today))
        )
    return out


def _month_buckets(first: dt.date, today: dt.date) -> list[tuple[str, dt.date, dt.date]]:
    out = []
    start = bs_month_range(first)[0]
    while start <= today:
        _, end = bs_month_range(start)
        out.append((month_name(start), start, min(end, today)))
        start = end + dt.timedelta(days=1)
    return out


def billed_and_collected(period: str, today: dt.date) -> dict[str, Any]:
    """Billed (issued invoices) and collected (valid payments) per bucket:
    12 weeks, 6 BS months, or the fiscal year so far by month."""
    if period == "weeks":
        buckets = _week_buckets(today)
    elif period == "months":
        start = today
        for _ in range(5):
            start = bs_month_range(start)[0] - dt.timedelta(days=1)
        buckets = _month_buckets(start, today)
    else:
        buckets = _month_buckets(fiscal_year_range(fiscal_year_for(today))[0], today)
    first, last = buckets[0][1], buckets[-1][2]
    billed = _per_day(_issued(first, last), "invoice_date", "total")
    paid = _per_day(_paid(first, last), "payment_date", "amount")

    def between(by_day: dict, start: dt.date, end: dt.date) -> float:
        return float(sum((v for d, v in by_day.items() if start <= d <= end), ZERO))

    return {
        "period": period,
        "points": [
            {
                "label": label,
                "date_from": start.isoformat(),
                "date_to": end.isoformat(),
                "billed": between(billed, start, end),
                "collected": between(paid, start, end),
            }
            for label, start, end in buckets
        ],
    }
