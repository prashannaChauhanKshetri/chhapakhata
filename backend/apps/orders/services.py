"""Order lifecycle: quotation → confirmed → in production → ready → delivered.

Prices always come from :mod:`apps.catalog.pricing`. Rates are snapshotted on
each item. When an order is edited, unchanged lines keep the rate they were
quoted at; new lines and lines whose media changed use today's rate card.

Staff may also charge a line at the customer's last rate for that item, or at
a custom rate. A custom rate below the rate card counts against the user's
discount limit; the customer's last rate does not, because it was already
agreed once.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.billing.models import InvoiceStatus
from apps.catalog.models import AddOn, MediaType
from apps.catalog.pricing import (
    AddOnLine,
    ItemLine,
    OrderPricing,
    PricingError,
    discount_percent,
    price_order,
)
from apps.core.activity import log_activity
from apps.core.dates import local_today
from apps.core.exceptions import BusinessError
from apps.core.models import ShopSettings
from apps.core.money import ZERO, fmt_qty, q2
from apps.core.sequences import DocType, next_number

from .models import (
    DiscountType,
    Order,
    OrderItem,
    OrderItemAddOn,
    OrderMaterialRequirement,
    OrderStatus,
    RateSource,
)
from .selectors import LastRate, last_rates_for

EDITABLE_STATUSES = {
    OrderStatus.QUOTATION,
    OrderStatus.CONFIRMED,
    OrderStatus.IN_PRODUCTION,
    OrderStatus.READY,
    OrderStatus.DELIVERED,
}


@dataclass
class AddOnInput:
    addon: AddOn
    quantity: Decimal = Decimal("1")


@dataclass
class ItemInput:
    # None with ``media_name``: a name typed on the order, added to the list on save.
    media_type: MediaType | None
    width: Decimal
    height: Decimal
    unit: str
    quantity: int
    description: str = ""
    finishing: str = ""
    design_file_ref: str = ""
    addons: list[AddOnInput] = field(default_factory=list)
    id: int | None = None
    rate: Decimal | None = None  # None = keep the quoted rate, or use the rate card
    media_name: str = ""  # typed by hand (matched to the list, or new)


@dataclass(frozen=True)
class LineMeta:
    """Where a line's rate came from, kept beside the pricing result."""

    card_rate: Decimal
    rate_source: str
    pricing_unit: str
    rate_changed: bool = False


@dataclass(frozen=True)
class PricedOrder:
    pricing: OrderPricing
    lines: tuple[LineMeta, ...]

    @property
    def items(self):
        return self.pricing.items

    @property
    def totals(self):
        return self.pricing.totals

    @property
    def warnings(self):
        return self.pricing.warnings


@dataclass
class OrderInput:
    items: list[ItemInput]
    discount_type: str = DiscountType.NONE
    discount_value: Decimal = Decimal("0")
    # None: keep the order's choice, or the customer's setting for a new order.
    add_vat: bool | None = None


def item_input_from_data(data: dict[str, Any]) -> ItemInput:
    return ItemInput(
        id=data.get("id"),
        media_type=data.get("media_type"),
        media_name=data.get("media_name", ""),
        width=data["width"],
        height=data["height"],
        unit=data.get("unit", "ft"),
        quantity=data.get("quantity", 1),
        description=data.get("description", ""),
        finishing=data.get("finishing", ""),
        design_file_ref=data.get("design_file_ref", ""),
        rate=data.get("rate"),
        addons=[
            AddOnInput(addon=a["addon"], quantity=a.get("quantity", Decimal("1")))
            for a in data.get("addons", [])
        ],
    )


