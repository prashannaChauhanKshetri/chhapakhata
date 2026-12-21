"""Stock operations. Every change goes through ``_post`` so the cached balances
and the append-only movement ledger always agree.

Concurrency: item and roll rows are locked with ``SELECT ... FOR UPDATE``
before reading balances, so two operators recording usage at the same time
cannot both take the last square feet of a roll.
"""

from __future__ import annotations

import datetime as dt
from dataclasses import dataclass
from decimal import Decimal
from typing import Any

from django.db import transaction
from django.utils import timezone

from apps.core.activity import log_activity
from apps.core.exceptions import BusinessError
from apps.core.money import ZERO, fmt_qty, q2, to_decimal
from apps.core.sequences import DocType, next_number

from .models import (
    MovementType,
    Purchase,
    PurchaseLine,
    PurchaseStatus,
    Roll,
    RollStatus,
    StockItem,
    StockMovement,
    Supplier,
)


@dataclass(frozen=True)
class RollSpec:
    width_ft: Decimal
    length_ft: Decimal
    remaining_sqft: Decimal | None = None  # opening stock of a part-used roll


def _lock_item(item: StockItem | int) -> StockItem:
    pk = item.pk if isinstance(item, StockItem) else item
    return StockItem.objects.select_for_update().get(pk=pk)


def _lock_roll(roll: Roll | int) -> Roll:
    pk = roll.pk if isinstance(roll, Roll) else roll
    try:
        return Roll.objects.select_for_update().select_related("stock_item").get(pk=pk)
    except Roll.DoesNotExist as exc:
        raise BusinessError({"roll": ["Choose a valid roll."]}) from exc


def _post(
    item: StockItem,
    *,
    movement_type: str,
    quantity: Decimal,
    user: Any,
    roll: Roll | None = None,
    job: Any = None,
    order_item: Any = None,
    purchase_line: PurchaseLine | None = None,
    reason: str = "",
    automatic_order: bool = False,
) -> StockMovement:
    """Apply a signed quantity to an item (and roll) and append the ledger row.

    Callers must hold row locks on ``item`` and ``roll``.
    """
    quantity = q2(quantity)
    item.on_hand = q2(item.on_hand + quantity)
    item.save(update_fields=["on_hand", "updated_at"])
    if roll is not None:
        roll.remaining_sqft = q2(roll.remaining_sqft + quantity)
        if roll.remaining_sqft <= 0 and roll.status == RollStatus.ACTIVE:
            roll.status = RollStatus.FINISHED
            roll.finished_at = timezone.now()
        elif roll.remaining_sqft > 0 and roll.status == RollStatus.FINISHED:
            roll.status = RollStatus.ACTIVE
            roll.finished_at = None
        roll.save(update_fields=["remaining_sqft", "status", "finished_at", "updated_at"])
    return StockMovement.objects.create(
        stock_item=item,
        roll=roll,
        movement_type=movement_type,
        quantity=quantity,
        balance_after=item.on_hand,
        roll_balance_after=roll.remaining_sqft if roll is not None else None,
        job=job,
        order_item=order_item,
        purchase_line=purchase_line,
        reason=reason[:255],
        automatic_order=automatic_order,
        created_by=user,
    )


def _create_roll(
    item: StockItem, spec: RollSpec, purchase_line: PurchaseLine | None = None
) -> Roll:
    width, length = to_decimal(spec.width_ft), to_decimal(spec.length_ft)
    if width <= 0 or length <= 0:
        raise BusinessError("Roll width and length must be greater than zero.")
    total = q2(width * length)
    return Roll.objects.create(
        code=next_number(DocType.ROLL).number,
        stock_item=item,
        width_ft=width,
        length_ft=length,
        total_sqft=total,
        remaining_sqft=ZERO,  # filled by the movement that brings it into stock
        status=RollStatus.FINISHED,
        purchase_line=purchase_line,
    )


