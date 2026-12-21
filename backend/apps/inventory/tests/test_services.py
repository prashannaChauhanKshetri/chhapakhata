import threading
from decimal import Decimal as D

import pytest
from django.db import connection

from apps.core.exceptions import BusinessError
from apps.inventory import services
from apps.inventory.models import (
    AppendOnlyError,
    MovementType,
    RollStatus,
    StockItem,
    StockKind,
    StockUnit,
)
from apps.tenancy.context import use_business

pytestmark = pytest.mark.django_db


def test_purchase_creates_rolls_and_movements(star_flex_rolls, star_flex_stock):
    star_flex_stock.refresh_from_db()
    assert star_flex_stock.on_hand == D("1250.00")
    assert [r.code for r in star_flex_rolls] == ["R-0001", "R-0002"]
    assert all(r.status == RollStatus.ACTIVE for r in star_flex_rolls)
    movement = star_flex_stock.movements.first()
    assert movement.movement_type == MovementType.PURCHASE
    purchase_line = star_flex_rolls[0].purchase_line
    assert purchase_line.quantity == D("1000.00")
    assert purchase_line.rate == D("9.0000")  # Rs 9,000 / 1,000 sq ft


def test_purchase_accepts_fractional_non_roll_quantities(owner, supplier):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    purchase = services.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=__import__("datetime").date.today(),
        lines=[{"stock_item": ink, "quantity": D("1.25"), "amount": D("500")}],
    )
    ink.refresh_from_db()
    line = purchase.lines.get()
    assert line.quantity == D("1.25")
    assert ink.on_hand == D("1.25")


def test_purchase_edit_replaces_only_unchanged_rolls(
    star_flex_rolls, star_flex_stock, owner, supplier
):
    purchase = star_flex_rolls[0].purchase_line.purchase
    old_large_roll = star_flex_rolls[0]
    lines = [
        {
            "stock_item": star_flex_stock,
            "roll_count": 1,
            "roll_width_ft": D("8"),
            "roll_length_ft": D("100"),
            "amount": D("8000"),
        },
        {
            "stock_item": star_flex_stock,
            "roll_count": 1,
            "roll_width_ft": D("5"),
            "roll_length_ft": D("50"),
            "amount": D("2250"),
        },
    ]

    updated = services.update_purchase(
        user=owner,
        purchase=purchase,
        supplier=supplier,
        purchase_date=purchase.purchase_date,
        lines=lines,
        bill_no="CORRECTED",
    )

    old_large_roll.refresh_from_db()
    star_flex_stock.refresh_from_db()
    assert old_large_roll.remaining_sqft == D("0.00")
    assert old_large_roll.status == RollStatus.FINISHED
    assert star_flex_stock.on_hand == D("1050.00")
    assert updated.total_amount == D("10250.00")
    assert updated.lines.filter(is_reversed=False).count() == 2
    assert updated.lines.filter(is_reversed=True).count() == 1


def test_purchase_edit_rejects_rolls_that_have_been_used(
    star_flex_rolls, star_flex_stock, owner, supplier
):
    purchase = star_flex_rolls[0].purchase_line.purchase
    used_roll = star_flex_rolls[0]
    services.record_wastage(
        user=owner, stock_item=star_flex_stock, roll=used_roll, quantity=D("1"), reason="Test"
    )
    with pytest.raises(BusinessError, match="cannot be changed"):
        services.update_purchase(
            user=owner,
            purchase=purchase,
            supplier=supplier,
            purchase_date=purchase.purchase_date,
            lines=[
                {
                    "stock_item": star_flex_stock,
                    "roll_count": 1,
                    "roll_width_ft": D("8"),
                    "roll_length_ft": D("100"),
                    "amount": D("8000"),
                },
                {
                    "stock_item": star_flex_stock,
                    "roll_count": 1,
                    "roll_width_ft": D("5"),
                    "roll_length_ft": D("50"),
                    "amount": D("2250"),
                },
            ],
        )


