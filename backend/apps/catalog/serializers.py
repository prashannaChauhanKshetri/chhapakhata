from __future__ import annotations

from django.db import transaction
from rest_framework import serializers

from apps.core.models import ShopSettings
from apps.inventory.models import StockItem, StockKind
from apps.tenancy.validators import unique_in_business

from .models import AddOn, MediaType, MediaTypeMaterialRecipe


class MediaTypeMaterialRecipeSerializer(serializers.ModelSerializer):
    stock_item = serializers.PrimaryKeyRelatedField(
        queryset=StockItem.objects.filter(is_active=True).exclude(kind=StockKind.ROLL_MEDIA)
    )

    class Meta:
        model = MediaTypeMaterialRecipe
        fields = ["stock_item", "basis", "quantity_per_basis"]

    def validate_quantity_per_basis(self, value):
        if value <= 0:
            raise serializers.ValidationError("Recipe quantity must be above zero.")
        return value


class MediaTypeSerializer(serializers.ModelSerializer):
    effective_min_sqft = serializers.SerializerMethodField()
    material_name = serializers.CharField(source="material.name", read_only=True, default=None)
    pricing_unit_label = serializers.CharField(source="get_pricing_unit_display", read_only=True)
    material = serializers.PrimaryKeyRelatedField(
        queryset=StockItem.objects.filter(kind=StockKind.ROLL_MEDIA),
        allow_null=True,
        required=False,
    )
    material_recipes = MediaTypeMaterialRecipeSerializer(many=True, required=False)

    class Meta:
        model = MediaType
        fields = [
            "id",
            "name",
            "pricing_unit",
            "pricing_unit_label",
            "rate",
            "min_sqft",
            "effective_min_sqft",
            "material",
            "material_name",
            "material_recipes",
            "description",
            "is_active",
            "sort_order",
            "updated_at",
        ]
        read_only_fields = ["updated_at"]
        extra_kwargs = {"name": unique_in_business(MediaType)}

    def validate_material_recipes(self, recipes):
        ids = [recipe["stock_item"].pk for recipe in recipes]
        if len(ids) != len(set(ids)):
            raise serializers.ValidationError("Choose each raw material only once.")
        return recipes

    @transaction.atomic
    def create(self, validated_data):
        recipes = validated_data.pop("material_recipes", [])
        media_type = super().create(validated_data)
        self._save_recipes(media_type, recipes)
        return media_type

    @transaction.atomic
    def update(self, instance, validated_data):
        recipes = validated_data.pop("material_recipes", None)
        media_type = super().update(instance, validated_data)
        if recipes is not None:
            media_type.material_recipes.all().delete()
            self._save_recipes(media_type, recipes)
        return media_type

    @staticmethod
    def _save_recipes(media_type: MediaType, recipes: list[dict]) -> None:
        MediaTypeMaterialRecipe.objects.bulk_create(
            [
                MediaTypeMaterialRecipe(
                    business_id=media_type.business_id,
                    media_type=media_type,
                    **recipe,
                )
                for recipe in recipes
            ]
        )

    def get_effective_min_sqft(self, obj: MediaType) -> str:
        if obj.min_sqft is not None:
            return f"{obj.min_sqft:.2f}"
        shop = self.context.get("shop") or ShopSettings.load()
        self.context["shop"] = shop
        return f"{shop.default_min_sqft:.2f}"


class AddOnSerializer(serializers.ModelSerializer):
    basis_label = serializers.CharField(source="get_basis_display", read_only=True)
    uses_quantity = serializers.BooleanField(read_only=True)

    class Meta:
        model = AddOn
        fields = [
            "id",
            "name",
            "basis",
            "basis_label",
            "rate",
            "default_quantity",
            "uses_quantity",
            "description",
            "is_active",
            "sort_order",
            "updated_at",
        ]
        read_only_fields = ["updated_at"]
        extra_kwargs = {"name": unique_in_business(AddOn)}


class RateHistorySerializer(serializers.Serializer):
    history_id = serializers.IntegerField()
    history_date = serializers.DateTimeField()
    history_type = serializers.CharField()
    changed_by = serializers.CharField(allow_null=True)
    rate = serializers.DecimalField(max_digits=10, decimal_places=2)
    min_sqft = serializers.DecimalField(max_digits=8, decimal_places=2, allow_null=True)
    is_active = serializers.BooleanField()
