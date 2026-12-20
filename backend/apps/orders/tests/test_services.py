from decimal import Decimal as D

import pytest

from apps.billing import services as billing
from apps.catalog.models import MaterialBasis, MediaTypeMaterialRecipe
from apps.core.exceptions import BusinessError
from apps.core.models import MaterialDeductionMode
from apps.inventory import services as inventory
from apps.inventory.models import MovementType, StockItem, StockKind, StockMovement, StockUnit
from apps.orders import services
from apps.orders.models import MaterialRequirementStatus, OrderMaterialRequirement, OrderStatus
from apps.production.models import Stage

pytestmark = pytest.mark.django_db


def test_quotation_has_no_jobs_and_snapshots_rates(make_order, star_flex):
    order = make_order(confirm=False, items=[(D("10"), D("4"), 2)])
    assert order.status == OrderStatus.QUOTATION
    assert order.jobs.count() == 0
    item = order.items.get()
    assert item.rate == D("35") and item.min_sqft == D("5")
    assert order.subtotal == D("2800.00")  # 40 × 35 × 2
    assert order.vat_amount == D("364.00")
    assert order.total == D("3164.00")


def test_confirm_creates_one_job_per_item(make_order, desk):
    order = make_order(confirm=False, items=[(D("10"), D("4"), 1), (D("3"), D("2"), 4)])
    services.confirm_order(order=order, user=desk)
    order.refresh_from_db()
    assert order.status == OrderStatus.CONFIRMED
    jobs = list(order.jobs.order_by("job_no"))
    assert [j.job_no for j in jobs] == ["JOB-1001", "JOB-1002"]
    assert all(j.stage == Stage.DESIGN for j in jobs)
    with pytest.raises(BusinessError):
        services.confirm_order(order=order, user=desk)


def test_automatic_material_recipes_use_smallest_fitting_roll(
    make_order, shop, star_flex, star_flex_stock, star_flex_rolls, owner
):
    shop.material_deduction_mode = MaterialDeductionMode.AUTOMATIC
    shop.save()
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("30"))
    MediaTypeMaterialRecipe.objects.create(
        media_type=star_flex,
        stock_item=ink,
        basis=MaterialBasis.SQFT,
        quantity_per_basis=D("0.25"),
    )

    order = make_order(items=[(D("10"), D("4"), 2)])

    star_flex_stock.refresh_from_db()
    ink.refresh_from_db()
    small_roll = next(roll for roll in star_flex_rolls if roll.width_ft == D("5"))
    small_roll.refresh_from_db()
    requirements = {
        row.stock_item_id: row
        for row in OrderMaterialRequirement.objects.filter(order_item__order=order)
    }
    assert star_flex_stock.on_hand == D("1170.00")
    assert small_roll.remaining_sqft == D("170.00")
    assert ink.on_hand == D("10.00")
    assert requirements[star_flex_stock.pk].quantity_required == D("80.00")
    assert requirements[ink.pk].quantity_required == D("20.00")
    assert all(row.status == MaterialRequirementStatus.RECORDED for row in requirements.values())
    automatic_movements = StockMovement.objects.filter(
        order_item__order=order, automatic_order=True
    )
    assert automatic_movements.count() == 2
    assert set(automatic_movements.values_list("roll__width_ft", flat=True)) == {D("5.00"), None}


def test_automatic_shortage_records_pending_without_partial_deduction(
    make_order, shop, star_flex, star_flex_stock, star_flex_rolls, owner
):
    shop.material_deduction_mode = MaterialDeductionMode.AUTOMATIC
    shop.save()
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("5"))
    MediaTypeMaterialRecipe.objects.create(
        media_type=star_flex,
        stock_item=ink,
        basis=MaterialBasis.SQFT,
        quantity_per_basis=D("0.25"),
    )

    order = make_order(items=[(D("10"), D("4"), 2)])

    star_flex_stock.refresh_from_db()
    ink.refresh_from_db()
    requirements = list(OrderMaterialRequirement.objects.filter(order_item__order=order))
    assert star_flex_stock.on_hand == D("1250.00")
    assert ink.on_hand == D("5.00")
    assert all(row.status == MaterialRequirementStatus.PENDING for row in requirements)
    assert not StockMovement.objects.filter(order_item__order=order, automatic_order=True).exists()


