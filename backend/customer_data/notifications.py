from .models import CustomerNotification


def record_status_notification(owner, kind, reference, status, event_marker):
    if not owner or not reference or not status:
        return None
    event_key = f"{kind}:{reference}:{status}:{event_marker}"
    notification, _ = CustomerNotification.objects.get_or_create(
        owner=owner,
        event_key=event_key,
        defaults={"kind": kind, "reference": str(reference), "status": str(status)},
    )
    return notification