@transaction.atomic
def receive_purchase(
    *,
    user: Any,
    supplier: Supplier,
    purchase_date: dt.date,
    lines: list[dict[str, Any]],
    bill_no: str = "",
    notes: str = "",
    request: Any = None,
) -> Purchase:
    """Record a supplier purchase. Roll media lines create one Roll per physical roll.

    Each line: ``stock_item``, ``amount`` and either ``quantity`` (non-roll items)
    or ``roll_count``, ``roll_width_ft``, ``roll_length_ft`` (roll media).
    """
    purchase = Purchase.objects.create(
        purchase_no=next_number(DocType.PURCHASE, purchase_date).number,
        supplier=supplier,
        purchase_date=purchase_date,
        bill_no=bill_no,
        notes=notes,
        status=PurchaseStatus.ITEMIZED if lines else PurchaseStatus.PENDING,
        created_by=user,
    )
    total = ZERO
    for index, data in enumerate(lines):
        item = _lock_item(data["stock_item"])
        amount = q2(data.get("amount") or 0)
        if amount < 0:
            raise BusinessError({f"lines.{index}.amount": ["Amount cannot be negative."]})
        if item.is_roll_media:
            count = int(data.get("roll_count") or 0)
            width = to_decimal(data.get("roll_width_ft"))
            length = to_decimal(data.get("roll_length_ft"))
            if count < 1 or width <= 0 or length <= 0:
                raise BusinessError(
                    {
                        f"lines.{index}.roll_count": [
                            "Enter the number of rolls, roll width and roll length."
                        ]
                    }
                )
            quantity = q2(count * width * length)
        else:
            count, width, length = None, None, None
            quantity = q2(data.get("quantity") or 0)
            if quantity <= 0:
                raise BusinessError({f"lines.{index}.quantity": ["Quantity must be above zero."]})
        line = PurchaseLine.objects.create(
            purchase=purchase,
            stock_item=item,
            quantity=quantity,
            amount=amount,
            rate=(amount / quantity).quantize(Decimal("0.0001")),
            roll_count=count,
            roll_width_ft=width,
            roll_length_ft=length,
        )
        reason = f"{purchase.purchase_no} from {supplier.name}"
        if item.is_roll_media:
            for _ in range(count or 0):
                roll = _create_roll(item, RollSpec(width, length), purchase_line=line)
                _post(
                    item,
                    movement_type=MovementType.PURCHASE,
                    quantity=roll.total_sqft,
                    user=user,
                    roll=roll,
                    purchase_line=line,
                    reason=reason,
                )
        else:
            _post(
                item,
                movement_type=MovementType.PURCHASE,
                quantity=quantity,
                user=user,
                purchase_line=line,
                reason=reason,
            )
        total += amount
    purchase.total_amount = q2(total)
    purchase.save(update_fields=["total_amount", "updated_at"])
    log_activity(
        user,
        "stock.purchase_received",
        purchase,
        message=f"{len(lines)} line(s), total {purchase.total_amount}",
        request=request,
    )
    return purchase