def test_order_line_recipe_is_used_once_for_the_whole_line(
    make_order, shop, star_flex, star_flex_rolls, owner
):
    shop.material_deduction_mode = MaterialDeductionMode.AUTOMATIC
    shop.save()
    screws = StockItem.objects.create(name="Screws", kind=StockKind.OTHER, unit=StockUnit.PIECE)
    inventory.add_opening_stock(user=owner, stock_item=screws, quantity=D("10"))
    MediaTypeMaterialRecipe.objects.create(
        media_type=star_flex,
        stock_item=screws,
        basis=MaterialBasis.ORDER_LINE,
        quantity_per_basis=D("1.5"),
    )

    order = make_order(items=[(D("10"), D("4"), 2)])

    screws.refresh_from_db()
    requirement = OrderMaterialRequirement.objects.get(order_item__order=order, stock_item=screws)
    assert requirement.quantity_required == D("1.50")
    assert screws.on_hand == D("8.50")


def test_cancel_restores_only_automatic_order_materials(
    make_order, shop, star_flex, star_flex_stock, star_flex_rolls, owner, desk
):
    shop.material_deduction_mode = MaterialDeductionMode.AUTOMATIC
    shop.save()
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("30"))
    MediaTypeMaterialRecipe.objects.create(
        media_type=star_flex,
        stock_item=ink,
        basis=MaterialBasis.PIECE,
        quantity_per_basis=D("2.5"),
    )
    order = make_order(items=[(D("10"), D("4"), 1)])
    order.jobs.get().delete()

    services.cancel_order(order=order, user=desk, reason="Customer changed mind")

    star_flex_stock.refresh_from_db()
    ink.refresh_from_db()
    assert star_flex_stock.on_hand == D("1250.00")
    assert ink.on_hand == D("30.00")
    assert set(order.items.get().material_requirements.values_list("status", flat=True)) == {
        MaterialRequirementStatus.CANCELLED
    }
    assert StockMovement.objects.filter(
        order_item__order=order,
        movement_type=MovementType.ADJUSTMENT,
        automatic_order=True,
    ).exists()


def test_editing_automatic_order_recalculates_stock_deductions(
    make_order, shop, star_flex, star_flex_stock, star_flex_rolls, owner, desk
):
    shop.material_deduction_mode = MaterialDeductionMode.AUTOMATIC
    shop.save()
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("30"))
    MediaTypeMaterialRecipe.objects.create(
        media_type=star_flex,
        stock_item=ink,
        basis=MaterialBasis.PIECE,
        quantity_per_basis=D("2.5"),
    )
    order = make_order(items=[(D("10"), D("4"), 1)])
    item = order.items.get()
    update = services.OrderInput(
        items=[
            services.ItemInput(
                id=item.pk,
                media_type=star_flex,
                width=D("10"),
                height=D("4"),
                unit="ft",
                quantity=2,
            )
        ]
    )

    services.update_order(order=order, user=desk, data=update)

    star_flex_stock.refresh_from_db()
    ink.refresh_from_db()
    assert star_flex_stock.on_hand == D("1170.00")
    assert ink.on_hand == D("25.00")
    assert order.items.get().material_requirements.get(stock_item=ink).quantity_required == D(
        "5.00"
    )
    services.cancel_order(order=order, user=desk, reason="Customer changed mind")
    star_flex_stock.refresh_from_db()
    ink.refresh_from_db()
    assert star_flex_stock.on_hand == D("1250.00")
    assert ink.on_hand == D("30.00")


def test_manual_material_use_is_order_linked_and_supports_fractional_quantities(
    make_order, star_flex_stock, star_flex_rolls, owner
):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("3"))
    order = make_order()
    order_item = order.items.get()
    roll = next(roll for roll in star_flex_rolls if roll.width_ft == D("10"))

    inventory.record_order_materials(
        order=order,
        user=owner,
        lines=[
            {"order_item": order_item, "stock_item": ink, "quantity": D("1.25")},
            {
                "order_item": order_item,
                "stock_item": star_flex_stock,
                "roll": roll,
                "quantity": D("40"),
            },
        ],
    )

    ink.refresh_from_db()
    roll.refresh_from_db()
    assert ink.on_hand == D("1.75")
    assert roll.remaining_sqft == D("960.00")
    assert StockMovement.objects.filter(order_item__order=order, automatic_order=False).count() == 2


