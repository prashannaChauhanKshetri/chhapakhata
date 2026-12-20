from decimal import Decimal as D

import pytest

from apps.inventory.models import StockItem, StockKind, StockUnit

pytestmark = pytest.mark.django_db


def test_media_type_can_save_multiple_raw_material_recipe_lines(api, owner, star_flex):
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    eyelets = StockItem.objects.create(name="Eyelets", kind=StockKind.EYELETS, unit=StockUnit.BOX)
    client = api(owner)

    response = client.patch(
        f"/api/v1/media-types/{star_flex.pk}/",
        {
            "material_recipes": [
                {"stock_item": ink.pk, "basis": "sqft", "quantity_per_basis": "0.25"},
                {"stock_item": eyelets.pk, "basis": "piece", "quantity_per_basis": "2"},
            ]
        },
        format="json",
    )

    assert response.status_code == 200
    assert response.data["material_recipes"] == [
        {"stock_item": ink.pk, "basis": "sqft", "quantity_per_basis": "0.25"},
        {"stock_item": eyelets.pk, "basis": "piece", "quantity_per_basis": "2.00"},
    ]
    assert star_flex.material_recipes.count() == 2
    assert list(
        star_flex.material_recipes.order_by("stock_item_id").values_list(
            "quantity_per_basis", flat=True
        )
    ) == [D("0.25"), D("2.00")]
