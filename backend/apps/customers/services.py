"""Merging duplicate customers and deleting customers added by mistake.

Bills, receipts and ledger entries are never changed or removed here. A merge
only moves them from one customer record to the other, so the amounts, numbers
and dates stay exactly as they were issued. Each bill keeps the buyer details
it was printed with.
"""

from __future__ import annotations

from typing import Any

from django.db import transaction
from django.db.models import Count
from django.db.models.functions import Upper

from apps.billing.models import Invoice, LedgerEntry, Payment
from apps.billing.selectors import balance_subquery
from apps.core.activity import log_activity
from apps.core.exceptions import BusinessError
from apps.orders.models import Order

from .models import Customer

#: Everything that points at a customer, in the order the merge moves it.
LINKED = (
    ("orders", Order),
    ("invoices", Invoice),
    ("payments", Payment),
    ("ledger_entries", LedgerEntry),
)


def usage(customer: Customer) -> dict[str, int]:
    """How many orders, bills, payments and ledger entries belong to the customer."""
    return {key: model.objects.filter(customer=customer).count() for key, model in LINKED}


@transaction.atomic
def merge_customers(
    *, keep: Customer, duplicate: Customer, user: Any, request: Any = None
) -> dict[str, int]:
    """Move everything from ``duplicate`` onto ``keep``, then remove ``duplicate``.

    Details the kept customer is missing (phone, address, PAN, notes) are
    filled in from the duplicate. Returns how many records moved.
    """
    if keep.pk == duplicate.pk:
        raise BusinessError({"duplicate": ["Pick a different customer to merge."]})
    locked = {
        c.pk: c for c in Customer.objects.select_for_update().filter(pk__in=[keep.pk, duplicate.pk])
    }
    if len(locked) != 2:
        raise BusinessError({"duplicate": ["That customer no longer exists."]})
    keep, duplicate = locked[keep.pk], locked[duplicate.pk]

    moved = {
        key: model.objects.filter(customer=duplicate).update(customer=keep) for key, model in LINKED
    }

    changed = _fill_missing_details(keep, duplicate)
    if changed:
        keep.save(update_fields=[*changed, "updated_at"])

    name, pk = duplicate.name, duplicate.pk
    duplicate.delete()
    log_activity(
        user,
        "customer.merged",
        keep,
        message=f"Merged {name} into {keep.name}",
        metadata={"merged_id": pk, "merged_name": name, "moved": moved, "filled": changed},
        request=request,
    )
    return moved


def _fill_missing_details(keep: Customer, duplicate: Customer) -> list[str]:
    changed: list[str] = []
    for field in ("address", "pan_no"):
        if not getattr(keep, field) and getattr(duplicate, field):
            setattr(keep, field, getattr(duplicate, field))
            changed.append(field)

    known = {p for p in (keep.phone, keep.alt_phone) if p}
    for phone in (duplicate.phone, duplicate.alt_phone):
        if not phone or phone in known:
            continue
        for field in ("phone", "alt_phone"):
            if not getattr(keep, field):
                setattr(keep, field, phone)
                changed.append(field)
                known.add(phone)
                break

    if duplicate.notes and duplicate.notes not in keep.notes:
        keep.notes = f"{keep.notes}\n{duplicate.notes}".strip()
        changed.append("notes")
    return changed


@transaction.atomic
def delete_customer(*, customer: Customer, user: Any, request: Any = None) -> None:
    """Delete a customer who has no orders, bills, payments or balance."""
    counts = usage(customer)
    if any(counts.values()):
        raise BusinessError(
            {
                "detail": [
                    f"{customer.name} has orders, bills or payments, so it cannot be deleted. "
                    "Merge it into the right customer, or turn it off instead."
                ]
            }
        )
    name = str(customer)
    log_activity(user, "customer.deleted", customer, message=f"Deleted {name}", request=request)
    customer.delete()


def duplicate_groups() -> list[list[Customer]]:
    """Customers sharing the same name (ignoring case and spaces), most records first."""
    names = (
        Customer.objects.annotate(key=Upper("name"))
        .values("key")
        .annotate(n=Count("id"))
        .filter(n__gt=1)
        .values_list("key", flat=True)
    )
    customers = (
        Customer.objects.annotate(key=Upper("name"))
        .filter(key__in=list(names))
        .annotate(
            orders_count=Count("orders", distinct=True),
            entries_count=Count("ledger_entries", distinct=True),
            ledger_balance=balance_subquery(),
        )
        .order_by("key", "-orders_count", "-entries_count", "id")
    )
    groups: dict[str, list[Customer]] = {}
    for customer in customers:
        groups.setdefault(customer.key, []).append(customer)
    return list(groups.values())
