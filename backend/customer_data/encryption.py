import json

from cryptography.fernet import Fernet, MultiFernet
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage
from django.db import models
from django.utils.deconstruct import deconstructible


JSON_PREFIX = "MFDATA1:"
FILE_PREFIX = b"MDFILE1:"


def _cipher():
    return MultiFernet([Fernet(key.encode("ascii")) for key in settings.PRESCRIPTION_ENCRYPTION_KEYS])


class EncryptedJSONField(models.JSONField):
    """Encrypt JSON values while keeping their Python representation unchanged."""

    def get_prep_value(self, value):
        if value is None:
            return None
        payload = json.dumps(value, cls=self.encoder, separators=(",", ":")).encode("utf-8")
        return JSON_PREFIX + _cipher().encrypt(payload).decode("ascii")

    def from_db_value(self, value, expression, connection):
        if value is None or not isinstance(value, str):
            return value
        stored = value
        if not stored.startswith(JSON_PREFIX):
            try:
                stored = json.loads(stored)
            except (TypeError, json.JSONDecodeError):
                return value
        if isinstance(stored, str) and stored.startswith(JSON_PREFIX):
            payload = _cipher().decrypt(stored[len(JSON_PREFIX):].encode("ascii"))
            return json.loads(payload.decode("utf-8"))
        return stored


class EncryptedTextField(models.TextField):
    """Encrypt text values and read legacy plaintext during the rollout."""

    def get_prep_value(self, value):
        if value is None:
            return None
        payload = str(value).encode("utf-8")
        return JSON_PREFIX + _cipher().encrypt(payload).decode("ascii")

    def from_db_value(self, value, expression, connection):
        if value is None or not isinstance(value, str) or not value.startswith(JSON_PREFIX):
            return value
        payload = _cipher().decrypt(value[len(JSON_PREFIX):].encode("ascii"))
        return payload.decode("utf-8")


@deconstructible
class EncryptedPrivateStorage(FileSystemStorage):
    """Encrypt private uploaded files on disk and decrypt only when opened."""

    def _open(self, name, mode="rb"):
        source = super()._open(name, mode)
        if mode != "rb":
            return source
        contents = source.read()
        source.close()
        if not contents.startswith(FILE_PREFIX):
            return ContentFile(contents, name=name)
        plaintext = _cipher().decrypt(contents[len(FILE_PREFIX):])
        return ContentFile(plaintext, name=name)

    def save(self, name, content, max_length=None):
        if hasattr(content, "seek"):
            content.seek(0)
        if hasattr(content, "chunks"):
            plaintext = b"".join(content.chunks())
        else:
            plaintext = content.read()
        if isinstance(plaintext, str):
            plaintext = plaintext.encode("utf-8")
        ciphertext = FILE_PREFIX + _cipher().encrypt(plaintext)
        return super().save(name, ContentFile(ciphertext), max_length=max_length)
