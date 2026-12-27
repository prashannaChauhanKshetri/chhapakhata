from __future__ import annotations

from decimal import Decimal

import pytest

from apps.billing import services as billing
from apps.billing.models import Invoice, InvoiceStatus, LedgerEntry
from apps.core.exceptions import BusinessError
from apps.customers.models import Customer
from apps.orders import services as orders
from apps.orders.models import OrderStatus
from apps.reports import dashboard

D = Decimal


@pytest.mark.django_db
def test_draft_invoice_does_not_use_sequence_or_ledger_until_issued(
    api, make_order, owner, customer
):
    order = make_order(confirm=True)
    before_ledger = LedgerEntry.objects.filter(customer=customer).count()

    # Save as draft via API
    res = api(owner).post(
        "/api/v1/invoices/",
        {"customer": customer.pk, "orders": [order.pk], "as_draft": True},
        format="json",
    )
    assert res.status_code == 201
    draft_id = res.data["id"]
    draft = Invoice.objects.get(pk=draft_id)
    assert draft.status == InvoiceStatus.DRAFT
    assert draft.sequence is None
    assert draft.invoice_no.startswith("DRAFT-")
    # Ledger unchanged and dashboard sales unchanged
    assert LedgerEntry.objects.filter(customer=customer).count() == before_ledger
    assert D(dashboard.month_so_far(draft.invoice_date)["sales"]) == D("0.00")

    # Printing a draft does not increment print_count
    print_res = api(owner).post(f"/api/v1/invoices/{draft_id}/print/")
    assert print_res.status_code == 200
    draft.refresh_from_db()
    assert draft.print_count == 0

    # Issuing the draft assigns official INV- number and posts to ledger
    issue_res = api(owner).post(f"/api/v1/invoices/{draft_id}/issue/")
    assert issue_res.status_code == 200
    draft.refresh_from_db()
    assert draft.status == InvoiceStatus.ISSUED
    assert draft.sequence == 1
    assert draft.invoice_no.startswith("INV-")
    assert D(dashboard.month_so_far(draft.invoice_date)["sales"]) == draft.total


@pytest.mark.django_db
def test_draft_invoice_can_be_deleted_and_order_reused(make_order, owner, customer):
    order = make_order(confirm=True)
    draft = billing.save_draft_bill(customer=customer, orders=[order], user=owner)
    billing.delete_draft_bill(invoice=draft, user=owner)
    assert not Invoice.objects.filter(pk=draft.pk).exists()
    # Order can still be billed normally
    issued = billing.issue_bill(customer=customer, orders=[order], user=owner)
    assert issued.status == InvoiceStatus.ISSUED


@pytest.mark.django_db
def test_delivered_order_can_be_edited_after_invoice_cancelled_and_duplicated(
    make_order, owner, customer, star_flex
):
    from apps.production.models import Stage
    from apps.production.services import move_job

    order = make_order(confirm=True)
    for job in order.jobs.all():
        move_job(job=job, user=owner, to_stage=Stage.READY, skip_material=True)
    orders.deliver_order(order=order, user=owner, issue_invoice=True)
    order.refresh_from_db()
    assert order.status == OrderStatus.DELIVERED

    inv = order.invoices.get(status=InvoiceStatus.ISSUED)
    with pytest.raises(BusinessError):
        orders.update_order(
            order=order,
            user=owner,
            data=orders.OrderInput(
                items=[
                    orders.ItemInput(
                        media_type=star_flex,
                        width=D("10"),
                        height=D("5"),
                        unit="ft",
                        quantity=2,
                    )
                ]
            ),
        )

    billing.cancel_invoice(invoice=inv, user=owner, reason="Wrong quantity entered")
    item_id = order.items.get().pk
    updated = orders.update_order(
        order=order,
        user=owner,
        data=orders.OrderInput(
            items=[
                orders.ItemInput(
                    id=item_id,
                    media_type=star_flex,
                    width=D("10"),
                    height=D("5"),
                    unit="ft",
                    quantity=2,
                )
            ]
        ),
    )
    assert updated.total > order.total

    other = Customer.objects.create(name="Another Client")
    copied = orders.duplicate_order(order=updated, customer=other, user=owner, confirm=False)
    assert copied.customer == other
    assert copied.status == OrderStatus.QUOTATION
    assert copied.total == updated.total
