from decimal import Decimal as D

import pytest

from apps.inventory import services as inventory
from apps.inventory.models import StockItem, StockKind, StockUnit

pytestmark = pytest.mark.django_db


def test_order_details_can_record_fractional_manual_material_use(api, owner, make_order):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    inventory.add_opening_stock(user=owner, stock_item=ink, quantity=D("3"))
    order = make_order()
    order_item = order.items.get()
    order.jobs.get().delete()
    client = api(owner)

    details = client.get(f"/api/v1/orders/{order.pk}/")
    assert details.status_code == 200
    assert details.data["material_deduction_mode"] == "manual"
    assert details.data["actions"]["can_record_materials"]

    response = client.post(
        f"/api/v1/orders/{order.pk}/materials/",
        {
            "lines": [
                {
                    "order_item": order_item.pk,
                    "stock_item": ink.pk,
                    "quantity": "1.25",
                }
            ]
        },
        format="json",
    )

    assert response.status_code == 200
    assert response.data["items"][0]["job"] is None
    assert response.data["items"][0]["materials"][0]["quantity"] == "-1.25"
    ink.refresh_from_db()
    assert ink.on_hand == D("1.75")
    movements = client.get("/api/v1/stock-movements/", {"stock_item": ink.pk})
    assert movements.status_code == 200
    usage = next(row for row in movements.data["results"] if row["movement_type"] == "consumption")
    assert usage["order_no"] == order.order_no
    assert usage["order_item_line_no"] == 1