@transaction.atomic
def update_purchase(
    *,
    user: Any,
    purchase: Purchase,
    supplier: Supplier,
    purchase_date: dt.date,
    lines: list[dict[str, Any]],
    bill_no: str = "",
    notes: str = "",
    request: Any = None,
) -> Purchase:
    """Edit a purchase while correcting stock through the append-only ledger."""
    purchase = Purchase.objects.select_for_update().get(pk=purchase.pk)
    if purchase.status == PurchaseStatus.CANCELLED:
        raise BusinessError({"purchase": ["A cancelled purchase cannot be edited."]})
    old_lines = list(
        purchase.lines.filter(is_reversed=False).select_related("stock_item").order_by("id")
    )

    prepared = []
    for index, data in enumerate(lines):
        item = data["stock_item"]
        amount = q2(data.get("amount") or 0)
        if amount < 0:
            raise BusinessError({f"lines.{index}.amount": ["Amount cannot be negative."]})
        if item.is_roll_media:
            count = int(data.get("roll_count") or 0)
            width = to_decimal(data.get("roll_width_ft"))
            length = to_decimal(data.get("roll_length_ft"))
            if count < 1 or width <= 0 or length <= 0:
                raise BusinessError(
                    {
                        f"lines.{index}.roll_count": [
                            "Enter the number of rolls, roll width and roll length."
                        ]
                    }
                )
            quantity = q2(count * width * length)
        else:
            count, width, length = None, None, None
            quantity = q2(data.get("quantity") or 0)
            if quantity <= 0:
                raise BusinessError({f"lines.{index}.quantity": ["Quantity must be above zero."]})
        prepared.append(
            {
                "stock_item": item,
                "quantity": quantity,
                "amount": amount,
                "rate": (amount / quantity).quantize(Decimal("0.0001")),
                "roll_count": count,
                "roll_width_ft": width,
                "roll_length_ft": length,
            }
        )

    def line_key(item_id, quantity, count, width, length):
        return (item_id, quantity, count, width, length)

    old_by_key: dict[tuple, list[PurchaseLine]] = {}
    for line in old_lines:
        key = line_key(
            line.stock_item_id,
            line.quantity,
            line.roll_count,
            line.roll_width_ft,
            line.roll_length_ft,
        )
        old_by_key.setdefault(key, []).append(line)

    reused: list[PurchaseLine] = []
    new_data = []
    for data in prepared:
        key = line_key(
            data["stock_item"].pk,
            data["quantity"],
            data["roll_count"],
            data["roll_width_ft"],
            data["roll_length_ft"],
        )
        candidates = old_by_key.get(key, [])
        if candidates:
            line = candidates.pop(0)
            line.amount = data["amount"]
            line.rate = data["rate"]
            reused.append(line)
        else:
            new_data.append(data)

    reused_ids = {line.pk for line in reused}
    removed_lines = [line for line in old_lines if line.pk not in reused_ids]

    removed_roll_line_ids = [line.pk for line in removed_lines if line.stock_item.is_roll_media]
    locked_roll_list = list(
        Roll.objects.select_for_update()
        .filter(purchase_line_id__in=removed_roll_line_ids)
        .order_by("pk")
    )
    rolls_by_line: dict[int, list[Roll]] = {}
    for roll in locked_roll_list:
        if roll.purchase_line_id:
            rolls_by_line.setdefault(roll.purchase_line_id, []).append(roll)

    item_ids = {line.stock_item_id for line in old_lines}
    item_ids.update(data["stock_item"].pk for data in prepared)
    locked_items = {pk: _lock_item(pk) for pk in sorted(item_ids)}
    for data in prepared:
        data["stock_item"] = locked_items[data["stock_item"].pk]

    old_rolls: dict[int, list[Roll]] = {}
    for line in removed_lines:
        if not line.stock_item.is_roll_media:
            continue
        rolls = rolls_by_line.get(line.pk, [])
        if len(rolls) != line.roll_count or any(
            roll.remaining_sqft != roll.total_sqft
            or roll.status != RollStatus.ACTIVE
            or roll.movements.exclude(movement_type=MovementType.PURCHASE).exists()
            for roll in rolls
        ):
            raise BusinessError(
                {
                    "lines": [
                        f"Rolls from {purchase.purchase_no} have been used or adjusted and "
                        "cannot be changed."
                    ]
                }
            )
        old_rolls[line.pk] = rolls

    old_non_roll: dict[int, Decimal] = {}
    new_non_roll: dict[int, Decimal] = {}
    for line in removed_lines:
        if not line.stock_item.is_roll_media:
            old_non_roll[line.stock_item_id] = (
                old_non_roll.get(line.stock_item_id, ZERO) + line.quantity
            )
    for data in new_data:
        if not data["stock_item"].is_roll_media:
            item_id = data["stock_item"].pk
            new_non_roll[item_id] = new_non_roll.get(item_id, ZERO) + data["quantity"]

    for item_id in old_non_roll.keys() | new_non_roll.keys():
        delta = q2(new_non_roll.get(item_id, ZERO) - old_non_roll.get(item_id, ZERO))
        if locked_items[item_id].on_hand + delta < 0:
            raise BusinessError(
                {
                    "lines": [
                        f"Cannot reduce {locked_items[item_id].name}: some of this stock has "
                        "already been used. Record a physical count adjustment first."
                    ]
                }
            )

    if reused:
        PurchaseLine.objects.bulk_update(reused, ["amount", "rate"])

    for line in removed_lines:
        line.is_reversed = True
    if removed_lines:
        PurchaseLine.objects.bulk_update(removed_lines, ["is_reversed"])

    created_lines = [PurchaseLine.objects.create(purchase=purchase, **data) for data in new_data]
    for line in removed_lines:
        if not line.stock_item.is_roll_media:
            continue
        item = locked_items[line.stock_item_id]
        for roll in old_rolls[line.pk]:
            _post(
                item,
                movement_type=MovementType.ADJUSTMENT,
                quantity=-roll.remaining_sqft,
                user=user,
                roll=roll,
                purchase_line=line,
                reason=f"Correction to {purchase.purchase_no}",
            )

    for line in created_lines:
        if not line.stock_item.is_roll_media:
            continue
        item = locked_items[line.stock_item_id]
        for _ in range(line.roll_count or 0):
            roll = _create_roll(
                item, RollSpec(line.roll_width_ft, line.roll_length_ft), purchase_line=line
            )
            _post(
                item,
                movement_type=MovementType.PURCHASE,
                quantity=roll.total_sqft,
                user=user,
                roll=roll,
                purchase_line=line,
                reason=f"{purchase.purchase_no} from {supplier.name}",
            )

    for item_id in old_non_roll.keys() | new_non_roll.keys():
        delta = q2(new_non_roll.get(item_id, ZERO) - old_non_roll.get(item_id, ZERO))
        if not delta:
            continue
        link_line = next(
            (line for line in created_lines if line.stock_item_id == item_id),
            next((line for line in reused if line.stock_item_id == item_id), None),
        ) or next(line for line in removed_lines if line.stock_item_id == item_id)
        _post(
            locked_items[item_id],
            movement_type=MovementType.ADJUSTMENT,
            quantity=delta,
            user=user,
            purchase_line=link_line,
            reason=f"Correction to {purchase.purchase_no}",
        )

    purchase.supplier = supplier
    purchase.purchase_date = purchase_date
    purchase.bill_no = bill_no
    purchase.notes = notes
    purchase.status = PurchaseStatus.ITEMIZED if prepared else PurchaseStatus.PENDING
    purchase.total_amount = q2(sum((data["amount"] for data in prepared), ZERO))
    purchase.save(
        update_fields=[
            "supplier",
            "purchase_date",
            "bill_no",
            "notes",
            "status",
            "total_amount",
            "updated_at",
        ]
    )
    log_activity(
        user,
        "stock.purchase_updated",
        purchase,
        message=f"{len(prepared)} line(s), total {purchase.total_amount}",
        request=request,
    )
    return purchase


