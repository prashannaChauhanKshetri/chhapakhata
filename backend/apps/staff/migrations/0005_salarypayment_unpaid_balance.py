from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("staff", "0004_opening_balance"),
    ]

    operations = [
        migrations.AddField(
            model_name="salarypayment",
            name="unpaid_balance",
            field=models.DecimalField(
                decimal_places=2,
                default=0,
                help_text="Remaining unpaid salary for this month, carried forward until settled.",
                max_digits=10,
            ),
        ),
    ]
