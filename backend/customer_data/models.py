import uuid
from django.conf import settings
from django.db import models
from .encryption import EncryptedJSONField, EncryptedPrivateStorage, EncryptedTextField

def prescription_upload_path(instance, filename):
    suffix = filename.rsplit(".", 1)[-1].lower()[:8]
    return f"prescriptions/{instance.owner_id}/{uuid.uuid4().hex}.{suffix}"

class CustomerOrder(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="customer_orders")
    external_id = models.CharField(max_length=80)
    submission_key = models.CharField(max_length=120, blank=True, default="")
    data = models.JSONField()
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=("owner", "external_id"), name="unique_customer_order_external_id"), models.UniqueConstraint(fields=("owner", "submission_key"), condition=~models.Q(submission_key=""), name="unique_customer_order_submission")]
        ordering = ("-created_at",)

class CustomerPrescription(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="customer_prescriptions")
    external_id = models.CharField(max_length=80)
    data = EncryptedJSONField(default=dict)
    file = models.FileField(upload_to=prescription_upload_path, storage=EncryptedPrivateStorage(), blank=True)
    original_filename = EncryptedTextField(max_length=255, blank=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
    class Meta:
        constraints = [models.UniqueConstraint(fields=("owner", "external_id"), name="unique_customer_prescription_external_id")]
        ordering = ("-created_at",)


class CustomerNotification(models.Model):
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="customer_notifications")
    kind = models.CharField(max_length=16, choices=(("order", "Order"), ("prescription", "Prescription")))
    reference = models.CharField(max_length=80)
    status = models.CharField(max_length=40)
    event_key = models.CharField(max_length=220)
    created_at = models.DateTimeField(auto_now_add=True)
    read_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ("-created_at", "-id")
        constraints = [models.UniqueConstraint(fields=("owner", "event_key"), name="unique_customer_notification_event")]
