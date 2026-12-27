from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("billing", "0011_charge_open_orders"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="invoice",
            name="uniq_invoice_fy_seq",
        ),
        migrations.AlterField(
            model_name="invoice",
            name="sequence",
            field=models.PositiveIntegerField(blank=True, null=True),
        ),
        migrations.AlterField(
            model_name="invoice",
            name="status",
            field=models.CharField(
                choices=[("draft", "Draft"), ("issued", "Issued"), ("cancelled", "Cancelled")],
                db_index=True,
                default="issued",
                max_length=10,
            ),
        ),
        migrations.AddConstraint(
            model_name="invoice",
            constraint=models.UniqueConstraint(
                condition=models.Q(("sequence__isnull", False)),
                fields=("business", "fiscal_year", "sequence"),
                name="uniq_invoice_fy_seq",
            ),
        ),
    ]
