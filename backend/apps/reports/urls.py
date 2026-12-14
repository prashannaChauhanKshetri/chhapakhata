from django.urls import path

from . import views

urlpatterns = [
    path("dashboard/", views.DashboardView.as_view(), name="dashboard"),
    path("dashboard/trend/", views.DashboardTrendView.as_view(), name="dashboard-trend"),
    path("nav-counts/", views.NavCountsView.as_view(), name="nav-counts"),
    path("insights/", views.InsightsView.as_view(), name="insights"),
    path("reports/", views.ReportListView.as_view(), name="report-list"),
    path("reports/<slug:slug>/", views.ReportView.as_view(), name="report"),
]