def test_edit_keeps_quoted_rate_but_new_lines_use_current_rate(make_order, star_flex, desk):
    order = make_order(confirm=False)
    star_flex.rate = D("40")
    star_flex.save()
    existing = order.items.get()
    data = services.OrderInput(
        items=[
            services.ItemInput(
                id=existing.pk,
                media_type=star_flex,
                width=D("10"),
                height=D("4"),
                unit="ft",
                quantity=1,
            ),
            services.ItemInput(
                media_type=star_flex, width=D("10"), height=D("4"), unit="ft", quantity=1
            ),
        ]
    )
    services.update_order(order=order, user=desk, data=data)
    rates = list(order.items.order_by("line_no").values_list("rate", flat=True))
    assert rates == [D("35.00"), D("40.00")]


def test_front_desk_discount_limit(make_order, shop, desk, owner, customer, star_flex):
    data = services.OrderInput(
        items=[
            services.ItemInput(
                media_type=star_flex, width=D("10"), height=D("4"), unit="ft", quantity=1
            )
        ],
        discount_type="percent",
        discount_value=D("15"),
    )
    with pytest.raises(BusinessError) as exc:
        services.create_order(user=desk, customer=customer, data=data)
    assert "discount_value" in exc.value.detail
    order = services.create_order(user=owner, customer=customer, data=data)  # owner has no limit
    assert order.discount_amount == D("210.00")


def test_vat_not_added_when_shop_not_registered(make_order, shop):
    shop.is_vat_registered = False
    shop.save()
    order = make_order()
    assert order.vat_amount == D("0.00")
    assert order.total == order.subtotal


def test_cannot_edit_after_invoice_and_cancel_rules(make_order, desk, owner):
    order = make_order()
    invoice = billing.issue_invoice(order=order, user=desk)
    with pytest.raises(BusinessError):
        services.update_order(order=order, user=desk, data=services.OrderInput(items=[]))
    with pytest.raises(BusinessError):
        services.cancel_order(order=order, user=desk, reason="Customer changed mind")
    billing.cancel_invoice(invoice=invoice, user=owner, reason="Wrong customer chosen")
    services.cancel_order(order=order, user=desk, reason="Customer changed mind")
    order.refresh_from_db()
    assert order.status == OrderStatus.CANCELLED
    assert set(order.jobs.values_list("stage", flat=True)) == {Stage.CANCELLED}


def test_cannot_remove_printed_item(make_order, desk, operator, star_flex_rolls):
    from apps.production.services import move_job

    order = make_order(items=[(D("10"), D("4"), 1), (D("3"), D("2"), 1)])
    first, second = order.jobs.order_by("job_no")
    move_job(job=first, user=desk, to_stage=Stage.READY_FOR_PRINT)
    move_job(job=first, user=operator, to_stage=Stage.PRINTING)
    keep_only_second = services.OrderInput(
        items=[
            services.ItemInput(
                id=second.order_item_id,
                media_type=second.order_item.media_type,
                width=D("3"),
                height=D("2"),
                unit="ft",
                quantity=1,
            )
        ]
    )
    with pytest.raises(BusinessError):
        services.update_order(order=order, user=desk, data=keep_only_second)


def test_deliver_requires_ready_jobs_then_invoices_and_settles(
    make_order, desk, operator, star_flex_rolls
):
    from apps.billing.selectors import customer_balance
    from apps.production.services import move_job

    order = make_order()
    with pytest.raises(BusinessError):
        services.deliver_order(order=order, user=desk)
    job = order.jobs.get()
    move_job(job=job, user=desk, to_stage=Stage.READY_FOR_PRINT)
    move_job(job=job, user=operator, to_stage=Stage.PRINTING)
    move_job(
        job=job,
        user=operator,
        to_stage=Stage.READY,
        material={"roll": star_flex_rolls[0], "used_sqft": D("41")},
    )
    order.refresh_from_db()
    assert order.status == OrderStatus.READY
    result = services.deliver_order(
        order=order, user=desk, payment={"amount": order.total, "mode": "cash"}
    )
    order.refresh_from_db()
    assert order.status == OrderStatus.DELIVERED
    assert result["invoice"] is not None
    assert customer_balance(order.customer) == D("0.00")