def _item_lines(
    items: list[ItemInput],
    shop: ShopSettings,
    existing: dict[int, OrderItem] | None = None,
    last_rates: dict[int, LastRate] | None = None,
) -> tuple[list[ItemLine], list[LineMeta]]:
    existing = existing or {}
    last_rates = last_rates or {}
    lines: list[ItemLine] = []
    metas: list[LineMeta] = []
    for index, item in enumerate(items):
        media = item.media_type
        sized = item.width > 0 and item.height > 0
        if not sized and (item.width > 0 or item.height > 0):
            raise BusinessError(
                {
                    f"items.{index}.width": [
                        "Enter both width and height, or leave both empty to charge Qty × Rate."
                    ]
                }
            )
        typed = bool(item.media_name)
        if (
            media is not None
            and not typed
            and not media.is_active
            and not (item.id in existing and existing[item.id].media_type_id == media.pk)
        ):
            raise BusinessError(
                {f"items.{index}.media_type": [f"{media.name} is no longer offered."]}
            )
        previous = existing.get(item.id) if item.id else None
        # The size decides how a line is charged: with width and height, per sq ft;
        # without, Qty × Rate. A saved line whose size is unchanged keeps its basis, so
        # editing an older order never changes its amount.
        unchanged = (
            previous is not None
            and media is not None
            and previous.media_type_id == media.pk
            and (previous.width, previous.height, previous.unit)
            == (item.width, item.height, item.unit)
        )
        basis = previous.pricing_unit if unchanged else ("sqft" if sized else "piece")
        if media is None:
            # A new name typed on the order: the rate is the one entered, no minimum size.
            if item.rate is None:
                raise BusinessError({f"items.{index}.rate": ["Enter the rate."]})
            rate = card_rate = q2(item.rate)
            pricing_unit, min_sqft, source = "sqft", ZERO, RateSource.CUSTOM
            old_addons = (
                {a.addon_id: a for a in previous.addons.all()} if previous is not None else {}
            )
        elif previous is not None and previous.media_type_id == media.pk:
            rate, min_sqft = previous.rate, previous.min_sqft
            pricing_unit = previous.pricing_unit
            card_rate = previous.card_rate if previous.card_rate is not None else media.rate
            source = previous.rate_source
            old_addons = {a.addon_id: a for a in previous.addons.all()}
        else:
            rate = card_rate = media.rate
            pricing_unit = media.pricing_unit
            min_sqft = media.min_sqft if media.min_sqft is not None else shop.default_min_sqft
            source = RateSource.CARD
            old_addons = {}

        changed = False
        if item.rate is not None and q2(item.rate) != rate:
            if item.rate < 0:
                raise BusinessError({f"items.{index}.rate": ["Rate cannot be negative."]})
            rate, changed = q2(item.rate), True
            last = last_rates.get(media.pk) if media is not None else None
            if rate == card_rate:
                source = RateSource.CARD
            elif last is not None and rate == last.rate:
                source = RateSource.PREVIOUS
            else:
                source = RateSource.CUSTOM

        pricing_unit = basis
        if media is not None and not unchanged and basis != media.pricing_unit:
            # The list rate is for the other basis (per piece vs per sq ft): it can be
            # neither charged nor compared, so the rate is the one typed.
            if item.rate is None:
                wanted = "sq ft" if basis == "sqft" else "piece"
                listed = "sq ft" if media.pricing_unit == "sqft" else "piece"
                raise BusinessError(
                    {
                        f"items.{index}.rate": [
                            f"Enter the rate per {wanted} ({media.name} is listed per {listed})."
                        ]
                    }
                )
            card_rate, min_sqft, changed = rate, ZERO, False
            last = last_rates.get(media.pk)
            source = (
                RateSource.PREVIOUS if last is not None and rate == last.rate else RateSource.CUSTOM
            )

        addon_lines = []
        for a in item.addons:
            old = old_addons.get(a.addon.pk)
            addon_lines.append(
                AddOnLine(
                    name=old.name if old else a.addon.name,
                    basis=old.basis if old else a.addon.basis,
                    rate=old.rate if old else a.addon.rate,
                    quantity=a.quantity,
                    key=a.addon.pk,
                )
            )
        lines.append(
            ItemLine(
                width=item.width,
                height=item.height,
                unit=item.unit,
                quantity=item.quantity,
                rate=rate,
                min_sqft=min_sqft,
                addons=tuple(addon_lines),
                key=index,
                per_piece=pricing_unit == "piece",
            )
        )
        metas.append(
            LineMeta(
                card_rate=card_rate,
                rate_source=source,
                pricing_unit=pricing_unit,
                rate_changed=changed,
            )
        )
    return lines, metas


def order_vat_rate(
    shop: ShopSettings, add_vat: bool | None, *, order: Order | None = None, customer: Any = None
) -> Decimal:
    """The VAT rate for an order: 0 when VAT is not added, else the shop's rate.

    A confirmed order keeps the rate it was confirmed with.
    """
    fixed = order is not None and order.status != OrderStatus.QUOTATION
    if add_vat is None:
        if fixed:
            add_vat = order.vat_rate > 0
        else:
            add_vat = customer.add_vat if customer is not None else True
    if not add_vat:
        return Decimal("0")
    if fixed and order.vat_rate > 0:
        return order.vat_rate
    return shop.vat_rate if shop.is_vat_registered else Decimal("0")


