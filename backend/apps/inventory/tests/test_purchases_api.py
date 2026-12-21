import io
import json
from decimal import Decimal as D

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from apps.core.storage import PRIVATE_DIR
from apps.inventory.models import Purchase, StockItem, StockKind, StockUnit

pytestmark = pytest.mark.django_db


def _bill_photo() -> SimpleUploadedFile:
    image = io.BytesIO()
    Image.new("RGB", (4, 4), "red").save(image, format="PNG")
    return SimpleUploadedFile("supplier-bill.png", image.getvalue(), content_type="image/png")


def test_purchase_accepts_fractional_quantity_and_private_bill_photo(
    api, owner, supplier, tmp_path, settings
):
    settings.MEDIA_ROOT = tmp_path
    ink = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    response = api(owner).post(
        "/api/v1/purchases/",
        {
            "supplier": str(supplier.pk),
            "purchase_date": "2026-12-20",
            "lines": json.dumps([{"stock_item": ink.pk, "quantity": "1.25", "amount": "500"}]),
            "bill_image": _bill_photo(),
        },
        format="multipart",
    )
    assert response.status_code == 201, response.content
    purchase_data = response.json()
    assert purchase_data["lines"][0]["quantity"] == "1.25"
    assert purchase_data["bill_image"] == f"/api/v1/purchases/{purchase_data['id']}/bill-image/"

    ink.refresh_from_db()
    purchase = Purchase.objects.get(pk=purchase_data["id"])
    assert ink.on_hand == D("1.25")
    assert f"/{PRIVATE_DIR}/" in purchase.bill_image.path

    image = api(owner).get(purchase_data["bill_image"])
    assert image.status_code == 200
    assert image["Content-Type"] == "image/png"
    assert image["Cache-Control"].startswith("private")
    assert api().get(purchase_data["bill_image"]).status_code == 403


def test_purchase_can_be_saved_with_only_a_bill_photo_then_itemized(
    api, owner, supplier, tmp_path, settings
):
    settings.MEDIA_ROOT = tmp_path
    response = api(owner).post(
        "/api/v1/purchases/",
        {
            "supplier": str(supplier.pk),
            "purchase_date": "2026-12-20",
            "bill_no": "BILL-ONLY",
            "lines": "[]",
            "bill_image": _bill_photo(),
        },
        format="multipart",
    )
    assert response.status_code == 201, response.content
    purchase_data = response.json()
    assert purchase_data["status"] == "pending"
    assert purchase_data["lines"] == []
    assert purchase_data["total_amount"] == "0.00"

    item = StockItem.objects.create(name="Powder", kind=StockKind.OTHER, unit=StockUnit.KILOGRAM)
    updated = api(owner).put(
        f"/api/v1/purchases/{purchase_data['id']}/",
        {
            "supplier": str(supplier.pk),
            "purchase_date": "2026-12-20",
            "bill_no": "BILL-ONLY",
            "notes": "",
            "lines": json.dumps([{"stock_item": item.pk, "quantity": "1.25", "amount": "500"}]),
        },
        format="multipart",
    )
    assert updated.status_code == 200, updated.content
    assert updated.json()["status"] == "itemized"
    item.refresh_from_db()
    assert item.on_hand == D("1.25")


def test_purchase_edit_posts_stock_correction_and_blocks_negative_balance(api, owner, supplier):
    item = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    created = api(owner).post(
        "/api/v1/purchases/",
        {
            "supplier": str(supplier.pk),
            "purchase_date": "2026-12-20",
            "lines": json.dumps([{"stock_item": item.pk, "quantity": "5", "amount": "500"}]),
        },
        format="json",
    )
    assert created.status_code == 201, created.content
    purchase_id = created.json()["id"]

    edited = api(owner).put(
        f"/api/v1/purchases/{purchase_id}/",
        {
            "supplier": supplier.pk,
            "purchase_date": "2026-12-20",
            "bill_no": "CORRECTED",
            "notes": "",
            "lines": [{"stock_item": item.pk, "quantity": "3", "amount": "300"}],
        },
        format="json",
    )
    assert edited.status_code == 200, edited.content
    assert edited.json()["lines"][0]["quantity"] == "3.00"
    item.refresh_from_db()
    assert item.on_hand == D("3.00")

    from apps.inventory import services

    services.record_usage(user=owner, stock_item=item, quantity=D("2.50"))
    blocked = api(owner).put(
        f"/api/v1/purchases/{purchase_id}/",
        {
            "supplier": supplier.pk,
            "purchase_date": "2026-12-20",
            "bill_no": "TOO-LOW",
            "notes": "",
            "lines": [{"stock_item": item.pk, "quantity": "2", "amount": "200"}],
        },
        format="json",
    )
    assert blocked.status_code == 400
    assert b"already been used" in blocked.content
    item.refresh_from_db()
    assert item.on_hand == D("0.50")


def test_photo_only_purchase_can_be_deleted_without_deleting_its_bill(
    api, owner, supplier, tmp_path, settings
):
    settings.MEDIA_ROOT = tmp_path
    created = api(owner).post(
        "/api/v1/purchases/",
        {
            "supplier": str(supplier.pk),
            "purchase_date": "2026-12-20",
            "bill_image": _bill_photo(),
        },
        format="multipart",
    )
    assert created.status_code == 201, created.content
    purchase_id = created.json()["id"]
    bill_image = created.json()["bill_image"]

    deleted = api(owner).delete(f"/api/v1/purchases/{purchase_id}/")

    assert deleted.status_code == 204
    detail = api(owner).get(f"/api/v1/purchases/{purchase_id}/")
    assert detail.status_code == 200
    assert detail.json()["status"] == "cancelled"
    assert api(owner).get(bill_image).status_code == 200


def test_purchase_delete_reverses_itemized_stock(api, owner, supplier):
    item = StockItem.objects.create(name="Ink", kind=StockKind.INK, unit=StockUnit.LITRE)
    created = api(owner).post(
        "/api/v1/purchases/",
        {
            "supplier": supplier.pk,
            "purchase_date": "2026-12-20",
            "lines": [{"stock_item": item.pk, "quantity": "5", "amount": "500"}],
        },
        format="json",
    )
    assert created.status_code == 201, created.content

    deleted = api(owner).delete(f"/api/v1/purchases/{created.json()['id']}/")

    assert deleted.status_code == 204
    item.refresh_from_db()
    assert item.on_hand == D("0.00")
    assert item.movements.count() == 2
    assert item.movements.latest("id").quantity == D("-5.00")
