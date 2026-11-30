from django.core.files.base import ContentFile
from django.core.management.base import BaseCommand

from customer_data.models import CustomerPrescription
from pharmacies.models import PharmacyAudit, PrescriptionReview


class Command(BaseCommand):
    help = "Encrypt stored prescription files and related review data at rest."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Count affected rows without writing data or files.")

    def handle(self, *args, **options):
        counts = {"prescriptions": 0, "files": 0, "reviews": 0, "audit_records": 0}
        if options["dry_run"]:
            counts["prescriptions"] = CustomerPrescription.objects.count()
            counts["files"] = CustomerPrescription.objects.exclude(file="").count()
            counts["reviews"] = PrescriptionReview.objects.count()
            counts["audit_records"] = PharmacyAudit.objects.count()
            self.stdout.write(
                "Dry run; rows queued for encryption: "
                f"{counts['prescriptions']} prescriptions, {counts['files']} files, "
                f"{counts['reviews']} reviews, {counts['audit_records']} audit records."
            )
            return
        for record in CustomerPrescription.objects.all().iterator():
            record.save(update_fields=["data", "original_filename"])
            counts["prescriptions"] += 1
            if not record.file:
                continue
            storage = record.file.storage
            old_name = record.file.name
            with record.file.open("rb") as source:
                plaintext = source.read()
            new_name = storage.save(old_name, ContentFile(plaintext))
            record.file.name = new_name
            record.save(update_fields=["file"])
            storage.delete(old_name)
            counts["files"] += 1

        for review in PrescriptionReview.objects.all().iterator():
            review.save(update_fields=["approved", "note"])
            counts["reviews"] += 1

        for event in PharmacyAudit.objects.all().iterator():
            event.save(update_fields=["payload", "note"])
            counts["audit_records"] += 1

        self.stdout.write(self.style.SUCCESS(
            "Encrypted prescription records: "
            f"{counts['prescriptions']} prescriptions, {counts['files']} files, "
            f"{counts['reviews']} reviews, {counts['audit_records']} audit records."
        ))