def calculate(
    data: OrderInput,
    *,
    order: Order | None = None,
    shop: ShopSettings | None = None,
    customer: Any = None,
) -> PricedOrder:
    """Price an order input. Raises ``BusinessError`` with form-friendly field paths."""
    if not data.items:
        raise BusinessError({"items": ["Add at least one item."]})
    shop = shop or ShopSettings.load()
    existing = None
    if order is not None:
        existing = {i.pk: i for i in order.items.prefetch_related("addons")}
        customer = customer or order.customer
    last_rates = (
        last_rates_for(customer, exclude_order=order)
        if customer is not None and any(i.rate is not None for i in data.items)
        else {}
    )
    lines, metas = _item_lines(data.items, shop, existing, last_rates)
    vat_rate = order_vat_rate(shop, data.add_vat, order=order, customer=customer)
    try:
        pricing = price_order(
            lines,
            discount_type=data.discount_type,
            discount_value=data.discount_value,
            vat_rate=vat_rate,
            round_to_rupee=shop.round_total_to_rupee,
        )
    except PricingError as exc:
        raise BusinessError({exc.field: [exc.message]}) from exc
    return PricedOrder(pricing=pricing, lines=tuple(metas))


def check_discount_limit(user: Any, pricing: PricedOrder) -> None:
    """Staff limits: the order discount, and custom rates below the rate card."""
    limit = user.discount_limit()
    if limit is None:
        return
    for index, (meta, result) in enumerate(zip(pricing.lines, pricing.items, strict=True)):
        if not meta.rate_changed or meta.rate_source != RateSource.CUSTOM:
            continue
        if meta.card_rate <= 0 or result.rate >= meta.card_rate:
            continue
        below = discount_percent(meta.card_rate, meta.card_rate - result.rate)
        if below > limit:
            raise BusinessError(
                {
                    f"items.{index}.rate": [
                        f"Rs {fmt_qty(result.rate)} is {fmt_qty(below)}% below the rate card "
                        f"(Rs {fmt_qty(meta.card_rate)}). Your limit is {fmt_qty(limit)}%; "
                        "ask the owner to approve this rate."
                    ]
                }
            )
    effective = discount_percent(pricing.totals.subtotal, pricing.totals.discount_amount)
    if effective > limit:
        raise BusinessError(
            {
                "discount_value": [
                    f"Your discount limit is {fmt_qty(limit)}% of the subtotal "
                    f"(this is {fmt_qty(effective)}%). Ask the owner to approve a bigger discount."
                ]
            }
        )


def _apply_totals(order: Order, pricing: PricedOrder) -> None:
    t = pricing.totals
    order.subtotal = t.subtotal
    order.discount_amount = t.discount_amount
    order.taxable_amount = t.taxable_amount
    order.vat_rate = t.vat_rate
    order.vat_amount = t.vat_amount
    order.round_off = t.round_off
    order.total = t.total


def _media_for_name(name: str, rate: Decimal, pricing_unit: str) -> MediaType:
    """The list entry for a media name typed on an order, added if it is new."""
    name = " ".join(name.split())[:80]
    found = MediaType.objects.filter(name__iexact=name).first()
    if found is not None:
        return found
    return MediaType.objects.create(
        name=name,
        pricing_unit=pricing_unit,
        rate=rate,
        min_sqft=ZERO,
        description="Added from an order; check the rate.",
        sort_order=900,
    )


def _write_item(
    order: Order,
    line_no: int,
    data: ItemInput,
    result: Any,
    meta: LineMeta,
    item: OrderItem | None,
) -> OrderItem:
    item = item or OrderItem(order=order)
    item.line_no = line_no
    media = data.media_type or _media_for_name(data.media_name, result.rate, meta.pricing_unit)
    item.media_type = media
    item.media_name = media.name
    item.description = data.description
    item.width = data.width
    item.height = data.height
    item.unit = data.unit
    item.quantity = result.quantity
    item.width_ft = result.width_ft
    item.height_ft = result.height_ft
    item.sqft = result.sqft
    item.billable_sqft = result.billable_sqft
    item.pricing_unit = meta.pricing_unit
    item.rate = result.rate
    item.rate_source = meta.rate_source
    item.card_rate = meta.card_rate
    item.min_sqft = result.min_sqft
    item.base_amount = result.base_amount
    item.addons_amount = result.addons_amount
    item.line_total = result.line_total
    item.finishing = data.finishing
    item.design_file_ref = data.design_file_ref
    item.save()
    item.addons.all().delete()
    OrderItemAddOn.objects.bulk_create(
        OrderItemAddOn(
            item=item,
            addon_id=addon_result.key,
            name=addon_result.name,
            basis=addon_result.basis,
            rate=addon_result.rate,
            quantity=addon_result.quantity,
            amount=addon_result.amount,
        )
        for addon_result in result.addons
    )
    return item