@transaction.atomic
def cancel_purchase(*, user: Any, purchase: Purchase, request: Any = None) -> Purchase:
    """Cancel a purchase without deleting its record or rewriting the stock ledger."""
    purchase = Purchase.objects.select_for_update().get(pk=purchase.pk)
    if purchase.status == PurchaseStatus.CANCELLED:
        return purchase

    lines = list(
        purchase.lines.filter(is_reversed=False).select_related("stock_item").order_by("id")
    )
    item_ids = sorted({line.stock_item_id for line in lines})
    locked_items = {pk: _lock_item(pk) for pk in item_ids}

    non_roll_totals: dict[int, Decimal] = {}
    roll_line_ids = []
    for line in lines:
        if line.stock_item.is_roll_media:
            roll_line_ids.append(line.pk)
        else:
            non_roll_totals[line.stock_item_id] = (
                non_roll_totals.get(line.stock_item_id, ZERO) + line.quantity
            )

    for item_id, quantity in non_roll_totals.items():
        if locked_items[item_id].on_hand < quantity:
            raise BusinessError(
                {
                    "purchase": [
                        f"Cannot delete {purchase.purchase_no}: some "
                        f"{locked_items[item_id].name} stock has already been used."
                    ]
                }
            )

    rolls = list(
        Roll.objects.select_for_update().filter(purchase_line_id__in=roll_line_ids).order_by("pk")
    )
    rolls_by_line: dict[int, list[Roll]] = {}
    for roll in rolls:
        if roll.purchase_line_id:
            rolls_by_line.setdefault(roll.purchase_line_id, []).append(roll)

    for line in lines:
        if not line.stock_item.is_roll_media:
            continue
        line_rolls = rolls_by_line.get(line.pk, [])
        if len(line_rolls) != line.roll_count or any(
            roll.remaining_sqft != roll.total_sqft
            or roll.status != RollStatus.ACTIVE
            or roll.movements.exclude(movement_type=MovementType.PURCHASE).exists()
            for roll in line_rolls
        ):
            raise BusinessError(
                {
                    "purchase": [
                        f"Cannot delete {purchase.purchase_no}: rolls from this purchase "
                        "have been used or adjusted."
                    ]
                }
            )

    for line in lines:
        item = locked_items[line.stock_item_id]
        if line.stock_item.is_roll_media:
            for roll in rolls_by_line.get(line.pk, []):
                _post(
                    item,
                    movement_type=MovementType.ADJUSTMENT,
                    quantity=-roll.remaining_sqft,
                    user=user,
                    roll=roll,
                    purchase_line=line,
                    reason=f"Cancelled {purchase.purchase_no}",
                )
        else:
            _post(
                item,
                movement_type=MovementType.ADJUSTMENT,
                quantity=-line.quantity,
                user=user,
                purchase_line=line,
                reason=f"Cancelled {purchase.purchase_no}",
            )

    purchase.status = PurchaseStatus.CANCELLED
    purchase.save(update_fields=["status", "updated_at"])
    log_activity(
        user,
        "stock.purchase_cancelled",
        purchase,
        message=f"Cancelled {purchase.purchase_no}",
        request=request,
    )
    return purchase


@transaction.atomic
def add_opening_stock(
    *,
    user: Any,
    stock_item: StockItem,
    quantity: Decimal | None = None,
    rolls: list[RollSpec] | None = None,
    reason: str = "Opening stock",
) -> list[StockMovement]:
    """Bring existing stock into the system at go-live."""
    item = _lock_item(stock_item)
    movements = []
    if item.is_roll_media:
        if not rolls:
            raise BusinessError({"rolls": ["Add at least one roll."]})
        for spec in rolls:
            roll = _create_roll(item, spec)
            remaining = (
                q2(spec.remaining_sqft) if spec.remaining_sqft is not None else roll.total_sqft
            )
            if remaining <= 0 or remaining > roll.total_sqft:
                raise BusinessError(
                    {"rolls": ["Remaining sq ft must be between 0 and the roll size."]}
                )
            movements.append(
                _post(
                    item,
                    movement_type=MovementType.OPENING,
                    quantity=remaining,
                    user=user,
                    roll=roll,
                    reason=reason,
                )
            )
    else:
        qty = q2(quantity or 0)
        if qty <= 0:
            raise BusinessError({"quantity": ["Quantity must be above zero."]})
        movements.append(
            _post(item, movement_type=MovementType.OPENING, quantity=qty, user=user, reason=reason)
        )
    log_activity(user, "stock.opening_added", item, message=f"{len(movements)} entr(ies)")
    return movements