def test_purchase_editing_amount_does_not_change_stock(owner, supplier):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    purchase = services.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=__import__("datetime").date.today(),
        lines=[{"stock_item": ink, "quantity": D("5"), "amount": D("500")}],
    )
    initial_movements = ink.movements.count()

    updated = services.update_purchase(
        user=owner,
        purchase=purchase,
        supplier=supplier,
        purchase_date=purchase.purchase_date,
        lines=[{"stock_item": ink, "quantity": D("5"), "amount": D("550")}],
    )

    ink.refresh_from_db()
    assert ink.on_hand == D("5.00")
    assert ink.movements.count() == initial_movements
    assert updated.lines.get(is_reversed=False).amount == D("550.00")


def test_cancelling_purchase_reverses_stock_and_keeps_purchase_history(owner, supplier):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    purchase = services.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=__import__("datetime").date.today(),
        lines=[{"stock_item": ink, "quantity": D("5"), "amount": D("500")}],
    )
    line = purchase.lines.get()
    initial_movements = ink.movements.count()

    cancelled = services.cancel_purchase(user=owner, purchase=purchase)

    ink.refresh_from_db()
    line.refresh_from_db()
    assert cancelled.status == "cancelled"
    assert purchase.pk is not None
    assert line.is_reversed is False
    assert ink.on_hand == D("0.00")
    assert ink.movements.count() == initial_movements + 1
    reversal = ink.movements.latest("id")
    assert reversal.movement_type == MovementType.ADJUSTMENT
    assert reversal.quantity == D("-5.00")
    assert reversal.purchase_line == line

    services.cancel_purchase(user=owner, purchase=purchase)
    assert ink.movements.count() == initial_movements + 1


def test_cancelling_purchase_is_blocked_when_stock_was_used(owner, supplier):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    purchase = services.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=__import__("datetime").date.today(),
        lines=[{"stock_item": ink, "quantity": D("5"), "amount": D("500")}],
    )
    services.record_usage(user=owner, stock_item=ink, quantity=D("2.50"))
    movement_count = ink.movements.count()

    with pytest.raises(BusinessError, match="already been used"):
        services.cancel_purchase(user=owner, purchase=purchase)

    ink.refresh_from_db()
    purchase.refresh_from_db()
    assert ink.on_hand == D("2.50")
    assert ink.movements.count() == movement_count
    assert purchase.status == "itemized"


def test_cancelling_purchase_reverses_unused_rolls(star_flex_rolls, star_flex_stock, owner):
    purchase = star_flex_rolls[0].purchase_line.purchase

    services.cancel_purchase(user=owner, purchase=purchase)

    star_flex_stock.refresh_from_db()
    for roll in star_flex_rolls:
        roll.refresh_from_db()
    assert star_flex_stock.on_hand == D("0.00")
    assert all(roll.remaining_sqft == D("0.00") for roll in star_flex_rolls)
    assert all(roll.status == RollStatus.FINISHED for roll in star_flex_rolls)


def test_cancelling_purchase_is_blocked_when_roll_was_used(star_flex_rolls, star_flex_stock, owner):
    purchase = star_flex_rolls[0].purchase_line.purchase
    services.record_wastage(
        user=owner,
        stock_item=star_flex_stock,
        roll=star_flex_rolls[0],
        quantity=D("1"),
        reason="Test",
    )

    with pytest.raises(BusinessError, match="have been used or adjusted"):
        services.cancel_purchase(user=owner, purchase=purchase)

    purchase.refresh_from_db()
    star_flex_stock.refresh_from_db()
    assert purchase.status == "itemized"
    assert star_flex_stock.on_hand == D("1249.00")


def test_movements_are_append_only(star_flex_rolls, star_flex_stock):
    movement = star_flex_stock.movements.first()
    movement.reason = "edited"
    with pytest.raises(AppendOnlyError):
        movement.save()
    with pytest.raises(AppendOnlyError):
        movement.delete()