def _validate_order_date(order_date: dt.date | None) -> dt.date | None:
    """Orders may be entered late (any past date), never ahead of today."""
    if order_date is not None and order_date > local_today():
        raise BusinessError({"order_date": ["An order cannot be dated in the future."]})
    return order_date


def _validate_deadline(
    deadline: dt.datetime | None, *, is_new: bool, order_date: dt.date | None = None
) -> None:
    if deadline is None or not is_new:
        return
    if order_date is not None and order_date < local_today():
        # An order entered late may have been due (and delivered) already.
        if timezone.localtime(deadline).date() < order_date:
            raise BusinessError({"deadline": ["The deadline is before the order date."]})
        return
    if deadline < timezone.now() - dt.timedelta(minutes=5):
        raise BusinessError({"deadline": ["The deadline is in the past."]})


@transaction.atomic
def create_order(
    *,
    user: Any,
    customer: Any,
    data: OrderInput,
    deadline: dt.datetime | None = None,
    is_urgent: bool = False,
    notes: str = "",
    confirm: bool = False,
    order_date: dt.date | None = None,
    request: Any = None,
) -> Order:
    """Create a quotation (default) or a confirmed order, dated today or earlier."""
    if not customer.is_active:
        raise BusinessError({"customer": ["This customer is inactive."]})
    order_date = _validate_order_date(order_date) or local_today()
    _validate_deadline(deadline, is_new=True, order_date=order_date)
    shop = ShopSettings.load()
    pricing = calculate(data, shop=shop, customer=customer)
    check_discount_limit(user, pricing)

    order = Order(
        order_no=next_number(DocType.ORDER).number,
        customer=customer,
        status=OrderStatus.QUOTATION,
        order_date=order_date,
        deadline=deadline,
        is_urgent=is_urgent,
        notes=notes,
        discount_type=data.discount_type,
        discount_value=data.discount_value,
        created_by=user,
    )
    _apply_totals(order, pricing)
    order.save()
    for line_no, (item_data, result, meta) in enumerate(
        zip(data.items, pricing.items, pricing.lines, strict=True), 1
    ):
        _write_item(order, line_no, item_data, result, meta, None)
    log_activity(user, "order.created", order, message=f"Total {order.total}", request=request)
    if confirm:
        confirm_order(order=order, user=user, request=request)
    return order


def has_active_invoice(order: Order) -> bool:
    return order.invoices.filter(status=InvoiceStatus.ISSUED).exists()