@transaction.atomic
def record_job_consumption(
    *,
    user: Any,
    job: Any,
    roll: Roll | int,
    used_sqft: Decimal | str,
    wastage_sqft: Decimal | str = ZERO,
    wastage_reason: str = "",
    automatic_order: bool = False,
    request: Any = None,
) -> dict[str, Any]:
    """Deduct the material a printed job used from the chosen roll.

    Returns the movements plus any non-blocking warnings (e.g. roll too narrow).
    """
    material = job.order_item.media_type.material
    if material is None:
        raise BusinessError(
            {"material": [f"{job.order_item.media_name} is not linked to a stock item."]}
        )
    roll_obj = _lock_roll(roll)
    if roll_obj.stock_item_id != material.pk:
        raise BusinessError(
            {
                "roll": [
                    f"Roll {roll_obj.code} is {roll_obj.stock_item.name}, "
                    f"but this job needs {material.name}."
                ]
            }
        )
    if roll_obj.status != RollStatus.ACTIVE:
        raise BusinessError({"roll": [f"Roll {roll_obj.code} is marked finished."]})

    used, wasted = q2(used_sqft), q2(wastage_sqft or 0)
    if used <= 0:
        raise BusinessError({"used_sqft": ["Enter the sq ft used (above zero)."]})
    if wasted < 0:
        raise BusinessError({"wastage_sqft": ["Wastage cannot be negative."]})
    if used + wasted > roll_obj.remaining_sqft:
        raise BusinessError(
            {
                "used_sqft": [
                    f"Roll {roll_obj.code} has only {roll_obj.remaining_sqft} sq ft left. "
                    "Choose another roll, or ask the owner to adjust the roll after a count."
                ]
            }
        )

    warnings = []
    item = job.order_item
    short_side = min(item.width_ft, item.height_ft)
    if short_side > roll_obj.width_ft:
        warnings.append(
            f"The print's shorter side ({fmt_qty(short_side)} ft) is wider than roll "
            f"{roll_obj.code} ({fmt_qty(roll_obj.width_ft)} ft)."
        )

    stock = _lock_item(material)
    movements = [
        _post(
            stock,
            movement_type=MovementType.CONSUMPTION,
            quantity=-used,
            user=user,
            roll=roll_obj,
            job=job,
            reason=f"{job.job_no} ({job.order.order_no})",
            automatic_order=automatic_order,
        )
    ]
    if wasted:
        movements.append(
            _post(
                stock,
                movement_type=MovementType.WASTAGE,
                quantity=-wasted,
                user=user,
                roll=roll_obj,
                job=job,
                reason=wastage_reason or f"Print wastage on {job.job_no}",
            )
        )
    job.material_recorded = True
    job.save(update_fields=["material_recorded", "updated_at"])
    log_activity(
        user,
        "stock.consumed",
        job,
        message=f"{used} sq ft from {roll_obj.code}"
        + (f", {wasted} sq ft wasted" if wasted else ""),
        request=request,
    )
    return {"movements": movements, "warnings": warnings}


