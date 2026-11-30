from django.urls import path
from .views import CustomerNotificationReadView, CustomerNotificationsReadAllView, CustomerNotificationsView, OrderListCreateView, PrescriptionFileView, PrescriptionListCreateView
from riders.views import CustomerDeliveryCodeView

urlpatterns = [path("orders/", OrderListCreateView.as_view()), path("orders/<str:order_id>/delivery-code/", CustomerDeliveryCodeView.as_view()), path("prescriptions/", PrescriptionListCreateView.as_view()), path("prescriptions/<int:pk>/file/", PrescriptionFileView.as_view()), path("notifications/", CustomerNotificationsView.as_view()), path("notifications/read-all/", CustomerNotificationsReadAllView.as_view()), path("notifications/<int:pk>/read/", CustomerNotificationReadView.as_view())]