def test_wastage_cannot_exceed_roll(star_flex_rolls, star_flex_stock, operator):
    small = star_flex_rolls[1]
    with pytest.raises(BusinessError):
        services.record_wastage(
            user=operator,
            stock_item=star_flex_stock,
            roll=small,
            quantity=D("251"),
            reason="Misprint",
        )
    services.record_wastage(
        user=operator, stock_item=star_flex_stock, roll=small, quantity=D("250"), reason="Misprint"
    )
    small.refresh_from_db()
    assert small.remaining_sqft == D("0.00")
    assert small.status == RollStatus.FINISHED


def test_roll_media_requires_a_roll(star_flex_rolls, star_flex_stock, operator):
    with pytest.raises(BusinessError):
        services.record_wastage(
            user=operator, stock_item=star_flex_stock, quantity=D("1"), reason="x"
        )


def test_adjust_to_counted_quantity(star_flex_rolls, star_flex_stock, owner):
    roll = star_flex_rolls[0]
    movement = services.adjust_stock(
        user=owner,
        stock_item=star_flex_stock,
        roll=roll,
        counted_quantity=D("980"),
        reason="Physical count",
    )
    assert movement.quantity == D("-20.00")
    star_flex_stock.refresh_from_db()
    assert star_flex_stock.on_hand == D("1230.00")
    with pytest.raises(BusinessError):
        services.adjust_stock(
            user=owner,
            stock_item=star_flex_stock,
            roll=roll,
            counted_quantity=D("980"),
            reason="Again",
        )
    with pytest.raises(BusinessError):
        services.adjust_stock(
            user=owner, stock_item=star_flex_stock, roll=roll, counted_quantity=D("900"), reason=""
        )


def test_non_roll_items_opening_and_usage(owner, operator):
    ink = StockItem.objects.create(
        name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE, low_stock_level=D("2")
    )
    services.add_opening_stock(user=owner, stock_item=ink, quantity=D("3"))
    services.record_usage(user=operator, stock_item=ink, quantity=D("1.5"))
    ink.refresh_from_db()
    assert ink.on_hand == D("1.50")
    assert ink.is_low
    with pytest.raises(BusinessError):
        services.record_usage(user=operator, stock_item=ink, quantity=D("2"))


def test_finish_roll_writes_off_leftover(star_flex_rolls, star_flex_stock, owner):
    roll = services.finish_roll(user=owner, roll=star_flex_rolls[1], reason="Offcut too small")
    assert roll.status == RollStatus.FINISHED
    assert roll.remaining_sqft == D("0.00")
    assert star_flex_stock.movements.filter(movement_type=MovementType.WASTAGE).count() == 1


@pytest.mark.django_db(transaction=True)
def test_concurrent_wastage_never_overdraws(business, owner, operator, supplier):
    item = StockItem.objects.create(name="Vinyl", kind=StockKind.ROLL_MEDIA, unit=StockUnit.SQFT)
    services.receive_purchase(
        user=owner,
        supplier=supplier,
        purchase_date=__import__("datetime").date.today(),
        lines=[
            {
                "stock_item": item,
                "roll_count": 1,
                "roll_width_ft": D("1"),
                "roll_length_ft": D("10"),
                "amount": D("100"),
            }
        ],
    )
    roll = item.rolls.get()
    outcomes: list[str] = []

    def worker():
        try:
            with use_business(business):  # a new thread starts with no business
                services.record_wastage(
                    user=operator, stock_item=item, roll=roll.pk, quantity=D("3"), reason="Test"
                )
            outcomes.append("ok")
        except BusinessError:
            outcomes.append("blocked")
        finally:
            connection.close()

    threads = [threading.Thread(target=worker) for _ in range(5)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    roll.refresh_from_db()
    assert outcomes.count("ok") == 3  # 3 × 3 = 9 of 10 sq ft
    assert roll.remaining_sqft == D("1.00")