@transaction.atomic
def apply_order_material_recipes(
    *,
    order: Any,
    user: Any,
    request: Any = None,
) -> list[Any]:
    """Apply configured stock recipes when an order is confirmed."""
    from apps.catalog.models import MaterialBasis
    from apps.core.models import MaterialDeductionMode, ShopSettings
    from apps.orders.models import (
        MaterialRequirementStatus,
        Order,
        OrderMaterialRequirement,
    )

    settings = ShopSettings.load()
    if settings.material_deduction_mode != MaterialDeductionMode.AUTOMATIC:
        return []

    order = Order.objects.select_for_update().get(pk=order.pk)
    order_items = list(
        order.items.select_related("job", "media_type__material", "order")
        .prefetch_related("media_type__material_recipes__stock_item")
        .order_by("line_no")
    )
    requirements: list[dict[str, Any]] = []
    roll_requirements: list[dict[str, Any]] = []
    for order_item in order_items:
        job = getattr(order_item, "job", None)
        if order_item.media_type.material_id:
            roll_item = order_item.media_type.material
            required_area = q2(order_item.total_sqft)
            detail = ""
            if not order_item.has_size:
                required_area = ZERO
                detail = "Print dimensions are required to calculate roll material."
            if required_area > 0 or detail:
                requirement = {
                    "order_item": order_item,
                    "stock_item": roll_item,
                    "basis": MaterialBasis.SQFT,
                    "quantity_required": required_area,
                    "quantity_available": ZERO,
                    "quantity_recorded": ZERO,
                    "detail": detail,
                    "allocations": [],
                    "job": job,
                }
                requirements.append(requirement)
                roll_requirements.append(requirement)

        for recipe in order_item.media_type.material_recipes.all():
            if recipe.basis == MaterialBasis.PIECE:
                factor = order_item.quantity
            elif recipe.basis == MaterialBasis.SQFT:
                if not order_item.has_size:
                    requirement = {
                        "order_item": order_item,
                        "stock_item": recipe.stock_item,
                        "basis": recipe.basis,
                        "quantity_required": ZERO,
                        "quantity_available": ZERO,
                        "quantity_recorded": ZERO,
                        "detail": "Print dimensions are required to calculate this material.",
                        "allocations": [],
                        "job": job,
                    }
                    requirements.append(requirement)
                    continue
                factor = order_item.total_sqft
            else:
                factor = Decimal("1")
            quantity = q2(recipe.quantity_per_basis * factor)
            if quantity <= 0:
                continue
            requirements.append(
                {
                    "order_item": order_item,
                    "stock_item": recipe.stock_item,
                    "basis": recipe.basis,
                    "quantity_required": quantity,
                    "quantity_available": ZERO,
                    "quantity_recorded": ZERO,
                    "detail": "",
                    "allocations": [],
                    "job": job,
                }
            )

    if not requirements:
        return []

    stock_ids = {requirement["stock_item"].pk for requirement in requirements}
    locked_items = {pk: _lock_item(pk) for pk in sorted(stock_ids)}
    remaining_stock = {pk: max(item.on_hand, ZERO) for pk, item in locked_items.items()}
    for requirement in requirements:
        item = requirement["stock_item"]
        if item.is_roll_media:
            continue
        available = min(requirement["quantity_required"], remaining_stock[item.pk])
        requirement["quantity_available"] = q2(available)
        remaining_stock[item.pk] = q2(remaining_stock[item.pk] - available)

    roll_ids = {requirement["stock_item"].pk for requirement in roll_requirements}
    rolls = list(
        Roll.objects.select_for_update()
        .filter(stock_item_id__in=roll_ids, status=RollStatus.ACTIVE)
        .order_by("stock_item_id", "width_ft", "remaining_sqft", "pk")
    )
    rolls_by_item: dict[int, list[Roll]] = {}
    remaining_roll = {}
    for roll in rolls:
        rolls_by_item.setdefault(roll.stock_item_id, []).append(roll)
        remaining_roll[roll.pk] = roll.remaining_sqft

    for requirement in roll_requirements:
        order_item = requirement["order_item"]
        if requirement["detail"]:
            continue
        roll_item = requirement["stock_item"]
        piece_area = q2(requirement["quantity_required"] / order_item.quantity)
        short_side = min(order_item.width, order_item.height)
        allocated: dict[int, Decimal] = {}
        available = ZERO
        for _ in range(order_item.quantity):
            candidates = [
                roll
                for roll in rolls_by_item.get(roll_item.pk, [])
                if roll.width_ft >= short_side and remaining_roll[roll.pk] >= piece_area
            ]
            if not candidates:
                continue
            selected = min(
                candidates,
                key=lambda roll: (roll.width_ft, remaining_roll[roll.pk], roll.pk),
            )
            remaining_roll[selected.pk] = q2(remaining_roll[selected.pk] - piece_area)
            allocated[selected.pk] = q2(allocated.get(selected.pk, ZERO) + piece_area)
            available = q2(available + piece_area)
        requirement["quantity_available"] = available
        requirement["allocations"] = [
            (next(roll for roll in rolls if roll.pk == pk), quantity)
            for pk, quantity in allocated.items()
        ]

    has_shortage = any(
        requirement["detail"]
        or requirement["quantity_available"] < requirement["quantity_required"]
        for requirement in requirements
    )
    status = (
        MaterialRequirementStatus.PENDING if has_shortage else MaterialRequirementStatus.RECORDED
    )
    for requirement in requirements:
        requirement["status"] = status

    saved_requirements = OrderMaterialRequirement.objects.bulk_create(
        [
            OrderMaterialRequirement(
                business_id=order.business_id,
                order_item=requirement["order_item"],
                stock_item=requirement["stock_item"],
                basis=requirement["basis"],
                quantity_required=requirement["quantity_required"],
                quantity_available=requirement["quantity_available"],
                quantity_recorded=(ZERO if has_shortage else requirement["quantity_required"]),
                status=status,
                detail=requirement["detail"],
            )
            for requirement in requirements
        ]
    )

    if not has_shortage:
        for requirement in requirements:
            item = locked_items[requirement["stock_item"].pk]
            job = requirement["job"]
            if requirement["allocations"]:
                for roll, quantity in requirement["allocations"]:
                    _post(
                        item,
                        movement_type=MovementType.CONSUMPTION,
                        quantity=-quantity,
                        user=user,
                        roll=roll,
                        order_item=requirement["order_item"],
                        reason=f"{order.order_no} automatic material use",
                        automatic_order=True,
                    )
            elif not item.is_roll_media:
                _post(
                    item,
                    movement_type=MovementType.CONSUMPTION,
                    quantity=-requirement["quantity_required"],
                    user=user,
                    order_item=requirement["order_item"],
                    reason=f"{order.order_no} automatic material use",
                    automatic_order=True,
                )
            if job is not None:
                job.material_recorded = True
                job.save(update_fields=["material_recorded", "updated_at"])

    log_activity(
        user,
        "stock.order_materials_pending" if has_shortage else "stock.order_materials_deducted",
        order,
        message=(
            "Automatic material deduction skipped because one or more items were short."
            if has_shortage
            else f"{len(requirements)} material requirement(s) deducted."
        ),
        request=request,
    )
    return saved_requirements