@transaction.atomic
def update_order(
    *,
    order: Order,
    user: Any,
    data: OrderInput,
    deadline: dt.datetime | None = None,
    is_urgent: bool = False,
    notes: str = "",
    order_date: dt.date | None = None,
    request: Any = None,
) -> Order:
    """Edit items and terms. Locked once invoiced; printed items cannot be removed."""
    _validate_order_date(order_date)
    from apps.production.models import Stage
    from apps.production.services import create_jobs_for_order

    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status not in EDITABLE_STATUSES:
        raise BusinessError(f"A {order.get_status_display().lower()} order cannot be edited.")
    if has_active_invoice(order):
        raise BusinessError("This order has an issued invoice. Cancel the invoice to edit it.")

    pricing = calculate(data, order=order)
    check_discount_limit(user, pricing)

    from apps.core.models import MaterialDeductionMode
    from apps.inventory.models import StockMovement
    from apps.inventory.services import (
        apply_order_material_recipes,
        reverse_automatic_order_materials,
    )

    automatic_mode = ShopSettings.load().material_deduction_mode == MaterialDeductionMode.AUTOMATIC
    has_automatic_history = (
        StockMovement.objects.filter(order_item__order=order, automatic_order=True).exists()
        or OrderMaterialRequirement.objects.filter(order_item__order=order).exists()
    )
    refresh_automatic_materials = order.status != OrderStatus.QUOTATION and (
        automatic_mode or has_automatic_history
    )
    if refresh_automatic_materials:
        reverse_automatic_order_materials(order=order, user=user, request=request)
        OrderMaterialRequirement.objects.filter(order_item__order=order).delete()

    existing = {i.pk: i for i in order.items.select_related("job")}
    kept_ids = {i.id for i in data.items if i.id}
    unknown = kept_ids - set(existing)
    if unknown:
        raise BusinessError({"items": ["An item does not belong to this order."]})
    for item_id, item in existing.items():
        if item_id in kept_ids:
            continue
        job = getattr(item, "job", None)
        if item.stock_movements.exists() or (
            job is not None and (job.stage >= Stage.PRINTING or job.material_recorded)
        ):
            raise BusinessError(
                {
                    "items": [
                        f"Item {item.line_no} ({job.job_no if job else item.media_name}) "
                        "has material usage recorded or has been printed, so it cannot be removed."
                    ]
                }
            )
        item.delete()

    # Move kept lines out of the way of the (order, line_no) constraint before renumbering.
    for offset, pk in enumerate(sorted(kept_ids)):
        OrderItem.objects.filter(pk=pk).update(line_no=1000 + offset)

    deadline_changed = order.deadline != deadline
    for line_no, (item_data, result, meta) in enumerate(
        zip(data.items, pricing.items, pricing.lines, strict=True), 1
    ):
        previous = existing.get(item_data.id) if item_data.id else None
        if previous is not None:
            previous.refresh_from_db()
        item = _write_item(order, line_no, item_data, result, meta, previous)
        job = getattr(item, "job", None) if previous is not None else None
        if job is not None:
            job.design_file_ref = item.design_file_ref
            if deadline_changed:
                job.deadline = deadline
            job.save(update_fields=["design_file_ref", "deadline", "updated_at"])

    order.discount_type = data.discount_type
    order.discount_value = data.discount_value
    if order_date is not None:
        order.order_date = order_date
    order.deadline = deadline
    order.is_urgent = is_urgent
    order.notes = notes
    _apply_totals(order, pricing)
    order.save()
    if order.status != OrderStatus.QUOTATION:
        create_jobs_for_order(order, user)  # jobs for newly added items
        if automatic_mode:
            apply_order_material_recipes(order=order, user=user, request=request)
        from apps.billing.services import sync_order_charge

        sync_order_charge(order, user, why="changed")
    log_activity(user, "order.updated", order, message=f"Total {order.total}", request=request)
    return order


@transaction.atomic
def edit_item_details(
    *, order: Order, user: Any, items: list[dict[str, Any]], request: Any = None
) -> Order:
    """Change the words on an order's items (details, finishing), never its amounts.

    Works on any order that is not cancelled: delivered, billed or imported from the
    work log. Bills already issued keep the words they were printed with.
    """
    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status == OrderStatus.CANCELLED:
        raise BusinessError("A cancelled order cannot be changed.")
    existing = {i.pk: i for i in order.items.all()}
    changed = []
    for data in items:
        item = existing.get(data["id"])
        if item is None:
            raise BusinessError({"items": ["An item does not belong to this order."]})
        updated = [
            name
            for name in ("description", "finishing")
            if name in data and (data[name] or "").strip() != getattr(item, name)
        ]
        for name in updated:
            setattr(item, name, (data[name] or "").strip())
        if updated:
            item.save(update_fields=updated)
            changed.append(item.line_no)
    if changed:
        log_activity(
            user,
            "order.details_edited",
            order,
            message=f"Details of item {', '.join(map(str, changed))} changed",
            request=request,
        )
    return order


@transaction.atomic
def confirm_order(*, order: Order, user: Any, request: Any = None) -> Order:
    """Turn a quotation into a confirmed order and open one job per item."""
    from apps.production.services import create_jobs_for_order

    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status != OrderStatus.QUOTATION:
        raise BusinessError("Only quotations can be confirmed.")
    order.status = OrderStatus.CONFIRMED
    order.confirmed_at = timezone.now()
    order.save(update_fields=["status", "confirmed_at", "updated_at"])
    create_jobs_for_order(order, user)
    from apps.inventory.services import apply_order_material_recipes

    apply_order_material_recipes(order=order, user=user, request=request)
    # On the customer's statement from the order day, until it is billed.
    from apps.billing.services import sync_order_charge

    sync_order_charge(order, user, entry_date=order.order_date)
    log_activity(user, "order.confirmed", order, request=request)
    return order


