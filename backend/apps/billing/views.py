from __future__ import annotations

from decimal import Decimal

import django_filters
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import mixins, status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import ValidationError
from rest_framework.response import Response

from apps.core.dates import local_today
from apps.core.documents import PAGE_SIZES, pdf_response, render_pdf, xlsx_response
from apps.core.params import output_format, parse_range
from apps.core.permissions import Perm
from apps.core.serializers import ReasonSerializer
from apps.reports.exporters import report_to_pdf, report_to_xlsx
from apps.reports.tables import Column, Metric, Report, Table, period_label

from . import services
from .models import (
    Invoice,
    InvoiceStatus,
    LedgerEntry,
    LedgerEntryType,
    Payment,
    PaymentMode,
    PaymentStatus,
)
from .selectors import bill_paid_amount, ledger_summary
from .serializers import (
    BillInputSerializer,
    BillPreviewSerializer,
    InvoiceCreateSerializer,
    InvoiceDetailSerializer,
    InvoiceListSerializer,
    LedgerEntrySerializer,
    LedgerSummarySerializer,
    PaymentCorrectSerializer,
    PaymentCreateSerializer,
    PaymentSerializer,
)


def _size(request, allowed=("a4", "a5", "80mm"), default="a4") -> str:
    size = (request.query_params.get("size") or default).lower()
    if size not in allowed:
        raise ValidationError({"size": [f"Choose one of: {', '.join(allowed)}."]})
    return size


class InvoiceFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="invoice_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="invoice_date", lookup_expr="lte")

    class Meta:
        model = Invoice
        fields = ["status", "customer", "order", "fiscal_year"]


class InvoiceViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    mixins.UpdateModelMixin,
    mixins.DestroyModelMixin,
    viewsets.GenericViewSet,
):
    """Tax invoices and pre-approval drafts. Issued invoices are never deleted."""

    filterset_class = InvoiceFilter
    search_fields = ["invoice_no", "customer_name", "customer_phone", "orders__order_no"]
    ordering_fields = ["invoice_date", "sequence", "total"]
    ordering = ["-invoice_date", "-sequence"]
    required_perms = {
        "list": Perm.INVOICES_VIEW,
        "retrieve": Perm.INVOICES_VIEW,
        "create": Perm.DOCUMENTS_ISSUE,
        "update": Perm.DOCUMENTS_ISSUE,
        "partial_update": Perm.DOCUMENTS_ISSUE,
        "destroy": Perm.DOCUMENTS_ISSUE,
        "preview": Perm.DOCUMENTS_ISSUE,
        "issue": Perm.DOCUMENTS_ISSUE,
        "cancel": Perm.INVOICES_CANCEL,
        "print": Perm.DOCUMENTS_ISSUE,
    }

    def get_queryset(self):
        qs = Invoice.objects.select_related("order", "issued_by", "cancelled_by")
        if self.action in ("retrieve", "print"):
            qs = qs.prefetch_related("lines")
        return qs

    def get_serializer_class(self):
        return InvoiceDetailSerializer if self.action != "list" else InvoiceListSerializer

    @extend_schema(request=InvoiceCreateSerializer, responses={201: InvoiceDetailSerializer})
    def create(self, request, *args, **kwargs):
        """Make a bill (or save a draft) for one or more of a customer's orders."""
        serializer = InvoiceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        fn = services.save_draft_bill if data.get("as_draft") else services.issue_bill
        invoice = fn(
            customer=data["customer"],
            orders=data["orders"],
            user=request.user,
            add_vat=data.get("add_vat"),
            vat_note=data.get("vat_note", ""),
            notes=data.get("notes", ""),
            request=request,
        )
        return Response(InvoiceDetailSerializer(invoice).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=InvoiceCreateSerializer, responses=InvoiceDetailSerializer)
    def update(self, request, *args, **kwargs):
        """Update an unissued draft invoice."""
        serializer = InvoiceCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        invoice = services.update_draft_bill(
            invoice=self.get_object(),
            customer=data.get("customer"),
            orders=data["orders"],
            user=request.user,
            add_vat=data.get("add_vat"),
            vat_note=data.get("vat_note", ""),
            notes=data.get("notes", ""),
            request=request,
        )
        return Response(InvoiceDetailSerializer(invoice).data)

    def perform_destroy(self, instance):
        services.delete_draft_bill(invoice=instance, user=self.request.user, request=self.request)

    @extend_schema(request=None, responses=InvoiceDetailSerializer)
    @action(detail=True, methods=["post"])
    def issue(self, request, pk=None):
        """Issue a draft invoice, assigning its number and posting to the ledger."""
        invoice = services.issue_draft_bill(
            invoice=self.get_object(), user=request.user, request=request
        )
        return Response(InvoiceDetailSerializer(invoice).data)

    @extend_schema(request=BillInputSerializer, responses=BillPreviewSerializer)
    @action(detail=False, methods=["post"])
    def preview(self, request):
        """The totals a bill would have. Nothing is saved and no number is used."""
        serializer = BillInputSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        customer = data["customer"]
        orders = services.billable_orders(customer, data["orders"])
        totals = services.bill_totals(customer, orders, data.get("add_vat"))
        on_account = sum((services.work_on_account(o) for o in orders), Decimal("0"))
        payload = {
            **{f: getattr(totals, f) for f in BillPreviewSerializer().fields if hasattr(totals, f)},
            "orders": [{"id": o.pk, "order_no": o.order_no} for o in orders],
            "default_add_vat": services.default_add_vat(customer, orders),
            "work_on_account": on_account,
            "account_change": totals.total - on_account,
        }
        return Response(BillPreviewSerializer(payload).data)

    @extend_schema(request=ReasonSerializer, responses=InvoiceDetailSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        """Cancel with a reason (owner only). The number is kept and the ledger reversed."""
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invoice = services.cancel_invoice(
            invoice=self.get_object(),
            user=request.user,
            reason=serializer.validated_data["reason"],
            request=request,
        )
        return Response(InvoiceDetailSerializer(invoice).data)

    @extend_schema(
        request=None,
        parameters=[OpenApiParameter("size", str, enum=list(PAGE_SIZES))],
        responses={(200, "application/pdf"): bytes},
    )
    @action(detail=True, methods=["post"])
    def print(self, request, pk=None):
        """Render the invoice for printing. Prints after the first are marked as copies."""
        size = _size(request)
        invoice = self.get_object()
        count = services.record_invoice_print(
            invoice=invoice, user=request.user, size=size, request=request
        )
        paid = bill_paid_amount(invoice)
        numbers = [link.order.order_no for link in invoice.order_links.select_related("order")]
        context = {
            "orders_label": services.orders_label(numbers),
            "invoice_orders": len(numbers),
            "invoice": invoice,
            "lines": invoice.lines.all(),
            "size": size,
            "page_size": PAGE_SIZES[size],
            "copy_number": count - 1 if count > 1 else 0,
            "paid": paid,
            "balance": max(invoice.total - paid, Decimal("0"))
            if invoice.status == InvoiceStatus.ISSUED
            else 0,
        }
        template = "documents/invoice_thermal.html" if size == "80mm" else "documents/invoice.html"
        return pdf_response(
            render_pdf(template, context, thermal=size == "80mm"), f"invoice-{invoice.invoice_no}"
        )


class PaymentFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="payment_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="payment_date", lookup_expr="lte")
    mode = django_filters.ChoiceFilter(choices=PaymentMode.choices)
    status = django_filters.ChoiceFilter(choices=PaymentStatus.choices)

    class Meta:
        model = Payment
        fields = ["customer", "order", "received_by", "is_advance"]


class PaymentViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.CreateModelMixin,
    viewsets.GenericViewSet,
):
    """Money received: advances, settlements and payments on account."""

    serializer_class = PaymentSerializer
    filterset_class = PaymentFilter
    search_fields = ["receipt_no", "customer__name", "customer__phone", "reference_no", "cheque_no"]
    ordering_fields = ["payment_date", "amount", "created_at"]
    ordering = ["-payment_date", "-id"]
    required_perms = {
        "list": Perm.PAYMENTS_VIEW,
        "retrieve": Perm.PAYMENTS_VIEW,
        "create": Perm.PAYMENTS_RECEIVE,
        "void": Perm.PAYMENTS_VOID,
        "correct": Perm.PAYMENTS_VOID,
        "receipt": Perm.PAYMENTS_VIEW,
    }

    def get_queryset(self):
        return Payment.objects.select_related("customer", "order", "received_by")

    @extend_schema(request=PaymentCreateSerializer, responses={201: PaymentSerializer})
    def create(self, request, *args, **kwargs):
        serializer = PaymentCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = dict(serializer.validated_data)
        payment = services.receive_payment(
            user=request.user,
            request=request,
            customer=data.pop("customer"),
            order=data.pop("order", None),
            **{k: v for k, v in data.items() if v is not None},
        )
        return Response(PaymentSerializer(payment).data, status=status.HTTP_201_CREATED)

    @extend_schema(request=ReasonSerializer, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def void(self, request, pk=None):
        """Void a mistaken payment or bounced cheque (owner only)."""
        serializer = ReasonSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.void_payment(
            payment=self.get_object(),
            user=request.user,
            reason=serializer.validated_data["reason"],
            request=request,
        )
        return Response(PaymentSerializer(payment).data)

    @extend_schema(request=PaymentCorrectSerializer, responses=PaymentSerializer)
    @action(detail=True, methods=["post"])
    def correct(self, request, pk=None):
        """Fix a mistaken payment (owner): the old receipt is voided, a corrected one recorded."""
        serializer = PaymentCorrectSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        payment = services.correct_payment(
            payment=self.get_object(),
            user=request.user,
            request=request,
            **serializer.validated_data,
        )
        return Response(PaymentSerializer(payment).data)

    @extend_schema(
        parameters=[OpenApiParameter("size", str, enum=["a5", "80mm"])],
        responses={(200, "application/pdf"): bytes},
    )
    @action(detail=True, methods=["get"])
    def receipt(self, request, pk=None):
        """Payment receipt (A5 or 3-inch thermal)."""
        size = _size(request, allowed=("a5", "80mm"), default="a5")
        payment = self.get_object()
        from .selectors import customer_balance

        context = {
            "payment": payment,
            "size": size,
            "page_size": PAGE_SIZES[size],
            "customer_balance": customer_balance(payment.customer),
        }
        return pdf_response(
            render_pdf("documents/receipt.html", context, thermal=size == "80mm"),
            f"receipt-{payment.receipt_no}",
        )


SUMMARY_ORDERING = {
    "customer_name",
    "opening_balance",
    "debit",
    "credit",
    "closing_balance",
    "last_payment_date",
}


def _page_of_summary(data: dict, params) -> dict:
    """Sort and page the balance rows; totals still cover every customer."""
    ordering = params.get("ordering") or "-closing_balance"
    key = ordering.lstrip("-")
    if key not in SUMMARY_ORDERING:
        raise ValidationError(
            {"ordering": [f"Sort by one of: {', '.join(sorted(SUMMARY_ORDERING))}."]}
        )
    rows = data["rows"]
    if key == "customer_name":
        rows.sort(key=lambda r: r["customer_name"].lower(), reverse=ordering.startswith("-"))
    else:
        # Rows without a value (e.g. never paid) always go last.
        present = [r for r in rows if r[key] is not None]
        missing = [r for r in rows if r[key] is None]
        present.sort(key=lambda r: r[key], reverse=ordering.startswith("-"))
        rows = present + missing
    try:
        page = max(int(params.get("page") or 1), 1)
        page_size = min(max(int(params.get("page_size") or 25), 1), 200)
    except ValueError as exc:
        raise ValidationError({"page": ["Use whole numbers for page and page_size."]}) from exc
    start = (page - 1) * page_size
    return {
        **data,
        "rows": rows[start : start + page_size],
        "count": len(rows),
        "page": page,
        "page_size": page_size,
        "ordering": ordering,
    }


class LedgerEntryFilter(django_filters.FilterSet):
    date_from = django_filters.DateFilter(field_name="entry_date", lookup_expr="gte")
    date_to = django_filters.DateFilter(field_name="entry_date", lookup_expr="lte")
    entry_type = django_filters.MultipleChoiceFilter(choices=LedgerEntryType.choices)

    class Meta:
        model = LedgerEntry
        fields = ["customer"]


class LedgerViewSet(mixins.ListModelMixin, viewsets.GenericViewSet):
    """The shop-wide customer ledger: every entry (day book) and per-customer balances."""

    serializer_class = LedgerEntrySerializer
    filterset_class = LedgerEntryFilter
    search_fields = ["customer__name", "customer__phone", "narration"]
    ordering_fields = ["entry_date", "created_at", "debit", "credit"]
    ordering = ["-entry_date", "-id"]
    required_perms = Perm.LEDGER_VIEW

    def get_queryset(self):
        return LedgerEntry.objects.select_related(
            "customer", "invoice", "payment", "order", "created_by"
        )

    @extend_schema(
        parameters=[
            OpenApiParameter("from", str, description="Start date (AD, YYYY-MM-DD)"),
            OpenApiParameter("to", str, description="End date (AD, YYYY-MM-DD)"),
            OpenApiParameter("search", str, description="Customer name or phone"),
            OpenApiParameter("balance", str, enum=["due", "advance", "settled"]),
            OpenApiParameter("export", str, enum=["json", "pdf", "xlsx"]),
            OpenApiParameter("ordering", str, description="e.g. -closing_balance, customer_name"),
            OpenApiParameter("page", int),
            OpenApiParameter("page_size", int, description="Up to 200 (default 25)"),
        ],
        responses=LedgerSummarySerializer,
    )
    @action(detail=False, methods=["get"])
    def summary(self, request):
        """Opening balance, billed, received and closing balance per customer."""
        params = request.query_params
        date_from, date_to = parse_range(params, None, local_today())
        balance = params.get("balance") or ""
        if balance not in ("", "due", "advance", "settled"):
            raise ValidationError({"balance": ["Choose due, advance or settled."]})
        data = ledger_summary(
            date_from, date_to, search=(params.get("search") or "").strip(), balance=balance
        )
        fmt = output_format(params)
        if fmt == "json":
            return Response(LedgerSummarySerializer(_page_of_summary(data, params)).data)
        totals = data["totals"]
        report = Report(
            slug="ledger-summary",
            title="Customer balances",
            period=period_label(date_from, date_to)
            if date_from
            else f"Up to {period_label(None, date_to)}",
            summary=[
                Metric("Customers", totals["customers"], "number"),
                Metric("Opening balance", totals["opening_balance"]),
                Metric("Billed", totals["debit"]),
                Metric("Received", totals["credit"]),
                Metric("Closing balance", totals["closing_balance"]),
                Metric("Receivable (dues)", totals["receivable"]),
                Metric("Advances held", totals["advances"]),
            ],
            tables=[
                Table(
                    "Balances",
                    [
                        Column("customer_name", "Customer"),
                        Column("phone", "Phone"),
                        Column("opening_balance", "Opening", "money"),
                        Column("debit", "Billed", "money"),
                        Column("credit", "Received", "money"),
                        Column("closing_balance", "Closing", "money"),
                        Column("last_payment_date", "Last payment", "date"),
                    ],
                    data["rows"],
                    totals={
                        "customer_name": "Total",
                        "opening_balance": totals["opening_balance"],
                        "debit": totals["debit"],
                        "credit": totals["credit"],
                        "closing_balance": totals["closing_balance"],
                    },
                    empty_message="No customer had ledger activity or a balance in this period.",
                )
            ],
        )
        if fmt == "xlsx":
            return xlsx_response(report_to_xlsx(report), "customer-balances")
        return pdf_response(report_to_pdf(report), "customer-balances")