@transaction.atomic
def record_order_materials(
    *,
    order: Any,
    user: Any,
    lines: list[dict[str, Any]],
    request: Any = None,
) -> list[StockMovement]:
    """Record actual material used on an order from Order Details."""
    from apps.core.models import MaterialDeductionMode, ShopSettings
    from apps.orders.models import MaterialRequirementStatus, Order, OrderMaterialRequirement

    if not lines:
        raise BusinessError({"lines": ["Add at least one material line."]})

    order = Order.objects.select_for_update().get(pk=order.pk)
    if order.status in {"quotation", "cancelled", "delivered"}:
        raise BusinessError({"order": ["Materials can only be recorded on an active order."]})
    automatic_mode = ShopSettings.load().material_deduction_mode == MaterialDeductionMode.AUTOMATIC
    pending_requirements = {}
    if automatic_mode:
        pending_requirements = {
            (requirement.order_item_id, requirement.stock_item_id): requirement
            for requirement in OrderMaterialRequirement.objects.filter(
                order_item__order=order,
                status=MaterialRequirementStatus.PENDING,
            )
        }
        if not pending_requirements:
            raise BusinessError(
                {"order": ["Automatic material recording is available only for pending shortages."]}
            )

    prepared = []
    stock_totals: dict[int, Decimal] = {}
    roll_totals: dict[int, Decimal] = {}
    for index, data in enumerate(lines):
        order_item = data["order_item"]
        stock_item = data["stock_item"]
        quantity = q2(data["quantity"])
        if order_item.order_id != order.pk:
            raise BusinessError({f"lines.{index}.order_item": ["Choose a line from this order."]})
        if quantity <= 0:
            raise BusinessError({f"lines.{index}.quantity": ["Quantity must be above zero."]})
        if automatic_mode and (order_item.pk, stock_item.pk) not in pending_requirements:
            raise BusinessError(
                {
                    f"lines.{index}.stock_item": [
                        "Automatic mode only allows materials with a pending shortage."
                    ]
                }
            )
        roll = data.get("roll")
        if stock_item.is_roll_media:
            if roll is None or roll.stock_item_id != stock_item.pk:
                raise BusinessError(
                    {f"lines.{index}.roll": ["Choose a roll belonging to this stock item."]}
                )
            if min(order_item.width, order_item.height) > roll.width_ft:
                raise BusinessError(
                    {f"lines.{index}.roll": ["The roll is too narrow for this order line."]}
                )
            roll_totals[roll.pk] = q2(roll_totals.get(roll.pk, ZERO) + quantity)
        elif roll is not None:
            raise BusinessError(
                {f"lines.{index}.roll": ["Only roll media can be linked to a roll."]}
            )
        else:
            stock_totals[stock_item.pk] = q2(stock_totals.get(stock_item.pk, ZERO) + quantity)
        prepared.append((order_item, stock_item.pk, roll.pk if roll else None, quantity))

    locked_items = {
        pk: _lock_item(pk) for pk in sorted(stock_totals.keys() | {entry[1] for entry in prepared})
    }
    locked_rolls = {pk: _lock_roll(pk) for pk in sorted(roll_totals)}
    for pk, quantity in stock_totals.items():
        _check_available(locked_items[pk], None, quantity)
    for pk, quantity in roll_totals.items():
        roll = locked_rolls[pk]
        if roll.status != RollStatus.ACTIVE:
            raise BusinessError({"lines": [f"Roll {roll.code} is marked finished."]})
        _check_available(locked_items[roll.stock_item_id], roll, quantity)

    movements = []
    for order_item, stock_id, roll_id, quantity in prepared:
        job = getattr(order_item, "job", None)
        stock = locked_items[stock_id]
        roll = locked_rolls.get(roll_id)
        movement = _post(
            stock,
            movement_type=MovementType.CONSUMPTION,
            quantity=-quantity,
            user=user,
            roll=roll,
            order_item=order_item,
            reason=f"{order.order_no} manual material use",
        )
        movements.append(movement)
        requirement = OrderMaterialRequirement.objects.filter(
            order_item=order_item, stock_item=stock
        ).first()
        if requirement:
            requirement.quantity_recorded = q2(requirement.quantity_recorded + quantity)
            if requirement.quantity_recorded >= requirement.quantity_required:
                requirement.status = MaterialRequirementStatus.RECORDED
            requirement.save(update_fields=["quantity_recorded", "status", "updated_at"])
        if job is not None:
            job.material_recorded = True
            job.save(update_fields=["material_recorded", "updated_at"])
        log_activity(
            user,
            "stock.used",
            stock,
            message=f"{quantity} {stock.unit}: {order.order_no} manual material use",
            request=request,
        )
    return movements


@transaction.atomic
def reverse_automatic_order_materials(
    *,
    order: Any,
    user: Any,
    request: Any = None,
) -> list[StockMovement]:
    """Restore only the automatic stock movements when an order is cancelled."""
    from apps.orders.models import MaterialRequirementStatus, OrderMaterialRequirement

    movements = list(
        StockMovement.objects.select_related("job", "order_item", "roll")
        .filter(order_item__order_id=order.pk, automatic_order=True)
        .order_by("pk")
    )
    locked_items = {
        pk: _lock_item(pk) for pk in sorted({movement.stock_item_id for movement in movements})
    }
    locked_rolls = {
        pk: _lock_roll(pk)
        for pk in sorted({movement.roll_id for movement in movements if movement.roll_id})
    }
    reversed_movements = []
    for movement in movements:
        reversed_movements.append(
            _post(
                locked_items[movement.stock_item_id],
                movement_type=MovementType.ADJUSTMENT,
                quantity=-movement.quantity,
                user=user,
                roll=locked_rolls.get(movement.roll_id),
                order_item=movement.order_item,
                reason=f"{order.order_no} cancelled: restore automatic material",
                automatic_order=True,
            )
        )

    OrderMaterialRequirement.objects.filter(order_item__order_id=order.pk).update(
        status=MaterialRequirementStatus.CANCELLED
    )
    for job in order.jobs.select_for_update():
        has_manual_usage = job.stock_movements.filter(
            automatic_order=False,
            movement_type__in=[MovementType.CONSUMPTION, MovementType.WASTAGE],
        ).exists()
        if job.material_recorded and not has_manual_usage:
            job.material_recorded = False
            job.save(update_fields=["material_recorded", "updated_at"])
    if reversed_movements:
        log_activity(
            user,
            "stock.order_materials_reversed",
            order,
            message=f"{len(reversed_movements)} automatic material movement(s) reversed.",
            request=request,
        )
    return reversed_movements