@transaction.atomic
def cancel_order(*, order: Order, user: Any, reason: str, request: Any = None) -> Order:
    """Cancel an order and its jobs. Payments already taken stay as customer credit."""
    from apps.production.services import cancel_jobs_for_order

    reason = (reason or "").strip()
    if len(reason) < 5:
        raise BusinessError({"reason": ["Write a short reason (at least 5 characters)."]})
    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status in (OrderStatus.CANCELLED, OrderStatus.DELIVERED):
        raise BusinessError(f"A {order.get_status_display().lower()} order cannot be cancelled.")
    if has_active_invoice(order):
        raise BusinessError("Cancel the order's invoice first.")
    from apps.inventory.services import reverse_automatic_order_materials

    reverse_automatic_order_materials(order=order, user=user, request=request)
    cancel_jobs_for_order(order, user, reason)
    order.status = OrderStatus.CANCELLED
    order.cancelled_at = timezone.now()
    order.cancel_reason = reason
    order.save(update_fields=["status", "cancelled_at", "cancel_reason", "updated_at"])
    from apps.billing.services import sync_order_charge

    sync_order_charge(order, user, why=f"cancelled ({reason})")
    log_activity(user, "order.cancelled", order, message=reason, request=request)
    return order


@transaction.atomic
def deliver_order(
    *,
    order: Order,
    user: Any,
    issue_invoice: bool = True,
    payment: dict[str, Any] | None = None,
    note: str = "",
    request: Any = None,
) -> dict[str, Any]:
    """Counter checkout: invoice if needed, take payment (optional), mark delivered."""
    from apps.billing import services as billing
    from apps.production.models import Stage
    from apps.production.services import move_job, refresh_order_status

    order = Order.objects.select_for_update().select_related("customer").get(pk=order.pk)
    if order.status in (OrderStatus.QUOTATION, OrderStatus.CANCELLED, OrderStatus.DELIVERED):
        raise BusinessError(f"A {order.get_status_display().lower()} order cannot be delivered.")
    jobs = list(order.jobs.exclude(stage__in=[Stage.CANCELLED, Stage.DELIVERED]))
    not_ready = [j.job_no for j in jobs if j.stage < Stage.READY]
    if not_ready:
        raise BusinessError(f"These jobs are not ready for collection yet: {', '.join(not_ready)}.")

    invoice = order.invoices.filter(status=InvoiceStatus.ISSUED).first()
    if invoice is None and issue_invoice:
        invoice = billing.issue_invoice(order=order, user=user, request=request)

    received = None
    if payment and payment.get("amount"):
        received = billing.receive_payment(
            allow_repeat=True,  # a second delivery is already refused by the order's status
            user=user,
            customer=order.customer,
            order=order,
            request=request,
            **payment,
        )

    for job in jobs:
        move_job(
            job=job,
            user=user,
            to_stage=Stage.DELIVERED,
            note=note or "Delivered to customer",
            request=request,
            refresh_order=False,
        )
    refresh_order_status(order)
    log_activity(user, "order.delivered", order, request=request)
    return {"order": order, "invoice": invoice, "payment": received}


@transaction.atomic
def duplicate_order(
    *,
    order: Order,
    customer: Any | None = None,
    user: Any,
    confirm: bool = False,
    request: Any = None,
) -> Order:
    """Copy an order or quotation (its items, add-ons, discount and VAT choice)
    to the same customer or another customer as a fresh quotation (or confirmed order)."""
    target_customer = customer or order.customer
    items = [
        ItemInput(
            media_type=item.media_type,
            media_name="" if item.media_type_id else item.media_name,
            width=item.width,
            height=item.height,
            unit=item.unit,
            quantity=item.quantity,
            description=item.description,
            finishing=item.finishing,
            design_file_ref=item.design_file_ref,
            rate=item.rate if item.rate_source != RateSource.CARD else None,
            addons=[
                AddOnInput(addon=addon.addon, quantity=addon.quantity)
                for addon in item.addons.select_related("addon").all()
                if addon.addon_id is not None
            ],
        )
        for item in order.items.prefetch_related("addons__addon").order_by("line_no")
    ]
    data = OrderInput(
        items=items,
        discount_type=order.discount_type,
        discount_value=order.discount_value,
        add_vat=order.vat_rate > 0,
    )
    copied = create_order(
        customer=target_customer,
        user=user,
        data=data,
        confirm=confirm,
        notes=order.notes,
        request=request,
    )
    log_activity(
        user,
        "order.duplicated",
        copied,
        message=f"Copied from {order.order_no} for {target_customer.name}",
        request=request,
    )
    return copied