def _check_available(item: StockItem, roll: Roll | None, quantity: Decimal) -> None:
    available = roll.remaining_sqft if roll is not None else item.on_hand
    if quantity > available:
        where = f"Roll {roll.code}" if roll is not None else item.name
        raise BusinessError(
            {"quantity": [f"{where} has only {available} {item.get_unit_display()} left."]}
        )


def _resolve_roll(item: StockItem, roll: Roll | int | None) -> Roll | None:
    if item.is_roll_media:
        if roll is None:
            raise BusinessError({"roll": ["Choose the roll."]})
        roll_obj = _lock_roll(roll)
        if roll_obj.stock_item_id != item.pk:
            raise BusinessError({"roll": [f"Roll {roll_obj.code} does not belong to {item.name}."]})
        return roll_obj
    if roll is not None:
        raise BusinessError({"roll": ["Only roll media is tracked by roll."]})
    return None


@transaction.atomic
def record_wastage(
    *,
    user: Any,
    stock_item: StockItem,
    quantity: Decimal | str,
    reason: str,
    roll: Roll | int | None = None,
    job: Any = None,
    request: Any = None,
) -> StockMovement:
    """Misprints, test prints and trimming not tied to a normal job deduction."""
    qty = q2(quantity)
    if qty <= 0:
        raise BusinessError({"quantity": ["Quantity must be above zero."]})
    if not reason.strip():
        raise BusinessError({"reason": ["Say why the material was wasted."]})
    item = _lock_item(stock_item)
    roll_obj = _resolve_roll(item, roll)
    _check_available(item, roll_obj, qty)
    movement = _post(
        item,
        movement_type=MovementType.WASTAGE,
        quantity=-qty,
        user=user,
        roll=roll_obj,
        job=job,
        reason=reason,
    )
    log_activity(
        user, "stock.wastage", item, message=f"{qty} {item.unit}: {reason}", request=request
    )
    return movement


@transaction.atomic
def record_usage(
    *,
    user: Any,
    stock_item: StockItem,
    quantity: Decimal | str,
    reason: str = "",
    roll: Roll | int | None = None,
    job: Any = None,
    request: Any = None,
) -> StockMovement:
    """General consumption, e.g. ink, eyelets or frame material used in production."""
    qty = q2(quantity)
    if qty <= 0:
        raise BusinessError({"quantity": ["Quantity must be above zero."]})
    item = _lock_item(stock_item)
    roll_obj = _resolve_roll(item, roll)
    _check_available(item, roll_obj, qty)
    movement = _post(
        item,
        movement_type=MovementType.CONSUMPTION,
        quantity=-qty,
        user=user,
        roll=roll_obj,
        job=job,
        reason=reason or "Used in production",
    )
    log_activity(user, "stock.used", item, message=f"{qty} {item.unit}", request=request)
    return movement


@transaction.atomic
def adjust_stock(
    *,
    user: Any,
    stock_item: StockItem,
    counted_quantity: Decimal | str,
    reason: str,
    roll: Roll | int | None = None,
    request: Any = None,
) -> StockMovement:
    """Set stock to a physically counted quantity (owner only, reason required)."""
    if not reason.strip():
        raise BusinessError({"reason": ["Give a reason for the adjustment."]})
    counted = q2(counted_quantity)
    if counted < 0:
        raise BusinessError({"counted_quantity": ["Counted quantity cannot be negative."]})
    item = _lock_item(stock_item)
    roll_obj = _resolve_roll(item, roll)
    if roll_obj is not None and counted > roll_obj.total_sqft:
        raise BusinessError(
            {
                "counted_quantity": [
                    f"Roll {roll_obj.code} holds at most {roll_obj.total_sqft} sq ft."
                ]
            }
        )
    current = roll_obj.remaining_sqft if roll_obj is not None else item.on_hand
    delta = q2(counted - current)
    if delta == 0:
        raise BusinessError({"counted_quantity": ["The count matches the current stock."]})
    movement = _post(
        item,
        movement_type=MovementType.ADJUSTMENT,
        quantity=delta,
        user=user,
        roll=roll_obj,
        reason=reason,
    )
    log_activity(
        user,
        "stock.adjusted",
        roll_obj or item,
        message=f"{current} → {counted}: {reason}",
        request=request,
    )
    return movement


@transaction.atomic
def finish_roll(*, user: Any, roll: Roll | int, reason: str = "", request: Any = None) -> Roll:
    """Mark a roll finished, writing off any leftover as wastage (roll end/offcut)."""
    roll_obj = _lock_roll(roll)
    if roll_obj.status == RollStatus.FINISHED:
        raise BusinessError({"roll": [f"Roll {roll_obj.code} is already finished."]})
    item = _lock_item(roll_obj.stock_item)
    if roll_obj.remaining_sqft > 0:
        _post(
            item,
            movement_type=MovementType.WASTAGE,
            quantity=-roll_obj.remaining_sqft,
            user=user,
            roll=roll_obj,
            reason=reason or "Roll end written off",
        )
    else:
        roll_obj.status = RollStatus.FINISHED
        roll_obj.finished_at = timezone.now()
        roll_obj.save(update_fields=["status", "finished_at", "updated_at"])
    log_activity(user, "stock.roll_finished", roll_obj, message=reason, request=request)
    roll_obj.refresh_from_db()
    return roll_obj
